import type { DatabaseSync } from 'node:sqlite';

/** Tudo o que `fn` grava, ou nada se ela lançar. Não pode ser chamada dentro de outra transação. */
export function emTransacao<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch { /* transação já desfeita */ }
    throw e;
  }
}
