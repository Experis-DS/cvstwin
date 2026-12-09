import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../state/store';
import { useScope } from '../scene/useWorldData';
import { STYLE, ACCENT } from '../style/tokens';
import { KPI_IDS, KPI_META, readKpi, formatKpi, type KpiId, type StoreNode } from '../data/rollup';
import { parseAsk, validateSpec, schemaForAgent, SUGGESTED_ASKS, type ChartSpec, type Filters } from '../data/dataset';
import { describeFilters, filterCount, ESTATE_TOTAL, REGIONS } from '../data/stores';
import { can, type RoleDef, type Scope } from '../data/roles';
import { rankOf, zoneForKpi } from '../data/links';
import { fmtHour } from '../data/metrics';
import { chainFor } from '../data/people';
import { fetchViz } from '../ai/client';
import { Icon, StatusMark, useDismiss, fmtInt } from './kit';
import { FilterChips, goToScope } from './Chrome';
import { Explore, downloadCsv, type ExplorePreset, type ExploreView } from './Explore';
import { LensNumber } from './Lens';
import { PersonChip } from './Reach';
import { Card, LockedSection, StockSection, WaitSection, TrafficSection, SignageSection, EngagementSection, ResetsSection, ConditionsSection, TestsSection, StoreTypesSection, AroundSection, type Slice } from './DashSections';

const scopeFilters = (scope: Scope): Filters => (scope.kind === 'store' ? { store: [scope.storeId!] } : scope.kind === 'district' ? { district: [scope.district!] } : scope.kind === 'region' ? { region: [scope.region!] } : {});

/* ---------- ask ---------- */

/** A typed question, turned into the same settings the chart's own controls change. */
interface Asked {
  spec: ChartSpec;
  question: string;
  /** Did the question itself say how to split? */
  explicitSplit: boolean;
  note?: string;
}

function AskBar({ role, scope, metric, asked, onAsk, initial }: { role: RoleDef; scope: Scope; metric: KpiId; asked: boolean; onAsk: (a: Asked) => void; initial?: string }) {
  const scenarios = useApp((s) => s.scenarios);
  const filters = useApp((s) => s.filters);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);
  const base = useMemo<ChartSpec>(() => ({ title: '', chart: 'bar', metric, groupBy: scope.kind === 'estate' ? 'region' : scope.kind === 'region' ? 'market' : 'store', filters: { ...scopeFilters(scope), estate: filters }, window: 'today' }), [metric, scope, filters]);

  // A new seat is a new conversation.
  useEffect(() => setQ(''), [role.id]);
  useEffect(() => {
    if (!asked) setQ('');
  }, [asked]);

  const ask = (text: string) => {
    const question = text.trim();
    if (!question) return;
    setQ(question);
    const explicitSplit = /\bby (region|market|metro|city|district|area|urban|layout|store)|\b(bottom|worst|top|best|lowest|highest|longest|shortest|slowest|fastest)\b/i.test(question);
    const title = question.charAt(0).toUpperCase() + question.slice(1).replace(/\?$/, '');
    const local = parseAsk(question, base);
    const id = ++seq.current;
    onAsk({ spec: local, question: title, explicitSplit });
    setBusy(true);
    fetchViz(question, schemaForAgent(), { seat: role.label, scope: scope.label }, scenarios)
      .then((a) => {
        if (!a || id !== seq.current) return;
        onAsk({ spec: validateSpec(a.spec, local), question: title, explicitSplit: true, note: a.narrative || undefined });
      })
      .finally(() => {
        if (id === seq.current) setBusy(false);
      });
  };

  // A link can carry a question: ?page=dashboard&ask=…
  useEffect(() => {
    if (initial) ask(initial);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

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
      {!asked && scope.kind !== 'store' && (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
          {SUGGESTED_ASKS.slice(0, 3).map((s) => (
            <button key={s} className="chip" onClick={() => ask(s)}>
              {s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Which regions are in. Only seats that see more than one region get this. */
function RegionPick({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));
  const label = value.length === 0 ? 'All regions' : value.length <= 2 ? value.join(', ') : `${value.length} regions`;
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button className={`chip ${value.length ? 'on' : ''}`} aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {label}
        <Icon name="chevron" size={12} />
      </button>
      {open && (
        <div className="float rise" role="listbox" aria-label="Regions" aria-multiselectable style={{ position: 'absolute', left: 0, top: 34, width: 210, padding: 6, zIndex: 60 }}>
          {[{ id: '', label: 'All regions' }, ...REGIONS.map((r) => ({ id: r as string, label: r as string }))].map((r) => {
            const on = r.id ? value.includes(r.id) : value.length === 0;
            return (
              <button key={r.label} role="option" aria-selected={on} onClick={() => onChange(!r.id ? [] : on ? value.filter((x) => x !== r.id) : [...value, r.id])} style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%', textAlign: 'left', border: 'none', background: 'transparent', borderRadius: 7, padding: '6px 8px', fontSize: 13.5, fontWeight: on ? 600 : 400 }}>
                <span style={{ width: 15, height: 15, borderRadius: r.id ? 4 : 8, border: `1px solid ${on ? STYLE.text : STYLE.ruleStrong}`, background: on ? STYLE.text : 'transparent', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}>{on && <Icon name="check" size={11} color="#fff" />}</span>
                {r.label}
              </button>
            );
          })}
        </div>
      )}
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

/** One row per question. The page shows one at a time; the list is the summary. */
interface Topic {
  id: string;
  label: string;
  kpi?: KpiId;
  /** The measures the topic's chart offers first. */
  measures?: KpiId[];
  /** Comfortable reading width for this topic's detail card. */
  width: number;
}
const TOPICS: Topic[] = [
  { id: 'locked', label: 'Locked cases', kpi: 'lockedResp', measures: ['lockedResp', 'lockedConv'], width: 900 },
  { id: 'stock', label: 'Out-of-stocks', kpi: 'osa', measures: ['osa', 'endcapOsa', 'oosFacings'], width: 640 },
  { id: 'waits', label: 'Wait times', kpi: 'waitRx', measures: ['waitRx', 'waitFront', 'waitSco', 'waitDrive', 'waitPhoto'], width: 640 },
  { id: 'traffic', label: 'Traffic', kpi: 'traffic', measures: ['traffic', 'timeInStore'], width: 900 },
  { id: 'signage', label: 'Signage', kpi: 'signage', measures: ['signage'], width: 640 },
  { id: 'engagement', label: 'Categories', kpi: 'catConv', measures: ['catConv'], width: 900 },
  { id: 'resets', label: 'Resets', kpi: 'reset', measures: ['reset'], width: 600 },
  { id: 'conditions', label: 'Store conditions', kpi: 'clean', measures: ['clean'], width: 600 },
  { id: 'tests', label: 'Test vs. control', width: 600 },
  { id: 'around', label: 'Around the stores', width: 640 },
  { id: 'types', label: 'By kind of store', width: 900 },
];
const topicOf = (k: KpiId) => TOPICS.find((t) => t.measures?.includes(k));

/** Where each seat starts. Every seat can open every topic. */
const FIRST: Record<string, string> = { storeManager: 'locked', districtLeader: 'locked', regionDirector: 'waits', merchandising: 'engagement', pharmacyOps: 'waits', assetProtection: 'locked', insights: 'traffic', executive: 'traffic' };

function TopicRow({ topic, nodes, on, onClick, note }: { topic: Topic; nodes: StoreNode[]; on: boolean; onClick: () => void; note?: string }) {
  const r = useMemo(() => (topic.kpi ? readKpi(nodes, topic.kpi) : null), [nodes, topic.kpi]);
  return (
    <button onClick={onClick} aria-pressed={on} style={{ display: 'grid', gridTemplateColumns: '12px minmax(0, 1fr) auto', gap: 10, alignItems: 'center', width: '100%', textAlign: 'left', padding: '10px 12px', borderRadius: 10, border: `1px solid ${on ? STYLE.ruleStrong : 'transparent'}`, background: on ? STYLE.surface : 'transparent', boxShadow: on ? STYLE.shadowSm : 'none' }}>
      {r && r.status !== 'good' ? <StatusMark status={r.status} size={8} /> : <span />}
      <span style={{ fontSize: 14.5, fontWeight: on ? 600 : 400, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{topic.label}</span>
      <span className="tnum" style={{ fontSize: 14, fontWeight: 600, color: r ? STYLE.text : STYLE.textMuted }}>{r ? (Number.isNaN(r.raw) ? '—' : r.value) : note}</span>
    </button>
  );
}

export function Dashboard() {
  const page = useApp((s) => s.page);
  const hour = useApp((s) => s.hour);
  const scenarios = useApp((s) => s.scenarios);
  const setPage = useApp((s) => s.setPage);
  const setFilters = useApp((s) => s.setFilters);
  const clearFilters = useApp((s) => s.clearFilters);
  const say = useApp((s) => s.say);
  const { nodes, role, scope, inScope, view: scoped, filters } = useScope();
  // Regions are a page filter for the seats that see more than one.
  const [regions, setRegions] = useState<string[]>([]);
  const pickRegions = scope.kind === 'estate';
  const view = useMemo(() => (pickRegions && regions.length ? scoped.filter((n) => regions.includes(n.store.region)) : scoped), [scoped, regions, pickRegions]);
  const filtered = filterCount(filters) > 0 || (pickRegions && regions.length > 0);
  const filterText = [pickRegions && regions.length ? regions.join(', ') : '', describeFilters(filters)].filter(Boolean).join(' · ');
  const slice = useMemo<Slice>(() => ({ view, scope, scenarios, hour, seed: `${scope.label}|${filterText}` }), [view, scope, scenarios, hour, filterText]);
  const [topicId, setTopicId] = useState(() => new URLSearchParams(location.search).get('topic') ?? FIRST[role.id] ?? 'locked');
  // A typed question presets the topic's chart. `run` remounts the chart whenever its starting point changes.
  const [asked, setAsked] = useState<ExplorePreset | null>(null);
  const [run, setRun] = useState(0);
  const scroller = useRef<HTMLDivElement>(null);
  const [linkAsk] = useState(() => new URLSearchParams(location.search).get('ask') ?? undefined);
  // A new seat starts on its own topic, with a clean chart.
  const seat = useRef(role.id);
  useEffect(() => {
    if (seat.current === role.id) return;
    seat.current = role.id;
    setTopicId(FIRST[role.id] ?? 'locked');
    setAsked(null);
    setRegions([]);
    setRun((n) => n + 1);
    scroller.current?.scrollTo({ top: 0 });
  }, [role.id]);
  if (page !== 'dashboard') return null;

  const topic = TOPICS.find((t) => t.id === topicId) ?? TOPICS[0];
  const flaggedStores = view.filter((n) => n.urgency >= 0.5).length;
  const placeLabel = pickRegions && regions.length ? (regions.length <= 2 ? regions.join(' and ') : `${regions.length} regions`) : scope.label;
  const section: Record<string, React.ReactNode> = {
    locked: <LockedSection slice={slice} />,
    stock: <StockSection slice={slice} />,
    waits: <WaitSection slice={slice} />,
    traffic: <TrafficSection slice={slice} />,
    signage: <SignageSection slice={slice} />,
    engagement: <EngagementSection slice={slice} />,
    resets: <ResetsSection slice={slice} />,
    conditions: <ConditionsSection slice={slice} />,
    tests: <TestsSection />,
    around: <AroundSection slice={slice} />,
    types: scope.kind === 'store' ? <StandingSection slice={slice} nodes={nodes} /> : <StoreTypesSection slice={slice} />,
  };

  const openTopic = (id: string) => {
    setTopicId(id);
    setAsked(null);
    setRun((n) => n + 1);
  };

  /** A question sets the same things a person would: the store filters, the regions, the topic and the chart. */
  const onAsk = ({ spec, question, explicitSplit, note }: Asked) => {
    const meta = KPI_META[spec.metric];
    const f = spec.filters ?? {};
    if (f.estate && describeFilters(f.estate) !== describeFilters(filters)) setFilters({ area: [...f.estate.area], layout: [...f.estate.layout], features: { ...f.estate.features } });
    const market = f.market?.length === 1 ? f.market[0] : undefined;
    if (pickRegions) {
      if (market) setRegions([]);
      else if (f.region?.length) setRegions(f.region);
    }
    const view: ExploreView = spec.chart === 'line' || spec.groupBy === 'day' ? 'trend' : spec.chart === 'heatmap' ? 'heatmap' : spec.chart === 'table' ? 'table' : 'compare';
    const dim = view === 'trend' ? spec.series : spec.groupBy;
    setAsked({
      metric: spec.metric,
      split: explicitSplit && dim && dim !== 'day' ? dim : undefined,
      view,
      period: spec.window,
      best: !!spec.sort && spec.sort !== (meta.better === 'high' ? 'asc' : 'desc'),
      limit: spec.limit,
      focus: market ? [{ dim: 'market', key: market }] : undefined,
      question,
      note,
    });
    setTopicId(topicOf(spec.metric)?.id ?? topicId);
    setRun((n) => n + 1);
  };

  const preset: ExplorePreset | null = asked ?? (topic.kpi ? { metric: topic.kpi } : null);

  const exportAll = () => {
    downloadCsv(`store-intelligence-${placeLabel.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.csv`, [
      ['Measure', 'Value', 'Unit', 'Target', 'Stores reporting', 'Stores past threshold'],
      ...KPI_IDS.map((k) => {
        const r = readKpi(view, k);
        return [r.meta.label, Number.isNaN(r.raw) ? '' : Number(r.raw.toFixed(2)), r.meta.unit, r.meta.target, r.reporting, r.flagged];
      }),
    ]);
    say('Exported 16 measures as CSV');
  };
  const clearAll = () => {
    clearFilters();
    setRegions([]);
  };

  return (
    <div ref={scroller} className="scroll" style={{ position: 'fixed', top: 56, left: 0, right: 0, bottom: 0, background: STYLE.bg, zIndex: 40 }}>
      <div style={{ maxWidth: 1320, margin: '0 auto', padding: '22px 28px 48px' }}>
        <header style={{ display: 'flex', alignItems: 'flex-end', gap: 16, flexWrap: 'wrap' }}>
          <div style={{ minWidth: 0 }}>
            <h1 style={{ fontSize: 30, fontWeight: 600, letterSpacing: '-0.025em', lineHeight: 1.15 }}>{scope.label}</h1>
            <div className="tnum" style={{ fontSize: 14, color: STYLE.textMuted, marginTop: 3 }}>
              {scope.kind === 'store' ? (
                `#${view[0]?.store.number} · ${view[0]?.store.district}`
              ) : (
                <>
                  {fmtInt(view.length)} {filtered ? `of ${fmtInt(inScope.length)} ` : ''}stores
                  {flaggedStores > 0 && ` · ${fmtInt(flaggedStores)} need someone now`}
                </>
              )}
              {` · as of ${fmtHour(hour)}`}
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
          <AskBar role={role} scope={scope} metric={topic.kpi ?? role.focus[0]} asked={!!asked} onAsk={onAsk} initial={linkAsk} />
        </div>

        {scope.kind !== 'store' && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: '14px 0 12px', marginTop: 4, borderBottom: `1px solid ${STYLE.rule}` }}>
            <span style={{ fontSize: 12.5, color: STYLE.textMuted, marginRight: 2 }}>Stores in every chart</span>
            {pickRegions && (
              <>
                <RegionPick value={regions} onChange={setRegions} />
                <span style={{ width: 1, height: 18, background: STYLE.rule, margin: '0 2px' }} />
              </>
            )}
            <FilterChips compact />
            {filtered && (
              <button className="btn ghost sm" onClick={clearAll}>
                Clear
              </button>
            )}
          </div>
        )}

        {view.length === 0 ? (
          <div className="card" style={{ marginTop: 16, padding: 28 }}>
            <div style={{ fontSize: 17, fontWeight: 600 }}>No stores match these filters</div>
            <p style={{ fontSize: 14, color: STYLE.textMuted, margin: '6px 0 14px' }}>{filterText} leaves nothing in {scope.label}. Clear a filter to see the stores again.</p>
            <button className="btn primary" onClick={clearAll}>
              Clear filters
            </button>
          </div>
        ) : (
          <div className="dash-split" style={{ marginTop: 16 }}>
            <nav aria-label="Topics" style={{ display: 'grid', gap: 2, alignContent: 'start' }}>
              {TOPICS.map((t) => (
                <TopicRow key={t.id} topic={t.id === 'types' && scope.kind === 'store' ? { ...t, label: 'Where this store stands' } : t} nodes={view} on={t.id === topic.id} onClick={() => openTopic(t.id)} note={t.id === 'tests' ? '5 tests' : t.id === 'around' ? (scenarios.length ? `${scenarios.length} on` : '') : ''} />
              ))}
            </nav>
            <div style={{ minWidth: 0, display: 'grid', gap: 14 }}>
              {preset && <Explore key={`${role.id}|${topic.id}|${run}`} preset={preset} topicMeasures={topic.measures ?? []} nodes={nodes} base={view} scope={scope} filters={filters} placeLabel={placeLabel} onReset={() => openTopic(topic.id)} />}
              <div style={{ minWidth: 0, maxWidth: topic.width }}>{section[topic.id]}</div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
