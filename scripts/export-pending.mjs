#!/usr/bin/env node
/**
 * Exporta en modo SOLO LECTURA los mensajes con estado = 'pendiente'
 * en lotes de 100 para revisión manual / IA offline la noche del 30 de diciembre.
 *
 * No incluye tokens, IPs ni nombres de negocios.
 *
 * Uso:
 *   node scripts/export-pending.mjs --remote
 *   node scripts/export-pending.mjs --local
 *   node scripts/export-pending.mjs --db mibuzon-db --out moderation-batches --batch-size 100
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

function parseArgs(argv) {
  const args = {
    mode: '--remote',
    db: 'mibuzon-db',
    out: 'moderation-batches',
    batchSize: 100,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--local' || a === '--remote') args.mode = a;
    else if (a === '--db' && argv[i + 1]) args.db = argv[++i];
    else if (a === '--out' && argv[i + 1]) args.out = argv[++i];
    else if (a === '--batch-size' && argv[i + 1]) {
      args.batchSize = Math.max(1, Number.parseInt(argv[++i], 10) || 100);
    }
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
const sql =
  "SELECT id, autor, texto FROM messages WHERE estado = 'pendiente' ORDER BY created_at ASC;";

let raw;
try {
  raw = execFileSync(
    'npx',
    ['wrangler', 'd1', 'execute', args.db, args.mode, '--json', '--command', sql],
    { encoding: 'utf8', maxBuffer: 50 * 1024 * 1024 }
  );
} catch (err) {
  console.error('Error ejecutando wrangler d1 execute:', err.message);
  process.exit(1);
}

let parsed;
try {
  parsed = JSON.parse(raw);
} catch {
  console.error('La salida de wrangler no es JSON válido:\n', raw.slice(0, 500));
  process.exit(1);
}

const rows = Array.isArray(parsed) && parsed[0]?.results ? parsed[0].results : [];
const sanitized = rows.map((r) => ({
  id: String(r.id),
  autor: String(r.autor ?? ''),
  texto: String(r.texto ?? ''),
}));

fs.mkdirSync(args.out, { recursive: true });

if (sanitized.length === 0) {
  console.log('No hay mensajes pendientes por exportar.');
  process.exit(0);
}

let batchIndex = 0;
for (let i = 0; i < sanitized.length; i += args.batchSize) {
  batchIndex++;
  const slice = sanitized.slice(i, i + args.batchSize);
  const filePath = path.join(args.out, `moderation-batch-${batchIndex}.json`);
  fs.writeFileSync(filePath, JSON.stringify(slice, null, 2) + '\n', 'utf8');
  console.log(`Exportado lote ${batchIndex}: ${slice.length} mensajes -> ${filePath}`);
}

console.log(`Listo. Total exportado: ${sanitized.length} mensajes en ${batchIndex} lote(s).`);
console.log('Siguiente paso: revisa cada lote usando scripts/MODERATION_PROMPT.md');
