import { CLASS_IDS, todayVN, addDays } from '../calendar.mjs';

if ('serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register(new URL('../sw.js', import.meta.url)).catch(() => {});
}
import { GRADE10_CLASS_IDS, grade10Code } from '../grade10.mjs';

const $ = id => document.getElementById(id);
const k43 = $('pair-k43'), grade = $('pair-grade'), code = $('pair-code');
const read = key => { try { return localStorage.getItem(key); } catch { return ''; } };
const write = (key, val) => { try { localStorage.setItem(key, val); } catch { /* restricted */ } };
const DAYS = ['CN','T2','T3','T4','T5','T6','T7'];
const SHIFTS = ['morning','afternoon','evening','other'];
const THEME_KEY = 'nonglam-k43:theme';
const DAY_KEY = 'nonglam-k43:widget-day';

// Theme (Sáng / Tối)
function applyTheme(theme) {
  const isDark = theme === 'dark';
  document.documentElement.classList.toggle('dark', isDark);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', isDark ? '#0d1411' : '#f5f6f0');
  const icon = $('widget-theme-icon');
  if (icon) icon.innerHTML = isDark
    ? '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32 1.41-1.41"/>'
    : '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z"/>';
}
function initTheme() {
  const saved = read(THEME_KEY);
  const theme = saved === 'dark' || saved === 'light' ? saved : (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  applyTheme(theme);
}
initTheme();
$('widget-theme-toggle')?.addEventListener('click', () => {
  const next = document.documentElement.classList.contains('dark') ? 'light' : 'dark';
  write(THEME_KEY, next);
  applyTheme(next);
});
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', e => {
  if (!read(THEME_KEY)) applyTheme(e.matches ? 'dark' : 'light');
});

// Day mode (Hôm nay / Ngày mai)
let dayMode = read(DAY_KEY) === 'tomorrow' ? 'tomorrow' : 'today';
function setDayMode(mode) {
  dayMode = mode === 'tomorrow' ? 'tomorrow' : 'today';
  write(DAY_KEY, dayMode);
  document.querySelectorAll('[data-preview-day]').forEach(btn => {
    const active = btn.dataset.previewDay === dayMode;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', String(active));
  });
  const dots = $('stack-dots');
  if (dots) dots.textContent = dayMode === 'tomorrow' ? '○ ●' : '● ○';
  render();
}
document.querySelectorAll('[data-preview-day]').forEach(btn => {
  btn.addEventListener('click', () => setDayMode(btn.dataset.previewDay));
});
// Mini stack: mũi tên ‹ › và vuốt ngang trên thẻ xem trước.
$('stack-prev')?.addEventListener('click', () => setDayMode('today'));
$('stack-next')?.addEventListener('click', () => setDayMode('tomorrow'));
let stackSwipe = null;
const stackCard = $('live-preview-card');
stackCard?.addEventListener('touchstart', e => {
  if (e.touches.length !== 1) { stackSwipe = null; return; }
  stackSwipe = { x:e.touches[0].clientX, y:e.touches[0].clientY };
}, { passive:true });
stackCard?.addEventListener('touchend', e => {
  if (!stackSwipe) return;
  const dx = e.changedTouches[0].clientX - stackSwipe.x, dy = e.changedTouches[0].clientY - stackSwipe.y;
  stackSwipe = null;
  if (Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(dy) * 2) return;
  setDayMode(dx < 0 ? 'tomorrow' : 'today');
}, { passive:true });
{
  const dots = $('stack-dots');
  if (dots) dots.textContent = dayMode === 'tomorrow' ? '○ ●' : '● ○';
}
// Set initial active button state
document.querySelectorAll('[data-preview-day]').forEach(btn => {
  const active = btn.dataset.previewDay === dayMode;
  btn.classList.toggle('is-active', active);
  btn.setAttribute('aria-pressed', String(active));
});

function fill(select, codes, saved) {
  for (const c of codes) select.add(new Option(c, c));
  if (codes.includes(saved)) select.value = saved;
}
const savedK43 = read('nonglam-k43:lop');
const savedGrade = read('nonglam-k43:lop-khoi-10');
fill(k43, CLASS_IDS, savedK43);
fill(grade, GRADE10_CLASS_IDS, savedGrade);
if (CLASS_IDS.includes(savedK43) && !grade10Code(savedGrade)) {
  grade.value = 'ONLY_K43';
}

let feedData = null;
function currentPair() {
  if (!CLASS_IDS.includes(k43.value)) return null;
  if (grade.value === 'ONLY_K43') return { k43: k43.value, grade: '', code: k43.value };
  if (grade10Code(grade.value)) return { k43: k43.value, grade: grade.value, code: `${k43.value}+${grade.value}` };
  return null;
}

function formatDateLabel(iso) {
  const dow = DAYS[new Date(`${iso}T00:00:00Z`).getUTCDay()];
  return `${dow} · ${iso.slice(8,10)}/${iso.slice(5,7)}`;
}

function periodText(lesson) {
  if (lesson.off) return 'Nghỉ';
  const shiftIdx = SHIFTS.includes(lesson.shift) ? SHIFTS.indexOf(lesson.shift) : 3;
  const prefix = ['S','C','T',''][shiftIdx];
  const from = lesson.from > 0 ? lesson.from : 0;
  const to = from && lesson.to > from ? lesson.to : from;
  const base = from ? `${prefix ? prefix + ' · ' : ''}${from}${to > from ? '–' + to : ''}` : prefix;
  return lesson.room ? `${base ? base + ' · ' : ''}${lesson.room}` : base;
}

function renderPreview(sel) {
  const dateEl = $('preview-date'), pairEl = $('preview-pair'), subEl = $('preview-sub'), rowsEl = $('preview-rows'), headEl = $('preview-heading');
  const isTomorrow = dayMode === 'tomorrow';
  const targetDate = isTomorrow ? addDays(todayVN(), 1) : todayVN();
  const dayLabel = isTomorrow ? 'Ngày mai' : 'Hôm nay';
  if (headEl) headEl.textContent = isTomorrow ? 'LỊCH NGÀY MAI' : 'LỊCH HÔM NAY';
  if (!dateEl || !pairEl || !subEl || !rowsEl) return;
  if (!sel || !feedData?.days) {
    dateEl.textContent = formatDateLabel(targetDate);
    pairEl.textContent = '43K + 10A10';
    subEl.textContent = `Giờ Việt Nam · ${dayLabel} · Minh họa`;
    rowsEl.innerHTML = '<span class="mock-row k-row"><b>43K</b><span>Kỹ năng giao tiếp</span><small>S · 2–6 · P.08</small></span><span class="mock-row g-row"><b>10A10</b><span>Toán</span><small>C · 2–3</small></span>';
    return;
  }
  const dayObj = feedData.days[targetDate];
  dateEl.textContent = formatDateLabel(targetDate);
  pairEl.textContent = sel.grade ? `${sel.k43} + ${sel.grade}` : sel.k43;
  const lines = [];
  const known = s => s === 'fresh' || s === 'cached';
  const kEntry = dayObj?.k43?.[sel.k43];
  const gEntry = sel.grade ? dayObj?.grade10?.[sel.grade] : null;
  if (kEntry && known(kEntry.state) && Array.isArray(kEntry.lessons)) {
    for (const l of kEntry.lessons) lines.push({ cls: sel.k43, grade: false, shift: SHIFTS.indexOf(l.shift), from: l.from || 100, title: l.title, meta: periodText(l) });
  }
  if (sel.grade && gEntry && known(gEntry.state) && Array.isArray(gEntry.lessons)) {
    for (const l of gEntry.lessons) lines.push({ cls: sel.grade, grade: true, shift: SHIFTS.indexOf(l.shift), from: l.from || 100, title: l.title, meta: periodText(l) });
  }
  lines.sort((a,b) => (a.shift < 0 ? 3 : a.shift) - (b.shift < 0 ? 3 : b.shift) || a.grade - b.grade || a.from - b.from);

  const ks = known(kEntry?.state), gs = sel.grade ? known(gEntry?.state) : true;
  const isSaved = kEntry?.state === 'cached' || (sel.grade && gEntry?.state === 'cached');
  if (!ks && !gs) subEl.textContent = `Chưa có lịch của cả hai lớp · ${dayLabel}`;
  else if (!ks) subEl.textContent = `${sel.k43} chưa có lịch ${dayLabel.toLowerCase()}`;
  else if (sel.grade && !gs) subEl.textContent = `${sel.grade} chưa có lịch ${dayLabel.toLowerCase()}`;
  else subEl.textContent = isSaved ? `Đang xem bản lưu · ${dayLabel}` : sel.grade ? `Theo giờ Việt Nam · ${dayLabel}` : `Chỉ xem Khóa 43 · ${dayLabel}`;

  rowsEl.textContent = '';
  if (!lines.length) {
    const empty = document.createElement('span');
    empty.className = 'mock-empty';
    empty.textContent = (!ks && !gs) ? 'Chưa có dữ liệu cho ngày này.' : `Không có tiết học trong lịch ${dayLabel.toLowerCase()}.`;
    rowsEl.append(empty);
    return;
  }
  const shown = lines.slice(0, 3);
  for (const item of shown) {
    const row = document.createElement('span');
    row.className = `mock-row ${item.grade ? 'g-row' : 'k-row'}`;
    const b = document.createElement('b'); b.textContent = item.cls;
    const sp = document.createElement('span'); sp.textContent = item.title;
    const sm = document.createElement('small'); sm.textContent = item.meta;
    row.append(b, sp, sm);
    rowsEl.append(row);
  }
}

function render() {
  const sel = currentPair();
  const pair = sel ? sel.code : '';
  const dayParam = dayMode === 'tomorrow' ? '&day=tomorrow' : '';
  const iosDayParam = `&day=${dayMode === 'tomorrow' ? 'tomorrow' : 'today'}`;
  code.value = pair;
  $('copy-pair').disabled = !pair;
  for (const id of ['send-android','send-ios']) $(id).hidden = !pair;
  $('send-android').href = `lichhoc-widget://setup?pair=${encodeURIComponent(pair)}${dayParam}`;
  $('send-ios').href = `scriptable:///run?scriptName=${encodeURIComponent('Lịch học hôm nay')}&pair=${encodeURIComponent(pair)}${iosDayParam}`;
  $('pair-status').textContent = pair
    ? `Đã có mã ${pair}${dayMode === 'tomorrow' ? ' · Xem Ngày mai' : ''}. Sao chép hoặc bấm nút mở nhanh bên dưới sau khi cài ứng dụng.`
    : 'Mã chỉ chứa tên lớp đã chọn. Không cần đăng nhập.';
  renderPreview(sel);
}

async function copy(text, input) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* iOS/private mode fallback */ }
  let target = input;
  if (!target) {
    target = document.createElement('textarea'); target.value = text; target.setAttribute('readonly','');
    target.style.cssText = 'position:fixed;top:0;left:0;opacity:0;'; document.body.append(target);
  }
  try { target.focus(); target.select(); target.setSelectionRange(0, target.value.length); return document.execCommand('copy'); }
  catch { return false; }
  finally { if (!input) target.remove(); }
}

k43.addEventListener('change', render);
grade.addEventListener('change', render);
$('copy-pair').addEventListener('click', async () => {
  if (code.value) $('pair-status').textContent = await copy(code.value, code)
    ? `Đã sao chép ${code.value}.` : 'Nhấn giữ ô mã thiết lập và chọn Sao chép.';
});
$('copy-script').addEventListener('click', async () => {
  const button = $('copy-script'); button.disabled = true;
  try {
    const response = await fetch('./lich-hoc-hom-nay.js');
    if (!response.ok) throw Error('missing script');
    const source = await response.text();
    button.textContent = await copy(source) ? 'Đã sao chép' : 'Mở tệp mã và chọn Sao chép';
  } catch { button.textContent = 'Mở tệp mã để sao chép'; }
  finally { button.disabled = false; setTimeout(() => { button.textContent = 'Sao chép script'; }, 3300); }
});

render();
fetch(`../data/widget-v1.json?v=${Math.floor(Date.now() / 300000)}`)
  .then(r => r.ok ? r.json() : null)
  .then(data => { if (data?.days) { feedData = data; renderPreview(currentPair()); } })
  .catch(() => {});
