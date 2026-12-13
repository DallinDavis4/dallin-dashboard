import { RobbyError } from "./errors";

const PAPER_MIGRATION = "supabase/migrations/20261213120000_alpaca_paper.sql";
const ROBBY_MIGRATION = "supabase/migrations/20261213060000_robby.sql";

/**
 * Turns a Postgres or PostgREST schema rejection into an API error.
 * Unique violations stay untouched so the caller can keep its own duplicate-key message.
 */
export function migrationWriteError(error: { message?: string; code?: string }): RobbyError | null {
  const code = error.code ?? "";
  const message = (error.message ?? "").slice(0, 400);
  if (code === "23505") return null;

  const missingTable = code === "42P01" || /relation ["']?public\.robby_/i.test(message);
  if (missingTable) {
    return new RobbyError(
      `The Robby tables are missing. Apply ${ROBBY_MIGRATION}, then ${PAPER_MIGRATION}, in the Supabase SQL editor. Deploy does not apply them.`,
      409,
    );
  }

  const missingColumn =
    code === "PGRST204" ||
    code === "42703" ||
    /schema cache/i.test(message) ||
    /could not find the ['"][^'"]+['"] column/i.test(message);
  const check = code === "23514" || /check constraint/i.test(message);
  if (!missingColumn && !check) return null;

  const constraint = /constraint ["']([^"']+)["']/.exec(message)?.[1];
  const column = /['"]([A-Za-z0-9_]+)['"] column/.exec(message)?.[1];
  const detail = constraint ? ` Constraint: ${constraint}.` : column ? ` Column: ${column}.` : "";
  return new RobbyError(
    `The database rejected this write.${detail} Apply ${PAPER_MIGRATION} in the Supabase SQL editor. ${ROBBY_MIGRATION} must already be applied. Deploy does not apply migrations.`,
    409,
  );
}
