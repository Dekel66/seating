// השרת של "סידורי הושבה" ב-Cloudflare Workers.
// כל שינוי שנדחף ל-GitHub נפרס אוטומטית; האפליקציה הפתוחה אצל המשתמשים מזהה גרסה חדשה ומתרעננת לבד.
import { userEmail, isDev, json } from './lib/core.js';
import { Store } from './lib/store.js';
export { Store };

export default {
  async fetch(request, env) {
    const url = new URL(request.url), p = url.pathname;
    if (p === '/version.json') {
      const m = env.CF_VERSION_METADATA || {};
      return json({ v: m.id || 'dev', t: m.timestamp || '' });
    }
    if (p === '/api/health') return json({ ok: true, accounts: !!env.ACCESS_AUD });
    const store = () => env.STORE.get(env.STORE.idFromName('main'));
    if (p.startsWith('/i/')) return store().fetch(new Request(request.url, { method: 'GET' }));
    if (p.startsWith('/api/')) {
      const email = await userEmail(request, env);
      if (!email) return json({ error: 'auth', setup: !env.ACCESS_AUD }, 401);
      const h = new Headers(request.headers);
      h.set('x-email', email); h.set('x-dev', isDev(email, env) ? '1' : '');
      return store().fetch(new Request(request, { headers: h }));
    }
    return env.ASSETS.fetch(request);
  },
};
