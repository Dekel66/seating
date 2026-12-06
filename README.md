# סידורי הושבה — מדריך העלאה ל-Cloudflare

אפליקציית ווב לרשימת מוזמנים, מפת אולם עם שולחנות, גרירת אורחים, ייצוא לאקסל מימין לשמאל,
חשבונות עם שיתוף בין כמה מיילים, יומן "מי שינה מה", ולשונית מפתח שרק המייל שלך רואה.

## מה יש בתיקייה
- `public/` — האפליקציה עצמה (דף, אייקונים, קובץ התקנה לטלפון, עדכון אוטומטי)
- `functions/api/` ו-`lib/` — השרת: חשבונות, אירועים, שיתוף, יומן שינויים, לוח מפתח
- `build.sh` — כותב מספר גרסה חדש בכל העלאה (זה מה שמפעיל את העדכון האוטומטי)
- `.github/workflows/deploy.yml` — העלאה אוטומטית בכל שינוי ב-GitHub (דרך ב׳)
- `schema.sql`, `wrangler.toml.example` — למי שעובד משורת הפקודה (לא חובה)

## שלב 1: העלאת האתר
**דרך א׳ (מומלצת): חיבור GitHub ל-Cloudflare Pages**
1. מעלים את התיקייה לריפו חדש ב-GitHub.
2. ב-Cloudflare: Workers & Pages ← Create ← Pages ← Connect to Git ← בוחרים את הריפו.
3. Build command: `sh build.sh`  
   Build output directory: `public`
4. Save and Deploy. מעכשיו כל שינוי ב-main עולה לבד, והאפליקציה הפתוחה אצל כולם מתרעננת לבד תוך דקה.
   (בדרך הזו מחקו את `.github/workflows/deploy.yml` כדי שלא תהיה העלאה כפולה.)

**דרך ב׳: GitHub Actions**
1. ב-Cloudflare צרו API Token עם ההרשאה "Cloudflare Pages: Edit", והעתיקו את ה-Account ID.
2. ב-GitHub ← Settings ← Secrets and variables ← Actions הוסיפו `CLOUDFLARE_API_TOKEN` ו-`CLOUDFLARE_ACCOUNT_ID`.
3. פעם אחת: `npx wrangler pages project create seating --production-branch=main`
4. כל שינוי ב-main עולה אוטומטית.

בשלב הזה האפליקציה כבר עובדת, והנתונים נשמרים בדפדפן של כל אחד.

## שלב 2: מסד נתונים (בשביל חשבונות ושיתוף)
1. Cloudflare ← Storage & Databases ← D1 ← Create database. שם: `seating-db`.
2. בפרויקט ה-Pages ← Settings ← Bindings ← Add ← D1 database.  
   Variable name: `DB`, ובוחרים את `seating-db`.
הטבלאות נוצרות לבד בפעם הראשונה.

## שלב 3: כניסה עם מייל (Cloudflare Access, חינם עד 50 משתמשים)
המשתמשים נכנסים עם המייל שלהם וקוד חד-פעמי שנשלח אליהם. אין סיסמאות לשמור.
1. Cloudflare ← Zero Trust (בפעם הראשונה בוחרים שם צוות, למשל `my-events`, ותוכנית Free).
2. Settings ← Authentication ← Login methods: ודאו ש-**One-time PIN** פעיל.
3. Access ← Applications ← Add an application ← **Self-hosted**.
   - Application domain: הכתובת של האתר (למשל `seating.pages.dev`). מומלץ להוסיף גם `*.seating.pages.dev`.
   - Policy: Action = Allow, Include = **Everyone**  
     (כל מי שיש לו מייל יכול להיכנס, אבל רואה רק אירועים שלו או ששותפו איתו.)
4. אחרי השמירה, בעמוד האפליקציה ב-Access העתיקו את **Application Audience (AUD) Tag**.
5. בפרויקט ה-Pages ← Settings ← Variables and Secrets הוסיפו:
   - `ACCESS_AUD` = ה-AUD שהעתקתם
   - `ACCESS_TEAM_DOMAIN` = `my-events.cloudflareaccess.com` (עם שם הצוות שלכם)
   - `OWNER_EMAIL` = **המייל שלך**. רק הוא יראה את לשונית "מפתח" (אפשר כמה מיילים, מופרדים בפסיק)
6. Deployments ← Retry deployment (כדי שההגדרות ייכנסו לתוקף).

## איך משתמשים
- **כניסה ראשונה:** כל מה שכבר היה בדפדפן עובר אוטומטית לחשבון.
- **שיתוף:** כפתור "שיתוף" ← מוסיפים את המייל של השותף. השותף נכנס לאותה כתובת, מתחבר עם המייל שלו,
  והאירוע מופיע אצלו. שניכם עורכים, השינויים מופיעים אצל השני תוך כמה שניות, ו"מי שינה מה" מראה מי עשה כל שינוי.
- **כמה אירועים:** כפתור "האירועים שלי".
- **לשונית מפתח** (רק ל-`OWNER_EMAIL`): כל האירועים והמשתמשים במערכת, הפעילות האחרונה, מצב השרת והגרסה,
  ומעבר בין **תצוגת מפתח** ל**תצוגת לקוח** (בתצוגת לקוח מופיע כפתור קטן לחזרה).

## עדכון אוטומטי
`build.sh` כותב ל-`public/version.json` את מזהה הגרסה. האפליקציה בודקת אותו כל דקה וכשחוזרים ללשונית;
אם יש גרסה חדשה היא שומרת, מסנכרנת ומתרעננת לבד. `sw.js` תמיד מביא קודם מהשרת, ושומר עותק לעבודה בלי אינטרנט.

## בדיקה במחשב (לא חובה)
מעתיקים את `.dev.vars.example` ל-`.dev.vars` עם המייל שלכם, ואז:
`npx wrangler pages dev public --d1 DB`  ופותחים http://localhost:8788
