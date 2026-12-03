import { describe, expect, it } from "vitest";
import { createCmsAdapter } from "./index";
import { mockFetch, sentRequest } from "./test-support";
import { CmsError } from "./types";

const COLLECTION = "https://api.webflow.com/v2/collections/col1";

function webflow(
  fetchMock: typeof fetch,
  collectionId: string | null = "col1",
) {
  return createCmsAdapter(
    {
      baseUrl: "https://api.webflow.com",
      credentials: { provider: "webflow", apiToken: "wf-token" },
      collectionId,
    },
    fetchMock,
  );
}

function field(slug: string, type: string, isRequired = false) {
  return { slug, type, displayName: slug, isRequired };
}

describe("Webflow adapter", () => {
  it("finds the body, meta and schema fields and fills them on drafts", async () => {
    const fetchMock = mockFetch(
      {
        body: {
          displayName: "Blog Posts",
          fields: [
            field("name", "PlainText", true),
            field("slug", "PlainText", true),
            field("summary", "RichText"),
            field("post-body", "RichText"),
            field("meta-description", "PlainText"),
            field("schema-json-ld", "PlainText"),
            field("author", "Reference", true),
          ],
        },
      },
      { body: { id: "item1" } },
    );
    const adapter = webflow(fetchMock);

    const capabilities = await adapter.verify();
    await adapter.createDraft({
      title: "Best CRMs",
      html: "<p>Body</p>",
      metaDescription: "The short list.",
      jsonLd: '{"@type":"Article"}',
    });

    expect(capabilities).toMatchObject({
      supportsSchema: true,
      supportsMeta: true,
      supportsTables: false,
      nativeScheduling: false,
    });
    expect(capabilities.notes).toContain(
      'The required field "author" isn\'t filled by geo-autopilot, so drafts will fail until it has a default value or is made optional.',
    );
    expect(sentRequest(fetchMock, 0).headers.get("Authorization")).toBe(
      "Bearer wf-token",
    );
    expect(sentRequest(fetchMock, 1)).toMatchObject({
      url: `${COLLECTION}/items`,
      body: {
        isDraft: true,
        isArchived: false,
        fieldData: {
          name: "Best CRMs",
          slug: "best-crms",
          "post-body": "<p>Body</p>",
          "meta-description": "The short list.",
          "schema-json-ld": '{"@type":"Article"}',
        },
      },
    });
  });

  it("asks for a collection before calling Webflow", async () => {
    const fetchMock = mockFetch();

    await expect(webflow(fetchMock, null).verify()).rejects.toBeInstanceOf(
      CmsError,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("publishes by clearing the draft flag, then publishing the item", async () => {
    const fetchMock = mockFetch({ body: { id: "item1" } }, { body: {} });

    await webflow(fetchMock).publish("item1");

    expect(sentRequest(fetchMock, 0)).toEqual(
      expect.objectContaining({
        url: `${COLLECTION}/items/item1`,
        method: "PATCH",
        body: { isDraft: false },
      }),
    );
    expect(sentRequest(fetchMock, 1)).toEqual(
      expect.objectContaining({
        url: `${COLLECTION}/items/publish`,
        method: "POST",
        body: { itemIds: ["item1"] },
      }),
    );
  });
});
