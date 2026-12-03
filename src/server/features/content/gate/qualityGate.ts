// Quality gate for AI-written SEO/GEO drafts. Every draft passes through here
// before it can reach a CMS, because automated content published under an
// employer's name can damage that brand. The gate stops invented statistics
// (numbers with no source link), links planted by prompt injection in scraped
// pages, passages copied from competitor pages, and weak structure. It is
// deterministic: plain string and regex work, no LLM calls, so the same draft
// always gets the same verdict.
import {
  extractBlocks,
  hrefsIn,
  htmlToText,
  isInternalHref,
  isSourceHref,
  isStatistic,
  makeLinkPolicy,
  removeDisallowedLinks,
  splitSentences,
  toWords,
  truncate,
  type Block,
  type LinkPolicy,
} from "./html";
import { AI_TELL_PHRASES } from "./phrases";

export { htmlToText };

export type GateCheckId =
  | "citations"
  | "links"
  | "copying"
  | "keyword"
  | "structure"
  | "internal_links"
  | "schema"
  | "ai_phrases"
  | "image";

export interface GateCheck {
  id: GateCheckId;
  label: string;
  status: "pass" | "warn" | "fail";
  detail: string;
}

export interface GateInput {
  title: string;
  html: string;
  keyword: string;
  metaDescription: string | null;
  jsonLd: string | null;
  sourceUrls: string[];
  projectDomain: string;
  competitorPages: { url: string; text: string }[];
  requireSchema: boolean;
  minInternalLinks: number;
  minWords: number;
}

export interface GateResult {
  passed: boolean;
  html: string;
  checks: GateCheck[];
  strippedLinks: string[];
  overlapPercent: number;
}

const COPY_LIMIT_PERCENT = 10;
const SHINGLE_SIZE = 8;
// prettier-ignore
const KEYWORD_STOP_WORDS = new Set(["a", "an", "the", "for", "of", "in", "on", "to", "and", "or", "with"]);
// Each phrase must start at a word boundary, so "taxi cannot" is not "i cannot".
const AI_TELL_PATTERNS = AI_TELL_PHRASES.map((phrase) => {
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return { phrase, pattern: new RegExp(`(?<![\\p{L}\\p{N}])${escaped}`, "u") };
});
export function runQualityGate(input: GateInput): GateResult {
  const policy = makeLinkPolicy(input.projectDomain, input.sourceUrls);
  // Links run first so every later check sees the cleaned HTML.
  const { html, stripped } = removeDisallowedLinks(input.html, policy);
  const text = htmlToText(html);
  const blocks = extractBlocks(html);
  const copying = checkCopying(text, input.competitorPages);

  const checks: GateCheck[] = [
    checkCitations(blocks, policy),
    checkLinks(stripped),
    copying.check,
    checkKeyword(input.keyword, input.title, blocks),
    checkStructure(html, text, blocks, input),
    checkInternalLinks(html, policy, input.minInternalLinks),
    checkSchema(input.jsonLd, input.requireSchema, html),
    checkAiPhrases(text),
    gateCheck(
      "image",
      "warn",
      "Needs a featured image from you",
      "Images are not generated yet, so add a featured image in the CMS.",
    ),
  ];

  return {
    passed: checks.every((check) => check.status !== "fail"),
    html,
    checks,
    strippedLinks: stripped,
    overlapPercent: copying.percent,
  };
}

export function normalizeKeyword(keyword: string): string {
  return keyword
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ")
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
}

function gateCheck(
  id: GateCheckId,
  status: GateCheck["status"],
  label: string,
  detail: string,
): GateCheck {
  return { id, label, status, detail };
}

function checkLinks(stripped: string[]): GateCheck {
  if (stripped.length === 0) {
    return gateCheck(
      "links",
      "pass",
      "Links: all allowed",
      "Every link goes to your site or to a page the pipeline read.",
    );
  }
  const noun = stripped.length === 1 ? "link" : "links";
  return gateCheck(
    "links",
    "warn",
    `Links: removed ${stripped.length} unknown ${noun}`,
    `Removed links to pages the pipeline never read, text kept: ${stripped.slice(0, 3).join(", ")}.`,
  );
}

// A statistic counts as cited when its block (paragraph, list item, cell or
// quote) links a page the pipeline read. Headings are never checked.
function checkCitations(blocks: Block[], policy: LinkPolicy): GateCheck {
  let total = 0;
  const uncited: string[] = [];
  for (const block of blocks) {
    if (/^h[1-6]$/.test(block.tag)) continue;
    const cited = hrefsIn(block.html).some((href) =>
      isSourceHref(href, policy),
    );
    for (const sentence of splitSentences(htmlToText(block.html))) {
      if (!isStatistic(sentence)) continue;
      total += 1;
      if (!cited) uncited.push(sentence);
    }
  }
  if (total === 0) {
    return gateCheck(
      "citations",
      "pass",
      "Citations: no statistics to source",
      "The draft makes no numeric claims that need a source.",
    );
  }
  const label = `Citations: ${total - uncited.length} of ${total} stats sourced`;
  if (uncited.length === 0) {
    return gateCheck(
      "citations",
      "pass",
      label,
      "Every statistic links to a page the pipeline read.",
    );
  }
  const examples = uncited.slice(0, 3).map((s) => `"${truncate(s, 120)}"`);
  return gateCheck(
    "citations",
    "fail",
    label,
    `Add a source link or cut these statistics: ${examples.join("; ")}.`,
  );
}

function shingles(words: string[]): Set<string> {
  const result = new Set<string>();
  for (let i = 0; i + SHINGLE_SIZE <= words.length; i += 1) {
    result.add(words.slice(i, i + SHINGLE_SIZE).join(" "));
  }
  return result;
}

function checkCopying(
  text: string,
  competitorPages: GateInput["competitorPages"],
): { check: GateCheck; percent: number } {
  const body = shingles(toWords(text));
  let worst = { url: "", percent: 0 };
  for (const page of competitorPages) {
    if (body.size === 0) break;
    const theirs = shingles(toWords(page.text));
    let shared = 0;
    for (const shingle of body) if (theirs.has(shingle)) shared += 1;
    const percent = Math.round((shared / body.size) * 1000) / 10;
    if (percent > worst.percent) worst = { url: page.url, percent };
  }
  const failed = worst.percent > COPY_LIMIT_PERCENT;
  const check = gateCheck(
    "copying",
    failed ? "fail" : "pass",
    `Copied text: ${worst.percent.toFixed(1)}% (limit ${COPY_LIMIT_PERCENT}%)`,
    failed
      ? `Too much text matches ${worst.url}, so rewrite those passages in your own words.`
      : "No competitor page shares more than the limit.",
  );
  return { check, percent: worst.percent };
}

// A keyword word counts when it appears as a whole word, allowing a plain
// "s" plural either way ("crm tool" matches "CRM Tools").
function containsWords(text: string, required: string[]): boolean {
  const present = new Set(toWords(text));
  return required.every(
    (word) =>
      present.has(word) ||
      present.has(`${word}s`) ||
      (word.endsWith("s") && present.has(word.slice(0, -1))),
  );
}

function checkKeyword(
  keyword: string,
  title: string,
  blocks: Block[],
): GateCheck {
  const normalized = normalizeKeyword(keyword);
  const required = toWords(normalized).filter(
    (word) => !KEYWORD_STOP_WORDS.has(word),
  );
  const intro = blocks.find((block) => block.tag === "p");
  const missing: string[] = [];
  if (required.length === 0) missing.push("the keyword itself (it is empty)");
  else {
    if (!containsWords(title, required)) missing.push("the title");
    if (!intro || !containsWords(htmlToText(intro.html), required)) {
      missing.push("the first paragraph");
    }
  }
  if (missing.length === 0) {
    return gateCheck(
      "keyword",
      "pass",
      "Keyword: in title and intro",
      `"${normalized}" appears in the title and the first paragraph.`,
    );
  }
  return gateCheck(
    "keyword",
    "fail",
    `Keyword: missing from ${missing.join(" and ")}`,
    `Work "${normalized}" into ${missing.join(" and ")}.`,
  );
}

function checkStructure(
  html: string,
  text: string,
  blocks: Block[],
  input: GateInput,
): GateCheck {
  const problems: string[] = [];
  const wordCount = toWords(text).length;
  const h2Count = (html.match(/<h2\b/gi) ?? []).length;
  if (wordCount < input.minWords) {
    problems.push(
      `it has ${wordCount} words, needs at least ${input.minWords}`,
    );
  }
  if (h2Count < 3) {
    problems.push(`it has ${h2Count} H2 sections, needs at least 3`);
  }
  if (/<h1\b/i.test(html)) {
    problems.push("remove the H1, the CMS title is the H1");
  }
  const first = blocks.at(0);
  const introWords =
    first?.tag === "p" ? toWords(htmlToText(first.html)).length : 0;
  if (first?.tag !== "p") {
    problems.push("start with a paragraph that answers the question");
  } else if (introWords < 25 || introWords > 90) {
    problems.push(
      `the intro paragraph has ${introWords} words, keep it 25 to 90`,
    );
  }
  const metaLength = input.metaDescription?.trim().length ?? 0;
  if (metaLength === 0) {
    problems.push("add a meta description");
  } else if (metaLength < 70 || metaLength > 160) {
    problems.push(
      `the meta description has ${metaLength} characters, keep it 70 to 160`,
    );
  }
  if (problems.length === 0) {
    return gateCheck(
      "structure",
      "pass",
      `Structure: ${wordCount} words, ${h2Count} sections`,
      "Length, headings, intro and meta description all fit.",
    );
  }
  const noun = problems.length === 1 ? "problem" : "problems";
  return gateCheck(
    "structure",
    "fail",
    `Structure: ${problems.length} ${noun}`,
    `Fix the structure: ${problems.join("; ")}.`,
  );
}

function checkInternalLinks(
  html: string,
  policy: LinkPolicy,
  minimum: number,
): GateCheck {
  const count = hrefsIn(html).filter((href) =>
    isInternalHref(href, policy),
  ).length;
  const passed = count >= minimum;
  return gateCheck(
    "internal_links",
    passed ? "pass" : "fail",
    `Internal links: ${count} (need ${minimum})`,
    passed
      ? "Enough links point to other pages on your site."
      : `Add ${minimum - count} more links to relevant pages on your site.`,
  );
}

function collectSchema(node: unknown, types: Set<string>, contexts: string[]) {
  if (Array.isArray(node)) {
    const items: unknown[] = node;
    for (const item of items) collectSchema(item, types, contexts);
    return;
  }
  if (typeof node !== "object" || node === null) return;
  const entries: [string, unknown][] = Object.entries(node);
  for (const [key, value] of entries) {
    if (key === "@type") {
      const values: unknown[] = Array.isArray(value) ? value : [value];
      for (const type of values) if (typeof type === "string") types.add(type);
    } else if (key === "@context") {
      contexts.push(JSON.stringify(value));
    } else {
      collectSchema(value, types, contexts);
    }
  }
}

function checkSchema(
  jsonLd: string | null,
  requireSchema: boolean,
  html: string,
): GateCheck {
  // A script tag in the body is never allowed, even when schema is skipped:
  // the CMS would publish whatever it runs.
  if (/<script\b/i.test(html)) {
    return gateCheck(
      "schema",
      "fail",
      "Schema: script in body",
      "Remove the <script> tag from the article body.",
    );
  }
  if (!requireSchema) {
    return gateCheck(
      "schema",
      "pass",
      "Schema: skipped, this CMS can't accept it",
      "This CMS has no place for JSON-LD, so none is sent.",
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonLd ?? "");
  } catch {
    return gateCheck(
      "schema",
      "fail",
      jsonLd?.trim() ? "Schema: invalid JSON" : "Schema: missing",
      "The JSON-LD is missing or does not parse, so regenerate it.",
    );
  }
  const types = new Set<string>();
  const contexts: string[] = [];
  collectSchema(parsed, types, contexts);
  const article = ["Article", "BlogPosting"].find((type) => types.has(type));
  if (!contexts.some((value) => value.includes("schema.org")) || !article) {
    return gateCheck(
      "schema",
      "fail",
      "Schema: no Article",
      "The JSON-LD needs an @context of schema.org and an @type of Article or BlogPosting.",
    );
  }
  const hasFaq = types.has("FAQPage");
  return gateCheck(
    "schema",
    "pass",
    `Schema: ${article}${hasFaq ? " + FAQPage" : ""}`,
    "The structured data is valid JSON-LD.",
  );
}

function checkAiPhrases(text: string): GateCheck {
  const haystack = text.toLowerCase().replace(/[‘’]/g, "'");
  const found = AI_TELL_PATTERNS.filter(({ pattern }) =>
    pattern.test(haystack),
  ).map(({ phrase }) => `"${phrase}"`);
  if (found.length === 0) {
    return gateCheck(
      "ai_phrases",
      "pass",
      "AI phrases: none found",
      "No stock AI phrasing found.",
    );
  }
  return gateCheck(
    "ai_phrases",
    "fail",
    `AI phrases: ${found.length} found`,
    `Rewrite these phrases: ${found.join(", ")}.`,
  );
}
