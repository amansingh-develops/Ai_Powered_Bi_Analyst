from pydantic_settings import BaseSettings
from pydantic import Field
from pathlib import Path


class Settings(BaseSettings):
    # LLM Provider
    llm_provider: str = Field(default="gemini", alias="LLM_PROVIDER")
    
    # API Keys
    gemini_api_key: str = Field(default="", alias="GEMINI_API_KEY")
    openai_api_key: str = Field(default="", alias="OPENAI_API_KEY")
    openrouter_api_key: str = Field(default="", alias="OPENROUTER_API_KEY")
    
    # Model names
    gemini_model: str = Field(default="gemini-1.5-flash", alias="GEMINI_MODEL")
    gemini_fallback_models: str = Field(default="gemini-1.5-pro,gemini-2.0-flash", alias="GEMINI_FALLBACK_MODELS")
    openai_model: str = Field(default="gpt-4o-mini", alias="OPENAI_MODEL")
    openrouter_model: str = Field(default="nvidia/nemotron-ultra-253b-v1:free", alias="OPENROUTER_MODEL")
    openrouter_fallback_models: str = Field(default="", alias="OPENROUTER_FALLBACK_MODELS")
    
    # Upload
    upload_dir: str = Field(default="./uploads", alias="UPLOAD_DIR")
    max_file_size_mb: int = Field(default=100, alias="MAX_FILE_SIZE_MB")
    
    # Hybrid DuckDB: files below this size use browser WASM
    wasm_threshold_mb: int = Field(default=10, alias="WASM_THRESHOLD_MB")
    
    # CORS
    frontend_url: str = Field(default="http://localhost:3000", alias="FRONTEND_URL")

    model_config = {"env_file": ".env", "populate_by_name": True}

    @property
    def active_api_key(self) -> str:
        if self.llm_provider == "gemini":
            return self.gemini_api_key
        elif self.llm_provider == "openai":
            return self.openai_api_key
        elif self.llm_provider == "openrouter":
            return self.openrouter_api_key
        return ""

    @property
    def active_model(self) -> str:
        if self.llm_provider == "gemini":
            return self.gemini_model
        elif self.llm_provider == "openai":
            return self.openai_model
        elif self.llm_provider == "openrouter":
            return self.openrouter_model
        return ""

    @property
    def gemini_model_chain(self) -> list[str]:
        """Returns [primary] + fallbacks as an ordered list."""
        fallbacks = [
            m.strip()
            for m in self.gemini_fallback_models.split(",")
            if m.strip()
        ]
        return [self.gemini_model] + fallbacks

    @property
    def openrouter_model_chain(self) -> list[str]:
        """Returns [primary] + fallbacks as an ordered list."""
        fallbacks = [
            m.strip()
            for m in self.openrouter_fallback_models.split(",")
            if m.strip()
        ]
        return [self.openrouter_model] + fallbacks


settings = Settings()

# Ensure upload directory exists
Path(settings.upload_dir).mkdir(parents=True, exist_ok=True)
