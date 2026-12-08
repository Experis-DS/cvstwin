/**
 * STYLE — the visual rules of the twin as code constants.
 * Every colour, weight and cadence in the scene and the UI derives from here.
 * See STYLE.md for the rationale.
 */
export const STYLE = {
  /** Twin canvas and every face fill. Nothing in the twin is darker than the text ink. */
  bg: '#FCFCFC',
  /** UI surfaces (cards, sheets) and the page plane behind dashboards. */
  surface: '#FFFFFF',
  plane: '#F5F5F6',
  /** Structure strokes in the twin (walls, slabs, shelving runs). */
  lineStructure: '#B9BBBF',
  /** Emphasis strokes in the twin (props, silhouettes). */
  lineEmphasis: '#7B7E84',
  /** UI hairlines. */
  rule: '#E4E5E8',
  ruleStrong: '#C9CBD0',
  /** Text inks. */
  text: '#1C1C1E',
  textMuted: '#62656B',
  textFaint: '#8D9096',
  /** The single signal colour: CVS red. Beacons, rings, off-target status, primary actions. */
  accent: '#CC0000',
  accentDark: '#A30000',
  accentWash: '#FCEDED',
  /** Reference alternate. Swap via VITE_ACCENT or ?accent= if a neutral look is preferred. */
  accentReference: '#FF3300',

  /** Screen-space line width in CSS px. `projector` toggle bumps to 1.25. */
  lineWidth: 1,
  lineWidthProjector: 1.25,
  /** Line weight multiplier for de-emphasized (non-focused) geometry. */
  unfocusedWeight: 0.4,

  /** Per-vertex screen-space wobble in px. Degrade to 0 before anything else. */
  wobblePx: 0.9,

  /** Signal rings: opacity range and cadence per urgency level. */
  ring: {
    opacityMin: 0.08,
    opacityMax: 0.14,
    /** Seconds per ring cycle by urgency 0..1 (calm → alert). */
    periodCalm: 6.5,
    periodAlert: 1.9,
    /** Number of concurrent rings by urgency. */
    countCalm: 1,
    countAlert: 3,
    /** Max radius in world units (store scale: 1 unit ≈ 1 m). */
    radius: 2.4,
  },

  /** Cursor drift in degrees. */
  parallaxDeg: 2.5,

  /** CVS Health Sans where it is installed; Source Sans 3 (bundled, OFL) everywhere else. */
  font: `'CVS Health Sans', 'Source Sans 3', 'Helvetica Neue', Arial, sans-serif`,
  radius: 10,
  radiusSm: 7,
  shadow: '0 1px 2px rgba(20,20,25,0.05), 0 8px 28px rgba(20,20,25,0.08)',
  shadowSm: '0 1px 2px rgba(20,20,25,0.06)',
};

/**
 * Data-viz inks. One sequential hue (blue, light → dark) carries magnitude; the
 * accent carries "this one needs you"; context series sit in gray. Status steps
 * are reserved for state and always ship with a label.
 */
export const VIZ = {
  seq: ['#cce3fd', '#b6d5f8', '#9dc8f7', '#84b9f3', '#6aabf1', '#519ced', '#338ced', '#257de0', '#2370cd', '#1b64be', '#1757ac', '#0f4a96', '#0e3d7e'],
  /** Ordinal steps for funnels and tiers (each clears 2:1 on white). */
  ordinal: ['#84b9f3', '#519ced', '#257de0', '#1b64be', '#0f4a96'],
  series1: '#257de0',
  context: '#B4B7BD',
  contextSoft: '#DCDEE2',
  grid: '#E9EAEC',
  axis: '#C6C8CC',
  good: '#0aac23',
  goodText: '#006c10',
  warning: '#fbb315',
  serious: '#f18a59',
  critical: '#dc3c3d',
};

function accentFromUrl(): string | undefined {
  try {
    const v = new URLSearchParams(location.search).get('accent');
    return v && /^[0-9a-fA-F]{6}$/.test(v.replace('#', '')) ? `#${v.replace('#', '')}` : undefined;
  } catch {
    return undefined;
  }
}

/** Resolved at load: ?accent=hex › VITE_ACCENT › CVS red. */
export const ACCENT: string = accentFromUrl() ?? (import.meta.env?.VITE_ACCENT as string | undefined) ?? STYLE.accent;
