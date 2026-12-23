const API_BASE_URL = ['localhost', '127.0.0.1'].includes(window.location.hostname) &&
    window.location.port !== '5000'
    ? `http://${window.location.hostname}:5000/api`
    : '/api';
const LOGIN_URL = '../LOG-IN%20PAGE/log-in_page.html';
const VALID_STATUSES = ['pending', 'confirmed', 'checked_in', 'checked_out', 'cancelled'];
const STATUS_COLORS = {
    pending: '#e88719',
    confirmed: '#10a87a',
    checked_in: '#1685ee',
    checked_out: '#7650ed',
    cancelled: '#df5364'
};
const numberFormatter = new Intl.NumberFormat();
let reservations = [];
let currentPage = 1;
let requestController;
let searchTimer;
let hotelFilterError = '';
let reservationLoadError = '';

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
    if (!response.ok) {
        throw new Error(data.message || `Request failed (${response.status}).`);
    }
    return data;
}

function showMessage(message, isError = false) {
    const element = document.getElementById('reservation-page-message');
    element.textContent = message;
    element.hidden = !message;
    element.classList.toggle('is-error', isError);
    element.setAttribute('role', isError ? 'alert' : 'status');
}

function showLoadErrors() {
    const messages = [];
    if (hotelFilterError) messages.push(`Hotel filters could not be loaded: ${hotelFilterError}`);
    if (reservationLoadError) messages.push(`Reservations could not be loaded: ${reservationLoadError}`);
    showMessage(messages.join(' '), messages.length > 0);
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

function formatCurrency(value) {
    return new Intl.NumberFormat(undefined, {
        style: 'currency',
        currency: 'KES',
        maximumFractionDigits: 2
    }).format(Number(value) || 0);
}

function getFilters() {
    return {
        search: document.getElementById('reservation-search').value.trim(),
        status: document.getElementById('reservation-status').value,
        hotelId: document.getElementById('reservation-property').value,
        startDate: document.getElementById('reservation-date-from').value,
        endDate: document.getElementById('reservation-date-to').value
    };
}

function createCell(text, className = '') {
    const cell = document.createElement('td');
    if (className) cell.className = className;
    cell.textContent = text;
    return cell;
}

function showTableState(message, icon = 'fa-calendar-xmark') {
    const tbody = document.getElementById('reservation-table-body');
    const row = document.createElement('tr');
    const cell = document.createElement('td');
    cell.className = 'reservation-table-state';
    cell.colSpan = 9;
    const iconElement = document.createElement('i');
    iconElement.className = `fa-regular ${icon}`;
    iconElement.setAttribute('aria-hidden', 'true');
    const text = document.createElement('span');
    text.textContent = message;
    cell.append(iconElement, text);
    row.append(cell);
    tbody.replaceChildren(row);
}

function createStatusControl(reservation) {
    const wrapper = document.createElement('div');
    wrapper.className = 'reservation-status-action';

    const select = document.createElement('select');
    select.className = 'reservation-row-status';
    select.setAttribute('aria-label', `Update status for reservation ${reservation.reservation_id}`);
    for (const status of VALID_STATUSES) {
        const option = document.createElement('option');
        option.value = status;
        option.textContent = status.replaceAll('_', ' ');
        option.selected = status === reservation.reservation_status;
        select.append(option);
    }

    const button = document.createElement('button');
    button.className = 'reservation-save-status';
    button.type = 'button';
    button.textContent = 'Save';
    button.disabled = true;
    button.dataset.reservationId = String(reservation.reservation_id);
    button.setAttribute('aria-label', `Save status for reservation ${reservation.reservation_id}`);
    select.addEventListener('change', () => {
        button.disabled = select.value === reservation.reservation_status;
    });

    wrapper.append(select, button);
    return wrapper;
}

function renderTable() {
    const tbody = document.getElementById('reservation-table-body');
    const pageSize = Number(document.getElementById('reservation-page-size').value) || 10;
    const pageCount = Math.ceil(reservations.length / pageSize);
    currentPage = Math.min(currentPage, Math.max(pageCount, 1));
    const offset = (currentPage - 1) * pageSize;
    const rows = reservations.slice(offset, offset + pageSize);

    if (!rows.length) {
        showTableState('No reservations match the selected filters.');
    } else {
        const rowElements = rows.map((reservation) => {
            const row = document.createElement('tr');
            const guest = reservation.guest_name || `Guest #${reservation.user_id}`;
            const room = reservation.room_number
                ? `${reservation.room_number}${reservation.room_type ? ` (${reservation.room_type})` : ''}`
                : `Room #${reservation.room_id}`;
            const statusCell = document.createElement('td');
            const badge = document.createElement('span');
            const status = String(reservation.reservation_status || 'unknown');
            badge.className = `status-badge status-${VALID_STATUSES.includes(status) ? status : 'unknown'}`;
            badge.textContent = status.replaceAll('_', ' ');
            statusCell.append(badge);

            row.append(
                createCell(`#${reservation.reservation_id}`),
                createCell(guest),
                createCell(reservation.hotel_name || `Hotel #${reservation.hotel_id}`),
                createCell(room),
                createCell(formatDate(reservation.check_in_date)),
                createCell(formatDate(reservation.check_out_date)),
                createCell(formatCurrency(reservation.total_price)),
                statusCell
            );
            const actions = document.createElement('td');
            actions.append(createStatusControl(reservation));
            row.append(actions);
            return row;
        });
        tbody.replaceChildren(...rowElements);
    }

    const first = reservations.length ? offset + 1 : 0;
    const last = Math.min(offset + pageSize, reservations.length);
    document.getElementById('reservation-table-summary').textContent =
        `Showing ${numberFormatter.format(first)}–${numberFormatter.format(last)} of ${numberFormatter.format(reservations.length)} reservations`;
    document.getElementById('reservation-page-info').textContent =
        `Page ${pageCount ? currentPage : 0} of ${pageCount}`;
    document.getElementById('reservation-previous').disabled = currentPage <= 1;
    document.getElementById('reservation-next').disabled = currentPage >= pageCount;
    document.getElementById('reservation-export').disabled = reservations.length === 0;
}

function renderKpis(kpis = {}) {
    document.getElementById('kpi-total-reservations').textContent =
        numberFormatter.format(Number(kpis.totalReservations) || 0);
    document.getElementById('kpi-pending-reservations').textContent =
        numberFormatter.format(Number(kpis.pendingCount) || 0);
    document.getElementById('kpi-confirmed-reservations').textContent =
        numberFormatter.format(Number(kpis.confirmedCount) || 0);
    document.getElementById('kpi-booking-value').textContent = formatCurrency(kpis.bookingValue);
}

function makeSvgElement(name, attributes = {}) {
    const element = document.createElementNS('http://www.w3.org/2000/svg', name);
    for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
    return element;
}

function renderTrendChart(series = []) {
    const container = document.getElementById('reservation-trend-chart');
    container.replaceChildren();
    if (!series.length) {
        container.textContent = 'No trend data available for these filters.';
        return;
    }

    const width = 640;
    const height = 180;
    const padding = { top: 16, right: 18, bottom: 34, left: 34 };
    const values = series.map((item) => Number(item.count) || 0);
    const max = Math.max(...values, 1);
    const plotWidth = width - padding.left - padding.right;
    const plotHeight = height - padding.top - padding.bottom;
    const points = series.map((item, index) => ({
        x: padding.left + (series.length === 1 ? plotWidth / 2 : (index / (series.length - 1)) * plotWidth),
        y: padding.top + plotHeight - ((Number(item.count) || 0) / max) * plotHeight
    }));

    const svg = makeSvgElement('svg', {
        viewBox: `0 0 ${width} ${height}`,
        role: 'presentation',
        focusable: 'false',
        class: 'reservation-trend-svg'
    });
    for (let index = 0; index < 4; index += 1) {
        const y = padding.top + (plotHeight * index) / 3;
        svg.append(makeSvgElement('line', {
            x1: padding.left, y1: y, x2: width - padding.right, y2: y, class: 'chart-grid-line'
        }));
    }
    const path = points.map((point, index) => `${index ? 'L' : 'M'} ${point.x} ${point.y}`).join(' ');
    svg.append(makeSvgElement('path', { d: path, class: 'reservation-trend-line' }));
    points.forEach((point) => svg.append(makeSvgElement('circle', {
        cx: point.x, cy: point.y, r: 3.5, class: 'reservation-trend-point'
    })));

    const labelIndexes = new Set([0, Math.floor((series.length - 1) / 2), series.length - 1]);
    labelIndexes.forEach((index) => {
        const label = makeSvgElement('text', {
            x: points[index].x,
            y: height - 7,
            'text-anchor': index === 0 ? 'start' : index === series.length - 1 ? 'end' : 'middle',
            class: 'chart-axis-label'
        });
        label.textContent = formatDate(series[index].date);
        svg.append(label);
    });
    container.append(svg);
}

function renderStatusChart(statusCounts = {}) {
    const container = document.getElementById('reservation-status-chart');
    container.replaceChildren();
    const entries = Object.entries(statusCounts).filter(([, count]) => Number(count) > 0);
    const total = entries.reduce((sum, [, count]) => sum + Number(count), 0);
    if (!total) {
        container.textContent = 'No reservation status data available.';
        return;
    }

    let offset = 0;
    const stops = entries.map(([status, count], index) => {
        const end = offset + (Number(count) / total) * 100;
        const color = STATUS_COLORS[status] || `hsl(${(index * 67) % 360} 55% 55%)`;
        const stop = `${color} ${offset}% ${end}%`;
        offset = end;
        return stop;
    });

    const layout = document.createElement('div');
    layout.className = 'reservation-status-layout';
    const donut = document.createElement('div');
    donut.className = 'reservation-status-donut';
    donut.style.background = `conic-gradient(${stops.join(', ')})`;
    donut.setAttribute('aria-hidden', 'true');
    const center = document.createElement('span');
    center.textContent = numberFormatter.format(total);
    donut.append(center);

    const legend = document.createElement('ul');
    legend.className = 'reservation-status-legend';
    entries.forEach(([status, count], index) => {
        const item = document.createElement('li');
        const swatch = document.createElement('span');
        swatch.className = 'reservation-status-swatch';
        swatch.style.backgroundColor = STATUS_COLORS[status] || `hsl(${(index * 67) % 360} 55% 55%)`;
        const label = document.createElement('span');
        label.textContent = `${status.replaceAll('_', ' ')}: ${numberFormatter.format(Number(count))}`;
        item.append(swatch, label);
        legend.append(item);
    });
    layout.append(donut, legend);
    container.append(layout);
}

async function loadHotels() {
    const select = document.getElementById('reservation-property');
    const data = await readResponse(await authenticatedFetch(`${API_BASE_URL}/super-admin/hotels`));
    if (!Array.isArray(data.hotels)) throw new Error('The server returned an invalid hotel list.');
    const options = [new Option('All hotels', '')];
    data.hotels.forEach((hotel) => options.push(new Option(hotel.hotel_name || `Hotel #${hotel.hotel_id}`, hotel.hotel_id)));
    select.replaceChildren(...options);
}

async function loadReservations() {
    const filters = getFilters();
    const message = document.getElementById('reservation-table-summary');
    const refresh = document.getElementById('reservation-refresh');
    const params = new URLSearchParams();
    if (filters.search) params.set('search', filters.search);
    if (filters.status) params.set('status', filters.status);
    if (filters.hotelId) params.set('hotel_id', filters.hotelId);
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
    message.textContent = 'Loading reservations…';
    refresh.disabled = true;
    reservationLoadError = '';
    showLoadErrors();
    try {
        const data = await readResponse(await authenticatedFetch(
            `${API_BASE_URL}/super-admin/reservations?${params}`,
            { signal: controller.signal }
        ));
        if (!Array.isArray(data.reservations)) throw new Error('The server returned an invalid reservation list.');
        reservations = data.reservations;
        currentPage = 1;
        renderKpis(data.kpis);
        renderTable();
        renderTrendChart(Array.isArray(data.trendSeries) ? data.trendSeries : []);
        renderStatusChart(data.statusCounts || {});
        showLoadErrors();
    } catch (error) {
        if (error.name === 'AbortError') return;
        console.error('Failed to load reservations:', error);
        reservationLoadError = error.message || 'Unable to load reservations. Please try again.';
        showLoadErrors();
        message.textContent = 'Unable to load reservation data.';
        showTableState('Reservation data could not be loaded. Use Refresh to try again.', 'fa-triangle-exclamation');
    } finally {
        if (requestController === controller) {
            refresh.disabled = false;
        }
    }
}

function csvCell(value) {
    let text = String(value ?? '');
    if (/^[=+\-@]/.test(text)) text = `'${text}`;
    return `"${text.replaceAll('"', '""')}"`;
}

function exportCsv() {
    const columns = [
        ['Reservation ID', (item) => item.reservation_id],
        ['Guest', (item) => item.guest_name || `Guest #${item.user_id}`],
        ['Email', (item) => item.guest_email || ''],
        ['Property', (item) => item.hotel_name || `Hotel #${item.hotel_id}`],
        ['Room', (item) => item.room_number || item.room_id],
        ['Check-in', (item) => item.check_in_date],
        ['Check-out', (item) => item.check_out_date],
        ['Total', (item) => item.total_price],
        ['Status', (item) => item.reservation_status]
    ];
    const csv = [
        columns.map(([label]) => csvCell(label)).join(','),
        ...reservations.map((item) => columns.map(([, getValue]) => csvCell(getValue(item))).join(','))
    ].join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'reflite-reservations.csv';
    link.click();
    URL.revokeObjectURL(url);
}

async function updateReservationStatus(button) {
    const reservationId = button.dataset.reservationId;
    const select = button.parentElement.querySelector('.reservation-row-status');
    if (!VALID_STATUSES.includes(select.value)) return;

    button.disabled = true;
    button.textContent = 'Saving…';
    try {
        await readResponse(await authenticatedFetch(
            `${API_BASE_URL}/super-admin/reservations/${encodeURIComponent(reservationId)}/status`,
            {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ reservation_status: select.value })
            }
        ));
        showMessage(`Reservation #${reservationId} status updated.`);
        await loadReservations();
    } catch (error) {
        console.error(`Failed to update reservation ${reservationId}:`, error);
        showMessage(error.message || 'Unable to update reservation status.', true);
        button.disabled = false;
        button.textContent = 'Save';
    }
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
        return;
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
}

document.addEventListener('DOMContentLoaded', async () => {
    initializeProfile();
    if (!localStorage.getItem('reflite_token') || !getStoredUser() || getStoredUser().role !== 'super_admin') return;

    document.getElementById('reservation-search').addEventListener('input', () => {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(loadReservations, 300);
    });
    ['reservation-status', 'reservation-property', 'reservation-date-from', 'reservation-date-to']
        .forEach((id) => document.getElementById(id).addEventListener('change', loadReservations));
    document.getElementById('reservation-page-size').addEventListener('change', () => {
        currentPage = 1;
        renderTable();
    });
    document.getElementById('reservation-refresh').addEventListener('click', loadReservations);
    document.getElementById('reservation-export').addEventListener('click', exportCsv);
    document.getElementById('reservation-previous').addEventListener('click', () => {
        if (currentPage > 1) {
            currentPage -= 1;
            renderTable();
        }
    });
    document.getElementById('reservation-next').addEventListener('click', () => {
        const pageCount = Math.ceil(reservations.length / Number(document.getElementById('reservation-page-size').value));
        if (currentPage < pageCount) {
            currentPage += 1;
            renderTable();
        }
    });
    document.getElementById('reservation-table-body').addEventListener('click', (event) => {
        const button = event.target.closest('.reservation-save-status');
        if (button && !button.disabled) updateReservationStatus(button);
    });

    try {
        await loadHotels();
    } catch (error) {
        console.error('Failed to load hotel filters:', error);
        hotelFilterError = error.message || 'Unable to load hotel filters.';
        showLoadErrors();
    }
    await loadReservations();
});
