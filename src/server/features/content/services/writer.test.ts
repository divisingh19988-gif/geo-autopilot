import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { buildJsonLd, costTracking, requireDraftingConfigured } from "./writer";

const env = vi.hoisted(() => ({ values: {} as Record<string, string> }));
vi.mock("@/server/lib/runtime-env", () => ({
  getOptionalEnvValue: async (name: string) => env.values[name],
}));

beforeEach(() => {
  env.values = {};
});

describe("model spend", () => {
  it("trusts OpenRouter's reported cost", async () => {
    expect(await costTracking()).toEqual({ mode: "reported" });
  });

  it("estimates from tokens on another endpoint when a price is set", async () => {
    env.values = {
      OPENROUTER_BASE_URL: "https://llm.internal.example/v1",
      CONTENT_PRICE_PER_MTOK: "3",
    };
    expect(await costTracking()).toEqual({
      mode: "estimated",
      pricePerMTok: 3,
    });
  });

  it("refuses to run with a budget when cost can't be measured", async () => {
    env.values = { OPENROUTER_BASE_URL: "https://llm.internal.example/v1" };
    const tracking = await costTracking();

    expect(() => requireDraftingConfigured(tracking, 20)).toThrow(
      /CONTENT_PRICE_PER_MTOK/,
    );
    expect(() => requireDraftingConfigured(tracking, 0)).not.toThrow();
  });
});

const graphSchema = z.object({
  "@context": z.string(),
  "@graph": z.array(z.object({ "@type": z.string() })),
});

describe("JSON-LD", () => {
  it("describes the article and its FAQ in one graph", () => {
    const graph = graphSchema.parse(
      JSON.parse(
        buildJsonLd({
          title: "T",
          metaDescription: "D",
          brandName: "Acme",
          domain: "acme.example",
          authorName: "Jane",
          faq: [{ question: "Q?", answer: "A." }],
        }),
      ),
    );

    expect(graph["@context"]).toBe("https://schema.org");
    expect(graph["@graph"].map((node) => node["@type"])).toEqual([
      "Article",
      "FAQPage",
    ]);
  });
});
