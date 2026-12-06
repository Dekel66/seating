import { json, access } from '../../../../lib/core.js';
// יומן שינויים: מי עשה מה ומתי. ?after=<id> מחזיר רק רשומות חדשות
export async function onRequestGet(ctx) {
  const a = await access(ctx, ctx.params.id); if (a.err) return a.err;
  const after = +new URL(ctx.request.url).searchParams.get('after') || 0;
  const r = await ctx.env.DB.prepare('SELECT id, t, by, msg FROM log WHERE event_id=? AND id>? ORDER BY id DESC LIMIT 200').bind(a.ev.id, after).all();
  return json(r.results);
}
