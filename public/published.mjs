import { todayVN, validDate } from './calendar.mjs';
import { readGrade10 } from './grade10.mjs';

export function readPublication(value) {
  if (value?.version !== 1 || !validDate(value.date) || !Number.isFinite(Date.parse(value.checkedAt)) || !Array.isArray(value.weeks)) {
    throw new Error('Bản lịch công khai không hợp lệ');
  }
  const attempts = new Map(Object.entries(value.attempts || {}).filter(([key,state]) => validDate(key) && ['fresh','unavailable','not-published'].includes(state)));
  // V1 K43-only publications are accepted during updates and rollback. A bad Grade 10
  // section must not stop the other source from being displayed.
  let grade10 = null;
  if (value.grade10) { try { grade10 = readGrade10(value.grade10); } catch { /* use last verified snapshot */ } }
  return { date: value.date, attempts, weeks: value.weeks, grade10 };
}
export function publishedState(publication, week, key, today) {
  const last = publication.attempts.get(key);
  if (week) return last === 'fresh' && todayVN(new Date(week.updatedAt)) === today ? 'fresh' : 'cached';
  if (last === 'unavailable') return 'unavailable';
  return 'not-published';
}
