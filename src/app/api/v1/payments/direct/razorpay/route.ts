import { inGym } from "@/server/auth/context";
import { route } from "@/server/http/route";
import { disconnectRazorpay, startRazorpayConnect } from "@/server/modules/payments/direct";

/** Starts "Connect your Razorpay": returns Razorpay's sign-in URL. */
export const POST = route({ auth: "gym", permission: "gym.manage" }, async ({ ctx }) => inGym(ctx, (tx) => startRazorpayConnect(tx, ctx)));

/** Disconnects the gym's Razorpay account (and revokes FITO's access). */
export const DELETE = route({ auth: "gym", permission: "gym.manage" }, async ({ ctx }) => disconnectRazorpay(ctx));
