import { eq } from "drizzle-orm";
import { db } from "@/db";
import { autopilotState } from "@/db/schema";

const STATE_ID = 1;

export type AutopilotStateRow = typeof autopilotState.$inferSelect;

async function get(): Promise<AutopilotStateRow | null> {
  const rows = await db
    .select()
    .from(autopilotState)
    .where(eq(autopilotState.id, STATE_ID))
    .limit(1);
  return rows[0] ?? null;
}

async function update(values: Partial<Omit<AutopilotStateRow, "id">>) {
  await db
    .insert(autopilotState)
    .values({ id: STATE_ID, ...values })
    .onConflictDoUpdate({ target: autopilotState.id, set: values });
}

export const AutopilotStateRepository = { get, update };
