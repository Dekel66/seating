// דף אישור ההגעה הציבורי: /r/<event>/<guest> (קישור אישי) או /r/<event> (קישור כללי עם שם וטלפון)
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TINT = { wine: '#6e1d36', henna: '#8c2a17', rose: '#86305a', navy: '#1d3a66', blush: '#8e3b5e', teal: '#134e5e', violet: '#55307a', amber: '#7a4a0e', slate: '#26384a', forest: '#1f4d3a',
  gold: '#7d5f12', olive: '#4d5a1e', sky: '#1b5f8c', coral: '#a2402f', plum: '#5e1f4f', sand: '#7a5a3a', mint: '#1d6b5c', charcoal: '#2e2e33', berry: '#8a1c4a', ocean: '#173f73' };
const TINT_BY_TYPE = { wedding: 'wine', henna: 'henna', engagement: 'rose', brit: 'navy', brita: 'blush', barmitzvah: 'teal', batmitzvah: 'violet', birthday: 'amber', sheva: 'forest', corporate: 'slate', other: 'wine' };
const MEALS = [['veg', 'צמחוני'], ['vegan', 'טבעוני'], ['gf', 'ללא גלוטן'], ['glatt', 'כשרות גלאט'], ['kids', 'מנת ילדים']];

// השם שמופיע לאורח: בלי מה שבסוגריים (לרשימה בלבד), ועם ”ורעייתו” / ”ומשפחתו” אם סומן
export const dispName = g => (String(g.name || '').replace(/\s*[(\[][^)\]]*[)\]]\s*/g, ' ').replace(/\s+/g, ' ').trim() + (g.wife ? ' ורעייתו' : '') + (g.fam ? ' ומשפחתו' : '')).trim();

// קונפטי קבוע ליד התמונה: חתיכות בצבעי האירוע שנופלות בלי הפסקה
const confetti = c => { const cols = [c, '#e8b93c', '#e96a8d', '#ffffff', '#5fb3c9', c]; let h = ''; for (let i = 0; i < 26; i++) { const x = (i * 37) % 100, d = 5 + (i * 13) % 6, dl = -((i * 7) % 11), dx = ((i * 29) % 60) - 30, r = 200 + (i * 53) % 520, w = 6 + (i % 3) * 3; h += `<i style="left:${x}%;width:${w}px;height:${w + 5}px;background:${cols[i % cols.length]};animation-duration:${d}s;animation-delay:${dl}s;--dx:${dx}px;--r:${r}deg;--y:${(i * 23) % 60}%;${i % 4 === 0 ? 'border-radius:50%;' : ''}"></i>`; } return h; };
export function rsvpPage(st, g, inviteToken, o = {}) {
  const ev = st.event || {}, set = st.settings || {};
  const color = TINT[set.tint] || TINT[TINT_BY_TYPE[ev.type]] || TINT.wine;
  const where = [ev.place, ev.address].filter(Boolean).join(', ');
  let day = '', date = '', cal = '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(ev.date || '')) {
    const [y, m, d] = ev.date.split('-').map(Number), dt = new Date(Date.UTC(y, m - 1, d));
    day = dt.toLocaleDateString('he-IL', { weekday: 'long', timeZone: 'UTC' });
    date = `${String(d).padStart(2, '0')}.${String(m).padStart(2, '0')}.${y}`;
    const f = x => x.toISOString().slice(0, 10).replace(/-/g, ''), tm = /^(\d{1,2}):(\d{2})$/.exec(ev.time || '');
    const dates = tm ? (() => { const s = `${f(dt)}T${tm[1].padStart(2, '0')}${tm[2]}00`; const e = new Date(Date.UTC(y, m - 1, d, +tm[1] + 4, +tm[2])); return `${s}/${f(e)}T${String(e.getUTCHours()).padStart(2, '0')}${tm[2]}00`; })() : `${f(dt)}/${f(new Date(Date.UTC(y, m - 1, d + 1)))}`;
    cal = `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(ev.name || 'אירוע')}&dates=${dates}${tm ? '&ctz=Asia/Jerusalem' : ''}${where ? '&location=' + encodeURIComponent(where) : ''}`;
  }
  const waze = where ? `https://waze.com/ul?q=${encodeURIComponent(ev.address || ev.place)}&navigate=yes` : '';
  const cover = o.hasCover ? `/r/${esc(o.pub)}/cover` : inviteToken ? `/i/${esc(inviteToken)}/file` : '';
  // הורי החתן והכלה בסוף ההזמנה: הורי הכלה מימין, הורי החתן משמאל
  const pf = ev.f || {}, parents = (pf.bparents || pf.gparents) ? `<section class="parents"><div><small>הורי הכלה</small><b>${esc(pf.bparents || '')}</b></div><div><small>הורי החתן</small><b>${esc(pf.gparents || '')}</b></div></section>` : '';
  const r = g && g.rsvp || null;
  const data = JSON.stringify({ known: !!g, name: g ? dispName(g) : '', count: g ? +g.count || 1 : 1, r }).replace(/</g, '\\u003c');
  const icon = {
    waze: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a8 8 0 0 0-8 8c0 1.7.5 3 1.3 4.1-.6.6-1.3 1.2-2.3 1.4.9 1.4 2.6 2.4 4.6 2.4h.2a2.5 2.5 0 0 0 4.7.6h1a2.5 2.5 0 0 0 4.7-.9A8 8 0 0 0 12 2Zm-2.5 7a1 1 0 1 1 0 2 1 1 0 0 1 0-2Zm5 0a1 1 0 1 1 0 2 1 1 0 0 1 0-2Zm-5.3 4h5.6a2.8 2.8 0 0 1-5.6 0Z"/></svg>',
    cal: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M7 2h2v2h6V2h2v2h3a1 1 0 0 1 1 1v15a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h3V2Zm12 8H5v9h14v-9ZM7 12h3v3H7v-3Z"/></svg>',
    pin: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a7 7 0 0 1 7 7c0 5-7 13-7 13S5 14 5 9a7 7 0 0 1 7-7Zm0 4.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Z"/></svg>'
  };
  return `<!DOCTYPE html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${esc(ev.name || 'אישור הגעה')}</title><meta property="og:title" content="${esc(ev.name || 'אישור הגעה')}"><meta property="og:description" content="${esc(['אישור הגעה', date, ev.time].filter(Boolean).join(' | '))}">
${cover ? `<meta property="og:image" content="${cover}">` : ''}<meta name="theme-color" content="${color}">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Heebo:wght@300;400;600;800&display=swap">
<style>
:root{--c:${color};--bg:#f6f3f1;--ink:#231a1d;--mute:#7b6f73;--line:#e6dfdc;--yes:#2f9e5a;--no:#d6453d}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}body{margin:0;background:var(--bg);color:var(--ink);font:17px/1.5 Heebo,Arial,sans-serif}
.hero{position:relative;min-height:${cover ? '54vh' : '0'};display:flex;align-items:flex-end;justify-content:center;text-align:center;padding:${cover ? '0 20px 8px' : '42px 20px 8px'};overflow:hidden}
.hero img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:center 25%}
.hero::after{content:"";position:absolute;inset:0;background:linear-gradient(to bottom,transparent 35%,color-mix(in srgb,var(--bg) 70%,transparent) 72%,var(--bg) 100%)}
.hero h1{position:relative;z-index:2;margin:0;font-weight:800;font-size:clamp(32px,9vw,48px);line-height:1.08;letter-spacing:-.5px}
main{max-width:520px;margin:0 auto;padding:6px 20px 40px;display:grid;gap:22px;text-align:center}
.when{display:grid;gap:2px}.when .d{font-size:15px;color:var(--mute)}.when b{font-size:clamp(34px,10vw,44px);font-weight:300;letter-spacing:1px;line-height:1.1}.when .t{font-size:20px;font-weight:600}
.where{display:grid;gap:2px}.where b{font-size:19px}.where span{color:var(--mute);display:inline-flex;gap:4px;align-items:center;justify-content:center}.where svg{width:16px;height:16px;color:var(--c)}
.acts{display:flex;justify-content:center;gap:34px}.acts a{display:grid;justify-items:center;gap:4px;color:var(--ink);text-decoration:none;font-size:14px}.acts svg{width:46px;height:46px;padding:9px;border-radius:16px;background:#fff;color:var(--c);box-shadow:0 6px 18px -8px #0003}
.acts a.wz svg{background:var(--c);color:#fff}
.form{display:grid;gap:18px;background:#fff;border-radius:26px;padding:24px 20px;box-shadow:0 18px 40px -24px #3a1a2433}
.form h2{margin:0;font-size:30px;font-weight:800;color:var(--c);line-height:1.1}.form .hi{margin:-10px 0 0;color:var(--mute)}
.in{display:grid;grid-template-columns:1fr 1fr;gap:12px}.in input{width:100%;border:0;border-bottom:1.5px solid var(--line);background:transparent;font:inherit;font-size:17px;padding:8px 2px;text-align:right;border-radius:0}.in input:focus{outline:0;border-color:var(--c)}.in .full{grid-column:1/-1}
.lab{font-weight:600}.step{display:flex;align-items:center;justify-content:center;gap:22px}.step button{width:46px;height:46px;border-radius:50%;border:1.5px solid var(--line);background:#fff;font-size:24px;line-height:1;color:var(--ink);cursor:pointer}
.step b{min-width:48px;font-size:34px;font-weight:300}
.more{display:flex;align-items:center;justify-content:center;gap:10px;width:100%;min-height:54px;border:2px dashed color-mix(in srgb,var(--c) 55%,transparent);border-radius:16px;background:color-mix(in srgb,var(--c) 7%,#fff);color:var(--c);font:inherit;font-size:17px;font-weight:800;cursor:pointer}.more svg{width:24px;height:24px}
.mbox{display:grid;gap:10px;padding:14px;border-radius:18px;background:color-mix(in srgb,var(--c) 6%,#fff);border:1.5px solid color-mix(in srgb,var(--c) 25%,transparent)}.mbox .lab{color:var(--c)}
.mbox textarea{width:100%;min-height:64px;border:1px solid var(--line);border-radius:14px;padding:10px 12px;font:inherit;font-size:16px;resize:vertical;background:#fff}
.meal{background:#fff}
.parents{display:grid;grid-template-columns:1fr 1fr;gap:12px;padding-top:6px;border-top:1px solid var(--line)}.parents div{display:grid;gap:2px}.parents small{color:var(--mute);font-size:14px}.parents b{font-size:18px;font-weight:600;color:var(--c)}
.conf{position:absolute;inset:0;z-index:1;pointer-events:none;overflow:hidden}.conf i{position:absolute;top:-6%;width:9px;height:14px;border-radius:2px;opacity:.9;animation:fall linear infinite}
@keyframes fall{0%{transform:translate3d(0,-10vh,0) rotate(0)}100%{transform:translate3d(var(--dx),70vh,0) rotate(var(--r))}}
@media (prefers-reduced-motion:reduce){.conf i{animation:none;top:var(--y)}}
.meals{display:grid;grid-template-columns:1fr 1fr;gap:10px}.meal:last-child:nth-child(odd){grid-column:1/-1}.meal{display:grid;gap:4px;padding:10px 6px;border:1px solid var(--line);border-radius:16px}.meal span{font-size:15px}
.meal .step{gap:10px}.meal .step button{width:34px;height:34px;font-size:18px}.meal .step b{min-width:26px;font-size:22px}
.go{display:grid;grid-template-columns:1fr 1fr;gap:12px}.go button{min-height:56px;border:0;border-radius:16px;color:#fff;font:inherit;font-size:19px;font-weight:800;cursor:pointer}.go .y{background:var(--yes)}.go .n{background:var(--no)}.go button:disabled{opacity:.5}
.err{color:var(--no);margin:0}.done{display:grid;gap:8px;padding:10px 0}.done b{font-size:30px;font-weight:800;color:var(--c)}.done p{margin:0;color:var(--mute)}
.lnk{background:none;border:0;color:var(--c);text-decoration:underline;font:inherit;cursor:pointer}
[hidden]{display:none!important}button:focus-visible,input:focus-visible,a:focus-visible{outline:3px solid color-mix(in srgb,var(--c) 45%,transparent);outline-offset:2px}
</style></head><body>
<header class="hero">${cover ? `<img src="${cover}" alt="">` : ''}<div class="conf" aria-hidden="true">${confetti(color)}</div><h1>${esc(ev.name || 'אישור הגעה')}</h1></header>
<main>
${date || ev.time ? `<div class="when">${day ? `<span class="d">${esc(day)}</span>` : ''}${date ? `<b>${esc(date)}</b>` : ''}${ev.time ? `<span class="t">${esc(ev.time)}</span>` : ''}</div>` : ''}
${where ? `<div class="where">${ev.place ? `<b>${esc(ev.place)}</b>` : ''}${ev.address ? `<span>${icon.pin}${esc(ev.address)}</span>` : ''}</div>` : ''}
${waze || cal ? `<nav class="acts">${waze ? `<a class="wz" href="${esc(waze)}" target="_blank" rel="noopener">${icon.waze}ניווט בוויז</a>` : ''}${cal ? `<a href="${esc(cal)}" target="_blank" rel="noopener">${icon.cal}הוספה ליומן</a>` : ''}</nav>` : ''}
<section class="form" id="form">
  <h2>אישור הגעה</h2>
  <p class="hi" id="hi"></p>
  <div class="in" id="who" hidden><input id="fn" placeholder="שם פרטי" autocomplete="given-name"><input id="ln" placeholder="שם משפחה" autocomplete="family-name"><input id="ph" class="full" type="tel" inputmode="tel" placeholder="מספר נייד" autocomplete="tel"></div>
  <div><div class="lab">כמה מגיעים?</div><div class="step"><button type="button" data-d="1" aria-label="עוד אחד">+</button><b id="n">1</b><button type="button" data-d="-1" aria-label="אחד פחות">−</button></div></div>
  <button type="button" class="more" id="mBtn"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M8 2v8a2 2 0 0 1-1 1.7V22H5V11.7A2 2 0 0 1 4 10V2h1v6h1V2h1v6h1V2Zm9 0c2 0 3 2.5 3 6s-1 4-2 4.4V22h-2V2h1Z"/></svg>בקשה מיוחדת לאוכל? לחצו כאן</button>
  <div class="mbox" id="meals" hidden><div class="lab">בקשות מיוחדות לאוכל</div><div class="meals">${MEALS.map(([k, l]) => `<div class="meal"><span>${l}</span><div class="step"><button type="button" data-m="${k}" data-d="1" aria-label="עוד ${l}">+</button><b data-mv="${k}">0</b><button type="button" data-m="${k}" data-d="-1" aria-label="פחות ${l}">−</button></div></div>`).join('')}</div>
    <textarea id="note" maxlength="300" placeholder="משהו שלא ברשימה? כתבו כאן (אלרגיה, כיסא תינוק, נגישות…)"></textarea></div>
  <div class="go"><button class="y" data-s="yes">מגיעים</button><button class="n" data-s="no">לא מגיעים</button></div>
  <p class="err" id="err" hidden></p>
</section>
<section class="form done" id="done" hidden><b id="dT"></b><p id="dS"></p><button class="lnk" id="again">שינוי התשובה</button></section>
${parents}
</main>
<script>
{const D=${data},$=s=>document.querySelector(s),r=D.r||{};let n=r.s==='yes'&&r.n||D.count,M={veg:0,vegan:0,gf:0,glatt:0,kids:0,...(r.meals||{})};if(r.note)$('#note').value=r.note;
const draw=()=>{$('#n').textContent=n;for(const k in M)document.querySelector('[data-mv="'+k+'"]').textContent=M[k]};
$('#hi').textContent=D.known?'שלום '+D.name+', נשמח לראותך בין אורחינו':'נשמח לראותכם בין אורחינו';$('#who').hidden=D.known;
if(Object.values(M).some(Boolean)||r.note)$('#meals').hidden=false,$('#mBtn').hidden=true;
document.addEventListener('click',e=>{const b=e.target.closest('[data-d]');if(!b)return;const d=+b.dataset.d,k=b.dataset.m;
  if(k){M[k]=Math.max(0,Math.min(n,M[k]+d))}else{n=Math.max(1,Math.min(60,n+d));for(const x in M)M[x]=Math.min(M[x],n)}draw()});
$('#mBtn').onclick=()=>{$('#meals').hidden=false;$('#mBtn').hidden=true};
const done=s=>{$('#form').hidden=true;$('#done').hidden=false;$('#dT').textContent=s==='yes'?'תודה, נתראה!':'תודה שעדכנתם';$('#dS').textContent=s==='yes'?'נרשמו '+n+' מגיעים.':'חבל שלא תוכלו להגיע.'};
document.querySelectorAll('.go button').forEach(b=>b.onclick=async()=>{const s=b.dataset.s,body={s,n,meals:M,note:$('#note').value.trim()};
  if(!D.known){const nm=($('#fn').value+' '+$('#ln').value).trim();if(!nm){$('#err').textContent='כתבו את השם שלכם';$('#err').hidden=false;$('#fn').focus();return}body.name=nm;body.phone=$('#ph').value}
  document.querySelectorAll('.go button').forEach(x=>x.disabled=true);$('#err').hidden=true;
  try{const res=await fetch(location.pathname,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});const j=await res.json().catch(()=>({}));if(!res.ok)throw j;
    if(!D.known&&j.rt){const p=location.pathname.replace(/\\/+$/,'').split('/');if(p.length===3)history.replaceState(null,'',location.pathname.replace(/\\/?$/,'/')+j.rt)}done(s)}
  catch(x){$('#err').textContent=(x&&x.msg)||'השליחה לא הצליחה. בדקו חיבור לאינטרנט ונסו שוב.';$('#err').hidden=false}
  document.querySelectorAll('.go button').forEach(x=>x.disabled=false)});
$('#again').onclick=()=>{$('#done').hidden=true;$('#form').hidden=false};
draw();if(r.s==='yes'||r.s==='no')done(r.s);}
</script></body></html>`;
}
