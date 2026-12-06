import { expect, test, type Browser, type TestInfo } from "@playwright/test";
import { withE2eDb } from "./db";
import { expectNoSideScroll, registerGym, testPhone, enterOtpCodes } from "./helpers";

async function memberSignup(browser: Browser, info: TestInfo, name: string) {
  const { viewport, userAgent, isMobile, hasTouch, deviceScaleFactor, baseURL } = info.project.use;
  const ctx = await browser.newContext({ viewport, userAgent, isMobile, hasTouch, deviceScaleFactor, baseURL });
  const page = await ctx.newPage();
  const phone = testPhone();
  await withE2eDb((db) => db.collection<{ _id: string }>("rateLimits").deleteMany({ _id: { $regex: /^(signup|register|login|join|otp)/ } }));
  await page.goto("/login");
  await page.getByRole("link", { name: "Create a member account" }).click();
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("Mobile number").fill(phone);
  await page.getByLabel("Password").fill("member-pass-1");
  await page.getByRole("button", { name: "Create account" }).click();
  await enterOtpCodes(page);
  await expect(page).toHaveURL(/\/join$/);
  return { page, ctx, phone };
}

test("a business partner is verified by FITO and answers a gym member's enquiry", async ({ page, browser }, info) => {
  test.setTimeout(120_000);
  const stamp = `${info.project.name} ${Date.now() % 100000}`;
  const bizName = `Coastal Sports Physio ${stamp}`;

  // A provider onboards in the business workspace.
  const prov = await memberSignup(browser, info, "Nisha Varghese");
  await prov.page.goto("/partner");
  await prov.page.getByLabel("Business name").fill(bizName);
  await prov.page.getByLabel("Category").selectOption("physiotherapist");
  await prov.page.getByLabel("What you offer").fill("Sports injury rehab and return-to-training plans for gym members in Kochi.");
  await prov.page.getByLabel("City").fill("Kochi");
  await prov.page.getByLabel("Qualifications and registrations").fill("BPT, MPT (Sports)");
  await prov.page.getByRole("button", { name: "Create business profile" }).click();
  await expect(prov.page.getByText("Finish setting up to go live")).toBeVisible();
  await prov.page.getByRole("link", { name: "Services" }).click();
  await prov.page.getByRole("button", { name: "Add your first service" }).click();
  await prov.page.getByLabel("Service name").fill("Injury assessment");
  await prov.page.getByLabel("Price (₹)").fill("800");
  await prov.page.getByLabel("Length (minutes)").fill("45");
  await prov.page.getByRole("button", { name: "Save" }).click();
  await expect(prov.page.getByText("₹800 · 45 min · In person")).toBeVisible();
  await prov.page.getByRole("link", { name: "Profile & verification" }).click();
  await prov.page.getByLabel("Registration or licence").fill("IAP membership");
  await prov.page.getByLabel("Number or verification link").fill("L-12345");
  await prov.page.getByText("These details are accurate").click();
  await prov.page.getByRole("button", { name: "Send for verification" }).click();
  await expect(prov.page.getByText("In review").first()).toBeVisible();
  await expectNoSideScroll(prov.page);

  // Not listed for members until FITO verifies it.
  const found = await prov.page.request.get(`/api/v1/providers?q=${encodeURIComponent(bizName)}`);
  expect(JSON.stringify(await found.json())).not.toContain(bizName);

  // A FITO platform admin (granted with `npm run platform:admin`) verifies it.
  const admin = await memberSignup(browser, info, "Platform Admin");
  await withE2eDb((db) => db.collection<{ phone: string; isPlatformAdmin?: boolean }>("users").updateOne({ phone: { $regex: `${admin.phone}$` } }, { $set: { isPlatformAdmin: true } }));
  await admin.page.goto("/go");
  await expect(admin.page).toHaveURL(/\/platform$/);
  await admin.page.getByRole("link", { name: /Business verification/ }).click();
  await admin.page.getByRole("link", { name: new RegExp(bizName) }).first().click();
  await admin.page.getByRole("button", { name: "Verify" }).click();
  await expect(admin.page.getByText("Verified", { exact: true }).first()).toBeVisible();

  // A gym member finds the provider and sends an enquiry with consent to share health notes.
  const gymName = `Harbour Gym ${stamp}`;
  await registerGym(page, { gymName });
  const mem = await memberSignup(browser, info, "Asha Nair");
  await mem.page.getByLabel("Search gyms").fill(gymName);
  await mem.page.getByRole("button", { name: `Join ${gymName}` }).click();
  await expect(mem.page).toHaveURL(/\/me$/);
  await mem.page.goto("/me/discover");
  await mem.page.getByRole("link", { name: new RegExp(bizName) }).first().click();
  await mem.page.getByRole("button", { name: "Send an enquiry" }).click();
  await mem.page.getByLabel("Message").fill("Knee pain after squats, can I book an assessment?");
  await mem.page.getByLabel("Health notes (optional)").fill("ACL surgery 2023");
  await mem.page.getByText("I agree to share these health notes").click();
  await mem.page.getByRole("button", { name: "Send enquiry" }).click();
  await expect(mem.page).toHaveURL(/\/me\/discover\/enquiries$/);
  await expect(mem.page.getByText("You shared: phone, health notes.")).toBeVisible();
  await expectNoSideScroll(mem.page);

  // The provider sees the shared notes and replies; the member sees the reply and reviews.
  await prov.page.goto("/partner/enquiries");
  const row = prov.page.getByRole("button", { name: /Asha Nair/ });
  if ((await row.getAttribute("aria-expanded")) !== "true") await row.click();
  await expect(prov.page.getByText("ACL surgery 2023")).toBeVisible();
  await prov.page.getByLabel("Reply").fill("Tuesday 6 pm works. See you then.");
  await prov.page.getByRole("button", { name: "Send" }).click();
  await expect(prov.page.getByText("Tuesday 6 pm works. See you then.")).toBeVisible();

  await mem.page.reload();
  const thread = mem.page.getByRole("button", { name: new RegExp(bizName) });
  if ((await thread.getAttribute("aria-expanded")) !== "true") await thread.click();
  await expect(mem.page.getByText("Tuesday 6 pm works. See you then.")).toBeVisible();
  await mem.page.getByRole("link", { name: "View provider" }).click();
  await mem.page.getByRole("button", { name: "Write a review" }).click();
  await mem.page.getByRole("radio", { name: "5 stars" }).click();
  await mem.page.getByRole("button", { name: "Post review" }).click();
  await expect(mem.page.getByText("Thanks for your review")).toBeVisible();
  for (const c of [prov.ctx, admin.ctx, mem.ctx]) await c.close();
});

test("a member logs meals from an AI estimate and their trainer sets nutrition guidance", async ({ page, browser }, info) => {
  test.setTimeout(90_000);
  const gymName = `Food Gym ${info.project.name} ${Date.now() % 100000}`;
  await registerGym(page, { gymName });
  const mem = await memberSignup(browser, info, "Meera Pillai");
  await mem.page.getByLabel("Search gyms").fill(gymName);
  await mem.page.getByRole("button", { name: `Join ${gymName}` }).click();
  await expect(mem.page).toHaveURL(/\/me$/);
  const m = mem.page;

  await m.getByRole("link", { name: "Log food" }).click();
  await expect(m.getByText("Nothing logged yet today")).toBeVisible();

  // Describe a meal, review the estimate (remove an item), save.
  await m.getByRole("button", { name: "Add food" }).click();
  await m.getByLabel("Or describe it").fill("2 idli with sambar");
  await m.getByRole("button", { name: "Estimate" }).click();
  await expect(m.getByRole("heading", { name: "Check the estimate" })).toBeVisible();
  await m.getByRole("button", { name: "Remove Dal" }).click();
  await expect(m.getByLabel("Calories (kcal)")).toHaveValue("210");
  await m.getByRole("button", { name: "Save to log" }).click();
  await expect(m.getByText(/2 idli with sambar \(1 cup\)/).first()).toBeVisible();

  // Manual entry needs calories.
  await m.getByRole("button", { name: "Add food" }).click();
  await m.getByRole("button", { name: "Enter by hand" }).click();
  await m.getByLabel("What you ate").fill("Banana");
  await m.getByRole("button", { name: "Save to log" }).click();
  await expect(m.getByText("Enter calories")).toBeVisible();
  await m.getByLabel("Calories (kcal)").fill("105");
  await m.getByRole("button", { name: "Save to log" }).click();
  await expect(m.getByText("Banana")).toBeVisible();
  await expectNoSideScroll(m);

  // The owner (coaching here) sets guidance; the member sees targets against today's log.
  await page.goto("/members");
  await page.getByRole("link", { name: /Meera Pillai/ }).first().click();
  await page.getByRole("button", { name: "Add guidance" }).click();
  await page.getByLabel("Title").fill("Lean bulk");
  await page.getByLabel("Calories / day").fill("2200");
  await page.getByLabel("Guidance", { exact: true }).fill("Protein with every meal. Fried snacks once a week.");
  await page.getByRole("button", { name: "Save and notify" }).click();
  await expect(page.getByText(/Guidance saved/)).toBeVisible();
  await expect(page.getByText(/Banana/)).toBeVisible();

  await m.reload();
  await expect(m.getByRole("heading", { name: "Lean bulk" })).toBeVisible();
  await expect(m.getByText("/ 2200 kcal")).toBeVisible();
  await mem.ctx.close();
});
