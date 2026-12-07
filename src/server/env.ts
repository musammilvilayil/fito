import "server-only";
import { z } from "zod";

const optionalString = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() ? v.trim() : undefined));

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  /** MongoDB connection string. MongoDB Atlas: mongodb+srv://USER:PASSWORD@CLUSTER.mongodb.net/?retryWrites=true&w=majority */
  MONGODB_URI: z.string().min(1, "MONGODB_URI is required (MongoDB Atlas connection string)"),
  /** Database name inside the cluster. */
  MONGODB_DB: z.string().min(1).default("fito"),
  /** Max connections per server instance (keep low on serverless). */
  MONGODB_POOL_MAX: z.coerce.number().int().positive().default(10),
  APP_URL: z.string().url().default("http://localhost:3000"),
  SIGNUP_ACCESS_CODE: optionalString,
  /**
   * Show one-tap demo logins on the sign-in page (only if the demo gym from
   * `npm run db:seed-demo` exists). For demo sites only, never a live one.
   */
  SHOW_DEMO_LOGINS: z
    .string()
    .optional()
    .transform((v) => v === "true" || v === "1"),
  /** The password given to db:seed-demo (default demo1234). */
  DEMO_PASSWORD: z.string().min(1).default("demo1234"),
  /**
   * AI provider for workout drafts, the assistant and food-photo estimates.
   * gemini (default) | fake. "fake" is a scripted stand-in for automated tests only.
   */
  AI_PROVIDER: z.enum(["gemini", "fake"]).default("gemini"),
  /** Google AI Studio / Gemini API key (server only). Without it AI features fall back or hide. */
  GEMINI_API_KEY: optionalString,
  /**
   * Gemini model for workout drafts, food estimates and the assistant. The
   * default alias follows Google's current Flash release; pin a specific
   * model (for example gemini-3.5-flash) in production if you prefer.
   */
  AI_MODEL: z.string().default("gemini-flash-latest"),
  /** Optional separate model for the chat assistant (defaults to AI_MODEL). */
  ASSISTANT_MODEL: optionalString,
  /** Optional price overrides (USD per million tokens) for usage estimates. */
  AI_PRICE_INPUT_PER_MTOK: z.coerce.number().nonnegative().optional(),
  AI_PRICE_OUTPUT_PER_MTOK: z.coerce.number().nonnegative().optional(),
  AI_MONTHLY_LIMIT_DEFAULT: z.coerce.number().int().positive().default(100),
  ASSISTANT_MONTHLY_MESSAGES_DEFAULT: z.coerce.number().int().positive().default(300),
  /** Food-photo estimates per member per day. */
  FOOD_ESTIMATES_DAILY_LIMIT: z.coerce.number().int().positive().default(15),
  /**
   * Online payments (members pay in the app). razorpay = Razorpay Route:
   * FITO's Razorpay account collects, and each gym's share goes to its
   * linked account, held until the monthly settlement day. fake = scripted
   * stand-in for automated tests only. Off when unset.
   */
  PAYMENTS_PROVIDER: z.enum(["razorpay", "fake", "off"]).optional(),
  RAZORPAY_KEY_ID: optionalString,
  RAZORPAY_KEY_SECRET: optionalString,
  /** Secret set on the Razorpay webhook (Dashboard → Webhooks). */
  RAZORPAY_WEBHOOK_SECRET: optionalString,
  /**
   * "Connect your Razorpay": a Razorpay Partners OAuth app. Gyms sign in to
   * their own Razorpay account and members' payments settle straight into
   * the gym's bank (FITO never holds the money and takes no fee on them).
   * The redirect URL to whitelist is APP_URL/api/v1/payments/direct/razorpay/callback.
   */
  RAZORPAY_OAUTH_CLIENT_ID: optionalString,
  RAZORPAY_OAUTH_CLIENT_SECRET: optionalString,
  /** Webhook secret on the OAuth app (events from connected gyms' accounts). */
  RAZORPAY_OAUTH_WEBHOOK_SECRET: optionalString,
  /** test while Razorpay reviews the app; live once approved. */
  RAZORPAY_OAUTH_MODE: z.enum(["test", "live"]).default("live"),
  /**
   * FITO's fee on each online payment, in percent, added on top of the gym's
   * price (₹500 → member pays ₹535 at 7%). Razorpay's own fee is paid out of it.
   */
  PLATFORM_FEE_PERCENT: z.coerce.number().min(0).max(50).default(7),
  /** Days from a gym's registration with no FITO fee on online payments (FITO absorbs Razorpay's fee). */
  TRIAL_DAYS: z.coerce.number().int().min(0).max(365).default(30),
  /** Day of the month gyms are paid what members paid online the month before. */
  SETTLEMENT_DAY: z.coerce.number().int().min(1).max(28).default(5),
  /**
   * One-time codes for sign-up, verification and forgot password.
   * auto (default): send with the providers below; when one isn't set up,
   * print the code to the server log in development and refuse in
   * production. console: always print to the log (development only).
   * fake: every code is 000000 and nothing is sent (automated tests only).
   */
  OTP_DELIVERY: z.enum(["auto", "console", "fake"]).default("auto"),
  /** Email codes via Resend (https://resend.com). EMAIL_FROM must be on a domain verified in Resend. */
  RESEND_API_KEY: optionalString,
  EMAIL_FROM: z.string().default("FITO <no-reply@fito.app>"),
  /** SMS codes via MSG91 (India, DLT-registered OTP template with a ##OTP## variable). */
  MSG91_AUTH_KEY: optionalString,
  MSG91_TEMPLATE_ID: optionalString,
  /** Sign in with Google (Google Cloud → APIs & Services → Credentials → OAuth client ID, type Web). */
  GOOGLE_CLIENT_ID: optionalString,
  GOOGLE_CLIENT_SECRET: optionalString,
  EXERCISE_MEDIA_BASE_URL: z
    .string()
    .url()
    .default("https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/exercises/"),
});

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;

export function env(): Env {
  if (!cached) {
    const parsed = schema.safeParse(process.env);
    if (!parsed.success) {
      const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
      throw new Error(`Invalid environment configuration: ${issues}`);
    }
    cached = parsed.data;
  }
  return cached;
}

/** Test helper: re-read process.env on the next env() call. */
export function resetEnvCache() {
  cached = undefined;
}

export const isProduction = () => env().NODE_ENV === "production";
