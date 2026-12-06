import { json } from '../../../lib/core.js';
// לוח מפתח: כל האירועים, המשתמשים והפעילות במערכת — רק למייל שהוגדר ב-OWNER_EMAIL
export async function onRequestGet({ env, data }) {
  if (!data.dev) return json({ error: 'forbidden' }, 403);
  const DB = env.DB;
  const [events, members, log, users] = await DB.batch([
    DB.prepare('SELECT id, name, owner, version, created, updated, updated_by AS updatedBy, people, tables, length(data) AS bytes FROM events ORDER BY updated DESC LIMIT 500'),
    DB.prepare('SELECT event_id, email FROM members'),
    DB.prepare('SELECT l.id, l.event_id, l.t, l.by, l.msg, e.name FROM log l LEFT JOIN events e ON e.id=l.event_id ORDER BY l.id DESC LIMIT 80'),
    DB.prepare('SELECT COUNT(DISTINCT x) AS n FROM (SELECT owner AS x FROM events UNION SELECT email FROM members UNION SELECT by FROM log)'),
  ]);
  const byEv = {};
  for (const m of members.results) (byEv[m.event_id] ||= []).push(m.email);
  return json({
    events: events.results.map(e => ({ ...e, members: byEv[e.id] || [] })),
    log: log.results, users: users.results[0]?.n || 0,
  });
}
