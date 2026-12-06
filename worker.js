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
    if (p === '/api/health') return json({ ok: true, app: 'seating', login: env.ACCESS_AUD ? 'access' : 'password' });
    const store = () => env.STORE.get(env.STORE.idFromName('main'));
    if (p.startsWith('/i/')) return store().fetch(new Request(request.url, { method: 'GET' }));
    if (p.startsWith('/api/')) {
      // אף אחד לא יכול לזייף זהות: הכותרת נמחקת ונקבעת רק אחרי אימות של Cloudflare Access
      const h = new Headers(request.headers);
      h.delete('x-access-email');
      const accessEmail = await userEmail(request, env);
      if (accessEmail) h.set('x-access-email', accessEmail);
      return store().fetch(new Request(request, { headers: h }));
    }
    return env.ASSETS.fetch(request);
  },
};
