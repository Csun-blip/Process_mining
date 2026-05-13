const LOGS    = '/api/logs'
const JOBS    = '/api/jobs'
const RESULTS = '/api/results'
const AI      = '/api/ai'

async function request(url, options = {}) {
  const res = await fetch(url, options)
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: res.statusText }))
    throw new Error(err.detail || 'Request failed')
  }
  return res.status === 204 ? null : res.json()
}

export const api = {
  // ── Event logs ──────────────────────────────────────────────────────────
  getLogs:    ()      => request(`${LOGS}/`),
  previewLog: (file)  => { const fd = new FormData(); fd.append('file', file); return request(`${LOGS}/preview`, { method: 'POST', body: fd }) },
  uploadLog:  (fd)    => request(`${LOGS}/`, { method: 'POST', body: fd }),
  deleteLog:  (id)    => request(`${LOGS}/${id}`, { method: 'DELETE' }),

  // ── Analysis jobs ────────────────────────────────────────────────────────
  getJobs:   (logId)  => request(`${JOBS}/${logId ? `?event_log_id=${logId}` : ''}`),
  createJob: (body)   => request(`${JOBS}/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }),
  cancelJob: (id)     => request(`${JOBS}/${id}`, { method: 'DELETE' }),

  // ── Results ──────────────────────────────────────────────────────────────
  getJobStatus:  (id)            => request(`${RESULTS}/jobs/${id}`),
  getJobResults: (id)            => request(`${RESULTS}/jobs/${id}/results`),
  getLogJobs:    (logId)         => request(`${RESULTS}/logs/${logId}/jobs`),
  exportUrl:     (jobId, resId, fmt) =>
    `${RESULTS}/jobs/${jobId}/results/${resId}/export?format=${fmt}`,

  // ── AI assistant (SSE streaming) ─────────────────────────────────────────
  chatStream: async ({ messages, event_log_id, job_id }, onDelta, onDone, onError) => {
    try {
      const res = await fetch(`${AI}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages, event_log_id, job_id }),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({ detail: res.statusText }))
        onError(err.detail || 'Request failed')
        return
      }
      const reader  = res.body.getReader()
      const decoder = new TextDecoder()
      let buf = ''
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buf += decoder.decode(value, { stream: true })
        const lines = buf.split('\n')
        buf = lines.pop()
        for (const line of lines) {
          if (!line.startsWith('data: ')) continue
          try {
            const evt = JSON.parse(line.slice(6))
            if (evt.type === 'delta') onDelta(evt.text)
            else if (evt.type === 'done') onDone()
            else if (evt.type === 'error') onError(evt.text)
          } catch {}
        }
      }
    } catch (e) {
      onError(e.message)
    }
  },
}
