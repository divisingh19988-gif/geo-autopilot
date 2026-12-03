// Small string helpers for the quality gate. The HTML here is our own model
// output, so regex processing is enough: nothing in this file renders or
// sanitizes HTML for a browser.

// An opening <a> tag. Quoted attribute values may contain ">".
const ANCHOR_OPEN = /<a\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi;
// An opening <a> tag or a closing </a> tag, for walking links in order.
const ANCHOR_TAG = /<a\b(?:[^>"']|"[^"]*"|'[^']*')*>|<\/a\s*>/gi;

const BLOCK_PATTERN =
  /<(p|li|td|th|blockquote|h[1-6])\b[^>]*>([\s\S]*?)<\/\1\s*>/gi;
const BLOCK_BOUNDARY_TAGS =
  /<\/?(?:p|div|li|ul|ol|h[1-6]|br|hr|td|th|tr|table|thead|tbody|blockquote|section|article|header|footer|figure|figcaption|pre)\b[^>]*>/gi;
const NAMED_ENTITIES: Record<string, string> = {
  lt: "<",
  gt: ">",
  quot: '"',
  nbsp: " ",
};

const STATISTIC_PATTERNS = [
  /\d\s?%/,
  /\d\s*(?:percent|per cent)\b/i,
  /[$€£]\s?\d/,
  /\b(?:USD|EUR|GBP)\s?\d/i,
  /\d\s?(?:USD|EUR|GBP)\b/i,
  /\b\d+(?:\.\d+)?\s?x\b/i,
  /\b\d+(?:\.\d+)?\s+times\b/i,
  /\b(?:thousand|million|billion|trillion)\b/i,
];

type LinkTarget =
  | { kind: "relative" }
  | { kind: "fragment" }
  | { kind: "unsafe" }
  | { kind: "absolute"; url: string };

// Where links may point: the project domain (and its subdomains) and the
// pages the pipeline actually read, both normalized once.
export interface LinkPolicy {
  domain: string;
  sources: Set<string>;
}

export interface Block {
  tag: string; // lowercase tag name, "rest" for text outside known blocks
  html: string; // inner HTML of the block
}

function decodeEntities(text: string): string {
  return text
    .replace(/&(lt|gt|quot|nbsp);/gi, (_, name: string) => {
      return NAMED_ENTITIES[name.toLowerCase()] ?? "";
    })
    .replace(/&#(x[0-9a-f]+|\d+);/gi, (match, code: string) => {
      const value =
        code.startsWith("x") || code.startsWith("X")
          ? Number.parseInt(code.slice(1), 16)
          : Number.parseInt(code, 10);
      return value > 0 && value <= 0x10ffff
        ? String.fromCodePoint(value)
        : match;
    })
    .replace(/&amp;/gi, "&");
}

export function htmlToText(html: string): string {
  const withoutCode = html.replace(
    /<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,
    " ",
  );
  const withoutTags = withoutCode
    .replace(BLOCK_BOUNDARY_TAGS, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]*>/g, "");
  return decodeEntities(withoutTags).replace(/\s+/g, " ").trim();
}

// Lowercase words made of letters and digits, in any script.
export function toWords(text: string): string[] {
  return text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

// Paragraphs, list items, table cells, quotes and headings, in document
// order. Any text left outside them comes last as one "rest" block, so a
// statistic in a bare <div> is still checked.
export function extractBlocks(html: string): Block[] {
  const blocks: Block[] = [];
  const rest = html.replace(BLOCK_PATTERN, (_, tag: string, inner: string) => {
    blocks.push({ tag: tag.toLowerCase(), html: inner });
    return " ";
  });
  if (htmlToText(rest) !== "") blocks.push({ tag: "rest", html: rest });
  return blocks;
}

function getHref(anchorTag: string): string | null {
  const match = /\shref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i.exec(
    anchorTag,
  );
  if (!match) return null;
  return decodeEntities(match[1] ?? match[2] ?? match[3] ?? "").trim();
}

// "https://www.Example.com/blog" -> "example.com"
function normalizeDomain(domain: string): string {
  return domain
    .trim()
    .toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, "")
    .replace(/[/?#].*$/, "")
    .replace(/:\d+$/, "")
    .replace(/^www\./, "")
    .replace(/\.$/, "");
}

// Compares two links to the same page: http and https, a leading "www.", the
// hash, utm_* params and a trailing slash are all ignored. Null when the
// value is not an absolute http(s) URL.
function normalizeUrl(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  parsed.hash = "";
  for (const key of Array.from(parsed.searchParams.keys())) {
    if (key.toLowerCase().startsWith("utm_")) parsed.searchParams.delete(key);
  }
  const query = parsed.searchParams.toString();
  const path = parsed.pathname.replace(/\/+$/, "");
  const host = parsed.host.replace(/^www\./, "");
  return `//${host}${path}${query ? `?${query}` : ""}`;
}

export function makeLinkPolicy(
  projectDomain: string,
  sourceUrls: string[],
): LinkPolicy {
  return {
    domain: normalizeDomain(projectDomain),
    sources: new Set(sourceUrls.flatMap((url) => normalizeUrl(url) ?? [])),
  };
}

const IGNORED_IN_HREF = /[\s\p{Cc}]/gu;

function classifyHref(href: string): LinkTarget {
  // Browsers drop whitespace and control characters inside a URL and read
  // "\" as "/", which is how "java script:" and "/\evil.com" tricks get past
  // naive checks.
  const compact = href.replace(IGNORED_IN_HREF, "").replaceAll("\\", "/");
  if (compact.startsWith("#")) return { kind: "fragment" };
  if (compact.startsWith("//")) {
    return { kind: "absolute", url: `https:${compact}` };
  }
  if (!/^[a-z][a-z0-9+.-]*:/i.test(compact)) return { kind: "relative" };
  if (/^https?:/i.test(compact)) return { kind: "absolute", url: compact };
  return { kind: "unsafe" };
}

function isProjectUrl(url: string, policy: LinkPolicy): boolean {
  if (policy.domain === "") return false;
  try {
    const host = new URL(url).hostname.replace(/^www\./, "").replace(/\.$/, "");
    return host === policy.domain || host.endsWith(`.${policy.domain}`);
  } catch {
    return false;
  }
}

export function isSourceHref(href: string, policy: LinkPolicy): boolean {
  const target = classifyHref(href);
  if (target.kind !== "absolute") return false;
  const normalized = normalizeUrl(target.url);
  return normalized !== null && policy.sources.has(normalized);
}

// A link to another page of the project site. Same-page "#" links don't count.
export function isInternalHref(href: string, policy: LinkPolicy): boolean {
  const target = classifyHref(href);
  if (target.kind === "relative") return true;
  return target.kind === "absolute" && isProjectUrl(target.url, policy);
}

function isAllowedHref(href: string, policy: LinkPolicy): boolean {
  const target = classifyHref(href);
  if (target.kind === "unsafe") return false;
  if (target.kind !== "absolute") return true;
  return isProjectUrl(target.url, policy) || isSourceHref(href, policy);
}

export function hrefsIn(html: string): string[] {
  return Array.from(html.matchAll(ANCHOR_OPEN)).flatMap(
    (match) => getHref(match[0]) ?? [],
  );
}

// Unwraps every disallowed link: the opening tag and its matching closing tag
// go, the anchor text stays. Anchors cannot nest, so one flag is enough.
export function removeDisallowedLinks(
  html: string,
  policy: LinkPolicy,
): { html: string; stripped: string[] } {
  const stripped: string[] = [];
  let dropping = false;
  const cleaned = html.replace(ANCHOR_TAG, (tag) => {
    if (tag.startsWith("</")) {
      if (!dropping) return tag;
      dropping = false;
      return "";
    }
    const href = getHref(tag);
    if (href === null || isAllowedHref(href, policy)) {
      dropping = false;
      return tag;
    }
    stripped.push(href);
    dropping = true;
    return "";
  });
  return { html: cleaned, stripped };
}

// A number with a unit or scale, or any number of 1,000 or more that is not
// a bare year.
export function isStatistic(sentence: string): boolean {
  if (STATISTIC_PATTERNS.some((pattern) => pattern.test(sentence))) return true;
  for (const match of sentence.matchAll(/\d[\d,]*/g)) {
    const digits = match[0].replace(/,+$/, "");
    const value = Number(digits.replaceAll(",", ""));
    const isYear = /^\d{4}$/.test(digits) && value >= 1900 && value <= 2100;
    if (value >= 1000 && !isYear) return true;
  }
  return false;
}

export function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+(?=["'([]?[\p{Lu}\p{N}])/u)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence !== "");
}

export function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 3)}...`;
}
