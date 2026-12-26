import { describe, expect, it } from "vitest";
import { cardSvg, dayLabel } from "../lib/card";

const base = { live: true, train: "12015", name: "New Delhi - Daurai Shatabdi Express", where: "Moving towards Jaipur Jn", checkedAt: "15:10 IST", stations: [{ name: "New Delhi", passed: true }, { name: "Daurai", passed: false }] };

describe("cardSvg", () => {
  it("shows the delay and the live label", () => {
    const svg = cardSvg({ ...base, delay: 24 });
    expect(svg).toContain("24 min late");
    expect(svg).toContain("LIVE FROM RAILSAMAY");
    expect(svg.startsWith("<svg")).toBe(true);
  });
  it("escapes text so a station or train name can't break the SVG", () => {
    const svg = cardSvg({ ...base, delay: 0, where: "<script>&" });
    expect(svg).toContain("&lt;script&gt;&amp;");
    expect(svg).not.toContain("<script>");
    expect(svg).toContain("On time");
  });
  it("has a plain fallback with no stations", () => {
    const svg = cardSvg({ ...base, delay: null, stations: [] });
    expect(svg).toContain("No live data");
    expect(svg).toContain("RAILSAMAY ·");
  });
});

describe("dayLabel", () => {
  it("names the day of an older run", () => {
    expect(dayLabel("2026-12-25", "2026-12-26")).toBe("YESTERDAY ON RAILSAMAY");
    expect(dayLabel("2027-01-28", "2027-01-31")).toBe("LAST REAL RUN ON RAILSAMAY · JAN 28");
  });
});
