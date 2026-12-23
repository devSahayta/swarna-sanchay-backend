import assert from 'node:assert/strict';
import test from 'node:test';
import { addDays, addMonths, ageOn, isDate } from '../src/lib/dates.js';
import { credit, dayNo, makingBenefit, monthNo, passbook } from '../src/lib/scheme.js';

const OPEN = '2026-01-31';
const member = { status: 'active', open_date: OPEN, monthly: 5000 };
let id = 0;
const paid = (kind, month, amount, date, rate) => ({
  id: String(++id), kind, month, amount, status: 'approved', submitted: date, submitted_at: `${date}T00:00:00Z`,
  ...credit(member, { kind, month, amount }, date, rate),
});
const pending = (month) => ({ id: String(++id), kind: 'inst', month, amount: 5000, status: 'pending', submitted: OPEN, submitted_at: OPEN });
const state = (book, n) => book.instalments[n - 1].state;

test('dates', () => {
  assert.equal(addMonths('2026-01-31', 1), '2026-02-28');
  assert.equal(addMonths('2026-01-31', 2), '2026-03-31');
  assert.equal(addMonths('2026-11-15', 2), '2027-01-15');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(isDate('2026-02-30'), false);
  assert.equal(ageOn('2008-12-22', '2026-12-21'), 17);
  assert.equal(ageOn('2008-12-22', '2026-12-22'), 18);
});

test('scheme days and months', () => {
  assert.equal(dayNo(OPEN, OPEN), 1);
  assert.equal(monthNo(OPEN, '2026-02-27'), 1);
  assert.equal(monthNo(OPEN, '2026-02-28'), 2);
});

test('credit: grams, buckets and late flag', () => {
  assert.equal(credit(member, { kind: 'inst', month: 1, amount: 5000 }, OPEN, 12000).grams, 0.417);
  const extra = (date) => credit(member, { kind: 'extra', month: null, amount: 1000 }, date, 12000).bucket;
  assert.equal(extra(addDays(OPEN, 89)), 'x90');
  assert.equal(extra(addDays(OPEN, 90)), 'x91');
  const inst = (month, date) => credit(member, { kind: 'inst', month, amount: 5000 }, date, 12000).late;
  assert.equal(inst(1, '2026-02-27'), false);
  assert.equal(inst(1, '2026-02-28'), true);
});

test('credit: refusals', () => {
  const p = { kind: 'extra', month: null, amount: 1000 };
  const old = { ...member, open_date: '2025-01-01' };
  assert.throws(() => credit({ ...member, status: 'pending' }, p, OPEN, 12000), /Approve the membership/);
  assert.throws(() => credit(member, p, '2026-01-30', 12000), /before the opening date/);
  assert.throws(() => credit(member, p, '2999-01-01', 12000), /future/);
  assert.throws(() => credit(member, p, OPEN, 0), /board rate/);
  assert.ok(credit(old, p, addDays('2025-01-01', 354), 12000));
  assert.throws(() => credit(old, p, addDays('2025-01-01', 355), 12000), /after day 355/);
});

test('making-charge tiers', () => {
  assert.deepEqual([5, 6, 8, 9, 10].map(makingBenefit), [
    'No making-charge benefit yet', '50% off gross VA', '50% off gross VA', '60% off gross VA', '0% / 3% / 8% making slabs',
  ]);
});

test('passbook totals ignore payments that are not credited', () => {
  const b = passbook(member, [paid('inst', 1, 5000, OPEN, 10000), paid('extra', null, 1000, '2026-02-02', 10000), pending(2)], '2026-03-05');
  assert.equal(b.amount, 6000);
  assert.equal(b.grams, 0.6);
  assert.equal(b.grams90, 0.1);
  assert.equal(b.avgRate, 10000);
  assert.equal(b.count, 1);
  assert.deepEqual([1, 2, 3, 4].map((n) => state(b, n)), ['paid', 'pending', 'up', 'up']);
});

test('what a customer can pay', () => {
  const fresh = { status: 'pending', open_date: null, monthly: 5000 };
  assert.deepEqual(passbook(fresh, [], OPEN).canPay.inst, { month: 1, amount: 5000 });
  assert.equal(passbook(fresh, [], OPEN).canPay.extra, false);
  assert.equal(passbook(fresh, [pending(1)], OPEN).canPay.inst, null);

  const march = passbook(member, [paid('inst', 1, 5000, OPEN, 10000)], '2026-04-01');
  assert.equal(state(march, 2), 'missed');
  assert.deepEqual(march.canPay.inst, { month: 3, amount: 5000 });

  const done = passbook(member, [], addDays(OPEN, 354));
  assert.equal(done.canPay.inst, null);
  assert.equal(done.canPay.extra, true);
  assert.equal(passbook(member, [], addDays(OPEN, 355)).canPay.extra, false);
  assert.equal(passbook({ ...member, status: 'rejected' }, [], OPEN).canPay.extra, false);
});
