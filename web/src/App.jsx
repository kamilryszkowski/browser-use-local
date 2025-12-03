import { useEffect, useState } from 'react'

const API_BASE = import.meta.env.VITE_API_BASE_URL || 'http://localhost:4000'
const LOCAL_KEY = 'browserAgentConversations'
const SETTINGS_KEY = 'browserAgentSettings'

const TABS = {
  CHAT: 'chat',
  SETTINGS: 'settings',
}

function App() {
  const [activeTab, setActiveTab] = useState(TABS.CHAT)

  const [conversations, setConversations] = useState(() => {
    try {
      const saved = window.localStorage.getItem(LOCAL_KEY)
      if (!saved) return []
      const parsed = JSON.parse(saved)
      return Array.isArray(parsed.conversations) ? parsed.conversations : []
    } catch {
      return []
    }
  })
  const [currentConversationId, setCurrentConversationId] = useState(() => {
    try {
      const saved = window.localStorage.getItem(LOCAL_KEY)
      if (!saved) return null
      const parsed = JSON.parse(saved)
      return parsed.currentConversationId || null
    } catch {
      return null
    }
  })
  const [currentConversation, setCurrentConversation] = useState(() => {
    try {
      const saved = window.localStorage.getItem(LOCAL_KEY)
      if (!saved) return null
      const parsed = JSON.parse(saved)
      return parsed.currentConversation || null
    } catch {
      return null
    }
  })
  const [isLoadingConversation, setIsLoadingConversation] = useState(false)
  const [isSending, setIsSending] = useState(false)
  const [messageInput, setMessageInput] = useState('')
  const [error, setError] = useState(null)

  const [settings, setSettings] = useState(() => {
    try {
      const saved = window.localStorage.getItem(SETTINGS_KEY)
      if (!saved) {
        return {
          model: 'qwen3-vl',
          apiKey: '',
          baseUrl: 'http://localhost:1234/v1',
          windowSize: { width: 1200, height: 900 },
          timeoutMs: 120000,
          maxSteps: 20,
          headless: true,
        }
      }
      return JSON.parse(saved)
    } catch {
      return {
        model: 'qwen3-vl',
        apiKey: '',
        baseUrl: 'http://localhost:1234/v1',
        windowSize: { width: 1200, height: 900 },
        timeoutMs: 120000,
        maxSteps: 20,
        headless: true,
      }
    }
  })
  const [isSavingSettings, setIsSavingSettings] = useState(false)

  useEffect(() => {
    // If we have no conversations yet, create one locally.
    if (!conversations || conversations.length === 0) {
      handleNewConversation()
    } else if (!currentConversationId) {
      setCurrentConversationId(conversations[0].id)
    }
  }, [])

  useEffect(() => {
    if (!currentConversationId) return
    const found = conversations.find((c) => c.id === currentConversationId)
    if (found && !currentConversation) {
      setCurrentConversation(found)
    }
  }, [currentConversationId, conversations, currentConversation])

  useEffect(() => {
    try {
      const snapshot = {
        conversations,
        currentConversationId,
        currentConversation,
      }
      window.localStorage.setItem(LOCAL_KEY, JSON.stringify(snapshot))
    } catch {
      // ignore persistence errors
    }
  }, [conversations, currentConversationId, currentConversation])

  useEffect(() => {
    try {
      window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings))
    } catch {
      // ignore persistence errors
    }
  }, [settings])

  async function fetchJson(url, options = {}) {
    const res = await fetch(url, options)
    const data = await res.json().catch(() => null)
    if (!res.ok) {
      throw new Error(data?.error || data?.details || `Request failed: ${res.status}`)
    }
    return data
  }

  async function handleNewConversation() {
    const now = new Date().toISOString()
    const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
    const convo = {
      id,
      createdAt: now,
      messages: [],
      lastRunStatus: 'idle',
      lastError: null,
      title: 'New conversation',
    }
    setConversations((prev) => [convo, ...prev])
    setCurrentConversationId(id)
    setCurrentConversation(convo)
  }

  async function handleSendMessage(e) {
    e?.preventDefault?.()
    const content = messageInput.trim()
    if (!content || !currentConversationId || isSending) return

    // Optimistically append the user message and clear the input
    const optimisticMessage = {
      role: 'user',
      content,
      createdAt: new Date().toISOString(),
    }

    setCurrentConversation((prev) => {
      if (!prev) {
        return {
          id: currentConversationId,
          createdAt: new Date().toISOString(),
          messages: [optimisticMessage],
          lastRunStatus: 'running',
          lastError: null,
        }
      }
      return {
        ...prev,
        lastRunStatus: 'running',
        lastError: null,
        messages: [...(prev.messages || []), optimisticMessage],
      }
    })
    setMessageInput('')

    setIsSending(true)
    setError(null)
    try {
      const convoForMessages = currentConversation && currentConversation.id === currentConversationId
        ? currentConversation
        : conversations.find((c) => c.id === currentConversationId)

      const msgList = (convoForMessages?.messages || []).concat(optimisticMessage)

      const data = await fetchJson(`${API_BASE}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: msgList }),
      })

      const assistantMessage = {
        role: 'assistant',
        content: data.reply || '',
        createdAt: new Date().toISOString(),
      }

      setCurrentConversation((prev) => {
        const base = prev && prev.id === currentConversationId ? prev : convoForMessages
        if (!base) return prev
        return {
          ...base,
          lastRunStatus: 'completed',
          messages: msgList.concat(assistantMessage),
        }
      })

      setConversations((prev) => {
        return prev.map((c) => {
          if (c.id !== currentConversationId) return c
          return {
            ...c,
            lastRunStatus: 'completed',
            title: (c.title === 'New conversation' && msgList[0]?.content)
              ? msgList[0].content.slice(0, 80)
              : c.title,
          }
        })
      })
    } catch (e) {
      console.error(e)
      setError(e.message)
      setCurrentConversation((prev) => (prev ? { ...prev, lastRunStatus: 'error' } : prev))
      setConversations((prev) => prev.map((c) => (c.id === currentConversationId ? { ...c, lastRunStatus: 'error' } : c)))
    } finally {
      setIsSending(false)
    }
  }

  function handleTextareaKeyDown(e) {
    if (e.key === 'Enter' && e.metaKey) {
      // Cmd+Enter on macOS (or Meta+Enter) should send
      handleSendMessage(e)
    }
  }

  async function handleSaveSettings(e) {
    e?.preventDefault?.()
    setIsSavingSettings(true)
    setError(null)
    try {
      const payload = {
        ...settings,
        windowSize: {
          width: Number(settings.windowSize.width) || 1200,
          height: Number(settings.windowSize.height) || 900,
        },
        timeoutMs: Number(settings.timeoutMs) || 120000,
        maxSteps: Number(settings.maxSteps) || 20,
      }
      setSettings(payload)
    } catch (e) {
      console.error(e)
      setError(e.message)
    } finally {
      setIsSavingSettings(false)
    }
  }

  const currentMessages = currentConversation?.messages || []

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      <header className="border-b border-slate-800 bg-slate-900/80 backdrop-blur-sm">
        <div className="max-w-6xl mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="h-8 w-8 rounded-lg bg-sky-500 flex items-center justify-center text-xs font-bold">
              BU
            </div>
            <div>
              <div className="font-semibold tracking-tight">Browser Agent Console</div>
              <div className="text-xs text-slate-400">browser-use-node · LM Studio</div>
            </div>
          </div>
          <nav className="flex gap-1 text-sm">
            <button
              type="button"
              onClick={() => setActiveTab(TABS.CHAT)}
              className={`px-3 py-1.5 rounded-full border text-xs font-medium transition ${
                activeTab === TABS.CHAT
                  ? 'bg-sky-500 border-sky-400 text-slate-950 shadow-sm'
                  : 'border-slate-700 text-slate-300 hover:border-slate-500 hover:text-white'
              }`}
            >
              Chat
            </button>
            <button
              type="button"
              onClick={() => setActiveTab(TABS.SETTINGS)}
              className={`px-3 py-1.5 rounded-full border text-xs font-medium transition ${
                activeTab === TABS.SETTINGS
                  ? 'bg-slate-800 border-slate-600 text-slate-50'
                  : 'border-slate-700 text-slate-300 hover:border-slate-500 hover:text-white'
              }`}
            >
              Settings
            </button>
          </nav>
        </div>
      </header>

      {error && (
        <div className="bg-red-900/40 border border-red-500/50 text-sm text-red-100 px-4 py-2">
          <div className="max-w-6xl mx-auto">{error}</div>
        </div>
      )}

      <main className="flex-1 max-w-6xl mx-auto w-full px-4 py-4 flex flex-col gap-4">
        {activeTab === TABS.CHAT ? (
          <div className="flex flex-1 min-h-0 gap-4">
            <aside className="w-64 border border-slate-800 bg-slate-900/60 rounded-xl flex flex-col">
              <div className="px-3 py-2 border-b border-slate-800 flex items-center justify-between">
                <span className="text-xs font-medium text-slate-300">Conversations</span>
                <button
                  type="button"
                  onClick={handleNewConversation}
                  className="text-xs px-2 py-1 rounded-md bg-sky-500 text-slate-950 font-medium hover:bg-sky-400"
                >
                  New
                </button>
              </div>
              <div className="flex-1 overflow-y-auto text-sm">
                {conversations.length === 0 ? (
                  <div className="px-3 py-3 text-slate-500 text-xs">No conversations yet.</div>
                ) : (
                  conversations.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setCurrentConversationId(c.id)}
                      className={`w-full text-left px-3 py-2 border-b border-slate-800/60 hover:bg-slate-800/60 transition ${
                        currentConversationId === c.id ? 'bg-slate-800/80' : ''
                      }`}
                    >
                      <div className="text-xs font-medium text-slate-100 truncate">{c.title}</div>
                      <div className="text-[10px] text-slate-500 flex items-center gap-1 mt-0.5">
                        <span>{new Date(c.createdAt).toLocaleTimeString()}</span>
                        <span>·</span>
                        <span className={
                          c.lastRunStatus === 'error'
                            ? 'text-red-400'
                            : c.lastRunStatus === 'running'
                              ? 'text-sky-400'
                              : 'text-emerald-400'
                        }>
                          {c.lastRunStatus}
                        </span>
                      </div>
                    </button>
                  ))
                )}
              </div>
            </aside>

            <section className="flex-1 border border-slate-800 bg-slate-900/60 rounded-xl flex flex-col min-h-[400px]">
              <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
                <div>
                  <div className="text-sm font-medium text-slate-100">Chat</div>
                  <div className="text-xs text-slate-400">
                    {currentConversation
                      ? `Conversation ${currentConversation.id.slice(-6)}`
                      : 'Select or create a conversation to start'}
                  </div>
                </div>
                {isSending && (
                  <div className="text-[11px] text-sky-300">Running browser agent…</div>
                )}
              </div>

              <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3 text-sm">
                {isLoadingConversation && (
                  <div className="text-xs text-slate-400">Loading conversation…</div>
                )}
                {!isLoadingConversation && currentMessages.length === 0 && (
                  <div className="text-xs text-slate-500">
                    Type a prompt below to have the agent browse and answer.
                  </div>
                )}
                {currentMessages.map((m, idx) => (
                  <div
                    key={idx}
                    className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[75%] rounded-2xl px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap ${
                        m.role === 'user'
                          ? 'bg-sky-500 text-slate-950'
                          : 'bg-slate-800 text-slate-100 border border-slate-700'
                      }`}
                    >
                      {m.content}
                    </div>
                  </div>
                ))}
              </div>

              <form onSubmit={handleSendMessage} className="border-t border-slate-800 px-4 py-3 flex items-end gap-2">
                <textarea
                  className="flex-1 text-sm rounded-lg border border-slate-700 bg-slate-900/80 text-slate-100 px-3 py-2 resize-none focus:outline-none focus:ring-1 focus:ring-sky-500 focus:border-sky-500 min-h-[52px] max-h-32"
                  placeholder={
                    currentConversationId
                      ? 'Ask the browser agent to do something…'
                      : 'Create a conversation first, then type your task…'
                  }
                  value={messageInput}
                  onChange={(e) => setMessageInput(e.target.value)}
                  onKeyDown={handleTextareaKeyDown}
                  disabled={!currentConversationId || isSending}
                />
                <button
                  type="submit"
                  disabled={!currentConversationId || !messageInput.trim() || isSending}
                  className="text-sm px-3 py-2 rounded-lg bg-sky-500 text-slate-950 font-medium disabled:opacity-40 disabled:cursor-not-allowed hover:bg-sky-400 transition"
                >
                  Send
                </button>
              </form>
            </section>
          </div>
        ) : (
          <section className="max-w-xl w-full border border-slate-800 bg-slate-900/60 rounded-xl p-4 text-sm">
            <div className="mb-4">
              <h2 className="text-base font-semibold text-slate-100">Agent settings</h2>
              <p className="text-xs text-slate-400 mt-1">
                Configure how the browser agent runs. Changes apply to new runs immediately.
              </p>
            </div>
            <form onSubmit={handleSaveSettings} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="col-span-2">
                  <label className="block text-xs text-slate-400 mb-1">Model</label>
                  <input
                    type="text"
                    className="w-full rounded-md border border-slate-700 bg-slate-950/60 px-2 py-1.5 text-xs text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500 focus:border-sky-500"
                    value={settings.model}
                    onChange={(e) => setSettings((s) => ({ ...s, model: e.target.value }))}
                  />
                </div>
                <div className="col-span-2">
                  <label className="block text-xs text-slate-400 mb-1">API key</label>
                  <input
                    type="password"
                    className="w-full rounded-md border border-slate-700 bg-slate-950/60 px-2 py-1.5 text-xs text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500 focus:border-sky-500"
                    value={settings.apiKey}
                    onChange={(e) => setSettings((s) => ({ ...s, apiKey: e.target.value }))}
                  />
                </div>
                <div className="col-span-2">
                  <label className="block text-xs text-slate-400 mb-1">Base URL</label>
                  <input
                    type="text"
                    className="w-full rounded-md border border-slate-700 bg-slate-950/60 px-2 py-1.5 text-xs text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500 focus:border-sky-500"
                    value={settings.baseUrl}
                    onChange={(e) => setSettings((s) => ({ ...s, baseUrl: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Window width</label>
                  <input
                    type="number"
                    className="w-full rounded-md border border-slate-700 bg-slate-950/60 px-2 py-1.5 text-xs text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500 focus:border-sky-500"
                    value={settings.windowSize?.width ?? ''}
                    onChange={(e) =>
                      setSettings((s) => ({
                        ...s,
                        windowSize: { ...s.windowSize, width: e.target.value },
                      }))
                    }
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Window height</label>
                  <input
                    type="number"
                    className="w-full rounded-md border border-slate-700 bg-slate-950/60 px-2 py-1.5 text-xs text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500 focus:border-sky-500"
                    value={settings.windowSize?.height ?? ''}
                    onChange={(e) =>
                      setSettings((s) => ({
                        ...s,
                        windowSize: { ...s.windowSize, height: e.target.value },
                      }))
                    }
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Timeout (ms)</label>
                  <input
                    type="number"
                    className="w-full rounded-md border border-slate-700 bg-slate-950/60 px-2 py-1.5 text-xs text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500 focus:border-sky-500"
                    value={settings.timeoutMs}
                    onChange={(e) => setSettings((s) => ({ ...s, timeoutMs: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Max steps</label>
                  <input
                    type="number"
                    className="w-full rounded-md border border-slate-700 bg-slate-950/60 px-2 py-1.5 text-xs text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500 focus:border-sky-500"
                    value={settings.maxSteps}
                    onChange={(e) => setSettings((s) => ({ ...s, maxSteps: e.target.value }))}
                  />
                </div>
                <div className="col-span-2 flex items-center gap-2 mt-1">
                  <input
                    id="headless"
                    type="checkbox"
                    className="h-3 w-3 rounded border-slate-600 bg-slate-950/60"
                    checked={!!settings.headless}
                    onChange={(e) => setSettings((s) => ({ ...s, headless: e.target.checked }))}
                  />
                  <label htmlFor="headless" className="text-xs text-slate-300">
                    Run browser headless
                  </label>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-800 mt-2">
                <button
                  type="submit"
                  disabled={isSavingSettings}
                  className="px-3 py-1.5 rounded-md text-xs font-medium bg-sky-500 text-slate-950 hover:bg-sky-400 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {isSavingSettings ? 'Saving…' : 'Save settings'}
                </button>
              </div>
            </form>
          </section>
        )}
      </main>
    </div>
  )
}

export default App
