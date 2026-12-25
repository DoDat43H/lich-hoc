import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { makePublication, targetWeeks, writeStaticSite } from '../scripts/publish-pages.mjs';
import { readPublication, publishedState } from '../public/published.mjs';
import { addDays } from '../public/calendar.mjs';

const now = new Date('2026-12-27T17:08:00Z');
const mock = (start, at, room = 'Phòng 05') => ({ start, end:addDays(start,6), updatedAt:at, published:['43H'], classes:{'43H':[{room}]} });
const silent = { info() {}, warn() {} };

test('bản Pages lấy tuần theo ngày Việt Nam sau 00:05, không theo ngày máy chủ UTC', () => {
  assert.deepEqual(targetWeeks('2026-12-28',false), ['2026-12-28','2027-01-04']);
  assert.deepEqual(targetWeeks('2026-12-28',true), ['2026-12-28','2027-01-04','2026-12-21','2027-01-11']);
});

test('lịch công khai cập nhật dữ liệu mới và giữ đúng thời gian cũ nếu nguồn lỗi', async () => {
  const current = '2026-12-28', upcoming = '2027-01-04';
  const newest = mock(current,'2026-12-27T17:08:00Z','Phòng 07');
  const yesterday = mock(upcoming,'2026-12-27T10:00:00Z');
  let failures=0;
  const data = await makePublication({ now, full:false, retryDelay:0, seed:[yesterday], previous:[mock(current,yesterday.updatedAt)], log:silent, retrieve: async week => {
    if (week === current) return newest;
    failures++;
    throw new Error('Nguồn lỗi');
  } });
  assert.equal(data.date,'2026-12-28');
  assert.equal(failures,2);
  assert.equal(data.attempts[current],'fresh');
  assert.equal(data.attempts[upcoming],'unavailable');
  assert.deepEqual(data.weeks,[newest,yesterday]);
  const publication = readPublication(data);
  assert.equal(publishedState(publication,newest,current,data.date),'fresh');
  assert.equal(publishedState(publication,newest,current,'2026-12-29'),'cached');
  assert.equal(publishedState(publication,yesterday,upcoming,data.date),'cached');
});

test('bản tĩnh: cài được dưới thư mục con GitHub Pages, không cần API Node', async () => {
  const dir = await mkdtemp(join(tmpdir(),'k43-pages-'));
  try {
    const publication = await makePublication({ now, fetchSource:false, seed:[mock('2026-12-28',now.toISOString())] });
    await writeStaticSite(dir,publication);
    const html = await readFile(join(dir,'index.html'),'utf8');
    assert.match(html, /name="lich-hoc-mode" content="pages"/);
    assert.match(html, /src="\.\/app\.mjs"/);
    assert.doesNotMatch(html,/(?:src|href)="\/(?!\/)/);
    const manifest = JSON.parse(await readFile(join(dir,'manifest.webmanifest'),'utf8'));
    const base = new URL('https://example.github.io/lich-hoc-k43/manifest.webmanifest');
    assert.equal(new URL(manifest.start_url,base).pathname,'/lich-hoc-k43/');
    for (const icon of manifest.icons) await stat(join(dir,icon.src));
    const sw = await readFile(join(dir,'sw.js'),'utf8');
    assert.match(sw,/pages-[a-f0-9]{12}/);
    const output = readPublication(JSON.parse(await readFile(join(dir,'data','published-schedules.json'),'utf8')));
    assert.equal(output.weeks[0].start,'2026-12-28');
  } finally { await rm(dir,{ recursive:true, force:true }); }
});
