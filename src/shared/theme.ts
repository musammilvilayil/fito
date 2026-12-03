export type Theme = "light" | "dark";

/** Members and trainers get the dark app; owners, managers and the front desk the light admin. */
export function themeForRole(role: string): Theme {
  return role === "member" || role === "trainer" ? "dark" : "light";
}
