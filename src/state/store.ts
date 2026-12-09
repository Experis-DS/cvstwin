import { create } from 'zustand';
import { OPEN_HOUR, CLOSE_HOUR } from '../data/metrics';
import type { KpiId } from '../data/rollup';
import { NO_FILTERS, CURATED_STORES, type StoreFilters } from '../data/stores';
import type { AreaType, AisleLayout, FeatureKey } from '../config/types';
import type { OverlayKey } from '../data/world';
import { ROLES, roleById, anchorStore, type RoleId } from '../data/roles';
import { personFor, type Person } from '../data/people';

export type View = 'nation' | 'flyin' | 'store';
export type CameraMode = 'path' | 'zone' | 'orbit';
/** Zone drawer tabs: the live read, the case-by-case detail, the camera, what to do, and why. */
export type DrawerTab = 'live' | 'detail' | 'camera' | 'actions' | 'why';
export const DRAWER_TABS: DrawerTab[] = ['live', 'detail', 'camera', 'actions', 'why'];
/** The four places in the tool. The twin (map and store) is always underneath; the others are pages over it. */
export type Page = 'twin' | 'dashboard' | 'resets' | 'experiments';
/** Mouse convention in the twin: `fly` moves the camera (drag right looks right), `grab` moves the scene (it follows the cursor). */
export type MouseMode = 'fly' | 'grab';

/** A number someone clicked: open its chart, in the scope it was clicked in. */
export interface LensTarget {
  kpi: KpiId;
  /** A single store, when the number belongs to one. Otherwise the current role scope and filters. */
  storeId?: string;
  /** Which zone metric was clicked, to show today's intraday curve. */
  zoneId?: string;
  metricId?: string;
}

export type Channel = 'Teams' | 'Call' | 'Email' | 'Task' | 'Handheld' | 'Visit';

/** What a message is about — carried from wherever the person clicked. */
export interface ReachContext {
  storeId?: string;
  zoneId?: string;
  kpi?: KpiId;
  subject: string;
  body: string;
  /** A camera frame or chart riding along, by label. */
  attach?: string;
}

export interface ReachTarget {
  person: Person;
  context: ReachContext;
  channel?: Channel;
}

export interface ActivityItem {
  id: string;
  /** Sim hour it was sent. */
  hour: number;
  fromRole: RoleId;
  from: Person;
  to: Person;
  channel: Channel;
  subject: string;
  body: string;
  storeId?: string;
  zoneId?: string;
  kpi?: KpiId;
  attach?: string;
  status: 'Sent' | 'Seen' | 'Done';
  /** Due line for tasks and visits. */
  due?: string;
}

const HOME = CURATED_STORES[0];
const role = (id: RoleId) => roleById(id);
/** A few threads already in flight, so every seat opens on something real. */
const SEED: ActivityItem[] = [
  {
    id: 'seed-1',
    hour: 15.2,
    fromRole: 'districtLeader',
    from: role('districtLeader').persona,
    to: personFor('storeManager', HOME),
    channel: 'Teams',
    subject: 'Locked cases at the evening peak',
    body: 'Yesterday shoppers waited more than two minutes at razors and fragrance between 5 and 7. Can you put a floater on the locked cases tonight and tell me what it does to the walk-aways?',
    storeId: HOME.id,
    zoneId: 'locked',
    kpi: 'lockedResp',
    status: 'Seen',
  },
  {
    id: 'seed-2',
    hour: 11.4,
    fromRole: 'merchandising',
    from: role('merchandising').persona,
    to: role('districtLeader').persona,
    channel: 'Email',
    subject: 'Cough, cold & flu reset is due Friday',
    body: 'Four stores in your district have not started. Kits landed Monday. Camera proof by Thursday close would let us release the circular on time.',
    kpi: 'reset',
    status: 'Sent',
  },
  {
    id: 'seed-3',
    hour: 9.6,
    fromRole: 'assetProtection',
    from: role('assetProtection').persona,
    to: role('insights').persona,
    channel: 'Teams',
    subject: 'Call-button test: three-week read',
    body: 'Conversion at locked cases is up in the test stores. Before we extend, can you check the control match on traffic and store size?',
    kpi: 'lockedConv',
    status: 'Seen',
  },
  {
    id: 'seed-4',
    hour: 13.1,
    fromRole: 'storeManager',
    from: role('storeManager').persona,
    to: personFor('shiftSupervisor', HOME),
    channel: 'Task',
    subject: 'Recovery walk before the evening peak',
    body: 'Twenty minutes on aisles 2 to 4 and the front end. Two condition alerts open since lunch.',
    storeId: HOME.id,
    zoneId: 'floor',
    kpi: 'clean',
    status: 'Sent',
    due: 'Today 4:30pm',
  },
];

function initialRole(): RoleId {
  const p = new URLSearchParams(location.search).get('role');
  return ROLES.some((r) => r.id === p) ? (p as RoleId) : 'executive';
}

interface AppState {
  view: View;
  storeId: string | null;
  /** Zone currently framed (drawer open). */
  zoneId: string | null;
  drawerTab: DrawerTab;
  hoverBeacon: string | null;
  /** Case / bay / queue / floor spot selected in the detail and camera tabs. */
  selectedFixture: number;
  /** World point to frame instead of the zone's default frame (double-click in the twin). */
  focusPoint: [number, number, number] | null;

  cameraMode: CameraMode;
  /** 0..1 along the dolly path (scroll target). */
  pathTarget: number;
  /** Nearest stop id, derived by the rig. */
  currentStop: string;

  hour: number;
  live: boolean;
  tick: number;
  /** Signals switched on: storms, flu surge, events. */
  scenarios: string[];

  overlays: Record<OverlayKey, boolean>;
  /** The estate filter: area type, layout, services. Applies to the map, the rail and the dashboard. */
  filters: StoreFilters;
  mapFocus: string | null;
  /** Where the map is: national › region › state › city (crumbs), and the ladder level the zoom implies. */
  mapPlace: { region?: string; state?: string; market?: string };
  mapLevel: 0 | 1 | 2 | 3;

  page: Page;
  role: RoleId;
  lens: LensTarget | null;
  reach: ReachTarget | null;
  activityOpen: boolean;
  activity: ActivityItem[];
  toast: { id: number; text: string } | null;
  /** Selected test on the Tests page. */
  experimentId: string | null;
  /** Selected reset on the Resets page. */
  resetId: string | null;

  presenterHud: boolean;
  projector: boolean;
  tourStep: number;
  aiPanelOpen: boolean;
  /** Zone (and tab) to open once a fly-in lands — how a chart row drops you into the right part of the twin. */
  pendingZone: { zoneId: string; tab?: DrawerTab; fixture?: number } | null;
  /** In-place metric labels on the zone beacons inside the twin. */
  labelsOn: boolean;
  mouseMode: MouseMode;

  // actions
  goNation: () => void;
  flyIn: (storeId: string, opts?: { zoneId?: string; tab?: DrawerTab; fixture?: number }) => void;
  arrive: () => void;
  focusZone: (zoneId: string | null) => void;
  setDrawerTab: (t: DrawerTab) => void;
  setHover: (id: string | null) => void;
  setFixture: (n: number) => void;
  setFocusPoint: (p: [number, number, number] | null) => void;
  setPathTarget: (p: number) => void;
  nudgePath: (dp: number) => void;
  setStop: (id: string) => void;
  setCameraMode: (m: CameraMode) => void;
  toggleOrbit: () => void;
  resetView: () => void;
  setHour: (h: number) => void;
  setLive: (live: boolean) => void;
  tickClock: () => void;
  toggleScenario: (id: string) => void;
  clearScenarios: () => void;
  toggleOverlay: (k: OverlayKey) => void;
  toggleArea: (a: AreaType) => void;
  toggleLayout: (l: AisleLayout) => void;
  /** Cycle a service switch: any → with → without → any. */
  cycleFeature: (k: FeatureKey) => void;
  setFilters: (f: StoreFilters) => void;
  clearFilters: () => void;
  setMapFocus: (id: string | null) => void;
  setMapPlace: (p: { region?: string; state?: string; market?: string }) => void;
  setMapLevel: (l: 0 | 1 | 2 | 3) => void;
  setPage: (p: Page) => void;
  setRole: (r: RoleId) => void;
  openLens: (t: LensTarget) => void;
  closeLens: () => void;
  openReach: (t: ReachTarget) => void;
  closeReach: () => void;
  send: (item: Omit<ActivityItem, 'id' | 'hour' | 'fromRole' | 'from' | 'status'>) => void;
  setActivityStatus: (id: string, status: ActivityItem['status']) => void;
  toggleActivity: (open?: boolean) => void;
  say: (text: string) => void;
  setExperiment: (id: string | null) => void;
  setReset: (id: string | null) => void;
  togglePresenterHud: () => void;
  toggleProjector: () => void;
  setTourStep: (n: number) => void;
  toggleAiPanel: () => void;
  toggleLabels: () => void;
  setMouseMode: (m: MouseMode) => void;
}

let seq = 0;

export const useApp = create<AppState>((set, get) => ({
  view: 'nation',
  storeId: null,
  zoneId: null,
  drawerTab: 'live',
  hoverBeacon: null,
  selectedFixture: 0,
  focusPoint: null,

  cameraMode: 'path',
  pathTarget: 0,
  currentStop: 'approach',

  hour: 17.25,
  live: true,
  tick: 0,
  scenarios: [],

  overlays: { weather: false, flu: false, events: false },
  filters: { ...NO_FILTERS, features: {} },
  mapFocus: null,
  mapPlace: {},
  mapLevel: 0,

  page: 'twin',
  role: initialRole(),
  lens: null,
  reach: null,
  activityOpen: false,
  activity: SEED,
  toast: null,
  experimentId: null,
  resetId: null,

  presenterHud: false,
  projector: false,
  tourStep: 0,
  aiPanelOpen: true,
  pendingZone: null,
  labelsOn: true,
  // Natural by default: the scene follows the hand when you drag to turn or pan. `?mouse=fly` inverts it.
  mouseMode: new URLSearchParams(location.search).get('mouse') === 'fly' ? 'fly' : 'grab',

  goNation: () => set({ view: 'nation', zoneId: null, cameraMode: 'path', mapFocus: null }),
  flyIn: (storeId, opts) => set({ view: 'flyin', storeId, zoneId: null, pathTarget: 0, cameraMode: 'path', mapFocus: null, page: 'twin', lens: null, focusPoint: null, pendingZone: opts?.zoneId ? { zoneId: opts.zoneId, tab: opts.tab, fixture: opts.fixture } : null }),
  arrive: () =>
    set((s) => {
      const pz = s.pendingZone;
      if (!pz) return { view: 'store' };
      return { view: 'store', zoneId: pz.zoneId, cameraMode: 'zone', selectedFixture: pz.fixture ?? 0, drawerTab: pz.tab ?? 'live', pendingZone: null };
    }),
  focusZone: (zoneId) => set((s) => ({ zoneId, cameraMode: zoneId ? 'zone' : 'path', selectedFixture: zoneId === s.zoneId ? s.selectedFixture : 0, drawerTab: zoneId && zoneId !== s.zoneId ? 'live' : s.drawerTab, focusPoint: zoneId ? s.focusPoint : null })),
  setDrawerTab: (drawerTab) => set({ drawerTab }),
  setHover: (hoverBeacon) => set({ hoverBeacon }),
  setFixture: (selectedFixture) => set({ selectedFixture }),
  setFocusPoint: (focusPoint) => set({ focusPoint }),
  setPathTarget: (p) => set({ pathTarget: Math.min(1, Math.max(0, p)) }),
  nudgePath: (dp) => set((s) => ({ pathTarget: Math.min(1, Math.max(0, s.pathTarget + dp)) })),
  setStop: (currentStop) => set({ currentStop }),
  setCameraMode: (cameraMode) => set({ cameraMode }),
  toggleOrbit: () => set((s) => ({ cameraMode: s.cameraMode === 'orbit' ? (s.zoneId ? 'zone' : 'path') : 'orbit' })),
  resetView: () => {
    window.dispatchEvent(new CustomEvent('twin:reset-camera'));
    set({ zoneId: null, cameraMode: 'path', pathTarget: 0, focusPoint: null });
  },
  setHour: (h) => set({ hour: Math.min(CLOSE_HOUR, Math.max(OPEN_HOUR, h)) }),
  setLive: (live) => set({ live }),
  tickClock: () =>
    set((s) => {
      const tick = s.tick + 1;
      if (!s.live) return { tick };
      // Live clock advances ~1 sim minute per tick, wrapping within the store day.
      let hour = s.hour + 1 / 60;
      if (hour > CLOSE_HOUR) hour = OPEN_HOUR;
      return { tick, hour };
    }),
  toggleScenario: (id) => set((s) => ({ scenarios: s.scenarios.includes(id) ? s.scenarios.filter((x) => x !== id) : [...s.scenarios, id] })),
  clearScenarios: () => set({ scenarios: [] }),
  toggleOverlay: (k) => set((s) => ({ overlays: { ...s.overlays, [k]: !s.overlays[k] } })),
  toggleArea: (a) => set((s) => ({ filters: { ...s.filters, area: s.filters.area.includes(a) ? s.filters.area.filter((x) => x !== a) : [...s.filters.area, a] } })),
  toggleLayout: (l) => set((s) => ({ filters: { ...s.filters, layout: s.filters.layout.includes(l) ? s.filters.layout.filter((x) => x !== l) : [...s.filters.layout, l] } })),
  cycleFeature: (k) =>
    set((s) => {
      const cur = s.filters.features[k];
      const features = { ...s.filters.features };
      if (cur === undefined) features[k] = true;
      else if (cur === true) features[k] = false;
      else delete features[k];
      return { filters: { ...s.filters, features } };
    }),
  setFilters: (filters) => set({ filters }),
  clearFilters: () => set({ filters: { area: [], layout: [], features: {} } }),
  setMapFocus: (mapFocus) => set({ mapFocus }),
  setMapPlace: (mapPlace) => set({ mapPlace }),
  setMapLevel: (mapLevel) => set({ mapLevel }),
  setPage: (page) => set({ page, lens: null }),
  setRole: (id) => {
    const r = roleById(id);
    const p = new URLSearchParams(location.search);
    p.set('role', id);
    try {
      history.replaceState(null, '', `${location.pathname}?${p.toString()}`);
    } catch {
      /* sandboxed frames may refuse; the seat still changes */
    }
    // Each seat opens where its work is: a store, the map, or the dashboard.
    if (r.home === 'twin') set({ role: id, page: 'twin', lens: null, reach: null, view: 'flyin', storeId: anchorStore(r.scope).id, zoneId: null, pathTarget: 0, cameraMode: 'path', mapFocus: null, focusPoint: null, pendingZone: null });
    else if (r.home === 'map') set({ role: id, page: 'twin', lens: null, reach: null, view: 'nation', zoneId: null, cameraMode: 'path', mapFocus: null });
    else set({ role: id, page: 'dashboard', lens: null, reach: null });
    get().say(`Viewing as ${r.label} · ${r.scope.label}`);
  },
  openLens: (lens) => set({ lens }),
  closeLens: () => set({ lens: null }),
  openReach: (reach) => set({ reach }),
  closeReach: () => set({ reach: null }),
  send: (item) => {
    const s = get();
    const r = roleById(s.role);
    const full: ActivityItem = { ...item, id: `a${++seq}`, hour: s.hour, fromRole: s.role, from: r.persona, status: 'Sent' };
    set({ activity: [full, ...s.activity], reach: null });
    const verb = item.channel === 'Task' ? 'Task assigned to' : item.channel === 'Call' ? 'Call logged with' : item.channel === 'Visit' ? 'Visit scheduled with' : item.channel === 'Handheld' ? 'Paged' : `${item.channel} sent to`;
    get().say(`${verb} ${item.to.name}`);
  },
  setActivityStatus: (id, status) => set((s) => ({ activity: s.activity.map((a) => (a.id === id ? { ...a, status } : a)) })),
  toggleActivity: (open) => set((s) => ({ activityOpen: open ?? !s.activityOpen })),
  say: (text) => {
    const id = Date.now();
    set({ toast: { id, text } });
    setTimeout(() => {
      if (get().toast?.id === id) set({ toast: null });
    }, 3200);
  },
  setExperiment: (experimentId) => set({ experimentId }),
  setReset: (resetId) => set({ resetId }),
  togglePresenterHud: () => set((s) => ({ presenterHud: !s.presenterHud })),
  toggleProjector: () => set((s) => ({ projector: !s.projector })),
  setTourStep: (tourStep) => set({ tourStep }),
  toggleAiPanel: () => set((s) => ({ aiPanelOpen: !s.aiPanelOpen })),
  toggleLabels: () => set((s) => ({ labelsOn: !s.labelsOn })),
  setMouseMode: (mouseMode) => {
    const p = new URLSearchParams(location.search);
    if (mouseMode === 'grab') p.set('mouse', 'grab');
    else p.delete('mouse');
    history.replaceState(null, '', `${location.pathname}${p.toString() ? '?' + p.toString() : ''}`);
    set({ mouseMode });
  },
}));

/** Messages and tasks addressed to the current seat. */
export function inboxFor(roleId: RoleId, activity: ActivityItem[]): ActivityItem[] {
  const r = roleById(roleId);
  const tail = r.scope.kind === 'store' ? `:${r.scope.storeId}` : r.scope.kind === 'district' ? `:${r.scope.district}` : r.scope.kind === 'region' ? `:${r.scope.region}` : '';
  return activity.filter((a) => a.fromRole !== roleId && (a.to.id === r.persona.id || (r.inbox.includes(a.to.role) && (r.scope.kind === 'estate' || a.to.id.endsWith(tail)))));
}
