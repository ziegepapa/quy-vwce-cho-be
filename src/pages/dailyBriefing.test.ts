import { describe, expect, it } from "vitest";
import { buildDailyBriefing, dayChangeFromPoints } from "./dailyBriefing";

const HISTORY = [
  { date: "2026-09-28", price: 168.0 },
  { date: "2026-09-29", price: 169.4 },
  { date: "2026-09-30", price: 169.78 },
];

describe("buildDailyBriefing", () => {
  it("keeps only contribution and milestone outputs", () => {
    const briefing = buildDailyBriefing({assets:2000,contributionDay:15,now:new Date("2026-10-01T08:00:00")});
    expect(briefing).toEqual({nextMilestone:{target:2500,remaining:500,progressPct:80},daysToNextContribution:15});
    expect(briefing).not.toHaveProperty("priceToday");
    expect(briefing).not.toHaveProperty("priceChange");
    expect(briefing).not.toHaveProperty("valueDeltaEstimate");
  });
  it("preserves previous-close arithmetic independently of briefing", () => {
    expect(dayChangeFromPoints(HISTORY)?.direction).toBe("up");
    expect(dayChangeFromPoints(HISTORY)?.pct).toBeCloseTo((169.78-169.4)/169.4*100,6);
    expect(dayChangeFromPoints([{date:"2026-09-29",price:170},{date:"2026-09-30",price:169}])?.direction).toBe("down");
    expect(dayChangeFromPoints([{date:"2026-09-29",price:169},{date:"2026-09-30",price:169}])).toEqual({direction:"flat",pct:0});
  });
  it("ignores invalid points and sorts unsorted input", () => {
    expect(dayChangeFromPoints([HISTORY[2],{date:"not-a-date",price:1},{date:"2026-09-29",price:-5},HISTORY[0],{date:"2026-09-27",price:NaN}])?.pct).toBeCloseTo((169.78-168)/168*100,6);
  });
  it("returns no day move for missing or single-point history", () => {
    expect(dayChangeFromPoints([])).toBeNull();
    expect(dayChangeFromPoints([HISTORY[2]])).toBeNull();
  });

  it("finds the next milestone above current assets", () => {
    const briefing = buildDailyBriefing({
      assets: 9200,
      contributionDay: null,
    });
    expect(briefing.nextMilestone?.target).toBe(10000);
    expect(briefing.nextMilestone?.remaining).toBeCloseTo(800, 6);
    expect(briefing.nextMilestone?.progressPct).toBeCloseTo(92, 6);

    const topped = buildDailyBriefing({
      assets: 2_000_000,
      contributionDay: null,
    });
    expect(topped.nextMilestone).toBeNull();
  });

  it("counts days to the next contribution date", () => {
    const upcoming = buildDailyBriefing({
      assets: 100,
      contributionDay: 15,
      now: new Date("2026-10-01T08:00:00"),
    });
    expect(upcoming.daysToNextContribution).toBe(15);

    // after the 15th, rolls to next month
    const rolled = buildDailyBriefing({
      assets: 100,
      contributionDay: 15,
      now: new Date("2026-10-20T08:00:00"),
    });
    expect(rolled.daysToNextContribution).toBe(27);

    const invalid = buildDailyBriefing({
      assets: 100,
      contributionDay: 31,
    });
    expect(invalid.daysToNextContribution).toBeNull();
  });
});

describe("dayChangeFromPoints", () => {
  it("computes the day move from a fund's own history", () => {
    const change = dayChangeFromPoints([
      { date: "2026-10-14", price: 4.4 },
      { date: "2026-10-15", price: 4.4045 },
    ]);
    expect(change?.direction).toBe("up");
    expect(change?.pct).toBeCloseTo(((4.4045 - 4.4) / 4.4) * 100, 6);
  });

  it("returns null with fewer than 2 valid closes", () => {
    expect(dayChangeFromPoints([{ date: "2026-10-15", price: 4.4045 }])).toBeNull();
    expect(dayChangeFromPoints([])).toBeNull();
    expect(dayChangeFromPoints([
      { date: "2026-10-14", price: 0 },
      { date: "2026-10-15", price: 4.4045 },
    ])).toBeNull();
  });
});
