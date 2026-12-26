import { config } from '../config.js';
import { PostgresDatabase } from './postgres.js';
import { SqliteDatabase } from './sqlite.js';
import type { Database } from './types.js';

export type { Database } from './types.js';

export function createDatabase(options?: { sqlitePath?: string; databaseUrl?: string }): Database {
  const dbUrl = options?.databaseUrl ?? config.databaseUrl;
  if (dbUrl && (dbUrl.startsWith('postgres://') || dbUrl.startsWith('postgresql://'))) {
    return new PostgresDatabase(dbUrl);
  }
  return new SqliteDatabase(options?.sqlitePath ?? config.sqlitePath);
}
