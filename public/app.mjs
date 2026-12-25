import { CLASS_IDS, DAY_NAMES, DAY_SHORT, SHIFTS, PORTAL, todayVN, clockVN, daysBetween, dayIndex, addDays, monday, weekDates, shortDate, fullDate, periodLabel, validDate } from './calendar.mjs';
import { readPublication, publishedState } from './published.mjs';

const $ = id => document.getElementById(id);
const classToggle = $('class-toggle');
const classMenu = $('class-menu');
const classOptions = $('class-options');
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
const classIds = new Set(CLASS_IDS);
const weeks = new Map();
const syncStates = new Map();
const fetching = new Map();
let bootstrapFinished = false;
let pin = get(pickKey);
if (!classIds.has(pin)) pin = null;
let classId = pin || '43H';
let today = todayVN();
let active = today;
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
const entriesFor = (week, date = null) => {
  const list = Array.isArray(week?.classes[classId]) ? week.classes[classId] : noEvents;
  return date ? list.filter(item => item.date === date) : list;
};
const isOffline = () => navigator.onLine === false;
const getWeek = () => weeks.get(monday(active));
const needsDailyCheck = week => !!week && week.end >= today && todayVN(new Date(week.updatedAt)) < today;
const syncStamp = iso => iso ? `${clockVN(iso)} · ${shortDate(todayVN(new Date(iso)))}` : '';

function render() {
  $('today-title').dateTime = today;
  $('today-title').textContent = fullDate(today);
  $('class-value').textContent = classId;
  $('class-toggle').setAttribute('aria-label', `Đổi lớp, hiện tại là ${classId}`);
  $('class-hint').textContent = pin ? 'Đã lưu trên thiết bị này' : 'Tự động lưu trên thiết bị này';
  if (!classMenu.hidden) renderClasses();
  const week = getWeek();
  renderSync(week);
  renderWeek(week);
  renderDay(week);
}
function renderClasses() {
  const focused = document.activeElement?.dataset.classId;
  classOptions.innerHTML = [...classIds].map(code => `<button type="button" class="class-option${code === classId ? ' is-picked' : ''}" data-class-id="${esc(code)}" aria-pressed="${code === classId}">${esc(code)}</button>`).join('');
  if (focused) [...classOptions.children].find(button => button.dataset.classId === focused)?.focus({ preventScroll: true });
}
function renderSync(week) {
  const key = monday(active);
  const busy = fetching.has(key);
  const comeBack = syncStates.get(key)?.state;
  const checked = syncStamp(week?.updatedAt);
  const old = needsDailyCheck(week);
  const dot = $('sync-status');
  let title, sub, kind;
  if (isOffline()) {
    kind = 'cached'; title = 'Đang ngoại tuyến'; sub = checked ? `Bản lưu ${checked}` : 'Chưa có bản lưu';
  } else if (busy || (!bootstrapFinished && !week)) {
    kind = week && !old && comeBack !== 'cached' ? 'fresh' : 'loading'; title = week ? 'Đang kiểm tra lịch' : 'Đang tải lịch học'; sub = checked ? `Lần cuối ${checked}` : 'Dữ liệu từ cổng trường';
  } else if (week && (comeBack === 'cached' || old)) {
    kind = 'cached'; title = 'Đang xem bản lưu'; sub = checked ? `Lần cuối ${checked}` : 'Đồng bộ chưa hoàn tất';
  } else if (week) {
    kind = 'fresh'; title = 'Đã đồng bộ'; sub = checked ? `Lần cuối ${checked}` : 'Dữ liệu từ cổng trường';
  } else if (comeBack === 'not-published') {
    kind = 'cached'; title = 'Chưa có lịch tuần'; sub = 'Cổng trường chưa trả lịch';
  } else {
    kind = 'error'; title = 'Chưa đồng bộ'; sub = 'Không lấy được lịch từ cổng trường';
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
  $('week-range').textContent = week?.number ? `Tuần ${week.number} · ${stamps}` : stamps;
  $('week-range').title = week ? `Học kỳ ${week.semester} · Năm học ${week.year}–${week.year + 1}` : '';
  $('prev-week').disabled = daysBetween(addDays(first,-7),today) > MAX_NAV_DAYS;
  $('next-week').disabled = daysBetween(today,addDays(first,7)) > MAX_NAV_DAYS;
  const focusDate = document.activeElement?.dataset.date;
  weekList.innerHTML = weekDates(active).map((date, i) => {
    const count = entriesFor(week,date).filter(item => item.kind !== 'off').length;
    const now = date === today;
    const selected = date === active;
    const flag = now ? `<span class="day-meta is-current">Hôm nay</span>` : `<span class="day-meta${count ? ' has-lessons' : ''}">${count ? `${count} mục` : '—'}</span>`;
    const description = `${fullDate(date)}${now ? ', hôm nay' : ''}${count ? `, ${count} mục trong lịch` : ''}`;
    return `<button type="button" class="day-button${now ? ' is-today' : ''}${selected ? ' is-selected' : ''}${count ? ' has-lessons' : ''}" data-date="${date}" aria-pressed="${selected}"${now ? ' aria-current="date"' : ''} aria-label="${esc(description)}"><span class="day-short">${DAY_SHORT[i]}</span><span class="day-name">${DAY_NAMES[i]}</span><span class="day-date">${shortDate(date)}</span>${flag}<i class="mobile-dots" aria-hidden="true"></i></button>`;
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
    if (!week) return null;
    const onDate = entriesFor(week,date).filter(item => item.kind !== 'off');
    if (onDate.length) return onDate.find(item => item.kind !== 'activity') || onDate[0];
  }
  return null;
}
function nextLessonLink(item) {
  if (!item) return '';
  return `<button type="button" class="upcoming" data-action="upcoming" data-target-date="${esc(item.date)}"><span class="square-icon">${icon('book')}</span><span><small>Ngày học kế tiếp · ${DAY_NAMES[dayIndex(item.date)]}, ${shortDate(item.date)}</small><strong>${esc(item.title)}</strong></span>${icon('arrow-right')}</button>`;
}
function renderDay(week) {
  const isToday = active === today;
  const key = monday(active);
  const hasResult = syncStates.has(key);
  const busy = fetching.has(key) || (!bootstrapFinished && !week && !hasResult);
  $('daily-panel').dataset.today = isToday;
  $('day-heading').textContent = isToday ? 'Lịch hôm nay' : `Lịch ${DAY_NAMES[dayIndex(active)].toLowerCase()}`;
  $('day-caption').textContent = `${DAY_NAMES[dayIndex(active)]}, ${shortDate(active)} · Lớp ${classId}`;
  $('day-actions').innerHTML = isToday ? '<span class="today-badge"><i></i> HÔM NAY</span>' : `<button type="button" class="button back-today" data-action="today">Về hôm nay</button>`;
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
  const cached = isOffline() || needsDailyCheck(week) || syncStates.get(key)?.state === 'cached';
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
  const groups = Object.entries({ ...SHIFTS, other: { name: 'Trong ngày', time: '', icon: 'calendar' } }).map(([key, shift]) => {
    const lessons = days.filter(item => (item.shift || 'other') === key);
    if (!lessons.length) return '';
    return `<section class="shift"><div class="shift-head ${key}">${icon(shift.icon)}<h3>${shift.name}</h3>${shift.time ? `<small title="Khung giờ chung của buổi học">${shift.time}</small>` : ''}</div><div class="lesson-list">${lessons.map(lesson => lessonCard(lesson,isToday)).join('')}</div></section>`;
  }).join('');
  dayContent.innerHTML = `${notice}<div class="lesson-groups">${groups}</div>${checked}`;
}
function lessonCard(lesson, isToday) {
  const { title, room, teachers, kind, periodStart, periodEnd, startTime, endTime } = lesson;
  const tags = [kind === 'exam' && '<span class="exam-tag">Thi</span>', kind === 'off' && '<span>Nghỉ</span>', periodStart && `<span>${esc(periodLabel(periodStart,periodEnd))}</span>`, startTime && `<span>${esc(endTime ? `${startTime} – ${endTime}` : startTime)}</span>`].filter(Boolean).join('');
  const details = [room && `<span>${icon('pin')}${esc(room)}</span>`, teachers && `<span>${icon('user')}${esc(teachers)}</span>`].filter(Boolean).join('');
  const glyph = kind === 'exam' ? 'hat' : kind === 'activity' ? 'people' : kind === 'off' ? 'info' : 'book';
  return `<article class="lesson-card" data-kind="${esc(kind)}" data-today="${isToday}"><span class="square-icon lesson-icon">${icon(glyph)}</span><div class="lesson-text"><strong>${esc(title)}</strong>${details ? `<div class="lesson-details">${details}</div>` : ''}</div>${tags ? `<div class="lesson-tags">${tags}</div>` : ''}</article>`;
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
    lastPublishedFetch = Date.now();
    publication = next;
    return next;
  })();
  try { return await publicationRequest; }
  finally { publicationRequest = null; }
}

async function loadWeek(date, { force = false, quiet = false, announce = false } = {}) {
  const key = monday(date);
  const prev = syncStates.get(key);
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
      if (announce && key === monday(active)) showToast(reply.state === 'fresh' ? (pagesMode ? 'Đã xem bản lịch mới nhất được công bố' : 'Đã kiểm tra lịch từ cổng trường') : reply.week ? 'Đang hiển thị lịch đã lưu' : 'Chưa lấy được lịch từ cổng trường', reply.state !== 'fresh');
    } catch {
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
  today = now;
  if (returnToToday) active = today;
  render();
  void loadWeek(active, { force: returnToToday });
  return true;
}
function openClasses() {
  classMenu.hidden = false;
  classToggle.setAttribute('aria-expanded','true');
  renderClasses();
  (classOptions.querySelector('.is-picked') || classOptions.firstElementChild)?.focus({ preventScroll: true });
}
function closeClasses(restore = false) {
  classMenu.hidden = true;
  classToggle.setAttribute('aria-expanded','false');
  if (restore) classToggle.focus({ preventScroll: true });
}
function showToast(message, note = false) {
  const element = $('toast');
  element.innerHTML = `${icon(note ? 'info' : 'check')}<span>${esc(message)}</span>`;
  element.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { element.hidden = true; }, 3200);
}
classToggle.addEventListener('click', () => classMenu.hidden ? openClasses() : closeClasses(true));
classToggle.addEventListener('keydown', event => {
  if (event.key === 'ArrowDown' && classMenu.hidden) { event.preventDefault(); openClasses(); }
});
classMenu.addEventListener('click', event => {
  const code = event.target.closest('[data-class-id]')?.dataset.classId;
  if (!classIds.has(code)) return;
  classId = code;
  pin = put(pickKey,code) ? code : null;
  closeClasses(true);
  render();
  showToast(pin ? `Đã lưu lớp ${code}` : `Đang xem lớp ${code} · trình duyệt không cho lưu`, !pin);
});
classMenu.addEventListener('keydown', event => {
  if (event.key === 'Escape') { event.preventDefault(); closeClasses(true); return; }
  const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -3, ArrowDown: 3 }[event.key];
  if (!delta) return;
  const options = [...classOptions.children];
  const current = options.indexOf(document.activeElement);
  if (current >= 0) { event.preventDefault(); options[(current + delta + options.length) % options.length]?.focus(); }
});
document.addEventListener('click', e => { if (!classMenu.hidden && !e.target.closest('.class-picker')) closeClasses(); });
document.addEventListener('focusin', e => { if (!classMenu.hidden && !e.target.closest('.class-picker')) closeClasses(); });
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
  if (button.dataset.action === 'today') { checkToday(); selectDate(today,true); }
  if (button.dataset.action === 'upcoming') selectDate(button.dataset.targetDate,true);
  if (button.dataset.action === 'retry') void loadWeek(active, { force:true, announce:true });
});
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
    if (choice.outcome === 'accepted') { $('install-dialog').close(); showToast('Đã thêm Lịch học K43'); }
  } catch { showInstall(); }
});
window.addEventListener('appinstalled', () => { installPrompt = null; $('install-dialog').close(); showToast('Đã thêm Lịch học K43'); });
for (const dialog of document.querySelectorAll('dialog')) {
  dialog.querySelector('[data-close]').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', event => { if (event.target === dialog) {
    const r = dialog.getBoundingClientRect();
    if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) dialog.close();
  } });
}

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
  $('sync-help').textContent = 'Trang tự lấy lịch mới nhất đã công bố khi bạn mở app. GitHub đọc cổng trường theo lịch từ 00:05 mỗi ngày (giờ Việt Nam), có thêm lượt kiểm tra trong ngày. Giờ chạy có thể trễ. Nút làm mới tải lại bản đã công bố; nếu nguồn lỗi, app ghi rõ đang xem bản lưu.';
}
render();
fetch(fromAppRoot('data/initial-schedules.json')).then(response => response.ok ? response.json() : []).then(list => {
  if (Array.isArray(list)) list.forEach(remember);
}).catch(() => {}).finally(() => { bootstrapFinished = true; render(); });
void loadWeek(active);
if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register(fromAppRoot('sw.js')).catch(() => {});
