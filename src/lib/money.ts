/** Money is stored as integer paise (1 INR = 100 paise). Pure and isomorphic. */

export type Paise = number;

export function rupeesToPaise(rupees: number): Paise {
  if (!Number.isFinite(rupees)) throw new RangeError('Amount must be a finite number');
  // Round on the decimal string, not the binary float: 1.005 * 100 is 100.49999… and would round down.
  const text = String(rupees);
  return Math.round(text.includes('e') ? rupees * 100 : Number(`${text}e2`));
}

export function paiseToRupees(paise: Paise): number {
  return paise / 100;
}

const formatters = new Map<string, Intl.NumberFormat>();
function nf(fractionDigits: number): Intl.NumberFormat {
  const key = String(fractionDigits);
  let f = formatters.get(key);
  if (!f) {
    f = new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      minimumFractionDigits: fractionDigits,
      maximumFractionDigits: fractionDigits,
    });
    formatters.set(key, f);
  }
  return f;
}

/** 149900 → "₹1,499"; 149950 → "₹1,499.50". `{ always2: true }` forces two decimals. */
export function formatINR(paise: Paise, { always2 = false }: { always2?: boolean } = {}): string {
  if (!Number.isInteger(paise)) throw new RangeError('Paise must be an integer');
  const whole = paise % 100 === 0;
  return nf(always2 || !whole ? 2 : 0).format(paise / 100);
}

/** "₹1,499/mo" */
export function formatMonthly(paise: Paise): string {
  return `${formatINR(paise)}/mo`;
}

/** Applies a rate in basis points (1800 = 18%) and rounds half up to the nearest paisa. */
export function applyBps(paise: Paise, bps: number): Paise {
  return Math.round((paise * bps) / 10_000);
}
