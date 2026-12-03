import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createCmsAdapter } from "./index";
import { mockFetch, sentRequest } from "./test-support";

const BASE = "https://news.example.com";
const KEY_ID = "64f1c0ffee0001";
const SECRET =
  "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90";
const POST_URL = `${BASE}/ghost/api/admin/posts/p1/`;

function ghost(fetchMock: typeof fetch) {
  return createCmsAdapter(
    {
      baseUrl: BASE,
      credentials: { provider: "ghost", adminApiKey: `${KEY_ID}:${SECRET}` },
    },
    fetchMock,
  );
}

function decode(part: string): unknown {
  return JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
}

const currentPost = {
  body: {
    posts: [
      {
        id: "p1",
        url: null,
        status: "draft",
        updated_at: "2026-12-01T10:00:00.000Z",
      },
    ],
  },
};

describe("Ghost adapter", () => {
  it("signs a five-minute Admin API token with the key's hex secret", async () => {
    const fetchMock = mockFetch(
      { body: { site: { title: "Example News" } } },
      { body: { posts: [] } },
    );

    await ghost(fetchMock).verify();

    const sent = sentRequest(fetchMock, 0);
    expect(sent.url).toBe(`${BASE}/ghost/api/admin/site/`);
    expect(sent.headers.get("Accept-Version")).toBe("v5.0");
    const token =
      sent.headers.get("Authorization")?.replace("Ghost ", "") ?? "";
    const [header = "", payload = "", signature = ""] = token.split(".");
    expect(decode(header)).toEqual({ alg: "HS256", kid: KEY_ID, typ: "JWT" });
    const claims = z
      .object({ iat: z.number(), exp: z.number(), aud: z.string() })
      .parse(decode(payload));
    expect(claims.aud).toBe("/admin/");
    expect(claims.exp - claims.iat).toBe(300);

    const key = await crypto.subtle.importKey(
      "raw",
      Buffer.from(SECRET, "hex"),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"],
    );
    const valid = await crypto.subtle.verify(
      "HMAC",
      key,
      Buffer.from(signature, "base64url"),
      new TextEncoder().encode(`${header}.${payload}`),
    );
    expect(valid).toBe(true);
  });

  it("sends the post's current updated_at with an edit", async () => {
    const fetchMock = mockFetch(currentPost, currentPost);

    await ghost(fetchMock).updateDraft("p1", {
      title: "Best CRMs",
      html: "<p>Body</p>",
    });

    expect(sentRequest(fetchMock, 0)).toMatchObject({
      url: POST_URL,
      method: "GET",
    });
    expect(sentRequest(fetchMock, 1)).toMatchObject({
      url: `${POST_URL}?source=html`,
      method: "PUT",
      body: {
        posts: [
          {
            title: "Best CRMs",
            html: "<p>Body</p>",
            updated_at: "2026-12-01T10:00:00.000Z",
          },
        ],
      },
    });
  });

  it("changes only status and publish date when scheduling", async () => {
    const fetchMock = mockFetch(currentPost, currentPost);

    await ghost(fetchMock).schedule("p1", new Date("2026-12-10T09:00:00.000Z"));

    expect(sentRequest(fetchMock, 1)).toMatchObject({
      url: POST_URL,
      method: "PUT",
    });
    expect(sentRequest(fetchMock, 1).body).toEqual({
      posts: [
        {
          status: "scheduled",
          published_at: "2026-12-10T09:00:00.000Z",
          updated_at: "2026-12-01T10:00:00.000Z",
        },
      ],
    });
  });
});
