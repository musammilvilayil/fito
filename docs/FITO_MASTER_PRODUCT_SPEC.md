# FITO — Complete Fitness Ecosystem
**Product requirements and functional specification**  
Version 1.0 · Product scope baseline

## 1. Product vision
FITO is a connected fitness ecosystem for **gyms, owners, staff, trainers, members, personal workout partners and verified fitness businesses**. It is more than gym administration software or a workout tracker: it connects the people and services around a gym with clear consent, privacy boundaries and role-based access.

**Chosen direction:** Complete Fitness Ecosystem — Gyms, Trainers, Members, Partners.

Principles: one reliable source of truth; mobile-first member/trainer journeys; responsive owner/admin web; server-enforced permissions; member control over data; AI assists while qualified humans approve consequential plans; occupancy is an estimate unless independently verified; extend the current codebase rather than rewriting working modules.

## 2. User types and roles

### Platform roles
- Platform Super Admin: platform configuration, gym onboarding oversight and access governance.
- Platform Support: permissioned issue investigation and account assistance; all access audited.
- Platform Finance / Operations: platform subscriptions, billing and partner settlement oversight where enabled.

### Gym roles
- Gym Owner: full control over gym, staff, members, plans, billing and settings.
- Gym Admin / Manager: day-to-day operations within granted permissions.
- Branch Manager: assigned branch operations when multi-branch support is implemented.
- Reception / Front Desk: enquiries, registration, membership sales, renewals, payment recording and check-in.
- Trainer: assigned members, assessments, workout/diet guidance, progress and schedule.
- Accountant: financial records, receipts, dues, refunds and reports.
- Other Staff: owner-configured limited permissions.

### Member and relationship roles
- Member: personal profile, membership, workouts, progress, payments, attendance and preferences.
- Family/shared-device profile: multiple independently authenticated people may use one device; each person's data remains isolated.
- Workout Partner: another member connected for consent-based motivation and selected activity sharing.
- Temporary Workout Partner: session-limited relationship that expires without replacing a permanent partner.

### External business partners
Verified nutritionists, physiotherapists, equipment suppliers, fitness service providers and specialist coaches. These are distinct from personal workout partners.

## 3. Identity, accounts and device sharing
- A device may hold multiple signed-in accounts with a secure account switcher.
- One account may manage multiple family/member profiles only through explicit permissioned linking.
- Switching accounts must not expose previous-account caches, notifications, files or chat history.
- Protect sensitive actions with re-authentication, device PIN or biometrics where supported.
- Support sign-out of one account, all sessions, recovery and device-loss revocation.
- Staff-assisted member profile management must be permissioned and audited; staff must not impersonate members.
- This is not multi-gym membership switching.

## 4. Gym onboarding and operations

### Onboarding
- Gym registration, verification, owner account, profile, address, contact details, opening hours, holidays, timezone, policies and equipment.
- Membership plans, fees, durations, joining fees, discounts and renewal rules.
- Staff invitations, roles, permission matrix and deactivation.
- Design for future multi-branch support while accurately documenting current single-location constraints.

### Member lifecycle
- Enquiry/lead → trial → active → renewal/freeze → expired/cancelled/transferred.
- Registration, unique member ID, contact details, emergency contact and optional photo.
- Membership history, freeze/resume, renewal, cancellation, refund and grace-period rules.
- Expiry reminders, inactivity and retention alerts.
- Search, bulk import with validation/dry run, export and duplicate detection.

### Payments and finance
- Cash, UPI, card, bank transfer and supported online gateway payments.
- Part payments, dues, discounts, admission fees, refunds, voids and receipts.
- Gym financial ledger and revenue/expense reporting.
- Indian financial-year receipt numbering where applicable.
- GST treatment must be confirmed with a qualified accountant before receipts are represented as GST invoices.
- Gateway payment status must be confirmed through verified webhooks; never infer successful collection.
- Gym merchant accounts and platform commission/split settlement are separate decisions. Do not assume split settlements are supported.
- Financial records stay with the gym that created them.

### Staff and business operations
- Staff attendance, shifts, leave, availability, trainer workload and handover.
- Leads/enquiry follow-up, trial conversion, announcements and holiday notices.
- Feedback, complaints, incident reports, emergency contacts.
- Equipment register, fault reports, maintenance schedules and history.
- Multi-branch access and analytics when branch support is delivered.

## 5. Gym Transfer — not multi-gym membership switching
FITO must support a controlled **Gym Transfer** workflow, not simultaneous switching between active gym memberships.

States: requested → current-gym review → destination-gym review → member consent → completed. Alternative terminal states: rejected, cancelled, expired.

Workflow:
1. Member requests transfer from Gym A to Gym B.
2. Gym A reviews and approves/rejects.
3. Gym B reviews and accepts/rejects.
4. Member explicitly consents to the exact data categories shared.
5. FITO validates eligibility and destination terms.
6. On completion, old-gym access is revoked and Gym B creates/activates a membership using its own fee, plan and validity.
7. Every action, decision, timestamp and consent version is audited.

Rules:
- Old financial ledger, receipts, refunds and outstanding dues stay with Gym A.
- Outstanding dues do not automatically move to Gym B.
- Gym B independently decides fee, plan, start date and validity.
- Workout history/progress transfer only with explicit member consent.
- Health screening and sensitive fitness data require separate, clear consent and minimum-necessary sharing.
- No cross-tenant access after transfer.
- Member sees status and can cancel; handle rejection, expiry, duplicates and concurrent requests safely.

## 6. Trainer workspace
- Trainer profile, qualifications, specialties, availability and assigned members.
- Fitness assessments, screening and medical-clearance flags.
- Workout builder/templates: exercises, sets, reps, duration, rest, notes and progression.
- Diet/nutrition guidance, check-in notes, progress and workout history.
- Schedule, appointments, leave, notifications, workload and member handover.
- AI-assisted workout drafts and summaries; trainer approval is mandatory before assignment.
- Safety checks against member limitations, experience, gym equipment and session duration.

## 7. Member fitness experience
- Home: today's workout, membership status, days remaining, dues, gym hours, announcements and trainer information.
- Workout: exercise instructions/media, sets/reps/weights/duration/effort, completion logging, history and personal records.
- Progress: weight, measurements, body-fat estimates, strength, trends and goals; clearly distinguish measured values from estimates.
- Nutrition: trainer-created guidance, meal plans, preferences and food-photo calorie/macronutrient estimates labelled approximate.
- Gym experience: member QR, check-in, crowd estimate, equipment status, queue/wait estimate, announcements and feedback.
- Offline access to latest approved workout and queued sync where safe; show pending/failed sync.
- Class/session booking only when a scheduling module exists.

## 8. Personal Workout Partner ecosystem
This is a member-to-member social feature, not a commercial provider account.

### Permanent partner
- Invite, accept, decline, remove or block.
- Granular opt-in sharing: selected workouts, milestones, selected progress metrics, challenges or activity status.
- Each member's workout logs, body data and personal records remain independent; never merge records.
- Revoke access promptly; show exactly what is shared.

### Temporary partner
- Invite another member for one workout/session or defined time window.
- Automatic expiry; does not replace or modify permanent partner.
- Share only the activity and data scope consented to for that session.
- Clear end-session and expiry controls.

Partner features: challenges, milestones, encouragement/reactions and limited activity feed. Add report/block controls. Never expose private member or health information by default.

## 9. Smart Gym and crowd management

### Occupancy
- QR check-in/check-out with server validation.
- Current estimated occupancy, capacity and percentage.
- Peak-hour/day analytics and historical trends.
- Capacity alerts and thresholds configurable by gym.

### Accuracy and reconciliation
- QR-derived occupancy is an **estimate**, not a guaranteed real-world headcount.
- Members may forget checkout, leave without scanning or enter through another route.
- Use configurable session expiry, stale-session reconciliation and staff correction with reason/audit.
- Show last-updated time and estimated status.
- Future turnstile/access-control/sensor integrations are optional and require privacy review.

### Equipment and capacity
- Equipment state: available, in use, queued, out of service.
- Digital queue and estimated waiting time where enabled.
- Member fault reports, staff maintenance workflow and usage analytics.
- Optional equipment booking, time slots, capacity limits and waitlists only after policies and implementation exist.

## 10. Verified Business Partner ecosystem
Business Partners have a separate account type, verification and workspace, distinct from Workout Partners.

- Business profile, identity/business verification, categories and document review.
- Service catalogue, descriptions, location/service area, prices or enquiry-only options.
- Availability, enquiries, bookings, referrals and dashboard analytics.
- Reviews, complaints and moderation.
- Referral/commission reports where business model enables them.
- Categories: nutritionists/dietitians, physiotherapists, fitness coaches, equipment suppliers/maintenance and wellness services.
- Verification is not a guarantee of outcome or quality.
- Clearly disclose who collects payment and rules for enquiries, bookings, cancellations, refunds and commissions.
- Never share member health data without specific consent; avoid unverified medical claims/credentials.

## 11. FITO AI — integrated AI ecosystem
FITO AI is a context-aware assistant embedded in relevant screens, not just a standalone chat. Audit and extend the existing repository assistant integration (now on Google Gemini) rather than duplicating it.

### Experiences by role
- Member AI Coach: explain approved workouts, exercise technique, progress, general fitness and gym information.
- Workout Generator: draft plans from goals, level, schedule, equipment and trainer-approved restrictions.
- Trainer AI: draft plans, suggest safe alternatives and summarise assigned-member progress.
- Nutrition Assistant: estimate food calories/macros from images and provide general education with uncertainty labels.
- Gym Owner AI Analyst: answer about attendance, estimated occupancy, revenue, renewals, inactivity and operations using permitted data.
- Business Partner Assistant: summarise enquiries and answer from approved provider information; booking assistance only when implemented.
- Gym Assistant: hours, facilities, announcements, check-in guidance and crowd estimate.

### Capabilities
- Streaming text chat, conversation history and clear retention controls.
- Context-aware entry points from Workout, Progress, Diet, Payments, Attendance and Operations.
- Optional voice input and image upload.
- Food-photo estimates, exercise explanations and contextual recommendations.
- Smart notifications, feedback and report/flag controls.

### Safety and governance
- No medical/injury diagnosis, prescription or supplement dosing.
- Pain, injury or concerning symptoms → qualified professional.
- AI workouts remain drafts until trainer approval.
- Honour screening restrictions and trainer instructions.
- Nutrition/image analysis are estimates, not lab measurements.
- Role-scoped server tools; model has no direct database access.
- AI-proposed writes require explicit confirmation and audit.
- Protect conversations and member data across roles/tenants.
- Rate limits, monthly budgets, usage/cost logs and provider failure handling.
- Provider abstraction: Google Gemini is the selected provider, without hard-coding FITO to one vendor.
- Clearly identify AI-generated content and uncertainty.

## 12. Notifications and communication
- In-app notifications for renewals, payments, workouts, trainer updates, partner activity, announcements and transfer status.
- Per-user/category preferences and quiet hours.
- Email, SMS and WhatsApp Business only after provider setup, consent and compliance.
- Scheduled reminders need reliable background jobs, retries and idempotency.
- Avoid sensitive details in lock-screen notifications.

## 13. Analytics and reporting
- Owner: active/expired/expiring memberships, leads/trials/conversion, revenue/dues/refunds, payment methods, attendance/estimated occupancy, peak hours, inactivity/retention, trainer workload, equipment maintenance.
- Trainer: assigned-member progress/adherence, missed sessions, assessments and workload.
- Member: consistency, strength records, measurements, goal progress and attendance history.
- Platform: onboarding, health, subscriptions, usage and support metrics with strict separation from private fitness records.

## 14. Mobile applications
- Dedicated Expo/React Native Android and iOS apps are the target native experience.
- Existing Next.js app remains responsive owner/admin web and mobile web.
- Native app uses existing versioned REST API; no duplicated business logic.
- Share validation/contracts through existing shared schemas or a shared package.
- Secure token storage, refresh/revocation, deep links, push, QR camera and uploads.
- Offline workout viewing and queued logging with conflict-safe sync.
- Store readiness, crash reporting, privacy disclosures and accessibility.
- Do not call the native app complete until built, device-tested and released.

## 15. UI/UX direction
**Chosen direction: Premium fitness product.**
- Member/trainer: dark-first. Owner/admin: professional light-first. Shared tokens and component language.
- Proposed starting palette (validate contrast): lime #B8F34A; background #090B0A; surface #141715; elevated #1D211E; primary text #F5F7F4; secondary #A3AAA3; border #292F2A; semantic success/warning/error/info.
- Inter or equivalent legible typeface.
- 4-point spacing: 4, 8, 12, 16, 24, 32, 40+.
- Avoid excessive cards, gradients, glassmorphism and decorative clutter.
- Clear hierarchy, readable charts, fast interactions, restrained purposeful motion.
- Touch targets 44–48 logical points where practical; keyboard/screen-reader support, contrast and reduced-motion.
- Detailed tokens, components, navigation and states are in docs/DESIGN_SYSTEM.md.

## 16. Role-based navigation concept
- Member mobile: Home, Workout, Discover, Partners, Profile.
- Trainer: Overview, Members, Workouts, Schedule, Profile.
- Owner/admin: Overview, Members, Memberships, Payments, Attendance, Trainers & Staff, Operations, Equipment, Leads, Reports, Settings.
- Business Partner: Onboarding/Verification, Dashboard, Profile, Services, Enquiries, Bookings, Referrals/Commission, Reviews, Settings.
Navigation is permission-aware; no dead-end links.

## 17. Required screen/system states
Every important screen defines: default/populated, loading, empty, success, error, offline, permission denied, validation error, session expired, unauthorized, sync pending and sync failed. Also cover stale data, partial failure, duplicate submission, retry and destructive confirmation.

## 18. Security, privacy and reliability
- Preserve tenant isolation (the MongoDB tenant-scoped data layer).
- Enforce permissions server-side; UI hiding is not authorization.
- Validate API inputs and AI outputs; secure sessions/tokens, CSRF, rate limits and headers.
- Audit payments/refunds, transfers, data sharing, staff changes, AI writes and support access.
- Encrypt transport; protect secrets/backups; minimise personal and health data.
- Explicit consent for sharing; define retention/export/deletion policy with legal review.
- Prevent cross-gym/account leakage in caches, notifications and AI context.
- Verify payment webhooks and make jobs idempotent.
- Backups, restore drills, monitoring, incident response, accessibility and real-device testing before scale.

## 19. Technical architecture
- Preserve the existing Next.js + TypeScript modular monolith and REST API, on MongoDB (Atlas in production).
- Keep business logic in server modules; share schemas/contracts with clients.
- Existing /api/v1 remains the Expo integration boundary.
- The tenant-scoped data layer (`src/server/db/scope.ts`) is the tenant boundary; every gym-owned collection goes through it.
- Add transfer, partner, business partner, crowd/equipment, scheduling, notifications and analytics modules incrementally.
- AI remains behind a provider abstraction with scoped server tools.
- Do not introduce microservices until scale or clear domain boundaries justify them.
- Use migrations, automated tests and backwards-compatible API evolution.
- Do not remove working features/security controls during UI or architecture changes.

## 20. Delivery phases
0. Audit: verify default branch, implementation, tests, limitations, AI status, design tokens and feature matrix.
1. Core gym operations: onboarding, roles, members, memberships, payments, QR attendance, reports and notifications.
2. Trainer/member: assessments, workouts, progress, nutrition, schedules, member UX and core FITO AI.
3. Relationships: secure multi-account/device switching, family profiles, permanent/temporary partners, gym transfer and consent.
4. Smart Gym: occupancy reconciliation, peak-hour insights, equipment queue/maintenance and capacity controls.
5. Business Partners: onboarding, verification, catalogue, enquiries, bookings/referrals, reviews and commissions if approved.
6. Native apps/advanced: Expo Android/iOS, push, offline sync, advanced AI, analytics and optional wearables.
Reorder only after technical discovery; respect privacy/safety dependencies.

## 21. Testing and acceptance
- Unit/integration tests for business rules, permissions, billing, transfers, partner consent, occupancy reconciliation and AI safety.
- Tenant isolation tests for every gym-owned table/API.
- E2E tests for every role and key journey on desktop/mobile.
- Account-switch tests for cross-account isolation.
- Transfer tests for all states, consent, expiry, rejection and duplicates.
- Partner tests for permissions, revocation, expiry, block and report.
- Occupancy tests for stale check-ins, missed check-outs and staff corrections.
- AI tests for role scope, refusal, unsafe input, invalid output, tool misuse, confirmation and budgets.
- Payment tests for webhook signatures, idempotency, refunds and reconciliation.
- Real Android/iOS, camera, accessibility, network interruption and load tests.
- Update STATUS.md and TESTING.md only with verified results.

## 22. Product success measures
Gym onboarding time, active-member/renewal retention, attendance and workout engagement, trainer adoption/time saved, occupancy estimate quality, member satisfaction, support resolution, partner engagement, reliability, security incidents, crash-free sessions, AI usefulness/safety and cost per active user.

## 23. Explicit business decisions
Pricing/subscription model; gateway and merchant-of-record/commission model; messaging providers and compliance; transfer eligibility/data categories; partner verification and commission terms; class/equipment booking policies; branch rollout/offline scope; brand identity/final tokens; AI provider/budget/retention; legal, privacy, health-data and tax review.

---
**Scope note:** This document defines the agreed product scope. It does not claim every listed feature is implemented. Use docs/STATUS.md for verified implementation status and update only after code and tests confirm a feature.
