import { json, counts, newId } from '../../../lib/core.js';
// רשימת האירועים שלי (שבבעלותי או ששותפו איתי)
export async function onRequestGet({ env, data }) {
  const r = await env.DB.prepare(
    `SELECT id, name, owner, version, updated, updated_by AS updatedBy, people, tables FROM events
     WHERE owner=?1 OR id IN (SELECT event_id FROM members WHERE email=?1) ORDER BY updated DESC`).bind(data.email).all();
  return json(r.results);
}
// אירוע חדש
export async function onRequestPost({ request, env, data }) {
  const body = await request.json().catch(() => ({}));
  const state = body.state && Array.isArray(body.state.guests) ? body.state : null;
  if (!state) return json({ error: 'bad state' }, 400);
  const raw = JSON.stringify(state);
  if (raw.length > 4e6) return json({ error: 'too large' }, 413);
  const id = newId(), now = Date.now(), c = counts(state), name = String(state.event?.name || 'אירוע חדש').slice(0, 120);
  await env.DB.batch([
    env.DB.prepare('INSERT INTO events(id, owner, name, data, version, created, updated, updated_by, people, tables) VALUES(?,?,?,?,1,?,?,?,?,?)')
      .bind(id, data.email, name, raw, now, now, data.email, c.people, c.tables),
    env.DB.prepare('INSERT INTO log(event_id, t, by, msg) VALUES(?,?,?,?)').bind(id, now, data.email, 'יצר/ה את האירוע'),
  ]);
  return json({ id, version: 1 });
}
