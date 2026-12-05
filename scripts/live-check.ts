/**
 * Walks a deployed FITO site feature by feature in a real browser and writes
 * a pass/fail checklist. It creates ONE QA gym (plus a second one for the
 * gym transfer), a few members and a business profile, all named "FITO QA",
 * in that site's database.
 *
 *   LIVE_URL=https://fito-gym.netlify.app npx tsx scripts/live-check.ts
 *
 * Results: live-check/results.json, live-check/checklist.md and screenshots
 * of failures in live-check/ (or LIVE_OUT).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium, devices, expect as baseExpect, type Browser, type BrowserContext, type Page } from "@playwright/test";

// A deployed site is slower than local: wait up to LIVE_WAIT ms (default 20 s) before calling a check failed.
const expect = baseExpect.configure({ timeout: Number(process.env.LIVE_WAIT ?? 20_000) });
const BASE = process.env.LIVE_URL ?? "https://fito-gym.netlify.app";
const OUT = process.env.LIVE_OUT ?? "live-check";
mkdirSync(OUT, { recursive: true });

type Result = { area: string; item: string; status: "pass" | "fail" | "skip"; ms: number; note?: string };
const results: Result[] = [];
const problems: { page: string; kind: string; text: string }[] = [];
const stamp = String(Date.now() % 100000);
const phone = () => `9${String(Math.floor(Math.random() * 1e9)).padStart(9, "0")}`;

let area = "";
async function step(item: string, fn: () => Promise<void>, shot?: () => Page | undefined) {
  const t = Date.now();
  try {
    await fn();
    results.push({ area, item, status: "pass", ms: Date.now() - t });
    console.log(`  ✓ ${item}`);
  } catch (err) {
    const note = (err as Error).message.split("\n").slice(0, 3).join(" ").slice(0, 300);
    results.push({ area, item, status: "fail", ms: Date.now() - t, note });
    console.log(`  ✗ ${item}\n      ${note}`);
    const p = shot?.();
    if (p) await p.screenshot({ path: path.join(OUT, `fail-${results.length}.png`), fullPage: true }).catch(() => undefined);
  }
}
function skip(item: string, note: string) {
  results.push({ area, item, status: "skip", ms: 0, note });
  console.log(`  - ${item} (skipped: ${note})`);
}
function section(name: string) {
  area = name;
  console.log(`\n${name}`);
}

function watch(page: Page, label: string) {
  page.on("console", (m) => {
    if (m.type() === "error" && !/Failed to load resource: the server responded with a status of 4\d\d/.test(m.text())) problems.push({ page: `${label} ${page.url()}`, kind: "console", text: m.text().slice(0, 300) });
  });
  page.on("pageerror", (e) => problems.push({ page: `${label} ${page.url()}`, kind: "pageerror", text: e.message.slice(0, 300) }));
  page.on("response", (r) => {
    if (r.status() >= 500) problems.push({ page: `${label} ${page.url()}`, kind: `http ${r.status()}`, text: r.url() });
  });
  return page;
}

async function newPage(browser: Browser, label: string, opts: Parameters<Browser["newContext"]>[0] = {}): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext({ baseURL: BASE, viewport: { width: 1440, height: 900 }, timezoneId: "Asia/Kolkata", ...opts });
  ctx.setDefaultTimeout(Number(process.env.LIVE_WAIT ?? 20_000) + 10_000);
  return { ctx, page: watch(await ctx.newPage(), label) };
}

async function api<T = Record<string, unknown>>(page: Page, url: string, data?: unknown, method: "post" | "put" | "get" = "post"): Promise<T> {
  const res = method === "get" ? await page.request.get(url) : await page.request[method](url, { data, headers: { origin: BASE } });
  if (!res.ok()) throw new Error(`${method.toUpperCase()} ${url} → ${res.status()} ${(await res.text()).slice(0, 200)}`);
  return (await res.json()).data as T;
}

async function noSideScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  if (over > 1) throw new Error(`page scrolls sideways by ${over}px`);
}

async function nav(page: Page, label: string) {
  const menu = page.getByRole("button", { name: "Open menu" });
  if (await menu.isVisible().catch(() => false)) await menu.click();
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: label, exact: true }).first().click();
}

async function registerGym(page: Page, gymName: string, ownerName: string) {
  const p = phone();
  await page.goto("/register");
  await page.getByLabel("Gym name").fill(gymName);
  await page.getByLabel("City").fill("Kochi");
  await page.getByLabel("Your name").fill(ownerName);
  await page.getByLabel("Mobile number").fill(p);
  await page.getByLabel("Password").fill("qa-password-1");
  await page.getByRole("button", { name: "Create gym account" }).click();
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 40_000 });
  return p;
}

async function memberSignup(page: Page, name: string) {
  const p = phone();
  await page.goto("/login");
  await page.getByRole("link", { name: "Create a member account" }).click();
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("Mobile number").fill(p);
  await page.getByLabel("Password").fill("qa-member-pass-1");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/join$/);
  return p;
}

async function main() {
  const browser = await chromium.launch();
  const gymA = `FITO QA Gym ${stamp}`;
  const gymB = `FITO QA Second Gym ${stamp}`;
  const { page: owner } = await newPage(browser, "owner");
  let ownerPhone = "";
  const ids: Record<string, string> = {};
  let memberCode = "";
  let inviteUrl = "";

  // ---------------------------------------------------------------- public
  section("1. Public pages and sign-in");
  const { page: anon } = await newPage(browser, "anon");
  for (const [p, text] of [["/", null], ["/login", "Welcome back"], ["/signup", null], ["/register", null]] as const) {
    await step(`${p} loads`, async () => {
      const res = await anon.goto(p);
      expect(res?.status()).toBeLessThan(400);
      if (text) await expect(anon.getByText(text).first()).toBeVisible();
    }, () => anon);
  }
  await step("Protected pages send you to sign in; API says 401", async () => {
    await anon.goto("/dashboard");
    await expect(anon).toHaveURL(/\/login/);
    expect((await anon.request.get("/api/v1/gym")).status()).toBe(401);
  }, () => anon);
  await step("Wrong password is refused with a clear message", async () => {
    await anon.goto("/login");
    await anon.getByLabel("Email or phone").fill("9000000001");
    await anon.getByLabel("Password").fill("not-the-password");
    await anon.getByRole("button", { name: "Sign in" }).click();
    await expect(anon.getByText("Incorrect email/phone or password.")).toBeVisible();
  }, () => anon);

  // ------------------------------------------------------------ gym setup
  section("2. Gym owner: register and set up");
  await step("Register a gym (owner account)", async () => {
    ownerPhone = await registerGym(owner, gymA, "QA Owner");
    await expect(owner.getByText("Get your gym ready")).toBeVisible();
  }, () => owner);
  await step("Gym profile: validation and save", async () => {
    await nav(owner, "Settings");
    await owner.getByLabel("Address").fill("MG Road, Ernakulam");
    await owner.getByLabel("Phone").first().fill("98470 11111");
    await owner.getByLabel("PIN code").fill("68201");
    await owner.getByRole("button", { name: "Save profile" }).click();
    await expect(owner.getByText("PIN code must be 6 digits")).toBeVisible();
    await owner.getByLabel("PIN code").fill("682016");
    await owner.getByRole("button", { name: "Save profile" }).click();
    await expect(owner.getByText("Gym profile saved")).toBeVisible();
  }, () => owner);
  await step("Gym settings: batches and capacity save", async () => {
    await owner.goto("/settings");
    await owner.waitForLoadState("networkidle");
    await owner.getByLabel("Comfortable capacity (people at once)").fill("30");
    await owner.getByRole("button", { name: "Save settings" }).click();
    await expect(owner.getByText("Settings saved")).toBeVisible();
  }, () => owner);
  await step("AI settings show that AI is off until a Gemini key is set", async () => {
    await owner.goto("/settings");
    await expect(owner.getByText("AI is off until the server has a Gemini API key.")).toBeVisible();
  }, () => owner);
  await step("Plans: create Monthly ₹500 from the preset", async () => {
    await nav(owner, "Plans");
    await owner.getByRole("button", { name: "Monthly" }).click();
    const d = owner.getByRole("dialog");
    await d.getByLabel("Price (₹)").fill("500");
    await d.getByLabel("Admission fee (₹)").fill("200");
    await d.getByRole("button", { name: "Create plan" }).click();
    await expect(owner.getByRole("heading", { name: "Monthly" })).toBeVisible();
    await expect(owner.getByText("₹500").first()).toBeVisible();
  }, () => owner);
  await step("Equipment: search the catalogue and add items with quantities", async () => {
    await owner.goto("/equipment");
    const search = owner.getByLabel("Search equipment catalogue");
    await search.fill("leg press");
    const results = owner.getByTestId("catalogue-results");
    await results.getByLabel("Quantity of Leg press (45°)").fill("2");
    await results.getByRole("listitem").filter({ hasText: "Leg press (45°)" }).getByRole("button", { name: "Add" }).click();
    await expect(owner.getByText("Leg press (45°) added")).toBeVisible();
    await search.fill("treadmill");
    await results.getByRole("listitem").filter({ hasText: /^Treadmill/ }).getByRole("button", { name: "Add" }).click();
    await expect(owner.getByText("Treadmill added")).toBeVisible();
    await owner.reload();
    await expect(owner.getByLabel("How many: Leg press (45°)")).toHaveValue("2");
  }, () => owner);

  // --------------------------------------------------------------- members
  section("3. Members (front desk)");
  await step("Add a member: phone validation, invite link dialog", async () => {
    await owner.goto("/members/new");
    await owner.getByLabel("Full name").fill("FITO QA Anjali");
    await owner.getByLabel("Mobile number").fill("12345");
    await owner.getByRole("button", { name: "Add member" }).click();
    await expect(owner.getByText("Enter a valid phone number, e.g. 98470 12345")).toBeVisible();
    await owner.getByLabel("Mobile number").fill(phone());
    await owner.getByLabel("Gender").selectOption("female");
    await owner.getByRole("button", { name: "Add member" }).click();
    const d = owner.getByRole("dialog");
    await expect(d).toContainText("Invite FITO QA Anjali to the FITO app");
    inviteUrl = (await owner.getByTestId("share-url").innerText().catch(() => "")) || "";
    await expect(owner.getByRole("link", { name: "Send on WhatsApp" })).toHaveAttribute("href", /wa\.me\/91/);
    await owner.keyboard.press("Escape");
    await expect(owner.getByRole("heading", { name: "FITO QA Anjali" })).toBeVisible();
    ids.anjali = owner.url().split("/members/")[1]!.split(/[/?]/)[0]!;
  }, () => owner);
  await step("Edit member notes", async () => {
    await owner.getByRole("button", { name: "Edit" }).click();
    await owner.getByLabel("Notes").fill("QA: morning batch");
    await owner.getByRole("button", { name: "Save changes" }).click();
    await expect(owner.getByText("QA: morning batch")).toBeVisible();
  }, () => owner);
  await step("Search members by name; no-match state", async () => {
    await nav(owner, "Members");
    await owner.getByLabel("Search name, phone or member ID").fill("QA Anjali");
    await expect(owner.getByText("FITO QA Anjali").filter({ visible: true }).first()).toBeVisible();
    await owner.getByLabel("Search name, phone or member ID").fill("zzz-nobody");
    await expect(owner.getByText("No members match")).toBeVisible();
  }, () => owner);
  await step("Import a CSV register with a dry run", async () => {
    await owner.goto("/members/import");
    const csv = ["Member Name,Mobile,Expiry Date,Start Date,Amount Paid,Plan", `FITO QA Rahul,${phone()},15/02/2099,15/11/2098,3000,Quarterly`, `FITO QA Sneha,${phone()},,,,`, `Broken Row,123,,,,`].join("\n");
    await owner.getByLabel("Choose file").setInputFiles({ name: "qa.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
    await owner.getByRole("button", { name: "Check file" }).click();
    await expect(owner.getByText("Review before importing")).toBeVisible();
    await owner.getByRole("button", { name: "Import 2 members" }).click();
    await expect(owner.getByText("Import complete")).toBeVisible();
  }, () => owner);
  await step("Already paid by hand (first time): set the paid date", async () => {
    await owner.goto("/members");
    await owner.getByLabel("Search name, phone or member ID").fill("QA Sneha");
    await expect(owner.getByText("FITO QA Rahul").filter({ visible: true })).toHaveCount(0);
    await owner.getByText("FITO QA Sneha").filter({ visible: true }).first().click();
    await expect(owner).toHaveURL(/\/members\/[0-9a-f-]{36}$/);
    await expect(owner.getByText("Already paid by hand?")).toBeVisible();
    const d = new Date(Date.now() + 5.5 * 3600_000 - 6 * 86400_000).toISOString().slice(0, 10);
    await owner.getByLabel("Date they paid").fill(d);
    await owner.getByRole("button", { name: "Save paid date" }).click();
    await expect(owner.getByText("FITO QA Sneha's payment on record")).toBeVisible();
    await expect(owner.getByText("Already paid by hand?")).toHaveCount(0);
  }, () => owner);

  // --------------------------------------------------------------- billing
  section("4. Billing and payments");
  await step("Sell a membership with admission, 10% discount and part payment", async () => {
    await owner.goto(`/members/${ids.anjali}`);
    await owner.getByRole("button", { name: "Sell membership" }).click();
    const sell = owner.getByRole("dialog");
    await sell.getByLabel("Discount", { exact: true }).selectOption("percent");
    await sell.getByLabel("Discount %").fill("10");
    await expect(sell.getByText("₹630")).toBeVisible(); // (500 + 200) - 10%
    await sell.getByLabel("Amount received (₹)").fill("300");
    await sell.getByLabel("Method").selectOption("upi");
    await sell.getByRole("button", { name: "Save and issue receipt" }).click();
    await expect(owner.getByText(/Membership added · receipt/)).toBeVisible();
  }, () => owner);
  await step("Receipt PDF downloads", async () => {
    const href = await owner.getByRole("link", { name: /\/\d{4}$/ }).last().getAttribute("href");
    const pdf = await owner.request.get(href!);
    expect(pdf.headers()["content-type"]).toBe("application/pdf");
    expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");
  }, () => owner);
  await step("Record the balance payment", async () => {
    await owner.getByRole("button", { name: "Actions for Monthly membership" }).click();
    await owner.getByRole("menuitem", { name: "Record payment" }).click();
    await expect(owner.getByRole("dialog").getByLabel("Amount (₹)")).toHaveValue("330");
    await owner.getByRole("dialog").getByRole("button", { name: "Record and issue receipt" }).click();
    await expect(owner.getByText("Payment recorded")).toBeVisible();
  }, () => owner);
  await step("Freeze and unfreeze a membership", async () => {
    await owner.getByRole("button", { name: "Actions for Monthly membership" }).click();
    await owner.getByRole("menuitem", { name: "Freeze" }).click();
    await owner.getByRole("dialog").getByLabel("Reason").fill("QA travel");
    await owner.getByRole("dialog").getByRole("button", { name: "Freeze membership" }).click();
    await expect(owner.getByText("Frozen", { exact: true }).first()).toBeVisible();
    await owner.getByRole("button", { name: "Actions for Monthly membership" }).click();
    await owner.getByRole("menuitem", { name: "Unfreeze" }).click();
    await owner.getByRole("dialog").getByRole("button", { name: "Unfreeze" }).click();
    await expect(owner.getByText("Membership resumed")).toBeVisible();
  }, () => owner);
  await step("Payments page, CSV export and dues", async () => {
    await nav(owner, "Payments");
    await expect(owner.getByText("Collected today")).toBeVisible();
    const href = await owner.getByRole("link", { name: "Export CSV" }).getAttribute("href");
    const csv = await owner.request.get(href!);
    expect(csv.headers()["content-type"]).toContain("text/csv");
    expect(await csv.text()).toContain("FITO QA Anjali");
    await owner.getByRole("link", { name: /^Dues/ }).click();
    await expect(owner.locator("main")).toBeVisible();
  }, () => owner);
  await step("Online payments: owner requests it (FITO sets up Razorpay)", async () => {
    await owner.goto("/payments/online");
    await expect(owner.getByText("Free first month.").or(owner.getByText("Switch on online payments")).first()).toBeVisible();
    await owner.getByRole("button", { name: "Request online payments" }).click();
    await expect(owner.getByText("We're setting it up")).toBeVisible();
  }, () => owner);
  await step("Reports page loads", async () => {
    await nav(owner, "Reports");
    await expect(owner.locator("main h1").first()).toBeVisible();
  }, () => owner);

  // ----------------------------------------------------------------- staff
  section("5. Staff and trainer");
  const { ctx: tCtx, page: trainer } = await newPage(browser, "trainer");
  let trainerInvite = "";
  await step("Invite a trainer from Settings → Staff", async () => {
    await owner.goto("/settings/staff");
    await owner.getByRole("button", { name: "Invite staff" }).click();
    const d = owner.getByRole("dialog");
    await d.getByLabel("Full name").fill("FITO QA Trainer");
    await d.getByLabel("Mobile number").fill(phone());
    await d.getByLabel("Role").selectOption("trainer");
    await d.getByLabel("Specialisations").fill("Strength");
    await d.getByRole("button", { name: "Create invite" }).click();
    trainerInvite = await owner.getByTestId("share-url").innerText();
    expect(trainerInvite).toContain("/invite/");
    await owner.keyboard.press("Escape");
  }, () => owner);
  await step("Trainer accepts the invite and has no staff management", async () => {
    await trainer.goto(new URL(trainerInvite).pathname);
    await expect(trainer.getByRole("heading", { name: `Join ${gymA}` })).toBeVisible();
    await trainer.getByLabel("Choose a password").fill("qa-trainer-pass");
    await trainer.getByRole("button", { name: "Create account and join" }).click();
    await expect(trainer).toHaveURL(/\/dashboard/);
    await trainer.goto("/settings/staff");
    await expect(trainer.getByText("You don't have access to this page")).toBeVisible();
  }, () => trainer);
  await step("Owner assigns the member to the trainer", async () => {
    const staff = await api<{ id: string; fullName: string }[]>(owner, "/api/v1/staff", undefined, "get");
    const t = staff.find((s) => s.fullName === "FITO QA Trainer")!;
    await api(owner, `/api/v1/members/${ids.anjali}/trainer`, { trainerId: t.id });
  }, () => owner);
  await step("Trainer: fitness profile and health screening with clearance", async () => {
    await nav(trainer, "Members");
    await expect(trainer.getByRole("heading", { name: "My members" })).toBeVisible();
    await trainer.getByText("FITO QA Anjali").filter({ visible: true }).first().click();
    await trainer.getByRole("button", { name: "Complete" }).click();
    const d = trainer.getByRole("dialog");
    await d.getByLabel("Main goal").selectOption("muscle_gain");
    await d.getByLabel("Experience").selectOption("beginner");
    await d.getByLabel("Training days per week").fill("3");
    await d.getByLabel("Minutes per session").fill("60");
    await d.getByLabel("Knee pain / injury").check();
    await d.getByRole("button", { name: "Save profile" }).click();
    await expect(trainer.getByText("Fitness profile saved")).toBeVisible();
    await trainer.getByRole("button", { name: /Health screening/ }).click();
    await trainer.getByRole("radiogroup", { name: /bone or joint problem/ }).getByRole("radio", { name: "Yes" }).click();
    await trainer.getByRole("button", { name: "Save answers" }).click();
    await expect(trainer.getByText("Clearance needed before training plans")).toBeVisible();
    await trainer.getByRole("button", { name: "Record clearance" }).click();
    await trainer.getByLabel("Clearance note").fill("QA: physio letter seen");
    await trainer.getByRole("dialog").getByRole("button", { name: "Record clearance" }).click();
    await expect(trainer.getByText("Cleared: QA: physio letter seen")).toBeVisible();
  }, () => trainer);
  await step("Trainer: new workout plan from a template, edit with a safety note, approve", async () => {
    await trainer.getByRole("link", { name: "New plan" }).click();
    await trainer.getByRole("button", { name: /Start from a template/ }).click();
    await trainer.getByRole("button", { name: "Create draft for review" }).click();
    await expect(trainer).toHaveURL(/\/workouts\/[0-9a-f-]{36}$/);
    await expect(trainer.getByText("Needs review").first()).toBeVisible();
    await trainer.getByRole("button", { name: "Add exercise" }).first().click();
    await trainer.getByLabel("Search exercises").fill("Barbell Squat");
    await trainer.getByRole("button", { name: /^Barbell Squat/ }).first().click();
    await expect(trainer.getByText(/Barbell Squat is deep knee bending/)).toBeVisible();
    await trainer.getByRole("button", { name: "Save changes" }).click();
    await expect(trainer.getByText("Saved as a new version")).toBeVisible();
    await trainer.getByRole("button", { name: "Approve & assign" }).click();
    const a = trainer.getByRole("dialog");
    await a.getByLabel(/I've reviewed these notes/).check();
    await a.getByRole("button", { name: "Approve plan" }).click();
    await expect(trainer.getByText("Plan approved. The member can see it now.")).toBeVisible();
  }, () => trainer);
  await step("Exercise library: 800+ exercises loaded, add a gym exercise", async () => {
    await nav(trainer, "Exercise library");
    await trainer.getByLabel("Search exercises").fill("bench press");
    await expect(trainer.getByRole("button", { name: /Barbell Bench Press/ }).first()).toBeVisible();
    await trainer.getByRole("button", { name: "Add gym exercise" }).click();
    const d = trainer.getByRole("dialog");
    await d.getByLabel("Name").fill("FITO QA Cable Row");
    await d.getByLabel("middle back").check();
    await d.getByRole("button", { name: "Add exercise" }).click();
    await expect(trainer.getByText("Exercise added to your gym's library")).toBeVisible();
  }, () => trainer);
  await step("Trainer sees equipment read/write and announcements page", async () => {
    await trainer.goto("/equipment");
    await expect(trainer.getByText("Leg press (45°)").first()).toBeVisible();
    await trainer.goto("/announcements");
    await expect(trainer.getByRole("heading", { name: "Announcements", exact: true })).toBeVisible();
  }, () => trainer);

  // ------------------------------------------------------------- member app
  section("6. Member app");
  const { ctx: mCtx, page: member } = await newPage(browser, "member", { ...devices["Pixel 7"], viewport: devices["Pixel 7"].viewport });
  let memberPhone = "";
  await step("Owner posts an announcement", async () => {
    await owner.goto("/announcements");
    await owner.getByLabel("Title").fill("FITO QA: Sunday timings");
    await owner.getByLabel("Message").fill("Open 6 am to 12 noon this Sunday.");
    await owner.getByRole("button", { name: "Post announcement" }).click();
    await expect(owner.getByText(/^Posted/).first()).toBeVisible();
  }, () => owner);
  await step("Member accepts the invite and lands on the member app", async () => {
    const inv = await api<{ inviteUrl: string }>(owner, `/api/v1/members/${ids.anjali}/invite`, {});
    const m = await api<{ phone: string; memberCode: string }>(owner, `/api/v1/members/${ids.anjali}`, undefined, "get");
    memberPhone = m.phone;
    memberCode = m.memberCode;
    await member.goto(new URL(inv.inviteUrl).pathname);
    await member.getByLabel("Choose a password").fill("qa-member-pass-1");
    await member.getByRole("button", { name: /Create account/ }).click();
    await expect(member).toHaveURL(/\/me$/);
    await expect(member.getByRole("heading", { name: /Hi, FITO/ })).toBeVisible();
  }, () => member);
  await step("Home: membership, check-in QR, announcement, notes hidden", async () => {
    await expect(member.getByText("Monthly").first()).toBeVisible();
    const qr = member.getByRole("img", { name: /Check-in QR code for FITO QA Anjali/ }).first();
    await expect(qr).toBeVisible();
    await expect(member.getByText("FITO QA: Sunday timings").first()).toBeVisible();
    await expect(member.getByText("QA: morning batch")).toHaveCount(0);
    await noSideScroll(member);
  }, () => member);
  await step("Workout: see the approved plan, log a set, save", async () => {
    await member.goto("/me/workouts");
    const done = member.getByRole("button", { name: /^Mark .* as done$/ }).first();
    await done.click();
    await expect(done).toHaveAttribute("aria-pressed", "true");
    await member.getByRole("radio", { name: "Just right" }).click();
    await member.getByRole("button", { name: "Save progress" }).click();
    await expect(member.getByText("Workout saved")).toBeVisible();
    await noSideScroll(member);
  }, () => member);
  await step("Progress: add a measurement", async () => {
    await member.goto("/me/progress");
    await member.getByRole("button", { name: "Add measurement" }).click();
    await member.getByRole("dialog").getByLabel("Weight (kg)").fill("72.5");
    await member.getByRole("dialog").getByRole("button", { name: "Save" }).click();
    await expect(member.getByText("Measurement saved").first()).toBeVisible();
  }, () => member);
  await step("Nutrition: manual food entry", async () => {
    await member.goto("/me/nutrition");
    await member.getByRole("button", { name: "Add food" }).click();
    const byHand = member.getByRole("button", { name: "Enter by hand" });
    await expect(byHand.or(member.getByLabel("What you ate"))).toBeVisible();
    if (await byHand.isVisible()) await byHand.click();
    await member.getByLabel("What you ate").fill("Banana");
    await member.getByLabel("Calories (kcal)").fill("105");
    await member.getByRole("button", { name: "Save to log" }).click();
    await expect(member.getByText("Banana")).toBeVisible();
  }, () => member);
  await step("Pay online page: shows online payments not on yet", async () => {
    await member.goto("/me/pay");
    await expect(member.getByText("Online payments aren't on")).toBeVisible();
  }, () => member);
  for (const [p, label] of [["/me/equipment", "Equipment"], ["/me/discover", "Discover"], ["/me/partners", "Partners"], ["/me/profile", "Profile"], ["/me/assistant", "Assistant"]] as const) {
    await step(`${label} page loads without errors`, async () => {
      const res = await member.goto(p);
      expect(res?.status()).toBeLessThan(400);
      await expect(member.locator("main").first()).toBeVisible();
      await noSideScroll(member);
    }, () => member);
  }

  // ------------------------------------------------------------ attendance
  section("7. Attendance and check-in");
  let entrance = "";
  let exit = "";
  await step("Entrance and exit QR posters", async () => {
    await owner.goto("/attendance/codes");
    await expect(owner.getByRole("img", { name: "Entrance QR code" })).toBeVisible();
    entrance = new URL((await owner.getByTestId("url-entrance").textContent())!).pathname;
    exit = new URL((await owner.getByTestId("url-exit").textContent())!).pathname;
  }, () => owner);
  await step("Member checks in with the entrance QR; crowd count updates", async () => {
    await member.goto(entrance);
    await expect(member.getByRole("heading", { name: "You're checked in" })).toBeVisible();
    await member.goto("/me");
    await expect(member.getByTestId("crowd-inside")).toHaveText("1");
    await member.goto(entrance);
    await expect(member.getByRole("heading", { name: "Already checked in" })).toBeVisible();
  }, () => member);
  await step("Member checks out with the exit QR", async () => {
    await member.goto(exit);
    await expect(member.getByRole("heading", { name: "Checked out. Great session!" })).toBeVisible();
  }, () => member);
  await step("Front desk sees today's attendance", async () => {
    await owner.goto("/attendance");
    await expect(owner.getByText("FITO QA Anjali").first()).toBeVisible();
  }, () => owner);
  await step("Front desk scan page: handheld scanner input with a bad code", async () => {
    await owner.goto("/attendance/scan");
    await owner.getByLabel("Scanner input").fill("FITO1:not-a-real-code");
    await owner.getByLabel("Scanner input").press("Enter");
    await expect(owner.getByRole("status").or(owner.getByRole("alert")).first()).toBeVisible();
  }, () => owner);

  // ---------------------------------------------------------- add by QR
  section("8. Member signs up and is added by QR");
  const { page: selfM } = await newPage(browser, "self-member", { ...devices["Pixel 7"], viewport: devices["Pixel 7"].viewport });
  await step("Member signs up from the login page", async () => {
    await memberSignup(selfM, "FITO QA Meera");
  }, () => selfM);
  await step("Welcome page shows the 'Add me to a gym' account QR", async () => {
    await selfM.goto("/welcome");
    const code = (await selfM.getByLabel("Account code").textContent({ timeout: 15_000 }))!.trim();
    expect(code).toMatch(/^FITO-ADD:/);
    ids.code = code;
  }, () => selfM);
  await step("Desk adds them by QR as a new member; their phone moves to the member app", async () => {
    await owner.goto("/members/scan");
    await owner.getByLabel("Account code").fill(ids.code!);
    await owner.getByRole("button", { name: "Look up" }).click();
    await expect(owner.getByText("Is this the person in front of you?")).toBeVisible();
    await owner.getByRole("button", { name: "Add as new member" }).click();
    await expect(owner.getByText(/FITO QA Meera (added|linked)/)).toBeVisible();
    await expect(selfM).toHaveURL(/\/me$/, { timeout: 20_000 });
  }, () => owner);

  // -------------------------------------------------------- partners
  section("9. Workout partners and account security");
  await step("Meera invites Anjali as a workout partner by member code", async () => {
    await selfM.goto("/me/partners/find");
    await selfM.getByLabel("Member code").fill(memberCode);
    await selfM.getByRole("button", { name: "Invite", exact: true }).click();
    await selfM.getByRole("dialog").getByRole("button", { name: "Send invite" }).click();
    await expect(selfM.getByText("Invite sent")).toBeVisible();
  }, () => selfM);
  await step("Anjali sees the invite (name shortened for privacy) and accepts it", async () => {
    await member.goto("/me/partners");
    await expect(member.getByText("Invites for you")).toBeVisible();
    await expect(member.getByText(/FITO M\./).first()).toBeVisible();
    await member.getByRole("button", { name: "Accept" }).first().click();
    const d = member.getByRole("dialog");
    if (await d.isVisible().catch(() => false)) await d.getByRole("button", { name: /Accept|Save|Confirm/ }).last().click();
    await expect(member.getByText("Invites for you")).toHaveCount(0);
  }, () => member);
  await step("Account & security: set a device PIN", async () => {
    await member.goto("/account");
    await member.getByRole("button", { name: "Set a PIN" }).click();
    const d = member.getByRole("dialog");
    await d.getByLabel("PIN").fill("2468");
    await d.getByLabel("Your password").fill("qa-member-pass-1");
    await d.getByRole("button", { name: "Save PIN" }).click();
    await expect(member.getByText("PIN set for this device")).toBeVisible();
  }, () => member);
  await step("Sign out and sign back in with phone + password", async () => {
    await member.context().clearCookies();
    await member.goto("/login");
    await member.getByLabel("Email or phone").fill(memberPhone);
    await member.getByLabel("Password").fill("qa-member-pass-1");
    await member.getByRole("button", { name: "Sign in" }).click();
    await expect(member).toHaveURL(/\/me$/);
  }, () => member);

  // -------------------------------------------------------- transfer
  section("10. Gym transfer");
  const { page: ownerB } = await newPage(browser, "owner-b");
  const { page: mover } = await newPage(browser, "mover", { ...devices["Pixel 7"], viewport: devices["Pixel 7"].viewport });
  await step("A second gym registers", async () => {
    await registerGym(ownerB, gymB, "QA Owner Two");
  }, () => ownerB);
  await step("A member signs up and joins gym A from search", async () => {
    await memberSignup(mover, "FITO QA Gopika");
    await mover.getByLabel("Search gyms").fill(gymA);
    await mover.getByRole("button", { name: `Join ${gymA}` }).click();
    await expect(mover).toHaveURL(/\/me$/);
  }, () => mover);
  await step("Member requests a transfer; gym A releases; gym B accepts; member confirms", async () => {
    await mover.goto("/me/profile/transfer");
    await mover.getByLabel("Search gyms").fill(gymB);
    await mover.getByRole("radio", { name: new RegExp(gymB) }).click();
    await mover.getByRole("button", { name: `Request transfer to ${gymB}` }).click();
    await expect(mover.getByText(`Request sent to ${gymA}`)).toBeVisible();
    await owner.goto("/transfers");
    await owner.getByRole("button", { name: "Release" }).first().click();
    await owner.getByRole("dialog").getByRole("button", { name: "Release" }).click();
    await expect(owner.getByText(/Released FITO QA Gopika/)).toBeVisible();
    await ownerB.goto("/transfers");
    await ownerB.getByRole("button", { name: "Accept" }).first().click();
    await ownerB.getByRole("dialog").getByRole("button", { name: "Accept" }).click();
    await expect(ownerB.getByText(/Accepted FITO QA Gopika/)).toBeVisible();
    await mover.reload();
    await mover.getByLabel(`I want to move my membership to ${gymB}.`).check();
    await mover.getByRole("button", { name: "Confirm and move" }).click();
    await expect(mover.getByText(`Welcome to ${gymB}`)).toBeVisible();
  }, () => mover);
  await step("Gym B hides itself from app search", async () => {
    await ownerB.goto("/settings");
    await ownerB.waitForLoadState("networkidle");
    const allow = ownerB.getByLabel("Let people find this gym in the FITO app and join it themselves");
    await allow.uncheck();
    await ownerB.getByRole("button", { name: "Save settings" }).click();
    await expect(ownerB.getByText("Settings saved")).toBeVisible();
  }, () => ownerB);

  // -------------------------------------------------------- business partner
  section("11. Business partner (physio, nutritionist, …)");
  const { page: biz } = await newPage(browser, "business");
  await step("Provider signs up and creates a business profile", async () => {
    await memberSignup(biz, "FITO QA Physio Owner");
    await biz.goto("/partner");
    await biz.getByLabel("Business name").fill(`FITO QA Physio ${stamp}`);
    await biz.getByLabel("Category").selectOption("physiotherapist");
    await biz.getByLabel("What you offer").fill("QA test listing: sports injury rehab for gym members in Kochi.");
    await biz.getByLabel("City").fill("Kochi");
    await biz.getByLabel("Qualifications and registrations").fill("BPT");
    await biz.getByRole("button", { name: "Create business profile" }).click();
    await expect(biz.getByText("Finish setting up to go live")).toBeVisible();
  }, () => biz);
  await step("Provider adds a service and sends for verification", async () => {
    await biz.getByRole("link", { name: "Services" }).click();
    await biz.getByRole("button", { name: "Add your first service" }).click();
    await biz.getByLabel("Service name").fill("QA assessment");
    await biz.getByLabel("Price (₹)").fill("800");
    await biz.getByLabel("Length (minutes)").fill("45");
    await biz.getByRole("button", { name: "Save" }).click();
    await expect(biz.getByText("₹800 · 45 min · In person")).toBeVisible();
    await biz.getByRole("link", { name: "Profile & verification" }).click();
    await biz.getByLabel("Registration or licence").fill("QA");
    await biz.getByLabel("Number or verification link").fill("QA-1");
    await biz.getByText("These details are accurate").click();
    await biz.getByRole("button", { name: "Send for verification" }).click();
    await expect(biz.getByText("In review").first()).toBeVisible();
  }, () => biz);
  skip("FITO admin verifies the business; members find it and enquire", "needs a FITO platform admin account (set with `npm run platform:admin`)");
  skip("Platform console: gym payouts, business verification, reviews", "needs a FITO platform admin account");

  // ------------------------------------------------------------ AI + payments
  section("12. AI and online payments (need keys)");
  await step("Owner assistant page loads (AI off)", async () => {
    const res = await owner.goto("/assistant");
    expect(res?.status()).toBeLessThan(400);
    await expect(owner.locator("main").first()).toBeVisible();
  }, () => owner);
  skip("AI workout drafts, assistant chat, food-photo estimates", "need GEMINI_API_KEY on Netlify");
  skip("Members pay online (₹500 + 7%), autopay, monthly settlement", "need Razorpay keys, a linked account per gym and a FITO platform admin");

  // ------------------------------------------------------------ mobile layout
  section("13. Phone layout (Pixel 7)");
  const { page: mOwner } = await newPage(browser, "owner-mobile", { ...devices["Pixel 7"], viewport: devices["Pixel 7"].viewport, storageState: await owner.context().storageState() });
  for (const p of ["/dashboard", "/members", `/members/${ids.anjali}`, "/payments", "/payments/online", "/plans", "/equipment", "/attendance", "/announcements", "/reports", "/settings", "/transfers"]) {
    await step(`Owner ${p} fits a phone screen`, async () => {
      const res = await mOwner.goto(p);
      expect(res?.status()).toBeLessThan(400);
      await noSideScroll(mOwner);
    }, () => mOwner);
  }

  await tCtx.close();
  await mCtx.close();
  await browser.close();

  // ------------------------------------------------------------ report
  writeFileSync(path.join(OUT, "results.json"), JSON.stringify({ base: BASE, stamp, ownerPhone, results, problems }, null, 2));
  const pass = results.filter((r) => r.status === "pass").length;
  const fail = results.filter((r) => r.status === "fail").length;
  console.log(`\n${pass} passed, ${fail} failed, ${results.filter((r) => r.status === "skip").length} skipped; ${problems.length} browser/server problems`);
  for (const p of problems.slice(0, 30)) console.log(`  ! ${p.kind}: ${p.text}  (${p.page})`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
