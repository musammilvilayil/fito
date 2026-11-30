# FITO

Gym management and fitness platform for gym owners, trainers and members:
memberships, payments, QR attendance, trainer management and AI workout
suggestions that a trainer must approve.

Built as one Next.js (TypeScript) app with a REST API (`/api/v1`) on
PostgreSQL. Each gym's data is isolated by Postgres row-level security.

## Product planning and specifications

The agreed product direction is **FITO — Complete Fitness Ecosystem**:
gyms, trainers, members, personal workout partners and verified business
partners. The master specification defines the full target scope; it does
not imply every listed feature is already implemented. See STATUS.md for
verified implementation state.

| Document | What's in it |
|---|---|
| [Complete Product Specification](docs/FITO_MASTER_PRODUCT_SPEC.md) | All agreed product modules, roles, workflows, AI, privacy, architecture and acceptance criteria |
| [Design System and UX](docs/DESIGN_SYSTEM.md) | Premium visual direction, proposed tokens, navigation, component principles, screen states and accessibility |
| [Delivery Roadmap](docs/ROADMAP.md) | Phased implementation sequence and release exit criteria |
| [Implementation Status](docs/STATUS.md) | What's built, integrations not connected, limitations and decisions needed |
| [Deployment](docs/DEPLOYMENT.md) | Database, hosting, environment variables, domain and backups |
| [Testing](docs/TESTING.md) | Testing report, coverage and known gaps |
| [Architecture](docs/ARCHITECTURE.md) | Application structure, tenancy, security and AI architecture |
| [Initial Audit](docs/AUDIT.md) | Initial repository audit and technical decisions |

## Who uses what

* **Owners and managers:** dashboard, members, memberships, payments and
  receipts, staff and roles, reports, settings.
* **Front desk:** members, selling and renewing, payments, QR check-in.
* **Trainers:** their assigned members, fitness profiles and health
  screening, AI or template workout plans they review and approve, the
  exercise library.
* **Members:** a mobile-first portal at `/me` with their membership, check-in
  QR, approved workout plan with logging, progress tracking and receipts.
* **AI assistant:** "Ask FITO" for members and an admin assistant for staff.
  It answers from the data the person's role can see, and changes nothing
  without their confirmation. It needs `ANTHROPIC_API_KEY` on the server; see
  [Deployment — AI setup](docs/DEPLOYMENT.md#turning-on-ai-workout-drafts-and-the-assistant).

## Requirements

* Node.js 20.9+ (22 recommended)
* PostgreSQL 15+ (local install, Docker, or a hosted database)

## Run locally

```bash
npm install
```

```bash
npm run db:setup-local
```

This creates the `fito` and `fito_test` databases, applies migrations, loads
the exercise library (820 public-domain exercises) and gives the `fito_app`
role a local password. It expects a local superuser
`postgres` on `localhost:5432`; set `PGHOST`, `PGPORT` or `PGUSER` if yours
differs.

```bash
cp .env.example .env.local
```

Set `DATABASE_URL=postgres://fito_app:fito_app_local@localhost:5432/fito` in
`.env.local`, then:

```bash
npm run dev
```

Open http://localhost:3000 and choose **Set up your gym**.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build and server |
| `npm run typecheck` | Generates route types and runs TypeScript |
| `npm run lint` | ESLint |
| `npm test` | Unit + integration tests (needs the `fito_test` database) |
| `npm run test:e2e` | Playwright tests (desktop + mobile) against a production build. If you start the server yourself, use `ASSISTANT_PROVIDER=fake npm run start` |
| `npm run db:migrate` | Applies migrations using `DATABASE_ADMIN_URL` |
| `npm run db:generate` | Generates a migration after editing `src/server/db/schema.ts` |
| `npm run db:seed-exercises` | Loads or updates the global exercise library using `DATABASE_ADMIN_URL` |

## Environment variables

All variables are listed with comments in [`.env.example`](.env.example) and
explained in [Deployment](docs/DEPLOYMENT.md#environment-variables).
The app works without `ANTHROPIC_API_KEY`: workout drafts then come from
FITO's rule-based templates and are labelled as such.
