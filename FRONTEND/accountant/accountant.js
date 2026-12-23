const API_BASE_URL = ['localhost', '127.0.0.1'].includes(window.location.hostname) &&
  window.location.port !== '5000'
  ? `http://${window.location.hostname}:5000/api`
  : '/api';
const LOGIN_PAGE = '../LOG-IN%20PAGE/log-in_page.html';
const page = document.body.dataset.page;
const today = new Date();
const todayValue = today.toISOString().slice(0, 10);
const currentMonth = todayValue.slice(0, 7);
const defaultStartDate = `${currentMonth}-01`;
let currentSettings = {
  language: 'English',
  currency: 'KES',
  date_format: 'DD/MM/YYYY',
  theme: 'light',
  default_page: 'dashboard',
  session_timeout: 30,
  notifications: true
};
let latestReport = null;
let currentHotel = null;

function signOut() {
  localStorage.removeItem('reflite_token');
  localStorage.removeItem('reflite_user');
  window.location.replace(LOGIN_PAGE);
}

async function apiRequest(path, options = {}) {
  const token = localStorage.getItem('reflite_token');
  if (!token) {
    signOut();
    throw new Error('Your session has expired. Sign in again.');
  }
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers
    }
  });
  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error(`The accountant service returned an unreadable response (HTTP ${response.status}).`);
  }
  if (response.status === 401 || response.status === 403) {
    signOut();
    throw new Error(data.message || 'Accountant access is required.');
  }
  if (!response.ok) throw new Error(data.message || `Request failed (${response.status}).`);
  return data;
}

function showError(message) {
  let error = document.getElementById('accountant-error');
  if (!error) {
    error = document.createElement('p');
    error.id = 'accountant-error';
    error.className = 'page-error';
    error.setAttribute('role', 'alert');
    document.querySelector('.dashboard-content')?.prepend(error);
  }
  error.textContent = message;
  error.hidden = false;
  document.querySelectorAll('.loading-state').forEach((cell) => {
    cell.textContent = 'Could not load records.';
    cell.classList.remove('loading-state');
  });
}

function clearError() {
  const error = document.getElementById('accountant-error');
  if (error) {
    error.textContent = '';
    error.hidden = true;
  }
}

function showFeedback(element, message, isError = false) {
  if (!element) return;
  element.textContent = message;
  element.classList.toggle('error', isError);
  element.style.color = isError ? 'var(--red)' : 'var(--green)';
}

function setHotel(hotel) {
  currentHotel = hotel || null;
  currentSettings.currency = 'KES';
  const invoiceCurrency = document.querySelector('#invoice-form [name="currency"]');
  if (invoiceCurrency) invoiceCurrency.value = 'KES';
  const hotelName = typeof hotel?.hotel_name === 'string' && hotel.hotel_name.trim()
    ? hotel.hotel_name.trim()
    : 'Your hotel';
  document.querySelectorAll('#hotel-name, #hotel-name-top').forEach((element) => {
    element.textContent = hotelName;
  });
  const logo = document.getElementById('hotel-logo');
  if (logo) {
    logo.alt = `${hotelName} logo`;
    logo.onerror = () => {
      logo.onerror = null;
      logo.src = '../IMAGES/logo.png';
    };
    logo.src = typeof hotel?.logo === 'string' && hotel.logo.startsWith('data:image/')
      ? hotel.logo
      : '../IMAGES/logo.png';
  }
}

function clearDemoContent() {
  document.querySelectorAll('.metric-card strong, .summary-card strong, .summary-list strong')
    .forEach((element) => { element.textContent = '—'; });
  document.querySelectorAll('table').forEach((table) => {
    const body = table.tBodies[0];
    if (!body) return;
    body.replaceChildren();
    const row = body.insertRow();
    const cell = row.insertCell();
    cell.colSpan = table.tHead?.rows[0]?.cells.length || 1;
    cell.className = 'empty-state loading-state';
    cell.textContent = 'Loading records…';
  });
  document.querySelector('.task-list')?.replaceChildren();
}

function setIdentity(user) {
  if (!user) return;
  const name = user.name || user.full_name || 'Accountant';
  const nameElement = document.getElementById('accountant-name');
  const avatar = document.getElementById('accountant-avatar');
  if (nameElement) nameElement.textContent = name;
  if (avatar) {
    avatar.textContent = name.split(/\s+/).filter(Boolean).slice(0, 2)
      .map((part) => part[0]).join('').toUpperCase();
  }
  const preparedBy = document.querySelector('[name="prepared_by"]');
  if (preparedBy) preparedBy.value = name;
  localStorage.setItem('reflite_user', JSON.stringify(user));
}

function setTheme(theme) {
  const resolved = theme === 'dark' ? 'dark' : 'light';
  document.body.dataset.theme = resolved;
  localStorage.setItem('accountant-theme', resolved);
  const button = document.getElementById('theme-toggle');
  if (button) {
    button.setAttribute('aria-label', `Switch to ${resolved === 'dark' ? 'light' : 'dark'} mode`);
    button.title = `Switch to ${resolved === 'dark' ? 'light' : 'dark'} mode`;
    const icon = button.querySelector('i');
    if (icon) icon.className = `fa-regular ${resolved === 'dark' ? 'fa-sun' : 'fa-moon'}`;
  }
}

function initializeShell() {
  const storedUser = localStorage.getItem('reflite_user');
  if (storedUser) {
    try {
      const user = JSON.parse(storedUser);
      if (user?.role && user.role !== 'accountant') {
        signOut();
        return false;
      }
      setIdentity(user);
    } catch {
      localStorage.removeItem('reflite_user');
    }
  }
  if (!localStorage.getItem('reflite_token')) {
    signOut();
    return false;
  }

  const brand = document.querySelector('.hotel-brand');
  if (brand) {
    brand.style.filter = '';
  }
  const icons = {
    'dashboard.html': 'fa-house',
    'payments.html': 'fa-credit-card',
    'invoices.html': 'fa-file-invoice',
    'expenses.html': 'fa-receipt',
    'payroll.html': 'fa-money-check-dollar',
    'reports.html': 'fa-chart-line',
    'settings.html': 'fa-gear'
  };
  document.querySelectorAll('.sidebar nav a').forEach((link) => {
    const iconName = icons[link.getAttribute('href')];
    if (!iconName) return;
    const icon = document.createElement('i');
    icon.className = `fa-solid ${iconName}`;
    icon.setAttribute('aria-hidden', 'true');
    link.prepend(icon);
    if (link.getAttribute('href') === `${page}.html`) {
      link.classList.add('active');
      link.setAttribute('aria-current', 'page');
    } else {
      link.classList.remove('active');
    }
  });

  setTheme(localStorage.getItem('accountant-theme') || 'light');
  document.getElementById('theme-toggle')?.addEventListener('click', async () => {
    currentSettings.theme = document.body.dataset.theme === 'dark' ? 'light' : 'dark';
    setTheme(currentSettings.theme);
    try {
      const data = await apiRequest('/accountant/settings', {
        method: 'PUT',
        body: JSON.stringify(currentSettings)
      });
      currentSettings = data.settings;
    } catch (error) {
      showError(error.message);
    }
  });
  document.getElementById('sign-out')?.addEventListener('click', signOut);
  document.getElementById('refresh-dashboard')?.addEventListener('click', () => {
    void refreshPage();
  });
  document.getElementById('finance-date')?.addEventListener('change', () => {
    void refreshPage();
  });
  const clock = document.getElementById('live-clock');
  const updateClock = () => {
    if (clock) clock.textContent = new Date().toLocaleTimeString('en-GB', { hour12: false });
  };
  updateClock();
  window.setInterval(updateClock, 1000);

  document.querySelectorAll('input[type="date"]').forEach((input) => {
    if (input.value) return;
    input.value = input.name === 'start_date' ? defaultStartDate : todayValue;
  });
  return true;
}

function formatCurrency(value) {
  const amount = Number(value) || 0;
  return new Intl.NumberFormat('en-KE', {
    style: 'currency',
    currency: 'KES',
    maximumFractionDigits: 2
  }).format(amount);
}

function formatDate(value) {
  if (!value) return '—';
  const dateValue = String(value).slice(0, 10);
  const date = new Date(`${dateValue}T00:00:00`);
  if (Number.isNaN(date.getTime())) return dateValue;
  if (currentSettings.date_format === 'YYYY-MM-DD') return dateValue;
  const options = { day: '2-digit', month: '2-digit', year: 'numeric' };
  if (currentSettings.date_format === 'MM/DD/YYYY') {
    return new Intl.DateTimeFormat('en-US', options).format(date);
  }
  return new Intl.DateTimeFormat('en-GB', options).format(date);
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[character]);
}

function printExpenseReceipt(expense) {
  const hotelName = escapeHtml(currentHotel?.hotel_name || 'REFLITE Hotel');
  const hotelLocation = escapeHtml(currentHotel?.location || '');
  const hotelWebsite = escapeHtml(currentHotel?.website || '');
  const hotelEmail = escapeHtml(currentHotel?.business_email || '');
  const hotelPhone = escapeHtml(currentHotel?.hotel_phone_number || '');
  const logo = typeof currentHotel?.logo === 'string' &&
    /^data:image\/(?:png|jpeg|webp);base64,/.test(currentHotel.logo)
    ? `<img src="${escapeHtml(currentHotel.logo)}" alt="${hotelName} logo">`
    : '';
  const generatedBy = escapeHtml(
    document.getElementById('accountant-name')?.textContent || 'Accountant'
  );
  const generatedAt = escapeHtml(new Intl.DateTimeFormat(undefined, {
    dateStyle: 'long',
    timeStyle: 'short'
  }).format(new Date()));
  const receiptWindow = window.open('', '_blank', 'width=820,height=900');
  if (!receiptWindow) {
    showError('Allow pop-ups to generate the expense receipt.');
    return;
  }

  receiptWindow.document.write(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Expense Receipt ${escapeHtml(expense.expense_ref)}</title>
  <style>
    @page { margin: 18mm; }
    body { margin: 0; color: #1f2937; font-family: Arial, sans-serif; }
    .receipt { max-width: 760px; margin: 0 auto; }
    .brand { display: flex; align-items: center; gap: 18px; padding-bottom: 18px; border-bottom: 2px solid #1685ee; }
    .brand img { width: 96px; max-height: 96px; object-fit: contain; }
    .brand h1 { margin: 0 0 5px; font-size: 26px; }
    .brand p { margin: 2px 0; color: #4b5563; font-size: 13px; }
    .receipt-title { display: flex; justify-content: space-between; align-items: end; margin: 24px 0 14px; }
    .receipt-title h2 { margin: 0; font-size: 21px; }
    .receipt-title span { color: #4b5563; font-size: 13px; }
    table { width: 100%; border-collapse: collapse; }
    th, td { padding: 10px 8px; border-bottom: 1px solid #e5e7eb; text-align: left; }
    th { width: 38%; color: #4b5563; font-size: 13px; }
    td { font-weight: 600; }
    .total { margin-top: 18px; border: 1px solid #d1d5db; border-radius: 8px; }
    .total td { font-size: 16px; }
    .total tr:last-child td { border-bottom: 0; }
    .footer { margin-top: 28px; display: flex; justify-content: space-between; color: #4b5563; font-size: 12px; }
    .signature { min-width: 220px; text-align: right; }
    .signature-line { margin-top: 28px; border-top: 1px solid #4b5563; padding-top: 5px; }
    @media print { body { print-color-adjust: exact; } }
  </style>
</head>
<body>
  <main class="receipt">
    <header class="brand">
      ${logo}
      <div>
        <h1>${hotelName}</h1>
        ${hotelLocation ? `<p>${hotelLocation}</p>` : ''}
        ${hotelWebsite ? `<p><strong>Website:</strong> ${hotelWebsite}</p>` : ''}
        ${hotelEmail ? `<p><strong>Email:</strong> ${hotelEmail}</p>` : ''}
        ${hotelPhone ? `<p><strong>Phone:</strong> ${hotelPhone}</p>` : ''}
      </div>
    </header>
    <div class="receipt-title">
      <h2>Expense Receipt</h2>
      <span>Receipt No: ${escapeHtml(expense.expense_ref)}</span>
    </div>
    <table>
      <tbody>
        <tr><th>Expense date</th><td>${escapeHtml(formatDate(expense.expense_date))}</td></tr>
        <tr><th>Vendor</th><td>${escapeHtml(expense.vendor_name)}</td></tr>
        <tr><th>Category</th><td>${escapeHtml(expense.category)}</td></tr>
        <tr><th>Payment method</th><td>${escapeHtml(expense.payment_method)}</td></tr>
        ${expense.description ? `<tr><th>Description</th><td>${escapeHtml(expense.description)}</td></tr>` : ''}
      </tbody>
    </table>
    <table class="total">
      <tbody><tr><th>Amount paid</th><td>${escapeHtml(formatCurrency(expense.amount))}</td></tr></tbody>
    </table>
    <footer class="footer">
      <div><strong>Receipt generated</strong><br>${generatedAt}</div>
      <div class="signature">
        <strong>Generated by</strong>
        <div class="signature-line">${generatedBy}</div>
      </div>
    </footer>
  </main>
  <script>window.onload = () => window.print();<\/script>
</body>
</html>`);
  receiptWindow.document.close();
}

function createExpenseReceiptButton(expense) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'icon-button expense-receipt-button';
  button.textContent = 'Generate receipt';
  button.setAttribute('aria-label', `Generate receipt for expense ${expense.expense_ref}`);
  button.addEventListener('click', () => printExpenseReceipt(expense));
  return button;
}

function printInvoice(invoice) {
  const hotelName = escapeHtml(currentHotel?.hotel_name || 'Hotel');
  const hotelLocation = escapeHtml(currentHotel?.location || '');
  const hotelWebsite = escapeHtml(currentHotel?.website || '');
  const hotelEmail = escapeHtml(currentHotel?.business_email || '');
  const hotelPhone = escapeHtml(currentHotel?.hotel_phone_number || '');
  const invoiceWindow = window.open('', '_blank', 'width=820,height=900');
  if (!invoiceWindow) {
    showError('Allow pop-ups to print the invoice.');
    return;
  }
  invoiceWindow.document.write(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Invoice ${escapeHtml(invoice.invoice_number)}</title>
    <style>@page{size:A4;margin:14mm}*{box-sizing:border-box}body{margin:0;color:#172033;font:14px Arial,sans-serif}.invoice{max-width:760px;margin:auto}header{display:flex;justify-content:space-between;border-bottom:2px solid #1685ee;padding-bottom:16px}.brand h1{margin:0 0 6px}.brand p{margin:3px 0}.meta{text-align:right}table{width:100%;border-collapse:collapse;margin-top:24px}th,td{padding:12px;border-bottom:1px solid #dbe3e7;text-align:left}th{background:#eef6ff}.total{text-align:right;margin-top:24px;font-size:18px;font-weight:bold}@media print{body{print-color-adjust:exact}}</style>
    </head><body><main class="invoice"><header><div class="brand"><h1>${hotelName}</h1>${hotelLocation ? `<p>${hotelLocation}</p>` : ''}${hotelWebsite ? `<p><strong>Website:</strong> ${hotelWebsite}</p>` : ''}${hotelEmail ? `<p><strong>Email:</strong> ${hotelEmail}</p>` : ''}${hotelPhone ? `<p><strong>Phone:</strong> ${hotelPhone}</p>` : ''}</div><div class="meta"><h2>INVOICE</h2><p>${escapeHtml(invoice.invoice_number)}</p></div></header>
    <table><tbody><tr><th>Client</th><td>${escapeHtml(invoice.client_name)}</td></tr><tr><th>Unit / service</th><td>${escapeHtml(invoice.unit || '—')}</td></tr><tr><th>Issue date</th><td>${escapeHtml(formatDate(invoice.issue_date))}</td></tr><tr><th>Due date</th><td>${escapeHtml(formatDate(invoice.due_date))}</td></tr><tr><th>Status</th><td>${escapeHtml(invoice.status)}</td></tr></tbody></table><p class="total">Amount due: ${escapeHtml(formatCurrency(invoice.total_amount))}</p></main>
    <script>window.onload=()=>window.print();<\/script></body></html>`);
  invoiceWindow.document.close();
}

function createInvoicePrintButton(invoice) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'icon-button';
  button.textContent = 'Print';
  button.addEventListener('click', () => printInvoice(invoice));
  return button;
}

function statusKey(value) {
  return String(value || '').trim().toLowerCase().replaceAll(/[\s_]+/g, '-');
}

function statusPill(value) {
  const status = String(value || 'Recorded');
  const key = statusKey(status);
  const className = ['paid', 'received'].includes(key) ? 'paid'
    : ['overdue', 'rejected'].includes(key) ? 'overdue'
      : ['pending', 'unpaid'].includes(key) ? 'pending'
        : key.includes('partial') ? 'review'
          : 'paid';
  const pill = document.createElement('span');
  pill.className = `status-pill ${className}`;
  pill.textContent = status;
  return pill;
}

function renderTable(table, records, columns, getStatus, emptyMessage) {
  if (!table) return;
  const body = table.tBodies[0];
  if (!body) return;
  body.replaceChildren();
  if (!records.length) {
    const row = body.insertRow();
    const cell = row.insertCell();
    cell.colSpan = table.tHead?.rows[0]?.cells.length || columns.length;
    cell.className = 'empty-state';
    cell.textContent = emptyMessage;
    return;
  }
  records.forEach((record) => {
    const row = body.insertRow();
    row.dataset.status = statusKey(getStatus?.(record) || '');
    columns.forEach((column) => {
      const cell = row.insertCell();
      const value = column(record);
      if (value instanceof Node) cell.append(value);
      else cell.textContent = value === null || value === undefined || value === '' ? '—' : String(value);
    });
  });
}

function applyTableFilters(tableId, statusId, searchId) {
  const table = document.getElementById(tableId);
  const filter = document.getElementById(statusId);
  const search = document.getElementById(searchId);
  if (!table) return;
  const apply = () => {
    const selected = filter?.value || 'all';
    const query = search?.value.trim().toLowerCase() || '';
    [...table.tBodies[0]?.rows || []].forEach((row) => {
      const status = row.dataset.status || '';
      const matchesStatus = selected === 'all' ||
        status === selected ||
        (selected === 'pending' && ['unpaid', 'partially-paid'].includes(status));
      row.hidden = !matchesStatus || (query && !row.textContent.toLowerCase().includes(query));
    });
  };
  filter?.addEventListener('change', apply);
  search?.addEventListener('input', apply);
}

function setSummaryCards(values) {
  document.querySelectorAll('.accounting-summary .summary-card strong').forEach((element, index) => {
    if (values[index] !== undefined) element.textContent = values[index];
  });
}

function setSummaryCardLabels(labels) {
  document.querySelectorAll('.accounting-summary .summary-card span').forEach((element, index) => {
    if (labels[index]) element.textContent = labels[index];
  });
}

function setSummaryList(values) {
  document.querySelectorAll('.summary-list .summary-item').forEach((item, index) => {
    const value = values[index];
    if (!value) return;
    const label = item.querySelector('span');
    const number = item.querySelector('strong');
    if (label) label.textContent = value.label;
    if (number) number.textContent = value.value;
  });
}

function renderDashboard(data) {
  const summary = data.summary || {};
  const selectedDate = data.startDate === data.endDate;
  const periodLabel = selectedDate ? `For ${formatDate(data.startDate)}` : 'This month';
  const dateLabel = document.querySelector('.dashboard-heading .eyebrow');
  if (dateLabel) dateLabel.textContent = periodLabel;
  const description = document.querySelector('.dashboard-heading p:last-child');
  if (description) {
    description.textContent = selectedDate
      ? 'Review payments, expenses, payroll, and hotel performance for the selected date.'
      : 'Track payments, expenses, payroll, and monthly hotel performance.';
  }
  const metrics = [
    formatCurrency(summary.received),
    formatCurrency(summary.invoiced),
    String(summary.outstandingInvoices || 0),
    formatCurrency(summary.expenses)
  ];
  document.querySelectorAll('.metric-grid .metric-card strong').forEach((element, index) => {
    if (metrics[index] !== undefined) element.textContent = metrics[index];
  });
  document.querySelectorAll('.metric-grid .metric-card small').forEach((element, index) => {
    element.textContent = [
      selectedDate ? 'Received on this date' : 'Received this month',
      selectedDate ? 'Invoiced on this date' : 'Invoiced this month',
      'Open invoices',
      selectedDate ? 'Expenses on this date' : 'Expenses this month'
    ][index] || '';
  });
  document.querySelectorAll('.metric-grid .metric-card > span').forEach((element, index) => {
    element.textContent = ['Payments received', 'Invoices issued', 'Outstanding invoices', 'Operating expenses'][index] || '';
  });

  const userName = data.user?.name || 'Accountant';
  const greeting = document.querySelector('.dashboard-heading h2');
  if (greeting) greeting.textContent = `Welcome, ${userName}`;

  const paymentTable = document.querySelector('.dashboard-grid table');
  renderTable(paymentTable, data.latestPayments || [], [
    (payment) => payment.guest_name,
    (payment) => payment.invoice_number,
    (payment) => formatCurrency(payment.amount),
    (payment) => statusPill(payment.status || 'Received')
  ], (payment) => payment.status || 'Received', 'No payments have been recorded yet.');
  const paymentBadge = paymentTable?.closest('.panel')?.querySelector('.panel-badge');
  if (paymentBadge) paymentBadge.textContent = 'Recent';

  const highlights = document.querySelectorAll('.dashboard-grid .summary-list .summary-item');
  const highlightLabels = [
    selectedDate ? 'Invoiced on this date' : 'Invoiced this month',
    selectedDate ? 'Expenses on this date' : 'Expenses this month',
    selectedDate ? 'Payroll on this date' : 'Payroll this month',
    'Net margin'
  ];
  const highlightValues = [
    formatCurrency(summary.invoiced),
    formatCurrency(summary.expenses),
    formatCurrency(summary.payroll),
    summary.invoiced > 0
      ? `${(((summary.invoiced - summary.expenses - summary.payroll) / summary.invoiced) * 100).toFixed(1)}%`
      : '—'
  ];
  highlights.forEach((item, index) => {
    const label = item.querySelector('span');
    const value = item.querySelector('strong');
    if (label && highlightLabels[index]) label.textContent = highlightLabels[index];
    if (value && highlightValues[index] !== undefined) value.textContent = highlightValues[index];
  });

  const expenseList = document.querySelector('.task-list');
  if (expenseList) {
    expenseList.replaceChildren();
    (data.latestExpenses || []).forEach((expense) => {
      const item = document.createElement('li');
      const details = document.createElement('span');
      const name = document.createElement('strong');
      const meta = document.createElement('small');
      name.textContent = expense.category;
      meta.textContent = `${expense.vendor_name} · ${formatCurrency(expense.amount)}`;
      details.append(name, meta);
      item.append(details, statusPill('Recorded'));
      expenseList.append(item);
    });
    if (!expenseList.children.length) {
      const empty = document.createElement('li');
      empty.className = 'empty-state';
      empty.textContent = selectedDate ? 'No expenses recorded on this date.' : 'No expenses recorded this month.';
      expenseList.append(empty);
    }
  }
  const expenseBadge = document.querySelector('.task-list')?.closest('.panel')?.querySelector('.panel-badge');
  if (expenseBadge) expenseBadge.textContent = `${summary.expenseCount || 0} ${selectedDate ? 'on this date' : 'this month'}`;
}

function renderPayments(data, overview) {
  const payments = data.payments || [];
  renderTable(document.getElementById('payment-table'), payments, [
    (payment) => payment.guest_name,
    (payment) => payment.invoice_number,
    (payment) => formatDate(payment.payment_date),
    (payment) => payment.method,
    (payment) => formatCurrency(payment.amount),
    (payment) => payment.source,
    (payment) => statusPill(payment.status || 'Received')
  ], (payment) => payment.status || 'Received', 'No payments have been recorded yet.');
  applyTableFilters('payment-table', 'payment-status-filter', 'payment-search');
  const summary = overview.summary || {};
  setSummaryCardLabels(['Payments received', 'Payment records', 'Outstanding invoices', 'Overdue invoices']);
  setSummaryCards([
    formatCurrency(summary.received),
    String(summary.paymentCount || 0),
    formatCurrency(summary.outstandingAmount),
    String(summary.overdueInvoices || 0)
  ]);
  setSummaryList([
    { label: 'Outstanding invoices', value: formatCurrency(summary.outstandingAmount) },
    { label: 'Payments received this month', value: formatCurrency(summary.received) },
    { label: 'Payment records this month', value: String(summary.paymentCount || 0) },
    { label: 'Overdue invoices', value: String(summary.overdueInvoices || 0) }
  ]);
}

function renderInvoices(data, overview) {
  const invoices = data.invoices || [];
  renderTable(document.getElementById('invoice-table'), invoices, [
    (invoice) => invoice.invoice_number,
    (invoice) => invoice.client_name,
    (invoice) => formatDate(invoice.due_date),
    (invoice) => formatCurrency(invoice.total_amount),
    (invoice) => statusPill(invoice.status),
    (invoice) => createInvoicePrintButton(invoice)
  ], (invoice) => invoice.status, 'No invoices have been issued yet.');
  applyTableFilters('invoice-table', 'invoice-status-filter', 'invoice-search');
  const summary = overview.summary || {};
  setSummaryList([
    { label: 'Invoices issued this month', value: String(summary.invoiceCount || 0) },
    { label: 'Total invoiced', value: formatCurrency(summary.invoiced) },
    { label: 'Collected against invoices', value: formatCurrency(summary.collected) },
    { label: 'Outstanding', value: formatCurrency(summary.outstandingAmount) }
  ]);
}

function renderExpenses(data, overview) {
  const expenses = data.expenses || [];
  renderTable(document.getElementById('expense-table'), expenses, [
    (expense) => expense.expense_ref,
    (expense) => expense.vendor_name,
    (expense) => formatDate(expense.expense_date),
    (expense) => expense.category,
    (expense) => formatCurrency(expense.amount),
    (expense) => createExpenseReceiptButton(expense),
    () => statusPill('Recorded')
  ], () => 'Recorded', 'No expenses have been recorded yet.');
  applyTableFilters('expense-table', 'expense-status-filter', 'expense-search');
  const summary = overview.summary || {};
  setSummaryList([
    { label: 'Expenses this month', value: formatCurrency(summary.expenses) },
    { label: 'Expense entries this month', value: String(summary.expenseCount || 0) },
    { label: 'Payroll this month', value: formatCurrency(summary.payroll) },
    { label: 'Net after expenses and payroll', value: formatCurrency(summary.received - summary.expenses - summary.payroll) }
  ]);
}

function renderPayroll(data) {
  const payroll = data.payroll || [];
  renderTable(document.getElementById('payroll-table'), payroll, [
    (record) => record.employee_name,
    (record) => record.department,
    (record) => formatCurrency(Number(record.basic_salary) + Number(record.bonus)),
    (record) => formatCurrency(record.deductions),
    (record) => formatCurrency(record.net_salary),
    () => statusPill('Recorded')
  ], () => 'Recorded', 'No payroll records have been added yet.');
  applyTableFilters('payroll-table', 'payroll-status-filter', 'payroll-search');
  const records = payroll.filter((record) => String(record.pay_date).slice(0, 7) === currentMonth);
  const gross = records.reduce((sum, record) => sum + Number(record.basic_salary) + Number(record.bonus), 0);
  const net = records.reduce((sum, record) => sum + Number(record.net_salary), 0);
  const deductions = records.reduce((sum, record) => sum + Number(record.deductions), 0);
  setSummaryCardLabels(['Gross payroll', 'Net payroll', 'Payroll records', 'Deductions']);
  setSummaryCards([
    formatCurrency(gross),
    formatCurrency(net),
    String(records.length),
    formatCurrency(deductions)
  ]);
  const employees = new Set(records.map((record) => record.employee_id));
  const bonusPool = records.reduce((sum, record) => sum + Number(record.bonus), 0);
  setSummaryList([
    { label: 'Most recent pay date', value: records[0] ? formatDate(records[0].pay_date) : '—' },
    { label: 'Employees this month', value: String(employees.size) },
    { label: 'Payroll records this month', value: String(records.length) },
    { label: 'Bonus pool this month', value: formatCurrency(bonusPool) }
  ]);
}

function renderReport(report) {
  latestReport = report;
  const summary = report.summary || {};
  const reportCards = {
    'Revenue summary': {
      labels: ['Payments received', 'Invoiced', 'Collected on invoices', 'Outstanding invoices'],
      values: [
        formatCurrency(summary.received),
        formatCurrency(summary.invoiced),
        formatCurrency(summary.collected),
        formatCurrency(Math.max(0, summary.invoiced - summary.collected))
      ]
    },
    'Expense overview': {
      labels: ['Expense total', 'Expense records', 'Payroll total', 'Net after costs'],
      values: [
        formatCurrency(summary.expenses),
        String(summary.expenseCount || 0),
        formatCurrency(summary.payroll),
        formatCurrency(report.netAfterCosts)
      ]
    },
    'Payroll report': {
      labels: ['Gross payroll', 'Net payroll', 'Deductions', 'Payroll records'],
      values: [
        formatCurrency(summary.payrollGross),
        formatCurrency(summary.payroll),
        formatCurrency(summary.payrollDeductions),
        String(summary.payrollCount || 0)
      ]
    },
    'Cash flow': {
      labels: ['Cash received', 'Operating expenses', 'Payroll', 'Net cash flow'],
      values: [
        formatCurrency(summary.received),
        formatCurrency(summary.expenses),
        formatCurrency(summary.payroll),
        formatCurrency(report.netAfterCosts)
      ]
    }
  };
  const cards = reportCards[report.reportType] || reportCards['Revenue summary'];
  setSummaryCardLabels(cards.labels);
  setSummaryCards(cards.values);
  setSummaryList([
    { label: 'Payments received', value: formatCurrency(summary.received) },
    { label: 'Invoices issued', value: formatCurrency(summary.invoiced) },
    { label: 'Expenses', value: formatCurrency(summary.expenses) },
    { label: 'Payroll', value: formatCurrency(summary.payroll) }
  ]);
}

function setFormValues(form, values) {
  Object.entries(values).forEach(([name, value]) => {
    const field = form.elements.namedItem(name);
    if (!field) return;
    if (field.type === 'checkbox') field.checked = Boolean(value);
    else field.value = value;
  });
}

async function loadSettings(data) {
  currentSettings = { ...currentSettings, ...(data.settings || {}) };
  setFormValues(settingsForm, currentSettings);
  setTheme(currentSettings.theme);
  const securitySummary = document.querySelector('.accountant-panel .accounting-grid .summary-list');
  if (securitySummary) {
    const hotelName = document.getElementById('hotel-name')?.textContent || 'Hotel';
    const values = [hotelName, 'Accountant', 'Database', currentSettings.notifications ? 'Enabled' : 'Disabled'];
    [...securitySummary.querySelectorAll('strong')].forEach((item, index) => {
      item.textContent = values[index] || '—';
    });
  }
}

function formPayload(form) {
  const values = Object.fromEntries(new FormData(form).entries());
  if (form.id === 'invoice-form') {
    values.tax_rate = Number(values.tax_rate);
  }
  if (form.id === 'settings-form') {
    values.session_timeout = Number(values.session_timeout);
    values.notifications = form.elements.notifications.checked;
  }
  return values;
}

function setupRecordForm(form, endpoint, feedback, successMessage) {
  form?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const submit = form.querySelector('[type="submit"]');
    if (submit) submit.disabled = true;
    showFeedback(feedback, '');
    try {
      const data = await apiRequest(endpoint, {
        method: 'POST',
        body: JSON.stringify(formPayload(form))
      });
      form.reset();
      setDefaultDates(form);
      showFeedback(feedback, data.message || successMessage);
      await refreshPage();
    } catch (error) {
      showFeedback(feedback, error.message, true);
    } finally {
      if (submit) submit.disabled = false;
    }
  });
}

function setDefaultDates(form) {
  form?.querySelectorAll('input[type="date"]').forEach((input) => {
    if (input.name === 'start_date') input.value = defaultStartDate;
    else input.value = todayValue;
  });
}

function csvCell(value) {
  return `"${String(value ?? '').replaceAll('"', '""')}"`;
}

function exportReport() {
  if (!latestReport) return;
  const summary = latestReport.summary || {};
  const property = currentHotel?.hotel_name || '';
  Promise.resolve(window.RefliteReportPdf?.open({
    title: latestReport.reportType || 'Financial report',
    property,
    period: `${latestReport.startDate} to ${latestReport.endDate}`,
    sections: [{
      title: 'Financial summary',
      columns: [{ label: 'Metric', key: 'metric' }, { label: 'Value', key: 'value' }],
      rows: [
        { metric: 'Payments received', value: formatCurrency(summary.received) },
        { metric: 'Payment count', value: summary.paymentCount || 0 },
        { metric: 'Invoices issued', value: formatCurrency(summary.invoiced) },
        { metric: 'Collected against invoices', value: formatCurrency(summary.collected) },
        { metric: 'Expenses', value: formatCurrency(summary.expenses) },
        { metric: 'Gross payroll', value: formatCurrency(summary.payrollGross) },
        { metric: 'Payroll', value: formatCurrency(summary.payroll) },
        { metric: 'Payroll deductions', value: formatCurrency(summary.payrollDeductions) },
        { metric: 'Net after costs', value: formatCurrency(latestReport.netAfterCosts) }
      ]
    }]
  })).catch((error) => showError(error.message));
}

async function loadPageData(overview, pageData) {
  if (overview?.user) setIdentity(overview.user);
  if (page === 'dashboard') return renderDashboard(pageData);
  if (page === 'payments') return renderPayments(pageData, overview);
  if (page === 'invoices') return renderInvoices(pageData, overview);
  if (page === 'expenses') return renderExpenses(pageData, overview);
  if (page === 'payroll') return renderPayroll(pageData);
  if (page === 'reports') return renderReport(pageData);
  if (page === 'settings') return loadSettings(pageData);
  throw new Error('Unknown accountant page.');
}

async function refreshPage() {
  clearError();
  try {
    const reportForm = document.getElementById('report-form');
    const reportQuery = page === 'reports' && reportForm
      ? `?start_date=${encodeURIComponent(reportForm.elements.start_date.value)}&end_date=${encodeURIComponent(reportForm.elements.end_date.value)}&report_type=${encodeURIComponent(reportForm.elements.report_type.value)}`
      : '';
      const dashboardDate = document.getElementById('finance-date')?.value;
      const pageEndpoint = page === 'dashboard'
        ? `/accountant/dashboard${dashboardDate ? `?date=${encodeURIComponent(dashboardDate)}` : ''}`
      : `/accountant/${page}${reportQuery}`;
    const overviewEndpoint = page === 'dashboard' ? pageEndpoint : '/accountant/dashboard';
    const [overview, pageData, settingsData] = await Promise.all([
      apiRequest(overviewEndpoint),
      page === 'dashboard' ? Promise.resolve(null) : apiRequest(pageEndpoint),
      page === 'settings' ? Promise.resolve(null) : apiRequest('/accountant/settings')
    ]);
    setHotel(overview.hotel);
    if (settingsData?.settings) {
      currentSettings = { ...currentSettings, ...settingsData.settings };
      setTheme(currentSettings.theme);
    }
    await loadPageData(overview, pageData || overview);
  } catch (error) {
    showError(error.message);
  }
}

const settingsForm = document.getElementById('settings-form');
const reportForm = document.getElementById('report-form');

if (initializeShell()) {
  void import('../notifications.js')
    .then(({ initializeNotificationCenter }) => initializeNotificationCenter())
    .catch((error) => console.error('Unable to initialize notifications:', error));
  clearDemoContent();
  setupRecordForm(document.getElementById('payment-form'), '/accountant/payments',
    document.getElementById('payment-feedback'), 'Payment recorded.');
  setupRecordForm(document.getElementById('invoice-form'), '/accountant/invoices',
    document.getElementById('invoice-feedback'), 'Invoice issued.');
  setupRecordForm(document.getElementById('expense-form'), '/accountant/expenses',
    document.getElementById('expense-feedback'), 'Expense recorded.');
  setupRecordForm(document.getElementById('payroll-form'), '/accountant/payroll',
    document.getElementById('payroll-feedback'), 'Payroll recorded.');

  settingsForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const submit = settingsForm.querySelector('[type="submit"]');
    if (submit) submit.disabled = true;
    showFeedback(document.getElementById('settings-feedback'), '');
    try {
      const data = await apiRequest('/accountant/settings', {
        method: 'PUT',
        body: JSON.stringify(formPayload(settingsForm))
      });
      currentSettings = data.settings;
      setTheme(currentSettings.theme);
      showFeedback(document.getElementById('settings-feedback'), data.message || 'Settings saved.');
    } catch (error) {
      showFeedback(document.getElementById('settings-feedback'), error.message, true);
    } finally {
      if (submit) submit.disabled = false;
    }
  });

  reportForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    await refreshPage();
  });
  document.getElementById('export-report-button')?.addEventListener('click', async () => {
    if (!latestReport) await refreshPage();
    exportReport();
  });
  document.getElementById('settings-form')?.addEventListener('reset', () => {
    window.setTimeout(() => {
      setFormValues(settingsForm, currentSettings);
    }, 0);
  });
  void refreshPage();
}
