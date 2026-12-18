import { rsvpPage } from './rsvp.js';
import { managerState, applyOps } from './manager.js';
import { makeVapid, sendPush } from './push.js';
// מסד הנתונים של האפליקציה: Durable Object עם SQLite. נוצר אוטומטית בפריסה, בלי הגדרות בלוח של Cloudflare.
const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const validEmail = e => typeof e === 'string' && /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(e.trim());
const rid = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => (b % 36).toString(36)).join('');
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const sha = async t => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)));
async function pbkdf2(pw, salt) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: new TextEncoder().encode(salt), iterations: 100000, hash: 'SHA-256' }, k, 256));
}
// המפתח: המייל שמוגדר ב-OWNER_EMAIL, או ברירת המחדל (שמורה כטביעה מוצפנת ולא כטקסט)
const OWNER_HASH = '4a419c84582641c2a9466bf4c056f345bb193754949fb7a69f73d790f6b5df35';
// כניסת המפתח בלי מייל: קישור אישי עם מפתח סודי (נשמר כאן רק הגיבוב שלו)
const DEV_KEY_HASH = 'a06302078301a02d57443ce6a77f674d4c12472a7eb4cd697cb4f237a92c5dd4', DEV_ACCOUNT = 'dev:owner';
const isOwner = async (e, env) => e === DEV_ACCOUNT ? true : env.OWNER_EMAIL ? env.OWNER_EMAIL.toLowerCase().split(',').map(s => s.trim()).includes(e) : (await sha(e)) === OWNER_HASH;
const SESSION_DAYS = 365;
// לקוחות מאושרים: רק טלפון שהמפתח הוסיף יכול לבקש קוד ולהיכנס
// שעה מקומית בישראל (כולל שעון קיץ) לזמן מוחלט
const ilTs = at => { const g = new Date(at + ':00Z').getTime(); let off = 120; try { const z = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Jerusalem', timeZoneName: 'longOffset' }).formatToParts(new Date(g)).find(x => x.type === 'timeZoneName').value.match(/GMT([+-])(\d\d):?(\d\d)?/); if (z) off = (z[1] === '-' ? -1 : 1) * (+z[2] * 60 + (+z[3] || 0)); } catch {} return g - off * 60000; };
const jparse = (v, d) => { try { return v ? JSON.parse(v) : d; } catch { return d; } };
const normPhone = v => { let d = String(v || '').replace(/\D/g, ''); if (d.startsWith('972')) d = '0' + d.slice(3); if (/^5\d{8}$/.test(d)) d = '0' + d; return /^0\d{8,9}$/.test(d) ? d : ''; };
const genCode = () => String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000));
const counts = st => ({ people: (st.guests || []).reduce((s, x) => s + (+x.count || 1), 0), tables: (st.tables || []).length });

export class Store {
  constructor(ctx, env) {
    this.ctx = ctx; this.env = env; this.sql = ctx.storage.sql;
    [`CREATE TABLE IF NOT EXISTS events(id TEXT PRIMARY KEY, owner TEXT NOT NULL, name TEXT, data TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, created INTEGER, updated INTEGER, updated_by TEXT, people INTEGER DEFAULT 0, tables INTEGER DEFAULT 0)`,
     `CREATE TABLE IF NOT EXISTS members(event_id TEXT NOT NULL, email TEXT NOT NULL, added_by TEXT, added INTEGER, PRIMARY KEY(event_id, email))`,
     `CREATE TABLE IF NOT EXISTS log(id INTEGER PRIMARY KEY AUTOINCREMENT, event_id TEXT NOT NULL, t INTEGER, by TEXT, msg TEXT)`,
     `CREATE INDEX IF NOT EXISTS log_ev ON log(event_id, id)`,
     `CREATE INDEX IF NOT EXISTS mem_email ON members(email)`,
     `CREATE TABLE IF NOT EXISTS users(email TEXT PRIMARY KEY, pass TEXT NOT NULL, name TEXT, created INTEGER, last_login INTEGER, fails INTEGER DEFAULT 0, lock_until INTEGER DEFAULT 0)`,
     `CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, email TEXT NOT NULL, created INTEGER, expires INTEGER, agent TEXT)`,
     `CREATE TABLE IF NOT EXISTS codes(email TEXT PRIMARY KEY, hash TEXT, expires INTEGER, tries INTEGER, sent_at INTEGER, hour_start INTEGER, count_hour INTEGER)`,
     `CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY, v TEXT)`,
     `CREATE TABLE IF NOT EXISTS managers(token TEXT PRIMARY KEY, event_id TEXT NOT NULL, name TEXT, phone TEXT, email TEXT, created INTEGER, last_seen INTEGER)`,
     `CREATE TABLE IF NOT EXISTS assets(event_id TEXT NOT NULL, kind TEXT NOT NULL, mime TEXT, data BLOB, updated INTEGER, PRIMARY KEY(event_id, kind))`,
     `CREATE TABLE IF NOT EXISTS clients(phone TEXT PRIMARY KEY, name TEXT, note TEXT, allow_new INTEGER DEFAULT 0, disabled INTEGER DEFAULT 0, created INTEGER, last_login INTEGER, logins INTEGER DEFAULT 0, otp_hash TEXT, otp_plain TEXT, otp_exp INTEGER, otp_tries INTEGER DEFAULT 0, otp_req INTEGER, otp_kind TEXT, otp_via TEXT, otp_err TEXT)`,
     `CREATE TABLE IF NOT EXISTS invites(event_id TEXT PRIMARY KEY, token TEXT UNIQUE, name TEXT, mime TEXT, data BLOB, updated INTEGER)`,
    ].forEach(s => this.sql.exec(s));
    try { this.sql.exec('ALTER TABLE events ADD COLUMN pub TEXT'); } catch {}
    for (const c of ['pkg TEXT', 'extras TEXT', 'upreq TEXT']) { try { this.sql.exec('ALTER TABLE clients ADD COLUMN ' + c); } catch {} }
    this.sql.exec('CREATE TABLE IF NOT EXISTS pushsubs(endpoint TEXT PRIMARY KEY, email TEXT NOT NULL, sub TEXT NOT NULL, created INTEGER)');
    this.sql.exec('CREATE INDEX IF NOT EXISTS ev_pub ON events(pub)');
  }
  q(s, ...a) { return this.sql.exec(s, ...a).toArray(); }
  kvGet(k) { const r = this.one('SELECT v FROM kv WHERE k=?', k); return r ? JSON.parse(r.v) : null; }
  kvSet(k, v) { if (v === null) this.sql.exec('DELETE FROM kv WHERE k=?', k); else this.sql.exec('INSERT OR REPLACE INTO kv(k, v) VALUES(?,?)', k, JSON.stringify(v)); }
  // הגדרת שליחת המיילים: מהגדרות Cloudflare אם קיימות, אחרת ממה שהמפתח הזין באפליקציה
  mailCfg() { return this.env.BREVO_KEY && this.env.MAIL_FROM ? { key: this.env.BREVO_KEY, from: this.env.MAIL_FROM } : this.kvGet('mail'); }
  async sendCode(cfg, to, code) {
    const r = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST', headers: { 'api-key': cfg.key, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        sender: { email: cfg.from, name: 'מסודרים בקליק' }, to: [{ email: to }], subject: 'קוד הכניסה למסודרים בקליק',
        htmlContent: `<div dir="rtl" style="font-family:Arial,sans-serif;text-align:center;padding:24px;color:#14283A"><h2 style="font-weight:400;margin:0 0 8px">מסודרים בקליק</h2><p style="margin:0 0 18px;color:#4F6475">קוד הכניסה שלך:</p><div style="display:inline-block;font-size:38px;letter-spacing:10px;font-weight:700;padding:14px 22px;border-radius:14px;background:#f4efed;color:#1F6FA6">${code}</div><p style="margin:18px 0 0;color:#4F6475;font-size:13px">הקוד בתוקף ל-10 דקות. אם לא ביקשת אותו, אפשר להתעלם מהמייל.</p></div>`,
        textContent: `קוד הכניסה שלך למסודרים בקליק: ${code} (בתוקף ל-10 דקות)`,
      }),
    });
    if (r.ok) return { ok: true };
    let d = ''; try { d = (await r.json()).message || ''; } catch {}
    return { ok: false, detail: d };
  }
  // השם שמוצג במקום ”המפתח” באירועים שהמפתח עצמו פתח (כמו כל לקוח)
  devName() { const s = this.kvGet('login') || {}; return s.devName || 'דקל מזרחי'; }
  // יומן סבבי הטלפונים (ICS) עם התראות: 3 ימים, יום, בבוקר ושעה לפני
  calFeed(key) {
    const k = this.kvGet('calkey'); if (!k || key !== k + '.ics') return new Response('not found', { status: 404 });
    const L = { c1: 'סבב טלפונים ראשון', c2: 'סבב טלפונים שני' }, esc = t => String(t || '').replace(/[\\;,]/g, m => '\\' + m).replace(/\n/g, '\\n');
    const utc = ms => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
    const out = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//mesudarim//calls//HE', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:סבבי טלפונים — מסודרים בקליק', 'X-WR-TIMEZONE:Asia/Jerusalem', 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H'];
    for (const e of this.q("SELECT id, owner, name, data FROM events WHERE data LIKE '%\"sched\"%'")) {
      let st; try { st = JSON.parse(e.data); } catch { continue; }
      const sc = (st.settings || {}).sched || {}, cl = e.owner.startsWith('ph:') ? this.one('SELECT name, phone FROM clients WHERE phone=?', e.owner.slice(3)) : null;
      for (const kk of ['c1', 'c2']) {
        const o = sc[kk]; if (!o || !o.at || o.at === 'now') continue; const t = ilTs(o.at);
        const waiting = (st.guests || []).filter(g => !g.rsvp || !g.rsvp.s).length;
        out.push('BEGIN:VEVENT', `UID:${e.id}-${kk}@mesudarim`, `DTSTAMP:${utc(Date.now())}`, `DTSTART:${utc(t)}`, `DTEND:${utc(t + 36e5)}`,
          `SUMMARY:${esc(L[kk] + ' — ' + (e.name || ''))}`, `DESCRIPTION:${esc(`לקוח: ${cl ? (cl.name || '') + ' ' + cl.phone : ''}\nעוד לא ענו: ${waiting} הזמנות${o.done ? '\nבוצע' : ''}`)}`,
          ...[['-P3D', 'בעוד 3 ימים'], ['-P1D', 'מחר'], ['-PT1H', 'בעוד שעה']].flatMap(([tr, d]) => ['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(d + ': ' + L[kk])}`, `TRIGGER:${tr}`, 'END:VALARM']),
          'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc('היום: ' + L[kk])}`, `TRIGGER;VALUE=DATE-TIME:${utc(ilTs(o.at.slice(0, 10) + 'T08:00'))}`, 'END:VALARM', 'END:VEVENT');
      }
    }
    out.push('END:VCALENDAR');
    return new Response(out.join('\r\n') + '\r\n', { headers: { 'content-type': 'text/calendar; charset=utf-8', 'cache-control': 'no-store' } });
  }
  // שליחה דרך Cloud API של מטא
  async waGraph(path, opt = {}) {
    const w = this.kvGet('wa') || {};
    try { const r = await fetch('https://graph.facebook.com/v23.0' + path, { ...opt, headers: { authorization: 'Bearer ' + w.token, 'content-type': 'application/json', ...(opt.headers || {}) } }); return await r.json(); }
    catch (e) { return { error: { message: String(e && e.message || e) } }; }
  }
  async waSend(to, msg) {
    const w = this.kvGet('wa') || {}; if (!w.token || !w.phoneId) return { ok: false, error: 'וואטסאפ אוטומטי לא מחובר' };
    const intl = to.startsWith('0') ? '972' + to.slice(1) : to;
    const j = await this.waGraph(`/${w.phoneId}/messages`, { method: 'POST', body: JSON.stringify({ messaging_product: 'whatsapp', to: intl, ...msg }) });
    this.waLog({ t: Date.now(), kind: 'send', to: intl, ok: !j.error, id: j.messages?.[0]?.id, err: j.error?.message });
    return j.error ? { ok: false, error: j.error.message, code: j.error.code } : { ok: true, id: j.messages?.[0]?.id };
  }
  waLog(e) { const L = this.kvGet('walog') || []; L.unshift(e); this.kvSet('walog', L.slice(0, 60)); }
  // כתובת שמטא מתקשרת אליה (webhook): אימות, ועדכוני מסירה ותשובות
  async waHook(req, url) {
    const w = this.kvGet('wa') || {};
    if (req.method === 'GET') {
      if (url.searchParams.get('hub.mode') === 'subscribe' && w.verify && url.searchParams.get('hub.verify_token') === w.verify) return new Response(url.searchParams.get('hub.challenge') || '', { status: 200 });
      return new Response('forbidden', { status: 403 });
    }
    const raw = await req.text();
    if (w.appSecret) {
      const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(w.appSecret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
      const sig = [...new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(raw)))].map(b => b.toString(16).padStart(2, '0')).join('');
      if (req.headers.get('x-hub-signature-256') !== 'sha256=' + sig) return new Response('bad signature', { status: 401 });
    }
    let b = {}; try { b = JSON.parse(raw); } catch {}
    for (const en of b.entry || []) for (const ch of en.changes || []) {
      const v = ch.value || {};
      for (const st of v.statuses || []) this.waLog({ t: Date.now(), kind: 'status', to: st.recipient_id, status: st.status, id: st.id, err: st.errors?.[0]?.title });
      for (const mm of v.messages || []) this.waLog({ t: Date.now(), kind: 'in', from: mm.from, text: (mm.text?.body || mm.button?.text || mm.interactive?.button_reply?.title || mm.type || '').slice(0, 200) });
    }
    return new Response('ok');
  }
  async vapid() { let v = this.kvGet('vapid'); if (!v) { v = await makeVapid(); this.kvSet('vapid', v); } return v; }
  // שולח התראה לכל המכשירים הרשומים של החשבונות האלה
  async notify(emails, data) {
    const list = [...new Set(emails.filter(Boolean))]; if (!list.length) return 0;
    const subs = this.q(`SELECT endpoint, sub FROM pushsubs WHERE email IN (${list.map(() => '?').join(',')})`, ...list); if (!subs.length) return 0;
    const v = await this.vapid(); let n = 0;
    for (const r of subs) { const res = await sendPush(JSON.parse(r.sub), data, v); if (res === 'gone') this.sql.exec('DELETE FROM pushsubs WHERE endpoint=?', r.endpoint); else if (res === 'ok') n++; }
    return n;
  }
  // כל רבע שעה: שלבים בלוח הזמנים של כל אירוע שהגיע זמנם מקבלים התראה (פעם אחת)
  async cron() {
    const now = Date.now(), sent = new Set(this.kvGet('cronsent') || []), L = { inv: 'שליחת ההזמנה', r1: 'בקשת אישור הגעה', r2: 'סבב אישורי הגעה נוסף', c1: 'סבב טלפונים ראשון', c2: 'סבב טלפונים שני', day: 'תזכורת יום לפני', thx: 'הודעת תודה' };
    let n = 0;
    for (const e of this.q("SELECT id, owner, name, data FROM events WHERE data LIKE '%\"sched\"%'")) {
      let st; try { st = JSON.parse(e.data); } catch { continue; }
      const sc = (st.settings || {}).sched || {};
      for (const [k, o] of Object.entries(sc)) {
        if (!o || !o.at || o.at === 'now' || o.done) continue; const t = ilTs(o.at), key = `${e.id}:${k}:${o.at}`;
        // סבבי טלפונים (המפתח עושה אותם): תזכורות 3 ימים לפני, יום לפני, בבוקר של אותו יום ושעה לפני
        if (k[0] === 'c') {
          const cl = e.owner.startsWith('ph:') ? this.one('SELECT name FROM clients WHERE phone=?', e.owner.slice(3)) : null, who = [e.name, cl && cl.name].filter(Boolean).join(' · ');
          for (const [off, lbl] of [[3 * 864e5, 'בעוד 3 ימים'], [864e5, 'מחר'], ['am', 'היום'], [36e5, 'בעוד שעה']]) {
            const tr = off === 'am' ? ilTs(o.at.slice(0, 10) + 'T08:00') : t - off, kk = key + ':' + off;
            if (tr > t || !(tr <= now && now - tr < 6 * 36e5) || sent.has(kk)) continue; sent.add(kk);
            n += await this.notify([DEV_ACCOUNT], { title: `${lbl}: ${L[k]} בשעה ${o.at.slice(11, 16)}`, body: who, url: '/#devpanel', tag: 'call-' + e.id + k + off });
          }
        }
        if (!(t <= now && now - t < 6 * 36e5) || sent.has(key)) continue; sent.add(key);
        // אירוע בדיקה: ההתראות רק למפתח
        const to = (k[0] === 'c' || (st.settings || {}).test) ? [DEV_ACCOUNT] : [e.owner, ...this.q('SELECT email FROM members WHERE event_id=?', e.id).map(x => x.email)];
        n += await this.notify(to, { title: `הגיע הזמן: ${L[k] || k}`, body: e.name || '', url: '/', tag: 'sched-' + e.id + k });
      }
    }
    this.kvSet('cronsent', [...sent].slice(-500)); return json({ ok: true, n });
  }
  async sendSms(key, sender, phone, content) {
    try {
      const r = await fetch('https://api.brevo.com/v3/transactionalSMS/send', { method: 'POST', headers: { 'api-key': key, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ sender: String(sender).replace(/[^A-Za-z0-9]/g, '').slice(0, 11) || 'Hoshava', recipient: '972' + phone.slice(1), content, type: 'transactional' }) });
      if (r.ok) return { ok: true };
      let d = ''; try { d = (await r.json()).message || ''; } catch {}
      return { ok: false, detail: d || 'HTTP ' + r.status };
    } catch (e) { return { ok: false, detail: String(e && e.message || e) }; }
  }
  async mailRaw(cfg, to, subject, html) {
    return fetch('https://api.brevo.com/v3/smtp/email', { method: 'POST', headers: { 'api-key': cfg.key, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ sender: { email: cfg.from, name: 'מסודרים בקליק' }, to: [{ email: to }], subject, htmlContent: html }) });
  }
  // לוח המערכת של המפתח: לקוחות, קודים, שיוך אירועים, איפוס שליחות
  async admin(what, req, url, by) {
    const m = req.method, now = Date.now(), body = m === 'GET' || m === 'DELETE' ? {} : await req.json().catch(() => ({}));
    if (what === 'overview') return this.overview();
    if (what === 'clients') {
      if (m === 'GET') {
        const cl = this.q('SELECT * FROM clients ORDER BY created DESC');
        // לכל אירוע: כמה מספרי טלפון יש ברשימה (לחיוב), החבילה שנבחרה ולוח הזמנים
        const evs = this.q("SELECT id, name, owner, people, tables, updated, created, data FROM events ORDER BY updated DESC").map(e => {
          let st = {}; try { st = JSON.parse(e.data); } catch {}
          const ph = new Set(); for (const g of st.guests || []) { const d = String(g.phone || '').replace(/\D/g, ''); if (d.length >= 9) ph.add(d.slice(-9)); }
          const { data, ...rest } = e; return { ...rest, rack: this.kvGet('rack:' + e.id) || null, phones: ph.size, guests: (st.guests || []).length, pkg: (st.settings || {}).pkg || '', sched: (st.settings || {}).sched || null, date: (st.event || {}).date || '' };
        });
        const pricing = this.kvGet('pricing') || {};
        const set = this.kvGet('login') || {}, cfg = this.mailCfg();
        const memb = this.q('SELECT event_id, email FROM members');
        return json({
          clients: cl.map(c => ({ pkg: c.pkg || 'basic', extras: jparse(c.extras, {}), upreq: jparse(c.upreq, null), phone: c.phone, name: c.name || '', note: c.note || '', allowNew: !!c.allow_new, disabled: !!c.disabled, created: c.created, lastLogin: c.last_login, logins: c.logins || 0,
            otp: c.otp_exp > now && c.otp_plain ? { code: c.otp_plain, exp: c.otp_exp, req: c.otp_req, kind: c.otp_kind } : null, otpVia: c.otp_exp > now ? c.otp_via : null, otpErr: c.otp_err || '',
            // שותף באירוע שווה לבעלים: האירוע מופיע אצלו בדיוק אותו דבר (רק החיוב נשאר אצל מי שפתח)
            events: evs.filter(e => e.owner === 'ph:' + c.phone || memb.some(x => x.event_id === e.id && x.email === 'ph:' + c.phone)).map(e => e.owner === 'ph:' + c.phone ? e : { ...e, shared: true }) })),
          orphans: evs.filter(e => !e.owner.startsWith('ph:') && e.owner !== DEV_ACCOUNT),
          devEvents: evs.filter(e => e.owner === DEV_ACCOUNT || e.owner === by),
          pricing: Object.fromEntries(['basic', 'combo', 'premium'].map(k => [k, typeof pricing[k] === 'object' ? pricing[k] : { base: 0, per: +pricing[k] || 0 }])),
          settings: { sms: !!set.sms, sender: set.sender || 'Mesudarim', notify: set.notify !== false, notifyTo: set.notifyTo || (cfg && cfg.from) || '', mail: !!cfg },
        });
      }
      if (m === 'POST') {
        const phone = normPhone(body.phone);
        if (!phone) return json({ error: 'phone', msg: 'מספר הטלפון לא תקין' }, 400);
        const name = String(body.name ?? '').trim().slice(0, 60), note = String(body.note ?? '').trim().slice(0, 300);
        const old = this.one('SELECT phone FROM clients WHERE phone=?', phone);
        const pk = ['basic', 'combo', 'premium'].includes(body.pkg) ? body.pkg : null;
        if (old) this.sql.exec('UPDATE clients SET name=?, note=?, allow_new=?, disabled=? WHERE phone=?', name, note, body.allowNew ? 1 : 0, body.disabled ? 1 : 0, phone);
        else this.sql.exec('INSERT INTO clients(phone, name, note, allow_new, disabled, created, pkg) VALUES(?,?,?,?,?,?,?)', phone, name, note, body.allowNew ? 1 : 0, 0, now, pk || 'basic');
        if (body.disabled) this.sql.exec('DELETE FROM sessions WHERE email=?', 'ph:' + phone);
        return json({ ok: true, phone });
      }
      if (m === 'DELETE') {
        const phone = normPhone(url.searchParams.get('phone'));
        this.sql.exec('DELETE FROM clients WHERE phone=?', phone);
        this.sql.exec('DELETE FROM sessions WHERE email=?', 'ph:' + phone);
        return json({ ok: true });
      }
    }
    if (what === 'otp' && m === 'POST') {
      const phone = normPhone(body.phone), c = phone && this.one('SELECT * FROM clients WHERE phone=?', phone);
      if (!c) return json({ error: 'phone', msg: 'הלקוח לא נמצא' }, 404);
      const code = genCode(), hours = Math.min(72, Math.max(1, +body.hours || 24));
      this.sql.exec('UPDATE clients SET otp_hash=?, otp_plain=?, otp_exp=?, otp_tries=0, otp_kind=?, otp_via=?, otp_err=NULL WHERE phone=?', await sha(phone + ':' + code), code, now + hours * 36e5, 'dev', 'dev', phone);
      return json({ ok: true, code, exp: now + hours * 36e5 });
    }
    if (what === 'assign' && m === 'POST') {
      const phone = normPhone(body.phone), ev = this.one('SELECT id, name FROM events WHERE id=?', String(body.event || ''));
      if (!ev || !phone || !this.one('SELECT phone FROM clients WHERE phone=?', phone)) return json({ error: 'bad', msg: 'האירוע או הלקוח לא נמצאו' }, 404);
      this.sql.exec('UPDATE events SET owner=? WHERE id=?', 'ph:' + phone, ev.id);
      this.log(ev.id, by, `שייך/ה את האירוע ללקוח ${phone}`);
      return json({ ok: true });
    }
    if (what === 'resetsent' && m === 'POST') {
      const ev = this.one('SELECT * FROM events WHERE id=?', String(body.event || ''));
      if (!ev) return json({ error: 'bad', msg: 'האירוע לא נמצא' }, 404);
      const KIND = { inv: ['sent'], rem: ['rem'], day: ['day'], thx: ['thx'], all: ['sent', 'rem', 'day', 'thx'], arr: ['arr'] }[body.kind] || null;
      if (!KIND) return json({ error: 'bad' }, 400);
      const st = JSON.parse(ev.data), ids = Array.isArray(body.guests) && body.guests.length ? new Set(body.guests.map(String)) : null; let n = 0;
      for (const g of st.guests || []) { if (ids && !ids.has(String(g.id))) continue; let hit = false; for (const k of KIND) if (g[k]) { delete g[k]; hit = true; } if (hit) n++; }
      this.sql.exec('UPDATE events SET data=?, version=version+1, updated=?, updated_by=? WHERE id=?', JSON.stringify(st), now, by, ev.id);
      // בדיקה בפועל: קוראים שוב מהשרת ומוודאים שהסימונים באמת נמחקו, ומחכים שהלקוח יטען את הגרסה החדשה
      const back = JSON.parse(this.one('SELECT data FROM events WHERE id=?', ev.id).data), left = (back.guests || []).filter(g => (!ids || ids.has(String(g.id))) && KIND.some(k => g[k])).length;
      const ver = this.one('SELECT version FROM events WHERE id=?', ev.id).version;
      this.kvSet('rack:' + ev.id, { t: now, kind: body.kind, n, ver, ack: 0 });
      const L = { inv: 'ההזמנות', rem: 'התזכורות', day: 'הודעות יום האירוע', thx: 'הודעות התודה', all: 'כל ההודעות', arr: 'ההגעה בפועל (נכח)' }[body.kind];
      this.log(ev.id, by, body.kind === 'arr' ? `ניקה/תה את סימוני ${L} (${n} מוזמנים)` : `איפס/ה את סימון השליחה של ${L} (${n} מוזמנים), אפשר לשלוח שוב`);
      return json({ ok: true, n, verified: left === 0, left });
    }
    // חבילה ותוספות של לקוח (המפתח בלבד). אישור בקשת שדרוג מנקה אותה
    if (what === 'clientpkg' && m === 'POST') {
      const phone = normPhone(body.phone); if (!phone || !this.one('SELECT phone FROM clients WHERE phone=?', phone)) return json({ error: 'bad' }, 404);
      if (['basic', 'combo', 'premium'].includes(body.pkg)) this.sql.exec('UPDATE clients SET pkg=?, upreq=NULL WHERE phone=?', body.pkg, phone);
      if (body.extras && typeof body.extras === 'object') { const ex = {}; for (const k of ['calls', 'manager', 'host', 'extraCalls']) if (body.extras[k]) ex[k] = k === 'extraCalls' ? Math.min(9, +body.extras[k] || 0) : 1; this.sql.exec('UPDATE clients SET extras=? WHERE phone=?', JSON.stringify(ex), phone); }
      if (body.dismiss) this.sql.exec('UPDATE clients SET upreq=NULL WHERE phone=?', phone);
      return json({ ok: true });
    }
    // האזור האישי של המפתח: רשימת האירועים הפרטיים שלו
    // וואטסאפ אוטומטי (Cloud API של מטא): ההגדרות נשמרות רק בשרת. המפתח אף פעם לא חוזר לדפדפן
    if (what === 'wa') {
      let w = this.kvGet('wa') || {};
      if (m === 'POST') {
        for (const k of ['phoneId', 'wabaId']) if (body[k] != null) w[k] = String(body[k]).replace(/\D/g, '').slice(0, 30);
        if (body.token) w.token = String(body.token).trim().slice(0, 1000);
        if (body.appSecret) w.appSecret = String(body.appSecret).trim().slice(0, 200);
        if (body.clear) w = {};
        if (!w.verify) w.verify = genCode() + genCode();
        this.kvSet('wa', w);
      }
      return json({ phoneId: w.phoneId || '', wabaId: w.wabaId || '', hasToken: !!w.token, hasSecret: !!w.appSecret, verify: w.verify || '' });
    }
    if (what === 'wastatus') {
      const w = this.kvGet('wa') || {};
      if (!w.token || !w.phoneId) return json({ ok: false, error: 'חסרים פרטים: מזהה המספר והמפתח' });
      const g = await this.waGraph(`/${w.phoneId}?fields=display_phone_number,verified_name,quality_rating,code_verification_status,name_status`);
      let tpl = null; if (w.wabaId) { const t = await this.waGraph(`/${w.wabaId}/message_templates?fields=name,status,category,language&limit=50`); tpl = t.data || t.error || null; }
      return json({ ok: !g.error, phone: g, templates: tpl });
    }
    if (what === 'watest' && m === 'POST') {
      const to = normPhone(body.to); if (!to) return json({ ok: false, error: 'מספר לא תקין' });
      const r = await this.waSend(to, { type: 'template', template: { name: body.template || 'hello_world', language: { code: body.lang || 'en_US' } } });
      return json(r);
    }
    if (what === 'walog') return json({ log: this.kvGet('walog') || [] });
    // בדיקה מלאה ואמיתית: רק למספרים של המפתח (רשימה סגורה), ורק באירוע שמסומן כבדיקה
    if (what === 'testphones') {
      if (m === 'PUT') { const L = [...new Set((Array.isArray(body.phones) ? body.phones : []).map(normPhone).filter(Boolean))].slice(0, 6); this.kvSet('testphones', L); return json({ phones: L }); }
      return json({ phones: this.kvGet('testphones') || [] });
    }
    if (what === 'testrun' && m === 'POST') {
      const ev = this.one('SELECT id, name, data FROM events WHERE id=?', String(body.event || '')); if (!ev) return json({ error: 'האירוע לא נמצא' }, 404);
      let st = {}; try { st = JSON.parse(ev.data); } catch {}
      if (!(st.settings || {}).test) return json({ error: 'זה לא אירוע בדיקה. שליחה אמיתית מותרת רק באירוע בדיקה.' }, 400);
      const allow = new Set(this.kvGet('testphones') || []), ph = [...new Set((st.guests || []).map(g => normPhone(g.phone)).filter(Boolean))];
      const ok = ph.filter(p => allow.has(p)), blocked = ph.length - ok.length;
      const L = { inv: 'שליחת ההזמנה', r1: 'בקשת אישור הגעה', r2: 'סבב אישורי הגעה נוסף', c1: 'סבב טלפונים ראשון', c2: 'סבב טלפונים שני', day: 'תזכורת ביום האירוע', thx: 'תודה אחרי האירוע' };
      const push = await this.notify([DEV_ACCOUNT], { title: `🧪 בדיקה · הגיע הזמן: ${L[body.step] || body.step}`, body: ev.name || 'אירוע בדיקה', url: '/', tag: 'test-' + ev.id + body.step });
      const wa = [];
      if (body.wa) for (const p of ok) wa.push({ to: p, ...(await this.waSend(p, { type: 'template', template: { name: body.template || 'hello_world', language: { code: body.lang || 'en_US' } } })) });
      return json({ ok: true, push, phones: ok.length, blocked, wa });
    }
    // יומן בטלפון: כתובת קבועה שהטלפון נרשם אליה פעם אחת ומתעדכן לבד
    if (what === 'cal') { let k = this.kvGet('calkey'); if (!k || body.renew) { k = rid(24); this.kvSet('calkey', k); } return json({ path: '/cal/' + k + '.ics' }); }
    // קישור לדף הדיילת של אירוע אחד (נוצר פעם אחת ונשמר)
    if (what === 'host' && m === 'POST') {
      const ev = this.one('SELECT id, name FROM events WHERE id=?', String(body.event || '')); if (!ev) return json({ error: 'bad' }, 404);
      let r = this.one("SELECT token FROM managers WHERE event_id=? AND name='דיילת' ORDER BY created LIMIT 1", ev.id);
      if (!r) { const token = rid(28); this.sql.exec('INSERT INTO managers(token, event_id, name, phone, email, created) VALUES(?,?,?,?,?,?)', token, ev.id, 'דיילת', '', '', Date.now()); this.log(ev.id, by, 'נוצר קישור לדף הדיילת'); r = { token }; }
      return json({ token: r.token, path: '/m/' + r.token });
    }
    if (what === 'mine') {
      if (m === 'POST') { const ids = Array.isArray(body.ids) ? [...new Set(body.ids.map(String))].slice(0, 200) : []; this.kvSet('mine', ids); return json({ ok: true, ids }); }
      return json({ ids: this.kvGet('mine') || [] });
    }
    if (what === 'pricing' && m === 'PUT') {
      const n = v => Math.max(0, Math.min(100000, Math.round((+v || 0) * 100) / 100)), pk = o => ({ base: n(o && o.base), per: n(o && o.per) });
      this.kvSet('pricing', { basic: pk(body.basic), combo: pk(body.combo), premium: pk(body.premium) }); return json({ ok: true });
    }
    if (what === 'loginset') {
      const cur = this.kvGet('login') || {};
      if (m === 'PUT') {
        const nx = { sms: !!body.sms, sender: String(body.sender ?? cur.sender ?? 'Hoshava').replace(/[^A-Za-z0-9]/g, '').slice(0, 11) || 'Hoshava', notify: body.notify !== false, notifyTo: validEmail(body.notifyTo) ? body.notifyTo.trim().toLowerCase() : '' };
        this.kvSet('login', nx); return json({ ok: true });
      }
      return json(cur);
    }
    return json({ error: 'not found' }, 404);
  }
  async newSession(e, remember, req) {
    const now = Date.now(), t = rid(40), days = remember === false ? 1 : SESSION_DAYS;
    this.sql.exec('INSERT INTO sessions(token, email, created, expires, agent) VALUES(?,?,?,?,?)', await sha(t), e, now, now + days * 864e5, (req.headers.get('user-agent') || '').slice(0, 160));
    if (!this.one('SELECT email FROM users WHERE email=?', e)) this.sql.exec('INSERT INTO users(email, pass, name, created) VALUES(?,?,?,?)', e, '', '', now);
    this.sql.exec('UPDATE users SET last_login=? WHERE email=?', now, e);
    if (Math.random() < 0.1) this.sql.exec('DELETE FROM sessions WHERE expires<?', now);
    return json({ token: t, email: e, dev: await isOwner(e, this.env), days });
  }
  // העברת אירועים מחשבון של מכשיר לחשבון מייל (כשמתחברים עם מייל אחרי שעבדו בלי)
  migrate(from, to) {
    if (!from || !from.startsWith('device:') || !to || from === to) return;
    this.sql.exec('UPDATE events SET owner=? WHERE owner=?', to, from);
    this.sql.exec('UPDATE OR IGNORE members SET email=? WHERE email=?', to, from);
    this.sql.exec('DELETE FROM sessions WHERE email=?', from);
  }
  async sessionEmail(req) {
    const t = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (!t) return '';
    const r = this.one('SELECT email FROM sessions WHERE token=? AND expires>?', await sha(t), Date.now());
    return r ? r.email : '';
  }
  // חיבור Brevo מתוך האפליקציה: המפתח מזין מפתח ומייל שולח, מקבל קוד למייל שלו, ומאשר
  async setup(action, req) {
    const body = await req.json().catch(() => ({})), now = Date.now(), cfg = this.mailCfg();
    const se = req.headers.get('x-access-email') || await this.sessionEmail(req), sessDev = !!se && await isOwner(se, this.env);
    if (action === 'status') return json({ configured: !!cfg, from: sessDev && cfg ? cfg.from : undefined, fromEnv: !!this.env.BREVO_KEY });
    if (cfg && !sessDev) return json({ error: 'forbidden', msg: 'שליחת המיילים כבר מוגדרת. רק המפתח המחובר יכול לשנות אותה.' }, 403);
    const owner = String(body.owner || se || '').trim().toLowerCase();
    if (!(await isOwner(owner, this.env))) return json({ error: 'owner', msg: 'זה לא המייל של המפתח' }, 403);
    if (action === 'mail') {
      const key = String(body.key || '').trim(), from = String(body.from || '').trim().toLowerCase();
      if (key.length < 20) return json({ error: 'key', msg: 'המפתח של Brevo נראה קצר מדי. מעתיקים אותו במלואו.' }, 400);
      if (!validEmail(from)) return json({ error: 'from', msg: 'מייל השולח לא תקין' }, 400);
      const p0 = this.kvGet('mailpending');
      if (p0 && now - p0.sent < 30e3) return json({ error: 'wait', msg: 'רגע, קוד כבר נשלח. אפשר לנסות שוב בעוד חצי דקה.' }, 429);
      const code = String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000));
      const r = await this.sendCode({ key, from }, owner, code);
      if (!r.ok) return json({ error: 'send', msg: 'Brevo לא שלח את המייל' + (r.detail ? `: ${r.detail}` : '') + '. בודקים שהמפתח נכון ושמייל השולח אושר ב-Brevo.' }, 502);
      this.kvSet('mailpending', { key, from, hash: await sha(owner + ':' + code), exp: now + 10 * 6e4, tries: 0, sent: now });
      return json({ ok: true });
    }
    if (action === 'confirm') {
      const p0 = this.kvGet('mailpending'), code = String(body.code || '').replace(/\D/g, '');
      if (!p0 || p0.exp < now || p0.tries >= 5) return json({ error: 'expired', msg: 'הקוד פג. שולחים שוב.' }, 401);
      if (await sha(owner + ':' + code) !== p0.hash) { p0.tries++; this.kvSet('mailpending', p0); return json({ error: 'bad', msg: 'הקוד שגוי' }, 401); }
      this.kvSet('mail', { key: p0.key, from: p0.from, at: now }); this.kvSet('mailpending', null);
      this.migrate(await this.sessionEmail(req), owner);
      return this.newSession(owner, true, req);
    }
    return json({ error: 'not found' }, 404);
  }
  one(s, ...a) { return this.q(s, ...a)[0] || null; }
  log(id, by, msg, t = Date.now()) { this.sql.exec('INSERT INTO log(event_id, t, by, msg) VALUES(?,?,?,?)', id, t, by, String(msg).slice(0, 240)); }

  async fetch(req) {
    try { return await this.route(req); }
    catch (e) { return json({ error: 'server', detail: String(e && e.message || e) }, 500); }
  }

  async route(req) {
    const url = new URL(req.url), p = url.pathname.split('/').filter(Boolean).map(decodeURIComponent), m = req.method;
    if (p[0] === 'i') return this.invitePage(p[1], p[2], url);
    if (p[0] === 'r') return this.rsvp(p[1], p[2], req);
    if (p[0] === '__mailok') return json({ ok: !!this.mailCfg() });
    if (p[0] === '__cron') return this.cron();
    if (p[0] === '__wa') return this.waHook(req, url);
    if (p[0] === '__cal') return this.calFeed(p[1] || '');
    // יומן אבחון קטן של הבחירה מאנשי הקשר: מצב, גרסאות ודגם בלבד, בלי שמות או טלפונים
    if (p[0] === '__diag') {
      const cur = this.kvGet('diag') || [];
      if (m !== 'POST') return json(cur);
      const b = await req.json().catch(() => ({})), c = (v, n) => String(v ?? '').replace(/[^\w .:;,()\/+-]/g, '').slice(0, n);
      cur.push({ t: Date.now(), st: c(b.st, 60), v: c(b.v, 10), dev: c(b.dev, 80), sa: !!b.sa });
      this.kvSet('diag', cur.slice(-60));
      return json({ ok: true });
    }
    if (p[0] === '__pin') {
      const { team, aud, email } = await req.json().catch(() => ({}));
      if (!team || !aud) return json({ ok: false });
      const cur = this.one('SELECT v FROM kv WHERE k=?', 'access');
      // הנעילה הראשונה מתבצעת רק בכניסה של המפתח עצמו
      if (!cur) { if (!(await isOwner(String(email || ''), this.env))) return json({ ok: false }); this.sql.exec('INSERT INTO kv(k, v) VALUES(?,?)', 'access', JSON.stringify({ team, aud })); return json({ ok: true }); }
      const c = JSON.parse(cur.v);
      return json({ ok: c.team === team && c.aud === aud });
    }
    const [, a, id, sub] = p;
    if (a === 'm') return this.manager(id, sub, p[4], req, url);
    if (a === 'auth') return this.auth(id, req);
    if (a === 'setup') return this.setup(id, req);
    // מי המשתמש: כניסת Cloudflare Access (אם הופעלה) או כניסה עם מייל וסיסמה שנשמרה במכשיר
    let email = req.headers.get('x-access-email') || '';
    if (!email) {
      const t = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
      if (t) { const r = this.one('SELECT email FROM sessions WHERE token=? AND expires>?', await sha(t), Date.now()); if (r) email = r.email; }
    }
    if (!email) return json({ error: 'auth' }, 401);
    const dev = await isOwner(email, this.env);
    // רק המפתח ולקוחות שאושרו בטלפון נכנסים. לקוח שהוסר או נחסם יוצא מיד
    let client = null;
    if (!dev) {
      client = email.startsWith('ph:') ? this.one('SELECT * FROM clients WHERE phone=?', email.slice(3)) : null;
      if (!client || client.disabled) return json({ error: 'auth', gate: email.startsWith('ph:') ? 'revoked' : 'phone' }, 401);
    }
    if (a === 'me') return json({ email, dev, devName: dev ? this.devName() : undefined, client: client ? { name: client.name || '', phone: client.phone, allowNew: !!client.allow_new, pkg: client.pkg || 'basic', extras: jparse(client.extras, {}), upreq: jparse(client.upreq, null) } : null });
    // התראות לטלפון: מפתח ציבורי, הרשמה וביטול
    if (a === 'push') {
      if (id === 'key') return json({ key: (await this.vapid()).pub });
      if (m === 'POST') { const b = await req.json().catch(() => ({})), sub = b.sub; if (!sub || !sub.endpoint || !sub.keys) return json({ error: 'bad' }, 400);
        this.sql.exec('INSERT OR REPLACE INTO pushsubs(endpoint, email, sub, created) VALUES(?,?,?,?)', String(sub.endpoint), email, JSON.stringify(sub), Date.now());
        if (b.test) await this.notify([email], { title: 'ההתראות פעילות', body: 'מעכשיו יגיעו לכאן עדכונים חשובים מהאפליקציה.', url: '/' });
        return json({ ok: true }); }
      if (m === 'DELETE') { const b = await req.json().catch(() => ({})); this.sql.exec('DELETE FROM pushsubs WHERE endpoint=? AND email=?', String(b.endpoint || ''), email); return json({ ok: true }); }
    }
    // בקשת שדרוג חבילה מהלקוח: נשמרת ומגיעה למפתח
    if (a === 'upgrade' && m === 'POST' && client) {
      const b = await req.json().catch(() => ({})), pk = ['combo', 'premium'].includes(b.pkg) ? b.pkg : null;
      if (!pk) return json({ error: 'bad' }, 400);
      const rq = { pkg: pk, t: Date.now(), note: String(b.note || '').slice(0, 300) };
      this.sql.exec('UPDATE clients SET upreq=? WHERE phone=?', JSON.stringify(rq), client.phone);
      const nm = { combo: 'משולב', premium: 'פרימיום' }[pk];
      await this.notify([DEV_ACCOUNT], { title: 'בקשת שדרוג חבילה', body: `${client.name || client.phone} ביקש/ה לשדרג לחבילת ${nm}`, url: '/#devpanel' });
      const cfg = this.mailCfg(), set = this.kvGet('login') || {};
      if (cfg) this.mailRaw(cfg, set.notifyTo || cfg.from, `בקשת שדרוג: ${client.name || client.phone}`, `<div dir="rtl" style="font-family:Arial;font-size:16px"><b>${esc(client.name || '')}</b> (${client.phone}) ביקש/ה לשדרג לחבילת <b>${nm}</b>.${rq.note ? '<br>הערה: ' + esc(rq.note) : ''}</div>`).catch(() => {});
      return json({ ok: true });
    }
    // כיתובים ונוסחים שהמפתח משנה לכל הלקוחות
    if (a === 'ui') {
      if (m === 'GET') return json(this.kvGet('ui') || { texts: {}, msgs: {} });
      if (m === 'PUT') {
        if (!dev) return json({ error: 'forbidden', msg: 'רק המפתח' }, 403);
        let b; try { b = await req.json(); } catch (e) { return json({ error: 'bad' }, 400); }
        const clean = o => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).filter(([k, v]) => typeof k === 'string' && typeof v === 'string' && k.length <= 400 && v.length <= 4000).slice(0, 2000));
        const ui = { texts: clean(b.texts), msgs: clean(b.msgs), at: Date.now() };
        if (JSON.stringify(ui).length > 400000) return json({ error: 'big', msg: 'יותר מדי שינויים' }, 413);
        this.kvSet('ui', ui); return json({ ok: true, at: ui.at });
      }
      return json({ error: 'method' }, 405);
    }
    if (a === 'admin') return dev ? this.admin(id, req, url, email) : json({ error: 'forbidden' }, 403);
    if (a !== 'events') return json({ error: 'not found' }, 404);

    if (!id) {
      if (m === 'GET') return json(this.q(`SELECT id, name, owner, version, updated, updated_by AS updatedBy, people, tables FROM events
        WHERE owner=?1 OR id IN (SELECT event_id FROM members WHERE email=?1) ORDER BY updated DESC`, email));
      if (m === 'POST') {
        const body = await req.json().catch(() => ({})), st = body.state;
        if (!st || !Array.isArray(st.guests)) return json({ error: 'bad state' }, 400);
        const raw = JSON.stringify(st); if (raw.length > 4e6) return json({ error: 'too large' }, 413);
        if (client && !client.allow_new && this.one('SELECT COUNT(*) AS n FROM events WHERE owner=?', email).n >= 1)
          return json({ error: 'noNew', msg: 'פתיחת אירוע נוסף לא מאושרת בחשבון הזה. אפשר לפנות לבעל האפליקציה.' }, 403);
        const nid = rid(20), now = Date.now(), c = counts(st);
        this.sql.exec('INSERT INTO events(id, owner, name, data, version, created, updated, updated_by, people, tables, pub) VALUES(?,?,?,?,1,?,?,?,?,?,?)',
          nid, email, String(st.event?.name || 'אירוע חדש').slice(0, 120), raw, now, now, email, c.people, c.tables, st.event?.pub || null);
        this.log(nid, email, 'יצר/ה את האירוע', now);
        return json({ id: nid, version: 1 });
      }
      return json({ error: 'method' }, 405);
    }

    const ev = this.one('SELECT * FROM events WHERE id=?', id);
    if (!ev) return json({ error: 'not found' }, 404);
    const members = this.q('SELECT email, added_by, added FROM members WHERE event_id=? ORDER BY added', id);
    const role = ev.owner === email ? 'owner' : members.some(x => x.email === email) ? 'member' : dev ? 'dev' : null;
    if (!role) return json({ error: 'forbidden' }, 403);
    const meta = () => {
      const e = this.one('SELECT * FROM events WHERE id=?', id), mm = this.q('SELECT email FROM members WHERE event_id=? ORDER BY added', id);
      const names = {}; for (const a of [e.owner, ...mm.map(x => x.email)]) if (String(a).startsWith('ph:')) { const r = this.one('SELECT name FROM clients WHERE phone=?', a.slice(3)); if (r && r.name) names[a] = r.name; }
      return { id, name: e.name, owner: e.owner, ownerName: e.owner === DEV_ACCOUNT ? this.devName() : undefined, names, members: mm.map(x => x.email), role, version: e.version, updated: e.updated, updatedBy: e.updated_by, people: e.people, tables: e.tables };
    };

    if (!sub) {
      if (m === 'GET') {
        const v = url.searchParams.get('v');
        if (v && +v === ev.version) return json({ same: true, version: ev.version });
        if (role === 'owner' || role === 'member') { const ra = this.kvGet('rack:' + id); if (ra && !ra.ack && ev.version >= ra.ver) { ra.ack = Date.now(); ra.by = email; this.kvSet('rack:' + id, ra); } }
        return json({ state: JSON.parse(ev.data), version: ev.version, meta: meta() });
      }
      if (m === 'PUT') {
        const body = await req.json().catch(() => null);
        if (!body || !body.state || !Array.isArray(body.state.guests)) return json({ error: 'bad state' }, 400);
        if (+body.base !== ev.version) return json({ state: JSON.parse(ev.data), version: ev.version, meta: meta() }, 409);
        const raw = JSON.stringify(body.state); if (raw.length > 4e6) return json({ error: 'too large' }, 413);
        const now = Date.now(), c = counts(body.state);
        this.sql.exec('UPDATE events SET data=?, version=version+1, updated=?, updated_by=?, name=?, people=?, tables=?, pub=? WHERE id=?',
          raw, now, email, String(body.state.event?.name || ev.name || '').slice(0, 120), c.people, c.tables, body.state.event?.pub || null, id);
        (Array.isArray(body.changes) ? body.changes : []).filter(s => typeof s === 'string' && s.trim()).slice(-25).forEach((s, i) => this.log(id, email, s, now + i));
        if (Math.random() < 0.05) this.sql.exec('DELETE FROM log WHERE event_id=?1 AND id NOT IN (SELECT id FROM log WHERE event_id=?1 ORDER BY id DESC LIMIT 1000)', id);
        return json({ version: ev.version + 1 });
      }
      if (m === 'DELETE') {
        ['events WHERE id', 'members WHERE event_id', 'log WHERE event_id', 'invites WHERE event_id'].forEach(t => this.sql.exec(`DELETE FROM ${t}=?`, id));
        return json({ ok: true });
      }
      return json({ error: 'method' }, 405);
    }

    if (sub === 'members') {
      if (m === 'POST') {
        const { email: e0, phone: p0, name: nm0 } = await req.json().catch(() => ({})); const nmS = String(nm0 || '').replace(/\s+/g, ' ').trim().slice(0, 60);
        // שיתוף לפי מספר טלפון (כמו הכניסה לאפליקציה). השותף מאושר אוטומטית להיכנס
        const ph0 = p0 != null ? normPhone(p0) : '';
        if (p0 != null && !ph0) return json({ error: 'bad phone' }, 400);
        if (p0 == null && !validEmail(e0)) return json({ error: 'bad email' }, 400);
        const e = ph0 ? 'ph:' + ph0 : e0.trim().toLowerCase();
        if (ph0 && nmS) this.sql.exec("UPDATE clients SET name=? WHERE phone=? AND (name IS NULL OR name='')", nmS, ph0);
        if (ph0 && !this.one('SELECT phone FROM clients WHERE phone=?', ph0)) this.sql.exec('INSERT INTO clients(phone, name, note, allow_new, disabled, created, pkg) VALUES(?,?,?,?,?,?,?)', ph0, nmS, `שותף/ה באירוע ${ev.name || ''}`.trim(), 0, 0, Date.now(), 'basic');
        if (e !== ev.owner) { this.sql.exec('INSERT OR IGNORE INTO members(event_id, email, added_by, added) VALUES(?,?,?,?)', id, e, email, Date.now()); this.log(id, email, `שיתף/ה את האירוע עם ${e}`); }
        return json({ ok: true });
      }
      if (m === 'DELETE') {
        const e = String(url.searchParams.get('email') || '').toLowerCase();
        this.sql.exec('DELETE FROM members WHERE event_id=? AND email=?', id, e);
        this.log(id, email, e === email ? 'יצא/ה מהאירוע' : `הסיר/ה את השיתוף עם ${e}`);
        return json({ ok: true });
      }
    }
    if (sub === 'log' && m === 'GET') {
      const after = +url.searchParams.get('after') || 0;
      return json(this.q('SELECT id, t, by, msg FROM log WHERE event_id=? AND id>? ORDER BY id DESC LIMIT 200', id, after));
    }
    if (sub === 'managers') {
      if (m === 'GET') return json(this.q('SELECT token, name, phone, email, created, last_seen AS lastSeen FROM managers WHERE event_id=? ORDER BY created', id));
      if (m === 'POST') {
        const b = await req.json().catch(() => ({})), name = String(b.name || '').trim().slice(0, 60), phone = String(b.phone || '').replace(/[^\d+]/g, '').slice(0, 20), em = String(b.email || '').trim().toLowerCase();
        if (!name || (!phone && !validEmail(em) && !b.link)) return json({ error: 'bad', msg: 'צריך שם ומספר טלפון או מייל' }, 400);
        const token = rid(28);
        this.sql.exec('INSERT INTO managers(token, event_id, name, phone, email, created) VALUES(?,?,?,?,?,?)', token, id, name, phone, validEmail(em) ? em : '', Date.now());
        this.log(id, email, `אישר/ה את ${name} כמנהל/ת אירוע`);
        return json({ token });
      }
      if (m === 'DELETE') {
        const tk = url.searchParams.get('token') || '', r = this.one('SELECT name FROM managers WHERE token=? AND event_id=?', tk, id);
        this.sql.exec('DELETE FROM managers WHERE token=? AND event_id=?', tk, id);
        if (r) this.log(id, email, `ביטל/ה את הגישה של ${r.name}`);
        return json({ ok: true });
      }
    }
    if (sub === 'mgrmail' && m === 'POST') {
      const cfg = this.mailCfg(); if (!cfg) return json({ error: 'nomail', msg: 'שליחת מיילים עוד לא מחוברת' }, 503);
      const b = await req.json().catch(() => ({})), r = this.one('SELECT * FROM managers WHERE token=? AND event_id=?', String(b.token || ''), id);
      if (!r || !r.email) return json({ error: 'bad' }, 400);
      const link = `${url.origin}/m/${r.token}`;
      const resp = await fetch('https://api.brevo.com/v3/smtp/email', { method: 'POST', headers: { 'api-key': cfg.key, 'content-type': 'application/json' },
        body: JSON.stringify({ sender: { email: cfg.from, name: 'מסודרים בקליק' }, to: [{ email: r.email }], subject: `גישת מנהל אירוע: ${ev.name || ''}`,
          htmlContent: `<div dir="rtl" style="font-family:Arial;text-align:center;padding:24px"><h2 style="font-weight:400">שלום ${r.name}</h2><p>קיבלת גישה לניהול האירוע <b>${ev.name || ''}</b>.</p><p><a href="${link}" style="display:inline-block;padding:14px 24px;background:#1F6FA6;color:#fff;border-radius:12px;text-decoration:none">כניסה למערכת מנהל האירוע</a></p><p style="color:#4F6475;font-size:13px">הקישור אישי, לא להעביר אותו הלאה.</p></div>` }) });
      return resp.ok ? json({ ok: true }) : json({ error: 'send', msg: 'שליחת המייל נכשלה' }, 502);
    }
    if (sub === 'bg' || sub === 'cover') {
      if (m === 'PUT') {
        const buf = await req.arrayBuffer(), mime = (req.headers.get('content-type') || '').split(';')[0];
        if (!buf.byteLength || buf.byteLength > 1.9e6 || !/^image\/(jpeg|png|webp)$/.test(mime)) return json({ error: 'file', msg: 'תמונה עד 1.9MB' }, 413);
        this.sql.exec('INSERT OR REPLACE INTO assets(event_id, kind, mime, data, updated) VALUES(?,?,?,?,?)', id, sub, mime, buf, Date.now());
        return json({ ok: true });
      }
      if (m === 'GET') { const r = this.one('SELECT mime, data FROM assets WHERE event_id=? AND kind=?', id, sub); return r ? new Response(r.data, { headers: { 'content-type': r.mime, 'cache-control': 'no-store' } }) : json({ error: 'none' }, 404); }
      if (m === 'DELETE') { this.sql.exec('DELETE FROM assets WHERE event_id=? AND kind=?', id, sub); return json({ ok: true }); }
    }
    if (sub === 'invite') {
      if (m === 'PUT') {
        const buf = await req.arrayBuffer();
        if (!buf.byteLength || buf.byteLength > 1.9e6) return json({ error: 'size' }, 413);
        const mime = (req.headers.get('content-type') || '').split(';')[0];
        if (!/^(image\/(jpeg|png|webp|gif)|application\/pdf)$/.test(mime)) return json({ error: 'type' }, 415);
        const old = this.one('SELECT token FROM invites WHERE event_id=?', id), token = old ? old.token : rid(16);
        this.sql.exec('INSERT OR REPLACE INTO invites(event_id, token, name, mime, data, updated) VALUES(?,?,?,?,?,?)',
          id, token, decodeURIComponent(req.headers.get('x-file-name') || 'הזמנה').slice(0, 120), mime, buf, Date.now());
        this.log(id, email, 'העלה/תה קובץ הזמנה');
        return json({ token, mime });
      }
      if (m === 'GET') {
        const r = this.one('SELECT mime, data, name FROM invites WHERE event_id=?', id);
        return r ? new Response(r.data, { headers: { 'content-type': r.mime, 'cache-control': 'no-store' } }) : json({ error: 'none' }, 404);
      }
      if (m === 'DELETE') { this.sql.exec('DELETE FROM invites WHERE event_id=?', id); return json({ ok: true }); }
    }
    return json({ error: 'not found' }, 404);
  }

  // הרשמה, כניסה ויציאה. הכניסה נשמרת במכשיר שנה (אלא אם בוחרים לא לזכור)
  async auth(action, req) {
    const body = await req.json().catch(() => ({}));
    const email = String(body.email || '').trim().toLowerCase(), pw = String(body.password || ''), now = Date.now();
    // חשבון של המכשיר: עובד מיד, בלי מייל. אפשר לחבר מייל אחר כך והאירועים עוברים אליו
    if (action === 'device') {
      const e = 'device:' + rid(18);
      return this.newSession(e, true, req);
    }
    if (action === 'devkey') {
      const k = String(body.key || '');
      if (k.length < 20 || (await sha(k)) !== (this.env.DEV_KEY_HASH || DEV_KEY_HASH)) { await new Promise(r => setTimeout(r, 800)); return json({ error: 'bad', msg: 'הקישור לא תקין' }, 401); }
      this.migrate(await this.sessionEmail(req), DEV_ACCOUNT);
      return this.newSession(DEV_ACCOUNT, true, req);
    }
    // כניסת לקוח: טלפון מאושר ← קוד חד-פעמי (ב-SMS אם הוגדר, אחרת המפתח שולח אותו) ← כניסה
    if (action === 'phone' || action === 'phonecode') {
      const phone = normPhone(body.phone), c = phone && this.one('SELECT * FROM clients WHERE phone=?', phone);
      if (!phone) return json({ error: 'phone', msg: 'מספר הטלפון לא תקין' }, 400);
      if (!c || c.disabled) { await new Promise(r => setTimeout(r, 500)); return json({ error: 'notApproved', msg: 'המספר הזה עוד לא אושר לשימוש באפליקציה. כדי לקבל גישה פונים לבעל האפליקציה.' }, 403); }
      if (action === 'phone') {
        // סיסמה חד-פעמית שהמפתח כבר יצר נשארת בתוקף, לא מחליפים אותה
        if (c.otp_kind === 'dev' && c.otp_exp > now) { this.sql.exec('UPDATE clients SET otp_req=? WHERE phone=?', now, phone); return json({ ok: true, via: 'dev', have: true }); }
        if (c.otp_req && now - c.otp_req < 45e3 && c.otp_exp > now) return json({ ok: true, via: c.otp_via || 'dev', wait: true });
        const code = genCode(), set = this.kvGet('login') || {}, cfg = this.mailCfg();
        let via = 'dev', err = '';
        if (set.sms && cfg) {
          const r = await this.sendSms(cfg.key, set.sender || 'Mesudarim', phone, `קוד הכניסה שלך למסודרים בקליק: ${code}`);
          if (r.ok) via = 'sms'; else err = r.detail || 'השליחה נכשלה';
        }
        this.sql.exec('UPDATE clients SET otp_hash=?, otp_plain=?, otp_exp=?, otp_tries=0, otp_req=?, otp_kind=?, otp_via=?, otp_err=? WHERE phone=?',
          await sha(phone + ':' + code), via === 'sms' ? null : code, now + (via === 'sms' ? 10 : 60) * 6e4, now, 'req', via, err, phone);
        if (via !== 'sms') this.notify([DEV_ACCOUNT], { title: 'בקשת קוד כניסה', body: `${c.name || phone}: ${code}`, url: '/#devpanel', tag: 'otp-' + phone }).catch(() => {});
        if (via !== 'sms' && set.notify !== false && cfg) {
          const to = set.notifyTo || cfg.from;
          this.mailRaw(cfg, to, `בקשת כניסה: ${c.name || phone}`, `<div dir="rtl" style="font-family:Arial;font-size:16px;color:#14283A"><p><b>${esc(c.name || '')}</b> (${phone}) ביקש/ה להיכנס למסודרים בקליק.</p><p>הקוד: <b style="font-size:26px;letter-spacing:4px">${code}</b> (בתוקף לשעה)</p><p><a href="https://wa.me/972${phone.slice(1)}?text=${encodeURIComponent('קוד הכניסה שלך למסודרים בקליק: ' + code)}">שליחת הקוד בוואטסאפ</a></p></div>`).catch(() => {});
        }
        return json({ ok: true, via });
      }
      const code = String(body.code || '').replace(/\D/g, '');
      if (!c.otp_hash || c.otp_exp < now) return json({ error: 'expired', msg: 'אין קוד בתוקף. מבקשים קוד חדש.' }, 401);
      if (c.otp_tries >= 5) return json({ error: 'tries', msg: 'יותר מדי ניסיונות. מבקשים קוד חדש.' }, 429);
      if (await sha(phone + ':' + code) !== c.otp_hash) { this.sql.exec('UPDATE clients SET otp_tries=otp_tries+1 WHERE phone=?', phone); return json({ error: 'bad', msg: 'הקוד שגוי' }, 401); }
      this.sql.exec('UPDATE clients SET otp_hash=NULL, otp_plain=NULL, otp_exp=NULL, otp_tries=0, otp_kind=NULL, last_login=?, logins=logins+1 WHERE phone=?', now, phone);
      this.migrate(await this.sessionEmail(req), 'ph:' + phone);
      return this.newSession('ph:' + phone, true, req);
    }
    if (action === 'logout') {
      const t = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
      if (t) this.sql.exec('DELETE FROM sessions WHERE token=?', await sha(t));
      return json({ ok: true });
    }
    if (!validEmail(email)) return json({ error: 'email', msg: 'כתובת המייל לא תקינה' }, 400);
    // שלב 1: שליחת קוד בן 6 ספרות למייל
    if (action === 'send') {
      const cfg = this.mailCfg();
      if (!cfg) return json({ error: 'nomail', msg: 'שליחת המיילים עוד לא הוגדרה בשרת' }, 503);
      const c = this.one('SELECT * FROM codes WHERE email=?', email);
      if (c && now - c.sent_at < 45e3) return json({ error: 'wait', msg: 'קוד כבר נשלח. אפשר לבקש שוב בעוד דקה.' }, 429);
      const hourStart = c && now - c.hour_start < 36e5 ? c.hour_start : now, cnt = c && hourStart === c.hour_start ? c.count_hour + 1 : 1;
      if (cnt > 8) return json({ error: 'many', msg: 'נשלחו יותר מדי קודים. נסו שוב בעוד שעה.' }, 429);
      const code = String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000));
      const r = await this.sendCode(cfg, email, code);
      if (!r.ok) return json({ error: 'send', msg: 'שליחת המייל נכשלה. נסו שוב בעוד רגע.' }, 502);
      this.sql.exec('INSERT OR REPLACE INTO codes(email, hash, expires, tries, sent_at, hour_start, count_hour) VALUES(?,?,?,?,?,?,?)', email, await sha(email + ':' + code), now + 10 * 6e4, 0, now, hourStart, cnt);
      return json({ ok: true });
    }
    // שלב 2: אימות הקוד ופתיחת כניסה שנשמרת במכשיר
    if (action === 'verify') {
      const c = this.one('SELECT * FROM codes WHERE email=?', email), code = String(body.code || '').replace(/\D/g, '');
      if (!c || c.expires < now) return json({ error: 'expired', msg: 'הקוד פג. שולחים קוד חדש.' }, 401);
      if (c.tries >= 5) return json({ error: 'tries', msg: 'יותר מדי ניסיונות. שולחים קוד חדש.' }, 429);
      if (await sha(email + ':' + code) !== c.hash) { this.sql.exec('UPDATE codes SET tries=tries+1 WHERE email=?', email); return json({ error: 'bad', msg: 'הקוד שגוי' }, 401); }
      this.sql.exec('DELETE FROM codes WHERE email=?', email);
      if (!this.one('SELECT email FROM users WHERE email=?', email)) this.sql.exec('INSERT INTO users(email, pass, name, created) VALUES(?,?,?,?)', email, '', '', now);
      this.migrate(await this.sessionEmail(req), email);
      return this.newSession(email, body.remember, req);
    }
    return json({ error: 'not found' }, 404);
  }

  // אישור הגעה של אורח: מעדכן את האירוע ונרשם ביומן, והאפליקציה אצל המארחים מתעדכנת לבד
  async rsvp(pub, rt, req) {
    const page = (t, st = 404) => new Response(`<!DOCTYPE html><html lang="he" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font:18px Arial;text-align:center;padding:60px 20px;color:#14283A">${t}</body></html>`, { status: st, headers: { 'content-type': 'text/html; charset=utf-8' } });
    pub = String(pub || '').replace(/[^\w-]/g, ''); rt = String(rt || '').replace(/[^\w-]/g, '');
    let ev = pub && this.one('SELECT * FROM events WHERE pub=?', pub);
    // גיבוי: אם עמודת הקישור לא עודכנה, מחפשים בתוך נתוני האירוע
    if (!ev && pub.length >= 10) { ev = this.one('SELECT * FROM events WHERE data LIKE ?', '%"pub":"' + pub + '"%'); if (ev) this.sql.exec('UPDATE events SET pub=? WHERE id=?', pub, ev.id); }
    if (!ev) return page('הקישור הזה לא פעיל יותר. אפשר לפנות למארחים.');
    if (rt === 'cover') { const r = this.one("SELECT mime, data FROM assets WHERE event_id=? AND kind='cover'", ev.id); return r ? new Response(r.data, { headers: { 'content-type': r.mime, 'cache-control': 'public, max-age=300' } }) : new Response('', { status: 404 }); }
    const st = JSON.parse(ev.data); st.guests ||= [];
    let g = rt ? st.guests.find(x => x.rt && x.rt === rt) : null;
    const hasCover = !!this.one("SELECT 1 AS x FROM assets WHERE event_id=? AND kind='cover'", ev.id);
    if (req.method === 'POST') {
      const b = await req.json().catch(() => ({})), s = ['yes', 'no', 'maybe'].includes(b.s) ? b.s : null, now = Date.now();
      if (!s) return json({ error: 'bad' }, 400);
      const ph = String(b.phone || '').replace(/\D/g, '').replace(/^972/, '0'), nm = String(b.name || '').replace(/\s+/g, ' ').trim().slice(0, 80);
      if (!g) {
        // קישור כללי של האירוע: מזהים לפי טלפון או שם, ואם אין, מוסיפים מוזמן חדש
        if (!nm) return json({ error: 'name', msg: 'צריך למלא שם' }, 400);
        // מזהים מוזמן שכבר ברשימה כדי שלא ייווצר כפול: קודם לפי טלפון, אחר כך לפי שם (רק אם אין ספק)
        const p9 = v => String(v || '').replace(/\D/g, '').slice(-9), nn = v => String(v || '').replace(/\([^)]*\)/g, ' ').replace(/[״"׳'`.,\-–]/g, ' ').replace(/\s+/g, ' ').trim();
        const n0 = nn(nm), f0 = n0.split(' ')[0];
        g = ph.length >= 9 ? st.guests.find(x => p9(x.phone) === p9(ph)) : null;
        if (!g) {
          const free = st.guests.filter(x => !(ph.length >= 9 && p9(x.phone).length >= 9 && p9(x.phone) !== p9(ph)));
          let c = free.filter(x => nn(x.name) === n0);
          if (!c.length) c = free.filter(x => { const xn = nn(x.name); return xn && (n0.startsWith(xn + ' ') || xn.startsWith(n0 + ' ') || (!xn.includes(' ') && xn === f0)); });
          if (c.length === 1) g = c[0];
        }
        if (g && ph.length >= 9 && p9(g.phone).length < 9) g.phone = ph;
        if (!g) { g = { id: rid(10), name: nm, phone: ph, count: 1, side: 'both', group: 'נרשמו דרך הקישור', close: 3, table: null, rt: rid(10), added: now }; st.guests.push(g); }
      }
      const lim = (+g.count || 1) + 10, n = s === 'yes' ? Math.min(Math.max(1, parseInt(b.n) || 1), Math.max(lim, 30)) : 0;
      const ml = {}; for (const k of ['veg', 'vegan', 'gf', 'glatt', 'kids']) { const v = Math.max(0, Math.min(n, parseInt((b.meals || {})[k]) || 0)); if (v) ml[k] = v; }
      g.rsvp = { s, n, note: String(b.note || '').slice(0, 300), t: now, via: 'link', ...(Object.keys(ml).length ? { meals: ml } : {}) };
      const c = counts(st);
      this.sql.exec('UPDATE events SET data=?, version=version+1, updated=?, updated_by=?, people=? WHERE id=?', JSON.stringify(st), now, 'guest', c.people, ev.id);
      this.log(ev.id, g.name, s === 'yes' ? `אישר/ה הגעה (${n})` : s === 'no' ? 'עדכן/ה שלא יוכל/תוכל להגיע' : 'עוד לא בטוח/ה אם יגיע/תגיע', now);
      const to = [ev.owner, ...this.q('SELECT email FROM members WHERE event_id=?', ev.id).map(x => x.email)];
      this.notify(to, { title: s === 'yes' ? `✓ ${g.name} מגיע/ה (${n})` : s === 'no' ? `${g.name} לא יגיע/תגיע` : `${g.name}: אולי`, body: ev.name || 'אישור הגעה חדש', url: '/', tag: 'rsvp-' + ev.id }).catch(() => {});
      return json({ ok: true, rt: g.rt });
    }
    const inv = this.one('SELECT token FROM invites WHERE event_id=?', ev.id);
    try { return new Response(rsvpPage(st, g, inv && inv.token, { pub, hasCover }), { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } }); }
    catch (e) { return page('משהו השתבש בדף. נסו לרענן בעוד רגע.', 500); }
  }

  // מנהל אירוע: /api/m/<token>/<action>, או למפתח: /api/m/dev~<eventId>/<action>
  async manager(tok, action, extra, req, url) {
    tok = String(tok || '');
    let ev, who;
    if (tok.startsWith('dev~')) {
      const se = req.headers.get('x-access-email') || await this.sessionEmail(req);
      if (!se || !(await isOwner(se, this.env))) return json({ error: 'auth', msg: 'רק המפתח' }, 401);
      ev = this.one('SELECT * FROM events WHERE id=?', tok.slice(4)); who = 'המפתח';
    } else {
      const r = tok.length >= 20 && this.one('SELECT * FROM managers WHERE token=?', tok);
      if (!r) return json({ error: 'auth', msg: 'הקישור הזה לא פעיל. בקשו מבעלי האירוע קישור חדש.' }, 401);
      ev = this.one('SELECT * FROM events WHERE id=?', r.event_id); who = r.name;
      this.sql.exec('UPDATE managers SET last_seen=? WHERE token=?', Date.now(), tok);
    }
    if (!ev) return json({ error: 'gone', msg: 'האירוע לא נמצא' }, 404);
    const hasBg = () => !!this.one("SELECT 1 AS x FROM assets WHERE event_id=? AND kind='bg'", ev.id);
    if (action === 'state') {
      const v = url.searchParams.get('v');
      if (v && +v === ev.version) return json({ same: true, version: ev.version });
      return json({ ...managerState(JSON.parse(ev.data), ev.version, hasBg()), who });
    }
    if (action === 'bg') { const r = this.one("SELECT mime, data FROM assets WHERE event_id=? AND kind='bg'", ev.id); return r ? new Response(r.data, { headers: { 'content-type': r.mime } }) : json({ error: 'none' }, 404); }
    if (action === 'op' && req.method === 'POST') {
      const b = await req.json().catch(() => ({})), st = JSON.parse(ev.data), lines = applyOps(st, b.ops, who), now = Date.now();
      if (lines.length) {
        const c = counts(st);
        this.sql.exec('UPDATE events SET data=?, version=version+1, updated=?, updated_by=?, people=?, tables=? WHERE id=?', JSON.stringify(st), now, 'מנהל: ' + who, c.people, c.tables, ev.id);
        lines.slice(0, 25).forEach((l, i) => this.log(ev.id, 'מנהל/ת האירוע ' + who, l, now + i));
      }
      const e2 = this.one('SELECT version FROM events WHERE id=?', ev.id);
      return json({ ...managerState(st, e2.version, hasBg()), who });
    }
    return json({ error: 'not found' }, 404);
  }

  overview() {
    const events = this.q('SELECT id, name, owner, version, created, updated, updated_by AS updatedBy, people, tables, length(data) AS bytes FROM events ORDER BY updated DESC LIMIT 500');
    const byEv = {};
    for (const x of this.q('SELECT event_id, email FROM members')) (byEv[x.event_id] ||= []).push(x.email);
    return json({
      events: events.map(e => ({ ...e, members: byEv[e.id] || [] })),
      log: this.q('SELECT l.id, l.event_id, l.t, l.by, l.msg, e.name FROM log l LEFT JOIN events e ON e.id=l.event_id ORDER BY l.id DESC LIMIT 80'),
      accounts: this.q('SELECT email, name, created, last_login AS lastLogin FROM users ORDER BY created DESC LIMIT 500'),
      users: this.one('SELECT COUNT(DISTINCT x) AS n FROM (SELECT owner AS x FROM events UNION SELECT email FROM members UNION SELECT by FROM log)')?.n || 0,
    });
  }

  // דף ההזמנה הציבורי שנשלח לאורחים בוואטסאפ: /i/<token>
  invitePage(token, part, url) {
    const r = token && this.one('SELECT i.mime, i.data, i.name, e.data AS st FROM invites i JOIN events e ON e.id=i.event_id WHERE i.token=?', token);
    if (!r) return new Response('ההזמנה לא נמצאה', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
    if (part === 'file') return new Response(r.data, { headers: { 'content-type': r.mime, 'cache-control': 'public, max-age=300' } });
    let ev = {}; try { ev = JSON.parse(r.st).event || {}; } catch {}
    const date = ev.date ? ev.date.split('-').reverse().join('.') : '', file = `${url.origin}/i/${token}/file`, img = r.mime.startsWith('image/');
    const html = `<!DOCTYPE html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(ev.name || 'הזמנה')}</title><meta property="og:title" content="${esc(ev.name || 'הזמנה')}"><meta property="og:description" content="${esc(date ? 'בתאריך ' + date : 'נשמח לראותכם')}">
${img ? `<meta property="og:image" content="${file}"><meta name="twitter:card" content="summary_large_image">` : ''}
<style>body{margin:0;background:#EAF3F9;font:17px/1.5 Arial,sans-serif;color:#14283A;text-align:center}main{max-width:760px;margin:auto;padding:20px}
h1{font-weight:400;font-size:30px;margin:10px 0 2px}p{color:#4F6475;margin:0 0 16px}img{max-width:100%;border-radius:14px;box-shadow:0 20px 50px #3c0f1f33}
a{display:inline-block;margin-top:14px;padding:12px 20px;border-radius:12px;background:#1F6FA6;color:#fff;text-decoration:none}</style></head>
<body><main><h1>${esc(ev.name || '')}</h1>${date ? `<p>${esc(date)}</p>` : ''}${img ? `<img src="${file}" alt="ההזמנה">` : `<a href="${file}">פתיחת ההזמנה</a>`}</main></body></html>`;
    return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } });
  }
}
