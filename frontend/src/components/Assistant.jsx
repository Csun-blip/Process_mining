import { useState, useRef, useEffect, useCallback } from 'react'
import { api } from '../api'

const SUGGESTIONS = [
  'What are the main bottlenecks in this process?',
  'Which activities take the longest on average?',
  'What is the most common process flow?',
  'Are there any unusual patterns or deviations?',
  'How can I improve the process efficiency?',
  'What do the start and end activities tell us?',
  'Which cases are taking the longest and why?',
  'What is the conformance level of this process?',
]

function Message({ msg }) {
  const isUser = msg.role === 'user'
  return (
    <div className={`flex gap-3 ${isUser ? 'flex-row-reverse' : ''}`}>
      <div className={`shrink-0 w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold ${
        isUser ? 'bg-blue-600 text-white' : 'bg-slate-700 text-slate-300'
      }`}>
        {isUser ? 'U' : 'AI'}
      </div>
      <div className={`max-w-[80%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
        isUser
          ? 'bg-blue-600 text-white rounded-tr-sm'
          : 'bg-slate-800 text-slate-200 rounded-tl-sm'
      }`}>
        {msg.content}
        {msg.streaming && (
          <span className="inline-block w-1.5 h-4 ml-0.5 bg-slate-400 animate-pulse rounded-sm align-middle" />
        )}
      </div>
    </div>
  )
}

export default function Assistant({ logs }) {
  const [messages, setMessages]         = useState([])
  const [input, setInput]               = useState('')
  const [streaming, setStreaming]       = useState(false)
  const [selectedLogId, setSelectedLogId] = useState('')
  const [selectedJobId, setSelectedJobId] = useState('')
  const [jobs, setJobs]                 = useState([])
  const bottomRef = useRef(null)
  const inputRef  = useRef(null)

  const readyLogs = logs.filter(l => l.status === 'ready')

  useEffect(() => {
    if (!selectedLogId) { setJobs([]); setSelectedJobId(''); return }
    api.getLogJobs(selectedLogId)
      .then(data => setJobs(data.filter(j => j.status === 'completed')))
      .catch(() => setJobs([]))
  }, [selectedLogId])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  const send = useCallback(async (text) => {
    const userText = (text ?? input).trim()
    if (!userText || streaming) return
    setInput('')

    const history = [...messages, { role: 'user', content: userText }]
    setMessages([...history, { role: 'assistant', content: '', streaming: true }])
    setStreaming(true)

    let accumulated = ''
    await api.chatStream(
      {
        messages:      history,
        event_log_id:  selectedLogId  || undefined,
        job_id:        selectedJobId  || undefined,
      },
      (delta) => {
        accumulated += delta
        setMessages(prev => {
          const next = [...prev]
          next[next.length - 1] = { role: 'assistant', content: accumulated, streaming: true }
          return next
        })
      },
      () => {
        setMessages(prev => {
          const next = [...prev]
          next[next.length - 1] = { role: 'assistant', content: accumulated, streaming: false }
          return next
        })
        setStreaming(false)
      },
      (err) => {
        setMessages(prev => {
          const next = [...prev]
          next[next.length - 1] = {
            role: 'assistant',
            content: `Sorry, something went wrong: ${err}`,
            streaming: false,
            error: true,
          }
          return next
        })
        setStreaming(false)
      },
    )
  }, [input, messages, streaming, selectedLogId, selectedJobId])

  const handleKey = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      send()
    }
  }

  const clearChat = () => setMessages([])

  return (
    <div className="flex flex-col h-[calc(100vh-12rem)] max-h-[860px]">
      {/* Context selectors */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 mb-4 flex flex-wrap gap-3 items-end shrink-0">
        <div className="flex-1 min-w-[180px]">
          <label className="block text-xs font-medium text-slate-400 mb-1.5 uppercase tracking-wide">
            Event Log
          </label>
          <select
            value={selectedLogId}
            onChange={e => { setSelectedLogId(e.target.value); setSelectedJobId('') }}
            className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-blue-500 transition-colors"
          >
            <option value="">No log selected</option>
            {readyLogs.map(log => (
              <option key={log.id} value={log.id}>
                {log.name} ({log.case_count?.toLocaleString() ?? '?'} cases)
              </option>
            ))}
          </select>
        </div>

        <div className="flex-1 min-w-[200px]">
          <label className="block text-xs font-medium text-slate-400 mb-1.5 uppercase tracking-wide">
            Analysis Result (optional)
          </label>
          <select
            value={selectedJobId}
            onChange={e => setSelectedJobId(e.target.value)}
            disabled={!selectedLogId}
            className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-blue-500 transition-colors disabled:opacity-40"
          >
            <option value="">No analysis selected</option>
            {jobs.map(job => (
              <option key={job.id} value={job.id}>
                {job.analysis_type.replace(/_/g, ' ')} — {new Date(job.completed_at).toLocaleTimeString()}
              </option>
            ))}
          </select>
        </div>

        {messages.length > 0 && (
          <button
            onClick={clearChat}
            className="text-xs text-slate-500 hover:text-slate-300 transition-colors px-2 py-2"
          >
            Clear chat
          </button>
        )}
      </div>

      {/* Chat area */}
      <div className="flex-1 bg-slate-900 border border-slate-800 rounded-xl flex flex-col overflow-hidden">
        {messages.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center p-6 gap-6">
            <div className="text-center">
              <div className="w-12 h-12 rounded-2xl bg-blue-600/20 border border-blue-500/30 flex items-center justify-center mx-auto mb-3">
                <svg className="w-6 h-6 text-blue-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}
                    d="M9.75 3.104v5.714a2.25 2.25 0 01-.659 1.591L5 14.5M9.75 3.104c-.251.023-.501.05-.75.082m.75-.082a24.301 24.301 0 014.5 0m0 0v5.714c0 .597.237 1.17.659 1.591L19.8 15.3M14.25 3.104c.251.023.501.05.75.082M19.8 15.3l-1.57.393A9.065 9.065 0 0112 15a9.065 9.065 0 00-6.23-.693L5 14.5m14.8.8l1.402 1.402c1.232 1.232.65 3.318-1.067 3.611A48.309 48.309 0 0112 21c-2.773 0-5.491-.235-8.135-.687-1.718-.293-2.3-2.379-1.067-3.61L5 14.5" />
                </svg>
              </div>
              <p className="text-slate-300 font-medium">Process Mining Assistant</p>
              <p className="text-slate-500 text-sm mt-1">
                {selectedLogId
                  ? 'Ask anything about your process data'
                  : 'Select an event log above to get started'}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 w-full max-w-xl">
              {SUGGESTIONS.slice(0, 6).map(s => (
                <button
                  key={s}
                  onClick={() => send(s)}
                  disabled={streaming}
                  className="text-left text-xs text-slate-300 bg-slate-800 hover:bg-slate-700 border border-slate-700 hover:border-slate-600 rounded-lg px-3 py-2.5 transition-colors disabled:opacity-40"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {messages.map((msg, i) => (
              <Message key={i} msg={msg} />
            ))}
            <div ref={bottomRef} />
          </div>
        )}

        {/* Suggestion chips (shown after first message) */}
        {messages.length > 0 && !streaming && (
          <div className="px-4 pb-2 flex gap-2 flex-wrap">
            {SUGGESTIONS.slice(0, 3).map(s => (
              <button
                key={s}
                onClick={() => send(s)}
                className="text-xs text-slate-400 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-full px-3 py-1 transition-colors"
              >
                {s}
              </button>
            ))}
          </div>
        )}

        {/* Input */}
        <div className="border-t border-slate-800 p-3 flex gap-2 shrink-0">
          <textarea
            ref={inputRef}
            rows={1}
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={handleKey}
            disabled={streaming}
            placeholder={selectedLogId ? 'Ask about your process…' : 'Select an event log to start…'}
            className="flex-1 bg-slate-800 border border-slate-700 rounded-xl px-4 py-2.5 text-sm resize-none focus:outline-none focus:border-blue-500 transition-colors disabled:opacity-50 leading-relaxed"
            style={{ minHeight: '42px', maxHeight: '120px' }}
          />
          <button
            onClick={() => send()}
            disabled={!input.trim() || streaming}
            className="shrink-0 bg-blue-600 hover:bg-blue-500 disabled:bg-slate-800 disabled:text-slate-600 text-white rounded-xl px-4 transition-colors flex items-center gap-1.5"
          >
            {streaming ? (
              <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
              </svg>
            ) : (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8" />
              </svg>
            )}
          </button>
        </div>
      </div>
    </div>
  )
}
