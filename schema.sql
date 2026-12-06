-- לא חובה: הטבלאות נוצרות לבד בבקשה הראשונה. אפשר להריץ ידנית:
-- npx wrangler d1 execute seating-db --remote --file=schema.sql
CREATE TABLE IF NOT EXISTS events(id TEXT PRIMARY KEY, owner TEXT NOT NULL, name TEXT, data TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, created INTEGER, updated INTEGER, updated_by TEXT, people INTEGER DEFAULT 0, tables INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS members(event_id TEXT NOT NULL, email TEXT NOT NULL, added_by TEXT, added INTEGER, PRIMARY KEY(event_id, email));
CREATE TABLE IF NOT EXISTS log(id INTEGER PRIMARY KEY AUTOINCREMENT, event_id TEXT NOT NULL, t INTEGER, by TEXT, msg TEXT);
CREATE INDEX IF NOT EXISTS log_ev ON log(event_id, id);
CREATE INDEX IF NOT EXISTS mem_email ON members(email);
