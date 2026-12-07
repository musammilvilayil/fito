/** UPI helpers shared by the gym's settings and the member's pay screen. */

/** name@handle: 2–256 chars before @, a 2–64 char handle (letters only, as NPCI issues them). */
export const VPA_PATTERN = /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$/;

/** A 12-digit UPI reference number (UTR / RRN) as UPI apps show it. */
export const UTR_PATTERN = /^\d{12}$/;

/** Common UPI handles → the bank or app behind them (for display only). */
const HANDLES: Record<string, string> = {
  okaxis: "Axis Bank (Google Pay)",
  okhdfcbank: "HDFC Bank (Google Pay)",
  okicici: "ICICI Bank (Google Pay)",
  oksbi: "State Bank of India (Google Pay)",
  ybl: "Yes Bank (PhonePe)",
  ibl: "ICICI Bank (PhonePe)",
  axl: "Axis Bank (PhonePe)",
  paytm: "Paytm Payments Bank",
  pthdfc: "HDFC Bank (Paytm)",
  ptsbi: "State Bank of India (Paytm)",
  ptyes: "Yes Bank (Paytm)",
  ptaxis: "Axis Bank (Paytm)",
  apl: "Axis Bank (Amazon Pay)",
  yapl: "Yes Bank (Amazon Pay)",
  axisbank: "Axis Bank",
  axisb: "Axis Bank (CRED)",
  hdfcbank: "HDFC Bank",
  icici: "ICICI Bank",
  sbi: "State Bank of India",
  kotak: "Kotak Mahindra Bank",
  upi: "BHIM",
  federal: "Federal Bank",
  fbl: "Federal Bank",
  sib: "South Indian Bank",
  csbpay: "CSB Bank",
  pnb: "Punjab National Bank",
  barodampay: "Bank of Baroda",
  cnrb: "Canara Bank",
  unionbank: "Union Bank of India",
  indus: "IndusInd Bank",
  idfcbank: "IDFC FIRST Bank",
  aubank: "AU Small Finance Bank",
  jupiteraxis: "Axis Bank (Jupiter)",
  fam: "FamPay",
  slice: "slice",
  airtel: "Airtel Payments Bank",
  freecharge: "Axis Bank (Freecharge)",
  hsbc: "HSBC",
  dbs: "DBS Bank",
  rbl: "RBL Bank",
  equitas: "Equitas Small Finance Bank",
  kbl: "Karnataka Bank",
  kvb: "Karur Vysya Bank",
  tmb: "Tamilnad Mercantile Bank",
  idbi: "IDBI Bank",
  iob: "Indian Overseas Bank",
  indianbk: "Indian Bank",
  boi: "Bank of India",
  mahb: "Bank of Maharashtra",
  ucobank: "UCO Bank",
  centralbank: "Central Bank of India",
  esaf: "ESAF Small Finance Bank",
};

export function normaliseVpa(vpa: string) {
  return vpa.trim().toLowerCase();
}

/** "Axis Bank (Google Pay)" for "gym@okaxis", or null when we don't know the handle. */
export function bankForVpa(vpa: string): string | null {
  const handle = normaliseVpa(vpa).split("@")[1];
  return handle ? (HANDLES[handle] ?? null) : null;
}

/**
 * upi://pay link every UPI app understands (NPCI's linking spec). The
 * amount is fixed so the member can't change it; `tn` is the note the gym
 * sees in its bank app.
 */
export function upiPayLink(input: { vpa: string; payeeName: string; amountPaise: number; note: string; ref?: string }) {
  const params = new URLSearchParams({
    pa: normaliseVpa(input.vpa),
    pn: input.payeeName.slice(0, 50),
    am: (input.amountPaise / 100).toFixed(2),
    cu: "INR",
    tn: input.note.slice(0, 50),
  });
  if (input.ref) params.set("tr", input.ref.slice(0, 35));
  return `upi://pay?${params.toString().replace(/\+/g, "%20")}`;
}
