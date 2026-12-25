import { todayVN, validDate } from './calendar.mjs';

export function readPublication(value) {
  if (value?.version !== 1 || !validDate(value.date) || !Number.isFinite(Date.parse(value.checkedAt)) || !Array.isArray(value.weeks)) {
    throw new Error('Bản lịch công khai không hợp lệ');
  }
  const attempts = new Map(Object.entries(value.attempts || {}).filter(([key,state]) => validDate(key) && ['fresh','unavailable','not-published'].includes(state)));
  return { date: value.date, attempts, weeks: value.weeks };
}
export function publishedState(publication, week, key, today) {
  const last = publication.attempts.get(key);
  if (week) return last === 'fresh' && todayVN(new Date(week.updatedAt)) === today ? 'fresh' : 'cached';
  if (last === 'unavailable') return 'unavailable';
  return 'not-published';
}
