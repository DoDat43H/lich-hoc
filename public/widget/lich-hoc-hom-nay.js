// Variables used by Scriptable.
// icon-color: green; icon-glyph: calendar-alt;

const OPTIONS = {"name":"Lịch học hôm nay","baseURL":"https://dodat43h.github.io/lich-hoc/","k43":["43A","43B","43C","43D","43E","43F","43H","43K","43M","K43VH","HL.26-27"],"grade10":["10A10","10A11","10A12","10A13","10A14"]};
// Lịch Học Nông Lâm. Chỉ tải lịch công khai; lớp đã chọn được lưu trong Scriptable.
const DAY_MS = 86400000;
const VN_OFFSET = 7 * 3600000;
const DATA = OPTIONS.baseURL + 'data/widget-v1.json';
const WEB_SETUP = OPTIONS.baseURL + 'widget/';
const PAIR_KEY = 'vn.lichhoc.widget.pair.v1';
const DAY_KEY = 'vn.lichhoc.widget.day.v1';
const C = {
  surface:'#F3F8EF', ink:'#153B2B', muted:'#526B5D', green:'#256247',
  kBg:'#E3EFDC', kInk:'#245538', gBg:'#DFEEF5', gInk:'#22576D', warn:'#72522A'
};

function parsePair(raw) {
  if (typeof raw !== 'string' || raw.length > 60) return null;
  const trimmed = raw.trim().toUpperCase().replace(/[&?|]DAY=(TOMORROW|TODAY)/g,'').replace(/\|(TOMORROW|TODAY)/g,'');
  if (!trimmed) return null;
  const p = trimmed.split(/\s*[+|,]\s*/);
  if (p.length === 1 && OPTIONS.k43.includes(p[0])) return [p[0]];
  return p.length === 2 && OPTIONS.k43.includes(p[0]) && OPTIONS.grade10.includes(p[1]) ? p : null;
}
function getSavedDay() {
  try { return Keychain.contains(DAY_KEY) && Keychain.get(DAY_KEY) === 'tomorrow' ? 'tomorrow' : 'today'; }
  catch { return 'today'; }
}
function saveDay(mode) {
  try { Keychain.set(DAY_KEY, mode === 'tomorrow' ? 'tomorrow' : 'today'); } catch { /* restricted */ }
}
function parseParamDay() {
  const qp = args.queryParameters && args.queryParameters.day;
  if (qp === 'tomorrow' || qp === 'today') return qp;
  const raw = typeof args.widgetParameter === 'string' ? args.widgetParameter.trim() : '';
  if (/^tomorrow$|day=tomorrow|\|tomorrow/i.test(raw)) return 'tomorrow';
  if (/^today$|day=today|\|today/i.test(raw)) return 'today';
  // In widget mode a bare widget must always be Today so a stack never shows two
  // Tomorrows just because the in-app preview day was toggled to tomorrow.
  return 'today';
}
const dayVN = (time = Date.now()) => new Date(time + VN_OFFSET).toISOString().slice(0,10);
const todayLabel = date => `${['CN','T2','T3','T4','T5','T6','T7'][new Date(`${date}T00:00:00Z`).getUTCDay()]} · ${date.slice(8,10)}/${date.slice(5,7)}`;
const minuteBucket = () => Math.floor(Date.now() / 300000);
function nextReview(offline) {
  const now=Date.now();
  const nextDay=(Math.floor((now+VN_OFFSET)/DAY_MS)+1)*DAY_MS-VN_OFFSET;
  return new Date(Math.min(now + (offline ? 30 : 60)*60000,nextDay));
}
function validFeed(obj) {
  return obj && obj.version === 1 && typeof obj.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(obj.date)
    && Number.isFinite(Date.parse(obj.checkedAt)) && obj.days && typeof obj.days === 'object' && !Array.isArray(obj.days);
}
function getSavedPair() {
  try { return Keychain.contains(PAIR_KEY) ? parsePair(Keychain.get(PAIR_KEY)) : null; }
  catch { return null; }
}
function savePair(pair) { Keychain.set(PAIR_KEY,pair.join('+')); }
async function loadFeed() {
  let disk, path;
  try {
    disk=FileManager.local();
    path=disk.joinPath(disk.documentsDirectory(),'lich-hoc-widget-feed-v1.json');
  } catch { /* network can still work */ }
  let last=null;
  try {
    const raw=path && disk.fileExists(path) ? disk.readString(path) : null;
    const value=raw && raw.length<600000 ? JSON.parse(raw) : null;
    if (validFeed(value)) last=value;
  } catch { /* no cache yet */ }
  try {
    const req=new Request(`${DATA}?v=${minuteBucket()}`);
    req.timeoutInterval=7;
    const raw=await req.loadString();
    const data=raw.length<600000 ? JSON.parse(raw) : null;
    if (!validFeed(data) || (req.response && req.response.statusCode !== 200)) throw Error('invalid feed');
    if (last && Date.parse(last.checkedAt)>Date.parse(data.checkedAt)) return { data:last, offline:true };
    try { if (path) disk.writeString(path,raw); } catch { /* feed is still usable */ }
    return { data, offline:false };
  } catch { return { data:last, offline:true }; }
}
const known = s => s === 'fresh' || s === 'cached';
const shifts=['morning','afternoon','evening','other'];
function getDay(feed,pair,date) {
  const day = feed && feed.days[date];
  // Stale means the feed itself was built on an earlier VN calendar day (not tomorrow's date).
  const staleFeed = !!feed && feed.date !== dayVN();
  const lines=[];
  const states=pair && pair.length===1 ? ['unavailable'] : ['unavailable','unavailable'];
  if (day && pair) {
    const groups = pair.length===1 ? ['k43'] : ['k43','grade10'];
    groups.forEach((group,i) => {
      const item=day[group] && day[group][pair[i]];
      if (!item || !Array.isArray(item.lessons) || !known(item.state)) return;
      states[i]=item.state === 'fresh' && staleFeed ? 'cached' : item.state;
      for (const lesson of item.lessons.slice(0,30)) {
        if (typeof lesson.title!=='string' || !lesson.title.trim()) continue;
        const shift=shifts.includes(lesson.shift) ? shifts.indexOf(lesson.shift) : 3;
        const a=Number.isInteger(lesson.from) && lesson.from>0 && lesson.from<100 ? lesson.from : 0;
        const b=a && Number.isInteger(lesson.to) && lesson.to>a && lesson.to<100 ? lesson.to : a;
        const prefix=['S','C','T',''][shift];
        const base=lesson.off ? 'Nghỉ' : a ? `${prefix ? prefix+' · ' : ''}${a}${b>a ? '–'+b : ''}` : prefix;
        const room=typeof lesson.room==='string' && lesson.room.trim() ? lesson.room.trim().slice(0,24) : '';
        const period=lesson.off || !room ? base : (base ? `${base} · ${room}` : room);
        lines.push({ code:pair[i], grade:i===1, shift, from:a, title:lesson.title.trim(), period });
      }
    });
  }
  lines.sort((a,b)=>a.shift-b.shift || a.grade-b.grade || (a.from||100)-(b.from||100));
  return { states, lines };
}
function summarize(pair,day,offline,dayMode) {
  if (!pair) return 'Chưa chọn đủ hai lớp';
  const label = dayMode === 'tomorrow' ? 'ngày mai' : 'hôm nay';
  const missing=day.states.map((s,i)=>known(s) ? '' : pair[i]).filter(Boolean);
  const cache=offline || day.states.includes('cached');
  if (pair.length===1) {
    if (missing.length===1) return `${pair[0]} chưa có lịch ${label}${cache ? ' · Bản lưu' : ''}`;
    return cache ? `Đang xem bản lưu · ${dayMode==='tomorrow'?'Ngày mai':'Giờ VN'}` : `Chỉ xem Khóa 43 · ${dayMode==='tomorrow'?'Ngày mai':'Giờ VN'}`;
  }
  if (missing.length===2) return 'Chưa có lịch của cả hai lớp';
  if (missing.length===1) return `${missing[0]} chưa có lịch ${label}${cache ? ' · Bản lưu' : ''}`;
  return cache ? `Đang xem bản lưu · ${dayMode==='tomorrow'?'Ngày mai':'Giờ VN'}` : `Theo giờ Việt Nam · ${dayMode==='tomorrow'?'Ngày mai':'Hôm nay'}`;
}
function emptyLine(pair,day,dayMode) {
  if (!pair) return 'Mở script để chọn và lưu lớp.';
  const label = dayMode === 'tomorrow' ? 'ngày mai' : 'hôm nay';
  const count=day.states.filter(known).length;
  if (!count) return 'Chưa có dữ liệu cho ngày này.';
  if (pair.length===2 && count===1) return `Lớp có dữ liệu không ghi tiết ${label}.`;
  return `Không có tiết học trong lịch ${label}.`;
}
function text(host,value,size,color,bold=false,lines=1) {
  const item=host.addText(value);
  item.font=bold ? Font.boldSystemFont(size) : Font.systemFont(size);
  item.textColor=new Color(color); item.lineLimit=lines; item.minimumScaleFactor=0.8;
  return item;
}
function draw(pair, result, family, dayMode = getSavedDay()) {
  const date = dayMode === 'tomorrow' ? dayVN(Date.now() + DAY_MS) : dayVN();
  const day=getDay(result.data,pair,date);
  const small=family==='small';
  const big=family==='large' || family==='extraLarge';
  const widget=new ListWidget();
  widget.backgroundColor=new Color(C.surface);
  widget.setPadding(small?11:12,small?11:13,9,small?11:13);
  widget.refreshAfterDate=nextReview(result.offline);
  widget.url=pair ? OPTIONS.baseURL+'#widget='+pair.join('+')+(dayMode==='tomorrow'?'&day=tomorrow':'') : WEB_SETUP;
  const head=widget.addStack(); head.centerAlignContent();
  const title = small ? (dayMode==='tomorrow'?'NGÀY MAI':'LỊCH HỌC') : (dayMode==='tomorrow'?'LỊCH NGÀY MAI':'LỊCH HÔM NAY');
  text(head,title,small?10:12,C.green,true);
  head.addSpacer(6); head.addSpacer();
  text(head,todayLabel(date),small?9:10,C.muted,true);
  if(pair) {
    widget.addSpacer(4);
    text(widget,pair.join(' + '),small?11:13,C.ink,true);
  }
  widget.addSpacer(4);
  text(widget,summarize(pair,day,result.offline,dayMode),small?9:10,result.offline?C.warn:C.muted,false,small?2:1);
  widget.addSpacer(5);
  const max=small?3:big?9:3;
  if (!day.lines.length) {
    widget.addSpacer(); text(widget,emptyLine(pair,day,dayMode),small?12:13,C.ink,true,3); widget.addSpacer();
  } else {
    const shown=day.lines.slice(0,max);
    if (pair && pair.length===2 && max>=2 && shown.every(x=>!x.grade)) {
      const other=day.lines.find(x=>x.grade); if (other) shown[shown.length-1]=other;
    } else if (pair && pair.length===2 && max>=2 && shown.every(x=>x.grade)) {
      const other=day.lines.find(x=>!x.grade); if (other) shown[shown.length-1]=other;
    }
    for (const row of shown) {
      const stack=widget.addStack(); stack.centerAlignContent();
      stack.backgroundColor=new Color(row.grade?C.gBg:C.kBg); stack.cornerRadius=6;
      stack.setPadding(small?2:3,5,small?2:3,5);
      text(stack,row.code,small?8:9,row.grade?C.gInk:C.kInk,true);
      stack.addSpacer(5);
      text(stack,row.title,small?9:11,C.ink,true); stack.addSpacer();
      if (!small && row.period) text(stack,row.period,9,C.muted);
      widget.addSpacer(small?2:3);
    }
    const remaining=day.lines.length-shown.length;
    if (remaining>0) text(widget,`+${remaining} mục · Chạm để xem`,small?8:9,C.muted);
    widget.addSpacer();
  }
  return widget;
}

async function chooseClass(title,values) {
  const picker=new Alert(); picker.title=title; values.forEach(code=>picker.addAction(code)); picker.addCancelAction('Huỷ');
  const picked=await picker.presentSheet(); return picked<0 ? null : values[picked];
}
async function saveAndPreview(pair, dayMode = getSavedDay()) {
  try { savePair(pair); saveDay(dayMode); }
  catch { const a=new Alert(); a.title='Không lưu được lớp'; a.message='Vui lòng mở Scriptable rồi thử lại.'; a.addAction('OK'); await a.presentAlert(); return; }
  const w=draw(pair,await loadFeed(),'medium',dayMode); Script.setWidget(w); await w.presentMedium();
}
async function runInApp() {
  const paramPair=parsePair(args.queryParameters && args.queryParameters.pair);
  const qpDay = args.queryParameters && args.queryParameters.day;
  const paramDay = (qpDay === 'tomorrow' || qpDay === 'today') ? qpDay : getSavedDay();
  if (paramPair) {
    const confirm=new Alert(); confirm.title='Lưu lớp cho widget?'; confirm.message=`${paramPair.join(' + ')} · ${paramDay==='tomorrow'?'Ngày mai':'Hôm nay'}`;
    confirm.addAction('Lưu và xem trước'); confirm.addCancelAction('Huỷ');
    if (await confirm.presentAlert()===0) await saveAndPreview(paramPair, paramDay);
    return;
  }
  const prev=getSavedPair(), curDay=getSavedDay(), menu=new Alert();
  menu.title='Widget Lịch học';
  menu.message=prev ? `Đã lưu ${prev.join(' + ')} · ${curDay==='tomorrow'?'Ngày mai':'Hôm nay'}` : 'Chọn lớp Khóa 43 và Khối 10 (hoặc chỉ Khóa 43).';
  menu.addAction('Chọn lớp'); menu.addAction('Dán mã thiết lập');
  menu.addAction(curDay==='tomorrow' ? 'Đổi sang xem Hôm nay' : 'Đổi sang xem Ngày mai');
  menu.addAction('Hướng dẫn tạo stack vuốt Hôm nay ↔ Ngày mai');
  if (prev) menu.addAction('Xem trước và cập nhật');
  menu.addCancelAction('Đóng');
  const action=await menu.presentSheet();
  if (action===0) {
    const k=await chooseClass('Chọn lớp Khóa 43',OPTIONS.k43); if (!k) return;
    const g=await chooseClass('Chọn lớp Khối 10',['Chỉ xem Khóa 43',...OPTIONS.grade10]); if (!g) return;
    await saveAndPreview(g==='Chỉ xem Khóa 43' ? [k] : [k,g], curDay);
  } else if(action===1) {
    const entry=new Alert(); entry.title='Nhập mã thiết lập'; entry.message='Ví dụ: 43H+10A12 hoặc 43H';
    entry.addTextField('43H+10A12',''); entry.addAction('Lưu'); entry.addCancelAction('Huỷ');
    if (await entry.presentAlert()!==0) return;
    const pair=parsePair(entry.textFieldValue(0));
    if (pair) await saveAndPreview(pair, curDay);
    else { const wrong=new Alert(); wrong.title='Mã chưa đúng'; wrong.message='Dùng lớp Khóa 43 (ví dụ 43H) hoặc ghép với 10A10–10A14 (ví dụ 43H+10A12).'; wrong.addAction('OK'); await wrong.presentAlert(); }
  } else if(action===2) {
    const nextDay = curDay === 'tomorrow' ? 'today' : 'tomorrow';
    saveDay(nextDay);
    if (prev) await saveAndPreview(prev, nextDay);
    else { const a=new Alert(); a.title='Đã đổi ngày xem'; a.message=`Widget sẽ hiển thị lịch ${nextDay==='tomorrow'?'Ngày mai':'Hôm nay'}.`; a.addAction('OK'); await a.presentAlert(); }
  } else if(action===3) {
    const guide=new Alert(); guide.title='Stack Hôm nay + Ngày mai';
    guide.message='1) Thêm widget Scriptable cỡ vừa, chọn script Lịch học hôm nay và để trống ô Parameter (hoặc nhập: today) → trang Hôm nay.\n2) Thêm widget Scriptable thứ hai, Sửa tiện ích → Script chọn Lịch học hôm nay, ô Parameter nhập: tomorrow\n3) Kéo một widget chồng lên widget kia để tạo stack.\n4) Vuốt qua lại trên stack để đổi Hôm nay ↔ Ngày mai. Hai trang độc lập, cùng dùng lớp đã lưu.';
    guide.addAction('Đã hiểu'); await guide.presentAlert();
  } else if(action===4 && prev) {
    const w=draw(prev,await loadFeed(),'medium',curDay); Script.setWidget(w); await w.presentMedium();
  }
}
if (config.runsInWidget) {
  const pair=parsePair(args.widgetParameter) || getSavedPair();
  const dayMode=parseParamDay();
  const result=pair ? await loadFeed() : {data:null,offline:false};
  Script.setWidget(draw(pair,result,config.widgetFamily || 'medium',dayMode));
} else {
  await runInApp();
}
Script.complete();
