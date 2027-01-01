import { CLASS_IDS, DAY_NAMES, DAY_SHORT, SHIFTS, PORTAL, todayVN, clockVN, daysBetween, dayIndex, addDays, monday, weekDates, shortDate, fullDate, periodLabel, validDate, parseWidgetHash } from './calendar.mjs';
import { readPublication, publishedState } from './published.mjs';
import { grade10Code, grade10Codes, grade10Day, readGrade10 } from './grade10.mjs';

const $ = id => document.getElementById(id);
const dayContent = $('day-content');
const weekList = $('week-list');
const refresh = $('refresh');
const pagesMode = document.querySelector('meta[name=lich-hoc-mode]')?.content === 'pages';
const appURL = new URL('.',import.meta.url);
const fromAppRoot = path => new URL(path,appURL);
let publication;
let publicationRequest;
let lastPublishedFetch = 0;
const pickKey = 'nonglam-k43:lop';
const savedKey = 'nonglam-k43:weeks-v1';
const gradePickKey = 'nonglam-k43:lop-khoi-10';
const gradeCacheKey = 'nonglam-k43:grade10-v1';
const themeKey = 'nonglam-k43:theme';
const classIds = new Set(CLASS_IDS);
const weeks = new Map();
const syncStates = new Map();
const fetching = new Map();
let bootstrapFinished = false;
let pin = get(pickKey);
if (!classIds.has(pin)) pin = null;
let classId = pin || '43H';
let chosenK43 = !!pin;
let gradePin = get(gradePickKey);
if (!grade10Code(gradePin)) gradePin = null;
let gradeId = gradePin;
let today = todayVN();
let tomorrow = addDays(today, 1);
let active = today;
// A widget tap can open the timetable in a different browser profile. Use its
// pair for this view only; only a manual class pick changes remembered classes.
function applyWidgetLink() {
  const link = parseWidgetHash(location.hash, todayVN());
  if (!link) return false;
  const classes = link.classes || [];
  const k43 = classes.find(c => classIds.has(c));
  const g10 = classes.find(c => grade10Code(c));
  if (link.classes) {
    if (k43) { classId = k43; chosenK43 = true; }
    if (g10) gradeId = g10;
    else if (classes.length) gradeId = null;
  }
  // Every widget link explicitly targets Today or Tomorrow, including hash changes
  // from an already-open tab (never leave a previous Tomorrow/date selection stuck).
  const vnToday = todayVN();
  active = link.day === 'tomorrow' ? addDays(vnToday, 1) : vnToday;
  return true;
}
applyWidgetLink();
let grade;
let gradeSavedAt;
let gradeFailed = false;
let gradeRequest;
let gradeFetchedAt = 0;
try {
  const saved = get(gradeCacheKey);
  if (saved) { grade = readGrade10(JSON.parse(saved)); gradeSavedAt = grade.attemptedAt; }
} catch { /* stale or unavailable storage */ }
const combined = () => chosenK43 && !!gradeId;

// Theme (Sáng / Tối)
function applyTheme(theme) {
  const isDark = theme === 'dark';
  document.documentElement.classList.toggle('dark', isDark);
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.setAttribute('content', isDark ? '#0d1411' : '#f5f6f0');
  const use = $('theme-icon-use');
  if (use) use.setAttribute('href', isDark ? '#i-sun' : '#i-moon');
  const btn = $('theme-toggle');
  if (btn) btn.setAttribute('title', isDark ? 'Chuyển sang giao diện Sáng' : 'Chuyển sang giao diện Tối');
}
function initTheme() {
  const saved = get(themeKey);
  const theme = saved === 'dark' || saved === 'light' ? saved : (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  applyTheme(theme);
}
function toggleTheme() {
  const next = document.documentElement.classList.contains('dark') ? 'light' : 'dark';
  put(themeKey, next);
  applyTheme(next);
  showToast(next === 'dark' ? 'Đã bật giao diện Tối' : 'Đã bật giao diện Sáng');
}
initTheme();
$('theme-toggle')?.addEventListener('click', toggleTheme);
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', e => {
  if (!get(themeKey)) applyTheme(e.matches ? 'dark' : 'light');
});
let toastTimer;
let installPrompt;
let lastInteractionSync = 0;
const MAX_NAV_DAYS = 364;

function get(key) { try { return localStorage.getItem(key); } catch { return null; } }
function put(key, value) { try { localStorage.setItem(key, value); return true; } catch { return false; } }
function esc(value = '') {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[ch]);
}
const icon = (name, cls = '') => `<svg class="icon ${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const noEvents = [];
function remember(week) {
  if (!week || !validDate(week.start) || !validDate(week.end) || !week.classes || !Array.isArray(week.published) || !Number.isFinite(Date.parse(week.updatedAt))) return false;
  const known = weeks.get(week.start);
  if (known && known.updatedAt >= week.updatedAt) return false;
  weeks.set(week.start, week);
  return true;
}
try {
  const past = JSON.parse(get(savedKey) || '[]');
  if (Array.isArray(past)) past.forEach(remember);
} catch { /* storage may be unavailable */ }
function saveWeeks() {
  const list = [...weeks.values()].sort((a,b) => Math.abs(daysBetween(today,a.start)) - Math.abs(daysBetween(today,b.start))).slice(0,26);
  put(savedKey, JSON.stringify(list));
}
function rememberGrade(next, save = true) {
  if (!next || (grade && (grade.attemptedAt || '') > (next.attemptedAt || ''))) return;
  grade = next;
  if (save && gradeSavedAt !== next.attemptedAt && put(gradeCacheKey,JSON.stringify(next))) gradeSavedAt = next.attemptedAt;
}
const entriesFor = (week, date = null) => {
  const list = Array.isArray(week?.classes[classId]) ? week.classes[classId] : noEvents;
  return date ? list.filter(item => item.date === date) : list;
};
const isOffline = () => navigator.onLine === false;
const getWeek = () => weeks.get(monday(active));
const needsDailyCheck = week => !!week && week.end >= today && todayVN(new Date(week.updatedAt)) < today;
const syncStamp = iso => iso ? `${clockVN(iso)} · ${shortDate(todayVN(new Date(iso)))}` : '';
function gradeFor(date) {
  const result = grade10Day(grade,gradeId,date,today,{ offline:isOffline() || gradeFailed });
  if (result.state === 'pending' && bootstrapFinished && !gradeRequest && fetching.size === 0) result.state = 'unavailable';
  return result;
}
const k43Picker = { root:$('k43-picker'), toggle:$('class-toggle'), menu:$('class-menu'), options:$('class-options'),
  codes:() => CLASS_IDS, picked:() => chosenK43 ? classId : null };
const gradePicker = { root:$('grade10-picker'), toggle:$('grade10-toggle'), menu:$('grade10-menu'), options:$('grade10-options'),
  codes:() => grade10Codes(grade,today), picked:() => gradeId };

function render() {
  $('today-title').dateTime = today;
  $('today-title').textContent = fullDate(today);
  $('class-value').textContent = chosenK43 ? classId : 'Chọn lớp';
  k43Picker.toggle.setAttribute('aria-label', chosenK43 ? `Đổi lớp Khóa 43, hiện tại là ${classId}` : 'Chọn lớp Khóa 43');
  $('class-hint').textContent = pin === classId ? 'Đã lưu' : 'Nông Lâm';
  $('grade10-value').textContent = gradeId || 'Chọn lớp';
  gradePicker.toggle.setAttribute('aria-label', gradeId ? `Đổi lớp Khối 10, hiện tại là ${gradeId}` : 'Chọn lớp Khối 10');
  $('grade10-hint').textContent = gradePin && gradePin === gradeId ? 'Đã lưu' : 'VietSchool';
  $('grade10-clear').hidden = !gradeId;
  const hint = $('combined-hint');
  hint.hidden = combined();
  hint.querySelector('span').textContent = gradeId && !chosenK43 ? `Đã chọn ${gradeId}. Chọn thêm lớp Khóa 43 để xem lịch chung.`
    : chosenK43 ? 'Chọn thêm lớp Khối 10 để xem lịch chung.' : 'Chọn một lớp Khóa 43 và một lớp Khối 10 để xem lịch chung.';
  for (const picker of [k43Picker,gradePicker]) if (!picker.menu.hidden) renderClasses(picker);
  const week = getWeek();
  renderSync(week);
  renderWeek(week);
  renderDay(week);
}
function renderClasses(picker) {
  const focused = document.activeElement?.dataset.classId;
  const codes = picker.codes();
  const picked = picker.picked();
  if (picker === gradePicker) {
    $('grade10-list-note').textContent = codes.length ? 'Chỉ lấy các lớp 10A10–10A14 từ VietSchool.' : gradeFor(today).state === 'pending'
      ? 'Đang tải danh sách lớp VietSchool…' : 'Chưa có danh sách lớp 10A10–10A14. Hãy thử làm mới.';
  }
  const html = codes.map(code => `<button type="button" class="class-option${code === picked ? ' is-picked' : ''}" data-class-id="${esc(code)}" aria-pressed="${code === picked}">${esc(code)}</button>`).join('');
  // Do not reset focus or the scroll position during a background refresh with the same roster.
  if (picker.html !== html) { picker.options.innerHTML = html; picker.html = html; }
  if (focused) [...picker.options.children].find(button => button.dataset.classId === focused)?.focus({ preventScroll:true });
}
function renderSync(week) {
  const key = monday(active);
  const busy = fetching.has(key) || (combined() && !!gradeRequest);
  const comeBack = syncStates.get(key)?.state;
  const checked = syncStamp(week?.updatedAt);
  const old = needsDailyCheck(week);
  const dot = $('sync-status');
  let title, sub, kind;
  if (isOffline()) {
    kind = 'cached'; title = 'Đang ngoại tuyến'; sub = checked ? `Bản lưu ${checked}` : 'Chưa có bản lưu';
  } else if (busy || (!bootstrapFinished && !week)) {
    kind = week && !old && comeBack === 'fresh' ? 'fresh' : 'loading'; title = week ? 'Đang kiểm tra lịch' : 'Đang tải lịch học'; sub = checked ? `Lần cuối ${checked}` : 'Dữ liệu từ cổng trường';
  } else if (week) {
    // Only report "Đã đồng bộ" when this week actually verified fresh. navigator.onLine
    // can stay true without internet (Wi-Fi without WAN); failed syncs must show Bản lưu.
    if (comeBack === 'fresh' && !old) { kind = 'fresh'; title = 'Đã đồng bộ'; sub = checked ? `Lần cuối ${checked}` : 'Dữ liệu từ cổng trường'; }
    else { kind = 'cached'; title = 'Đang xem bản lưu'; sub = checked ? (comeBack === 'unavailable' ? `Chưa tải được mới · ${checked}` : `Lần cuối ${checked}`) : 'Đồng bộ chưa hoàn tất'; }
  } else if (comeBack === 'not-published') {
    kind = 'cached'; title = 'Chưa có lịch tuần'; sub = 'Cổng trường chưa trả lịch';
  } else {
    kind = 'error'; title = 'Chưa đồng bộ'; sub = 'Không lấy được lịch từ cổng trường';
  }
  if (combined() && !isOffline()) {
    const other = gradeFor(active).state;
    if (busy) { kind = 'loading'; title = 'Đang kiểm tra lịch'; sub = 'Khóa 43 và Khối 10'; }
    else if (kind === 'fresh' && other === 'fresh') { title = 'Đã kiểm tra hai nguồn'; sub = 'Xem tình trạng trong lịch ngày'; }
    else { kind = 'cached'; title = 'Lịch từ hai nguồn'; sub = 'Xem tình trạng từng lớp bên dưới'; }
  }
  dot.dataset.state = kind;
  $('sync-title').textContent = title;
  $('sync-sub').textContent = sub;
  refresh.title = `${title} · ${sub}. ${pagesMode ? 'Kiểm tra bản đã công bố' : 'Cập nhật lịch ngay'}`;
  refresh.setAttribute('aria-busy', `${busy}`);
  refresh.disabled = busy;
}
function renderWeek(week) {
  const first = monday(active);
  const last = addDays(first, 6);
  const stamps = `${shortDate(first)} – ${shortDate(last)}`;
  $('week-range').textContent = week?.number ? `Tuần ${week.number}${combined() ? ' K43' : ''} · ${stamps}` : stamps;
  $('week-range').title = week ? `Học kỳ ${week.semester} · Năm học ${week.year}–${week.year + 1}` : '';
  $('prev-week').disabled = daysBetween(addDays(first,-7),today) > MAX_NAV_DAYS;
  $('next-week').disabled = daysBetween(today,addDays(first,7)) > MAX_NAV_DAYS;
  const focusDate = document.activeElement?.dataset.date;
  weekList.innerHTML = weekDates(active).map((date, i) => {
    const k43 = entriesFor(week,date).filter(item => item.kind !== 'off').length;
    const gradeCount = combined() ? (gradeFor(date).lessons || noEvents).filter(item => item.kind !== 'off').length : 0;
    const count = k43 + gradeCount;
    const now = date === today;
    const selected = date === active;
    const flag = now ? `<span class="day-meta is-current">Hôm nay</span>` : `<span class="day-meta${count ? ' has-lessons' : ''}">${count ? `${count} mục` : '—'}</span>`;
    const description = `${fullDate(date)}${now ? ', hôm nay' : ''}${count ? `, ${count} mục trong lịch` : ''}`;
    return `<button type="button" class="day-button${now ? ' is-today' : ''}${selected ? ' is-selected' : ''}${count ? ' has-lessons' : ''}" data-date="${date}" aria-pressed="${selected}"${now ? ' aria-current="date"' : ''} aria-label="${esc(description)}"><span class="day-short">${DAY_SHORT[i]}</span><span class="day-name">${DAY_NAMES[i]}</span><span class="day-date">${shortDate(date)}</span>${flag}<span class="mobile-dots" aria-hidden="true"><i class="k43-dot"${!k43 ? ' hidden' : ''}></i><i class="grade-dot"${!gradeCount ? ' hidden' : ''}></i></span></button>`;
  }).join('');
  if (focusDate && weekList.querySelector(`[data-date="${CSS.escape(focusDate)}"]`)) weekList.querySelector(`[data-date="${CSS.escape(focusDate)}"]`).focus({ preventScroll: true });
}
const illustration = (mode = 'empty') => `<div class="empty-art" aria-hidden="true"><svg viewBox="0 0 102 88" xmlns="http://www.w3.org/2000/svg">
  <path fill="#e9f0e1" d="M10 47c0-18 16-31 38-32 22-1 45 8 45 29 0 21-18 33-45 33-23 0-38-13-38-30Z"/>
  <path d="M18 25v10m-5-5h10M78 15v10m-5-5h10" fill="none" stroke="#a8bca0" stroke-width="1.6" stroke-linecap="round"/>
  <circle cx="89" cy="48" r="2.9" fill="#becdb3"/><circle cx="14" cy="57" r="2" fill="#afc2a7"/>
  <g transform="rotate(-8 46 44)"><rect x="27" y="27" width="43" height="39" rx="7" fill="#e0ead8" transform="translate(1 3)"/><rect x="27" y="27" width="43" height="39" rx="7" fill="#fbfdf8" stroke="#557f55" stroke-width="1.8"/><path d="M27 39h43M37 24v7m22-7v7" fill="none" stroke="#557f55" stroke-width="1.8" stroke-linecap="round"/><path d="M37 47h4m6 0h4m6 0h4m-24 8h4m6 0h4" fill="none" stroke="#a5bf9b" stroke-width="2.2" stroke-linecap="round"/></g>
  <circle cx="71" cy="59" r="12" fill="#d8e9c5" stroke="#eff4e9" stroke-width="2.2"/>
  ${mode === 'error' ? '<path d="M71 54v5m0 5h.01" fill="none" stroke="#51764b" stroke-width="1.7" stroke-linecap="round"/>' : '<path d="M67 59l3 3 5-6" fill="none" stroke="#51764b" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>'}
</svg></div>`;
function upcoming() {
  for (let offset = 1; offset <= 21; offset++) {
    const date = addDays(active,offset);
    const week = weeks.get(monday(date));
    const extra = combined() ? gradeFor(date).lessons : null;
    if (!week && !extra) return null;
    const onDate = [...entriesFor(week,date),...(extra || noEvents)].filter(item => item.kind !== 'off');
    if (onDate.length) return { ...(onDate.find(item => item.kind !== 'activity') || onDate[0]), date };
  }
  return null;
}
function nextLessonLink(item) {
  if (!item) return '';
  return `<button type="button" class="upcoming" data-action="upcoming" data-target-date="${esc(item.date)}"><span class="square-icon">${icon('book')}</span><span><small>${combined() ? 'Lịch sắp tới đã có' : 'Ngày học kế tiếp'} · ${DAY_NAMES[dayIndex(item.date)]}, ${shortDate(item.date)}</small><strong>${esc(item.title)}</strong></span>${icon('arrow-right')}</button>`;
}
const allShifts = { ...SHIFTS, other:{ name:'Trong ngày', time:'', icon:'calendar' } };
function renderLessons(k43, grade10, isToday) {
  const withBoth = grade10 !== null;
  const groups = Object.entries(allShifts).map(([key, shift]) => {
    const lessons = k43.filter(item => (item.shift || 'other') === key);
    const others = withBoth ? grade10.filter(item => item.shift === key) : noEvents;
    if (!lessons.length && !others.length) return '';
    return `<section class="shift"><div class="shift-head ${key}">${icon(shift.icon)}<h3>${shift.name}</h3>${!withBoth && shift.time ? `<small title="Khung giờ chung của Khóa 43">${shift.time}</small>` : ''}</div><div class="lesson-list">${lessons.map(lesson => lessonCard(lesson,isToday,'k43',withBoth)).join('')}${others.map(lesson => lessonCard(lesson,isToday,'grade10',true)).join('')}</div></section>`;
  }).join('');
  return groups ? `<div class="lesson-groups">${groups}</div>` : '';
}
function sourceTile(source, code, state, message, line) {
  return `<div class="source-tile" data-source="${source}" data-status="${state}"><div class="source-title"><span class="source-badge">${source === 'k43' ? 'Khóa 43' : 'Khối 10'}</span><strong>${esc(code)}</strong></div><p>${esc(message)}</p>${line ? `<small>${esc(line)}</small>` : ''}</div>`;
}
function renderCombined(week, busy, dateIsToday) {
  const state = syncStates.get(monday(active))?.state;
  const k43 = entriesFor(week,active);
  const g10 = gradeFor(active);
  const extra = g10.lessons || noEvents;
  const cached = !!week && (isOffline() || needsDailyCheck(week) || state === 'cached' || state === 'unavailable');
  const published = week?.published.includes(classId);
  const k43State = week ? (cached ? 'cached' : published ? 'fresh' : 'not-published') : busy ? 'pending' : (state || 'unavailable');
  const k43Info = !week ? (busy ? 'Đang tải lịch' : state === 'not-published' ? 'Chưa có lịch cho tuần này' : 'Chưa lấy được lịch tuần này')
    : !published ? 'Chưa có lịch lớp trong tuần này' : k43.length ? (cached ? 'Đang xem bản lưu' : 'Đã kiểm tra lịch') : 'Không có tiết trong lịch ngày này';
  const gradeInfo = g10.lessons ? (extra.length ? (g10.state === 'cached' ? 'Đang xem bản lưu' : 'Đã kiểm tra lịch') : 'Không có tiết trong lịch ngày này')
    : g10.state === 'pending' ? 'Đang tải từ VietSchool' : g10.reason === 'date' ? 'Chưa xác nhận được lịch cho ngày này'
    : g10.reason === 'class' && g10.state === 'not-published' ? 'Lớp không có trong TKB này' : 'Chưa lấy được lịch lớp';
  const k43Line = week ? `${cached ? 'Bản lưu' : 'Lần kiểm tra'}: ${syncStamp(week.updatedAt)}` : '';
  const gradeLine = g10.edition ? `${g10.edition.label} · Từ ${shortDate(g10.edition.from)}/${g10.edition.from.slice(0,4)}${g10.updatedAt ? ` · ${g10.state === 'cached' ? 'Bản lưu' : 'Kiểm tra'} ${syncStamp(g10.updatedAt)}` : ''}` : '';
  const summary = `<div class="source-tiles" aria-label="Tình trạng lịch từng lớp">${sourceTile('k43',classId,k43State,k43Info,k43Line)}${sourceTile('grade10',gradeId,g10.state,gradeInfo,gradeLine)}</div>`;
  const lessons = renderLessons(k43,extra,dateIsToday);
  const bothLoaded = published && g10.lessons !== null;
  const empty = !lessons ? `<div class="empty-state combined-empty">${illustration(bothLoaded ? 'empty' : 'error')}<h3>${bothLoaded ? 'Không có tiết học trong lịch ngày này' : 'Chưa có tiết học để hiển thị'}</h3><p>${bothLoaded ? 'Lịch của cả hai lớp không ghi tiết học vào ngày đã chọn.' : 'Xem tình trạng từng lớp ở trên hoặc chọn một ngày khác.'}</p></div>${nextLessonLink(upcoming())}` : '';
  const notice = `<p class="grade-date-note">${icon('info')}<span>Khối 10 dùng lịch tuần từ ngày áp dụng trên VietSchool. VietSchool chỉ ghi buổi và tiết, không ghi giờ. Các ngày sắp tới có thể thay đổi.</span></p>`;
  dayContent.setAttribute('aria-busy',`${busy && !week && g10.lessons === null}`);
  dayContent.innerHTML = `${summary}${lessons || empty}${notice}`;
}
function renderDay(week) {
  const isToday = active === today;
  const isTomorrow = active === tomorrow;
  const key = monday(active);
  const hasResult = syncStates.has(key);
  const busy = fetching.has(key) || (!bootstrapFinished && !week && !hasResult);
  $('daily-panel').dataset.today = isToday;
  $('day-heading').textContent = isToday ? 'Lịch hôm nay' : isTomorrow ? 'Lịch ngày mai' : `Lịch ${DAY_NAMES[dayIndex(active)].toLowerCase()}`;
  $('day-caption').textContent = `${DAY_NAMES[dayIndex(active)]}, ${shortDate(active)} · ${combined() ? `${classId} + ${gradeId}` : `${chosenK43 ? 'Lớp' : 'Đang xem lớp'} ${classId}`}`;
  const toggleHtml = `<div class="day-toggle" role="group" aria-label="Chọn ngày xem nhanh">
    <button type="button" class="day-toggle-btn${isToday ? ' is-active' : ''}" data-action="view-today" aria-pressed="${isToday}">Hôm nay</button>
    <button type="button" class="day-toggle-btn${isTomorrow ? ' is-active' : ''}" data-action="view-tomorrow" aria-pressed="${isTomorrow}">Ngày mai</button>
  </div>`;
  const badgeHtml = isToday ? '<span class="today-badge"><i></i> HÔM NAY</span>'
    : isTomorrow ? '<span class="tomorrow-badge"><i></i> NGÀY MAI</span>'
    : `<button type="button" class="button back-today" data-action="today">Về hôm nay</button>`;
  $('day-actions').innerHTML = `${toggleHtml}${badgeHtml}`;
  if (combined()) { renderCombined(week,busy,isToday); return; }
  if (!week && busy && !isOffline()) {
    dayContent.setAttribute('aria-busy','true');
    dayContent.innerHTML = '';
    return;
  }
  dayContent.setAttribute('aria-busy','false');
  if (!week) {
    const notPublished = syncStates.get(key)?.state === 'not-published';
    const heading = isOffline() ? 'Chưa có lịch ngoại tuyến' : notPublished ? 'Chưa thấy lịch tuần này' : 'Chưa tải được thời khóa biểu';
    const copy = isOffline() ? 'Kết nối mạng để tải lịch của tuần này.' : notPublished ? (pagesMode ? 'Trang chưa có bản lịch cho tuần này. Bạn có thể xem lịch gốc trên cổng trường.' : 'Cổng trường chưa trả về lịch cho khoảng ngày đã chọn.') : 'Chưa nhận được lịch mới từ cổng trường. Bạn có thể thử lại hoặc xem nguồn gốc bên dưới.';
    const action = notPublished || isOffline() ? `<a href="${PORTAL}" class="button empty-action" target="_blank" rel="noopener noreferrer">Mở cổng trường ${icon('external')}</a>` : `<button type="button" class="button empty-action" data-action="retry">${icon('refresh')} Thử lại</button>`;
    dayContent.innerHTML = `<div class="empty-state">${illustration('error')}<h3>${heading}</h3><p>${copy}</p>${action}</div>`;
    return;
  }
  const days = entriesFor(week, active);
  const cached = isOffline() || needsDailyCheck(week) || syncStates.get(key)?.state === 'cached' || syncStates.get(key)?.state === 'unavailable';
  const notice = cached ? `<div class="notice">${icon(isOffline() ? 'wifi-off' : 'info')}<span>${isOffline() ? 'Ngoại tuyến. ' : 'Chưa xác nhận được lịch mới. '}Đang xem bản lưu (${syncStamp(week.updatedAt)}).</span></div>` : '';
  const checked = isToday && !cached ? `<div class="mobile-sync">${icon('refresh')}<span>${busy ? 'Đang kiểm tra lịch' : 'Lần kiểm tra cuối'} · ${syncStamp(week.updatedAt)}</span></div>` : '';
  if (!days.length) {
    const noPublishedClass = !week.published.includes(classId);
    const next = upcoming();
    const heading = isToday ? (noPublishedClass ? 'Hôm nay chưa có lịch học' : 'Hôm nay không có tiết học') : (noPublishedClass ? 'Chưa có lịch cho ngày này' : 'Không có tiết học trong ngày');
    const details = noPublishedClass ? `Cổng trường chưa có lịch cho lớp <strong>${esc(classId)}</strong> trong tuần này.` : `Không có tiết nào của lớp <strong>${esc(classId)}</strong> trong lịch cổng trường.`;
    dayContent.innerHTML = `${notice}<div class="empty-state">${illustration()}<h3>${heading}</h3><p>${details}</p></div>${nextLessonLink(next)}${checked}`;
    return;
  }
  dayContent.innerHTML = `${notice}${renderLessons(days,null,isToday)}${checked}`;
}
function lessonCard(lesson, isToday, source, showSource) {
  const { title, room, teachers, kind, periodStart, periodEnd, startTime, endTime } = lesson;
  const label = showSource ? `<span class="source-badge">${source === 'k43' ? 'K43' : 'Khối 10'} · ${esc(source === 'k43' ? classId : gradeId)}</span>` : '';
  const tags = [label,kind === 'exam' && '<span class="exam-tag">Thi</span>', kind === 'off' && '<span>Nghỉ</span>', periodStart && `<span>${esc(periodLabel(periodStart,periodEnd))}</span>`, startTime && `<span>${esc(endTime ? `${startTime} – ${endTime}` : startTime)}</span>`].filter(Boolean).join('');
  const details = [room && `<span>${icon('pin')}${esc(room)}</span>`, teachers && `<span>${icon('user')}${esc(teachers)}</span>`].filter(Boolean).join('');
  const glyph = kind === 'exam' ? 'hat' : kind === 'activity' ? 'people' : kind === 'off' ? 'info' : 'book';
  return `<article class="lesson-card" data-source="${source}" data-kind="${esc(kind)}" data-today="${isToday}"><span class="square-icon lesson-icon">${icon(glyph)}</span><div class="lesson-text"><strong>${esc(title)}</strong>${details ? `<div class="lesson-details">${details}</div>` : ''}</div>${tags ? `<div class="lesson-tags">${tags}</div>` : ''}</article>`;
}

async function getPublication(force, signal) {
  if (publicationRequest) return publicationRequest;
  if (!force && publication && Date.now() - lastPublishedFetch < 45_000) return publication;
  publicationRequest = (async () => {
    const url = fromAppRoot('data/published-schedules.json');
    url.searchParams.set('v',String(Math.floor(Date.now() / 60_000)));
    const response = await fetch(url, { signal, cache: 'no-store' });
    if (!response.ok) throw new Error('Chưa lấy được lịch công khai');
    const next = readPublication(await response.json());
    if (next.weeks.map(remember).some(Boolean)) saveWeeks();
    gradeFailed = !next.grade10;
    rememberGrade(next.grade10);
    lastPublishedFetch = Date.now();
    publication = next;
    return next;
  })();
  try { return await publicationRequest; }
  finally { publicationRequest = null; }
}

async function loadNodeGrade(force) {
  if (pagesMode || isOffline() || gradeRequest || (!force && Date.now() - gradeFetchedAt < 45_000)) return;
  gradeFetchedAt = Date.now();
  gradeRequest = (async () => {
    try {
      const reply = await fetch(fromAppRoot(`api/grade10${force ? '?refresh=1' : ''}`),{
        cache:'no-store', signal:AbortSignal.timeout(28_000)
      });
      if (!reply.ok) throw new Error('Chưa lấy được lịch Khối 10');
      rememberGrade(readGrade10(await reply.json()));
      gradeFailed = false;
    } catch { gradeFailed = true; }
    finally { gradeRequest = null; render(); }
  })();
}

async function loadWeek(date, { force = false, quiet = false, announce = false } = {}) {
  const key = monday(date);
  const prev = syncStates.get(key);
  if (!quiet) void loadNodeGrade(force);
  if (fetching.has(key) || isOffline()) { if (!quiet) render(); return; }
  if (!force && prev && prev.date === today && Date.now() - prev.time < (prev.state === 'fresh' ? 45_000 : 20_000)) { if (!quiet) render(); return; }
  const requestDate = today;
  const task = (async () => {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 31_000);
      let reply;
      try {
        if (pagesMode) {
          const manifest = await getPublication(force,controller.signal);
          const week = weeks.get(key);
          reply = { week, state: publishedState(manifest,week,key,today) };
        } else {
          const url = fromAppRoot(`api/schedule?date=${encodeURIComponent(date)}${force ? '&refresh=1' : ''}`);
          const response = await fetch(url,{ signal: controller.signal, cache: 'no-store' });
          if (!response.ok) throw new Error('Lỗi kết nối');
          reply = await response.json();
        }
      } finally { clearTimeout(timeout); }
      if (reply.week && reply.week.start === key && remember(reply.week)) saveWeeks();
      syncStates.set(key,{ state: reply.state, time: Date.now(), date: requestDate });
      if (announce && key === monday(active)) {
        if (combined()) showToast(pagesMode ? 'Đã tải bản công bố · Xem tình trạng từng lớp' : 'Xem tình trạng cập nhật của từng lớp');
        else showToast(reply.state === 'fresh' ? (pagesMode ? 'Đã xem bản lịch mới nhất được công bố' : 'Đã kiểm tra lịch từ cổng trường') : reply.week ? 'Đang hiển thị lịch đã lưu' : 'Chưa lấy được lịch từ cổng trường', reply.state !== 'fresh');
      }
    } catch {
      if (pagesMode) gradeFailed = true;
      syncStates.set(key,{ state: weeks.has(key) ? 'cached' : 'unavailable', time: Date.now(), date: requestDate });
      if (announce && key === monday(active)) showToast('Chưa kết nối được với cổng trường', true);
    } finally {
      fetching.delete(key);
      if (!quiet || monday(active) === key || addDays(monday(active), 7) === key) render();
      if (!pagesMode && !quiet && key === monday(active) && key === monday(today) && !upcoming() && weeks.has(key) && !weeks.has(addDays(key, 7))) {
        void loadWeek(addDays(key, 7), { quiet:true });
      }
    }
  })();
  fetching.set(key,task);
  if (!quiet) render();
  return task;
}
function selectDate(date, focus = false) {
  if (!validDate(date)) return;
  active = date;
  render();
  if (focus) weekList.querySelector(`[data-date="${date}"]`)?.focus({ preventScroll: true });
  void loadWeek(date);
}
function checkToday() {
  const now = todayVN();
  if (now === today) return false;
  const returnToToday = active === today;
  const returnToTomorrow = active === tomorrow;
  today = now;
  tomorrow = addDays(today, 1);
  if (returnToToday) active = today;
  else if (returnToTomorrow) active = tomorrow;
  render();
  void loadWeek(active, { force: returnToToday || returnToTomorrow });
  return true;
}
function openClasses(picker) {
  picker.menu.hidden = false;
  picker.toggle.setAttribute('aria-expanded','true');
  renderClasses(picker);
  (picker.options.querySelector('.is-picked') || picker.options.firstElementChild)?.focus({ preventScroll:true });
}
function closeClasses(picker, restore = false) {
  picker.menu.hidden = true;
  picker.toggle.setAttribute('aria-expanded','false');
  if (restore) picker.toggle.focus({ preventScroll:true });
}
function clearWidgetLink() {
  if (location.hash.startsWith('#widget=')) { try { history.replaceState(history.state,'',location.pathname+location.search); } catch { /* navigation may be restricted */ } }
}
function showToast(message, note = false) {
  const element = $('toast');
  element.innerHTML = `${icon(note ? 'info' : 'check')}<span>${esc(message)}</span>`;
  element.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { element.hidden = true; }, 3200);
}
for (const picker of [k43Picker,gradePicker]) {
  picker.toggle.addEventListener('click', () => picker.menu.hidden ? openClasses(picker) : closeClasses(picker,true));
  picker.toggle.addEventListener('keydown', event => {
    if (event.key === 'ArrowDown' && picker.menu.hidden) { event.preventDefault(); event.stopPropagation(); openClasses(picker); }
  });
  picker.menu.addEventListener('click', event => {
    const code = event.target.closest('[data-class-id]')?.dataset.classId;
    if (!picker.codes().includes(code)) return;
    clearWidgetLink();
    let saved;
    if (picker === k43Picker) {
      chosenK43 = true;
      classId = code;
      pin = put(pickKey,code) ? code : null;
      saved = !!pin;
    } else {
      gradeId = code;
      gradePin = put(gradePickKey,code) ? code : null;
      saved = !!gradePin;
    }
    closeClasses(picker,true);
    render();
    showToast(saved ? `Đã lưu lớp ${code}` : `Đang xem lớp ${code} · trình duyệt không cho lưu`,!saved);
  });
  picker.root.addEventListener('keydown', event => {
    if (!picker.menu.hidden && event.key === 'Escape') { event.preventDefault(); closeClasses(picker,true); return; }
    const delta = { ArrowLeft:-1, ArrowRight:1, ArrowUp:-3, ArrowDown:3 }[event.key];
    if (!delta) return;
    const options = [...picker.options.children];
    const i = options.indexOf(document.activeElement);
    if (i >= 0) { event.preventDefault(); options[(i + delta + options.length) % options.length]?.focus(); }
  });
  for (const action of ['click','focusin']) document.addEventListener(action, event => {
    if (!picker.menu.hidden && !picker.root.contains(event.target)) closeClasses(picker);
  });
}
$('grade10-clear').addEventListener('click', () => {
  clearWidgetLink();
  gradeId = gradePin = null;
  put(gradePickKey,'');
  closeClasses(gradePicker,true);
  render();
  showToast('Đang xem lịch Khóa 43');
});
$('prev-week').addEventListener('click', () => selectDate(addDays(active,-7)));
$('next-week').addEventListener('click', () => selectDate(addDays(active,7)));
weekList.addEventListener('click', event => {
  const date = event.target.closest('[data-date]')?.dataset.date;
  if (date) {
    selectDate(date);
    if (event.detail > 0 && matchMedia('(max-width: 760px) and (max-height: 720px)').matches) $('daily-panel').scrollIntoView({ block: 'start' });
  }
});
weekList.addEventListener('keydown', event => {
  const date = event.target.closest('[data-date]')?.dataset.date;
  const step = { ArrowLeft:-1, ArrowUp:-1, ArrowRight:1, ArrowDown:1 }[event.key];
  if (!date || !step) return;
  const next = addDays(date,step);
  if (monday(date) !== monday(next)) return;
  event.preventDefault();
  selectDate(next,true);
});
$('daily-panel').addEventListener('click', event => {
  const button = event.target.closest('[data-action]');
  if (!button) return;
  if (button.dataset.action === 'today' || button.dataset.action === 'view-today') { checkToday(); selectDate(today,true); }
  if (button.dataset.action === 'view-tomorrow') { checkToday(); selectDate(addDays(today,1),true); }
  if (button.dataset.action === 'upcoming') selectDate(button.dataset.targetDate,true);
  if (button.dataset.action === 'retry') void loadWeek(active, { force:true, announce:true });
});
// Vuốt ngang trên bảng ngày như widget stack: trái → ngày kế tiếp (ngày mai), phải → ngày trước.
let swipeStart = null;
$('daily-panel').addEventListener('touchstart', event => {
  if (event.touches.length !== 1) { swipeStart = null; return; }
  const t = event.touches[0];
  swipeStart = { x:t.clientX, y:t.clientY };
}, { passive:true });
$('daily-panel').addEventListener('touchend', event => {
  if (!swipeStart) return;
  const t = event.changedTouches[0];
  const dx = t.clientX - swipeStart.x, dy = t.clientY - swipeStart.y;
  swipeStart = null;
  if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 2) return;
  const next = addDays(active, dx < 0 ? 1 : -1);
  if (Math.abs(daysBetween(today,next)) > MAX_NAV_DAYS) return;
  checkToday();
  selectDate(next);
}, { passive:true });
refresh.addEventListener('click', () => {
  checkToday();
  if (isOffline()) showToast('Bạn đang ngoại tuyến',true);
  else void loadWeek(active, { force:true, announce:true });
});
$('nav-calendar').addEventListener('click', () => { checkToday(); selectDate(today); window.scrollTo({top:0,behavior:'auto'}); });

function showModal(dialog) { if (!dialog.open) dialog.showModal(); }
$('help-button').addEventListener('click', () => showModal($('help-dialog')));
function standalone() { return matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; }
function showInstall() {
  $('installed-message').hidden = !standalone();
  $('install-instructions').hidden = standalone();
  $('native-install').hidden = !installPrompt || standalone();
  $('open-install').href = appURL.href;
  $('open-install').hidden = window.self === window.top || standalone() || Boolean(installPrompt);
  showModal($('install-dialog'));
}
$('install-top').addEventListener('click', showInstall);
window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  installPrompt = event;
  if ($('install-dialog').open) showInstall();
});
$('native-install').addEventListener('click', async () => {
  if (!installPrompt) return;
  try {
    const event = installPrompt;
    installPrompt = null;
    await event.prompt();
    const choice = await event.userChoice;
    showInstall();
    if (choice.outcome === 'accepted') { $('install-dialog').close(); showToast('Đã thêm ứng dụng Lịch học'); }
  } catch { showInstall(); }
});
window.addEventListener('appinstalled', () => { installPrompt = null; $('install-dialog').close(); showToast('Đã thêm ứng dụng Lịch học'); });
for (const dialog of document.querySelectorAll('dialog')) {
  dialog.querySelector('[data-close]').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', event => { if (event.target === dialog) {
    const r = dialog.getBoundingClientRect();
    if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) dialog.close();
  } });
}

window.addEventListener('hashchange', () => { if (applyWidgetLink()) { checkToday(); selectDate(active); } });
window.addEventListener('online', () => { checkToday(); void loadWeek(active,{ force:true }); });
window.addEventListener('offline', render);
function becameVisible() {
  if (document.hidden) return;
  if (!checkToday() && Date.now() - lastInteractionSync > 45_000) {
    lastInteractionSync = Date.now();
    void loadWeek(active);
  }
}
document.addEventListener('visibilitychange', becameVisible);
window.addEventListener('focus', becameVisible);
setInterval(checkToday, 15_000);
setInterval(() => { if (!document.hidden) { checkToday(); void loadWeek(active); } }, 60_000);
if (pagesMode) {
  refresh.setAttribute('aria-label','Tải lại bản lịch đã công bố');
  $('sync-help').textContent = 'GitHub kiểm tra cả hai nguồn từ 00:05 (giờ Việt Nam) và thêm nhiều lượt trong ngày, kể cả khi bạn đóng app. Nút làm mới tải bản đã công bố; app báo riêng nếu nguồn nào chưa cập nhật. Lịch chạy có thể trễ.';
}
render();
const loadSeed = path => fetch(fromAppRoot(path)).then(response => response.ok ? response.json() : null);
Promise.allSettled([
  loadSeed('data/initial-schedules.json').then(list => { if (Array.isArray(list)) list.forEach(remember); }),
  loadSeed('data/initial-grade10.json').then(value => { if (value) rememberGrade(readGrade10(value),false); })
]).finally(() => { bootstrapFinished = true; render(); });
void loadWeek(active);
if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register(fromAppRoot('sw.js')).catch(() => {});
