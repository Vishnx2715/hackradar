import { pgSchema, bigint, text, integer } from "drizzle-orm/pg-core";
const hr = pgSchema("hackradar");

export const boards = hr.table("boards", {
  id: text("id").primaryKey(),
  revision: bigint("revision", { mode: "number" }).notNull(),
  payload: text("payload").notNull(),
});

export const users = hr.table("users", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  name: text("name").notNull().default(""),
  role: text("role").notNull().default(""),
  college: text("college").notNull().default(""),
  team: text("team").notNull().default(""),
  passwordHash: text("password_hash").notNull(),
  createdAt: text("created_at").notNull(),
});

export const sessions = hr.table("sessions", {
  tokenHash: text("token_hash").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
  createdAt: text("created_at").notNull(),
});

export const reviewers = hr.table("reviewers", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
});

export const rateLimits = hr.table("rate_limits", {
  bucket: text("bucket").primaryKey(),
  hits: integer("hits").notNull(),
  expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
});
