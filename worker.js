// השרת של "מסודרים בקליק" ב-Cloudflare Workers.
// כל שינוי שנדחף ל-GitHub נפרס אוטומטית; האפליקציה הפתוחה אצל המשתמשים מזהה גרסה חדשה ומתרעננת לבד.
import { userEmail, json } from './lib/core.js';
import { Store } from './lib/store.js';
export { Store };

export default {
  // כל רבע שעה: תזכורות לפי לוח הזמנים של האירועים
  async scheduled(event, env, ctx) {
    ctx.waitUntil(env.STORE.get(env.STORE.idFromName('main')).fetch(new Request('https://internal/__cron')));
  },
  async fetch(request, env) {
    const url = new URL(request.url), p = url.pathname;
    if (p === '/version.json') {
      const m = env.CF_VERSION_METADATA || {};
      return json({ v: m.id || 'dev', t: m.timestamp || '' });
    }
    // שיתוף לאפליקציה (מוואטסאפ או מאנשי הקשר): הקבצים והטקסט עוברים לאפליקציה דרך האחסון של הדפדפן
    // 🔒 PROTECTED:contacts-3:START — קבלת שיתוף אנשי קשר מהטלפון. אסור לשנות בלי אישור מפורש של דקל
    if (p === '/share') {
      let txt = '', files = [];
      if (request.method === 'POST') {
        try {
          const fd = await request.formData();
          txt = [fd.get('title'), fd.get('text'), fd.get('url')].filter(Boolean).join('\n');
          for (const f of fd.getAll('files')) if (f && typeof f.text === 'function') files.push((await f.text()).replace(/^PHOTO[^\n]*\n(?:[ \t][^\n]*\n)*/gim, '').slice(0, 2_000_000));
        } catch (e) {}
      } else txt = [url.searchParams.get('title'), url.searchParams.get('text'), url.searchParams.get('url')].filter(Boolean).join('\n');
      const data = JSON.stringify({ t: Date.now(), text: txt, files }).replace(/</g, '\\u003c');
      return new Response(`<!DOCTYPE html><meta charset="utf-8"><script>try{localStorage.setItem('seating.share',${JSON.stringify(data).replace(/</g, '\\u003c')})}catch(e){}location.replace('/?share=1')</script>`, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
    }
    // 🔒 PROTECTED:contacts-3:END
    const store = () => env.STORE.get(env.STORE.idFromName('main'));
    if (p === '/diag') return store().fetch(new Request('https://internal/__diag', { method: request.method === 'POST' ? 'POST' : 'GET', body: request.method === 'POST' ? (await request.text()).slice(0, 2000) : undefined }));
    // נעילת הצוות של Cloudflare Access בכניסה הראשונה (בקשה פנימית בלבד, לא נגישה מבחוץ)
    const pin = async (team, aud, email) => (await (await store().fetch(new Request('https://internal/__pin', { method: 'POST', body: JSON.stringify({ team, aud, email }) }))).json()).ok;
    if (p === '/api/health') {
      const email = await userEmail(request, env, pin);
      return json({ ok: true, app: 'seating', login: email ? 'access' : 'phone' });
    }
    // יומן סבבי הטלפונים למפתח (כתובת סודית)
    if (p.startsWith('/cal/')) return store().fetch(new Request('https://internal/__cal/' + encodeURIComponent(p.slice(5))));
    // וואטסאפ אוטומטי: מטא שולחת לכאן אימות, עדכוני מסירה ותשובות של מוזמנים
    if (p === '/wa/webhook') return store().fetch(new Request('https://internal/__wa' + url.search, { method: request.method, headers: { 'x-hub-signature-256': request.headers.get('x-hub-signature-256') || '' }, body: request.method === 'POST' ? await request.text() : undefined }));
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
