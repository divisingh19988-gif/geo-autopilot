import { z } from "zod";
import { jsonLdScript } from "./html";
import { cmsRequest, isGone } from "./request";
import {
  CmsError,
  type CmsAdapter,
  type CmsConnectionConfig,
  type CmsDraft,
  type CmsPostStatus,
} from "./types";

const siteSchema = z.object({ site: z.object({ title: z.string() }) });

const postSchema = z.object({
  id: z.string(),
  url: z.string().nullish(),
  status: z.string(),
  updated_at: z.string(),
});
const postsSchema = z.object({ posts: z.array(postSchema).nonempty() });
const browseSchema = z.object({ posts: z.array(z.unknown()) });

const STATUS_MAP: Record<string, CmsPostStatus> = {
  draft: "draft",
  scheduled: "scheduled",
  published: "published",
  sent: "published",
};

function postPath(postId: string): string {
  return `/posts/${encodeURIComponent(postId)}/`;
}

const encoder = new TextEncoder();

function base64url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

/** A short-lived Admin API token: HS256 JWT signed with the key's hex secret. */
async function adminToken(adminApiKey: string): Promise<string> {
  const [id, secret] = adminApiKey.trim().split(":");
  if (!id || !secret || !/^(?:[0-9a-f]{2})+$/i.test(secret)) {
    throw new CmsError(
      "That doesn't look like a Ghost Admin API key. Copy the Admin API key (two parts joined by a colon) from a custom integration in Ghost Admin.",
      { retryable: false },
    );
  }
  const secretBytes = new Uint8Array(
    Array.from(secret.match(/../g) ?? [], (pair) => parseInt(pair, 16)),
  );
  const key = await crypto.subtle.importKey(
    "raw",
    secretBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const iat = Math.floor(Date.now() / 1000);
  const header = { alg: "HS256", kid: id, typ: "JWT" };
  const payload = { iat, exp: iat + 300, aud: "/admin/" };
  const unsigned = `${base64url(encoder.encode(JSON.stringify(header)))}.${base64url(encoder.encode(JSON.stringify(payload)))}`;
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(unsigned),
  );
  return `${unsigned}.${base64url(new Uint8Array(signature))}`;
}

export function createGhostAdapter(
  config: CmsConnectionConfig,
  credentials: { adminApiKey: string },
  fetchImpl: typeof fetch,
): CmsAdapter {
  const base = config.baseUrl.replace(/\/+$/, "");
  const api = `${base}/ghost/api/admin`;

  async function request<T>(
    path: string,
    schema: z.ZodType<T>,
    init: { method?: string; body?: unknown; notFound?: string } = {},
  ): Promise<T> {
    return cmsRequest({
      provider: "Ghost",
      fetchImpl,
      url: `${api}${path}`,
      method: init.method,
      headers: {
        Authorization: `Ghost ${await adminToken(credentials.adminApiKey)}`,
        "Accept-Version": "v5.0",
      },
      body: init.body,
      schema,
      messages: {
        unauthorized:
          "Ghost rejected the Admin API key. Copy the Admin API key again from the custom integration in Ghost Admin, or create a new integration.",
        forbidden:
          "Ghost refused this action for the Admin API key. Check that the custom integration still exists in Ghost Admin.",
        notFound:
          init.notFound ??
          `Ghost couldn't find that post at ${base}. It may have been deleted.`,
      },
    });
  }

  async function currentPost(postId: string) {
    const { posts } = await request(postPath(postId), postsSchema);
    return posts[0];
  }

  async function writePost(
    path: string,
    method: string,
    fields: Record<string, unknown>,
  ) {
    const { posts } = await request(path, postsSchema, {
      method,
      body: { posts: [fields] },
    });
    const post = posts[0];
    return {
      postId: post.id,
      url: post.url ?? null,
      editUrl: `${base}/ghost/#/editor/post/${post.id}`,
    };
  }

  function contentFields(draft: CmsDraft) {
    const description = draft.metaDescription || null;
    return {
      title: draft.title,
      html: draft.html,
      ...(draft.slug ? { slug: draft.slug } : {}),
      ...(description
        ? {
            meta_description: description,
            custom_excerpt: description.slice(0, 300),
          }
        : {}),
      ...(draft.jsonLd
        ? { codeinjection_head: jsonLdScript(draft.jsonLd) }
        : {}),
    };
  }

  return {
    async verify() {
      const notFound = `The Ghost Admin API wasn't found at ${base}/ghost. Check the site address.`;
      const { site } = await request("/site/", siteSchema, { notFound });
      // The site endpoint answers without auth, so list one post to prove
      // the key works.
      await request("/posts/?limit=1&fields=id", browseSchema, { notFound });
      return {
        supportsSchema: true,
        supportsMeta: true,
        supportsTables: true,
        nativeScheduling: true,
        accountLabel: `Admin API integration on ${site.title}`,
        notes: ["Schema markup goes in each post's code injection (head)."],
      };
    },

    createDraft(draft) {
      return writePost("/posts/?source=html", "POST", {
        ...contentFields(draft),
        status: "draft",
      });
    },

    async updateDraft(postId, draft) {
      // Ghost rejects an edit unless it carries the post's current updated_at.
      const { updated_at } = await currentPost(postId);
      return writePost(`${postPath(postId)}?source=html`, "PUT", {
        ...contentFields(draft),
        updated_at,
      });
    },

    async schedule(postId, publishAt) {
      const { updated_at } = await currentPost(postId);
      await writePost(postPath(postId), "PUT", {
        status: "scheduled",
        published_at: publishAt.toISOString(),
        updated_at,
      });
    },

    async publish(postId) {
      const { updated_at } = await currentPost(postId);
      await writePost(postPath(postId), "PUT", {
        status: "published",
        updated_at,
      });
    },

    async getStatus(postId) {
      try {
        const post = await currentPost(postId);
        return {
          status: STATUS_MAP[post.status] ?? "draft",
          url: post.url ?? null,
        };
      } catch (error) {
        if (isGone(error)) return { status: "missing", url: null };
        throw error;
      }
    },
  };
}
