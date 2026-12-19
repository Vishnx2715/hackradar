// Offline data reader only. Never execute SQL or import sessions, grants or the shared board.
import { z } from "zod";
import { boards, users } from "../db/schema.ts";
import { schema, invalid, hasDuplicate } from "../app/data.ts";
import { upgrade } from "../app/catalog.ts";
const row = z.object({
  id: z.string().uuid(),
  email: z.string().trim().email().max(254).toLowerCase(),
  name: z.string().max(100),
  role: z.string().max(80),
  college: z.string().max(140),
  team: z.string().max(80),
  created_at: z.string().datetime(),
  password_hash: z
    .string()
    .regex(/^pbkdf2\$(100000|600000)\$[a-f0-9]{32}\$[a-f0-9]{64}$/),
  board_id: z.string().nullable(),
  payload: z.string().nullable(),
});
export function parseBackup(raw, expectedId) {
  const json = JSON.parse(raw.replace(/^\uFEFF/, ""));
  if (
    !Array.isArray(json) ||
    json.length !== 1 ||
    json[0].success === false ||
    json[0].results?.length !== 1
  )
    throw Error("Expected one D1 query with one selected user.");
  const {
    id,
    name,
    email,
    team,
    college,
    role,
    created_at,
    password_hash,
    board_id,
    payload,
  } = row.parse(json[0].results[0]);
  if (
    id !== expectedId ||
    ((board_id !== null || payload !== null) &&
      (board_id !== "user:" + id || !payload))
  )
    throw Error("Ownership mismatch.");
  const user = {
    id,
    name,
    email,
    team,
    college,
    role,
    createdAt: created_at,
    passwordHash: password_hash,
  };
  let board;
  if (payload) {
    const parsed = upgrade(schema.parse(JSON.parse(payload)));
    const eventIds = new Set(parsed.events.map((e) => e.id));
    if (
      parsed.events.some((e) => invalid(e)) ||
      hasDuplicate(parsed.events) ||
      eventIds.size !== parsed.events.length ||
      parsed.projects.some((p) => !eventIds.has(p.eventId)) ||
      new Set(parsed.projects.map((p) => p.eventId)).size !==
        parsed.projects.length
    )
      throw Error("Invalid board.");
    board = { id: board_id, revision: 1, payload: JSON.stringify(parsed) };
    if (Buffer.byteLength(board.payload) > 1400000)
      throw Error("Board too large.");
  }
  return { user, board };
}
export async function insertBackup(db, { user, board }) {
  await db.transaction(async (tx) => {
    await tx.insert(users).values(user);
    if (board) await tx.insert(boards).values(board);
  });
}
