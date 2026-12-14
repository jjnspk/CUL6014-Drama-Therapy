import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  char,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  smallint,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    code: varchar("code", { length: 8 }).notNull().unique(),
    title: varchar("title", { length: 60 }).notNull(),
    status: varchar("status", { length: 12 })
      .$type<"collecting" | "revealed" | "closed">()
      .notNull()
      .default("collecting"),
    questionSetId: varchar("question_set_id", { length: 16 }).notNull().default("v1"),
    version: integer("version").notNull().default(0),
    createdAt: ts("created_at").notNull().defaultNow(),
    /** 자동 공개 예정 시각. 타이머가 없으면 null */
    revealAt: ts("reveal_at"),
    revealedAt: ts("revealed_at"),
    closedAt: ts("closed_at"),
  },
  (t) => [check("sessions_status_check", sql`${t.status} IN ('collecting','revealed','closed')`)],
);

export const matchRuns = pgTable(
  "match_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    kind: varchar("kind", { length: 10 }).$type<"preview" | "late">().notNull(),
    participantSetHash: char("participant_set_hash", { length: 64 }).notNull(),
    groups: jsonb("groups").$type<string[][]>().notNull(),
    stats: jsonb("stats").$type<{ avg: number; min: number; count: number }>().notNull(),
    algorithmVersion: varchar("algorithm_version", { length: 32 }).notNull(),
    seed: bigint("seed", { mode: "number" }).notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
    publishedAt: ts("published_at"),
  },
  (t) => [
    check("match_runs_kind_check", sql`${t.kind} IN ('preview','late')`),
    index("match_runs_session_idx").on(t.sessionId, t.createdAt),
  ],
);

export const matchGroups = pgTable(
  "match_groups",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    runId: uuid("run_id")
      .notNull()
      .references(() => matchRuns.id, { onDelete: "cascade" }),
    score: smallint("score").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("match_groups_session_idx").on(t.sessionId)],
);

export const participants = pgTable(
  "participants",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 20 }).notNull(),
    clue: varchar("clue", { length: 40 }).notNull().default(""),
    answers: varchar("answers", { length: 32 }),
    typeKey: varchar("type_key", { length: 8 }),
    tokenHash: char("token_hash", { length: 64 }).notNull(),
    groupId: uuid("group_id").references(() => matchGroups.id, { onDelete: "set null" }),
    isFake: boolean("is_fake").notNull().default(false),
    submittedAt: ts("submitted_at"),
    foundAt: ts("found_at"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("participants_session_idx").on(t.sessionId),
    index("participants_group_idx").on(t.groupId),
    uniqueIndex("participants_token_idx").on(t.tokenHash),
  ],
);

export const schema = { sessions, matchRuns, matchGroups, participants };
export type SessionRow = typeof sessions.$inferSelect;
export type ParticipantRow = typeof participants.$inferSelect;
