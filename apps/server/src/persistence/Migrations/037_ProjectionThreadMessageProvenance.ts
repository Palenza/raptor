import * as SqlClient from "effect/unstable/sql/SqlClient";
import * as Effect from "effect/Effect";

/**
 * Per-answer provenance: which model wrote it, on which account.
 *
 * Nullable and unbackfilled — messages projected before this migration have
 * no recorded provenance, and inventing one from today's thread selection
 * would attribute past answers to whatever is selected now.
 */
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  const columns = yield* sql<{ readonly name: string }>`
    PRAGMA table_info(projection_thread_messages)
  `;

  if (!columns.some((column) => column.name === "model")) {
    yield* sql`
      ALTER TABLE projection_thread_messages
      ADD COLUMN model TEXT
    `;
  }

  if (!columns.some((column) => column.name === "provider_instance_id")) {
    yield* sql`
      ALTER TABLE projection_thread_messages
      ADD COLUMN provider_instance_id TEXT
    `;
  }
});
