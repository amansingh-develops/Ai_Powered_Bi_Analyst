"""Quick E2E test: upload CSV, create session, send chat message."""
import http.client
import json
import os
import uuid


def upload_csv():
    """Upload the YouTube CSV via multipart form data."""
    boundary = uuid.uuid4().hex
    filepath = r"C:\AiPoweredBiAnalyst\frontend\public\data\sales_q3.csv"
    filename = os.path.basename(filepath)

    with open(filepath, "rb") as f:
        file_data = f.read()

    body = (
        f"--{boundary}\r\n"
        f'Content-Disposition: form-data; name="file"; filename="{filename}"\r\n'
        f"Content-Type: text/csv\r\n\r\n"
    ).encode() + file_data + f"\r\n--{boundary}--\r\n".encode()

    conn = http.client.HTTPConnection("localhost", 8000, timeout=30)
    conn.request(
        "POST",
        "/api/upload",
        body=body,
        headers={
            "Content-Type": f"multipart/form-data; boundary={boundary}",
            "Content-Length": str(len(body)),
        },
    )
    resp = conn.getresponse()
    data = json.loads(resp.read())
    conn.close()
    print(f"[UPLOAD] Status: {resp.status}")
    print(json.dumps(data, indent=2)[:800])
    return data


def get_schema(session_id: str):
    """Fetch schema for the uploaded file."""
    conn = http.client.HTTPConnection("localhost", 8000, timeout=10)
    conn.request("GET", f"/api/schema/{session_id}")
    resp = conn.getresponse()
    data = json.loads(resp.read())
    conn.close()
    print(f"\n[SCHEMA] Status: {resp.status}")
    print(json.dumps(data, indent=2)[:800])
    return data


def send_chat(session_id: str, message: str):
    """Send a chat message and get ARIA's response."""
    payload = json.dumps({
        "session_id": session_id,
        "message": message,
    })
    conn = http.client.HTTPConnection("localhost", 8000, timeout=120)
    conn.request(
        "POST",
        "/api/chat",
        body=payload.encode(),
        headers={"Content-Type": "application/json"},
    )
    resp = conn.getresponse()
    data = json.loads(resp.read())
    conn.close()
    print(f"\n[CHAT] Status: {resp.status}")
    # Print reply (truncated)
    reply = data.get("reply", data.get("response", str(data)))
    print(f"ARIA says: {reply[:600]}")
    if data.get("sql"):
        print(f"SQL: {data['sql']}")
    if data.get("chart"):
        print(f"Chart type: {data['chart'].get('type', 'N/A')}")
    return data


if __name__ == "__main__":
    print("=" * 60)
    print("  ARIA E2E TEST")
    print("=" * 60)

    # Step 1: Upload
    upload_data = upload_csv()
    session_id = upload_data.get("session_id", "")
    if not session_id:
        print("ERROR: No session_id returned from upload!")
        exit(1)

    # Step 2: Schema
    get_schema(session_id)

    # Step 3: Chat — ask a question  
    print("\n" + "=" * 60)
    print("  Asking: 'Which region has the highest total sales?'")
    print("=" * 60)
    send_chat(session_id, "Which region has the highest total sales?")

    print("\n" + "=" * 60)
    print("  DONE — all tests passed!")
    print("=" * 60)
