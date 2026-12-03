import { describe, expect, it } from "vitest";
import {
  htmlToText,
  normalizeKeyword,
  runQualityGate,
  type GateCheckId,
  type GateInput,
} from "./qualityGate";

const SOURCE = "https://research.example.org/crm-report";
const COMPETITOR_PARAGRAPH =
  "Choosing a customer relationship platform early saves founders from painful data migrations later because every contact deal and email thread already lives in one searchable place from the very first sale onward";

const INTRO =
  "The best CRM for startups is the one your team will update every day without being asked. For most early teams that means a simple pipeline, cheap seats, and an import that takes minutes.";
const SECTION =
  "Small teams win when the tool stays out of the way. Look for fast search, clean pipeline views, and reminders that nudge the owner of each deal. Ask every vendor for a trial and run your real pipeline through it for a full week before you decide anything at all.";

function body(...extra: string[]): string {
  return [
    `<p>${INTRO}</p>`,
    `<h2>What matters first</h2><p>${SECTION} See <a href="/pricing">our pricing</a>.</p>`,
    `<h2>How to compare tools</h2><p>${SECTION}</p>`,
    `<h2>When to switch</h2><p>${SECTION} Read <a href="https://example.com/guides/crm">the guide</a>.</p>`,
    ...extra,
  ].join("");
}

function makeInput(overrides: Partial<GateInput> = {}): GateInput {
  return {
    title: "The Best CRM for Startups",
    html: body(),
    keyword: "best CRM for startups",
    metaDescription:
      "How to pick the best CRM for startups: what matters first, how to compare tools, and when to switch.",
    jsonLd: JSON.stringify({
      "@context": "https://schema.org",
      "@graph": [{ "@type": "BlogPosting" }, { "@type": "FAQPage" }],
    }),
    sourceUrls: [SOURCE],
    projectDomain: "https://www.example.com/",
    competitorPages: [
      { url: "https://rival.com/crm", text: COMPETITOR_PARAGRAPH },
    ],
    requireSchema: true,
    minInternalLinks: 2,
    minWords: 120,
    ...overrides,
  };
}

function check(input: GateInput, id: GateCheckId) {
  const found = runQualityGate(input).checks.find((c) => c.id === id);
  if (!found) throw new Error(`missing check ${id}`);
  return found;
}

describe("runQualityGate", () => {
  it("passes a good draft with every check in order and the image as a warning", () => {
    const result = runQualityGate(makeInput());

    expect(result.passed).toBe(true);
    expect(result.checks.map((c) => c.id)).toEqual([
      "citations",
      "links",
      "copying",
      "keyword",
      "structure",
      "internal_links",
      "schema",
      "ai_phrases",
      "image",
    ]);
    expect(
      result.checks.filter((c) => c.status !== "pass").map((c) => c.id),
    ).toEqual(["image"]);
    expect(result.checks.find((c) => c.id === "schema")?.label).toBe(
      "Schema: BlogPosting + FAQPage",
    );
  });

  it("fails an uncited statistic and names it", () => {
    const input = makeInput({
      html: body("<p>Teams close 42% more deals with a CRM.</p>"),
    });

    const citations = check(input, "citations");
    expect(citations.status).toBe("fail");
    expect(citations.label).toBe("Citations: 0 of 1 stats sourced");
    expect(citations.detail).toContain(
      "Teams close 42% more deals with a CRM.",
    );
    expect(runQualityGate(input).passed).toBe(false);
  });

  it("passes the same statistic when its block links a source", () => {
    const input = makeInput({
      html: body(
        `<p>Teams close 42% more deals with a CRM, <a href="${SOURCE}">per one survey</a>.</p>`,
      ),
    });

    expect(check(input, "citations")).toMatchObject({
      status: "pass",
      label: "Citations: 1 of 1 stats sourced",
    });
  });

  it("does not treat a bare year as a statistic", () => {
    const input = makeInput({
      html: body("<p>In 2026 most founders switched tools.</p>"),
    });

    expect(check(input, "citations")).toMatchObject({
      status: "pass",
      label: "Citations: no statistics to source",
    });
  });

  it("unwraps a link to an unknown site, keeps its text, and still passes", () => {
    const input = makeInput({
      html: body(
        '<p>Try <a href="https://evil.example.net/promo">this deal</a> today.</p>',
      ),
    });

    const result = runQualityGate(input);
    expect(result.passed).toBe(true);
    expect(result.strippedLinks).toEqual(["https://evil.example.net/promo"]);
    expect(result.html).toContain("<p>Try this deal today.</p>");
    expect(result.checks.find((c) => c.id === "links")?.status).toBe("warn");
  });

  it("always strips javascript and mailto links", () => {
    const input = makeInput({
      html: body(
        '<p><a href=" JavaScript:alert(1)">click</a> or <a href="mailto:a@example.com">mail</a></p>',
      ),
    });

    expect(runQualityGate(input).strippedLinks).toEqual([
      "JavaScript:alert(1)",
      "mailto:a@example.com",
    ]);
  });

  it("keeps a source link with utm params and a trailing slash, and a project subdomain", () => {
    const html = body(
      '<p>See <a href="https://Research.Example.org/crm-report/?utm_source=x#top">the report</a> and <a href="https://blog.example.com/post">our blog</a>.</p>',
    );
    const input = makeInput({ html });

    const result = runQualityGate(input);
    expect(result.strippedLinks).toEqual([]);
    expect(result.html).toBe(html);
  });

  it("fails a draft that copies a competitor paragraph and names the page", () => {
    const input = makeInput({ html: body(`<p>${COMPETITOR_PARAGRAPH}.</p>`) });

    const result = runQualityGate(input);
    const copying = result.checks.find((c) => c.id === "copying");
    expect(copying?.status).toBe("fail");
    expect(copying?.detail).toContain("https://rival.com/crm");
    expect(result.overlapPercent).toBeGreaterThan(10);
  });

  it("fails when the keyword is missing from the intro", () => {
    const html = body().replace(
      INTRO,
      INTRO.replace("best CRM for startups", "right tool"),
    );

    expect(check(makeInput({ html }), "keyword")).toMatchObject({
      status: "fail",
      label: "Keyword: missing from the first paragraph",
    });
  });

  it("fails structure with fewer than three H2 sections", () => {
    const html = body().replace("<h2>When to switch</h2>", "");

    const structure = check(makeInput({ html }), "structure");
    expect(structure.status).toBe("fail");
    expect(structure.detail).toContain("2 H2 sections");
  });

  it("fails structure when the meta description is too short", () => {
    const structure = check(
      makeInput({ metaDescription: "Pick a CRM." }),
      "structure",
    );

    expect(structure.status).toBe("fail");
    expect(structure.detail).toContain("meta description has 11 characters");
  });

  it("fails internal links below the minimum", () => {
    expect(
      check(makeInput({ minInternalLinks: 3 }), "internal_links"),
    ).toMatchObject({
      status: "fail",
      label: "Internal links: 2 (need 3)",
    });
  });

  it("skips schema when the CMS cannot accept it", () => {
    const input = makeInput({ requireSchema: false, jsonLd: null });

    expect(check(input, "schema")).toMatchObject({
      status: "pass",
      label: "Schema: skipped, this CMS can't accept it",
    });
  });

  it("fails invalid JSON-LD", () => {
    expect(check(makeInput({ jsonLd: "{not json" }), "schema").status).toBe(
      "fail",
    );
  });

  it("fails an AI-tell phrase", () => {
    const input = makeInput({
      html: body("<p>Let us delve into the details.</p>"),
    });

    const aiPhrases = check(input, "ai_phrases");
    expect(aiPhrases.status).toBe("fail");
    expect(aiPhrases.detail).toContain('"delve into"');
  });
});

describe("normalizeKeyword", () => {
  it("lowercases, collapses whitespace and strips surrounding punctuation", () => {
    expect(normalizeKeyword('  "Best   CRM  for Startups?" ')).toBe(
      "best crm for startups",
    );
  });
});

describe("htmlToText", () => {
  it("removes tags, decodes entities and collapses whitespace", () => {
    expect(
      htmlToText(
        "<p>Fish &amp; chips</p>\n<p>&lt;3&nbsp;&quot;it&#39;s&quot;</p>",
      ),
    ).toBe('Fish & chips <3 "it\'s"');
  });
});
