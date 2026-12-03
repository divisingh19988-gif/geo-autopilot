// Regex-based HTML handling: the input is our own generated article HTML,
// not arbitrary pages.

const SCRIPT_RE = /<script\b[^>]*>[\s\S]*?<\/script\s*>/gi;
const TABLE_RE = /<table\b[^>]*>([\s\S]*?)<\/table\s*>/gi;
const ROW_RE = /<tr\b[^>]*>([\s\S]*?)<\/tr\s*>/gi;
const CELL_RE = /<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]\s*>/gi;

/** Lowercase ASCII words joined by hyphens, at most 80 characters. */
export function slugify(text: string): string {
  const slug = text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/, "");
  return slug || "post";
}

export function stripScripts(html: string): string {
  return html.replace(SCRIPT_RE, "");
}

/** Webflow rich text can't hold scripts or tables: drop the scripts and turn
 *  each table row into a list item. */
export function webflowSafeHtml(html: string): string {
  return stripScripts(html).replace(TABLE_RE, (_table, inner: string) => {
    const items = Array.from(inner.matchAll(ROW_RE), ([, row = ""]) => {
      const cells = Array.from(row.matchAll(CELL_RE), ([, cell = ""]) =>
        cell.trim(),
      );
      return cells.join(cells.length === 2 ? " : " : ", ");
    })
      .filter(Boolean)
      .map((item) => `<li>${item}</li>`);
    return `<ul>${items.join("")}</ul>`;
  });
}

/** A JSON-LD script tag. "<" is escaped so the text can't close the tag early. */
export function jsonLdScript(jsonLd: string): string {
  return `<script type="application/ld+json">${jsonLd.replace(/</g, "\\u003c")}</script>`;
}
