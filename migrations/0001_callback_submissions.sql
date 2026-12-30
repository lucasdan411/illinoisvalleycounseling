CREATE TABLE IF NOT EXISTS callback_submissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  office TEXT,
  interest TEXT,
  preferred_time TEXT,
  page TEXT,
  form_location TEXT,
  email_status TEXT NOT NULL DEFAULT 'pending' CHECK (email_status IN ('pending', 'sent', 'failed', 'skipped_spam')),
  email_error TEXT,
  client_ip TEXT
);

CREATE INDEX IF NOT EXISTS idx_callback_submissions_created ON callback_submissions(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_callback_submissions_email_status ON callback_submissions(email_status);