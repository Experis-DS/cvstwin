import type { Region } from '../config/types';
import { MARKETS } from './stores';
import { hashString } from './rng';

/**
 * Estate-level overlays: what is happening around the stores. Three
 * families — storm and weather watch, the cold-and-flu tracker, and nearby
 * events and festivals — each with the feed that would drive it in
 * production. Synthetic here; the shapes are the real ones.
 */

export type OverlayKey = 'weather' | 'flu' | 'events';
export const OVERLAYS: { key: OverlayKey; label: string; source: string }[] = [
  { key: 'weather', label: 'Storm & weather watch', source: 'NWS watches, warnings and advisories' },
  { key: 'flu', label: 'Cold & flu tracker', source: 'CDC respiratory illness activity, OTC velocity' },
  { key: 'events', label: 'Events & festivals', source: 'City permits, venue calendars, ticketing' },
];

export interface WeatherCell {
  id: string;
  kind: 'storm' | 'winter' | 'heat';
  /** Signal that lights this cell. */
  scenario: string;
  label: string;
  /** Polygon in [lng, lat]. */
  polygon: [number, number][];
  /** Dashed forecast track in [lng, lat]. */
  track?: [number, number][];
  detail: string;
}

export const WEATHER: WeatherCell[] = [
  {
    id: 'wx-hurricane',
    kind: 'storm',
    scenario: 'hurricane',
    label: 'Hurricane watch cone',
    polygon: [
      [-83.2, 24.6], [-80.0, 24.8], [-79.6, 27.2], [-80.6, 29.6], [-82.4, 30.3], [-84.6, 30.0], [-86.4, 29.6], [-88.2, 29.8], [-89.8, 29.4], [-90.2, 27.6], [-87.8, 25.6], [-85.6, 24.6],
    ],
    track: [
      [-74.0, 20.4], [-76.2, 21.6], [-78.4, 22.8], [-80.4, 24.2], [-82.2, 25.8], [-83.6, 27.6], [-84.6, 29.4],
    ],
    detail: 'Landfall window Sunday 2am to 10am on the Gulf coast of Florida. Storm-prep demand peaks 36 hours ahead.',
  },
  {
    id: 'wx-winter',
    kind: 'winter',
    scenario: 'winterStorm',
    label: 'Winter storm warning',
    polygon: [
      [-94.5, 41.2], [-91.5, 43.4], [-87.0, 44.8], [-82.5, 45.0], [-78.0, 44.2], [-72.5, 44.6], [-69.5, 43.5], [-70.5, 41.2], [-74.5, 39.6], [-79.5, 39.8], [-84.5, 39.4], [-89.5, 39.0], [-93.5, 39.4],
    ],
    detail: '12 to 20 inches of snow Tuesday night through Wednesday. Late opens across the Great Lakes and Northeast; deliveries slip a day.',
  },
  {
    id: 'wx-heat',
    kind: 'heat',
    scenario: 'heat',
    label: 'Excessive heat advisory',
    polygon: [
      [-118.4, 36.8], [-115.6, 37.4], [-112.0, 36.6], [-108.4, 35.2], [-105.8, 33.0], [-106.4, 31.4], [-110.2, 31.2], [-114.6, 32.2], [-117.6, 33.4], [-119.4, 35.0],
    ],
    detail: 'Highs of 110°F and above through Friday across the desert Southwest.',
  },
];

/* ---------- cold & flu tracker ---------- */

export const FLU_LEVELS = ['Minimal', 'Low', 'Moderate', 'High', 'Very high'] as const;
export type FluLevel = 1 | 2 | 3 | 4 | 5;
const FLU_BASE: Record<Region, number> = { Northeast: 2.6, Southeast: 3.9, Midwest: 2.9, 'South Central': 4.2, Mountain: 2.2, West: 1.9 };

/** Respiratory-illness activity for a market, 1 (minimal) to 5 (very high). The surge signal lifts the South a level. */
export function fluLevel(market: string, region: Region, surge = false): FluLevel {
  const jitter = ((hashString(`flu:${market}`) % 1000) / 1000 - 0.5) * 1.6;
  const lift = surge && (region === 'Southeast' || region === 'South Central') ? 0.8 : 0;
  return Math.max(1, Math.min(5, Math.round(FLU_BASE[region] + jitter + lift))) as FluLevel;
}

export function fluByRegion(surge = false) {
  const out: { region: Region; level: number; markets: number; high: number }[] = [];
  for (const region of Object.keys(FLU_BASE) as Region[]) {
    const ms = MARKETS.filter((m) => m.region === region);
    const levels = ms.map((m) => fluLevel(m.name, region, surge));
    const wsum = ms.reduce((a, m, i) => a + levels[i] * m.count, 0);
    const w = ms.reduce((a, m) => a + m.count, 0);
    out.push({ region, level: wsum / Math.max(1, w), markets: ms.length, high: levels.filter((l) => l >= 4).length });
  }
  return out.sort((a, b) => b.level - a.level);
}

/* ---------- events & festivals ---------- */

export interface NearbyEvent {
  id: string;
  market: string;
  name: string;
  when: string;
  /** Expected attendance. */
  crowd: number;
  /** Stores within walking distance of the venue. */
  stores: number;
  lat: number;
  lng: number;
}

export const EVENTS: NearbyEvent[] = [
  { id: 'ev-nola', market: 'New Orleans', name: 'Riverfront music festival', when: 'Fri – Sun', crowd: 85000, stores: 6, lat: 29.9511, lng: -90.0715 },
  { id: 'ev-aus', market: 'Austin', name: 'Downtown film and music week', when: 'Mon – Sun', crowd: 60000, stores: 9, lat: 30.2672, lng: -97.7431 },
  { id: 'ev-chi', market: 'Chicago', name: 'Lakefront marathon', when: 'Sun 7am', crowd: 48000, stores: 14, lat: 41.8781, lng: -87.6298 },
  { id: 'ev-mia', market: 'Miami', name: 'Beachfront art week', when: 'Wed – Sun', crowd: 77000, stores: 11, lat: 25.7907, lng: -80.13 },
  { id: 'ev-la', market: 'Los Angeles', name: 'Downtown street festival', when: 'Sat – Sun', crowd: 40000, stores: 8, lat: 34.0407, lng: -118.2468 },
  { id: 'ev-nash', market: 'Nashville', name: 'Country music weekend', when: 'Thu – Sun', crowd: 52000, stores: 5, lat: 36.1627, lng: -86.7816 },
  { id: 'ev-bos', market: 'Boston', name: 'Marathon Monday', when: 'Mon 9am', crowd: 30000, stores: 12, lat: 42.3496, lng: -71.0785 },
  { id: 'ev-nyc', market: 'New York', name: 'Midtown holiday market', when: 'Daily to Jan 2', crowd: 110000, stores: 22, lat: 40.7536, lng: -73.9832 },
  { id: 'ev-lv', market: 'Las Vegas', name: 'Convention week', when: 'Tue – Fri', crowd: 130000, stores: 7, lat: 36.1318, lng: -115.1516 },
  { id: 'ev-kc', market: 'Kansas City', name: 'Home game', when: 'Sun 12pm', crowd: 73000, stores: 4, lat: 39.0489, lng: -94.4839 },
];
