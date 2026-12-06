export const onRequest = ({ env }) =>
  Response.json({ ok: true, db: !!env.DB, accounts: !!env.ACCESS_AUD }, { headers: { 'cache-control': 'no-store' } });
