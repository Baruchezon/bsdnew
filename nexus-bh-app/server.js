// NEXUS BH - project control center for Meshek Bar Hadas (BSD)
const express = require('express');
const cookieParser = require('cookie-parser');
const crypto = require('crypto');
const path = require('path');
const { Pool } = require('pg');
const { OAuth2Client } = require('google-auth-library');
const { activeSeconds, allowedAdmin, documentMeta, redactActivity } = require('./bh-ops');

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
  res.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.set('X-Frame-Options', 'SAMEORIGIN');
  next();
});

async function userFromToken(token) {
  if (!token) return null;
  const r = await pool.query('select u.id,u.name,u.role from sessions s join users u on u.id=s.user_id where s.token_hash=$1 and s.expires > now() and u.active', [sha(token)]);
  return r.rows[0] || null;
}

/* ---------- login with Google (only users on the allowed list) ---------- */
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '';
const gclient = new OAuth2Client(GOOGLE_CLIENT_ID);
const normEmail = (e) => { let x = String(e || '').trim().toLowerCase().replace(/\s+/g, ''); const [a, d] = x.split('@'); if (d === 'gmail.com' || d === 'googlemail.com') x = a.split('+')[0].replace(/\./g, '') + '@gmail.com'; return x; };
async function userByEmail(email) {
  const e = normEmail(email); if (!e || !e.includes('@')) return null;
  const r = await pool.query('select id,name,role,email from users where email is not null and active');
  return r.rows.find((u) => String(u.email).split(',').map(normEmail).includes(e)) || null;
}
app.get('/api/login/config', (req, res) => res.json({ googleClientId: GOOGLE_CLIENT_ID }));
app.post('/api/login/google', async (req, res) => {
  try {
    if (!GOOGLE_CLIENT_ID) return res.status(503).json({ error: 'not_ready' });
    const cred = String((req.body && req.body.credential) || '');
    let p;
    try { const t = await gclient.verifyIdToken({ idToken: cred, audience: GOOGLE_CLIENT_ID }); p = t.getPayload(); }
    catch (e) { return res.status(400).json({ error: 'bad_token' }); }
    if (!p || !p.email || !p.email_verified) return res.status(400).json({ error: 'bad_token' });
    const u = await userByEmail(p.email);
    if (!u) { console.warn('login/google denied', p.email); return res.status(403).json({ error: 'not_allowed', email: p.email }); }
    const token = crypto.randomBytes(24).toString('base64url');
    await pool.query("insert into sessions(token_hash,user_id,expires) values($1,$2, now() + interval '400 days')", [sha(token), u.id]);
    await pool.query('update users set last_seen=now() where id=$1', [u.id]);
    await recordAccess(u.id, sha(token), 'login').catch(e=>console.error('BH audit login:',e.message));
    res.cookie(COOKIE, token, { httpOnly: true, secure: true, sameSite: 'lax', maxAge: 400 * 24 * 3600 * 1000 });
    res.json({ ok: true });
  } catch (e) { console.error('login/google', e.message); res.status(500).json({ error: 'server' }); }
});

// personal links were retired: login is with Google only
app.get('/u/:token', (req, res) => res.redirect('/'));

app.get('/logout', async (req, res) => { try { if (req.cookies[COOKIE]) { const u=await userFromToken(req.cookies[COOKIE]); if(u) await recordAccess(u.id,sha(req.cookies[COOKIE]),'logout').catch(()=>{}); await pool.query('delete from sessions where token_hash=$1', [sha(req.cookies[COOKIE])]); } } catch (e) {} res.clearCookie(COOKIE); res.redirect('/'); });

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
// Audit is deliberately separate from customer content and the existing activity feed.
let opsReady;
function ensureOps(){
  if(!opsReady)opsReady=pool.query(`create table if not exists bh_access_events (
      id bigserial primary key,user_id integer not null,session_hash text not null,
      kind text not null check(kind in ('login','visit','active','logout')),
      active_seconds integer not null default 0 check(active_seconds between 0 and 60),
      at timestamptz not null default now());
    create index if not exists bh_access_events_user_at on bh_access_events(user_id,at desc);
    create index if not exists bh_access_events_session_at on bh_access_events(session_hash,at desc);
    create table if not exists bh_document_share_requests (
      id bigserial primary key,item_id integer not null,requested_by integer not null,
      source_updated_at timestamptz not null,source_ext_key text,requested_at timestamptz not null default now(),
      status text not null default 'pending_review',review_note text);
    create unique index if not exists bh_share_request_once on bh_document_share_requests(item_id,source_updated_at) where status='pending_review';`).catch(e=>{opsReady=undefined;throw e;});
  return opsReady;
}
async function recordAccess(uid, session, kind){
  await ensureOps();
  const c=await pool.connect();
  try {
    await c.query('begin');
    // Serialize touches for this session; no raw token is stored or returned.
    await c.query('select pg_advisory_xact_lock(hashtext($1))',[session]);
    const old=(await c.query('select kind,at from bh_access_events where session_hash=$1 and user_id=$2 order by id desc limit 1',[session,uid])).rows[0];
    const now=new Date().toISOString();
    const delta=old?(Date.parse(now)-Date.parse(old.at))/1000:Infinity;
    // Frequent tabs do not inflate duration or database traffic.
    if((kind==='visit'||kind==='active') && old && delta<45){await c.query('commit');return;}
    const seconds=kind==='active' && old && ['visit','active','login'].includes(old.kind)?activeSeconds(old.at,now):0;
    await c.query('insert into bh_access_events(user_id,session_hash,kind,active_seconds,at) values($1,$2,$3,$4,$5)',[uid,session,kind,seconds,now]);
    await c.query('commit');
  }catch(e){await c.query('rollback').catch(()=>{});throw e;}finally{c.release();}
}
app.post('/api/session/activity',auth,async(req,res)=>{
  if(req.user.sync) return res.status(403).json({error:'user_only'});
  const kind=req.body?.kind;
  if(!['visit','active'].includes(kind))return res.status(400).json({error:'input'});
  try{await recordAccess(req.user.id,sha(req.cookies[COOKIE]),kind);res.json({ok:true});}
  catch(e){console.error('BH audit:',e.message);res.status(503).json({error:'audit_unavailable'});}
});
app.get('/api/admin/activity',auth,async(req,res)=>{
  if(!allowedAdmin(req.user))return res.status(403).json({error:'admin'});
  try{
    await ensureOps();
    const days=[1,3,7,30].includes(+req.query.days)?+req.query.days:7;
    const uid=req.query.user_id?Number(req.query.user_id):null;
    if(uid!==null&&(!Number.isSafeInteger(uid)||uid<=0))return res.status(400).json({error:'input'});
    const users=(await pool.query(`select u.id,u.name,u.active,u.last_seen,
      count(e.id) filter(where e.kind='login')::int as logins,
      count(e.id) filter(where e.kind='visit')::int as visits,
      coalesce(sum(e.active_seconds),0)::int as active_seconds,
      max(e.at) as recorded_last_activity
      from users u left join bh_access_events e on e.user_id=u.id and e.at >= now()-($1::int*interval '1 day')
      where ($2::int is null or u.id=$2) group by u.id,u.name,u.active,u.last_seen order by u.name`,[days,uid])).rows;
    const events=(await pool.query(`select u.name as who,e.kind,e.active_seconds,e.at from bh_access_events e join users u on e.user_id=u.id where e.at>=now()-($1::int*interval '1 day') and ($2::int is null or e.user_id=$2) order by e.at desc limit 250`,[days,uid])).rows;
    const actions=(await pool.query(`select a.who,a.what,a.item_id,a.at,i.type,i.data,i.ext_key from activity a left join items i on i.id=a.item_id where a.at>=now()-($1::int*interval '1 day') and ($2::int is null or a.who=(select name from users where id=$2)) order by a.at desc limit 250`,[days,uid])).rows.filter(x=>!isPrivateBilling(x)).map(redactActivity);
    const files=(await pool.query(`select id,visibility,data,created_by,created_at,updated_at from items where type='document' and created_at>=now()-($1::int*interval '1 day') and ($2::int is null or created_by=(select name from users where id=$2)) order by created_at desc limit 250`,[days,uid])).rows.filter(x=>!isPrivateBilling({...x,type:'document'})).map(x=>({id:x.id,title:x.data?.title,created_by:x.created_by,visibility:x.visibility,...documentMeta(x)}));
    res.json({days,users,events,actions,files,coverage:'מדידת כניסה ופעילות החל מהפעלת הגרסה; משך פעיל משוער בלבד, ללא זמן בחלון לא פעיל. רישומי עבר אינם מדידת משך.'});
  }catch(e){console.error('BH audit read:',e.message);res.status(503).json({error:'audit_unavailable'});}
});
app.get('/api/admin/share-requests',auth,async(req,res)=>{
  if(!allowedAdmin(req.user))return res.status(403).json({error:'admin'});
  await ensureOps();
  const r=await pool.query('select id,item_id,source_updated_at,requested_at,status,review_note from bh_document_share_requests order by requested_at desc limit 100');
  res.json(r.rows);
});
app.post('/api/admin/share-requests',auth,async(req,res)=>{
  if(!allowedAdmin(req.user))return res.status(403).json({error:'admin'});
  const id=Number(req.body?.item_id);
  if(!Number.isSafeInteger(id)||id<=0)return res.status(400).json({error:'input'});
  await ensureOps();
  const item=(await pool.query('select id,type,visibility,data,ext_key,updated_at from items where id=$1',[id])).rows[0];
  if(!item||item.type!=='document'||item.visibility!=='internal'||isPrivateBilling(item))return res.status(404).json({error:'nf'});
  // A request is NOT permission to publish; a qualified source/ACL review precedes an explicit per-file confirmation.
  const r=await pool.query(`insert into bh_document_share_requests(item_id,requested_by,source_updated_at,source_ext_key)
     values($1,$2,$3,$4) on conflict(item_id,source_updated_at) where status='pending_review' do nothing returning id`,[id,req.user.id,item.updated_at,item.ext_key]);
  if(r.rows.length)await pool.query('insert into activity(who,what,item_id) values($1,$2,$3)',[req.user.name,'ביקש בדיקה לפני שיתוף',id]);
  res.json({ok:true,status:'pending_review',message:'המסמך נשאר פרטי עד בדיקת תוכן והרשאות ואישור פרטני.'});
});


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
  res.json(r.rows.filter((item) => !isPrivateBilling(item)).map(item => item.type==='document' ? {...item,document_meta:documentMeta(item)} : item));
});

function cleanData(d) { return (d && typeof d === 'object' && !Array.isArray(d)) ? d : {}; }

app.post('/api/items', auth, async (req, res) => {
  SEARCH_CACHE.at=0;
  const { type, data } = req.body || {};
  if(data&&!req.user.sync) for(const k of ['uploaded_by_verified','uploaded_by','uploaded_at','drive_created_at','drive_revision']) delete data[k];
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
  const incoming=cleanData(req.body.data);
  if(!req.user.sync) for(const k of ['uploaded_by_verified','uploaded_by','uploaded_at','drive_created_at','drive_revision']) delete incoming[k];
  const data = { ...it.data, ...incoming };
  if (isPrivateBilling({...it, data})) return res.status(400).json({ error: 'private_billing' });
  let vis = it.visibility;
  if (isAdmin(req) && ['all', 'internal'].includes(req.body.visibility)) {
    if (it.type==='document' && it.visibility==='internal' && req.body.visibility==='all') return res.status(409).json({error:'private_share_requires_review'});
    vis = req.body.visibility;
  }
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
  SEARCH_CACHE.at=0;
  if (!isAdmin(req)) return res.status(403).json({ error: 'admin' });
  const list = Array.isArray(req.body.items) ? req.body.items : [];
  let n = 0;
  for (const x of list) {
    if (!TYPES.includes(x.type) || !x.ext_key || isPrivateBilling(x)) continue;
    const vis = x.visibility === 'internal' ? 'internal' : 'all';
    await pool.query(`insert into items(type,visibility,data,ext_key,created_by) values($1,$2,$3,$4,$5)
      on conflict (ext_key) do update set type=excluded.type, visibility=case when items.visibility='internal' then 'internal' else excluded.visibility end,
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

// admin (super-admin): users allowed to sign in with Google
app.get('/api/admin/users', auth, async (req, res) => {
  if (!isAdmin(req)) return res.status(403).json({ error: 'admin' });
  const r = await pool.query('select id,name,role,email,active,last_seen,created_at from users order by id');
  res.json(r.rows);
});
app.post('/api/admin/users', auth, async (req, res) => {
  if (!isAdmin(req)) return res.status(403).json({ error: 'admin' });
  const name = String((req.body || {}).name || '').trim().slice(0, 60);
  const email = String((req.body || {}).email || '').trim();
  if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(400).json({ error: 'input' });
  if (await userByEmail(email)) return res.status(409).json({ error: 'exists' });
  const r = await pool.query("insert into users(name,role,token_hash,email,active) values($1,'member',$2,$3,true) returning id,name", [name, sha(crypto.randomBytes(24)), email]);
  await pool.query('insert into activity(who,what) values($1,$2)', [req.user.name, 'הוסיף משתמש: ' + name]);
  res.json({ ok: true });
});
app.post('/api/admin/users/:id/activate', auth, async (req, res) => {
  if (!isAdmin(req)) return res.status(403).json({ error: 'admin' });
  await pool.query('update users set active=true where id=$1', [+req.params.id]);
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
    const meta = [d.title, d.doc_type, d.author, d.org, d.recipients, d.from, d.to, d.signed_by, d.uploaded_by_verified===true?d.uploaded_by:null, d.purpose, d.category, (d.topics || []).join(' '), d.date, d.summary, d.meaning,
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

module.exports = app;
if (require.main===module) { const port=process.env.PORT||10000; app.listen(port,()=>{console.log('NEXUS BH on',port);void releaseInfo();}); }
