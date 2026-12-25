/**
 * Purga automática diaria ejecutada por Cron Trigger (0 9 * * *).
 * Elimina todos los buzones y cartas a partir de PURGE_AT (2027-01-31T06:00:00Z).
 */
export async function purgeIfDue(env, nowMs = Date.now()) {
  const purgeAtRaw = env?.PURGE_AT || '2027-01-31T06:00:00Z';
  const purgeAtMs = Date.parse(purgeAtRaw);
  if (!Number.isFinite(purgeAtMs) || nowMs < purgeAtMs) {
    return { purged: false, purgeAt: purgeAtRaw };
  }

  await env.DB.batch([
    env.DB.prepare('DELETE FROM messages'),
    env.DB.prepare('DELETE FROM boards'),
  ]);

  return { purged: true, purgeAt: purgeAtRaw };
}
