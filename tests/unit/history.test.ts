import { describe, expect, it } from "vitest";
import {
  countPoints,
  dailyWindow,
  fillDailySeries,
  formatDelta,
  seriesDelta,
  todayUtc,
} from "@/lib/scoring/history";

const TODAY = "2026-03-10";

describe("dailyWindow", () => {
  it("returns consecutive UTC days ending today, across month boundaries", () => {
    expect(dailyWindow(4, "2026-03-02")).toEqual(["2026-02-27", "2026-02-28", "2026-03-01", "2026-03-02"]);
  });

  it("derives today from the UTC date", () => {
    expect(todayUtc(new Date("2026-03-10T23:30:00-08:00"))).toBe("2026-03-11");
  });
});

describe("fillDailySeries", () => {
  it("returns exactly `days` values, all null with no points", () => {
    expect(fillDailySeries([], 5, TODAY)).toEqual([null, null, null, null, null]);
  });

  it("leaves days before the first snapshot null and carries forward across gaps", () => {
    const series = fillDailySeries(
      [
        { day: "2026-03-07", value: 40 },
        { day: "2026-03-09", value: 55 },
      ],
      5,
      TODAY,
    );
    expect(series).toEqual([null, 40, 40, 55, 55]);
  });

  it("handles a single point", () => {
    expect(fillDailySeries([{ day: TODAY, value: 70 }], 3, TODAY)).toEqual([null, null, 70]);
  });

  it("seeds the first value from a point older than the window", () => {
    const series = fillDailySeries(
      [
        { day: "2026-01-01", value: 12 },
        { day: "2026-03-09", value: 20 },
      ],
      3,
      TODAY,
    );
    expect(series).toEqual([12, 20, 20]);
  });

  it("is order-independent and ignores points after today", () => {
    const series = fillDailySeries(
      [
        { day: "2026-03-11", value: 99 },
        { day: "2026-03-10", value: 30 },
        { day: "2026-03-08", value: 10 },
      ],
      3,
      TODAY,
    );
    expect(series).toEqual([10, 10, 30]);
  });
});

describe("seriesDelta", () => {
  it("is null below two known points", () => {
    expect(seriesDelta([null, null])).toBeNull();
    expect(seriesDelta([null, 5])).toBeNull();
  });

  it("measures first to last known value", () => {
    expect(seriesDelta([null, 40, 45, null, 38])).toEqual({ first: 40, last: 38, delta: -2 });
    expect(countPoints([null, 40, 45, null, 38])).toBe(3);
  });
});

describe("formatDelta", () => {
  it("uses a typographic minus and ±0", () => {
    expect(formatDelta(3.4)).toBe("+3");
    expect(formatDelta(-5.2)).toBe("−5");
    expect(formatDelta(0.3)).toBe("±0");
  });
});
