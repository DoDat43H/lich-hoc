import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { CLASS_IDS } from '../public/calendar.mjs';
import { GRADE10_CLASS_IDS } from '../public/grade10.mjs';
import { makeWidgetFeed } from '../lib/widget-feed.mjs';

const read = name => readFile(new URL(name,import.meta.url),'utf8');
const weeks = JSON.parse(await read('../public/data/initial-schedules.json'));
const grade10 = JSON.parse(await read('../public/data/initial-grade10.json'));
const widget = JSON.parse(await read('../public/widget/lich-hoc-hom-nay.scriptable'));
const feed = makeWidgetFeed({ version:1, date:'2026-12-26', checkedAt:'2026-12-26T08:11:13.617Z', weeks, grade10, attempts:{ '2026-12-21':'fresh', '2026-12-28':'fresh' } });

class Stack {
  children=[];
  addStack(){ const s=new Stack(); this.children.push(s); return s; }
  addText(text){ const t={text}; this.children.push(t); return t; }
  addSpacer(){}
  centerAlignContent(){}
  setPadding(){}
}
class DateStub extends Date { static now() { return this.stamp; } }
async function ios({ stamp, store=new Map(), disk=new Map(), offline=false, family='medium', args={}, inApp=false, choices=[], feedOverride=feed }) {
  class Clock extends DateStub { static stamp = Date.parse(stamp); }
  let rendered, complete=0;
  const reqs=[];
  const seen=[];
  class Request {
    constructor(url){ reqs.push(url); this.response={statusCode:200}; }
    async loadString(){ if(offline) throw Error('offline'); return JSON.stringify(feedOverride); }
  }
  class Alert {
    actions=[];
    addAction(action){ this.actions.push(action); }
    addCancelAction(){}
    addTextField(){}
    textFieldValue(){ return choices.shift(); }
    async presentAlert(){ seen.push({title:this.title,actions:this.actions}); return choices.shift() ?? -1; }
    async presentSheet(){ return this.presentAlert(); }
  }
  class ListWidget extends Stack { async presentMedium(){} }
  await runInNewContext(`(async()=>{${widget.script}\n})()`,{
    Date:Clock, Color:function(value){this.value=value;}, ListWidget, Alert, Request,
    config:{ runsInWidget:!inApp, widgetFamily:family }, args,
    Keychain:{ contains:key=>store.has(key),get:key=>store.get(key),set:(key,value)=>store.set(key,value) },
    FileManager:{ local:()=>({ documentsDirectory:()=>'/local',joinPath:(p,k)=>`${p}/${k}`,fileExists:p=>disk.has(p),readString:p=>disk.get(p),writeString:(p,v)=>disk.set(p,v) }) },
    Font:{ boldSystemFont:()=>{}, systemFont:()=>{} }, Script:{ setWidget:w=>rendered=w, complete:()=>complete++ }
  });
  assert.equal(complete,1);
  const texts = node => (node?.children || []).flatMap(it=>it.text?[it.text]:texts(it));
  return { widget:rendered, texts:texts(rendered).join('\n'), reqs, seen, store, disk };
}

test('feed widget lấy đúng ngày, đủ hai nguồn và không chứa lớp khác khối 10', () => {
  assert.equal(feed.version,1);
  assert.equal(feed.date,'2026-12-26');
  assert.ok(JSON.stringify(feed).length < 600000);
  assert.equal(Object.keys(feed.days).length,15);
  for(const day of Object.values(feed.days)) {
    assert.deepEqual(Object.keys(day.k43),CLASS_IDS);
    assert.deepEqual(Object.keys(day.grade10),GRADE10_CLASS_IDS);
  }
  assert.equal(feed.days['2026-12-26'].k43['43K'].lessons.length,0);
  assert.ok(!['fresh','cached'].includes(feed.days['2026-12-26'].k43['43K'].state));
  assert.ok(feed.days['2026-12-26'].k43.K43VH.lessons.some(x=>x.title==='Ngữ Văn 1'));
  const monday=feed.days['2026-12-28'];
  assert.ok(monday.k43['43K'].lessons.some(x=>x.title==='Kỹ năng giao tiếp'));
  assert.ok(monday.k43['43H'].lessons.some(x=>x.room==='P.05'));
  assert.ok(monday.grade10['10A10'].lessons.some(x=>x.title==='Toán'));
  assert.equal(feed.days['2026-12-27'].grade10['10A10'].lessons.length,0);
});

test('gói Scriptable và mã thủ công giống nhau; tên trùng với nút trên web', async () => {
  assert.equal(widget.name,'Lịch học hôm nay');
  assert.equal(widget.script,await read('../public/widget/lich-hoc-hom-nay.js'));
  assert.match(widget.script,/https:\/\/dodat43h.github.io\/lich-hoc\//);
  assert.match(widget.script,/"grade10":\["10A10","10A11","10A12","10A13","10A14"\]/);
});

test('Scriptable chỉ lưu khi xác nhận; nhớ cặp lớp, hiển thị hai nguồn và hỗ trợ ngoại tuyến', async () => {
  const before = await ios({inApp:true,args:{queryParameters:{pair:'43K+10A10'}},choices:[-1],stamp:'2026-12-27T17:05:00Z'});
  assert.equal(before.store.size,0);
  const first = await ios({inApp:true,args:{queryParameters:{pair:'43K+10A10'}},choices:[0],stamp:'2026-12-27T17:05:00Z'});
  assert.equal(first.store.values().next().value,'43K+10A10');
  assert.equal(first.reqs.length,1);
  assert.match(first.reqs[0],/\/data\/widget-v1\.json\?v=\d+$/);
  assert.doesNotMatch(first.reqs[0],/43K|10A10/);
  assert.match(first.texts,/T2 · 28\/12/);
  assert.match(first.texts,/Kỹ năng giao tiếp/);
  assert.match(first.texts,/10A10\n/);
  assert.equal(first.widget.url,'https://dodat43h.github.io/lich-hoc/#widget=43K+10A10');
  const offline = await ios({offline:true,stamp:'2026-12-27T17:40:00Z',store:first.store,disk:first.disk,family:'large'});
  assert.match(offline.texts,/43K \+ 10A10/);
  assert.match(offline.texts,/bản lưu/);
  assert.match(offline.texts,/Toán/);
  const sunday = await ios({offline:true,stamp:'2026-12-27T16:58:00Z',store:first.store,disk:first.disk});
  assert.match(sunday.texts,/CN · 27\/12/);
  assert.doesNotMatch(sunday.texts,/Kỹ năng giao tiếp/);
});

test('Scriptable không nhận lớp ngoài phạm vi hoặc hiển thị lịch sai ngày', async () => {
  const invalid = await ios({args:{widgetParameter:'43H+10A15'},stamp:'2026-12-27T17:10:00Z'});
  assert.equal(invalid.reqs.length,0);
  assert.match(invalid.texts,/Chưa chọn đủ hai lớp/);
  const onlyK43 = await ios({args:{widgetParameter:'43H'},stamp:'2026-12-27T17:10:00Z'});
  assert.match(onlyK43.texts,/^LỊCH HÔM NAY\nT2 · 28\/12\n43H\n/);
  assert.match(onlyK43.texts,/Lắp ráp, cài đặt và bảo trì máy tính/);
  assert.match(onlyK43.texts,/S · 2–6 · P\.05/);
  assert.equal(onlyK43.widget.url,'https://dodat43h.github.io/lich-hoc/#widget=43H');
  const outside = await ios({args:{widgetParameter:'43H+10A12'},stamp:'2027-01-22T01:00:00Z'});
  assert.match(outside.texts,/Chưa có dữ liệu cho ngày này/);
  assert.doesNotMatch(outside.texts,/Kỹ năng giao tiếp/);
});

test('stack iOS: trang để trống Parameter luôn là Hôm nay, không bị Keychain ngày mai làm lẫn trang', async () => {
  const stamp = '2026-12-27T17:05:00Z'; // VN: 2026-12-28 (Monday)
  const shared = new Map([['vn.lichhoc.widget.pair.v1','43K+10A10'],['vn.lichhoc.widget.day.v1','tomorrow']]);
  const pageToday = await ios({ stamp, store:shared, args:{ widgetParameter:'' } });
  assert.match(pageToday.texts, /LỊCH HÔM NAY/);
  assert.doesNotMatch(pageToday.texts, /LỊCH NGÀY MAI/);
  assert.equal(pageToday.widget.url, 'https://dodat43h.github.io/lich-hoc/#widget=43K+10A10');

  const pageTomorrow = await ios({ stamp, store:shared, args:{ widgetParameter:'tomorrow' } });
  assert.match(pageTomorrow.texts, /LỊCH NGÀY MAI/);
  assert.equal(pageTomorrow.widget.url, 'https://dodat43h.github.io/lich-hoc/#widget=43K+10A10&day=tomorrow');

  // Explicit today via query parameters in Scriptable run link works too.
  const explicit = await ios({ inApp:true, stamp, store:new Map([['vn.lichhoc.widget.pair.v1','43K+10A10']]), args:{ queryParameters:{ pair:'43K+10A10', day:'today' } }, choices:[0] });
  assert.equal(explicit.store.get('vn.lichhoc.widget.day.v1'), 'today');
});

test('widget Ngày mai hiển thị là dữ liệu mới khi feed build hôm nay, chỉ báo bản lưu khi feed cũ hoặc mất mạng', async () => {
  const clone = JSON.parse(JSON.stringify(feed));
  clone.date = '2026-12-27';
  clone.checkedAt = '2026-12-27T17:05:00.000Z';
  for (const group of ['k43','grade10']) {
    for (const entry of Object.values(clone.days['2026-12-28'][group])) {
      if (entry.state === 'fresh') entry.state = 'fresh';
      else if (entry.lessons?.length) entry.state = 'fresh';
    }
  }
  const store = new Map([['vn.lichhoc.widget.pair.v1','43K+10A10']]);
  // Online, feed built on today's VN date (2026-12-27) -> tomorrow (2026-12-28) is fresh, not cached.
  const fresh = await ios({ stamp:'2026-12-27T08:00:00Z', store, feedOverride:clone, args:{ widgetParameter:'tomorrow' } });
  assert.match(fresh.texts, /LỊCH NGÀY MAI/);
  assert.match(fresh.texts, /Kỹ năng giao tiếp/);
  assert.doesNotMatch(fresh.texts, /bản lưu|Bản lưu/);

  // Feed from previous VN day (stale snapshot) -> marked Bản lưu even when online.
  const staleFeed = JSON.parse(JSON.stringify(clone));
  staleFeed.date = '2026-12-26';
  const stale = await ios({ stamp:'2026-12-27T08:00:00Z', store, feedOverride:staleFeed, args:{ widgetParameter:'tomorrow' } });
  assert.match(stale.texts, /bản lưu|Bản lưu/);
});
