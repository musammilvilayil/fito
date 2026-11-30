# FITO Delivery Roadmap
Turn the Complete Fitness Ecosystem specification into safe, testable releases.

## Operating rules
- Preserve the existing Next.js / TypeScript / PostgreSQL / Drizzle modular monolith.
- Verify current behavior before changing it.
- A requirement is not complete merely because it appears in a design or document.
- Each release requires migrations, permissions, tests, responsive review and updated status documentation.
- Use feature flags for capabilities not ready for every gym.
- Never deploy unverified payment, health-data sharing or AI writes.

## Release 0 — Product and repository baseline
- [ ] Confirm default branch and compare active branches.
- [ ] Audit implementation against FITO_MASTER_PRODUCT_SPEC.md.
- [ ] Verify test commands and current results.
- [ ] Audit existing AI assistant before extending it.
- [ ] Confirm design tokens and accessibility contrast.
- [ ] Produce feature matrix: built, partial, planned, blocked.
- [ ] Record provider/deployment requirements; never commit secrets.
**Exit:** accurate baseline, no destructive rewrite, prioritized backlog and agreed architecture.

## Release 1 — Core gym operations
- [ ] Gym onboarding and profile edge cases.
- [ ] Staff roles and permission matrix.
- [ ] Member lifecycle, import validation and duplicate handling.
- [ ] Renewals, freezes, cancellations and dues.
- [ ] Payment ledger, receipts, refunds and reconciliation.
- [ ] QR attendance, stale-session reconciliation and staff correction audit.
- [ ] Leads, announcements, feedback and equipment maintenance.
- [ ] Owner reports and operational notifications.
**Exit:** key operations pass unit, integration and E2E tests with tenant isolation.

## Release 2 — Trainer and member journeys
- [ ] Trainer schedule, assignments and workload.
- [ ] Assessments and clearance workflow.
- [ ] Workout builder, exercise library and plan versioning.
- [ ] Member workout logging and progress.
- [ ] Nutrition guidance and food estimate UX.
- [ ] FITO AI member/trainer contexts with approval and privacy controls.
- [ ] Member app polish and offline workout/sync design.
**Exit:** full member workout and trainer approval journeys tested on real devices.

## Release 3 — Identity and relationships
- [ ] Multiple independent accounts on one device.
- [ ] Secure account switcher and session revocation.
- [ ] Permissioned family profiles.
- [ ] Permanent workout partner relationships.
- [ ] Temporary workout partner sessions with expiry.
- [ ] Granular sharing, revocation, block and report.
- [ ] Gym Transfer state machine and dual-gym review.
- [ ] Explicit consent, data selection and immutable audit trail.
**Exit:** no cross-account/gym leakage; all consent and transfer states tested.

## Release 4 — Smart Gym
- [ ] Occupancy estimate and freshness timestamp.
- [ ] Session expiry and stale check-in reconciliation.
- [ ] Staff correction with reason and audit.
- [ ] Peak-hour analytics.
- [ ] Equipment status and fault reports.
- [ ] Queue/wait estimate.
- [ ] Optional capacity/time-slot controls after policy definition.
**Exit:** occupancy is labelled as estimate and reconciled against test scenarios.

## Release 5 — Business Partner ecosystem
- [ ] Partner account and onboarding.
- [ ] Verification workflow and admin review.
- [ ] Service catalogue and availability.
- [ ] Enquiries and booking workflow.
- [ ] Reviews, complaints and moderation.
- [ ] Referral tracking and commission reporting if approved.
- [ ] Explicit member consent before sharing sensitive data.
**Exit:** separate permissions from Workout Partner; provider/member journeys tested.

## Release 6 — Native apps and advanced ecosystem
- [ ] Expo Android/iOS using existing REST API.
- [ ] Secure token storage and push notifications.
- [ ] QR scanning, uploads and deep links.
- [ ] Offline queue and conflict-safe sync.
- [ ] Advanced FITO AI role experiences and provider abstraction.
- [ ] Optional wearables and external integrations.
- [ ] Platform analytics, monitoring, backups and load testing.
**Exit:** real device validation, accessibility review, crash monitoring and release checklist.

## Release checklist
- [ ] Requirement linked to implementation.
- [ ] Server permission and tenant scope verified.
- [ ] Migration reviewed and backup plan confirmed.
- [ ] Unit/integration/E2E tests pass.
- [ ] Loading, empty, error, offline and permission states covered.
- [ ] Accessibility and responsive review complete.
- [ ] Security/privacy impact reviewed.
- [ ] Documentation and STATUS.md updated with verified facts.
- [ ] Rollback and monitoring plan ready.
