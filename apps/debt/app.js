import { KEY, money, amountText, parseAmount, dateKey, emptyState, validateState, normalizeState, captureBaseline, actualSchedule } from './model.js';
import { request } from './cloud.js';

const icons = {
  cards: '<rect x="2" y="4" width="20" height="16" rx="3"/><path d="M2 10h20M6 15h4"/>',
  down: '<path d="m7 10 5 5 5-5"/>',
  undo: '<path d="M3 10h11a6 6 0 0 1 0 12M3 10l5-5M3 10l5 5"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',
  upload: '<path d="M12 16V4m-5 5 5-5 5 5M4 16v5h16v-5"/>',
  reset: '<path d="M3 11a9 9 0 1 1 2 7M3 4v7h7"/>',
  trendUp: '<path d="m3 17 6-6 4 4 8-10m-7 0h7v7"/>',
  trendDown: '<path d="m3 7 6 6 4-4 8 10m-7 0h7v-7"/>',
  star: '<path d="m12 2.5 2.9 5.9 6.5.9-4.7 4.6 1.1 6.5-5.8-3.1-5.8 3.1 1.1-6.5-4.7-4.6 6.5-.9Z"/>',
  loading: '<circle cx="12" cy="12" r="9" opacity=".25"/><path d="M12 3a9 9 0 0 1 9 9"/>'
};
const icon = name => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${icons[name] || icons.cards}</svg>`;
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const monthText = month => month.slice(5) + '/' + month.slice(0, 4);
const sum = (rows, field) => rows.reduce((value, row) => value + row[field], 0);
const logos = { tpbank: 'tpbank.png', uob: 'uob.svg', lio: 'lio.svg', msb: 'msb.svg' };
const bankNames = { tpbank: 'TPBank', uob: 'UOB', lio: 'LioBank', msb: 'MSB' };
const view = document.getElementById('view');
const settingsDialog = document.getElementById('settings-dialog');
let state = emptyState(), hasData = false, storageBroken = false, storageRevision = null;
try {
  storageRevision = localStorage.getItem(KEY);
  if (storageRevision) { state = normalizeState(JSON.parse(storageRevision)); hasData = true; }
} catch { storageBroken = true; }
const legacyState = hasData ? structuredClone(state) : null;
let mode = 'loading', user = null, remoteRevision = 0, pendingMigration = false, bootError = '', saving = false, loadingData = false;
let selectedYear = 'all', mobileMetric = 'actual', editing = null, confirmAction = null, noticeTimer;
const mobileMetrics = { opening: 'Đầu kỳ', interest: 'Lãi', actual: 'Khoản trả', closing: 'Cuối kỳ' };
const moneyColumns = ['opening', 'interest', 'payment', 'closing'];
const pinnedMonths = new Set();
const openMonths = new Set();
const groupTimers = new WeakMap();
let pointer = null;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
let settingsTab = 'general';
const closingDialogs = new WeakMap();

function openDialog(dialog) {
  if (dialog.open) return;
  dialog.classList.remove('is-closing'); dialog.showModal();
}
function closeDialog(dialog) {
  if (saving) return Promise.resolve();
  if (!dialog.open) return Promise.resolve();
  if (closingDialogs.has(dialog)) return closingDialogs.get(dialog);
  dialog.classList.add('is-closing');
  const finished = Promise.allSettled(dialog.getAnimations().map(animation => animation.finished)).then(() => {
    dialog.close(); dialog.classList.remove('is-closing'); closingDialogs.delete(dialog);
  });
  closingDialogs.set(dialog, finished);
  return finished;
}
for (const dialog of document.querySelectorAll('dialog')) {
  let pressedOutside = false;
  const outside = event => { const box = dialog.getBoundingClientRect(); return event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom; };
  dialog.addEventListener('pointerdown', event => { pressedOutside = event.target === dialog && outside(event); });
  dialog.addEventListener('pointerup', event => {
    if (pressedOutside && event.target === dialog && outside(event)) closeDialog(dialog);
    pressedOutside = false;
  });
  dialog.addEventListener('cancel', event => { event.preventDefault(); closeDialog(dialog); });
  dialog.addEventListener('close', () => { if (dialog.id === 'confirm-dialog') confirmAction = null; });
}

function formatCurrencyField(input, strict = false) {
  const raw = input.value, caret = input.selectionStart ?? raw.length;
  input.setCustomValidity('');
  if (!raw.trim()) return;
  try {
    const amount = parseAmount(strict ? raw : raw.replace(/\./g, ''));
    if (amount < Number(input.dataset.moneyMin || 0)) throw Error('Số tiền tối thiểu là ' + amountText(Number(input.dataset.moneyMin)) + '.');
    const removedZeros = raw.replace(/\D/g, '').length - String(amount).length;
    const digitsBefore = Math.max(0, raw.slice(0, caret).replace(/\D/g, '').length - removedZeros);
    input.value = amountText(amount);
    if (document.activeElement === input) {
      let position = 0, digits = 0;
      while (position < input.value.length && digits < digitsBefore) { if (/\d/.test(input.value[position])) digits++; position++; }
      input.setSelectionRange(position, position);
    }
  } catch (error) { input.setCustomValidity(error.message); }
}
document.addEventListener('focusin', event => {
  const input = event.target.closest('input[data-money]');
  if (input?.value === '0') { input.value = ''; input.dataset.focusZero = 'true'; input.setCustomValidity(''); }
});
document.addEventListener('beforeinput', event => {
  const input = event.target.closest('input[data-money]'); if (!input || event.isComposing) return;
  delete input.dataset.focusZero;
  if (event.inputType === 'insertText' && event.data && !/^\d+$/.test(event.data)) { event.preventDefault(); return; }
  const caret = input.selectionStart;
  if (caret !== input.selectionEnd) return;
  if (event.inputType === 'deleteContentBackward' && input.value[caret - 1] === '.') {
    event.preventDefault(); input.value = input.value.slice(0, caret - 2) + input.value.slice(caret); input.setSelectionRange(caret - 2, caret - 2); formatCurrencyField(input);
  } else if (event.inputType === 'deleteContentForward' && input.value[caret] === '.') {
    event.preventDefault(); input.value = input.value.slice(0, caret) + input.value.slice(caret + 2); input.setSelectionRange(caret, caret); formatCurrencyField(input);
  }
});
document.addEventListener('input', event => {
  const input = event.target.closest('input[data-money]');
  if (input && !event.isComposing) { delete input.dataset.focusZero; formatCurrencyField(input, ['insertFromPaste', 'insertFromDrop'].includes(event.inputType)); }
});
document.addEventListener('focusout', event => {
  const input = event.target.closest('input[data-money]'); if (!input) return;
  if (!input.value && (input.dataset.focusZero || input.hasAttribute('data-empty-zero') || (input.required && input.dataset.moneyMin === '0'))) input.value = '0';
  delete input.dataset.focusZero; formatCurrencyField(input, true);
});

function notify(text, error = false) {
  const node = document.getElementById('notice');
  clearTimeout(noticeTimer); node.textContent = text; node.dataset.error = error; node.hidden = false;
  noticeTimer = setTimeout(() => { node.hidden = true; }, 5000);
}
async function commit(next) {
  if (next !== null) next = normalizeState(next);
  if (saving) throw Error('Đang lưu. Vui lòng chờ.');
  if (!['local', 'cloud'].includes(mode) || (mode === 'cloud' && !user)) throw Error('Đăng nhập trước khi lưu.');
  saving = true; view.inert = true; settingsDialog.inert = true; view.setAttribute('aria-busy', 'true');
  try {
    if (mode === 'cloud') {
      const result = await request('state', { method: 'PUT', body: { data: next, revision: remoteRevision } });
      remoteRevision = result.revision;
    } else {
      try {
        if (localStorage.getItem(KEY) !== storageRevision) throw Error('STALE');
        const serialized = next === null ? null : JSON.stringify(next);
        if (serialized === null) localStorage.removeItem(KEY); else localStorage.setItem(KEY, serialized);
        storageRevision = serialized;
      } catch (error) {
        throw Error(error.message === 'STALE' ? 'Dữ liệu đã đổi ở tab khác. Tải lại trước khi lưu.' : 'Chưa lưu được trên thiết bị. Kiểm tra dung lượng trình duyệt.');
      }
    }
    state = next ?? emptyState(); hasData = next !== null; storageBroken = false;
  } finally {
    saving = false; view.inert = false; settingsDialog.inert = false; view.removeAttribute('aria-busy');
  }
}
function confirm(text, action) {
  confirmAction = action; document.getElementById('confirm-text').textContent = text;
  openDialog(document.getElementById('confirm-dialog'));
}
function bank(card) {
  const mark = logos[card.id] ? `<img src="./assets/banks/${logos[card.id]}?v=2" alt="" width="60" height="28" decoding="async" />` : esc(card.name.slice(0, 2));
  return `<div class="bank"><span class="bank-mark" data-bank="${esc(card.id)}">${mark}</span><div><strong>${esc(card.name)}</strong>${card.last4 ? `<small>•••• ${esc(card.last4)}</small>` : ''}</div></div>`;
}
function comparison(actual, planned, month) {
  if (planned === null) return '';
  const difference = actual - planned;
  const future = month > dateKey().slice(0, 7) && !state.payments.some(p => p.date.startsWith(month)) && !state.actualOverrides.some(e => e.month === month) && !state.interestOverrides.some(e => e.month === month) && !state.openingAdditions.some(e => e.month === month);
  const percent = planned > 0 ? `${difference > 0 ? '+' : '−'}${(Math.abs(difference) / planned * 100).toFixed(1)}%` : '—';
  const delta = difference && !future ? `<span class="difference ${difference > 0 ? 'positive' : 'negative'}" title="Chênh lệch ${difference > 0 ? '+' : '−'}${money(Math.abs(difference))} so với kế hoạch" aria-label="${difference > 0 ? 'Tăng' : 'Giảm'} ${planned > 0 ? percent.replace(/^[+−]/, '') : money(Math.abs(difference))} so với kế hoạch${planned === 0 ? '; kế hoạch bằng 0, không tính phần trăm' : ''}">${icon(difference > 0 ? 'trendUp' : 'trendDown')}${percent}</span>` : '';
  return `<span class="reference">${delta}<span>Kế hoạch ${money(planned)}</span></span>`;
}
function editableCell(data, kind, row = null) {
  const opening = kind === 'opening';
  const amount = opening ? (row ? row.opening : data.totalOpening) : row ? (kind === 'actual' ? row.actual : row.interest) : (kind === 'actual' ? data.totalActual : data.totalInterest);
  const editable = row && (!opening || data.index > 1);
  const active = editable && editing?.month === data.month && editing.kind === kind && editing.cardId === row.card.id;
  const label = `${opening ? 'Chi tiêu thêm' : kind === 'actual' ? 'Khoản trả' : 'Lãi'} ${monthText(data.month)}${row ? ' · ' + row.card.name : ''}`;
  const overridden = kind === 'interest' && (row ? row.overridden : data.rows.some(r => r.overridden));
  const color = amount && !opening ? kind === 'actual' ? 'positive' : 'negative' : '';
  const input = !editable ? `<span class="cell-total ${color}" data-total="${kind}">${money(amount)}</span>` : active ? `<input class="cell-input" name="${esc(row.card.id)}" aria-label="${esc(label)}" type="text" inputmode="numeric" data-money data-money-min="0" data-empty-zero value="${amountText(opening ? row.openingAddition : amount)}" />` : `<button class="cell-value ${color}" data-cell="${kind}" data-month="${data.month}" data-card="${esc(row.card.id)}" aria-label="${esc('Nhập ' + label)}">${money(amount)}</button>`;
  const addition = opening ? (row ? row.openingAddition : data.totalOpeningAddition) : 0;
  const reset = row && (overridden || addition > 0) ? `<button type="button" class="reset-interest" ${opening ? 'data-restore-opening' : 'data-restore'}="${data.month}" data-card="${esc(row.card.id)}" aria-label="${esc(opening ? 'Xóa chi tiêu thêm ' + monthText(data.month) + ' · ' + row.card.name : 'Khôi phục lãi ' + monthText(data.month) + ' · ' + row.card.name)}" title="${opening ? 'Về dư cuối kỳ trước' : 'Khôi phục lãi kế hoạch'}">${icon('undo')}</button>` : '';
  const reference = opening ? (active || editable || addition > 0 ? `<span class="reference opening-reference">${active ? 'Chi tiêu thêm' : addition > 0 ? '+ ' + money(addition) + ' chi tiêu' : '+ Chi tiêu thêm'}</span>` : '') : comparison(amount, kind === 'actual' ? (row ? row.originalPlanned : data.originalPlanned) : (row ? row.originalInterest : data.originalInterest), data.month);
  return `<td class="num ${opening ? 'opening-column' : kind === 'actual' ? 'payment-column' : 'interest-column'}"><div class="editable-value">${input}${reset}</div>${reference}</td>`;
}
function monthRows(data) {
  const current = data.month === dateKey().slice(0, 7);
  const expanded = pinnedMonths.has(data.month) || openMonths.has(data.month) || editing?.month === data.month;
  const children = data.rows.map((row, index) => `<tr class="card-row" style="--detail-order:${index}" ${expanded ? '' : 'hidden'}><td colspan="2">${bank(row.card)}</td>${editableCell(data, 'opening', row)}${editableCell(data, 'interest', row)}${editableCell(data, 'actual', row)}<td class="num closing-column ${row.closing ? 'negative' : 'positive'}"><span class="closing-value">${money(row.closing)}</span>${comparison(row.closing, row.originalClosing, data.month)}</td></tr>`).join('');
  const details = children.replace(/(<td\b[^>]*>)([\s\S]*?)<\/td>/g, '$1<div class="detail-clip"><div class="detail-content"><div class="detail-inner">$2</div></div></div></td>');
  return `<tbody data-month="${data.month}" class="month-group ${expanded ? 'expanded' : ''}"><tr class="month-row"><td>${current ? `<span class="current-month-star" aria-hidden="true">${icon('star')}</span>` : ''}<button class="expand-month" data-expand="${data.month}" aria-expanded="${expanded}" ${current ? 'aria-current="date"' : ''} aria-label="Chi tiết ${monthText(data.month)}">${icon('down')}<span>${monthText(data.month)}</span></button></td><td class="period">${data.index}</td>${editableCell(data, 'opening')}${editableCell(data, 'interest')}${editableCell(data, 'actual')}<td class="num closing-column ${data.totalBalance ? 'negative' : 'positive'}"><span class="closing-value">${money(data.totalBalance)}</span>${comparison(data.totalBalance, data.originalClosing, data.month)}</td></tr>${details}</tbody>`;
}
function ledger() {
  const data = actualSchedule(state);
  const years = [...new Set(data.months.map(m => m.month.slice(0, 4)))];
  if (selectedYear !== 'all' && !years.includes(selectedYear)) selectedYear = 'all';
  const months = data.months.filter(m => selectedYear === 'all' || m.month.startsWith(selectedYear));
  const planError = data.baseline.minimumShortfall ? `Ngân sách ${money(state.settings.monthlyBudget)} không đủ khoản tối thiểu; thiếu tối đa ${money(data.baseline.minimumShortfall)} trong một kỳ.` : !data.baseline.paidOff && data.baseline.months.length ? 'Kế hoạch chưa tất toán trong giới hạn 600 kỳ.' : '';
  const planWarning = planError ? `<p class="inline-error" role="alert">${planError}</p>` : '';
  return planWarning + `<div class="page-heading"><h1>Lịch trả thẻ tín dụng</h1><div class="ledger-toolbar"><label><span class="year-label">Năm</span><select id="year-picker"><option value="all">Tất cả</option>${years.map(y => `<option value="${y}" ${selectedYear === y ? 'selected' : ''}>${y}</option>`).join('')}</select></label><span class="budget"><span class="budget-caption">${data.months.length} kỳ · Kế hoạch</span> <span class="budget-amount">${money(state.settings.monthlyBudget)}/tháng</span></span></div></div><div class="mobile-metrics" role="group" aria-label="Chỉ số theo tháng">${Object.entries(mobileMetrics).map(([key, label]) => `<button type="button" data-mobile-metric="${key}" aria-pressed="${key === mobileMetric}">${label}</button>`).join('')}</div><section class="panel ledger-panel" data-mobile-metric="${mobileMetric}"><div class="table-wrap" role="region" tabindex="0" aria-label="Bảng dư nợ theo tháng"><table class="debt-sheet"><colgroup><col class="month-col" /><col class="period-col" />${moneyColumns.map(column => `<col class="money-col ${column}-column" />`).join('')}</colgroup><thead><tr><th>Tháng</th><th>Kỳ</th><th class="num opening-column">Đầu kỳ</th><th class="num interest-column">Lãi</th><th class="num payment-column">Khoản trả</th><th class="num closing-column">Cuối kỳ</th></tr></thead>${months.map(monthRows).join('')}</table></div></section>`;
}
function onboarding() {
  return `<section class="panel onboarding">${icon('cards')}<h1>Kế hoạch trả nợ</h1>${storageBroken ? '<p class="negative">Dữ liệu đã lưu không đọc được.</p>' : ''}<div class="actions"><button class="button" data-import>${icon('upload')}Nạp kế hoạch của em</button><button class="button secondary" data-settings>Tự thiết lập 4 thẻ</button></div></section>`;
}
function loadingSkeleton() {
  const columns = ['', '', ...moneyColumns.map(column => `num ${column}-column`)];
  const row = `<tr class="month-row">${columns.map((column, index) => `<td class="${column}"><span class="skeleton skeleton-value"></span>${index > 2 ? '<span class="skeleton skeleton-reference"></span>' : ''}</td>`).join('')}</tr>`;
  return `<section class="loading-ledger" role="status" aria-label="Đang tải dữ liệu"><div aria-hidden="true" inert><div class="page-heading"><span class="skeleton skeleton-title"></span><div class="skeleton-toolbar"><span class="skeleton skeleton-year"></span><span class="skeleton skeleton-summary"></span></div></div><div class="mobile-metrics skeleton-metrics">${'<span class="skeleton"></span>'.repeat(4)}</div><div class="panel ledger-panel" data-mobile-metric="${mobileMetric}"><div class="table-wrap"><table class="debt-sheet skeleton-table"><colgroup><col class="month-col" /><col class="period-col" />${moneyColumns.map(column => `<col class="money-col ${column}-column" />`).join('')}</colgroup><thead><tr>${columns.map(column => `<th class="${column}"><span class="skeleton"></span></th>`).join('')}</tr></thead><tbody>${row.repeat(10)}</tbody></table></div></div></div></section>`;
}
function render({ resetScroll = false } = {}) {
  const unlocked = mode === 'local' || (mode === 'cloud' && user);
  document.title = unlocked ? 'Sổ trả nợ · Anh Duy' : 'Admin · Anh Duy';
  document.querySelector('[data-brand-name]').textContent = unlocked ? 'Sổ trả nợ' : 'Admin';
  const ready = !loadingData && (mode === 'local' || (mode === 'cloud' && user && !pendingMigration));
  document.querySelector('.settings-trigger').hidden = !ready;
  document.querySelector('[data-logout]').hidden = !(mode === 'cloud' && user && !loadingData);
  if (mode === 'loading' || loadingData) {
    view.setAttribute('aria-busy', 'true'); view.innerHTML = loadingSkeleton(); return;
  }
  view.removeAttribute('aria-busy');
  if (mode === 'error') { view.innerHTML = `<section class="panel onboarding"><h1>Chưa kết nối được</h1><p class="negative" role="alert">${esc(bootError)}</p><button class="button" data-retry>Thử lại</button></section>`; return; }
  if (mode === 'cloud' && !user) {
    view.innerHTML = '<section class="panel auth-panel"><h1>Đăng nhập Admin</h1><form id="login-form"><label>Email<input name="email" type="email" autocomplete="username" required maxlength="254" /></label><label>Mật khẩu<input name="password" type="password" autocomplete="current-password" required maxlength="1024" /></label><p id="login-error" class="inline-error" role="alert" hidden></p><button class="button" type="submit">Đăng nhập</button></form></section>';
    return;
  }
  if (pendingMigration) {
    view.innerHTML = '<section class="panel onboarding"><h1>Dữ liệu trên thiết bị</h1><div class="actions"><button class="button" data-migrate>Chuyển dữ liệu lên Supabase</button><button class="button secondary" data-new-plan>Tạo kế hoạch mới</button></div></section>';
    return;
  }
  const previous = view.querySelector('.table-wrap');
  const position = previous && !resetScroll ? { left: previous.scrollLeft, top: previous.scrollTop } : null;
  view.innerHTML = hasData ? ledger() : onboarding();
  const region = view.querySelector('.table-wrap');
  if (region && position) { region.scrollLeft = position.left; region.scrollTop = position.top; }
  requestAnimationFrame(() => {
    const underPointer = pointer && document.elementFromPoint(pointer.x, pointer.y)?.closest('.month-group');
    view.querySelectorAll('.month-group.expanded').forEach(group => {
      if (group !== underPointer && !keepOpen(group)) requestGroup(group, false);
    });
  });
}
function expandGroup(group, expanded) {
  if (!group?.isConnected) return;
  clearTimeout(groupTimers.get(group));
  if (expanded) openMonths.add(group.dataset.month); else openMonths.delete(group.dataset.month);
  const rows = group.querySelectorAll('.card-row');
  if (expanded) {
    rows.forEach(row => { row.hidden = false; row.inert = false; });
    // Establish the collapsed height before transitioning the native table cells.
    group.getBoundingClientRect();
  } else rows.forEach(row => { row.inert = true; });
  group.classList.toggle('expanded', expanded);
  group.querySelector('[data-expand]').setAttribute('aria-expanded', String(expanded));
  if (!expanded) {
    const hide = () => rows.forEach(row => { row.hidden = true; });
    if (reducedMotion.matches) hide(); else groupTimers.set(group, setTimeout(hide, 660));
  }
}
function keepOpen(group) {
  return pinnedMonths.has(group.dataset.month) || editing?.month === group.dataset.month || (group.contains(document.activeElement) && document.activeElement.matches(':focus-visible'));
}
function requestGroup(group, expanded) {
  clearTimeout(groupTimers.get(group));
  const apply = () => { if (expanded || !keepOpen(group)) expandGroup(group, expanded); };
  if (reducedMotion.matches) apply();
  else groupTimers.set(group, setTimeout(apply, expanded ? 110 : 220));
}
function startEdit(kind, month, cardId = null) {
  if (!cardId || !['actual', 'interest', 'opening'].includes(kind)) return;
  if (editing) { document.querySelector('.cell-input')?.focus(); return; }
  const region = view.querySelector('.table-wrap');
  const position = { left: region.scrollLeft, top: region.scrollTop };
  const period = actualSchedule(state).months.find(m => m.month === month);
  const row = period?.rows.find(r => r.card.id === cardId);
  if (!row || (kind === 'opening' && period.index === 1)) return;
  editing = { kind, month, cardId, original: kind === 'opening' ? row.openingAddition : kind === 'actual' ? row.actual : row.interest }; openMonths.add(month); render();
  const nextRegion = view.querySelector('.table-wrap');
  nextRegion.scrollLeft = position.left; nextRegion.scrollTop = position.top;
  const input = view.querySelector('.cell-input'); input?.focus({ preventScroll: true }); input?.select();
}
async function saveCell(amount) {
  const field = { actual: 'actualOverrides', interest: 'interestOverrides', opening: 'openingAdditions' }[editing.kind];
  const entry = { month: editing.month, cardId: editing.cardId, amount };
  const row = actualSchedule(state).months.find(m => m.month === editing.month).rows.find(r => r.card.id === editing.cardId);
  const entries = (field === 'interestOverrides' && amount === row.systemInterest) || (field === 'openingAdditions' && amount === 0) ? [] : [entry];
  await commit({ ...state, [field]: [...state[field].filter(e => e.month !== editing.month || e.cardId !== editing.cardId), ...entries] });
  editing = null; render(); notify('Đã lưu.');
}
async function finishEdit() {
  if (saving) return false;
  const input = view.querySelector('.cell-input');
  if (!editing || !input) return true;
  if (!input.checkValidity()) { input.reportValidity(); input.focus(); return false; }
  try {
    const amount = parseAmount(input.value);
    if (amount === editing.original) { editing = null; render(); }
    else await saveCell(amount);
    return true;
  } catch (error) {
    input.setAttribute('aria-invalid', 'true'); input.focus(); notify(error.message, true);
    return false;
  }
}

const input = (label, name, value, attrs = '', required = true) => {
  const currency = attrs.includes('type="number"') && attrs.includes('max="1000000000"');
  if (currency) {
    attrs = attrs.replace('type="number"', 'type="text" data-money').replace(/min="(\d+)"/, 'data-money-min="$1"').replace(/max="\d+"/, '').replace(/step="[^"]*"/, '');
    value = value === '' ? '' : amountText(value);
  }
  return `<label>${label}<input name="${name}" value="${esc(value)}" ${attrs} ${required ? 'required' : ''} /></label>`;
};
function settingsView() {
  const s = state.settings;
  const tabLabel = (id, label) => logos[id] ? `<span class="bank-mark" data-bank="${esc(id)}"><img src="./assets/banks/${logos[id]}?v=2" alt="${esc(label)}" width="60" height="24" /></span>` : esc(label);
  return `<form id="settings-form"><div class="settings-tabs" role="tablist" aria-label="Cài đặt">${[['general', 'Chung'], ...state.cards.map(c => [c.id, bankNames[c.id] || c.name])].map(([id, label]) => `<button type="button" role="tab" id="tab-${esc(id)}" aria-controls="panel-${esc(id)}" aria-selected="${id === 'general'}" tabindex="${id === 'general' ? 0 : -1}" data-settings-tab="${esc(id)}" title="${esc(label)}">${tabLabel(id, label)}</button>`).join('')}</div><div class="settings-content"><section id="panel-general" role="tabpanel" aria-labelledby="tab-general" data-settings-panel="general"><div class="fields-grid">${input('Kỳ 1', 'startMonth', s.startMonth, 'type="month"')}${input('Kế hoạch trả / tháng', 'monthlyBudget', s.monthlyBudget, 'type="number" min="1" max="1000000000" inputmode="numeric" step="1"')}${input('Lương', 'salary', s.salary, 'type="number" min="0" max="1000000000" inputmode="numeric" step="1"')}${input('Ngày nhận lương', 'payday', s.payday, 'type="number" min="1" max="31" step="1"')}</div>${hasData ? `<div class="baseline-info">Kế hoạch gốc: ${monthText(state.baseline.settings.startMonth)} · ${money(state.settings.monthlyBudget)}/tháng</div><label class="check-label"><input type="checkbox" name="rebase" />Chốt lại kế hoạch gốc khi lưu</label>` : ''}</section>${state.cards.map(c => `<section id="panel-${esc(c.id)}" role="tabpanel" aria-labelledby="tab-${esc(c.id)}" data-settings-panel="${esc(c.id)}" hidden><div class="bank-subtabs" role="tablist" aria-label="${esc(c.name)}"><button type="button" role="tab" id="basic-tab-${esc(c.id)}" aria-controls="basic-${esc(c.id)}" aria-selected="true" data-bank-section="basic">Thông tin</button><button type="button" role="tab" id="rules-tab-${esc(c.id)}" aria-controls="rules-${esc(c.id)}" aria-selected="false" tabindex="-1" data-bank-section="rules">Lãi &amp; thanh toán</button></div><div class="fields-grid" id="basic-${esc(c.id)}" role="tabpanel" aria-labelledby="basic-tab-${esc(c.id)}" data-bank-pane="basic">${input('Tên thẻ', c.id + '-name', c.name, 'maxlength="80"')}${input('4 số cuối', c.id + '-last4', c.last4, 'pattern="[0-9]{4}" maxlength="4" inputmode="numeric"', false)}${input('Đầu kỳ 1', c.id + '-balance', c.balance, 'type="number" min="0" max="1000000000" step="1" inputmode="numeric"')}${input('Ưu tiên (1–4)', c.id + '-priority', c.priority, 'type="number" min="1" max="4" step="1"')}</div><div class="fields-grid" id="rules-${esc(c.id)}" role="tabpanel" aria-labelledby="rules-tab-${esc(c.id)}" data-bank-pane="rules" hidden>${input('Lãi suất (%)', c.id + '-rateValue', c.rateValue, 'type="number" min="0" max="100" step="0.0001"')}<label>Đơn vị<select name="${c.id}-rateType"><option value="monthly" ${c.rateType === 'monthly' ? 'selected' : ''}>Theo tháng</option><option value="yearly" ${c.rateType === 'yearly' ? 'selected' : ''}>Theo năm</option></select></label>${input('Tối thiểu (%)', c.id + '-minRate', c.minRate ?? '', 'type="number" min="0" max="100" step="0.01"', false)}${input('Tối thiểu cố định', c.id + '-fixedMinimum', c.fixedMinimum, 'type="number" min="0" max="1000000000" step="1" inputmode="numeric"')}${input('Ngày hạn trả', c.id + '-dueDay', c.dueDay ?? '', 'type="number" min="1" max="31" step="1"', false)}${input('Tối thiểu kỳ 1', c.id + '-firstMinimum', c.firstMinimum ?? '', 'type="number" min="0" max="1000000000" step="1" inputmode="numeric"', false)}</div></section>`).join('')}</div><p id="settings-error" class="inline-error" role="alert" hidden></p><div class="settings-actions"><button type="button" class="icon-button negative" data-reset aria-label="Đặt lại dữ liệu" title="Đặt lại dữ liệu">${icon('reset')}</button><span></span><button type="button" class="button secondary" data-close>Hủy</button><button type="submit" class="button">Lưu</button></div></form>`;
}
function setSettingsTab(id) {
  settingsTab = id;
  settingsDialog.querySelectorAll('[data-settings-tab]').forEach(button => { const active = button.dataset.settingsTab === id; button.setAttribute('aria-selected', String(active)); button.tabIndex = active ? 0 : -1; });
  settingsDialog.querySelectorAll('[data-settings-panel]').forEach(panel => { panel.hidden = panel.dataset.settingsPanel !== id; });
}
function setBankSection(panel, id) {
  panel.querySelectorAll('[data-bank-section]').forEach(button => { const active = button.dataset.bankSection === id; button.setAttribute('aria-selected', String(active)); button.tabIndex = active ? 0 : -1; });
  panel.querySelectorAll('[data-bank-pane]').forEach(pane => { pane.hidden = pane.dataset.bankPane !== id; });
}
function openSettings() {
  document.getElementById('settings-content').innerHTML = settingsView(); settingsTab = 'general'; openDialog(settingsDialog);
}
function saveSettings(form) {
  const values = Object.fromEntries(new FormData(form));
  const optional = name => values[name] === '' ? null : form.elements.namedItem(name).hasAttribute('data-money') ? parseAmount(values[name]) : Number(values[name]);
  const next = { ...state, settings: { startMonth: values.startMonth, monthlyBudget: parseAmount(values.monthlyBudget), salary: parseAmount(values.salary), payday: Number(values.payday) }, cards: state.cards.map(c => ({ ...c, name: values[c.id + '-name'].trim(), last4: values[c.id + '-last4'], balance: parseAmount(values[c.id + '-balance']), rateValue: Number(values[c.id + '-rateValue']), rateType: values[c.id + '-rateType'], minRate: optional(c.id + '-minRate'), fixedMinimum: parseAmount(values[c.id + '-fixedMinimum']), dueDay: optional(c.id + '-dueDay'), priority: Number(values[c.id + '-priority']), firstMinimum: optional(c.id + '-firstMinimum') })) };
  if (!hasData || values.rebase) next.baseline = captureBaseline(next);
  validateState(next);
  const save = async () => {
    const button = form.querySelector('button[type=submit]');
    if (button.disabled) return;
    button.disabled = true; button.setAttribute('aria-busy', 'true'); form.setAttribute('aria-busy', 'true');
    button.innerHTML = `<span class="button-spinner">${icon('loading')}</span>Đang lưu…`;
    try {
      await commit(next); await closeDialog(settingsDialog); editing = null; render(); notify('Đã lưu cài đặt.');
    } finally {
      button.disabled = false; button.removeAttribute('aria-busy'); form.removeAttribute('aria-busy'); button.textContent = 'Lưu';
    }
  };
  if (hasData && values.rebase) confirm('Thay thế kế hoạch gốc bằng các cài đặt này?', save);
  else if (state.payments.length || state.actualOverrides?.length || state.interestOverrides?.length || state.openingAdditions?.length) confirm('Tính lại các kỳ với cài đặt mới? Giữ nguyên các khoản thực tế đã nhập.', save);
  else return save();
}

view.addEventListener('pointerover', event => {
  if (event.pointerType === 'touch') return;
  const group = event.target.closest('tbody[data-month]');
  if (!group || !group.isConnected || group.contains(event.relatedTarget)) return;
  view.querySelectorAll('.month-group.expanded').forEach(other => { if (other !== group && !keepOpen(other)) requestGroup(other, false); });
  requestGroup(group, true);
});
view.addEventListener('pointerout', event => {
  const group = event.target.closest('tbody[data-month]');
  if (!group || !group.isConnected || group.contains(event.relatedTarget)) return;
  requestGroup(group, false);
});
document.addEventListener('pointermove', event => { pointer = event.pointerType === 'touch' ? null : { x: event.clientX, y: event.clientY }; }, { passive: true });
view.addEventListener('focusin', event => {
  const group = event.target.closest('.month-group');
  if (group && event.target.matches(':focus-visible')) expandGroup(group, true);
});
view.addEventListener('focusout', event => {
  const group = event.target.closest('.month-group');
  if (group && !group.contains(event.relatedTarget)) requestGroup(group, false);
});
let invalidControl = null;
settingsDialog.addEventListener('invalid', event => {
  if (invalidControl) { event.preventDefault(); return; }
  invalidControl = event.target;
  setTimeout(() => { invalidControl = null; }, 0);
  const panel = event.target.closest('[data-settings-panel]');
  if (panel) { setSettingsTab(panel.dataset.settingsPanel); const pane = event.target.closest('[data-bank-pane]'); if (pane) setBankSection(panel, pane.dataset.bankPane); }
}, true);
settingsDialog.addEventListener('input', () => { document.getElementById('settings-error').hidden = true; });
document.addEventListener('keydown', async event => {
  if (saving) return;
  const amount = event.target.closest('input[data-money]');
  if (event.key === 'Enter' && amount && !amount.value && (amount.dataset.focusZero || amount.hasAttribute('data-empty-zero') || (amount.required && amount.dataset.moneyMin === '0'))) amount.value = '0';
  if (event.key === 'Enter' && amount?.classList.contains('cell-input')) { event.preventDefault(); await finishEdit(); return; }
  if (event.key === 'Escape' && editing && !document.querySelector('dialog[open]')) { event.preventDefault(); editing = null; render(); }
  const tab = event.target.closest('[role=tab]');
  if (tab && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
    event.preventDefault(); const tabs = [...tab.parentElement.querySelectorAll('[role=tab]')];
    const position = tabs.indexOf(tab), next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (position + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
    tabs[next].click(); tabs[next].focus();
  }
});
let pressStartedInCell = false;
document.addEventListener('pointerdown', event => { pressStartedInCell = !!event.target.closest('.cell-input'); }, true);
document.addEventListener('click', async event => {
  if (saving) { event.preventDefault(); return; }
  const button = event.target.closest('button');
  const draggedFromCell = pressStartedInCell; pressStartedInCell = false;
  if (editing && !event.target.closest('.cell-input') && !draggedFromCell && !await finishEdit()) { event.preventDefault(); return; }
  if (!button) return;
  try {
    if (button.hasAttribute('data-mobile-metric') && Object.hasOwn(mobileMetrics, button.dataset.mobileMetric)) {
      mobileMetric = button.dataset.mobileMetric;
      view.querySelector('.ledger-panel').dataset.mobileMetric = mobileMetric;
      view.querySelectorAll('.mobile-metrics button').forEach(item => item.setAttribute('aria-pressed', String(item.dataset.mobileMetric === mobileMetric)));
    }
    if (button.hasAttribute('data-retry')) await bootstrap();
    if (button.hasAttribute('data-migrate')) { await commit(legacyState); pendingMigration = false; render(); notify('Đã chuyển dữ liệu lên Supabase.'); }
    if (button.hasAttribute('data-new-plan')) { pendingMigration = false; state = emptyState(); hasData = false; render(); }
    if (button.hasAttribute('data-logout')) {
      await request('logout', { method: 'POST', body: {} });
      user = null; state = emptyState(); hasData = false; editing = null; pinnedMonths.clear(); openMonths.clear(); render();
    }
    if (button.hasAttribute('data-settings')) openSettings();
    if (button.hasAttribute('data-settings-tab')) setSettingsTab(button.dataset.settingsTab);
    if (button.hasAttribute('data-bank-section')) setBankSection(button.closest('[data-settings-panel]'), button.dataset.bankSection);
    if (button.hasAttribute('data-expand')) { const month = button.dataset.expand, group = view.querySelector(`.month-group[data-month="${month}"]`); if (editing?.month === month) return; if (pinnedMonths.has(month)) { pinnedMonths.delete(month); expandGroup(group, false); } else { pinnedMonths.add(month); expandGroup(group, true); } }
    if (button.hasAttribute('data-cell')) startEdit(button.dataset.cell, button.dataset.month, button.dataset.card || null);
    if (button.hasAttribute('data-restore-opening')) {
      await commit({ ...state, openingAdditions: state.openingAdditions.filter(entry => entry.month !== button.dataset.restoreOpening || entry.cardId !== button.dataset.card) });
      render(); notify('Đã xóa chi tiêu thêm.');
    }
    if (button.hasAttribute('data-restore')) {
      if (editing) { document.querySelector('.cell-input')?.focus(); return; }
      await commit({ ...state, interestOverrides: state.interestOverrides.filter(e => e.month !== button.dataset.restore || (button.dataset.card && e.cardId !== button.dataset.card)) }); render(); notify('Đã khôi phục lãi hệ thống.');
    }
    if (button.hasAttribute('data-close')) await closeDialog(button.closest('dialog'));
    if (button.hasAttribute('data-import')) document.getElementById('import-file').click();
    if (button.hasAttribute('data-reset')) confirm(mode === 'cloud' ? 'Đặt lại toàn bộ kế hoạch trên Supabase? Thao tác không thể hoàn tác.' : 'Đặt lại toàn bộ dữ liệu trên thiết bị? Thao tác không thể hoàn tác.', async () => {
      await commit(null); await closeDialog(settingsDialog); editing = null; pinnedMonths.clear(); openMonths.clear(); render();
    });
    if (button.id === 'confirm-yes') { const action = confirmAction; confirmAction = null; await closeDialog(document.getElementById('confirm-dialog')); await action?.(); }
  } catch (error) {
    if (settingsDialog.open) { const node = document.getElementById('settings-error'); node.textContent = error.message; node.hidden = false; }
    else notify(error.message, true);
  }
});
document.addEventListener('change', async event => {
  if (event.target.id === 'year-picker') { const nextYear = event.target.value; if (editing && !await finishEdit()) { event.target.value = selectedYear; return; } selectedYear = nextYear; render({ resetScroll: true }); }
});
document.addEventListener('submit', async event => {
  if (event.target.id === 'login-form') {
    event.preventDefault();
    const form = event.target, button = form.querySelector('button'), node = form.querySelector('#login-error');
    button.disabled = true; button.textContent = 'Đang đăng nhập…'; node.hidden = true;
    try {
      const session = await request('login', { method: 'POST', body: Object.fromEntries(new FormData(form)) });
      await bootstrap(session);
    }
    catch (error) { node.textContent = error.message; node.hidden = false; button.disabled = false; button.textContent = 'Đăng nhập'; }
    return;
  }
  if (event.target.id !== 'settings-form') return;
  event.preventDefault();
  if (saving) return;
  try { await saveSettings(event.target); }
  catch (error) {
    const node = document.getElementById('settings-error');
    node.textContent = error.message; node.hidden = false;
  }
});
document.getElementById('import-file').addEventListener('change', async event => {
  const file = event.target.files[0]; if (!file) return;
  try {
    if (file.size > (mode === 'cloud' ? 3000000 : 10000000)) throw Error(mode === 'cloud' ? 'File vượt quá 3 MB.' : 'File vượt quá 10 MB.');
    const next = normalizeState(JSON.parse(await file.text()));
    const load = async () => { await commit(next); editing = null; pinnedMonths.clear(); openMonths.clear(); selectedYear = 'all'; render(); notify('Đã nhập dữ liệu.'); };
    if (hasData || storageBroken) confirm('Thay thế dữ liệu hiện tại bằng file này?', load); else await load();
  } catch (error) { notify(error instanceof SyntaxError ? 'File JSON không hợp lệ.' : error.message, true); }
  event.target.value = '';
});
window.addEventListener('storage', event => { if (mode === 'local' && event.key === KEY) notify('Dữ liệu đã đổi ở tab khác. Tải lại trước khi lưu.', true); });

async function bootstrap(session = null) {
  loadingData = Boolean(session?.user || user);
  mode = session?.mode || 'loading'; user = session?.user || user; render();
  try {
    session ??= await request('session');
    if (!['local', 'cloud'].includes(session.mode)) throw Error('Phản hồi kết nối không hợp lệ.');
    mode = session.mode; user = session.user || null;
    if (mode === 'cloud' && user) {
      loadingData = true; render();
      const remote = await request('state');
      remoteRevision = remote.revision;
      pendingMigration = remote.revision === 0 && legacyState !== null;
      state = remote.data ? normalizeState(remote.data) : emptyState(); hasData = remote.data !== null;
      storageBroken = false;
    }
    loadingData = false;
    render();
  } catch (error) {
    loadingData = false;
    if ([401, 403].includes(error.status)) {
      mode = 'cloud'; user = null; state = emptyState(); hasData = false; pendingMigration = false;
    } else { mode = 'error'; bootError = error.message; }
    render();
  }
}
await bootstrap();
