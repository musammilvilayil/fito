/**
 * GST on gym receipts. Gyms quote prices that already include GST, so the
 * tax is worked back out of what the member paid: taxable value + CGST +
 * SGST (half each, for members in the gym's own state, which is nearly
 * everyone at a local gym). Health club and fitness centre services are SAC
 * 999723, usually at 18%.
 */
export const GST_RATES = [0, 5, 12, 18, 28] as const;
export type GstRate = (typeof GST_RATES)[number];
export const FITNESS_SAC = "999723";

export type GstSplit = { ratePercent: number; taxablePaise: number; cgstPaise: number; sgstPaise: number; taxPaise: number };

/** Splits a GST-inclusive amount. Rounds the taxable value to the paisa; CGST gets the odd paisa's lower half. */
export function gstSplit(amountPaise: number, ratePercent: number): GstSplit {
  if (!ratePercent || ratePercent <= 0) return { ratePercent: 0, taxablePaise: amountPaise, cgstPaise: 0, sgstPaise: 0, taxPaise: 0 };
  const taxablePaise = Math.round((amountPaise * 100) / (100 + ratePercent));
  const taxPaise = amountPaise - taxablePaise;
  const cgstPaise = Math.floor(taxPaise / 2);
  return { ratePercent, taxablePaise, cgstPaise, sgstPaise: taxPaise - cgstPaise, taxPaise };
}

/** "9%" for half of 18%, "2.5%" for half of 5%. */
export function halfRateLabel(ratePercent: number) {
  return `${ratePercent / 2}%`;
}
