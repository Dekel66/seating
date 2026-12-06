// מסד הנתונים של האפליקציה: Durable Object עם SQLite. נוצר אוטומטית בפריסה, בלי הגדרות בלוח של Cloudflare.
const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const validEmail = e => typeof e === 'string' && /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(e.trim());
const rid = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => (b % 36).toString(36)).join('');
const counts = st => ({ people: (st.guests || []).reduce((s, x) => s + (+x.count || 1), 0), tables: (st.tables || []).length });

export class Store {
  constructor(ctx, env) {
    this.ctx = ctx; this.env = env; this.sql = ctx.storage.sql;
    [`CREATE TABLE IF NOT EXISTS events(id TEXT PRIMARY KEY, owner TEXT NOT NULL, name TEXT, data TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, created INTEGER, updated INTEGER, updated_by TEXT, people INTEGER DEFAULT 0, tables INTEGER DEFAULT 0)`,
     `CREATE TABLE IF NOT EXISTS members(event_id TEXT NOT NULL, email TEXT NOT NULL, added_by TEXT, added INTEGER, PRIMARY KEY(event_id, email))`,
     `CREATE TABLE IF NOT EXISTS log(id INTEGER PRIMARY KEY AUTOINCREMENT, event_id TEXT NOT NULL, t INTEGER, by TEXT, msg TEXT)`,
     `CREATE INDEX IF NOT EXISTS log_ev ON log(event_id, id)`,
     `CREATE INDEX IF NOT EXISTS mem_email ON members(email)`,
     `CREATE TABLE IF NOT EXISTS invites(event_id TEXT PRIMARY KEY, token TEXT UNIQUE, name TEXT, mime TEXT, data BLOB, updated INTEGER)`,
    ].forEach(s => this.sql.exec(s));
  }
  q(s, ...a) { return this.sql.exec(s, ...a).toArray(); }
  one(s, ...a) { return this.q(s, ...a)[0] || null; }
  log(id, by, msg, t = Date.now()) { this.sql.exec('INSERT INTO log(event_id, t, by, msg) VALUES(?,?,?,?)', id, t, by, String(msg).slice(0, 240)); }

  async fetch(req) {
    try { return await this.route(req); }
    catch (e) { return json({ error: 'server', detail: String(e && e.message || e) }, 500); }
  }

  async route(req) {
    const url = new URL(req.url), p = url.pathname.split('/').filter(Boolean).map(decodeURIComponent), m = req.method;
    if (p[0] === 'i') return this.invitePage(p[1], p[2], url);
    const email = req.headers.get('x-email'), dev = req.headers.get('x-dev') === '1';
    if (!email) return json({ error: 'auth' }, 401);
    const [, a, id, sub] = p;
    if (a === 'me') return json({ email, dev });
    if (a === 'admin' && id === 'overview') return dev ? this.overview() : json({ error: 'forbidden' }, 403);
    if (a !== 'events') return json({ error: 'not found' }, 404);

    if (!id) {
      if (m === 'GET') return json(this.q(`SELECT id, name, owner, version, updated, updated_by AS updatedBy, people, tables FROM events
        WHERE owner=?1 OR id IN (SELECT event_id FROM members WHERE email=?1) ORDER BY updated DESC`, email));
      if (m === 'POST') {
        const body = await req.json().catch(() => ({})), st = body.state;
        if (!st || !Array.isArray(st.guests)) return json({ error: 'bad state' }, 400);
        const raw = JSON.stringify(st); if (raw.length > 4e6) return json({ error: 'too large' }, 413);
        const nid = rid(20), now = Date.now(), c = counts(st);
        this.sql.exec('INSERT INTO events(id, owner, name, data, version, created, updated, updated_by, people, tables) VALUES(?,?,?,?,1,?,?,?,?,?)',
          nid, email, String(st.event?.name || 'אירוע חדש').slice(0, 120), raw, now, now, email, c.people, c.tables);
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
      return { id, name: e.name, owner: e.owner, members: mm.map(x => x.email), role, version: e.version, updated: e.updated, updatedBy: e.updated_by, people: e.people, tables: e.tables };
    };

    if (!sub) {
      if (m === 'GET') {
        const v = url.searchParams.get('v');
        if (v && +v === ev.version) return json({ same: true, version: ev.version });
        return json({ state: JSON.parse(ev.data), version: ev.version, meta: meta() });
      }
      if (m === 'PUT') {
        const body = await req.json().catch(() => null);
        if (!body || !body.state || !Array.isArray(body.state.guests)) return json({ error: 'bad state' }, 400);
        if (+body.base !== ev.version) return json({ state: JSON.parse(ev.data), version: ev.version, meta: meta() }, 409);
        const raw = JSON.stringify(body.state); if (raw.length > 4e6) return json({ error: 'too large' }, 413);
        const now = Date.now(), c = counts(body.state);
        this.sql.exec('UPDATE events SET data=?, version=version+1, updated=?, updated_by=?, name=?, people=?, tables=? WHERE id=?',
          raw, now, email, String(body.state.event?.name || ev.name || '').slice(0, 120), c.people, c.tables, id);
        (Array.isArray(body.changes) ? body.changes : []).filter(s => typeof s === 'string' && s.trim()).slice(-25).forEach((s, i) => this.log(id, email, s, now + i));
        if (Math.random() < 0.05) this.sql.exec('DELETE FROM log WHERE event_id=?1 AND id NOT IN (SELECT id FROM log WHERE event_id=?1 ORDER BY id DESC LIMIT 1000)', id);
        return json({ version: ev.version + 1 });
      }
      if (m === 'DELETE') {
        if (role === 'member') return json({ error: 'only owner' }, 403);
        ['events WHERE id', 'members WHERE event_id', 'log WHERE event_id', 'invites WHERE event_id'].forEach(t => this.sql.exec(`DELETE FROM ${t}=?`, id));
        return json({ ok: true });
      }
      return json({ error: 'method' }, 405);
    }

    if (sub === 'members') {
      if (m === 'POST') {
        const { email: e0 } = await req.json().catch(() => ({}));
        if (!validEmail(e0)) return json({ error: 'bad email' }, 400);
        const e = e0.trim().toLowerCase();
        if (e !== ev.owner) { this.sql.exec('INSERT OR IGNORE INTO members(event_id, email, added_by, added) VALUES(?,?,?,?)', id, e, email, Date.now()); this.log(id, email, `שיתף/ה את האירוע עם ${e}`); }
        return json({ ok: true });
      }
      if (m === 'DELETE') {
        const e = String(url.searchParams.get('email') || '').toLowerCase();
        if (role === 'member' && e !== email) return json({ error: 'only owner' }, 403);
        this.sql.exec('DELETE FROM members WHERE event_id=? AND email=?', id, e);
        this.log(id, email, e === email ? 'יצא/ה מהאירוע' : `הסיר/ה את השיתוף עם ${e}`);
        return json({ ok: true });
      }
    }
    if (sub === 'log' && m === 'GET') {
      const after = +url.searchParams.get('after') || 0;
      return json(this.q('SELECT id, t, by, msg FROM log WHERE event_id=? AND id>? ORDER BY id DESC LIMIT 200', id, after));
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

  overview() {
    const events = this.q('SELECT id, name, owner, version, created, updated, updated_by AS updatedBy, people, tables, length(data) AS bytes FROM events ORDER BY updated DESC LIMIT 500');
    const byEv = {};
    for (const x of this.q('SELECT event_id, email FROM members')) (byEv[x.event_id] ||= []).push(x.email);
    return json({
      events: events.map(e => ({ ...e, members: byEv[e.id] || [] })),
      log: this.q('SELECT l.id, l.event_id, l.t, l.by, l.msg, e.name FROM log l LEFT JOIN events e ON e.id=l.event_id ORDER BY l.id DESC LIMIT 80'),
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
<style>body{margin:0;background:#f4efed;font:17px/1.5 Arial,sans-serif;color:#22151a;text-align:center}main{max-width:760px;margin:auto;padding:20px}
h1{font-weight:400;font-size:30px;margin:10px 0 2px}p{color:#7a676d;margin:0 0 16px}img{max-width:100%;border-radius:14px;box-shadow:0 20px 50px #3c0f1f33}
a{display:inline-block;margin-top:14px;padding:12px 20px;border-radius:12px;background:#6e1d36;color:#fff;text-decoration:none}</style></head>
<body><main><h1>${esc(ev.name || '')}</h1>${date ? `<p>${esc(date)}</p>` : ''}${img ? `<img src="${file}" alt="ההזמנה">` : `<a href="${file}">פתיחת ההזמנה</a>`}</main></body></html>`;
    return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } });
  }
}
