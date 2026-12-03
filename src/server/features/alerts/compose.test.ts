import { describe, expect, it } from "vitest";
import { applyDailyCap, composeAlertMessage } from "./compose";
import type { AlertDraft } from "./types";

function alert(overrides: Partial<AlertDraft> = {}): AlertDraft {
  return {
    type: "rank_drop",
    severity: "warning",
    title: "a dropped 4 to 15",
    body: "",
    link: "/p/p1/rank-tracking",
    dedupeKey: "k",
    ...overrides,
  };
}

function sectionTexts(blocks: unknown[]) {
  return JSON.stringify(blocks);
}

describe("composeAlertMessage", () => {
  it("shows at most 10 alerts and says how many more there are", () => {
    const message = composeAlertMessage({
      projectName: "Acme",
      appUrl: null,
      alerts: Array.from({ length: 13 }, () => alert()),
    });
    const text = sectionTexts(message.blocks);
    expect(text.match(/"type":"section"/g)).toHaveLength(10);
    expect(text).toContain("+3 more in geo-autopilot");
  });

  it("escapes <, > and & in user text so it cannot become a link or mention", () => {
    const message = composeAlertMessage({
      projectName: "Acme",
      appUrl: null,
      alerts: [alert({ title: "<!channel> & <https://evil.example|x>" })],
    });
    const text = sectionTexts(message.blocks);
    expect(text).toContain(
      "&lt;!channel&gt; &amp; &lt;https://evil.example|x&gt;",
    );
    expect(text).not.toContain("<!channel>");
    expect(message.text).not.toContain("<!channel>");
  });

  it("links each alert into the app when appUrl is set", () => {
    const message = composeAlertMessage({
      projectName: "Acme",
      appUrl: "https://seo.example.com/",
      alerts: [alert()],
    });
    expect(sectionTexts(message.blocks)).toContain(
      "<https://seo.example.com/p/p1/rank-tracking|a dropped 4 to 15>",
    );
  });
});

describe("applyDailyCap", () => {
  it("sends only what fits under the cap and counts the rest", () => {
    expect(applyDailyCap([1, 2, 3, 4], 17, 20)).toEqual({
      send: [1, 2, 3],
      dropped: 1,
    });
    expect(applyDailyCap([1, 2], 25, 20)).toEqual({ send: [], dropped: 2 });
  });
});
