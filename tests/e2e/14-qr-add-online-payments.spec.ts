import { expect, test, type APIRequestContext } from "@playwright/test";
import { expectNoSideScroll, registerGym, testPhone, enterOtpCodes } from "./helpers";
import { withE2eDb } from "./db";

async function call(request: APIRequestContext, baseURL: string, url: string, data: unknown) {
  const res = await request.post(url, { data, headers: { origin: baseURL } });
  expect(res.ok(), `${url}: ${await res.text()}`).toBeTruthy();
  return (await res.json()).data;
}

test("the desk adds a member by scanning their FITO QR, and the member pays dues online", async ({ page, browser, baseURL }, info) => {
  test.setTimeout(90_000);
  const gymName = `Pay Gym ${info.project.name} ${Date.now() % 100000}`;
  const owner = await registerGym(page, { gymName });
  const req = page.request;
  const memberPhone = testPhone();

  // The member is already on the register with a membership, ₹1,000 unpaid.
  const plan = await call(req, baseURL!, "/api/v1/plans", { name: "Monthly", durationUnit: "months", durationValue: 1, price: "1000", admissionFee: "0" });
  const member = await call(req, baseURL!, "/api/v1/members", { fullName: "Meera Pillai", phone: memberPhone });
  await call(req, baseURL!, "/api/v1/memberships", { memberId: member.id, planId: plan.id, payNow: false });

  // They make their own FITO account and show "Add me to a gym".
  const { viewport, userAgent, isMobile, hasTouch, deviceScaleFactor } = info.project.use;
  const phoneCtx = await browser.newContext({ viewport, userAgent, isMobile, hasTouch, deviceScaleFactor, baseURL });
  const m = await phoneCtx.newPage();
  await m.goto("/signup");
  await m.getByLabel("Your name").fill("Meera Pillai");
  await m.getByLabel("Mobile number").fill(memberPhone);
  await m.getByLabel("Password").fill("member-pass-1");
  await m.getByRole("button", { name: "Create account" }).click();
  await enterOtpCodes(m);
  await expect(m).toHaveURL(/\/join$/);
  await m.goto("/welcome");
  const code = (await m.getByLabel("Account code").textContent({ timeout: 10_000 }))!.trim();
  expect(code).toMatch(/^FITO-ADD:/);
  await expectNoSideScroll(m);

  // The desk scans it (a handheld scanner types the code) and links the existing record.
  await page.goto("/members");
  await page.getByRole("link", { name: "Add by QR" }).click();
  await page.getByLabel("Account code").fill(code);
  await page.getByRole("button", { name: "Look up" }).click();
  await expect(page.getByText("Is this the person in front of you?")).toBeVisible();
  await page.getByRole("button", { name: `Link to ${member.memberCode}` }).click();
  await expect(page.getByText("Meera Pillai linked")).toBeVisible();

  // Their phone moves on to the member app by itself.
  await expect(m).toHaveURL(/\/me$/, { timeout: 15_000 });
  await expect(m.getByText("Please pay at the front desk.")).toBeVisible();

  // The owner asks for online payments; FITO links the gym's Razorpay account.
  await page.goto("/payments/online");
  await page.getByRole("button", { name: "Request online payments" }).click();
  await expect(page.getByText("We're setting it up")).toBeVisible();
  await withE2eDb((db) => db.collection("users").updateOne({ phone: { $regex: owner.phone.slice(-10) + "$" } }, { $set: { isPlatformAdmin: true } }));
  await page.goto("/platform/payouts");
  await page.getByLabel(`Razorpay linked account for ${gymName}`).fill("acc_TestAccount1234");
  await page.getByRole("listitem").filter({ hasText: gymName }).getByRole("button", { name: "Activate" }).click();
  await expect(page.getByText(`Online payments on for ${gymName}`)).toBeVisible();

  // The member pays the dues online (test gateway).
  await m.reload();
  await m.getByRole("link", { name: "Pay online" }).click();
  await expect(m).toHaveURL(/\/me\/pay$/);
  await m.getByRole("button", { name: "Pay ₹1,000" }).click();
  const dialog = m.getByRole("dialog");
  await expect(dialog.getByText("This server uses the test payment service")).toBeVisible();
  await dialog.getByRole("button", { name: "Pay now" }).click();
  await expect(m.getByRole("status").getByText("₹1,000")).toBeVisible();
  await expect(m.getByText("Nothing due. You're all paid up.")).toBeVisible();
  // A new gym is in its free month: no FITO fee on one-time payments.
  await expect(m.getByText("No FITO fee right now")).toBeVisible();

  // They turn on autopay for the next renewals (the 7% FITO fee applies to autopay).
  await m.getByRole("button", { name: "Autopay ₹1,070" }).click();
  await m.getByRole("dialog").getByRole("button", { name: "Approve autopay" }).click();
  await expect(m.getByText("Autopay on", { exact: true })).toBeVisible();
  await expectNoSideScroll(m);

  // The owner sees the full ₹1,000 scheduled for next month's settlement.
  await page.goto("/payments/online");
  await expect(page.getByText("Free first month.")).toBeVisible();
  await expect(page.getByRole("cell", { name: "₹1,000" }).first()).toBeVisible();
  await expect(page.getByText("Scheduled").first()).toBeVisible();
  await expectNoSideScroll(page);
  await phoneCtx.close();
});

test("the owner sets the date an existing member already paid by hand, once", async ({ page, baseURL }, info) => {
  await registerGym(page, { gymName: `Opening Gym ${info.project.name} ${Date.now() % 100000}` });
  const req = page.request;
  await call(req, baseURL!, "/api/v1/plans", { name: "Monthly", durationUnit: "months", durationValue: 1, price: "500", admissionFee: "0" });
  const member = await call(req, baseURL!, "/api/v1/members", { fullName: "Ravi Kumar", phone: testPhone() });

  await page.goto(`/members/${member.id}`);
  await expect(page.getByText("Already paid by hand?")).toBeVisible();
  const d = new Date(Date.now() - 6 * 86400_000);
  const paidOn = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  await page.getByLabel("Date they paid").fill(paidOn);
  await page.getByRole("button", { name: "Save paid date" }).click();
  await expect(page.getByText("Ravi Kumar's payment on record")).toBeVisible();
  await expect(page.getByText("Already paid by hand?")).toHaveCount(0);
  await expectNoSideScroll(page);
});
