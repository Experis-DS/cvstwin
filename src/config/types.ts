/**
 * Config schema. Zones, metrics, thresholds, beacon anchors, insight
 * templates, signals and the store roster are all data — see EXTENDING.md.
 * Nothing client-specific lives in the 3D mechanism.
 */

export type Unit = '%' | 'min' | '$' | 'n' | '/hr' | 'hr' | 'd' | 's' | 'x' | 'pts';

export interface Curve {
  /** Baseline value. */
  base: number;
  /** Peak-hour bumps: [hour, amplitude, width-in-hours]. Additive. */
  bumps?: [number, number, number][];
  /** Linear drift across the day per hour. */
  slope?: number;
  /** Noise amplitude (fraction of base) for week-over-week variation. */
  noise?: number;
  /** Clamp. */
  min?: number;
  max?: number;
  /** Round to this many decimals. */
  decimals?: number;
}

/** Store services and formats — the same switches the estate filters use. */
export interface StoreFeatures {
  inTarget: boolean;
  multiLevel: boolean;
  minuteClinic: boolean;
  driveThru: boolean;
  open24: boolean;
  photoLab: boolean;
}
export type FeatureKey = keyof StoreFeatures;

export interface MetricConfig {
  id: string;
  label: string;
  unit: Unit;
  /** Which direction is good. */
  better: 'high' | 'low';
  /** Thresholds in metric units. warn/alert compared using `better`. */
  warn?: number;
  alert?: number;
  curve: Curve;
  /** Show in hover card: 'headline' | 'support' | undefined. */
  role?: 'headline' | 'support';
  /** Which story keys bias this metric and by how much (multiplier on the deviation). */
  storyBias?: Record<string, number>;
  /** Signal multipliers by signal id. */
  scenario?: Record<string, number>;
  /** Only present in stores with this service (drive-thru wait, clinic wait…). */
  requires?: FeatureKey;
  /** KPI this metric feeds in the estate roll-up, if any — makes the number a door to its chart. */
  kpi?: string;
}

export type IntegrationKey = 'tasks' | 'teams' | 'radio' | 'inventory' | 'pos' | 'rx' | 'planogram' | 'facilities' | 'vision';

export interface ActionTemplate {
  id: string;
  label: string;
  /** Mustache-ish template: {{metricId}} substitutes formatted values. */
  impact: string;
  /** Role key in the people directory (data/people.ts) — who the action routes to. */
  owner: string;
  /** Which integration the action routes through. */
  via?: IntegrationKey;
}

/** How a zone's detail tab is drawn. */
export type ZonePanel = 'traffic' | 'queue' | 'shelf' | 'locked' | 'conditions';

export interface ZoneConfig {
  id: string;
  name: string;
  short: string;
  hotkey: string;
  /** Which of the client's priorities this zone answers (shown as a quiet tag). */
  priority: string;
  panel: ZonePanel;
  /** Beacon anchor key resolved against the store template layout. */
  anchor: string;
  /** Extra anchors (each aisle, case, lane) — resolved as lists. */
  subAnchors?: string[];
  /** Named dolly stop this zone belongs to. */
  stop: string;
  /** Hidden in stores without any of these services. */
  requiresAny?: FeatureKey[];
  /** Hidden in stores of these formats (a pharmacy inside a Target has no front end of its own). */
  excludeIf?: FeatureKey[];
  /** Talking point for the presenter HUD. */
  talkingPoint: string;
  /** Estate KPIs this zone evidences, headline first — links the drawer to the dashboard and back. */
  kpis?: string[];
  metrics: MetricConfig[];
  /** Fallback narrative template if the model is unreachable and nothing is cached. */
  narrativeTemplate: string;
  actions: ActionTemplate[];
  /** Signals the AI is told it may cite. */
  signals: string[];
}

export interface ScenarioConfig {
  id: string;
  /** Which overlay family the signal belongs to. */
  kind: 'weather' | 'health' | 'event';
  label: string;
  short?: string;
  hotkey?: string;
  /** One line of what moves, for the signal bar and the AI prompt. */
  brief: string;
  description: string;
  /** The feed that would raise this signal in production. */
  source: string;
  /** Zone ids whose urgency is bumped and by how much (0..1). */
  urgency: Record<string, number>;
  /** Beacons that appear only under this signal. */
  extraBeacons?: { zone: string; anchor: string; label: string }[];
  /** Applies to stores whose `market` matches, or all if omitted. */
  markets?: string[];
  /** Applies to stores in these regions, or all if omitted. */
  regions?: Region[];
}

export type AreaType = 'Urban' | 'Suburban' | 'Rural';
/** Front-store layout: aisles run north–south to the back wall, or a central drive aisle with gondolas either side. */
export type AisleLayout = 'N/S' | 'Drive aisle';
export type Footprint = 'S' | 'M' | 'L';
export type Region = 'Northeast' | 'Southeast' | 'Midwest' | 'South Central' | 'Mountain' | 'West';

export interface StoreTemplateParams {
  footprint: Footprint;
  /** Front-store gondola runs. */
  aisles: number;
  /** Promotional end caps (front and back of the runs). */
  endCaps: number;
  /** Locked display cases. */
  lockedCases: number;
  /** Staffed front registers. */
  registers: number;
  /** Self-checkout kiosks. */
  selfCheckouts: number;
  /** Pharmacy counter windows (drop-off, pick-up, consult). */
  rxWindows: number;
}

export interface StoreConfig {
  id: string;
  /** Four-digit store number shown in the UI. */
  number: string;
  name: string;
  city: string;
  /** Market (metro) the store rolls up to. */
  market: string;
  /** District within the market — a district leader's span. */
  district: string;
  region: Region;
  area: AreaType;
  layout: AisleLayout;
  features: StoreFeatures;
  lat: number;
  lng: number;
  /** Curated stores are drillable and rendered as pills. */
  drillable: boolean;
  template: StoreTemplateParams;
  /** Story keys with weights that bias which zones run hot. */
  story: Record<string, number>;
  storyLine: string;
}
