import postgres from "postgres";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import * as schema from "@db/schema";
import { env } from "./env";

export type Database = PostgresJsDatabase<typeof schema>;
export type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
export type DbOrTx = Database | Tx;

const globalForDb = globalThis as unknown as {
  sql?: postgres.Sql;
  db?: Database;
};

export function sql(): postgres.Sql {
  if (!globalForDb.sql) {
    globalForDb.sql = postgres(env().DATABASE_URL, { max: 10, idle_timeout: 30 });
  }
  return globalForDb.sql;
}

export function db(): Database {
  if (!globalForDb.db) {
    globalForDb.db = drizzle(sql(), { schema });
  }
  return globalForDb.db;
}
