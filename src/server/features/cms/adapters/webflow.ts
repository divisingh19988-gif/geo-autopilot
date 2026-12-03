import { z } from "zod";
import { slugify, webflowSafeHtml } from "./html";
import { cmsRequest, isGone } from "./request";
import {
  CmsError,
  type CmsAdapter,
  type CmsConnectionConfig,
  type CmsDraft,
  type CmsPostRef,
} from "./types";

const API = "https://api.webflow.com/v2";
const BODY_SLUGS = ["post-body", "body", "content"];
const META_HINTS = ["meta", "description", "summary", "excerpt"];
const SCHEMA_HINTS = ["schema", "json-ld", "jsonld"];

const fieldSchema = z.object({
  slug: z.string(),
  type: z.string(),
  displayName: z.string(),
  isRequired: z.boolean().default(false),
});
type WebflowField = z.infer<typeof fieldSchema>;

const collectionSchema = z.object({
  displayName: z.string(),
  fields: z.array(fieldSchema),
});

const itemSchema = z.object({
  id: z.string(),
  isDraft: z.boolean().optional(),
  lastPublished: z.string().nullish(),
});

interface FieldMapping {
  body: string;
  meta: string | null;
  schema: string | null;
}

function itemPath(itemId: string): string {
  return `/items/${encodeURIComponent(itemId)}`;
}

// Webflow items have no public URL or editor link until the site template
// and Designer are involved, so both stay null.
function toRef(item: { id: string }): CmsPostRef {
  return { postId: item.id, url: null, editUrl: null };
}

function plainTextField(fields: WebflowField[], hints: string[]) {
  return fields.find(
    (field) =>
      field.type === "PlainText" &&
      hints.some((hint) => field.slug.toLowerCase().includes(hint)),
  );
}

export function createWebflowAdapter(
  config: CmsConnectionConfig,
  credentials: { apiToken: string },
  fetchImpl: typeof fetch,
): CmsAdapter {
  let mapping: FieldMapping | null = null;

  function collectionUrl(): string {
    if (!config.collectionId) {
      throw new CmsError(
        "Webflow needs the CMS collection that holds your posts. Pick the collection and save the connection again.",
        { retryable: false },
      );
    }
    return `${API}/collections/${encodeURIComponent(config.collectionId)}`;
  }

  function request<T>(
    path: string,
    schema: z.ZodType<T>,
    init: { method?: string; body?: unknown; notFound?: string } = {},
  ): Promise<T> {
    return cmsRequest({
      provider: "Webflow",
      fetchImpl,
      url: `${collectionUrl()}${path}`,
      method: init.method,
      headers: { Authorization: `Bearer ${credentials.apiToken}` },
      body: init.body,
      schema,
      messages: {
        unauthorized:
          "Webflow rejected the API token. Create a new site API token with CMS read and write access and paste it here.",
        forbidden:
          "This Webflow API token can't change that collection. Create a site API token for this site with CMS read and write access.",
        notFound:
          init.notFound ??
          "Webflow couldn't find that item. It may have been deleted.",
      },
    });
  }

  async function inspect() {
    const collection = await request("", collectionSchema, {
      notFound:
        "Webflow couldn't find that collection. Pick the collection again; it may have been deleted.",
    });
    const richText = collection.fields.filter(
      (field) => field.type === "RichText",
    );
    const body =
      BODY_SLUGS.map((slug) =>
        richText.find((field) => field.slug === slug),
      ).find(Boolean) ?? richText[0];
    if (!body) {
      throw new CmsError(
        `The Webflow collection "${collection.displayName}" has no rich text field for the article body. Add one, then verify again.`,
        { retryable: false },
      );
    }
    const schema = plainTextField(collection.fields, SCHEMA_HINTS);
    const meta = plainTextField(
      collection.fields.filter((field) => field !== schema),
      META_HINTS,
    );
    mapping = {
      body: body.slug,
      meta: meta?.slug ?? null,
      schema: schema?.slug ?? null,
    };

    const notes = [
      `Article bodies go to the "${body.displayName}" field. Tables become lists: Webflow rich text can't hold tables.`,
      meta
        ? `Meta descriptions go to the "${meta.displayName}" field.`
        : "No plain text field for the meta description was found, so drafts won't carry one.",
      schema
        ? `Schema markup goes to the "${schema.displayName}" field; the collection template has to embed it.`
        : 'Schema markup will be removed: add a plain text field named "Schema" to the collection to keep it.',
    ];
    const filled = new Set([
      "name",
      "slug",
      body.slug,
      meta?.slug,
      schema?.slug,
    ]);
    for (const field of collection.fields) {
      if (field.isRequired && !filled.has(field.slug)) {
        notes.push(
          `The required field "${field.displayName}" isn't filled by geo-autopilot, so drafts will fail until it has a default value or is made optional.`,
        );
      }
    }

    return {
      mapping,
      capabilities: {
        supportsSchema: schema !== undefined,
        supportsMeta: meta !== undefined,
        supportsTables: false,
        nativeScheduling: false,
        accountLabel: `Collection "${collection.displayName}"`,
        notes,
      },
    };
  }

  async function fieldData(draft: CmsDraft) {
    const fields = mapping ?? (await inspect()).mapping;
    return {
      name: draft.title,
      slug: draft.slug || slugify(draft.title),
      [fields.body]: webflowSafeHtml(draft.html),
      ...(fields.meta && draft.metaDescription
        ? { [fields.meta]: draft.metaDescription }
        : {}),
      ...(fields.schema && draft.jsonLd
        ? { [fields.schema]: draft.jsonLd }
        : {}),
    };
  }

  return {
    async verify() {
      return (await inspect()).capabilities;
    },

    async createDraft(draft) {
      const item = await request("/items", itemSchema, {
        method: "POST",
        body: {
          isDraft: true,
          isArchived: false,
          fieldData: await fieldData(draft),
        },
      });
      return toRef(item);
    },

    async updateDraft(itemId, draft) {
      const item = await request(itemPath(itemId), itemSchema, {
        method: "PATCH",
        body: { fieldData: await fieldData(draft) },
      });
      return toRef(item);
    },

    schedule() {
      return Promise.reject(
        new CmsError(
          "Webflow can't schedule a post itself; geo-autopilot publishes it at the chosen time.",
          { retryable: false },
        ),
      );
    },

    async publish(itemId) {
      await request(itemPath(itemId), itemSchema, {
        method: "PATCH",
        body: { isDraft: false },
      });
      await request("/items/publish", z.unknown(), {
        method: "POST",
        body: { itemIds: [itemId] },
      });
    },

    async getStatus(itemId) {
      try {
        const item = await request(itemPath(itemId), itemSchema);
        const published = item.isDraft !== true && Boolean(item.lastPublished);
        return { status: published ? "published" : "draft", url: null };
      } catch (error) {
        if (isGone(error)) return { status: "missing", url: null };
        throw error;
      }
    },
  };
}
