import { z } from "zod";
import { openSecret, sealSecret } from "@/server/features/autopilot/secrets";
import { AppError } from "@/server/lib/errors";
import { createCmsAdapter } from "../adapters";
import {
  CmsError,
  type CmsAdapter,
  type CmsCapabilities,
  type CmsConnectionConfig,
  type CmsCredentials,
} from "../adapters/types";
import { createCmsFetch } from "../cmsFetch";
import {
  CmsConnectionRepository,
  type CmsConnectionRow,
} from "../repositories/CmsConnectionRepository";

export const cmsConnectInputSchema = z.discriminatedUnion("provider", [
  z.object({
    provider: z.literal("wordpress"),
    baseUrl: z.string().min(1),
    username: z.string().min(1),
    applicationPassword: z.string().min(1),
    defaultCategory: z.string().optional(),
  }),
  z.object({
    provider: z.literal("ghost"),
    baseUrl: z.string().min(1),
    adminApiKey: z
      .string()
      .regex(
        /^[a-f0-9]+:[a-f0-9]+$/i,
        "Use the Admin API key, in the form id:secret.",
      ),
  }),
  z.object({
    provider: z.literal("webflow"),
    apiToken: z.string().min(1),
    siteId: z.string().min(1),
    collectionId: z.string().min(1),
  }),
]);
export type CmsConnectInput = z.infer<typeof cmsConnectInputSchema>;

const WEBFLOW_API = "https://api.webflow.com";

const storedCredentialsSchema = z.discriminatedUnion("provider", [
  z.object({
    provider: z.literal("wordpress"),
    username: z.string(),
    applicationPassword: z.string(),
  }),
  z.object({ provider: z.literal("ghost"), adminApiKey: z.string() }),
  z.object({ provider: z.literal("webflow"), apiToken: z.string() }),
]);

function originOf(raw: string): string {
  const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    return new URL(withScheme).origin;
  } catch {
    throw new AppError(
      "VALIDATION_ERROR",
      "Enter the site's address, like https://example.com.",
    );
  }
}

function credentialsOf(input: CmsConnectInput): CmsCredentials {
  switch (input.provider) {
    case "wordpress":
      return {
        provider: "wordpress",
        username: input.username,
        applicationPassword: input.applicationPassword.replaceAll(" ", ""),
      };
    case "ghost":
      return { provider: "ghost", adminApiKey: input.adminApiKey };
    case "webflow":
      return { provider: "webflow", apiToken: input.apiToken };
  }
}

function configOf(input: CmsConnectInput): CmsConnectionConfig {
  return {
    baseUrl:
      input.provider === "webflow" ? WEBFLOW_API : originOf(input.baseUrl),
    credentials: credentialsOf(input),
    siteId: input.provider === "webflow" ? input.siteId : null,
    collectionId: input.provider === "webflow" ? input.collectionId : null,
    defaultCategory:
      input.provider === "wordpress" ? (input.defaultCategory ?? null) : null,
  };
}

function asUserError(error: unknown): never {
  if (error instanceof CmsError)
    throw new AppError("VALIDATION_ERROR", error.message);
  throw error;
}

/**
 * Verifies the credentials against the CMS first, so only a connection that
 * works is ever saved, then stores it with the credentials encrypted.
 */
async function connect(input: {
  projectId: string;
  organizationId: string;
  userId: string;
  connection: CmsConnectInput;
}): Promise<{ capabilities: CmsCapabilities }> {
  const config = configOf(input.connection);
  const adapter = createCmsAdapter(config, await createCmsFetch());
  const capabilities = await adapter.verify().catch(asUserError);
  await CmsConnectionRepository.upsert({
    projectId: input.projectId,
    organizationId: input.organizationId,
    provider: input.connection.provider,
    baseUrl: config.baseUrl,
    credentials: await sealSecret(JSON.stringify(config.credentials)),
    siteId: config.siteId ?? null,
    collectionId: config.collectionId ?? null,
    defaultAuthor: null,
    defaultCategory: config.defaultCategory ?? null,
    supportsSchema: capabilities.supportsSchema,
    supportsMeta: capabilities.supportsMeta,
    supportsTables: capabilities.supportsTables,
    createdByUserId: input.userId,
  });
  return { capabilities };
}

async function configFromRow(
  row: CmsConnectionRow,
): Promise<CmsConnectionConfig> {
  const credentials: CmsCredentials = storedCredentialsSchema.parse(
    JSON.parse(await openSecret(row.credentials)),
  );
  return {
    baseUrl: row.baseUrl,
    credentials,
    siteId: row.siteId,
    collectionId: row.collectionId,
    defaultAuthor: row.defaultAuthor,
    defaultCategory: row.defaultCategory,
  };
}

/** The project's adapter and saved capabilities, or null without a connection. */
async function adapterFor(
  projectId: string,
): Promise<{ adapter: CmsAdapter; row: CmsConnectionRow } | null> {
  const row = await CmsConnectionRepository.getByProjectId(projectId);
  if (!row) return null;
  return {
    adapter: createCmsAdapter(await configFromRow(row), await createCmsFetch()),
    row,
  };
}

/** Re-checks a saved connection and records the result. */
async function reverify(projectId: string) {
  const loaded = await adapterFor(projectId);
  if (!loaded) throw new AppError("NOT_FOUND", "No CMS is connected.");
  try {
    const capabilities = await loaded.adapter.verify();
    await CmsConnectionRepository.upsert({
      ...loaded.row,
      supportsSchema: capabilities.supportsSchema,
      supportsMeta: capabilities.supportsMeta,
      supportsTables: capabilities.supportsTables,
    });
    return { ok: true as const, capabilities };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await CmsConnectionRepository.recordVerifyError(projectId, message);
    return { ok: false as const, error: message };
  }
}

/** The connection without credentials, for the settings screen and MCP. */
async function getView(projectId: string) {
  const row = await CmsConnectionRepository.getByProjectId(projectId);
  if (!row) return null;
  return {
    provider: row.provider,
    baseUrl: row.baseUrl,
    collectionId: row.collectionId,
    supportsSchema: row.supportsSchema,
    supportsMeta: row.supportsMeta,
    supportsTables: row.supportsTables,
    lastVerifiedAt: row.lastVerifiedAt,
    lastVerifyError: row.lastVerifyError,
  };
}

export const CmsService = {
  connect,
  reverify,
  adapterFor,
  getView,
  disconnect: CmsConnectionRepository.deleteByProjectId,
};
