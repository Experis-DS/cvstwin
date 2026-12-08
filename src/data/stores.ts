import curated from '../config/stores.json';
import type { StoreConfig, Region, StoreTemplateParams, AreaType, AisleLayout, StoreFeatures, FeatureKey } from '../config/types';
import { rng } from './rng';

/**
 * Store roster: six curated, drillable twins plus roughly nine thousand
 * display stores scattered across US metros at plausible coordinates.
 * Locations are metros, not real store addresses. Every store carries the
 * attributes the estate filters use: area type, front-store layout,
 * in-Target, multi-level, MinuteClinic, drive-thru, 24-hour, photo lab.
 */

type Metro = [name: string, lat: number, lng: number, region: Region, count: number];

// prettier-ignore
const METROS: Metro[] = [
  ['New York', 40.7128, -74.006, 'Northeast', 265], ['Los Angeles', 34.0522, -118.2437, 'West', 215], ['Chicago', 41.8781, -87.6298, 'Midwest', 172],
  ['Dallas–Fort Worth', 32.7767, -96.797, 'South Central', 178], ['Houston', 29.7604, -95.3698, 'South Central', 152], ['Atlanta', 33.749, -84.388, 'Southeast', 122],
  ['Miami', 25.7617, -80.1918, 'Southeast', 112], ['Philadelphia', 39.9526, -75.1652, 'Northeast', 96], ['Phoenix', 33.4484, -112.074, 'Mountain', 96],
  ['Washington', 38.9072, -77.0369, 'Northeast', 88], ['Boston', 42.3601, -71.0589, 'Northeast', 72], ['San Francisco Bay', 37.7749, -122.4194, 'West', 96],
  ['Riverside', 33.9806, -117.3755, 'West', 70], ['Detroit', 42.3314, -83.0458, 'Midwest', 86], ['Seattle', 47.6062, -122.3321, 'West', 66],
  ['Minneapolis', 44.9778, -93.265, 'Midwest', 60], ['San Diego', 32.7157, -117.1611, 'West', 56], ['Tampa', 27.9506, -82.4572, 'Southeast', 62],
  ['Denver', 39.7392, -104.9903, 'Mountain', 56], ['St. Louis', 38.627, -90.1994, 'Midwest', 52], ['Baltimore', 39.2904, -76.6122, 'Northeast', 46],
  ['Charlotte', 35.2271, -80.8431, 'Southeast', 56], ['Orlando', 28.5383, -81.3792, 'Southeast', 56], ['San Antonio', 29.4241, -98.4936, 'South Central', 56],
  ['Portland', 45.5152, -122.6784, 'West', 40], ['Sacramento', 38.5816, -121.4944, 'West', 42], ['Pittsburgh', 40.4406, -79.9959, 'Northeast', 40],
  ['Las Vegas', 36.1699, -115.1398, 'Mountain', 46], ['Austin', 30.2672, -97.7431, 'South Central', 52], ['Cincinnati', 39.1031, -84.512, 'Midwest', 40],
  ['Kansas City', 39.0997, -94.5786, 'Midwest', 40], ['Columbus', 39.9612, -82.9988, 'Midwest', 42], ['Indianapolis', 39.7684, -86.1581, 'Midwest', 40],
  ['Cleveland', 41.4993, -81.6944, 'Midwest', 40], ['Nashville', 36.1627, -86.7816, 'Southeast', 42], ['Virginia Beach', 36.8529, -75.978, 'Southeast', 30],
  ['Providence', 41.824, -71.4128, 'Northeast', 24], ['Milwaukee', 43.0389, -87.9065, 'Midwest', 30], ['Jacksonville', 30.3322, -81.6557, 'Southeast', 36],
  ['Oklahoma City', 35.4676, -97.5164, 'South Central', 36], ['Raleigh', 35.7796, -78.6382, 'Southeast', 36], ['Memphis', 35.1495, -90.049, 'Southeast', 30],
  ['Richmond', 37.5407, -77.436, 'Southeast', 26], ['Louisville', 38.2527, -85.7585, 'Southeast', 30], ['New Orleans', 29.9511, -90.0715, 'South Central', 30],
  ['Salt Lake City', 40.7608, -111.891, 'Mountain', 30], ['Hartford', 41.7658, -72.6734, 'Northeast', 20], ['Buffalo', 42.8864, -78.8784, 'Northeast', 24],
  ['Birmingham', 33.5186, -86.8104, 'Southeast', 30], ['Rochester', 43.1566, -77.6088, 'Northeast', 16], ['Grand Rapids', 42.9634, -85.6681, 'Midwest', 20],
  ['Tucson', 32.2226, -110.9747, 'Mountain', 24], ['Tulsa', 36.154, -95.9928, 'South Central', 26], ['Fresno', 36.7378, -119.7871, 'West', 20],
  ['Omaha', 41.2565, -95.9345, 'Midwest', 20], ['Greenville', 34.8526, -82.394, 'Southeast', 20], ['Albuquerque', 35.0844, -106.6504, 'Mountain', 20],
  ['Bakersfield', 35.3733, -119.0187, 'West', 16], ['Albany', 42.6526, -73.7562, 'Northeast', 16], ['Knoxville', 35.9606, -83.9207, 'Southeast', 20],
  ['McAllen', 26.2034, -98.23, 'South Central', 26], ['Baton Rouge', 30.4515, -91.1871, 'South Central', 20], ['El Paso', 31.7619, -106.485, 'South Central', 26],
  ['New Haven', 41.3083, -72.9279, 'Northeast', 12], ['Allentown', 40.6084, -75.4902, 'Northeast', 12], ['Columbia', 34.0007, -81.0348, 'Southeast', 18],
  ['Dayton', 39.7589, -84.1916, 'Midwest', 16], ['Charleston', 32.7765, -79.9311, 'Southeast', 16], ['Greensboro', 36.0726, -79.792, 'Southeast', 16],
  ['Stockton', 37.9577, -121.2908, 'West', 12], ['Fort Myers', 26.6406, -81.8723, 'Southeast', 20], ['Colorado Springs', 38.8339, -104.8214, 'Mountain', 16],
  ['Little Rock', 34.7465, -92.2896, 'South Central', 20], ['Boise', 43.615, -116.2023, 'Mountain', 16], ['Lakeland', 28.0395, -81.9498, 'Southeast', 12],
  ['Des Moines', 41.5868, -93.625, 'Midwest', 16], ['Winston-Salem', 36.0999, -80.2442, 'Southeast', 12], ['Madison', 43.0731, -89.4012, 'Midwest', 12],
  ['Syracuse', 43.0481, -76.1474, 'Northeast', 10], ['Wichita', 37.6872, -97.3301, 'Midwest', 16], ['Toledo', 41.6528, -83.5379, 'Midwest', 12],
  ['Augusta', 33.4735, -82.0105, 'Southeast', 10], ['Jackson', 32.2988, -90.1848, 'Southeast', 16], ['Harrisburg', 40.2732, -76.8867, 'Northeast', 10],
  ['Chattanooga', 35.0456, -85.3097, 'Southeast', 12], ['Spokane', 47.6588, -117.426, 'West', 10], ['Lexington', 38.0406, -84.5037, 'Southeast', 12],
  ['Pensacola', 30.4213, -87.2169, 'Southeast', 10], ['Mobile', 30.6954, -88.0399, 'Southeast', 12], ['Huntsville', 34.7304, -86.5861, 'Southeast', 12],
  ['Shreveport', 32.5252, -93.7502, 'South Central', 12], ['Corpus Christi', 27.8006, -97.3964, 'South Central', 16], ['Lubbock', 33.5779, -101.8552, 'South Central', 10],
  ['Amarillo', 35.222, -101.8313, 'South Central', 8], ['Reno', 39.5296, -119.8138, 'Mountain', 10], ['Savannah', 32.0809, -81.0912, 'Southeast', 10],
  ['Tallahassee', 30.4383, -84.2807, 'Southeast', 8], ['Fayetteville', 36.0626, -94.1574, 'South Central', 12], ['Sioux Falls', 43.5446, -96.7311, 'Midwest', 6],
  ['Billings', 45.7833, -108.5007, 'Mountain', 4], ['Fargo', 46.8772, -96.7898, 'Midwest', 5], ['Cheyenne', 41.14, -104.8202, 'Mountain', 3],
  ['Portland ME', 43.6591, -70.2568, 'Northeast', 6], ['Burlington', 44.4759, -73.2121, 'Northeast', 3], ['Springfield', 37.2089, -93.2923, 'Midwest', 10],
  ['Youngstown', 41.0998, -80.6495, 'Midwest', 8], ['Scranton', 41.4089, -75.6624, 'Northeast', 8], ['Provo', 40.2338, -111.6585, 'Mountain', 8],
  ['Modesto', 37.6391, -120.9969, 'West', 8], ['Santa Rosa', 38.4404, -122.7141, 'West', 6], ['Eugene', 44.0521, -123.0868, 'West', 6],
  ['Lansing', 42.7325, -84.5555, 'Midwest', 8], ['Peoria', 40.6936, -89.589, 'Midwest', 8], ['Evansville', 37.9716, -87.5711, 'Midwest', 8],
  ['Montgomery', 32.3668, -86.3, 'Southeast', 8], ['Macon', 32.8407, -83.6324, 'Southeast', 6], ['Asheville', 35.5951, -82.5515, 'Southeast', 6],
  ['Waco', 31.5493, -97.1467, 'South Central', 8], ['Tyler', 32.3513, -95.3011, 'South Central', 8], ['Beaumont', 30.0802, -94.1266, 'South Central', 8],
  ['Killeen', 31.1171, -97.7278, 'South Central', 8], ['Laredo', 27.5306, -99.4803, 'South Central', 8], ['Santa Fe', 35.687, -105.9378, 'Mountain', 4],
  ['Bozeman', 45.677, -111.0429, 'Mountain', 3], ['Rapid City', 44.0805, -103.231, 'Midwest', 4], ['Duluth', 46.7867, -92.1005, 'Midwest', 4],
];

/** Metro seeds sum to ~4,190; scaled so the synthetic estate lands near nine thousand stores. */
export const ROSTER_SCALE = 2.146;
const scaled = (count: number) => Math.max(2, Math.round(count * ROSTER_SCALE));

export const REGIONS: Region[] = ['Northeast', 'Southeast', 'Midwest', 'South Central', 'Mountain', 'West'];
export const AREAS: AreaType[] = ['Urban', 'Suburban', 'Rural'];
export const LAYOUTS: AisleLayout[] = ['N/S', 'Drive aisle'];
export const FEATURES: { key: FeatureKey; label: string; short: string }[] = [
  { key: 'inTarget', label: 'In Target stores', short: 'In Target' },
  { key: 'multiLevel', label: 'Multi-level stores', short: 'Multi-level' },
  { key: 'minuteClinic', label: 'Stores with MinuteClinic', short: 'MinuteClinic' },
  { key: 'driveThru', label: 'Stores with drive-thru', short: 'Drive-thru' },
  { key: 'open24', label: '24-hour stores', short: '24-hour' },
  { key: 'photoLab', label: 'Stores with photo labs', short: 'Photo lab' },
];

export function marketTier(count: number) {
  return count >= 120 ? 1 : count >= 40 ? 2 : 3;
}

export function templateFor(footprint: 'S' | 'M' | 'L', inTarget: boolean): StoreTemplateParams {
  if (inTarget) return { footprint: 'S', aisles: 3, endCaps: 2, lockedCases: 1, registers: 1, selfCheckouts: 0, rxWindows: 2 };
  switch (footprint) {
    case 'L':
      return { footprint: 'L', aisles: 9, endCaps: 10, lockedCases: 7, registers: 3, selfCheckouts: 6, rxWindows: 3 };
    case 'M':
      return { footprint: 'M', aisles: 7, endCaps: 8, lockedCases: 5, registers: 2, selfCheckouts: 4, rxWindows: 3 };
    default:
      return { footprint: 'S', aisles: 5, endCaps: 4, lockedCases: 3, registers: 1, selfCheckouts: 2, rxWindows: 2 };
  }
}

const STORY_KEYS = ['lockedSlow', 'understaffed', 'oos', 'tagGaps', 'trafficHigh', 'rxBacklog', 'messy', 'resetLag', 'scoTrouble'];
const STORY_LINE: Record<string, string> = {
  lockedSlow: 'Shoppers wait too long at the locked cases.',
  understaffed: 'Thin on floor coverage this week.',
  oos: 'Holes on the shelf; replenishment lagging.',
  tagGaps: 'Shelf tags trailing the last price change.',
  trafficHigh: 'High-traffic store; lines at the front.',
  rxBacklog: 'Pharmacy queue runs long in the evening.',
  messy: 'Floor conditions slipping.',
  resetLag: 'Behind on the current reset.',
  scoTrouble: 'Self-checkout needs a colleague too often.',
};

export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');

/** Short tags for a store's services and format, in filter order. */
export function featureTags(s: StoreConfig): string[] {
  return FEATURES.filter((f) => s.features[f.key]).map((f) => f.short);
}
export const describeStore = (s: StoreConfig) => [s.area, s.layout === 'N/S' ? 'N/S aisles' : 'Drive aisle', ...featureTags(s)].join(' · ');

function generateDisplayStores(): StoreConfig[] {
  const r = rng('cvs-stores-v1');
  const out: StoreConfig[] = [];
  let serial = 0;
  for (const [market, lat, lng, region, seed] of METROS) {
    const count = scaled(seed);
    const tier = marketTier(count);
    const spread = count > 200 ? 0.62 : count > 80 ? 0.4 : count > 24 ? 0.22 : 0.1;
    const districts = Math.max(1, Math.round(count / 17));
    for (let i = 0; i < count; i++) {
      // Radial scatter, denser toward the centre. Distance from the centre decides urban / suburban / rural.
      const ang = r() * Math.PI * 2;
      const u = Math.pow(r(), 0.7);
      const rad = u * spread;
      const a = r();
      const area: AreaType = tier === 3 ? (u < 0.35 ? 'Suburban' : 'Rural') : u < (tier === 1 ? 0.42 : 0.26) ? 'Urban' : u < 0.86 ? 'Suburban' : 'Rural';
      const inTarget = r() < (area === 'Rural' ? 0.08 : 0.21);
      const footprint: 'S' | 'M' | 'L' = inTarget ? 'S' : area === 'Urban' ? (a < 0.12 ? 'L' : a < 0.6 ? 'M' : 'S') : area === 'Suburban' ? (a < 0.22 ? 'L' : a < 0.9 ? 'M' : 'S') : a < 0.55 ? 'M' : 'S';
      const features: StoreFeatures = {
        inTarget,
        multiLevel: !inTarget && area === 'Urban' && tier === 1 && r() < 0.14,
        minuteClinic: r() < (inTarget ? 0.07 : area === 'Rural' ? 0.05 : 0.15),
        driveThru: !inTarget && r() < (area === 'Urban' ? 0.14 : area === 'Suburban' ? 0.74 : 0.82),
        open24: !inTarget && r() < (area === 'Urban' ? 0.2 : area === 'Suburban' ? 0.06 : 0.01),
        photoLab: !inTarget && r() < 0.86,
      };
      const layout: AisleLayout = inTarget ? 'N/S' : r() < (area === 'Urban' ? 0.78 : 0.52) ? 'N/S' : 'Drive aisle';
      const story: Record<string, number> = {};
      if (r() < 0.27) {
        const keys = inTarget ? ['rxBacklog', 'understaffed', 'oos'] : STORY_KEYS;
        story[keys[Math.floor(r() * keys.length)]] = 0.4 + r() * 0.6;
      }
      if (area === 'Urban' && !inTarget && r() < 0.3) story.lockedSlow = Math.max(story.lockedSlow ?? 0, 0.3 + r() * 0.5);
      // Every store is its own twin: vary the template so no two stores in a metro read identical.
      const template = templateFor(footprint, inTarget);
      if (!inTarget) {
        template.aisles = Math.max(4, template.aisles + (r() < 0.25 ? -1 : r() > 0.8 ? 1 : 0));
        template.lockedCases = Math.max(1, template.lockedCases + (area === 'Urban' ? 2 : area === 'Rural' ? -2 : 0) + (r() < 0.3 ? -1 : 0));
      }
      const number = String(1000 + ((serial * 7919) % 8990)).padStart(4, '0');
      serial++;
      // Districts are wedges around the metro centre, so a district is a contiguous patch of the map.
      const d = Math.min(districts, Math.floor((ang / (Math.PI * 2)) * districts) + 1);
      const storyKey = Object.keys(story)[0];
      out.push({
        id: `${slug(market)}-${i + 1}`,
        number,
        name: `${market} #${number}`,
        city: market,
        market,
        district: `${market} D${String(d).padStart(2, '0')}`,
        region,
        area,
        layout,
        features,
        lat: lat + Math.sin(ang) * rad * 0.8,
        lng: lng + Math.cos(ang) * rad * 1.1,
        drillable: false,
        template,
        story,
        storyLine: `${area} ${inTarget ? 'pharmacy inside a Target' : 'store'} in ${market}.${storyKey ? ' ' + STORY_LINE[storyKey] : ''}`,
      });
    }
  }
  return out;
}

export const CURATED_STORES = curated as unknown as StoreConfig[];
export const DISPLAY_STORES = generateDisplayStores();
export const ALL_STORES: StoreConfig[] = [...CURATED_STORES, ...DISPLAY_STORES];
export const ESTATE_TOTAL = ALL_STORES.length;
const BY_ID = new Map(ALL_STORES.map((s) => [s.id, s]));
export const storeById = (id: string) => BY_ID.get(id);

export interface MarketInfo {
  name: string;
  lat: number;
  lng: number;
  region: Region;
  count: number;
  tier: number;
}
export const MARKETS: MarketInfo[] = METROS.map(([name, lat, lng, region, seed]) => ({ name, lat, lng, region, count: scaled(seed), tier: marketTier(scaled(seed)) }));
export const marketByName = (name: string) => MARKETS.find((m) => m.name === name);

export interface DistrictInfo {
  name: string;
  market: string;
  region: Region;
  stores: StoreConfig[];
}
const districtMap = new Map<string, DistrictInfo>();
for (const s of ALL_STORES) {
  let d = districtMap.get(s.district);
  if (!d) districtMap.set(s.district, (d = { name: s.district, market: s.market, region: s.region, stores: [] }));
  d.stores.push(s);
}
export const DISTRICTS: DistrictInfo[] = [...districtMap.values()];
export const districtByName = (name: string) => districtMap.get(name);

/* ---------- estate filters ---------- */

/** The estate filter: every list is OR within itself, AND across lists. Feature switches are tri-state. */
export interface StoreFilters {
  area: AreaType[];
  layout: AisleLayout[];
  /** true = must have, false = must not have, absent = either. */
  features: Partial<Record<FeatureKey, boolean>>;
}
export const NO_FILTERS: StoreFilters = { area: [], layout: [], features: {} };

export function matchesFilters(s: StoreConfig, f: StoreFilters): boolean {
  if (f.area.length && !f.area.includes(s.area)) return false;
  if (f.layout.length && !f.layout.includes(s.layout)) return false;
  for (const k of Object.keys(f.features) as FeatureKey[]) if (f.features[k] !== undefined && s.features[k] !== f.features[k]) return false;
  return true;
}
export const filterCount = (f: StoreFilters) => f.area.length + f.layout.length + Object.values(f.features).filter((v) => v !== undefined).length;
export function describeFilters(f: StoreFilters): string {
  const parts: string[] = [...f.area, ...f.layout.map((l) => (l === 'N/S' ? 'N/S aisles' : 'Drive aisle'))];
  for (const ft of FEATURES) if (f.features[ft.key] !== undefined) parts.push(f.features[ft.key] ? ft.short : `No ${ft.short.toLowerCase()}`);
  return parts.join(' · ');
}
