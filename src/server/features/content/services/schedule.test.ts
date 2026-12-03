import { describe, expect, it } from "vitest";
import { isValidTimeZone, nextPublishSlot, zonedTimeToUtc } from "./schedule";

describe("publish scheduling", () => {
  it("converts a wall-clock time in a zone to UTC, across a DST change", () => {
    // Berlin is UTC+1 in winter and UTC+2 in summer.
    expect(
      zonedTimeToUtc(
        { year: 2026, month: 12, day: 10, hour: 9 },
        "Europe/Berlin",
      ).toISOString(),
    ).toBe("2026-12-10T08:00:00.000Z");
    expect(
      zonedTimeToUtc(
        { year: 2026, month: 7, day: 10, hour: 9 },
        "Europe/Berlin",
      ).toISOString(),
    ).toBe("2026-07-10T07:00:00.000Z");
  });

  it("picks tomorrow at the publish hour when nothing is scheduled", () => {
    const slot = nextPublishSlot({
      now: new Date("2026-12-02T15:00:00Z"),
      timeZone: "Europe/Berlin",
      publishHour: 9,
      postsPerWeek: 2,
      taken: [],
    });
    expect(slot.toISOString()).toBe("2026-12-03T08:00:00.000Z");
  });

  it("keeps the weekly cadence away from posts already scheduled", () => {
    const slot = nextPublishSlot({
      now: new Date("2026-12-02T15:00:00Z"),
      timeZone: "UTC",
      publishHour: 9,
      postsPerWeek: 2,
      taken: [new Date("2026-12-03T09:00:00Z")],
    });
    // 2 a week is one every 3 days: Dec 3 is taken, so Dec 6.
    expect(slot.toISOString()).toBe("2026-12-06T09:00:00.000Z");
  });

  it("rejects an unknown timezone", () => {
    expect(isValidTimeZone("Europe/Berlin")).toBe(true);
    expect(isValidTimeZone("Mars/Olympus")).toBe(false);
  });
});
