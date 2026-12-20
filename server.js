const express = require('express');
const path = require('path');
const crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const cookieParser = require('cookie-parser');
const rateLimit = require('express-rate-limit');

const PORT = process.env.PORT || 3000;
const SECRET = process.env.JWT_SECRET;
const ADMIN_HASH = process.env.ADMIN_PASSWORD_HASH; // bcrypt hash, nigdy jawne hasło
const PROD = process.env.NODE_ENV === 'production';
if (!SECRET || SECRET.length < 32) { console.error('Ustaw JWT_SECRET (min. 32 znaki).'); process.exit(1); }

const db = new DatabaseSync(path.join(__dirname, 'crackgg.db'));
db.exec('PRAGMA journal_mode = WAL');
db.exec(`
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT UNIQUE NOT NULL,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS licenses(
  id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT UNIQUE NOT NULL, type TEXT NOT NULL, duration_days INTEGER,
  status TEXT NOT NULL DEFAULT 'unused', customer TEXT, server_name TEXT, assigned_email TEXT,
  user_id INTEGER REFERENCES users(id), created_at TEXT NOT NULL DEFAULT (datetime('now')), activated_at TEXT, expires_at TEXT);
CREATE TABLE IF NOT EXISTS license_events(
  id INTEGER PRIMARY KEY AUTOINCREMENT, license_id INTEGER NOT NULL, action TEXT NOT NULL, detail TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS audit_log(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER, action TEXT NOT NULL, ip TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')));
`);
db.exec(`
CREATE TABLE IF NOT EXISTS servers(
 id INTEGER PRIMARY KEY AUTOINCREMENT, license_key TEXT UNIQUE NOT NULL, server_name TEXT NOT NULL,
 hostname TEXT, players INTEGER NOT NULL DEFAULT 0, version TEXT, last_seen TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS detections(
 id INTEGER PRIMARY KEY AUTOINCREMENT, server_name TEXT NOT NULL, player_name TEXT, player_id INTEGER,
 identifier TEXT, detector TEXT NOT NULL, severity TEXT NOT NULL, details TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS tickets(
 id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT, username TEXT, discord_id TEXT, channel_id TEXT,
 subject TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', created_at TEXT NOT NULL DEFAULT (datetime('now')),
 closed_at TEXT
);
`);
const audit = (uid, action, ip) => db.prepare('INSERT INTO audit_log(user_id,action,ip) VALUES(?,?,?)').run(uid ?? null, action, ip ?? null);

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '10kb' }));
app.use(cookieParser());
app.use((req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin' });
  if (req.method !== 'GET' && !req.is('application/json')) return res.status(415).json({ error: 'Wymagany JSON.' });
  next();
});

const cookieOpts = (maxAge) => ({ httpOnly: true, sameSite: 'strict', secure: PROD, maxAge });
const sign = (payload, exp) => jwt.sign(payload, SECRET, { expiresIn: exp });
function readToken(req, name, type) {
  try { const p = jwt.verify(req.cookies[name], SECRET); return p.type === type ? p : null; } catch { return null; }
}
const needUser = (req, res, next) => { const p = readToken(req, 'cgg_session', 'user'); if (!p) return res.status(401).json({ error: 'Zaloguj się.' }); req.uid = p.sub; next(); };
const needAdmin = (req, res, next) => { if (!readToken(req, 'cgg_admin', 'admin')) return res.status(401).json({ error: 'Brak dostępu.' }); next(); };

const authLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false, message: { error: 'Zbyt wiele prób. Spróbuj za kilka minut.' } });
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/;
const USER = /^[a-zA-Z0-9_]{3,20}$/;
const str = (v) => (typeof v === 'string' ? v : '');

app.post('/api/auth/register', authLimit, async (req, res) => {
  const email = str(req.body.email).trim().toLowerCase(), username = str(req.body.username).trim(), password = str(req.body.password);
  if (!EMAIL.test(email)) return res.status(400).json({ error: 'Podaj poprawny adres e-mail.' });
  if (!USER.test(username)) return res.status(400).json({ error: 'Nazwa: 3-20 znaków, litery, cyfry i _.' });
  if (password.length < 8 || password.length > 72) return res.status(400).json({ error: 'Hasło musi mieć od 8 do 72 znaków.' });
  try {
    const hash = await bcrypt.hash(password, 12);
    const r = db.prepare('INSERT INTO users(email,username,password_hash) VALUES(?,?,?)').run(email, username, hash);
    audit(Number(r.lastInsertRowid), 'register', req.ip);
    res.cookie('cgg_session', sign({ sub: Number(r.lastInsertRowid), type: 'user' }, '7d'), cookieOpts(7 * 864e5));
    res.status(201).json({ ok: true });
  } catch (e) {
    if (/UNIQUE constraint/i.test(String(e.message))) return res.status(409).json({ error: 'E-mail lub nazwa użytkownika jest już zajęta.' });
    console.error(e); res.status(500).json({ error: 'Błąd serwera.' });
  }
});

app.post('/api/auth/login', authLimit, async (req, res) => {
  const login = str(req.body.login).trim().toLowerCase(), password = str(req.body.password);
  const u = db.prepare('SELECT * FROM users WHERE email=? OR lower(username)=?').get(login, login);
  const ok = await bcrypt.compare(password, u ? u.password_hash : '$2a$12$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvalidi');
  if (!u || !ok) return res.status(401).json({ error: 'Nieprawidłowy login lub hasło.' });
  audit(u.id, 'login', req.ip);
  res.cookie('cgg_session', sign({ sub: u.id, type: 'user' }, '7d'), cookieOpts(7 * 864e5));
  res.json({ ok: true });
});

app.post('/api/auth/logout', (req, res) => { res.clearCookie('cgg_session'); res.clearCookie('cgg_admin'); res.json({ ok: true }); });

app.get('/api/me', needUser, (req, res) => {
  const u = db.prepare('SELECT id,email,username,created_at FROM users WHERE id=?').get(req.uid);
  if (!u) return res.status(401).json({ error: 'Zaloguj się.' });
  res.json({ ...u, license: pub(currentLicense(u.id)) || null });
});

app.post('/api/admin/login', authLimit, async (req, res) => {
  if (!ADMIN_HASH) return res.status(503).json({ error: 'Admin nie jest skonfigurowany.' });
  const ok = await bcrypt.compare(str(req.body.password), ADMIN_HASH);
  audit(null, ok ? 'admin_login_ok' : 'admin_login_fail', req.ip);
  if (!ok) return res.status(401).json({ error: 'Nieprawidłowe hasło.' });
  res.cookie('cgg_admin', sign({ type: 'admin' }, '2h'), cookieOpts(2 * 36e5));
  res.json({ ok: true });
});

app.get('/api/admin/users', needAdmin, (req, res) => {
  const page = Math.max(1, parseInt(req.query.page) || 1), size = 20;
  const q = '%' + str(req.query.q).trim().toLowerCase() + '%';
  const total = db.prepare('SELECT count(*) n FROM users WHERE lower(email) LIKE ? OR lower(username) LIKE ?').get(q, q).n;
  const rows = db.prepare(`SELECT u.id,u.email,u.username,u.created_at,(SELECT l.type FROM licenses l WHERE l.user_id=u.id AND l.status='active' AND (l.expires_at IS NULL OR l.expires_at>datetime('now')) ORDER BY l.expires_at IS NULL DESC, l.expires_at DESC LIMIT 1) AS license FROM users u WHERE lower(u.email) LIKE ? OR lower(u.username) LIKE ? ORDER BY u.id DESC LIMIT ? OFFSET ?`).all(q, q, size, (page - 1) * size);
  res.json({ total, page, size, rows });
});


// ---------- Licencje ----------
const TYPES = { '7d': 7, '30d': 30, '90d': 90, '180d': 180, lifetime: null };
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const KEYRE = /^CRACKGG(-[A-Z0-9]{4}){4}$/;
const newKey = () => 'CRACKGG-' + [0, 1, 2, 3].map(() => Array.from({ length: 4 }, () => ALPHA[crypto.randomInt(ALPHA.length)]).join('')).join('-');
const LIC_IN = `SELECT l.*, u.username, CASE WHEN l.status='blocked' THEN 'blocked' WHEN l.status='unused' THEN 'unused' WHEN l.expires_at IS NOT NULL AND l.expires_at<=datetime('now') THEN 'expired' ELSE 'active' END AS eff FROM licenses l LEFT JOIN users u ON u.id=l.user_id`;
const LIC = `SELECT * FROM (${LIC_IN})`;
const lev = (id, action, detail) => db.prepare('INSERT INTO license_events(license_id,action,detail) VALUES(?,?,?)').run(id, action, detail ?? null);
function currentLicense(uid) { return db.prepare(LIC + " WHERE user_id=? AND eff='active' ORDER BY expires_at IS NULL DESC, expires_at DESC LIMIT 1").get(uid); }
const pub = (l) => l && { type: l.type, status: l.eff, activated_at: l.activated_at, expires_at: l.expires_at, duration_days: l.duration_days, key_hint: '…' + l.key.slice(-4) };
const needLicense = (req, res, next) => { const l = currentLicense(req.uid); if (!l) return res.status(403).json({ error: 'Brak aktywnej licencji.', code: 'NO_LICENSE' }); req.license = l; next(); };
const actLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 15, standardHeaders: true, legacyHeaders: false, message: { error: 'Zbyt wiele prób. Spróbuj za kilka minut.' } });
const optStr = (v, n) => str(v).trim().slice(0, n) || null;

app.get('/api/license', needUser, (req, res) => {
  const rows = db.prepare(LIC + ' WHERE user_id=? ORDER BY id DESC').all(req.uid);
  res.json({ current: pub(currentLicense(req.uid)) || null, licenses: rows.map(pub) });
});

app.post('/api/license/activate', actLimit, needUser, (req, res) => {
  const k = str(req.body.key).trim().toUpperCase();
  if (!KEYRE.test(k)) return res.status(400).json({ error: 'Klucz ma format CRACKGG-XXXX-XXXX-XXXX-XXXX.' });
  const l = db.prepare('SELECT * FROM licenses WHERE key=?').get(k);
  if (!l || l.status !== 'unused' || l.user_id) { audit(req.uid, 'license_activate_fail', req.ip); return res.status(400).json({ error: 'Klucz jest nieprawidłowy, zablokowany lub został już użyty.' }); }
  const u = db.prepare('SELECT email FROM users WHERE id=?').get(req.uid);
  if (l.assigned_email && l.assigned_email !== u.email) return res.status(403).json({ error: 'Ten klucz jest przypisany do innego konta.' });
  const r = db.prepare("UPDATE licenses SET status='active', user_id=?, activated_at=datetime('now'), expires_at=CASE WHEN ? IS NULL THEN NULL ELSE datetime('now','+'||?||' days') END WHERE id=? AND status='unused' AND user_id IS NULL").run(req.uid, l.duration_days, l.duration_days, l.id);
  if (r.changes !== 1) return res.status(409).json({ error: 'Klucz został właśnie użyty.' });
  lev(l.id, 'activated', 'Konto: ' + req.uid); audit(req.uid, 'license_activate', req.ip);
  res.json({ ok: true, current: pub(currentLicense(req.uid)) });
});

// Dane panelu klienta wymagają aktywnej licencji (egzekwowane po stronie serwera).
app.get('/api/panel/overview', needUser, needLicense, (req, res) => {
  res.json({ license: pub(req.license), servers: 0, players_online: 0, banned: 0, detections: 0 });
});

app.get('/api/admin/stats', needAdmin, (req, res) => {
  const by = Object.fromEntries(db.prepare(`SELECT eff, count(*) n FROM (${LIC_IN}) GROUP BY eff`).all().map(r => [r.eff, r.n]));
  const days = db.prepare("SELECT date(created_at) d, count(*) n FROM users WHERE created_at>=date('now','-13 days') GROUP BY d").all();
  const recent = db.prepare('SELECT a.action,a.ip,a.created_at,u.username FROM audit_log a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.id DESC LIMIT 8').all();
  res.json({ users: db.prepare('SELECT count(*) n FROM users').get().n, generated: Object.values(by).reduce((a, b) => a + b, 0), active: by.active || 0, expired: by.expired || 0, unused: by.unused || 0, blocked: by.blocked || 0, servers: db.prepare('SELECT count(*) n FROM servers').get().n, detections: db.prepare('SELECT count(*) n FROM detections').get().n, days, recent });
});

app.get('/api/admin/logs', needAdmin, (req, res) => {
  const page = Math.max(1, parseInt(req.query.page) || 1), size = 25;
  const total = db.prepare('SELECT count(*) n FROM audit_log').get().n;
  const rows = db.prepare('SELECT a.id,a.action,a.ip,a.created_at,u.username FROM audit_log a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.id DESC LIMIT ? OFFSET ?').all(size, (page - 1) * size);
  res.json({ total, page, size, rows });
});

app.post('/api/admin/licenses/generate', needAdmin, (req, res) => {
  const type = str(req.body.type), count = parseInt(req.body.count) || 1;
  if (!(type in TYPES)) return res.status(400).json({ error: 'Nieznany typ licencji.' });
  if (count < 1 || count > 100) return res.status(400).json({ error: 'Liczba kluczy: od 1 do 100.' });
  const email = optStr(req.body.assigned_email, 120);
  if (email && !EMAIL.test(email.toLowerCase())) return res.status(400).json({ error: 'Niepoprawny e-mail klienta.' });
  const customer = optStr(req.body.customer, 60), server = optStr(req.body.server_name, 60), keys = [];
  db.exec('BEGIN');
  try {
    const ins = db.prepare('INSERT INTO licenses(key,type,duration_days,customer,server_name,assigned_email) VALUES(?,?,?,?,?,?)');
    for (let i = 0; i < count; i++) { const k = newKey(); const r = ins.run(k, type, TYPES[type], customer, server, email ? email.toLowerCase() : null); lev(Number(r.lastInsertRowid), 'created', 'Typ: ' + type); keys.push(k); }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); console.error(e); return res.status(500).json({ error: 'Nie udało się wygenerować kluczy.' }); }
  audit(null, `license_generate ${count}x ${type}`, req.ip);
  res.status(201).json({ keys });
});

app.get('/api/admin/licenses', needAdmin, (req, res) => {
  const page = Math.max(1, parseInt(req.query.page) || 1), size = 15;
  const q = '%' + str(req.query.q).trim().toLowerCase() + '%', st = str(req.query.status);
  const where = "(lower(key) LIKE ? OR lower(coalesce(customer,'')) LIKE ? OR lower(coalesce(server_name,'')) LIKE ? OR lower(coalesce(username,'')) LIKE ?)" + (['unused', 'active', 'expired', 'blocked'].includes(st) ? ` AND eff='${st}'` : '');
  const total = db.prepare(`SELECT count(*) n FROM (${LIC_IN}) WHERE ${where}`).get(q, q, q, q).n;
  const rows = db.prepare(`${LIC} WHERE ${where} ORDER BY id DESC LIMIT ? OFFSET ?`).all(q, q, q, q, size, (page - 1) * size);
  res.json({ total, page, size, rows });
});

const lid = (req) => parseInt(req.params.id) || 0;
app.post('/api/admin/licenses/:id/block', needAdmin, (req, res) => {
  const r = db.prepare("UPDATE licenses SET status='blocked' WHERE id=?").run(lid(req));
  if (!r.changes) return res.status(404).json({ error: 'Nie znaleziono klucza.' });
  lev(lid(req), 'blocked'); audit(null, 'license_block #' + lid(req), req.ip); res.json({ ok: true });
});
app.post('/api/admin/licenses/:id/unblock', needAdmin, (req, res) => {
  const r = db.prepare("UPDATE licenses SET status=CASE WHEN user_id IS NULL THEN 'unused' ELSE 'active' END WHERE id=? AND status='blocked'").run(lid(req));
  if (!r.changes) return res.status(404).json({ error: 'Nie znaleziono zablokowanego klucza.' });
  lev(lid(req), 'unblocked'); audit(null, 'license_unblock #' + lid(req), req.ip); res.json({ ok: true });
});
app.patch('/api/admin/licenses/:id', needAdmin, (req, res) => {
  const email = optStr(req.body.assigned_email, 120);
  if (email && !EMAIL.test(email.toLowerCase())) return res.status(400).json({ error: 'Niepoprawny e-mail klienta.' });
  const r = db.prepare('UPDATE licenses SET customer=?, server_name=?, assigned_email=? WHERE id=?').run(optStr(req.body.customer, 60), optStr(req.body.server_name, 60), email ? email.toLowerCase() : null, lid(req));
  if (!r.changes) return res.status(404).json({ error: 'Nie znaleziono klucza.' });
  lev(lid(req), 'edited'); res.json({ ok: true });
});
app.delete('/api/admin/licenses/:id', needAdmin, (req, res) => {
  const r = db.prepare('DELETE FROM licenses WHERE id=?').run(lid(req));
  if (!r.changes) return res.status(404).json({ error: 'Nie znaleziono klucza.' });
  db.prepare('DELETE FROM license_events WHERE license_id=?').run(lid(req)); audit(null, 'license_delete #' + lid(req), req.ip); res.json({ ok: true });
});
app.get('/api/admin/licenses/:id/history', needAdmin, (req, res) => {
  res.json({ rows: db.prepare('SELECT action,detail,created_at FROM license_events WHERE license_id=? ORDER BY id DESC').all(lid(req)) });
});


// ---------- Integracja FiveM, Discord i wykrycia ----------
const FIVEM_TOKEN = process.env.FIVEM_INGEST_TOKEN || '';
const BOT_TOKEN = process.env.CRACKGG_BOT_TOKEN || '';
const safeEqual = (a,b) => {
  const x=Buffer.from(String(a||'')), y=Buffer.from(String(b||''));
  return x.length===y.length && x.length>0 && crypto.timingSafeEqual(x,y);
};
const needFiveM = (req,res,next) => {
  if (!FIVEM_TOKEN || !safeEqual(req.get('x-fivem-token'), FIVEM_TOKEN)) return res.status(401).json({error:'Nieprawidłowy token zasobu.'});
  next();
};
const needBot = (req,res,next) => {
  if (!BOT_TOKEN || !safeEqual(req.get('x-crackgg-bot-token'), BOT_TOKEN)) return res.status(401).json({error:'Bot nie jest autoryzowany.'});
  next();
};
app.post('/api/fivem/heartbeat', needFiveM, (req,res) => {
  const licenseKey=str(req.body.license_key).trim().toUpperCase();
  const license=db.prepare("SELECT * FROM licenses WHERE key=? AND status='active' AND (expires_at IS NULL OR expires_at>datetime('now'))").get(licenseKey);
  if (!license) return res.status(403).json({error:'Licencja nieaktywna.'});
  const name=optStr(req.body.server_name,64)||'FiveM server';
  const hostname=optStr(req.body.hostname,128), version=optStr(req.body.version,32);
  const players=Math.max(0,Math.min(2048,parseInt(req.body.players)||0));
  db.prepare(`INSERT INTO servers(license_key,server_name,hostname,players,version,last_seen) VALUES(?,?,?,?,?,datetime('now'))
    ON CONFLICT(license_key) DO UPDATE SET server_name=excluded.server_name,hostname=excluded.hostname,players=excluded.players,version=excluded.version,last_seen=datetime('now')`)
    .run(licenseKey,name,hostname,players,version);
  res.json({ok:true,server_id:license.id,heartbeat:Date.now()});
});
app.post('/api/fivem/detection', needFiveM, (req,res) => {
  const licenseKey=str(req.body.license_key).trim().toUpperCase();
  const license=db.prepare("SELECT * FROM licenses WHERE key=? AND status='active' AND (expires_at IS NULL OR expires_at>datetime('now'))").get(licenseKey);
  if (!license) return res.status(403).json({error:'Licencja nieaktywna.'});
  const detector=str(req.body.detector).slice(0,64), severity=['low','medium','high','critical'].includes(req.body.severity)?req.body.severity:'low';
  if (!detector) return res.status(400).json({error:'Brak nazwy detektora.'});
  db.prepare(`INSERT INTO detections(server_name,player_name,player_id,identifier,detector,severity,details)
    VALUES(?,?,?,?,?,?,?)`).run(optStr(req.body.server_name,64)||license.server_name||'FiveM',optStr(req.body.player_name,64),
      Number.isInteger(req.body.player_id)?req.body.player_id:null,optStr(req.body.identifier,128),detector,severity,optStr(req.body.details,500));
  res.status(201).json({ok:true});
});
app.get('/api/admin/detections', needAdmin, (req,res) => {
  const rows=db.prepare('SELECT * FROM detections ORDER BY id DESC LIMIT 200').all();
  res.json({rows});
});
app.get('/api/admin/servers', needAdmin, (req,res) => {
  const rows=db.prepare("SELECT server_name,hostname,players,version,last_seen,CASE WHEN last_seen>=datetime('now','-2 minutes') THEN 'online' ELSE 'offline' END status FROM servers ORDER BY last_seen DESC").all();
  res.json({rows});
});
// API bota Discord – licencje i zgłoszenia/tickety
app.post('/api/bot/licenses/generate', needBot, (req,res) => {
  const type=str(req.body.type), count=Math.max(1,Math.min(10,parseInt(req.body.count)||1));
  if (!(type in TYPES)) return res.status(400).json({error:'Nieznany typ licencji.'});
  const customer=optStr(req.body.customer,60), email=optStr(req.body.assigned_email,120);
  if (email && !EMAIL.test(email.toLowerCase())) return res.status(400).json({error:'Niepoprawny e-mail.'});
  const keys=[];
  db.exec('BEGIN');
  try {
    const ins=db.prepare('INSERT INTO licenses(key,type,duration_days,customer,assigned_email) VALUES(?,?,?,?,?)');
    for(let i=0;i<count;i++){const k=newKey();const r=ins.run(k,type,TYPES[type],customer,email?email.toLowerCase():null);lev(Number(r.lastInsertRowid),'created','Discord bot: '+type);keys.push(k);}
    db.exec('COMMIT');
  } catch(e){db.exec('ROLLBACK');console.error(e);return res.status(500).json({error:'Nie udało się wygenerować licencji.'});}
  audit(null,'discord_license_generate '+count+'x '+type,req.ip);
  res.status(201).json({keys});
});
app.post('/api/bot/tickets', needBot, (req,res) => {
  const subject=optStr(req.body.subject,100);
  if(!subject) return res.status(400).json({error:'Podaj temat ticketa.'});
  const r=db.prepare('INSERT INTO tickets(user_id,username,discord_id,channel_id,subject) VALUES(?,?,?,?,?)')
    .run(optStr(req.body.user_id,64),optStr(req.body.username,64),optStr(req.body.discord_id,32),optStr(req.body.channel_id,32),subject);
  res.status(201).json({id:Number(r.lastInsertRowid),status:'open'});
});
app.get('/api/bot/tickets', needBot, (req,res) => {
  res.json({rows:db.prepare("SELECT * FROM tickets WHERE status='open' ORDER BY id DESC LIMIT 100").all()});
});
app.patch('/api/bot/tickets/:id/close', needBot, (req,res) => {
  const r=db.prepare("UPDATE tickets SET status='closed',closed_at=datetime('now') WHERE id=? AND status='open'").run(parseInt(req.params.id)||0);
  if(!r.changes) return res.status(404).json({error:'Ticket nie istnieje lub jest zamknięty.'});
  res.json({ok:true});
});

// Strony chronione: bez sesji wracasz na stronę główną.
app.get('/dashboard', (req, res) => readToken(req, 'cgg_session', 'user') ? res.sendFile(path.join(__dirname, 'private/dashboard.html')) : res.redirect('/'));
app.get('/admin', (req, res) => readToken(req, 'cgg_admin', 'admin') ? res.sendFile(path.join(__dirname, 'private/admin.html')) : res.redirect('/'));
app.use('/downloads', express.static(path.join(__dirname, 'downloads')));
app.use(express.static(path.join(__dirname, 'public')));
app.listen(PORT, () => console.log('CrackGG działa na http://localhost:' + PORT));
