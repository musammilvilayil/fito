import { addMonths, type ISODate } from "./dates";

/**
 * Online payment split. FITO keeps `feePercent` of each online payment
 * (Razorpay's own charges come out of FITO's part); the rest is the gym's.
 * Rounded to the nearest paisa, in the gym's favour on a half.
 */
export function splitOnlinePayment(amountPaise: number, feePercent: number) {
  const fee = Math.floor((amountPaise * feePercent) / 100);
  return { platformFeePaise: fee, gymSharePaise: amountPaise - fee };
}

/**
 * The day a payment's gym share is released: `day` of the month after the
 * payment (payments in December settle on 5 January with day 5).
 */
export function settlementDateFor(paidOn: ISODate, day: number): ISODate {
  const firstOfNext = addMonths(`${paidOn.slice(0, 7)}-01` as ISODate, 1);
  return `${firstOfNext.slice(0, 8)}${String(day).padStart(2, "0")}` as ISODate;
}
