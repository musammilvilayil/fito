# FITO architecture

FITO is a **modular monolith**: one Next.js 16 application that serves the
web UI and a versioned REST API, backed by one **MongoDB** database (Atlas in
production) and, optionally, **Google Gemini** for AI features.

```
Browser (owner / staff / member / business partner)     Future native app
            │  cookie session                                │  Bearer token
            ▼                                                ▼
   ┌───────────────────────────── Next.js app ─────────────────────────────┐
   │  Pages (server components)            REST API  /api/v1/*             │
   │            │                               │                          │
   │            └──────────────┬────────────────┘                          │
   │                           ▼                                           │
   │          src/server/modules/*   (all business logic)                  │
   │                           │                                           │
   │   withScope({ userId, gymId }): one MongoDB transaction per request,  │
   │   every collection reached through a tenant-scoped wrapper            │
   │                           │                 src/server/ai (Gemini)    │
   └───────────────────────────┼─────────────────────────┼─────────────────┘
                               ▼                         ▼
                 MongoDB replica set (Atlas)     Gemini API (server only)
```

## Folders

| Path | Contents |
|---|---|
| `src/app` | Routes. `(auth)` sign-in flows, `(staff)` owner/manager/trainer/front-desk area, `me` member app, `partner` business workspace, `platform` FITO console, `accounts` device account switcher, `api/v1` REST endpoints. |
| `src/server/modules/<module>` | Business logic per module: gyms, staff, members, memberships, payments, attendance, equipment, announcements, transfers, partners (workout partners), business (business partners), nutrition, workouts, ai, assistant, reports, notifications, portal. Functions take `(tx, ctx, input)`. |
| `src/server/auth` | Passwords, sessions, device accounts, gym context resolution, page guards, theme choice. |
| `src/server/http` | `route()` wrapper: auth, gym context, permission check, Zod validation, CSRF origin check, JSON errors. |
| `src/server/db` | MongoDB client (`mongo.ts`), the tenant-scoped data layer (`scope.ts`), document types and collection scopes (`types.ts`), indexes (`indexes.ts`). |
| `src/server/ai` | Provider-neutral AI interface (`types.ts`), Gemini implementation (`gemini.ts`), scripted test model (`fake.ts`), JSON-schema helper. |
| `src/shared` | Code safe for both client and server: Zod schemas, money/date/phone helpers, permission matrix, theme rules. Ready to move into a shared package for a native app. |
| `src/components` | Design system (`ui/`), app shells, states, charts, shared widgets. |
| `scripts` | `migrate` (indexes), `seed-exercises`, `setup-local`, `seed-demo`, `platform-admin`. |
| `tests` | `unit/` (pure logic), `integration/` (services against a real MongoDB), `e2e/` (Playwright, desktop + mobile). |

## Requests, sessions and gyms

1. The session token comes from the `fito_session` HttpOnly cookie (web) or
   `Authorization: Bearer` (native). Tokens are random 256-bit values; only
   their SHA-256 hash is stored. Sessions expire through a TTL index.
2. **Several accounts on one device:** each signed-in account on the device
   has its own session (up to 5). The active one and the saved ones live in
   HttpOnly cookies; the browser never sees a token and switches by session
   id, after the account's PIN if it has one
   (`src/server/auth/device-accounts.ts`). Signing out removes only that
   account's session and never opens another account.
3. The gym for the request is the session's active gym, or the `X-Gym-Id`
   header (native). Membership of that gym is verified on every request.
4. The user's role in that gym (owner, manager, trainer, front desk, member)
   maps to a fixed permission set (`src/shared/permissions.ts`). Business
   partners and platform admins are separate workspaces checked by their own
   guards.
5. All database work runs in `withScope({ userId, gymId })`, which opens one
   MongoDB session with a transaction and hands the service a `tx` object.

## Tenant isolation (MongoDB)

MongoDB has no row-level security, so FITO enforces it in one place,
`src/server/db/scope.ts`:

* Every collection has a declared scope (`COLLECTION_SCOPES` in
  `types.ts`):
  * **gym**: gym-owned data (members, memberships, payments, attendance,
    plans, equipment, nutrition, workout partners and the rest). The wrapper
    adds `gymId` to every filter, stamps it on every insert and refuses
    updates that would change it.
  * **gymUser**: assistant threads, messages and actions; filtered by gym
    *and* user, so even the owner can't read someone's conversations.
  * **library**: exercises; the global library is shared read-only and
    custom exercises belong to one gym.
  * **global**: a short, reviewed list (users, sessions, rate limits, gyms,
    gym transfers, business partners and their services, enquiries and
    reviews). Services that use these check access themselves (for example a
    transfer is visible only to the member and the two gyms).
* **Fail closed:** without a gym in scope, gym-owned collections can't be
  opened at all, so a forgotten filter can't leak another gym's data.
* `$lookup`, `$unionWith`, `$out` and `$merge` aggregation stages are
  refused, so a pipeline can't read around the scope.
* `tests/integration/tenancy.test.ts` checks all of this, keeps the list of
  global collections short, and fails if code reaches the raw driver or the
  scope escape hatches outside a reviewed list of files.

Multi-document changes (selling a membership with its payment and receipt
number, completing a transfer, approving a plan) run in a single
transaction. Unique constraints and partial unique indexes enforce rules
such as one check-in per member per day, one active plan per member and
gap-free receipt numbers per financial year.

## Money and dates

* Money is stored in integer **paise**; rupees exist only in the UI.
* Membership dates are calendar dates (`YYYY-MM-DD`) in the gym's time zone
  (default `Asia/Kolkata`), so periods never shift with server time zones.

## Gym transfers

A member belongs to one gym at a time. `src/server/modules/transfers`
implements the transfer as a state machine stored in `gymTransfers`:

```
pending_current_gym ─release─▶ pending_destination_gym ─accept─▶ pending_member_consent ─confirm─▶ completed
        └───────────── rejected (by either gym) / cancelled (by the member) / expired ─────────────┘
```

Completion runs in one transaction: the member record at the new gym is
created with only the data categories the member chose (shared workout
plans arrive archived, as history); the old gym's member record is marked
transferred out and inactive, so check-in and plans stop there, while its
payments, receipts and dues stay with the old gym; open equipment queue
places and workout-partner links at the old gym end; and both gyms and the
member are notified and audited. A member has at most one open transfer.

## Security measures

* scrypt password hashing, constant-time comparison and a dummy hash for
  unknown accounts.
* Database-backed rate limits (login, registration, invites, resets, joins,
  sign-ups, AI features).
* CSRF: writes that carry the session cookie must come from the app's own
  origin, and any request that sends an `Origin` header is checked. Native
  apps use Bearer tokens and send neither.
* Security headers (HSTS, frame denial, nosniff, referrer policy, camera
  permission limited to our origin for the QR scanner).
* Audit log of sensitive actions (staff changes, resets, payments,
  approvals, transfers, verification decisions, attendance corrections,
  assistant tool calls).
* Secrets only in environment variables; the Gemini key is used server-side
  only.

## AI (Gemini behind a provider boundary)

`src/server/ai/types.ts` defines the interface the app uses:
`generateJson` (structured output, optional images) and `chat` (streaming
with tool calls). `gemini.ts` implements it with the official
`@google/genai` SDK; `fake.ts` is a scripted model used by tests
(`AI_PROVIDER=fake`). Without `GEMINI_API_KEY` the provider is `null` and
features fall back (templates) or hide (assistant, food estimates).

Every call records feature, model, tokens, latency and estimated cost in
`aiGenerations` (no prompt or response text). Per-gym monthly limits,
per-person limits and burst rate limits stop runaway cost.

### Workout plans

```
trainer picks member ─▶ generatePlan ─┬─ AI draft (Gemini, JSON schema output)
                                      │     validate against library + safety rules
                                      │     └─ problems? retry once with them ─▶ still bad? template
                                      ├─ rule-based template
                                      └─ blank
                    ▼
        plan (status: pending_review / draft, version 1)
                    │  edits create new versions
                    ▼
        approvePlan (needs workouts.approve; warnings must be acknowledged;
                     medical clearance must be recorded if screening requires it)
                    ▼
        active (one per member, enforced by a partial unique index) ─▶ member sees it
```

* The AI call runs **outside** any database transaction; prep and save are
  separate short transactions.
* The prompt never includes the member's name, phone, email or member code.
  It contains goal, level and schedule; age and gender if recorded;
  limitation tags; free-text notes and the trainer's instructions (sent as
  typed); and a candidate exercise list filtered by the safety rules. The
  model can only pick IDs from that list, and the output is validated with
  Zod before anything is saved.
* Safety rules (`src/shared/workout-rules.ts`, `exercise-safety.ts`) run in
  the browser while editing and again on the server at save and approval.

### Nutrition and food estimates

* Trainers (with `workouts.manage`) set nutrition guidance per member; one
  active plan, earlier ones archived; the member is notified.
* Members keep a private food log. A **food estimate** sends a photo (shrunk
  to 1024px JPEG in the browser) and/or a short description to Gemini with
  a JSON schema (items, portions, calories, macros, confidence, "is this
  food"). Nothing is saved until the member reviews the result and saves it
  to the log. The photo isn't stored anywhere, and the usage log keeps no
  text or image.
* Limits: `FOOD_ESTIMATES_DAILY_LIMIT` per member per day and 2,000 per gym
  per month.

### AI assistant

```
browser ──POST /api/v1/assistant/chat──▶ runTurn (src/server/modules/assistant/service.ts)
   ▲          (Server-Sent Events)            │ 1. checks: provider, gym on/off, rate limit, monthly quota
   │                                          │ 2. loads the thread transcript (append-only)
   └──── text deltas, tool status, ◀──────────┤ 3. model call (Gemini, streaming) with role-filtered tools
         proposed actions, done                │ 4. tool call → validate input (Zod) → run tool with the
                                               │    person's own GymContext (permissions + scope)
                                               │ 5. repeat up to 6 rounds; store the turn; log usage
```

* **No database access for the model.** Tools in `tools.ts` call the same
  service functions the app uses, with the signed-in person's context. A
  trainer's tool sees only their members; a member's tools see only
  themselves. Tools a role can't use aren't offered, and calls to anything
  else are refused.
* **Writes need confirmation.** A tool that would change data returns a
  proposal, stored in `assistantActions`. The UI shows Confirm/Cancel, and
  confirming runs the normal service (for example `addProgressEntry`) with
  the person's permissions. The model is told the outcome on the next turn.
* **Privacy.** Assistant collections are scoped to gym *and* user. Owners
  see only usage totals, never content. Tool calls are written to the audit
  log.
* **Transcript discipline.** The transcript (including Gemini's thought
  signatures on tool calls) is replayed exactly as stored and only appended
  to. The system prompt per persona is constant and tools come in a fixed
  order; facts that change (today's date, outcomes of confirmed actions) are
  added as messages. If the model or the person's tool set changes, a new
  thread starts.

## Member app

`/me` serves members with a member-safe projection of their record
(`selfView` in `src/server/modules/portal/service.ts`: no staff notes, QR
token or invite state). Members reach only their own record; every service
checks `ctx.memberId === memberId` before allowing self-access, and the scope
layer still limits them to their gym.

**Workout partners** (`partnerLinks`, `partnerCheers`, `partnerBlocks`,
`partnerReports`) are gym-scoped. Each side of a link holds its own sharing
choices; the partner feed reads only what the other person shares, and a
block hides both people from each other's discovery and feed.

## Business partners

Business profiles, services, enquiries and reviews are global (not owned by
a gym). A profile is listed only after a platform admin verifies it;
changing identity details returns it to review. Enquiries carry only the
contact details and health notes the member chose to share (health notes
need explicit consent). Platform admins act through `/platform`, and each
decision is audited.

## Design system

One set of tokens in `src/app/globals.css`, two themes chosen per workspace
(`src/shared/theme.ts`): **dark** for members and trainers, **light** for
owners, managers, front desk, business partners and the platform console.
See `DESIGN_SYSTEM.md`.
