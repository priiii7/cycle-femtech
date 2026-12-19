import type { DayLog } from "@femtech/schemas";
import { describe, expect, it } from "vitest";
import { mergeDayLog } from "../src/merge.ts";

const base: DayLog = { date: "2026-12-01", flow: "medium", symptoms: ["cramps"], pain: 4 };
const at = (t: number, value: DayLog | null) => ({ value, at: t });
const edit = (patch: Partial<DayLog>): DayLog => ({ ...base, ...patch });

describe("mergeDayLog with a common ancestor", () => {
  it("keeps both sides' edits to different fields", () => {
    const local = edit({ pain: 7 });
    const remote = edit({ note: "rested" });
    expect(mergeDayLog(base, at(1, local), at(2, remote))).toEqual(edit({ pain: 7, note: "rested" }));
  });

  it("lets the later change win when both edit the same field", () => {
    expect(mergeDayLog(base, at(5, edit({ flow: "heavy" })), at(9, edit({ flow: "light" })))!.flow).toBe("light");
    expect(mergeDayLog(base, at(9, edit({ flow: "heavy" })), at(5, edit({ flow: "light" })))!.flow).toBe("heavy");
  });

  it("breaks exact-time ties the same way whichever device is merging", () => {
    const a = edit({ flow: "heavy" });
    const b = edit({ flow: "light" });
    expect(mergeDayLog(base, at(5, a), at(5, b))).toEqual(mergeDayLog(base, at(5, b), at(5, a)));
  });

  it("merges symptoms per item: additions and removals from both sides survive", () => {
    const local = edit({ symptoms: ["cramps", "acne"] }); // added acne
    const remote = edit({ symptoms: ["bloating"] }); // removed cramps, added bloating
    expect(mergeDayLog(base, at(1, local), at(2, remote))!.symptoms).toEqual(["acne", "bloating"]);
  });

  it("can clear an optional field: removing pain on one side wins if the other side didn't touch it", () => {
    const { pain: _drop, ...noPain } = base;
    expect(mergeDayLog(base, at(1, noPain as DayLog), at(2, base))).toEqual(noPain);
  });

  it("applies a delete if the other side didn't change anything", () => {
    expect(mergeDayLog(base, at(1, null), at(2, base))).toBeNull();
    expect(mergeDayLog(base, at(9, base), at(2, null))).toBeNull();
  });

  it("keeps an edit made after a delete, and applies a delete made after an edit", () => {
    expect(mergeDayLog(base, at(1, null), at(2, edit({ pain: 9 })))).toEqual(edit({ pain: 9 }));
    expect(mergeDayLog(base, at(3, null), at(2, edit({ pain: 9 })))).toBeNull();
  });
});

describe("mergeDayLog without a common ancestor (same date logged offline on two devices)", () => {
  it("unions symptoms and keeps every filled field", () => {
    const a: DayLog = { date: "2026-12-01", flow: "heavy", symptoms: ["acne"], pain: 6 };
    const b: DayLog = { date: "2026-12-01", flow: "heavy", symptoms: ["cramps"], note: "work from home" };
    expect(mergeDayLog(undefined, at(1, a), at(2, b))).toEqual({
      date: "2026-12-01",
      flow: "heavy",
      symptoms: ["acne", "cramps"],
      pain: 6,
      note: "work from home",
    });
  });

  it("uses the later value when both filled the same field differently", () => {
    const a: DayLog = { date: "2026-12-01", flow: "heavy", symptoms: [] };
    const b: DayLog = { date: "2026-12-01", flow: "light", symptoms: [] };
    expect(mergeDayLog(undefined, at(1, a), at(2, b))!.flow).toBe("light");
  });

  it("is order-independent, so every device reaches the same result", () => {
    const a: DayLog = { date: "2026-12-01", flow: "heavy", symptoms: ["acne"], pain: 3 };
    const b: DayLog = { date: "2026-12-01", flow: "spotting", symptoms: ["cramps"], pain: 8 };
    expect(mergeDayLog(undefined, at(4, a), at(4, b))).toEqual(mergeDayLog(undefined, at(4, b), at(4, a)));
  });
});
