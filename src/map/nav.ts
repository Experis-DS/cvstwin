import { useApp } from '../state/store';
import { METROS, STATES, REGION_BBOX, CONUS_BBOX, bboxCentre, fitZoom, levelFor, nearestMetro, nearestState, regionOfState, stateAt, zoomToFit, type MetroPlace, type StatePlace } from './places';

/**
 * Map navigation shared by the click ladder (NationMap) and the camera
 * (Scene › MapCamera). `goal` is where the camera is easing to — a zoom and
 * a km centre; `snap` is the metro the view is magnetised to. The camera
 * reads these every frame; wheel and drag write them.
 */

export interface MapGoal {
  zoom: number;
  x: number;
  z: number;
}

/** World anchor of the screen centre in km (the camera looks here). */
export const NATIONAL = { zoom: 1, x: 420, z: 230 };
export const SNAP_ZOOM = 1.6;
export const ZOOM_MAX = 26;

/** The side panel covers this much of the right edge on the map; fit and centre into what is left. */
const RAIL_PX = 400;
const TOP_PX = 170;
const vw = () => (typeof window !== 'undefined' ? window.innerWidth : 1600);
const vh = () => (typeof window !== 'undefined' ? window.innerHeight : 900);
const rail = () => (vw() < 900 ? 0 : RAIL_PX);
const aspect = () => (vw() - rail()) / Math.max(1, vh());
/** km to shift a goal centre so it sits mid-way in the uncovered width, at a given zoom. */
const railShiftKm = (zoom: number) => ((rail() / 2) * (3000 / Math.max(1, vh()))) / zoom;

/**
 * The whole-country frame for this window: the lower 48 fitted into the space left of the
 * side panel and below the bars. Recomputed on resize, so it is never cut off.
 */
export function homeView(): MapGoal {
  // Fit into the height left under the bars as well as the width left of the panel.
  const usable = (vh() - TOP_PX) / Math.max(1, vh());
  const zoom = Math.max(0.3, Math.min(1.15, fitZoom(CONUS_BBOX, (aspect() * 0.97) / usable, 0.8 * usable)));
  const c = bboxCentre(CONUS_BBOX);
  return { zoom, x: c.x + railShiftKm(zoom), z: c.z - ((TOP_PX / 2) * (3000 / Math.max(1, vh()))) / zoom };
}
export const minZoom = () => homeView().zoom;

export const nav: { goal: MapGoal | null; snap: MetroPlace | null; dragging: boolean; snapScreen: [number, number] | null; now: MapGoal; atHome: boolean } = { goal: homeView(), snap: null, dragging: false, snapScreen: null, now: homeView(), atHome: true };

function setPlace(p: { region?: string; state?: string; market?: string }) {
  useApp.getState().setMapPlace(p);
}

export function goNational() {
  nav.goal = homeView();
  nav.atHome = true;
  nav.snap = null;
  setPlace({});
}

export function goRegion(region: string) {
  const b = REGION_BBOX[region];
  if (!b) return;
  const c = bboxCentre(b);
  const zoom = Math.min(3.8, zoomToFit(b, aspect(), 0.8));
  nav.atHome = false;
  nav.goal = { zoom, x: c.x + railShiftKm(zoom), z: c.z };
  nav.snap = null;
  setPlace({ region });
}

export function goState(state: StatePlace) {
  const c = bboxCentre(state.bbox);
  const zoom = Math.max(4.2, Math.min(11.5, zoomToFit(state.bbox, aspect(), 0.78)));
  nav.atHome = false;
  nav.goal = { zoom, x: c.x + railShiftKm(zoom), z: c.z };
  nav.snap = null;
  setPlace({ region: regionOfState(state.name), state: state.name });
}

export function goMetro(m: MetroPlace, zoom = 20) {
  nav.atHome = false;
  nav.goal = { zoom, x: m.x + railShiftKm(zoom), z: m.z };
  nav.snap = m;
  setPlace({ region: m.region, state: m.state ?? nearestState(m.x, m.z).name, market: m.name });
}

/** One rung down the ladder from a click at a km point: national › region › state › city › store. */
export function ladderClick(x: number, z: number, zoom: number) {
  const level = levelFor(zoom);
  if (level === 0) {
    const st = stateAt(x, z);
    goRegion(st ? regionOfState(st.name) : nearestMetro(x, z).region);
    return 'region';
  }
  if (level === 1) {
    goState(stateAt(x, z) ?? nearestState(x, z));
    return 'state';
  }
  if (level === 2) {
    const st = stateAt(x, z);
    // Prefer a metro in the clicked state; else the nearest anywhere.
    const inState = st ? METROS.filter((m) => m.state === st.name) : [];
    goMetro(inState.length ? nearestMetro(x, z, (m) => m.state === st!.name) : nearestMetro(x, z));
    return 'city';
  }
  return 'store';
}

/** One rung up (Esc / Backspace / crumb). */
export function ladderUp() {
  const { mapPlace } = useApp.getState();
  // Climb from where the camera is heading, so two quick presses climb two rungs.
  const level = nav.goal ? levelFor(nav.goal.zoom) : useApp.getState().mapLevel;
  if (level >= 3 && mapPlace.state) {
    const st = STATES.find((s) => s.name === mapPlace.state);
    if (st) return goState(st);
  }
  if (level >= 2 && mapPlace.region) return goRegion(mapPlace.region);
  goNational();
}

/** Crumbs follow the view: region and state under the centre, and the metro if one is close. */
export function placeFromCentre(x: number, z: number, zoom: number) {
  const level = levelFor(zoom);
  if (level === 0) return setPlace({});
  const st = stateAt(x, z) ?? nearestState(x, z);
  const m = nearestMetro(x, z);
  const near = Math.hypot(m.x - x, m.z - z) < (level >= 3 ? 220 : 120) / Math.max(1, zoom / 8);
  setPlace({ region: regionOfState(st.name), state: level >= 2 ? st.name : undefined, market: level >= 2 && near ? m.name : undefined });
}

/**
 * Wheel zoom about the cursor: the km point under the pointer stays under it. `p` is that
 * point in km, `w` where it sits in world units right now; the goal centre is solved so that
 * after the zoom the same point projects to the same pixel. Near national, the view eases home.
 */
export function zoomAtCursor(p: { x: number; z: number }, w: { x: number; z: number }, zoom: number) {
  nav.snap = null;
  nav.snapScreen = null;
  const home = homeView();
  if (zoom <= home.zoom * 1.12) {
    // Zoomed all the way out: settle on the whole-country frame.
    nav.goal = home;
    nav.atHome = true;
    setPlace({});
    return;
  }
  nav.atHome = false;
  const x = p.x + (NATIONAL.x - w.x) / zoom;
  const z = p.z + (NATIONAL.z - w.z) / zoom;
  nav.goal = { zoom, x, z };
  placeFromCentre(x, z, zoom);
}

/** Zoom buttons: step in or out about the centre of the view. */
export function zoomStep(factor: number) {
  const home = homeView();
  const zoom = Math.max(home.zoom, Math.min(ZOOM_MAX, nav.now.zoom * factor));
  nav.snap = null;
  if (zoom <= home.zoom * 1.12) return goNational();
  nav.atHome = false;
  // Keep what is in the middle of the uncovered map in the middle.
  const cx = nav.now.x - railShiftKm(nav.now.zoom);
  nav.goal = { zoom, x: cx + railShiftKm(zoom), z: nav.now.z };
  placeFromCentre(cx, nav.now.z, zoom);
}

/** After a drag: leave the map where the hand left it, and update the crumbs. */
export function settleAfterDrag(cx: number, cz: number, zoom: number) {
  nav.atHome = false;
  nav.snap = null;
  nav.goal = null;
  placeFromCentre(cx - railShiftKm(zoom), cz, zoom);
}

if (typeof window !== 'undefined') (window as unknown as { __nav: typeof nav }).__nav = nav;
