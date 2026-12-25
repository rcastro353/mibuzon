-- Migración 0002: ampliar límites CHECK de buzon_id y carta_id a 1..50 preservando todos los datos
PRAGMA foreign_keys = OFF;

CREATE TABLE boards_new (
  slug TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL,
  dueno_nombre TEXT NOT NULL,
  nombre_negocio TEXT NOT NULL,
  logo_data TEXT NOT NULL DEFAULT '',
  logo_forma TEXT NOT NULL DEFAULT 'circulo' CHECK (logo_forma IN ('cuadro', 'circulo', 'rectangulo')),
  color_hex TEXT NOT NULL DEFAULT '#FFFFFF',
  buzon_id INTEGER NOT NULL DEFAULT 1 CHECK (buzon_id BETWEEN 1 AND 50),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

INSERT INTO boards_new (slug, token_hash, dueno_nombre, nombre_negocio, logo_data, logo_forma, color_hex, buzon_id, created_at)
SELECT slug, token_hash, dueno_nombre, nombre_negocio, logo_data, logo_forma, color_hex, buzon_id, created_at
FROM boards;

CREATE TABLE messages_backup (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL,
  autor TEXT NOT NULL,
  texto TEXT NOT NULL,
  carta_id INTEGER NOT NULL DEFAULT 1,
  estado TEXT NOT NULL DEFAULT 'pendiente',
  ip_hash TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

INSERT INTO messages_backup (id, slug, autor, texto, carta_id, estado, ip_hash, created_at)
SELECT id, slug, autor, texto, carta_id, estado, ip_hash, created_at
FROM messages;

DROP TABLE messages;
DROP TABLE boards;

ALTER TABLE boards_new RENAME TO boards;

CREATE TABLE messages (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL REFERENCES boards(slug) ON DELETE CASCADE,
  autor TEXT NOT NULL,
  texto TEXT NOT NULL,
  carta_id INTEGER NOT NULL DEFAULT 1 CHECK (carta_id BETWEEN 1 AND 50),
  estado TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'aprobado', 'oculto')),
  ip_hash TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

INSERT INTO messages (id, slug, autor, texto, carta_id, estado, ip_hash, created_at)
SELECT id, slug, autor, texto, carta_id, estado, ip_hash, created_at
FROM messages_backup;

DROP TABLE messages_backup;

CREATE INDEX IF NOT EXISTS idx_messages_slug_estado ON messages(slug, estado, created_at);
CREATE INDEX IF NOT EXISTS idx_messages_rate ON messages(slug, ip_hash, created_at);
CREATE INDEX IF NOT EXISTS idx_messages_ip_time ON messages(ip_hash, created_at);

PRAGMA foreign_keys = ON;
