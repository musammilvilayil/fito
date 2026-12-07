import { describe, expect, it } from "vitest";
import { timeLabel } from "@/shared/class-time";
import { gymClassSchema, gymClassUpdateSchema } from "@/shared/schemas/classes";

describe("class timetable", () => {
  it("formats times", () => {
    expect(timeLabel("07:30")).toBe("7:30 am");
    expect(timeLabel("12:00", 45)).toBe("12:00 pm – 12:45 pm");
    expect(timeLabel("23:30", 60)).toBe("11:30 pm – 12:30 am");
  });

  it("validates a new class", () => {
    const ok = gymClassSchema.safeParse({ name: "Yoga", weekdays: ["0", "2"], startTime: "06:30", durationMinutes: "60", capacity: "15", trainerStaffId: "" });
    expect(ok.success).toBe(true);
    if (ok.success) {
      expect(ok.data.weekdays).toEqual([0, 2]);
      expect(ok.data.trainerStaffId).toBeNull();
    }
    expect(gymClassSchema.safeParse({ name: "Yoga", weekdays: [], startTime: "06:30", durationMinutes: 60, capacity: 15 }).success).toBe(false);
    expect(gymClassSchema.safeParse({ name: "Yoga", weekdays: [1], startTime: "6:30", durationMinutes: 60, capacity: 15 }).success).toBe(false);
    expect(gymClassSchema.safeParse({ name: "Yoga", weekdays: [1], startTime: "06:30", durationMinutes: 5, capacity: 15 }).success).toBe(false);
  });

  it("edits one weekday", () => {
    expect(gymClassUpdateSchema.safeParse({ name: "HIIT", weekday: "4", startTime: "18:00", durationMinutes: 45, capacity: 10 }).success).toBe(true);
  });
});
