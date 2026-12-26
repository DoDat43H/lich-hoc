import { addDays, CLASS_IDS, monday, validDate } from '../public/calendar.mjs';
import { GRADE10_CLASS_IDS, grade10Day } from '../public/grade10.mjs';
import { readPublication, publishedState } from '../public/published.mjs';

const shifts = new Set(['morning','afternoon','evening','other']);
export function compactRoom(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().replace(/\s+/g,' ');
  if (!trimmed) return '';
  return trimmed
    .replace(/^Phòng\s+/i,'P.')
    .replace(/^Sân vận động$/i,'SVĐ')
    .slice(0,24);
}
function cleanLesson(item) {
  if (typeof item?.title !== 'string' || !item.title.trim()) return null;
  const period = Number.isInteger(item.periodStart) && item.periodStart > 0 && item.periodStart < 100 ? item.periodStart : 0;
  const out = {
    title:item.title.trim().slice(0,200), shift:shifts.has(item.shift) ? item.shift : 'other',
    from:period, to:Number.isInteger(item.periodEnd) && item.periodEnd > period && item.periodEnd < 100 && period ? item.periodEnd : period,
    off:item.kind === 'off'
  };
  const room = compactRoom(item.room);
  if (room) out.room = room;
  return out;
}
function blank(state = 'unavailable') { return { state, lessons:[] }; }
function known(state, lessons) {
  return { state, lessons:lessons.map(cleanLesson).filter(Boolean).slice(0,30) };
}

// Generate a fixed, small, public feed for both home-screen widgets. Phones never
// send their preferences to the server and never have to query the two portals.
export function makeWidgetFeed(publication) {
  const manifest = readPublication(publication);
  const base = manifest.date, start = monday(base);
  const weeks = new Map(manifest.weeks.filter(w => validDate(w?.start)).map(week => [week.start,week]));
  const days = {};
  for (let delta = -1; delta <= 13; delta++) {
    const date = addDays(start,delta), key = monday(date);
    const week = weeks.get(key);
    const state = publishedState(manifest,week,key,base);
    const scopeK43 = Object.fromEntries(CLASS_IDS.map(code => {
      if (!week) return [code,blank(state)];
      if (!week.published?.includes(code) || !Array.isArray(week.classes?.[code])) {
        return [code,blank(state === 'fresh' ? 'not-published' : 'unavailable')];
      }
      return [code,known(state,week.classes[code].filter(item => item.date === date))];
    }));
    const scopeGrade = Object.fromEntries(GRADE10_CLASS_IDS.map(code => {
      const grade = grade10Day(manifest.grade10,code,date,base);
      return [code,grade.lessons === null ? blank(grade.state === 'not-published' ? grade.state : 'unavailable') : known(grade.state,grade.lessons)];
    }));
    days[date] = { k43:scopeK43, grade10:scopeGrade };
  }
  return { version:1, date:base, checkedAt:publication.checkedAt, days };
}
