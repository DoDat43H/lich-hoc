import { addDays, monday, todayVN } from '../public/calendar.mjs';

export const DAILY_SYNC_TIME = '00:05';
export const MINUTE = 60_000;
const REGULAR_REFRESH = 25 * MINUTE;
const REFRESH_FLOOR = 28_000;

// Use the Vietnam calendar, never the host machine's local clock or UTC date.
export function dailySyncWindow(at = Date.now()) {
  const date = todayVN(new Date(at));
  const midnight = Date.parse(`${date}T00:00:00+07:00`);
  const deadline = Date.parse(`${date}T${DAILY_SYNC_TIME}:00+07:00`);
  const current = monday(date);
  const due = at >= deadline;
  const nextRun = due ? Date.parse(`${addDays(date,1)}T${DAILY_SYNC_TIME}:00+07:00`) : deadline;
  return { date, midnight, deadline, current, upcoming: addDays(current,7), due, nextRun };
}

export function createScheduleSync({ cache = new Map(), retrieve, persist = () => {}, now = Date.now, onError = () => {} }) {
  const checks = new Map();
  const pending = new Map();
  let networkQueue = Promise.resolve();
  const verifiedAt = start => Date.parse(cache.get(start)?.updatedAt || '');

  function statusOf(start) {
    const week = cache.get(start) || null;
    const latest = checks.get(start);
    const slot = dailySyncWindow(now());
    const appliesToday = start === slot.current || start === slot.upcoming;
    const state = week ? (latest?.state === 'fresh' && (!appliesToday || verifiedAt(start) >= slot.midnight) ? 'fresh' : 'cached')
      : latest?.state === 'not-published' ? 'not-published' : 'unavailable';
    return { state, week };
  }

  function update(start, { force = false } = {}) {
    if (pending.has(start)) return pending.get(start);
    const at = now();
    const slot = dailySyncWindow(at);
    const latest = checks.get(start);
    const dailyTarget = start === slot.current || start === slot.upcoming;
    const firstDailyAttempt = dailyTarget && slot.due && !(verifiedAt(start) >= slot.deadline) && (!latest || latest.time < slot.deadline);
    if (latest) {
      let threshold;
      if (force || firstDailyAttempt) threshold = REFRESH_FLOOR;
      else if (latest.state === 'unavailable') threshold = Math.min(60 * MINUTE, 5 * MINUTE * 2 ** Math.min(4, latest.failures - 1));
      else if (latest.state === 'not-published') threshold = REGULAR_REFRESH;
      else threshold = start < addDays(slot.current,-7) ? 8 * 60 * MINUTE : REGULAR_REFRESH;
      if (at - latest.time < threshold) return Promise.resolve(statusOf(start));
    }
    if (pending.size >= 5) return Promise.resolve(statusOf(start));

    // One school request at a time. Background, web and installed app share the same result.
    const syncing = networkQueue.then(async () => {
      const time = now();
      try {
        const week = await retrieve(start);
        if (!week) {
          checks.set(start, { state: 'not-published', time, failures: 0 });
          return statusOf(start);
        }
        if (week.start !== start || !Number.isFinite(Date.parse(week.updatedAt))) throw new Error('Lịch nguồn không đúng tuần hoặc thiếu thời điểm kiểm tra.');
        cache.set(start, week);
        checks.set(start, { state: 'fresh', time, failures: 0 });
        persist();
        return statusOf(start);
      } catch (error) {
        const previous = checks.get(start);
        // A failure before this daily window doesn't delay the first retry in the new window.
        const sameDailyWindow = previous && (!slot.due || previous.time >= slot.deadline);
        const failures = sameDailyWindow ? previous.failures + 1 : 1;
        checks.set(start, { state: 'unavailable', time, failures });
        onError(start,error);
        return statusOf(start);
      } finally {
        pending.delete(start);
      }
    });
    pending.set(start,syncing);
    networkQueue = syncing.catch(() => {});
    return syncing;
  }

  async function refreshInBackground() {
    const slot = dailySyncWindow(now());
    const currentResult = update(slot.current);
    // Refresh the next week daily too, but do not poll it every 25 minutes if nobody is viewing it.
    if (slot.due && !(verifiedAt(slot.upcoming) >= slot.deadline)) {
      await Promise.all([currentResult, update(slot.upcoming)]);
    } else {
      await currentResult;
    }
  }
  return { statusOf, update, refreshInBackground };
}

export function startBackgroundSync(refresh, { now = Date.now, schedule = setTimeout, cancel = clearTimeout, onError = () => {} } = {}) {
  let timer;
  const wait = delay => { timer = schedule(tick,delay); timer?.unref?.(); };
  function tick() {
    const time = now();
    // Hit 00:05 exactly on a healthy server; the short regular tick also catches up after wake/restart.
    wait(Math.max(1,Math.min(5 * MINUTE, dailySyncWindow(time).nextRun - time)));
    return Promise.resolve().then(refresh).catch(onError);
  }
  wait(700);
  return () => cancel(timer);
}
