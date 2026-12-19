import { readFile } from "node:fs/promises";
import { getDb } from "../db/index.ts";
import { parseBackup, insertBackup } from "./transfer.mjs";
const [file, owner, mode] = process.argv.slice(2);
if (!file || !owner || (mode && mode !== "--apply"))
  throw Error("Usage: npm run db:import -- <file> <user-uuid> [--apply]");
try {
  const backup = parseBackup(await readFile(file, "utf8"), owner);
  console.log(
    "Validated one account" +
      (backup.board ? " and private board." : " without a private board."),
  );
  if (!mode) console.log("Check only. No writes.");
  else {
    if (!process.env.DATABASE_URL) throw Error();
    const db = getDb();
    try {
      await insertBackup(db, backup);
      console.log("Account transfer committed.");
    } finally {
      await db.$client.end();
    }
  }
} catch {
  console.error(
    "Transfer failed. Check file format, verified owner ID, database access and existing accounts. Private details omitted.",
  );
  process.exitCode = 1;
}
