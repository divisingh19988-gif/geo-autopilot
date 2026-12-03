import { describe, expect, it } from "vitest";
import { webflowSafeHtml } from "./html";

describe("webflowSafeHtml", () => {
  it("turns table rows into list items and drops scripts", () => {
    const html = [
      "<h2>Pricing</h2>",
      "<table><thead><tr><th>Plan</th><th>Price</th></tr></thead>",
      "<tbody><tr><td>Pro</td><td>$49</td></tr></tbody></table>",
      "<table><tr><td>A</td><td>B</td><td>C</td></tr></table>",
      '<script type="application/ld+json">{}</script>',
    ].join("");

    expect(webflowSafeHtml(html)).toBe(
      "<h2>Pricing</h2><ul><li>Plan : Price</li><li>Pro : $49</li></ul><ul><li>A, B, C</li></ul>",
    );
  });
});
