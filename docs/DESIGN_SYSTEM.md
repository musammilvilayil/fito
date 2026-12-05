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

### Implemented (v1.2): studio language
v1.2 brings FITO in line with the studio's earlier work (GrowXpace, Vilayil Gardens, Poonkavanam, Mama Coco): warm paper instead of grey on light, true black on dark, a bold condensed display face, uppercase tracked eyebrows with a short rule, pill buttons with a round arrow chip, hairline dividers and generous space. FITO keeps its own lime accent.

Tokens live in `src/app/globals.css` and are exposed as Tailwind colours (`bg-surface`, `text-ink-muted`, `border-line`, `bg-lime`...). Components only use tokens, so one component set serves both themes.

| Token | Light (admin) | Dark (member/trainer) |
|---|---|---|
| canvas | #F4F3EF (paper) | #050505 |
| surface / panel | #FFFFFF | #111111 / #141414 |
| raised / sunken | #EEEDE8 / #E9E8E3 | #1C1C1C / #1A1A1A |
| line / line-strong | #E3E1DB / #CBC8C0 | #232323 / #363636 |
| ink / ink-muted / ink-subtle | #0A0A0A / #4A4A52 / #5F5F67 | #F5F5F2 / #A1A1AA / #8B8B94 |
| lime (accent) / lime-ink (text on accent) | #436F0E / #FFFFFF | #B8F34A / #050505 |
| success / warning / danger / info | #17753F / #955000 / #B42E24 / #2152C4 | #5FD38D / #F1C94B / #FF8070 / #86A9FF |

Every text pair above is at least 4.5:1 on every surface of its theme (computed when the tokens were set).

Type: **Archivo** (variable, set slightly condensed) for headings, page titles and big numbers, with tight tracking (-0.035em to -0.045em); **Inter Tight** for body and UI. Both are self-hosted from npm (`@fontsource-variable/*`), including the rupee sign.

Patterns:
- `eyebrow` utility: 11.5px uppercase, 0.18em tracking, lime, with a 28px rule before it. Used above page titles, hero headings and section numbers ("01 · For gym owners").
- Page header: eyebrow, display title (30/40px bold), description, then a hairline rule.
- Stat cards: uppercase tracked label, display-face number.
- Member app pages: eyebrow ("Your plan", "Train together"...), display title (32/38px bold), short muted description. Read-only detail lists are hairline rows with an uppercase label on the left and the value on the right. The header shows the gym name and a short "Demo" badge on phones; on desktop the active tab is a lime pill.
- Buttons are pills. The screen's main call to action carries an `ArrowChip` (a round chip with an up-right arrow that turns on hover), as on GrowXpace.
- Landing and sign-in use an editorial layout: a faint square grid (`grid-lines`), a single soft accent glow behind the hero, a lime marquee of capabilities, numbered chapters with hairline lists, and a split sign-in screen.

Theme assignment: members, trainers, sign-in and the landing page are dark; owners, managers, front desk, the business workspace and the platform console are light (`themeForRole` in `src/shared/theme.ts`, applied by `ThemeScope`, which also syncs the html element so dialogs and menus in portals match). Surfaces are solid with a hairline border (`surface`, `surface-float` utilities); no glass, blur or decorative gradients. Charts read the same CSS variables, so they follow the theme.

States: every workspace has loading and error boundaries (`RouteError` also detects being offline), there is a themed 404 and a last-resort global error page, and every shell shows an offline notice while the device has no connection.

## 3. Typography and spacing
- Archivo for display, Inter Tight for text (see v1.2 above).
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
