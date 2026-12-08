import { useEffect } from 'react';
import { useApp } from '../state/store';
import { ZONES, SCENARIOS, zonesFor } from '../data/metrics';
import { CURATED_STORES, storeById } from '../data/stores';
import { ROLES } from '../data/roles';
import { runTourStep, TOUR } from './tour';
import { setProjector } from '../three/lineart/registry';
import { ladderUp, goNational } from '../map/nav';
import { goToScope } from '../ui/Chrome';

/**
 * Keyboard:
 *  1–9 zones · M map · D dashboard · B resets · X tests · V next seat · N activity
 *  L labels · O orbit · R reset the camera · A store briefing · P tour · ←/→ tour steps
 *  S signals menu · Shift + signal letter (H W T F E) toggles a signal · J projector lines
 *  Esc closes the top layer, then climbs one rung on the map.
 */
export function Hotkeys() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const s = useApp.getState();
      const k = e.key;

      if (k === 'Escape') {
        if (s.reach) s.closeReach();
        else if (s.lens) s.closeLens();
        else if (s.activityOpen) s.toggleActivity(false);
        else if (s.page !== 'twin') s.setPage('twin');
        else if (s.zoneId) s.focusZone(null);
        else if (s.mapFocus) s.setMapFocus(null);
        else if (s.view === 'nation' && s.mapLevel > 0) ladderUp();
        return;
      }
      // A composer or a lens is modal for the keyboard.
      if (s.reach) return;

      const zone = ZONES.find((z) => z.hotkey.toLowerCase() === k.toLowerCase());
      if (zone && !e.shiftKey) {
        const store = storeById(s.storeId ?? CURATED_STORES[0].id) ?? CURATED_STORES[0];
        if (!zonesFor(store).some((z) => z.id === zone.id)) {
          s.say(`${store.name} has no ${zone.name.toLowerCase()}`);
          return;
        }
        if (s.view === 'nation' || s.page !== 'twin') s.flyIn(store.id, { zoneId: zone.id });
        else s.focusZone(s.zoneId === zone.id ? null : zone.id);
        return;
      }
      if (e.shiftKey) {
        const sc = SCENARIOS.find((x) => x.hotkey?.toLowerCase() === k.toLowerCase());
        if (sc) {
          s.toggleScenario(sc.id);
          return;
        }
      }
      switch (k.toLowerCase()) {
        case 'm':
          s.setPage('twin');
          s.goNation();
          goNational();
          break;
        case 'd':
          s.setPage(s.page === 'dashboard' ? 'twin' : 'dashboard');
          break;
        case 'b':
          s.setPage(s.page === 'resets' ? 'twin' : 'resets');
          break;
        case 'x':
          s.setPage(s.page === 'experiments' ? 'twin' : 'experiments');
          break;
        case 'v': {
          const next = ROLES[(ROLES.findIndex((r) => r.id === s.role) + 1) % ROLES.length];
          s.setRole(next.id);
          goToScope(next.id);
          break;
        }
        case 'n':
          s.toggleActivity();
          break;
        case 'l':
          s.toggleLabels();
          break;
        case 's':
          window.dispatchEvent(new CustomEvent('twin:toggle-signals'));
          break;
        case 'r':
          s.resetView();
          break;
        case 'p':
          s.togglePresenterHud();
          break;
        case 'o':
          s.toggleOrbit();
          break;
        case 'a':
          s.toggleAiPanel();
          break;
        case 'j':
          s.toggleProjector();
          setProjector(!s.projector);
          break;
        case 'backspace':
          if (s.view === 'nation' && s.mapLevel > 0) ladderUp();
          break;
        case 'arrowright':
          if (s.presenterHud) runTourStep(Math.min(TOUR.length - 1, s.tourStep + 1));
          break;
        case 'arrowleft':
          if (s.presenterHud) runTourStep(Math.max(0, s.tourStep - 1));
          break;
        case 'arrowdown':
          if (s.view === 'store' && s.page === 'twin') s.nudgePath(1 / 12);
          break;
        case 'arrowup':
          if (s.view === 'store' && s.page === 'twin') s.nudgePath(-1 / 12);
          break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return null;
}
