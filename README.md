# FITO

A complete fitness ecosystem for gyms, trainers, members, workout partners
and verified business partners: memberships, payments, QR attendance, live
gym crowd and equipment, gym transfers, trainer-approved AI workout plans,
nutrition and an AI assistant.

Built as one Next.js 16 (TypeScript) app with a REST API (`/api/v1`) on
**MongoDB** (Atlas in production). Every gym's data goes through a
tenant-scoped data layer. AI features use **Google Gemini** and stay
optional: without a key the app works and hides them.

## Documents

| Document | What's in it |
|---|---|
| [Implementation Status](docs/STATUS.md) | What's built and verified, what isn't, limitations and decisions needed |
| [Complete Product Specification](docs/FITO_MASTER_PRODUCT_SPEC.md) | The full agreed product scope (target, not a status report) |
| [Design System and UX](docs/DESIGN_SYSTEM.md) | "Adaptive Premium": tokens, themes, components, states, accessibility |
| [Architecture](docs/ARCHITECTURE.md) | Structure, tenancy, security, AI architecture |
| [Deployment](docs/DEPLOYMENT.md) | MongoDB Atlas, Vercel, environment variables, Gemini, backups |
| [Testing](docs/TESTING.md) | How to run the tests and what they cover |
| [Delivery Roadmap](docs/ROADMAP.md) | Phases and release exit criteria |
| [Initial Audit](docs/AUDIT.md) | The original repository audit |

## Who uses what

* **Owners and managers** (light admin theme): dashboard, members,
  memberships, payments and receipts, staff and roles, reports,
  announcements, equipment, gym transfers, attendance corrections, settings
  (including AI limits).
* **Front desk:** members, selling and renewing, payments, QR check-in,
  **adding members by scanning the QR in their FITO app**, and the
  printable entrance and exit QR posters.
* **Online payments:** members pay dues or renew in the app through
  Razorpay Route, once or by **autopay** (UPI Autopay / card mandate). They
  pay the gym's price plus a 7% FITO fee (no fee in a gym's first 30 days);
  the gym's full price is paid into its bank on the 5th of the next month (see [Deployment](docs/DEPLOYMENT.md#online-payments-razorpay-route)).
* **Trainers** (dark theme): their assigned members, fitness profiles and
  health screening, AI or template workout plans they review and approve,
  nutrition guidance, the exercise library, equipment status and faults.
* **Members** (dark, mobile-first app at `/me`): today's workout, membership
  and dues, check-in QR, workout logging, progress, **food log with photo
  estimates**, how busy the gym is, **queueing for equipment** and reporting
  faults, **workout partners**, **Discover** (verified nutritionists,
  physios, coaches and more), receipts and the **Ask FITO** assistant.
  Members join through an invite link or sign up (`/signup`) and find their
  gym. A member belongs to **one gym at a time**; moving to another gym is a
  **transfer** that the current gym releases, the new gym accepts and the
  member confirms, choosing what data goes with them.
* **Families and shared devices:** up to five accounts stay signed in on one
  device, with an optional PIN per account; switch from the account menu.
* **Business partners:** list a business from the account menu, add
  services and verification details, answer enquiries and reviews in the
  business workspace once FITO has verified them.
* **FITO platform admins:** verify, reject or suspend businesses and
  moderate reviews in the platform console (`/platform`).

See [STATUS.md](docs/STATUS.md) for the full list and what's verified.

## Live site

https://fito-gym.netlify.app (Netlify). It needs its MongoDB Atlas
connection string before pages load; see
[Deployment → Option C](docs/DEPLOYMENT.md#option-c-netlify-what-fito-gymnetlifyapp-runs-on).

## Requirements

* Node.js 22 LTS (20.9 or newer works)
* MongoDB 7 or newer **as a replica set** (FITO uses transactions): a free
  MongoDB Atlas cluster, or MongoDB in Docker on your computer
* Git

## Run on your laptop (Windows, macOS or Linux)

1. Install **Node.js 22 LTS** (nodejs.org) and **Git**.
2. Get a MongoDB, either:
   * **Docker** (Docker Desktop on Windows/macOS). Run these two commands
     once:

     ```bash
     docker run -d --name fito-mongo --restart unless-stopped -p 27017:27017 mongo:8 --replSet rs0 --bind_ip_all
     ```

     ```bash
     docker exec fito-mongo mongosh --quiet --eval "rs.initiate({_id:'rs0',members:[{_id:0,host:'127.0.0.1:27017'}]})"
     ```

   * or **MongoDB Atlas** (cloud.mongodb.com, the free tier is fine for
     trying it): create a cluster and a database user, allow your IP under
     *Network Access*, copy the connection string from *Connect → Drivers*,
     and put it in a file called `.env.local` in the project folder:

     ```
     MONGODB_URI=mongodb+srv://USER:PASSWORD@CLUSTER.mongodb.net/?retryWrites=true&w=majority
     ```

3. Get the code, install and start with the demo gym:

```bash
git clone https://github.com/musammilvilayil/fito.git
```

```bash
cd fito
```

```bash
npm install
```

```bash
npm run demo
```

`npm run demo` creates the indexes, loads the exercise library, writes
`.env.local` if there isn't one (pointing at the local Docker MongoDB),
creates the demo gym, builds the app and starts it. The first run takes a
few minutes.

4. Open http://localhost:3000 and sign in as `demo.owner@example.com` with
   password `demo1234` (other logins are under "Demo gym" below).

Next time, refresh the demo dates and start. If you've pulled new code, run
`npm run build` first.

```bash
npm run db:seed-demo
```

```bash
npm start
```

**AI features:** add `GEMINI_API_KEY=...` (from
https://aistudio.google.com/apikey) to `.env.local` and restart. Workout
drafts, the assistant and food-photo estimates then appear. See
[Deployment — Gemini](docs/DEPLOYMENT.md#turning-on-ai-gemini).

**Showing it on a phone:** connect the phone to the same Wi-Fi and open the
"Network" address that `npm start` prints (for example
`http://192.168.1.5:3000`), after setting `APP_URL` in `.env.local` to that
address. Phone browsers only allow the camera on https sites, so on a phone
use name search for check-in. The laptop's own camera works at `localhost`.

**In GitHub Codespaces:** Docker is available, and the setup fills in the
Codespace's https address for you. Run the two Docker commands above, then
`npm install` and `npm run demo`. When it says *Ready*, open port 3000 from
the **Ports** tab.

**For development**, use `npm run dev` instead of build and start. To set up
the database without the demo gym, run `npm run db:setup-local` (safe to
re-run).

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build and server |
| `npm run typecheck` | Generates route types and runs TypeScript |
| `npm run lint` | ESLint |
| `npm test` | Unit + integration tests against MongoDB (database `fito_test`) |
| `npm run test:e2e` | Playwright tests (desktop + mobile) against a production build. It starts the server with `AI_PROVIDER=fake`; if you start it yourself, do the same |
| `npm run db:migrate` | Creates or updates the MongoDB indexes (the app also does this itself on its first connection after a deploy; safe to re-run) |
| `npm run db:seed-exercises` | Loads or updates the global exercise library |
| `npm run platform:admin -- grant <email or phone>` | Makes someone a FITO platform admin (`revoke` removes it) |
| `npm run db:seed-demo` | Creates or refreshes the **demo gym** (see below) |
| `npm run db:setup-local` | Indexes and exercises in `fito` and `fito_test`, writes `.env.local` |
| `npm run demo` | Local setup, demo gym, build and start, in one command |

## Demo gym

```bash
npm run db:seed-demo
```

This creates **FITO Demo Gym**, marked with a "Demo data" badge in the app. It has:
* an owner, one trainer and a front-desk login;
* 100 fictional members;
* about two months of history: memberships, renewals, payments with receipts,
  dues, freezes, expiring and lapsed members, check-ins with morning and
  evening peaks, trainer-approved workout plans, workout logs and weigh-ins;
* morning and evening batches, most visits checked out at the exit, and an
  equipment list of 45 items.

Dates are relative to the day you run it, so run it again before a demo. That
replaces the old demo gym; gyms without the demo flag are never touched.

**Demo logins on screen:** with `SHOW_DEMO_LOGINS=true` (set for you by
`npm run db:setup-local`), the sign-in page lists the demo logins below with
one-tap sign-in, and the landing page links to them. Turn it on only for a
demo site, never for one real gyms use. If you gave the seed another
password, set `DEMO_PASSWORD` to match.

Sign in with password `demo1234`:

| Role | Login |
|---|---|
| Owner | `demo.owner@example.com` |
| Trainer | `demo.trainer@example.com` |
| Front desk | `demo.desk@example.com` |
| Member | `demo.member@example.com` (member app) |

Options: `npm run db:seed-demo -- --name "Your Gym Name" --owner "Owner Name" --password "a-long-password"`.
Use a separate demo deployment rather than your live one. On an `https`
`APP_URL` the command refuses unless you add `--confirm`. Names and numbers
are invented, but a `+91 90000 xxxxx` number could still belong to someone,
so don't send WhatsApp messages from the demo gym.

## Environment variables

All variables are listed with comments in [`.env.example`](.env.example) and
explained in [Deployment](docs/DEPLOYMENT.md#environment-variables). Only
`MONGODB_URI` and `APP_URL` are required. Never commit real values;
`.env.local` is ignored by git.
