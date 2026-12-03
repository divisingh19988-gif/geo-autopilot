import { describe, expect, it, vi } from "vitest";
import type { AlertEventRow } from "@/server/features/alerts/repositories/AlertRepository";
import { renderDigestHtml } from "./weeklyDigest";

vi.mock("@/server/features/reports/services/ReportService", () => ({
  ReportService: {},
}));
vi.mock("@/server/features/projects/repositories/ProjectRepository", () => ({
  ProjectRepository: {},
}));
vi.mock("@/server/features/alerts/repositories/AlertRepository", () => ({
  AlertRepository: {},
}));
vi.mock("@/server/features/alerts/services/AlertService", () => ({
  AlertService: {},
}));
vi.mock("@/server/features/content/repositories/ContentRepository", () => ({
  ContentRepository: {},
}));

function event(type: string, title: string): AlertEventRow {
  return {
    id: title,
    projectId: "p1",
    organizationId: "o1",
    type,
    severity: "warning",
    title,
    body: "",
    link: null,
    dedupeKey: title,
    sentAt: null,
    sendError: null,
    createdAt: "2026-12-01T00:00:00Z",
  };
}

describe("weekly digest", () => {
  it("files each change under its section and escapes page text", () => {
    const html = renderDigestHtml({
      projectName: "Acme <Corp>",
      weekOf: "2026-11-24",
      events: [
        event("rank_drop", "crm dropped 4 to 15"),
        event("backlinks_new", "<b>3</b> new domains"),
      ],
      published: [],
      waiting: 2,
      scheduled: 1,
      spentThisMonthUsd: 1.234,
    });

    expect(html).toContain("Acme &lt;Corp&gt;");
    expect(html).toContain("&lt;b&gt;3&lt;/b&gt; new domains");
    expect(html.indexOf("crm dropped")).toBeLessThan(
      html.indexOf("<h2>Backlinks</h2>"),
    );
    expect(html).not.toContain("<script");
    expect(html.trim().endsWith("</html>")).toBe(true);
  });
});
