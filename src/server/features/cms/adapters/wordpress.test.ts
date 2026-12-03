import { describe, expect, it } from "vitest";
import { createCmsAdapter } from "./index";
import { mockFetch, sentRequest } from "./test-support";
import { CmsError } from "./types";

const BASE = "https://blog.example.com";

function wordpress(fetchMock: typeof fetch) {
  return createCmsAdapter(
    {
      baseUrl: `${BASE}/`,
      credentials: {
        provider: "wordpress",
        username: "admin",
        applicationPassword: "abcd efgh ijkl",
      },
    },
    fetchMock,
  );
}

function user(roles: string[], capabilities: Record<string, boolean>) {
  return { body: { name: "admin", roles, capabilities } };
}

const noSeoPlugin = {
  body: { schema: { properties: { meta: { properties: {} } } } },
};

describe("WordPress adapter", () => {
  it("lets an administrator post schema markup", async () => {
    const fetchMock = mockFetch(
      user(["administrator"], {
        edit_posts: true,
        publish_posts: true,
        unfiltered_html: true,
      }),
      noSeoPlugin,
    );

    const capabilities = await wordpress(fetchMock).verify();

    expect(capabilities).toMatchObject({
      supportsSchema: true,
      supportsMeta: false,
      accountLabel: "admin (Administrator)",
    });
    const sent = sentRequest(fetchMock, 0);
    expect(sent.url).toBe(`${BASE}/wp-json/wp/v2/users/me?context=edit`);
    expect(sent.headers.get("Authorization")).toBe(
      `Basic ${btoa("admin:abcd efgh ijkl")}`,
    );
  });

  it("falls back to the excerpt when the host blocks OPTIONS", async () => {
    const fetchMock = mockFetch(
      user(["administrator"], { edit_posts: true, publish_posts: true }),
      { status: 405, body: { code: "rest_no_route" } },
    );

    const capabilities = await wordpress(fetchMock).verify();

    expect(capabilities.supportsMeta).toBe(false);
  });

  it("tells an author that schema markup will be removed", async () => {
    const fetchMock = mockFetch(
      user(["author"], { edit_posts: true, publish_posts: true }),
      noSeoPlugin,
    );

    const capabilities = await wordpress(fetchMock).verify();

    expect(capabilities.supportsSchema).toBe(false);
    expect(capabilities.notes).toContain(
      "Schema markup will be removed: this WordPress user can't post unfiltered HTML.",
    );
  });

  it("writes the meta description to Yoast when its field is registered", async () => {
    const fetchMock = mockFetch(
      user(["editor"], { edit_posts: true, unfiltered_html: true }),
      {
        body: {
          schema: {
            properties: {
              meta: {
                properties: { _yoast_wpseo_metadesc: { type: "string" } },
              },
            },
          },
        },
      },
      { body: { id: 42, link: `${BASE}/?p=42`, status: "draft" } },
    );
    const adapter = wordpress(fetchMock);

    expect((await adapter.verify()).supportsMeta).toBe(true);
    const ref = await adapter.createDraft({
      title: "Best CRMs",
      html: "<p>Body</p>",
      metaDescription: "The short list.",
      jsonLd: '{"@type":"Article"}',
    });

    expect(ref).toEqual({
      postId: "42",
      url: `${BASE}/?p=42`,
      editUrl: `${BASE}/wp-admin/post.php?post=42&action=edit`,
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(sentRequest(fetchMock, 2).body).toEqual({
      title: "Best CRMs",
      content:
        '<p>Body</p>\n<script type="application/ld+json">{"@type":"Article"}</script>',
      excerpt: "The short list.",
      meta: { _yoast_wpseo_metadesc: "The short list." },
      status: "draft",
    });
  });

  it("changes only status and date when scheduling or publishing", async () => {
    const post = { body: { id: 42, link: null, status: "future" } };
    const fetchMock = mockFetch(post, post);
    const adapter = wordpress(fetchMock);

    await adapter.schedule("42", new Date("2026-12-10T09:00:00.123Z"));
    await adapter.publish("42");

    const scheduled = sentRequest(fetchMock, 0);
    expect(scheduled.url).toBe(`${BASE}/wp-json/wp/v2/posts/42`);
    expect(scheduled.body).toEqual({
      status: "future",
      date_gmt: "2026-12-10T09:00:00",
    });
    const published = sentRequest(fetchMock, 1).body;
    expect(Object.keys(published ?? {})).toEqual(["status", "date_gmt"]);
    expect(published).toHaveProperty("status", "publish");
  });

  it("maps a future post to scheduled and a deleted one to missing", async () => {
    const fetchMock = mockFetch(
      { body: { id: 42, link: `${BASE}/best-crms`, status: "future" } },
      { status: 404, body: { code: "rest_post_invalid_id" } },
    );
    const adapter = wordpress(fetchMock);

    expect(await adapter.getStatus("42")).toEqual({
      status: "scheduled",
      url: `${BASE}/best-crms`,
    });
    expect(await adapter.getStatus("43")).toEqual({
      status: "missing",
      url: null,
    });
  });

  it("only retries errors that can clear up on their own", async () => {
    const fetchMock = mockFetch(
      { status: 401, body: { code: "incorrect_password" } },
      { status: 503 },
    );
    const adapter = wordpress(fetchMock);

    const rejected = await adapter.verify().catch((error: unknown) => error);
    const unavailable = await adapter.verify().catch((error: unknown) => error);

    expect(rejected).toBeInstanceOf(CmsError);
    expect(rejected).toMatchObject({
      message:
        "WordPress rejected the application password. Check the username and create a new application password.",
      details: { status: 401, retryable: false },
    });
    expect(unavailable).toMatchObject({
      details: { status: 503, retryable: true },
    });
  });
});
