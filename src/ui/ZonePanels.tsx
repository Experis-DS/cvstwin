import { useMemo, useState } from 'react';
import type { StoreConfig, ZoneConfig } from '../config/types';
import type { Context, ZoneSnapshot } from '../data/metrics';
import { fmtHour, OPEN_HOUR } from '../data/metrics';
import { useApp } from '../state/store';
import { STYLE, ACCENT, VIZ } from '../style/tokens';
import { lockedCases, lockedEvents, lockedFunnel, shelfSections, servicePoints, waitSeries, trafficGrid, trafficToday, conditionAlerts, categoryEngagement, aislesOf, isSignIssue, isStockIssue, STATUS_TEXT, CAUSE_TEXT, CONDITION_LABEL, HOURS, DOW_LABEL, type Facing, type ConditionAlert } from '../data/domain';
import { personFor } from '../data/people';
import { can } from '../data/roles';
import { Icon, fmtInt } from './kit';
import { Funnel, Heatmap, LineChart, MeterList, Legend, Empty } from './viz';

/**
 * The detail tab of the zone drawer, one panel per kind of zone: locked
 * cases, shelves, queues, traffic, floor conditions. Each shows the items
 * behind the headline number and puts the action next to the item.
 */

export interface PanelProps {
  store: StoreConfig;
  zone: ZoneConfig;
  snap: ZoneSnapshot;
  snaps: Record<string, ZoneSnapshot>;
  ctx: Context;
  index: number;
  onIndex: (n: number) => void;
}

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
const th: React.CSSProperties = { fontSize: 12, fontWeight: 400, color: STYLE.textMuted, textAlign: 'right', padding: '0 0 6px 8px', whiteSpace: 'nowrap' };
const td: React.CSSProperties = { fontSize: 13.5, textAlign: 'right', padding: '7px 0 7px 8px', borderTop: `1px solid ${STYLE.rule}`, whiteSpace: 'nowrap' };

/* ---------- locked cases ---------- */

export function LockedPanel({ store, zone, snap, ctx, index, onIndex }: PanelProps) {
  const tick = useApp((s) => Math.floor(s.tick / 3));
  const roleId = useApp((s) => s.role);
  const openReach = useApp((s) => s.openReach);
  const cases = useMemo(() => lockedCases(store, snap, tick), [store, snap, tick]);
  const events = useMemo(() => lockedEvents(store, cases, ctx.hour), [store, cases, ctx.hour]);
  const v = (id: string) => snap.byId[id]?.value ?? 0;
  const funnel = lockedFunnel(v('lockedApproaches'), v('unlockRate'), v('basketRate'), Math.min(97, v('unlockRate') + (100 - v('unlockRate')) * 0.45));
  const page = (c: (typeof cases)[number]) =>
    can(roleId, 'dispatch')
      ? openReach({ person: personFor('frontColleague', store), channel: 'Handheld', context: { storeId: store.id, zoneId: zone.id, kpi: 'lockedResp', subject: `Shopper waiting at ${c.name}`, body: `Shopper waiting at ${c.name}, ${c.where}. Please open the case.`, attach: 'case camera frame' } })
      : openReach({ person: personFor('storeManager', store), context: { storeId: store.id, zoneId: zone.id, kpi: 'lockedResp', subject: `Locked cases at ${store.name}`, body: `A shopper has been waiting ${c.waitingNow ? mmss(c.waitingNow) : ''} at ${c.name} (${c.where}) and typical response there is ${c.response} s. Can someone cover the locked cases through the evening peak?`, attach: 'case camera frame' } });
  return (
    <div>
      <h3 style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 8 }}>From approach to basket, this hour</h3>
      <Funnel stages={funnel} format={(n) => `${n.toFixed(0)}/hr`} />

      <h3 style={{ fontSize: 13.5, fontWeight: 600, margin: '18px 0 4px' }}>Case by case</h3>
      <table className="tnum" style={{ width: '100%' }}>
        <thead>
          <tr>
            <th style={{ ...th, textAlign: 'left', paddingLeft: 0 }}>Case</th>
            <th style={th}>Approaches</th>
            <th style={th}>Response</th>
            <th style={th}>In basket</th>
            <th style={th}>Lost today</th>
          </tr>
        </thead>
        <tbody>
          {cases.map((c) => {
            const on = c.index === index;
            const slow = c.response > 150;
            return (
              <tr key={c.index} onClick={() => onIndex(c.index)} style={{ cursor: 'pointer', background: on ? STYLE.plane : 'transparent' }}>
                <td style={{ ...td, textAlign: 'left', paddingLeft: on ? 6 : 0, whiteSpace: 'normal' }}>
                  <span style={{ fontWeight: on ? 600 : 400 }}>{c.name}</span>
                  <span style={{ display: 'block', fontSize: 12, color: STYLE.textMuted }}>
                    {c.where}
                    {c.waitingNow !== null && (
                      <span style={{ color: STYLE.text, fontWeight: 600 }}>
                        {' '}
                        · <span style={{ display: 'inline-block', width: 7, height: 7, borderRadius: 2, background: ACCENT, marginRight: 4 }} />
                        shopper waiting {mmss(c.waitingNow)}
                      </span>
                    )}
                  </span>
                </td>
                <td style={td}>{c.approaches}/hr</td>
                <td style={{ ...td, fontWeight: slow ? 600 : 400 }}>
                  {slow && <span style={{ display: 'inline-block', width: 7, height: 7, borderRadius: 2, background: ACCENT, marginRight: 5 }} />}
                  {c.response} s
                </td>
                <td style={td}>{c.basket.toFixed(0)}%</td>
                <td style={{ ...td, paddingRight: on ? 6 : 0 }}>${c.lost}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {cases[index] && (
        <div style={{ display: 'flex', gap: 8, marginTop: 10, alignItems: 'center' }}>
          <button className="btn primary sm" onClick={() => page(cases[index])}>
            <Icon name={can(roleId, 'dispatch') ? 'radio' : 'chat'} size={13} color="#fff" />
            {can(roleId, 'dispatch') ? `Page a colleague to ${cases[index].name}` : 'Ask the store manager to cover'}
          </button>
          <span style={{ fontSize: 12, color: STYLE.textMuted }}>Lost today = estimated sales that walked away</span>
        </div>
      )}

      <h3 style={{ fontSize: 13.5, fontWeight: 600, margin: '18px 0 4px' }}>Last interactions</h3>
      <ul className="tnum">
        {events.map((e, i) => (
          <li key={i} style={{ display: 'grid', gridTemplateColumns: '58px 1fr auto', gap: 8, padding: '6px 0', borderTop: `1px solid ${STYLE.rule}`, fontSize: 13 }}>
            <span style={{ color: STYLE.textMuted }}>{e.time}</span>
            <span>
              {e.caseName}
              <span style={{ color: STYLE.textMuted }}>
                {' '}
                · stayed {e.dwell} s{e.response !== null ? ` · colleague in ${e.response} s` : ' · no one came'}
              </span>
            </span>
            <span style={{ fontWeight: e.outcome === 'Walked away' ? 600 : 400, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              {e.outcome === 'Walked away' && <span style={{ width: 7, height: 7, borderRadius: 2, background: ACCENT }} />}
              {e.outcome}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ---------- shelves: aisles, end caps, seasonal ---------- */

function FacingCell({ f, on, onClick }: { f: Facing; on: boolean; onClick: () => void }) {
  const stock = isStockIssue(f.status);
  const sign = isSignIssue(f.status);
  const solid = f.status === 'empty' || f.status === 'old-set';
  return (
    <button onClick={onClick} title={`${f.sku} · ${STATUS_TEXT[f.status]}`} aria-label={`${f.sku}: ${STATUS_TEXT[f.status]}`} style={{ position: 'relative', aspectRatio: '1 / 0.78', border: `1.5px solid ${on ? STYLE.text : stock ? ACCENT : STYLE.rule}`, borderStyle: f.status === 'low' || f.status === 'misplaced' ? 'dashed' : 'solid', borderRadius: 6, background: solid ? STYLE.accentWash : STYLE.surface, padding: '4px 5px', textAlign: 'left', overflow: 'hidden', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
      <span style={{ fontSize: 10.5, lineHeight: 1.15, color: solid ? STYLE.text : STYLE.textMuted, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{f.sku}</span>
      <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}>
        <span className="tnum" style={{ fontSize: 10.5, color: sign ? STYLE.text : STYLE.textFaint, fontWeight: sign ? 600 : 400, textDecoration: f.status === 'tag-wrong' || f.status === 'promo-expired' ? 'line-through' : 'none' }}>{f.status === 'tag-missing' ? 'no tag' : f.price}</span>
        {sign && <span style={{ width: 7, height: 7, borderRadius: '50%', background: ACCENT }} />}
      </span>
    </button>
  );
}

export function ShelfPanel({ store, zone, snap, ctx, index, onIndex }: PanelProps) {
  const roleId = useApp((s) => s.role);
  const openReach = useApp((s) => s.openReach);
  const sections = useMemo(() => shelfSections(store, zone.id, snap, ctx.scenarios), [store, zone.id, snap, ctx.scenarios]);
  const [pick, setPick] = useState<string | null>(null);
  const sec = sections[Math.min(index, sections.length - 1)];
  const engagement = useMemo(() => (zone.id === 'aisles' ? categoryEngagement(store.id, ctx.scenarios, snap.byId.conversion?.value ?? 42, snap.byId.approaches?.value ?? 118, store.story.lockedSlow ?? 0) : []), [zone.id, store, ctx.scenarios, snap]);
  if (!sec) return <Empty text="Nothing to show for this zone in this store." />;
  const issues = sec.facings.filter((f) => f.status !== 'ok');
  const chosen = sec.facings.find((f) => f.id === pick) ?? issues[0];
  const short = zone.id === 'aisles' ? 'A' : zone.id === 'endcaps' ? 'E' : 'S';
  const aisleCats = zone.id === 'aisles' ? (aislesOf(store)[sec.index]?.categories.map((c) => c.id) ?? []) : [];
  const fix = (f: Facing) => {
    const stock = isStockIssue(f.status);
    const subject = stock ? (f.cause === 'phantom' ? `Correct the count: ${f.sku}` : f.cause === 'supply' ? `Out with none on hand: ${f.sku}` : `Fill ${f.sku}`) : `Fix the tag on ${f.sku}`;
    const body = stock ? `${sec.label}, ${f.sku}: ${STATUS_TEXT[f.status]}${f.sinceHr ? ` for ${f.sinceHr} hr` : ''}. System on-hand ${f.onHand}, backroom ${f.backroom}. ${f.cause ? CAUSE_TEXT[f.cause] + '.' : ''}` : `${sec.label}, ${f.sku}: ${STATUS_TEXT[f.status]} (${f.sign}, ${f.price}). Reprint from the price file and hang.`;
    const toHq = stock && f.cause === 'supply';
    const person = toHq ? personFor('categoryManager', null, { category: undefined }) : can(roleId, 'assignTask') || can(roleId, 'dispatch') ? personFor('frontColleague', store) : personFor('storeManager', store);
    openReach({ person, channel: toHq ? 'Teams' : can(roleId, 'assignTask') ? 'Task' : 'Teams', context: { storeId: store.id, zoneId: zone.id, kpi: stock ? 'osa' : 'signage', subject, body, attach: 'shelf camera frame' } });
  };
  return (
    <div>
      <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
        {sections.map((s) => {
          const bad = s.empty + s.signIssues + s.facings.filter((f) => f.status === 'old-set').length;
          const on = s.index === sec.index;
          return (
            <button key={s.index} className={`chip ${on ? 'on' : ''}`} onClick={() => { onIndex(s.index); setPick(null); }} title={`${s.label} · ${s.subtitle}`} style={{ height: 26, padding: '0 9px' }}>
              <span className="tnum">
                {short}
                {s.index + 1}
              </span>
              {bad > 0 && <span className="tnum" style={{ fontSize: 11.5, minWidth: 16, height: 16, borderRadius: 8, padding: '0 4px', background: on ? '#fff' : ACCENT, color: on ? STYLE.text : '#fff', display: 'inline-grid', placeItems: 'center', fontWeight: 600 }}>{bad}</span>}
            </button>
          );
        })}
      </div>

      <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, marginTop: 14 }}>
        <h3 style={{ fontSize: 15, fontWeight: 600 }}>{sec.label}</h3>
        <span style={{ fontSize: 12.5, color: STYLE.textMuted, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{sec.subtitle}</span>
      </div>
      <div className="tnum" style={{ display: 'flex', gap: 16, fontSize: 13, marginTop: 4 }}>
        <span>
          <b style={{ fontWeight: 600 }}>{(sec.availability * 100).toFixed(0)}%</b> <span style={{ color: STYLE.textMuted }}>in stock</span>
        </span>
        <span>
          <b style={{ fontWeight: 600 }}>{(sec.signCompliance * 100).toFixed(0)}%</b> <span style={{ color: STYLE.textMuted }}>tags right</span>
        </span>
        {sec.header && (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            {sec.header.status !== 'ok' && <span style={{ width: 7, height: 7, borderRadius: 2, background: ACCENT }} />}
            <span style={{ color: sec.header.status === 'ok' ? STYLE.textMuted : STYLE.text, fontWeight: sec.header.status === 'ok' ? 400 : 600 }}>Header sign {sec.header.status === 'ok' ? 'correct' : sec.header.status}</span>
          </span>
        )}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${sec.cols}, 1fr)`, gap: 5, marginTop: 10 }}>
        {sec.facings.map((f) => (
          <FacingCell key={f.id} f={f} on={chosen?.id === f.id} onClick={() => setPick(f.id)} />
        ))}
      </div>
      <div style={{ display: 'flex', gap: '4px 14px', flexWrap: 'wrap', fontSize: 12, color: STYLE.textMuted, marginTop: 8 }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <span style={{ width: 11, height: 9, borderRadius: 2, background: STYLE.accentWash, border: `1.5px solid ${ACCENT}` }} /> out of stock
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <span style={{ width: 11, height: 9, borderRadius: 2, border: `1.5px dashed ${ACCENT}` }} /> low or misplaced
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <span style={{ width: 7, height: 7, borderRadius: '50%', background: ACCENT }} /> tag or sign wrong
        </span>
      </div>

      {chosen ? (
        <div style={{ marginTop: 12, padding: '10px 12px', background: STYLE.plane, borderRadius: 8 }}>
          <div style={{ fontSize: 14, fontWeight: 600 }}>{chosen.sku}</div>
          <div style={{ fontSize: 13, marginTop: 2 }}>
            {STATUS_TEXT[chosen.status][0].toUpperCase() + STATUS_TEXT[chosen.status].slice(1)}
            {chosen.sinceHr ? ` for ${chosen.sinceHr} hr` : ''} · {chosen.category}
          </div>
          {isStockIssue(chosen.status) && chosen.status !== 'old-set' && (
            <div className="tnum" style={{ fontSize: 12.5, color: STYLE.textMuted, marginTop: 4 }}>
              System on-hand {chosen.onHand} · backroom {chosen.backroom}
              {chosen.cause ? ` · ${CAUSE_TEXT[chosen.cause]}` : ''}
            </div>
          )}
          {isSignIssue(chosen.status) && (
            <div className="tnum" style={{ fontSize: 12.5, color: STYLE.textMuted, marginTop: 4 }}>
              {chosen.sign} · shelf shows {chosen.status === 'tag-missing' ? 'nothing' : chosen.price}
            </div>
          )}
          {chosen.status !== 'ok' && (
            <button className="btn primary sm" style={{ marginTop: 8 }} onClick={() => fix(chosen)}>
              <Icon name={isStockIssue(chosen.status) && chosen.cause === 'supply' ? 'chat' : 'task'} size={13} color="#fff" />
              {isStockIssue(chosen.status) ? (chosen.cause === 'phantom' ? 'Send a count correction' : chosen.cause === 'supply' ? 'Tell the category manager' : chosen.status === 'old-set' ? 'Assign the reset' : 'Assign the fill') : 'Assign a tag reprint'}
            </button>
          )}
        </div>
      ) : (
        <div style={{ fontSize: 13, color: STYLE.textMuted, marginTop: 12 }}>Every facing in this section is in stock with the right tag.</div>
      )}

      {aisleCats.length > 0 && (
        <>
          <h3 style={{ fontSize: 13.5, fontWeight: 600, margin: '18px 0 4px' }}>Who stops here</h3>
          <table className="tnum" style={{ width: '100%' }}>
            <thead>
              <tr>
                <th style={{ ...th, textAlign: 'left', paddingLeft: 0 }}>Category</th>
                <th style={th}>Approaches</th>
                <th style={th}>Dwell</th>
                <th style={th}>To basket</th>
              </tr>
            </thead>
            <tbody>
              {engagement
                .filter((r) => aisleCats.includes(r.id))
                .map((r) => (
                  <tr key={r.id}>
                    <td style={{ ...td, textAlign: 'left', paddingLeft: 0 }}>
                      {r.name}
                      {r.locked && <span style={{ fontSize: 12, color: STYLE.textMuted }}> · part locked</span>}
                    </td>
                    <td style={td}>{r.approaches.toFixed(0)}/hr</td>
                    <td style={td}>{r.dwell} s</td>
                    <td style={td}>{r.conversion.toFixed(0)}%</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}

/* ---------- queues: checkout, pharmacy, photo and clinic ---------- */

export function QueuePanel({ store, zone, snaps, ctx, index, onIndex }: PanelProps) {
  const roleId = useApp((s) => s.role);
  const openReach = useApp((s) => s.openReach);
  const openLens = useApp((s) => s.openLens);
  const points = useMemo(() => servicePoints(store, snaps, zone.id), [store, snaps, zone.id]);
  const sp = points[Math.min(index, points.length - 1)];
  const series = useMemo(() => (sp ? waitSeries(store, sp, ctx.scenarios) : []), [store, sp, ctx.scenarios]);
  if (!sp) return <Empty text="This store has none of these service points." />;
  const now = Math.max(0, Math.min(series.length - 1, Math.round(ctx.hour - OPEN_HOUR)));
  const peak = series.reduce((a, p) => (p.today > a.today ? p : a), series[0]);
  const owner = sp.zoneId === 'pharmacy' ? personFor('pharmacyManager', store) : personFor('shiftSupervisor', store);
  const late = sp.wait > sp.target;
  return (
    <div>
      <h3 style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 2 }}>Wait right now, against the promise</h3>
      <div style={{ fontSize: 12, color: STYLE.textMuted, marginBottom: 6 }}>The tick is the promised wait. Select a line to see its day.</div>
      <MeterList
        labelWidth={150}
        rows={points.map((p, i) => ({ key: p.id, label: p.label, sub: `${p.inLine} in line · ${p.open} of ${p.of} open`, value: p.wait, text: `${p.wait.toFixed(1)} min`, target: p.target, max: Math.max(p.alert * 1.25, p.wait * 1.1), act: p.wait >= (p.target + p.alert) / 2, watch: p.wait > p.target, onClick: () => onIndex(i) }))}
      />

      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, margin: '16px 0 2px' }}>
        <h3 style={{ fontSize: 13.5, fontWeight: 600 }}>{sp.label} today</h3>
        <span style={{ fontSize: 12, color: STYLE.textMuted }}>
          peak {peak.today.toFixed(1)} min at {peak.label}
        </span>
      </div>
      <div style={{ marginBottom: 6 }}>
        <Legend items={[{ label: 'Today', color: VIZ.series1, line: true }, { label: 'Typical for this weekday', color: VIZ.context, line: true, dashed: true }]} />
      </div>
      <LineChart labels={series.map((p) => p.label)} series={[{ key: 'Today', values: series.map((p) => p.today) }, { key: 'Typical', values: series.map((p) => p.typical), muted: true, dashed: true }]} format={(n) => `${n.toFixed(1)}`} target={{ value: sp.target, label: `promise ${sp.target} min` }} nowIndex={now} height={170} zero xEvery={3} />

      <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
        <button className="btn primary sm" onClick={() => openReach({ person: owner, channel: can(roleId, 'dispatch') ? 'Handheld' : 'Teams', context: { storeId: store.id, zoneId: zone.id, subject: `${sp.label} at ${store.name}`, body: can(roleId, 'dispatch') ? `${sp.label}: ${sp.inLine} in line, ${sp.wait.toFixed(1)} min. Please open another position.` : `${sp.label} is at ${sp.wait.toFixed(1)} min with ${sp.inLine} in line (${sp.open} of ${sp.of} open) at ${fmtHour(ctx.hour)}; the promise is ${sp.target} min. Can you open another position?`, attach: 'queue camera frame' } })}>
          <Icon name={can(roleId, 'dispatch') ? 'radio' : 'chat'} size={13} color="#fff" />
          {late ? (sp.of > sp.open ? 'Ask for another position' : 'Ask for cover') : `Message ${owner.title.toLowerCase()}`}
        </button>
        <button className="btn sm" onClick={() => openLens({ kpi: sp.id === 'manned' ? 'waitFront' : sp.id === 'sco' ? 'waitSco' : sp.id === 'drive' ? 'waitDrive' : sp.id === 'photo' ? 'waitPhoto' : 'waitRx', storeId: store.id, zoneId: sp.zoneId, metricId: sp.metricId })}>
          <Icon name="spark" size={13} />
          30 days and peers
        </button>
      </div>
    </div>
  );
}

/* ---------- traffic ---------- */

export function TrafficPanel({ store, snap, ctx }: PanelProps) {
  const grid = useMemo(() => trafficGrid(store.id, 62, 11.4, store.story.trafficHigh ?? 0), [store]);
  const today = useMemo(() => trafficToday(store, ctx.hour, ctx.scenarios), [store, ctx.hour, ctx.scenarios]);
  const order = [1, 2, 3, 4, 5, 6, 0];
  const dow = new Date().getDay();
  const now = Math.max(0, Math.min(today.length - 1, Math.floor(ctx.hour - OPEN_HOUR)));
  const sumIn = today.filter((t) => t.past).reduce((a, t) => a + t.entries, 0);
  const sumOut = today.filter((t) => t.past).reduce((a, t) => a + t.exits, 0);
  return (
    <div>
      <h3 style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 2 }}>Entries by hour and day of week</h3>
      <div style={{ fontSize: 12, color: STYLE.textMuted, marginBottom: 8 }}>
        A typical week, from the last four. Busiest: {DOW_LABEL[grid.peak.dow]} {fmtHour(grid.peak.hour).replace(':00', '')}, {grid.peak.value} an hour.
      </div>
      <Heatmap rows={order.map((d) => (d === dow ? `${DOW_LABEL[d]} ·` : DOW_LABEL[d]))} cols={HOURS.map((h) => fmtHour(h).replace(':00', '').replace('am', 'a').replace('pm', 'p'))} value={(r, c) => grid.cells[order[r]][c]} format={(n) => `${fmtInt(n)}/hr`} labelWidth={46} colEvery={2} unitNote="entries per hour" />

      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, margin: '16px 0 2px' }}>
        <h3 style={{ fontSize: 13.5, fontWeight: 600 }}>In and out today</h3>
        <span className="tnum" style={{ fontSize: 12, color: STYLE.textMuted }}>
          {fmtInt(sumIn)} in · {fmtInt(sumOut)} out · {Math.max(0, Math.round(snap.byId.occupancy?.value ?? sumIn - sumOut))} inside now
        </span>
      </div>
      <div style={{ marginBottom: 6 }}>
        <Legend items={[{ label: 'Entries', color: VIZ.series1, line: true }, { label: 'Exits', color: VIZ.context, line: true }]} />
      </div>
      <LineChart labels={today.map((t) => t.label)} series={[{ key: 'Entries', values: today.map((t) => t.entries) }, { key: 'Exits', values: today.map((t) => t.exits), muted: true }]} format={(n) => fmtInt(n)} nowIndex={now} height={160} zero xEvery={3} />

      <h3 style={{ fontSize: 13.5, fontWeight: 600, margin: '16px 0 4px' }}>Time in store by hour</h3>
      <LineChart labels={HOURS.map((h) => fmtHour(h).replace(':00', ''))} series={[{ key: 'Minutes in store', values: grid.timeInStore }]} format={(n) => `${n.toFixed(0)} min`} nowIndex={now} height={130} xEvery={3} area />
    </div>
  );
}

/* ---------- store conditions ---------- */

const COND_ICON: Record<ConditionAlert['type'], string> = { spill: 'Spill', trash: 'Trash', disorganized: 'Section', blocked: 'Blocked' };

export function ConditionsPanel({ store, zone, snap, ctx, index, onIndex }: PanelProps) {
  const roleId = useApp((s) => s.role);
  const openReach = useApp((s) => s.openReach);
  const say = useApp((s) => s.say);
  const [cleared, setCleared] = useState<string[]>([]);
  const alerts = useMemo(() => conditionAlerts(store, snap, Math.floor(ctx.hour * 12) / 12, ctx.scenarios), [store, snap, ctx.hour, ctx.scenarios]);
  const open = alerts.filter((a) => a.status !== 'cleared' && !cleared.includes(a.id));
  const done = alerts.filter((a) => a.status === 'cleared' || cleared.includes(a.id));
  const send = (a: ConditionAlert) =>
    openReach({ person: can(roleId, 'dispatch') ? personFor('frontColleague', store) : personFor('storeManager', store), channel: can(roleId, 'dispatch') ? 'Handheld' : 'Teams', context: { storeId: store.id, zoneId: zone.id, kpi: 'clean', subject: `${CONDITION_LABEL[a.type]} at ${a.where}`, body: can(roleId, 'dispatch') ? `${CONDITION_LABEL[a.type]} at ${a.where}. Please clear${a.type === 'spill' ? ' and put a wet-floor sign out' : ''}.` : `The cameras flagged a ${CONDITION_LABEL[a.type].toLowerCase()} at ${a.where} in ${store.name}, open ${a.openMin} min. Can someone clear it?`, attach: 'ceiling camera frame' } });
  return (
    <div>
      <h3 style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 2 }}>Open now</h3>
      <div style={{ fontSize: 12, color: STYLE.textMuted, marginBottom: 4 }}>Raised by the ceiling cameras, each with its frame. Select one to see it in the store.</div>
      {open.length === 0 && <div style={{ fontSize: 13.5, color: STYLE.textMuted, padding: '10px 0' }}>Nothing open. The floor is clear.</div>}
      <ul>
        {open.map((a) => {
          const on = a.spot === index;
          return (
            <li key={a.id} onClick={() => onIndex(a.spot)} style={{ padding: '9px 8px', margin: '0 -8px', borderTop: `1px solid ${STYLE.rule}`, cursor: 'pointer', background: on ? STYLE.plane : 'transparent', borderRadius: on ? 8 : 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ width: 8, height: 8, borderRadius: 2, background: a.type === 'spill' || a.openMin > 15 ? ACCENT : 'transparent', border: `1.5px solid ${ACCENT}` }} />
                <span style={{ fontSize: 14, fontWeight: 600 }}>{CONDITION_LABEL[a.type]}</span>
                <span className="tnum" style={{ fontSize: 12.5, color: STYLE.textMuted, marginLeft: 'auto' }}>
                  open {a.openMin} min · {(a.confidence * 100).toFixed(0)}%
                </span>
              </div>
              <div style={{ fontSize: 13, color: STYLE.textMuted, paddingLeft: 16 }}>
                {a.where}
                {a.status === 'assigned' ? ` · ${a.assignee} on the way` : ''}
              </div>
              {on && (
                <div style={{ display: 'flex', gap: 6, paddingLeft: 16, marginTop: 8 }}>
                  <button className="btn primary sm" onClick={(e) => { e.stopPropagation(); send(a); }}>
                    <Icon name={can(roleId, 'dispatch') ? 'radio' : 'chat'} size={13} color="#fff" />
                    {can(roleId, 'dispatch') ? 'Send a colleague' : 'Tell the store'}
                  </button>
                  {can(roleId, 'dispatch') && (
                    <button className="btn sm" onClick={(e) => { e.stopPropagation(); setCleared((c) => [...c, a.id]); say(`${COND_ICON[a.type]} at ${a.where} marked cleared`); }}>
                      <Icon name="check" size={13} />
                      Mark cleared
                    </button>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {done.length > 0 && (
        <>
          <h3 style={{ fontSize: 13.5, fontWeight: 600, margin: '16px 0 2px' }}>Cleared today</h3>
          <ul>
            {done.map((a) => (
              <li key={a.id} className="tnum" style={{ display: 'flex', gap: 8, padding: '6px 0', borderTop: `1px solid ${STYLE.rule}`, fontSize: 13, color: STYLE.textMuted }}>
                <Icon name="check" size={14} />
                <span style={{ flex: 1 }}>
                  {CONDITION_LABEL[a.type]} · {a.where}
                </span>
                <span>cleared in {a.openMin} min</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
