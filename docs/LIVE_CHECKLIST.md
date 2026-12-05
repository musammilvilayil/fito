# FITO live feature checklist

Tested on **https://fito-gym.netlify.app** in a real browser (Chromium; desktop 1440×900 and Pixel 7 phone) on 2026-12-05.

**73 passed · 1 failed · 4 not testable yet** · browser/server errors seen: **0**

Test data is named **FITO QA …** (gyms `FITO QA Gym 29368` and `FITO QA Second Gym 29368`).


## 1. Public pages and sign-in

| | Check | Notes |
|---|---|---|
| ✅ | / loads | 0.6s |
| ✅ | /login loads | 0.8s |
| ✅ | /signup loads | 0.5s |
| ✅ | /register loads | 0.4s |
| ✅ | Protected pages send you to sign in; API says 401 | 0.9s |
| ✅ | Wrong password is refused with a clear message | 3.2s |

## 2. Gym owner: register and set up

| | Check | Notes |
|---|---|---|
| ✅ | Register a gym (owner account) | 21.1s |
| ✅ | Gym profile: validation and save | 5.9s |
| ✅ | Gym settings: batches and capacity save | 12.2s |
| ❌ | AI settings show that AI is off until a Gemini key is set | expect(locator).toBeVisible() failed  Locator: getByText('AI is off until the server has a Gemini API key.') |
| ✅ | Plans: create Monthly ₹500 from the preset | 8.3s |
| ✅ | Equipment: search the catalogue and add items with quantities | 11.0s |

## 3. Members (front desk)

| | Check | Notes |
|---|---|---|
| ✅ | Add a member: phone validation, invite link dialog | 12.3s |
| ✅ | Edit member notes | 12.9s |
| ✅ | Search members by name; no-match state | 4.7s |
| ✅ | Import a CSV register with a dry run | 9.2s |
| ✅ | Already paid by hand (first time): set the paid date | 25.1s |

## 4. Billing and payments

| | Check | Notes |
|---|---|---|
| ✅ | Sell a membership with admission, 10% discount and part payment | 13.7s |
| ✅ | Receipt PDF downloads | 11.8s |
| ✅ | Record the balance payment | 4.4s |
| ✅ | Freeze and unfreeze a membership | 15.0s |
| ✅ | Payments page, CSV export and dues | 7.4s |
| ✅ | Online payments: owner requests it (FITO sets up Razorpay) | 7.7s |
| ✅ | Reports page loads | 0.0s |

## 5. Staff and trainer

| | Check | Notes |
|---|---|---|
| ✅ | Invite a trainer from Settings → Staff | 6.0s |
| ✅ | Trainer accepts the invite and has no staff management | 10.4s |
| ✅ | Owner assigns the member to the trainer | 5.8s |
| ✅ | Trainer: fitness profile and health screening with clearance | 36.8s |
| ✅ | Trainer: new workout plan from a template, edit with a safety note, approve | 23.6s |
| ✅ | Exercise library: 800+ exercises loaded, add a gym exercise | 9.7s |
| ✅ | Trainer sees equipment read/write and announcements page | 5.1s |

## 6. Member app

| | Check | Notes |
|---|---|---|
| ✅ | Owner posts an announcement | 6.1s |
| ✅ | Member accepts the invite and lands on the member app | 19.9s |
| ✅ | Home: membership, check-in QR, announcement, notes hidden | 0.0s |
| ✅ | Workout: see the approved plan, log a set, save | 8.5s |
| ✅ | Progress: add a measurement | 7.5s |
| ✅ | Nutrition: manual food entry | 4.1s |
| ✅ | Pay online page: shows online payments not on yet | 3.2s |
| ✅ | Equipment page loads without errors | 2.9s |
| ✅ | Discover page loads without errors | 2.9s |
| ✅ | Partners page loads without errors | 3.5s |
| ✅ | Profile page loads without errors | 4.2s |
| ✅ | Assistant page loads without errors | 3.1s |

## 7. Attendance and check-in

| | Check | Notes |
|---|---|---|
| ✅ | Entrance and exit QR posters | 2.5s |
| ✅ | Member checks in with the entrance QR; crowd count updates | 20.2s |
| ✅ | Member checks out with the exit QR | 4.1s |
| ✅ | Front desk sees today's attendance | 2.9s |
| ✅ | Front desk scan page: handheld scanner input with a bad code | 2.5s |

## 8. Member signs up and is added by QR

| | Check | Notes |
|---|---|---|
| ✅ | Member signs up from the login page | 6.0s |
| ✅ | Welcome page shows the 'Add me to a gym' account QR | 3.1s |
| ✅ | Desk adds them by QR as a new member; their phone moves to the member app | 13.5s |

## 9. Workout partners and account security

| | Check | Notes |
|---|---|---|
| ✅ | Meera invites Anjali as a workout partner by member code | 7.9s |
| ✅ | Anjali sees the invite (name shortened for privacy) and accepts it | 11.8s |
| ✅ | Account & security: set a device PIN | 6.7s |
| ✅ | Sign out and sign back in with phone + password | 8.2s |

## 10. Gym transfer

| | Check | Notes |
|---|---|---|
| ✅ | A second gym registers | 5.6s |
| ✅ | A member signs up and joins gym A from search | 16.5s |
| ✅ | Member requests a transfer; gym A releases; gym B accepts; member confirms | 33.2s |
| ✅ | Gym B hides itself from app search | 11.5s |

## 11. Business partner (physio, nutritionist, …)

| | Check | Notes |
|---|---|---|
| ✅ | Provider signs up and creates a business profile | 11.6s |
| ✅ | Provider adds a service and sends for verification | 13.0s |
| ⏸️ | FITO admin verifies the business; members find it and enquire | needs a FITO platform admin account (set with `npm run platform:admin`) |
| ⏸️ | Platform console: gym payouts, business verification, reviews | needs a FITO platform admin account |

## 12. AI and online payments (need keys)

| | Check | Notes |
|---|---|---|
| ✅ | Owner assistant page loads (AI off) | 2.4s |
| ⏸️ | AI workout drafts, assistant chat, food-photo estimates | need GEMINI_API_KEY on Netlify |
| ⏸️ | Members pay online (₹500 + 7%), autopay, monthly settlement | need Razorpay keys, a linked account per gym and a FITO platform admin |

## 13. Phone layout (Pixel 7)

| | Check | Notes |
|---|---|---|
| ✅ | Owner /dashboard fits a phone screen | 4.5s |
| ✅ | Owner /members fits a phone screen | 2.4s |
| ✅ | Owner /members/10376228-0bb6-4043-aa0b-5a167a5fb5af fits a phone screen | 10.4s |
| ✅ | Owner /payments fits a phone screen | 3.8s |
| ✅ | Owner /payments/online fits a phone screen | 2.7s |
| ✅ | Owner /plans fits a phone screen | 2.2s |
| ✅ | Owner /equipment fits a phone screen | 2.5s |
| ✅ | Owner /attendance fits a phone screen | 2.8s |
| ✅ | Owner /announcements fits a phone screen | 2.5s |
| ✅ | Owner /reports fits a phone screen | 4.1s |
| ✅ | Owner /settings fits a phone screen | 2.9s |
| ✅ | Owner /transfers fits a phone screen | 2.7s |

## What the failures and skips mean

- **AI (❌ above, ⏸️ in section 12).** No `GEMINI_API_KEY` is set on Netlify, but Netlify's AI Gateway injects its own Gemini key into the functions, so some function instances report AI as "Connected". Real calls then fail: Settings → AI → *Test connection* on the live site returns *"The API key doesn't have access to this model."* The gateway doesn't serve the default model alias `gemini-flash-latest`. FITO handles this safely: workout drafts fall back to templates ("The AI service couldn't be reached, so this plan was built from templates.") and nothing breaks. **To turn AI on**, do one of these in Netlify → Site configuration → Environment variables, then redeploy:
  1. Add your own `GEMINI_API_KEY` from Google AI Studio (recommended), or
  2. Keep the gateway and set `AI_MODEL` to a model the gateway lists (for example `gemini-3.5-flash`).

  Then press *Test connection* in Settings → AI. It should show the model and a response time.
- **Online payments and autopay (⏸️).** These need Razorpay keys (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`), Route and Subscriptions turned on in Razorpay, and a linked account per gym. The fee maths (₹500 → ₹535, free first month) and the autopay flow pass in the automated test suite with the Razorpay test stand-in.
- **Platform admin (⏸️).** Business verification and the FITO console need a platform-admin account. Run `npm run platform:admin` once against the production database.

## Speed

The live site works but is slow. In this run the average checked step took about 8 s and the slowest about 37 s; locally every step finishes in under 2 s. Earlier runs had page loads over 30 s. The cause is distance: Netlify runs the server functions in **US East (Ohio)** (the free plan can't change this), while the MongoDB Atlas cluster is far away, so each of the 7–20 database round trips per page costs about 200 ms. **Fix:** move the Atlas cluster to **AWS us-east-1 (N. Virginia)** or **us-east-2 (Ohio)**. That should cut page times to well under a second.

## Test data left in the database

Each run creates a gym named `FITO QA Gym <number>` and `FITO QA Second Gym <number>`, members called "FITO QA …", a "FITO QA Trainer" and a business "FITO QA Physio <number>". They are ordinary records; remove them from Atlas when you no longer need them. Re-run the check with `LIVE_URL=https://fito-gym.netlify.app npx tsx scripts/live-check.ts`.
