import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { expectNoSideScroll, registerGym, testPhone } from "./helpers";
import { withE2eDb } from "./db";

async function call(request: APIRequestContext, baseURL: string, url: string, data: unknown) {
  const res = await request.post(url, { data, headers: { origin: baseURL } });
  expect(res.ok(), `${url}: ${await res.text()}`).toBeTruthy();
  return (await res.json()).data;
}

async function acceptInvite(page: Page, inviteUrl: string, password: string) {
  await page.goto(new URL(inviteUrl).pathname);
  await page.getByLabel("Choose a password").fill(password);
  await page.getByRole("button", { name: /Create account/ }).click();
  await expect(page).toHaveURL(/\/me$/);
}

async function openAccountMenuItem(page: Page, item: string) {
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("menuitem", { name: item }).click();
}

test("a family shares one phone with a PIN, and two members become workout partners", async ({ page, browser, baseURL }, info) => {
  test.setTimeout(90_000);
  await registerGym(page, { gymName: `Family Gym ${info.project.name} ${Date.now() % 100000}` });
  const req = page.request;
  const plan = await call(req, baseURL!, "/api/v1/plans", { name: "Monthly", durationUnit: "months", durationValue: 1, price: "1000", admissionFee: "0" });
  const ashaPhone = testPhone();
  const balaPhone = testPhone();
  const asha = await call(req, baseURL!, "/api/v1/members", { fullName: "Asha Nair", phone: ashaPhone });
  const bala = await call(req, baseURL!, "/api/v1/members", { fullName: "Bala Nair", phone: balaPhone });
  for (const m of [asha, bala]) await call(req, baseURL!, "/api/v1/memberships", { memberId: m.id, planId: plan.id, payNow: false });
  const ashaInvite = await call(req, baseURL!, `/api/v1/members/${asha.id}/invite`, {});
  const balaInvite = await call(req, baseURL!, `/api/v1/members/${bala.id}/invite`, {});
  await withE2eDb((db) => db.collection("rateLimits").deleteMany({ _id: { $regex: /^(login|device-pin|switch)/ } } as never));

  // Bala set up his account on his own phone earlier.
  const { viewport, userAgent, isMobile, hasTouch, deviceScaleFactor } = info.project.use;
  const own = await browser.newContext({ viewport, userAgent, isMobile, hasTouch, deviceScaleFactor, baseURL });
  await acceptInvite(await own.newPage(), balaInvite.inviteUrl, "bala-pass-1");
  await own.close();

  // The family phone: Asha joins and protects her account with a PIN.
  const family = await browser.newContext({ viewport, userAgent, isMobile, hasTouch, deviceScaleFactor, baseURL });
  const phone = await family.newPage();
  await acceptInvite(phone, ashaInvite.inviteUrl, "asha-pass-1");
  await expect(phone.getByRole("heading", { name: "Hi, Asha" })).toBeVisible();
  await openAccountMenuItem(phone, "Account & security");
  await phone.getByRole("button", { name: "Set a PIN" }).click();
  const pinDialog = phone.getByRole("dialog");
  await pinDialog.getByLabel("PIN").fill("2468");
  await pinDialog.getByLabel("Your password").fill("asha-pass-1");
  await pinDialog.getByRole("button", { name: "Save PIN" }).click();
  await expect(phone.getByText("PIN set for this device")).toBeVisible();

  // Bala adds his account to the same phone.
  await phone.goto("/me");
  await openAccountMenuItem(phone, "Switch account");
  await expect(phone).toHaveURL(/\/accounts/);
  await phone.getByRole("link", { name: "Add account" }).click();
  await phone.getByLabel("Email or phone").fill(balaPhone);
  await phone.getByLabel("Password").fill("bala-pass-1");
  await phone.getByRole("button", { name: "Sign in" }).click();
  await expect(phone.getByRole("heading", { name: "Hi, Bala" })).toBeVisible();

  // Bala invites Asha as a workout partner by her member code, sharing his gym visits.
  await phone.goto("/me/partners");
  await expect(phone.getByText("No workout partners yet")).toBeVisible();
  await phone.getByRole("link", { name: "Find partners" }).click();
  await phone.getByLabel("Member code").fill(asha.memberCode);
  await phone.getByRole("button", { name: "Invite", exact: true }).click();
  const invite = phone.getByRole("dialog");
  await expect(invite.getByRole("radio", { name: /Workout partner/ })).toHaveAttribute("aria-checked", "true");
  await invite.getByLabel("Gym visits").check();
  await invite.getByRole("button", { name: "Send invite" }).click();
  await expect(phone.getByText("Invite sent")).toBeVisible();
  await expectNoSideScroll(phone);

  // Back to Asha: her account needs the PIN.
  await phone.goto("/accounts");
  await phone.getByRole("button", { name: "Switch to Asha Nair (PIN needed)" }).click();
  const pin = phone.getByRole("dialog");
  await pin.getByLabel("PIN").fill("1111");
  await pin.getByRole("button", { name: "Switch" }).click();
  await expect(pin.getByText("Wrong PIN.")).toBeVisible();
  await pin.getByLabel("PIN").fill("2468");
  await pin.getByRole("button", { name: "Switch" }).click();
  await expect(phone.getByRole("heading", { name: "Hi, Asha" })).toBeVisible();

  // Asha accepts and chooses to share her workouts; she sees Bala's visits once he checks in.
  await phone.goto("/me/partners");
  await expect(phone.getByText("They'd share: Gym visits")).toBeVisible();
  await phone.getByRole("button", { name: "Accept" }).click();
  const accept = phone.getByRole("dialog");
  await accept.getByLabel("Workouts").check();
  await accept.getByRole("button", { name: "Accept" }).click();
  await expect(phone.getByText("You and Bala N. are partners")).toBeVisible();
  await expect(phone.getByText("You share: Workouts · They share: Gym visits")).toBeVisible();
  await call(req, baseURL!, "/api/v1/attendance/check-in", { memberId: bala.id });
  await phone.reload();
  await expect(phone.getByText(/At the gym now/)).toBeVisible();
  await expectNoSideScroll(phone);

  // Asha signs out; the phone doesn't open Bala's account on its own.
  await openAccountMenuItem(phone, "Sign out");
  await expect(phone).toHaveURL(/\/accounts/);
  await expect(phone.getByRole("button", { name: /^Switch to Bala Nair/ })).toBeVisible();
  await expect(phone.getByRole("button", { name: /Asha Nair/ })).toHaveCount(0);
  await phone.getByRole("button", { name: "Switch to Bala Nair" }).click();
  await expect(phone.getByRole("heading", { name: "Hi, Bala" })).toBeVisible();
  await phone.goto("/me/partners");
  await expect(phone.getByText("You share: Gym visits · They share: Workouts")).toBeVisible();
  await family.close();
});
