import { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import { api } from '../api'

function formatDuration(seconds) {
  if (seconds == null || isNaN(seconds)) return '—'
  if (seconds < 60)    return `${Math.round(seconds)}s`
  if (seconds < 3600)  return `${Math.round(seconds / 60)}m`
  if (seconds < 86400) return `${(seconds / 3600).toFixed(1)}h`
  return `${(seconds / 86400).toFixed(1)}d`
}

function MetricCard({ label, value, sub, color = 'blue' }) {
  const textColor = { blue: 'text-blue-400', green: 'text-green-400', yellow: 'text-yellow-400', red: 'text-red-400' }[color]
  return (
    <div className="bg-slate-800 rounded-xl p-4">
      <p className="text-xs text-slate-400 mb-1">{label}</p>
      <p className={`text-2xl font-bold ${textColor}`}>{value}</p>
      {sub && <p className="text-xs text-slate-500 mt-0.5">{sub}</p>}
    </div>
  )
}

function FitnessBar({ value }) {
  const pct = Math.round((value ?? 0) * 100)
  const color = pct >= 80 ? 'bg-green-500' : pct >= 50 ? 'bg-yellow-500' : 'bg-red-500'
  return (
    <div className="flex items-center gap-2">
      <div className="w-20 bg-slate-700 rounded-full h-1.5">
        <div className={`h-1.5 rounded-full ${color}`} style={{ width: `${pct}%` }} />
      </div>
      <span className="text-xs text-slate-400">{pct}%</span>
    </div>
  )
}

// ── Zoomable / pannable SVG viewer (auto-fit on load) ───────────────────────

function SVGViewer({ svg, label, exportHref, exportName }) {
  const containerRef  = useRef()
  const naturalSize   = useRef(null)   // { w, h } in CSS px
  const [tf, setTf]   = useState({ scale: 1, x: 16, y: 16 })
  const [drag, setDrag] = useState(null)

  // Parse the SVG's natural dimensions (handles "pt" units from graphviz)
  const parsedSize = useMemo(() => {
    if (!svg) return null
    const parser = new DOMParser()
    const doc    = parser.parseFromString(svg, 'image/svg+xml')
    const el     = doc.querySelector('svg')
    if (!el) return null
    const wAttr = el.getAttribute('width')  || ''
    const hAttr = el.getAttribute('height') || ''
    let w = parseFloat(wAttr)
    let h = parseFloat(hAttr)
    const ptToPx = 96 / 72   // 1pt = 96/72 CSS px
    if (wAttr.includes('pt')) w *= ptToPx
    if (hAttr.includes('pt')) h *= ptToPx
    if (!w || !h) {
      const vb = (el.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number)
      if (vb.length >= 4) { w = vb[2] * ptToPx; h = vb[3] * ptToPx }
    }
    return (w && h) ? { w, h } : null
  }, [svg])

  // Auto-fit whenever SVG changes
  const fit = useCallback(() => {
    if (!naturalSize.current || !containerRef.current) return
    const { w, h } = naturalSize.current
    const { width: cw, height: ch } = containerRef.current.getBoundingClientRect()
    const scale = Math.min((cw - 48) / w, (ch - 48) / h)
    setTf({
      scale,
      x: Math.max(24, (cw - w * scale) / 2),
      y: Math.max(24, (ch - h * scale) / 2),
    })
  }, [])

  useEffect(() => {
    naturalSize.current = parsedSize
    // rAF ensures the container has been laid out before we measure
    requestAnimationFrame(fit)
  }, [parsedSize, fit])

  // Non-passive wheel → cursor-centred zoom
  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const onWheel = (e) => {
      e.preventDefault()
      const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12
      const rect   = el.getBoundingClientRect()
      const mx = e.clientX - rect.left
      const my = e.clientY - rect.top
      setTf(p => {
        const next = Math.min(12, Math.max(0.05, p.scale * factor))
        return {
          scale: next,
          x: mx - (mx - p.x) * (next / p.scale),
          y: my - (my - p.y) * (next / p.scale),
        }
      })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  const onMouseDown = (e) => {
    if (e.button !== 0) return
    e.preventDefault()
    setDrag({ sx: e.clientX, sy: e.clientY, ox: tf.x, oy: tf.y })
  }
  const onMouseMove = (e) => {
    if (!drag) return
    setTf(p => ({ ...p, x: drag.ox + e.clientX - drag.sx, y: drag.oy + e.clientY - drag.sy }))
  }
  const onMouseUp = () => setDrag(null)

  const zoom = (f) => setTf(p => ({ ...p, scale: Math.min(12, Math.max(0.05, p.scale * f)) }))

  return (
    <div className="space-y-2">
      {/* toolbar */}
      <div className="flex items-center gap-1.5 justify-between">
        {label && <span className="text-xs text-slate-400 truncate flex-1">{label}</span>}
        <div className="flex items-center gap-1 shrink-0 ml-auto">
          <button onClick={() => zoom(1.25)}
            className="w-7 h-7 flex items-center justify-center bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded text-slate-300 leading-none transition-colors"
          >+</button>
          <button onClick={fit}
            className="h-7 px-2.5 text-xs bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded text-slate-400 hover:text-slate-200 transition-colors"
            title="Fit diagram to window"
          >Fit</button>
          <span className="text-xs text-slate-500 tabular-nums w-9 text-center">
            {Math.round(tf.scale * 100)}%
          </span>
          <button onClick={() => zoom(1 / 1.25)}
            className="w-7 h-7 flex items-center justify-center bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded text-slate-300 leading-none transition-colors"
          >−</button>
          {exportHref && (
            <a href={exportHref} download={exportName ?? 'diagram.svg'}
              className="h-7 px-2.5 text-xs bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded text-slate-400 hover:text-slate-200 transition-colors flex items-center gap-1"
            >
              <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                  d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
              </svg>
              SVG
            </a>
          )}
        </div>
      </div>

      {/* canvas */}
      <div
        ref={containerRef}
        className={`bg-white rounded-xl overflow-hidden h-[70vh] max-h-[760px] min-h-[400px] select-none ${drag ? 'cursor-grabbing' : 'cursor-grab'}`}
        onMouseDown={onMouseDown}
        onMouseMove={onMouseMove}
        onMouseUp={onMouseUp}
        onMouseLeave={onMouseUp}
        onDoubleClick={fit}
      >
        <div
          style={{
            transform: `translate(${tf.x}px,${tf.y}px) scale(${tf.scale})`,
            transformOrigin: '0 0',
            display: 'inline-block',
            lineHeight: 0,
          }}
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      </div>
      <p className="text-[10px] text-slate-600 text-right">
        Scroll to zoom · Drag to pan · Double-click to fit
      </p>
    </div>
  )
}

// ── Case duration histogram ──────────────────────────────────────────────────

function DurationHistogram({ perCase }) {
  if (!perCase?.length) return null
  const vals = perCase.map(c => c.duration_seconds).filter(v => v != null && !isNaN(v)).sort((a, b) => a - b)
  if (!vals.length) return null

  const mn = vals[0], mx = vals[vals.length - 1]
  const BINS = Math.min(24, Math.max(5, Math.ceil(Math.sqrt(vals.length))))
  const step = (mx - mn) / BINS || 1
  const bins = Array.from({ length: BINS }, (_, i) => ({ lo: mn + i * step, hi: mn + (i + 1) * step, n: 0 }))
  for (const v of vals) { const i = Math.min(Math.floor((v - mn) / step), BINS - 1); bins[i].n++ }
  const peak = Math.max(...bins.map(b => b.n), 1)

  return (
    <div>
      <h4 className="text-xs font-medium text-slate-400 uppercase tracking-wide mb-3">
        Case Duration Distribution
        <span className="ml-2 normal-case text-slate-600">{vals.length} cases</span>
      </h4>
      <div className="flex items-end gap-px h-28 bg-slate-800/30 rounded-lg px-2 pt-2">
        {bins.map((b, i) => (
          <div
            key={i}
            className="flex-1 bg-blue-500/80 hover:bg-blue-400 rounded-t transition-colors cursor-default"
            style={{ height: b.n > 0 ? `${Math.max(4, (b.n / peak) * 100)}%` : 0 }}
            title={`${formatDuration(b.lo)} – ${formatDuration(b.hi)}: ${b.n} case${b.n !== 1 ? 's' : ''}`}
          />
        ))}
      </div>
      <div className="flex justify-between text-[10px] text-slate-600 mt-1 px-2">
        <span>{formatDuration(mn)}</span>
        <span>{formatDuration(mx)}</span>
      </div>
    </div>
  )
}

// ── Process Map result ───────────────────────────────────────────────────────

function ProcessMapResult({ result, jobId }) {
  const data    = result.result_data || {}
  const summary = data.summary       || {}
  const [view, setView] = useState('frequency')  // 'frequency' | 'performance'

  const hasPerfSvg = Boolean(data.performance_svg)
  const activeSvg  = view === 'performance' && hasPerfSvg ? data.performance_svg : data.frequency_svg

  const topActs  = data.top_activities || []
  const topFlows = data.top_flows      || []
  const maxActCount  = Math.max(...topActs.map(a => a.count), 1)
  const maxFlowCount = Math.max(...topFlows.map(f => f.frequency), 1)

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-6">
      {/* ── Header ─────────────────────────────────────────────────────── */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h3 className="font-semibold text-base">As-Is Process Map</h3>
          <p className="text-xs text-slate-500 mt-0.5">Directly-Follows Graph from event log</p>
        </div>
        <a href={api.exportUrl(jobId, result.id, 'json')} download="process_map.json"
          className="text-xs text-slate-400 hover:text-slate-200 transition-colors">
          Download JSON
        </a>
      </div>

      {/* ── Summary pills ──────────────────────────────────────────────── */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: 'Cases',       value: summary.total_cases?.toLocaleString()     ?? '—', color: 'text-blue-400' },
          { label: 'Events',      value: summary.total_events?.toLocaleString()    ?? '—', color: 'text-blue-400' },
          { label: 'Activities',  value: summary.unique_activities?.toLocaleString() ?? '—', color: 'text-purple-400' },
          { label: 'Connections', value: summary.unique_arcs?.toLocaleString()     ?? '—', color: 'text-indigo-400' },
        ].map(({ label, value, color }) => (
          <div key={label} className="bg-slate-800 rounded-xl p-4">
            <p className="text-xs text-slate-400 mb-1">{label}</p>
            <p className={`text-2xl font-bold ${color}`}>{value}</p>
          </div>
        ))}
      </div>

      {/* Avg case stats */}
      <div className="flex flex-wrap gap-4 text-sm text-slate-400">
        {summary.avg_case_length != null && (
          <span>Avg case length: <strong className="text-slate-200">{summary.avg_case_length} events</strong></span>
        )}
        {summary.avg_case_duration_seconds != null && (
          <span>Avg case duration: <strong className="text-slate-200">{formatDuration(summary.avg_case_duration_seconds)}</strong></span>
        )}
        {summary.median_case_duration_seconds != null && (
          <span>Median duration: <strong className="text-slate-200">{formatDuration(summary.median_case_duration_seconds)}</strong></span>
        )}
      </div>

      {/* ── View toggle ────────────────────────────────────────────────── */}
      <div className="flex items-center gap-1 bg-slate-800 rounded-lg p-1 w-fit">
        <button
          type="button"
          onClick={() => setView('frequency')}
          className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
            view === 'frequency' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          Frequency Map
        </button>
        <button
          type="button"
          onClick={() => setView('performance')}
          disabled={!hasPerfSvg}
          className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
            view === 'performance' && hasPerfSvg
              ? 'bg-orange-600 text-white'
              : hasPerfSvg
              ? 'text-slate-400 hover:text-slate-200'
              : 'text-slate-700 cursor-not-allowed'
          }`}
          title={!hasPerfSvg ? 'Performance SVG not available' : ''}
        >
          Time Map
        </button>
      </div>

      {/* ── Process map diagram ────────────────────────────────────────── */}
      {activeSvg ? (
        <SVGViewer
          svg={activeSvg}
          label={view === 'frequency' ? 'Frequency — arc labels show transition count' : 'Time — arc labels show mean duration'}
          exportHref={null}
        />
      ) : (
        <div className="bg-slate-800 rounded-xl p-8 text-center text-slate-500 text-sm">
          Diagram not available.
        </div>
      )}

      {/* ── Start / End activities ─────────────────────────────────────── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {[
          { label: 'Start Activities', acts: data.start_activities || {}, color: 'text-green-400 border-green-500/30 bg-green-500/10' },
          { label: 'End Activities',   acts: data.end_activities   || {}, color: 'text-red-400 border-red-500/30 bg-red-500/10' },
        ].map(({ label, acts, color }) => (
          <div key={label} className="bg-slate-800/50 border border-slate-700/50 rounded-xl p-4">
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">{label}</p>
            <div className="flex flex-wrap gap-1.5">
              {Object.entries(acts).sort((a, b) => b[1] - a[1]).map(([act, cnt]) => (
                <span key={act} className={`text-xs px-2 py-0.5 rounded-full border ${color}`}>
                  {act} <span className="opacity-60">×{cnt}</span>
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>

      {/* ── Activity frequency bars ────────────────────────────────────── */}
      {topActs.length > 0 && (
        <details className="group">
          <summary className="text-xs text-slate-500 hover:text-slate-300 cursor-pointer select-none list-none flex items-center gap-1 font-medium uppercase tracking-wide">
            <svg className="w-3 h-3 transition-transform group-open:rotate-90" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
            </svg>
            Activity Frequency ({topActs.length})
          </summary>
          <div className="mt-3 space-y-2">
            {topActs.slice(0, 20).map((item, i) => (
              <div key={i} className="flex items-center gap-3">
                <span className="text-xs text-slate-300 w-48 truncate shrink-0" title={item.activity}>{item.activity}</span>
                <div className="flex-1 bg-slate-800 rounded-full h-2">
                  <div className="bg-indigo-500 h-2 rounded-full" style={{ width: `${(item.count / maxActCount) * 100}%` }} />
                </div>
                <span className="text-xs text-slate-400 tabular-nums w-20 text-right shrink-0">
                  {item.count.toLocaleString()} <span className="text-slate-600">({item.pct}%)</span>
                </span>
              </div>
            ))}
          </div>
        </details>
      )}

      {/* ── Top flows ─────────────────────────────────────────────────── */}
      {topFlows.length > 0 && (
        <details className="group">
          <summary className="text-xs text-slate-500 hover:text-slate-300 cursor-pointer select-none list-none flex items-center gap-1 font-medium uppercase tracking-wide">
            <svg className="w-3 h-3 transition-transform group-open:rotate-90" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
            </svg>
            Top Flows ({topFlows.length} arcs)
          </summary>
          <div className="mt-3 space-y-1.5">
            {topFlows.slice(0, 20).map((arc, i) => (
              <div key={i} className="flex items-center gap-2 text-xs px-3 py-2 bg-slate-800 rounded-lg">
                <span className="text-slate-600 w-4 shrink-0 text-right">{i + 1}</span>
                <span className="truncate max-w-[150px] text-slate-300" title={arc.from}>{arc.from}</span>
                <svg className="w-3.5 h-3.5 text-slate-600 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7l5 5m0 0l-5 5m5-5H6" />
                </svg>
                <span className="truncate max-w-[150px] text-slate-300" title={arc.to}>{arc.to}</span>
                <div className="flex-1 bg-slate-700 rounded-full h-1 min-w-[30px]">
                  <div className="bg-indigo-400 h-1 rounded-full" style={{ width: `${(arc.frequency / maxFlowCount) * 100}%` }} />
                </div>
                <span className="tabular-nums text-slate-500 shrink-0 w-16 text-right">
                  {arc.frequency.toLocaleString()}×
                  {arc.avg_duration_seconds != null && (
                    <span className="ml-1 text-orange-400/70">{formatDuration(arc.avg_duration_seconds)}</span>
                  )}
                </span>
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  )
}

// ── Result renderers ─────────────────────────────────────────────────────────

function PetriNetResult({ result, jobId }) {
  const svg  = result.result_data?.svg
  const data = result.result_data || {}

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-5">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold">Petri Net</h3>
        <a
          href={api.exportUrl(jobId, result.id, 'json')}
          download="petri_net.json"
          className="text-xs text-slate-400 hover:text-slate-200 transition-colors"
        >
          Download JSON
        </a>
      </div>

      {/* Summary pills */}
      <div className="flex flex-wrap gap-2">
        {[
          ['Places',      data.places?.length      ?? 0, 'bg-purple-500/15 text-purple-300 border-purple-500/30'],
          ['Transitions', data.transitions?.length  ?? 0, 'bg-blue-500/15 text-blue-300 border-blue-500/30'],
          ['Arcs',        data.arcs?.length         ?? 0, 'bg-slate-700 text-slate-300 border-slate-600'],
        ].map(([label, val, style]) => (
          <span key={label} className={`text-xs px-3 py-1 rounded-full border ${style}`}>
            {val} {label}
          </span>
        ))}
      </div>

      {svg ? (
        <SVGViewer
          svg={svg}
          exportHref={api.exportUrl(jobId, result.id, 'svg')}
          exportName="petri_net.svg"
        />
      ) : (
        <div className="bg-slate-800 rounded-xl p-8 text-center text-slate-500 text-sm">
          SVG not available — download JSON to inspect the raw structure.
        </div>
      )}

      {/* Places / transitions detail table */}
      {data.transitions?.length > 0 && (
        <details className="group">
          <summary className="text-xs text-slate-500 hover:text-slate-300 cursor-pointer select-none list-none flex items-center gap-1">
            <svg className="w-3 h-3 transition-transform group-open:rotate-90" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
            </svg>
            Show transitions ({data.transitions.length})
          </summary>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {data.transitions.map((t, i) => (
              <span key={i} className={`text-xs px-2 py-0.5 rounded font-mono ${t.label ? 'bg-blue-500/10 text-blue-300' : 'bg-slate-800 text-slate-500'}`}>
                {t.label ?? `τ (${t.name})`}
              </span>
            ))}
          </div>
        </details>
      )}
    </div>
  )
}

function ConformanceResult({ result, jobId }) {
  const data      = result.result_data || {}
  const fitness   = data.average_fitness ?? 0
  const precision = data.precision       ?? 0
  const perCase   = data.per_case        || []
  const fitCount  = perCase.filter(c => c.is_fit).length

  const fitnessColor   = fitness   >= 0.8 ? 'green' : fitness   >= 0.5 ? 'yellow' : 'red'
  const precisionColor = precision >= 0.8 ? 'green' : precision >= 0.5 ? 'yellow' : 'red'

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-6">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold">Conformance Checking</h3>
        <a href={api.exportUrl(jobId, result.id, 'json')} download="conformance.json"
          className="text-xs text-slate-400 hover:text-slate-200 transition-colors">
          Download JSON
        </a>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <MetricCard
          label="Average Fitness"
          value={`${(fitness * 100).toFixed(1)}%`}
          sub={fitness >= 0.8 ? 'Good fit' : fitness >= 0.5 ? 'Partial fit' : 'Poor fit'}
          color={fitnessColor}
        />
        <MetricCard
          label="Precision"
          value={`${(precision * 100).toFixed(1)}%`}
          sub="Token-based replay"
          color={precisionColor}
        />
        <MetricCard
          label="Fitting Cases"
          value={`${fitCount} / ${perCase.length}`}
          sub={`${perCase.length > 0 ? ((fitCount / perCase.length) * 100).toFixed(0) : 0}% of traces`}
          color={fitCount / Math.max(perCase.length, 1) >= 0.8 ? 'green' : 'yellow'}
        />
      </div>

      {/* Visual fitness + precision gauge */}
      <div className="grid grid-cols-2 gap-4">
        {[['Fitness', fitness], ['Precision', precision]].map(([lbl, val]) => {
          const pct   = Math.round(val * 100)
          const color = pct >= 80 ? 'bg-green-500' : pct >= 50 ? 'bg-yellow-500' : 'bg-red-500'
          return (
            <div key={lbl} className="bg-slate-800 rounded-xl p-4">
              <div className="flex justify-between text-xs text-slate-400 mb-2">
                <span>{lbl}</span><span className="font-bold text-white">{pct}%</span>
              </div>
              <div className="w-full bg-slate-700 rounded-full h-3">
                <div className={`h-3 rounded-full ${color} transition-all`} style={{ width: `${pct}%` }} />
              </div>
            </div>
          )
        })}
      </div>

      {perCase.length > 0 && (
        <div>
          <h4 className="text-sm font-medium text-slate-300 mb-3">Per-Case Breakdown</h4>
          <div className="overflow-x-auto rounded-lg border border-slate-800">
            <table className="w-full text-sm">
              <thead className="bg-slate-800">
                <tr className="text-slate-400 text-xs uppercase tracking-wide">
                  <th className="text-left px-4 py-2.5">Case ID</th>
                  <th className="text-left px-4 py-2.5">Fitness</th>
                  <th className="text-left px-4 py-2.5">Fit</th>
                  <th className="text-left px-4 py-2.5">Missing</th>
                  <th className="text-left px-4 py-2.5">Remaining</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {perCase.slice(0, 25).map((c, i) => (
                  <tr key={i} className="hover:bg-slate-800/40 transition-colors">
                    <td className="px-4 py-2.5 font-mono text-xs text-slate-300">{c.case_id}</td>
                    <td className="px-4 py-2.5"><FitnessBar value={c.trace_fitness} /></td>
                    <td className="px-4 py-2.5">
                      {c.is_fit
                        ? <span className="text-green-400 font-medium text-xs">✓ Fit</span>
                        : <span className="text-red-400 text-xs">✗ Non-fit</span>}
                    </td>
                    <td className="px-4 py-2.5 text-slate-400 text-xs">{c.missing_tokens}</td>
                    <td className="px-4 py-2.5 text-slate-400 text-xs">{c.remaining_tokens}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {perCase.length > 25 && (
              <p className="text-slate-500 text-xs px-4 py-2 border-t border-slate-800">
                Showing 25 of {perCase.length} cases
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function PerformanceResult({ result, jobId }) {
  const data       = result.result_data || {}
  const dur        = data.case_duration        || {}
  const freq       = data.activity_frequency   || []
  const bottleneck = data.bottlenecks          || []
  const dfg        = data.directly_follows_graph || []
  const dfgSvg     = data.dfg_svg
  const maxCount   = Math.max(...freq.map(f => f.count), 1)
  const maxFlow    = Math.max(...dfg.map(d => d.frequency), 1)

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-8">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold">Performance Analysis</h3>
        <a href={api.exportUrl(jobId, result.id, 'json')} download="performance.json"
          className="text-xs text-slate-400 hover:text-slate-200 transition-colors">
          Download JSON
        </a>
      </div>

      {/* ── Case duration KPIs ─────────────────────────────────────────────── */}
      <div>
        <h4 className="text-xs font-medium text-slate-400 uppercase tracking-wide mb-3">Case Duration</h4>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <MetricCard label="Mean"   value={formatDuration(dur.mean_seconds)}   color="blue" />
          <MetricCard label="Median" value={formatDuration(dur.median_seconds)} color="blue" />
          <MetricCard label="Min"    value={formatDuration(dur.min_seconds)}    color="green" />
          <MetricCard label="Max"    value={formatDuration(dur.max_seconds)}    color="red" />
        </div>
      </div>

      {/* ── Case duration histogram ────────────────────────────────────────── */}
      <DurationHistogram perCase={dur.per_case} />

      {/* ── DFG diagram ───────────────────────────────────────────────────── */}
      {dfgSvg ? (
        <div>
          <h4 className="text-xs font-medium text-slate-400 uppercase tracking-wide mb-3">
            Directly-Follows Graph
          </h4>
          <SVGViewer svg={dfgSvg} label="" exportHref={null} />
        </div>
      ) : dfg.length > 0 && (
        <div>
          <h4 className="text-xs font-medium text-slate-400 uppercase tracking-wide mb-3">
            Directly-Follows Graph
            <span className="ml-2 normal-case text-slate-600">(SVG not generated — re-run analysis to get the diagram)</span>
          </h4>
          {/* Fallback: arc frequency heatmap */}
          <div className="space-y-1.5">
            {dfg.slice(0, 15).map((arc, i) => (
              <div key={i} className="flex items-center gap-2 text-sm">
                <span className="text-slate-500 text-xs w-4 text-right shrink-0">{i + 1}</span>
                <span className="truncate max-w-[140px] text-slate-300 text-xs shrink-0" title={arc.from}>{arc.from}</span>
                <svg className="w-3.5 h-3.5 text-slate-600 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7l5 5m0 0l-5 5m5-5H6" />
                </svg>
                <span className="truncate max-w-[140px] text-slate-300 text-xs shrink-0" title={arc.to}>{arc.to}</span>
                <div className="flex-1 bg-slate-800 rounded-full h-1.5 min-w-[40px]">
                  <div className="bg-indigo-500 h-1.5 rounded-full" style={{ width: `${(arc.frequency / maxFlow) * 100}%` }} />
                </div>
                <span className="text-slate-500 text-xs tabular-nums shrink-0 w-10 text-right">{arc.frequency.toLocaleString()}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── Activity frequency ─────────────────────────────────────────────── */}
      {freq.length > 0 && (
        <div>
          <h4 className="text-xs font-medium text-slate-400 uppercase tracking-wide mb-3">
            Activity Frequency
          </h4>
          <div className="space-y-2">
            {freq.slice(0, 15).map((item, i) => (
              <div key={i} className="flex items-center gap-3 text-sm">
                <span className="text-slate-300 text-xs shrink-0 w-48 truncate" title={item.activity}>
                  {item.activity}
                </span>
                <div className="flex-1 bg-slate-800 rounded-full h-2.5">
                  <div className="bg-blue-500 h-2.5 rounded-full transition-all" style={{ width: `${(item.count / maxCount) * 100}%` }} />
                </div>
                <span className="text-slate-400 text-xs w-12 text-right tabular-nums">{item.count.toLocaleString()}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── Bottlenecks ────────────────────────────────────────────────────── */}
      {bottleneck.length > 0 && (
        <div>
          <h4 className="text-xs font-medium text-slate-400 uppercase tracking-wide mb-3">
            Potential Bottlenecks
            <span className="ml-2 normal-case text-slate-600">top 20% avg wait time</span>
          </h4>
          <div className="space-y-2">
            {bottleneck.map((b, i) => (
              <div key={i} className="flex items-center justify-between px-4 py-3 bg-red-500/8 border border-red-500/20 rounded-xl">
                <div className="flex items-center gap-2">
                  <span className="text-red-400/60 text-xs font-bold w-4">{i + 1}</span>
                  <span className="text-slate-200 text-sm">{b.activity}</span>
                </div>
                <span className="text-red-400 text-xs font-medium shrink-0">
                  avg wait {formatDuration(b.avg_wait_seconds)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

// ── Main Results component ───────────────────────────────────────────────────

export default function Results({ logs }) {
  const [jobs, setJobs]               = useState([])
  const [selectedJobId, setSelectedJobId] = useState('')
  const [results, setResults]         = useState([])
  const [loading, setLoading]         = useState(false)
  const [error, setError]             = useState('')

  const loadJobs = useCallback(async () => {
    try {
      const data = await api.getJobs()
      setJobs(data.filter(j => j.status === 'completed'))
    } catch (e) { console.error(e) }
  }, [])

  useEffect(() => {
    loadJobs()
    const id = setInterval(loadJobs, 5000)
    return () => clearInterval(id)
  }, [loadJobs])

  useEffect(() => {
    if (!selectedJobId) { setResults([]); return }
    setLoading(true)
    setError('')
    api.getJobResults(selectedJobId)
      .then(setResults)
      .catch(err => setError(err.message))
      .finally(() => setLoading(false))
  }, [selectedJobId])

  return (
    <div className="space-y-6">
      {/* Job selector */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-6">
        <h2 className="text-base font-semibold mb-4">Select Result</h2>
        {jobs.length === 0 ? (
          <p className="text-slate-500 text-sm">No completed jobs yet. Run an analysis first.</p>
        ) : (
          <select
            value={selectedJobId}
            onChange={(e) => setSelectedJobId(e.target.value)}
            className="w-full bg-slate-800 border border-slate-700 rounded-lg px-4 py-2.5 text-sm focus:outline-none focus:border-blue-500 transition-colors"
          >
            <option value="">Choose a completed job…</option>
            {jobs.map(job => {
              const log = logs.find(l => l.id === job.event_log_id)
              return (
                <option key={job.id} value={job.id}>
                  {job.analysis_type.replace(/_/g, ' ')}  —  {log?.name ?? 'unknown'}  ({new Date(job.created_at).toLocaleString()})
                </option>
              )
            })}
          </select>
        )}
      </div>

      {loading && (
        <div className="text-center py-16 text-slate-400 flex flex-col items-center gap-3">
          <svg className="w-6 h-6 animate-spin" fill="none" viewBox="0 0 24 24">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
          </svg>
          Loading results…
        </div>
      )}

      {error && (
        <div className="bg-red-500/10 border border-red-500/30 rounded-xl p-4 text-red-400 text-sm">{error}</div>
      )}

      {!loading && results.map(result => {
        if (result.result_type === 'process_map') return <ProcessMapResult  key={result.id} result={result} jobId={selectedJobId} />
        if (result.result_type === 'petri_net')   return <PetriNetResult    key={result.id} result={result} jobId={selectedJobId} />
        if (result.result_type === 'conformance') return <ConformanceResult  key={result.id} result={result} jobId={selectedJobId} />
        if (result.result_type === 'performance') return <PerformanceResult  key={result.id} result={result} jobId={selectedJobId} />
        return null
      })}
    </div>
  )
}
