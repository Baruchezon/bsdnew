/* NEXUS BH - client */
'use strict';
function releaseLabel(release) {
  if (!release || !release.updatedAt) return {version:'לא זמין',updated:'לא זמין'};
  const d = new Date(release.updatedAt);
  if (!Number.isFinite(d.getTime())) return {version:'לא זמין',updated:'לא זמין'};
  const date = d.toLocaleDateString('he-IL',{day:'2-digit',month:'2-digit',year:'numeric',timeZone:'Asia/Jerusalem'});
  const time = d.toLocaleTimeString('he-IL',{hour:'2-digit',minute:'2-digit',hour12:false,timeZone:'Asia/Jerusalem'});
  return {version:String(release.version||'לא זמין'),updated:date+' · '+time};
}
const S = { me: null, items: [], act: [], libCat: 'הכול', libQ: '', libDir: 'הכול', libTopic: 'הכול', libOrg: 'הכול', libType: 'הכול', libSort: 'date', libRange:'all', libFrom:'',libTo:'',libAuthor:'הכול',libUploader:'הכול',auditDays:7,auditUser:'', mailQ: '', mailDir: 'הכול', mailMode: 'threads', mailScroll: 0, mailTarget: null, askQ: '', calM: null };
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nl = (s) => esc(s).replace(/\n/g, '<br>');
const isAdmin = () => S.me && S.me.role === 'admin';
const byType = (t, all) => S.items.filter((i) => i.type === t && (all || !(i.data && i.data.archived)));
const get = (id) => S.items.find((i) => i.id === +id);
const byKey = (k) => S.items.find((i) => i.ext_key === k);
const D = (i) => i.data || {};
const parseDate = (s) => { if (!s) return null; const d = new Date(s); return isNaN(d) ? null : d; };
const fmtD = (s) => { const d = parseDate(s); return d ? d.toLocaleDateString('he-IL', { day: '2-digit', month: '2-digit', year: 'numeric' }) : (s || ''); };
const today = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
const daysTo = (s) => { const d = parseDate(s); if (!d) return null; const x = new Date(d); x.setHours(0, 0, 0, 0); return Math.round((x - today()) / 864e5); };
const ils = (n) => `<span dir="ltr">${n < 0 ? '-' : ''}${Math.round(Math.abs(n)).toLocaleString('en-US')}</span> ₪`;
const mil = (n) => `<span dir="ltr">${n < 0 ? '-' : ''}${(Math.abs(n) / 1e6).toFixed(2)}</span> מ' ₪`;
const intBadge = (i) => (i.visibility === 'internal' ? '<span class="badge-int">פרטי · מנהל בלבד</span>' : '');
const documentVisibility = i=>i.visibility==='internal'?'פרטי · מנהל בלבד':'משותף · למורשי המערכת בלבד';
const dm=i=>i.document_meta||{};
const entryTime=i=>dm(i).uploaded_at||dm(i).ingested_at||i.created_at||'';
function entryInfo(i){const m=dm(i);return (m.uploaded_at?'הועלה: '+fmtDT(m.uploaded_at):m.ingested_at?'נקלט: '+fmtDT(m.ingested_at):'מועד קליטה לא אומת');}
function ilDay(value){const d=parseDate(value);if(!d)return '';const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jerusalem',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(d);const getPart=t=>parts.find(x=>x.type===t)?.value;return getPart('year')+'-'+getPart('month')+'-'+getPart('day');}
function dateMatches(i, now=Date.now()){const v=entryTime(i),d=parseDate(v);if(S.libRange==='all')return true;if(!d)return false;if(S.libRange==='custom'){const day=ilDay(d);return (!S.libFrom||day>=S.libFrom)&&(!S.libTo||day<=S.libTo);}return +d<=now&&+d>=now-Number(S.libRange)*86400000;}
function docPeople(i){const m=dm(i),d=D(i);return '<div class="muted" style="font-size:.88rem">מחבר: '+esc(m.author||d.author||'לא אומת')+' · חתום: '+esc(m.signed_by||'לא אומת')+' · מעלה: '+esc(m.uploader||'לא אומת')+'<br>'+esc(entryInfo(i))+' · '+esc(documentVisibility(i))+'</div>';}
let activityTimer, lastInteraction=0, lastTouch=0;
function startActivity(){
  clearInterval(activityTimer);lastInteraction=Date.now();
  const seen=()=>{if(!document.hidden)lastInteraction=Date.now();};
  if(!startActivity.bound){for(const e of ['pointerdown','keydown','scroll','touchstart'])document.addEventListener(e,seen,{passive:true});startActivity.bound=true;}
  const send=kind=>{lastTouch=Date.now();api('/api/session/activity',{method:'POST',body:{kind}}).catch(()=>{});};
  send('visit');
  activityTimer=setInterval(()=>{const n=Date.now();if(!document.hidden&&n-lastInteraction<=75000&&n-lastTouch>=60000)send('active');},60000);
}

const list = (arr) => (arr && arr.length ? '<ul>' + arr.map((x) => '<li>' + nl(x) + '</li>').join('') + '</ul>' : '');

async function api(path, opt = {}) {
  const r = await fetch(path, { credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, ...opt, body: opt.body ? JSON.stringify(opt.body) : undefined });
  if (r.status === 401) { showLogin(); throw new Error('auth'); }
  if (!r.ok) throw new Error('api ' + r.status);
  return r.json();
}
function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.remove('hidden'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.add('hidden'), 2600); }
let G_ID = null, G_READY = false;
async function gInit() {
  if (G_READY) return;
  if (G_ID === null) { try { G_ID = (await (await fetch('/api/login/config')).json()).googleClientId || ''; } catch (e) { G_ID = ''; } }
  if (!G_ID) throw new Error('not_ready');
  for (let i = 0; i < 80 && !(window.google && google.accounts && google.accounts.id); i++) await new Promise((r) => setTimeout(r, 100));
  if (!(window.google && google.accounts && google.accounts.id)) throw new Error('no_gsi');
  google.accounts.id.initialize({ client_id: G_ID, callback: onGoogleCred, ux_mode: 'popup' });
  G_READY = true;
}
// Shows Google's own sign-in button in place of the placeholder as soon as the login screen opens.
async function gRender() {
  $('#lErr').textContent = '';
  try { await gInit(); } catch (e) { $('#lErr').textContent = e.message === 'not_ready' ? 'הכניסה עם Google עוד לא הופעלה. פנו לברוך.' : 'לא הצלחנו לטעון את Google. רעננו את הדף ונסו שוב.'; return; }
  const box = $('#gBox'); const w = Math.min(320, Math.max(220, box.clientWidth || 300));
  google.accounts.id.renderButton(box, { theme: 'outline', size: 'large', shape: 'pill', text: 'signin_with', locale: 'he', width: w });
}
function googleLogin() { gRender(); }
async function onGoogleCred(resp) {
  const r = await fetch('/api/login/google', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ credential: resp.credential }) });
  if (r.ok) { $('#login').classList.add('hidden'); boot(); return; }
  const j = await r.json().catch(() => ({}));
  $('#lErr').textContent = j.error === 'not_allowed' ? `לחשבון ${j.email} אין הרשאה למערכת. פנו לברוך.` : 'הכניסה נכשלה. נסו שוב.';
}
function showLogin() { $('#login').classList.remove('hidden'); $('#app').classList.add('hidden'); gRender(); }

async function load() {
  S.items = await api('/api/items');
  try { S.act = await api('/api/activity'); } catch (e) { S.act = []; }
}

async function boot() {
  try { S.me = await api('/api/me'); } catch (e) { return; }
  $('#app').classList.remove('hidden');
  $('#who').textContent = S.me.name + (isAdmin() ? ' · סופר-אדמין' : '');
  const rel = releaseLabel(S.me.release);
  $('#hver').innerHTML = `<b>גרסה ${esc(rel.version)}</b><small>עודכן ${esc(rel.updated)}</small>`;
  $('#brandLink').onclick = (e) => { e.preventDefault(); if ((location.hash.slice(1) || 'home') === 'home') route(); else location.hash = 'home'; };
  startClock();
  setTimeout(checkNews, 600); setInterval(() => { if (!document.hidden && $('#modal').classList.contains('hidden')) checkNews(); }, 10 * 60 * 1000);
  $('#menuBtn').onclick = () => $('#side').classList.toggle('open');
  $('#addBtn').onclick = () => openAdd();
  $('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); });
  if (isAdmin()) $('#side').insertAdjacentHTML('beforeend', '');
  if (isAdmin()&&!document.querySelector('[data-r=users]')) document.querySelector('.side-foot').insertAdjacentHTML('beforebegin', '<a href="#users" data-r="users"><i><svg class="ni"><use href="#i-users"/></svg></i>משתמשים</a><a href="#audit" data-r="audit"><i><svg class="ni"><use href="#i-clock"/></svg></i>פעילות משתמשים</a>');
  startActivity();
  await load();
  window.addEventListener('hashchange', route);
  route();
}

/* ---------- header clock ---------- */
function startClock() {
  const tick = () => {
    const n = new Date();
    const t = n.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Jerusalem' });
    const d = n.toLocaleDateString('he-IL', { weekday: 'short', day: 'numeric', month: 'numeric', timeZone: 'Asia/Jerusalem' });
    const a = $('#hclockT'), b = $('#hclockD'); if (a && a.textContent !== t) a.textContent = t; if (b && b.textContent !== d) b.textContent = d;
  };
  tick(); clearInterval(startClock.t); startClock.t = setInterval(tick, 10000);
}

/* ---------- router ---------- */
const ROUTES = {
  home: vHome, alerts: vAlerts, library: vLibrary, doc: vDoc, mail: vMail, mailt: vMailThread, zvi: vZvi, meetings: vMeetings, meeting: vMeeting,
  tasks: vTasks, compare: vCompare, cmp: vCmp, calc: vCalc, advice: vAdvice, timeline: vTimeline, contacts: vContacts, guide: vGuide, users: vUsers, audit: vAudit, ask: vAsk, calendar: vCalendar, task: vTask,
};
function route() {
  const [r, id] = (location.hash.slice(1) || 'home').split('/');
  const fn = ROUTES[r] || vHome;
  document.querySelectorAll('.side a').forEach((a) => a.classList.toggle('on', a.dataset.r === r || (r === 'doc' && a.dataset.r === 'library') || (r === 'mailt' && a.dataset.r === 'mail') || (r === 'meeting' && a.dataset.r === 'meetings') || (r === 'task' && a.dataset.r === 'tasks') || (r === 'cmp' && a.dataset.r === 'compare')));
  $('#side').classList.remove('open');
  const ac = activeAlerts().filter((a) => D(a).level === 'red').length;
  $('#alertCount').textContent = ac ? ac : '';
  $('#view').innerHTML = fn(id) || '';
  window.scrollTo(0, 0);
  if (fn.after) fn.after(id);
}

/* ---------- helpers ---------- */
function hrefOf(it) { return '#' + ({ meeting: 'meeting', comparison: 'cmp', document: 'doc', email: 'mailt' }[it.type] || 'doc') + '/' + it.id; }
function refLink(k) { const it = k && byKey(k); return it ? ` <a href="${hrefOf(it)}" onclick="event.stopPropagation()">פתיחה ←</a>` : ''; }
function activeAlerts() { return byType('alert').filter((a) => D(a).status !== 'טופל').sort((a, b) => lvl(D(a).level) - lvl(D(b).level)); }
const lvl = (l) => ({ red: 0, orange: 1, blue: 2 }[l] ?? 3);
function alertHtml(a) {
  const d = D(a);
  return `<div class="alert ${esc(d.level)} ${d.status === 'טופל' ? 'done' : ''}"><span class="dot"></span><div class="sp"><b>${esc(d.title)} ${intBadge(a)}</b>
  <div>${nl(d.body)}</div>${d.action ? `<div class="muted" style="margin-top:4px">מה עושים: ${nl(d.action)}</div>` : ''}
  ${d.due ? `<span class="tag ${daysTo(d.due) < 0 ? 'red' : 'gray'}">${daysTo(d.due) < 0 ? 'עבר' : 'עד'} ${fmtD(d.due)}</span>` : ''}${refLink(d.ref)}</div>
  <button class="btn sm ghost" onclick="toggleAlert(${a.id})">${d.status === 'טופל' ? 'החזר' : 'טופל ✓'}</button></div>`;
}
async function toggleAlert(id) { const a = get(id); const st = D(a).status === 'טופל' ? 'פתוח' : 'טופל'; await save(id, { status: st }); toast(st === 'טופל' ? 'סומן כטופל' : 'הוחזר'); }
async function save(id, data, extra = {}) { const r = await api('/api/items/' + id, { method: 'PUT', body: { data, ...extra } }); const i = S.items.findIndex((x) => x.id === id); if (i >= 0) S.items[i] = { ...S.items[i], ...r }; route(); }
function upcomingMeetings() { return byType('meeting').filter((m) => (daysTo(D(m).date) ?? -1) >= 0).sort((a, b) => parseDate(D(a).date) - parseDate(D(b).date)); }
function sortDate(arr) { return arr.sort((a, b) => (parseDate(D(b).date) || 0) - (parseDate(D(a).date) || 0)); }
function docRow(i) {
  const d = D(i);
  return `<div class="row card click" style="margin-bottom:8px" onclick="location.hash='doc/${i.id}'"><div class="date">${fmtD(entryTime(i))||"לא אומת"}</div><div class="body">
  <b>${esc(d.title)} ${intBadge(i)}</b>${docPeople(i)}${d.author ? `<div style="font-size:.85rem">✍ ${esc(d.author)}${d.recipients ? ' ← אל: ' + esc(d.recipients) : ''}</div>` : ''}<div class="muted">${esc(d.purpose || (d.summary ? d.summary.split('\n')[0].slice(0, 190) : ''))}</div>
  <div style="margin-top:5px">${d.doc_type ? `<span class="tag gray">${esc(d.doc_type)}</span>` : ''}<span class="tag">${esc(d.category)}</span>${(d.topics || []).slice(0, 3).map((t) => `<span class="tag green">${esc(t)}</span>`).join('')}${d.direction ? `<span class="tag ${d.direction === 'התקבל' ? 'orange' : d.direction === 'נשלח' ? 'green' : 'gray'}">${esc(d.direction)}</span>` : ''}${d.from ? `<span class="tag gray">${esc(d.from)}</span>` : ''}${i.comments ? `<span class="tag">💬 ${i.comments}</span>` : ''}</div></div></div>`;
}

/* ---------- views ---------- */
const SV = (k) => `<svg><use href="#i-${k}"/></svg>`;
const HE_DAYS = ['א\'', 'ב\'', 'ג\'', 'ד\'', 'ה\'', 'ו\'', 'ש\''];
function chanceW(s) { s = String(s || ''); return /נמוך מאוד/.test(s) ? 15 : /בינוני-גבוה|בינוני גבוה/.test(s) ? 65 : /נמוך-בינוני/.test(s) ? 40 : /גבוה/.test(s) ? 85 : /בינוני/.test(s) ? 50 : /נמוך/.test(s) ? 25 : 0; }
const LVC = { red: 'var(--db-red)', orange: 'var(--db-org)', blue: 'var(--db-blue)', green: 'var(--db-grn)' };
function vHome() {
  const now = new Date(), hr = now.getHours();
  const hi = hr < 12 ? 'בוקר טוב' : hr < 17 ? 'צהריים טובים' : hr < 21 ? 'ערב טוב' : 'לילה טוב';
  const up = upcomingMeetings()[0];
  const al = activeAlerts();
  const open = byType('task').filter((t) => D(t).status !== 'הושלם');
  const kp = (byKey('set-kpis') && D(byKey('set-kpis')).kpis) || [];
  const sync = byKey('set-sync') && D(byKey('set-sync')).last;
  const docs = byType('document');
  const pos = byKey('c-positions'); const gaps = pos ? (D(pos).rows || []).filter((r) => r._hl).length : 0;
  const tiles = [
    ['ask', 'chat', 'שאל את NEXUS', 'תשובה מהחומר', 1], ['!sync', 'refresh', 'עדכון קבצים', syncLabel()], ['tasks', 'check', 'משימות', open.length + ' פתוחות'],
    ['+meeting', 'clock', '＋ פגישה', 'עם דף הכנה'], ['calendar', 'cal', 'יומן', now.toLocaleDateString('he-IL', { month: 'long', year: 'numeric' })],
    ['library', 'lib', 'ספריית מסמכים', docs.length + ' מקוטלגים'], ['zvi', 'hand', 'חדר המו"מ · צבי', gaps ? gaps + ' פערים פתוחים' : 'עמדות הצדדים', 1],
    ['calc', 'calc', 'מחשבון "מה אם"', 'דמי קליטה, אחוזים'], ['compare', 'scale', 'השוואות', byType('comparison').length + ' טבלאות'],
    ['mail', 'mail', 'התכתבויות מייל', mailStats()], ['alerts', 'bell', 'התראות', al.length + ' פתוחות'],
    ...(isAdmin() ? [['users', 'users', 'משתמשים', 'מי יכול להיכנס']] : [])];
  let h = `<div class="db-hello"><h1>${hi} ${esc(S.me.name.split(' ')[0])}</h1><span class="db-d">${now.toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</span>
    ${sync ? `<span class="db-sync">● עודכן ${new Date(sync).toLocaleDateString('he-IL') === now.toLocaleDateString('he-IL') ? 'היום' : new Date(sync).toLocaleDateString('he-IL')} ${new Date(sync).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' })}</span>` : ''}</div>
  <form class="askbox" onsubmit="event.preventDefault();S.askQ=this.q.value;location.hash='ask'"><input name="q" placeholder="שאלו כל שאלה: מה צבי רוצה? כמה עולה הציוד? מה סוכם בזום?"><button class="btn gold">שאל</button></form>
  <div class="db-tiles">${tiles.map(([r, k, t, s, g]) => `<a class="db-tile${g ? ' g' : ''}" href="#" onclick="event.preventDefault();${r[0] === '+' ? `openAdd('${r.slice(1)}')` : r[0] === '!' ? 'requestSync()' : `location.hash='${r}'`}"><span class="db-ic">${SV(k)}</span><b>${t}</b><small>${esc(s)}</small></a>`).join('')}</div>`;
  if (up) {
    const d = D(up), n = daysTo(d.date), p = d.prep || {};
    const md = parseDate(d.date);
    const pre = byType('task').filter((t) => { const dd = parseDate(D(t).due); return dd && dd <= md && (md - dd) / 864e5 <= 14; });
    const preOpen = pre.filter((t) => D(t).status !== 'הושלם').length;
    const prepParts = ['goal', 'open_with', 'offer', 'redlines', 'dont_say', 'questions', 'our_cards', 'their_cards', 'bring', 'after', 'chances'];
    const filled = prepParts.filter((k) => p[k] && (!Array.isArray(p[k]) || p[k].length)).length;
    const prepPct = Math.round((filled / prepParts.length) * 70 + (pre.length ? (1 - preOpen / pre.length) * 30 : 30));
    const cs = p.chances ? String(p.chances.score || '').split(/[·:]/)[0].trim() : '';
    h += `<div class="db-meet" style="padding:10px 16px;gap:12px;margin-bottom:12px;border-radius:16px"><div class="db-cd" style="min-width:70px;padding-inline-end:10px"><b style="font-size:2.15rem">${n === 0 ? 'היום' : n}</b><div>${n === 0 ? '' : n === 1 ? 'יום לפגישה' : 'ימים לפגישה'}</div></div>
    <div class="db-mi"><h2 style="margin-bottom:2px">${esc(d.title)}</h2><div class="db-m">יום ${HE_DAYS[md.getDay()]} ${fmtD(d.date)} · ${esc(d.time || '')} · מיקום: ${esc(d.place || 'טרם נקבע')}</div>
    <div class="db-bars" style="margin-top:6px;gap:10px"><div>הכנה מוכנה: ${prepPct}%<span class="db-t"><i style="width:${prepPct}%"></i></span></div>
    ${cs ? `<div>סיכויים: ${esc(cs)}<span class="db-t"><i style="width:${chanceW(cs)}%"></i></span></div>` : ''}
    <div>${preOpen ? preOpen + ' משימות פתוחות לפני הפגישה' : 'כל המשימות לפני הפגישה בוצעו'}<span class="db-t"><i style="width:${pre.length ? Math.round(100 * (1 - preOpen / pre.length)) : 100}%;background:${preOpen ? '#ff9f5a' : '#5fd39a'}"></i></span></div></div></div>
    <a class="db-go" style="padding:6px 12px" href="#meeting/${up.id}">לדף ההכנה ←</a></div>`;
  }
  const kst = (k) => { const t = (k.note || '') + ' ' + (k.status || ''); return k.state || (/פג|פגה|התוקף פג/.test(t) ? 'r' : /דיבר|לא סגור|להחלטה|בפנייה|הכסף מגיע/.test(t) ? 'o' : 'g'); };
  const KST = { g: 'תקין', o: 'להחלטה', r: 'פג תוקף' };
  h += `<div class="db-kpis">${kp.map((k) => { const st = kst(k); return `<div class="db-kpi ${st}"><span class="db-st ${st}">${esc(k.badge || KST[st])}</span><span>${esc(k.label)}</span><b>${esc(k.value)}</b><small>${esc(k.note || '')}</small></div>`; }).join('')}</div>`;
  const stg = byKey('set-stages');
  if (stg) h += `<div class="card db-card"><h3>התקדמות העסקה<span class="sp"></span>${isAdmin() ? '<a href="#" onclick="event.preventDefault();editStages()">עדכון</a> · ' : ''}<a href="#zvi">לחדר המו"מ ←</a></h3>
    <div class="db-stages">${(D(stg).stages || []).map((x) => `<div class="db-stg"><b>${esc(x.name)}</b><span class="db-p"><i style="width:${+x.pct || 0}%;background:${LVC[x.level] || LVC.orange}"></i></span><small>${esc(x.note || '')}</small></div>`).join('')}</div></div>`;
  // week
  const start = new Date(); start.setHours(0, 0, 0, 0); const end = new Date(start); end.setDate(end.getDate() + 8);
  const ev = [];
  byType('meeting').forEach((m) => { const dd = parseDate(D(m).date); if (dd && dd >= start && dd < end) ev.push({ d: dd, k: 'm', i: m }); });
  open.forEach((t) => { const dd = parseDate(D(t).due); if (dd && dd < end) ev.push({ d: dd < start ? start : dd, k: 't', i: t, late: dd < start }); });
  ev.sort((x, y) => x.d - y.d || (x.k === 'm' ? -1 : 1));
  let wk = '', last = '';
  ev.forEach((e) => {
    const key = e.d.toDateString();
    if (key !== last) { last = key; wk += `<div class="db-day">${e.d.toDateString() === start.toDateString() ? 'היום · ' : ''}${HE_DAYS[e.d.getDay()]}' ${e.d.getDate()}.${e.d.getMonth() + 1}</div>`.replace("''", "'"); }
    const d = D(e.i);
    wk += e.k === 'm' ? `<a class="db-it" href="#meeting/${e.i.id}"><span class="db-dot" style="background:var(--navy)"></span><b>${esc(d.time ? d.time.split(/[–-]/)[0] + ' ' : '')}${esc(d.title)}</b><span class="db-w">פגישה</span></a>`
      : `<div class="db-it"><input type="checkbox" class="db-chk" title="בוצע" onchange="toggleTask(${e.i.id})"><span class="db-dot" style="background:${e.late ? 'var(--db-red)' : 'var(--db-org)'}"></span><span>${esc(d.title)}${e.late ? ' <span class="db-late">באיחור</span>' : ''}</span><span class="db-w">${esc((d.owner || '').split(' ')[0])}${d.status === 'בטיפול' ? ' · בטיפול' : ''}</span></div>`;
  });
  const recent = sortDate(docs.slice()).slice(0, 5);
  h += `<div class="db-grid"><div class="db-col">
    <div class="card db-card"><h3>השבוע שלי<span class="sp"></span><a href="#calendar">ליומן ←</a></h3>${wk || '<div class="empty">אין פגישות או משימות לשבוע הקרוב</div>'}</div>
    <div class="card db-card"><h3>התראות דחופות<span class="sp"></span><a href="#alerts">כל ה-${al.length} ←</a></h3>${al.slice(0, 4).map((x) => `<a class="db-it" href="#alerts"><span class="db-dot" style="background:${LVC[D(x).level] || LVC.blue}"></span><span>${esc(D(x).title)}</span><span class="db-w">${{ red: 'אדום', orange: 'כתום', blue: 'כחול' }[D(x).level] || ''}</span></a>`).join('') || '<div class="empty">אין התראות פתוחות</div>'}</div>
  </div><div class="db-col">
    <div class="card db-card"><h3>מסמכים אחרונים<span class="sp"></span><a href="#library">לספרייה ←</a></h3>${recent.map((i) => { const d = D(i); return `<a class="db-doc" href="#doc/${i.id}"><span class="db-ti">${SV('doc')}</span><span><b>${esc(d.title)} ${intBadge(i)}</b><small>${esc((d.author || d.from || '').split(',')[0])} · ${fmtD(d.date)}</small>${d.doc_type ? `<span class="db-tag">${esc(d.doc_type)}</span>` : ''}</span></a>`; }).join('')}</div>
    <div class="card db-card"><h3>פעילות אחרונה</h3>${S.act.slice(0, 6).map((x) => `<div class="db-act"><b>${esc(x.who)}</b> ${esc(x.what)}<small>${new Date(x.at).toLocaleDateString('he-IL') === now.toLocaleDateString('he-IL') ? 'היום ' + new Date(x.at).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' }) : new Date(x.at).toLocaleDateString('he-IL')}</small></div>`).join('') || '<div class="empty">עוד אין פעילות</div>'}</div>
  </div></div>`;
  return h;
}
async function editStages() {
  const it = byKey('set-stages'); if (!it) return; const st = JSON.parse(JSON.stringify(D(it).stages || []));
  $('#modalBox').innerHTML = `<h2>עדכון התקדמות העסקה</h2>${st.map((x, k) => `<div class="db-ed"><b>${esc(x.name)}</b><input type="range" min="0" max="100" step="5" value="${+x.pct || 0}" id="sp${k}" oninput="this.nextElementSibling.textContent=this.value+'%'"><span>${+x.pct || 0}%</span>
    <select id="sl${k}">${[['green', 'ירוק – מתקדם'], ['orange', 'כתום – פתוח'], ['red', 'אדום – תקוע']].map(([v, l]) => `<option value="${v}" ${x.level === v ? 'selected' : ''}>${l}</option>`).join('')}</select><input id="sn${k}" value="${esc(x.note || '')}" placeholder="הערה קצרה"></div>`).join('')}
    <div class="flex" style="margin-top:12px"><button class="btn gold" onclick="saveStages()">שמירה</button><button class="btn ghost" onclick="closeModal()">ביטול</button></div>`;
  $('#modal').classList.remove('hidden');
}
async function saveStages() {
  const it = byKey('set-stages'); const st = (D(it).stages || []).map((x, k) => ({ ...x, pct: +$('#sp' + k).value, level: $('#sl' + k).value, note: $('#sn' + k).value }));
  closeModal(); await save(it.id, { stages: st }); toast('נשמר');
}

function syncLabel() {
  const rq = byKey('set-sync-req'), sy = byKey('set-sync');
  const last = sy && D(sy).last ? new Date(D(sy).last) : null;
  if (rq && D(rq).status === 'ממתין' && (!last || new Date(D(rq).requested_at) > last)) return 'העדכון יתחיל ' + nextSyncText(new Date(D(rq).requested_at));
  if (rq && D(rq).status === 'מעדכן') return 'מעדכן עכשיו…';
  return last ? 'עודכן ' + (last.toDateString() === new Date().toDateString() ? 'היום ' : last.toLocaleDateString('he-IL') + ' ') + last.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' }) : 'לחצו לעדכון';
}
async function requestSync() {
  if (!confirm('לבדוק עכשיו קבצים חדשים בדרייב, מיילים חדשים ופגישות ביומן, ולעדכן את NEXUS BH?')) return;
  await api('/api/sync-request', { method: 'POST' }); await load(); route();
  toast('הבקשה נקלטה. העדכון יתחיל ' + nextSyncText(new Date()) + '.');
}

/* ---------- tasks ---------- */
S.tTab = 'open'; S.tOwner = 'הכול'; S.tWhen = 'הכול';
let USERS = null;
async function loadUsers() { if (!USERS) { try { USERS = await api('/api/users'); } catch (e) { USERS = []; } } return USERS; }
function ownerOptions(cur) {
  const names = [...new Set([...(USERS || []), 'ברוך איזון', 'איתן בר הדס', 'אסף בר הדס', ...byType('task', 1).map((t) => D(t).owner).filter(Boolean)])];
  return names.map((n) => `<option ${n === cur ? 'selected' : ''}>${esc(n)}</option>`).join('');
}
function vTasks(tab) {
  if (tab) S.tTab = tab;
  const all = byType('task', 1);
  const arch = all.filter((t) => D(t).archived);
  const live = all.filter((t) => !D(t).archived);
  const now = new Date(); now.setHours(0, 0, 0, 0); const wk = new Date(now); wk.setDate(wk.getDate() + 7);
  let list = S.tTab === 'archive' ? arch : S.tTab === 'done' ? live.filter((t) => D(t).status === 'הושלם') : live.filter((t) => D(t).status !== 'הושלם');
  if (S.tOwner !== 'הכול') list = list.filter((t) => D(t).owner === S.tOwner);
  if (S.tWhen === 'late') list = list.filter((t) => { const d = parseDate(D(t).due); return d && d < now; });
  if (S.tWhen === 'week') list = list.filter((t) => { const d = parseDate(D(t).due); return d && d < wk; });
  list.sort((a, b) => (parseDate(D(a).due) || 9e15) - (parseDate(D(b).due) || 9e15));
  const owners = [...new Set(live.map((t) => D(t).owner).filter(Boolean))];
  const cnt = { open: live.filter((t) => D(t).status !== 'הושלם').length, done: live.filter((t) => D(t).status === 'הושלם').length, archive: arch.length, q: byType('question').filter((x) => D(x).status !== 'נסגר').length };
  const tabs = [['open', 'פתוחות'], ['done', 'הושלמו'], ['q', 'שאלות פתוחות']].concat(isAdmin() ? [['archive', 'ארכיון']] : []);
  let h = `<div class="flex"><h1>משימות</h1><span class="sp"></span><button class="btn gold" onclick="openAdd('task')">＋ משימה חדשה</button></div>
  <div class="chips">${tabs.map(([k, l]) => `<button class="chip ${S.tTab === k ? 'on' : ''}" onclick="location.hash='tasks/${k}'">${l}<b>${cnt[k]}</b></button>`).join('')}</div>`;
  if (S.tTab === 'q') {
    const qs = byType('question');
    return h + `<div class="card"><div class="flex"><h3 style="margin:0">שאלות פתוחות שצריך לסגור</h3><span class="sp"></span><button class="btn ghost sm" onclick="openAdd('question')">＋ שאלה</button></div>${qs.map((x) => `<div class="task ${D(x).status === 'נסגר' ? 'done' : ''}"><input type="checkbox" ${D(x).status === 'נסגר' ? 'checked' : ''} onchange="toggleQ(${x.id})"><div><div class="t">${esc(D(x).title)} ${intBadge(x)}</div><div class="muted">${esc(D(x).area || '')}${D(x).context ? ' · ' + nl(D(x).context) : ''}</div></div></div>`).join('')}</div>`;
  }
  h += `<div class="selrow"><select onchange="S.tOwner=this.value;route()"><option value="הכול">אחראי: כולם</option>${owners.map((o) => `<option ${S.tOwner === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>
  <select onchange="S.tWhen=this.value;route()">${[['הכול', 'מועד: הכול'], ['week', 'השבוע'], ['late', 'באיחור']].map(([v, l]) => `<option value="${v}" ${S.tWhen === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
  <p class="muted">${list.length} משימות · לחיצה על משימה פותחת את כל הפרטים</p>
  <div class="card tlist">${list.map((t) => { const d = D(t), n = daysTo(d.due), done = d.status === 'הושלם';
    return `<div class="trow ${done ? 'done' : ''}" onclick="location.hash='task/${t.id}'">${S.tTab === 'archive' ? '' : `<input type="checkbox" ${done ? 'checked' : ''} onclick="event.stopPropagation()" onchange="toggleTask(${t.id})" title="בוצע">`}
      <div class="sp"><div class="t">${esc(d.title)} ${intBadge(t)}</div><div class="muted">${d.source ? 'מקור: ' + esc(d.source) : ''}</div></div>
      <span class="towner">${esc(d.owner || '—')}</span><span class="tdue ${!done && n < 0 ? 'neg' : ''}">${d.due ? (n < 0 && !done ? 'באיחור · ' : '') + fmtD(d.due) : '—'}</span>
      <span class="tag ${done ? 'green' : d.status === 'בטיפול' ? 'orange' : 'gray'}">${esc(S.tTab === 'archive' ? 'בארכיון' : d.status || 'פתוח')}</span><span class="tgo">←</span></div>`; }).join('') || '<div class="empty">אין משימות ברשימה הזו</div>'}</div>`;
  return h;
}
function vTask(id) {
  const t = get(id); if (!t || t.type !== 'task') return '<div class="empty">המשימה לא נמצאה</div>';
  const d = D(t), n = daysTo(d.due), arch = !!d.archived;
  return `<a href="#tasks" class="muted">→ חזרה למשימות</a><div class="card" style="margin-top:8px">
  <div class="flex"><h1 style="margin:0">${esc(d.title)} ${intBadge(t)}</h1><span class="sp"></span>${arch ? '<span class="tag red">בארכיון</span>' : ''}</div>
  <div class="catalog" style="margin-top:12px"><div><span>אחראי לטיפול</span><b><select id="tkOwner" ${arch ? 'disabled' : ''}>${ownerOptions(d.owner)}</select></b></div>
  <div><span>מצב</span><b><select id="tkStatus" ${arch ? 'disabled' : ''}>${['פתוח', 'בטיפול', 'הושלם'].map((s) => `<option ${(d.status || 'פתוח') === s ? 'selected' : ''}>${s}</option>`).join('')}</select></b></div>
  <div><span>עד מתי</span><b><input type="date" id="tkDue" value="${esc(d.due || '')}" ${arch ? 'disabled' : ''}>${d.due && n < 0 && d.status !== 'הושלם' ? ' <span class="neg">באיחור</span>' : ''}</b></div>
  <div style="grid-column:1/-1"><span>מה צריך לעשות</span><b><input id="tkTitle" value="${esc(d.title)}" ${arch ? 'disabled' : ''} style="width:100%"></b></div>
  <div style="grid-column:1/-1"><span>הערות</span><b><textarea id="tkNote" rows="3" style="width:100%" ${arch ? 'disabled' : ''}>${esc(d.note || '')}</textarea></b></div>
  ${d.source ? `<div style="grid-column:1/-1"><span>מקור</span><b>${esc(d.source)}${d.ref ? refLink(d.ref) : ''}</b></div>` : ''}
  <div><span>נוצרה</span><b>${new Date(t.created_at).toLocaleDateString('he-IL')} · ${esc(t.created_by || '')}</b></div><div><span>עודכנה</span><b>${new Date(t.updated_at).toLocaleString('he-IL')}</b></div></div>
  <div class="flex" style="margin-top:12px">${arch ? (isAdmin() ? `<button class="btn" onclick="restoreTask(${t.id})">שחזור מהארכיון</button><button class="btn ghost" style="color:var(--db-red)" onclick="purgeTask(${t.id})">מחיקה לצמיתות</button>` : '')
    : `<button class="btn gold" onclick="saveTask(${t.id})">שמירה</button>${d.status !== 'הושלם' ? `<button class="btn" onclick="saveTask(${t.id},'הושלם')">✓ סימון כבוצע</button>` : ''}${isAdmin() ? `<span class="sp"></span><button class="btn ghost" onclick="archiveTask(${t.id})">מחיקה (העברה לארכיון)</button>` : ''}`}</div>
  ${commentsBox(t)}</div>`;
}
vTask.after = async (id) => { loadComments(id); if (!USERS) { await loadUsers(); const el = $('#tkOwner'); if (el) el.innerHTML = ownerOptions(D(get(id)).owner); } };
async function saveTask(id, st) {
  const prev = D(get(id)).owner;
  const data = { title: $('#tkTitle').value.trim(), owner: $('#tkOwner').value, status: st || $('#tkStatus').value, due: $('#tkDue').value, note: $('#tkNote').value };
  await save(id, data); toast(prev !== data.owner ? 'הועבר לטיפול ' + data.owner : 'נשמר');
}
async function archiveTask(id) { if (!confirm('להעביר את המשימה לארכיון? אפשר לשחזר אותה משם.')) return; await save(id, { archived: true, archived_at: new Date().toISOString() }); location.hash = 'tasks'; toast('הועבר לארכיון'); }
async function restoreTask(id) { await save(id, { archived: false }); toast('שוחזר'); }
async function purgeTask(id) { if (!confirm('למחוק לצמיתות? אי אפשר יהיה לשחזר.')) return; await api('/api/items/' + id, { method: 'DELETE' }); await load(); location.hash = 'tasks/archive'; toast('נמחק לצמיתות'); }

function vAlerts() {
  const all = byType('alert').slice().sort((a, b) => (D(a).status === 'טופל') - (D(b).status === 'טופל') || lvl(D(a).level) - lvl(D(b).level));
  return `<h1>התראות</h1><p class="muted">אדום = דחוף או סיכון כספי · כתום = חשוב לטפל לפני הפגישה הבאה · כחול = לידיעה ולבדיקה</p>${all.map(alertHtml).join('') || '<div class="empty">אין התראות</div>'}`;
}

function vLibrary() {
  const docs = byType('document');
  const cnt = (f) => { const m = {}; docs.forEach((d) => [].concat(f(D(d)) || []).forEach((v) => { if (v) m[v] = (m[v] || 0) + 1; })); return m; };
  const cats = cnt((d) => d.category), topics = cnt((d) => d.topics), orgs = cnt((d) => d.org), types = cnt((d) => d.doc_type);
  const authors=Object.create(null),uploaders=Object.create(null);for(const i of docs){const a=dm(i).author||D(i).author||'לא אומת', u=dm(i).uploader||'לא אומת';authors[a]=(authors[a]||0)+1;uploaders[u]=(uploaders[u]||0)+1;}
  const order = (byKey('set-cats') && D(byKey('set-cats')).order) || Object.keys(cats);
  const q = S.libQ.trim();
  let f = docs.filter((d) => { const x = D(d); return (S.libCat === 'הכול' || x.category === S.libCat) && (S.libDir === 'הכול' || x.direction === S.libDir)
    && (S.libTopic === 'הכול' || (x.topics || []).includes(S.libTopic)) && (S.libOrg === 'הכול' || x.org === S.libOrg) && (S.libType === 'הכול' || x.doc_type === S.libType) && (S.libAuthor==='הכול'||(dm(d).author||x.author||'לא אומת')===S.libAuthor) && (S.libUploader==='הכול'||(dm(d).uploader||'לא אומת')===S.libUploader) && dateMatches(d); });
  const SR = q && S.sr && S.sr.q === q ? S.sr : null;
  if (q) { if (SR) { const m = new Map(SR.results.map((r, k) => [r.id, k])); f = f.filter((d) => m.has(d.id)); f.sort((x, y) => m.get(x.id) - m.get(y.id)); } else f = []; }
  if (!q) { if (S.libSort === 'date') f.sort((a,b)=>(parseDate(entryTime(b))||0)-(parseDate(entryTime(a))||0)); else f.sort((a, b) => String(D(a).title).localeCompare(String(D(b).title), 'he')); }
  const sel = (key, label, m) => `<select onchange="S.${key}=this.value;route()"><option value="הכול">${label}: הכול</option>${Object.entries(m).sort((a, b) => b[1] - a[1]).map(([k, n]) => `<option ${S[key] === k ? 'selected' : ''} value="${esc(k)}">${esc(k)} (${n})</option>`).join('')}</select>`;
  const anyF = S.libCat !== 'הכול' || S.libDir !== 'הכול' || S.libTopic !== 'הכול' || S.libOrg !== 'הכול' || S.libType !== 'הכול' || S.libAuthor!=='הכול'||S.libUploader!=='הכול'||S.libRange!=='all'||q;
  return `<h1>ספריית מסמכים</h1><p class="muted">${docs.length} מסמכים, מקוטלגים לפי סוג, נושא, מי כתב, למי ולמה. לחיצה על מסמך פותחת אותו בפורמט קבוע.</p>
  <div class="flex"><input class="search" placeholder='חיפוש בכל הטקסט של כל המסמכים: מילה, שם, מספר, או צירוף מדויק במירכאות "דמי קליטה"' value="${esc(S.libQ)}" oninput="S.libQ=this.value;clearTimeout(window._lq);window._lq=setTimeout(()=>{route();const s=document.querySelector('.search');s.focus();s.setSelectionRange(s.value.length,s.value.length)},350)">
  ${anyF ? `<button class="btn ghost sm" onclick="S.libCat=S.libDir=S.libTopic=S.libOrg=S.libType='הכול';S.libQ='';S.libRange='all';S.libFrom=S.libTo='';S.libAuthor=S.libUploader='הכול';route()">ניקוי סינון</button>` : ''}</div>
  <div class="chips">${['הכול', ...order.filter((c) => cats[c])].map((c) => `<button class="chip ${S.libCat === c ? 'on' : ''}" onclick="S.libCat='${esc(c)}';route()">${esc(c)}<b>${c === 'הכול' ? docs.length : cats[c]}</b></button>`).join('')}</div>
  <div class="chips" aria-label="תקופת העלאה או קליטה">${[['all','כל התקופות'],['1','24 שעות'],['3','3 ימים'],['7','שבוע'],['30','חודש'],['custom','טווח מותאם']].map(([v,l])=>`<button class="chip ${S.libRange===v?'on':''}" onclick="S.libRange='${v}';route()">${l}</button>`).join('')}</div>
  ${S.libRange==='custom'?`<div class="selrow"><label>מתאריך <input type="date" value="${esc(S.libFrom)}" onchange="S.libFrom=this.value;route()"></label><label>עד תאריך <input type="date" value="${esc(S.libTo)}" onchange="S.libTo=this.value;route()"></label></div>`:''}
  <p class="muted">סינון לפי מועד העלאה מאומת; כשאינו קיים לפי מועד קליטה, המסומן בנפרד.</p>
  <div class="selrow">${sel('libAuthor','מחבר',authors)}${sel('libUploader','מעלה',uploaders)}${sel('libTopic', 'נושא', topics)}${sel('libOrg', 'מי הכין', orgs)}${sel('libType', 'סוג מסמך', types)}
  <select onchange="S.libDir=this.value;route()">${[['הכול', 'כיוון: הכול'], ['נשלח', 'שלחנו'], ['התקבל', 'קיבלנו'], ['פנימי', 'פנימי']].map(([v, l]) => `<option value="${v}" ${S.libDir === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
  <select onchange="S.libSort=this.value;route()"><option value="date" ${S.libSort === 'date' ? 'selected' : ''}>מיון: לפי תאריך</option><option value="abc" ${S.libSort === 'abc' ? 'selected' : ''}>מיון: לפי שם</option></select></div>
  <p class="muted">${q ? (SR ? `${f.length} מסמכים נמצאו עבור "${esc(q)}" – החיפוש עבר על הטקסט המלא של כל מסמך` : 'מחפש בכל המסמכים…') : f.length + ' מסמכים'}</p>
  ${q ? (SR ? f.map((i) => searchRow(i, SR)).join('') : '') : f.map(docRow).join('')}${(q && SR && !f.length) || (!q && !f.length) ? '<div class="empty">לא נמצאו מסמכים. נסו מילה אחרת או פחות מילים.</div>' : ''}`;
}

function searchRow(i, SR) {
  const r = SR.results.find((x) => x.id === i.id) || { snippets: [] }; const d = D(i);
  const hl2 = (t) => { let h = esc(t); (SR.needles || []).forEach((n) => { if (n.length > 1) h = h.split(esc(n)).join('<mark>' + esc(n) + '</mark>'); }); return h; };
  return `<div class="card click doc-row" onclick="location.hash='doc/${i.id}'" style="margin-bottom:10px"><div class="flex"><b>${esc(d.title)} ${intBadge(i)}</b><span class="sp"></span><span class="muted">${fmtD(entryTime(i))}</span></div>${docPeople(i)}
  <div style="font-size:.85rem">${d.author ? '✍ ' + esc(d.author) : ''}${d.doc_type ? ' · ' + esc(d.doc_type) : ''}</div>
  ${r.snippets.map((s) => `<div class="snip">${hl2(s)}</div>`).join('')}</div>`;
}
let _srT = 0;
vLibrary.after = async () => {
  const q = S.libQ.trim(); if (!q || (S.sr && S.sr.q === q)) return;
  const my = ++_srT; const r = await api('/api/search?q=' + encodeURIComponent(q)); if (my !== _srT || S.libQ.trim() !== q) return;
  S.sr = r; const s = document.querySelector('.search'); const pos = s ? s.selectionStart : 0; route(); const s2 = document.querySelector('.search'); if (s2) { s2.focus(); s2.setSelectionRange(pos, pos); }
};
/* ---------- email correspondence ---------- */
const mailThreads = () => byType('email').slice().sort((a, b) => (parseDate(D(b).date) || 0) - (parseDate(D(a).date) || 0));
function mailStats() {
  const ms = byType('email').flatMap((t) => D(t).messages || []);
  const out = ms.filter((m) => m.dir === 'נשלח').length, inn = ms.filter((m) => m.dir === 'התקבל').length;
  return `${out} נשלחו · ${inn} התקבלו`;
}
const MDIR = { 'נשלח': ['green', 'שלחנו'], 'התקבל': ['orange', 'קיבלנו'], 'הלוך ושוב': ['blue', 'הלוך ושוב'], 'פנימי': ['gray', 'פנימי'] };
const fmtDT = (s) => { const d = parseDate(s); return d ? d.toLocaleDateString('he-IL', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Jerusalem' }) + ' · ' + d.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Jerusalem' }) : ''; };
const linkify = (t) => nl(t).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener" dir="ltr">$1</a>');
function mailHay(t) { const d = D(t); return norm([d.subject, (d.participants || []).join(' '), ...(d.messages || []).map((m) => [m.name, m.from, (m.to || []).join(' '), m.body, (m.att || []).join(' ')].join(' '))].join(' ')); }
function selectMail(mode, dir = 'הכול') {
  clearTimeout(window._mq); S.mailMode = mode; S.mailDir = dir; S.mailQ = ''; S.mailScroll = 0; route();
}
function mailMessageRows(threads, dir, terms) {
  return threads.flatMap(t => (D(t).messages || []).map((m,k) => ({t,m,k})))
    .filter(({t,m}) => (dir === 'הכול' || m.dir === dir) && terms.every(w => norm([D(t).subject,m.name,m.from,(m.to||[]).join(' '),m.body,(m.att||[]).join(' ')].join(' ')).includes(w)))
    .sort((a,b) => (parseDate(b.m.date)||0)-(parseDate(a.m.date)||0));
}
function vMail() {
  const all = mailThreads(), q = (S.mailQ || '').trim(), dir = S.mailDir || 'הכול';
  const ms = all.flatMap((t) => D(t).messages || []);
  const mode = S.mailMode || 'threads';
  const terms = q ? norm(q).split(' ').filter((w) => w.length > 1) : [];
  const f = all.filter((t) => (dir === 'הכול' || D(t).direction === dir || (D(t).messages || []).some((m) => m.dir === dir)) && (!terms.length || terms.every((w) => mailHay(t).includes(w))));
  const cnt = (k) => all.filter((t) => D(t).direction === k || (D(t).messages || []).some((m) => m.dir === k)).length;
  const chips = [['הכול', 'הכול', all.length], ['נשלח', 'שלחנו', cnt('נשלח')], ['התקבל', 'קיבלנו', cnt('התקבל')], ['הלוך ושוב', 'הלוך ושוב', cnt('הלוך ושוב')], ['פנימי', 'פנימי', cnt('פנימי')]].filter((c) => c[0] === 'הכול' || c[2]);
  const card = (t) => {
    const d = D(t), m = (d.messages || []).slice(-1)[0] || {}, [cl, lb] = MDIR[d.direction] || ['gray', d.direction || ''];
    const att = (d.messages || []).reduce((n, x) => n + (x.att || []).length, 0);
    return `<a class="mail-card" href="#mailt/${t.id}" onclick="S.mailScroll=window.scrollY">
      <div class="mail-top"><b class="mail-subj">${esc(d.subject)} ${intBadge(t)}</b><span class="mail-date">${fmtDT(d.date)}</span></div>
      <div class="mail-who">${esc((d.participants || []).join(' · '))}</div>
      <div class="mail-snip">${esc(String(m.body || '').replace(/\s+/g, ' ').slice(0, 220))}</div>
      <div class="mail-tags"><span class="tag ${cl}">${esc(lb)}</span><span class="tag gray">${d.count || 1} ${d.count > 1 ? 'הודעות' : 'הודעה'}</span>${att ? `<span class="tag gray">📎 ${att} ${att > 1 ? 'קבצים' : 'קובץ'}</span>` : ''}</div></a>`;
  };
  const rows = mailMessageRows(all, dir, terms);
  const msgCard = ({t,m,k}) => {
    const d = D(t), [cl,lb] = MDIR[m.dir] || ['gray',m.dir || ''];
    return `<a class="mail-card" href="#mailt/${t.id}" onclick="S.mailScroll=window.scrollY;S.mailTarget={id:${t.id},index:${k}}"><div class="mail-top"><b class="mail-subj">${esc(d.subject)} ${intBadge(t)}</b><span class="mail-date">${fmtDT(m.date)}</span></div><div class="mail-who">${esc(m.name || m.from)} · ${esc((m.to||[]).join(' · '))}</div><div class="mail-snip">${esc(String(m.body||'').replace(/\s+/g,' ').slice(0,220))}</div><div class="mail-tags"><span class="tag ${cl}">${esc(lb)}</span>${(m.att||[]).length ? `<span class="tag gray">📎 ${m.att.length} קבצים</span>` : ''}</div></a>`;
  };
  const kpi = (label,n,view,filter) => `<button type="button" class="mail-kpi" aria-pressed="${mode===view && dir===filter}" onclick="selectMail('${view}','${filter}')"><b>${n}</b><span>${label}</span></button>`;
  return `<h1>התכתבויות מייל</h1>
  <p class="muted">כל המיילים של הפרויקט עם התוכן המלא: מי שלח, למי, מתי, מה נכתב ואילו קבצים צורפו. התוכן נכלל גם בחיפוש ובשאלות ל-NEXUS.</p>
  <div class="mail-kpis">${kpi('שרשורים',all.length,'threads','הכול')}${kpi('מיילים',ms.length,'messages','הכול')}${kpi('נשלחו',ms.filter(m=>m.dir==='נשלח').length,'messages','נשלח')}${kpi('התקבלו',ms.filter(m=>m.dir==='התקבל').length,'messages','התקבל')}</div>
  <div class="flex"><input class="search" id="mailSearch" placeholder="חיפוש בכל המיילים: שם, מילה, מספר" value="${esc(S.mailQ || '')}" oninput="S.mailQ=this.value;clearTimeout(window._mq);window._mq=setTimeout(()=>{const y=window.scrollY;route();window.scrollTo(0,y);const s=$('#mailSearch');s.focus();s.setSelectionRange(s.value.length,s.value.length)},300)">
  ${q || dir !== 'הכול' ? `<button class="btn ghost sm" onclick="S.mailQ='';S.mailDir='הכול';route()">ניקוי סינון</button>` : ''}</div>
  <div class="chips">${(mode==='threads'?chips:[['הכול','הכול',ms.length],['נשלח','שלחנו',ms.filter(m=>m.dir==='נשלח').length],['התקבל','קיבלנו',ms.filter(m=>m.dir==='התקבל').length],['פנימי','פנימי',ms.filter(m=>m.dir==='פנימי').length]]).map(([v,l,n])=>`<button class="chip ${dir===v?'on':''}" onclick="S.mailDir='${v}';const y=window.scrollY;route();window.scrollTo(0,y)">${l}<b>${n}</b></button>`).join('')}</div>
  <p class="muted" aria-live="polite">${mode==='messages'?rows.length+' מיילים':f.length+' שרשורים'}</p>
  <div class="mail-list">${(mode==='messages'?rows.map(msgCard):f.map(card)).join('') || '<div class="empty">לא נמצאו מיילים. נסו מילה אחרת.</div>'}</div>`;
}
vMail.after = () => { if (S.mailScroll) { window.scrollTo(0, S.mailScroll); S.mailScroll = 0; } };
function vMailThread(id) {
  const t = get(id); if (!t || t.type !== 'email') return '<div class="empty">ההתכתבות לא נמצאה</div>';
  const d = D(t), [cl, lb] = MDIR[d.direction] || ['gray', d.direction || ''];
  const rel = (d.related || []).map((k) => byKey(k)).filter(Boolean);
  const msg = (m, k) => { const [c2, l2] = MDIR[m.dir] || ['gray', m.dir || ''];
    return `<div id="mail-message-${k}" class="mail-msg ${m.dir === 'נשלח' ? 'out' : m.dir === 'התקבל' ? 'in' : ''}"><div class="mail-mh"><span class="mail-n">${k + 1}</span><div class="mail-from"><b>${esc(m.name || m.from)}</b><span dir="ltr">${esc(m.from)}</span></div><span class="tag ${c2}">${esc(l2)}</span><span class="mail-date">${fmtDT(m.date)}</span></div>
    <div class="mail-to"><span>אל:</span> ${(m.to || []).map((x) => `<bdi>${esc(x)}</bdi>`).join(', ')}</div>
    <div class="mail-body">${linkify(m.body || '')}</div>
    ${(m.att || []).length ? `<div class="mail-att">${m.att.map((a) => `<span class="mail-file">📎 <bdi>${esc(a)}</bdi></span>`).join('')}</div>` : ''}</div>`; };
  return `<a href="#mail" class="muted">→ חזרה להתכתבויות</a>
  <div class="card mail-head"><h1>${esc(d.subject)} ${intBadge(t)}</h1>
    <div class="mail-tags"><span class="tag ${cl}">${esc(lb)}</span><span class="tag gray">${d.count || 1} ${d.count > 1 ? 'הודעות' : 'הודעה'}</span><span class="tag gray">${fmtD(d.first_date)}${d.first_date && fmtD(d.first_date) !== fmtD(d.date) ? ' – ' + fmtD(d.date) : ''}</span></div>
    <div class="mail-who">משתתפים: ${esc((d.participants || []).join(' · '))}</div>
    <div class="flex docbtns">${d.mail && isAdmin() ? `<a class="btn ghost" href="${esc(d.mail)}" target="_blank" rel="noopener">פתיחה בג'ימייל ↗</a>` : ''}<button class="btn ghost" onclick="window.print()">🖨 הדפסה</button></div>
    ${rel.length ? `<div class="mail-rel"><span>מסמכים קשורים בספרייה:</span> ${rel.map((r) => `<a class="tag" href="${hrefOf(r)}">${esc(D(r).title)}</a>`).join(' ')}</div>` : ''}</div>
  ${(d.messages || []).map(msg).join('')}`;
}

vMailThread.after = (id) => {
  const target = S.mailTarget; S.mailTarget = null;
  if (target && target.id === +id) {
    const el = document.getElementById('mail-message-' + target.index);
    if (el) { el.classList.add('mail-msg-target'); el.scrollIntoView({block:'start'}); }
  }
};

const driveId = (d) => d.drive_id || ((String(d.url || '').match(/\/d\/([\w-]{20,})/) || [])[1]) || '';
function vDoc(id) {
  const i = get(id); if (!i) return '<div class="empty">המסמך לא נמצא</div>';
  const d = D(i);
  const rel = (d.related || []).map((k) => byKey(k)).filter(Boolean);
  return `<a href="#library" class="muted">→ חזרה לספרייה</a>
  <div class="card" style="margin-top:8px"><div class="doc-head"><div><h1>${esc(d.title)} ${intBadge(i)}</h1>
  <span class="tag">${esc(d.category)}</span>${d.direction ? `<span class="tag gray">${esc(d.direction)}</span>` : ''}<span class="tag gray">${fmtD(d.date)}</span>
  ${d.from ? `<span class="tag gray">מאת: ${esc(d.from)}</span>` : ''}${d.to ? `<span class="tag gray">אל: ${esc(d.to)}</span>` : ''}</div>
  <div class="flex docbtns">${driveId(d) ? `<button class="btn" onclick="togglePreview('${driveId(d)}')">👁 צפייה במסמך</button><a class="btn ghost" href="https://drive.google.com/uc?export=download&id=${driveId(d)}" target="_blank" rel="noopener">⬇ הורדת הקובץ המקורי</a>` : d.url ? `<a class="btn" href="${esc(d.url)}" target="_blank" rel="noopener">פתיחת המקור ↗</a>` : ''}
  ${d.mail && isAdmin() ? `<a class="btn ghost" href="${esc(d.mail)}" target="_blank" rel="noopener">במייל ↗</a>` : ''}
  <button class="btn ghost" onclick="printDoc(${i.id})">🖨 הדפסה</button><button class="btn ghost" onclick="pdfDoc(${i.id})">📄 הורדה כ-PDF</button>
  ${isAdmin() ? `<button class="btn ghost" onclick="editItem(${i.id})">✎ עריכה</button>` : ''}${isAdmin()&&i.visibility==='internal'?`<button class="btn" onclick="requestShareReview(${i.id})">בדיקה לפני העברה למשותף</button>`:''}</div></div>${docPeople(i)}
  ${(() => { const th = byType('email').find((e) => (D(e).related || []).includes(i.ext_key)); return th ? `<div class="mail-rel" style="margin-top:8px"><a class="btn ghost sm" href="#mailt/${th.id}">✉ ההתכתבות המלאה במייל (${D(th).count || 1}) ←</a></div>` : ''; })()}
  <div id="pv"></div>
  <div class="catalog"><div><span>סוג מסמך</span><b>${esc(d.doc_type || '—')}</b></div><div><span>מי כתב</span><b>${esc(d.author || d.from || '—')}</b></div><div><span>גוף</span><b>${esc(d.org || '—')}</b></div>
  <div><span>אל מי</span><b>${esc(d.recipients || d.to || '—')}</b></div><div><span>תאריך</span><b>${fmtD(d.date)}</b></div><div><span>נושאים</span><b>${esc((d.topics || []).join(' · ') || '—')}</b></div>
  <div style="grid-column:1/-1"><span>מה הייתה הכוונה / המטרה</span><b>${esc(d.purpose || '—')}</b></div></div>
  ${d.summary ? `<div class="sec"><h3>בקצרה</h3><div class="prose">${nl(d.summary)}</div></div>` : ''}
  ${d.numbers && d.numbers.length ? `<div class="sec"><h3>מספרים מרכזיים</h3><div class="tbl"><table>${d.numbers.map((n) => `<tr><td>${esc(n[0])}</td><td><b>${esc(n[1])}</b></td>${n[2] ? `<td class="muted">${esc(n[2])}</td>` : '<td></td>'}</tr>`).join('')}</table></div></div>` : ''}
  ${d.meaning ? `<div class="sec"><h3>מה זה אומר לנו</h3><div class="box blue prose">${nl(d.meaning)}</div></div>` : ''}
  ${d.flags && d.flags.length ? `<div class="sec"><h3>שימו לב</h3><div class="box red">${list(d.flags)}</div></div>` : ''}
  ${d.actions && d.actions.length ? `<div class="sec"><h3>מה עושים עם זה</h3>${list(d.actions)}</div>` : ''}
  ${rel.length ? `<div class="sec"><h3>קשור ל</h3>${rel.map((r) => `<a class="tag" href="${hrefOf(r)}">${esc(D(r).title)}</a>`).join(' ')}</div>` : ''}
  <div class="sec"><h3 class="click" onclick="toggleFull(${i.id})">📃 הטקסט המלא של המסמך <span class="muted" style="font-size:.8rem">(לחצו לפתיחה)</span></h3><div id="full"></div></div>
  ${d.folder ? `<p class="muted" style="margin-top:14px">מיקום בדרייב: ${esc(d.folder)}</p>` : ''}
  ${commentsBox(i)}</div>`;
}
vDoc.after = (id) => loadComments(id);
function togglePreview(fid) {
  const el = $('#pv'); if (el.innerHTML) { el.innerHTML = ''; return; }
  el.innerHTML = `<div class="pvbox"><iframe src="https://drive.google.com/file/d/${fid}/preview" allow="autoplay" loading="lazy"></iframe><div class="muted" style="margin-top:4px">לא נפתח? צריך להיות מחובר לגוגל עם חשבון שיש לו גישה לתיקייה המשותפת. <a href="https://drive.google.com/file/d/${fid}/view" target="_blank" rel="noopener">פתיחה בחלון חדש ↗</a></div></div>`;
}
async function toggleFull(id) {
  const el = $('#full'); if (el.innerHTML) { el.innerHTML = ''; return; }
  el.innerHTML = 'טוען…'; const r = await api('/api/items/' + id + '/text');
  el.innerHTML = r.text ? `<div class="fulltext">${nl(r.text)}</div>` : '<div class="muted">עוד אין טקסט מלא למסמך הזה במערכת (הוא יתווסף בסנכרון הבא).</div>';
}
function docPrintHtml(i) {
  const d = D(i), now = new Date();
  const L = (arr) => `<ul>${arr.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;
  return `<div class="pdoc" dir="rtl"><div class="ph"><img src="/logo.webp"><div><b>NEXUS BH · משק בר הדס</b><br><small>גרסה: ${now.toLocaleDateString('he-IL')} | ${now.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' })}</small></div></div>
  <h1>${esc(d.title)}</h1>
  <table class="pcat"><tr><td>סוג</td><td>${esc(d.doc_type || '—')}</td><td>תאריך</td><td>${fmtD(d.date)}</td></tr><tr><td>מי כתב</td><td>${esc(d.author || d.from || '—')}</td><td>אל מי</td><td>${esc(d.recipients || d.to || '—')}</td></tr>
  <tr><td>נושאים</td><td colspan="3">${esc((d.topics || []).join(' · ') || '—')}</td></tr><tr><td>מטרה</td><td colspan="3">${esc(d.purpose || '—')}</td></tr></table>
  ${d.summary ? `<h2>בקצרה</h2><p>${nl(d.summary)}</p>` : ''}
  ${d.numbers && d.numbers.length ? `<h2>מספרים מרכזיים</h2><table class="pnum">${d.numbers.map((n) => `<tr><td>${esc(n[0])}</td><td><b>${esc(n[1])}</b></td><td>${esc(n[2] || '')}</td></tr>`).join('')}</table>` : ''}
  ${d.meaning ? `<h2>מה זה אומר לנו</h2><p>${nl(d.meaning)}</p>` : ''}${d.flags && d.flags.length ? `<h2>שימו לב</h2>${L(d.flags)}` : ''}${d.actions && d.actions.length ? `<h2>מה עושים עם זה</h2>${L(d.actions)}` : ''}
  <div class="pf">NEXUS BH · מרכז ניהול פרויקט הביוצ'אר · BSD Business Brokers Israel · 077-4446707</div></div>`;
}
function printDoc(id) {
  let el = $('#printArea'); if (!el) { el = document.createElement('div'); el.id = 'printArea'; document.body.appendChild(el); }
  el.innerHTML = docPrintHtml(get(id)); document.body.classList.add('printing');
  setTimeout(() => { window.print(); document.body.classList.remove('printing'); }, 300);
}
function loadScript(src) { return new Promise((ok, no) => { if (document.querySelector(`script[src="${src}"]`)) return ok(); const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = no; document.head.appendChild(s); }); }
async function pdfDoc(id) {
  toast('מכין PDF…');
  await loadScript('https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js');
  const wrap = document.createElement('div'); wrap.className = 'pdfwrap'; wrap.innerHTML = docPrintHtml(get(id)); document.body.appendChild(wrap);
  const tw = document.createTreeWalker(wrap, NodeFilter.SHOW_TEXT); const nodes = []; while (tw.nextNode()) if (tw.currentNode.nodeValue.trim()) nodes.push(tw.currentNode);
  nodes.forEach((n) => { const f = document.createDocumentFragment(); n.nodeValue.split(/(\s+)/).forEach((w) => { if (!w) return; if (/^\s+$/.test(w)) f.appendChild(document.createTextNode(' ')); else { const s = document.createElement('span'); s.textContent = w; f.appendChild(s); } }); n.parentNode.replaceChild(f, n); });
  const name = String(D(get(id)).title || 'מסמך').replace(/[\\/:*?"<>|#&']/g, '').slice(0, 80) + '.pdf';
  try { await html2pdf().set({ margin: [12, 12, 14, 12], filename: name, image: { type: 'jpeg', quality: 0.95 }, html2canvas: { scale: 2, useCORS: true }, jsPDF: { unit: 'mm', format: 'a4' }, pagebreak: { mode: ['css'], avoid: ['tr', 'h2', 'li'] } }).from(wrap.firstChild).save(); }
  finally { wrap.remove(); }
}

function commentsBox(i) {
  return `<div class="comments"><h3>💬 הערות ודיון</h3><div id="cmts">טוען…</div>
  <textarea id="cmtIn" placeholder="הוסיפו הערה, שאלה או עדכון – כולם יראו"></textarea><button class="btn" style="margin-top:6px" onclick="addComment(${i.id})">הוספת הערה</button></div>`;
}
async function loadComments(id) {
  const el = $('#cmts'); if (!el) return;
  const c = await api(`/api/items/${id}/comments`);
  el.innerHTML = c.map((x) => `<div class="cmt"><small>${esc(x.author)} · ${new Date(x.created_at).toLocaleString('he-IL')}</small><div>${nl(x.body)}</div></div>`).join('') || '<div class="muted">עוד אין הערות</div>';
}
async function addComment(id) { const v = $('#cmtIn').value.trim(); if (!v) return; await api(`/api/items/${id}/comments`, { method: 'POST', body: { body: v } }); $('#cmtIn').value = ''; const it = get(id); if (it) it.comments = (it.comments || 0) + 1; loadComments(id); toast('ההערה נשמרה'); }

function vZvi() {
  const pos = byKey('c-positions');
  const evs = byType('event').filter((e) => D(e).side === 'zvi').sort((a, b) => parseDate(D(a).date) - parseDate(D(b).date));
  const docs = sortDate(byType('document').filter((d) => D(d).category === 'צבי כהן'));
  const ins = byType('insight').filter((x) => D(x).area === 'צבי כהן');
  const q = byType('question').filter((x) => D(x).area === 'צבי כהן' && D(x).status !== 'נסגר');
  const zc = byKey('set-zvi-profile');
  return `<h1>חדר המו"מ · צבי כהן אקולוגיה</h1>
  ${zc ? `<div class="card"><h3>מי מולנו</h3><div class="prose">${nl(D(zc).text)}</div></div>` : ''}
  ${pos ? `<div class="card" style="margin-top:14px"><h3>איפה כל צד עומד – סעיף אחר סעיף</h3>${cmpTable(pos)}<p class="muted">${nl(D(pos).conclusion || '')}</p></div>` : ''}
  <div class="grid g2" style="margin-top:14px"><div class="card"><h3>מה שלחנו ומה קיבלנו – לפי הסדר</h3><div class="tl">${evs.map((e) => `<div class="ev zvi ${(daysTo(D(e).date) ?? -1) >= 0 ? 'up' : ''}"><b>${fmtD(D(e).date)} · ${esc(D(e).title)}</b><div class="muted">${nl(D(e).body || '')}</div>${refLink(D(e).ref)}</div>`).join('')}</div></div>
  <div class="card"><h3>שאלות פתוחות מולם</h3>${q.map((x) => `<div class="task"><span>❓</span><div><div class="t">${esc(D(x).title)}</div><div class="muted">${nl(D(x).context || '')}</div></div></div>`).join('') || '<div class="empty">אין</div>'}
  <h3 style="margin-top:14px">איך להתנהל מולם</h3>${ins.map((x) => `<div class="box ${D(x).kind === 'redline' ? 'red' : D(x).kind === 'dont' ? 'gold' : 'green'}"><h4>${esc(D(x).title)} ${intBadge(x)}</h4>${nl(D(x).body)}</div>`).join('')}</div></div>
  <div class="card" style="margin-top:14px"><h3>כל המסמכים מול צבי כהן</h3>${docs.map(docRow).join('')}</div>`;
}

function vMeetings() {
  const ms = byType('meeting').slice().sort((a, b) => parseDate(D(b).date) - parseDate(D(a).date));
  const up = ms.filter((m) => (daysTo(D(m).date) ?? -1) >= 0).reverse();
  const past = ms.filter((m) => (daysTo(D(m).date) ?? -1) < 0);
  const card = (m) => { const d = D(m), n = daysTo(d.date); return `<div class="card click" style="margin-bottom:10px" onclick="location.hash='meeting/${m.id}'"><div class="flex"><b>${esc(d.title)} ${intBadge(m)}</b><span class="sp"></span>${n >= 0 ? `<span class="tag red">${n === 0 ? 'היום' : 'בעוד ' + n + ' ימים'}</span>` : ''}<span class="tag gray">${fmtD(d.date)} ${esc(d.time || '')}</span><span class="tag">${esc(d.kind || '')}</span></div><div class="muted">${esc(d.place || '')} · ${esc((d.participants || []).join(', '))}</div>${d.summary ? `<div style="margin-top:6px">${esc(d.summary.slice(0, 230))}${d.summary.length > 230 ? '…' : ''}</div>` : ''}</div>`; };
  return `<div class="flex"><h1>פגישות</h1><span class="sp"></span><button class="btn" onclick="openAdd('meeting')">＋ פגישה חדשה</button></div>
  <h2>פגישות קרובות</h2>${up.map(card).join('') || '<div class="empty">אין פגישות מתוכננות</div>'}<h2 style="margin-top:20px">פגישות שהתקיימו</h2>${past.map(card).join('')}`;
}

function vMeeting(id) {
  const m = get(id); if (!m) return '<div class="empty">לא נמצא</div>';
  const d = D(m), p = d.prep || {}, n = daysTo(d.date);
  let h = `<a href="#meetings" class="muted">→ חזרה לפגישות</a><div class="card" style="margin-top:8px"><div class="doc-head"><div><h1>${esc(d.title)} ${intBadge(m)}</h1>
  <span class="tag gray">${fmtD(d.date)} ${esc(d.time || '')}</span><span class="tag">${esc(d.kind || '')}</span><span class="tag gray">${esc(d.place || '')}</span>${n >= 0 ? `<span class="tag red">${n === 0 ? 'היום' : 'בעוד ' + n + ' ימים'}</span>` : ''}
  <div class="muted">משתתפים: ${esc((d.participants || []).join(', '))}</div></div>${isAdmin() ? `<button class="btn ghost sm" onclick="editItem(${m.id})">עריכה</button>` : ''}</div>`;
  if (d.summary) h += `<div class="sec"><h3>${n >= 0 ? 'רקע' : 'מה היה בפגישה'}</h3><div class="prose">${nl(d.summary)}</div></div>`;
  if (p.goal) {
    h += `<div class="sec"><h3>🎯 דף הכנה לפגישה</h3><div class="box blue"><h4>המטרה</h4>${nl(p.goal)}</div>
    ${p.open_with ? `<div class="box gold"><h4>איך פותחים</h4>${nl(p.open_with)}</div>` : ''}
    <div class="grid g2">${p.offer ? `<div class="box green"><h4>מה מציעים / על מה מתעקשים</h4>${list(p.offer)}</div>` : ''}${p.redlines ? `<div class="box red"><h4>קווים אדומים – לא מוותרים</h4>${list(p.redlines)}</div>` : ''}
    ${p.dont_say ? `<div class="box gold"><h4>מה לא אומרים ולא עושים</h4>${list(p.dont_say)}</div>` : ''}${p.questions ? `<div class="box blue"><h4>שאלות שחייבים לשאול</h4>${list(p.questions)}</div>` : ''}
    ${p.our_cards ? `<div class="box green"><h4>הקלפים שלנו</h4>${list(p.our_cards)}</div>` : ''}${p.their_cards ? `<div class="box gold"><h4>הקלפים שלהם</h4>${list(p.their_cards)}</div>` : ''}</div>
    ${p.chances ? `<div class="box gold"><h4>📊 הערכת סיכויים: ${esc(p.chances.score)}</h4>${nl(p.chances.text)}</div>` : ''}
    ${p.bring ? `<div class="box blue"><h4>מה להביא לפגישה</h4>${list(p.bring)}</div>` : ''}${p.after ? `<div class="box gold"><h4>מיד אחרי הפגישה</h4>${list(p.after)}</div>` : ''}</div>`;
  }
  if (d.decisions && d.decisions.length) h += `<div class="sec"><h3>החלטות</h3>${list(d.decisions)}</div>`;
  if (d.tasks && d.tasks.length) h += `<div class="sec"><h3>משימות שיצאו מהפגישה</h3>${list(d.tasks)}</div>`;
  if (d.open && d.open.length) h += `<div class="sec"><h3>נשאר פתוח</h3>${list(d.open)}</div>`;
  if (d.ref && byKey(d.ref)) h += `<p><a href="${hrefOf(byKey(d.ref))}">לסיכום המלא בספרייה ←</a></p>`;
  return h + commentsBox(m) + '</div>';
}
vMeeting.after = (id) => loadComments(id);

function taskHtml(t) {
  const d = D(t), n = daysTo(d.due), done = d.status === 'הושלם';
  return `<div class="task ${done ? 'done' : ''}"><input type="checkbox" ${done ? 'checked' : ''} onchange="toggleTask(${t.id})"><div class="sp"><div class="t">${esc(d.title)} ${intBadge(t)}</div>
  <div class="muted">${d.owner ? '👤 ' + esc(d.owner) : ''}${d.due ? ` · <span class="${!done && n < 0 ? 'neg' : ''}">${n < 0 && !done ? 'באיחור · ' : ''}עד ${fmtD(d.due)}</span>` : d.when ? ' · ' + esc(d.when) : ''}${d.source ? ' · מקור: ' + esc(d.source) : ''}</div>${d.note ? `<div class="muted">${nl(d.note)}</div>` : ''}</div>
  <span class="tag ${done ? 'green' : d.status === 'בטיפול' ? 'orange' : 'gray'}">${esc(d.status || 'פתוח')}</span></div>`;
}
async function toggleTask(id) { const t = get(id); await save(id, { status: D(t).status === 'הושלם' ? 'פתוח' : 'הושלם' }); toast('עודכן'); }

async function toggleQ(id) { const t = get(id); await save(id, { status: D(t).status === 'נסגר' ? 'פתוח' : 'נסגר' }); }

function cmpTable(c) {
  const d = D(c);
  return `<div class="tbl"><table><tr>${d.cols.map((x) => `<th>${esc(x)}</th>`).join('')}</tr>${d.rows.map((r) => `<tr class="${r._hl ? 'hl' : ''}">${(r.cells || r).map((x, j) => `<td${j && /^[−\-\d$₪€.,% ]+/.test(String(x)) ? ' class="num"' : ''}>${nl(x)}</td>`).join('')}</tr>`).join('')}</table></div>`;
}
function vCompare() {
  const cs = byType('comparison');
  return `<h1>השוואות</h1><p class="muted">השוואה אחד לאחד בין הצעות, מסמכים ומספרים. שורה צהובה = פער שדורש החלטה או בירור.</p>
  ${cs.map((c) => `<div class="card click" style="margin-bottom:10px" onclick="location.hash='cmp/${c.id}'"><b>${esc(D(c).title)} ${intBadge(c)}</b><div class="muted">${esc(D(c).subtitle || '')}</div></div>`).join('')}`;
}
function vCmp(id) {
  const c = get(id); if (!c) return '';
  const d = D(c);
  return `<a href="#compare" class="muted">→ חזרה להשוואות</a><div class="card" style="margin-top:8px"><h1>${esc(d.title)} ${intBadge(c)}</h1><p class="muted">${esc(d.subtitle || '')}</p>${cmpTable(c)}
  ${d.conclusion ? `<div class="box blue" style="margin-top:12px"><h4>השורה התחתונה</h4>${nl(d.conclusion)}</div>` : ''}${d.source ? `<p class="muted">מקורות: ${esc(d.source)}</p>` : ''}${commentsBox(c)}</div>`;
}
vCmp.after = (id) => loadComments(id);

function vAdvice() {
  const ins = byType('insight');
  const groups = [['redline', 'קווים אדומים – לא מוותרים', 'red'], ['stance', 'עמדות למשא ומתן', 'blue'], ['do', 'מה כן לעשות', 'green'], ['dont', 'מה לא לעשות', 'gold'], ['tip', 'כלים וטיפים להתנהלות', 'blue']];
  return `<h1>המלצות וקווים אדומים</h1><p class="muted">ההמלצות של BSD לפי כל החומר שנאסף. מתעדכן אחרי כל פגישה וכל מסמך חדש.</p>
  ${groups.map(([k, t, c]) => { const g = ins.filter((x) => D(x).kind === k); return g.length ? `<h2 style="margin-top:18px">${t}</h2><div class="grid g2">${g.map((x) => `<div class="box ${c}"><h4>${esc(D(x).title)} ${intBadge(x)}</h4>${nl(D(x).body)}${D(x).why ? `<div class="muted" style="margin-top:6px">למה: ${nl(D(x).why)}</div>` : ''}</div>`).join('')}</div>` : ''; }).join('')}`;
}

function vTimeline() {
  const evs = byType('event').slice().sort((a, b) => parseDate(D(b).date) - parseDate(D(a).date));
  return `<h1>ציר זמן של הפרויקט</h1><div class="card"><div class="tl">${evs.map((e) => `<div class="ev ${D(e).side === 'zvi' ? 'zvi' : ''} ${(daysTo(D(e).date) ?? -1) >= 0 ? 'up' : ''}"><b>${fmtD(D(e).date)} · ${esc(D(e).title)} ${intBadge(e)}</b><div class="muted">${nl(D(e).body || '')}</div>${refLink(D(e).ref)}</div>`).join('')}</div></div>`;
}

function vContacts() {
  const cs = byType('contact');
  const sides = [...new Set(cs.map((c) => D(c).org))];
  return `<div class="flex"><h1>אנשי קשר</h1><span class="sp"></span><button class="btn" onclick="openAdd('contact')">＋ איש קשר</button></div>${sides.map((s) => `<h2 style="margin-top:14px">${esc(s)}</h2><div class="grid g3">${cs.filter((c) => D(c).org === s).map((c) => { const d = D(c); return `<div class="card"><b>${esc(d.name)} ${intBadge(c)}</b><div class="muted">${esc(d.role || '')}</div>${d.phone ? `<div><a href="tel:${esc(d.phone)}">${esc(d.phone)}</a> · <a href="https://wa.me/972${esc(d.phone.replace(/\D/g, '').replace(/^0/, ''))}" target="_blank" rel="noopener">וואטסאפ</a></div>` : ''}${d.email ? `<div><a href="mailto:${esc(d.email)}">${esc(d.email)}</a></div>` : ''}${d.notes ? `<div class="muted" style="margin-top:4px">${nl(d.notes)}</div>` : ''}</div>`; }).join('')}</div>`).join('')}`;
}

async function requestShareReview(id){
  if(!isAdmin())return;
  if(!confirm('לבקש בדיקת תוכן והרשאות למסמך? הוא יישאר פרטי עד אישור פרטני לאחר הבדיקה.'))return;
  try{await api('/api/admin/share-requests',{method:'POST',body:{item_id:id}});toast('נרשמה בקשת בדיקה – המסמך נשאר פרטי');}
  catch(e){toast('הבקשה לא נקלטה. נסו שוב.');}
}
function vAudit(){
  if(!isAdmin())return '<div class="empty">למנהל בלבד</div>';
  return `<h1>פעילות משתמשים</h1><p class="muted">מעקב על כניסות, פעילות עסקית ומשך שימוש פעיל משוער. נתוני עבר ללא מדידה אינם משך אפס.</p><div class="selrow"><label>תקופה <select onchange="S.auditDays=+this.value;route()">${[[1,'24 שעות'],[3,'3 ימים'],[7,'שבוע'],[30,'חודש']].map(([n,t])=>`<option value="${n}" ${S.auditDays===n?'selected':''}>${t}</option>`).join('')}</select></label><label>משתמש <select id="auditUser" onchange="S.auditUser=this.value;route()"><option value="">כולם</option></select></label></div><div id="auditBox" class="card">טוען…</div><div class="card" id="shareReviewBox" style="margin-top:14px">טוען בקשות בדיקה…</div>`;
}
vAudit.after=async()=>{
  try{const all=await api('/api/admin/users');let sel=$('#auditUser');if(!sel)return;sel.innerHTML='<option value="">כולם</option>'+all.map(u=>`<option value="${Number(u.id)}" ${String(u.id)===S.auditUser?'selected':''}>${esc(u.name)}</option>`).join('');
  const data=await api('/api/admin/activity?days='+S.auditDays+(S.auditUser?'&user_id='+encodeURIComponent(S.auditUser):''));
  const box=$('#auditBox');if(!box)return;
  const table=(head,rows)=>`<div class="tbl"><table><thead><tr>${head.map(v=>'<th>'+esc(v)+'</th>').join('')}</tr></thead><tbody>${rows.map(r=>'<tr>'+r.map(v=>'<td>'+esc(v??'לא אומת')+'</td>').join('')+'</tr>').join('')}</tbody></table></div>`;
  const dur=n=>n>0?Math.floor(n/60)+' דק׳ '+n%60+' שנ׳':'אין מדידה';
  box.innerHTML='<p class="muted">'+esc(data.coverage)+'</p><h3>סיכום לפי משתמש</h3>'+table(['משתמש','כניסות חדשות','ביקורים מתועדים','משך פעיל','כניסה אחרונה'],data.users.map(u=>[u.name,u.logins,u.visits,dur(u.active_seconds),fmtDT(u.last_seen)||'אין תיעוד']))+'<h3>פעולות מתועדות (עד 250)</h3>'+table(['מי','פעולה','מתי'],data.actions.map(a=>[a.who,a.what,fmtDT(a.at)]))+'<h3>קליטת מסמכים (עד 250)</h3>'+table(['מסמך','מחבר','מעלה מאומת','קליטה','הרשאה'],data.files.map(f=>[f.title,f.author,f.uploader,fmtDT(f.ingested_at),f.visibility==='internal'?'פרטי':'משותף']))+'<h3>כניסות וביקורים (עד 250)</h3>'+table(['משתמש','אירוע','מועד'],data.events.map(e=>[e.who,({login:'כניסה',visit:'ביקור',active:'פעילות',logout:'יציאה'})[e.kind]||e.kind,fmtDT(e.at)]));
  const requests=await api('/api/admin/share-requests');const rb=$('#shareReviewBox');if(rb)rb.innerHTML='<h3>בקשות בדיקה לפני שיתוף</h3>'+table(['מסמך','נרשמה','סטטוס','הערה'],requests.map(q=>[D(get(q.item_id)||{}).title||('מסמך '+q.item_id),fmtDT(q.requested_at),q.status==='pending_review'?'ממתין לבדיקת תוכן והרשאות':q.status,q.review_note]));
  }catch(e){const box=$('#auditBox');if(box)box.textContent='לא ניתן לטעון את נתוני הפעילות כרגע. לא מוצגים נתוני דמה.';}
};
function vGuide() {
  const g = byKey('set-guide');
  return `<h1>איך עובדים עם המערכת</h1><div class="card prose">${g ? nl(D(g).text) : ''}</div>`;
}

function vUsers() {
  if (!isAdmin()) return '';
  return `<h1>משתמשים</h1><p class="muted">הכניסה למערכת היא עם חשבון Google. כדי לצרף מישהו: כותבים שם וכתובת Gmail שלו ולוחצים "הוספה". לא נשלח שום מייל: הוא פותח את הקישור, לוחץ "כניסה עם Google" ונכנס. מי שלא ברשימה לא יכול להיכנס. משתמש רגיל רואה הכול חוץ מהחומר הפנימי, ולא יכול למחוק או לנהל משתמשים.</p>
  <div class="card"><h3>הוספת משתמש</h3><form class="flex" onsubmit="event.preventDefault();newUser()"><input id="nuName" placeholder="שם מלא" required style="max-width:220px"><input id="nuEmail" type="email" placeholder="כתובת Gmail / Google" required style="max-width:260px" dir="ltr"><button class="btn gold" id="nuBtn">הוספה</button></form><div id="newUserOut" class="muted" style="margin-top:8px"></div></div>
  <div class="card" id="usersBox" style="margin-top:14px">טוען…</div>`;
}
vUsers.after = async () => {
  const us = await api('/api/admin/users');
  $('#usersBox').innerHTML = '<h3>משתמשים קיימים</h3>' + us.map((u) => `<div class="task"><div class="sp"><div class="t">${esc(u.name)} <span class="tag ${u.role === 'admin' ? '' : 'gray'}">${u.role === 'admin' ? 'סופר-אדמין' : 'משתמש'}</span>${u.active ? '' : ' <span class="tag red">חסום</span>'}</div>
    <div class="muted" dir="ltr" style="text-align:right">${esc((u.email || '').split(',')[0])}</div><div class="muted">${u.last_seen ? 'נכנס לאחרונה: ' + new Date(u.last_seen).toLocaleString('he-IL') : 'עוד לא נכנס'}</div></div>
    ${u.role === 'admin' ? '' : `<div class="flex">${u.active ? '' : `<button class="btn sm" onclick="activateUser(${u.id},'${esc(u.name)}')">שחרור חסימה</button>`}${u.active ? `<button class="btn sm ghost" onclick="blockUser(${u.id},'${esc(u.name)}')">חסימה</button>` : ''}<button class="btn sm ghost" onclick="delUser(${u.id},'${esc(u.name)}')">מחיקה</button></div>`}</div>`).join('');
};
const ERRS = { exists: 'כבר קיים משתמש עם המייל הזה.', input: 'צריך שם ואימייל תקין.' };
async function adminCall(path, opt) {
  const r = await fetch(path, { credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, ...opt, body: opt && opt.body ? JSON.stringify(opt.body) : undefined });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(ERRS[j.error] || 'משהו השתבש. נסו שוב.'); return j;
}
async function newUser() {
  const name = $('#nuName').value.trim(), email = $('#nuEmail').value.trim(); if (!name || !email) return;
  if (!confirm(`להוסיף את ${name} (${email})? הוא יוכל להיכנס עם חשבון Google הזה.`)) return;
  $('#nuBtn').disabled = true;
  try { await adminCall('/api/admin/users', { method: 'POST', body: { name, email } }); $('#newUserOut').textContent = `${name} נוסף. הוא נכנס דרך "כניסה עם Google" עם ${email}. לא נשלח שום מייל.`; $('#nuName').value = ''; $('#nuEmail').value = ''; }
  catch (e) { $('#newUserOut').textContent = e.message; }
  $('#nuBtn').disabled = false; vUsers.after();
}
async function activateUser(id, n) { if (!confirm(`לשחרר את החסימה של ${n}?`)) return; await adminCall(`/api/admin/users/${id}/activate`, { method: 'POST' }); toast('החסימה שוחררה'); vUsers.after(); }
async function blockUser(id, n) { if (!confirm(`לחסום את ${n}? הוא ינותק מיד ולא יוכל להיכנס.`)) return; await adminCall(`/api/admin/users/${id}/block`, { method: 'POST' }); toast('נחסם'); vUsers.after(); }
async function delUser(id, n) { if (!confirm(`למחוק את המשתמש ${n}? ההערות שכתב נשארות.`)) return; await adminCall(`/api/admin/users/${id}`, { method: 'DELETE' }); toast('נמחק'); vUsers.after(); }

/* ---------- Ask NEXUS ---------- */
const STOP = new Set('מה מי איך למה מתי איפה כמה האם יש אין של את על עם זה זו הוא היא הם הן אני אנחנו לנו לי לך אם או גם כל לא כן איזה איזו אילו היה היו יהיה עד אצל בין רק עוד כבר מול לפי תן תגיד אפשר צריך צריכים כדאי'.split(' '));
function norm(t) { return String(t || '').toLowerCase().replace(/[֑-ׇ"'׳״`]/g, '').replace(/[^א-תa-z0-9.%$₪€]+/g, ' '); }
function stem(w) { let x = w; if (x.length > 4 && /^(וה|שה|וב|ול|ומ|מה|בה|לה|כש)/.test(x)) x = x.slice(2); else if (x.length > 3 && /^[והבלמשכ]/.test(x)) x = x.slice(1); if (x.length > 4 && /(ים|ות)$/.test(x)) x = x.slice(0, -2); return x; }
function qTerms(q) { return [...new Set(norm(q).split(' ').filter((w) => w && !STOP.has(w) && w.length > 1).map(stem))]; }
function itemText(i) {
  const d = D(i);
  const parts = [d.title, d.summary, d.meaning, d.purpose, d.author, d.recipients, d.org, d.from, d.body, d.action, d.context, d.text, d.name, d.role, d.notes, d.conclusion, d.subtitle,
    (d.topics || []).join(' '), (d.numbers || []).map((n) => n.join(' ')).join('. '), (d.flags || []).join('. '), (d.actions || []).join('. '), (d.decisions || []).join('. '), (d.open || []).join('. '),
    d.messages ? d.messages.map((m) => [m.name, m.from, (m.to || []).join(' '), m.body, (m.att || []).join(' ')].join('. ')).join('\n') : '', d.subject,
    d.rows ? d.rows.map((r) => (r.cells || r).join(' – ')).join('. ') : '', d.prep ? Object.values(d.prep).map((v) => Array.isArray(v) ? v.join('. ') : typeof v === 'object' ? v.text : v).join('. ') : ''];
  return parts.filter(Boolean).join('. ');
}
const TYPE_HE = { document: 'מסמך', meeting: 'פגישה', comparison: 'השוואה', insight: 'המלצה', email: 'מייל', alert: 'התראה', task: 'משימה', question: 'שאלה פתוחה', contact: 'איש קשר', event: 'אירוע' };
function askSearch(q) {
  const terms = qTerms(q); if (!terms.length) return [];
  const res = [];
  S.items.filter((i) => TYPE_HE[i.type]).forEach((i) => {
    const txt = itemText(i), nt = norm(txt), title = norm(D(i).title || D(i).name || '');
    let score = 0, hit = 0;
    terms.forEach((t) => { const c = nt.split(t).length - 1; if (c) { hit++; score += Math.min(c, 6) + (title.includes(t) ? 6 : 0); } });
    if (!hit) return;
    score *= hit / terms.length; score *= (hit === terms.length ? 1.6 : 1);
    if (i.type === 'document' && D(i).date) score += Math.max(0, 2 - (Date.now() - parseDate(D(i).date)) / 864e5 / 45);
    const sents = txt.split(/(?<=[.!?\n])\s+|\n/).filter((x) => x.length > 12);
    const best = sents.map((x) => ({ x, n: terms.filter((t) => norm(x).includes(t)).length })).filter((o) => o.n).sort((a, b) => b.n - a.n).slice(0, 2).map((o) => o.x);
    res.push({ i, score, best });
  });
  return res.sort((a, b) => b.score - a.score).slice(0, 10);
}
function aHref(i) { return ({ alert: '#alerts', task: '#tasks', question: '#tasks', contact: '#contacts', event: '#timeline', insight: '#advice' }[i.type]) || hrefOf(i); }
function hl(text, terms) { let h = esc(text); terms.forEach((t) => { if (t.length > 1) h = h.replace(new RegExp('(' + t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'g'), '<mark>$1</mark>'); }); return h; }
function vAsk() {
  const q = S.askQ || '';
  const asks = byType('ask').slice().sort((a, b) => b.id - a.id);
  const sugg = ['מה צבי כהן רוצה ומה הקו האדום שלנו?', 'כמה עולה הציוד של Haiqi ומה התנאים?', 'מה סוכם בזום ב-6.12?', 'מה דמי הקליטה ומה נקודת האיזון?', 'מה צריך להכין לפגישה ב-13.12?', 'מה המצב עם המענקים והטבות המס?', 'צבי מול זכריה – מה עדיף?', 'מי כתב את מכתב ההמלצה ממשרד החקלאות?'];
  return `<h1>שאל את NEXUS</h1><p class="muted">שאלו כל שאלה על הפרויקט. המערכת מחפשת מיד בכל המסמכים, הפגישות, ההשוואות וההמלצות ומציגה את התשובות מהחומר עצמו. לשאלה שדורשת ניתוח, לוחצים "שליחה לניתוח מלא" – השאלה נשמרת, והתשובה המלאה מופיעה כאן אחרי הסנכרון של הבוקר (כל יום ב-6:47).</p>
  <form class="askbox" onsubmit="event.preventDefault();S.askQ=this.q.value;route()"><input name="q" value="${esc(q)}" placeholder="למשל: מה ההבדל בין ההצעה של צבי למכתב שלנו?" autofocus><button class="btn gold">חיפוש תשובה</button></form>
  <div class="chips">${sugg.map((x) => `<button class="chip" onclick="S.askQ=this.textContent;route()">${esc(x)}</button>`).join('')}</div>
  <div id="askOut"></div>
  <div class="card" style="margin-top:18px"><h3>שאלות לניתוח מלא ותשובות</h3>${asks.map((a) => { const d = D(a); return `<div class="ans"><h4>❓ ${esc(d.question)} <span class="tag ${d.status === 'נענה' ? 'green' : 'orange'}">${esc(d.status || 'ממתין')}</span></h4><div class="muted">${esc(d.asked_by || a.created_by || '')} · ${new Date(a.created_at).toLocaleString('he-IL')}</div>${d.answer ? `<div class="prose" style="margin-top:8px">${nl(d.answer)}</div>${(d.refs || []).map((k) => refLink(k)).join(' ')}` : '<div class="muted" style="margin-top:6px">התשובה תופיע כאן אחרי הניתוח.</div>'}</div>`; }).join('') || '<div class="empty">עוד לא נשלחו שאלות לניתוח</div>'}</div>`;
}
vAsk.after = () => {
  const q = S.askQ || '', el = $('#askOut'); if (!el || !q.trim()) return;
  const terms = qTerms(q), r = askSearch(q);
  const top = r.slice(0, 4).flatMap((o) => o.best.map((b) => ({ b, it: o.i }))).slice(0, 6);
  el.innerHTML = (r.length ? `<div class="ans"><h4>💡 מה מצאתי בחומר</h4><ul>${top.map((o) => `<li>${hl(o.b, terms)} <a href="${aHref(o.it)}" class="muted">(${esc(TYPE_HE[o.it.type])}: ${esc(D(o.it).title || D(o.it).name || '')})</a></li>`).join('')}</ul></div>
    <h3 style="margin-top:14px">המקורות הרלוונטיים</h3>${r.map((o) => `<div class="row card click" style="margin-bottom:8px" onclick="location.hash='${aHref(o.i).slice(1)}'"><div class="date">${esc(TYPE_HE[o.i.type])}</div><div class="body"><b>${esc(D(o.i).title || D(o.i).name || '')} ${intBadge(o.i)}</b><div class="muted">${o.best.map((b) => hl(b, terms)).join(' … ')}</div></div></div>`).join('')}`
    : '<div class="empty">לא מצאתי בחומר תשובה ישירה. אפשר לשלוח את השאלה לניתוח מלא.</div>')
    + `<div class="flex" style="margin-top:10px"><button class="btn" onclick="sendAsk()">שליחה לניתוח מלא ע"י Claude</button><span class="muted">התשובה תתבסס על כל החומר במערכת, המיילים והדרייב.</span></div>`;
};
async function sendAsk() { const q = (S.askQ || '').trim(); if (!q) return; await api('/api/items', { method: 'POST', body: { type: 'ask', data: { title: q, question: q, status: 'ממתין', asked_by: S.me.name } } }); await load(); route(); toast('השאלה נשלחה לניתוח ✓'); }

/* ---------- calendar ---------- */
function calEvents() {
  const ev = [];
  byType('meeting').forEach((m) => { const d = D(m); if (d.date) ev.push({ date: d.date, kind: 'meeting', title: (d.time ? d.time.split(/[–-]/)[0] + ' ' : '') + d.title, href: '#meeting/' + m.id, item: m }); });
  byType('task').forEach((t) => { const d = D(t); if (d.due && d.status !== 'הושלם') ev.push({ date: d.due, kind: 'task', title: '✓ ' + d.title, href: '#tasks', item: t }); });
  byType('alert').forEach((a) => { const d = D(a); if (d.due && d.status !== 'טופל') ev.push({ date: d.due, kind: 'alert', title: '⚠ ' + d.title, href: '#alerts', item: a }); });
  return ev;
}
function gcalLink(m) {
  const d = D(m); const [hh, mm] = ((d.time || '10:00').match(/\d{1,2}:\d{2}/) || ['10:00'])[0].split(':').map(Number);
  const pad = (n) => String(n).padStart(2, '0'); const ymd = d.date.replace(/-/g, '');
  const end = hh + 1 + (mm ? 0 : 0);
  const prep = location.origin + '/#meeting/' + m.id;
  return 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=' + encodeURIComponent(d.title) + '&dates=' + ymd + 'T' + pad(hh) + pad(mm) + '00/' + ymd + 'T' + pad(end) + pad(mm) + '00&ctz=Asia/Jerusalem&location=' + encodeURIComponent(d.place || '') + '&details=' + encodeURIComponent((d.summary || '') + '\n\nדף הכנה: ' + prep);
}
function icsFor(id) {
  const m = get(id), d = D(m); const [hh, mm] = ((d.time || '10:00').match(/\d{1,2}:\d{2}/) || ['10:00'])[0].split(':').map(Number);
  const pad = (n) => String(n).padStart(2, '0'); const ymd = d.date.replace(/-/g, '');
  const txt = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//NEXUS BH//HE', 'BEGIN:VEVENT', 'UID:nexus-bh-' + m.id + '@nexus-bh-app', 'DTSTART;TZID=Asia/Jerusalem:' + ymd + 'T' + pad(hh) + pad(mm) + '00', 'DTEND;TZID=Asia/Jerusalem:' + ymd + 'T' + pad(hh + 1) + pad(mm) + '00',
    'SUMMARY:' + d.title, 'LOCATION:' + (d.place || ''), 'DESCRIPTION:' + (d.summary || '').replace(/\n/g, '\\n') + '\\n' + location.origin + '/#meeting/' + m.id, 'BEGIN:VALARM', 'TRIGGER:-PT2H', 'ACTION:DISPLAY', 'DESCRIPTION:תזכורת', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], { type: 'text/calendar' })); a.download = 'פגישה ' + d.date + '.ics'; a.click();
}
function vCalendar() {
  const now = new Date(); if (!S.calM) S.calM = [now.getFullYear(), now.getMonth()];
  const [y, mo] = S.calM; const first = new Date(y, mo, 1); const start = new Date(first); start.setDate(1 - first.getDay());
  const ev = calEvents(); const key = (dt) => dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0') + '-' + String(dt.getDate()).padStart(2, '0');
  let cells = '';
  for (let k = 0; k < 42; k++) { const dt = new Date(start); dt.setDate(start.getDate() + k); const kk = key(dt); const es = ev.filter((e) => e.date.slice(0, 10) === kk);
    cells += `<div class="d ${dt.getMonth() !== mo ? 'o' : ''} ${kk === key(now) ? 't' : ''}"><b>${dt.getDate()}</b>${es.map((e) => `<a class="e ${e.kind}" href="${e.href}" title="${esc(e.title)}">${esc(e.title)}</a>`).join('')}</div>`; }
  const up = ev.filter((e) => (daysTo(e.date) ?? -1) >= 0).sort((a, b) => parseDate(a.date) - parseDate(b.date));
  const mName = first.toLocaleDateString('he-IL', { month: 'long', year: 'numeric' });
  return `<h1>יומן הפרויקט</h1><p class="muted">כל הפגישות, מועדי המשימות וההתראות במקום אחד. לכל פגישה יש דף הכנה, ואפשר להוסיף אותה ליומן גוגל או לכל יומן אחר בלחיצה. הסנכרון היומי מוסיף לכאן פגישות חדשות מהמיילים ומהיומן של ברוך.</p>
  <div class="flex"><button class="btn ghost sm" onclick="S.calM=[${mo === 0 ? y - 1 : y},${(mo + 11) % 12}];route()">→ חודש קודם</button><h2 style="margin:0">${mName}</h2><button class="btn ghost sm" onclick="S.calM=[${mo === 11 ? y + 1 : y},${(mo + 1) % 12}];route()">חודש הבא ←</button>
  <span class="sp"></span><span class="tag">פגישה</span><span class="tag orange">משימה</span><span class="tag red">התראה</span></div>
  <div class="cal" style="margin-top:10px">${['א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ש'].map((x) => `<div class="h">${x}</div>`).join('')}${cells}</div>
  <div class="card" style="margin-top:16px"><h3>מה בהמשך</h3>${up.map((e) => `<div class="row"><div class="date">${fmtD(e.date)}</div><div class="body"><a href="${e.href}"><b>${esc(e.title)}</b></a>${e.kind === 'meeting' ? `<div class="flex" style="margin-top:4px"><a class="btn sm" target="_blank" rel="noopener" href="${gcalLink(e.item)}">הוספה ליומן גוגל</a><button class="btn sm ghost" onclick="icsFor(${e.item.id})">הורדה ליומן אחר (‎.ics)</button><a class="btn sm ghost" href="#meeting/${e.item.id}">דף הכנה</a></div>` : ''}</div></div>`).join('') || '<div class="empty">אין אירועים קרובים</div>'}</div>`;
}

/* ---------- what-if calculator (business plan 16.10.2026 base case) ---------- */
const PRESETS = {
  zvi: { name: 'הצעה נגדית לצבי (30.11)', gate: 0, share: 30, invest: 0, rule: 'profit', rent: 100000, energy: 50, eur: 135.35, elig: 100, capex: 15.22 },
  zvi170: { name: 'צבי משלם דמי קליטה 170', gate: 170, share: 30, invest: 0, rule: 'profit', rent: 100000, energy: 50, eur: 135.35, elig: 100, capex: 15.22 },
  zech: { name: 'זכריה 50/50', gate: 170, share: 50, invest: 50, rule: 'full', rent: 100000, energy: 50, eur: 135.35, elig: 100, capex: 15.22 },
  alone: { name: 'בר הדס לבד (התוכנית העסקית)', gate: 170, share: 100, invest: 100, rule: 'full', rent: 0, energy: 0, eur: 135.35, elig: 100, capex: 15.22 },
};
let CALC = { ...PRESETS.zvi };
function model(p) {
  const Y = 10, ramp = [0.7, 0.9], mrv = [125000, 190550, 222788, 229473, 236358, 243447, 250751, 258273, 266021, 274002, 114233, 34606];
  const capex = p.capex * 1e6, price0 = p.eur * 3.4299, gate = p.gate, rent = p.rent, ePct = p.energy / 100;
  const gross = [];
  for (let y = 1; y <= Y; y++) { const e = 1.03 ** (y - 1), r = ramp[y - 1] ?? 1; gross[y + 2] = 9837 * r * (p.elig / 100) * price0 * e; }
  const comp = [], bh = [];
  let cum = -capex * (p.invest / 100), be = null; const cumArr = [];
  for (let y = 1; y <= Y + 2; y++) {
    const e = 1.03 ** (y - 1), r = y <= Y ? (ramp[y - 1] ?? 1) : 0, feed = 25411.8 * r, bc = 7128 * r;
    const cred = (gross[y] || 0) * 0.85;
    let rev = 0, cost = mrv[y - 1] || 0;
    if (y <= Y) {
      rev = feed * gate * e + 300 * 700 * e + 297335 * e + 310000 * ePct * e;
      cost += 2273630 * e + 19 * feed * e + 80 * (bc - 300) * e + rent * e + ((y === 5 || y === 8) ? 800000 * e : 0);
    }
    const profit = rev + cred - cost;
    comp.push(profit);
    let share;
    if (p.rule === 'full') share = profit * p.share / 100; else share = profit > 0 ? profit * p.share / 100 : 0;
    const bhy = share + (y <= Y ? rent * e + 310000 * e - 310000 * ePct * e : 0);
    bh.push(bhy); cum += bhy; cumArr.push(cum); if (be === null && cum >= 0 && y <= Y) be = y;
  }
  const compTotal = comp.reduce((a, b) => a + b, 0) - capex;
  return { comp, bh, cumArr, compTotal, bhTotal: cum, bhInvest: capex * p.invest / 100, be };
}
function vCalc() {
  const p = CALC;
  const f = (k, l, step, hint) => `<div><label>${l}</label><input type="number" step="${step}" value="${p[k]}" oninput="CALC['${k}']=+this.value;calcOut()">${hint ? `<div class="muted" style="font-size:.78rem">${hint}</div>` : ''}</div>`;
  return `<h1>מחשבון "מה אם"</h1><p class="muted">משנים מספר ורואים מיד מה קורה לחברה המשותפת ולבר הדס ב-10 שנים. הבסיס הוא התוכנית העסקית מ-16.10.2026 (72 טון יבש ביום, 7,128 טון ביוצ'אר, 9,837 טון CO₂ בשנה). הכסף מהקרדיטים מגיע שנתיים אחרי הייצור.</p>
  <div class="chips">${Object.entries(PRESETS).map(([k, v]) => `<button class="chip" onclick="CALC={...PRESETS.${k}};route()">${v.name}</button>`).join('')}</div>
  <div class="card"><div class="calc-in">
  ${f('gate', 'דמי קליטה לטון גזם (₪)', 10, 'נקודת איזון בתוכנית: 109 ₪. דובר על 50 ו-170')}
  ${f('share', 'אחוז בר הדס ברווח החברה', 1, '')}
  ${f('invest', 'אחוז מההקמה שבר הדס משקיע', 1, '0 = צבי מממן הכול')}
  <div><label>מתי בר הדס מקבל רווח</label><select onchange="CALC.rule=this.value;calcOut()"><option value="profit" ${p.rule === 'profit' ? 'selected' : ''}>רק משנים רווחיות (לא נושא בהפסד)</option><option value="full" ${p.rule === 'full' ? 'selected' : ''}>שותף מלא, גם בהפסד</option></select></div>
  ${f('rent', 'שכירות שנתית לבר הדס (₪)', 10000, 'הנחת עבודה. בדיקת השוק: 15–18 ₪ למ"ר בנוי לחודש')}
  ${f('energy', 'מחיר אנרגיה לבר הדס (% ממה שמשלם היום)', 5, 'היום המשק משלם כ-310 אלף ₪ בשנה')}
  ${f('eur', 'מחיר קרדיט לטון CO₂ (אירו)', 5, 'בתוכנית: 135.35 אירו')}
  ${f('elig', 'זכאות לקרדיטים (%)', 5, 'כמה מהקיבוע יוכר בפועל')}
  ${f('capex', 'עלות הקמה (מיליון ₪)', 0.1, 'בתוכנית 15.22. הצעת Haiqi החדשה גבוהה בכ-0.6 מ\'')}
  </div></div><div id="calcOut"></div>`;
}
vCalc.after = () => calcOut();
function calcOut() {
  const m = model(CALC), el = $('#calcOut'); if (!el) return;
  const max = Math.max(...m.comp.map(Math.abs), 1);
  el.innerHTML = `<div class="grid g4" style="margin-top:14px">
  <div class="card kpi"><span>רווח החברה ב-12 שנים (אחרי ההקמה)</span><b class="${m.compTotal < 0 ? 'neg' : 'pos'}">${mil(m.compTotal)}</b></div>
  <div class="card kpi"><span>נטו לבר הדס ב-12 שנים</span><b class="${m.bhTotal < 0 ? 'neg' : 'pos'}">${mil(m.bhTotal)}</b><span>כולל שכירות וחיסכון באנרגיה</span></div>
  <div class="card kpi"><span>השקעה של בר הדס</span><b>${mil(m.bhInvest)}</b></div>
  <div class="card kpi"><span>בר הדס מחזיר את ההשקעה</span><b>${m.bhInvest === 0 ? 'מיידית' : m.be ? 'בשנה ' + m.be : 'לא ב-10 שנים'}</b></div></div>
  <div class="card" style="margin-top:14px"><h3>רווח החברה המשותפת בכל שנה</h3><div class="bars">${m.comp.map((v, i) => `<div>${v >= 0 ? `<i style="height:${Math.max(2, (v / max) * 80)}%"></i>` : `<i class="n" style="height:${Math.max(2, (-v / max) * 80)}%"></i>`}<span>${i + 1}</span></div>`).join('')}</div>
  <div class="tbl" style="margin-top:12px"><table><tr><th>שנה</th>${m.comp.map((_, i) => `<th>${i + 1}</th>`).join('')}</tr>
  <tr><td>רווח החברה</td>${m.comp.map((v) => `<td class="num ${v < 0 ? 'neg' : ''}">${ils(v)}</td>`).join('')}</tr>
  <tr><td>לבר הדס</td>${m.bh.map((v) => `<td class="num ${v < 0 ? 'neg' : ''}">${ils(v)}</td>`).join('')}</tr>
  <tr><td>מצטבר בר הדס</td>${m.cumArr.map((v) => `<td class="num ${v < 0 ? 'neg' : ''}">${ils(v)}</td>`).join('')}</tr></table></div>
  <p class="muted">שנים 11–12: המתקן לפי התוכנית כבר לא מייצר, אבל נכנס הכסף מהקרדיטים של שנים 9–10. עלות ההקמה של החברה נרשמת לפני שנה 1. החישוב לפני מס ולפני מימון בנקאי.</p></div>`;
}

/* ---------- add / edit ---------- */
const FORMS = {
  document: { t: 'מסמך / הערה חדשה', f: [['title', 'כותרת'], ['category', 'קטגוריה', 'cat'], ['date', 'תאריך', 'date'], ['direction', 'כיוון', ['פנימי', 'נשלח', 'התקבל']], ['from', 'מאת'], ['url', 'קישור למסמך (דרייב / מייל)'], ['summary', 'בקצרה', 'ta'], ['meaning', 'מה זה אומר לנו', 'ta']] },
  task: { t: 'משימה חדשה', f: [['title', 'מה צריך לעשות'], ['owner', 'אחראי', ['ברוך איזון', 'איתן בר הדס', 'אסף בר הדס', 'כולם']], ['due', 'עד מתי', 'date'], ['note', 'הערה', 'ta']] },
  meeting: { t: 'פגישה חדשה', f: [['title', 'נושא'], ['date', 'תאריך', 'date'], ['time', 'שעה'], ['place', 'מקום'], ['kind', 'סוג', ['פרונטלית', 'זום', 'טלפון']], ['participants', 'משתתפים (מופרדים בפסיק)'], ['summary', 'סיכום / רקע', 'ta']] },
  question: { t: 'שאלה פתוחה', f: [['title', 'השאלה'], ['area', 'נושא', ['צבי כהן', 'זכריה', 'הקמה ורישוי', 'כספים', 'ציוד', 'קרדיט פחמן', 'אחר']], ['context', 'הקשר', 'ta']] },
  contact: { t: 'איש קשר', f: [['name', 'שם'], ['org', 'גוף'], ['role', 'תפקיד'], ['phone', 'טלפון'], ['email', 'מייל'], ['notes', 'הערות', 'ta']] },
};
function openAdd(type) {
  if (!type) {
    $('#modalBox').innerHTML = `<h2>מה רוצים להוסיף?</h2><div class="grid g2">${Object.entries(FORMS).filter(([k]) => k !== 'document').map(([k, v]) => `<button class="btn ghost" onclick="openAdd('${k}')">${v.t}</button>`).join('')}</div><div style="margin-top:14px"><button class="btn ghost" onclick="closeModal()">סגירה</button></div>`;
    return $('#modal').classList.remove('hidden');
  }
  formModal(type, null);
}
function formModal(type, item) {
  const F = FORMS[type]; const d = item ? D(item) : {};
  const cats = (byKey('set-cats') && D(byKey('set-cats')).order) || [];
  const field = ([k, l, kind]) => {
    let v = d[k] == null ? '' : d[k]; if (Array.isArray(v)) v = v.join(', ');
    if (kind === 'ta') return `<label>${l}</label><textarea name="${k}">${esc(v)}</textarea>`;
    if (kind === 'date') return `<label>${l}</label><input type="date" name="${k}" value="${esc(String(v).slice(0, 10))}">`;
    if (kind === 'cat') return `<label>${l}</label><select name="${k}">${cats.map((c) => `<option ${c === v ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>`;
    if (Array.isArray(kind)) return `<label>${l}</label><select name="${k}">${kind.map((c) => `<option ${c === v ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>`;
    return `<label>${l}</label><input name="${k}" value="${esc(v)}">`;
  };
  $('#modalBox').innerHTML = `<h2>${item ? 'עריכה' : F.t}</h2><form id="frm">${F.f.map(field).join('')}
  ${isAdmin() ? `<label><input type="checkbox" name="_internal" style="width:auto" ${item && item.visibility === 'internal' ? 'checked' : ''} ${item&&item.type==='document'&&item.visibility==='internal'?'onclick="event.preventDefault();toast(\'יש לבצע בדיקת שיתוף תחילה\')"':''}> פרטי – מנהל בלבד</label>` : ''}
  <div class="flex" style="margin-top:16px"><button class="btn" type="submit">שמירה</button><button class="btn ghost" type="button" onclick="closeModal()">ביטול</button></div></form>`;
  $('#modal').classList.remove('hidden');
  $('#frm').onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target), data = {};
    F.f.forEach(([k]) => { data[k] = fd.get(k) || ''; });
    if (type === 'meeting') data.participants = String(data.participants || '').split(',').map((s) => s.trim()).filter(Boolean);
    if (type === 'task' && !item) data.status = 'פתוח';
    if (type === 'question' && !item) data.status = 'פתוח';
    if (type === 'document' && !item) data.added_by = S.me.name;
    const vis = fd.get('_internal') ? 'internal' : 'all';
    if (item) { await api('/api/items/' + item.id, { method: 'PUT', body: { data, visibility: vis } }); }
    else { await api('/api/items', { method: 'POST', body: { type, data, visibility: vis } }); }
    closeModal(); await load(); route(); toast('נשמר ✓');
  };
}
function editItem(id) { const i = get(id); formModal(i.type, i); }
function closeModal() { $('#modal').classList.add('hidden'); }

boot();

/* ---------- "what's new" message: new files / emails since the last visit ---------- */
async function checkNews() {
  let r; try { r = await api('/api/news'); } catch (e) { return; }
  const list = (r && r.items) || []; if (!list.length) return;
  await load(); route();
  const docs = list.filter((x) => x.type === 'document'), mails = list.filter((x) => x.type === 'email');
  const cnt = (n, one, many) => n === 1 ? one : n + ' ' + many;
  const head = [docs.length ? cnt(docs.length, 'קובץ חדש', 'קבצים חדשים') : '', mails.length ? cnt(mails.length, 'מייל חדש', 'מיילים חדשים') : ''].filter(Boolean).join(' ו');
  const sync = byKey('set-sync'); const last = sync && D(sync).last ? new Date(D(sync).last) : null;
  const row = (x) => `<a class="nw-row" href="#${x.type === 'email' ? 'mailt' : 'doc'}/${x.id}" onclick="newsSeen()"><span class="nw-ic ${x.type === 'email' ? 'm' : 'd'}">${x.type === 'email' ? '✉' : '📄'}</span><span class="nw-t"><b>${esc(x.title)}</b>${x.internal ? ' <span class="tag gray">פרטי · מנהל בלבד</span>' : ' <span class="tag green">משותף · למורשים</span>'}<small>${x.type === 'email' ? (x.count ? x.count + ' הודעות בשרשור · ' : '') + 'התכתבויות מייל' : esc((x.folder || 'ספריית מסמכים').replace('קבוצת בר הדס משותף › ', ''))}</small></span><span class="nw-d">${fmtDT(x.new_at)}</span></a>`;
  $('#modalBox').innerHTML = `<div class="nw" dir="rtl"><div class="nw-h"><span class="nw-bell">🔔</span><div><b>${esc(head)}</b><small>נוספו לרשימת החדשות מאז שסימנת שקראת${last ? ' · סנכרון אחרון שתועד ' + last.toLocaleDateString('he-IL') + ' ' + last.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' }) : ''}</small></div></div>
  ${docs.length ? `<div class="nw-sec">קבצים חדשים (${docs.length})</div>${docs.map(row).join('')}` : ''}
  ${mails.length ? `<div class="nw-sec">מיילים חדשים (${mails.length})</div>${mails.map(row).join('')}` : ''}
  <div class="nw-f"><button class="btn" onclick="newsSeen()">קראתי, תודה</button></div></div>`;
  $('#modal').classList.remove('hidden');
}
async function newsSeen() { closeModal(); try { await api('/api/news/seen', { method: 'POST' }); } catch (e) {} }

/* Next check of the "עדכון קבצים" request: minute :02 of every hour, 06:02–23:02 Israel time. */
function nextSyncText(from) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(from).map((x) => [x.type, x.value]));
  let h = +p.hour, m = +p.minute, tomorrow = false;
  if (m >= 2) h += 1;
  if (h < 6) h = 6; else if (h > 23) { h = 6; tomorrow = true; }
  return (tomorrow ? 'מחר ב-' : 'ב-') + String(h).padStart(2, '0') + ':02';
}
