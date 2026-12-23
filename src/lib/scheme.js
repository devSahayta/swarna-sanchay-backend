// The rules of the scheme. No database or HTTP here, so it is easy to test.
import { addDays, addMonths, daysBetween, isDate, niceDate, today } from './dates.js';
import { AppError } from './errors.js';

export const LAST_DAY = 355;
export const INSTALMENTS = 10;

/** Day of the scheme, counting the opening date as day 1. */
export const dayNo = (open, date) => daysBetween(open, date) + 1;

/** Instalment window (1, 2, 3...) that a date falls in. */
export const monthNo = (open, date) => {
  for (let n = 1; n <= 30; n++) if (date < addMonths(open, n)) return n;
  return 99;
};

export const makingBenefit = (count) =>
  count < 6 ? 'No making-charge benefit yet'
  : count < 9 ? '50% off gross VA'
  : count < 10 ? '60% off gross VA'
  : '0% / 3% / 8% making slabs';

const round3 = (n) => Math.round(n * 1000) / 1000;

/** What gets saved when a payment is credited, or an AppError if it can't be. */
export function credit(member, payment, date, rate) {
  if (member?.status !== 'active' || !member.open_date) throw new AppError('Approve the membership first.');
  if (!isDate(date)) throw new AppError('Pick the date the money was realised.');
  if (date > today()) throw new AppError('The date realised can’t be in the future.');
  if (!(rate > 0)) throw new AppError('Enter the board rate for that date.');
  const day = dayNo(member.open_date, date);
  if (day < 1) throw new AppError('That date is before the opening date.');
  if (day > LAST_DAY) throw new AppError(`Payments after day ${LAST_DAY} are not allowed.`);
  const inst = payment.kind === 'inst';
  const grams = round3(payment.amount / rate);
  if (!(grams > 0)) throw new AppError('That amount is too small to credit any gold at this rate.');
  return {
    paid_on: date,
    rate,
    grams,
    bucket: inst ? 'inst' : day <= 90 ? 'x90' : 'x91',
    late: inst && monthNo(member.open_date, date) > payment.month,
  };
}

/** Everything the passbook screen shows for one member. */
export function passbook(member, payments, now = today()) {
  const open = member.open_date;
  const sortKey = (p) => (p.paid_on || p.submitted) + p.submitted_at;
  const sorted = [...payments].sort((a, b) => sortKey(a).localeCompare(sortKey(b)));

  const sum = { amount: 0, grams: 0, inst: 0, x90: 0, x91: 0 };
  const count = new Set();
  const ledger = sorted.map((p) => {
    const approved = p.status === 'approved';
    if (approved) {
      sum.amount += p.amount;
      sum.grams += p.grams;
      sum[p.bucket] += p.grams;
      if (p.kind === 'inst') count.add(p.month);
    }
    return {
      id: p.id, kind: p.kind, month: p.month, amount: p.amount, method: p.method, utr: p.utr, ref: p.ref,
      status: p.status, date: approved ? p.paid_on : p.submitted, rate: p.rate, grams: p.grams, bucket: p.bucket,
      late: p.late, reason: p.reason, shot: p.shot_upload, total: approved ? round3(sum.grams) : null,
    };
  });

  const day = open ? dayNo(open, now) : 0;
  const month = open ? monthNo(open, now) : 1;

  const state = (n) => {
    const mine = payments.filter((p) => p.kind === 'inst' && p.month === n);
    if (mine.some((p) => p.status === 'approved')) return 'paid';
    if (mine.some((p) => p.status === 'pending')) return 'pending';
    if (!open) return n === 1 ? 'due' : 'up';
    if (n < month) return 'missed';
    return n === month && day <= LAST_DAY ? 'due' : 'up';
  };

  return {
    amount: Math.round(sum.amount * 100) / 100,
    grams: round3(sum.grams),
    gramsInst: round3(sum.inst),
    grams90: round3(sum.x90),
    grams91: round3(sum.x91),
    avgRate: sum.grams ? Math.round(sum.amount / sum.grams) : null,
    count: count.size,
    benefit: makingBenefit(count.size),
    month,
    instalments: Array.from({ length: INSTALMENTS }, (_, i) => ({
      n: i + 1, state: state(i + 1), opens: open ? addMonths(open, i) : null,
    })),
    window: open && month <= INSTALMENTS && day <= LAST_DAY
      ? { n: month, from: addMonths(open, month - 1), to: addDays(addMonths(open, month), -1) } : null,
    redeemFrom: open ? addDays(open, 329) : null,
    lastDay: open ? addDays(open, LAST_DAY - 1) : null,
    ledger,
    canPay: canPay(member, { open, day, month, state }),
  };
}

function canPay(member, { open, day, month, state }) {
  const no = (note) => ({ inst: null, extra: false, note });
  if (member.status === 'rejected') return no('This membership was not approved. Please call +91 70042 20367.');
  if (!open) {
    return state(1) === 'due'
      ? { inst: { month: 1, amount: member.monthly }, extra: false, note: 'Pay your first instalment to complete your enrolment.' }
      : no('Your form and first instalment are with our staff for verification.');
  }
  if (day > LAST_DAY) return no(`Payments are closed: the scheme takes payments only up to day ${LAST_DAY}.`);
  if (month > INSTALMENTS) return { inst: null, extra: true, note: 'All 10 instalment months are over.' };
  const s = state(month);
  if (s === 'due') return { inst: { month, amount: member.monthly }, extra: true, note: '' };
  let note = s === 'paid' ? `Instalment ${month} of 10 is paid.` : `Instalment ${month} of 10 is waiting for verification.`;
  if (month < INSTALMENTS) note += ` Instalment ${month + 1} opens on ${niceDate(addMonths(open, month))}.`;
  return { inst: null, extra: true, note };
}
