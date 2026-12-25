-- Esquema D1 para Mi Buzón (sin tabla de visitas para proteger cuota gratuita)
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS boards (
  slug TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL,
  private_key TEXT NOT NULL DEFAULT '',
  dueno_nombre TEXT NOT NULL,
  nombre_negocio TEXT NOT NULL,
  logo_data TEXT NOT NULL DEFAULT '',
  logo_forma TEXT NOT NULL DEFAULT 'circulo' CHECK (logo_forma IN ('cuadro', 'circulo', 'rectangulo')),
  color_hex TEXT NOT NULL DEFAULT '#FFFFFF',
  buzon_id INTEGER NOT NULL DEFAULT 1 CHECK (buzon_id BETWEEN 1 AND 50),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL REFERENCES boards(slug) ON DELETE CASCADE,
  autor TEXT NOT NULL,
  texto TEXT NOT NULL,
  carta_id INTEGER NOT NULL DEFAULT 1 CHECK (carta_id BETWEEN 1 AND 50),
  estado TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'aprobado', 'oculto')),
  ip_hash TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_messages_slug_estado ON messages(slug, estado, created_at);
CREATE INDEX IF NOT EXISTS idx_messages_rate ON messages(slug, ip_hash, created_at);
CREATE INDEX IF NOT EXISTS idx_messages_ip_time ON messages(ip_hash, created_at);
