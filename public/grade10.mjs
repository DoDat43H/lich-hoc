import { addDays, dayIndex, monday, todayVN, validDate } from './calendar.mjs';

export const VIETSCHOOL = 'https://vietschool.vn/thoikhoabieu/tracuuthoikhoabieu/001063d7-0000-0000-0000-000000000000/2';
export const GRADE10_CLASS_IDS = Object.freeze(['10A10','10A11','10A12','10A13','10A14']);
const allowedClasses = new Set(GRADE10_CLASS_IDS);
export const grade10Code = code => allowedClasses.has(code);
export const grade10EditionId = id => typeof id === 'string' && /^[1-9][0-9]{0,4}$/.test(id);
export const grade10Key = edition => `${edition.id}:${edition.from}`;
const isStamp = iso => typeof iso === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(iso) && Number.isFinite(Date.parse(iso));
const nullableStamp = iso => iso === null || isStamp(iso);
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const sourceStates = ['ok','unavailable','pending'];
const shifts = ['morning','afternoon','evening'];
const kinds = ['class','activity','off','exam'];

export function emptyGrade10() {
  return { version:1, attemptedAt:null, catalogAt:null, catalogState:'pending', editions:[] };
}

function validLesson(item) {
  return object(item) && shifts.includes(item.shift) && kinds.includes(item.kind)
    && typeof item.title === 'string' && item.title.length > 0 && item.title.length <= 300
    && Number.isInteger(item.periodStart) && Number.isInteger(item.periodEnd)
    && item.periodStart >= 1 && item.periodEnd <= 30 && item.periodEnd >= item.periodStart;
}

export function readGrade10(value) {
  const invalid = () => new Error('Bản thời khóa biểu khối 10 không hợp lệ.');
  if (value?.version !== 1 || !nullableStamp(value.attemptedAt) || !nullableStamp(value.catalogAt)
      || !sourceStates.includes(value.catalogState) || (value.catalogState === 'ok' && !value.catalogAt)
      || !Array.isArray(value.editions) || value.editions.length > 128) throw invalid();
  const ids = new Set();
  let previousDate = '0000-00-00';
  for (const edition of value.editions) {
    if (!grade10EditionId(edition?.id) || !validDate(edition.from) || edition.from < previousDate
        || typeof edition.label !== 'string' || !edition.label || edition.label.length > 120
        || !nullableStamp(edition.rosterAt) || !sourceStates.includes(edition.rosterState)
        || !Array.isArray(edition.roster) || edition.roster.length > 120 || !edition.roster.every(grade10Code)
        || !Array.isArray(edition.failed) || !object(edition.schedules)) throw invalid();
    const key = grade10Key(edition), codes = new Set(edition.roster);
    if (ids.has(key) || codes.size !== edition.roster.length || !edition.failed.every(code => codes.has(code))) throw invalid();
    ids.add(key);
    previousDate = edition.from;
    for (const [code, schedule] of Object.entries(edition.schedules)) {
      if (!codes.has(code) || !isStamp(schedule?.updatedAt) || !Array.isArray(schedule.days) || schedule.days.length !== 7
          || !schedule.days.every(day => Array.isArray(day) && day.length <= 90 && day.every(validLesson))) throw invalid();
    }
  }
  return value;
}

export function grade10Codes(snapshot, date) {
  // Prefer the most recent effective roster. Older rosters can contain classes no longer offered.
  if (!snapshot?.editions.length) return [];
  for (let i = snapshot.editions.length - 1; i >= 0; i--) {
    const edition = snapshot.editions[i];
    if (edition.rosterAt && edition.from <= date) return edition.roster;
  }
  return snapshot.editions.find(edition => edition.rosterAt)?.roster ?? [];
}

export function effectiveGrade10(editions, date) {
  // Same-day versions are ordered by the source's display priority (the last wins).
  return editions.findLast(edition => edition.from <= date) ?? null;
}

export function grade10Day(snapshot, code, date, today, { offline = false } = {}) {
  const empty = (state, reason, edition = null) => ({ state, reason, edition, updatedAt:null, lessons:null });
  if (!snapshot?.catalogAt) return empty(snapshot?.catalogState === 'unavailable' || offline ? 'unavailable' : 'pending','catalog');
  const edition = effectiveGrade10(snapshot.editions,date);
  const latestCheck = todayVN(new Date(snapshot.catalogAt));
  // An open-ended template shows the next week too, not a speculative date months away.
  // A later edition with an explicitly published start is also valid in its first week.
  if (!edition || (date > addDays(monday(latestCheck),13) && date > addDays(monday(edition.from),6))) {
    return empty(snapshot.catalogState === 'ok' && !offline && latestCheck === today ? 'not-published' : 'unavailable','date');
  }
  if (!edition.rosterAt) return empty(edition.rosterState === 'unavailable' || offline ? 'unavailable' : 'not-published','roster',edition);
  const current = !offline && snapshot.catalogState === 'ok' && latestCheck === today && edition.rosterState === 'ok';
  if (!edition.roster.includes(code)) return empty(current ? 'not-published' : 'unavailable','class',edition);
  const schedule = edition.schedules[code];
  if (!schedule) return empty('unavailable','schedule',edition);
  const state = current && !edition.failed.includes(code) && todayVN(new Date(schedule.updatedAt)) === today ? 'fresh' : 'cached';
  return { state, edition, updatedAt:schedule.updatedAt, lessons:schedule.days[dayIndex(date)] };
}
