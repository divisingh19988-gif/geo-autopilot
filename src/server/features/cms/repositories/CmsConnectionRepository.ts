import { eq } from "drizzle-orm";
import { db } from "@/db";
import { cmsConnections } from "@/db/schema";

export type CmsConnectionRow = typeof cmsConnections.$inferSelect;

async function getByProjectId(
  projectId: string,
): Promise<CmsConnectionRow | null> {
  const rows = await db
    .select()
    .from(cmsConnections)
    .where(eq(cmsConnections.projectId, projectId))
    .limit(1);
  return rows[0] ?? null;
}

/** Saving a connection replaces the project's previous one. */
async function upsert(input: {
  projectId: string;
  organizationId: string;
  provider: CmsConnectionRow["provider"];
  baseUrl: string;
  credentials: string;
  siteId: string | null;
  collectionId: string | null;
  defaultAuthor: string | null;
  defaultCategory: string | null;
  supportsSchema: boolean;
  supportsMeta: boolean;
  supportsTables: boolean;
  createdByUserId: string;
}): Promise<CmsConnectionRow> {
  const now = new Date().toISOString();
  const values = {
    ...input,
    lastVerifiedAt: now,
    lastVerifyError: null,
    updatedAt: now,
  };
  const [row] = await db
    .insert(cmsConnections)
    .values({ id: crypto.randomUUID(), ...values })
    .onConflictDoUpdate({ target: cmsConnections.projectId, set: values })
    .returning();
  if (!row) throw new Error("Failed to save the CMS connection");
  return row;
}

async function recordVerifyError(projectId: string, message: string) {
  await db
    .update(cmsConnections)
    .set({ lastVerifyError: message, updatedAt: new Date().toISOString() })
    .where(eq(cmsConnections.projectId, projectId));
}

async function deleteByProjectId(projectId: string): Promise<void> {
  await db
    .delete(cmsConnections)
    .where(eq(cmsConnections.projectId, projectId));
}

export const CmsConnectionRepository = {
  getByProjectId,
  upsert,
  recordVerifyError,
  deleteByProjectId,
};
