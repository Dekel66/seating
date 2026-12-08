// השרת של "סידורי הושבה" ב-Cloudflare Workers.
// כל שינוי שנדחף ל-GitHub נפרס אוטומטית; האפליקציה הפתוחה אצל המשתמשים מזהה גרסה חדשה ומתרעננת לבד.
import { userEmail, json } from './lib/core.js';
import { Store } from './lib/store.js';
export { Store };

export default {
  async fetch(request, env) {
    const url = new URL(request.url), p = url.pathname;
    if (p === '/version.json') {
      const m = env.CF_VERSION_METADATA || {};
      return json({ v: m.id || 'dev', t: m.timestamp || '' });
    }
    const store = () => env.STORE.get(env.STORE.idFromName('main'));
    // נעילת הצוות של Cloudflare Access בכניסה הראשונה (בקשה פנימית בלבד, לא נגישה מבחוץ)
    const pin = async (team, aud, email) => (await (await store().fetch(new Request('https://internal/__pin', { method: 'POST', body: JSON.stringify({ team, aud, email }) }))).json()).ok;
    if (p === '/api/health') {
      const email = await userEmail(request, env, pin);
      return json({ ok: true, app: 'seating', login: email ? 'access' : (await (await store().fetch(new Request('https://internal/__mailok'))).json()).ok ? 'code' : 'none' });
    }
    if (p.startsWith('/i/')) return store().fetch(new Request(request.url, { method: 'GET' }));
    // אפליקציית מנהל האירוע: דף נפרד לגמרי מהאפליקציה של הלקוח
    if (p === '/m' || p.startsWith('/m/')) return env.ASSETS.fetch(new Request(new URL('/manager', url), request));
    if (p.startsWith('/r/')) return store().fetch(new Request(request.url, { method: request.method, headers: { 'content-type': 'application/json' }, body: request.method === 'POST' ? await request.text() : undefined }));
    if (p.startsWith('/api/')) {
      // אף אחד לא יכול לזייף זהות: הכותרת נמחקת ונקבעת רק אחרי אימות של Cloudflare Access
      const h = new Headers(request.headers);
      h.delete('x-access-email');
      const accessEmail = await userEmail(request, env, pin);
      if (accessEmail) h.set('x-access-email', accessEmail);
      return store().fetch(new Request(request, { headers: h }));
    }
    return env.ASSETS.fetch(request);
  },
};
