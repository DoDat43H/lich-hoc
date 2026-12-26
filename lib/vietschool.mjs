import { parseExpressionAt } from 'acorn';
import { load } from 'cheerio';
import LZString from 'lz-string';
import { setTimeout as delay } from 'node:timers/promises';
import { addDays, monday, todayVN, validDate, weekDates } from '../public/calendar.mjs';
import { VIETSCHOOL, effectiveGrade10, emptyGrade10, grade10Code, grade10EditionId, grade10Key, readGrade10 } from '../public/grade10.mjs';

const SOURCE = new URL(VIETSCHOOL);
const school = SOURCE.pathname.split('/').at(-2);
const CLASS_CONTROLLER = 'VietSchool.vn.Controllers.ThoiKhoaBieuController';
const tidy = text => String(text ?? '').replace(/\s+/g,' ').trim().normalize('NFC');
const fold = text => tidy(text).normalize('NFD').replace(/\p{M}/gu,'').replace(/đ/gi,'d').toLowerCase();
const badReply = () => new Error('VietSchool không trả về đúng định dạng lịch lớp công khai.');

// VietSchool uses JS-style literals (with single quotes, trailing commas and sparse rows).
// Parse only data nodes; never evaluate upstream code or render its HTML on our site.
function literal(node, depth = 0) {
  if (depth > 15) throw badReply();
  if (!node) return null; // a missing cell in a sparse array
  if (node.type === 'Literal' && (node.value === null || ['string','number','boolean'].includes(typeof node.value))) return node.value;
  if (node.type === 'ArrayExpression' && node.elements.length <= 2000) return node.elements.map(item => literal(item,depth+1));
  if (node.type === 'ObjectExpression') {
    const result = Object.create(null);
    for (const prop of node.properties) {
      const name = prop.key?.name ?? prop.key?.value;
      if (prop.type !== 'Property' || prop.computed || prop.method || prop.shorthand || prop.kind !== 'init'
          || typeof name !== 'string' || !/^[A-Za-z][A-Za-z0-9_]*$/.test(name) || Object.hasOwn(result,name)) throw badReply();
      result[name] = literal(prop.value,depth+1);
    }
    return result;
  }
  throw badReply();
}

export function parseVietSchoolReply(source) {
  if (typeof source !== 'string' || source.length > 350_000) throw badReply();
  const text = source.trim();
  if (!text.startsWith('{')) throw badReply();
  const ast = parseExpressionAt(text,0,{ ecmaVersion:2020 });
  if (ast.end !== text.length) throw badReply();
  const value = literal(ast);
  if (value?.Type !== 'ServiceResult' || (value.Error !== '' && value.Error !== null) || !value.Data) throw badReply();
  return value.Data;
}

function dataRows(payload, fields) {
  const columns = payload?.Data?.Columns;
  const rows = payload?.Data?.Rows;
  if (payload?.Type !== 'DataTable' || !Array.isArray(columns) || !Array.isArray(rows)) throw badReply();
  const indices = fields.map(name => columns.findIndex(col => col?.Name === name));
  if (indices.some(index => index < 0)) throw badReply();
  if (rows.some(row => !Array.isArray(row) || row.length <= Math.max(...indices))) throw badReply();
  return rows.map(row => indices.map(index => row[index]));
}

export function parseVietSchoolCatalog(payload) {
  const dates = new Set();
  const rows = dataRows(payload,['TKBID','Ten','NgayApDung']);
  if (rows.length > 128) throw badReply();
  return rows.map(([sourceId, name, applied]) => {
    const id = String(sourceId), label = tidy(name);
    const parts = typeof applied === 'string' && applied.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
    const from = parts ? `${parts[3]}-${parts[2].padStart(2,'0')}-${parts[1].padStart(2,'0')}` : '';
    const item = { id, label, from };
    if (!grade10EditionId(id) || !label || label.length > 120 || !validDate(from) || dates.has(grade10Key(item))) throw badReply();
    dates.add(grade10Key(item));
    return item;
  }).reverse().sort((a,b) => a.from.localeCompare(b.from));
}

export function parseVietSchoolRoster(payload) {
  const relevant = dataRows(payload,['LopID','TenLop','KhoiID'])
    .filter(([,name,grade]) => (grade === 10 || grade === '10') && grade10Code(tidy(name).toUpperCase()));
  const codes = new Set(), ids = new Set();
  if (relevant.length > 120) throw badReply();
  return relevant.map(([sourceId,name]) => {
    const id = String(sourceId), code = tidy(name).toUpperCase();
    if (!/^[1-9][0-9]{0,6}$/.test(id) || !grade10Code(code) || codes.has(code) || ids.has(id)) throw badReply();
    codes.add(code);
    ids.add(id);
    return { id, code };
  }).sort((a,b) => a.code.localeCompare(b.code,'vi',{ numeric:true }));
}

const dayCols = ['thu 2','thu 3','thu 4','thu 5','thu 6','thu 7','chu nhat'];
const shiftCodes = { s:'morning', c:'afternoon', t:'evening', sang:'morning', chieu:'afternoon', toi:'evening' };

export function parseVietSchoolTable(payload) {
  if (payload?.Type !== 'String' || typeof payload.Data !== 'string') throw badReply();
  const $ = load(payload.Data.replace(/\\r\\n/g,'\n'));
  const table = $('table#printTableHS');
  if (table.length !== 1 || table.find('table').length) throw badReply();
  // Drop non-text content before converting cells; never forward the markup.
  table.find('script,style,template,noscript').remove();
  table.find('br').replaceWith('\n');
  const [header, ...rows] = table.find('tr').toArray();
  if (!header || rows.length === 0 || rows.length > 90) throw badReply();
  const [shiftTitle, periodTitle, ...headers] = $(header).children('th').toArray().map(cell => fold($(cell).text()));
  if (shiftTitle !== 'buoi' || periodTitle !== 'tiet' || headers.length < 6 || headers.length > 7
      || !headers.every((day,i) => day === dayCols[i])) throw badReply();
  const days = Array.from({ length:7 }, () => []);
  const seen = new Set();
  let shift, left = 0, priorPeriod = 0;
  for (const row of rows) {
    const cells = $(row).children('td').toArray();
    if (!left) {
      const cell = $(cells.shift());
      const label = fold(cell.text());
      const count = Number(cell.attr('rowspan') || '1');
      if (!Object.hasOwn(shiftCodes,label) || !Number.isInteger(count) || count < 1 || count > 30 || Number(cell.attr('colspan') || '1') !== 1) throw badReply();
      shift = shiftCodes[label];
      if (!seen.has(shift)) priorPeriod = 0;
      left = count;
      seen.add(shift);
    }
    left--;
    if (cells.length !== headers.length + 1 || cells.some(cell => ['rowspan','colspan'].some(attr => Number($(cell).attr(attr) || '1') !== 1))) throw badReply();
    const raw = tidy($(cells.shift()).text());
    if (!/^\d{1,2}$/.test(raw) || Number(raw) <= priorPeriod || Number(raw) > 30) throw badReply();
    const period = priorPeriod = Number(raw);
    cells.forEach((cell,i) => {
      const title = $(cell).text().split(/[\r\n]/).map(tidy).filter(Boolean).join(' · ');
      if (!title || /^[-–— ]+$/.test(title)) return;
      if (title.length > 300) throw badReply();
      const text = fold(title);
      const kind = /^(?:nghi|khong hoc)\b/.test(text) ? 'off' : /^(?:thi|kiem tra cuoi)\b/.test(text) ? 'exam'
        : /^(?:sinh hoat|chao co)\b|\((?:shcn|shdc)\)/.test(text) ? 'activity' : 'class';
      const list = days[i], last = list.at(-1);
      if (last?.shift === shift && last.periodEnd + 1 === period && last.title === title) last.periodEnd = period;
      else list.push({ shift, kind, title, periodStart:period, periodEnd:period });
    });
  }
  if (left) throw badReply();
  return days;
}

function transport(signal) {
  return async (method,args) => {
    // These are the three read-only calls used by the supplied public « Lớp » page.
    const wire = `{Type:'Array',ValueType:'Object',Data:[${args.map(arg => `'${arg}'`).join(',')}]}`;
    const body = new URLSearchParams({ className:CLASS_CONTROLLER, functionName:method, parameter:LZString.compressToUTF16(wire) });
    const response = await fetch(new URL('/Home/Invoke',SOURCE),{
      method:'POST', body, redirect:'error', cache:'no-store', signal:AbortSignal.any([signal,AbortSignal.timeout(6500)]),
      headers:{ 'X-Requested-With':'XMLHttpRequest', Origin:SOURCE.origin, Referer:SOURCE.href }
    });
    if (!response.ok) throw badReply();
    return parseVietSchoolReply(await response.text());
  };
}

export async function syncGrade10({ now = new Date(), previous = emptyGrade10(), starts, history = 0,
  signal = AbortSignal.timeout(24_000), call = transport(signal), spacing = 55, catalogRetry = 400, log = console } = {}) {
  const today = todayVN(now);
  const week = monday(today);
  const base = { ...previous, attemptedAt:now.toISOString() };
  let catalog;
  for (let n = 0; n < 2 && !signal.aborted; n++) {
    try {
      catalog = parseVietSchoolCatalog(await call('loadTKB',[school]));
      break;
    } catch {
      if (n === 0 && !signal.aborted && catalogRetry) await delay(catalogRetry,undefined,{ signal }).catch(() => {});
    }
  }
  if (!catalog) {
    log.warn('Khối 10: Không đọc được danh sách TKB VietSchool; giữ bản đã lấy nếu có.');
    return { ...base, catalogState:'unavailable' };
  }
  const prior = new Map(previous.editions.map(edition => [grade10Key(edition),edition]));
  const targets = new Set((starts ?? [week,addDays(week,7),addDays(week,-7),addDays(week,14)])
    .flatMap(weekDates).map(date => effectiveGrade10(catalog,date)).filter(Boolean).map(grade10Key));
  if (history > 0) for (const item of catalog.slice(-history).reverse()) targets.add(grade10Key(item));
  const editions = catalog.map(item => ({ rosterAt:null, rosterState:'pending', roster:[], schedules:{}, failed:[], ...prior.get(grade10Key(item)), ...item }));
  const index = new Map(editions.map(edition => [grade10Key(edition),edition]));
  for (const key of targets) {
    const edition = index.get(key);
    let roster;
    try {
      if (signal.aborted) throw badReply();
      roster = parseVietSchoolRoster(await call('LoadDSLop',[school,edition.id]));
    } catch {
      edition.rosterState = 'unavailable';
      log.warn(`Khối 10: Không đọc được danh sách lớp cho lịch áp dụng ${edition.from}.`);
      continue;
    }
    const saved = edition.schedules;
    edition.roster = roster.map(item => item.code);
    edition.rosterState = 'ok';
    edition.rosterAt = now.toISOString();
    edition.failed = [];
    edition.schedules = {};
    for (const {id,code} of roster) {
      try {
        if (spacing && !signal.aborted) await delay(spacing,undefined,{ signal });
        if (signal.aborted) throw badReply();
        const days = parseVietSchoolTable(await call('loadTKBHS',[id,edition.id,school]));
        edition.schedules[code] = { updatedAt:now.toISOString(), days };
      } catch {
        edition.failed.push(code);
        if (Object.hasOwn(saved,code)) edition.schedules[code] = saved[code];
      }
    }
    log.info(`Khối 10: ${edition.label} (${edition.from}), đã kiểm tra ${roster.length - edition.failed.length}/${roster.length} lớp.`);
    if (edition.failed.length) log.warn(`Khối 10: Chưa kiểm tra được ${edition.failed.join(', ')}.`);
  }
  // Keep the catalog but bound the local cache to editions whose effective ranges overlap the rolling archive.
  const keepFrom = addDays(week,-84);
  editions.forEach((item,i) => {
    if (editions[i+1]?.from <= keepFrom && !targets.has(grade10Key(item))) {
      item.rosterAt = null; item.rosterState = 'pending'; item.roster = []; item.schedules = {}; item.failed = [];
    }
  });
  return readGrade10({ ...base, catalogAt:now.toISOString(), catalogState:'ok', editions });
}
