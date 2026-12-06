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

// המייל של המפתח. אפשר לשנות או להוסיף מיילים בהגדרה OWNER_EMAIL ב-Cloudflare (מופרדים בפסיק)
export const isDev = (email, env) =>
  (env.OWNER_EMAIL || 'dekelmiz06@gmail.com').toLowerCase().split(',').map(s => s.trim()).includes(email);

