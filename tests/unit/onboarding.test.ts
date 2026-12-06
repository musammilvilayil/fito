import { describe, expect, it } from "vitest";
import { ageOn, bmi, bmiBand, bodyStepSchema, onboardingSchema } from "@/shared/schemas/onboarding";

const valid = {
  gender: "male",
  dateOfBirth: "1998-05-20",
  heightCm: "175",
  weightKg: "72,5",
  targetWeightKg: "",
  fitnessGoal: "muscle_gain",
  experienceLevel: "beginner",
  trainingDaysPerWeek: 4,
  sessionMinutes: 60,
  batch: "evening",
  limitationTags: [],
  limitations: "",
  health: { heartCondition: false, chestPain: false, dizziness: false, boneOrJointProblem: false, bloodPressureMedication: false, pregnant: false, otherReason: false },
};

describe("onboarding", () => {
  it("computes age with birthdays not yet reached", () => {
    expect(ageOn("2000-12-31", "2026-12-30")).toBe(25);
    expect(ageOn("2000-12-31", "2026-12-31")).toBe(26);
  });

  it("computes BMI and its band", () => {
    expect(bmi(175, 70)).toBe(22.9);
    expect(bmi(null, 70)).toBeNull();
    expect(bmiBand(17).label).toBe("Underweight");
    expect(bmiBand(22.9).label).toBe("Healthy range");
    expect(bmiBand(27).label).toBe("Overweight");
    expect(bmiBand(31).label).toBe("Obese range");
  });

  it("accepts a full setup and normalises numbers", () => {
    const r = onboardingSchema.parse(valid);
    expect(r.heightCm).toBe(175);
    expect(r.weightKg).toBe(72.5);
    expect(r.targetWeightKg).toBeNull();
  });

  it("rejects missing or impossible body values", () => {
    expect(bodyStepSchema.safeParse({ heightCm: "", weightKg: "70" }).success).toBe(false);
    expect(bodyStepSchema.safeParse({ heightCm: "40", weightKg: "70" }).success).toBe(false);
    expect(bodyStepSchema.safeParse({ heightCm: "170", weightKg: "700" }).success).toBe(false);
  });

  it("rejects an unrealistic date of birth", () => {
    expect(onboardingSchema.safeParse({ ...valid, dateOfBirth: "2024-01-01" }).success).toBe(false);
  });
});
