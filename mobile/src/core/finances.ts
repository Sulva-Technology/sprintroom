/** Finance totals and input rules, mirroring app/actions/finances.ts. */
export const ENTRY_TYPES = ['income', 'expense', 'adjustment'] as const;
export type EntryType = (typeof ENTRY_TYPES)[number];
export const ENTRY_LABELS: Record<EntryType, string> = { income: 'Income', expense: 'Expense', adjustment: 'Adjustment' };

export function summarizeEntries(entries: { type: string; amount: number | string }[]) {
  // Whole cents, so long lists don't drift (0.1 + 0.2).
  const cents = { income: 0, expense: 0, adjustment: 0 };
  for (const e of entries) {
    if (e.type in cents) cents[e.type as EntryType] += Math.round(Number(e.amount) * 100);
  }
  return {
    income: cents.income / 100,
    expense: cents.expense / 100,
    balance: (cents.income - cents.expense + cents.adjustment) / 100,
  };
}

/** Parse a typed amount: positive, at most 2 decimals, fits numeric(12,2). */
export function parseAmount(input: string): number | null {
  const cleaned = input.replace(/[\s,]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const value = Number(cleaned);
  return value > 0 && value < 1e10 ? value : null;
}

/** Display only, like the web: amounts are stored without a currency. */
export const CURRENCY_SYMBOLS = { USD: '$', EUR: '€', GBP: '£', NGN: '₦', JPY: '¥', CAD: 'CA$', AUD: 'A$', INR: '₹' } as const;
export type Currency = keyof typeof CURRENCY_SYMBOLS;

export function isCurrency(value: string | null): value is Currency {
  return value !== null && value in CURRENCY_SYMBOLS;
}

export function currencyForTimeZone(timeZone: string): Currency {
  if (timeZone === 'Africa/Lagos') return 'NGN';
  if (timeZone === 'Europe/London') return 'GBP';
  if (timeZone.startsWith('Europe/')) return 'EUR';
  if (timeZone === 'Asia/Tokyo') return 'JPY';
  if (timeZone === 'Asia/Kolkata' || timeZone === 'Asia/Calcutta') return 'INR';
  if (timeZone.startsWith('Australia/')) return 'AUD';
  return 'USD';
}

export function formatMoney(amount: number, currency: Currency): string {
  const minimumFractionDigits = Number.isInteger(amount) ? 0 : 2;
  const digits = Math.abs(amount).toLocaleString('en-US', { minimumFractionDigits, maximumFractionDigits: 2 });
  return `${amount < 0 ? '-' : ''}${CURRENCY_SYMBOLS[currency]}${digits}`;
}
