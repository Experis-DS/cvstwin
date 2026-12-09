import { useEffect } from 'react';
import { Scene } from './scene/Scene';
import { useApp, DRAWER_TABS, type DrawerTab, type Page } from './state/store';
import { useStoreData } from './scene/useStoreData';
import { TopBar, ContextBar, Scrubber, MapControls, StopLabel, PresenterHud, Toast } from './ui/Chrome';
import { goNational } from './map/nav';
import { Drawer } from './ui/Drawer';
import { AiPanel } from './ui/AiPanel';
import { RightRail } from './ui/RightRail';
import { Dashboard } from './ui/Dashboard';
import { Resets } from './ui/Resets';
import { Experiments } from './ui/Experiments';
import { Lens } from './ui/Lens';
import { ReachComposer, ActivityPanel } from './ui/Reach';
import { Hotkeys } from './presenter/Hotkeys';
import { useClock } from './scene/useClock';
import { useWarmCache } from './ai/warm';
import { storeById } from './data/stores';
import { roleById, anchorStore } from './data/roles';
import { KPI_META, type KpiId } from './data/rollup';
import { OVERLAYS, type OverlayKey } from './data/world';
import { EXPERIMENTS } from './data/experiments';
import { RESETS } from './data/resets';

const PAGES: Page[] = ['twin', 'dashboard', 'resets', 'experiments'];

/**
 * Deep links, so any view can be shared or screenshotted:
 * ?role= &page= &store= &zone= &tab= &fixture= &p= &scenarios= &hour= &overlays= &lens= &exp= &reset= &activity &tour
 */
function applyUrl() {
  const q = new URLSearchParams(location.search);
  const s = () => useApp.getState();
  const role = roleById(s().role);
  const store = q.get('store');
  const page = q.get('page');

  if (store && storeById(store)) {
    s().flyIn(store);
    s().arrive();
    const p = q.get('p');
    if (p) s().setPathTarget(Number(p));
    const z = q.get('zone');
    if (z) s().focusZone(z);
    const tab = q.get('tab');
    if (tab && DRAWER_TABS.includes(tab as DrawerTab)) s().setDrawerTab(tab as DrawerTab);
    const fx = q.get('fixture');
    if (fx) s().setFixture(Number(fx));
  } else if (role.home === 'twin' && !page) {
    // A store seat opens in its own store.
    s().flyIn(anchorStore(role.scope).id);
    s().arrive();
  } else {
    // Always open on the whole country. The seat's own stores are highlighted on it;
    // switching seats in the top bar is what zooms to a district or region.
    goNational();
  }
  if (page && PAGES.includes(page as Page)) s().setPage(page as Page);
  else if (!store && role.home === 'dashboard') s().setPage('dashboard');

  const sc = q.get('scenarios');
  if (sc) for (const id of sc.split(',')) if (id && !s().scenarios.includes(id)) s().toggleScenario(id);
  const ov = q.get('overlays');
  if (ov !== null) {
    const want = ov.split(',');
    for (const o of OVERLAYS) if (s().overlays[o.key as OverlayKey] !== want.includes(o.key)) s().toggleOverlay(o.key as OverlayKey);
  }
  const h = q.get('hour');
  if (h) {
    s().setLive(false);
    s().setHour(Number(h));
  }
  const lens = q.get('lens');
  if (lens && lens in KPI_META) s().openLens({ kpi: lens as KpiId, storeId: q.get('lensStore') ?? undefined });
  const exp = q.get('exp');
  if (exp && EXPERIMENTS.some((e) => e.id === exp)) s().setExperiment(exp);
  const reset = q.get('reset');
  if (reset && RESETS.some((r) => r.id === reset)) s().setReset(reset);
  if (q.has('activity')) s().toggleActivity(true);
  if (q.has('tour') && !s().presenterHud) s().togglePresenterHud();
}

export default function App() {
  const view = useApp((s) => s.view);
  const page = useApp((s) => s.page);
  const storeId = useApp((s) => s.storeId);
  const currentStop = useApp((s) => s.currentStop);
  const { store, layout, snaps, ctx, beacons } = useStoreData(storeId);
  useClock();
  useWarmCache();
  useEffect(applyUrl, []);

  const stopLabel = layout?.stops.find((s) => s.id === currentStop)?.label ?? '';
  const twin = page === 'twin';

  return (
    <>
      <Scene />
      <TopBar />
      <ContextBar />
      <Hotkeys />
      {twin && view === 'nation' && <RightRail />}
      {twin && view === 'store' && store && snaps && ctx && (
        <>
          <StopLabel label={stopLabel} />
          <AiPanel store={store} snaps={snaps} ctx={ctx} />
          <Drawer store={store} snaps={snaps} ctx={ctx} beacons={beacons} />
        </>
      )}
      <Dashboard />
      <Resets />
      <Experiments />
      <Scrubber />
      <MapControls />
      <Lens />
      <ActivityPanel />
      <ReachComposer />
      <PresenterHud />
      <Toast />
    </>
  );
}
