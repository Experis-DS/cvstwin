import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../state/store';
import { useScope } from '../scene/useWorldData';
import { STYLE, ACCENT, VIZ } from '../style/tokens';
import { KPI_IDS, KPI_META, readKpi, formatKpi, severity, type KpiId, type StoreNode } from '../data/rollup';
import { runQuery, parseAsk, validateSpec, schemaForAgent, SUGGESTED_ASKS, DIM_LABEL, WINDOW_LABEL, type ChartSpec, type Filters } from '../data/dataset';
import { describeFilters, ESTATE_TOTAL } from '../data/stores';
import { can, type RoleDef, type Scope } from '../data/roles';
import { rankOf, zoneForKpi } from '../data/links';
import { fmtHour } from '../data/metrics';
import { chainFor } from '../data/people';
import { fetchViz } from '../ai/client';
import { Icon, StatusMark, fmtInt } from './kit';
import { Heatmap, LineChart, RankedRows, Empty } from './viz';
import { FilterChips, goToScope } from './Chrome';
import { KpiTile, useTrends } from './RightRail';
import { LensNumber } from './Lens';
import { PersonChip, ownerOfArea } from './Reach';
import { Card, LockedSection, StockSection, WaitSection, TrafficSection, SignageSection, EngagementSection, ResetsSection, ConditionsSection, TestsSection, StoreTypesSection, AroundSection, type Slice } from './DashSections';

function download(name: string, rows: (string | number)[][]) {
  const csv = rows.map((r) => r.map((c) => (typeof c === 'string' && /[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',')).join('\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 500);
}

const scopeFilters = (scope: Scope): Filters => (scope.kind === 'store' ? { store: [scope.storeId!] } : scope.kind === 'district' ? { district: [scope.district!] } : scope.kind === 'region' ? { region: [scope.region!] } : {});

/* ---------- ask ---------- */

interface Answer {
  q: string;
  spec: ChartSpec;
  note?: string;
}

function AnswerCard({ answer, nodes, onClose }: { answer: Answer; nodes: StoreNode[]; onClose: () => void }) {
  const scenarios = useApp((s) => s.scenarios);
  const flyIn = useApp((s) => s.flyIn);
  const openReach = useApp((s) => s.openReach);
  const say = useApp((s) => s.say);
  const roleId = useApp((s) => s.role);
  const { spec } = answer;
  const meta = KPI_META[spec.metric];
  const res = useMemo(() => runQuery(spec, scenarios, nodes), [spec, scenarios, nodes]);
  const [pick, setPick] = useState(0);
  useEffect(() => setPick(0), [spec]);
  const fmt = (n: number) => formatKpi(meta, n);
  const estate = spec.filters?.estate ? describeFilters(spec.filters.estate) : '';
  const where = [spec.filters?.region?.join(', '), spec.filters?.market?.join(', '), spec.filters?.district?.join(', '), estate].filter(Boolean).join(' · ');
  const how = `${meta.label} · ${spec.chart === 'line' ? `daily${spec.series ? `, by ${DIM_LABEL[spec.series].toLowerCase()}` : ''}` : `by ${DIM_LABEL[spec.groupBy].toLowerCase()}`} · ${WINDOW_LABEL[spec.chart === 'line' && spec.window === 'today' ? '7d' : spec.window].toLowerCase()} · ${fmtInt(res.storeCount)} stores${where ? ` · ${where}` : ''}`;

  // One sentence that says what the chart says.
  let read = '';
  if (res.rows.length) {
    const first = res.rows[0];
    const past = res.rows.filter((r) => severity(meta, r.value) > 0).length;
    read = `${first.label} is ${spec.sort && ((spec.sort === 'asc') !== (meta.better === 'high')) ? 'best' : 'furthest off'} at ${fmt(first.value)}. ${past} of ${res.rows.length} shown ${past === 1 ? 'is' : 'are'} past the ${fmt(meta.warn)} line.`;
  } else if (res.series.length) {
    const s = res.series[Math.min(pick, res.series.length - 1)];
    const vals = s.points.map((p) => p.value).filter((v) => !Number.isNaN(v));
    if (vals.length > 1) {
      const d = vals[vals.length - 1] - vals[0];
      read = `${s.key} moved from ${fmt(vals[0])} to ${fmt(vals[vals.length - 1])} over ${vals.length} days, ${Math.abs(d) < Math.abs(meta.alert - meta.warn) * 0.05 ? 'roughly flat' : (d > 0) === (meta.better === 'high') ? 'improving' : 'getting worse'}.`;
    }
  }

  const csv = (): (string | number)[][] => {
    if (res.rows.length) return [[DIM_LABEL[spec.groupBy], meta.label, 'Stores'], ...res.rows.map((r) => [r.label, Number(r.value.toFixed(2)), r.stores])];
    if (res.series.length) return [['Day', ...res.series.map((s) => s.key)], ...res.series[0].points.map((p, i) => [p.label, ...res.series.map((s) => Number(s.points[i].value.toFixed(2)))])];
    return [['Row', 'Column', meta.label], ...res.heat.cells.map((c) => [c.row, c.col, Number(c.value.toFixed(2))])];
  };

  return (
    <section className="card rise" style={{ padding: '16px 18px 18px', marginTop: 12, borderColor: STYLE.ruleStrong }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
        <h2 style={{ fontSize: 17, fontWeight: 600, letterSpacing: '-0.01em' }}>{spec.title || meta.label}</h2>
        <span style={{ marginLeft: 'auto', display: 'inline-flex', gap: 6 }}>
          <button className="btn sm" onClick={() => openReach({ person: ownerOfArea(meta.area), context: { kpi: spec.metric, subject: spec.title || meta.label, body: `${read}\n\n(${how})`, attach: 'this chart' } })}>
            <Icon name="chat" size={13} />
            Send to the owner
          </button>
          {can(roleId, 'export') && (
            <button className="btn sm" onClick={() => { download(`${spec.metric}-${spec.groupBy}.csv`, csv()); say('Exported as CSV'); }}>
              <Icon name="download" size={13} />
              Export
            </button>
          )}
          <button className="btn ghost sm" onClick={onClose} aria-label="Close answer">
            <Icon name="close" size={14} />
          </button>
        </span>
      </div>
      <div style={{ fontSize: 12.5, color: STYLE.textMuted, margin: '2px 0 10px' }}>{how}</div>
      {read && <p style={{ fontSize: 15, margin: '0 0 12px', maxWidth: 760 }}>{read}</p>}

      {spec.chart === 'line' || spec.groupBy === 'day' ? (
        res.series.length ? (
          <>
            {res.series.length > 1 && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
                {res.series.map((s, i) => (
                  <button key={s.key} className={`chip ${i === pick ? 'on' : ''}`} aria-pressed={i === pick} onClick={() => setPick(i)}>
                    {s.key}
                  </button>
                ))}
              </div>
            )}
            <LineChart labels={res.series[0].points.map((p) => p.label)} series={[...res.series.filter((_, i) => i !== Math.min(pick, res.series.length - 1)).map((s) => ({ key: s.key, values: s.points.map((p) => p.value), muted: true })), { key: res.series[Math.min(pick, res.series.length - 1)].key, values: res.series[Math.min(pick, res.series.length - 1)].points.map((p) => p.value), color: VIZ.series1 }]} format={fmt} target={{ value: meta.warn, label: `${meta.better === 'high' ? 'floor' : 'limit'} ${fmt(meta.warn)}` }} height={220} />
          </>
        ) : (
          <Empty text="No stores match that question. Loosen a filter and ask again." />
        )
      ) : spec.chart === 'heatmap' ? (
        res.heat.rows.length ? (
          <Heatmap rows={res.heat.rows} cols={res.heat.cols} value={(r, c) => res.heat.cells.find((x) => x.row === res.heat.rows[r] && x.col === res.heat.cols[c])?.value ?? NaN} format={fmt} labelWidth={150} cellH={24} darkIs={meta.better === 'high' ? 'less' : 'more'} colEvery={res.heat.cols.length > 12 ? 3 : 1} unitNote={`darker is ${meta.better === 'high' ? 'lower' : 'higher'}, the side that needs attention`} />
        ) : (
          <Empty text="No stores match that question. Loosen a filter and ask again." />
        )
      ) : res.rows.length ? (
        spec.chart === 'table' ? (
          <table className="tnum" style={{ width: '100%', maxWidth: 720 }}>
            <thead>
              <tr>
                <th style={{ fontSize: 12, fontWeight: 400, color: STYLE.textMuted, textAlign: 'left', paddingBottom: 6 }}>{DIM_LABEL[spec.groupBy]}</th>
                <th style={{ fontSize: 12, fontWeight: 400, color: STYLE.textMuted, textAlign: 'right', paddingBottom: 6 }}>{meta.short}</th>
                <th style={{ fontSize: 12, fontWeight: 400, color: STYLE.textMuted, textAlign: 'right', paddingBottom: 6 }}>Stores</th>
              </tr>
            </thead>
            <tbody>
              {res.rows.map((r) => (
                <tr key={r.key}>
                  <td style={{ fontSize: 13.5, padding: '7px 0', borderTop: `1px solid ${STYLE.rule}` }}>
                    {r.storeId ? (
                      <button className="linkish" style={{ textDecoration: 'none', fontSize: 13.5 }} onClick={() => flyIn(r.storeId!, { zoneId: zoneForKpi(spec.metric) })}>
                        {r.label}
                      </button>
                    ) : (
                      r.label
                    )}
                  </td>
                  <td style={{ fontSize: 13.5, textAlign: 'right', padding: '7px 0', borderTop: `1px solid ${STYLE.rule}`, fontWeight: 600 }}>
                    <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                      {severity(meta, r.value) > 0 && <StatusMark status={severity(meta, r.value) >= 1 ? 'act' : 'watch'} size={7} />}
                      {fmt(r.value)}
                    </span>
                  </td>
                  <td style={{ fontSize: 13.5, textAlign: 'right', padding: '7px 0', borderTop: `1px solid ${STYLE.rule}` }}>{fmtInt(r.stores)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div style={{ maxWidth: 860 }}>
            <RankedRows rows={res.rows.slice(0, spec.limit ?? 14).map((r) => ({ key: r.key, label: r.label, value: r.value, sub: r.storeId ? r.rankNote : `${fmtInt(r.stores)} stores`, flagged: severity(meta, r.value) > 0, highlight: r.highlight, onClick: r.storeId ? () => flyIn(r.storeId!, { zoneId: zoneForKpi(spec.metric) }) : undefined }))} format={fmt} target={meta.target} labelWidth={200} />
            {res.rows.length > (spec.limit ?? 14) && <div style={{ fontSize: 12, color: STYLE.textMuted, marginTop: 6 }}>{spec.limit ?? 14} of {res.rows.length} shown, furthest off first. Export for the rest.</div>}
          </div>
        )
      ) : (
        <Empty text="No stores match that question. Loosen a filter and ask again." />
      )}
      {answer.note && <div style={{ fontSize: 12.5, color: STYLE.textMuted, marginTop: 10 }}>{answer.note}</div>}
    </section>
  );
}

function AskBar({ role, scope, nodes }: { role: RoleDef; scope: Scope; nodes: StoreNode[] }) {
  const scenarios = useApp((s) => s.scenarios);
  const filters = useApp((s) => s.filters);
  const [q, setQ] = useState('');
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);
  const base = useMemo<ChartSpec>(() => ({ title: '', chart: 'bar', metric: role.focus[0], groupBy: scope.kind === 'estate' ? 'region' : scope.kind === 'region' ? 'district' : 'store', filters: { ...scopeFilters(scope), estate: filters }, window: 'today' }), [role, scope, filters]);

  // A new seat is a new conversation.
  useEffect(() => {
    setAnswer(null);
    setQ('');
  }, [role.id]);

  const ask = (text: string) => {
    const question = text.trim();
    if (!question) return;
    setQ(question);
    const local = parseAsk(question, base);
    local.filters = { ...local.filters, ...scopeFilters(scope) };
    const id = ++seq.current;
    local.title = local.title.charAt(0).toUpperCase() + local.title.slice(1);
    setAnswer({ q: question, spec: local });
    setBusy(true);
    fetchViz(question, schemaForAgent(), { seat: role.label, scope: scope.label }, scenarios)
      .then((a) => {
        if (!a || id !== seq.current) return;
        const v = validateSpec(a.spec, local);
        setAnswer({ q: question, spec: { ...v, filters: { ...v.filters, ...scopeFilters(scope) } }, note: a.narrative || undefined });
      })
      .finally(() => {
        if (id === seq.current) setBusy(false);
      });
  };

  return (
    <div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask(q);
        }}
        className="card"
        style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '0 6px 0 14px', height: 48, borderColor: STYLE.ruleStrong, boxShadow: STYLE.shadowSm }}
      >
        <Icon name="search" size={17} color={STYLE.textMuted} />
        <input value={q} onChange={(e) => setQ(e.target.value)} aria-label="Ask a question about these stores" placeholder={`Ask about ${scope.kind === 'estate' ? `all ${fmtInt(ESTATE_TOTAL)} stores` : scope.label}: a measure, a cut, a time span`} style={{ flex: 1, border: 'none', outline: 'none', background: 'transparent', fontSize: 15.5, minWidth: 0 }} />
        <button type="submit" className="btn primary" disabled={!q.trim()}>
          {busy ? 'Reading…' : 'Chart it'}
        </button>
      </form>
      {!answer && (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
          {SUGGESTED_ASKS.slice(0, scope.kind === 'store' ? 0 : 5).map((s) => (
            <button key={s} className="chip" onClick={() => ask(s)}>
              {s}
            </button>
          ))}
        </div>
      )}
      {answer && <AnswerCard answer={answer} nodes={nodes} onClose={() => setAnswer(null)} />}
    </div>
  );
}

/* ---------- one store against its peers ---------- */

function StandingSection({ slice, nodes }: { slice: Slice; nodes: StoreNode[] }) {
  const flyIn = useApp((s) => s.flyIn);
  const me = slice.view[0];
  const kpis: KpiId[] = ['lockedResp', 'lockedConv', 'osa', 'signage', 'waitFront', 'waitRx', 'timeInStore', 'clean'];
  const rows = kpis.map((k) => ({ k, d: rankOf(nodes, me.store.id, k, 'district'), m: rankOf(nodes, me.store.id, k, 'market') })).filter((r) => r.d);
  const th: React.CSSProperties = { fontSize: 12, fontWeight: 400, color: STYLE.textMuted, textAlign: 'right', padding: '0 0 6px 10px' };
  const td: React.CSSProperties = { fontSize: 13.5, textAlign: 'right', padding: '7px 0 7px 10px', borderTop: `1px solid ${STYLE.rule}` };
  return (
    <Card id="types" title="Where this store stands" priority={`Against ${me.store.district} and the ${me.store.market} market`} span={7}>
      <table className="tnum" style={{ width: '100%' }}>
        <thead>
          <tr>
            <th style={{ ...th, textAlign: 'left', paddingLeft: 0 }}>Measure</th>
            <th style={th}>Now</th>
            <th style={th}>In the district</th>
            <th style={th}>In the market</th>
            <th style={th} />
          </tr>
        </thead>
        <tbody>
          {rows.map(({ k, d, m }) => {
            const meta = KPI_META[k];
            const bottom = d!.rank > d!.of * 0.75;
            return (
              <tr key={k}>
                <td style={{ ...td, textAlign: 'left', paddingLeft: 0 }}>{meta.label}</td>
                <td style={{ ...td, fontWeight: 600 }}>
                  <LensNumber target={{ kpi: k, storeId: me.store.id }}>{formatKpi(meta, d!.value)}</LensNumber>
                </td>
                <td style={td}>
                  <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                    {bottom && <span title="Bottom quarter of the district" style={{ width: 7, height: 7, borderRadius: 2, background: ACCENT }} />}
                    {d!.rank} of {d!.of}
                  </span>
                </td>
                <td style={td}>{m ? `${m.rank} of ${m.of}` : '—'}</td>
                <td style={td}>
                  <button className="btn ghost sm" onClick={() => flyIn(me.store.id, { zoneId: zoneForKpi(k) })}>
                    Show me
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 14 }}>
        {chainFor(me.store)
          .slice(0, 4)
          .map((p) => (
            <PersonChip key={p.id} person={p} context={{ storeId: me.store.id, subject: `${me.store.name} today`, body: `A note on ${me.store.name} #${me.store.number} as of ${fmtHour(slice.hour)}.` }} />
          ))}
      </div>
    </Card>
  );
}

/* ---------- page ---------- */

const JUMPS: [string, string][] = [
  ['locked', 'Locked cases'],
  ['stock', 'Out-of-stocks'],
  ['waits', 'Wait times'],
  ['traffic', 'Traffic'],
  ['signage', 'Signage'],
  ['engagement', 'Categories'],
  ['resets', 'Resets'],
  ['conditions', 'Conditions'],
  ['tests', 'Test vs. control'],
  ['types', 'Store types'],
  ['around', 'Around the stores'],
];

/** Which pair of sections leads for each seat. Everyone gets every section; the order follows the job. */
const ORDER: Record<string, string[]> = {
  storeManager: ['A', 'B', 'C', 'D', 'E'],
  districtLeader: ['A', 'B', 'D', 'C', 'E'],
  regionDirector: ['B', 'A', 'D', 'C', 'E'],
  merchandising: ['C', 'A', 'D', 'E', 'B'],
  pharmacyOps: ['B', 'E', 'D', 'A', 'C'],
  assetProtection: ['A', 'D', 'C', 'B', 'E'],
  insights: ['B', 'C', 'D', 'E', 'A'],
  executive: ['B', 'A', 'C', 'D', 'E'],
};

export function Dashboard() {
  const page = useApp((s) => s.page);
  const hour = useApp((s) => s.hour);
  const scenarios = useApp((s) => s.scenarios);
  const setPage = useApp((s) => s.setPage);
  const clearFilters = useApp((s) => s.clearFilters);
  const say = useApp((s) => s.say);
  const { nodes, role, scope, inScope, view, filters, filtered } = useScope();
  const stores = useMemo(() => view.map((n) => n.store), [view]);
  const trends = useTrends(role.focus, page === 'dashboard' ? stores : [], scenarios, 14);
  const slice = useMemo<Slice>(() => ({ view, scope, scenarios, hour, seed: `${scope.label}|${describeFilters(filters)}` }), [view, scope, scenarios, hour, filters]);
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
  }, [role.id, page]);
  if (page !== 'dashboard') return null;

  const flaggedStores = view.filter((n) => n.urgency >= 0.5).length;
  const rows: Record<string, React.ReactNode> = {
    A: (
      <>
        <LockedSection slice={slice} />
        <StockSection slice={slice} />
      </>
    ),
    B: (
      <>
        <WaitSection slice={slice} />
        <TrafficSection slice={slice} />
      </>
    ),
    C: (
      <>
        <EngagementSection slice={slice} />
        <SignageSection slice={slice} />
      </>
    ),
    D: (
      <>
        <ResetsSection slice={slice} />
        <ConditionsSection slice={slice} />
        <TestsSection />
      </>
    ),
    E: (
      <>
        {scope.kind === 'store' ? <StandingSection slice={slice} nodes={nodes} /> : <StoreTypesSection slice={slice} />}
        <AroundSection slice={slice} />
      </>
    ),
  };

  const exportAll = () => {
    download(`store-intelligence-${scope.label.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.csv`, [
      ['Measure', 'Value', 'Unit', 'Target', 'Stores reporting', 'Stores past threshold'],
      ...KPI_IDS.map((k) => {
        const r = readKpi(view, k);
        return [r.meta.label, Number.isNaN(r.raw) ? '' : Number(r.raw.toFixed(2)), r.meta.unit, r.meta.target, r.reporting, r.flagged];
      }),
    ]);
    say('Exported 16 measures as CSV');
  };

  return (
    <div ref={scroller} className="scroll" style={{ position: 'fixed', top: 56, left: 0, right: 0, bottom: 0, background: STYLE.bg, zIndex: 40 }}>
      <div style={{ maxWidth: 1480, margin: '0 auto', padding: '22px 28px 56px' }}>
        <header style={{ display: 'flex', alignItems: 'flex-end', gap: 16, flexWrap: 'wrap' }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 13, color: STYLE.textMuted }}>
              {role.label} view · as of {fmtHour(hour)}
              {scenarios.length ? ` · ${scenarios.length} signal${scenarios.length > 1 ? 's' : ''} on` : ''}
            </div>
            <h1 style={{ fontSize: 30, fontWeight: 600, letterSpacing: '-0.025em', lineHeight: 1.15, margin: '2px 0 0' }}>{scope.label}</h1>
            <div className="tnum" style={{ fontSize: 14, color: STYLE.textMuted, marginTop: 3 }}>
              {scope.kind === 'store' ? (
                `#${view[0]?.store.number} · ${view[0]?.store.district}`
              ) : (
                <>
                  {fmtInt(view.length)} {filtered ? `of ${fmtInt(inScope.length)} ` : ''}stores
                  {flaggedStores > 0 && (
                    <>
                      {' · '}
                      <span style={{ color: STYLE.text }}>{fmtInt(flaggedStores)} need someone now</span>
                    </>
                  )}
                </>
              )}
            </div>
          </div>
          <span style={{ marginLeft: 'auto', display: 'inline-flex', gap: 8 }}>
            <button
              className="btn"
              onClick={() => {
                setPage('twin');
                if (scope.kind === 'store') useApp.getState().flyIn(scope.storeId!);
                else {
                  useApp.getState().goNation();
                  goToScope(role.id);
                }
              }}
            >
              <Icon name={scope.kind === 'store' ? 'cube' : 'map'} size={14} />
              {scope.kind === 'store' ? 'Open the twin' : 'See it on the map'}
            </button>
            {can(role.id, 'export') && (
              <button className="btn" onClick={exportAll}>
                <Icon name="download" size={14} />
                Export
              </button>
            )}
          </span>
        </header>

        <div style={{ marginTop: 16 }}>
          <AskBar role={role} scope={scope} nodes={nodes} />
        </div>

        {/* The headline measures for this seat. Every number opens its chart. */}
        <section className="card" style={{ marginTop: 14, padding: '16px 18px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '16px 22px' }}>
          {role.focus.map((k) => (
            <KpiTile key={k} id={k} nodes={view} trend={trends[k]} />
          ))}
        </section>

        {/* One filter row for everything below. */}
        <div style={{ position: 'sticky', top: 0, zIndex: 6, background: STYLE.bg, padding: '12px 0 10px', marginTop: 6, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', borderBottom: `1px solid ${STYLE.rule}` }}>
          {scope.kind !== 'store' && (
            <>
              <FilterChips compact />
              {filtered && (
                <button className="btn ghost sm" onClick={clearFilters}>
                  Clear
                </button>
              )}
            </>
          )}
          <nav aria-label="Sections" style={{ width: '100%', margin: '0 0 0 -9px', display: 'flex', gap: 2, flexWrap: 'wrap' }}>
            {JUMPS.map(([id, label]) => (
              <button key={id} className="btn ghost sm" onClick={() => document.getElementById(`sec-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
                {id === 'types' && scope.kind === 'store' ? 'Standing' : label}
              </button>
            ))}
          </nav>
        </div>

        {view.length === 0 ? (
          <div className="card" style={{ marginTop: 14, padding: 28 }}>
            <div style={{ fontSize: 17, fontWeight: 600 }}>No stores match these filters</div>
            <p style={{ fontSize: 14, color: STYLE.textMuted, margin: '6px 0 14px' }}>{describeFilters(filters)} leaves nothing in {scope.label}. Clear a filter to see the stores again.</p>
            <button className="btn primary" onClick={clearFilters}>
              Clear filters
            </button>
          </div>
        ) : (
          <div className="dash-grid" style={{ marginTop: 14 }}>
            {(ORDER[role.id] ?? ORDER.executive).map((k) => (
              <Fragmentish key={k}>{rows[k]}</Fragmentish>
            ))}
          </div>
        )}

        <footer style={{ marginTop: 22, fontSize: 12.5, color: STYLE.textMuted, display: 'flex', gap: 14, flexWrap: 'wrap' }}>
          <span>Demonstration data: every figure is synthetic, and the twin, the map and these charts all read the same model.</span>
        </footer>
      </div>
    </div>
  );
}

/** Keeps a pair of sections adjacent in the grid without adding a wrapper box. */
function Fragmentish({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
