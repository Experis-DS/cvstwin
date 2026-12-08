import type { Region, StoreConfig } from '../config/types';
import catalog from '../config/catalog.json';
import { hashString } from './rng';

/**
 * The people behind the numbers. Every issue in the twin has an owner, and
 * every owner can be reached in one click. Names, numbers and addresses are
 * invented and deterministic (555-01xx numbers, example.com mail); wire a
 * real directory by replacing `personFor`.
 */

export type PersonRole =
  | 'storeManager'
  | 'shiftSupervisor'
  | 'pharmacyManager'
  | 'frontColleague'
  | 'districtLeader'
  | 'regionDirector'
  | 'assetProtection'
  | 'categoryManager'
  | 'fieldMerch'
  | 'facilities'
  | 'pharmacyOps'
  | 'insightsLead'
  | 'merchLead'
  | 'executive';

export const ROLE_TITLE: Record<PersonRole, string> = {
  storeManager: 'Store manager',
  shiftSupervisor: 'Shift supervisor',
  pharmacyManager: 'Pharmacy manager',
  frontColleague: 'Front-store colleague',
  districtLeader: 'District leader',
  regionDirector: 'Region director',
  assetProtection: 'Asset protection partner',
  categoryManager: 'Category manager',
  fieldMerch: 'Field merchandiser',
  facilities: 'Facilities desk',
  pharmacyOps: 'Pharmacy operations lead',
  insightsLead: 'Retail insights lead',
  merchLead: 'Merchandising execution lead',
  executive: 'Retail leadership',
};

export type Presence = 'On the floor' | 'Available' | 'In a meeting' | 'Off today';

export interface Person {
  id: string;
  name: string;
  initials: string;
  role: PersonRole;
  title: string;
  /** Where they sit: a store, a district, a region or a headquarters team. */
  scope: string;
  phone: string;
  email: string;
  tz: string;
  presence: Presence;
}

const FIRST = ['Maya', 'Daniel', 'Priya', 'Marcus', 'Elena', 'Jordan', 'Aisha', 'Tomás', 'Grace', 'Wei', 'Naomi', 'Andre', 'Sofia', 'Ibrahim', 'Hannah', 'Luis', 'Keisha', 'Owen', 'Fatima', 'Ravi', 'Chloe', 'Darius', 'Mei', 'Gabriel', 'Leila', 'Samir', 'Tessa', 'Victor', 'Imani', 'Noah', 'Camila', 'Ethan', 'Yuki', 'Malik', 'Rosa', 'Jonah'];
const LAST = ['Okafor', 'Brennan', 'Castillo', 'Nguyen', 'Whitfield', 'Rahman', 'Delgado', 'Kowalski', 'Achebe', 'Lindqvist', 'Moreau', 'Tanaka', 'Fitzgerald', 'Haddad', 'Oyelaran', 'Petrov', 'Salazar', 'Yamamoto', 'Greene', 'Banerjee', 'Calloway', 'Ferreira', 'Holloway', 'Iwasaki', 'Jankowski', 'Karimi', 'Larkin', 'Mbeki', 'Novak', 'Ortega', 'Pereira', 'Quinn', 'Rosales', 'Sandoval', 'Thibault', 'Underhill'];

const TZ: Record<Region, string> = { Northeast: 'ET', Southeast: 'ET', Midwest: 'CT', 'South Central': 'CT', Mountain: 'MT', West: 'PT' };
const AREA_CODE: Record<Region, string> = { Northeast: '401', Southeast: '305', Midwest: '312', 'South Central': '214', Mountain: '602', West: '213' };

function make(id: string, role: PersonRole, scope: string, region: Region | null, title = ROLE_TITLE[role]): Person {
  const h = hashString(id);
  const first = FIRST[h % FIRST.length];
  const last = LAST[(h >>> 8) % LAST.length];
  const name = `${first} ${last}`;
  const presenceRoll = (h >>> 16) % 10;
  const floor = role === 'storeManager' || role === 'shiftSupervisor' || role === 'frontColleague' || role === 'pharmacyManager';
  const presence: Presence = presenceRoll < 6 ? (floor ? 'On the floor' : 'Available') : presenceRoll < 9 ? (floor ? 'Available' : 'In a meeting') : floor ? 'Available' : 'Off today';
  const plain = (s: string) => s.normalize('NFD').replace(/[^a-zA-Z]/g, '').toLowerCase();
  return {
    id,
    name,
    initials: `${first[0]}${last[0]}`,
    role,
    title,
    scope,
    phone: `(${region ? AREA_CODE[region] : '401'}) 555-01${String(h % 100).padStart(2, '0')}`,
    email: `${plain(first)}.${plain(last)}@example.com`,
    tz: region ? TZ[region] : 'ET',
    presence,
  };
}

const cache = new Map<string, Person>();
const memo = (id: string, build: () => Person) => {
  let p = cache.get(id);
  if (!p) cache.set(id, (p = build()));
  return p;
};

export const categoryName = (id?: string) => catalog.categories.find((c) => c.id === id)?.name;

/** Resolve the person who holds a role for a store (or for a category at headquarters). */
export function personFor(role: PersonRole, store?: StoreConfig | null, opts: { category?: string; region?: Region; district?: string } = {}): Person {
  const storeLabel = store ? `${store.name} · #${store.number}` : '';
  switch (role) {
    case 'storeManager':
    case 'shiftSupervisor':
    case 'pharmacyManager':
    case 'frontColleague':
      return memo(`${role}:${store?.id ?? 'none'}`, () => make(`${role}:${store?.id ?? 'none'}`, role, storeLabel, store?.region ?? null));
    case 'districtLeader': {
      const d = opts.district ?? store?.district ?? 'District';
      return memo(`${role}:${d}`, () => make(`${role}:${d}`, role, d, store?.region ?? opts.region ?? null));
    }
    case 'fieldMerch':
    case 'assetProtection': {
      const d = opts.district ?? store?.district ?? 'District';
      return memo(`${role}:${d}`, () => make(`${role}:${d}`, role, d, store?.region ?? opts.region ?? null));
    }
    case 'regionDirector': {
      const r = opts.region ?? store?.region ?? 'Northeast';
      return memo(`${role}:${r}`, () => make(`${role}:${r}`, role, `${r} region`, r));
    }
    case 'categoryManager': {
      const c = opts.category ?? 'frontstore';
      const label = categoryName(c) ?? 'Front store';
      return memo(`${role}:${c}`, () => make(`${role}:${c}`, role, `Headquarters · ${label}`, null, `Category manager, ${label}`));
    }
    case 'facilities':
      return memo(`${role}:hq`, () => make(`${role}:hq`, role, 'Headquarters · Facilities', null));
    case 'pharmacyOps':
      return memo(`${role}:hq`, () => make(`${role}:hq`, role, 'Headquarters · Pharmacy operations', null));
    case 'insightsLead':
      return memo(`${role}:hq`, () => make(`${role}:hq`, role, 'Headquarters · Retail insights', null));
    case 'merchLead':
      return memo(`${role}:hq`, () => make(`${role}:hq`, role, 'Headquarters · Merchandising', null));
    default:
      return memo(`${role}:hq`, () => make(`${role}:hq`, role, 'Headquarters', null));
  }
}

/** The chain above a store, nearest first — who to tell when a store-level fix is not enough. */
export function chainFor(store: StoreConfig): Person[] {
  return [personFor('storeManager', store), personFor('districtLeader', store), personFor('regionDirector', store)];
}
