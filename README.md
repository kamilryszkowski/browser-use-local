# Browser Agent Console

A small local web UI for controlling a `browser_use` agent.

- **Backend**: Python + Flask, wrapping the `browser_use` `Agent`/`Browser`/`ChatOpenAI` stack.
- **Frontend**: React + Vite + Tailwind CSS, providing a chat interface and settings panel.
- **Usage**: You type tasks in the browser, the backend launches a real browser via `browser_use`, and the final answer is shown in the chat.

---

## Project structure

```text
app/
  agent.py                # Original Python example using browser_use
  python_server/
    app.py                # Flask backend exposing /api/chat
    requirements.txt      # Python dependencies for the backend
  web/
    package.json          # Frontend dependencies (Vite + React + Tailwind)
    src/                  # React app (chat + settings UI)
```

---

## Backend (Python + Flask + browser_use)

The backend lives in `app/python_server` and exposes a **single** API for chats:

- `POST /api/chat`
  - Body: `{ "messages": [{ "role": "user"|"assistant", "content": "..." }, ...] }`
  - Response: `{ "reply": "final answer text from the agent" }`

Internally this endpoint:

- Builds a task string from the conversation history.
- Constructs `ChatOpenAI`, `Browser`, and `Agent` from `browser_use`.
- Runs the agent and extracts only the final natural-language answer from the agent history.

### Backend setup

From the repo root:

```bash
cd app/python_server

# 1) Create and activate a virtual environment (recommended)
python3 -m venv .venv
source .venv/bin/activate

# 2) Install dependencies into the venv
pip install -r requirements.txt
```

`requirements.txt` contains:

```text
flask
flask-cors
browser-use
```

Make sure you have any additional dependencies that `browser_use` needs (e.g. Playwright/Chromium) installed according to its documentation.

### Running the backend

From `app/python_server` with the virtualenv active:

```bash
source .venv/bin/activate   # if not already active
python app.py
```

This starts Flask on `http://localhost:4000` and exposes:

- `GET /health` – simple health check.
- `POST /api/chat` – chat endpoint used by the frontend.

You should see logs in the terminal when the agent runs (including a debug `AGENT_RAW_RESULT:` line for inspection).

---

## Frontend (React + Vite + Tailwind)

The frontend lives in `app/web`. It provides:

- A **Chat** tab:
  - Conversation list (left sidebar) stored in `localStorage`.
  - Message view with bubbles for user and agent.
  - Textarea input with **Cmd+Enter** shortcut to send.
  - Optimistic sending (your message appears immediately while the agent runs).
- A **Settings** tab:
  - Model name.
  - API key.
  - Base URL (for your LLM provider, e.g. LM Studio `http://localhost:1234/v1`).
  - Browser window width/height.
  - Timeout and max steps.
  - Headless flag.
  - All settings are stored purely in `localStorage` (no backend persistence).

The frontend calls the backend at:

- `POST http://localhost:4000/api/chat`

using the full local conversation as the `messages` array in the request body.

### Frontend setup

From the repo root:

```bash
cd app/web
npm install
```

This installs:

- React, React DOM.
- Vite (bundler/dev server).
- Tailwind CSS + PostCSS + Autoprefixer.

### Running the frontend

From `app/web`:

```bash
npm run dev
```

Vite will print a local dev URL, usually something like:

```text
  VITE vX.X.X  ready in XXX ms

  ➜  Local:   http://localhost:5173/
```

Open that URL in your browser.

> **Note:** The frontend expects the backend at `http://localhost:4000` by default. If you need a different backend URL, set `VITE_API_BASE_URL` in an `.env` file inside `app/web` and restart `npm run dev`.

Example `.env` in `app/web`:

```text
VITE_API_BASE_URL=http://localhost:4000
```

---

## Typical workflow

1. **Start the backend**
   - In one terminal:

     ```bash
     cd app/python_server
     source .venv/bin/activate
     python app.py
     ```

2. **Start the frontend**
   - In another terminal:

     ```bash
     cd app/web
     npm run dev
     ```

3. **Open the UI**
   - Visit `http://localhost:5173` in your browser.

4. **Configure settings**
   - Go to the **Settings** tab.
   - Set `Model`, `API key` (if needed), `Base URL`, window size, timeout, max steps, and headless.
   - Settings are automatically saved in `localStorage`.

5. **Chat with the browser agent**
   - Go to the **Chat** tab.
   - A conversation is created automatically on first load; otherwise the latest is resumed.
   - Type a task (e.g. "Go to posthog.com and tell me the pricing") and hit **Send** or **Cmd+Enter**.
   - Watch the status change to `running` while the backend agent controls the browser and gathers information.
   - Read the final summarized answer once it appears.

---

## Notes & limitations

- Conversation history is managed entirely in the frontend (`localStorage`). The backend is stateless and only receives the current message history for each `/api/chat` call.
- The Flask server must run on the same machine as the browser agent (so it can launch Playwright/Chromium or whatever `browser_use` uses).
- Error handling is minimal; if the agent fails (e.g., site issues, timeouts), you will see an error message in the UI and details in the Flask console.

This setup is intended for local, personal use and experimentation rather than production deployment.
