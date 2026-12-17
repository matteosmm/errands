import { formatDistanceToNowStrict, isToday, isTomorrow, parseISO } from 'date-fns';

import { config } from '@/constants/config';

/**
 * Money is always rendered in Kwacha with the local "K" prefix, which is how
 * prices are written in Zambia — "ZMW 120" reads as a bank statement, "K120"
 * reads as a price.
 */
export function formatMoney(
  amount: number | null | undefined,
  currency: string = config.currency,
  options: { long?: boolean } = {},
): string {
  if (amount == null || Number.isNaN(amount)) return 'Negotiable';

  const rounded = Math.round(amount * 100) / 100;
  const hasCents = rounded % 1 !== 0;
  const formatted = rounded.toLocaleString('en-ZM', {
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: 2,
  });

  if (options.long || currency !== 'ZMW') return `${currency} ${formatted}`;
  return `K${formatted}`;
}

export function formatBudgetRange(
  amount: number | null,
  min: number | null,
  max: number | null,
  currency: string = config.currency,
): string {
  if (amount != null) return formatMoney(amount, currency);
  if (min != null && max != null) return `${formatMoney(min, currency)} – ${formatMoney(max, currency)}`;
  if (min != null) return `From ${formatMoney(min, currency)}`;
  if (max != null) return `Up to ${formatMoney(max, currency)}`;
  return 'Negotiable';
}

/** A billing period in words: 336 → "2 weeks", 24 → "day", 48 → "2 days". */
export function formatPeriod(hours: number | null | undefined): string {
  if (!hours || hours <= 0) return 'period';
  if (hours % 168 === 0) return hours === 168 ? 'week' : `${hours / 168} weeks`;
  if (hours % 24 === 0) return hours === 24 ? 'day' : `${hours / 24} days`;
  return `${hours} hours`;
}

/** "K10 every 2 weeks" — how the Job Seeker Pass is priced, in one phrase. */
export function formatPlanPrice(plan: { amount: number; currency: string; period_hours: number } | null | undefined): string {
  if (!plan) return '';
  const period = formatPeriod(plan.period_hours);
  return `${formatMoney(plan.amount, plan.currency)} ${/^\d/.test(period) ? 'every' : 'a'} ${period}`;
}

export function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return '';
  try {
    return formatDistanceToNowStrict(parseISO(iso), { addSuffix: true })
      .replace('minutes', 'min')
      .replace('minute', 'min')
      .replace('seconds', 'sec')
      .replace('second', 'sec');
  } catch {
    return '';
  }
}

export function formatDeadline(iso: string | null | undefined): string {
  if (!iso) return 'No deadline';
  try {
    const date = parseISO(iso);
    if (isToday(date)) return 'Due today';
    if (isTomorrow(date)) return 'Due tomorrow';
    return `Due ${date.toLocaleDateString('en-ZM', { day: 'numeric', month: 'short' })}`;
  } catch {
    return 'No deadline';
  }
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '';
  try {
    const date = parseISO(iso);
    return date.toLocaleString('en-ZM', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function formatClockTime(iso: string | null | undefined): string {
  if (!iso) return '';
  try {
    return parseISO(iso).toLocaleTimeString('en-ZM', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export function firstName(fullName: string | null | undefined): string {
  if (!fullName) return 'there';
  return fullName.trim().split(/\s+/)[0] ?? 'there';
}

export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).trimEnd()}…`;
}

/** Normalizes Zambian mobile numbers to +260 format for display and storage. */
export function normalizePhone(input: string): string {
  const digits = input.replace(/[^\d+]/g, '');
  if (digits.startsWith('+')) return digits;
  if (digits.startsWith('0')) return `${config.phonePrefix}${digits.slice(1)}`;
  if (digits.startsWith('260')) return `+${digits}`;
  if (digits.length === 9) return `${config.phonePrefix}${digits}`;
  return digits;
}

export function isValidZambianPhone(input: string): boolean {
  const normalized = normalizePhone(input);
  return /^\+260\d{9}$/.test(normalized);
}

export function isValidEmail(input: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(input.trim());
}
