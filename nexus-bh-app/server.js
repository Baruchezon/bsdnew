// NEXUS BH - project control center for Meshek Bar Hadas (BSD)
const express = require('express');
const cookieParser = require('cookie-parser');
const crypto = require('crypto');
const path = require('path');
const { Pool } = require('pg');
const nodemailer = require('nodemailer');

const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false }, max: 5 });
const SYNC_KEY = process.env.SYNC_KEY || '';
const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '5mb' }));
app.use(cookieParser());

const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const COOKIE = 'nxbh';
const TYPES = ['document', 'meeting', 'task', 'alert', 'comparison', 'insight', 'question', 'contact', 'event', 'note', 'setting', 'ask'];

app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Referrer-Policy', 'no-referrer');
  res.set('X-Frame-Options', 'SAMEORIGIN');
  next();
});

async function userFromToken(token) {
  if (!token) return null;
  const r = await pool.query('select u.id,u.name,u.role from sessions s join users u on u.id=s.user_id where s.token_hash=$1 and s.expires > now() and u.active', [sha(token)]);
  return r.rows[0] || null;
}

/* ---------- login by e-mail code (sent from Baruch's mailbox) ---------- */
const MAIL_READY = !!(process.env.SMTP_USER && process.env.SMTP_PASS);
const mailer = MAIL_READY ? nodemailer.createTransport({ host: process.env.SMTP_HOST || 'smtp.gmail.com', port: +(process.env.SMTP_PORT || 465), secure: (process.env.SMTP_PORT || '465') === '465', auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } }) : null;
const MAIL_FROM = process.env.MAIL_FROM || `"ברוך איזון" <${process.env.SMTP_USER || ''}>`;
const normEmail = (e) => { let x = String(e || '').trim().toLowerCase().replace(/\s+/g, ''); const [a, d] = x.split('@'); if (d === 'gmail.com' || d === 'googlemail.com') x = a.split('+')[0].replace(/\./g, '') + '@gmail.com'; return x; };
async function userByEmail(email) {
  const e = normEmail(email); if (!e || !e.includes('@')) return null;
  const r = await pool.query('select id,name,role,email from users where email is not null and active');
  return r.rows.find((u) => String(u.email).split(',').map(normEmail).includes(e)) || null;
}
const SITE = process.env.SITE_URL || 'https://nexus-bh-app.onrender.com';
const escH = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
async function sendCode(u, to, invite) {
  const email = normEmail(to);
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  await pool.query(`insert into login_codes(email,user_id,code_hash,expires) values($1,$2,$3, now() + interval '${invite ? '24 hours' : '10 minutes'}')`, [email, u.id, sha(email + ':' + code)]);
  const first = escH(u.name.split(' ')[0]);
  const box = `<div style="font-size:34px;font-weight:700;letter-spacing:6px;margin:14px 0;color:#0b2d5c">${code}</div>`;
  const sign = `<br>ברוך איזון<br><span style="color:#C89B2C">BSD Business Brokers Israel</span> | 077-4446707`;
  let subject, html, text;
  if (invite) {
    subject = 'הוזמנת למערכת NEXUS BH – משק בר הדס';
    html = `<div dir="rtl" style="font-family:Arial,sans-serif;font-size:16px;line-height:1.6;color:#17365D">שלום ${first},<br><br>פתחתי לך משתמש במערכת <b>NEXUS BH</b> – מרכז הניהול של פרויקט הביוצ'אר והטריגנרציה במשק בר הדס. במערכת מרוכזים כל המסמכים, הצעות המחיר, סיכומי הפגישות, ההשוואות, המשימות וההתראות של הפרויקט.<br><br><b>איך נכנסים בפעם הראשונה:</b><ol style="margin:6px 0 6px 0;padding-right:20px"><li>פותחים את הכתובת: <a href="${SITE}">${SITE}</a></li><li>מקלידים את כתובת המייל הזו: <b dir="ltr">${escH(to)}</b></li><li>לוחצים על <b>"כבר קיבלתי קוד במייל"</b></li><li>מקלידים את הקוד הזה ולוחצים "כניסה":</li></ol>${box}הקוד בתוקף ל-24 שעות.<br><br><b>בפעמים הבאות:</b> המערכת זוכרת אותך במכשיר. במכשיר חדש – מקלידים את המייל, לוחצים "שלחו לי קוד", ומקבלים קוד חדש למייל.<br><br>שאלות? אפשר לפנות אליי בכל עת: 054-2424999.<br>${sign}</div>`;
    text = `שלום ${u.name.split(' ')[0]},\n\nפתחתי לך משתמש במערכת NEXUS BH – מרכז הניהול של פרויקט הביוצ'אר במשק בר הדס.\n\nאיך נכנסים:\n1. פותחים ${SITE}\n2. מקלידים את המייל ${to}\n3. לוחצים "כבר קיבלתי קוד במייל"\n4. מקלידים את הקוד: ${code}\n\nהקוד בתוקף ל-24 שעות. בפעמים הבאות: מקלידים מייל, לוחצים "שלחו לי קוד".\n\nברוך איזון\nBSD Business Brokers Israel | 077-4446707 | 054-2424999`;
  } else {
    subject = `קוד כניסה ל-NEXUS BH: ${code}`;
    html = `<div dir="rtl" style="font-family:Arial,sans-serif;font-size:16px;color:#17365D">שלום ${first},<br><br>קוד הכניסה שלך למערכת <b>NEXUS BH – משק בר הדס</b>:${box}הקוד בתוקף ל-10 דקות.<br>אם לא ביקשת קוד, אפשר להתעלם מהמייל.<br>${sign}</div>`;
    text = `שלום ${u.name.split(' ')[0]},\n\nקוד הכניסה שלך למערכת NEXUS BH: ${code}\nהקוד בתוקף ל-10 דקות.\n\nברוך איזון\nBSD Business Brokers Israel | 077-4446707`;
  }
  await mailer.sendMail({ from: MAIL_FROM, to, subject, html, text });
}
app.post('/api/login/request', async (req, res) => {
  try {
    if (!MAIL_READY) return res.status(503).json({ error: 'mail_not_ready' });
    const email = normEmail(req.body && req.body.email);
    const recent = await pool.query("select count(*)::int n from login_codes where email=$1 and created_at > now() - interval '15 minutes'", [email]);
    if (recent.rows[0].n >= 3) return res.status(429).json({ error: 'too_many' });
    const u = await userByEmail(email);
    if (u) await sendCode(u, String(req.body.email).trim(), false);
    else {
      await pool.query("insert into login_codes(email,user_id,code_hash,expires) values($1,null,'x', now())", [email]);
    }
    res.json({ ok: true });
  } catch (e) { console.error('login/request', e.message); res.status(500).json({ error: 'send_failed' }); }
});
app.post('/api/login/verify', async (req, res) => {
  try {
    const email = normEmail(req.body && req.body.email); const code = String((req.body && req.body.code) || '').replace(/\D/g, '');
    const u = await userByEmail(email);
    if (!u) return res.status(400).json({ error: 'expired' });
    const r = await pool.query("select id,email,user_id,code_hash,attempts from login_codes where user_id=$1 and expires > now() and used=false and attempts < 5 order by id desc", [u.id]);
    if (!r.rows.length) return res.status(400).json({ error: 'expired' });
    const row = r.rows.find((x) => x.code_hash === sha(x.email + ':' + code) || x.code_hash === sha(email + ':' + code));
    if (!row) { await pool.query('update login_codes set attempts=attempts+1 where id=$1', [r.rows[0].id]); return res.status(400).json({ error: 'wrong' }); }
    await pool.query('update login_codes set used=true where id=$1', [row.id]);
    const token = crypto.randomBytes(24).toString('base64url');
    await pool.query("insert into sessions(token_hash,user_id,expires) values($1,$2, now() + interval '400 days')", [sha(token), row.user_id]);
    await pool.query('update users set last_seen=now() where id=$1', [row.user_id]);
    res.cookie(COOKIE, token, { httpOnly: true, secure: true, sameSite: 'lax', maxAge: 400 * 24 * 3600 * 1000 });
    res.json({ ok: true });
  } catch (e) { console.error('login/verify', e.message); res.status(500).json({ error: 'server' }); }
});

// personal links were retired: login is by e-mail code only
app.get('/u/:token', (req, res) => res.redirect('/'));

app.get('/logout', async (req, res) => { try { if (req.cookies[COOKIE]) await pool.query('delete from sessions where token_hash=$1', [sha(req.cookies[COOKIE])]); } catch (e) {} res.clearCookie(COOKIE); res.redirect('/'); });

async function auth(req, res, next) {
  try {
    const key = req.get('x-sync-key');
    if (SYNC_KEY && key && key.length > 20 && crypto.timingSafeEqual(Buffer.from(sha(key)), Buffer.from(sha(SYNC_KEY)))) {
      req.user = { id: 0, name: 'סנכרון', role: 'admin', sync: true };
      return next();
    }
    const u = await userFromToken(req.cookies[COOKIE]);
    if (!u) return res.status(401).json({ error: 'not_logged_in' });
    req.user = u;
    next();
  } catch (e) { res.status(500).json({ error: 'server' }); }
}
const isAdmin = (req) => req.user && req.user.role === 'admin';

// Exclude BSD's own billing records from project views, without deleting originals.
function isPrivateBilling(item){
 const d=item.data||{};
 const norm=(v)=>String(v||'').replace(/[\u0591-\u05c7]/g,'').replace(/[_\u2010-\u2015-]+/g,' ').trim();
 const billing=(v)=>/^(?:(?:re|fw|fwd|הועבר|השב)\s*:\s*)*(?:חשבוני(?:ת|ות)\s+(?:מס|זיכוי|קבלה)|חשב(?:ון|ונות)\s+זיכוי|קבל(?:ה|ות)(?:\s|$)|(?:tax\s*)?invoice(?:credit|receipt)?(?:\b|\d)|credit\s*(?:note|invoice)(?:\b|\d)|receipt(?:\b|\d))/i.test(norm(v));
 // Private BSD retainer proposal, including the linked document, is excluded from BH.
 if(item.type==='email' && (item.ext_key==='em-1a23af83b0aa2c64' || /^(?:(?:re|fw|fwd|הועבר|השב)\s*:\s*)*הצעה\s+לריטיינר\s+חודשי\s*$/i.test(norm(d.subject||d.title)))) return true;
 if(item.type==='document' && (item.ext_key==='d-retainer' || /^הצעה\s+לליווי\s+עסקי\s+חודשי\s*\(ריטיינר\)\s*$/i.test(norm(d.title)))) return true;
 const source=[d.from,d.author,d.org,...(Array.isArray(d.participants)?d.participants:[])].join(' ');
 const sent=d.direction==='נשלח'||/invoice\s*4\s*u/i.test(source)||(item.type==='document'&&d.org==='BSD');
 if(item.type==='alert')return item.ext_key==='a-credit-50010';
 if(item.type==='email'){
  const messages=Array.isArray(d.messages)?d.messages:[];
  const provider=messages.some(m=>/invoice\s*4\s*u/i.test(String(m.from||'')+' '+String(m.name||'')));
  const outgoing=sent||provider||messages.some(m=>m.dir==='נשלח');
  const files=messages.flatMap(m=>Array.isArray(m.att)?m.att:[]);
  return outgoing&&(billing(d.subject||d.title)||(files.length>0&&files.every(billing)&&(provider||/invoice\s*4\s*u/i.test(source))));
 }
 if(item.type==='document')return sent&&(billing(d.doc_type)||billing(d.title));
 return false;
}

// A release is recorded once per deployed build, not on every login or restart.
// Daily version numbers advance only on days with a deployment, in Israel time.
const RELEASE_BASE_DAY = '2026-12-10';
const RELEASE_BASE_VERSION = 2;
let releasePromise;
async function registerRelease() {
  const build = JSON.parse(require('fs').readFileSync(path.join(__dirname,'release-build.json'),'utf8'));
  if (!build.builtAt || !Number.isFinite(Date.parse(build.builtAt))) throw new Error('Missing build timestamp');
  const key = (build.commit || 'build') + ':' + build.builtAt;
  await pool.query("create table if not exists nexus_bh_releases (release_key text primary key, released_at timestamptz not null, release_day date not null)");
  await pool.query("insert into nexus_bh_releases(release_key,released_at,release_day) values('baseline-v2','2026-12-10T09:06:35Z',$1::date) on conflict do nothing",[RELEASE_BASE_DAY]);
  await pool.query("insert into nexus_bh_releases(release_key,released_at,release_day) values($1,now(),(now() at time zone 'Asia/Jerusalem')::date) on conflict do nothing",[key]);
  const r = await pool.query("select r.released_at, (select count(distinct x.release_day)::int from nexus_bh_releases x where x.release_day >= $2::date and x.release_day <= r.release_day) as days from nexus_bh_releases r where r.release_key=$1",[key,RELEASE_BASE_DAY]);
  if (!r.rows[0]) throw new Error('Release not recorded');
  return {version:String(RELEASE_BASE_VERSION+Math.max(0,r.rows[0].days-1))+'.0',updatedAt:r.rows[0].released_at};
}
function releaseInfo() {
  if (!releasePromise) releasePromise = registerRelease().catch(e=>{releasePromise=undefined;console.error('Release metadata:',e.message);return null;});
  return releasePromise;
}
app.get('/api/me', auth, async (req,res) => {
  res.json({name:req.user.name,role:req.user.role,release:await releaseInfo()});
});

app.get('/api/items', auth, async (req, res) => {
  const params = [];
  let where = '1=1';
  if (req.query.type) { params.push(req.query.type); where += ` and type=$${params.length}`; }
  if (!isAdmin(req)) where += " and visibility='all'";
  const r = await pool.query(`select i.id,i.type,i.visibility,(i.data - 'fulltext') as data,i.ext_key,i.created_by,i.created_at,i.updated_at,
     (select count(*) from comments c where c.item_id=i.id)::int as comments
     from items i where ${where} order by i.id`, params);
  res.json(r.rows.filter((item) => !isPrivateBilling(item)));
});

function cleanData(d) { return (d && typeof d === 'object' && !Array.isArray(d)) ? d : {}; }

app.post('/api/items', auth, async (req, res) => {
  const { type, data } = req.body || {};
  if (isPrivateBilling({type, data})) return res.status(400).json({ error: 'private_billing' });
  if (!TYPES.includes(type)) return res.status(400).json({ error: 'type' });
  const vis = isAdmin(req) && req.body.visibility === 'internal' ? 'internal' : 'all';
  const r = await pool.query('insert into items(type,visibility,data,created_by) values($1,$2,$3,$4) returning *', [type, vis, cleanData(data), req.user.name]);
  await pool.query('insert into activity(who,what,item_id) values($1,$2,$3)', [req.user.name, 'הוסיף ' + (cleanData(data).title || type), r.rows[0].id]);
  res.json(r.rows[0]);
});

app.put('/api/items/:id', auth, async (req, res) => {
  SEARCH_CACHE.at = 0;
  const id = +req.params.id;
  const cur = await pool.query('select * from items where id=$1', [id]);
  const it = cur.rows[0];
  if (!it || isPrivateBilling(it) || (it.visibility === 'internal' && !isAdmin(req))) return res.status(404).json({ error: 'nf' });
  const data = { ...it.data, ...cleanData(req.body.data) };
  if (isPrivateBilling({...it, data})) return res.status(400).json({ error: 'private_billing' });
  let vis = it.visibility;
  if (isAdmin(req) && ['all', 'internal'].includes(req.body.visibility)) vis = req.body.visibility;
  const r = await pool.query('update items set data=$1, visibility=$2, updated_at=now() where id=$3 returning *', [data, vis, id]);
  await pool.query('insert into activity(who,what,item_id) values($1,$2,$3)', [req.user.name, 'עדכן ' + (data.title || it.type), id]);
  res.json(r.rows[0]);
});

app.delete('/api/items/:id', auth, async (req, res) => {
  if (!isAdmin(req)) return res.status(403).json({ error: 'admin' });
  await pool.query('delete from items where id=$1', [+req.params.id]);
  res.json({ ok: true });
});

// bulk upsert by ext_key (sync)
app.post('/api/bulk', auth, async (req, res) => {
  if (!isAdmin(req)) return res.status(403).json({ error: 'admin' });
  const list = Array.isArray(req.body.items) ? req.body.items : [];
  let n = 0;
  for (const x of list) {
    if (!TYPES.includes(x.type) || !x.ext_key || isPrivateBilling(x)) continue;
    const vis = x.visibility === 'internal' ? 'internal' : 'all';
    await pool.query(`insert into items(type,visibility,data,ext_key,created_by) values($1,$2,$3,$4,$5)
      on conflict (ext_key) do update set type=excluded.type, visibility=excluded.visibility,
      data = case when $6::boolean and items.data ? 'status' then excluded.data || jsonb_build_object('status', items.data->'status') else excluded.data end,
      updated_at=now()`, [x.type, vis, cleanData(x.data), x.ext_key, req.user.name, !!req.body.keepStatus]);
    n++;
  }
  if (req.body.removeMissingPrefix) {
    const keys = list.map((x) => x.ext_key).filter(Boolean);
    await pool.query('delete from items where ext_key like $1 and not (ext_key = any($2))', [req.body.removeMissingPrefix + '%', keys]);
  }
  await pool.query('insert into activity(who,what) values($1,$2)', [req.user.name, `סנכרון: ${n} פריטים`]);
  res.json({ ok: true, n });
});

app.get('/api/items/:id/comments', auth, async (req, res) => {
  const it = (await pool.query('select visibility,type,data,ext_key from items where id=$1', [+req.params.id])).rows[0];
  if (!it || isPrivateBilling(it) || (it.visibility === 'internal' && !isAdmin(req))) return res.json([]);
  const r = await pool.query('select id,author,body,created_at from comments where item_id=$1 order by id', [+req.params.id]);
  res.json(r.rows);
});
app.post('/api/items/:id/comments', auth, async (req, res) => {
  const body = String((req.body || {}).body || '').trim().slice(0, 5000);
  if (!body) return res.status(400).json({ error: 'empty' });
  const it = (await pool.query('select visibility,type,data,ext_key from items where id=$1', [+req.params.id])).rows[0];
  if (!it || isPrivateBilling(it) || (it.visibility === 'internal' && !isAdmin(req))) return res.status(404).json({ error: 'nf' });
  const r = await pool.query('insert into comments(item_id,author,body) values($1,$2,$3) returning *', [+req.params.id, req.user.name, body]);
  await pool.query('insert into activity(who,what,item_id) values($1,$2,$3)', [req.user.name, 'הגיב על ' + (it.data.title || ''), +req.params.id]);
  res.json(r.rows[0]);
});

app.get('/api/activity', auth, async (req, res) => {
  const r = await pool.query(`select a.who,a.what,a.item_id,a.at,i.type,i.data,i.ext_key from activity a left join items i on i.id=a.item_id
    where ($1::boolean or a.item_id is null or i.visibility='all') order by a.id desc limit 40`, [isAdmin(req)]);
  res.json(r.rows.filter((item) => !isPrivateBilling(item)).map(({who,what,item_id,at}) => ({who,what,item_id,at})));
});

// admin (super-admin): users and e-mail invitations
app.get('/api/admin/users', auth, async (req, res) => {
  if (!isAdmin(req)) return res.status(403).json({ error: 'admin' });
  const r = await pool.query('select id,name,role,email,active,last_seen,created_at from users order by id');
  res.json(r.rows);
});
app.post('/api/admin/users', auth, async (req, res) => {
  if (!isAdmin(req)) return res.status(403).json({ error: 'admin' });
  if (!MAIL_READY) return res.status(503).json({ error: 'mail_not_ready' });
  const name = String((req.body || {}).name || '').trim().slice(0, 60);
  const email = String((req.body || {}).email || '').trim();
  if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(400).json({ error: 'input' });
  if (await userByEmail(email)) return res.status(409).json({ error: 'exists' });
  const r = await pool.query("insert into users(name,role,token_hash,email,active) values($1,'member',$2,$3,true) returning id,name", [name, sha(crypto.randomBytes(24)), email]);
  try { await sendCode(r.rows[0], email, true); } catch (e) { console.error('invite', e.message); return res.status(502).json({ error: 'send_failed', id: r.rows[0].id }); }
  await pool.query('insert into activity(who,what) values($1,$2)', [req.user.name, 'הוסיף משתמש: ' + name]);
  res.json({ ok: true });
});
app.post('/api/admin/users/:id/invite', auth, async (req, res) => {
  if (!isAdmin(req)) return res.status(403).json({ error: 'admin' });
  if (!MAIL_READY) return res.status(503).json({ error: 'mail_not_ready' });
  const r = await pool.query('select id,name,email,active from users where id=$1', [+req.params.id]);
  const u = r.rows[0]; if (!u || !u.email) return res.status(404).json({ error: 'nf' });
  await pool.query('update users set active=true where id=$1', [u.id]);
  try { await sendCode(u, u.email.split(',')[0].trim(), true); } catch (e) { return res.status(502).json({ error: 'send_failed' }); }
  res.json({ ok: true });
});
app.post('/api/admin/users/:id/block', auth, async (req, res) => {
  if (!isAdmin(req)) return res.status(403).json({ error: 'admin' });
  if (+req.params.id === req.user.id) return res.status(400).json({ error: 'self' });
  await pool.query('update users set active=false where id=$1', [+req.params.id]);
  await pool.query('delete from sessions where user_id=$1', [+req.params.id]);
  res.json({ ok: true });
});
app.delete('/api/admin/users/:id', auth, async (req, res) => {
  if (!isAdmin(req)) return res.status(403).json({ error: 'admin' });
  if (+req.params.id === req.user.id) return res.status(400).json({ error: 'self' });
  await pool.query('delete from users where id=$1 and role<>$2', [+req.params.id, 'admin']);
  res.json({ ok: true });
});

/* ---------- users list (names only), sync request, full-text search ---------- */
app.get('/api/users', auth, async (req, res) => {
  const r = await pool.query('select name from users where active order by id');
  res.json(r.rows.map((x) => x.name));
});
app.post('/api/sync-request', auth, async (req, res) => {
  const data = { title: 'בקשת עדכון קבצים', status: 'ממתין', requested_at: new Date().toISOString(), by: req.user.name };
  await pool.query("insert into items(type,visibility,data,ext_key,created_by) values('setting','all',$1,'set-sync-req',$2) on conflict (ext_key) do update set data=excluded.data, updated_at=now()", [data, req.user.name]);
  await pool.query('insert into activity(who,what) values($1,$2)', [req.user.name, 'ביקש עדכון קבצים']);
  res.json({ ok: true, ...data });
});
/* ---------- "what's new" message on opening the system ---------- */
let newsReady;
function ensureNews(){ if(!newsReady) newsReady=pool.query('alter table users add column if not exists news_seen_at timestamptz').catch(e=>{newsReady=undefined;throw e;}); return newsReady; }
app.get('/api/news', auth, async (req, res) => {
  if (req.user.sync) return res.json({ items: [] });
  await ensureNews();
  const u = await pool.query('select news_seen_at from users where id=$1', [req.user.id]);
  let since = u.rows[0] && u.rows[0].news_seen_at;
  if (!since) { const r = await pool.query('update users set news_seen_at=now() where id=$1 returning news_seen_at', [req.user.id]); return res.json({ since: r.rows[0].news_seen_at, items: [] }); }
  const r = await pool.query(`select i.id,i.type,i.visibility,i.ext_key,(i.data - 'fulltext' - 'messages') as data,
      coalesce((i.data->>'new_at')::timestamptz, i.created_at) as new_at
    from items i where i.type in ('document','email')
      and coalesce((i.data->>'new_at')::timestamptz, i.created_at) > $1 ${isAdmin(req) ? '' : "and i.visibility='all'"}
    order by 6 desc limit 60`, [since]);
  const items = r.rows.filter((x) => !isPrivateBilling(x)).map((x) => ({ id: x.id, type: x.type, title: x.data.title || x.data.subject || '', date: x.data.date || '', folder: x.data.folder || '', count: x.data.count || null, new_at: x.new_at, internal: x.visibility === 'internal' }));
  res.json({ since, items });
});
app.post('/api/news/seen', auth, async (req, res) => {
  if (req.user.sync) return res.json({ ok: true });
  await ensureNews();
  await pool.query('update users set news_seen_at=now() where id=$1', [req.user.id]);
  res.json({ ok: true });
});
app.put('/api/admin/doctext', auth, async (req, res) => {
  if (!isAdmin(req)) return res.status(403).json({ error: 'admin' });
  const { ext_key, text } = req.body || {};
  if (!ext_key || typeof text !== 'string') return res.status(400).json({ error: 'input' });
  await pool.query('insert into doc_text(ext_key,body) values($1,$2) on conflict (ext_key) do update set body=excluded.body, updated_at=now()', [ext_key, text.slice(0, 400000)]);
  SEARCH_CACHE.at = 0;
  res.json({ ok: true });
});
app.get('/api/items/:id/text', auth, async (req, res) => {
  const r = await pool.query("select i.visibility,i.type,i.data,i.ext_key, coalesce(i.data->>'fulltext', t.body, '') as body from items i left join doc_text t on t.ext_key=i.ext_key where i.id=$1", [+req.params.id]);
  const x = r.rows[0];
  if (!x || isPrivateBilling(x) || (x.visibility === 'internal' && !isAdmin(req))) return res.status(404).json({ error: 'nf' });
  res.json({ text: x.body });
});
const SEARCH_CACHE = { at: 0, docs: [] };
const sNorm = (s) => String(s || '').toLowerCase().replace(/[֑-ׇ]/g, '').replace(/[״"׳'`]/g, '').replace(/(\d),(?=\d{3})/g, '$1').replace(/[–—]/g, '-').replace(/\s+/g, ' ');
function sVariants(w) {
  const v = new Set([w]);
  if (/^[א-ת]+$/.test(w)) {
    const pre = [w];
    if (w.length > 4 && /^(וה|שה|וב|ול|ומ|מה|בה|לה|כש|וש|כה)/.test(w)) pre.push(w.slice(2));
    if (w.length > 3 && /^[והבלמשכ]/.test(w)) pre.push(w.slice(1));
    for (const p of pre) {
      v.add(p);
      if (p.length > 4 && /(ים|ות)$/.test(p)) v.add(p.slice(0, -2));
      if (p.length > 3 && /[הת]$/.test(p)) v.add(p.slice(0, -1));
    }
  }
  return [...v].filter((x) => x.length >= 3 || /\d/.test(x) || (x.length >= 2 && /[a-z]/.test(x)));
}
async function searchDocs() {
  if (Date.now() - SEARCH_CACHE.at < 60000) return SEARCH_CACHE.docs;
  const r = await pool.query("select i.id,i.visibility,i.data,i.type,i.ext_key,i.updated_at, coalesce(i.data->>'fulltext', t.body, '') as body from items i left join doc_text t on t.ext_key=i.ext_key where i.type='document'");
  SEARCH_CACHE.docs = r.rows.filter((x) => !isPrivateBilling(x)).map((x) => {
    const d = x.data || {};
    const meta = [d.title, d.doc_type, d.author, d.org, d.recipients, d.from, d.to, d.purpose, d.category, (d.topics || []).join(' '), d.date, d.summary, d.meaning,
      (d.numbers || []).map((n) => n.join(' ')).join(' · '), (d.flags || []).join(' · '), (d.actions || []).join(' · ')].filter(Boolean).join('\n');
    const raw = meta + '\n' + x.body;
    return { id: x.id, visibility: x.visibility, title: d.title || '', raw, norm: sNorm(raw), ntitle: sNorm(d.title), hasBody: !!x.body };
  });
  SEARCH_CACHE.at = Date.now();
  return SEARCH_CACHE.docs;
}
app.get('/api/search', auth, async (req, res) => {
  try {
    const q = String(req.query.q || '').slice(0, 200);
    const phrases = []; const rest = q.replace(/"([^"]+)"|״([^״]+)״/g, (m, a, b) => { phrases.push(sNorm(a || b).trim()); return ' '; });
    const words = [...new Set(sNorm(rest).split(/[\s,;:!?()\[\]]+/).filter((w) => w.length > 1))];
    const groups = [...phrases.filter(Boolean).map((p) => ({ v: [p], ph: true })), ...words.map((w) => ({ v: sVariants(w).length ? sVariants(w) : [w] }))];
    const needles = [...new Set(groups.flatMap((g) => g.v))];
    if (!groups.length) return res.json({ q, results: [] });
    const docs = (await searchDocs()).filter((x) => x.visibility === 'all' || isAdmin(req));
    const out = [];
    for (const x of docs) {
      let score = 0, ok = true;
      const hit = [];
      for (const g of groups) {
        let best = 0, bn = null;
        for (const n of g.v) { let c = 0, i = x.norm.indexOf(n); while (i >= 0 && c < 50) { c++; i = x.norm.indexOf(n, i + n.length); } if (c > best || (c && bn && n.length > bn.length && c === best)) { best = c; bn = n; } }
        if (!best) { ok = false; break; }
        hit.push(bn); score += Math.min(best, 20) + (g.v.some((n) => x.ntitle.includes(n)) ? 25 : 0) + (g.ph ? 10 : 0);
      }
      if (!ok) continue;
      const snips = []; const seen = new Set();
      for (const n of hit) {
        let i = x.norm.indexOf(n), k = 0;
        while (i >= 0 && k < 2 && snips.length < 4) {
          const b = Math.max(0, i - 90); const key = Math.floor(b / 120);
          if (!seen.has(key)) { seen.add(key); snips.push((b > 0 ? '…' : '') + x.norm.slice(b, i + n.length + 110).trim() + '…'); k++; }
          i = x.norm.indexOf(n, i + n.length + 60);
        }
      }
      out.push({ id: x.id, title: x.title, score, snippets: snips, fulltext: x.hasBody });
    }
    out.sort((a, b) => b.score - a.score);
    res.json({ q, needles, count: out.length, results: out });
  } catch (e) { console.error('search', e.message); res.status(500).json({ error: 'server' }); }
});

app.get('/healthz', async (req, res) => { try { await pool.query('select 1'); res.send('ok'); } catch (e) { res.status(500).send('db'); } });

app.use(express.static(path.join(__dirname, 'public'), { index: false, maxAge: '5m' }));
app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

const port = process.env.PORT || 10000;
app.listen(port, () => { console.log('NEXUS BH on', port); void releaseInfo(); });
