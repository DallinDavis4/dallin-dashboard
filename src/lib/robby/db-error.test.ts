import assert from "node:assert/strict";
import test from "node:test";
import { migrationWriteError } from "./db-error";

test("a missing Alpaca paper column is a 409 that names the migration", () => {
  const error = migrationWriteError({
    code: "PGRST204",
    message: "Could not find the 'occ_symbol' column of 'robby_ideas' in the schema cache",
  });
  assert.equal(error?.status, 409);
  assert.match(error?.message ?? "", /20261213120000_alpaca_paper\.sql/);
  assert.match(error?.message ?? "", /occ_symbol/);
});

test("the account check failure names the same migration", () => {
  const error = migrationWriteError({
    code: "23514",
    message: 'new row for relation "robby_ideas" violates check constraint "robby_ideas_account_check"',
  });
  assert.equal(error?.status, 409);
  assert.match(error?.message ?? "", /robby_ideas_account_check/);
  assert.match(error?.message ?? "", /20261213120000_alpaca_paper\.sql/);
  assert.match(error?.message ?? "", /20261213060000_robby\.sql/);
});

test("a missing table points at the Robby migration first", () => {
  const error = migrationWriteError({
    code: "42P01",
    message: 'relation "public.robby_ideas" does not exist',
  });
  assert.match(error?.message ?? "", /20261213060000_robby\.sql/);
});

test("unique violations and unknown errors stay unmapped", () => {
  assert.equal(migrationWriteError({ code: "23505", message: "duplicate key" }), null);
  assert.equal(migrationWriteError({ code: "08006", message: "connection failure" }), null);
});
