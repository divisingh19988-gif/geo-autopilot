import { describe, expect, it } from "vitest";
import {
  detectAiChanges,
  detectAuditChanges,
  detectBacklinkChanges,
  detectRankChanges,
  type AiAnswer,
  type RankKeyword,
} from "./detectors";

// ---------------------------------------------------------------------------
// Rank
// ---------------------------------------------------------------------------

const thresholds = { dropThreshold: 5, minVolume: 50 };
const crm: RankKeyword = {
  id: "kw1",
  keyword: "best crm for freelancers",
  searchVolume: 320,
};

/** One desktop position per run for keyword kw1, oldest first. */
function rank(positions: Array<number | null>, keyword: RankKeyword = crm) {
  return detectRankChanges(
    {
      projectId: "p1",
      keywords: [keyword],
      runs: positions.map((position, i) => ({
        id: `run${i}`,
        snapshots: [
          { trackingKeywordId: keyword.id, device: "desktop", position },
        ],
      })),
    },
    thresholds,
  );
}

describe("detectRankChanges", () => {
  it("ignores a one-run blip", () => {
    expect(rank([4, 12])).toEqual([]);
    expect(rank([4, 12, 4])).toEqual([]);
  });

  it("alerts once on a drop that persisted over two runs", () => {
    expect(rank([11, 17, 18])).toEqual([
      {
        type: "rank_drop",
        severity: "warning",
        title: '"best crm for freelancers" dropped 11 to 18 (desktop)',
        body: "Last positions: 11, 17, 18. Search volume 320.",
        link: "/p/p1/rank-tracking",
        dedupeKey: "rank_drop:kw1:desktop:run2",
      },
    ]);
    // The next run starts from the dropped position: nothing new to say.
    expect(rank([11, 17, 18, 18])).toEqual([]);
  });

  it("alerts on a large single drop, and only once", () => {
    expect(rank([12, 14, 2, 15])).toMatchObject([
      {
        type: "rank_drop",
        title: '"best crm for freelancers" dropped 2 to 15 (desktop)',
      },
    ]);
    expect(rank([14, 2, 15, 15])).toEqual([]);
  });

  it("alerts when the keyword falls out of the top 20", () => {
    expect(rank([3, null])).toMatchObject([
      {
        type: "rank_drop",
        title:
          '"best crm for freelancers" dropped 3 to not in top 20 (desktop)',
      },
    ]);
  });

  it("raises top10_lost instead of rank_drop for the same keyword", () => {
    expect(rank([8, 14, 16])).toEqual([
      expect.objectContaining({ type: "top10_lost", severity: "critical" }),
    ]);
  });

  it("ignores keywords below the minimum search volume", () => {
    expect(rank([11, 17, 18], { ...crm, searchVolume: 10 })).toEqual([]);
    expect(rank([11, 17, 18], { ...crm, searchVolume: null })).toHaveLength(1);
  });

  it("gives the same change the same dedupe key", () => {
    expect(rank([11, 17, 18])[0]?.dedupeKey).toBe(
      rank([11, 17, 18])[0]?.dedupeKey,
    );
  });
});

// ---------------------------------------------------------------------------
// AI visibility
// ---------------------------------------------------------------------------

function answer(overrides: Partial<AiAnswer> = {}): AiAnswer {
  return {
    promptId: "pr1",
    prompt: "best crm for freelancers",
    engine: "chatgpt",
    answered: true,
    matches: [
      { domain: "acme.com", own: true, cited: false },
      { domain: "rival.com", own: false, cited: false },
    ],
    ...overrides,
  };
}

function cited(own: boolean, rival: boolean) {
  return [
    { domain: "acme.com", own: true, cited: own },
    { domain: "rival.com", own: false, cited: rival },
  ];
}

function ai(before: AiAnswer[] | null, now: AiAnswer[]) {
  return detectAiChanges({
    projectId: "p1",
    current: { runId: "r2", answers: now },
    previous: before ? { runId: "r1", answers: before } : null,
  });
}

describe("detectAiChanges", () => {
  it("alerts once per prompt when the brand loses citations, listing engines", () => {
    const alerts = ai(
      [
        answer({ matches: cited(true, false) }),
        answer({ engine: "gemini", matches: cited(true, false) }),
      ],
      [answer(), answer({ engine: "gemini" })],
    );
    expect(alerts).toEqual([
      {
        type: "ai_citation_lost",
        severity: "warning",
        title: 'No longer cited for "best crm for freelancers"',
        body: "Engines: ChatGPT, Gemini.",
        link: "/p/p1/ai-visibility/prompts/pr1",
        dedupeKey: "ai_citation_lost:pr1:r2",
      },
    ]);
  });

  it("does not call a failed answer a lost citation", () => {
    expect(
      ai(
        [answer({ matches: cited(true, false) })],
        [answer({ answered: false })],
      ),
    ).toEqual([]);
  });

  it("alerts when the brand gains a citation", () => {
    expect(ai([answer()], [answer({ matches: cited(true, false) })])).toEqual([
      expect.objectContaining({ type: "ai_citation_gained", severity: "info" }),
    ]);
  });

  it("alerts on a tracked competitor cited for the first time", () => {
    expect(ai([answer()], [answer({ matches: cited(false, true) })])).toEqual([
      expect.objectContaining({
        type: "ai_competitor_new",
        title: 'rival.com now cited for "best crm for freelancers"',
      }),
    ]);
    // Cited anywhere in the previous run means it is not new.
    expect(
      ai(
        [answer({ promptId: "pr2", matches: cited(false, true) })],
        [answer({ matches: cited(false, true) })],
      ),
    ).toEqual([]);
  });

  it("raises nothing without a previous run", () => {
    expect(ai(null, [answer({ matches: cited(true, true) })])).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Backlinks and audit
// ---------------------------------------------------------------------------

describe("detectBacklinkChanges", () => {
  it("raises one alert per direction, listing up to 10 domains", () => {
    const lost = Array.from({ length: 12 }, (_, i) => `d${i}.com`);
    const alerts = detectBacklinkChanges({
      projectId: "p1",
      newDomains: ["new.com"],
      lostDomains: lost,
      runDate: "2026-12-03",
    });
    expect(alerts.map((a) => [a.type, a.severity])).toEqual([
      ["backlinks_lost", "warning"],
      ["backlinks_new", "info"],
    ]);
    expect(alerts[0]?.body).toBe(`${lost.slice(0, 10).join(", ")} +2 more`);
  });

  it("raises nothing when nothing changed", () => {
    expect(
      detectBacklinkChanges({
        projectId: "p1",
        newDomains: [],
        lostDomains: [],
        runDate: "2026-12-03",
      }),
    ).toEqual([]);
  });
});

describe("detectAuditChanges", () => {
  const previous = {
    auditId: "a1",
    issues: [
      { issueType: "broken-link", severity: "critical" as const, pages: 2 },
    ],
  };

  it("alerts once on critical issue types the previous audit did not have", () => {
    const alerts = detectAuditChanges({
      projectId: "p1",
      previous,
      current: {
        auditId: "a2",
        issues: [
          { issueType: "broken-link", severity: "critical", pages: 3 },
          { issueType: "blocked-page", severity: "critical", pages: 4 },
          { issueType: "custom-check", severity: "critical", pages: 1 },
          { issueType: "missing-title", severity: "warning", pages: 9 },
        ],
      },
    });
    expect(alerts).toEqual([
      {
        type: "audit_new_critical",
        severity: "critical",
        title: "2 new critical issue types in the latest audit",
        body: "Crawler was blocked (4 pages), custom-check (1 page)",
        link: "/p/p1/audit?auditId=a2",
        dedupeKey: "audit_new_critical:a2",
      },
    ]);
  });

  it("raises nothing without a previous audit", () => {
    expect(
      detectAuditChanges({
        projectId: "p1",
        previous: null,
        current: previous,
      }),
    ).toEqual([]);
  });
});
