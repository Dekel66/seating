// דף אישור ההגעה הציבורי שהאורח פותח מהקישור בוואטסאפ: /r/<event>/<guest>
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TINT = { wine: '#6e1d36', henna: '#8c2a17', rose: '#86305a', navy: '#1d3a66', blush: '#8e3b5e', teal: '#134e5e', violet: '#55307a', amber: '#7a4a0e', slate: '#26384a', forest: '#1f4d3a' };
const TINT_BY_TYPE = { wedding: 'wine', henna: 'henna', engagement: 'rose', brit: 'navy', brita: 'blush', barmitzvah: 'teal', batmitzvah: 'violet', birthday: 'amber', sheva: 'forest', corporate: 'slate', other: 'wine' };

// השם שמופיע לאורח: בלי מה שבסוגריים (לרשימה בלבד), ועם „ורעייתו” / „ומשפחתו” אם סומן
export const dispName = g => (String(g.name || '').replace(/\s*[(\[][^)\]]*[)\]]\s*/g, ' ').replace(/\s+/g, ' ').trim() + (g.wife ? ' ורעייתו' : '') + (g.fam ? ' ומשפחתו' : '')).trim();
export function rsvpPage(st, g, inviteToken) {
  const ev = st.event || {}, set = st.settings || {};
  const color = TINT[set.tint] || TINT[TINT_BY_TYPE[ev.type]] || TINT.wine;
  let dateTxt = '', cal = '';
  if (ev.date) {
    const [y, m, d] = ev.date.split('-').map(Number), dt = new Date(Date.UTC(y, m - 1, d));
    dateTxt = dt.toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
    const nx = new Date(Date.UTC(y, m - 1, d + 1)), f = x => x.toISOString().slice(0, 10).replace(/-/g, '');
    cal = `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(ev.name || 'אירוע')}&dates=${f(dt)}/${f(nx)}${where ? '&location=' + encodeURIComponent(where) : ''}`;
  }
  const where = [ev.place, ev.address].filter(Boolean).join(', ');
  const waze = where ? `https://waze.com/ul?q=${encodeURIComponent(ev.address || ev.place)}&navigate=yes` : '';
  const deadline = set.rsvpBy ? set.rsvpBy.split('-').reverse().join('.') : '';
  const max = Math.max(1, (+g.count || 1) + 5);
  const data = JSON.stringify({ name: dispName(g), count: +g.count || 1, max, r: g.rsvp || null }).replace(/</g, '\\u003c');
  return `<!DOCTYPE html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(ev.name || 'אישור הגעה')}</title><meta property="og:title" content="${esc(ev.name || 'אישור הגעה')}"><meta property="og:description" content="${esc('אישור הגעה' + (dateTxt ? ' | ' + dateTxt : ''))}">
${inviteToken ? `<meta property="og:image" content="/i/${esc(inviteToken)}/file">` : ''}
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bellefair&family=IBM+Plex+Sans+Hebrew:wght@400;600;700&display=swap">
<style>
:root{--c:${color}}*{box-sizing:border-box}body{margin:0;background:#f4efed;color:#22151a;font:17px/1.5 'IBM Plex Sans Hebrew',Arial,sans-serif}
.top{background:var(--c);color:#fbf0f3;padding:34px 20px 70px;text-align:center}.top h1{font:400 clamp(32px,8vw,46px)/1.1 Bellefair,Georgia,serif;margin:0 0 6px}.top p{margin:0;opacity:.85}
main{max-width:560px;margin:-46px auto 40px;padding:0 14px;display:grid;gap:14px}
.card{background:#fff;border-radius:22px;padding:22px;box-shadow:0 20px 50px #3c0f1f22}
.inv{padding:0;overflow:hidden}.inv img{display:block;width:100%}
h2{font:400 28px/1.1 Bellefair,Georgia,serif;margin:0 0 4px}.mute{color:#7a676d;font-size:15px;margin:0}
.ch{display:grid;gap:10px;margin-top:16px}.ch button{min-height:56px;border-radius:16px;border:2px solid #e5dad7;background:#fff;font-weight:600;font-size:18px;font-family:inherit;cursor:pointer;color:inherit}
.ch button[aria-pressed=true]{border-color:var(--c);background:var(--c);color:#fff}
.cnt{display:flex;align-items:center;justify-content:center;gap:18px;margin:16px 0 4px}.cnt button{width:54px;height:54px;border-radius:50%;border:2px solid var(--c);background:#fff;color:var(--c);font-size:28px;cursor:pointer}
.cnt b{font:400 54px/1 Bellefair,Georgia,serif;min-width:60px;text-align:center}
textarea{width:100%;min-height:70px;border:1px solid #e5dad7;border-radius:14px;padding:10px 12px;font-size:16px;font-family:inherit;margin-top:12px}
.go{width:100%;min-height:58px;border:0;border-radius:16px;background:var(--c);color:#fff;font-weight:700;font-size:19px;font-family:inherit;margin-top:14px;cursor:pointer}
.links{display:flex;gap:10px;flex-wrap:wrap;justify-content:center}.links a{flex:1 1 140px;text-align:center;padding:12px;border-radius:14px;border:1px solid #e5dad7;background:#fff;color:var(--c);text-decoration:none;font-weight:600}
.ok{text-align:center}.ok b{display:block;font:400 34px/1.1 Bellefair,Georgia,serif;color:var(--c);margin-bottom:6px}
.lnk{background:none;border:0;color:var(--c);text-decoration:underline;font:inherit;cursor:pointer;margin-top:10px}
[hidden]{display:none!important}
</style></head><body>
<div class="top"><h1>${esc(ev.name || '')}</h1>${dateTxt ? `<p>${esc(dateTxt)}${ev.time ? ' | ' + esc(ev.time) : ''}</p>` : ''}${where ? `<p>${esc(where)}</p>` : ''}</div>
<main>
${inviteToken ? `<div class="card inv"><img src="/i/${esc(inviteToken)}/file" alt="ההזמנה"></div>` : ''}
<div class="card" id="form">
  <h2>שלום ${esc(dispName(g))}</h2>
  <p class="mute">נשמח לדעת אם תגיעו${deadline ? ` (עד ${esc(deadline)})` : ''}.</p>
  <div class="ch" id="ch"><button data-s="yes">מגיעים בשמחה</button><button data-s="no">לא נוכל להגיע</button><button data-s="maybe">עוד לא בטוחים</button></div>
  <div id="nBox" hidden><p class="mute" style="text-align:center;margin-top:16px">כמה תגיעו?</p><div class="cnt"><button type="button" id="minus" aria-label="פחות">−</button><b id="n">1</b><button type="button" id="plus" aria-label="יותר">+</button></div></div>
  <textarea id="note" placeholder="הערה (לא חובה): צמחוני, כיסא תינוק, נגישות…" maxlength="300"></textarea>
  <button class="go" id="send" disabled>שליחה</button>
  <p class="mute" id="err" hidden style="color:#c2410c;margin-top:8px"></p>
</div>
<div class="card ok" id="done" hidden><b id="doneT">תודה!</b><p class="mute" id="doneS"></p><button class="lnk" id="again">שינוי התשובה</button></div>
${cal || waze ? `<div class="links">${cal ? `<a href="${esc(cal)}" target="_blank" rel="noopener">הוספה ליומן</a>` : ''}${waze ? `<a href="${esc(waze)}" target="_blank" rel="noopener">ניווט בוויז</a>` : ''}</div>` : ''}
</main>
<script>
{const D=${data},$=s=>document.querySelector(s);let s=D.r&&D.r.s||'',n=D.r&&D.r.n||D.count;
const draw=()=>{document.querySelectorAll('#ch button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.s===s));$('#nBox').hidden=s!=='yes';$('#n').textContent=n;$('#send').disabled=!s};
const done=()=>{$('#form').hidden=true;$('#done').hidden=false;$('#doneT').textContent=s==='yes'?'תודה, נתראה!':s==='no'?'תודה שעדכנתם':'תודה, נשמח לעדכון';$('#doneS').textContent=s==='yes'?('נרשמו '+n+' מגיעים.'):s==='no'?'חבל שלא תוכלו להגיע.':'אפשר לחזור לקישור הזה ולעדכן בכל רגע.'};
if(D.r&&D.r.note)$('#note').value=D.r.note;
$('#ch').onclick=e=>{const b=e.target.closest('[data-s]');if(b){s=b.dataset.s;draw()}};
$('#minus').onclick=()=>{n=Math.max(1,n-1);draw()};$('#plus').onclick=()=>{n=Math.min(D.max,n+1);draw()};
$('#send').onclick=async()=>{$('#send').disabled=true;$('#err').hidden=true;try{const r=await fetch(location.pathname,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({s,n,note:$('#note').value})});if(!r.ok)throw 0;done()}catch(e){$('#err').textContent='השליחה לא הצליחה. בדקו חיבור לאינטרנט ונסו שוב.';$('#err').hidden=false;$('#send').disabled=false}};
$('#again').onclick=()=>{$('#done').hidden=true;$('#form').hidden=false};
draw();if(D.r&&D.r.s)done();}
</script></body></html>`;
}
