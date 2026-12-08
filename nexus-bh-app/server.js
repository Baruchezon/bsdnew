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
  const h = sha(token);
  let r = await pool.query('select id,name,role from users where token_hash=$1', [h]);
  if (r.rows[0]) return r.rows[0];
  r = await pool.query('select u.id,u.name,u.role from sessions s join users u on u.id=s.user_id where s.token_hash=$1 and s.expires > now()', [h]);
  return r.rows[0] || null;
}

/* ---------- login by e-mail code (sent from Baruch's mailbox) ---------- */
const MAIL_READY = !!(process.env.SMTP_USER && process.env.SMTP_PASS);
const mailer = MAIL_READY ? nodemailer.createTransport({ host: process.env.SMTP_HOST || 'smtp.gmail.com', port: +(process.env.SMTP_PORT || 465), secure: (process.env.SMTP_PORT || '465') === '465', auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } }) : null;
const MAIL_FROM = process.env.MAIL_FROM || `"ברוך איזון" <${process.env.SMTP_USER || ''}>`;
const normEmail = (e) => { let x = String(e || '').trim().toLowerCase().replace(/\s+/g, ''); const [a, d] = x.split('@'); if (d === 'gmail.com' || d === 'googlemail.com') x = a.split('+')[0].replace(/\./g, '') + '@gmail.com'; return x; };
async function userByEmail(email) {
  const e = normEmail(email); if (!e || !e.includes('@')) return null;
  const r = await pool.query('select id,name,role,email from users where email is not null');
  return r.rows.find((u) => String(u.email).split(',').map(normEmail).includes(e)) || null;
}
app.post('/api/login/request', async (req, res) => {
  try {
    if (!MAIL_READY) return res.status(503).json({ error: 'mail_not_ready' });
    const email = normEmail(req.body && req.body.email);
    const recent = await pool.query("select count(*)::int n from login_codes where email=$1 and created_at > now() - interval '15 minutes'", [email]);
    if (recent.rows[0].n >= 3) return res.status(429).json({ error: 'too_many' });
    const u = await userByEmail(email);
    if (u) {
      const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
      await pool.query("insert into login_codes(email,user_id,code_hash,expires) values($1,$2,$3, now() + interval '10 minutes')", [email, u.id, sha(email + ':' + code)]);
      await mailer.sendMail({ from: MAIL_FROM, to: String(req.body.email).trim(), subject: `קוד כניסה ל-NEXUS BH: ${code}`,
        text: `שלום ${u.name.split(' ')[0]},\n\nקוד הכניסה שלך למערכת NEXUS BH – משק בר הדס: ${code}\nהקוד בתוקף ל-10 דקות.\n\nאם לא ביקשת קוד, אפשר להתעלם מהמייל.\n\nברוך איזון\nBSD Business Brokers Israel | 077-4446707`,
        html: `<div dir="rtl" style="font-family:Arial,sans-serif;font-size:16px;color:#17365D">שלום ${u.name.split(' ')[0]},<br><br>קוד הכניסה שלך למערכת <b>NEXUS BH – משק בר הדס</b>:<div style="font-size:34px;font-weight:700;letter-spacing:6px;margin:16px 0;color:#0b2d5c">${code}</div>הקוד בתוקף ל-10 דקות.<br>אם לא ביקשת קוד, אפשר להתעלם מהמייל.<br><br>ברוך איזון<br><span style="color:#C89B2C">BSD Business Brokers Israel</span> | 077-4446707</div>` });
    } else {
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

// personal link -> cookie
app.get('/u/:token', async (req, res) => {
  try {
    const u = await userFromToken(req.params.token);
    if (!u) return res.redirect('/?bad=1');
    res.cookie(COOKIE, req.params.token, { httpOnly: true, secure: true, sameSite: 'lax', maxAge: 400 * 24 * 3600 * 1000 });
    await pool.query('update users set last_seen=now() where id=$1', [u.id]);
    res.redirect('/');
  } catch (e) { res.status(500).send('שגיאה'); }
});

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

app.get('/api/me', auth, (req, res) => res.json({ name: req.user.name, role: req.user.role }));

app.get('/api/items', auth, async (req, res) => {
  const params = [];
  let where = '1=1';
  if (req.query.type) { params.push(req.query.type); where += ` and type=$${params.length}`; }
  if (!isAdmin(req)) where += " and visibility='all'";
  const r = await pool.query(`select i.id,i.type,i.visibility,i.data,i.ext_key,i.created_by,i.created_at,i.updated_at,
     (select count(*) from comments c where c.item_id=i.id)::int as comments
     from items i where ${where} order by i.id`, params);
  res.json(r.rows);
});

function cleanData(d) { return (d && typeof d === 'object' && !Array.isArray(d)) ? d : {}; }

app.post('/api/items', auth, async (req, res) => {
  const { type, data } = req.body || {};
  if (!TYPES.includes(type)) return res.status(400).json({ error: 'type' });
  const vis = isAdmin(req) && req.body.visibility === 'internal' ? 'internal' : 'all';
  const r = await pool.query('insert into items(type,visibility,data,created_by) values($1,$2,$3,$4) returning *', [type, vis, cleanData(data), req.user.name]);
  await pool.query('insert into activity(who,what,item_id) values($1,$2,$3)', [req.user.name, 'הוסיף ' + (cleanData(data).title || type), r.rows[0].id]);
  res.json(r.rows[0]);
});

app.put('/api/items/:id', auth, async (req, res) => {
  const id = +req.params.id;
  const cur = await pool.query('select * from items where id=$1', [id]);
  const it = cur.rows[0];
  if (!it || (it.visibility === 'internal' && !isAdmin(req))) return res.status(404).json({ error: 'nf' });
  const data = { ...it.data, ...cleanData(req.body.data) };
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
    if (!TYPES.includes(x.type) || !x.ext_key) continue;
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
  const it = (await pool.query('select visibility from items where id=$1', [+req.params.id])).rows[0];
  if (!it || (it.visibility === 'internal' && !isAdmin(req))) return res.json([]);
  const r = await pool.query('select id,author,body,created_at from comments where item_id=$1 order by id', [+req.params.id]);
  res.json(r.rows);
});
app.post('/api/items/:id/comments', auth, async (req, res) => {
  const body = String((req.body || {}).body || '').trim().slice(0, 5000);
  if (!body) return res.status(400).json({ error: 'empty' });
  const it = (await pool.query('select visibility,data from items where id=$1', [+req.params.id])).rows[0];
  if (!it || (it.visibility === 'internal' && !isAdmin(req))) return res.status(404).json({ error: 'nf' });
  const r = await pool.query('insert into comments(item_id,author,body) values($1,$2,$3) returning *', [+req.params.id, req.user.name, body]);
  await pool.query('insert into activity(who,what,item_id) values($1,$2,$3)', [req.user.name, 'הגיב על ' + (it.data.title || ''), +req.params.id]);
  res.json(r.rows[0]);
});

app.get('/api/activity', auth, async (req, res) => {
  const r = await pool.query(`select a.who,a.what,a.item_id,a.at from activity a left join items i on i.id=a.item_id
    where ($1::boolean or a.item_id is null or i.visibility='all') order by a.id desc limit 40`, [isAdmin(req)]);
  res.json(r.rows);
});

// admin: list users and issue a fresh personal link (old link stops working)
app.get('/api/admin/users', auth, async (req, res) => {
  if (!isAdmin(req)) return res.status(403).json({ error: 'admin' });
  const r = await pool.query('select id,name,role,last_seen from users order by id');
  res.json(r.rows);
});
app.post('/api/admin/users/:id/link', auth, async (req, res) => {
  if (!isAdmin(req)) return res.status(403).json({ error: 'admin' });
  const token = crypto.randomBytes(24).toString('base64url');
  const r = await pool.query('update users set token_hash=$1 where id=$2 returning id,name', [sha(token), +req.params.id]);
  if (!r.rows[0]) return res.status(404).json({ error: 'nf' });
  const self = +req.params.id === req.user.id;
  if (self) res.cookie(COOKIE, token, { httpOnly: true, secure: true, sameSite: 'lax', maxAge: 400 * 24 * 3600 * 1000 });
  res.json({ name: r.rows[0].name, link: `${req.protocol}://${req.get('host')}/u/${token}` });
});
app.post('/api/admin/users', auth, async (req, res) => {
  if (!isAdmin(req)) return res.status(403).json({ error: 'admin' });
  const name = String((req.body || {}).name || '').trim().slice(0, 60);
  if (!name) return res.status(400).json({ error: 'name' });
  const token = crypto.randomBytes(24).toString('base64url');
  await pool.query("insert into users(name,role,token_hash) values($1,'member',$2)", [name, sha(token)]);
  res.json({ name, link: `${req.protocol}://${req.get('host')}/u/${token}` });
});

app.get('/healthz', async (req, res) => { try { await pool.query('select 1'); res.send('ok'); } catch (e) { res.status(500).send('db'); } });

app.use(express.static(path.join(__dirname, 'public'), { index: false, maxAge: '5m' }));
app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

const port = process.env.PORT || 10000;
app.listen(port, () => console.log('NEXUS BH on', port));
