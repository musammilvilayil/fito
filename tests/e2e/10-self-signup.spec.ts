import { expect, test } from "@playwright/test";
import { expectNoSideScroll, registerGym, testPhone, enterOtpCodes } from "./helpers";

test("a member signs up, joins a gym, and transfers to another gym with both gyms' approval", async ({ page, browser, baseURL }, info) => {
  test.setTimeout(90_000);
  const stamp = `${info.project.name} ${Date.now() % 100000}`;
  const gymA = `Riverside Fitness ${stamp}`;
  const gymB = `Hilltop Gym ${stamp}`;
  await registerGym(page, { gymName: gymA });
  const ownerB = await browser.newPage();
  await registerGym(ownerB, { gymName: gymB });

  // Sign up from the login page.
  const { viewport, userAgent, isMobile, hasTouch, deviceScaleFactor } = info.project.use;
  const ctx = await browser.newContext({ viewport, userAgent, isMobile, hasTouch, deviceScaleFactor, baseURL });
  const m = await ctx.newPage();
  await m.goto("/login");
  await m.getByRole("link", { name: "Create a member account" }).click();
  await m.getByLabel("Your name").fill("Gopika Suresh");
  await m.getByLabel("Mobile number").fill(testPhone());
  await m.getByLabel("Password").fill("member-pass-1");
  await m.getByRole("button", { name: "Create account" }).click();
  await enterOtpCodes(m);

  // Find the gym and join it.
  await expect(m).toHaveURL(/\/join$/);
  await expect(m.getByRole("heading", { name: "Find your gym" })).toBeVisible();
  await m.getByLabel("Search gyms").fill(gymA);
  await m.getByRole("button", { name: `Join ${gymA}` }).click();
  await expect(m).toHaveURL(/\/me$/);
  await expect(m.getByRole("heading", { name: /Hi, Gopika/ })).toBeVisible();
  await expect(m.getByText("No active membership")).toBeVisible();
  await expectNoSideScroll(m);

  // The gym sees them, without a membership yet.
  await page.goto("/members");
  await expect(page.getByText("Gopika Suresh").filter({ visible: true }).first()).toBeVisible();

  // Moving gyms is a transfer, not a second membership: request it from the account menu.
  await m.getByRole("button", { name: "Account menu" }).click();
  await m.getByRole("menuitem", { name: "Move to another gym" }).click();
  await expect(m).toHaveURL(/\/me\/profile\/transfer$/);
  await m.getByLabel("Search gyms").fill(gymB);
  await m.getByRole("radio", { name: new RegExp(gymB) }).click();
  await m.getByLabel("Reason (optional)").fill("Moving closer to work");
  await m.getByRole("button", { name: `Request transfer to ${gymB}` }).click();
  await expect(m.getByText(`Request sent to ${gymA}`)).toBeVisible();
  await expectNoSideScroll(m);

  // The current gym releases them, then the new gym accepts.
  await page.goto("/transfers");
  await page.getByRole("button", { name: "Release" }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Release" }).click();
  await expect(page.getByText(/Released Gopika Suresh/)).toBeVisible();
  await ownerB.goto("/transfers");
  await ownerB.getByRole("button", { name: "Accept" }).first().click();
  await ownerB.getByRole("dialog").getByRole("button", { name: "Accept" }).click();
  await expect(ownerB.getByText(/Accepted Gopika Suresh/)).toBeVisible();

  // The member reviews what moves, consents and lands at the new gym.
  await m.reload();
  await expect(m.getByText(`${gymB} accepted you`)).toBeVisible();
  const confirm = m.getByRole("button", { name: "Confirm and move" });
  await expect(confirm).toBeDisabled();
  await m.getByLabel(`I want to move my membership to ${gymB}.`).check();
  await confirm.click();
  await expect(m.getByText(`Welcome to ${gymB}`)).toBeVisible();
  await m.goto("/me");
  await expect(m.getByText(gymB).first()).toBeVisible();
  // One gym at a time: the old gym is no longer in the account menu.
  await m.getByRole("button", { name: "Account menu" }).click();
  await expect(m.getByRole("menuitem", { name: new RegExp(gymA) })).toHaveCount(0);
  await m.keyboard.press("Escape");

  // A gym that turns off app sign-ups disappears from search.
  await ownerB.goto("/settings");
  await ownerB.waitForLoadState("networkidle"); // form is interactive (hydrated)
  const allow = ownerB.getByLabel("Let people find this gym in the FITO app and join it themselves");
  await allow.uncheck();
  await expect(allow).not.toBeChecked();
  await ownerB.getByRole("button", { name: "Save settings" }).click();
  await expect(ownerB.getByText("Settings saved")).toBeVisible();
  const found = await m.request.get(`/api/v1/gyms/search?q=${encodeURIComponent(gymB)}`);
  expect((await found.json()).data.gyms).toEqual([]);
  await ctx.close();
  await ownerB.close();
});
