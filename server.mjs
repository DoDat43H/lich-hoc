import express from 'express';
import { readFile, mkdir, writeFile, rename } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PORTAL, TIME_ZONE, CLASS_IDS, todayVN, monday, daysBetween, validDate } from './public/calendar.mjs';
import { registerAnchor, retrieveWeek } from './lib/portal.mjs';
import { createScheduleSync, startBackgroundSync, dailySyncWindow, DAILY_SYNC_TIME } from './lib/sync.mjs';
import { emptyGrade10, grade10Codes, readGrade10 } from './public/grade10.mjs';
import { createGrade10Sync } from './lib/vietschool-sync.mjs';
import { makeWidgetFeed } from './lib/widget-feed.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const cachePath = process.env.SCHEDULE_CACHE_PATH || join(root, 'data', 'schedule-cache.json');
const gradePath = process.env.GRADE10_CACHE_PATH || join(dirname(cachePath),'grade10-cache.json');
const web = join(root, 'public');
const app = express();
app.disable('x-powered-by');
app.set('query parser', 'simple');
const cache = new Map();
const backgroundEnabled = process.env.NO_BACKGROUND_SYNC !== '1';
let saveChain = Promise.resolve();

async function readCachedWeeks(path) {
  try {
    const list = JSON.parse(await readFile(path, 'utf8'));
    if (!Array.isArray(list)) return;
    for (const week of list) {
      if (!validDate(week?.start) || !validDate(week?.end) || daysBetween(week.start, week.end) !== 6 || !week.classes || !Number.isFinite(Date.parse(week.updatedAt))) continue;
      if (!cache.has(week.start) || cache.get(week.start).updatedAt <= week.updatedAt) cache.set(week.start, week);
      registerAnchor(week);
    }
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn(`Không thể mở bộ nhớ lịch: ${error.message}`);
  }
}
await readCachedWeeks(join(web, 'data', 'initial-schedules.json'));
await readCachedWeeks(cachePath);

function persist() {
  const origin = monday(todayVN());
  const nearest = [...cache.values()].sort((a,b) => Math.abs(daysBetween(origin,a.start)) - Math.abs(daysBetween(origin,b.start))).slice(0,92);
  saveChain = saveChain.then(async () => {
    await mkdir(dirname(cachePath), { recursive: true });
    await writeFile(`${cachePath}.tmp`, JSON.stringify(nearest));
    await rename(`${cachePath}.tmp`, cachePath);
  }).catch(error => console.warn(`Không thể lưu bản sao: ${error.message}`));
}
const { statusOf, update, refreshInBackground } = createScheduleSync({
  cache,
  retrieve: retrieveWeek,
  persist,
  onError(start,error) { console.warn(`[Lịch ${start}] ${error.message || 'Cổng trường tạm thời không phản hồi'}`); }
});

let initialGrade = emptyGrade10();
for (const path of [join(web,'data','initial-grade10.json'),gradePath]) {
  try {
    const value = readGrade10(JSON.parse(await readFile(path,'utf8')));
    if ((value.attemptedAt || '') >= (initialGrade.attemptedAt || '')) initialGrade = value;
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn('[Khối 10] Bản lịch lưu không hợp lệ.');
  }
}
let gradeSave = Promise.resolve();
const gradeSync = createGrade10Sync({ initial:initialGrade, persist(value) {
  gradeSave = gradeSave.then(async () => {
    await mkdir(dirname(gradePath),{ recursive:true });
    await writeFile(`${gradePath}.tmp`,JSON.stringify(value));
    await rename(`${gradePath}.tmp`,gradePath);
  }).catch(() => console.warn('[Khối 10] Không thể ghi dữ liệu lịch đã lưu.'));
} });

app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});
app.get('/api/schedule', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const today = todayVN();
  const date = req.query.date ?? today;
  if (!validDate(date) || Math.abs(daysBetween(today, date)) > 367) {
    return res.status(400).json({ error: 'Chỉ hỗ trợ ngày hợp lệ trong vòng một năm trước hoặc sau hôm nay.' });
  }
  const start = monday(date);
  if (req.query.check === '0') return res.json({ ...statusOf(start), today, timezone: TIME_ZONE, source: PORTAL });
  const result = await update(start, { force: req.query.refresh === '1' });
  return res.json({ ...result, today, timezone: TIME_ZONE, source: PORTAL });
});
app.get('/api/grade10', async (req,res) => {
  res.set('Cache-Control','no-store');
  return res.json(req.query.check === '0' ? gradeSync.statusOf() : await gradeSync.update({ force:req.query.refresh === '1' }));
});
app.get('/api/classes', (_req, res) => res.json({ cohort:'K43', classes:CLASS_IDS, grade10:grade10Codes(gradeSync.statusOf(),todayVN()), timezone:TIME_ZONE }));
app.get('/data/widget-v1.json', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  const today = todayVN();
  const weeks = [...cache.values()].sort((a,b) => a.start.localeCompare(b.start));
  const attempts = Object.fromEntries(weeks.map(w => [w.start, 'fresh']));
  const checkedAt = weeks.reduce((max, w) => (w.updatedAt > max ? w.updatedAt : max), '') || new Date().toISOString();
  return res.json(makeWidgetFeed({ version:1, date:today, checkedAt, attempts, weeks, grade10:gradeSync.statusOf() }));
});
app.get('/api/health', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  const window = dailySyncWindow();
  return res.json({ ok: true, today: window.date, weeksInCache: cache.size, dailySync: {
    enabled: backgroundEnabled, scheduledLocalTime: DAILY_SYNC_TIME, timezone: TIME_ZONE,
    nextDailyRun: backgroundEnabled ? new Date(window.nextRun).toISOString() : null,
    currentWeekVerifiedAt: cache.get(window.current)?.updatedAt ?? null,
    nextWeekVerifiedAt: cache.get(window.upcoming)?.updatedAt ?? null
  }, grade10: { lastCatalogVerifiedAt:gradeSync.statusOf().catalogAt, state:gradeSync.statusOf().catalogState } });
});
app.use(express.static(web, { etag: true, setHeaders(res, filePath) {
  if (filePath.endsWith('.mjs') || filePath.endsWith('sw.js') || filePath.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
  if (filePath.endsWith('.webmanifest')) res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
} }));
app.use((_req, res) => res.status(404).send('Trang này không tồn tại.'));
const port = Number(process.env.PORT || 3000);
app.listen(port, '0.0.0.0', () => {
  console.log(`Lịch học · Khóa 43 và Khối 10 — 0.0.0.0:${port}`);
  if (backgroundEnabled) {
    startBackgroundSync(() => Promise.all([refreshInBackground(),gradeSync.update()]), { onError: error => console.warn(`[Đồng bộ nền] ${error.message}`) });
    console.log(`Máy chủ tự đọc cả hai nguồn lúc ${DAILY_SYNC_TIME} mỗi ngày (${TIME_ZONE}) và kiểm tra lại trong ngày.`);
  }
});
