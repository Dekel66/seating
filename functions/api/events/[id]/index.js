import { json, access, metaOf, counts } from '../../../../lib/core.js';
// טעינה. ?v=N מחזיר {same:true} אם לא היה שינוי מאז גרסה N
export async function onRequestGet(ctx) {
  const a = await access(ctx, ctx.params.id); if (a.err) return a.err;
  const v = new URL(ctx.request.url).searchParams.get('v');
  if (v && +v === a.ev.version) return json({ same: true, version: a.ev.version });
  return json({ state: JSON.parse(a.ev.data), version: a.ev.version, meta: metaOf(a.ev, a.members, a.role) });
}
// שמירה. base = הגרסה שעליה הלקוח עבד; אם מישהו אחר שמר בינתיים מחזירים 409 עם המצב העדכני
export async function onRequestPut(ctx) {
  const a = await access(ctx, ctx.params.id); if (a.err) return a.err;
  const body = await ctx.request.json().catch(() => null);
  if (!body || !body.state || !Array.isArray(body.state.guests)) return json({ error: 'bad state' }, 400);
  const conflict = () => json({ state: JSON.parse(a.ev.data), version: a.ev.version, meta: metaOf(a.ev, a.members, a.role) }, 409);
  if (+body.base !== a.ev.version) return conflict();
  const raw = JSON.stringify(body.state);
  if (raw.length > 4e6) return json({ error: 'too large' }, 413);
  const now = Date.now(), c = counts(body.state), email = ctx.data.email, DB = ctx.env.DB;
  const name = String(body.state.event?.name || a.ev.name || '').slice(0, 120);
  const res = await DB.prepare('UPDATE events SET data=?, version=version+1, updated=?, updated_by=?, name=?, people=?, tables=? WHERE id=? AND version=?')
    .bind(raw, now, email, name, c.people, c.tables, a.ev.id, a.ev.version).run();
  if (!res.meta.changes) { const b = await access(ctx, ctx.params.id); a.ev = b.ev; return conflict(); }
  const changes = (Array.isArray(body.changes) ? body.changes : []).filter(s => typeof s === 'string' && s.trim()).slice(-25);
  if (changes.length) await DB.batch(changes.map((m, i) =>
    DB.prepare('INSERT INTO log(event_id, t, by, msg) VALUES(?,?,?,?)').bind(a.ev.id, now + i, email, m.slice(0, 240))));
  if (Math.random() < 0.05) await DB.prepare('DELETE FROM log WHERE event_id=? AND id NOT IN (SELECT id FROM log WHERE event_id=? ORDER BY id DESC LIMIT 1000)').bind(a.ev.id, a.ev.id).run();
  return json({ version: a.ev.version + 1 });
}
// מחיקה — רק לבעלים
export async function onRequestDelete(ctx) {
  const a = await access(ctx, ctx.params.id); if (a.err) return a.err;
  if (a.role !== 'owner' && a.role !== 'dev') return json({ error: 'only owner' }, 403);
  const DB = ctx.env.DB, id = a.ev.id;
  await DB.batch([DB.prepare('DELETE FROM events WHERE id=?').bind(id), DB.prepare('DELETE FROM members WHERE event_id=?').bind(id), DB.prepare('DELETE FROM log WHERE event_id=?').bind(id)]);
  return json({ ok: true });
}
