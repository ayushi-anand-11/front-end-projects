/* =========================================================================
   LEDGER — app.js
   All application logic: state, persistence, rendering, charts, gauge.
   No frameworks — vanilla JS, organised into small focused functions.
   ========================================================================= */

(function () {
  'use strict';

  /* ----------------------------------------------------------------------
     Constants & storage keys
  ---------------------------------------------------------------------- */
  const STORAGE_KEYS = {
    transactions: 'ledger.transactions',
    goal: 'ledger.goal',
    theme: 'ledger.theme',
  };

  const CATEGORIES = {
    income: ['Salary', 'Freelance', 'Investment', 'Gift', 'Other income'],
    expense: ['Food & Dining', 'Housing', 'Transport', 'Utilities', 'Shopping', 'Health', 'Entertainment', 'Other'],
  };

  const CATEGORY_COLORS = {
    'Food & Dining': '#EF476F',
    'Housing': '#FFD166',
    'Transport': '#06D6A0',
    'Utilities': '#118AB2',
    'Shopping': '#B388EB',
    'Health': '#F78C6B',
    'Entertainment': '#5DD9C1',
    'Other': '#8C97AC',
  };

  const currency = (n) => {
    const sign = n < 0 ? '-' : '';
    return sign + '₹' + Math.abs(n).toLocaleString('en-IN', { maximumFractionDigits: 0 });
  };

  const monthKey = (dateStr) => dateStr.slice(0, 7); // "YYYY-MM"

  const todayStr = () => new Date().toISOString().slice(0, 10);

  /* ----------------------------------------------------------------------
     State
  ---------------------------------------------------------------------- */
  let state = {
    transactions: [],   // {id, type, amount, desc, category, date}
    goal: { name: '', target: 0 },
    activeFilter: 'all',
    selectedMonth: new Date().toISOString().slice(0, 7), // "YYYY-MM" or "all"
  };

  let trendChart = null;
  let pieChart = null;

  /* ----------------------------------------------------------------------
     Persistence
  ---------------------------------------------------------------------- */
  function loadState() {
    try {
      const tx = JSON.parse(localStorage.getItem(STORAGE_KEYS.transactions));
      state.transactions = Array.isArray(tx) ? tx : seedTransactions();
    } catch (e) {
      state.transactions = seedTransactions();
    }
    try {
      const goal = JSON.parse(localStorage.getItem(STORAGE_KEYS.goal));
      state.goal = goal && goal.target ? goal : { name: 'Emergency fund', target: 100000 };
    } catch (e) {
      state.goal = { name: 'Emergency fund', target: 100000 };
    }
    const theme = localStorage.getItem(STORAGE_KEYS.theme) || 'dark';
    document.documentElement.setAttribute('data-theme', theme);
  }

  function saveTransactions() {
    localStorage.setItem(STORAGE_KEYS.transactions, JSON.stringify(state.transactions));
  }
  function saveGoal() {
    localStorage.setItem(STORAGE_KEYS.goal, JSON.stringify(state.goal));
  }

  // First-run demo data so the dashboard doesn't look empty on first load.
  function seedTransactions() {
    const now = new Date();
    const d = (offsetDays) => {
      const dt = new Date(now);
      dt.setDate(dt.getDate() - offsetDays);
      return dt.toISOString().slice(0, 10);
    };
    return [
      { id: cryptoId(), type: 'income', amount: 65000, desc: 'Monthly salary', category: 'Salary', date: d(3) },
      { id: cryptoId(), type: 'income', amount: 12000, desc: 'Freelance project', category: 'Freelance', date: d(10) },
      { id: cryptoId(), type: 'expense', amount: 8200, desc: 'Rent share', category: 'Housing', date: d(2) },
      { id: cryptoId(), type: 'expense', amount: 3400, desc: 'Groceries', category: 'Food & Dining', date: d(5) },
      { id: cryptoId(), type: 'expense', amount: 1200, desc: 'Metro pass', category: 'Transport', date: d(7) },
      { id: cryptoId(), type: 'expense', amount: 2600, desc: 'Electricity bill', category: 'Utilities', date: d(12) },
      { id: cryptoId(), type: 'expense', amount: 1800, desc: 'Movie night', category: 'Entertainment', date: d(15) },
      { id: cryptoId(), type: 'income', amount: 65000, desc: 'Monthly salary', category: 'Salary', date: d(33) },
      { id: cryptoId(), type: 'expense', amount: 7900, desc: 'Rent share', category: 'Housing', date: d(30) },
      { id: cryptoId(), type: 'expense', amount: 2900, desc: 'Groceries', category: 'Food & Dining', date: d(28) },
    ];
  }

  function cryptoId() {
    return 'tx_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  /* ----------------------------------------------------------------------
     Derived data helpers
  ---------------------------------------------------------------------- */
  function totalBalance() {
    return state.transactions.reduce((sum, t) => sum + (t.type === 'income' ? t.amount : -t.amount), 0);
  }

  function currentMonthKey() {
    return new Date().toISOString().slice(0, 7);
  }

  function txForMonth(key) {
    if (key === 'all') return state.transactions;
    return state.transactions.filter((t) => monthKey(t.date) === key);
  }

  function sumByType(list, type) {
    return list.filter((t) => t.type === type).reduce((s, t) => s + t.amount, 0);
  }

  function last6Months() {
    const months = [];
    const now = new Date();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      months.push(d.toISOString().slice(0, 7));
    }
    return months;
  }

  function monthLabel(key) {
    const [y, m] = key.split('-').map(Number);
    return new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'short' });
  }

  /* ----------------------------------------------------------------------
     Rendering: summary cards
  ---------------------------------------------------------------------- */
  const previousValues = {};
  function animateFigure(el, targetValue, formatFn) {
    if (!el) return;
    const key = el.id;
    const from = previousValues[key] !== undefined ? previousValues[key] : targetValue;
    previousValues[key] = targetValue;
    if (from === targetValue) { el.textContent = formatFn(targetValue); return; }
    const duration = 650;
    const start = performance.now();
    const easeOutExpo = (t) => (t === 1 ? 1 : 1 - Math.pow(2, -10 * t));
    function tick(now) {
      const progress = Math.min(1, (now - start) / duration);
      const eased = easeOutExpo(progress);
      const current = from + (targetValue - from) * eased;
      el.textContent = formatFn(current);
      if (progress < 1) requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }

  function renderSummary() {
    const balance = totalBalance();
    const period = state.selectedMonth;
    const periodTx = txForMonth(period);
    const income = sumByType(periodTx, 'income');
    const expense = sumByType(periodTx, 'expense');
    const rate = income > 0 ? Math.round(((income - expense) / income) * 100) : 0;
    const periodLabel = period === 'all' ? 'all time' : 'this period';

    animateFigure($('#statBalance'), balance, (v) => currency(Math.round(v)));
    $('#statBalanceSub').textContent = `${state.transactions.length} total entries`;

    animateFigure($('#statIncome'), income, (v) => currency(Math.round(v)));
    $('#statIncomeSub').textContent = `${periodTx.filter((t) => t.type === 'income').length} entries · ${periodLabel}`;

    animateFigure($('#statExpense'), expense, (v) => currency(Math.round(v)));
    $('#statExpenseSub').textContent = `${periodTx.filter((t) => t.type === 'expense').length} entries · ${periodLabel}`;

    animateFigure($('#statSavingsRate'), Math.max(0, rate), (v) => `${Math.round(v)}%`);
    $('#statSavingsSub').textContent = rate >= 0 ? 'of income saved' : 'overspent this period';
  }

  /* ----------------------------------------------------------------------
     Rendering: trend chart (bar) — monthly analytics
  ---------------------------------------------------------------------- */
  function renderTrendChart() {
    const canvas = document.getElementById('trendChart');
    if (!chartsAvailable()) { showChartFallback(canvas); return; }
    const months = last6Months();
    const incomeData = months.map((m) => sumByType(txForMonth(m), 'income'));
    const expenseData = months.map((m) => sumByType(txForMonth(m), 'expense'));

    const ctx = document.getElementById('trendChart').getContext('2d');
    const styles = getComputedStyle(document.documentElement);
    const textMuted = styles.getPropertyValue('--text-muted').trim();
    const gridColor = styles.getPropertyValue('--border').trim();

    if (trendChart) trendChart.destroy();
    trendChart = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: months.map(monthLabel),
        datasets: [
          { label: 'Income', data: incomeData, backgroundColor: '#06D6A0', borderRadius: 6, maxBarThickness: 22 },
          { label: 'Expenses', data: expenseData, backgroundColor: '#EF476F', borderRadius: 6, maxBarThickness: 22 },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { position: 'top', align: 'end', labels: { color: textMuted, boxWidth: 8, boxHeight: 8, usePointStyle: true, pointStyle: 'circle', font: { family: 'Manrope', size: 11, weight: '600' } } },
          tooltip: {
            callbacks: { label: (item) => `${item.dataset.label}: ${currency(item.parsed.y)}` },
          },
        },
        scales: {
          x: { grid: { display: false }, ticks: { color: textMuted, font: { family: 'IBM Plex Mono', size: 11 } } },
          y: { grid: { color: gridColor }, ticks: { color: textMuted, font: { family: 'IBM Plex Mono', size: 10 }, callback: (v) => '₹' + (v >= 1000 ? v / 1000 + 'k' : v) } },
        },
      },
    });
  }

  /* ----------------------------------------------------------------------
     Rendering: pie chart — spending breakdown (current month)
  ---------------------------------------------------------------------- */
  function showChartFallback(canvas) {
    if (!canvas) return;
    canvas.style.display = 'none';
    const wrap = canvas.closest('.chart-wrap');
    if (wrap && !wrap.querySelector('.chart-fallback')) {
      const msg = document.createElement('div');
      msg.className = 'chart-fallback';
      msg.textContent = 'Chart library could not load — check your connection and refresh.';
      wrap.appendChild(msg);
    }
  }

  function renderPieChart() {
    const canvas = document.getElementById('pieChart');
    if (!chartsAvailable()) { showChartFallback(canvas); $('#pieEmpty').classList.remove('is-visible'); return; }
    const monthTx = txForMonth(state.selectedMonth).filter((t) => t.type === 'expense');
    const byCategory = {};
    monthTx.forEach((t) => { byCategory[t.category] = (byCategory[t.category] || 0) + t.amount; });

    const labels = Object.keys(byCategory);
    const values = Object.values(byCategory);
    const colors = labels.map((l) => CATEGORY_COLORS[l] || '#8C97AC');

    const emptyEl = $('#pieEmpty');

    if (labels.length === 0) {
      emptyEl.classList.add('is-visible');
      canvas.style.display = 'none';
      $('#pieLegend').innerHTML = '';
      if (pieChart) { pieChart.destroy(); pieChart = null; }
      return;
    }
    emptyEl.classList.remove('is-visible');
    canvas.style.display = 'block';

    const ctx = canvas.getContext('2d');
    if (pieChart) pieChart.destroy();
    pieChart = new Chart(ctx, {
      type: 'doughnut',
      data: { labels, datasets: [{ data: values, backgroundColor: colors, borderWidth: 3, borderColor: getComputedStyle(document.documentElement).getPropertyValue('--surface').trim() || '#131E30', hoverOffset: 6 }] },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '68%',
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: { label: (item) => `${item.label}: ${currency(item.parsed)}` } },
        },
      },
    });

    const total = values.reduce((a, b) => a + b, 0);
    $('#pieLegend').innerHTML = labels
      .map((label, i) => `
        <li>
          <span class="dot" style="background:${colors[i]}"></span>
          ${label}
          <span class="amt">${Math.round((values[i] / total) * 100)}%</span>
        </li>`)
      .join('');
  }

  /* ----------------------------------------------------------------------
     Rendering: savings gauge (signature dial element)
     Drawn as a semicircular brass-style gauge with tick marks and a needle.
  ---------------------------------------------------------------------- */
  function buildGaugeSvg(svgId) {
    const svg = document.getElementById(svgId);
    const cx = 130, cy = 130, r = 100;
    const startAngle = 180, endAngle = 0; // semicircle, left to right

    const polarToCartesian = (angleDeg) => {
      const a = (angleDeg * Math.PI) / 180;
      return { x: cx + r * Math.cos(a), y: cy - r * Math.sin(a) };
    };

    const arcPath = (a1, a2) => {
      const p1 = polarToCartesian(a1);
      const p2 = polarToCartesian(a2);
      const largeArc = Math.abs(a1 - a2) > 180 ? 1 : 0;
      return `M ${p1.x} ${p1.y} A ${r} ${r} 0 ${largeArc} 0 ${p2.x} ${p2.y}`;
    };

    let ticks = '';
    const tickCount = 10;
    for (let i = 0; i <= tickCount; i++) {
      const angle = startAngle - (i * (startAngle - endAngle)) / tickCount;
      const outer = polarToCartesian(angle);
      const a = (angle * Math.PI) / 180;
      const innerR = i % 5 === 0 ? r - 16 : r - 9;
      const inner = { x: cx + innerR * Math.cos(a), y: cy - innerR * Math.sin(a) };
      ticks += `<line class="gauge-tick" x1="${outer.x}" y1="${outer.y}" x2="${inner.x}" y2="${inner.y}" />`;
    }

    svg.innerHTML = `
      <defs>
        <linearGradient id="gaugeGradient-${svgId}" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="#EF476F" />
          <stop offset="55%" stop-color="#FFD166" />
          <stop offset="100%" stop-color="#06D6A0" />
        </linearGradient>
      </defs>
      <path class="gauge-track" d="${arcPath(startAngle, endAngle)}" />
      <path class="gauge-fill" id="${svgId}-fill" d="${arcPath(startAngle, endAngle)}" style="stroke:url(#gaugeGradient-${svgId})" />
      ${ticks}
      <line class="gauge-needle" id="${svgId}-needle" x1="${cx}" y1="${cy}" x2="${cx}" y2="${cy - r + 26}" />
      <circle class="gauge-hub" cx="${cx}" cy="${cy}" r="7" />
    `;
  }

  function updateGauge(svgId, percent) {
    const p = Math.max(0, Math.min(100, percent));
    const path = document.getElementById(`${svgId}-fill`);
    if (!path) return;
    const length = path.getTotalLength();
    path.style.strokeDasharray = `${(p / 100) * length} ${length}`;

    // needle rotates from -90deg (0%) to +90deg (100%) around the hub
    const needle = document.getElementById(`${svgId}-needle`);
    const angle = -90 + (p / 100) * 180;
    needle.style.transform = `rotate(${angle}deg)`;
  }

  function renderGoal() {
    const balance = Math.max(0, totalBalance());
    const target = state.goal.target || 0;
    const percent = target > 0 ? (balance / target) * 100 : 0;

    ['gaugeSvg', 'gaugeSvgLarge'].forEach((id) => updateGauge(id, percent));
    $('#gaugePercent').textContent = `${Math.min(100, Math.round(percent))}%`;
    $('#gaugePercentLarge').textContent = `${Math.min(100, Math.round(percent))}%`;

    const name = state.goal.name || 'No goal set';
    $('#goalName').textContent = name;
    $('#goalNameLarge').textContent = name;

    $('#goalSaved').textContent = currency(balance);
    $('#goalSavedLarge').textContent = currency(balance);
    $('#goalTarget').textContent = currency(target);
    $('#goalTargetLarge').textContent = currency(target);
    $('#goalRemaining').textContent = currency(Math.max(0, target - balance));
  }

  /* ----------------------------------------------------------------------
     Rendering: tables
  ---------------------------------------------------------------------- */
  function txRowHtml(t, withDelete) {
    const sign = t.type === 'income' ? '+' : '-';
    const cls = t.type === 'income' ? 'pos' : 'neg';
    const dateFmt = new Date(t.date + 'T00:00:00').toLocaleDateString('en-US', { day: '2-digit', month: 'short' });
    return `
      <tr data-id="${t.id}">
        <td class="cell-date">${dateFmt}</td>
        <td class="cell-desc">${escapeHtml(t.desc)}</td>
        <td><span class="cell-cat">${escapeHtml(t.category)}</span></td>
        <td class="ta-right cell-amt ${cls}">${sign}${currency(t.amount).replace('-', '')}</td>
        ${withDelete ? `<td><button class="row-delete" data-delete="${t.id}" aria-label="Delete entry">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
        </button></td>` : ''}
      </tr>`;
  }

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  function renderRecentTable() {
    const sorted = [...state.transactions].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6);
    $('#recentTableBody').innerHTML = sorted.map((t) => txRowHtml(t, false)).join('');
    $('#recentEmpty').classList.toggle('is-visible', sorted.length === 0);
  }

  function renderFullTable() {
    let list = [...state.transactions];
    if (state.activeFilter !== 'all') list = list.filter((t) => t.type === state.activeFilter);
    list.sort((a, b) => b.date.localeCompare(a.date));

    $('#fullTableBody').innerHTML = list.map((t) => txRowHtml(t, true)).join('');
    $('#fullEmpty').classList.toggle('is-visible', list.length === 0);
    $('#txCountLabel').textContent = `${list.length} ${list.length === 1 ? 'entry' : 'entries'}`;

    $$('.row-delete').forEach((btn) => {
      btn.addEventListener('click', () => deleteTransaction(btn.dataset.delete));
    });
  }

  /* ----------------------------------------------------------------------
     Month filter dropdown
  ---------------------------------------------------------------------- */
  function renderMonthFilter() {
    const select = $('#monthFilter');
    const monthsSet = new Set(state.transactions.map((t) => monthKey(t.date)));
    monthsSet.add(currentMonthKey());
    const months = [...monthsSet].sort().reverse();

    select.innerHTML =
      months.map((m) => `<option value="${m}">${new Date(m + '-01').toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</option>`).join('') +
      `<option value="all">All time</option>`;
    select.value = state.selectedMonth;
    updatePieMonthLabel();
  }

  function updatePieMonthLabel() {
    const label = state.selectedMonth === 'all'
      ? 'By category, all time'
      : `By category, ${new Date(state.selectedMonth + '-01').toLocaleDateString('en-US', { month: 'long' })}`;
    $('#pieMonthLabel').textContent = label;
  }

  /* ----------------------------------------------------------------------
     Full re-render
  ---------------------------------------------------------------------- */
  function renderAll() {
    safeRender(renderSummary, 'summary');
    safeRender(renderTrendChart, 'trend chart');
    safeRender(renderPieChart, 'pie chart');
    safeRender(renderGoal, 'goal gauge');
    safeRender(renderRecentTable, 'recent table');
    safeRender(renderFullTable, 'full table');
    safeRender(renderMonthFilter, 'month filter');
    safeRender(updateEyebrow, 'eyebrow');
  }

  function safeRender(fn, label) {
    try {
      fn();
    } catch (err) {
      console.warn(`Ledger: "${label}" failed to render`, err);
    }
  }

  function chartsAvailable() {
    return typeof Chart !== 'undefined';
  }

  function updateEyebrow() {
    $('#dateEyebrow').textContent = new Date().toLocaleDateString('en-US', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  }

  /* ----------------------------------------------------------------------
     Transaction CRUD
  ---------------------------------------------------------------------- */
  function addTransaction({ type, amount, desc, category, date }) {
    state.transactions.push({ id: cryptoId(), type, amount: Number(amount), desc, category, date });
    saveTransactions();
    renderAll();
    showToast(type === 'income' ? 'Income added' : 'Expense added');
  }

  function deleteTransaction(id) {
    state.transactions = state.transactions.filter((t) => t.id !== id);
    saveTransactions();
    renderAll();
    showToast('Entry deleted');
  }

  /* ----------------------------------------------------------------------
     Modals
  ---------------------------------------------------------------------- */
  function openModal(modalEl) {
    $('#modalOverlay').classList.add('is-open');
    $$('.modal').forEach((m) => m.classList.remove('is-open'));
    modalEl.classList.add('is-open');
  }
  function closeModals() {
    $('#modalOverlay').classList.remove('is-open');
    $$('.modal').forEach((m) => m.classList.remove('is-open'));
  }

  function openTxModal(type) {
    $('#txType').value = type;
    $('#modalTitle').textContent = type === 'income' ? 'Add income' : 'Add expense';
    $('#txSubmitBtn').textContent = type === 'income' ? 'Add income' : 'Add expense';
    $('#txCategory').innerHTML = CATEGORIES[type].map((c) => `<option value="${c}">${c}</option>`).join('');
    $('#txDate').value = todayStr();
    $('#txAmount').value = '';
    $('#txDesc').value = '';
    openModal($('#txModal'));
    setTimeout(() => $('#txAmount').focus(), 200);
  }

  function openGoalModal() {
    $('#goalNameInput').value = state.goal.name || '';
    $('#goalTargetInput').value = state.goal.target || '';
    openModal($('#goalModal'));
    setTimeout(() => $('#goalNameInput').focus(), 200);
  }

  /* ----------------------------------------------------------------------
     Toast
  ---------------------------------------------------------------------- */
  let toastTimer = null;
  function showToast(msg) {
    const toast = $('#toast');
    toast.textContent = msg;
    toast.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('is-visible'), 2400);
  }

  /* ----------------------------------------------------------------------
     Navigation between views
  ---------------------------------------------------------------------- */
  function switchView(viewName) {
    $$('.nav-item').forEach((btn) => btn.classList.toggle('is-active', btn.dataset.view === viewName));
    $$('.view').forEach((v) => v.classList.remove('is-active'));
    $(`#view-${viewName}`).classList.add('is-active');
    const titles = { dashboard: 'Overview', transactions: 'Ledger entries', goal: 'Savings goal' };
    $('#pageTitle').textContent = titles[viewName] || 'Overview';
  }

  /* ----------------------------------------------------------------------
     Theme toggle
  ---------------------------------------------------------------------- */
  function toggleTheme() {
    const current = document.documentElement.getAttribute('data-theme');
    const next = current === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem(STORAGE_KEYS.theme, next);
    $('.theme-label').textContent = next === 'dark' ? 'Light mode' : 'Dark mode';
    // re-render charts so colours pick up new theme variables
    renderTrendChart();
    renderPieChart();
  }

  /* ----------------------------------------------------------------------
     DOM helpers
  ---------------------------------------------------------------------- */
  function $(sel) { return document.querySelector(sel); }
  function $$(sel) { return Array.from(document.querySelectorAll(sel)); }

  /* ----------------------------------------------------------------------
     Event wiring
  ---------------------------------------------------------------------- */
  function bindEvents() {
    $$('.nav-item').forEach((btn) => btn.addEventListener('click', () => switchView(btn.dataset.view)));
    $$('[data-view-link]').forEach((btn) => btn.addEventListener('click', () => switchView(btn.dataset.viewLink)));

    $('#openIncomeBtn').addEventListener('click', () => openTxModal('income'));
    $('#openExpenseBtn').addEventListener('click', () => openTxModal('expense'));
    $('#editGoalBtn').addEventListener('click', openGoalModal);
    $('#editGoalBtn2').addEventListener('click', openGoalModal);

    $$('[data-close-modal]').forEach((btn) => btn.addEventListener('click', closeModals));
    $('#modalOverlay').addEventListener('click', (e) => { if (e.target === e.currentTarget) closeModals(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModals(); });

    $('#txForm').addEventListener('submit', (e) => {
      e.preventDefault();
      addTransaction({
        type: $('#txType').value,
        amount: $('#txAmount').value,
        desc: $('#txDesc').value.trim() || 'Untitled entry',
        category: $('#txCategory').value,
        date: $('#txDate').value,
      });
      closeModals();
    });

    $('#goalForm').addEventListener('submit', (e) => {
      e.preventDefault();
      state.goal = { name: $('#goalNameInput').value.trim() || 'Savings goal', target: Number($('#goalTargetInput').value) };
      saveGoal();
      renderGoal();
      closeModals();
      showToast('Goal updated');
    });

    $$('.filter-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        $$('.filter-chip').forEach((c) => c.classList.remove('is-active'));
        chip.classList.add('is-active');
        state.activeFilter = chip.dataset.filter;
        renderFullTable();
      });
    });

    $('#monthFilter').addEventListener('change', (e) => {
      state.selectedMonth = e.target.value;
      renderSummary();
      renderPieChart();
      updatePieMonthLabel();
    });

    $('#themeToggle').addEventListener('click', toggleTheme);
  }

  /* ----------------------------------------------------------------------
     Init
  ---------------------------------------------------------------------- */
  function init() {
    loadState();
    buildGaugeSvg('gaugeSvg');
    buildGaugeSvg('gaugeSvgLarge');
    bindEvents();
    $('.theme-label').textContent = document.documentElement.getAttribute('data-theme') === 'dark' ? 'Light mode' : 'Dark mode';
    renderAll();
  }

  document.addEventListener('DOMContentLoaded', init);
})();