export const TIME_ZONE = 'Asia/Ho_Chi_Minh';
export const PORTAL = 'https://nln.phanmemdaotao.edu.vn/Pages/Sims/ScheduleOfClass.aspx?pt=4';
export const CLASS_IDS = Object.freeze(['43A','43B','43C','43D','43E','43F','43H','43K','43M','K43VH','HL.26-27']);
export const DAY_NAMES = ['Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ nhật'];
export const DAY_SHORT = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
export const SHIFTS = {
  morning: { name: 'Buổi sáng', time: '07:00 – 11:00', icon: 'sunrise' },
  afternoon: { name: 'Buổi chiều', time: '13:00 – 17:00', icon: 'sun' },
  evening: { name: 'Buổi tối', time: '17:30 – 21:30', icon: 'moon' },
};
const vnDate = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
const vnTime = new Intl.DateTimeFormat('vi-VN', { timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const msPerDay = 86400000;
export function todayVN(instant = new Date()) {
  const p = Object.fromEntries(vnDate.formatToParts(instant).map(t => [t.type, t.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
export function clockVN(iso) { return vnTime.format(new Date(iso)); }
export function epoch(date) { return Date.parse(`${date}T00:00:00Z`); }
export function validDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const value = epoch(s);
  return Number.isFinite(value) && new Date(value).toISOString().slice(0, 10) === s;
}
export function addDays(date, days) { return new Date(epoch(date) + days * msPerDay).toISOString().slice(0, 10); }
export function daysBetween(a, b) { return (epoch(b) - epoch(a)) / msPerDay; }
export function dayIndex(date) { return (new Date(epoch(date)).getUTCDay() + 6) % 7; }
export function monday(date) { return addDays(date, -dayIndex(date)); }
export function weekDates(date) { return Array.from({ length: 7 }, (_, i) => addDays(monday(date), i)); }
export function shortDate(date) { return `${date.slice(8, 10)}/${date.slice(5, 7)}`; }
export function fullDate(date) { return `${DAY_NAMES[dayIndex(date)]}, ${+date.slice(8, 10)} tháng ${+date.slice(5, 7)} năm ${date.slice(0, 4)}`; }
export function periodLabel(a, b) { return a && (+b > +a ? `Tiết ${a}–${b}` : `Tiết ${a}`); }

// Parse links opened from home-screen widgets: #widget=43H+10A12&day=tomorrow, #tomorrow, etc.
export function parseWidgetHash(hash, today = todayVN()) {
  if (typeof hash !== 'string' || !hash) return null;
  const h = hash.startsWith('#') ? hash.slice(1) : hash;
  if (h === 'tomorrow') return { k43:null, grade10:null, day:'tomorrow' };
  if (h === 'today') return { k43:null, grade10:null, day:'today' };
  if (!h.startsWith('widget=')) return null;
  try {
    const body = h.slice(7);
    const [pairPart = '', ...queryParts] = body.split('&');
    const query = new URLSearchParams(queryParts.join('&'));
    let decoded = decodeURIComponent(pairPart);
    const pipeDay = (decoded.match(/\|(.*)$/) || [])[1];
    decoded = decoded.split('|')[0];
    const classes = decoded.split(/[+,\s]/).map(c => c.trim().toUpperCase()).filter(Boolean);
    const dayParam = (query.get('day') || pipeDay || '').toLowerCase();
    return { classes, day: dayParam === 'tomorrow' ? 'tomorrow' : 'today', today };
  } catch {
    return null;
  }
}
