import asyncio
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


def now_iso() -> str:
    return datetime.utcnow().isoformat() + "Z"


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
    # Case 1: structured AgentHistoryList object with .all_results
    try:
        all_results = getattr(result, "all_results", None)
        if isinstance(all_results, list) and all_results:
            done_items = [r for r in all_results if getattr(r, "is_done", False)]
            final = done_items[-1] if done_items else all_results[-1]
            extracted = getattr(final, "extracted_content", None)
            if isinstance(extracted, str) and extracted.strip():
                return extracted.strip()
    except Exception:
        pass

    # Case 2: result is already a stringified AgentHistoryList. Parse the
    # last ActionResult with is_done=True and grab its extracted_content.
    import re

    text = result if isinstance(result, str) else repr(result)
    pattern = r"ActionResult\(is_done=True.*?extracted_content='([^']+)'"
    matches = re.findall(pattern, text, flags=re.DOTALL)
    if matches:
        return matches[-1].strip()

    # Fallback: plain string representation.
    return str(result)


@app.get("/health")
def health():
    return jsonify({"ok": True})


@app.post("/api/chat")
def chat_single_turn():
    """Stateless chat endpoint.

    Expects a JSON body like {"messages": [{"role": "user"|"assistant", "content": "..."}, ...]}.
    We take the latest user message as the task (optionally with context) and
    return {"reply": "..."} with only the final answer text.
    """

    body = request.get_json(silent=True) or {}
    messages = body.get("messages") or []
    if not isinstance(messages, list) or not messages:
        return jsonify({"error": "messages list is required"}), 400

    # Find the last user message; if none, fall back to the last message.
    last_user = None
    for msg in messages:
        if isinstance(msg, dict) and msg.get("role") == "user":
            last_user = msg
    base_msg = last_user or messages[-1]
    content = (base_msg.get("content") or "").strip() if isinstance(base_msg, dict) else ""
    if not content:
        return jsonify({"error": "Last message has no content"}), 400

    # Optionally include brief context from previous messages.
    history_prefix = ""
    if len(messages) > 1:
        try:
            rendered = []
            for m in messages[-6:]:  # keep last few turns to limit length
                if not isinstance(m, dict):
                    continue
                role = m.get("role") or "user"
                c = (m.get("content") or "").strip()
                if not c:
                    continue
                rendered.append(f"{role}: {c}")
            if rendered:
                history_prefix = "Previous conversation (for context):\n" + "\n".join(rendered) + "\n\n"
        except Exception:
            history_prefix = ""

    task = f"{history_prefix}User's current request: {content}"

    try:
        reply_text = asyncio.run(run_agent(task))
        return jsonify({"reply": reply_text})
    except Exception as exc:  # noqa: BLE001
        return jsonify({"error": "Agent run failed", "details": str(exc)}), 500


if __name__ == "__main__":
    # Run on port 4000 to match the frontend's default API_BASE
    app.run(host="0.0.0.0", port=4000, debug=True)
