import { useApp } from '../state/store';
import { METROS, STATES, REGION_BBOX, bboxCentre, levelFor, metroInDirection, nearestMetro, nearestState, regionOfState, stateAt, zoomToFit, type MetroPlace, type StatePlace } from './places';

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

/** National centre in km (the map's rest position). */
export const NATIONAL = { zoom: 1, x: 420, z: 230 };
/** The whole-country frame: the same zoom, with the map held left of centre so the rail on the right covers ocean, not stores. */
export const NATIONAL_VIEW = { zoom: 0.76, x: 1050, z: 330 };
export const SNAP_ZOOM = 1.6;

export const nav: { goal: MapGoal | null; snap: MetroPlace | null; dragging: boolean; snapScreen: [number, number] | null } = { goal: { ...NATIONAL_VIEW }, snap: null, dragging: false, snapScreen: null };

/** The HQ rail covers ~440 px on the right; fit and centre into what's left. */
const RAIL_PX = 440;
const aspect = () => (typeof window !== 'undefined' ? (window.innerWidth - RAIL_PX) / Math.max(1, window.innerHeight) : 16 / 9);
/** km to shift a goal centre so it sits mid-way in the uncovered width, at a given zoom (VIEW_H_KM / viewport height per px). */
const railShiftKm = (zoom: number) => (typeof window !== 'undefined' ? (RAIL_PX / 2) * (3000 / Math.max(1, window.innerHeight)) / zoom : 0);

function setPlace(p: { region?: string; state?: string; market?: string }) {
  useApp.getState().setMapPlace(p);
}

export function goNational() {
  nav.goal = { ...NATIONAL_VIEW };
  nav.snap = null;
  setPlace({});
}

export function goRegion(region: string) {
  const b = REGION_BBOX[region];
  if (!b) return;
  const c = bboxCentre(b);
  const zoom = Math.min(3.8, zoomToFit(b, aspect(), 0.8));
  nav.goal = { zoom, x: c.x + railShiftKm(zoom), z: c.z };
  nav.snap = null;
  setPlace({ region });
}

export function goState(state: StatePlace) {
  const c = bboxCentre(state.bbox);
  const zoom = Math.max(4.2, Math.min(11.5, zoomToFit(state.bbox, aspect(), 0.78)));
  nav.goal = { zoom, x: c.x + railShiftKm(zoom), z: c.z };
  nav.snap = null;
  setPlace({ region: regionOfState(state.name), state: state.name });
}

export function goMetro(m: MetroPlace, zoom = 20) {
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
  if (zoom < 1.25) {
    nav.goal = { ...NATIONAL_VIEW, zoom };
    setPlace({});
    return;
  }
  const x = p.x + (NATIONAL.x - w.x) / zoom;
  const z = p.z + (NATIONAL.z - w.z) / zoom;
  nav.goal = { zoom, x, z };
  placeFromCentre(x, z, zoom);
}

/** After a drag: the metro the drag was heading for, else the nearest to the new centre. */
export function snapAfterDrag(cx: number, cz: number, dx: number, dz: number, zoom: number) {
  if (zoom < SNAP_ZOOM) {
    placeFromCentre(cx, cz, zoom);
    return;
  }
  const m = (Math.hypot(dx, dz) > 20 ? metroInDirection(cx, cz, dx, dz, nav.snap?.name) : null) ?? nearestMetro(cx, cz);
  nav.snap = m;
  nav.goal = { zoom, x: m.x, z: m.z };
  setPlace({ region: m.region, state: m.state ?? undefined, market: m.name });
}
