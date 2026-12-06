import { describe, expect, it } from "vitest";
import { remindersDue, weekKey } from "@/shared/reminders";

const base = { today: "2026-12-07", validUntil: null as string | null, frozen: false, duePaise: 0, dueSince: null as string | null };

describe("remindersDue", () => {
  it("warns a week ahead, then the day before, then after it ends", () => {
    expect(remindersDue({ ...base, validUntil: "2026-12-14" })).toEqual([{ kind: "expiring_7", key: "2026-12-14" }]);
    expect(remindersDue({ ...base, validUntil: "2026-12-09" })).toEqual([{ kind: "expiring_7", key: "2026-12-09" }]);
    expect(remindersDue({ ...base, validUntil: "2026-12-08" })).toEqual([{ kind: "expiring_1", key: "2026-12-08" }]);
    expect(remindersDue({ ...base, validUntil: "2026-12-07" })).toEqual([{ kind: "expiring_1", key: "2026-12-07" }]);
    expect(remindersDue({ ...base, validUntil: "2026-12-05" })).toEqual([{ kind: "expired", key: "2026-12-05" }]);
  });

  it("stays quiet far from the end, long after it, or while frozen", () => {
    expect(remindersDue({ ...base, validUntil: "2026-12-20" })).toEqual([]);
    expect(remindersDue({ ...base, validUntil: "2026-11-20" })).toEqual([]);
    expect(remindersDue({ ...base, validUntil: "2026-12-08", frozen: true })).toEqual([]);
  });

  it("reminds about dues once a week, not on a sale made today", () => {
    expect(remindersDue({ ...base, duePaise: 50000, dueSince: "2026-12-01" })).toEqual([{ kind: "dues", key: "2026-W50" }]);
    expect(remindersDue({ ...base, duePaise: 50000, dueSince: "2026-12-06" })).toEqual([]);
  });
});

describe("weekKey", () => {
  it("uses ISO weeks across the year boundary", () => {
    expect(weekKey("2026-12-07")).toBe("2026-W50");
    expect(weekKey("2027-01-01")).toBe("2026-W53");
    expect(weekKey("2027-01-04")).toBe("2027-W01");
    expect(weekKey("2026-01-01")).toBe("2026-W01");
  });
});
