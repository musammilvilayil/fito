# FITO Design System and UX Specification
Premium fitness product · Version 1.0 initial baseline

## 1. Experience strategy
FITO should feel premium, calm, focused, fast and confidence-building — not like a generic SaaS admin template. Members should know their next action; trainers should coach without fighting forms; owners should find operational answers quickly.

Theme strategy:
- Member and trainer: dark-first.
- Owner/admin: professional light-first.
- Shared component language, spacing, typography, iconography and semantic states.
- Do not create two unrelated design systems.

## 2. Proposed visual tokens
Starting tokens; validate WCAG contrast before release.

| Token | Value | Use |
|---|---|---|
| Accent lime | #B8F34A | Primary action, key progress, selected state |
| Dark background | #090B0A | Member/trainer background |
| Dark surface | #141715 | Main surface |
| Elevated surface | #1D211E | Elevated panels and sheets |
| Primary text | #F5F7F4 | Main text |
| Secondary text | #A3AAA3 | Supporting content |
| Border | #292F2A | Dividers and outlines |

Semantic tokens: success, warning, error and info. Do not use lime for long paragraphs or low-contrast text; reserve it for meaningful actions and state.

## 3. Typography and spacing
- Inter or equivalent legible sans-serif.
- Consistent scale for display, page title, section title, body, label and caption.
- Tabular numerals for money, counts, timers and measurements.
- 4-point spacing base: 4, 8, 12, 16, 24, 32, 40, 48.
- Prefer whitespace and alignment over unnecessary borders/cards.
- Readable line lengths; avoid dense data walls on mobile.

## 4. Component principles
Reusable components:
- App shell, navigation, breadcrumbs and account switcher.
- Buttons, icon buttons, links and destructive actions.
- Inputs, select, search, date/time pickers and validation.
- Tables, filters, pagination and mobile data lists.
- Metrics, charts, progress, timelines and status indicators.
- Dialogs, bottom sheets, toasts, confirmation and empty states.
- QR scanner/member QR, workout row, set/rep editor and rest timer.
- Crowd indicator, occupancy freshness, equipment status and queue.
- Partner connection, consent summary and sharing controls.
- AI chat composer, streamed message, tool proposal, confirmation and source hints.
- Offline, sync-pending, sync-failed and retry indicators.

Components need applicable loading, disabled, focus, hover, active, selected, error and success states.

## 5. Navigation
### Member mobile
Bottom navigation: Home, Workout, Discover, Partners, Profile. Home prioritises the next useful action: start workout, check membership or check in.

### Trainer
Overview, Members, Workouts, Schedule, Profile. Prioritise assigned members, follow-ups, approvals and today's schedule.

### Owner/admin web
Overview, Members, Memberships, Payments, Attendance, Trainers & Staff, Operations, Equipment, Leads, Reports, Settings. Responsive sidebar on desktop; compact mobile navigation. Convert wide tables to readable mobile lists/detail views rather than squeezing them.

### Business Partner
Onboarding/Verification, Dashboard, Profile, Services, Enquiries, Bookings, Referrals/Commission, Reviews, Settings.

## 6. Screen experience requirements
- Member home: membership/expiry, today's workout, progress, crowd estimate with timestamp, announcements, trainer updates and contextual AI.
- Workout: clear demonstration, sets/reps/weight/rest, low-distraction completion controls and sync status.
- Progress: labelled chart ranges, measured vs estimated values, no false precision, partner privacy controls.
- Partner hub: permanent vs temporary clearly distinguished; visible sharing permissions; revoke, block and report easy to find.
- Gym crowd: occupancy/capacity/freshness, estimated label and explanation that missed check-outs affect accuracy.
- Owner dashboard: renewals, dues, attendance, enquiries and revenue; show date range/freshness; no vanity metrics without action.
- AI assistant: contextual entry points, streaming, confirmation for writes, uncertainty and safety notices; never claim a write completed before confirmation.

## 7. Motion and interaction
Motion clarifies transitions, navigation and feedback. Use restrained short transitions; avoid constant decorative animation. Respect reduced-motion. Preserve scroll/input state where possible. Confirm destructive actions and give immediate feedback for check-in, workout logging, payment recording and consent changes.

## 8. Accessibility and responsive design
- 44–48 logical point touch targets where practical.
- Keyboard-accessible web navigation/forms and visible focus.
- Semantic labels and screen-reader announcements.
- Contrast for text and interactive states; never use colour alone to communicate status.
- Dynamic text scaling and reduced-motion.
- Test narrow/large phones, tablets and desktop.
- Prevent horizontal overflow and clipped dialogs.
- Explain camera permission and provide manual QR fallback where possible.

## 9. Required UI states
Default/populated, loading, empty, success, error, offline, permission denied, validation error, session expired, unauthorized, sync pending and sync failed. Also cover stale data, partial results, duplicate action, retry and destructive confirmation.

## 10. Design delivery sequence
1. Confirm tokens, typography, icon system and spacing.
2. Design full member journey: onboarding, home, workout, progress, crowd, partners, AI and profile.
3. Extend language to trainer flows.
4. Design owner/admin operations and reports.
5. Design Gym Transfer, account switching and consent.
6. Design Business Partner onboarding/workspace.
7. Prototype interactions and validate on real devices.
8. Accessibility and usability review before implementation sign-off.

**Quality bar:** every screen has a clear primary action, readable hierarchy, meaningful empty/error states and an intentionally designed mobile layout — not a desktop dashboard squeezed onto a phone.
