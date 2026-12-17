# 🧪 בדיקות רגרסיה: כל דבר שכבר עובד חייב להמשיך לעבוד. מריצים לפני כל עדכון: bash tests/run.sh
# אם בדיקה נכשלת — לא מעלים לאוויר.
import os,sys
from playwright.sync_api import sync_playwright
A=['--host-resolver-rules=MAP seating.test 127.0.0.1','--unsafely-treat-insecure-origin-as-secure=http://seating.test:8791']
K=os.environ.get('DEVKEY') or open('/tmp/devkey.txt').read().strip();U='http://seating.test:8791/'
FAIL=[];OK=[]
def check(name,cond):(OK if cond else FAIL).append(name);print(('✅ ' if cond else '❌ ')+name)
E=lambda h,x:h.evaluate('x=>window.__ev(x)',x)
def tapel(h,sel,i=0):
    E(h,f"document.querySelectorAll({sel!r})[{i}].scrollIntoView({{block:'center'}})");h.wait_for_timeout(150);bb=h.locator(sel).nth(i).bounding_box();h.touchscreen.tap(bb['x']+bb['width']/2,bb['y']+bb['height']/2);h.wait_for_timeout(350)
def swipe(h,i):
    return h.evaluate("""i=>{const r=document.querySelectorAll('#glist .gr[data-guest]')[i];r.scrollIntoView({block:'center'});const b=r.getBoundingClientRect(),y=b.top+b.height/2,T=x=>new Touch({identifier:1,target:r,clientX:x,clientY:y});
    r.dispatchEvent(new TouchEvent('touchstart',{bubbles:true,cancelable:true,touches:[T(300)]}));for(let x=290;x>=150;x-=20)r.dispatchEvent(new TouchEvent('touchmove',{bubbles:true,cancelable:true,touches:[T(x)]}));
    r.dispatchEvent(new TouchEvent('touchend',{bubbles:true,cancelable:true,touches:[]}));return r.dataset.guest}""",i)
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=A);errs=[]
    # --- כניסת לקוח בקוד ---
    c=b.new_context(viewport={'width':390,'height':844}).new_page();c.on('pageerror',lambda e:errs.append('C:'+str(e)))
    c.goto(U);c.wait_for_timeout(2000);check('מסך כניסה ללקוח',c.is_visible('#login'))
    c.fill('#lPhone','050-1234567');c.click('#lGo');c.wait_for_timeout(1200);check('טלפון לא מאושר נחסם',bool(c.inner_text('#lErr').strip()))
    d=b.new_context(viewport={'width':1280,'height':900}).new_page();d.on('pageerror',lambda e:errs.append('D:'+str(e)))
    d.goto(U+'#dev='+K);d.wait_for_timeout(2500)
    if d.is_visible('#dType'):d.click('#wzTiles [data-ty=wedding]');d.click('#wzNext');d.fill('#wz_f_bride','א');d.fill('#wz_f_groom','ב');d.click('#wzGo');d.wait_for_timeout(1500)
    d.click('#devPill');d.wait_for_timeout(300);d.click('#bDevPanel');d.wait_for_timeout(1500)
    d.fill('#clPhone','0501234567');d.fill('#clName','נועה ואיתי');d.click('#fClAdd button');d.wait_for_timeout(500);d.click('#ppList [data-pp=combo]');d.wait_for_timeout(1200)
    check('הוספת לקוח עם חבילה',E(d,"CL.clients.some(x=>x.phone==='0501234567'&&x.pkg==='combo')"))
    c.click('#lGo');c.wait_for_timeout(1200);E(d,"renderClients(true)");d.wait_for_timeout(1200)
    code=d.locator('.cli[data-ph="0501234567"] .otpbox .clcode').inner_text();c.fill('#lCode',code);c.wait_for_timeout(3500)
    check('לקוח נכנס עם קוד',not c.is_visible('#login'))
    # --- מצב מפתח בטלפון ---
    h=b.new_context(viewport={'width':390,'height':844},device_scale_factor=1,has_touch=True,is_mobile=True,locale='he-IL').new_page();h.on('pageerror',lambda e:errs.append('M:'+str(e)))
    h.goto(U+'#dev='+K);h.wait_for_timeout(2500);E(h,"applyNew(demoBig('wedding','reg'),'x','demo')");h.wait_for_timeout(1500)
    h.reload();h.wait_for_timeout(3000);E(h,"document.querySelectorAll('dialog[open]').forEach(d=>d.close())")
    check('פתיחה בדף הבית',E(h,"document.body.dataset.view")=='home')
    # כפתור הסימולציה דרך הממשק
    E(h,"$('#devPill').click()");h.wait_for_timeout(300);E(h,"$('#bBeta').click()");h.wait_for_timeout(500);E(h,"document.querySelectorAll('dialog[open]').forEach(d=>d.close())")
    check('כפתור הסימולציה מדליק',E(h,"document.body.classList.contains('b2')&&!$('#betaBar').hidden"))
    E(h,"$('#devPill').click()");h.wait_for_timeout(300);E(h,"$('#bBeta').click()");h.wait_for_timeout(500);E(h,"document.querySelectorAll('dialog[open]').forEach(d=>d.close())")
    check('כפתור הסימולציה מכבה',E(h,"!document.body.classList.contains('b2')&&$('#betaBar').hidden"))
    E(h,"setTab('guests')");h.wait_for_timeout(500)
    # שינוי מהיר של מצב הגעה בנגיעה
    tapel(h,'#glist .gr .rb',3);check('חלון שינוי מצב הגעה נשאר פתוח',E(h,"$('#dQuick').open"));E(h,"$('#dQuick').open&&$('#dQuick').close()")
    tapel(h,'#glist .gr .tp',3);check('חלון שינוי שולחן נשאר פתוח',E(h,"$('#dQuick').open"));E(h,"$('#dQuick').open&&$('#dQuick').close()")
    # מחיקה בהחלקה
    n0=E(h,"S.guests.length");swipe(h,1);h.wait_for_timeout(300);check('החלקה מציגה מחיקה',h.locator('#glist .swbg').count()==1)
    E(h,"$('#glist .swbg').click()");h.wait_for_timeout(200);check('לחיצה ראשונה לא מוחקת',E(h,"S.guests.length")==n0 and not E(h,"$('#dSendOk').open"))
    E(h,"$('#glist .swbg').click()");h.wait_for_timeout(300);check('לחיצה שנייה מוחקת',E(h,"S.guests.length")==n0-1)
    # בחירה מרובה
    E(h,"$('#gSt [data-multi]').click()");h.wait_for_timeout(300);tapel(h,'#glist .gr .gn',0);tapel(h,'#glist .gr .gn',1)
    check('בחירה מרובה בנגיעה',E(h,"MS.size")==2)
    E(h,"$('#mAll').click()");check('בחירת כל הרשימה',E(h,"MS.size")==E(h,"document.querySelectorAll('#glist .gr[data-guest]').length"))
    E(h,"$('#mAll').click()");check('לחיצה נוספת מבטלת הכל',E(h,"MS.size")==0)
    tapel(h,'#glist .gr .gn',0);E(h,"$('#mEdit').click()");h.wait_for_timeout(300);E(h,"$('#muSide [data-musd=groom]').click()");h.fill('#muGrp','בדיקה');E(h,"$('#muGo').click()");h.wait_for_timeout(300)
    check('שינוי שיוך וצד לכמה מוזמנים',E(h,"S.guests.filter(g=>g.group==='בדיקה'&&g.side==='groom').length")==1)
    E(h,"$('#mOff').click()")
    # שיוכים בחלון מוזמן
    E(h,"openGuest(null)");h.wait_for_timeout(400);check('רשימת שיוכים בחלון מוזמן',h.locator('#gGrpChips button').count()>0);E(h,"$('#dGuest').close()")
    # 9.14 (סימולציה): בחירה מרובה עם מצב הגעה ושולחן, צהוב ללא טלפון, אזור אישי
    E(h,"setBeta(true)");h.wait_for_timeout(300);E(h,"document.querySelectorAll('dialog[open]').forEach(d=>d.close());setTab('guests')");h.wait_for_timeout(400)
    check('מוזמן בלי טלפון בצהוב',E(h,"[...document.querySelectorAll('#glist .gr[data-guest]')].every(r=>r.classList.contains('noph')===!String(gById(r.dataset.guest).phone||'').replace(/\\D/g,''))"))
    E(h,"$('#gSt [data-multi]').click()");h.wait_for_timeout(200);tapel(h,'#glist .gr .gn',0);tapel(h,'#glist .gr .gn',1)
    E(h,"$('#mEdit').click()");h.wait_for_timeout(200);E(h,"$('#muSt [data-must=maybe]').click()");E(h,"$('#muTb').value=S.tables[0].id;$('#muGo').click()");h.wait_for_timeout(300)
    check('בחירה מרובה: מצב הגעה ושולחן',E(h,"S.guests.filter(g=>g.rsvp?.s==='maybe'&&g.table===S.tables[0].id).length")>=2)
    E(h,"$('#mOff').click()");check('בלי ”טלפון כמעט זהה”',E(h,"!simil({name:'א ב',phone:'0501234567'},{name:'ג ד',phone:'0501234568'})"))
    E(h,"$('#devPill').click()");h.wait_for_timeout(300);E(h,"$('#bMine').click()");h.wait_for_timeout(800);E(h,"$('#mineAdd').click()");h.wait_for_timeout(800)
    check('אזור אישי: הוספת האירוע הפתוח',E(h,"$('#dMine').open&&document.querySelectorAll('#mineList .minei').length")==1);E(h,"$('#dMine').close();setBeta(false)")
    # 9.15 (סימולציה): איפוס מתנות בלחיצה כפולה
    E(h,"setBeta(true)");h.wait_for_timeout(300);E(h,"document.querySelectorAll('dialog[open]').forEach(d=>d.close());commit(()=>{S.guests[0].gift={amount:500,method:''}},'x');setTab('gifts')");h.wait_for_timeout(400)
    E(h,"$('#bGiftReset').click()");check('איפוס מתנות: לחיצה ראשונה לא מאפסת',E(h,"S.guests.some(g=>g.gift)"))
    E(h,"$('#bGiftReset').click()");check('איפוס מתנות: לחיצה שנייה מאפסת',E(h,"!S.guests.some(g=>g.gift)&&!(S.gifts||[]).length"));E(h,"setBeta(false)")
    # 9.17 (סימולציה): וואטסאפ אוטומטי
    w=E(h,"api('/admin/wa',{method:'POST',body:{phoneId:'123456',wabaId:'654321',token:'TESTTOKEN'}})")
    check('וואטסאפ: המפתח נשמר ולא חוזר לדפדפן',w['hasToken'] and 'token' not in w and bool(w['verify']))
    check('וואטסאפ: בדיקת חיבור',E(h,"api('/admin/wastatus').then(r=>r.ok)"))
    check('וואטסאפ: הודעת בדיקה',E(h,"api('/admin/watest',{method:'POST',body:{to:'0501234567'}}).then(r=>r.ok)"))
    ch=h.evaluate("v=>fetch('/wa/webhook?hub.mode=subscribe&hub.verify_token='+v+'&hub.challenge=777').then(r=>r.text())",w['verify'])
    check('וואטסאפ: אימות webhook',ch=='777')
    h.evaluate("()=>fetch('/wa/webhook',{method:'POST',body:JSON.stringify({entry:[{changes:[{value:{statuses:[{recipient_id:'972501234567',status:'delivered',id:'x'}]}}]}]})})");h.wait_for_timeout(300)
    check('וואטסאפ: עדכון מסירה נרשם',E(h,"api('/admin/walog').then(r=>r.log.some(x=>x.status==='delivered'))"))
    # 9.18 (סימולציה): אזור המפתח בלשוניות
    E(h,"document.querySelectorAll('dialog[open]').forEach(d=>d.close());setBeta(true)");h.wait_for_timeout(300);E(h,"document.querySelectorAll('dialog[open]').forEach(d=>d.close())")
    E(h,"$('#devPill').click()");h.wait_for_timeout(1200)
    check('אזור מפתח נפתח במקום התפריט',E(h,"!$('#devHub').hidden&&!$('#dDevMenu').open"))
    check('לשונית לקוחות מציגה את הלקוחות',E(h,"!!document.querySelector('#dhClients #clList')"))
    E(h,"document.querySelector('#devHub [data-dh=set]').click()");h.wait_for_timeout(300)
    check('לשונית הגדרות: מחירים ווואטסאפ',E(h,"!!document.querySelector('#dhSet #clPrice')&&!!document.querySelector('#dhSet #waCard')"))
    E(h,"document.querySelector('#devHub [data-dh=tests]').click()");E(h,"$('#dhBack').click()");h.wait_for_timeout(400)
    check('סגירה מחזירה הכל למקום',E(h,"$('#devHub').hidden&&!!document.querySelector('#devView #clCard')&&!!document.querySelector('#dDevMenu #bBeta')"))
    E(h,"setBeta(false)");h.wait_for_timeout(200);E(h,"$('#devPill').click()");h.wait_for_timeout(400)
    check('בלי סימולציה: התפריט הרגיל',E(h,"$('#dDevMenu').open&&$('#devHub').hidden"));E(h,"$('#dDevMenu').close()")
    # 9.19 (סימולציה)
    E(h,"setBeta(true)");h.wait_for_timeout(200);E(h,"document.querySelectorAll('dialog[open]').forEach(d=>d.close())")
    check('תאריך עברי באותיות',E(h,"hebDate(new Date(2026,11,23,12))")=='י״ג בטבת תשפ״ז')
    E(h,"renderShare()");check('שיתוף: שדה טלפון',E(h,"$('#shEmail').type")=='tel')
    E(h,"$('#shEmail').value='052-999-8877'");E(h,"shareByPhone()");h.wait_for_timeout(800)
    check('שיתוף לפי טלפון: נוסף לאירוע ומאושר לכניסה',E(h,"(C.meta.members||[]).some(m=>(m.email||m)==='ph:0529998877')")and E(h,"api('/admin/clients').then(r=>r.clients.some(c=>c.phone==='0529998877'))"))
    r1=E(h,"api('/admin/host',{method:'POST',body:{event:C.id}})");r2=E(h,"api('/admin/host',{method:'POST',body:{event:C.id}})")
    check('דיילת: קישור קבוע לאירוע אחד',r1['path'].startswith('/m/') and r1['token']==r2['token'])
    cal=E(h,"api('/admin/cal').then(j=>fetch(j.path)).then(r=>r.text())");bad=E(h,"fetch('/cal/xyz.ics').then(r=>r.status)")
    check('יומן סבבי טלפונים נטען ומוגן',cal.startswith('BEGIN:VCALENDAR') and bad==404)
    cid=E(c,"api('/events',{method:'POST',body:{state:{event:{name:'בדיקת לקוח'},guests:[{id:'g1',name:'אורח',phone:'0541112222',inv:1}],tables:[]}}}).then(j=>j.id)")
    if True:
        rs=E(h,"api('/admin/resetsent',{method:'POST',body:{event:'%s',kind:'inv'}})"%cid)
        check('סבב נוסף: נבדק בשרת',rs.get('verified') is True)
        ack0=E(h,"api('/admin/clients').then(r=>{for(const c of r.clients)for(const e of c.events)if(e.id==='%s')return e.rack&&e.rack.ack;return null})"%cid)
        E(c,"api('/events/%s')"%cid);ack1=E(h,"api('/admin/clients').then(r=>{for(const c of r.clients)for(const e of c.events)if(e.id==='%s')return e.rack&&e.rack.ack;return null})"%cid)
        check('סבב נוסף: מאושר רק כשהלקוח פתח',not ack0 and bool(ack1))
    E(h,"renderClients(true)");h.wait_for_timeout(800)
    check('לקוחות: כפתורי סבב ירוקים במקום הרשימה',E(h,"document.querySelectorAll('#clList .rsg').length>0&&!document.querySelector('#clList select[data-clreset]')")==(E(h,"CL.clients.some(c=>c.events.length)")))
    E(h,"setBeta(false)");h.wait_for_timeout(200);E(h,"renderShare()")
    check('בלי סימולציה: שיתוף נשאר במייל',E(h,"$('#shEmail').type")=='email')
    check('אין שגיאות בדף',not errs)
    if errs:print(errs)
    b.close()
print(f'\n{len(OK)} עברו, {len(FAIL)} נכשלו');sys.exit(1 if FAIL else 0)
