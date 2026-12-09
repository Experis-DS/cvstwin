import { useApp } from '../state/store';
import { CURATED_STORES } from '../data/stores';
import { goNational, goRegion } from '../map/nav';
import { goToScope } from '../ui/Chrome';
import type { RoleId } from '../data/roles';

/**
 * The guided tour: one stop per question the insights team asked for, in
 * the order a demo flows — estate first, then inside one store, then the
 * charts, the resets and the tests. Each step sets the app up and gives
 * the presenter a talking point and the next thing to click.
 */
export interface TourStep {
  id: string;
  title: string;
  talkingPoint: string;
  nextClick: string;
  /** Steps that need to be standing in the store twin. */
  inStore?: boolean;
  run: () => void;
}

const S = () => useApp.getState();
const FLY_MS = 3600;
const HOME = CURATED_STORES[0].id;

function seat(role: RoleId) {
  if (S().role !== role) S().setRole(role);
}
function zone(zoneId: string, tab: 'live' | 'detail' | 'camera' | 'actions' | 'why' = 'detail') {
  const s = S();
  s.setPage('twin');
  s.focusZone(zoneId);
  s.setDrawerTab(tab);
}

export const TOUR: TourStep[] = [
  {
    id: 'estate',
    title: 'Every store, one picture',
    talkingPoint: 'Each square is a store, tinted by how much it needs someone right now. The rail on the right is this seat\'s own measures; switch the seat in the top bar and the scope, the numbers and the actions all change with it.',
    nextClick: 'Switch seats (top right), or → for the store filters.',
    run: () => {
      const s = S();
      seat('executive');
      s.setPage('twin');
      s.goNation();
      s.clearScenarios();
      s.clearFilters();
      goNational();
    },
  },
  {
    id: 'filters',
    title: 'Filters in the client\'s own words',
    talkingPoint: 'Urban, suburban, rural. N/S against drive aisle. In Target, multi-level, MinuteClinic, drive-thru, 24-hour, photo lab. One row of filters narrows the map, the rail, every chart and every export at once.',
    nextClick: 'Try 24-hour or Drive-thru in the bar, then →.',
    run: () => {
      const s = S();
      seat('executive');
      s.setPage('twin');
      s.goNation();
      s.setFilters({ area: ['Urban'], layout: [], features: { open24: true } });
    },
  },
  {
    id: 'overlays',
    title: 'What is happening around the stores',
    talkingPoint: 'Storm tracks, cold and flu activity and nearby events sit on the same map. Switch a signal on and the estate re-forecasts: traffic, pharmacy waits, cold-aisle availability and wet-floor alerts move where the signal lands.',
    nextClick: 'Toggle Winter storm or Flu surge under Signals, then →.',
    run: () => {
      const s = S();
      s.setPage('twin');
      s.goNation();
      s.clearFilters();
      if (!s.overlays.flu) s.toggleOverlay('flu');
      if (!s.overlays.events) s.toggleOverlay('events');
      if (!s.scenarios.includes('winterStorm')) s.toggleScenario('winterStorm');
      goRegion('Northeast');
    },
  },
  {
    id: 'flyin',
    title: 'Into one store',
    talkingPoint: 'One continuous move from the country to the sales floor. The store is drawn from its own parameters: footprint, aisle layout, pharmacy, drive-thru, clinic, photo, levels. Every beacon is a live reading.',
    nextClick: 'Scroll to walk the store, or → for the locked cases.',
    run: () => {
      const s = S();
      seat('districtLeader');
      s.clearScenarios();
      s.flyIn(HOME);
    },
  },
  {
    id: 'locked',
    title: 'Locked cases',
    talkingPoint: 'For every case: how many shoppers approached, how long they waited, how quickly a colleague arrived and whether the product reached a basket. The walk-aways are the cost of the lock, case by case.',
    nextClick: 'Open the Camera tab, or page the colleague under Actions. Then →.',
    inStore: true,
    run: () => zone('locked'),
  },
  {
    id: 'shelf',
    title: 'Out-of-stocks and signage, to the SKU',
    talkingPoint: 'Shelf cameras read every facing against the planogram and every tag against the price file. An empty facing says why: stock is in the backroom, the system count is wrong, or there is none in the building. A wrong tag names the SKU.',
    nextClick: 'Pick a bay in the Shelf tab; try End caps (4) and Seasonal (5). Then →.',
    inStore: true,
    run: () => zone('aisles'),
  },
  {
    id: 'waits',
    title: 'Wait times at every service point',
    talkingPoint: 'Staffed checkout, self-checkout, pharmacy pickup, drive-thru and photo, each against its own promise, with the hour-by-hour curve behind it. When a line passes the promise, the person who can open a register is one click away.',
    nextClick: 'Open Pharmacy (7), then the manager chip. Then →.',
    inStore: true,
    run: () => zone('pharmacy'),
  },
  {
    id: 'traffic',
    title: 'Traffic and time in store',
    talkingPoint: 'Entries and exits at the door give traffic by hour and by weekday, how long a visit lasts, and how many people left without buying.',
    nextClick: 'Click any underlined number to open its chart. Then →.',
    inStore: true,
    run: () => zone('entrance'),
  },
  {
    id: 'conditions',
    title: 'Store conditions',
    talkingPoint: 'Yes, this is possible. The same cameras flag a spill, trash or a disorganized section, mark the spot on the floor and time how long it takes to clear. Each alert becomes a task on a handheld.',
    nextClick: 'Assign the alert under Actions. Then → for the dashboard.',
    inStore: true,
    run: () => zone('floor'),
  },
  {
    id: 'dashboard',
    title: 'The dashboard',
    talkingPoint: 'Every question in one list, with its number. Each topic opens on a chart you can re-cut: change the measure, split by region, market, district or store type, switch to a trend, click a row to drill down. Ask in plain words and it sets the same controls; every chart can go to its owner.',
    nextClick: 'Click a region to drill in, or ask: "locked-case response time by area type". Then →.',
    run: () => {
      seat('insights');
      S().clearFilters();
      S().setPage('dashboard');
    },
  },
  {
    id: 'resets',
    title: 'Assortment resets',
    talkingPoint: 'A reset is done when the cameras see the new set, not when a box is ticked. Progress against plan, the stores to chase, and a request for camera proof in one click.',
    nextClick: 'Nudge the stores behind, or ask one for proof. Then →.',
    run: () => {
      seat('merchandising');
      S().setReset('coldflu');
      S().setPage('resets');
    },
  },
  {
    id: 'tests',
    title: 'Test versus control',
    talkingPoint: 'Also possible, and nearly free: every store is already measured daily, so any change can be read against matched stores that did not get it. The read gives the effect, its likely range and the chance it is noise.',
    nextClick: 'Open "Set up a test" and pick stores with the same filters. Then →.',
    run: () => {
      seat('insights');
      S().setExperiment('callbutton');
      S().setPage('experiments');
    },
  },
  {
    id: 'reach',
    title: 'From a number to a person',
    talkingPoint: 'Every issue has an owner and a way to reach them: a page to a handheld, a Teams message, a call, a task with a due time, a store visit. What was sent, seen and done is in Activity for every seat.',
    nextClick: 'Open Activity (bell, top right). End of tour.',
    run: () => {
      const s = S();
      seat('districtLeader');
      s.setPage('twin');
      s.goNation();
      goToScope('districtLeader');
      s.toggleActivity(true);
    },
  },
];

export function runTourStep(i: number) {
  const idx = Math.max(0, Math.min(TOUR.length - 1, i));
  useApp.getState().setTourStep(idx);
  const step = TOUR[idx];
  const st = useApp.getState();
  if (step.id !== 'reach' && st.activityOpen) st.toggleActivity(false);
  if (step.inStore && (st.view !== 'store' || st.page !== 'twin')) {
    // Coming from the map or a page: land in the store first, then open the zone.
    const fast = st.view === 'store';
    st.setPage('twin');
    if (!fast) st.flyIn(st.storeId ?? HOME);
    setTimeout(
      () => {
        if (useApp.getState().tourStep !== idx) return;
        if (useApp.getState().view !== 'store') useApp.getState().arrive();
        step.run();
      },
      fast ? 60 : FLY_MS,
    );
    return;
  }
  step.run();
}
