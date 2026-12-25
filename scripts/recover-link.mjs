#!/usr/bin/env node
/**
 * Herramienta interna de administrador para recuperar el link privado de cualquier buzón en D1.
 *
 * Uso:
 *   node scripts/recover-link.mjs                # lista los últimos 20 buzones
 *   node scripts/recover-link.mjs focuz          # busca por slug, dueño o nombre de negocio
 *   node scripts/recover-link.mjs gley --local   # consulta D1 local
 */

import { execFileSync } from 'node:child_process';

const DEFAULT_ORIGIN = 'https://mibuzon.revista-backend.workers.dev';
const DEFAULT_DB = 'mibuzon-db';

function parseArgs(argv) {
  const args = {
    query: '',
    mode: '--remote',
    db: DEFAULT_DB,
    origin: DEFAULT_ORIGIN,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--local' || a === '--remote') args.mode = a;
    else if (a === '--db' && argv[i + 1]) args.db = argv[++i];
    else if (a === '--origin' && argv[i + 1]) args.origin = argv[++i].replace(/\/+$/g, '');
    else if (!a.startsWith('--') && !args.query) args.query = a;
  }
  return args;
}

function escapeSqlLike(str) {
  return String(str).replace(/'/g, "''").replace(/[%_\\]/g, '\\$&');
}

const args = parseArgs(process.argv.slice(2));
const sql = args.query
  ? `SELECT slug, dueno_nombre, nombre_negocio, private_key, created_at FROM boards WHERE slug LIKE '%${escapeSqlLike(args.query)}%' ESCAPE '\\' OR dueno_nombre LIKE '%${escapeSqlLike(args.query)}%' ESCAPE '\\' OR nombre_negocio LIKE '%${escapeSqlLike(args.query)}%' ESCAPE '\\' ORDER BY created_at DESC LIMIT 20;`
  : 'SELECT slug, dueno_nombre, nombre_negocio, private_key, created_at FROM boards ORDER BY created_at DESC LIMIT 20;';

const raw = execFileSync(
  'npx',
  ['wrangler', 'd1', 'execute', args.db, args.mode, '--json', '--command', sql],
  { encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 }
);

const parsed = JSON.parse(raw);
const rows = Array.isArray(parsed) && parsed[0]?.results ? parsed[0].results : [];

if (rows.length === 0) {
  console.log('No se encontraron buzones que coincidan.');
  process.exit(0);
}

for (const row of rows) {
  console.log(`\n${row.nombre_negocio} (dueño: ${row.dueno_nombre}) — ${row.created_at}`);
  console.log(`  Público: ${args.origin}/${row.slug}`);
  if (row.private_key) {
    console.log(`  Privado: ${args.origin}/${row.slug}?k=${encodeURIComponent(row.private_key)}`);
  } else {
    console.log('  Privado: (no registrado — buzón creado antes de la migración 0003)');
  }
}
console.log('');
