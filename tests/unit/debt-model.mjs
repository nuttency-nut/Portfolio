import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { emptyState, validateState, normalizeState, originalPlan, actualSchedule, paidFor, allocate, schedule, dueDate, addMonth, amountText, parseAmount } from '../../apps/debt/model.js';

const state = emptyState();
assert.equal(amountText(1234567), '1.234.567');
for (const [text, expected] of [['1.234', 1234], ['1.234.567', 1234567], ['1.000.000.000', 1000000000], ['1234', 1234], ['0', 0], ['', 0]]) assert.equal(parseAmount(text), expected);
for (const text of ['-1234', '1,234', '1.5', '12.34', '1e6', '1.000.000.001', 'abc']) assert.throws(() => parseAmount(text));
// Synthetic amounts keep personal balances out of the test source.
state.cards.forEach((card, i) => { card.balance = [40000000, 20000000, 30000000, 10000000][i]; });
state.cards[0].firstMinimum = 2000000; state.cards[1].firstMinimum = 1040000; state.cards[3].firstMinimum = 500000;
validateState(state);
const first = allocate(state, state.cards.map(c => c.balance), 0);
assert.deepEqual(first.rows.map(r => r.interest), [1120000, 633333, 1125000, 375000]);
assert.deepEqual(first.rows.map(r => r.planned), [2000000, 1040000, 2500000, 1460000]);
const twoCards = emptyState();
twoCards.cards.forEach((card, index) => Object.assign(card, { balance: index < 2 ? 10000000 : 0, rateValue: 0, minRate: null, fixedMinimum: index < 2 ? 2000000 : 0, firstMinimum: null, priority: index + 1 }));
for (const [budget, expected] of [[4000000, [2000000, 2000000, 0, 0]], [5000000, [3000000, 2000000, 0, 0]], [3000000, [2000000, 1000000, 0, 0]], [1000000, [1000000, 0, 0, 0]]]) {
  twoCards.settings.monthlyBudget = budget;
  const allocation = allocate(twoCards, twoCards.cards.map(card => card.balance), 1);
  assert.deepEqual(allocation.rows.map(row => row.planned), expected, `Priority minimums and surplus for a budget of ${budget}`);
  assert.equal(allocation.shortfall, Math.max(0, 4000000 - budget));
}
twoCards.settings.monthlyBudget = 3000000;
[twoCards.cards[0].priority, twoCards.cards[1].priority] = [2, 1];
assert.deepEqual(allocate(twoCards, twoCards.cards.map(card => card.balance), 1).rows.map(row => row.planned), [1000000, 2000000, 0, 0], 'A shortage follows configured priority, not card display order');
[twoCards.cards[0].priority, twoCards.cards[1].priority] = [1, 2];
twoCards.settings.monthlyBudget = 5000000;
twoCards.cards[0].balance = 2500000;
assert.deepEqual(allocate(twoCards, twoCards.cards.map(card => card.balance), 1).rows.map(row => row.planned), [2500000, 2500000, 0, 0], 'Surplus rolls to the next card without overpaying the first');
const baseline = schedule(state, { baseline: true, today: '2027-01-05' });
assert.ok(baseline.months.length > 0 && baseline.months.length < 50);
assert.equal(baseline.months.at(-1).totalBalance, 0);
assert.deepEqual(baseline.months[0].rows.map(r => r.closing), [39120000, 19593333, 28625000, 8915000]);
assert.equal(baseline.months.reduce((sum, m) => sum + m.totalPaid, 0), 100000000 + baseline.interest, 'Principal plus interest equals total paid');
for (const month of baseline.months) {
  assert.ok(month.rows.every(row => row.closing >= 0 && row.planned >= row.minimum && Number.isSafeInteger(row.interest)));
  assert.ok(month.totalPaid <= state.settings.monthlyBudget);
}
const payment = { id: 'test', cardId: 'msb', date: '2027-01-05', amount: 5000000, note: '<3' };
const actual = { ...state, payments: [payment] };
const revised = schedule(actual, { today: '2027-02-01' });
assert.equal(revised.months[0].rows[3].applied, payment.amount);
assert.equal(revised.months[0].rows[0].applied, 0, 'Missed past payments are not treated as paid');
assert.notEqual(revised.interest, baseline.interest);
assert.ok(schedule(actual, { today: '2027-01-05' }).months[0].rows[3].applied === payment.amount, 'Actual overpayment replaces, not adds to, the forecast allocation');
const lowBudget = structuredClone(state); lowBudget.settings.monthlyBudget = 1000;
assert.ok(allocate(lowBudget, lowBudget.cards.map(c => c.balance), 0).shortfall > 0);
const paid = structuredClone(state); paid.cards.forEach(c => { c.balance = 0; });
assert.equal(schedule(paid, { baseline: true }).months.length, 0);
const overpaid = { ...paid, payments: [{ ...payment, amount: 100 }] };
assert.equal(schedule(overpaid, { today: '2027-02-01' }).months[0].totalCredit, 100);
assert.equal(dueDate('2027-02', 31), '2027-02-28');
assert.equal(dueDate('2028-02', 31), '2028-02-29');
assert.equal(addMonth('2027-12'), '2028-01');
const migrated = normalizeState(structuredClone(state));
assert.deepEqual(migrated.actualOverrides, []);
assert.deepEqual(migrated.interestOverrides, []);
assert.deepEqual(migrated.openingAdditions, [], 'Existing saved records do not require migration');
assert.equal(migrated.baseline.settings.monthlyBudget, 7000000);
const immutablePlan = JSON.stringify(originalPlan(migrated));
const fixedPlan = originalPlan(migrated);
assert.ok(fixedPlan.paidOff && fixedPlan.months.at(-2).totalBalance > 0, 'Stop precisely at the first payoff period');
for (const [index, month] of fixedPlan.months.entries()) {
  assert.equal(month.totalPaid, Math.min(7000000, month.rows.reduce((n, r) => n + r.opening + r.interest, 0)), 'Spend 7 million unless this is the final partial payment');
  assert.ok(month.rows.every(r => r.planned >= r.minimum), 'Every card minimum is funded before any extra');
  const extra = month.rows.filter(r => r.planned > r.minimum).sort((a, b) => b.card.priority - a.card.priority)[0];
  if (extra) assert.ok(month.rows.filter(r => r.card.priority < extra.card.priority).every(r => r.closing === 0), `Priority debt is fully paid before the next extra at period ${index + 1}`);
}
const oldBudget = structuredClone(migrated);
oldBudget.settings.monthlyBudget = oldBudget.baseline.settings.monthlyBudget = 9000000;
const largerPlan = originalPlan(oldBudget);
assert.ok(largerPlan.months.length < fixedPlan.months.length, 'Changing the budget recalculates the payoff period');
assert.equal(largerPlan.months[0].totalPaid, 9000000);
assert.equal(normalizeState(oldBudget).baseline.settings.monthlyBudget, 9000000, 'Saved budgets are preserved');
const budgetOnly = structuredClone(migrated);
budgetOnly.settings.monthlyBudget = 9000000;
assert.deepEqual(originalPlan(budgetOnly), largerPlan, 'Current budget applies without requiring a new baseline');
assert.deepEqual(normalizeState(budgetOnly).baseline.cards, migrated.baseline.cards, 'Changing budget preserves starting card balances and rules');
const lateEntry = structuredClone(migrated);
lateEntry.actualOverrides.push({ month: '2040-01', cardId: 'msb', amount: 100 });
assert.equal(actualSchedule(lateEntry, { today: '2041-01-01' }).months.length, fixedPlan.months.length, 'Neither today nor late records extend the planned payoff horizon');
assert.equal(lateEntry.actualOverrides.length, 1, 'Out-of-horizon records are retained');
const insufficient = structuredClone(migrated);
insufficient.cards.forEach(c => { c.firstMinimum = 3000000; });
insufficient.baseline = { settings: insufficient.settings, cards: insufficient.cards };
const shortage = originalPlan(insufficient);
assert.equal(shortage.minimumShortfall, 5000000);
assert.equal(shortage.months[0].totalPaid, 7000000, 'A shortage must never silently spend above the budget');
assert.deepEqual(shortage.months[0].rows.map(row => row.planned), [0, 1000000, 3000000, 3000000], 'All four card minimums are funded in priority order when the budget is insufficient');
const unrecorded = actualSchedule(migrated, { today: '2027-01-05' });
assert.equal(unrecorded.months[0].totalActual, 0);
assert.equal(unrecorded.months[0].totalBalance, 100000000 + unrecorded.months[0].totalInterest, 'Actual ledger does not silently apply planned payments');
for (let index = 1; index < unrecorded.months.length; index++) {
  assert.deepEqual(unrecorded.months[index].rows.map(r => r.opening), unrecorded.months[index - 1].rows.map(r => r.closing));
  assert.deepEqual(unrecorded.months[index].rows.map(r => r.interest), fixedPlan.months[index].rows.map(r => r.interest), 'Unedited interest defaults to the planned amount even when actual balances differ');
  assert.equal(unrecorded.months[index].originalInterest, fixedPlan.months[index].totalInterest);
}
const edited = structuredClone(migrated);
const spending = structuredClone(migrated);
spending.openingAdditions = [
  { month: '2027-02', cardId: 'tpbank', amount: 1000000 },
  { month: '2027-02', cardId: 'msb', amount: 500000 },
  { month: '2027-03', cardId: 'tpbank', amount: 2000000 }
];
validateState(spending);
const spent = actualSchedule(spending);
assert.equal(spent.months[1].rows[0].opening, spent.months[0].rows[0].closing + 1000000);
assert.equal(spent.months[1].rows[0].carriedOpening, spent.months[0].rows[0].closing);
assert.equal(spent.months[1].totalOpeningAddition, 1500000);
assert.equal(spent.months[1].totalOpening, spent.months[0].totalBalance + 1500000);
assert.equal(spent.months[2].rows[0].opening, spent.months[1].rows[0].closing + 2000000);
assert.equal(spent.months[3].rows[0].opening, spent.months[2].rows[0].closing, 'An addition is carried forward, never reapplied in later periods');
assert.deepEqual(spent.months[0], unrecorded.months[0], 'An opening edit does not change preceding periods');
for (const month of spent.months.slice(1)) {
  for (const row of month.rows) assert.equal(row.interest, Math.round(row.opening * row.card.rateValue / 100 / (row.card.rateType === 'yearly' ? 12 : 1)), 'After an opening edit, interest follows actual opening debt');
}
const spendingPlan = originalPlan(spending);
assert.deepEqual(spendingPlan.months[0], fixedPlan.months[0]);
assert.deepEqual(spendingPlan.months[1].rows.map(row => row.opening), spent.months[1].rows.map(row => row.opening), 'Revised allocation starts from actual debt, not the old planned balance');
assert.ok(spent.months.length > unrecorded.months.length, 'New debt can extend the payoff horizon');
assert.ok(spendingPlan.paidOff);
assert.equal(spendingPlan.months.at(-1).totalBalance, 0);
assert.ok(spendingPlan.months.every(month => month.totalPaid <= spending.settings.monthlyBudget));
assert.equal(spent.months[1].rows[0].systemInterest, 1179360);
spending.interestOverrides.push({ month: '2027-02', cardId: 'tpbank', amount: 12345 }, { month: '2027-03', cardId: 'msb', amount: 0 });
const manualSpending = actualSchedule(spending);
assert.equal(manualSpending.months[1].rows[0].interest, 12345, 'Replanning retains a manually entered interest amount');
assert.equal(manualSpending.months[1].rows[0].systemInterest, 1179360, 'Reset targets the new calculated interest');
assert.equal(manualSpending.months[2].rows[3].interest, 0, 'Explicit zero interest survives recalculation');
spending.interestOverrides = [];
spending.actualOverrides.push({ month: '2027-01', cardId: 'tpbank', amount: 9000000 });
const repaidAndSpent = actualSchedule(spending);
assert.equal(repaidAndSpent.months[1].rows[0].opening, spent.months[1].rows[0].opening - 9000000, 'Editing the preceding payment updates the carry-forward while retaining the addition');
spending.openingAdditions = spending.openingAdditions.filter(entry => entry.month !== '2027-02');
assert.equal(actualSchedule(spending).months[1].totalOpening, actualSchedule(spending).months[0].totalBalance, 'Reset restores exactly the preceding actual closing balance');
edited.payments.push(payment);
edited.actualOverrides = [{ month: '2027-01', cardId: 'msb', amount: 3000000 }];
edited.interestOverrides = [{ month: '2027-01', cardId: 'tpbank', amount: 12345 }];
validateState(edited);
const changed = actualSchedule(edited, { today: '2027-01-05' });
assert.equal(changed.months[0].totalActual, 3000000, 'Inline monthly total overrides the historical sum without deleting the transactions');
assert.equal(edited.payments.length, 1);
assert.equal(changed.months[0].rows[0].interest, 12345);
assert.equal(changed.months[0].rows[0].systemInterest, 1120000);
assert.equal(changed.months[0].rows[0].closing, 40012345);
assert.equal(changed.months[1].rows[0].opening, 40012345);
assert.equal(changed.months[1].rows[0].systemInterest, fixedPlan.months[1].rows[0].interest, 'Editing interest in one period does not change later planned interest defaults');
assert.equal(changed.months[0].rows[0].originalInterest, 1120000, 'Manual interest does not replace its planned comparison');
assert.equal(JSON.stringify(originalPlan(edited)), immutablePlan, 'Actual and interest edits never rewrite the original plan');
edited.interestOverrides = [];
assert.equal(actualSchedule(edited).months[0].rows[0].interest, 1120000, 'Reset returns to automatic interest');
edited.actualOverrides[0].amount = 0;
assert.equal(paidFor(edited, '2027-01', 'msb'), 0, 'Explicit zero overrides an older transaction total');
edited.interestOverrides = [{ month: '2027-01', cardId: 'msb', amount: 0 }];
assert.equal(actualSchedule(edited).months[0].rows[3].interest, 0);
edited.settings.monthlyBudget = 9000000;
const newBudget = actualSchedule(edited);
assert.equal(newBudget.months[1].rows[0].interest, originalPlan(edited).months[1].rows[0].interest, 'Budget edits recalculate unedited interest defaults');
assert.equal(newBudget.months[0].rows[3].interest, 0, 'Explicit zero remains a manual override when budget changes');
edited.settings.monthlyBudget = 7000000;
edited.cards[0].balance = 45000000;
assert.equal(originalPlan(edited).months[0].rows[0].opening, 45000000, 'Editing period 1 opening also recalculates its plan');
assert.equal(actualSchedule(edited).months[0].rows[0].systemInterest, 1260000);
assert.equal(edited.baseline.cards[0].balance, 40000000, 'The original snapshot is retained separately');

const simple = normalizeState(emptyState());
simple.cards.forEach((card, index) => Object.assign(card, { balance: index ? 0 : 6000000, rateValue: 0, minRate: null, fixedMinimum: 0, firstMinimum: null }));
simple.settings.monthlyBudget = 2000000;
simple.baseline = { settings: structuredClone(simple.settings), cards: structuredClone(simple.cards) };
assert.equal(originalPlan(simple).months.length, 3);
simple.actualOverrides.push({ month: '2027-01', cardId: 'tpbank', amount: 2000000 });
simple.openingAdditions.push({ month: '2027-02', cardId: 'tpbank', amount: 3000000 });
const simplePlan = originalPlan(simple);
assert.equal(simplePlan.months.length, 5);
assert.equal(simplePlan.months[1].rows[0].opening, 7000000);
assert.equal(simplePlan.months.at(-1).totalPaid, 1000000, 'The new final period pays only its remaining debt');
for (const month of simplePlan.months.slice(1)) simple.actualOverrides.push({ month: month.month, cardId: 'tpbank', amount: month.totalPaid });
simple.openingAdditions.push({ month: '2027-08', cardId: 'tpbank', amount: 2000000 });
assert.equal(originalPlan(simple).months.length, 8, 'Future spending is included even after an earlier payoff');
assert.equal(originalPlan(simple).months[5].totalBalance, 0);
assert.equal(originalPlan(simple).months[7].totalPaid, 2000000);
simple.settings.monthlyBudget = 1;
const limited = originalPlan(simple);
assert.equal(limited.months.length, 600);
assert.equal(limited.paidOff, false, 'An infeasible revised plan reports the 600-period limit');
const cleared = structuredClone(migrated);
cleared.openingAdditions = [{ month: '2027-02', cardId: 'tpbank', amount: 0 }];
assert.equal(JSON.stringify(originalPlan(cleared)), immutablePlan, 'Clearing the additions restores the original projection exactly');
for (const bad of [
  { ...migrated, openingAdditions: [{ month: '2027-01', cardId: 'tpbank', amount: 1 }] },
  { ...migrated, openingAdditions: [{ month: '2027-02', cardId: 'tpbank', amount: -1 }] },
  { ...migrated, openingAdditions: [{ month: '2027-02', cardId: 'tpbank', amount: 1.5 }] },
  { ...migrated, openingAdditions: [{ month: '2027-02', cardId: 'missing', amount: 1 }] },
  { ...migrated, openingAdditions: [{ month: '2027-02', cardId: 'tpbank', amount: 1 }, { month: '2027-02', cardId: 'tpbank', amount: 2 }] },
  { ...migrated, interestOverrides: [{ month: '2027-01', cardId: 'msb', amount: -1 }] },
  { ...migrated, actualOverrides: [{ month: '2026-12', cardId: 'msb', amount: 1 }] },
  { ...migrated, actualOverrides: [{ month: '2027-01', cardId: 'missing', amount: 1 }] },
  { ...migrated, actualOverrides: [{ month: '2027-01', cardId: 'msb', amount: 1.5 }] },
  { ...migrated, baseline: null },
  { ...migrated, actualOverrides: [{ month: '2027-01', cardId: 'msb', amount: 1 }, { month: '2027-01', cardId: 'msb', amount: 2 }] }
]) assert.throws(() => validateState(bad));
for (const invalid of [{ ...state, payments: [{ ...payment, amount: -1 }] }, { ...state, payments: [{ ...payment, date: '2027-02-30' }] }, { ...state, payments: [{ ...payment, cardId: 'other' }] }, { ...state, version: 2 }]) assert.throws(() => validateState(invalid));
const publicJs = await readFile('apps/debt/model.js', 'utf8');
assert.ok(!publicJs.includes('42302871'), 'No personal initial debt in shipped application');
const privatePlan = await readFile('private/debt-initial.json', 'utf8').catch(() => null);
if (privatePlan) {
  const local = schedule(validateState(JSON.parse(privatePlan)), { baseline: true });
  assert.equal(local.months.length, 26);
  assert.equal(local.months.at(-1).month, '2029-02');
  assert.ok(Math.abs(local.interest - 56600000) < 56600000 * .02);
}
console.log('PASS: allocation, first statement, rounding, 26-month projection, actual vs plan, missed payments, shortage, overpayment, date validation and private defaults.');
