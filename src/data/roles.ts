import type { Region, StoreConfig } from '../config/types';
import type { KpiId, StoreNode } from './rollup';
import { personFor, type Person, type PersonRole } from './people';
import { storeById, CURATED_STORES, districtByName } from './stores';

/**
 * Roles. One tool, eight seats. A role changes three things and nothing
 * else: the scope the screens open on (a store, a district, a region, the
 * estate), the KPIs that lead, and what the person may do from here.
 */

export type RoleId = 'storeManager' | 'districtLeader' | 'regionDirector' | 'merchandising' | 'pharmacyOps' | 'assetProtection' | 'insights' | 'executive';

export type Permission =
  /** Page or radio a colleague on the floor. */
  | 'dispatch'
  /** Create a store task with an owner and a due time. */
  | 'assignTask'
  /** Message, call or email anyone in the chain. */
  | 'contact'
  /** Ask a store for camera proof of a shelf, case or section. */
  | 'requestProof'
  /** Put a store visit on the calendar. */
  | 'scheduleVisit'
  /** Change the set of record, flip dates and sign packages. */
  | 'manageResets'
  /** Create and stop test-versus-control experiments. */
  | 'runExperiments'
  /** Export any view as data. */
  | 'export';

export interface Scope {
  kind: 'store' | 'district' | 'region' | 'estate';
  storeId?: string;
  district?: string;
  region?: Region;
  /** Plain-language name: "Manhattan — Midtown West", "New York D01", "Northeast", "All stores". */
  label: string;
}

export interface RoleDef {
  id: RoleId;
  label: string;
  /** What this seat is for, one line. */
  blurb: string;
  persona: Person;
  scope: Scope;
  /** Where the tool opens for this role. */
  home: 'twin' | 'map' | 'dashboard';
  /** KPIs that lead the rail and the dashboard, in order. */
  focus: KpiId[];
  can: Permission[];
  /** Directory roles whose messages land in this seat's inbox (beyond the persona itself). */
  inbox: PersonRole[];
}

const HOME_STORE = CURATED_STORES[0];
const HOME_DISTRICT = HOME_STORE.district;
const HOME_REGION = HOME_STORE.region;

export const ROLES: RoleDef[] = [
  {
    id: 'storeManager',
    label: 'Store manager',
    blurb: 'One store. See what needs a colleague right now and send them.',
    persona: personFor('storeManager', HOME_STORE),
    scope: { kind: 'store', storeId: HOME_STORE.id, label: HOME_STORE.name },
    home: 'twin',
    focus: ['lockedResp', 'waitFront', 'waitRx', 'osa', 'clean', 'signage'],
    can: ['dispatch', 'assignTask', 'contact', 'export'],
    inbox: ['shiftSupervisor', 'frontColleague'],
  },
  {
    id: 'districtLeader',
    label: 'District leader',
    blurb: 'A district of stores. Find the outliers, coach the manager, plan the visit.',
    persona: personFor('districtLeader', HOME_STORE),
    scope: { kind: 'district', district: HOME_DISTRICT, region: HOME_REGION, label: HOME_DISTRICT },
    home: 'map',
    focus: ['lockedResp', 'osa', 'waitFront', 'waitRx', 'reset', 'clean'],
    can: ['assignTask', 'contact', 'requestProof', 'scheduleVisit', 'export'],
    inbox: ['fieldMerch'],
  },
  {
    id: 'regionDirector',
    label: 'Region director',
    blurb: 'A region. Compare districts and move help to where it is needed.',
    persona: personFor('regionDirector', HOME_STORE),
    scope: { kind: 'region', region: HOME_REGION, label: `${HOME_REGION} region` },
    home: 'map',
    focus: ['traffic', 'osa', 'waitRx', 'lockedConv', 'reset', 'clean'],
    can: ['contact', 'requestProof', 'scheduleVisit', 'export'],
    inbox: [],
  },
  {
    id: 'merchandising',
    label: 'Merchandising',
    blurb: 'Category and space. Shelves, end caps, signage and resets across the estate.',
    persona: personFor('merchLead'),
    scope: { kind: 'estate', label: 'All stores' },
    home: 'dashboard',
    focus: ['osa', 'endcapOsa', 'signage', 'catConv', 'reset', 'oosFacings'],
    can: ['contact', 'requestProof', 'manageResets', 'runExperiments', 'export'],
    inbox: ['categoryManager', 'merchLead'],
  },
  {
    id: 'pharmacyOps',
    label: 'Pharmacy operations',
    blurb: 'Pharmacy, drive-thru and clinic waits, and what is driving them.',
    persona: personFor('pharmacyOps'),
    scope: { kind: 'estate', label: 'All stores' },
    home: 'dashboard',
    focus: ['waitRx', 'waitDrive', 'timeInStore', 'traffic', 'waitFront', 'waitPhoto'],
    can: ['contact', 'scheduleVisit', 'runExperiments', 'export'],
    inbox: ['pharmacyManager', 'pharmacyOps'],
  },
  {
    id: 'assetProtection',
    label: 'Asset protection',
    blurb: 'Locked cases: what the lock costs in sales, case by case and store by store.',
    persona: personFor('assetProtection', null, { district: 'Headquarters · Asset protection' }),
    scope: { kind: 'estate', label: 'All stores' },
    home: 'dashboard',
    focus: ['lockedResp', 'lockedConv', 'traffic', 'waitFront', 'clean', 'osa'],
    can: ['contact', 'requestProof', 'runExperiments', 'export'],
    inbox: ['assetProtection'],
  },
  {
    id: 'insights',
    label: 'Insights',
    blurb: 'Everything, sliced any way. Build tests, read lift, export.',
    persona: personFor('insightsLead'),
    scope: { kind: 'estate', label: 'All stores' },
    home: 'dashboard',
    focus: ['traffic', 'timeInStore', 'catConv', 'lockedConv', 'osa', 'waitRx'],
    can: ['contact', 'requestProof', 'runExperiments', 'export'],
    inbox: ['insightsLead'],
  },
  {
    id: 'executive',
    label: 'Executive',
    blurb: 'The estate on one page: where it stands, what is at risk, who has it.',
    persona: personFor('executive'),
    scope: { kind: 'estate', label: 'All stores' },
    home: 'dashboard',
    focus: ['traffic', 'osa', 'waitRx', 'lockedConv', 'signage', 'clean'],
    can: ['contact', 'export'],
    inbox: ['executive'],
  },
];

export const roleById = (id: RoleId) => ROLES.find((r) => r.id === id)!;
export const can = (role: RoleId, p: Permission) => roleById(role).can.includes(p);

export const PERMISSION_LABEL: Record<Permission, string> = {
  dispatch: 'Send a colleague',
  assignTask: 'Assign tasks',
  contact: 'Message, call, email',
  requestProof: 'Request camera proof',
  scheduleVisit: 'Schedule store visits',
  manageResets: 'Manage resets and signage',
  runExperiments: 'Run tests',
  export: 'Export data',
};

export function inScope(store: StoreConfig, scope: Scope): boolean {
  switch (scope.kind) {
    case 'store':
      return store.id === scope.storeId;
    case 'district':
      return store.district === scope.district;
    case 'region':
      return store.region === scope.region;
    default:
      return true;
  }
}
export const scopeNodes = (nodes: StoreNode[], scope: Scope) => (scope.kind === 'estate' ? nodes : nodes.filter((n) => inScope(n.store, scope)));

/** The store a scope opens its twin on: the store itself, or the district's or region's curated twin. */
export function anchorStore(scope: Scope): StoreConfig {
  if (scope.kind === 'store' && scope.storeId) return storeById(scope.storeId) ?? HOME_STORE;
  if (scope.kind === 'district' && scope.district) return CURATED_STORES.find((s) => s.district === scope.district) ?? districtByName(scope.district)?.stores[0] ?? HOME_STORE;
  if (scope.kind === 'region') return CURATED_STORES.find((s) => s.region === scope.region) ?? HOME_STORE;
  return HOME_STORE;
}

/** How a scope names its unit of comparison: a district leader compares stores, a region director districts, headquarters regions. */
export const peerDimension = (scope: Scope): 'store' | 'district' | 'region' => (scope.kind === 'estate' ? 'region' : scope.kind === 'region' ? 'district' : 'store');
