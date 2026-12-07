export const KEY = 'td-debt:v1';
export const money = value => new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 }).format(value);
const amountFormatter = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 });
export const amountText = value => amountFormatter.format(value);
export function parseAmount(value) {
  const text = String(value).trim();
  if (text && !/^(?:\d+|\d{1,3}(?:\.\d{3})+)$/.test(text)) throw Error('Nhập số tiền nguyên, ví dụ 1.234.');
  const amount = Number(text.replace(/\./g, ''));
  if (!Number.isSafeInteger(amount) || amount < 0 || amount > 1000000000) throw Error('Nhập số tiền từ 0 đến 1.000.000.000.');
  return amount;
}
export const dateKey = (date = new Date()) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
export const addMonth = (month, count = 1) => { const [year, m] = month.split('-').map(Number); const date = new Date(year, m - 1 + count, 1); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`; };
export const monthLabel = month => `Tháng ${Number(month.slice(5))}/${month.slice(0, 4)}`;
export const isDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && dateKey(new Date(value + 'T12:00:00')) === value;
export const isMonth = value => typeof value === 'string' && /^20\d{2}-(0[1-9]|1[0-2])$/.test(value);
export function emptyState() {
  return { version: 1, settings: { startMonth: '2027-01', monthlyBudget: 7000000, salary: 13000000, payday: 5 }, payments: [], cards: [
    { id: 'tpbank', name: 'TPBank EVO', last4: '', balance: 0, rateType: 'monthly', rateValue: 2.8, minRate: 5, fixedMinimum: 0, dueDay: 5, firstMinimum: null, priority: 4 },
    { id: 'uob', name: 'UOB Mastercard', last4: '', balance: 0, rateType: 'yearly', rateValue: 38, minRate: 5.2, fixedMinimum: 0, dueDay: 2, firstMinimum: null, priority: 3 },
    { id: 'lio', name: 'LioBank Visa', last4: '', balance: 0, rateType: 'yearly', rateValue: 45, minRate: null, fixedMinimum: 2500000, dueDay: null, firstMinimum: null, priority: 2 },
    { id: 'msb', name: 'MSB mDigi', last4: '', balance: 0, rateType: 'monthly', rateValue: 3.75, minRate: 5, fixedMinimum: 0, dueDay: 5, firstMinimum: null, priority: 1 }
  ] };
}
export function validateState(state) {
  const integer = (n, min = 0, max = 1000000000) => Number.isSafeInteger(n) && n >= min && n <= max;
  if (!state || state.version !== 1 || !state.settings || !isMonth(state.settings.startMonth) || !integer(state.settings.monthlyBudget, 1) || !integer(state.settings.salary) || !integer(state.settings.payday, 1, 31)) throw Error('Cài đặt kế hoạch không hợp lệ.');
  if (!Array.isArray(state.cards) || state.cards.length !== 4 || new Set(state.cards.map(c => c.id)).size !== 4) throw Error('Cần đủ 4 thẻ với mã riêng biệt.');
  for (const c of state.cards) if (!/^[a-z0-9-]{1,30}$/.test(c.id) || typeof c.name !== 'string' || !c.name.trim() || c.name.length > 80 || typeof c.last4 !== 'string' || !/^(\d{4})?$/.test(c.last4) || !integer(c.balance) || !['monthly', 'yearly'].includes(c.rateType) || !Number.isFinite(c.rateValue) || c.rateValue < 0 || c.rateValue > 100 || !(c.minRate === null || (Number.isFinite(c.minRate) && c.minRate >= 0 && c.minRate <= 100)) || !integer(c.fixedMinimum) || !(c.dueDay === null || integer(c.dueDay, 1, 31)) || !(c.firstMinimum === null || integer(c.firstMinimum)) || !integer(c.priority, 1, 4)) throw Error('Thông tin thẻ không hợp lệ.');
  if (new Set(state.cards.map(c => c.priority)).size !== 4) throw Error('Thứ tự ưu tiên cần là 1, 2, 3, 4 và không trùng nhau.');
  if (!Array.isArray(state.payments) || state.payments.length > 50000 || new Set(state.payments.map(p => p.id)).size !== state.payments.length) throw Error('Lịch sử thanh toán không hợp lệ.');
  for (const p of state.payments) if (typeof p.id !== 'string' || p.id.length > 80 || !state.cards.some(c => c.id === p.cardId) || !isDate(p.date) || p.date.slice(0, 7) < state.settings.startMonth || !integer(p.amount, 1) || typeof p.note !== 'string' || p.note.length > 250) throw Error('Khoản thanh toán không hợp lệ.');
  for (const field of ['actualOverrides', 'interestOverrides']) {
    const entries = state[field];
    if (entries === undefined) continue;
    if (!Array.isArray(entries) || entries.length > 50000 || new Set(entries.map(e => `${e.month}:${e.cardId}`)).size !== entries.length) throw Error('Điều chỉnh theo kỳ không hợp lệ.');
    for (const entry of entries) if (!isMonth(entry.month) || entry.month < state.settings.startMonth || !state.cards.some(c => c.id === entry.cardId) || !integer(entry.amount)) throw Error('Số tiền điều chỉnh không hợp lệ.');
  }
  if (state.baseline !== undefined) {
    validateState({ version: 1, settings: state.baseline?.settings, cards: state.baseline?.cards, payments: [] });
    if (!state.cards.every(c => state.baseline.cards.some(b => b.id === c.id))) throw Error('Kế hoạch gốc không khớp danh sách thẻ.');
  }
  return state;
}
export const captureBaseline = state => ({ settings: structuredClone(state.settings), cards: structuredClone(state.cards) });
export function normalizeState(state) {
  validateState(state);
  const baseline = state.baseline ?? captureBaseline(state);
  return { ...state, actualOverrides: state.actualOverrides ?? [], interestOverrides: state.interestOverrides ?? [], baseline: { ...baseline, settings: { ...baseline.settings, monthlyBudget: state.settings.monthlyBudget } } };
}
export function paidFor(state, month, cardId) {
  if (!cardId) return state.cards.reduce((sum, card) => sum + paidFor(state, month, card.id), 0);
  const override = state.actualOverrides?.find(e => e.month === month && e.cardId === cardId);
  return override ? override.amount : state.payments.filter(p => p.date.slice(0, 7) === month && p.cardId === cardId).reduce((sum, p) => sum + p.amount, 0);
}
export function allocate(state, balances, index, { month, plannedRows } = {}) {
  const rows = state.cards.map((card, i) => {
    const systemInterest = plannedRows?.find(row => row.card.id === card.id)?.interest ?? Math.round(balances[i] * card.rateValue / 100 / (card.rateType === 'yearly' ? 12 : 1));
    const override = month ? state.interestOverrides?.find(e => e.month === month && e.cardId === card.id) : undefined;
    const interest = override ? override.amount : systemInterest;
    const available = balances[i] + interest;
    const minimum = available === 0 ? 0 : Math.min(available, index === 0 && card.firstMinimum !== null ? card.firstMinimum : card.minRate === null ? card.fixedMinimum : Math.round(balances[i] * card.minRate / 100));
    return { card, opening: balances[i], interest, systemInterest, overridden: !!override, minimum, planned: minimum, closing: available };
  });
  const shortfall = Math.max(0, rows.reduce((sum, row) => sum + row.minimum, 0) - state.settings.monthlyBudget);
  // An insufficient budget cannot satisfy all minimums. Keep the budget cap,
  // reserve a proportional share for every card, and report the shortage.
  if (shortfall) {
    const minimumTotal = rows.reduce((sum, row) => sum + row.minimum, 0);
    rows.forEach(row => { row.planned = Math.floor(row.minimum / minimumTotal * state.settings.monthlyBudget); });
    let remainder = state.settings.monthlyBudget - rows.reduce((sum, row) => sum + row.planned, 0);
    for (const row of [...rows].sort((a, b) => a.card.priority - b.card.priority)) {
      if (remainder && row.planned < row.minimum) { row.planned++; remainder--; }
    }
    return { rows, shortfall };
  }
  let remaining = Math.max(0, state.settings.monthlyBudget - rows.reduce((sum, row) => sum + row.planned, 0));
  for (const row of [...rows].sort((a, b) => a.card.priority - b.card.priority)) { const extra = Math.min(remaining, row.closing - row.planned); row.planned += extra; remaining -= extra; }
  return { rows, shortfall };
}
export function schedule(state, { today = dateKey(), baseline = false } = {}) {
  let balances = state.cards.map(c => c.balance);
  const result = [];
  const lastRecorded = state.payments.reduce((last, p) => p.date.slice(0, 7) > last ? p.date.slice(0, 7) : last, state.settings.startMonth);
  for (let index = 0; index < 600; index++) {
    const month = addMonth(state.settings.startMonth, index);
    if (!balances.some(n => n > 0) && (baseline || month > lastRecorded)) break;
    const { rows, shortfall } = allocate(state, balances, index);
    let totalPaid = 0, totalInterest = 0, totalCredit = 0;
    for (const row of rows) {
      row.actual = paidFor(state, month, row.card.id);
      row.applied = !baseline && month < today.slice(0, 7) ? row.actual : !baseline ? Math.max(row.actual, row.planned) : row.planned;
      row.credit = Math.max(0, row.applied - row.opening - row.interest);
      row.closing = Math.max(0, row.opening + row.interest - row.applied);
      totalPaid += Math.min(row.applied, row.opening + row.interest); totalInterest += row.interest; totalCredit += row.credit;
    }
    balances = rows.map(row => row.closing);
    result.push({ month, rows, shortfall, totalPaid, totalInterest, totalCredit, totalBalance: balances.reduce((a, b) => a + b, 0) });
    if (balances.some(n => !Number.isSafeInteger(n) || n > 1e15)) break;
  }
  return { months: result, paidOff: result.length > 0 && result.at(-1).totalBalance === 0, interest: result.reduce((sum, m) => sum + m.totalInterest, 0) };
}
export function dueDate(month, day) { if (!day) return null; const [y, m] = month.split('-').map(Number); return `${month}-${String(Math.min(day, new Date(y, m, 0).getDate())).padStart(2, '0')}`; }

export function originalPlan(state) {
  const plan = state.baseline ?? captureBaseline(state);
  const result = schedule({ version: 1, ...plan, settings: { ...plan.settings, monthlyBudget: state.settings.monthlyBudget }, payments: [] }, { baseline: true });
  return { ...result, minimumShortfall: Math.max(0, ...result.months.map(month => month.shortfall)) };
}
// Actual ledger: never substitute a planned payment for a recorded payment.
export function actualSchedule(state) {
  const baseline = originalPlan(state);
  const count = baseline.months.length;
  let balances = state.cards.map(c => c.balance);
  const months = [];
  for (let index = 0; index < count; index++) {
    const month = addMonth(state.settings.startMonth, index);
    const original = baseline.months.find(m => m.month === month);
    const { rows, shortfall } = allocate(state, balances, index, { month, plannedRows: original?.rows });
    for (const row of rows) {
      row.actual = paidFor(state, month, row.card.id);
      row.credit = Math.max(0, row.actual - row.opening - row.interest);
      row.closing = Math.max(0, row.opening + row.interest - row.actual);
      const reference = original?.rows.find(r => r.card.id === row.card.id);
      row.originalPlanned = reference?.planned ?? null;
      row.originalInterest = reference?.interest ?? null;
      row.originalClosing = reference?.closing ?? null;
    }
    const sum = field => rows.reduce((value, row) => value + row[field], 0);
    months.push({ month, index: index + 1, rows, shortfall, totalOpening: sum('opening'), totalInterest: sum('interest'), totalActual: sum('actual'), totalBalance: sum('closing'), totalCredit: sum('credit'), originalPlanned: original ? original.rows.reduce((value, row) => value + row.planned, 0) : null, originalInterest: original?.totalInterest ?? null, originalClosing: original?.totalBalance ?? null });
    balances = rows.map(row => row.closing);
    if (balances.some(n => !Number.isSafeInteger(n) || n > 1e15)) break;
  }
  return { months, baseline };
}
