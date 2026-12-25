#!/usr/bin/env node
/**
 * Aplica decisiones de moderación REVISADAS MANUALMENTE en D1.
 * Solo ejecuta UPDATE estado = 'oculto' / 'aprobado' (borrado lógico reversible, NUNCA DELETE).
 *
 * Uso:
 *   node scripts/apply-moderation.mjs moderation-batches/decision-1.json --remote --dry-run
 *   node scripts/apply-moderation.mjs moderation-batches/decision-1.json --remote
 *   node scripts/apply-moderation.mjs moderation-batches/decision-1.json --remote --approve-rest moderation-batches/moderation-batch-1.json
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const SAFE_ID_RE = /^[A-Za-z0-9-]{8,64}$/;

function parseArgs(argv) {
  const args = {
    decisionFile: '',
    approveRestFile: '',
    mode: '--remote',
    db: 'mibuzon-db',
    dryRun: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--local' || a === '--remote') args.mode = a;
    else if (a === '--dry-run') args.dryRun = true;
    else if (a === '--db' && argv[i + 1]) args.db = argv[++i];
    else if (a === '--approve-rest' && argv[i + 1]) args.approveRestFile = argv[++i];
    else if (!args.decisionFile && !a.startsWith('--')) args.decisionFile = a;
  }
  return args;
}

function sqlEscape(id) {
  if (!SAFE_ID_RE.test(id)) {
    throw new Error(`ID inválido detectado: "${id}"`);
  }
  return `'${id}'`;
}

const args = parseArgs(process.argv.slice(2));
if (!args.decisionFile) {
  console.error(
    'Uso: node scripts/apply-moderation.mjs <decision.json> [--remote|--local] [--approve-rest <batch.json>] [--dry-run]'
  );
  process.exit(1);
}

const decisions = JSON.parse(fs.readFileSync(args.decisionFile, 'utf8'));
if (!Array.isArray(decisions)) {
  console.error('El archivo de decisiones debe ser un arreglo JSON.');
  process.exit(1);
}

const hideIds = new Set();
const statements = [];

for (const item of decisions) {
  if (!item || typeof item !== 'object') continue;
  const id = String(item.id ?? '').trim();
  const accion = String(item.accion ?? '').trim().toLowerCase();
  if (accion !== 'oculto') {
    throw new Error(`Acción no permitida para ID "${id}": "${accion}". Solo se admite "oculto".`);
  }
  const escaped = sqlEscape(id);
  hideIds.add(id);
  statements.push(`UPDATE messages SET estado = 'oculto' WHERE id = ${escaped};`);
}

if (args.approveRestFile) {
  const batch = JSON.parse(fs.readFileSync(args.approveRestFile, 'utf8'));
  if (!Array.isArray(batch)) {
    console.error('El archivo de lote (--approve-rest) debe ser un arreglo JSON.');
    process.exit(1);
  }
  for (const row of batch) {
    const id = String(row?.id ?? '').trim();
    if (!id || hideIds.has(id)) continue;
    const escaped = sqlEscape(id);
    statements.push(
      `UPDATE messages SET estado = 'aprobado' WHERE id = ${escaped} AND estado = 'pendiente';`
    );
  }
}

if (statements.length === 0) {
  console.log('No hay sentencias UPDATE para aplicar.');
  process.exit(0);
}

console.log(`Preparadas ${statements.length} sentencias UPDATE (${hideIds.size} ocultos).`);

if (args.dryRun) {
  console.log('--- DRY RUN (no se ejecutó nada en D1) ---');
  console.log(statements.join('\n'));
  process.exit(0);
}

const tmpSqlPath = path.join(os.tmpdir(), `mibuzon-mod-${Date.now()}.sql`);
fs.writeFileSync(tmpSqlPath, statements.join('\n') + '\n', 'utf8');

try {
  execFileSync('npx', ['wrangler', 'd1', 'execute', args.db, args.mode, '--file', tmpSqlPath], {
    stdio: 'inherit',
  });
  console.log('Moderación aplicada correctamente.');
} finally {
  fs.rmSync(tmpSqlPath, { force: true });
}
