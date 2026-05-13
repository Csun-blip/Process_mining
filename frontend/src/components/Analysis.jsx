import { useState, useEffect, useCallback } from 'react'
import { api } from '../api'

const ANALYSIS_TYPES = [
  {
    value: 'process_map',
    label: 'Process Map',
    desc: 'As-is process with freq & time',
    icon: '◈',
    highlight: true,
  },
  {
    value: 'alpha_miner',
    label: 'Alpha Miner',
    desc: 'Classic token-based discovery',
    icon: 'α',
  },
  {
    value: 'heuristic_miner',
    label: 'Heuristic Miner',
    desc: 'Frequency-based, noise-tolerant',
    icon: 'H',
  },
  {
    value: 'inductive_miner',
    label: 'Inductive Miner',
    desc: 'Guaranteed sound process model',
    icon: 'I',
  },
  {
    value: 'conformance',
    label: 'Conformance',
    desc: 'Token replay fitness & precision',
    icon: '✓',
  },
  {
    value: 'performance',
    label: 'Performance',
    desc: 'Duration, frequency, bottlenecks',
    icon: '⚡',
  },
]

const STATUS_STYLE = {
  completed: 'bg-green-500/15 text-green-400 border-green-500/30',
  running:   'bg-blue-500/15 text-blue-400 border-blue-500/30',
  pending:   'bg-yellow-500/15 text-yellow-400 border-yellow-500/30',
  failed:    'bg-red-500/15 text-red-400 border-red-500/30',
}

export default function Analysis({ logs }) {
  const [selectedLogId, setSelectedLogId] = useState('')
  const [analysisType, setAnalysisType]   = useState('performance')
  const [params, setParams]               = useState({})
  const [submitting, setSubmitting]       = useState(false)
  const [error, setError]                 = useState('')
  const [jobs, setJobs]                   = useState([])

  const readyLogs = logs.filter(l => l.status === 'ready')

  const refreshJobs = useCallback(async () => {
    try {
      const data = await api.getJobs()
      setJobs(data)
    } catch (e) {
      console.error(e)
    }
  }, [])

  useEffect(() => {
    refreshJobs()
    const hasActive = jobs.some(j => j.status === 'pending' || j.status === 'running')
    const interval = setInterval(refreshJobs, hasActive ? 2000 : 5000)
    return () => clearInterval(interval)
  }, [refreshJobs, jobs.length])

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!selectedLogId) return
    setSubmitting(true)
    setError('')
    try {
      await api.createJob({ event_log_id: selectedLogId, analysis_type: analysisType, parameters: params })
      refreshJobs()
    } catch (err) {
      setError(err.message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="space-y-6">
      {/* ── Configuration card ─────────────────────────────────────────────── */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-6">
        <h2 className="text-base font-semibold mb-5">Run Analysis</h2>
        <form onSubmit={handleSubmit} className="space-y-5">

          {/* Log selector */}
          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1.5 uppercase tracking-wide">
              Event Log
            </label>
            <select
              value={selectedLogId}
              onChange={(e) => setSelectedLogId(e.target.value)}
              required
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-4 py-2.5 text-sm focus:outline-none focus:border-blue-500 transition-colors"
            >
              <option value="">Select an event log…</option>
              {readyLogs.map(log => (
                <option key={log.id} value={log.id}>
                  {log.name}  ({log.case_count?.toLocaleString() ?? '?'} cases)
                </option>
              ))}
            </select>
            {logs.length > 0 && readyLogs.length === 0 && (
              <p className="text-yellow-400 text-xs mt-1.5">
                No ready logs — wait for parsing to complete or upload a new log.
              </p>
            )}
            {logs.length === 0 && (
              <p className="text-slate-500 text-xs mt-1.5">
                Upload an event log first.
              </p>
            )}
          </div>

          {/* Analysis type grid */}
          <div>
            <label className="block text-xs font-medium text-slate-400 mb-2 uppercase tracking-wide">
              Analysis Type
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
              {ANALYSIS_TYPES.map(t => (
                <button
                  key={t.value}
                  type="button"
                  onClick={() => { setAnalysisType(t.value); setParams({}) }}
                  className={`flex flex-col items-center text-center p-3 rounded-xl border transition-all ${
                    analysisType === t.value
                      ? 'border-blue-500 bg-blue-500/10 text-blue-300'
                      : t.highlight
                      ? 'border-indigo-500/40 bg-indigo-500/5 hover:border-indigo-400/60 text-slate-300'
                      : 'border-slate-700 hover:border-slate-600 text-slate-300'
                  }`}
                >
                  <span className="text-lg font-bold mb-1">{t.icon}</span>
                  <span className="text-xs font-medium leading-tight">{t.label}</span>
                  <span className="text-xs text-slate-500 mt-0.5 leading-tight hidden sm:block">{t.desc}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Conditional parameters */}
          {analysisType === 'heuristic_miner' && (
            <div className="bg-slate-800/50 rounded-lg p-4">
              <label className="block text-xs font-medium text-slate-400 mb-2 uppercase tracking-wide">
                Dependency Threshold
              </label>
              <div className="flex items-center gap-3">
                <input
                  type="range" min="0" max="1" step="0.05"
                  defaultValue="0.5"
                  onChange={(e) => setParams({ dependency_threshold: parseFloat(e.target.value) })}
                  className="flex-1 accent-blue-500"
                />
                <span className="text-sm text-slate-300 w-10 text-right">
                  {params.dependency_threshold ?? 0.5}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-1">
                Higher = stricter (fewer arcs). Lower = more inclusive.
              </p>
            </div>
          )}

          {analysisType === 'inductive_miner' && (
            <div className="bg-slate-800/50 rounded-lg p-4">
              <label className="block text-xs font-medium text-slate-400 mb-2 uppercase tracking-wide">
                Noise Threshold
              </label>
              <div className="flex items-center gap-3">
                <input
                  type="range" min="0" max="0.5" step="0.05"
                  defaultValue="0"
                  onChange={(e) => setParams({ noise_threshold: parseFloat(e.target.value) })}
                  className="flex-1 accent-blue-500"
                />
                <span className="text-sm text-slate-300 w-10 text-right">
                  {params.noise_threshold ?? 0.0}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-1">
                0 = no filtering. Higher = more noise is filtered out.
              </p>
            </div>
          )}

          {error && (
            <p className="text-red-400 text-sm flex items-center gap-1.5">
              <svg className="w-4 h-4 shrink-0" fill="currentColor" viewBox="0 0 20 20">
                <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
              </svg>
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting || !selectedLogId}
            className="bg-blue-600 hover:bg-blue-500 disabled:bg-slate-800 disabled:text-slate-500 disabled:cursor-not-allowed text-white px-5 py-2.5 rounded-lg text-sm font-medium transition-colors flex items-center gap-2"
          >
            {submitting && (
              <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
              </svg>
            )}
            {submitting ? 'Dispatching…' : 'Run Analysis'}
          </button>
        </form>
      </div>

      {/* ── Jobs list ──────────────────────────────────────────────────────── */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-base font-semibold">
            Jobs
            {jobs.some(j => j.status === 'running' || j.status === 'pending') && (
              <span className="ml-2 inline-flex h-2 w-2 rounded-full bg-blue-400 animate-ping"></span>
            )}
          </h2>
          <button
            onClick={refreshJobs}
            className="text-xs text-slate-400 hover:text-slate-200 flex items-center gap-1 transition-colors"
          >
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
            </svg>
            Refresh
          </button>
        </div>

        {jobs.length === 0 ? (
          <p className="text-center text-slate-500 text-sm py-8">No jobs yet</p>
        ) : (
          <div className="space-y-2">
            {jobs.map(job => {
              const log = logs.find(l => l.id === job.event_log_id)
              const duration = job.completed_at && job.started_at
                ? ((new Date(job.completed_at) - new Date(job.started_at)) / 1000).toFixed(1) + 's'
                : null
              return (
                <div key={job.id} className="flex flex-wrap items-center gap-2 p-3 bg-slate-800 rounded-lg text-sm">
                  <span className={`text-xs px-2 py-0.5 rounded-full border shrink-0 ${STATUS_STYLE[job.status] ?? ''}`}>
                    {job.status}
                  </span>
                  <span className="font-medium capitalize">
                    {job.analysis_type.replace(/_/g, ' ')}
                  </span>
                  <span className="text-slate-400 truncate">{log?.name ?? '—'}</span>
                  <span className="text-slate-500 font-mono text-xs hidden md:block">
                    {job.id.slice(0, 8)}…
                  </span>
                  <span className="ml-auto text-slate-500 text-xs shrink-0">
                    {duration && <span className="mr-2">{duration}</span>}
                    {new Date(job.created_at).toLocaleTimeString()}
                  </span>
                  {job.error_message && (
                    <span className="w-full text-xs text-red-400 mt-1 truncate" title={job.error_message}>
                      {job.error_message}
                    </span>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
