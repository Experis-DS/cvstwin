import { useMemo, useState } from 'react';
import { useApp, DRAWER_TABS, type DrawerTab } from '../state/store';
import type { StoreConfig, ZoneConfig, IntegrationKey } from '../config/types';
import { zoneById, intradaySeries, OPEN_HOUR, fillTemplate, fmtHour, type ZoneSnapshot, type Context, type MetricValue } from '../data/metrics';
import catalog from '../config/catalog.json';
import { STYLE, VIZ } from '../style/tokens';
import { useNarrative } from '../ai/useNarrative';
import { cacheKey, zoneRequest, templateNarrative } from '../ai/client';
import { NarrativeBlock } from './NarrativeBlock';
import { useWorldData } from '../scene/useWorldData';
import { kpiForZone, rankOf } from '../data/links';
import { KPI_META, severity, type KpiId } from '../data/rollup';
import { personFor, chainFor, type PersonRole } from '../data/people';
import { can } from '../data/roles';
import { Icon, StatusMark } from './kit';
import { LineChart } from './viz';
import { LensNumber } from './Lens';
import { PersonChip } from './Reach';
import { VisionPanel, VisionSources } from './VisionPanel';
import { LockedPanel, ShelfPanel, QueuePanel, TrafficPanel, ConditionsPanel, type PanelProps } from './ZonePanels';
import { cameraFor } from '../vision/cameras';
import { buildLayout } from '../twin/layout';
import type { Beacon } from '../twin/beacons';

const DETAIL_LABEL: Record<ZoneConfig['panel'], string> = { locked: 'Cases', shelf: 'Shelf', queue: 'Lines', traffic: 'Hours', conditions: 'Alerts' };
const tabLabel = (t: DrawerTab, zone: ZoneConfig) => (t === 'live' ? 'Now' : t === 'detail' ? DETAIL_LABEL[zone.panel] : t === 'camera' ? 'Camera' : t === 'actions' ? 'Actions' : 'Why');

/**
 * Zone drawer. The header is the live read (headline and its supporting
 * numbers, each a door to its chart); the tabs go from what is happening,
 * to the item-level detail, to the camera, to what to do and who does it.
 */
export function Drawer({ store, snaps, ctx, beacons }: { store: StoreConfig; snaps: Record<string, ZoneSnapshot>; ctx: Context; beacons: Beacon[] }) {
  const zoneId = useApp((s) => s.zoneId);
  const tab = useApp((s) => s.drawerTab);
  const setTab = useApp((s) => s.setDrawerTab);
  const focusZone = useApp((s) => s.focusZone);
  const index = useApp((s) => s.selectedFixture);
  const setFixture = useApp((s) => s.setFixture);
  const open = !!zoneId && !!snaps[zoneId];
  const zone = open ? zoneById(zoneId!) : null;
  const snap = open ? snaps[zoneId!] : null;
  const panel: PanelProps | null = zone && snap ? { store, zone, snap, snaps, ctx, index, onIndex: setFixture } : null;

  return (
    <aside className="card" style={{ position: 'fixed', top: 68, right: 16, bottom: 80, width: 430, transform: open ? 'translateX(0)' : 'translateX(calc(100% + 24px))', transition: 'transform 420ms cubic-bezier(.4,0,.2,1)', display: 'flex', flexDirection: 'column', zIndex: 32, overflow: 'hidden', boxShadow: STYLE.shadow }} aria-hidden={!open}>
      {zone && snap && panel && (
        <>
          <header style={{ padding: '14px 16px 0' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 12.5, color: STYLE.textMuted }}>{zone.priority}</div>
                <h2 style={{ fontSize: 19, fontWeight: 600, letterSpacing: '-0.01em' }}>{zone.name}</h2>
              </div>
              <button className="btn ghost sm" onClick={() => focusZone(null)} aria-label="Close zone" title="Back to the store (Esc)">
                <Icon name="close" size={16} />
              </button>
            </div>
            <LiveRead store={store} zone={zone} snap={snap} />
            <RankLine store={store} zoneId={zone.id} />
            <nav style={{ display: 'flex', gap: 16, marginTop: 8, borderBottom: `1px solid ${STYLE.rule}` }} role="tablist">
              {DRAWER_TABS.map((t) => (
                <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`tab ${tab === t ? 'on' : ''}`}>
                  {tabLabel(t, zone)}
                </button>
              ))}
            </nav>
          </header>
          <div className="scroll" style={{ flex: 1, padding: 16 }}>
            {tab === 'live' && <NowTab {...panel} beacons={beacons.filter((b) => b.zoneId === zone.id && b.kind === 'node')} />}
            {tab === 'detail' && (zone.panel === 'locked' ? <LockedPanel {...panel} /> : zone.panel === 'shelf' ? <ShelfPanel {...panel} /> : zone.panel === 'queue' ? <QueuePanel {...panel} /> : zone.panel === 'traffic' ? <TrafficPanel {...panel} /> : <ConditionsPanel {...panel} />)}
            {tab === 'camera' && <CameraTab {...panel} />}
            {tab === 'actions' && <ActionsTab {...panel} />}
            {tab === 'why' && <WhyTab store={store} snap={snap} ctx={ctx} />}
          </div>
        </>
      )}
    </aside>
  );
}

/* ---------------- header: the live read ---------------- */

function MetricNumber({ m, store, zoneId, big = false }: { m: MetricValue; store: StoreConfig; zoneId: string; big?: boolean }) {
  const text = <span className={big ? 'pnum' : 'tnum'} style={{ fontSize: big ? 34 : 15, fontWeight: 600, letterSpacing: big ? '-0.02em' : 0, lineHeight: 1.1 }}>{m.display}</span>;
  if (m.kpi && m.kpi in KPI_META) return <LensNumber target={{ kpi: m.kpi as KpiId, storeId: store.id, zoneId, metricId: m.id }}>{text}</LensNumber>;
  return text;
}

function LiveRead({ store, zone, snap }: { store: StoreConfig; zone: ZoneConfig; snap: ZoneSnapshot }) {
  const headline = snap.metrics.find((m) => m.role === 'headline') ?? snap.metrics[0];
  const rest = snap.metrics.filter((m) => m !== headline).slice(0, 4);
  const status = (m: MetricValue) => (m.severity >= 0.5 ? 'act' : m.severity > 0 ? 'watch' : 'good');
  return (
    <div style={{ marginTop: 10 }}>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10 }}>
        <MetricNumber m={headline} store={store} zoneId={zone.id} big />
        <div style={{ fontSize: 13.5, color: STYLE.textMuted, paddingBottom: 3 }}>{headline.label}</div>
        <span style={{ marginLeft: 'auto', paddingBottom: 3 }}>
          <StatusMark status={status(headline)} withLabel />
        </span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 10, marginTop: 12 }}>
        {rest.map((m) => (
          <div key={m.id} style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
              <MetricNumber m={m} store={store} zoneId={zone.id} />
              {m.severity > 0 && <StatusMark status={status(m)} size={7} />}
            </div>
            <div style={{ fontSize: 11.5, color: STYLE.textMuted, lineHeight: 1.25, marginTop: 1 }}>{m.label}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Where this store sits in its district on the zone's KPI — the same number the map and the dashboard rank. */
function RankLine({ store, zoneId }: { store: StoreConfig; zoneId: string }) {
  const { nodes } = useWorldData();
  const kpi = kpiForZone(zoneId);
  const rank = useMemo(() => rankOf(nodes, store.id, kpi, 'district'), [nodes, store.id, kpi]);
  const openLens = useApp((s) => s.openLens);
  if (!rank || rank.of < 2) return <div style={{ height: 6 }} />;
  const meta = KPI_META[kpi];
  const flagged = severity(meta, rank.value) > 0;
  return (
    <button onClick={() => openLens({ kpi, storeId: store.id, zoneId })} className="linkish" style={{ marginTop: 10, fontSize: 12.5, color: STYLE.textMuted, textDecoration: 'none', display: 'inline-flex', gap: 6, alignItems: 'center' }} title="Open the chart and the district ranking">
      <Icon name="spark" size={13} />
      <span>
        {meta.short}: <span style={{ color: STYLE.text, fontWeight: flagged ? 600 : 400 }}>{rank.rank === 1 ? 'best' : `#${rank.rank}`}</span> of {rank.of} in {rank.peers}
      </span>
      <span style={{ textDecoration: 'underline', textUnderlineOffset: 3 }}>compare</span>
    </button>
  );
}

/* ---------------- tabs ---------------- */

function NowTab({ store, zone, snap, ctx, beacons, onIndex }: PanelProps & { beacons: Beacon[] }) {
  const setTab = useApp((s) => s.setDrawerTab);
  const headline = snap.metrics.find((m) => m.role === 'headline') ?? snap.metrics[0];
  const series = useMemo(() => intradaySeries(zone, headline.id, ctx, 1), [zone, headline.id, ctx]);
  const now = Math.max(0, Math.min(series.length - 1, Math.round(ctx.hour - OPEN_HOUR)));
  const cfg = zone.metrics.find((m) => m.id === headline.id)!;
  const owners = [zone.id === 'pharmacy' ? personFor('pharmacyManager', store) : personFor('shiftSupervisor', store), personFor('storeManager', store)];
  const context = { storeId: store.id, zoneId: zone.id, kpi: kpiForZone(zone.id), subject: `${zone.name} at ${store.name}`, body: `${fillTemplate(zone.narrativeTemplate, snap)}\n\n(${store.name} #${store.number}, ${fmtHour(ctx.hour)})`, attach: 'live camera frame' };
  return (
    <div>
      <h3 style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 4 }}>{headline.label} today</h3>
      <LineChart labels={series.map((p) => p.label.replace(':00', ''))} series={[{ key: headline.label, values: series.map((p) => p.value) }]} format={(n) => (cfg.unit === '%' ? `${n.toFixed(0)}%` : cfg.unit === 's' ? `${n.toFixed(0)} s` : n.toFixed(cfg.curve.decimals ? 1 : 0))} nowIndex={now} target={cfg.warn !== undefined ? { value: cfg.warn, label: cfg.better === 'high' ? 'floor' : 'limit' } : undefined} height={150} xEvery={3} area />

      <h3 style={{ fontSize: 13.5, fontWeight: 600, margin: '16px 0 2px' }}>Needs a hand</h3>
      {beacons.length === 0 ? (
        <div style={{ fontSize: 13.5, color: STYLE.textMuted, padding: '6px 0' }}>Nothing in this zone needs anyone right now.</div>
      ) : (
        <ul>
          {beacons.slice(0, 5).map((b) => (
            <li key={b.id} style={{ borderTop: `1px solid ${STYLE.rule}` }}>
              <button
                onClick={() => {
                  if (b.fixtureIndex !== undefined) onIndex(b.fixtureIndex);
                  setTab('detail');
                }}
                style={{ display: 'flex', gap: 8, alignItems: 'center', width: '100%', textAlign: 'left', padding: '8px 0', border: 'none', background: 'none', fontSize: 13.5 }}
              >
                <StatusMark status={b.urgency >= 0.6 ? 'act' : 'watch'} />
                <span style={{ flex: 1 }}>{b.label}</span>
                <Icon name="right" size={14} color={STYLE.textFaint} />
              </button>
            </li>
          ))}
        </ul>
      )}

      <h3 style={{ fontSize: 13.5, fontWeight: 600, margin: '16px 0 8px' }}>On it in this store</h3>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {owners.map((p) => (
          <PersonChip key={p.id} person={p} context={context} />
        ))}
      </div>
      <div style={{ fontSize: 12, color: STYLE.textFaint, marginTop: 14 }}>Reads from: {zone.signals.join(', ')}.</div>
    </div>
  );
}

function CameraTab({ store, zone, ctx, index, snap }: PanelProps) {
  const openReach = useApp((s) => s.openReach);
  const hourBucket = Math.floor(ctx.hour * 12) / 12;
  const spec = useMemo(() => cameraFor(buildLayout(store), store, zone.id, index), [store, zone.id, index]);
  const [stamp, setStamp] = useState('');
  return (
    <div>
      <VisionPanel store={store} zoneId={zone.id} index={index} hour={hourBucket} onFrame={(f) => f && setStamp(`${f.camera} ${f.preset} · ${f.stamp}`)} />
      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <button className="btn sm" onClick={() => openReach({ person: personFor('storeManager', store), context: { storeId: store.id, zoneId: zone.id, kpi: kpiForZone(zone.id), subject: `${zone.name} at ${store.name}: camera frame`, body: `Sharing what the camera shows in ${zone.name.toLowerCase()} right now.\n\n${fillTemplate(zone.narrativeTemplate, snap)}`, attach: `frame ${stamp || 'from the live camera'}` } })}>
          <Icon name="camera" size={13} />
          Send this frame to someone
        </button>
      </div>
      <VisionSources active={spec?.source} />
    </div>
  );
}

const OWNER_ROLE: Record<string, PersonRole> = { storeManager: 'storeManager', shiftSupervisor: 'shiftSupervisor', pharmacyManager: 'pharmacyManager', frontColleague: 'frontColleague', districtLeader: 'districtLeader', assetProtection: 'assetProtection', categoryManager: 'categoryManager', fieldMerch: 'fieldMerch', facilities: 'facilities' };
const FLOOR = new Set(['storeManager', 'shiftSupervisor', 'pharmacyManager', 'frontColleague']);

function ActionsTab({ store, zone, snap, ctx }: PanelProps) {
  const roleId = useApp((s) => s.role);
  const openReach = useApp((s) => s.openReach);
  const chain = chainFor(store);
  return (
    <div>
      <h3 style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 2 }}>What would move the number</h3>
      <div style={{ fontSize: 12, color: STYLE.textMuted, marginBottom: 4 }}>Each goes to the person who can do it, through the tool they already use.</div>
      <ul>
        {zone.actions.map((a) => {
          const person = personFor(OWNER_ROLE[a.owner] ?? 'storeManager', store);
          const floor = FLOOR.has(a.owner);
          const asTask = floor && can(roleId, 'assignTask');
          const asPage = floor && a.via === 'radio' && can(roleId, 'dispatch');
          const channel = asPage ? 'Handheld' : asTask ? 'Task' : 'Teams';
          const impact = fillTemplate(a.impact, snap);
          return (
            <li key={a.id} style={{ padding: '11px 0', borderTop: `1px solid ${STYLE.rule}` }}>
              <div style={{ fontSize: 14, fontWeight: 600 }}>{a.label}</div>
              <div className="tnum" style={{ fontSize: 13, color: STYLE.textMuted, marginTop: 1 }}>
                Expected: {impact} · via {catalog.integrations[(a.via ?? 'teams') as IntegrationKey]}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8 }}>
                <PersonChip compact person={person} channel={channel} context={{ storeId: store.id, zoneId: zone.id, kpi: kpiForZone(zone.id), subject: a.label, body: `${a.label}.\nExpected: ${impact}.\n\n${store.name} #${store.number}, ${zone.name}, ${fmtHour(ctx.hour)}.`, attach: 'live camera frame' }} />
                <button className="btn sm primary" style={{ marginLeft: 'auto' }} onClick={() => openReach({ person, channel, context: { storeId: store.id, zoneId: zone.id, kpi: kpiForZone(zone.id), subject: a.label, body: asPage ? `${a.label}.` : `${a.label}.\nExpected: ${impact}.\n\n${store.name} #${store.number}, ${zone.name}, ${fmtHour(ctx.hour)}.`, attach: 'live camera frame' } })}>
                  {asPage ? 'Page now' : asTask ? 'Assign' : floor ? 'Ask the store' : 'Send'}
                </button>
              </div>
            </li>
          );
        })}
      </ul>

      <h3 style={{ fontSize: 13.5, fontWeight: 600, margin: '16px 0 2px' }}>If the store cannot fix it alone</h3>
      <div style={{ fontSize: 12, color: STYLE.textMuted, marginBottom: 8 }}>The chain above this store, nearest first.</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-start' }}>
        {chain.map((p, i) => (
          <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 8, paddingLeft: i * 14 }}>
            {i > 0 && <span style={{ width: 10, height: 10, borderLeft: `1.5px solid ${VIZ.axis}`, borderBottom: `1.5px solid ${VIZ.axis}`, marginTop: -8 }} />}
            <PersonChip person={p} context={{ storeId: store.id, zoneId: zone.id, kpi: kpiForZone(zone.id), subject: `${zone.name} at ${store.name}`, body: `${fillTemplate(zone.narrativeTemplate, snap)}\n\nThis needs more than the store can do today.`, attach: 'live camera frame' }} />
          </div>
        ))}
      </div>
    </div>
  );
}

function WhyTab({ store, snap, ctx }: { store: StoreConfig; snap: ZoneSnapshot; ctx: Context }) {
  const zone = zoneById(snap.zoneId);
  const key = cacheKey('zone', store.id, zone.id, ctx.scenarios, ctx.hour);
  const { narrative, regenerate } = useNarrative(key, () => ({ req: zoneRequest(ctx.scenarios.length ? 'scenario' : 'zone', store, zone, snap, ctx.hour, ctx.scenarios), fallback: templateNarrative(zone, snap) }));
  return (
    <div>
      <h3 style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 6 }}>What is going on, in words</h3>
      <NarrativeBlock n={narrative} onRegenerate={regenerate} />
      <div style={{ fontSize: 12.5, color: STYLE.textMuted, marginTop: 16, lineHeight: 1.45 }}>{zone.talkingPoint}</div>
      <div style={{ fontSize: 12, color: STYLE.textFaint, marginTop: 10 }}>Every number quoted above is on this screen. Without a model key the narrative comes from the playbook for this zone.</div>
    </div>
  );
}
