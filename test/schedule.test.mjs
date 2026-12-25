import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { todayVN, monday, addDays, validDate, weekDates, CLASS_IDS } from '../public/calendar.mjs';
import { parseSchedule, planWeek, PortalError } from '../lib/portal.mjs';

const dom = `<select name="page$ddlCourseID"><option value="K43" selected>Khóa 43</option></select>
<select name="page$ddlClassID"><option value="">--Chọn--</option><option value="43H">43H</option><option value="43K">43K</option></select>
<span id="schedule_lblTitle">THỜI KHOÁ BIỂU TUẦN 22 _ Học kì 1 _ Niên học 2026 - 2027<br>Từ ngày 28/12/2026 đến ngày 03/01/2027</span>
<div id="schedule_lblContent"><table>
<tr><td>Mã lớp</td><td>Buổi</td><td>Tiết</td><td>Giờ dạy</td><td>Thứ 2</td><td>Thứ 3</td><td>Thứ 4</td><td>Thứ 5</td><td>Thứ 6</td><td>Thứ 7</td><td>Chủ nhật</td></tr>
<tr><td rowspan="2">43H</td><td rowspan="2">Sáng</td><td>1</td><td rowspan="2">&nbsp;</td><td rowspan="2">Tin học<br>Phòng 05<br>T.Tuấn<br>20/45</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td></tr>
<tr><td>2</td><td>&nbsp;</td><td>Toán<br>Phòng 07<br>C.N.Mai<br>C.Khoa<br>Ca - 08h30(Thi)</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td></tr>
<tr><td>43K</td><td>Chiều</td><td>7</td><td>13h00 - 13h45</td><td>&nbsp;</td><td>Sinh hoạt chủ nhiệm<br><br><br>4/10</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td></tr>
<tr><td>42H</td><td>Chiều</td><td>7</td><td>13h00 - 13h45</td><td>Ngoài khóa 43</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td></tr>
</table></div>`;

test('ngày Việt Nam đổi lúc 17:00 UTC, không theo múi giờ máy', () => {
  assert.equal(todayVN(new Date('2026-12-27T16:59:59Z')), '2026-12-27');
  assert.equal(todayVN(new Date('2026-12-27T17:00:00Z')), '2026-12-28');
  assert.equal(monday('2026-12-27'), '2026-12-21');
  assert.equal(weekDates('2026-12-31').at(-1), '2027-01-03');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(validDate('2026-02-30'), false);
  assert.equal(validDate('2026-02-28'), true);
});

test('đọc cột thứ, ô gộp, phòng, giảng viên và giờ thi; không lấy lớp ngoài khóa', () => {
  const info = parseSchedule(dom);
  assert.deepEqual([info.start, info.end, info.year, info.number], ['2026-12-28', '2027-01-03', 2026, 22]);
  assert.deepEqual(info.classIds, CLASS_IDS);
  assert.deepEqual(info.published, ['43H','43K']);
  const [lesson, exam] = info.classes['43H'];
  assert.deepEqual([lesson.date, lesson.periodStart, lesson.periodEnd, lesson.room, lesson.teachers, lesson.startTime], ['2026-12-28', 1, 2, 'Phòng 05', 'T.Tuấn', null]);
  assert.deepEqual([exam.date, exam.kind, exam.startTime, exam.teachers], ['2026-12-30','exam','08:30','C.N.Mai · C.Khoa']);
  const [activity] = info.classes['43K'];
  assert.deepEqual([activity.date,activity.shift,activity.room,activity.teachers,activity.startTime,activity.endTime], ['2026-12-29','afternoon','','','13:00','13:45']);
  assert.equal(info.classes['42H'], undefined);
  assert.deepEqual(planWeek('2026-12-21'), { year: 2026, number: 21 });
});

test('từ chối phản hồi không rõ khóa hoặc ngày để không gán nhầm lịch', () => {
  assert.throws(() => parseSchedule(dom.replace('"K43"','"K42"')), PortalError);
  assert.throws(() => parseSchedule(dom.replace('03/01/2027','10/01/2027')), PortalError);
  assert.throws(() => parseSchedule('<p>Không có bảng</p>'), PortalError);
});

test('bản lưu công khai đối chiếu được ngày và lớp của tuần 21, 22', async () => {
  const weeks = JSON.parse(await readFile(new URL('../public/data/initial-schedules.json',import.meta.url),'utf8'));
  const current = weeks.find(week => week.start === '2026-12-21');
  assert.equal(current.classes['43H'].length, 0);
  assert.equal(current.classes.K43VH.filter(lesson => lesson.date === '2026-12-26').length, 3);
  const next = weeks.find(week => week.start === '2026-12-28');
  assert.equal(next.classes['43K'].find(lesson => lesson.date === '2026-12-28' && lesson.kind === 'class').title, 'Kỹ năng giao tiếp');
});
