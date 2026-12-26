import { todayVN } from '../public/calendar.mjs';
import { effectiveGrade10, emptyGrade10, readGrade10 } from '../public/grade10.mjs';
import { dailySyncWindow, MINUTE } from './sync.mjs';
import { syncGrade10 } from './vietschool.mjs';

export function createGrade10Sync({ initial = emptyGrade10(), now = Date.now, retrieve = syncGrade10, persist = () => {}, log = console } = {}) {
  let snapshot = readGrade10(initial);
  let pending;
  const statusOf = () => snapshot;
  function update({ force = false } = {}) {
    if (pending) return pending;
    const at = now(), instant = new Date(at);
    const slot = dailySyncWindow(at);
    const existing = effectiveGrade10(snapshot.editions,todayVN(instant));
    const attempted = Date.parse(snapshot.attemptedAt || '');
    const due = slot.due && !(attempted >= slot.deadline);
    const degraded = snapshot.catalogState !== 'ok' || (existing && (existing.rosterState === 'unavailable' || existing.failed.length));
    if (!due && at - attempted < (degraded || force ? 5 * MINUTE : 60 * MINUTE)) return Promise.resolve(snapshot);
    pending = Promise.resolve().then(async () => {
      try { snapshot = readGrade10(await retrieve({ now:instant, previous:snapshot, log })); }
      catch {
        log.warn('Khối 10: Kiểm tra VietSchool chưa hoàn tất. Giữ bản lịch đã lấy.');
        snapshot = { ...snapshot, attemptedAt:instant.toISOString(), catalogState:'unavailable' };
      }
      persist(snapshot);
      return snapshot;
    }).finally(() => { pending = null; });
    return pending;
  }
  return { statusOf, update };
}
