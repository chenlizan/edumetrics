import { ensureAssessmentHistory } from './assessment.ts';
import { DEMO_DATE } from '../data/demoConfig.ts';
import type { RecordRow } from '../data/mock.ts';
import { makeRoleFixtures } from '../data/roleFixtures.ts';
import type { DomainData } from '../data/roleFixtures.ts';
export const MOCK_DATA_KEY = 'edumetrics.data.v3';
export const PREVIOUS_MOCK_DATA_KEY = 'edumetrics.data.v2';
const VERSION = 3;
type StoredData = {version:number;domain:DomainData;legacy?:Record<string,RecordRow[]>;sequence:number;today:string};
const fresh = ():StoredData => ({version:VERSION,domain:makeRoleFixtures(),sequence:1000,today:DEMO_DATE});
export function migrateMock(value:StoredData):StoredData {
  const migrated=structuredClone(value);
  migrated.domain.pupils.forEach(ensureAssessmentHistory);
  migrated.legacy?.students?.forEach(ensureAssessmentHistory);
  migrated.version=VERSION;
  return migrated;
}
function valid(value:StoredData|undefined) {return value && [2,VERSION].includes(value.version) && typeof value.sequence==='number' && /^\d{4}-\d{2}-\d{2}$/.test(value.today) && Object.keys(makeRoleFixtures()).every(k=>Array.isArray(value.domain?.[k as keyof DomainData]) && value.domain[k as keyof DomainData].every(r=>r&&typeof r.id==='string'&&typeof r.name==='string'));}
function load():StoredData {
  if(typeof localStorage==='undefined')return fresh();
  for(const key of [MOCK_DATA_KEY,PREVIOUS_MOCK_DATA_KEY]) {
    try {
      const raw=localStorage.getItem(key),value=raw?JSON.parse(raw):null;
      if(!valid(value))continue;
      const migrated=migrateMock(value);
      if(key!==MOCK_DATA_KEY||value.version!==VERSION) localStorage.setItem(MOCK_DATA_KEY,JSON.stringify(migrated));
      return migrated;
    }catch { /* Retain the old snapshot; try the backup before using demo seeds. */ }
  }
  return fresh();
}
const db = load();
let legacySeed:Record<string,RecordRow[]> = {};
export const domain = db.domain;
export function legacyStore(seed:Record<string,RecordRow[]>) {
  legacySeed = structuredClone(seed);
  if (!db.legacy || !Object.keys(seed).every(k=>Array.isArray(db.legacy?.[k]))) db.legacy=structuredClone(seed);
  return db.legacy;
}
export const mockToday = () => db.today;
export function nextId(prefix:string) { return `${prefix}-${++db.sequence}`; }
export function persistMock() {
  if (typeof localStorage!=='undefined') localStorage.setItem(MOCK_DATA_KEY,JSON.stringify(db));
  if(typeof window!=='undefined') window.dispatchEvent(new Event('edumetrics:data'));
}
export function mutateMock<T>(operation:()=>T):T {
  const snapshot = structuredClone(db);
  try { const result=operation();persistMock();return structuredClone(result); }
  catch(error) {
    Object.assign(db.domain,snapshot.domain);
    if(db.legacy&&snapshot.legacy) Object.assign(db.legacy,snapshot.legacy);
    db.sequence=snapshot.sequence;
    throw error;
  }
}
export function resetMock() {
  const previous = structuredClone(db);
  try {
    Object.assign(domain,makeRoleFixtures());
    if(db.legacy) Object.assign(db.legacy,structuredClone(legacySeed));
    db.sequence=1000;db.today=DEMO_DATE;persistMock();
  } catch(error) {
    Object.assign(domain,previous.domain);
    if(db.legacy&&previous.legacy) Object.assign(db.legacy,previous.legacy);
    db.sequence=previous.sequence;db.today=previous.today;throw error;
  }
}

/** Reconcile another tab's committed snapshot before refreshing role queries. */
export function syncMockFromStorage() {
  const value=load();
  Object.assign(domain,value.domain);
  if(db.legacy) Object.assign(db.legacy,value.legacy||structuredClone(legacySeed));
  db.sequence=value.sequence;db.today=value.today;
}
