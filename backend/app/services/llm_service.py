"""
LLM Service — multi-provider wrapper with cross-provider fallback.

Fallback chain (always executed in this order regardless of LLM_PROVIDER):
  1. Gemini  : GEMINI_MODEL  →  GEMINI_FALLBACK_MODELS (comma-separated)
  2. OpenRouter: OPENROUTER_MODEL  (if all Gemini attempts fail)
  3. OpenAI  : OPENAI_MODEL  (if OpenRouter also fails and key is set)

Any HTTP error (400/404/429/5xx) on a Gemini model triggers the next attempt.
"""

import logging
from typing import Any

import httpx
from config import settings

logger = logging.getLogger(__name__)

# All status codes that mean "try the next provider/model"
_RETRYABLE_STATUS = {400, 404, 429, 500, 502, 503, 504}


async def generate(
    system_prompt: str,
    messages: list[dict[str, str]],
    temperature: float = 0.2,
    max_tokens: int = 2048,
) -> str:
    """
    Tries providers in order: Gemini (full model chain) → OpenRouter → OpenAI.
    Returns the first successful text response.
    """
    errors: list[str] = []

    # ── 1. Gemini (full chain) ─────────────────────────────────────────────────
    if settings.gemini_api_key:
        for model in settings.gemini_model_chain:
            try:
                logger.info("LLM: trying Gemini model %s", model)
                result = await _call_gemini(model, system_prompt, messages, temperature, max_tokens)
                logger.info("LLM: Gemini/%s succeeded", model)
                return result
            except httpx.HTTPStatusError as exc:
                code = exc.response.status_code
                msg = f"Gemini/{model} → HTTP {code}"
                logger.warning("%s — trying next", msg)
                errors.append(msg)
                # Always try next model/provider on retryable codes
                if code not in _RETRYABLE_STATUS:
                    break  # unexpected client error — skip rest of Gemini chain
            except Exception as exc:
                msg = f"Gemini/{model} → {type(exc).__name__}: {exc}"
                logger.warning("%s — trying next", msg)
                errors.append(msg)
    else:
        logger.info("LLM: GEMINI_API_KEY not set — skipping Gemini")

    # ── 2. OpenRouter fallback (full chain) ──────────────────────────────────
    if settings.openrouter_api_key:
        for model in settings.openrouter_model_chain:
            try:
                logger.info("LLM: trying OpenRouter model %s", model)
                result = await _call_openrouter(model, system_prompt, messages, temperature, max_tokens)
                logger.info("LLM: OpenRouter/%s succeeded", model)
                return result
            except httpx.HTTPStatusError as exc:
                code = exc.response.status_code
                msg = f"OpenRouter/{model} → HTTP {code}"
                logger.warning("%s — trying next", msg)
                errors.append(msg)
                if code not in _RETRYABLE_STATUS:
                    break
            except Exception as exc:
                msg = f"OpenRouter/{model} → {type(exc).__name__}: {exc}"
                logger.warning("%s — trying next", msg)
                errors.append(msg)
    else:
        logger.info("LLM: OPENROUTER_API_KEY not set — skipping OpenRouter")

    # ── 3. OpenAI last resort ──────────────────────────────────────────────────
    if settings.openai_api_key:
        try:
            logger.info("LLM: falling back to OpenAI model %s", settings.openai_model)
            result = await _call_openai(system_prompt, messages, temperature, max_tokens)
            logger.info("LLM: OpenAI succeeded")
            return result
        except Exception as exc:
            msg = f"OpenAI/{settings.openai_model} → {type(exc).__name__}: {exc}"
            logger.warning("%s", msg)
            errors.append(msg)
    else:
        logger.info("LLM: OPENAI_API_KEY not set — skipping OpenAI")

    # All providers exhausted
    raise RuntimeError(
        "All LLM providers failed.\n" + "\n".join(f"  • {e}" for e in errors)
    )


# ── Gemini ─────────────────────────────────────────────────────────────────────

async def _call_gemini(
    model: str,
    system_prompt: str,
    messages: list[dict],
    temperature: float,
    max_tokens: int,
) -> str:
    url = (
        "https://generativelanguage.googleapis.com/v1beta/models/"
        f"{model}:generateContent?key={settings.gemini_api_key}"
    )

    contents = []
    for m in messages:
        role = "model" if m["role"] == "assistant" else "user"
        contents.append({"role": role, "parts": [{"text": m["content"]}]})

    payload: dict[str, Any] = {
        "systemInstruction": {"parts": [{"text": system_prompt}]},
        "contents": contents,
        "generationConfig": {
            "temperature": temperature,
            "maxOutputTokens": max_tokens,
        },
    }

    async with httpx.AsyncClient(timeout=60) as client:
        resp = await client.post(url, json=payload)
        resp.raise_for_status()
        data = resp.json()

    try:
        return data["candidates"][0]["content"]["parts"][0]["text"]
    except (KeyError, IndexError) as e:
        raise RuntimeError(f"Unexpected Gemini response shape from {model}: {data}") from e


# ── OpenRouter ─────────────────────────────────────────────────────────────────

async def _call_openrouter(
    model: str,
    system_prompt: str,
    messages: list[dict],
    temperature: float,
    max_tokens: int,
) -> str:
    all_messages = [{"role": "system", "content": system_prompt}] + messages

    async with httpx.AsyncClient(
        timeout=120,  # free-tier models can be slow
        headers={
            "Authorization": f"Bearer {settings.openrouter_api_key}",
            "HTTP-Referer": settings.frontend_url,
            "X-Title": "ARIA BI Analyst",
        },
    ) as client:
        resp = await client.post(
            "https://openrouter.ai/api/v1/chat/completions",
            json={
                "model": model,
                "messages": all_messages,
                "temperature": temperature,
                "max_tokens": max_tokens,
            },
        )
        resp.raise_for_status()

    return resp.json()["choices"][0]["message"]["content"]


# ── OpenAI ─────────────────────────────────────────────────────────────────────

async def _call_openai(
    system_prompt: str,
    messages: list[dict],
    temperature: float,
    max_tokens: int,
) -> str:
    all_messages = [{"role": "system", "content": system_prompt}] + messages

    async with httpx.AsyncClient(
        timeout=60,
        headers={"Authorization": f"Bearer {settings.openai_api_key}"},
    ) as client:
        resp = await client.post(
            "https://api.openai.com/v1/chat/completions",
            json={
                "model": settings.openai_model,
                "messages": all_messages,
                "temperature": temperature,
                "max_tokens": max_tokens,
            },
        )
        resp.raise_for_status()

    return resp.json()["choices"][0]["message"]["content"]
