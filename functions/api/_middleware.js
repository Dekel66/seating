import { json, userEmail, ensureSchema, isDev } from '../../lib/core.js';
export async function onRequest(ctx) {
  const path = new URL(ctx.request.url).pathname;
  if (path === '/api/health') return ctx.next();
  const email = await userEmail(ctx.request, ctx.env);
  if (!email) return json({ error: 'auth', setup: !ctx.env.ACCESS_AUD }, 401);
  if (!ctx.env.DB) return json({ error: 'no-db' }, 500);
  await ensureSchema(ctx.env.DB);
  ctx.data.email = email;
  ctx.data.dev = isDev(email, ctx.env);
  return ctx.next();
}
