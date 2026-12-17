// 🔒 בדיקת הגנה: הקוד של הכנסת אנשי קשר מהטלפון עובד ונעול.
// אם משהו בתוך האזורים המסומנים השתנה, הבנייה נכשלת והגרסה לא עולה לאוויר.
// מותר לעדכן את הנעילה (npm run lock) רק אחרי אישור מפורש של דקל.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const LOCK = 'protected/contacts.lock.json';
const FILES = ['public/index.html', 'worker.js', 'public/manifest.webmanifest'];
const sha = s => createHash('sha256').update(s).digest('hex');
function regions() {
  const out = {};
  for (const f of FILES) {
    const t = readFileSync(f, 'utf8');
    if (f.endsWith('.webmanifest')) { out['manifest:share_target'] = sha(JSON.stringify(JSON.parse(t).share_target)); continue; }
    const re = /PROTECTED:(contacts-\d+):START[^\n]*\n([\s\S]*?)\n[^\n]*PROTECTED:\1:END/g;
    let m; while ((m = re.exec(t))) out[f + ':' + m[1]] = sha(m[2]);
  }
  return out;
}
const now = regions();
if (process.argv[2] === '--lock') { writeFileSync(LOCK, JSON.stringify(now, null, 2) + '\n'); console.log('🔒 נעילה עודכנה:', Object.keys(now).join(', ')); process.exit(0); }
const lock = JSON.parse(readFileSync(LOCK, 'utf8'));
const bad = Object.keys(lock).filter(k => now[k] !== lock[k]);
if (bad.length) { console.error('⛔ הקוד המוגן של אנשי הקשר השתנה או נמחק:', bad.join(', ')); console.error('אסור לשנות בלי אישור מפורש של דקל. הבנייה נעצרה.'); process.exit(1); }
console.log('🔒 הקוד המוגן של אנשי הקשר תקין (' + Object.keys(lock).length + ' אזורים).');
