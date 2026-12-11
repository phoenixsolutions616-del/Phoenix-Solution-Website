-- Phoenix Solutions admin dashboard (Cloudflare D1: phoenix-admin)
CREATE TABLE IF NOT EXISTS enquiries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT,
  contact_pref TEXT,
  services TEXT,
  property_type TEXT,
  role TEXT,
  postcode TEXT,
  timing TEXT,
  details TEXT,
  files TEXT NOT NULL DEFAULT '[]',      -- JSON: [{key,name,type,size}]
  email_sent INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'new',    -- new | replied | closed
  notes TEXT NOT NULL DEFAULT '',
  updated_at TEXT
);
CREATE INDEX IF NOT EXISTS enquiries_created ON enquiries(created_at DESC);
CREATE INDEX IF NOT EXISTS enquiries_status ON enquiries(status);

CREATE TABLE IF NOT EXISTS gallery (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'ev',   -- ev | solar | smart | maint
  area TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  full_key TEXT NOT NULL,
  thumb_key TEXT NOT NULL,
  width INTEGER, height INTEGER,
  sort INTEGER NOT NULL DEFAULT 0,
  visible INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS gallery_order ON gallery(visible, sort, id DESC);

CREATE TABLE IF NOT EXISTS login_codes (
  email TEXT PRIMARY KEY,
  code_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  sent_at INTEGER NOT NULL
);

-- Dashboard users. Owners come from the ADMIN_EMAILS setting (Rabih) and can add/remove admins.
CREATE TABLE IF NOT EXISTS admins (
  email TEXT PRIMARY KEY,
  name TEXT NOT NULL DEFAULT '',
  pass_hash TEXT,                        -- PBKDF2-SHA256, null until they set a password
  salt TEXT,
  added_by TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  failed INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER NOT NULL DEFAULT 0,
  last_login TEXT
);
