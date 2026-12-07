# Deploying FITO

This guide puts FITO on **Vercel** with **MongoDB Atlas**, on a subdomain of
a domain you already own (for example `app.yourgym-domain.in`). Nothing here
buys a domain or changes DNS for you: the one DNS record you add is listed
in step 6, and you add it yourself.

> **Decisions that need the owner's approval before going live**
> 1. **Hosting plan.** Vercel's free Hobby plan is for personal,
>    non-commercial projects. A paid gym product needs a paid plan (Vercel
>    Pro) or another Node.js host (option B below).
> 2. **Database tier.** Atlas's free M0 tier has no backups and shared
>    resources. For real member and payment data, use a dedicated tier with
>    continuous backups (point-in-time restore).
> 3. **Gemini API billing** if you turn on AI features.
> 4. **The DNS record** in step 6.
>
> Check current terms and prices on the providers' sites; they change.

## What you need

| Item | Notes |
|---|---|
| MongoDB Atlas cluster | Any Atlas cluster is a replica set, which FITO needs for transactions. Choose **Mumbai (`ap-south-1`)** to sit next to the app. |
| Node.js 22 host | Vercel (option A) or any Linux server (option B). |
| Your domain's DNS access | To add one CNAME (or A) record for the subdomain. |
| Gemini API key (optional) | Without it, workout drafts come from FITO's rule-based templates, and the assistant and food-photo estimates are hidden. |

## Environment variables

Set these on the host. Never commit real values. `.env.example` has the same
list with comments.

| Variable | Required | Example / notes |
|---|---|---|
| `MONGODB_URI` | yes | `mongodb+srv://USER:PASSWORD@CLUSTER.mongodb.net/?retryWrites=true&w=majority`. Use a database user with *readWrite* on the FITO database only. |
| `MONGODB_DB` | optional | Database name, default `fito`. |
| `MONGODB_POOL_MAX` | optional | Connections per server instance, default 10. Keep it low (5 to 10) on serverless. |
| `APP_URL` | yes | `https://app.yourgym-domain.in` with no trailing slash. Used in invite/reset links and the CSRF check; an `https` value makes the session cookie `Secure`. |
| `SHOW_DEMO_LOGINS` | demo site only | `true` shows one-tap demo logins on the sign-in page once the demo gym exists. Never on a live site. |
| `DEMO_PASSWORD` | demo site only | The password given to `db:seed-demo` (default `demo1234`). |
| `SIGNUP_ACCESS_CODE` | recommended | When set, creating a gym at `/register` needs this code. Keep it set during the pilot. |
| `GEMINI_API_KEY` | optional | Server only. Turns on AI workout drafts, the assistant and food-photo estimates (see "Turning on AI" below). |
| `AI_PROVIDER` | optional | Leave as `gemini`. `fake` is a scripted model for automated tests only; never set it in production. |
| `AI_MODEL` | optional | Default `gemini-flash-latest` (follows Google's current Flash release). Pin a specific model if you prefer stable behaviour. |
| `ASSISTANT_MODEL` | optional | Assistant model; defaults to `AI_MODEL`. |
| `AI_PRICE_INPUT_PER_MTOK`, `AI_PRICE_OUTPUT_PER_MTOK` | optional | Your Gemini prices in USD per million tokens, for the cost estimates owners see. |
| `AI_MONTHLY_LIMIT_DEFAULT` | optional | AI workout drafts per gym per month (default 100). Owners change it in Settings → AI. |
| `ASSISTANT_MONTHLY_MESSAGES_DEFAULT` | optional | Assistant messages per person per month (default 300). Owners change it in Settings → AI. |
| `FOOD_ESTIMATES_DAILY_LIMIT` | optional | Food-photo estimates per member per day (default 15). There's also a backstop of 2,000 per gym per month. |
| `EXERCISE_MEDIA_BASE_URL` | optional | Exercise images. Defaults to the public-domain free-exercise-db on GitHub; point it at your own storage/CDN for production. |
| `LOG_LEVEL` | optional | `info` in production. |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | for online payments | Keys of **FITO's** Razorpay account (Route enabled). Server only. See "Online payments" below. |
| `RAZORPAY_WEBHOOK_SECRET` | for online payments | The secret you type when creating the Razorpay webhook. |
| `RAZORPAY_OAUTH_CLIENT_ID` / `RAZORPAY_OAUTH_CLIENT_SECRET` | for "Connect your Razorpay" | From FITO's Razorpay Partners OAuth application. |
| `RAZORPAY_OAUTH_WEBHOOK_SECRET` | for "Connect your Razorpay" | The secret on the OAuth application's webhook. |
| `RAZORPAY_OAUTH_MODE` | no | `live` (default) or `test` while Razorpay reviews the application. |
| `PAYMENTS_PROVIDER` | optional | Leave unset: online payments turn on when the Razorpay keys are present. `off` forces them off. `fake` is for automated tests only; never in production. |
| `PLATFORM_FEE_PERCENT` | optional | FITO's fee, **added on top** of the gym's price, default `7` (₹500 → member pays ₹535). Razorpay's own fee is paid out of it. |
| `TRIAL_DAYS` | optional | Free days from a gym's registration with no FITO fee on one-time payments, default `30`. |
| `SETTLEMENT_DAY` | optional | Day of the month gyms are paid for the previous month's online payments, default `5`. |
| `RESEND_API_KEY` | for sign-up | Sends email codes (sign-up, verify email, forgot password) through [Resend](https://resend.com). See "Sign-up codes and Google sign-in" below. |
| `EMAIL_FROM` | with Resend | Sender, on a domain verified in Resend, e.g. `FITO <no-reply@yourdomain.in>`. |
| `MSG91_AUTH_KEY`, `MSG91_TEMPLATE_ID` | for sign-up | Sends SMS codes through MSG91 with a DLT-approved OTP template. |
| `OTP_DELIVERY` | optional | Leave as `auto`. `console` prints codes to the server log (development). `fake` makes every code `000000` and sends nothing: automated tests only, never in production. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | optional | Turns on "Continue with Google". Without them the button is hidden. |

## Step 1: Create the Atlas cluster

1. In Atlas (cloud.mongodb.com), create a project and a cluster in
   **AWS Mumbai (`ap-south-1`)**.
2. **Database Access:** add a database user with a long random password and
   the built-in role *readWrite* on database `fito` (or your `MONGODB_DB`).
3. **Network Access:** Vercel functions don't have fixed IP addresses on
   most plans, so the usual choice is to allow `0.0.0.0/0` and rely on the
   database password (Atlas requires TLS). If your plan offers static
   egress IPs or private networking, allow only those instead.
4. **Connect → Drivers** gives the `mongodb+srv://` connection string.
   Put the user name and password in it; that's `MONGODB_URI`.
5. **Backups:** on a dedicated tier, turn on *Continuous Cloud Backup* so
   you can restore to a point in time.

## Step 2: Create indexes and load the exercise library

From your computer or CI, with the connection string:

```bash
npm ci
```

```bash
MONGODB_URI="mongodb+srv://..." npm run db:migrate
```

```bash
MONGODB_URI="mongodb+srv://..." npm run db:seed-exercises
```

Both are safe to re-run. `db:migrate` checks that the server is a replica
set and creates every collection's indexes and unique constraints,
including the TTL indexes that expire sessions, reset links and rate-limit
counters.

**You can skip both:** the app does the same on its first database
connection after a deploy. It keeps a version for the indexes and one for
the exercise library in a `_fito_meta` collection, applies whichever
changed, and logs `db_schema_applied` / `exercise_library_loaded`. Later
cold starts cost one lookup. Running `db:migrate` yourself before a deploy
is still useful when you want index changes in place before new code
serves traffic, or to see errors directly. The database user needs the
*readWrite* role (it creates collections and indexes).

## Step 3: Make yourself a platform admin

Businesses listed by partners stay hidden until a FITO platform admin
verifies them. After you've created your own account (step 5), run:

```bash
MONGODB_URI="mongodb+srv://..." npm run platform:admin -- grant you@example.com
```

`revoke` removes the role. Phone numbers work too. Platform admins see a
**Platform console** in the account menu.

## Step 4: Deploy the app

### Option A: Vercel

1. Import the GitHub repository in Vercel. The framework preset is
   Next.js; build command `npm run build`; Node.js 22.
2. `vercel.json` pins functions to **Mumbai (`bom1`)**, next to the
   Atlas cluster. Keep them in the same region.
3. Add the environment variables above (Production scope).
4. Deploy. The AI draft endpoint asks for up to 180 seconds and the
   assistant streams for up to 120 seconds (`maxDuration` in
   `src/app/api/v1/workouts/generate/route.ts` and
   `src/app/api/v1/assistant/chat/route.ts`). Confirm your plan allows
   that; if not, lower them.

The MongoDB client is created once per server instance and reused across
requests (`src/server/db/mongo.ts`), so warm functions don't open new
connections. `MONGODB_POOL_MAX` caps connections per instance.

### Option C: Netlify (what fito-gym.netlify.app runs on)

`netlify.toml` has the build settings (Netlify's Next.js runtime is
picked up automatically).

1. In Netlify: **Add new site → Import an existing project → GitHub →
   fito**, branch `main`. Or deploy from your computer with the Netlify CLI:
   `netlify link`, then `netlify deploy --build --prod` (builds and uploads
   in one step). If you build separately (`netlify build`), upload with
   `netlify deploy --no-build --prod --dir .netlify/static`: the Next.js
   runtime puts the files to serve in `.netlify/static`. Uploading `.next`
   instead leaves every `/_next/static/...` file missing (404, and the
   browser refuses the CSS/JS as `text/plain`).
2. **Site configuration → Environment variables:** add `MONGODB_URI`
   (secret) and the others above. `APP_URL` must be the site's own address
   (for example `https://fito-gym.netlify.app`).
3. Redeploy after changing variables (**Deploys → Trigger deploy**):
   functions only see variables from their deploy.
4. Atlas *Network Access*: Netlify functions have no fixed IP addresses, so
   allow `0.0.0.0/0` and rely on the strong database password.

Know the limits (check Netlify's current docs): functions run in one region
(US East unless your plan lets you change it), so pages are a little slower
from India with a Mumbai database; and a function stops after a short time
limit (10 seconds by default, longer only on some plans). Long AI workout
drafts and long assistant answers can hit that limit and fail; trainers can
still start from a template. If you rely on AI drafts, Vercel in Mumbai (option A) or your own server
avoids both limits.

### Option B: Your own Linux server

1. Install Node.js 22.
2. Run these commands:

```bash
git clone https://github.com/<you>/fito.git && cd fito
```

```bash
npm ci && npm run build
```

3. Put the variables in a root-readable env file and run `npm start` (port
   3000) under systemd or pm2. Allow the server's IP in Atlas *Network
   Access*.
4. Put Caddy or nginx in front for HTTPS. Caddy gets certificates
   automatically once DNS points at the server.

## Online payments (Razorpay Route)

Members can pay dues and renew in the app, once or by autopay. The money model:

* **The member pays the gym's price plus FITO's fee** (`PLATFORM_FEE_PERCENT`,
  7% by default): a ₹500 plan costs the member ₹535. The gym's books show
  ₹500.
* **FITO's Razorpay account collects** each payment (UPI, card, net
  banking). Every order carries a **Route transfer** of the gym's full
  price to the **gym's linked account**, marked *on hold until* the gym's
  settlement day (the 5th of the next month by default). Razorpay releases
  it to the gym's bank on that day. FITO itself never holds gym money,
  which an aggregator licence would require.
* FITO keeps the fee. Razorpay's own fee (about 2%) is charged to FITO's
  account from it. Check your Razorpay pricing, and GST on fees, with your
  accountant.
* **Free first month:** for `TRIAL_DAYS` (30) days from a gym's
  registration, one-time payments carry **no FITO fee** (₹500 → member pays
  ₹500, gym gets ₹500). Razorpay's fee on those is charged to FITO's
  account balance, so keep a balance there. Autopay charges always carry
  the standard fee (the plan price at Razorpay is fixed).
* **Autopay** uses Razorpay Subscriptions: the member approves a UPI
  Autopay or card mandate once for a plan. The first charge is the day
  after their current membership ends (or at once if none is running).
  Each charge (`subscription.charged` webhook) adds a renewal membership,
  records the payment and creates a Route transfer of the gym's price, on
  hold until the settlement day. Members turn it off in **Pay online**; a
  failed charge notifies them.
* **Members who already paid by hand:** when an owner moves existing members
  onto FITO, the member page shows **Already paid by hand?** until anything
  is recorded for that member. The owner enters the plan and the date they
  paid; the membership runs from that date, so they are not asked to pay
  again. It works once per member.
* A payment is recorded only after FITO checks the checkout signature
  **and** asks Razorpay that the payment is captured for that order and
  amount. The webhook completes payments whose browser was closed. A
  payment is never recorded twice.

Set up once:

1. Razorpay account for FITO (business KYC done), then ask Razorpay to
   **enable Route**.
2. **Settings → API Keys:** generate keys (test mode first). Put them in
   `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET`.
3. **Settings → Webhooks → Add:** URL `https://<APP_URL>/api/v1/payments/webhook`,
   a secret (put it in `RAZORPAY_WEBHOOK_SECRET`), events `order.paid`,
   `payment.captured`, `payment.failed` and the `subscription.*` events
   (`authenticated`, `activated`, `charged`, `pending`, `halted`,
   `cancelled`, `completed`). Ask Razorpay to enable **Subscriptions** too
   (for autopay).
4. Redeploy.

For each gym:

1. The owner opens **Payments → Online payments → Request online payments**.
2. In the Razorpay dashboard, **Route → Linked accounts → Create**: the gym's
   legal name, PAN, bank account and KYC documents. Wait until it's
   *Activated*.
3. In FITO's **Platform console → Gym payouts**, paste the linked account
   id (`acc_…`) for that gym and press **Activate**. FITO checks the account
   with Razorpay first.
4. Members now see **Pay online** on their home screen. Owners see each
   month's settlement on **Payments → Online payments**.

Refunds of online payments go through FITO: refund the payment in the
Razorpay dashboard with *reverse transfer* so the amount comes back out of
the gym's held share. The gym's in-app refund button refuses online
payments for this reason.

Test it in Razorpay **test mode** end to end (one dues payment, one
renewal, one failed card) before switching to live keys.

## Direct payments to each gym

Owners choose on **Payments → Online payments** how members pay them. Either
way the money goes straight to the gym, FITO never holds it, and FITO takes
no fee on it.

**UPI ID (works today, no setup).** The owner enters the gym's UPI ID. FITO
shows the bank behind the handle and, when FITO's own Razorpay keys are set,
the account holder's name. Members tap Pay, their UPI app opens with the
amount filled in (or they scan the QR), and they send back the 12-digit UPI
reference. Staff tap **Received** after checking their bank app, which
records the payment and receipt (or creates the renewal).

**Connect your Razorpay (needs Razorpay partner approval once).**

1. In the Razorpay Dashboard, apply to become a Technology Partner
   (Partners → Get started), then create an OAuth application.
2. Redirect URL: `https://<your site>/api/v1/payments/direct/razorpay/callback`.
3. Webhook on the application: `https://<your site>/api/v1/payments/webhook/direct`,
   events `payment.captured`, `order.paid`, `payment.failed`,
   `account.app.authorization_revoked`, with a secret.
4. In Netlify set `RAZORPAY_OAUTH_CLIENT_ID`, `RAZORPAY_OAUTH_CLIENT_SECRET`,
   `RAZORPAY_OAUTH_WEBHOOK_SECRET` (and `RAZORPAY_OAUTH_MODE=test` until
   Razorpay approves the app), then redeploy.

Owners then tap **Connect Razorpay**, sign in on Razorpay's page and allow
FITO. Tokens are stored encrypted with a key derived from the client
secret, so changing that secret means gyms reconnect once.

## Turning on AI (Gemini)

1. Create an API key in Google AI Studio (https://aistudio.google.com/apikey)
   for a Google Cloud project with billing set up if you need more than the
   free quota. Paying for API usage is your decision; FITO shows an
   estimated monthly cost in Settings → AI.
2. Add it to the **server's** environment as `GEMINI_API_KEY` (Vercel:
   Project → Settings → Environment Variables, Production) and redeploy.
   Never put it in code, in `NEXT_PUBLIC_*` variables or in the database.
3. The server must be able to reach `generativelanguage.googleapis.com`
   over HTTPS.
4. Sign in as the owner and open **Settings → AI**. It should say
   *Connected*. Press **Test connection**, which sends one tiny request.
5. In the same card, choose whether members and staff can use the assistant
   and set the monthly limits.
6. Check one of each on staging: an AI workout draft (it must stay a draft
   until a trainer approves it), one assistant question, and one food photo
   estimate.

What's sent to Gemini: the member's fitness profile, limitations and the
gym's equipment for workout drafts; the question and the results of the
backend tools for the assistant; the shrunk photo and/or the description
for food estimates. FITO doesn't store food photos, and the usage log keeps
only counts, tokens and cost, never prompts or photos.

## Sign-up codes and Google sign-in

New accounts confirm their mobile number by SMS and, when they give one,
their email by a 6-digit code. Forgot password sends a code to the email
or mobile number the person types. People already signed in can verify
their contacts under **Account → Verification**.

Codes expire after 10 minutes, allow 5 wrong tries, can be re-sent after
45 seconds, are limited to 6 per email/phone per hour, and are stored only
as hashes. Without a provider, development servers print codes to the
terminal. In production, while SMS isn't set up, sign-up skips the phone
code (the email code is still required when an email is given) and turns
it on by itself once `MSG91_AUTH_KEY` and `MSG91_TEMPLATE_ID` are set.
Forgot password and Account → Verification by phone say SMS isn't set up
until then; email works as soon as Resend is.

**Email (Resend).** Create an account at resend.com, add and verify your
domain (it gives you DNS records to add), create an API key, then set
`RESEND_API_KEY` and `EMAIL_FROM`.

**SMS (MSG91).** Indian SMS needs DLT registration. In MSG91, complete DLT,
create an OTP template with the `##OTP##` variable (for example "Your FITO
code is ##OTP##. It expires in 10 minutes."), get it approved, then set
`MSG91_AUTH_KEY` and `MSG91_TEMPLATE_ID`. Turn off the IP whitelist on the key:
Netlify and Vercel have no fixed IP.

**Google.** In Google Cloud Console → APIs & Services: configure the OAuth
consent screen (External, app name FITO, scopes `openid`, `email`,
`profile`), then Credentials → Create credentials → OAuth client ID →
Web application. Add the authorised redirect URI
`https://YOUR-APP-URL/api/v1/auth/google/callback` (and
`http://localhost:3000/api/v1/auth/google/callback` for development). Set
`GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.

A Google account signs in to the FITO account with the same email when
that email is verified. A FITO account whose email was never verified isn't
linked automatically (someone could have registered another person's
email); its owner signs in with their password once and verifies the email
under Account. New people continue to sign-up with the email filled in and
only verify their mobile number.

## Step 5: First sign-in

1. Open `https://<your-subdomain>/register`, enter the
   `SIGNUP_ACCESS_CODE`, and create the first gym and owner account.
2. Complete **Settings → Gym profile**: receipt prefix, GSTIN if you
   have one, capacity, batches and equipment. The equipment list drives
   which exercises plans can use.
3. Add plans, invite staff, add or import members, and print the entrance
   and exit QR posters.

## Step 6: Connect your existing domain (you make this change)

Use a **subdomain** such as `app.` so the main website and email records are
untouched.

1. In Vercel: Project → Settings → Domains → add `app.yourgym-domain.in`.
   Vercel shows the exact record to create, usually
   `CNAME app → <value Vercel shows>`. (For option B: an `A` record to
   your server's IP.)
2. At your DNS provider, add **only that record**. Don't change `MX`,
   `TXT`/SPF/DKIM or the apex `A` record.
3. Wait for HTTPS to show as valid in Vercel (minutes to a few hours).
4. Set `APP_URL` to the `https://` subdomain and redeploy. Invite links
   generated before this point use the old URL; resend them.

## A separate demo site (for showing gym owners)

For sales demos, deploy a second copy of FITO with its **own database**
(another Atlas database name or cluster), for example
`demo.yourgym-domain.in`. That's one more DNS record, which you add. Then
fill it with sample data:

```bash
MONGODB_URI="mongodb+srv://..." MONGODB_DB="fito_demo" APP_URL="https://demo.yourgym-domain.in" npm run db:seed-demo -- --confirm --password "a-long-password"
```

Set `SHOW_DEMO_LOGINS=true` (and `DEMO_PASSWORD` to the same password) on
the demo deployment so visitors see one-tap owner, trainer, front desk and
member logins on the sign-in page. Re-run the seed before a demo to move the
dates forward. Keep demo data and demo logins off the live site that real
gyms use.

## Staging check before launch

This build was tested against MongoDB 8 running locally as a replica set and
against a scripted AI model. Before real gyms use it, run once on a staging
deployment with your Atlas cluster and Gemini key:

* `npm run db:migrate` reports *Indexes ready* (or the function log shows
  `db_schema_applied` after the first request).
* Sign up a gym, sell a membership (this runs a multi-document
  transaction), open the receipt PDF, check a member in.
* Request a gym transfer between two test gyms and complete it.
* Settings → AI → **Test connection**, then one AI draft, one assistant
  question and one food photo.

## Smoke test after each deploy

* `/login` loads over HTTPS. Response headers include
  `Strict-Transport-Security` and `X-Frame-Options: DENY`.
* Sign in as owner. The dashboard loads and the **Exercise library**
  shows 820+ exercises.
* Sell a test membership and open its receipt PDF.
* On a phone: open **Attendance → Open check-in scanner**, allow the camera,
  and scan a member's QR from another screen.
* Invite a test member, open the link on a phone, and confirm `/me` shows
  the QR, membership and plan.
* Create an AI draft (or a template draft if no key) and approve it. The
  member sees it on **Workout**.
* With a key set: Settings → AI shows *Connected*, **Test connection**
  succeeds, and asking the **Assistant** "How many people checked in
  today?" returns today's count.

## Backups and updates

* **Backups:** turn on Atlas continuous backups on a dedicated tier. In
  addition, take a weekly logical backup kept off-site with the MongoDB
  Database Tools:

```bash
mongodump --uri="$MONGODB_URI" --db=fito --gzip --archive=fito-$(date +%F).gz
```

  Restore with `mongorestore --uri=... --gzip --archive=<file>`.
* **Updates:** merge to the deployed branch and deploy; new indexes apply
  on the first connection (or run `npm run db:migrate` first). Index changes only add;
  Vercel can roll back the code instantly.
* **Secrets:** rotate the Atlas database password and the Gemini key if
  they are ever exposed; each needs only an env update and a redeploy.
  Sessions are stored hashed in the database; to sign everyone out, delete
  the documents in the `sessions` collection.

## Production notes

* **Exercise images** load from GitHub's raw file host by default. That is
  fine for a pilot. For production, copy the images to your own storage and
  set `EXERCISE_MEDIA_BASE_URL`.
* **Rate limits** (login, registration, invites, resets, AI) live in the
  database, so they work across serverless instances.
* **Time zone:** each gym has its own (default `Asia/Kolkata`). Membership
  dates and "today" follow the gym, not the server.
