import { useState, useRef, useEffect } from 'react'
import { api } from '../api'

const STATUS_STYLE = {
  ready:   'bg-green-500/15 text-green-400 border-green-500/30',
  parsing: 'bg-blue-500/15 text-blue-400 border-blue-500/30',
  pending: 'bg-yellow-500/15 text-yellow-400 border-yellow-500/30',
  failed:  'bg-red-500/15 text-red-400 border-red-500/30',
}

const REQUIRED_FIELDS = [
  { key: 'case_id',   label: 'Case ID',   hint: 'Unique identifier for each process case / trace' },
  { key: 'activity',  label: 'Activity',  hint: 'Name of the activity or event that occurred' },
  { key: 'timestamp', label: 'Timestamp', hint: 'Date/time when the activity occurred' },
]
const OPTIONAL_FIELDS = [
  { key: 'resource', label: 'Resource', hint: 'Person or system that performed the activity (optional)' },
]

const MATCH_HINTS = {
  case_id:   ['caseid', 'case_id', 'traceid', 'trace', 'case', 'processid', 'instanceid', 'id'],
  activity:  ['activity', 'activityname', 'eventtype', 'action', 'task', 'event', 'concept'],
  timestamp: ['timestamp', 'datetime', 'starttime', 'completetime', 'eventtime', 'time', 'date', 'start'],
  resource:  ['resource', 'performer', 'assignee', 'operator', 'agent', 'worker', 'user', 'org'],
}

function normalize(s) { return s.toLowerCase().replace(/[^a-z0-9]/g, '') }

function autoMatch(columns) {
  const mapping = { case_id: '', activity: '', timestamp: '', resource: '' }
  const used = new Set()
  for (const field of ['case_id', 'activity', 'timestamp', 'resource']) {
    const hints = MATCH_HINTS[field]
    let match = columns.find(c => !used.has(c) && hints.includes(normalize(c)))
    if (!match) match = columns.find(c => !used.has(c) && hints.some(h => normalize(c).includes(h) || h.includes(normalize(c))))
    if (match) { mapping[field] = match; used.add(match) }
  }
  return mapping
}

function confidence(col, field) {
  if (!col) return 'unmatched'
  const n = normalize(col)
  const hints = MATCH_HINTS[field]
  if (hints.includes(n)) return 'auto'
  if (hints.some(h => n.includes(h) || h.includes(n))) return 'partial'
  return 'manual'
}

const CONF_STYLE = {
  auto:      'bg-green-500/15 text-green-400 border-green-500/30',
  partial:   'bg-yellow-500/15 text-yellow-400 border-yellow-500/30',
  manual:    'bg-slate-500/15 text-slate-400 border-slate-500/30',
  unmatched: 'bg-red-500/15 text-red-400 border-red-500/30',
}
const CONF_LABEL = { auto: 'Auto', partial: 'Partial', manual: 'Manual', unmatched: 'Not mapped' }

function Spinner({ className = 'w-4 h-4' }) {
  return (
    <svg className={`${className} animate-spin`} fill="none" viewBox="0 0 24 24">
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
    </svg>
  )
}

function ErrorMsg({ msg }) {
  if (!msg) return null
  return (
    <p className="text-red-400 text-sm flex items-center gap-1.5">
      <svg className="w-4 h-4 shrink-0" fill="currentColor" viewBox="0 0 20 20">
        <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
      </svg>
      {msg}
    </p>
  )
}

export default function EventLogs({ logs, onRefresh }) {
  const [step, setStep]               = useState('upload')
  const [name, setName]               = useState('')
  const [description, setDescription] = useState('')
  const [file, setFile]               = useState(null)
  const [previewing, setPreviewing]   = useState(false)
  const [preview, setPreview]         = useState(null)
  const [mapping, setMapping]         = useState({ case_id: '', activity: '', timestamp: '', resource: '' })
  const [uploading, setUploading]     = useState(false)
  const [error, setError]             = useState('')
  const [dragOver, setDragOver]       = useState(false)
  const fileRef                       = useRef()

  const isXes = Boolean(file && file.name.toLowerCase().includes('.xes'))

  useEffect(() => {
    if (!file || isXes) { setPreview(null); return }
    let cancelled = false
    setPreviewing(true)
    setError('')
    api.previewLog(file)
      .then(data => { if (!cancelled) { setPreview(data); setMapping(autoMatch(data.columns)) } })
      .catch(err  => { if (!cancelled) setError(`Preview failed: ${err.message}`) })
      .finally(()  => { if (!cancelled) setPreviewing(false) })
    return () => { cancelled = true }
  }, [file, isXes])

  const handleFileChange = (f) => {
    setFile(f); setPreview(null); setError(''); setStep('upload')
    setMapping({ case_id: '', activity: '', timestamp: '', resource: '' })
  }

  const handleDrop = (e) => {
    e.preventDefault(); setDragOver(false)
    const f = e.dataTransfer.files[0]
    if (f) handleFileChange(f)
  }

  const requiredMapped = mapping.case_id && mapping.activity && mapping.timestamp
  const canSubmit = file && name && (isXes || requiredMapped)

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!canSubmit) return
    setUploading(true); setError('')
    try {
      const fd = new FormData()
      fd.append('name', name)
      if (description) fd.append('description', description)
      fd.append('file', file)
      if (!isXes && preview) fd.append('column_mapping', JSON.stringify(mapping))
      await api.uploadLog(fd)
      setName(''); setDescription(''); setFile(null)
      setPreview(null); setStep('upload')
      setMapping({ case_id: '', activity: '', timestamp: '', resource: '' })
      onRefresh()
    } catch (err) {
      setError(err.message)
    } finally {
      setUploading(false)
    }
  }

  const handleDelete = async (id, logName) => {
    if (!confirm(`Delete "${logName}" and all its analyses?`)) return
    try { await api.deleteLog(id); onRefresh() }
    catch (err) { setError(err.message) }
  }

  const samplesFor = (col) =>
    preview && col ? preview.sample.map(r => r[col]).filter(Boolean).slice(0, 3) : []

  return (
    <div className="space-y-6">
      {/* ── Upload card ─────────────────────────────────────────────────────── */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-6">
        <h2 className="text-base font-semibold mb-5">Upload Event Log</h2>

        {/* Step indicator — only for CSV with a loaded preview */}
        {!isXes && preview && (
          <div className="flex items-center gap-2 mb-5">
            {[{ n: 1, label: 'File & Name', id: 'upload' }, { n: 2, label: 'Map Columns', id: 'mapping' }].map((s, i) => (
              <div key={s.id} className="flex items-center gap-2">
                {i > 0 && <div className="w-8 h-px bg-slate-700" />}
                <button
                  type="button"
                  onClick={() => { if (s.id === 'mapping' && name) setStep('mapping'); else if (s.id === 'upload') setStep('upload') }}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs transition-colors ${
                    step === s.id
                      ? 'bg-blue-600 text-white'
                      : s.id === 'mapping' && !name
                      ? 'text-slate-600 cursor-default'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <span className="w-4 h-4 rounded-full border border-current flex items-center justify-center text-[10px] font-bold">
                    {s.n}
                  </span>
                  {s.label}
                </button>
              </div>
            ))}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* ─── Step 1: file + metadata ─────────────────────────────────────── */}
          {(step === 'upload') && (
            <>
              <div
                className={`border-2 border-dashed rounded-xl p-10 text-center cursor-pointer select-none transition-colors ${
                  dragOver            ? 'border-blue-500 bg-blue-500/5' :
                  file                ? 'border-blue-500/50 bg-blue-500/5' :
                                        'border-slate-700 hover:border-slate-600'
                }`}
                onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
                onDragLeave={() => setDragOver(false)}
                onDrop={handleDrop}
                onClick={() => fileRef.current.click()}
              >
                <input
                  ref={fileRef}
                  type="file"
                  accept=".csv,.xes,.gz"
                  className="hidden"
                  onChange={(e) => { if (e.target.files[0]) handleFileChange(e.target.files[0]) }}
                />
                {file ? (
                  <div className="flex flex-col items-center gap-2">
                    <svg className="w-8 h-8 text-blue-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}
                        d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                    <span className="text-blue-400 font-medium text-sm">{file.name}</span>
                    <span className="text-slate-500 text-xs">{(file.size / 1024).toFixed(1)} KB — click to change</span>
                    {previewing && (
                      <span className="text-slate-400 text-xs flex items-center gap-1.5 mt-1">
                        <Spinner className="w-3.5 h-3.5" /> Analyzing columns…
                      </span>
                    )}
                    {!previewing && preview && (
                      <span className="text-green-400 text-xs mt-1">{preview.columns.length} columns detected</span>
                    )}
                    {isXes && (
                      <span className="text-green-400 text-xs mt-1">XES format — columns mapped automatically</span>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-2">
                    <svg className="w-8 h-8 text-slate-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}
                        d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
                    </svg>
                    <span className="text-slate-400 text-sm">Drop a file here or click to browse</span>
                    <span className="text-slate-600 text-xs">Supports .csv · .xes · .xes.gz</span>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <input
                  type="text" placeholder="Log name *" value={name} required
                  onChange={(e) => setName(e.target.value)}
                  className="bg-slate-800 border border-slate-700 rounded-lg px-4 py-2.5 text-sm placeholder-slate-500 focus:outline-none focus:border-blue-500 transition-colors"
                />
                <input
                  type="text" placeholder="Description (optional)" value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="bg-slate-800 border border-slate-700 rounded-lg px-4 py-2.5 text-sm placeholder-slate-500 focus:outline-none focus:border-blue-500 transition-colors"
                />
              </div>

              <ErrorMsg msg={error} />

              {/* CTA: XES → submit directly; CSV with preview → go to step 2; CSV without preview → submit (will fail server-side with a clear message) */}
              {preview && !isXes ? (
                <button
                  type="button"
                  disabled={!name || previewing}
                  onClick={() => setStep('mapping')}
                  className="bg-blue-600 hover:bg-blue-500 disabled:bg-slate-800 disabled:text-slate-500 disabled:cursor-not-allowed text-white px-5 py-2.5 rounded-lg text-sm font-medium transition-colors flex items-center gap-2"
                >
                  Next: Map Columns
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                  </svg>
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={uploading || !file || !name || previewing}
                  className="bg-blue-600 hover:bg-blue-500 disabled:bg-slate-800 disabled:text-slate-500 disabled:cursor-not-allowed text-white px-5 py-2.5 rounded-lg text-sm font-medium transition-colors flex items-center gap-2"
                >
                  {(uploading || previewing) && <Spinner />}
                  {uploading ? 'Uploading & parsing…' : previewing ? 'Analyzing…' : 'Upload'}
                </button>
              )}
            </>
          )}

          {/* ─── Step 2: column mapping ───────────────────────────────────────── */}
          {step === 'mapping' && preview && !isXes && (
            <div className="space-y-5">
              <p className="text-sm text-slate-400">
                Map your CSV columns to the required fields. Sample values are shown to help you pick the right one.
              </p>

              {/* Required */}
              <div className="space-y-3">
                <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-widest">Required fields</p>
                {REQUIRED_FIELDS.map(field => {
                  const conf    = confidence(mapping[field.key], field.key)
                  const samples = samplesFor(mapping[field.key])
                  return (
                    <div key={field.key} className="bg-slate-800/50 border border-slate-700/50 rounded-xl p-4">
                      <div className="flex items-start gap-4">
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-1">
                            <span className="text-sm font-medium">{field.label}</span>
                            <code className="text-xs text-slate-500 bg-slate-900 px-1.5 py-0.5 rounded">{field.key}</code>
                            <span className={`text-[10px] px-1.5 py-0.5 rounded-full border font-medium ${CONF_STYLE[conf]}`}>
                              {CONF_LABEL[conf]}
                            </span>
                          </div>
                          <p className="text-xs text-slate-500 mb-3">{field.hint}</p>
                          <select
                            value={mapping[field.key]}
                            onChange={(e) => setMapping(m => ({ ...m, [field.key]: e.target.value }))}
                            className="w-full bg-slate-800 border border-slate-600 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-blue-500 transition-colors"
                          >
                            <option value="">— Select a column —</option>
                            {preview.columns.map(col => (
                              <option key={col} value={col}>{col}</option>
                            ))}
                          </select>
                        </div>
                        {samples.length > 0 && (
                          <div className="shrink-0 pt-7">
                            <p className="text-[10px] text-slate-600 mb-1 text-right">Samples</p>
                            <div className="space-y-0.5">
                              {samples.map((v, i) => (
                                <div key={i} className="text-xs font-mono text-slate-400 bg-slate-900 px-2 py-0.5 rounded text-right max-w-[180px] truncate">
                                  {v}
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>

              {/* Optional */}
              <div className="space-y-3">
                <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-widest">Optional fields</p>
                {OPTIONAL_FIELDS.map(field => {
                  const conf    = mapping[field.key] ? confidence(mapping[field.key], field.key) : null
                  const samples = samplesFor(mapping[field.key])
                  return (
                    <div key={field.key} className="bg-slate-800/50 border border-slate-700/50 rounded-xl p-4">
                      <div className="flex items-start gap-4">
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-1">
                            <span className="text-sm font-medium">{field.label}</span>
                            <code className="text-xs text-slate-500 bg-slate-900 px-1.5 py-0.5 rounded">{field.key}</code>
                            {conf && (
                              <span className={`text-[10px] px-1.5 py-0.5 rounded-full border font-medium ${CONF_STYLE[conf]}`}>
                                {CONF_LABEL[conf]}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-500 mb-3">{field.hint}</p>
                          <select
                            value={mapping[field.key]}
                            onChange={(e) => setMapping(m => ({ ...m, [field.key]: e.target.value }))}
                            className="w-full bg-slate-800 border border-slate-600 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-blue-500 transition-colors"
                          >
                            <option value="">— Skip this field —</option>
                            {preview.columns.map(col => (
                              <option key={col} value={col}>{col}</option>
                            ))}
                          </select>
                        </div>
                        {samples.length > 0 && (
                          <div className="shrink-0 pt-7">
                            <p className="text-[10px] text-slate-600 mb-1 text-right">Samples</p>
                            <div className="space-y-0.5">
                              {samples.map((v, i) => (
                                <div key={i} className="text-xs font-mono text-slate-400 bg-slate-900 px-2 py-0.5 rounded text-right max-w-[180px] truncate">
                                  {v}
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>

              <ErrorMsg msg={error} />

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setStep('upload')}
                  className="px-4 py-2.5 rounded-lg text-sm text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition-colors"
                >
                  ← Back
                </button>
                <button
                  type="submit"
                  disabled={uploading || !requiredMapped}
                  className="bg-blue-600 hover:bg-blue-500 disabled:bg-slate-800 disabled:text-slate-500 disabled:cursor-not-allowed text-white px-5 py-2.5 rounded-lg text-sm font-medium transition-colors flex items-center gap-2"
                >
                  {uploading && <Spinner />}
                  {uploading ? 'Uploading & parsing…' : 'Upload Event Log'}
                </button>
                {!requiredMapped && (
                  <span className="text-xs text-slate-500">Map all 3 required fields to continue</span>
                )}
              </div>
            </div>
          )}
        </form>
      </div>

      {/* ── Logs list ───────────────────────────────────────────────────────── */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-base font-semibold">Event Logs ({logs.length})</h2>
          <button
            onClick={onRefresh}
            className="text-xs text-slate-400 hover:text-slate-200 flex items-center gap-1 transition-colors"
          >
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
            </svg>
            Refresh
          </button>
        </div>

        {logs.length === 0 ? (
          <div className="text-center py-16 text-slate-500 text-sm">
            No event logs yet. Upload your first one above.
          </div>
        ) : (
          <div className="space-y-2">
            {logs.map(log => (
              <div
                key={log.id}
                className="bg-slate-900 border border-slate-800 rounded-xl px-5 py-4 flex items-center gap-4 hover:border-slate-700 transition-colors"
              >
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-medium text-sm">{log.name}</span>
                    <span className={`text-xs px-2 py-0.5 rounded-full border ${STATUS_STYLE[log.status] ?? ''}`}>
                      {log.status}
                    </span>
                  </div>
                  {log.description && (
                    <p className="text-slate-400 text-xs mt-0.5 truncate">{log.description}</p>
                  )}
                  <div className="flex flex-wrap gap-3 mt-1.5 text-xs text-slate-500">
                    {log.case_count != null && <span>{log.case_count.toLocaleString()} cases</span>}
                    {log.row_count  != null && <span>{log.row_count.toLocaleString()} events</span>}
                    <span>{new Date(log.created_at).toLocaleString()}</span>
                    <span className="font-mono opacity-60">{log.id.slice(0, 8)}…</span>
                  </div>
                </div>
                <button
                  onClick={() => handleDelete(log.id, log.name)}
                  className="shrink-0 p-1.5 rounded-lg text-slate-500 hover:text-red-400 hover:bg-red-400/10 transition-colors"
                  title="Delete log"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                      d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                  </svg>
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
