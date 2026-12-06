import { json, access, validEmail } from '../../../../lib/core.js';
// שיתוף עם מייל נוסף — כל מי שמנהל את האירוע יכול להוסיף
export async function onRequestPost(ctx) {
  const a = await access(ctx, ctx.params.id); if (a.err) return a.err;
  const { email } = await ctx.request.json().catch(() => ({}));
  if (!validEmail(email)) return json({ error: 'bad email' }, 400);
  const e = email.trim().toLowerCase(), DB = ctx.env.DB, now = Date.now();
  if (e === a.ev.owner) return json({ ok: true });
  await DB.batch([
    DB.prepare('INSERT OR IGNORE INTO members(event_id, email, added_by, added) VALUES(?,?,?,?)').bind(a.ev.id, e, ctx.data.email, now),
    DB.prepare('INSERT INTO log(event_id, t, by, msg) VALUES(?,?,?,?)').bind(a.ev.id, now, ctx.data.email, `שיתף/ה את האירוע עם ${e}`),
  ]);
  return json({ ok: true });
}
// הסרת שיתוף — הבעלים מסיר כל אחד, שותף יכול להסיר רק את עצמו
export async function onRequestDelete(ctx) {
  const a = await access(ctx, ctx.params.id); if (a.err) return a.err;
  const e = String(new URL(ctx.request.url).searchParams.get('email') || '').toLowerCase();
  if (a.role === 'member' && e !== ctx.data.email) return json({ error: 'only owner' }, 403);
  const DB = ctx.env.DB, now = Date.now();
  await DB.batch([
    DB.prepare('DELETE FROM members WHERE event_id=? AND email=?').bind(a.ev.id, e),
    DB.prepare('INSERT INTO log(event_id, t, by, msg) VALUES(?,?,?,?)').bind(a.ev.id, now, ctx.data.email, e === ctx.data.email ? 'יצא/ה מהאירוע' : `הסיר/ה את השיתוף עם ${e}`),
  ]);
  return json({ ok: true });
}
