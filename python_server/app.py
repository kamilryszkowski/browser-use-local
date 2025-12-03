import asyncio
import uuid
from datetime import datetime

from flask import Flask, jsonify, request
from flask_cors import CORS

from browser_use import Agent, Browser, ChatOpenAI

app = Flask(__name__)
CORS(app)

# In-memory settings (mirrors the JS version)
settings = {
    "model": "qwen3-vl",
    "apiKey": "",  # not strictly needed for LM Studio
    "baseUrl": "http://localhost:1234/v1",  # LM Studio default
    "windowSize": {"width": 1200, "height": 900},
    "timeoutMs": 120000,
    "maxSteps": 20,
    "headless": True,
}

# In-memory conversations
conversations = {}


def now_iso() -> str:
    return datetime.utcnow().isoformat() + "Z"


def create_conversation(initial_message: str | None):
    conv_id = uuid.uuid4().hex
    convo = {
        "id": conv_id,
        "createdAt": now_iso(),
        "messages": [],
        "lastRunStatus": "idle",
        "lastError": None,
    }
    if initial_message and initial_message.strip():
        convo["messages"].append(
            {
                "role": "user",
                "content": initial_message.strip(),
                "createdAt": now_iso(),
            }
        )
    conversations[conv_id] = convo
    return convo


async def run_agent(task: str) -> str:
    """Run the browser_use Agent with the current settings and return the result text."""
    llm = ChatOpenAI(
        model=settings["model"],
        api_key=settings["apiKey"] or "not-needed",
        base_url=settings["baseUrl"],
        # ChatOpenAI may not support timeoutMs directly; if it does, wire it here.
    )

    browser = Browser(
        window_size={
            "width": settings["windowSize"]["width"],
            "height": settings["windowSize"]["height"],
        }
        # If Browser supports headless flag, you can add it here from settings["headless"].
    )

    agent = Agent(
        task=task,
        llm=llm,
        browser=browser,
        use_vision=True,
        # If Agent supports max_steps, wire settings["maxSteps"] here, e.g. max_steps=settings["maxSteps"].
    )

    result = await agent.run()

    # Normalise result to a concise final answer string for the frontend.
    # browser_use typically returns an AgentHistoryList-like object with
    # an "all_results" list of ActionResult entries. The final answer
    # lives in the last entry where is_done is True, in extracted_content.
    try:
        all_results = getattr(result, "all_results", None)
        if isinstance(all_results, list) and all_results:
            # Prefer the last item where is_done is True, otherwise the last item.
            done_items = [r for r in all_results if getattr(r, "is_done", False)]
            final = done_items[-1] if done_items else all_results[-1]
            extracted = getattr(final, "extracted_content", None)
            if isinstance(extracted, str) and extracted.strip():
                return extracted.strip()
    except Exception:
        # Fall back to generic handling below if any structure assumptions fail.
        pass

    # Fallbacks: plain string or generic stringification.
    if isinstance(result, str):
        return result
    return str(result)


@app.get("/health")
def health():
    return jsonify({"ok": True})


# SETTINGS ROUTES
@app.get("/api/settings")
def get_settings():
    return jsonify(settings)


@app.put("/api/settings")
def update_settings():
    global settings
    body = request.get_json(silent=True) or {}

    # Merge nested windowSize
    window_size = settings.get("windowSize", {}).copy()
    window_size.update((body.get("windowSize") or {}))

    settings.update(body)
    settings["windowSize"] = window_size

    # Normalise numeric fields
    try:
        settings["timeoutMs"] = int(settings.get("timeoutMs", 120000))
    except (TypeError, ValueError):
        settings["timeoutMs"] = 120000

    try:
        settings["maxSteps"] = int(settings.get("maxSteps", 20))
    except (TypeError, ValueError):
        settings["maxSteps"] = 20

    return jsonify(settings)


# CONVERSATIONS ROUTES
@app.get("/api/conversations")
def list_conversations():
    items = []
    for convo in conversations.values():
        items.append(
            {
                "id": convo["id"],
                "createdAt": convo["createdAt"],
                "lastRunStatus": convo["lastRunStatus"],
                "title": (convo["messages"][0]["content"][:80] if convo["messages"] else "New conversation"),
            }
        )
    items.sort(key=lambda c: c["createdAt"], reverse=True)
    return jsonify(items)


@app.post("/api/conversations")
def create_conversation_route():
    body = request.get_json(silent=True) or {}
    initial_message = body.get("initialMessage")
    convo = create_conversation(initial_message)
    return jsonify(convo), 201


@app.get("/api/conversations/<conv_id>")
def get_conversation(conv_id: str):
    convo = conversations.get(conv_id)
    if not convo:
        return jsonify({"error": "Conversation not found"}), 404
    return jsonify(convo)


@app.post("/api/conversations/<conv_id>/messages")
def add_message(conv_id: str):
    convo = conversations.get(conv_id)
    if not convo:
        return jsonify({"error": "Conversation not found"}), 404

    body = request.get_json(silent=True) or {}
    content = (body.get("content") or "").strip()
    if not content:
        return jsonify({"error": "Content is required"}), 400

    user_msg = {"role": "user", "content": content, "createdAt": now_iso()}
    convo["messages"].append(user_msg)
    convo["lastRunStatus"] = "running"
    convo["lastError"] = None

    try:
        # Block the Flask request while we run the async agent.
        result_text = asyncio.run(run_agent(content))
        assistant_msg = {
            "role": "assistant",
            "content": result_text,
            "createdAt": now_iso(),
        }
        convo["messages"].append(assistant_msg)
        convo["lastRunStatus"] = "completed"
        return jsonify(convo)
    except Exception as exc:  # noqa: BLE001
        convo["lastRunStatus"] = "error"
        convo["lastError"] = str(exc)
        return jsonify({"error": "Agent run failed", "details": convo["lastError"]}), 500


if __name__ == "__main__":
    # Run on port 4000 to match the frontend's default API_BASE
    app.run(host="0.0.0.0", port=4000, debug=True)
