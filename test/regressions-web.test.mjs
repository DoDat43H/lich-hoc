import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { parseWidgetHash, todayVN, addDays } from '../public/calendar.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pub = join(root, 'public');

test('parseWidgetHash mở đúng Hôm nay / Ngày mai cho mọi định dạng link từ widget', () => {
  assert.deepEqual(parseWidgetHash('#widget=43K+10A12&day=tomorrow', '2027-01-01'), { classes:['43K','10A12'], day:'tomorrow', today:'2027-01-01' });
  assert.deepEqual(parseWidgetHash('#widget=43K%2B10A12&day=tomorrow', '2027-01-01'), { classes:['43K','10A12'], day:'tomorrow', today:'2027-01-01' });
  assert.deepEqual(parseWidgetHash('#widget=43K+10A12|tomorrow', '2027-01-01'), { classes:['43K','10A12'], day:'tomorrow', today:'2027-01-01' });
  assert.deepEqual(parseWidgetHash('#widget=10A12+43H', '2027-01-01'), { classes:['10A12','43H'], day:'today', today:'2027-01-01' });
  assert.deepEqual(parseWidgetHash('#tomorrow', '2027-01-01'), { k43:null, grade10:null, day:'tomorrow' });
  assert.equal(parseWidgetHash('#main-content', '2027-01-01'), null);
  assert.equal(parseWidgetHash('', '2027-01-01'), null);
});

test('app.mjs khởi tạo today/tomorrow/active TRƯỚC khi gọi applyWidgetLink (không còn lỗi TDZ nuốt âm thầm)', async () => {
  const src = await readFile(join(pub, 'app.mjs'), 'utf8');
  const decl = src.indexOf('let active = today;');
  const call = src.indexOf('\napplyWidgetLink();');
  assert.ok(decl > 0, 'declaration exists');
  assert.equal(src.indexOf('let active', decl + 1), -1, 'only one let active declaration');
  assert.ok(decl < call, 'let active declared before applyWidgetLink() call');
  assert.match(src, /parseWidgetHash\(location\.hash/);
});

test('tất cả tệp precache CORE của Service Worker đều tồn tại (tránh cache.addAll hỏng do 404)', async () => {
  const sw = await readFile(join(pub, 'sw.js'), 'utf8');
  const scopeURL = new URL('https://dodat43h.github.io/lich-hoc/');
  const coreExpr = sw.slice(sw.indexOf('const CORE =') + 'const CORE ='.length, sw.indexOf('.map(path => new URL(path,scopeURL).href);'));
  const paths = runInNewContext(coreExpr, {});
  assert.ok(Array.isArray(paths) && paths.length > 10);
  for (const rel of paths) {
    const clean = rel === '.' || rel === '' ? 'index.html' : rel.endsWith('/') ? `${rel}index.html` : rel;
    await stat(join(pub, clean)); // throws if missing
  }
  assert.ok(sw.includes("widget/index.html"));
});

test('Service Worker phục vụ được offline cả trang chủ lẫn /widget/ từ bộ nhớ precache', async () => {
  const sw = await readFile(join(pub, 'sw.js'), 'utf8');
  const handlers = {};
  const store = new Map();
  const scopeURL = new URL('https://dodat43h.github.io/lich-hoc/');
  let online = true;
  const cacheObj = () => ({
    async addAll(urls) { for (const u of urls) store.set(u, new Response(`cached:${u}`)); },
    async put(req, res) { store.set(typeof req === 'string' ? req : req.url, res); },
    async match(req) { const hit = store.get(typeof req === 'string' ? req : req.url); return hit ? hit.clone() : undefined; }
  });
  const selfStub = {
    registration: { scope: scopeURL.href },
    addEventListener(type, fn) { handlers[type] = fn; },
    async skipWaiting() {},
    clients: { async claim() {} }
  };
  const cachesStub = {
    async open() { return cacheObj(); },
    async keys() { return []; },
    async delete() { return true; }
  };
  const fetchStub = async req => {
    if (!online) throw new TypeError('offline');
    const url = typeof req === 'string' ? req : req.url;
    return new Response(`network:${url}`, { status: 200 });
  };
  runInNewContext(sw, { self: selfStub, caches: cachesStub, fetch: fetchStub, Response, URL, Set, Promise, console });
  await handlers.install({ waitUntil: p => p });
  await handlers.activate({ waitUntil: p => p });

  const navigate = async path => {
    let resultPromise;
    handlers.fetch({ request: { method: 'GET', mode: 'navigate', url: scopeURL.href + path }, respondWith: p => { resultPromise = p; } });
    assert.ok(resultPromise, 'navigation must be handled by SW');
    return resultPromise;
  };
  // Online navigations refresh canonical cache entries.
  await (await navigate('')).text();
  await (await navigate('widget/')).text();
  online = false;
  const rootOffline = await (await navigate('')).text();
  const widgetOffline = await (await navigate('widget/')).text();
  const widgetSlashOffline = await (await navigate('widget/index.html')).text();
  assert.equal(rootOffline, `network:${scopeURL.href}`);
  assert.equal(widgetOffline, `network:${scopeURL.href}widget/`);
  assert.equal(widgetSlashOffline, `network:${scopeURL.href}widget/`);
  // Even without an online visit to /widget/ first, precached widget HTML is available offline.
  store.delete(scopeURL.href + 'widget/');
  await cacheObj().addAll([scopeURL.href + 'widget/']);
  const fromPrecache = await (await navigate('widget/')).text();
  assert.equal(fromPrecache, `cached:${scopeURL.href}widget/`);
});

test('setup.mjs đăng ký Service Worker để mở thẳng /widget/ vẫn dùng được offline', async () => {
  const setup = await readFile(join(pub, 'widget', 'setup.mjs'), 'utf8');
  assert.match(setup, /navigator\.serviceWorker\.register\(new URL\('\.\.\/sw\.js', import\.meta\.url\)\)/);
  const pubScript = await readFile(join(root, 'scripts', 'publish-pages.mjs'), 'utf8');
  assert.match(pubScript, /'widget\/index\.html','widget\/setup\.mjs','widget\/setup\.css'/);
});
