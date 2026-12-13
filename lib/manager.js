// "מנהל אירוע": גישה בהרשאה בלבד (קישור אישי שנשלח לטלפון או למייל שהלקוח אישר).
// רואה רק את רשימת המוזמנים לסימון הגעה ואת סקיצת האולם, ומשנה אותם בשידור חי.
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const rid = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => (b % 36).toString(36)).join('');

export function managerState(st, version, hasBg) {
  const e = st.event || {}, s = st.settings || {};
  return {
    version, hasBg: !!hasBg,
    ev: { name: e.name || '', date: e.date || '', time: e.time || '', place: e.place || '', address: e.address || '', type: e.type || '' },
    sides: s.sideNames || {}, close: s.closeNames || [], tint: s.tint || '',
    guests: (st.guests || []).map(g => ({ id: g.id, name: g.name, count: +g.count || 1, side: g.side, group: g.group || '', close: g.close || 3, table: g.table || null, phone: g.phone || '',
      rsvp: g.rsvp ? { s: g.rsvp.s, n: g.rsvp.n || 0 } : null, arr: g.arr || null, note: [g.note, g.rsvp && g.rsvp.note].filter(Boolean).join(' | '), wife: !!g.wife, fam: !!g.fam })),
    tables: st.tables || [], decor: st.decor || [], bg: s.bg || null, hsz: s.hsz || null,
  };
}

// פעולות של מנהל האירוע. מחזיר רשימת שורות ליומן
export function applyOps(st, ops, who) {
  const now = Date.now(), log = [], G = st.guests || (st.guests = []), T = st.tables || [], D = st.decor || [];
  const sides = Object.keys((st.settings && st.settings.sideNames) || { bride: 1, groom: 1, both: 1 });
  for (const op of (Array.isArray(ops) ? ops : []).slice(0, 50)) {
    if (!op || typeof op !== 'object') continue;
    if (op.t === 'arrive') {
      const g = G.find(x => x.id === op.id); if (!g) continue;
      const n = Math.min(99, Math.max(0, parseInt(op.n) || 0));
      if (n > 0) { g.arr = { n, t: now, by: who }; log.push(`סימן/ה הגעה: ${g.name} (${n})`); }
      else if (g.arr) { delete g.arr; log.push(`ביטל/ה הגעה: ${g.name}`); }
    } else if (op.t === 'move') {
      const o = T.find(x => x.id === op.id) || D.find(x => x.id === op.id); if (!o) continue;
      o.x = Math.max(0, Math.min(20000, Math.round(+op.x || 0))); o.y = Math.max(0, Math.min(20000, Math.round(+op.y || 0)));
      log.push(o.num ? `הזיז/ה את שולחן ${o.num}` : 'הזיז/ה אזור באולם');
    } else if (op.t === 'seat') {
      const g = G.find(x => x.id === op.id); if (!g) continue;
      const t = op.table && T.find(x => x.id === op.table);
      g.table = t ? t.id : null; log.push(t ? `הושיב/ה את ${g.name} בשולחן ${t.num}` : `הוציא/ה את ${g.name} מהשולחן`);
    } else if (op.t === 'add') {
      const name = String(op.name || '').trim().slice(0, 80); if (!name) continue;
      const count = Math.min(40, Math.max(1, parseInt(op.count) || 1)), t = op.table && T.find(x => x.id === op.table);
      const g = { id: rid(8), name, count, side: sides.includes(op.side) ? op.side : 'both', group: String(op.group || 'הגיעו בלי הזמנה').slice(0, 80), close: 5, phone: '', note: 'נוסף על ידי מנהל האירוע', table: t ? t.id : null };
      if (op.arrive) g.arr = { n: count, t: now, by: who };
      G.push(g); log.push(`הוסיף/ה את ${name}${op.arrive ? ` וסימן/ה הגעה (${count})` : ''}`);
    }
  }
  return log;
}
export { json, rid };
