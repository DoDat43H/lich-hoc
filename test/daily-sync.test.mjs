import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays } from '../public/calendar.mjs';
import { dailySyncWindow, createScheduleSync, startBackgroundSync, MINUTE } from '../lib/sync.mjs';

const moment = iso => Date.parse(iso);
const fixture = (start, at, title = 'Lịch từ nguồn') => ({ start, end: addDays(start,6), updatedAt: new Date(at).toISOString(), classes: { '43H': [{ title }] } });

test('mốc đồng bộ 00:05 theo Việt Nam, kể cả khi sang tuần và năm', () => {
  const beforeMidnight = dailySyncWindow(moment('2026-12-27T16:59:00Z'));
  assert.deepEqual([beforeMidnight.date,beforeMidnight.current,beforeMidnight.upcoming], ['2026-12-27','2026-12-21','2026-12-28']);
  assert.equal(beforeMidnight.nextRun,moment('2026-12-27T17:05:00Z'));
  const afterMidnight = dailySyncWindow(moment('2026-12-27T17:01:00Z'));
  assert.deepEqual([afterMidnight.date,afterMidnight.current,afterMidnight.due], ['2026-12-28','2026-12-28',false]);
  const atDeadline = dailySyncWindow(moment('2026-12-31T17:05:00Z'));
  assert.equal(atDeadline.date,'2027-01-01');
  assert.equal(atDeadline.due,true);
  assert.equal(atDeadline.nextRun,moment('2027-01-01T17:05:00Z'));
});

test('đồng hồ nền gọi tác vụ lúc 00:05 không cần trình duyệt mở', async () => {
  let time = moment('2026-12-25T17:02:00Z');
  let timer;
  const calls = [];
  const cancel = startBackgroundSync(() => calls.push(time), {
    now: () => time,
    schedule: (cb,ms) => (timer = { cb, at: time + ms }),
    cancel: () => { timer = null; }
  });
  time = timer.at;
  await timer.cb();
  assert.equal(calls.length,1);
  assert.equal(timer.at,moment('2026-12-25T17:05:00Z'));
  time = timer.at;
  await timer.cb();
  assert.deepEqual(calls.map(t=>new Date(t).toISOString()), ['2026-12-25T17:02:00.700Z','2026-12-25T17:05:00.000Z']);
  cancel();
  assert.equal(timer,null);
});

test('quét lại đúng ngày cả khi bản hôm qua còn TTL; chia sẻ dữ liệu và tránh gọi trùng', async () => {
  let time = moment('2026-12-25T16:59:00Z');
  let title = 'Phòng 05';
  const calls = [];
  const sync = createScheduleSync({ now: () => time, retrieve: async start => {
    calls.push(start);
    return fixture(start,time,title);
  } });
  await sync.refreshInBackground();
  assert.deepEqual(calls, ['2026-12-21','2026-12-28']);
  assert.equal(sync.statusOf('2026-12-21').state,'fresh');
  time = moment('2026-12-25T17:00:00Z');
  assert.equal(sync.statusOf('2026-12-21').state,'cached');
  time = moment('2026-12-25T17:05:00Z');
  title = 'Phòng 07 (đã đổi)';
  await Promise.all([sync.refreshInBackground(),sync.update('2026-12-21'),sync.update('2026-12-21',{ force:true })]);
  assert.deepEqual(calls, ['2026-12-21','2026-12-28','2026-12-21','2026-12-28']);
  assert.equal(sync.statusOf('2026-12-21').state,'fresh');
  assert.equal(sync.statusOf('2026-12-21').week.classes['43H'][0].title,'Phòng 07 (đã đổi)');
  time += 5 * MINUTE;
  await sync.refreshInBackground();
  assert.equal(calls.length,4);
  time += 20 * MINUTE;
  await sync.refreshInBackground();
  assert.deepEqual(calls.slice(4), ['2026-12-21']);
});

test('cổng trường lỗi: giữ bản đã kiểm tra, tự thử lại sau 5 phút rồi cập nhật', async () => {
  let time = moment('2026-12-25T17:05:00Z');
  let reachable = false;
  let calls = 0;
  const old = fixture('2026-12-21',time - MINUTE * 20,'Lịch cũ');
  const cache = new Map([[old.start,old]]);
  const sync = createScheduleSync({ cache, now: () => time, retrieve: async start => {
    calls++;
    if (!reachable) throw new Error('Cổng trường tạm thời không trả lời');
    return fixture(start,time,'Lịch mới');
  } });
  await sync.refreshInBackground();
  assert.equal(sync.statusOf(old.start).state,'cached');
  assert.equal(sync.statusOf(old.start).week.updatedAt,old.updatedAt);
  assert.equal(calls,2);
  await sync.update(old.start);
  assert.equal(calls,2);
  time += 5 * MINUTE;
  reachable = true;
  await sync.refreshInBackground();
  assert.equal(calls,4);
  assert.equal(sync.statusOf(old.start).state,'fresh');
  assert.equal(sync.statusOf(old.start).week.classes['43H'][0].title,'Lịch mới');
});
