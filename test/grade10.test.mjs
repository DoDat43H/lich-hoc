import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseVietSchoolReply, parseVietSchoolCatalog, parseVietSchoolRoster, parseVietSchoolTable, syncGrade10 } from '../lib/vietschool.mjs';
import { createGrade10Sync } from '../lib/vietschool-sync.mjs';
import { effectiveGrade10, grade10Codes, grade10Day, readGrade10 } from '../public/grade10.mjs';
import { makePublication } from '../scripts/publish-pages.mjs';
import { readPublication } from '../public/published.mjs';

const log = { info() {}, warn() {} };
const now = new Date('2026-12-27T17:08:00.000Z'); // 00:08, Monday in Vietnam
const yest = new Date('2026-12-27T09:08:00.000Z');
const data = (names, rows) => ({ Type:'DataTable', Data:{ Columns:names.map(Name => ({ Name })), Rows:rows } });
const catalog = (versions = [[11,'TKB mới','28-12-2026'],[10,'TKB cũ','21-12-2026']]) => data(['TKBID','Ten','NgayApDung'],versions);
const roster = data(['LopID','TenKhoi','KhoiID','TenLop'],[[9,'Khối 11',11,'10A12'],[6,'Khối 12',12,'12C1'],[14,'Khối 10',10,'10A9'],[15,'Khối 10',10,'10A15'],[4,'Khối 10',10,'10A14'],[3,'Khối 10',10,'10A10']]);
const th = ['Buổi','Tiết','Thứ 2','Thứ 3','Thứ 4','Thứ 5','Thứ 6','Thứ 7'].map(h=>`<th>${h}</th>`).join('');
const row = (p, mon, tue = '', sat = '') => [p,mon,tue,'','','',sat].map(value => `<td>${value}</td>`).join('');
const table = (title = 'Hóa học') => ({ Type:'String',Data:`<table id="printTableHS"><tr>${th}</tr>
  <tr><td rowspan="2">S</td>${row(1,title,'&nbsp;','Nghỉ học')}</tr>
  <tr>${row(2,title,'Toán')}</tr><tr><td>C</td>${row(1,'TNHN (SHCN)')}</tr>
  </table>` });

function provider({ fail = [], noRoster = [], versions, noCatalog = false, history = false } = {}) {
  const seen = [];
  return { call:async (method,args) => {
    seen.push([method,args]);
    if (method === 'loadTKB') { if (noCatalog) throw Error('down'); return catalog(versions); }
    if (method === 'LoadDSLop') { if (noRoster.includes(args[1])) throw Error('down'); return roster; }
    if (method === 'loadTKBHS') {
      if (fail.includes(args[0])) throw Error('class unavailable');
      if (history) return table('Lịch sử');
      return table(args[1] === '10' ? 'Ngữ văn' : 'Hóa học');
    }
    throw Error('not a public class request');
  }, seen };
}
const check = args => syncGrade10({ now, spacing:0, catalogRetry:0, log, ...args });

test('đọc literal VietSchool có dấu nháy đơn, phần tử trống và dấu phẩy cuối; không thực thi mã', () => {
  const parsed = parseVietSchoolReply("{Type:'ServiceResult',Error:'',Data:{Type:'DataTable',Data:{Rows:[[11,'Lớp\\'A',,true]],}},}");
  assert.deepEqual(parsed.Data.Rows,[[11,"Lớp'A",null,true]]);
  assert.throws(() => parseVietSchoolReply("{Type:'ServiceResult', Error:'', Data:(()=>({}))()}"));
  assert.throws(() => parseVietSchoolReply("{Type:'ServiceResult', Error:'', Data:{ __proto__: {} }}"));
  assert.throws(() => parseVietSchoolReply("{Type:'ServiceResult', Error:'', Data:{}};1"));
});

test('chỉ lấy lớp 10A10–10A14 có KhoiID 10, dùng ngày áp dụng và ưu tiên bản đầu của website khi trùng ngày', () => {
  assert.deepEqual(parseVietSchoolRoster(roster),[{ id:'3',code:'10A10' },{ id:'4',code:'10A14' }]);
  const dates = parseVietSchoolCatalog(catalog([[12,'Mới nhất','28-12-2026'],[11,'Cùng ngày','28-12-2026'],[10,'Cũ','21-12-2026']]));
  assert.equal(effectiveGrade10(dates,'2026-12-20'),null);
  assert.equal(effectiveGrade10(dates,'2026-12-27').id,'10');
  assert.equal(effectiveGrade10(dates,'2026-12-28').id,'12');
  assert.throws(() => parseVietSchoolCatalog(catalog([[12,'Lỗi','30-02-2026']])));
});

test('bảng học đúng thứ, buổi và số tiết; không bịa giờ; gộp đúng tiết liền nhau', () => {
  const days = parseVietSchoolTable(table());
  assert.deepEqual(days[0], [{ shift:'morning',kind:'class',title:'Hóa học',periodStart:1,periodEnd:2 },
    { shift:'afternoon',kind:'activity',title:'TNHN (SHCN)',periodStart:1,periodEnd:1 }]);
  assert.equal(days[1][0].title,'Toán');
  assert.equal(days[1][0].periodStart,2);
  assert.equal(days[5][0].kind,'off');
  assert.deepEqual(days[6],[]);
  assert.throws(() => parseVietSchoolTable({ Type:'String',Data:table().Data.replace('Thứ 7','Thứ 8') }));
});

test('chỉ hỏi lịch các lớp trong dải 10A10–10A14; một lớp lỗi không làm mất lớp khác hoặc đóng dấu mới cho bản lưu', async () => {
  const first = provider();
  const saved = await check({ now:yest,call:first.call });
  assert.deepEqual(grade10Codes(saved,'2026-12-27'),['10A10','10A14']);
  assert.ok(first.seen.filter(([m])=>m==='loadTKBHS').every(([,a])=>['3','4'].includes(a[0])));
  const second = provider({ fail:['3'], history:true });
  const reply = await check({ previous:saved, call:second.call });
  const failed = grade10Day(reply,'10A10','2026-12-28','2026-12-28');
  assert.equal(failed.state,'cached');
  assert.equal(failed.updatedAt,yest.toISOString());
  assert.equal(failed.lessons[0].title,'Hóa học');
  const ok = grade10Day(reply,'10A14','2026-12-28','2026-12-28');
  assert.equal(ok.state,'fresh');
  assert.equal(ok.lessons[0].title,'Lịch sử');
  assert.equal(grade10Day(reply,'10A14','2026-12-30','2026-12-28').state,'fresh');
  assert.deepEqual(grade10Day(reply,'10A14','2026-12-30','2026-12-28').lessons,[]);
  assert.equal(grade10Day(reply,'10A14','2026-12-19','2026-12-28').lessons,null);
  assert.equal(grade10Day(reply,'10A14','2027-02-28','2026-12-28').lessons,null);
});

test('khi có TKB mới, không kéo môn của bản cũ sang ngày đã có phiên bản khác', async () => {
  const oldVersions = [[10,'Bản cũ','21-12-2026']];
  const saved = await check({ now:yest, call:provider({ versions:oldVersions }).call });
  assert.equal(grade10Day(saved,'10A10','2026-12-28','2026-12-27').lessons[0].title,'Ngữ văn');
  const next = await check({ previous:saved, call:provider({ noRoster:['11'] }).call });
  const after = grade10Day(next,'10A10','2026-12-28','2026-12-28');
  assert.equal(after.edition.id,'11');
  assert.equal(after.state,'unavailable');
  assert.equal(after.lessons,null);
  assert.equal(grade10Day(next,'10A10','2026-12-21','2026-12-28').lessons[0].title,'Ngữ văn');
});

test('nguồn VietSchool mất kết nối: giữ lịch tốt và mốc đọc, lần kiểm tra sau có thể làm mới độc lập', async () => {
  const prior = await check({ now:yest, call:provider().call });
  const saved = await check({ previous:prior, call:provider({ noCatalog:true }).call });
  assert.equal(saved.catalogState,'unavailable');
  assert.equal(saved.catalogAt,yest.toISOString());
  assert.equal(grade10Day(saved,'10A10','2026-12-28','2026-12-28').state,'cached');
  assert.deepEqual(grade10Codes(saved,'2026-12-28'),['10A10','10A14']);
  let hits = 0, clock = now.getTime();
  const sync = createGrade10Sync({ initial:saved, now:() => clock, log,
    retrieve:({ now,previous }) => { hits++; return check({ now,previous,call:provider().call }); } });
  await sync.update({ force:true });
  assert.equal(hits,0); // throttle attempts against the source
  clock += 5 * 60_000;
  const remotes = await Promise.all([sync.update(),sync.update(),sync.update({ force:true })]);
  assert.equal(hits,1);
  assert.equal(remotes[0].catalogState,'ok');
  assert.equal(readGrade10(remotes[1]),remotes[2]);
});

test('xuất bản hợp nhất nhưng giữ lỗi theo nguồn; đọc được bản K43 cũ trong quá trình nâng cấp', async () => {
  const data = await makePublication({ now, fetchSource:true, fetchGrade:true, full:false, retryDelay:0, log,
    retrieve:async () => { throw Error('K43 offline'); },
    retrieveGrade:args => check({ ...args, call:provider().call }) });
  assert.equal(data.attempts['2026-12-28'],'unavailable');
  assert.equal(grade10Day(data.grade10,'10A10','2026-12-28','2026-12-28').state,'fresh');
  assert.equal(readPublication(data).grade10.catalogState,'ok');
  assert.equal(readPublication({ ...data,grade10:undefined }).grade10,null);
  assert.equal(readPublication({ ...data,grade10:{ version:100 } }).attempts.get('2026-12-28'),'unavailable');
});
