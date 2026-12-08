import { useMemo } from 'react';
import { useApp } from '../state/store';
import { useScope } from '../scene/useWorldData';
import { STYLE, VIZ } from '../style/tokens';
import { RESETS, resetRollup, storeReset, type ResetProgram, type ResetRollup } from '../data/resets';
import { describeFilters } from '../data/stores';
import { can, peerDimension } from '../data/roles';
import { personFor } from '../data/people';
import { groupBy, type StoreNode } from '../data/rollup';
import { Icon, StatusMark, fmtInt } from './kit';
import { LineChart, RankedRows, SegBar, Legend, Empty } from './viz';
import { FilterChips } from './Chrome';
import { PersonChip } from './Reach';
import { SignageSection, WorstStores, Card, type Slice } from './DashSections';

const STATE_COLORS = [VIZ.ordinal[4], VIZ.ordinal[2], VIZ.ordinal[0], VIZ.contextSoft];
const parts = (r: ResetRollup) => [
  { label: 'Verified by camera', value: r.verified, color: STATE_COLORS[0] },
  { label: 'Done, awaiting check', value: r.awaiting, color: STATE_COLORS[1] },
  { label: 'In progress', value: r.inProgress, color: STATE_COLORS[2] },
  { label: 'Not started', value: r.notStarted, color: STATE_COLORS[3] },
];

/** Plan against camera-verified progress, from ten days back to the due date. */
function burnUp(p: ResetProgram, completion: number) {
  const due = p.daysLeft;
  const from = Math.min(-10, due - 10);
  const to = Math.max(0, Math.min(due, 14));
  const plan = (d: number) => {
    if (due <= 0) return Math.max(0, Math.min(100, ((d - (due - 10)) / 10) * 100));
    return d <= 0 ? Math.max(0, p.expected * ((d - from) / -from)) : p.expected + (100 - p.expected) * (d / due);
  };
  const labels: string[] = [];
  const planned: number[] = [];
  const actual: number[] = [];
  const today = new Date();
  for (let d = from; d <= to; d++) {
    const dt = new Date(today);
    dt.setDate(dt.getDate() + d);
    labels.push(d === 0 ? 'Today' : `${dt.getMonth() + 1}/${dt.getDate()}`);
    planned.push(plan(d));
    actual.push(d > 0 ? NaN : completion * Math.pow((d - from) / -from, 1.25));
  }
  return { labels, planned, actual, nowIndex: -from };
}

function ProgramRow({ r, on, onClick }: { r: ResetRollup; on: boolean; onClick: () => void }) {
  const p = r.program;
  const late = p.daysLeft < 0 && r.completion < 99.5;
  return (
    <button onClick={onClick} aria-pressed={on} style={{ display: 'block', width: '100%', textAlign: 'left', background: on ? STYLE.surface : 'transparent', border: `1px solid ${on ? STYLE.ruleStrong : 'transparent'}`, borderRadius: 10, padding: '11px 13px', boxShadow: on ? STYLE.shadowSm : 'none' }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
        <span style={{ fontSize: 14.5, fontWeight: 600, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name}</span>
        <span className="tnum" style={{ marginLeft: 'auto', fontSize: 14.5, fontWeight: 600 }}>{r.inScope ? `${r.completion.toFixed(0)}%` : '—'}</span>
      </div>
      <div className="tnum" style={{ fontSize: 12.5, color: STYLE.textMuted, margin: '2px 0 7px', display: 'flex', alignItems: 'center', gap: 6 }}>
        {late && <StatusMark status="act" size={7} />}
        {p.kind} · {late ? `was due ${p.due}` : `due ${p.due}`}
        {r.inScope ? ` · ${fmtInt(r.behind)} behind` : ' · not in this selection'}
      </div>
      {r.inScope > 0 && <SegBar legend={false} height={6} parts={parts(r)} />}
    </button>
  );
}

function Detail({ r, view }: { r: ResetRollup; view: StoreNode[] }) {
  const p = r.program;
  const roleId = useApp((s) => s.role);
  const flyIn = useApp((s) => s.flyIn);
  const send = useApp((s) => s.send);
  const openReach = useApp((s) => s.openReach);
  const { scope } = useScope();
  const dim = peerDimension(scope);
  const burn = useMemo(() => burnUp(p, r.completion), [p, r.completion]);
  const groups = useMemo(() => {
    const inProgram = view.filter((n) => p.applies(n.store));
    const key = (n: StoreNode) => (dim === 'store' ? n.store.name : dim === 'district' ? n.store.district : n.store.region);
    return [...groupBy(inProgram, key).entries()]
      .map(([k, list]) => {
        const done = list.reduce((a, n) => a + storeReset(p, n).done, 0) / list.length;
        return { key: k, label: k, value: done, sub: dim === 'store' ? undefined : `${fmtInt(list.length)} stores`, flagged: done < p.expected - 12, onClick: dim === 'store' ? () => flyIn(list[0].store.id, { zoneId: p.zoneId, tab: 'detail' }) : undefined };
      })
      .sort((a, b) => a.value - b.value)
      .slice(0, 12);
  }, [view, p, dim, flyIn]);
  const late = p.daysLeft < 0 && r.completion < 99.5;
  const field = scope.kind === 'estate' ? personFor('merchLead') : personFor('districtLeader', r.laggards[0]?.node.store ?? view[0]?.store);

  if (!r.inScope) return <Empty text={`${p.name} applies to ${p.scopeNote.toLowerCase()}. None are in this selection.`} />;
  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 14, flexWrap: 'wrap' }}>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ fontSize: 12.5, color: STYLE.textMuted }}>
            {p.kind} · {p.scopeNote}
          </div>
          <h2 style={{ fontSize: 24, fontWeight: 600, letterSpacing: '-0.02em', lineHeight: 1.2, margin: '2px 0 4px' }}>{p.name}</h2>
          <p style={{ fontSize: 14.5, margin: 0, maxWidth: 620 }}>{p.note}</p>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <PersonChip person={p.owner} context={{ kpi: 'reset', subject: `${p.name}: ${r.completion.toFixed(0)}% complete in ${scope.label}`, body: `${p.name} is ${r.completion.toFixed(0)}% complete across ${fmtInt(r.inScope)} stores in ${scope.label}; ${fmtInt(r.behind)} are behind plan and about ${fmtInt(r.hoursLeft)} labor hours remain.\n\nAnything we should know before the due date (${p.due})?`, attach: 'progress chart' }} />
          {can(roleId, 'manageResets') && r.behind > 0 && (
            <button
              className="btn primary"
              onClick={() =>
                openReach({
                  person: field,
                  channel: 'Teams',
                  context: {
                    kpi: 'reset',
                    subject: `${fmtInt(r.behind)} stores behind on ${p.name}`,
                    body: `${p.name} is ${late ? `past due (${p.due})` : `due ${p.due}`}. ${fmtInt(r.behind)} of ${fmtInt(r.inScope)} stores in ${scope.label} are behind plan.\n\nFurthest behind:\n${r.laggards
                      .slice(0, 5)
                      .map((l) => `• ${l.node.store.name} #${l.node.store.number}: ${l.reset.done}%`)
                      .join('\n')}\n\nCamera check runs again at 10am tomorrow.`,
                    attach: 'store list with shelf frames',
                  },
                })
              }
            >
              <Icon name="chat" size={14} color="#fff" />
              Nudge the stores behind
            </button>
          )}
        </div>
      </div>

      <div className="tnum" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 18, margin: '18px 0 14px' }}>
        {[
          { l: 'Matches the new set', v: `${r.completion.toFixed(0)}%`, s: `plan for today is ${p.expected}%`, flag: r.completion < p.expected - 8 },
          { l: 'Verified by camera', v: fmtInt(r.verified), s: `of ${fmtInt(r.inScope)} stores` },
          { l: 'Behind plan', v: fmtInt(r.behind), s: late ? 'past the due date' : `${p.daysLeft} day${p.daysLeft === 1 ? '' : 's'} left`, flag: r.behind > r.inScope * 0.15 },
          { l: 'Labor still to do', v: `${fmtInt(r.hoursLeft)} h`, s: `${p.hours} h per store in the plan` },
        ].map((x) => (
          <div key={x.l}>
            <div style={{ fontSize: 12.5, color: STYLE.textMuted, display: 'flex', gap: 6, alignItems: 'center' }}>
              {x.flag && <StatusMark status="act" size={7} />}
              {x.l}
            </div>
            <div className="pnum" style={{ fontSize: 26, fontWeight: 600, letterSpacing: '-0.02em', lineHeight: 1.15 }}>{x.v}</div>
            <div style={{ fontSize: 11.5, color: STYLE.textMuted, marginTop: 2 }}>{x.s}</div>
          </div>
        ))}
      </div>
      <SegBar parts={parts(r)} height={10} />

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.1fr) minmax(0, 1fr)', gap: 28, marginTop: 22 }}>
        <div>
          <h3 style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 2 }}>Progress against plan</h3>
          <div style={{ fontSize: 12, color: STYLE.textMuted, marginBottom: 6 }}>Share of bays the cameras see on the new set.</div>
          <LineChart labels={burn.labels} series={[{ key: 'Plan', values: burn.planned, muted: true, dashed: true }, { key: 'On shelf', values: burn.actual, color: VIZ.series1 }]} format={(n) => `${n.toFixed(0)}%`} nowIndex={burn.nowIndex} nowLabel="today" zero height={200} />
          <Legend items={[{ label: 'On shelf, as the cameras see it', color: VIZ.series1, line: true }, { label: 'Plan', color: VIZ.context, line: true, dashed: true }]} />
        </div>
        <div>
          <h3 style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 2 }}>By {dim}, furthest behind first</h3>
          <div style={{ fontSize: 12, color: STYLE.textMuted, marginBottom: 6 }}>The tick is where a typical store should be today ({p.expected}%).</div>
          <RankedRows rows={groups} format={(n) => `${n.toFixed(0)}%`} target={p.expected} labelWidth={dim === 'store' ? 190 : 150} mode="bar" />
        </div>
      </div>

      <h3 style={{ fontSize: 13.5, fontWeight: 600, margin: '22px 0 4px' }}>Stores to chase</h3>
      {r.laggards.length === 0 ? (
        <Empty text="No store is behind plan on this one." />
      ) : (
        <ul>
          {r.laggards.map(({ node, reset }) => (
            <li key={node.store.id} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 150px auto auto auto', gap: 12, alignItems: 'center', padding: '8px 0', borderTop: `1px solid ${STYLE.rule}` }}>
              <span style={{ minWidth: 0 }}>
                <span style={{ fontSize: 14, fontWeight: 600 }}>{node.store.name}</span>{' '}
                <span className="tnum" style={{ fontSize: 13, color: STYLE.textFaint }}>#{node.store.number}</span>
                <span style={{ display: 'block', fontSize: 12.5, color: STYLE.textMuted }}>
                  {node.store.district} · {reset.state}
                  {reset.late ? ` · ${reset.late} day${reset.late === 1 ? '' : 's'} late` : ''}
                </span>
              </span>
              <span className="tnum" style={{ display: 'flex', alignItems: 'center', gap: 8 }} title={`${reset.done}% of bays match the new set`}>
                <span style={{ flex: 1, height: 6, background: VIZ.contextSoft, borderRadius: 3, overflow: 'hidden' }}>
                  <span style={{ display: 'block', width: `${reset.done}%`, height: '100%', background: VIZ.series1 }} />
                </span>
                <span style={{ fontSize: 13.5, fontWeight: 600, width: 38, textAlign: 'right' }}>{reset.done}%</span>
              </span>
              <PersonChip compact person={personFor('storeManager', node.store)} context={{ storeId: node.store.id, zoneId: p.zoneId, kpi: 'reset', subject: `${p.name} at ${node.store.name}`, body: `The cameras show ${reset.done}% of bays on the new set for ${p.name} at ${node.store.name} #${node.store.number}. ${late ? `It was due ${p.due}.` : `It is due ${p.due}.`}\n\nWhat is holding it up: kit, labor or fixtures?`, attach: 'shelf camera frame' }} />
              {can(roleId, 'requestProof') ? (
                <button className="btn sm" onClick={() => send({ to: personFor('storeManager', node.store), channel: 'Task', subject: `Camera proof: ${p.name}`, body: `Finish the set and walk the bays so the shelf cameras can verify. Currently ${reset.done}%.`, storeId: node.store.id, zoneId: p.zoneId, kpi: 'reset', attach: 'set of record', due: 'Tomorrow, 10:00am' })}>
                  <Icon name="camera" size={13} />
                  Ask for proof
                </button>
              ) : (
                <span />
              )}
              <button className="btn ghost sm" onClick={() => flyIn(node.store.id, { zoneId: p.zoneId, tab: 'detail' })}>
                <Icon name="cube" size={13} />
                Show me
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function Resets() {
  const page = useApp((s) => s.page);
  const resetId = useApp((s) => s.resetId);
  const setReset = useApp((s) => s.setReset);
  const clearFilters = useApp((s) => s.clearFilters);
  const hour = useApp((s) => s.hour);
  const scenarios = useApp((s) => s.scenarios);
  const { role, scope, view, inScope, filters, filtered } = useScope();
  const rolls = useMemo(() => (page === 'resets' ? RESETS.map((p) => resetRollup(p, view, 8)) : []), [page, view]);
  const slice = useMemo<Slice>(() => ({ view, scope, scenarios, hour, seed: `${scope.label}|${describeFilters(filters)}` }), [view, scope, scenarios, hour, filters]);
  if (page !== 'resets') return null;
  const selected = rolls.find((r) => r.program.id === resetId && r.inScope > 0) ?? rolls.find((r) => r.inScope > 0) ?? rolls[0];
  const open = rolls.filter((r) => r.inScope > 0 && r.completion < 99.5);

  return (
    <div className="scroll" style={{ position: 'fixed', top: 56, left: 0, right: 0, bottom: 0, background: STYLE.bg, zIndex: 40 }}>
      <div style={{ maxWidth: 1480, margin: '0 auto', padding: '22px 28px 56px' }}>
        <header style={{ display: 'flex', alignItems: 'flex-end', gap: 16, flexWrap: 'wrap' }}>
          <div>
            <div style={{ fontSize: 13, color: STYLE.textMuted }}>
              {role.label} view · {scope.label}
            </div>
            <h1 style={{ fontSize: 30, fontWeight: 600, letterSpacing: '-0.025em', lineHeight: 1.15, margin: '2px 0 0' }}>Resets and signage</h1>
            <div className="tnum" style={{ fontSize: 14, color: STYLE.textMuted, marginTop: 3 }}>
              {open.length} in flight across {fmtInt(view.length)} {filtered ? `of ${fmtInt(inScope.length)} ` : ''}stores. A reset counts as done when the cameras see the new set, not when a box is ticked.
            </div>
          </div>
        </header>
        {scope.kind !== 'store' && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', padding: '14px 0 12px', borderBottom: `1px solid ${STYLE.rule}` }}>
            <FilterChips compact />
            {filtered && (
              <button className="btn ghost sm" onClick={clearFilters}>
                Clear
              </button>
            )}
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(280px, 340px) minmax(0, 1fr)', gap: 18, marginTop: 16, alignItems: 'start' }}>
          <nav aria-label="Resets" style={{ display: 'grid', gap: 4 }}>
            {rolls.map((r) => (
              <ProgramRow key={r.program.id} r={r} on={r.program.id === selected.program.id} onClick={() => setReset(r.program.id)} />
            ))}
            <div style={{ padding: '8px 13px 0' }}>
              <Legend items={parts(selected).map((x) => ({ label: x.label, color: x.color }))} />
            </div>
          </nav>
          <section className="card" style={{ padding: '20px 22px 18px', minWidth: 0 }}>
            <Detail r={selected} view={view} />
          </section>
        </div>

        <div className="dash-grid" style={{ marginTop: 14 }}>
          <SignageSection slice={slice} />
          <Card id="signstores" title="Where signs are furthest off" priority="Stores, worst first" span={7}>
            <p style={{ fontSize: 14, margin: '0 0 10px', maxWidth: 640 }}>Shelf cameras read each tag and sign every hour and compare it with the price and promotion file, SKU by SKU. A wrong price, a missing tag and an expired promotion are three different fixes, so they are counted apart.</p>
            <WorstStores slice={slice} kpi="signage" limit={scope.kind === 'store' ? 1 : 6} />
          </Card>
        </div>
      </div>
    </div>
  );
}
