# Testing report

_Last full run: 5 December 2026, on branch
`claude/fito-complete-audit-implementation-rtreaj` (MongoDB, Gemini behind
the provider boundary, gym transfers, shared devices, workout partners,
business partners, smart gym, nutrition, adding members by QR, Razorpay
Route online payments and the Adaptive Premium design)._

## Results

| Check | Command | Result |
|---|---|---|
| TypeScript (strict) | `npm run typecheck` | No errors |
| Lint | `npm run lint` | No errors or warnings |
| Unit + integration (MongoDB 8 replica set) | `npm test` | **155 passed**, 1 skipped (24 files) |
| End-to-end, desktop + Pixel 7 | `npm run test:e2e` | **45 passed**, 3 skipped (24 scenarios × 2 devices) |
| Production build | `npm run build` | Compiles with no warnings |
| Production dependencies | `npm audit --omit=dev` | 0 known vulnerabilities |
| All dependencies | `npm audit` | 0 known vulnerabilities (after `npm audit fix` updated lint tooling) |

The skips are intentional:
* `receipt-render.test.ts` writes a sample receipt PDF for visual review. It
  only runs when asked to.
* The camera test (the member's scanner reading the entrance poster) runs
  once (desktop). Chromium's fake camera is the same on both profiles.
* The security spec runs once (desktop). It tests the HTTP API, which
  doesn't depend on the device.

## How the suites work

* **Unit** (`tests/unit`): pure logic covering phone normalisation, money in
  paise, date and financial-year maths, membership periods and renewal
  dates, permissions, and safe sign-in return paths.
* **Integration** (`tests/integration`): services against a real MongoDB
  (database `fito_test`, a local replica set so transactions run as in
  Atlas), through the same tenant-scoped data layer as production. The
  database is reset before each test. AI features use a scripted provider
  (valid, invalid, refused and failing responses).
* **End-to-end** (`tests/e2e`): Playwright drives a production build
  (`npm run build && npm start`) in Chromium as a 1440px desktop and as a
  **Pixel 7** phone. Each scenario registers its own gym, so runs don't
  share data. The server runs with `AI_PROVIDER=fake`, a scripted stand-in
  model, so AI tests make no API calls, and `PAYMENTS_PROVIDER=fake`, a
  scripted Razorpay stand-in that signs and verifies the same way. If you start the server yourself for
  e2e, start it the same way.

Run them locally (MongoDB running as a replica set, see the README):

```bash
npm run db:setup-local
```

```bash
npm test
```

```bash
npm run build && npm run test:e2e -- --trace off
```

## What is covered

| Area | Integration | End-to-end |
|---|---|---|
| Registration, login, sessions, invites, password reset | `auth` | 01 |
| Several accounts on one device: add, switch, PIN (with wrong-PIN refusal and rate limit), sign one out without opening another, forged/expired tokens, device cap, devices list and "sign out others" | `device-accounts` | 13 |
| Member self sign-up, gym search (only gyms open to sign-ups, wildcard-safe), joining (no takeover of existing register entries), **one gym at a time** | `self-signup` | 10 |
| **Gym transfer**: request, current gym releases, new gym accepts (plan, start date), member consents per data category, data copied only when ticked, old gym keeps payments and loses access, declines, cancel, one open transfer, expiry, audit | `transfers` | 10 |
| Trainers adding members (assigned to themselves) | `trainer-members` | (none) |
| Gym isolation: scope layer on every gym collection, fail closed without a gym, refused cross-collection aggregation stages, private assistant data, exercise library, raw-driver use only in reviewed files | `tenancy` | 08 |
| Roles and permissions (owner, manager, trainer, front desk, member) | `auth`, `members`, `workouts`, `member-portal`, `smart-gym` | 01, 05, 07, 08, 11 |
| Members: create, search, edit, deactivate, CSV import with dry run | `members` | 02 |
| Plans, sales, renewals, discounts, part payments, freezes, cancellations | `billing` | 03 |
| Payments, receipts (financial-year numbering, PDF), refunds, voids, dues | `billing` | 03, 07 |
| QR check-in by camera, handheld scanner and name; one a day; expired-member refusal; staff override | `attendance` | 04 |
| Entrance and exit QR posters, member camera scan | `gym-ops` | 11 |
| Gym right now (inside vs capacity, busy hours, no names); batches | `gym-ops` | 11 |
| **Attendance corrections** by managers with an audited reason; front desk refused | `smart-gym` | (none) |
| **Equipment**: catalogue, quantities, live status, queue and turn hand-over, out of service (queuers told), fault reports and resolution (reporter told) | `gym-ops`, `smart-gym` | 11 |
| **Announcements**: audience, notification settings, show-until expiry, audit | `smart-gym` | (none) |
| Dashboard and reports | `billing`, `attendance` | 04, 06 |
| Fitness profile, health screening, medical clearance | `workouts`, `member-portal` | 05, 07 |
| Workout plans: AI draft (scripted model), validation, retry, template fallback, quota, versioning, approval with acknowledged warnings, one active plan | `workouts` | 05 |
| **Nutrition**: trainer guidance (assigned trainer only), private food log and totals, AI estimates from photo or text, review before saving, not-food and refusal handling, daily and gym limits, usage log without photo or text | `nutrition` | 12 |
| **Workout partners**: opt-in discovery, invites by search or member code, per-person sharing choices, revoking, temporary sessions inside their window, feed, cheers, block and report | `partners` | 13 |
| **Business partners**: draft → verification by FITO only, hidden until verified, enquiries with chosen contact details and consented health notes, replies, reviews, moderation | `business` | 12 |
| Member app: home, QR, dues, workout logging, progress, receipts | `member-portal` | 07 |
| AI assistant: role-based tools (including the member's nutrition), tool loop and streaming, refusing tools outside the role, invalid input, confirm-before-save, privacy from the owner, refusals, provider failures, monthly limits, usage logging | `assistant` | 09 |
| Security through the HTTP API: no session, CSRF, member vs staff, member vs member, trainer scope, cross-gym and `X-Gym-Id`, Bearer tokens and logout, injection and XSS input, login throttling, headers and cookies | `tenancy`, `auth` | 08 |
| **Add by QR**: single-use, 10-minute account code; staff link an existing register entry or add a new member; expired, unknown and other-gym codes refused; members of another gym pointed to a transfer | `account-link` | 14 |
| **Online payments (Razorpay Route)**: 7% fee on top (₹500 → ₹535) and 30-day no-fee trial, settlement date, autopay (mandate approval, charge webhook renews once, failed-charge state, turn off, immediate first charge), off until the owner asks and FITO links an account (platform admins only), forged signatures refused, payment recorded once (checkout + webhook), renewal creates the membership only after payment, failed payments, no paying against another member's order, online refunds go through FITO, owner and platform settlement views | `online-payments` | 14 |
| **Already paid by hand** (first time only): membership from the paid date, payment booked on that date, refused a second time, future dates and over-plan amounts refused | `opening-payment` | 14 |
| Demo seed | `demo-seed` | (none) |
| Layout: no page scrolls sideways on desktop or phone, with long real-world names | (none) | 06, plus checks in most specs |

## Checked by hand

* Screenshots of the member app (home, workout, nutrition and its photo
  dialog, account menu, Discover, profile, progress), sign-in, landing,
  business workspace, staff member page, dashboard and reports, and the
  trainer's dark dashboard, on a Pixel 7 and on desktop, in both themes.
* Every text and accent colour pair in both themes checked for at least
  4.5:1 contrast.
* The offline banner (browser set offline), route error screens and the 404
  page.

## Problems the tests caught in this round (all fixed)

* An empty calories field saved a meal as 0 kcal instead of asking for a
  number.
* Rate-limit handling in food estimates turned every error into "too many
  requests".
* The food estimate daily limit ignored `FOOD_ESTIMATES_DAILY_LIMIT`.
* The FITO wordmark was invisible on the dark theme (it was a dark raster
  image); it's now drawn with theme colours.
* "Live status of 1 kinds of equipment" and "1 visits in total".
* The door posters told members to tap "Scan gym QR", a label the home
  screen no longer had; both now say "Scan in".
* A workout-partner invite started with "Workouts" already ticked, while
  everything else about sharing is opt-in; it now starts with nothing
  shared.

## Not tested yet

| Gap | Why | What to do |
|---|---|---|
| **MongoDB Atlas** | No Atlas credentials in this environment. Everything ran against MongoDB 8 as a local replica set, which uses the same driver, transactions and indexes. | Do the staging check in `DEPLOYMENT.md` on your Atlas cluster. |
| **A real Razorpay payment** | No Razorpay keys here. The gateway client follows Razorpay's documented APIs and signature rules and every flow is tested with a scripted gateway. | Razorpay test mode end to end (`DEPLOYMENT.md` → Online payments) before live keys. |
| **The Netlify site with a database** | The site is deployed and its server answers, but no `MONGODB_URI` is set yet. | Add `MONGODB_URI`, redeploy, then do the smoke test in `DEPLOYMENT.md`. |
| **A live Gemini call** (workout drafts, assistant, food photos) | No `GEMINI_API_KEY` was available here. All three are tested with a scripted model, including invalid, refused and failing responses. | Set `GEMINI_API_KEY` on staging. Run **Settings → AI → Test connection**, then one AI draft, a few assistant questions as a member and as the owner, and one food photo. |
| Real phones and iOS Safari | Only Chromium device emulation is installed here. | Try check-in scanning, the printed posters, food photos and the member app on one Android and one iPhone before the pilot. |
| Screen-reader and automated accessibility audit | Not run. Components use labelled controls, focus rings, roles and table alternatives for charts, but no axe/Lighthouse pass was done. | Run Lighthouse accessibility on the main pages. |
| Load | Not run. | Pilot scale (one or two gyms of 200–400 members) is well within one small deployment. Load-test before onboarding many gyms. |
| Payment gateway, SMS and email delivery | Not built (see `STATUS.md`). | Not applicable. |
