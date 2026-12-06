// זיהוי המשתמש: כניסה עם קוד חד-פעמי למייל דרך Cloudflare Access.
// לא צריך להגדיר משתנים: בכניסה הראשונה השרת "נועל" את הצוות והאפליקציה של Access שלך,
// ומאז הוא מקבל רק כניסות חתומות מהם (אפשר גם לקבוע ידנית ACCESS_AUD ו-ACCESS_TEAM_DOMAIN).
export const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

const b64u = s => { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return s; };
const bytes = s => Uint8Array.from(atob(b64u(s)), c => c.charCodeAt(0));
const certs = {};

// pin(team, aud, email) מחזיר true אם הצוות והאפליקציה הם אלה שננעלו (או נועל אותם בפעם הראשונה)
export async function userEmail(request, env, pin) {
  if (env.DEV_EMAIL && new URL(request.url).hostname === 'localhost') return env.DEV_EMAIL.toLowerCase();
  let token = request.headers.get('cf-access-jwt-assertion');
  if (!token) { const m = (request.headers.get('cookie') || '').match(/CF_Authorization=([^;]+)/); token = m && m[1]; }
  if (!token) return null;
  try {
    const [h, p, s] = token.split('.');
    const header = JSON.parse(new TextDecoder().decode(bytes(h)));
    const payload = JSON.parse(new TextDecoder().decode(bytes(p)));
    if (!payload.email || payload.exp * 1000 < Date.now()) return null;
    const team = String(payload.iss || '').replace(/^https:\/\//, '').replace(/\/$/, '');
    if (!/^[a-z0-9-]+\.cloudflareaccess\.com$/.test(team)) return null;
    const aud = [].concat(payload.aud || [])[0] || '';
    if (env.ACCESS_TEAM_DOMAIN && env.ACCESS_TEAM_DOMAIN.replace(/^https?:\/\//, '').replace(/\/$/, '') !== team) return null;
    if (env.ACCESS_AUD && ![].concat(payload.aud || []).includes(env.ACCESS_AUD)) return null;
    let c = certs[team];
    if (!c || Date.now() - c.at > 3600e3) c = certs[team] = { at: Date.now(), keys: (await (await fetch(`https://${team}/cdn-cgi/access/certs`)).json()).keys };
    const jwk = c.keys.find(k => k.kid === header.kid);
    if (!jwk) { delete certs[team]; return null; }
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, bytes(s), new TextEncoder().encode(h + '.' + p));
    if (!ok) return null;
    const email = String(payload.email).toLowerCase();
    if (!env.ACCESS_AUD && !(pin && await pin(team, aud, email))) return null;
    return email;
  } catch { return null; }
}
