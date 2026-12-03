import { z } from "zod";
import { jsonLdScript } from "./html";
import { cmsRequest, isGone } from "./request";
import {
  CmsError,
  type CmsAdapter,
  type CmsCapabilities,
  type CmsConnectionConfig,
  type CmsDraft,
  type CmsPostRef,
  type CmsPostStatus,
} from "./types";

// SEO plugin post meta keys for the meta description, in order of preference.
const META_KEYS = [
  { key: "_yoast_wpseo_metadesc", plugin: "Yoast SEO" },
  { key: "rank_math_description", plugin: "Rank Math" },
];

const userSchema = z.object({
  name: z.string(),
  roles: z.array(z.string()).default([]),
  capabilities: z.record(z.string(), z.unknown()).default({}),
});

const postsOptionsSchema = z.object({
  schema: z
    .object({
      properties: z
        .object({
          meta: z
            .object({ properties: z.record(z.string(), z.unknown()) })
            .optional(),
        })
        .optional(),
    })
    .optional(),
});

const postSchema = z.object({
  id: z.number(),
  link: z.string().nullish(),
  status: z.string(),
});

const STATUS_MAP: Record<string, CmsPostStatus> = {
  draft: "draft",
  pending: "draft",
  private: "draft",
  "auto-draft": "draft",
  future: "scheduled",
  publish: "published",
  trash: "missing",
};

function postPath(postId: string): string {
  return `/posts/${encodeURIComponent(postId)}`;
}

interface Inspection {
  capabilities: CmsCapabilities;
  metaKey: string | null;
}

export function createWordPressAdapter(
  config: CmsConnectionConfig,
  credentials: { username: string; applicationPassword: string },
  fetchImpl: typeof fetch,
): CmsAdapter {
  const base = config.baseUrl.replace(/\/+$/, "");
  const api = `${base}/wp-json/wp/v2`;
  const authorization = `Basic ${btoa(`${credentials.username}:${credentials.applicationPassword}`)}`;
  let inspection: Inspection | null = null;

  function request<T>(
    path: string,
    schema: z.ZodType<T>,
    init: { method?: string; body?: unknown; notFound?: string } = {},
  ): Promise<T> {
    return cmsRequest({
      provider: "WordPress",
      fetchImpl,
      url: `${api}${path}`,
      method: init.method,
      headers: { Authorization: authorization },
      body: init.body,
      schema,
      messages: {
        unauthorized:
          "WordPress rejected the application password. Check the username and create a new application password.",
        forbidden:
          "WordPress refused this action for this user. Connect an account with the Editor or Administrator role.",
        notFound:
          init.notFound ??
          `WordPress couldn't find that post at ${base}. It may have been deleted.`,
      },
    });
  }

  async function inspect(): Promise<Inspection> {
    const notFound = `The WordPress REST API wasn't found at ${base}/wp-json. Check the site address and that no plugin disables the REST API.`;
    const user = await request("/users/me?context=edit", userSchema, {
      notFound,
    });
    if (user.capabilities.edit_posts !== true) {
      throw new CmsError(
        "This WordPress user can't create posts. Connect an account with the Author, Editor or Administrator role.",
        { retryable: false },
      );
    }
    // Some hosts and security plugins block OPTIONS on the REST API. That only
    // hides which SEO plugin is installed, so fall back to the excerpt.
    const options = await request("/posts", postsOptionsSchema, {
      method: "OPTIONS",
      notFound,
    }).catch((error: unknown) => {
      const status =
        error instanceof CmsError ? error.details.status : undefined;
      if (status === 403 || status === 404 || status === 405) return null;
      throw error;
    });
    const metaFields = options?.schema?.properties?.meta?.properties ?? {};
    const seoPlugin = META_KEYS.find(({ key }) => key in metaFields) ?? null;
    const supportsSchema = user.capabilities.unfiltered_html === true;

    const notes: string[] = [];
    if (!supportsSchema) {
      notes.push(
        "Schema markup will be removed: this WordPress user can't post unfiltered HTML.",
      );
    }
    if (user.capabilities.publish_posts !== true) {
      notes.push(
        "This user can save drafts but can't publish them, so scheduling and publishing will fail. Connect an Author, Editor or Administrator account.",
      );
    }
    notes.push(
      seoPlugin
        ? `Meta descriptions go to ${seoPlugin.plugin}.`
        : "No Yoast SEO or Rank Math meta description field is available, so the post excerpt carries the description.",
    );

    const roles = user.roles.map(
      (role) => role.charAt(0).toUpperCase() + role.slice(1),
    );
    inspection = {
      metaKey: seoPlugin?.key ?? null,
      capabilities: {
        supportsSchema,
        supportsMeta: seoPlugin !== null,
        supportsTables: true,
        nativeScheduling: true,
        accountLabel: roles.length
          ? `${user.name} (${roles.join(", ")})`
          : user.name,
        notes,
      },
    };
    return inspection;
  }

  async function contentFields(draft: CmsDraft) {
    const { metaKey } = inspection ?? (await inspect());
    const description = draft.metaDescription || null;
    return {
      title: draft.title,
      content: draft.jsonLd
        ? `${draft.html}\n${jsonLdScript(draft.jsonLd)}`
        : draft.html,
      ...(description ? { excerpt: description } : {}),
      ...(draft.slug ? { slug: draft.slug } : {}),
      ...(description && metaKey ? { meta: { [metaKey]: description } } : {}),
    };
  }

  function toRef(post: z.infer<typeof postSchema>): CmsPostRef {
    return {
      postId: String(post.id),
      url: post.link ?? null,
      editUrl: `${base}/wp-admin/post.php?post=${post.id}&action=edit`,
    };
  }

  return {
    async verify() {
      return (await inspect()).capabilities;
    },

    async createDraft(draft) {
      const category = Number(config.defaultCategory);
      const post = await request("/posts", postSchema, {
        method: "POST",
        body: {
          ...(await contentFields(draft)),
          status: "draft",
          ...(config.defaultCategory && Number.isInteger(category)
            ? { categories: [category] }
            : {}),
        },
      });
      return toRef(post);
    },

    async updateDraft(postId, draft) {
      const post = await request(postPath(postId), postSchema, {
        method: "POST",
        body: await contentFields(draft),
      });
      return toRef(post);
    },

    async schedule(postId, publishAt) {
      await request(postPath(postId), postSchema, {
        method: "POST",
        // WordPress wants the GMT date without milliseconds or a zone suffix.
        body: {
          status: "future",
          date_gmt: publishAt.toISOString().slice(0, 19),
        },
      });
    },

    async publish(postId) {
      await request(postPath(postId), postSchema, {
        method: "POST",
        // WordPress keeps a post dated in the future scheduled even when told
        // to publish, so publishing now also moves its date to now.
        body: {
          status: "publish",
          date_gmt: new Date().toISOString().slice(0, 19),
        },
      });
    },

    async getStatus(postId) {
      try {
        const post = await request(
          `${postPath(postId)}?context=edit`,
          postSchema,
        );
        const status = STATUS_MAP[post.status] ?? "draft";
        return {
          status,
          url: status === "missing" ? null : (post.link ?? null),
        };
      } catch (error) {
        if (isGone(error)) return { status: "missing", url: null };
        throw error;
      }
    },
  };
}
