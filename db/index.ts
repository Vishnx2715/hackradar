import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema.js";
import { SUPABASE_ROOT_CA } from "./supabase-ca.js";

function connect() {
  const address = process.env.DATABASE_URL;
  if (!address) throw new Error("DATABASE_URL missing");
  const url = new URL(address);
  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    !url.username ||
    !url.password
  )
    throw new Error("Invalid database URL");
  // Use the Supabase transaction pooler. Supply parameters separately so URL SSL options cannot override certificate checks.
  const ca =
    process.env.SUPABASE_DB_CA?.replace(/\\n/g, "\n") || SUPABASE_ROOT_CA;
  const pool = new pg.Pool({
    host: url.hostname,
    port: Number(url.port || 5432),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: decodeURIComponent(url.pathname.slice(1)) || "postgres",
    ssl: { rejectUnauthorized: true, ca },
    max: 2,
    idleTimeoutMillis: 5000,
    connectionTimeoutMillis: 8000,
    allowExitOnIdle: true,
    query_timeout: 12000,
  });
  pool.on("error", () => console.error("Database connection interrupted"));
  return drizzle(pool, { schema });
}
let database: ReturnType<typeof connect> | undefined;
export function getDb() {
  return (database ??= connect());
}

// Used only by the Node development launcher and offline tests. Never a hosted fallback.
export function useLocalDatabase(db: ReturnType<typeof connect>) {
  if (process.env.VERCEL || process.env.NODE_ENV === "production" || database)
    throw Error("Local adapter unavailable");
  database = db;
}
