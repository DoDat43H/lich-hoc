import { load } from 'cheerio';
import { PORTAL, CLASS_IDS, addDays, daysBetween, monday, validDate } from '../public/calendar.mjs';

const agent = 'Mozilla/5.0 (compatible; K43-Timetable/1.0; public schedule reader)';
const FIELD_NAMES = ['ddlYearID','ddlSemester','ddlWeek','ddlScienceID','ddlCourseID','ddlClassID'];
const codeOk = (code) => /^[\p{L}\p{N}][\p{L}\p{N}. _-]{0,25}$/u.test(code) && !['__proto__','constructor','prototype'].includes(code);
const tidy = (text = '') => text.replace(/\s+/g, ' ').trim();
const fold = (str) => tidy(str).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();
const verifiedStart = new Map();
const anyTime = /\b([01]?\d|2[0-3])\s*(?:h|:|giờ)\s*([0-5]\d)?\b/gi;

export class PortalError extends Error {
  constructor(message, status = 502) { super(message); this.name = 'PortalError'; this.status = status; }
}
export function parseForm(html) {
  const $ = load(html);
  const form = $('form#aspnetForm');
  const hidden = {};
  form.find('input[type=hidden][name]').each((_, el) => {
    const name = $(el).attr('name');
    if (/^__(?:VIEWSTATE\d*|VIEWSTATEFIELDCOUNT|VIEWSTATEGENERATOR|EVENTVALIDATION|EVENTTARGET|EVENTARGUMENT|LASTFOCUS)$/.test(name)) hidden[name] = $(el).attr('value') || '';
  });
  const selects = Object.fromEntries(FIELD_NAMES.map((field) => {
    const el = form.find(`select[name$='$${field}']`).first();
    const options = el.find('option').toArray().map((option) => ({ value: $(option).attr('value') ?? '', label: tidy($(option).text()), selected: $(option).is('[selected]') }));
    return [field, { name: el.attr('name'), options, value: options.find(x => x.selected)?.value ?? options[0]?.value ?? '' }];
  }));
  const search = form.find("input[type=submit][name$='$btnSearch']").first();
  if (!hidden.__VIEWSTATE || !selects.ddlWeek.options.length || !search.attr('name')) {
    throw new PortalError('Không tìm được biểu mẫu thời khóa biểu từ cổng trường.');
  }
  return { hidden, selects, button: [search.attr('name'), search.val() || 'Tìm kiếm'] };
}

function dateFromText(input) {
  const [day, month, year] = input.split('/').map(s => s.trim());
  return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
}
function getCellLines($, element) {
  const clone = $(element).clone();
  clone.find('br').replaceWith('\n');
  return clone.text().split(/[\r\n]/).map(tidy);
}
function span($, el, name) {
  return Math.max(1, Math.min(150, Number($(el).attr(name)) || 1));
}
function expandRows($, rows) {
  const table = [];
  rows.forEach((row, rowIndex) => {
    let col = 0;
    table[rowIndex] ??= [];
    for (const el of $(row).children('td,th').toArray()) {
      while (table[rowIndex][col]) col++;
      const rowSpan = span($, el, 'rowspan');
      const colSpan = span($, el, 'colspan');
      const cell = { el, row: rowIndex, col, rowSpan, colSpan, text: tidy($(el).text()) };
      for (let r = rowIndex; r < rowIndex + rowSpan; r++) {
        table[r] ??= [];
        for (let k = col; k < col + colSpan; k++) table[r][k] = cell;
      }
      col += colSpan;
    }
  });
  return table;
}
function parseTimes(text) {
  return [...text.matchAll(new RegExp(anyTime.source, anyTime.flags))].map(match => `${match[1].padStart(2,'0')}:${match[2] || '00'}`);
}
function parseLesson({ lines, date, shift, periods, rowTime, classId, position }) {
  const parts = lines.slice();
  while (parts.length && !parts[0]) parts.shift();
  const title = (parts.shift() ?? '').replace(/^\*+\s*/, '').trim();
  if (!title || /^[-–—\s]+$/.test(title)) return null;
  const isExam = parts.some(line => /\(\s*thi\s*\)|^ca\s*[-:]|^thi\b/i.test(fold(line))) || /^(kiểm tra cuối|thi\s)/i.test(title);
  const times = [...parseTimes(parts.find(line => /\bca\b|\bthi\b|\b[0-2]?\d[:h][0-5]\d\b/i.test(line)) || ''), ...parseTimes(rowTime)];
  const progress = parts.find(line => /^\d+\s*\/\s*\d+$/.test(line)) || '';
  const extras = parts.filter(line => line && line !== progress && !/\(\s*thi\s*\)|^ca\s*[-:]|^\s*\d{1,2}\s*[:h]\s*\d{2}\b/i.test(line));
  const roomPattern = /^(phong|online|san|xuong|hoi truong|thu vien|khu|lop|vuon|tra[i])\b/i;
  const teacherPattern = /^(t|c|gv|ths|ts|bs|co|thay)\s*[.:]|^(co|thay)\s/i;
  let room = parts[0] && (roomPattern.test(fold(parts[0])) || (extras.includes(parts[0]) && !teacherPattern.test(fold(parts[0])))) ? parts[0] : '';
  if (!room) room = extras.find(line => roomPattern.test(fold(line))) || '';
  const teachers = extras.filter(line => line !== room).join(' · ');
  const kind = isExam ? 'exam' : /^(nghi hoc|nghi le|nghi tet)\b/.test(fold(title)) ? 'off' : /^(sinh hoat|chao co)\b/.test(fold(title)) ? 'activity' : 'class';
  return {
    id: `${date}-${classId}-${position}`, date, shift, title, room, teachers, kind,
    periodStart: periods[0] || null, periodEnd: periods.at(-1) || null,
    startTime: times[0] || null, endTime: times.find(time => time > times[0]) || null, progress
  };
}

export function parseSchedule(html, updatedAt = new Date().toISOString()) {
  const $ = load(html);
  const title = getCellLines($, $('[id$=_lblTitle]').first()).join(' ');
  const plainTitle = fold(title);
  const weekMatch = plainTitle.match(/\btuan\s+(\d{1,2})\b/);
  const semMatch = plainTitle.match(/\bhoc k[iy]\s+(\d)\b/);
  const yearMatch = plainTitle.match(/\bnien hoc\s+(\d{4})\s*-\s*\d{4}\b/);
  const dates = title.match(/\b\d{1,2}\/\d{1,2}\/\d{4}\b/g)?.map(dateFromText);
  if (!weekMatch || !semMatch || !yearMatch || !dates || dates.length < 2 || !dates.every(validDate) || daysBetween(dates[0], dates[1]) !== 6 || monday(dates[0]) !== dates[0]) {
    throw new PortalError('Cổng trường không trả về ngày bắt đầu và kết thúc tuần học.');
  }
  const scope = $('select[name$="\u0024ddlCourseID"] option[selected]').attr('value');
  if (scope !== 'K43') throw new PortalError('Nguồn không xác nhận bộ lọc khóa 43.');
  const courseOptions = $('select[name$="\u0024ddlClassID"] option').toArray().map(el => tidy($(el).attr('value'))).filter(codeOk);
  const classIds = [...new Set([...CLASS_IDS, ...courseOptions])];
  const classSet = new Set(classIds);
  const scheduleTable = $('[id$=_lblContent]').find('table').first();
  if (!scheduleTable.length) throw new PortalError('Cổng trường chưa trả về bảng lịch học hợp lệ.');
  const rows = expandRows($, scheduleTable.find('tr').toArray());
  const head = rows.findIndex(row => row.some(cell => fold(cell.text) === 'ma lop') && row.some(cell => fold(cell.text) === 'chu nhat'));
  if (head === -1) throw new PortalError('Không nhận diện được các cột của bảng lịch học.');
  const cols = rows[head].map(cell => fold(cell.text));
  const [iClass, iShift, iPeriod, iTime] = ['ma lop','buoi','tiet','gio day'].map(x => cols.indexOf(x));
  const dayCols = ['thu 2','thu 3','thu 4','thu 5','thu 6','thu 7','chu nhat'].map(day => cols.indexOf(day));
  if ([iClass, iShift, iPeriod, ...dayCols].some(i => i < 0)) throw new PortalError('Bảng lịch của trường đã đổi cấu trúc.');
  const classes = Object.fromEntries(classIds.map(code => [code, []]));
  const published = new Set();
  const shifts = { sang: 'morning', chieu: 'afternoon', toi: 'evening' };
  for (let r = head + 1; r < rows.length; r++) {
    const row = rows[r];
    const classId = row[iClass]?.text;
    const shift = shifts[fold(row[iShift]?.text || '')] || null;
    if (!classSet.has(classId)) continue;
    published.add(classId);
    for (let day = 0; day < dayCols.length; day++) {
      const cell = row[dayCols[day]];
      if (!cell || cell.row !== r || !cell.text || cell.col < dayCols[0]) continue;
      const periods = [];
      for (let j = r; j < Math.min(r + cell.rowSpan, rows.length); j++) {
        const p = rows[j][iPeriod]?.text;
        if (p && /^\d+$/.test(p)) periods.push(Number(p));
      }
      const lesson = parseLesson({ lines: getCellLines($, cell.el), date: addDays(dates[0], day), shift, periods, rowTime: row[iTime]?.text || '', classId, position: r });
      if (lesson) classes[classId].push(lesson);
    }
  }
  for (const list of Object.values(classes)) {
    list.sort((a,b) => a.date.localeCompare(b.date) || a.periodStart - b.periodStart || (a.startTime || '').localeCompare(b.startTime || ''));
  }
  const result = { start: dates[0], end: dates[1], number: +weekMatch[1], year: +yearMatch[1], semester: +semMatch[1], updatedAt, classIds, published: [...published], classes };
  registerAnchor(result);
  return result;
}

export function registerAnchor(week) {
  if (!week?.year || !week?.number || !validDate(week.start)) return;
  verifiedStart.set(week.year, addDays(week.start, -7 * (week.number - 1)));
}
function academicStart(year) {
  return verifiedStart.get(year) || monday(`${year}-08-07`);
}
export function planWeek(start) {
  let year = Number(start.slice(0,4));
  if (start < academicStart(year)) year--;
  const base = academicStart(year);
  return { year, number: Math.round(daysBetween(base, start) / 7) + 1 };
}

async function requestPortal(init) {
  const response = await fetch(PORTAL, { ...init, redirect: 'error', signal: AbortSignal.timeout(11000) });
  if (!response.ok) throw new PortalError(`Cổng trường phản hồi HTTP ${response.status}.`);
  return response;
}
const baseHeaders = { 'User-Agent': agent, Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'vi-VN,vi;q=0.9', 'Cache-Control': 'no-cache, no-store', Pragma: 'no-cache' };
function rememberCookies(jar, response) {
  for (const line of response.headers.getSetCookie()) {
    const first = line.split(';', 1)[0];
    const split = first.indexOf('=');
    if (split > 0) jar.set(first.slice(0, split), first.slice(split+1));
  }
}
const optionFor = (form, number) => form.selects.ddlWeek.options.find(option => fold(option.label) === `tuan ${number}`);

export async function retrieveWeek(start) {
  const jar = new Map();
  const opening = await requestPortal({ headers: baseHeaders });
  rememberCookies(jar, opening);
  let form = parseForm(await opening.text());
  const initialSemester = +form.selects.ddlSemester.value === 2 ? 2 : 1;
  const initialYear = +form.selects.ddlYearID.value;
  let target = planWeek(start);
  async function post(year, semester, option) {
    const params = new URLSearchParams(form.hidden);
    const values = { ddlYearID: String(year), ddlSemester: String(semester), ddlWeek: option?.value ?? form.selects.ddlWeek.value, ddlCourseID: 'K43', ddlClassID: '', ddlScienceID: '' };
    for (const [field, value] of Object.entries(values)) {
      if (form.selects[field].name) params.set(form.selects[field].name, value);
    }
    params.set(...form.button);
    const headers = { ...baseHeaders, Referer: PORTAL, Origin: new URL(PORTAL).origin, 'Content-Type': 'application/x-www-form-urlencoded' };
    if (jar.size) headers.Cookie = [...jar].map(([key,value]) => `${key}=${value}`).join('; ');
    const response = await requestPortal({ method: 'POST', headers, body: params });
    rememberCookies(jar, response);
    const html = await response.text();
    form = parseForm(html);
    return parseSchedule(html);
  }
  if (target.number < 1 || target.number > 52 || !form.selects.ddlYearID.options.some(x => +x.value === target.year)) return null;
  let semesters = initialYear === target.year ? [initialSemester, 3 - initialSemester] : target.number > 25 ? [2, 1] : [1, 2];
  if (initialYear === target.year && initialSemester === 1 && target.number > 26) semesters = [2, 1];
  let result;
  for (const sem of semesters) {
    // A different term repopulates the ASP.NET week dropdown on its first postback.
    const shouldChange = +form.selects.ddlYearID.value !== target.year || +form.selects.ddlSemester.value !== sem;
    if (shouldChange) {
      result = await post(target.year, sem, optionFor(form, target.number));
      if (result.start === start) return result;
      target = planWeek(start);
    }
    let option = optionFor(form, target.number);
    if (!option) continue;
    result = await post(target.year, sem, option);
    if (result.start === start) return result;
    const refined = planWeek(start);
    if (refined.year === target.year && refined.number !== target.number) {
      option = optionFor(form, refined.number);
      if (option) {
        result = await post(refined.year, sem, option);
        if (result.start === start) return result;
      }
    }
    target = refined;
  }
  return null;
}
