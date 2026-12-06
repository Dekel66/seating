// משותף לכל ה-API: זיהוי משתמש (Cloudflare Access), מסד נתונים D1, הרשאות
export const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

const b64u = s => { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return s; };
const bytes = s => Uint8Array.from(atob(b64u(s)), c => c.charCodeAt(0));
let certs = null, certsAt = 0;

// מחזיר את המייל של המשתמש המחובר, אחרי אימות החתימה של Cloudflare Access
export async function userEmail(request, env) {
  if (env.DEV_EMAIL && new URL(request.url).hostname === 'localhost') return env.DEV_EMAIL.toLowerCase();
  if (!env.ACCESS_AUD || !env.ACCESS_TEAM_DOMAIN) return null;
  let token = request.headers.get('cf-access-jwt-assertion');
  if (!token) { const m = (request.headers.get('cookie') || '').match(/CF_Authorization=([^;]+)/); token = m && m[1]; }
  if (!token) return null;
  try {
    const [h, p, s] = token.split('.');
    const header = JSON.parse(new TextDecoder().decode(bytes(h)));
    const payload = JSON.parse(new TextDecoder().decode(bytes(p)));
    const aud = [].concat(payload.aud || []);
    if (!aud.includes(env.ACCESS_AUD) || payload.exp * 1000 < Date.now()) return null;
    const team = env.ACCESS_TEAM_DOMAIN.replace(/^https?:\/\//, '').replace(/\/$/, '');
    if (!certs || Date.now() - certsAt > 3600e3) {
      certs = (await (await fetch(`https://${team}/cdn-cgi/access/certs`)).json()).keys; certsAt = Date.now();
    }
    const jwk = certs.find(k => k.kid === header.kid);
    if (!jwk) { certs = null; return null; }
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, bytes(s), new TextEncoder().encode(h + '.' + p));
    return ok && payload.email ? String(payload.email).toLowerCase() : null;
  } catch { return null; }
}

export const isDev = (email, env) =>
  !!env.OWNER_EMAIL && env.OWNER_EMAIL.toLowerCase().split(',').map(s => s.trim()).includes(email);

let ready = false;
export async function ensureSchema(db) {
  if (ready) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS events(id TEXT PRIMARY KEY, owner TEXT NOT NULL, name TEXT, data TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, created INTEGER, updated INTEGER, updated_by TEXT, people INTEGER DEFAULT 0, tables INTEGER DEFAULT 0)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS members(event_id TEXT NOT NULL, email TEXT NOT NULL, added_by TEXT, added INTEGER, PRIMARY KEY(event_id, email))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS log(id INTEGER PRIMARY KEY AUTOINCREMENT, event_id TEXT NOT NULL, t INTEGER, by TEXT, msg TEXT)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS log_ev ON log(event_id, id)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS mem_email ON members(email)`),
  ]);
  ready = true;
}

// טוען אירוע ובודק שלמשתמש מותר לגשת אליו
export async function access(ctx, id) {
  const { DB } = ctx.env, email = ctx.data.email;
  const ev = await DB.prepare('SELECT * FROM events WHERE id=?').bind(id).first();
  if (!ev) return { err: json({ error: 'not found' }, 404) };
  const members = (await DB.prepare('SELECT email, added_by, added FROM members WHERE event_id=? ORDER BY added').bind(id).all()).results;
  const role = ev.owner === email ? 'owner' : members.some(m => m.email === email) ? 'member' : ctx.data.dev ? 'dev' : null;
  if (!role) return { err: json({ error: 'forbidden' }, 403) };
  return { ev, members, role };
}

export const metaOf = (ev, members, role) => ({
  id: ev.id, name: ev.name, owner: ev.owner, members: members.map(m => m.email), role,
  version: ev.version, updated: ev.updated, updatedBy: ev.updated_by, people: ev.people, tables: ev.tables,
});

export function counts(state) {
  const g = Array.isArray(state.guests) ? state.guests : [];
  return { people: g.reduce((s, x) => s + (+x.count || 1), 0), tables: Array.isArray(state.tables) ? state.tables.length : 0 };
}

export const validEmail = e => typeof e === 'string' && /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(e.trim());
export const newId = () => [...crypto.getRandomValues(new Uint8Array(12))].map(b => b.toString(36).padStart(2, '0')).join('').slice(0, 20);
