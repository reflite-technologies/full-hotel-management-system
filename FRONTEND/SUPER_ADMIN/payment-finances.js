const API_BASE_URL = ['localhost', '127.0.0.1'].includes(window.location.hostname) &&
    window.location.port !== '5000'
    ? `http://${window.location.hostname}:5000/api`
    : '/api';
const LOGIN_URL = '../LOG-IN%20PAGE/log-in_page.html';
const PAYMENT_STATUSES = ['pending', 'paid', 'failed', 'refunded', 'partially_refunded'];
const SUBSCRIPTION_PLAN_NAMES = {
    monthly: 'Monthly',
    annual: 'Annual',
    biennial: '24 months'
};
const STATUS_COLORS = {
    pending: '#e88719',
    paid: '#10a87a',
    failed: '#df5364',
    refunded: '#7650ed',
    partially_refunded: '#a77af5'
};
const numberFormatter = new Intl.NumberFormat();
let payments = [];
let currentPage = 1;
let requestController;
let searchTimer;
let hotelFilterError = '';

function getStoredUser() {
    try {
        return JSON.parse(localStorage.getItem('reflite_user') || 'null');
    } catch (error) {
        console.error('Unable to read the saved user profile:', error);
        return null;
    }
}

function redirectToLogin() {
    localStorage.removeItem('reflite_token');
    localStorage.removeItem('reflite_user');
    window.location.replace(LOGIN_URL);
}

function authenticatedFetch(url, options = {}) {
    const token = localStorage.getItem('reflite_token');
    if (typeof token !== 'string' || !token.trim()) {
        redirectToLogin();
        throw new Error('Your session has expired. Sign in again.');
    }
    const headers = new Headers(options.headers || {});
    headers.set('Authorization', `Bearer ${token}`);
    return fetch(url, { ...options, headers });
}

async function readResponse(response) {
    let data;
    try {
        data = await response.json();
    } catch (error) {
        throw new Error('The server returned an unreadable response.');
    }
    if (response.status === 401) {
        redirectToLogin();
        throw new Error(data.message || 'Your session has expired. Sign in again.');
    }
    if (!response.ok) throw new Error(data.message || `Request failed (${response.status}).`);
    return data;
}

function showMessage(message, isError = false) {
    const element = document.getElementById('finance-message');
    element.textContent = message;
    element.hidden = !message;
    element.classList.toggle('is-error', isError);
    element.setAttribute('role', isError ? 'alert' : 'status');
}

function showHotelFilterError() {
    if (hotelFilterError) showMessage(`Hotel filters could not be loaded: ${hotelFilterError}`, true);
}

function formatCurrency(value) {
    const safeCurrency = 'KES';
    try {
        return new Intl.NumberFormat(undefined, {
            style: 'currency',
            currency: safeCurrency,
            maximumFractionDigits: 2
        }).format(Number(value) || 0);
    } catch (error) {
        return `${safeCurrency} ${(Number(value) || 0).toFixed(2)}`;
    }
}

function formatDate(value) {
    if (!value) return '—';
    const normalized = value instanceof Date
        ? value.toISOString().slice(0, 10)
        : String(value).slice(0, 10);
    const date = new Date(`${normalized}T00:00:00.000Z`);
    return Number.isNaN(date.getTime())
        ? '—'
        : new Intl.DateTimeFormat(undefined, {
            year: 'numeric',
            month: 'short',
            day: 'numeric',
            timeZone: 'UTC'
        }).format(date);
}

function getFilters() {
    return {
        search: document.getElementById('finance-search').value.trim(),
        hotel: document.getElementById('finance-hotel').value,
        status: document.getElementById('finance-status').value,
        method: document.getElementById('finance-method').value,
        startDate: document.getElementById('finance-date-from').value,
        endDate: document.getElementById('finance-date-to').value
    };
}

function createCell(text) {
    const cell = document.createElement('td');
    cell.textContent = text;
    return cell;
}

function showTableState(message) {
    const row = document.createElement('tr');
    const cell = createCell(message);
    cell.className = 'finance-table-state';
    cell.colSpan = 10;
    row.append(cell);
    document.getElementById('finance-table-body').replaceChildren(row);
}

function renderTable() {
    const tbody = document.getElementById('finance-table-body');
    const pageSize = Number(document.getElementById('finance-page-size').value) || 10;
    const pageCount = Math.ceil(payments.length / pageSize);
    currentPage = Math.min(currentPage, Math.max(pageCount, 1));
    const offset = (currentPage - 1) * pageSize;
    const pagePayments = payments.slice(offset, offset + pageSize);

    if (!pagePayments.length) {
        showTableState('No payments match the selected filters.');
    } else {
        const rows = pagePayments.map((payment) => {
            const row = document.createElement('tr');
            const paymentId = payment.payment_id;
            const status = String(payment.payment_status || 'unknown');
            const statusCell = document.createElement('td');
            const statusBadge = document.createElement('span');
            statusBadge.className = `finance-status ${PAYMENT_STATUSES.includes(status) ? status : 'unknown'}`;
            statusBadge.textContent = status.replaceAll('_', ' ');
            statusCell.append(statusBadge);
            const isSubscription = payment.payment_type === 'subscription' || Boolean(payment.subscription_payment_id);
            if (isSubscription) {
                const approvalStatus = String(payment.subscription_payment_status || '');
                const approvalText = document.createElement('small');
                approvalText.className = 'finance-approval-status';
                const approvalLabels = {
                    approval_pending: 'Awaiting Super Admin approval',
                    approved: 'Approved',
                    review: 'Manual review required',
                    pending: 'Awaiting M-Pesa confirmation',
                    failed: 'Payment failed'
                };
                approvalText.textContent = approvalLabels[approvalStatus] || approvalStatus.replaceAll('_', ' ');
                if (approvalText.textContent) statusCell.append(approvalText);

                if (approvalStatus === 'approval_pending') {
                    const button = document.createElement('button');
                    button.className = 'finance-button primary subscription-approve-button';
                    button.type = 'button';
                    button.dataset.approveSubscriptionPayment = payment.subscription_payment_id;
                    button.textContent = 'Approve & activate';
                    statusCell.append(button);
                }
            }
            row.append(
                createCell(`#${paymentId}`),
                createCell(isSubscription ? 'Subscription' : 'Reservation'),
                createCell(isSubscription
                    ? `${SUBSCRIPTION_PLAN_NAMES[payment.subscription_plan_code] || payment.subscription_plan_code || 'Hotel'} plan`
                    : payment.reservation_id ? `#${payment.reservation_id}` : '—'),
                createCell(isSubscription
                    ? payment.subscription_phone_number || 'Hotel subscription'
                    : payment.guest_name || (payment.user_id ? `Guest #${payment.user_id}` : 'Guest')),
                createCell(payment.hotel_name || `Hotel #${payment.hotel_id}`),
                createCell(String(payment.payment_method || 'other').replaceAll('_', ' ')),
                createCell(payment.transaction_reference || '—'),
                createCell(formatDate(payment.paid_at || payment.created_at)),
                createCell(formatCurrency(payment.amount, payment.currency)),
                statusCell
            );
            return row;
        });
        tbody.replaceChildren(...rows);
    }

    const first = payments.length ? offset + 1 : 0;
    const last = Math.min(offset + pageSize, payments.length);
    document.getElementById('finance-table-summary').textContent =
        `Showing ${numberFormatter.format(first)}–${numberFormatter.format(last)} of ${numberFormatter.format(payments.length)} transactions`;
    document.getElementById('finance-page-info').textContent =
        `Page ${pageCount ? currentPage : 0} of ${pageCount}`;
    document.getElementById('finance-previous').disabled = currentPage <= 1;
    document.getElementById('finance-next').disabled = currentPage >= pageCount;
    document.getElementById('finance-export').disabled = payments.length === 0;
}

function renderKpis(kpis = {}) {
    document.getElementById('finance-kpi-count').textContent =
        numberFormatter.format(Number(kpis.transactionCount) || 0);
    document.getElementById('finance-kpi-collected').textContent = formatCurrency(kpis.paidAmount);
    document.getElementById('finance-kpi-pending').textContent = formatCurrency(kpis.pendingAmount);
    document.getElementById('finance-kpi-refunded').textContent = formatCurrency(kpis.refundedAmount);
}

function makeSvgElement(name, attributes = {}) {
    const element = document.createElementNS('http://www.w3.org/2000/svg', name);
    Object.entries(attributes).forEach(([key, value]) => element.setAttribute(key, value));
    return element;
}

function renderTrendChart(series = []) {
    const container = document.getElementById('finance-trend-chart');
    container.replaceChildren();
    if (!series.length) {
        container.textContent = 'No collection data available for these filters.';
        return;
    }

    const width = 620;
    const height = 190;
    const padding = { top: 16, right: 18, bottom: 34, left: 48 };
    const max = Math.max(...series.map((item) => Number(item.paidAmount) || 0), 1);
    const plotWidth = width - padding.left - padding.right;
    const plotHeight = height - padding.top - padding.bottom;
    const points = series.map((item, index) => ({
        x: padding.left + (series.length === 1 ? plotWidth / 2 : (index / (series.length - 1)) * plotWidth),
        y: padding.top + plotHeight - ((Number(item.paidAmount) || 0) / max) * plotHeight
    }));
    const svg = makeSvgElement('svg', {
        viewBox: `0 0 ${width} ${height}`,
        role: 'presentation',
        focusable: 'false',
        class: 'finance-trend-svg'
    });
    for (let index = 0; index < 4; index += 1) {
        const y = padding.top + (plotHeight * index) / 3;
        svg.append(makeSvgElement('line', {
            x1: padding.left, y1: y, x2: width - padding.right, y2: y, class: 'finance-grid-line'
        }));
    }
    const path = points.map((point, index) => `${index ? 'L' : 'M'} ${point.x} ${point.y}`).join(' ');
    svg.append(makeSvgElement('path', { d: path, class: 'finance-trend-line' }));
    points.forEach((point) => svg.append(makeSvgElement('circle', {
        cx: point.x, cy: point.y, r: 3.5, class: 'finance-trend-point'
    })));

    new Set([0, Math.floor((series.length - 1) / 2), series.length - 1]).forEach((index) => {
        const label = makeSvgElement('text', {
            x: points[index].x,
            y: height - 7,
            'text-anchor': index === 0 ? 'start' : index === series.length - 1 ? 'end' : 'middle',
            class: 'finance-chart-label'
        });
        label.textContent = formatDate(series[index].date);
        svg.append(label);
    });

    const total = series.reduce((sum, item) => sum + (Number(item.paidAmount) || 0), 0);
    const annotation = makeSvgElement('text', {
        x: width - padding.right,
        y: padding.top + 2,
        'text-anchor': 'end',
        class: 'finance-chart-label'
    });
    annotation.textContent = `Collected: ${formatCurrency(total)}`;
    svg.append(annotation);
    container.append(svg);
}

function renderStatusChart(statusCounts = {}) {
    const container = document.getElementById('finance-status-chart');
    container.replaceChildren();
    const entries = Object.entries(statusCounts).filter(([, count]) => Number(count) > 0);
    const total = entries.reduce((sum, [, count]) => sum + Number(count), 0);
    if (!total) {
        container.textContent = 'No payment status data available.';
        return;
    }

    let offset = 0;
    const slices = entries.map(([status, count], index) => {
        const end = offset + (Number(count) / total) * 100;
        const color = STATUS_COLORS[status] || `hsl(${(index * 67) % 360} 55% 55%)`;
        const slice = `${color} ${offset}% ${end}%`;
        offset = end;
        return slice;
    });
    const layout = document.createElement('div');
    layout.className = 'finance-status-layout';
    const donut = document.createElement('div');
    donut.className = 'finance-status-donut';
    donut.style.background = `conic-gradient(${slices.join(', ')})`;
    donut.setAttribute('aria-hidden', 'true');
    const count = document.createElement('span');
    count.textContent = numberFormatter.format(total);
    donut.append(count);

    const legend = document.createElement('ul');
    legend.className = 'finance-status-legend';
    entries.forEach(([status, value], index) => {
        const item = document.createElement('li');
        const swatch = document.createElement('span');
        swatch.className = 'finance-status-swatch';
        swatch.style.backgroundColor = STATUS_COLORS[status] || `hsl(${(index * 67) % 360} 55% 55%)`;
        const text = document.createElement('span');
        text.textContent = `${status.replaceAll('_', ' ')}: ${numberFormatter.format(Number(value))}`;
        item.append(swatch, text);
        legend.append(item);
    });
    layout.append(donut, legend);
    container.append(layout);
}

function renderMethodChart(methodCounts = []) {
    const container = document.getElementById('finance-method-chart');
    container.replaceChildren();
    const methods = methodCounts.filter((item) => Number(item.paymentCount) > 0);
    const max = Math.max(...methods.map((item) => Number(item.paidAmount) || 0), 1);
    if (!methods.length) {
        container.textContent = 'No payment method data available.';
        return;
    }

    methods.forEach((method) => {
        const row = document.createElement('div');
        row.className = 'finance-method-row';
        const label = document.createElement('span');
        label.textContent = String(method.paymentMethod || 'other').replaceAll('_', ' ');
        const track = document.createElement('span');
        track.className = 'finance-method-bar-track';
        const bar = document.createElement('span');
        bar.className = 'finance-method-bar';
        bar.style.width = `${Math.max((Number(method.paidAmount) / max) * 100, 2)}%`;
        track.append(bar);
        const amount = document.createElement('strong');
        amount.textContent = formatCurrency(method.paidAmount);
        row.append(label, track, amount);
        container.append(row);
    });
}

async function loadHotels() {
    const data = await readResponse(await authenticatedFetch(`${API_BASE_URL}/super-admin/hotels`));
    if (!Array.isArray(data.hotels)) throw new Error('The server returned an invalid hotel list.');
    const select = document.getElementById('finance-hotel');
    const options = [new Option('All hotels', '')];
    data.hotels.forEach((hotel) => options.push(
        new Option(hotel.hotel_name || `Hotel #${hotel.hotel_id}`, hotel.hotel_id)
    ));
    select.replaceChildren(...options);
}

async function loadPayments() {
    const filters = getFilters();
    const refresh = document.getElementById('finance-refresh');
    const summary = document.getElementById('finance-table-summary');
    const params = new URLSearchParams();
    if (filters.search) params.set('search', filters.search);
    if (filters.hotel) params.set('hotel_id', filters.hotel);
    if (filters.status) params.set('payment_status', filters.status);
    if (filters.method) params.set('payment_method', filters.method);
    if (filters.startDate) params.set('start_date', filters.startDate);
    if (filters.endDate) params.set('end_date', filters.endDate);

    if (filters.startDate && filters.endDate && filters.startDate > filters.endDate) {
        if (requestController) requestController.abort();
        requestController = undefined;
        refresh.disabled = false;
        showMessage('The start date must be on or before the end date.', true);
        return;
    }

    if (requestController) requestController.abort();
    requestController = new AbortController();
    const controller = requestController;
    refresh.disabled = true;
    summary.textContent = 'Loading transactions…';
    showMessage('');
    try {
        const data = await readResponse(await authenticatedFetch(
            `${API_BASE_URL}/super-admin/payments?${params}`,
            { signal: controller.signal }
        ));
        if (!Array.isArray(data.payments)) throw new Error('The server returned an invalid payment list.');
        payments = data.payments;
        currentPage = 1;
        renderKpis(data.kpis);
        renderTable();
        renderTrendChart(Array.isArray(data.trendSeries) ? data.trendSeries : []);
        renderStatusChart(data.statusCounts || {});
        renderMethodChart(Array.isArray(data.methodCounts) ? data.methodCounts : []);
        showHotelFilterError();
    } catch (error) {
        if (error.name === 'AbortError') return;
        console.error('Failed to load payment data:', error);
        showMessage(error.message || 'Unable to load payment data. Please try again.', true);
        summary.textContent = 'Unable to load transaction data.';
        showTableState('Payment data could not be loaded. Use Refresh to try again.');
    } finally {
        if (requestController === controller) refresh.disabled = false;
    }
}

function csvCell(value) {
    let text = String(value ?? '');
    if (/^[=+\-@]/.test(text)) text = `'${text}`;
    return `"${text.replaceAll('"', '""')}"`;
}

function exportCsv() {
    const columns = [
        ['Payment ID', (item) => item.payment_id],
        ['Type', (item) => item.payment_type || 'reservation'],
        ['Reservation ID', (item) => item.reservation_id],
        ['Subscription plan', (item) => item.subscription_plan_code || ''],
        ['Guest / M-Pesa number', (item) => item.payment_type === 'subscription'
            ? item.subscription_phone_number || ''
            : item.guest_name || (item.user_id ? `Guest #${item.user_id}` : '')],
        ['Property', (item) => item.hotel_name || `Hotel #${item.hotel_id}`],
        ['Method', (item) => item.payment_method],
        ['Transaction reference', (item) => item.transaction_reference || ''],
        ['Payment date', (item) => item.paid_at || item.created_at],
        ['Amount', (item) => item.amount],
        ['Currency', () => 'KES'],
        ['Refunded amount', (item) => item.refunded_amount],
        ['Status', (item) => item.payment_status]
    ];
    const csv = [
        columns.map(([label]) => csvCell(label)).join(','),
        ...payments.map((payment) => columns.map(([, value]) => csvCell(value(payment))).join(','))
    ].join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'reflite-payments.csv';
    link.click();
    URL.revokeObjectURL(url);
}

function setTheme(theme) {
    const isDark = theme === 'dark';
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    const button = document.querySelector('.mode');
    button.querySelector('i').className = isDark ? 'fa-regular fa-sun' : 'fa-regular fa-moon';
    button.setAttribute('aria-label', `Switch to ${isDark ? 'light' : 'dark'} mode`);
    button.title = `Switch to ${isDark ? 'light' : 'dark'} mode`;
}

function initializeProfile() {
    const user = getStoredUser();
    if (!user || user.role !== 'super_admin') {
        redirectToLogin();
        return false;
    }

    const name = user.name || user.email || 'Super Admin';
    document.querySelectorAll('.user-information .name').forEach((element) => {
        element.textContent = name;
    });
    const email = document.querySelector('#profile-menu .user-information .email');
    if (email && user.email) email.textContent = user.email;

    const trigger = document.querySelector('.user-details');
    const menu = document.getElementById('profile-menu');
    const toggleMenu = (open) => {
        menu.classList.toggle('is-open', open);
        trigger.setAttribute('aria-expanded', String(open));
    };
    trigger.addEventListener('click', () => toggleMenu(!menu.classList.contains('is-open')));
    trigger.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            toggleMenu(!menu.classList.contains('is-open'));
        }
    });
    document.addEventListener('click', (event) => {
        if (!trigger.contains(event.target) && !menu.contains(event.target)) toggleMenu(false);
    });
    document.querySelector('.log-out').addEventListener('click', redirectToLogin);
    document.querySelector('.mode').addEventListener('click', () => {
        const nextTheme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
        localStorage.setItem('super-admin-theme', nextTheme);
        setTheme(nextTheme);
    });
    setTheme(localStorage.getItem('super-admin-theme') === 'dark' ? 'dark' : 'light');
    return true;
}

document.addEventListener('DOMContentLoaded', async () => {
    if (!localStorage.getItem('reflite_token')) {
        redirectToLogin();
        return;
    }
    if (!initializeProfile()) return;

    document.getElementById('finance-search').addEventListener('input', () => {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(loadPayments, 300);
    });
    ['finance-hotel', 'finance-status', 'finance-method', 'finance-date-from', 'finance-date-to']
        .forEach((id) => document.getElementById(id).addEventListener('change', loadPayments));
    document.getElementById('finance-page-size').addEventListener('change', () => {
        currentPage = 1;
        renderTable();
    });
    document.getElementById('finance-refresh').addEventListener('click', loadPayments);
    document.getElementById('finance-table-body').addEventListener('click', async (event) => {
        const button = event.target.closest('[data-approve-subscription-payment]');
        if (!button) return;

        const paymentId = button.dataset.approveSubscriptionPayment;
        button.disabled = true;
        showMessage(`Approving subscription payment #${paymentId}…`);
        try {
            const data = await readResponse(await authenticatedFetch(
                `${API_BASE_URL}/super-admin/subscription-payments/${encodeURIComponent(paymentId)}/approve`,
                { method: 'POST' }
            ));
            await loadPayments();
            showMessage(data.message || 'Subscription payment approved.');
        } catch (error) {
            console.error('Failed to approve subscription payment:', error);
            const errorMessage = error.message || 'Unable to approve subscription payment.';
            await loadPayments();
            showMessage(errorMessage, true);
        }
    });
    document.getElementById('finance-export').addEventListener('click', exportCsv);
    document.getElementById('finance-previous').addEventListener('click', () => {
        if (currentPage > 1) {
            currentPage -= 1;
            renderTable();
        }
    });
    document.getElementById('finance-next').addEventListener('click', () => {
        const pageCount = Math.ceil(payments.length / Number(document.getElementById('finance-page-size').value));
        if (currentPage < pageCount) {
            currentPage += 1;
            renderTable();
        }
    });

    try {
        await loadHotels();
    } catch (error) {
        console.error('Failed to load hotel filters:', error);
        hotelFilterError = error.message || 'Unable to load hotels.';
        showHotelFilterError();
    }
    await loadPayments();
});
