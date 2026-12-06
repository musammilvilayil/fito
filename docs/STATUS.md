# What's built, what isn't, and what needs a decision

_Status as of 4 December 2026 (branch `claude/fito-complete-audit-implementation-rtreaj`)._

FITO is one Next.js 16 app with a REST API (`/api/v1`) on **MongoDB**
(Atlas in production, a local replica set in development), with **Google
Gemini** behind a provider-neutral AI layer. Everything listed under
"Working today" is covered by integration and/or browser tests (see
`TESTING.md`). Where something was verified only against a local database
or a scripted AI model, this file says so.

## Working today

### Accounts, roles and workspaces
* One account per person, with role-based access per gym (owner, manager,
  trainer, front desk, member), business partner access and FITO platform
  admins (`npm run platform:admin grant|revoke <email|phone>`).
* **Several people on one device** (family phone, front-desk tablet): up to
  5 accounts stay signed in; switch from the account menu or `/accounts`.
  An account can require a 4–6 digit PIN before anyone switches into it on
  that device. Signing out of one account never opens another.
* **Devices and sessions:** Account & security lists signed-in devices and
  signs any of them out; changing the password signs out the others.
* **Workspace switching** for people with more than one role: gym app,
  business workspace, platform console. Each workspace has its own home.
* Notification settings per category (account messages always on).

### Gym transfer (one gym at a time)
* A member belongs to **one gym at a time**. Moving is a transfer, not a
  second membership: the member requests it, the **current gym releases**
  them, the **new gym accepts** (optionally choosing the plan, start date
  and admission fee), and the **member confirms** after choosing what to
  share (basic profile required; fitness profile, workout history, body
  progress and health screening optional, health screening flagged as
  sensitive).
* On completion the old gym's access ends (check-in, plans), the old gym
  keeps its payments, receipts and dues, and shared plans arrive as
  history: a trainer at the new gym approves any new plan.
* Either side can decline; the member can cancel until they confirm. Both
  gyms and the member are notified at each step, and every step is audited.

### Gym owner and manager
* Gym sign-up (optionally gated by an access code), gym profile, operating
  rules (expiring-soon window, session length, batches, capacity, monthly AI
  limits) and whether people can find and join the gym in the app.
* Staff invites with roles and a permission matrix, reset links,
  deactivation.
* Dashboard (members by status, renewals to chase, revenue, today's
  check-ins, setup progress) and reports with charts and table views.
* **Announcements:** post to everyone or staff only, pin, show until a
  date, notify; members see them on Home.

### Front desk
* Members: add, search, edit, deactivate, assign a trainer, import a
  CSV/Excel register with a dry run.
* Memberships: sell, renew, admission fee, discounts, part payments,
  freeze/unfreeze, cancel.
* Payments recorded by hand (cash, UPI, card, bank transfer), PDF receipts
  numbered per financial year, refunds, voids, dues, CSV export.
* QR check-in (camera, USB/Bluetooth scanner, name search) with membership
  and batch rules and owner/manager overrides.
* **Attendance corrections:** owners and managers fix a visit's check-in or
  check-out time with a reason; the crowd count uses the corrected times and
  the change is audited. Visits closed automatically are labelled
  "Check-out estimated".

### At the gym: door QR, crowd, equipment
* Entrance and exit QR posters for self check-in/out.
* **Gym right now:** people inside vs capacity, usual busy hours, update
  time. Counts only, never names. It's an estimate when people skip the exit
  scan, and the screen says so.
* **Equipment:** catalogue of about 110 items; live status per machine
  (free, in use, queue, out of service); members **queue for a machine**
  after checking in and are told when it's their turn; anyone can **report a
  fault**; staff mark machines out of service (queuers are told), resolve
  reports (the reporter is told) and keep a service schedule.

### Trainer
* Sees only assigned members (managers see all).
* Fitness profile, PAR-Q style health screening, medical clearance gating.
* Workout plans: **AI draft (Gemini)**, rule-based template or blank, from
  an 820-exercise library plus the gym's own. Every plan is checked against
  limitations, level, equipment and session length. **Nothing reaches a
  member until a trainer approves it.**
* **Nutrition guidance:** daily calorie and macro targets, advice and a meal
  pattern per member; the member is notified. Trainers see the member's
  recent food log.
* Trainers use the dark app theme; owners, managers and front desk the
  light admin theme.

### Member app (`/me`, mobile first, dark theme)
* Home leads with today's workout, then a weekly strip (workouts, visits,
  streak), shortcuts, gym crowd, announcements, membership and dues,
  check-in QR, activity and updates.
* Workout logging, progress (weight, body fat, measurements with a trend
  chart), receipts and attendance history.
* **Nutrition:** food log per meal with totals against the trainer's
  targets and a 7-day chart. Add a meal by hand, from a short description,
  or from a **photo**: the photo is shrunk on the phone, sent to the AI for
  an estimate (items, portions, calories, macros, confidence), and nothing
  is saved until the member reviews and edits it. FITO doesn't store the
  photo. Daily limit per member (`FOOD_ESTIMATES_DAILY_LIMIT`) and a
  per-gym monthly backstop.
* **Workout partners:** permanent partners (up to 10) and temporary
  partner sessions (up to 6 hours) with gym members; each person chooses
  what to share (workouts, milestones, weight trend, gym visits) and can
  change it any time. Partner feed and cheers; discovery is opt-in; block
  and report, with reports reviewed by the gym.
* **Discover:** verified nutritionists, physiotherapists, coaches,
  equipment and wellness providers; enquiries where the member chooses
  whether to share phone, email and health notes (health notes need
  explicit consent); threaded replies; reviews after an enquiry.
* **Ask FITO** assistant (see below).

### Business partners and the platform console
* Anyone can list a business from the account menu: profile, services
  (price, length, in person/online), verification documents.
* **FITO verifies** each business in the platform console before it's
  listed; changing identity details sends it back for review. Platform
  admins can reject, suspend and reinstate (all audited) and moderate
  reported reviews.
* Partners answer enquiries in an inbox (mark booked/closed) and can report
  reviews. FITO takes no payment or commission; members pay providers
  directly, and the app says so.

### AI assistant (members and staff)
* Members: membership, approved plan, exercises and alternatives, history,
  visits, progress, **nutrition guidance and food log**, general fitness and
  nutrition with safety limits, and how to use FITO.
* Staff: attendance and occupancy, revenue and dues, expiring and inactive
  members, approvals, trainers, member lookup, as their role allows.
* The model has no database access: it calls backend tools that run with
  the person's own permissions and gym scope. The only change it can
  prepare (saving a measurement) needs the person to tap Confirm. Tool
  calls are audited; owners see usage totals, never conversations.

### Design
* "Adaptive Premium" design system: one token set, dark member/trainer app,
  light admin (see `DESIGN_SYSTEM.md`). Loading, empty, error, offline,
  permission and validation states throughout; a themed 404.

### Platform
* Next.js 16 + TypeScript + MongoDB. Every gym-owned collection goes
  through a tenant-scoped data layer that adds the gym filter to every query
  and write; a test fails the build if code reaches the raw driver outside
  an allow-list. Multi-document changes run in MongoDB transactions.
* Security: scrypt passwords, hashed session tokens, HttpOnly cookies, CSRF
  origin checks, database-backed rate limits, security headers and an
  audit log.

### Online payments and adding members by QR

* **Add by QR:** a person with a FITO account and no gym shows **Add me to a
  gym** (a QR that changes every 10 minutes and works once). The desk scans
  or types it at **Members → Add by QR**, checks who it is, and links their
  existing register entry (membership and history stay) or adds them as a
  new member. Their phone moves to the member app on its own.
* **Pay online (Razorpay Route):** members pay dues or renew from **Pay
  online**, once or by **autopay** (Razorpay Subscriptions: UPI Autopay or
  card mandate). They pay the gym's price plus a 7% FITO fee (₹500 → ₹535);
  in a gym's first 30 days one-time payments carry no fee and FITO pays
  Razorpay's fee. The gym's full price is held in Razorpay and released to
  the gym's bank on the 5th of the next month.
* **Already paid by hand (first time only):** the owner enters the date an
  existing member paid at the desk; the membership runs from that date.
  Owners request it and see monthly settlements in **Payments → Online
  payments**; FITO platform admins link each gym's Razorpay account in
  **Platform console → Gym payouts**. Payments are recorded only after the
  signature and the payment are verified with Razorpay; the webhook finishes
  closed-browser payments; nothing is recorded twice. See `DEPLOYMENT.md`.
* **Automatic reminders:** a daily job (9:00 IST) reminds members a week
  before their plan ends, the day before, just after it ends, and once a
  week while they have dues: in the app and by email (Resend). Each reminder
  goes out once; owners can turn reminders off in Settings and members by
  turning off "Membership and payments" notifications.
* **Members edit their own details:** gender, date of birth, address and
  emergency contact from Profile. Name, phone and email stay with the front
  desk.
* **Setup checklist** on the owner's dashboard: profile, plans, equipment,
  members, members on the app, staff, online payments.

## Verified, with limits (please read)

| Area | What was verified | What was not |
|---|---|---|
| **MongoDB** | All integration and browser tests run against MongoDB 8 as a local single-node replica set, including transactions and indexes (`npm run db:migrate` creates them). | **Not yet run against MongoDB Atlas** from this environment (no Atlas credentials here). Atlas is a standard replica set and uses the same driver; do the staging check in `DEPLOYMENT.md` before launch. |
| **Gemini** | The provider is implemented with the official `@google/genai` SDK: structured JSON output validated with Zod, streaming chat with tool calls, image input for food photos, usage and cost logging. All flows run end to end in tests with a scripted stand-in model. | **No live Gemini call has been made**: no `GEMINI_API_KEY` is available in this environment. Add the key, then use **Settings → AI → Test connection**, generate one draft, ask the assistant one question and estimate one food photo on staging. |

| **Razorpay** | The Razorpay Route client follows Razorpay's documented Orders, Payments, Transfers and Accounts APIs and its signature rules. Every flow (order, checkout, signature, verification, webhook, renewal, failure, duplicate webhook, cross-member attempts) is tested end to end with a scripted gateway. | **No real Razorpay call has been made**: no Razorpay keys are available here. Before live keys, run test mode end to end as described in `DEPLOYMENT.md` → Online payments. |
| **Netlify** | Deployed to https://fito-gym.netlify.app with Netlify's Next.js runtime; the server and API respond. | Needs `MONGODB_URI` (and the steps in `DEPLOYMENT.md`) before pages work. Netlify function time limits can cut long AI drafts short. |

## Integrations not connected (clean boundaries in place)

| Integration | Today | What it needs |
|---|---|---|
| **SMS / WhatsApp Business / email** | In-app notifications; staff send WhatsApp click-to-chat links. `notifications/service.ts` is the one place to add channels. | A provider account and the owner's choice of channel. |
| **Exercise media hosting** | Images load from the public free-exercise-db repository. | Copy to your own storage/CDN (`EXERCISE_MEDIA_BASE_URL`). |
| **File uploads** | Business verification takes document details and links, not file uploads. | Object storage (for example S3 or Vercel Blob) if documents must be uploaded. |
| **Native mobile app** | The web app is mobile first. The REST API, Bearer tokens and shared Zod schemas are ready for one. | The app itself. |

## Known limitations

* **Logo:** the app masks the supplied raster artwork with theme colours; a
  clean vector logo is still needed.
* **GST:** receipts show the GSTIN, but FITO doesn't calculate tax lines.
* **No class bookings or trainer shift timetables.** The assistant says so
  when asked.
* **Door QR posters are fixed codes** (a shared photo could be misused;
  replace codes if that happens). One check-in per member per day.
* **"Inside now" is an estimate** for people who skip the exit scan.
* **Food estimates are approximate** and labelled so; they're for everyday
  tracking, not dietetic advice.
* **English only.**
* **Not yet checked on real phones**, iOS Safari, with a screen reader, or
  under load.

## Decisions for you before launch

1. **Hosting:** Vercel plan and a MongoDB Atlas cluster tier with backups
   (paid; see `DEPLOYMENT.md`).
2. **Domain and DNS record.**
3. **Gemini API key** and the monthly AI limits (Settings → AI) and food
   estimate limit.
4. **Who are the FITO platform admins** that verify businesses.
5. **Payment gateway** and **messaging channel**.
6. **Logo and tagline.**
