import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { addDays, daysBetween, monday, todayVN, validDate } from '../public/calendar.mjs';
import { readPublication } from '../public/published.mjs';
import { emptyGrade10, grade10Codes, readGrade10 } from '../public/grade10.mjs';
import { syncGrade10 } from '../lib/vietschool.mjs';
import { makeWidgetFeed } from '../lib/widget-feed.mjs';
import { registerAnchor, retrieveWeek } from '../lib/portal.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const publicDir = join(ROOT,'public');
const productionMode = '<meta name="lich-hoc-mode" content="pages">';
const staleMessage = 'Tạm thời không lấy được lịch từ cổng trường; giữ bản đã xác minh nếu có.';

async function readJson(file) { return JSON.parse(await readFile(file,'utf8')); }
function addWeeks(dest, items) {
  for (const week of items) {
    if (!validDate(week?.start) || monday(week.start) !== week.start || week.end !== addDays(week.start,6) || !Number.isFinite(Date.parse(week.updatedAt)) || !Array.isArray(week.published) || !week.classes) continue;
    const old = dest.get(week.start);
    if (!old || old.updatedAt < week.updatedAt) dest.set(week.start,week);
  }
}
function pagesDataURL(base) {
  if (!base) return null;
  const url = new URL(base);
  if (url.protocol !== 'https:' || url.username || url.password || url.port || url.search || url.hash) throw new Error('Địa chỉ Pages phải dùng HTTPS.');
  if (!url.pathname.endsWith('/')) url.pathname += '/';
  return new URL('data/published-schedules.json',url);
}
async function previousPublication(base) {
  const url = pagesDataURL(base);
  if (!url) return null;
  url.searchParams.set('v',String(Math.floor(Date.now() / 60_000)));
  try {
    const res = await fetch(url, { redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    return readPublication(await res.json());
  } catch {
    console.warn('Không đọc được bản đã xuất bản; dùng bản lưu đi kèm nếu có.');
    return null;
  }
}
export function targetWeeks(date, full) {
  const current = monday(date);
  return full ? [current,addDays(current,7),addDays(current,-7),addDays(current,14)] : [current,addDays(current,7)];
}

export async function makePublication({ now = new Date(), seed = [], previous = [], full = true, retrieve = retrieveWeek, retryDelay = 1700, fetchSource = true, gradeSeed = emptyGrade10(), previousGrade = null, fetchGrade = false, retrieveGrade = syncGrade10, log = console } = {}) {
  const today = todayVN(now);
  const current = monday(today);
  const cache = new Map();
  addWeeks(cache,seed);
  addWeeks(cache,previous);
  for (const week of cache.values()) registerAnchor(week);
  const attempts = {};
  const targets = fetchSource ? targetWeeks(today,full) : [];
  const cachedGrade = previousGrade && (previousGrade.attemptedAt ?? '') >= (gradeSeed.attemptedAt ?? '')
    ? previousGrade : gradeSeed;
  // Separate portals: a failure or rate limit at one source must not hold up the other.
  const gradeTask = fetchGrade ? Promise.resolve().then(() => retrieveGrade({ now, previous:cachedGrade, starts:targetWeeks(today,full), log })).then(readGrade10).catch(() => {
    log.warn('Khối 10: Không đọc được bản thời khóa biểu mới; giữ bản đã lưu.');
    return { ...cachedGrade, attemptedAt:now.toISOString(), catalogState:'unavailable' };
  }) : Promise.resolve(cachedGrade);
  // Sequential requests reuse the parser without hammering the school's public form.
  for (let index = 0; index < targets.length; index++) {
    const weekStart = targets[index];
    let week, failed = false;
    for (let tries = 0; tries < (index < 2 ? 2 : 1); tries++) {
      try {
        week = await retrieve(weekStart);
        if (week && (week.start !== weekStart || week.end !== addDays(weekStart,6) || !Number.isFinite(Date.parse(week.updatedAt)) || !Array.isArray(week.published) || !week.classes)) {
          throw new Error('Lịch không hợp lệ cho tuần đã yêu cầu.');
        }
        failed = false;
        break;
      } catch {
        failed = true;
        if (tries === 0 && index < 2) await delay(retryDelay);
      }
    }
    if (failed) {
      attempts[weekStart] = 'unavailable';
      log.warn(`${weekStart}: ${staleMessage}`);
    } else if (!week) {
      attempts[weekStart] = 'not-published';
      log.info(`${weekStart}: Cổng trường chưa có tuần tương ứng.`);
    } else {
      addWeeks(cache,[week]);
      attempts[weekStart] = 'fresh';
      log.info(`${weekStart}: Đã lấy lịch K43 tới ${week.end}.`);
    }
  }
  // Keep an inexpensive rolling archive; never substitute another week's date.
  const weeks = [...cache.values()].filter(week => {
    const delta = daysBetween(current,week.start);
    return delta >= (-12 * 7) && delta <= (12 * 7);
  }).sort((a,b) => a.start.localeCompare(b.start));
  return { version: 1, date: today, checkedAt: (fetchSource ? new Date() : now).toISOString(), attempts, weeks, grade10:await gradeTask };
}

export async function writeStaticSite(destination, publication) {
  await mkdir(destination,{ recursive:true });
  await cp(publicDir,destination,{ recursive:true });
  const indexPath = join(destination,'index.html');
  const original = await readFile(indexPath,'utf8');
  if (!original.includes('<!-- k43-publish-mode -->')) throw new Error('Thiếu dấu nhận diện bản Pages.');
  const html = original.replace('<!-- k43-publish-mode -->',productionMode);
  await writeFile(indexPath,html);
  await writeFile(join(destination,'data','published-schedules.json'),JSON.stringify(publication));
  await writeFile(join(destination,'data','initial-schedules.json'),JSON.stringify(publication.weeks));
  await writeFile(join(destination,'data','initial-grade10.json'),JSON.stringify(publication.grade10 ?? emptyGrade10()));
  await writeFile(join(destination,'data','widget-v1.json'),JSON.stringify(makeWidgetFeed(publication)));
  // Bump the service worker shell only when its application code changes, not for every fetch of the timetable.
  const hash = createHash('sha256');
  for (const file of ['index.html','app.mjs','published.mjs','calendar.mjs','grade10.mjs','styles.css','manifest.webmanifest','sw.js','assets/fern.webp','assets/fonts.css','assets/logo.svg','assets/icon-192.png','assets/icon-512.png','assets/icon-maskable.png','assets/apple-touch-icon.png','widget/index.html','widget/setup.mjs','widget/setup.css']) {
    hash.update(await readFile(join(destination,file)));
  }
  const swPath = join(destination,'sw.js');
  const sw = await readFile(swPath,'utf8');
  await writeFile(swPath,sw.replace(/preview-v\d+/,`pages-${hash.digest('hex').slice(0,12)}`));
}

async function main() {
  const dry = process.argv.includes('--no-fetch');
  const seed = await readJson(join(publicDir,'data','initial-schedules.json'));
  const gradeSeed = readGrade10(await readJson(join(publicDir,'data','initial-grade10.json')));
  const previous = await previousPublication(dry ? '' : process.env.PAGES_BASE_URL);
  let recent = previous?.weeks ?? [];
  if (process.env.EXTRA_SCHEDULE_SNAPSHOT) {
    const local = await readJson(process.env.EXTRA_SCHEDULE_SNAPSHOT);
    if (Array.isArray(local)) recent = [...recent,...local];
  }
  const publication = await makePublication({ seed, previous:recent, fetchSource:!dry, gradeSeed, previousGrade:previous?.grade10,
    fetchGrade:!dry, full:process.env.GITHUB_EVENT_SCHEDULE !== '35 1,5,9 * * *' });
  const destination = join(ROOT,'dist');
  await writeStaticSite(destination,publication);
  const codes = grade10Codes(publication.grade10,publication.date);
  console.log(`Đã dựng dist/: ${publication.weeks.length} tuần K43, ${codes.length} lớp Khối 10, ngày Việt Nam ${publication.date}.`);
  if (process.env.GITHUB_STEP_SUMMARY) {
    const details = Object.entries(publication.attempts).map(([date,state]) => `| ${date} | ${state === 'fresh' ? 'Đã đọc từ cổng trường' : state === 'not-published' ? 'Cổng trường chưa có tuần này' : 'Nguồn lỗi, giữ bản lưu nếu có'} |`).join('\n');
    const { appendFile } = await import('node:fs/promises');
    const { catalogState, catalogAt, editions } = publication.grade10;
    const status = catalogState === 'ok' ? 'Đã đọc danh sách TKB' : 'Không đọc được nguồn, giữ bản lưu nếu có';
    const verified = editions.filter(item => item.rosterAt === publication.grade10.attemptedAt && item.rosterAt);
    const lines = verified.map(item => `- Áp dụng từ ${item.from}: ${item.roster.length - item.failed.length}/${item.roster.length} lớp đọc thành công.`).join('\n');
    await appendFile(process.env.GITHUB_STEP_SUMMARY, `## Lịch học Khóa 43 · ${publication.date}\n\n| Tuần bắt đầu | Kết quả |\n|---|---|\n${details}\n\n## Khối 10 · VietSchool\n\n${status}. Lần đọc danh sách thành công: ${catalogAt || 'chưa có'}.\n\n${lines}\n`);
  }
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
