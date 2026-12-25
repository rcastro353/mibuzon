-- Migración 0003: guardar clave privada de respaldo (solo lectura interna admin en D1, nunca expuesta por API)
ALTER TABLE boards ADD COLUMN private_key TEXT NOT NULL DEFAULT '';
