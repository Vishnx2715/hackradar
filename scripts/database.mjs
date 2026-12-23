import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { readFile } from "node:fs/promises";
import { useLocalDatabase } from "../db/index.ts";
import * as schema from "../db/schema.ts";
export async function localDb(path) {
  const client = new PGlite(path);
  await client.exec(
    await readFile("supabase/migrations/001_hackradar.sql", "utf8"),
  );
  await client.exec(
    await readFile("supabase/migrations/002_phase01b_rbac.sql", "utf8"),
  );
  useLocalDatabase(drizzle(client, { schema }));
  return client;
}
