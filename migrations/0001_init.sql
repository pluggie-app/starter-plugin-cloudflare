-- Reviews and the events already handled; every row and query carries environment_id.
CREATE TABLE reviews (
  environment_id TEXT NOT NULL,
  id TEXT NOT NULL,
  subject TEXT NOT NULL,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  body TEXT NOT NULL,
  author TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'approved')),
  created_at TEXT NOT NULL,
  approved_at TEXT,
  PRIMARY KEY (environment_id, id)
);

CREATE INDEX reviews_by_status ON reviews (environment_id, status, created_at DESC);

CREATE TABLE processed_events (
  environment_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  type TEXT NOT NULL,
  received_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (environment_id, event_id)
);
