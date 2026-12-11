-- Google Drive backups + Google connection settings
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
ALTER TABLE enquiries ADD COLUMN drive TEXT;      -- JSON: {folder, doc, files:{kvKey: driveId}}
ALTER TABLE enquiries ADD COLUMN drive_at TEXT;   -- created_at/updated_at value last copied to Drive
ALTER TABLE gallery ADD COLUMN drive_id TEXT;     -- Drive copy of the full-size photo
