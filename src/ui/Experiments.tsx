import { useMemo, useState } from 'react';
import { useApp } from '../state/store';
import { useWorldData } from '../scene/useWorldData';
import { STYLE, VIZ } from '../style/tokens';
import { EXPERIMENTS, experimentRead, experimentSeries, matchControls, type Experiment, type ExpRead } from '../data/experiments';
import { KPI_IDS, KPI_META, formatKpi, type KpiId } from '../data/rollup';
import { AREAS, LAYOUTS, FEATURES, CURATED_STORES, NO_FILTERS, filterCount, type StoreFilters } from '../data/stores';
import { can, roleById } from '../data/roles';
import { personFor } from '../data/people';
import { noise1 } from '../data/rng';
import { zoneById } from '../data/metrics';
import { Icon, Segmented, StatusMark, fmtInt } from './kit';
import { LineChart, Legend } from './viz';
import { PersonChip } from './Reach';

const unitOf = (k: KpiId) => (KPI_META[k].unit === '%' ? ' pts' : KPI_META[k].unit === 'n' ? '' : ` ${KPI_META[k].unit}`);
const signed = (n: number, d = 1) => `${n >= 0 ? '+' : '−'}${Math.abs(n).toFixed(d)}`;
const decimalsFor = (k: KpiId) => (KPI_META[k].unit === 's' ? 0 : KPI_META[k].unit === 'min' && KPI_META[k].warn < 10 ? 2 : 1);

function verdictLine(e: Experiment, r: ExpRead) {
  const meta = KPI_META[e.kpi];
  const d = decimalsFor(e.kpi);
  const move = `${meta.label.toLowerCase()} ${r.lift >= 0 ? 'rose' : 'fell'} by ${Math.abs(r.lift).toFixed(d)}${unitOf(e.kpi)} more in the test stores than in their matched controls`;
  if (r.verdict === 'Working') return `It is working: ${move}. The range of likely effects does not cross zero.`;
  if (r.verdict === 'Hurting') return `It is hurting: ${move}, the wrong direction for this measure.`;
  if (r.verdict === 'No clear effect') return `No clear effect: the gap between test and control is inside the noise.`;
  return `Too early to call: ${move} so far, but the range still includes zero. ${e.days - e.dayNow} days to run.`;
}

/** Secondary measures: small, deterministic side-effects so the guardrail table has something honest to say. */
function guardrails(e: Experiment) {
  return e.secondary.map((k) => {
    const meta = KPI_META[k];
    const span = Math.abs(meta.alert - meta.warn);
    const raw = (noise1(`${e.id}:g:${k}`) - 0.35) * span * 0.22;
    const lift = meta.better === 'high' ? raw : -raw;
    const moved = Math.abs(raw) > span * 0.06;
    return { k, meta, lift, moved, good: raw > 0 };
  });
}

function TestRow({ e, on, onClick }: { e: Experiment; on: boolean; onClick: () => void }) {
  const r = useMemo(() => experimentRead(e), [e]);
  return (
    <button onClick={onClick} aria-pressed={on} style={{ display: 'block', width: '100%', textAlign: 'left', background: on ? STYLE.surface : 'transparent', border: `1px solid ${on ? STYLE.ruleStrong : 'transparent'}`, borderRadius: 10, padding: '11px 13px', boxShadow: on ? STYLE.shadowSm : 'none' }}>
      <div style={{ fontSize: 14.5, fontWeight: 600, lineHeight: 1.25 }}>{e.name}</div>
      <div className="tnum" style={{ fontSize: 12.5, color: STYLE.textMuted, margin: '3px 0 0', display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
        <span>
          {e.status === 'Running' ? `Day ${e.dayNow} of ${e.days}` : e.status} · {KPI_META[e.kpi].short}
        </span>
        <span style={{ marginLeft: 'auto', color: STYLE.text, fontWeight: r.significant ? 600 : 400 }}>
          {signed(r.lift, decimalsFor(e.kpi))}
          {unitOf(e.kpi)} · {r.verdict}
        </span>
      </div>
    </button>
  );
}

function Detail({ e }: { e: Experiment }) {
  const roleId = useApp((s) => s.role);
  const flyIn = useApp((s) => s.flyIn);
  const send = useApp((s) => s.send);
  const openLens = useApp((s) => s.openLens);
  const series = useMemo(() => experimentSeries(e), [e]);
  const r = useMemo(() => experimentRead(e, series), [e, series]);
  const meta = KPI_META[e.kpi];
  const d = decimalsFor(e.kpi);
  const fmt = (n: number) => formatKpi(meta, n, d);
  const rails = useMemo(() => guardrails(e), [e]);
  const start = series.findIndex((p) => p.day === 0);
  const last = series[series.length - 1];
  const twin = CURATED_STORES.find((s) => (e.zoneId === 'checkout' || e.zoneId === 'seasonal' ? !s.features.inTarget : true)) ?? CURATED_STORES[0];
  const body = `${e.name}: ${verdictLine(e, r)}\n\nLift ${signed(r.lift, d)}${unitOf(e.kpi)} (95% range ${signed(r.lo, d)} to ${signed(r.hi, d)}), ${e.testN} test stores against ${e.controlN} matched controls, day ${e.dayNow} of ${e.days}.`;

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 14, flexWrap: 'wrap' }}>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div className="tnum" style={{ fontSize: 12.5, color: STYLE.textMuted }}>
            {e.status} · started {e.started} · {e.status === 'Running' ? `day ${e.dayNow} of ${e.days}` : `${e.days} days`}
          </div>
          <h2 style={{ fontSize: 24, fontWeight: 600, letterSpacing: '-0.02em', lineHeight: 1.2, margin: '2px 0 6px', maxWidth: 680 }}>{e.question}</h2>
          <p style={{ fontSize: 14.5, margin: 0, maxWidth: 680 }}>
            <span style={{ color: STYLE.textMuted }}>The change: </span>
            {e.change}
          </p>
        </div>
        <PersonChip person={e.owner} context={{ kpi: e.kpi, subject: `${e.name}: ${r.verdict.toLowerCase()}`, body, attach: 'test versus control chart' }} />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 18, margin: '20px 0 6px' }}>
        <div>
          <div style={{ fontSize: 12.5, color: STYLE.textMuted, display: 'flex', gap: 6, alignItems: 'center' }}>
            {r.verdict === 'Hurting' && <StatusMark status="act" size={7} />}
            Effect on {meta.short.toLowerCase()}
          </div>
          <div className="pnum" style={{ fontSize: 32, fontWeight: 600, letterSpacing: '-0.025em', lineHeight: 1.1 }}>
            {signed(r.lift, d)}
            <span style={{ fontSize: 18 }}>{unitOf(e.kpi)}</span>
          </div>
          <div className="tnum" style={{ fontSize: 11.5, color: STYLE.textMuted, marginTop: 2 }}>{signed(r.liftPct, 1)}% on a base of {fmt(e.base)}</div>
        </div>
        <div>
          <div style={{ fontSize: 12.5, color: STYLE.textMuted }}>Likely range</div>
          <div className="pnum" style={{ fontSize: 22, fontWeight: 600, letterSpacing: '-0.02em', lineHeight: 1.45 }}>
            {signed(r.lo, d)} to {signed(r.hi, d)}
          </div>
          <div style={{ fontSize: 11.5, color: STYLE.textMuted, marginTop: 2 }}>95 times in 100, the true effect is in here</div>
        </div>
        <div>
          <div style={{ fontSize: 12.5, color: STYLE.textMuted }}>Chance it is noise</div>
          <div className="pnum" style={{ fontSize: 22, fontWeight: 600, letterSpacing: '-0.02em', lineHeight: 1.45 }}>{r.p < 0.01 ? 'under 1%' : `${(r.p * 100).toFixed(0)}%`}</div>
          <div style={{ fontSize: 11.5, color: STYLE.textMuted, marginTop: 2 }}>called at under 5%, after a week</div>
        </div>
        <div>
          <div style={{ fontSize: 12.5, color: STYLE.textMuted }}>Stores</div>
          <div className="pnum" style={{ fontSize: 22, fontWeight: 600, letterSpacing: '-0.02em', lineHeight: 1.45 }}>
            {e.testN} test · {e.controlN} control
          </div>
          <div style={{ fontSize: 11.5, color: STYLE.textMuted, marginTop: 2 }}>{e.testLabel}</div>
        </div>
      </div>
      <p style={{ fontSize: 15.5, margin: '14px 0 16px', maxWidth: 760 }}>{verdictLine(e, r)}</p>

      <h3 style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 2 }}>{meta.label}, test against control</h3>
      <div style={{ fontSize: 12, color: STYLE.textMuted, marginBottom: 6 }}>Daily mean of each group. Before the change the two lines should sit together; the gap that opens afterwards is the effect.</div>
      <LineChart labels={series.map((p) => (p.day === 0 ? 'Start' : p.day % 7 === 0 ? `${p.day > 0 ? '+' : ''}${p.day} d` : `${p.day > 0 ? '+' : ''}${p.day}`))} series={[{ key: 'Control', values: series.map((p) => p.control), muted: true }, { key: 'Test', values: series.map((p) => p.test), color: VIZ.series1 }]} format={fmt} nowIndex={start} nowLabel="change starts" height={250} xEvery={7} />
      <div style={{ display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap', marginTop: 4 }}>
        <Legend items={[{ label: `Test stores, now ${fmt(last.test)}`, color: VIZ.series1, line: true }, { label: `Matched controls, now ${fmt(last.control)}`, color: VIZ.context, line: true }]} />
        <button className="btn ghost sm" style={{ marginLeft: 'auto' }} onClick={() => openLens({ kpi: e.kpi })}>
          <Icon name="chart" size={13} />
          {meta.short} across the estate
        </button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 28, marginTop: 22 }}>
        <div>
          <h3 style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 6 }}>Also watched</h3>
          <table className="tnum" style={{ width: '100%' }}>
            <tbody>
              {rails.map((g) => (
                <tr key={g.k}>
                  <td style={{ fontSize: 13.5, padding: '7px 0', borderTop: `1px solid ${STYLE.rule}` }}>{g.meta.label}</td>
                  <td style={{ fontSize: 13.5, padding: '7px 0 7px 10px', borderTop: `1px solid ${STYLE.rule}`, textAlign: 'right', fontWeight: 600, whiteSpace: 'nowrap' }}>
                    {signed(g.lift, decimalsFor(g.k))}
                    {unitOf(g.k)}
                  </td>
                  <td style={{ fontSize: 12.5, padding: '7px 0 7px 12px', borderTop: `1px solid ${STYLE.rule}`, color: STYLE.textMuted, whiteSpace: 'nowrap' }}>
                    <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                      {g.moved && !g.good && <StatusMark status="watch" size={7} />}
                      {!g.moved ? 'no real change' : g.good ? 'moved the right way' : 'moved the wrong way'}
                    </span>
                  </td>
                </tr>
              ))}
              <tr>
                <td style={{ fontSize: 13.5, padding: '7px 0', borderTop: `1px solid ${STYLE.rule}` }}>Gap before the change</td>
                <td style={{ fontSize: 13.5, padding: '7px 0 7px 10px', borderTop: `1px solid ${STYLE.rule}`, textAlign: 'right', fontWeight: 600, whiteSpace: 'nowrap' }}>
                  {signed(r.preGap, d)}
                  {unitOf(e.kpi)}
                </td>
                <td style={{ fontSize: 12.5, padding: '7px 0 7px 12px', borderTop: `1px solid ${STYLE.rule}`, color: STYLE.textMuted }}>groups were matched</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div>
          <h3 style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 6 }}>Next</h3>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button className="btn" onClick={() => flyIn(twin.id, { zoneId: e.zoneId })} title={`${zoneById(e.zoneId)?.name} at ${twin.name}`}>
              <Icon name="cube" size={14} />
              See it in a store
            </button>
            {can(roleId, 'runExperiments') && r.verdict === 'Working' && (
              <button className="btn primary" onClick={() => send({ to: personFor('merchLead'), channel: 'Task', subject: `Roll out: ${e.name}`, body: `${body}\n\nPlease scope a rollout to every store that fits "${e.testLabel}".`, kpi: e.kpi, attach: 'test read', due: 'Plan by Friday' })}>
                <Icon name="play" size={13} color="#fff" />
                Propose the rollout
              </button>
            )}
            {can(roleId, 'runExperiments') && r.verdict === 'Too early to call' && (
              <button className="btn" onClick={() => send({ to: e.owner, channel: 'Task', subject: `Extend two weeks: ${e.name}`, body: `${body}\n\nThe range still includes zero. Extend by 14 days and read again.`, kpi: e.kpi, due: 'Decide this week' })}>
                <Icon name="calendar" size={14} />
                Extend two weeks
              </button>
            )}
            {can(roleId, 'runExperiments') && (r.verdict === 'Hurting' || r.verdict === 'No clear effect') && (
              <button className="btn" onClick={() => send({ to: e.owner, channel: 'Task', subject: `Stop and restore: ${e.name}`, body: `${body}\n\nStop the test and restore the control set-up in the test stores.`, kpi: e.kpi, due: 'This week' })}>
                Stop the test
              </button>
            )}
          </div>
          {!can(roleId, 'runExperiments') && <p style={{ fontSize: 12.5, color: STYLE.textMuted, margin: '10px 0 0' }}>{roleById(roleId).label} can read tests and message the owner. Insights, merchandising, asset protection and pharmacy operations can start, extend and stop them.</p>}
        </div>
      </div>
    </div>
  );
}

/* ---------- new test ---------- */

function Builder({ onDone }: { onDone: () => void }) {
  const { nodes } = useWorldData();
  const send = useApp((s) => s.send);
  const [name, setName] = useState('');
  const [kpi, setKpi] = useState<KpiId>('lockedConv');
  const [filters, setFilters] = useState<StoreFilters>({ ...NO_FILTERS, area: ['Urban'] });
  const [size, setSize] = useState('80');
  const [weeks, setWeeks] = useState('4');
  const match = useMemo(() => matchControls(filters, kpi, nodes, Number(size)), [filters, kpi, nodes, size]);
  const meta = KPI_META[kpi];
  // Smallest effect this design would reliably see: spread across stores, shrunk by the pre-period and the run length.
  const mde = useMemo(() => {
    const byId = new Map(nodes.map((n) => [n.store.id, n.kpis[kpi]]));
    const vals = match.test.map((s) => byId.get(s.id) ?? NaN).filter((v) => !Number.isNaN(v));
    if (vals.length < 4) return NaN;
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    const sd = Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / vals.length);
    return 2.8 * sd * Math.sqrt(2 / vals.length) * 0.45 * Math.sqrt(4 / Number(weeks));
  }, [match, nodes, kpi, weeks]);
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const ready = name.trim().length > 2 && match.test.length >= 10 && match.control.length >= 10;
  const label: React.CSSProperties = { fontSize: 12.5, color: STYLE.textMuted, display: 'block', marginBottom: 5 };

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
        <h2 style={{ fontSize: 24, fontWeight: 600, letterSpacing: '-0.02em' }}>Set up a test</h2>
        <button className="btn ghost sm" style={{ marginLeft: 'auto' }} onClick={onDone}>
          Cancel
        </button>
      </div>
      <p style={{ fontSize: 14.5, margin: '4px 0 18px', maxWidth: 680 }}>Pick the stores that get the change. The twin pairs each one with a control in the same region and area type, nearest on today's level of the measure, and reads both groups every day on data it already collects.</p>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 32 }}>
        <div style={{ display: 'grid', gap: 16, alignContent: 'start' }}>
          <label>
            <span style={label}>What changes in the test stores</span>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Example: second pharmacy pickup window, 4 to 7pm" style={{ width: '100%', height: 38, padding: '0 11px', border: `1px solid ${STYLE.ruleStrong}`, borderRadius: 8, background: STYLE.surface, fontSize: 14.5 }} />
          </label>
          <label>
            <span style={label}>Measure to read</span>
            <select value={kpi} onChange={(e) => setKpi(e.target.value as KpiId)} style={{ width: '100%', height: 38, padding: '0 8px', border: `1px solid ${STYLE.ruleStrong}`, borderRadius: 8, background: STYLE.surface, fontSize: 14.5 }}>
              {KPI_IDS.map((k) => (
                <option key={k} value={k}>
                  {KPI_META[k].label}
                </option>
              ))}
            </select>
          </label>
          <div>
            <span style={label}>Test stores</span>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {AREAS.map((a) => (
                <button key={a} type="button" className={`chip ${filters.area.includes(a) ? 'on' : ''}`} aria-pressed={filters.area.includes(a)} onClick={() => setFilters({ ...filters, area: toggle(filters.area, a) })}>
                  {a}
                </button>
              ))}
              {LAYOUTS.map((l) => (
                <button key={l} type="button" className={`chip ${filters.layout.includes(l) ? 'on' : ''}`} aria-pressed={filters.layout.includes(l)} onClick={() => setFilters({ ...filters, layout: toggle(filters.layout, l) })}>
                  {l === 'N/S' ? 'N/S aisles' : 'Drive aisle'}
                </button>
              ))}
              {FEATURES.map((f) => (
                <button
                  key={f.key}
                  type="button"
                  className={`chip ${filters.features[f.key] ? 'on' : ''}`}
                  aria-pressed={!!filters.features[f.key]}
                  onClick={() => {
                    const next = { ...filters.features };
                    if (next[f.key]) delete next[f.key];
                    else next[f.key] = true;
                    setFilters({ ...filters, features: next });
                  }}
                >
                  {f.short}
                </button>
              ))}
            </div>
            {filterCount(filters) === 0 && <div style={{ fontSize: 12, color: STYLE.textMuted, marginTop: 6 }}>No filter: test and control are drawn from the whole estate.</div>}
          </div>
          <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap' }}>
            <div>
              <span style={label}>Test stores</span>
              <Segmented value={size} onChange={setSize} options={['40', '80', '120', '200'].map((x) => ({ id: x, label: x }))} />
            </div>
            <div>
              <span style={label}>Run for</span>
              <Segmented value={weeks} onChange={setWeeks} options={['2', '4', '6', '8'].map((x) => ({ id: x, label: `${x} weeks` }))} />
            </div>
          </div>
        </div>

        <div>
          <h3 style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 2 }}>The match</h3>
          <div className="tnum" style={{ fontSize: 12.5, color: STYLE.textMuted, marginBottom: 8 }}>
            {fmtInt(match.test.length)} test stores ({match.describe}) paired with {fmtInt(match.control.length)} controls
          </div>
          <table className="tnum" style={{ width: '100%' }}>
            <thead>
              <tr>
                <th style={{ fontSize: 12, fontWeight: 400, color: STYLE.textMuted, textAlign: 'left', paddingBottom: 6 }}>Before the change</th>
                <th style={{ fontSize: 12, fontWeight: 400, color: STYLE.textMuted, textAlign: 'right', paddingBottom: 6 }}>Test</th>
                <th style={{ fontSize: 12, fontWeight: 400, color: STYLE.textMuted, textAlign: 'right', paddingBottom: 6 }}>Control</th>
              </tr>
            </thead>
            <tbody>
              {match.balance.map((b) => {
                const off = Math.abs(b.test - b.control) > Math.max(1.5, Math.abs(b.control) * 0.06);
                return (
                  <tr key={b.label}>
                    <td style={{ fontSize: 13.5, padding: '7px 0', borderTop: `1px solid ${STYLE.rule}` }}>
                      <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                        {off && <StatusMark status="watch" size={7} />}
                        {b.label}
                      </span>
                    </td>
                    <td style={{ fontSize: 13.5, padding: '7px 0', borderTop: `1px solid ${STYLE.rule}`, textAlign: 'right' }}>{Number.isNaN(b.test) ? '—' : `${b.test.toFixed(1)}${b.unit}`}</td>
                    <td style={{ fontSize: 13.5, padding: '7px 0', borderTop: `1px solid ${STYLE.rule}`, textAlign: 'right' }}>{Number.isNaN(b.control) ? '—' : `${b.control.toFixed(1)}${b.unit}`}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p style={{ fontSize: 14.5, margin: '14px 0 0' }}>
            {Number.isNaN(mde) ? (
              'Too few stores report this measure in that selection. Widen the filter.'
            ) : (
              <>
                This design should detect a change of about{' '}
                <strong>
                  {mde.toFixed(decimalsFor(kpi))}
                  {unitOf(kpi)}
                </strong>{' '}
                in {meta.label.toLowerCase()} within {weeks} weeks. Smaller effects need more stores or more time.
              </>
            )}
          </p>
          <div style={{ display: 'flex', gap: 8, marginTop: 16, alignItems: 'center', flexWrap: 'wrap' }}>
            <button
              className="btn primary"
              disabled={!ready}
              onClick={() => {
                send({ to: personFor('insightsLead'), channel: 'Task', subject: `New test: ${name.trim()}`, body: `Measure: ${meta.label}. ${match.test.length} test stores (${match.describe}) against ${match.control.length} matched controls for ${weeks} weeks. Detects about ${mde.toFixed(decimalsFor(kpi))}${unitOf(kpi)}.\n\nPlease review the match and confirm the start date.`, kpi, attach: 'store lists and balance table', due: 'Review within 2 days' });
                onDone();
              }}
            >
              <Icon name="flask" size={14} color="#fff" />
              Send for review
            </button>
            {!ready && <span style={{ fontSize: 12.5, color: STYLE.textMuted }}>{name.trim().length <= 2 ? 'Describe the change to continue.' : 'At least 10 stores are needed on each side.'}</span>}
          </div>
        </div>
      </div>
    </div>
  );
}

export function Experiments() {
  const page = useApp((s) => s.page);
  const roleId = useApp((s) => s.role);
  const experimentId = useApp((s) => s.experimentId);
  const setExperiment = useApp((s) => s.setExperiment);
  const [building, setBuilding] = useState(false);
  if (page !== 'experiments') return null;
  const selected = EXPERIMENTS.find((e) => e.id === experimentId) ?? EXPERIMENTS[0];
  const running = EXPERIMENTS.filter((e) => e.status === 'Running').length;
  const allowed = can(roleId, 'runExperiments');

  return (
    <div className="scroll" style={{ position: 'fixed', top: 56, left: 0, right: 0, bottom: 0, background: STYLE.bg, zIndex: 40 }}>
      <div style={{ maxWidth: 1480, margin: '0 auto', padding: '22px 28px 56px' }}>
        <header style={{ display: 'flex', alignItems: 'flex-end', gap: 16, flexWrap: 'wrap' }}>
          <div>
            <div style={{ fontSize: 13, color: STYLE.textMuted }}>{roleById(roleId).label} view</div>
            <h1 style={{ fontSize: 30, fontWeight: 600, letterSpacing: '-0.025em', lineHeight: 1.15, margin: '2px 0 0' }}>Test versus control</h1>
            <div className="tnum" style={{ fontSize: 14, color: STYLE.textMuted, marginTop: 3, maxWidth: 720 }}>
              {running} running, {EXPERIMENTS.length - running} complete. Every store is already measured every day, so any change can be read against matched stores that did not get it.
            </div>
          </div>
          <button className="btn primary" style={{ marginLeft: 'auto' }} disabled={!allowed} title={allowed ? undefined : `${roleById(roleId).label} can read tests but not start them`} onClick={() => setBuilding(true)}>
            <Icon name="flask" size={14} color="#fff" />
            Set up a test
          </button>
        </header>

        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(280px, 340px) minmax(0, 1fr)', gap: 18, marginTop: 18, alignItems: 'start' }}>
          <nav aria-label="Tests" style={{ display: 'grid', gap: 4 }}>
            {EXPERIMENTS.map((e) => (
              <TestRow
                key={e.id}
                e={e}
                on={!building && e.id === selected.id}
                onClick={() => {
                  setBuilding(false);
                  setExperiment(e.id);
                }}
              />
            ))}
          </nav>
          <section className="card" style={{ padding: '20px 22px 20px', minWidth: 0 }}>
            {building ? <Builder onDone={() => setBuilding(false)} /> : <Detail e={selected} />}
          </section>
        </div>
      </div>
    </div>
  );
}
