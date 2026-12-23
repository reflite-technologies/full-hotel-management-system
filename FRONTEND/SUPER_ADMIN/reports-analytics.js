const API_BASE_URL = ['localhost', '127.0.0.1'].includes(window.location.hostname) &&
    window.location.port !== '5000'
    ? `http://${window.location.hostname}:5000/api`
    : '/api';
const LOGIN_URL = '../LOG-IN%20PAGE/log-in_page.html';
const STATUS_COLORS = {
    pending: '#e88719',
    confirmed: '#10a87a',
    checked_in: '#1685ee',
    checked_out: '#7650ed',
    cancelled: '#df5364'
};
const numberFormatter = new Intl.NumberFormat();
let hotelPerformance = [];
let reportData;
let reportRequestController;
let appliedFilterKey = '';

function getCurrentReportFilters() {
    return {
        hotel_id: document.getElementById('reports-hotel').value || null,
        start_date: document.getElementById('reports-date-from').value || null,
        end_date: document.getElementById('reports-date-to').value || null
    };
}

function getCurrentReportFilterKey() {
    return JSON.stringify(getCurrentReportFilters());
}

function canExportCurrentReport() {
    return Boolean(
        reportData &&
        hotelPerformance.length &&
        getCurrentReportFilterKey() === appliedFilterKey
    );
}

function refreshExportButtons() {
    const enabled = canExportCurrentReport();
    ['reports-export-excel', 'reports-export-word', 'reports-export-pdf', 'reports-print']
        .forEach((id) => {
            document.getElementById(id).disabled = !enabled;
        });
}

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
    const element = document.getElementById('reports-message');
    element.textContent = message;
    element.hidden = !message;
    element.classList.toggle('is-error', isError);
    element.setAttribute('role', isError ? 'alert' : 'status');
}

function formatCurrency(value) {
    return new Intl.NumberFormat(undefined, {
        style: 'currency',
        currency: 'KES',
        maximumFractionDigits: 2
    }).format(Number(value) || 0);
}

function formatMonth(value) {
    if (!value) return '—';
    const normalized = value instanceof Date
        ? value.toISOString().slice(0, 10)
        : String(value).slice(0, 10);
    const date = new Date(`${normalized}T00:00:00.000Z`);
    return Number.isNaN(date.getTime())
        ? normalized
        : new Intl.DateTimeFormat(undefined, { month: 'short', year: '2-digit', timeZone: 'UTC' }).format(date);
}

function makeSvgElement(name, attributes = {}) {
    const element = document.createElementNS('http://www.w3.org/2000/svg', name);
    Object.entries(attributes).forEach(([key, value]) => element.setAttribute(key, value));
    return element;
}

function setKpis(kpis = {}) {
    document.getElementById('report-total-reservations').textContent =
        numberFormatter.format(Number(kpis.totalReservations) || 0);
    document.getElementById('report-booking-value').textContent = formatCurrency(kpis.bookingValue);
    document.getElementById('report-unique-guests').textContent =
        numberFormatter.format(Number(kpis.uniqueGuests) || 0);
    document.getElementById('report-average-booking').textContent = formatCurrency(kpis.averageBookingValue);
    document.getElementById('report-total-hotels').textContent =
        numberFormatter.format(Number(kpis.totalHotels) || 0);
}

function createTableCell(text) {
    const cell = document.createElement('td');
    cell.textContent = text;
    return cell;
}

function renderHotelTable(items = []) {
    hotelPerformance = items;
    const tbody = document.getElementById('reports-hotel-table');
    if (!items.length) {
        const row = document.createElement('tr');
        const cell = createTableCell('No hotel performance data found for this period.');
        cell.colSpan = 6;
        cell.className = 'reports-table-state';
        row.append(cell);
        tbody.replaceChildren(row);
        refreshExportButtons();
        return;
    }

    const rows = items.map((hotel) => {
        const row = document.createElement('tr');
        row.append(
            createTableCell(hotel.hotelName || `Hotel #${hotel.hotelId}`),
            createTableCell(numberFormatter.format(Number(hotel.roomCount) || 0)),
            createTableCell(numberFormatter.format(Number(hotel.reservationCount) || 0)),
            createTableCell(numberFormatter.format(Number(hotel.guestCount) || 0)),
            createTableCell(numberFormatter.format(Number(hotel.confirmedCount) || 0)),
            createTableCell(formatCurrency(hotel.bookingValue))
        );
        return row;
    });
    tbody.replaceChildren(...rows);
    refreshExportButtons();
}

function renderTrendChart(series = []) {
    const container = document.getElementById('reports-trend-chart');
    container.replaceChildren();
    if (!series.length) {
        container.textContent = 'No reservation data available for this reporting period.';
        return;
    }

    const width = 660;
    const height = 190;
    const padding = { top: 24, right: 20, bottom: 34, left: 36 };
    const plotWidth = width - padding.left - padding.right;
    const plotHeight = height - padding.top - padding.bottom;
    const maxReservations = Math.max(...series.map((item) => Number(item.reservationCount) || 0), 1);
    const maxValue = Math.max(...series.map((item) => Number(item.bookingValue) || 0), 1);
    const groupWidth = plotWidth / series.length;
    const points = series.map((item, index) => ({
        x: padding.left + groupWidth * (index + 0.5),
        y: padding.top + plotHeight - ((Number(item.bookingValue) || 0) / maxValue) * plotHeight
    }));

    const svg = makeSvgElement('svg', {
        viewBox: `0 0 ${width} ${height}`,
        role: 'presentation',
        focusable: 'false',
        class: 'reports-trend-svg'
    });
    for (let index = 0; index < 4; index += 1) {
        const y = padding.top + (plotHeight * index) / 3;
        svg.append(makeSvgElement('line', {
            x1: padding.left, y1: y, x2: width - padding.right, y2: y, class: 'reports-grid-line'
        }));
    }
    series.forEach((item, index) => {
        const barHeight = ((Number(item.reservationCount) || 0) / maxReservations) * plotHeight;
        const barWidth = Math.max(3, Math.min(20, groupWidth * 0.48));
        svg.append(makeSvgElement('rect', {
            x: points[index].x - barWidth / 2,
            y: padding.top + plotHeight - barHeight,
            width: barWidth,
            height: barHeight,
            rx: 3,
            class: 'reports-trend-bar'
        }));
    });
    const linePath = points.map((point, index) => `${index ? 'L' : 'M'} ${point.x} ${point.y}`).join(' ');
    svg.append(makeSvgElement('path', { d: linePath, class: 'reports-trend-line' }));
    points.forEach((point) => svg.append(makeSvgElement('circle', {
        cx: point.x, cy: point.y, r: 3.2, class: 'reports-trend-point'
    })));

    const labelIndexes = new Set([0, Math.floor((series.length - 1) / 2), series.length - 1]);
    labelIndexes.forEach((index) => {
        const label = makeSvgElement('text', {
            x: points[index].x,
            y: height - 7,
            'text-anchor': index === 0 ? 'start' : index === series.length - 1 ? 'end' : 'middle',
            class: 'reports-chart-label'
        });
        label.textContent = formatMonth(series[index].month);
        svg.append(label);
    });
    container.append(svg);

    const key = document.createElement('div');
    key.className = 'reports-chart-key';
    [['#1685ee', 'Reservations'], ['#7650ed', 'Booking value']].forEach(([color, label]) => {
        const item = document.createElement('span');
        const swatch = document.createElement('i');
        swatch.style.backgroundColor = color;
        item.append(swatch, document.createTextNode(label));
        key.append(item);
    });
    container.append(key);
}

function renderStatusChart(statusCounts = {}) {
    const container = document.getElementById('reports-status-chart');
    container.replaceChildren();
    const entries = Object.entries(statusCounts).filter(([, count]) => Number(count) > 0);
    const total = entries.reduce((sum, [, count]) => sum + Number(count), 0);
    if (!total) {
        container.textContent = 'No reservation status data available.';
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
    layout.className = 'reports-status-layout';
    const donut = document.createElement('div');
    donut.className = 'reports-status-donut';
    donut.style.background = `conic-gradient(${slices.join(', ')})`;
    donut.setAttribute('aria-hidden', 'true');
    const center = document.createElement('span');
    center.textContent = numberFormatter.format(total);
    donut.append(center);

    const legend = document.createElement('ul');
    legend.className = 'reports-status-legend';
    entries.forEach(([status, count], index) => {
        const item = document.createElement('li');
        const swatch = document.createElement('span');
        swatch.className = 'reports-status-swatch';
        swatch.style.backgroundColor = STATUS_COLORS[status] || `hsl(${(index * 67) % 360} 55% 55%)`;
        const label = document.createElement('span');
        label.textContent = `${status.replaceAll('_', ' ')}: ${numberFormatter.format(Number(count))}`;
        item.append(swatch, label);
        legend.append(item);
    });
    layout.append(donut, legend);
    container.append(layout);
}

function renderPropertyChart(items = []) {
    const container = document.getElementById('reports-property-chart');
    container.replaceChildren();
    const topHotels = items.slice(0, 7);
    if (!topHotels.length) {
        container.textContent = 'No hotel booking value data available.';
        return;
    }
    const maxValue = Math.max(...topHotels.map((hotel) => Number(hotel.bookingValue) || 0), 1);
    topHotels.forEach((hotel) => {
        const row = document.createElement('div');
        row.className = 'reports-property-row';
        const name = document.createElement('span');
        name.className = 'reports-property-name';
        name.textContent = hotel.hotelName || `Hotel #${hotel.hotelId}`;
        name.title = name.textContent;
        const track = document.createElement('span');
        track.className = 'reports-property-track';
        const bar = document.createElement('span');
        bar.className = 'reports-property-bar';
        bar.style.width = `${Math.max((Number(hotel.bookingValue) / maxValue) * 100, 2)}%`;
        track.append(bar);
        const amount = document.createElement('strong');
        amount.className = 'reports-property-value';
        amount.textContent = formatCurrency(hotel.bookingValue);
        row.append(name, track, amount);
        container.append(row);
    });
}

function getReportPeriodLabel() {
    const hotelSelect = document.getElementById('reports-hotel');
    const filters = reportData?.filters || {};
    const appliedHotel = Array.from(hotelSelect.options).find(
        (option) => option.value === String(filters.hotelId || '')
    );
    const hotelName = appliedHotel?.textContent || 'All properties';
    const startDate = filters.startDate || null;
    const endDate = filters.endDate || null;
    let period = 'All available history';
    if (startDate || endDate) {
        period = `${startDate || 'Beginning'} to ${endDate || 'Present'}`;
    }
    return `${hotelName} | ${period}`;
}

function updatePrintHeader() {
    document.getElementById('reports-print-period').textContent =
        `${getReportPeriodLabel()} | Generated ${new Intl.DateTimeFormat(undefined, {
            dateStyle: 'medium',
            timeStyle: 'short'
        }).format(new Date())}`;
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

function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function getLogoDataUri() {
    const response = await fetch('../IMAGES/logo.png');
    if (!response.ok) throw new Error('The company logo could not be loaded for export.');
    const bytes = new Uint8Array(await response.arrayBuffer());
    let binary = '';
    for (let offset = 0; offset < bytes.length; offset += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
    }
    return `data:image/png;base64,${btoa(binary)}`;
}

function getBrandingHtml(logoDataUri) {
    return `<header class="brand">
        <img src="${logoDataUri}" alt="REFLITE logo">
        <div><h1>Reflite Technologies</h1><p>Technology . Creativity . Innovation</p></div>
        <div class="report-title"><h2>Reports &amp; Analytics</h2><p>${escapeHtml(getReportPeriodLabel())}</p></div>
    </header>`;
}

function getReportTablesHtml() {
    const hotelRows = hotelPerformance.map((hotel) => `<tr>
        <td>${escapeHtml(hotel.hotelName || `Hotel #${hotel.hotelId}`)}</td>
        <td>${Number(hotel.roomCount) || 0}</td>
        <td>${Number(hotel.reservationCount) || 0}</td>
        <td>${Number(hotel.guestCount) || 0}</td>
        <td>${Number(hotel.confirmedCount) || 0}</td>
        <td>${escapeHtml(formatCurrency(hotel.bookingValue))}</td>
    </tr>`).join('');
    const trendRows = (reportData.monthlyTrend || []).map((item) => `<tr>
        <td>${escapeHtml(formatMonth(item.month))}</td>
        <td>${Number(item.reservationCount) || 0}</td>
        <td>${escapeHtml(formatCurrency(item.bookingValue))}</td>
    </tr>`).join('');
    const statusRows = Object.entries(reportData.statusCounts || {}).map(([status, count]) => `<tr>
        <td>${escapeHtml(status.replaceAll('_', ' '))}</td><td>${Number(count) || 0}</td>
    </tr>`).join('');
    return {
        hotelRows: hotelRows || '<tr><td colspan="6">No hotel performance data.</td></tr>',
        trendRows: trendRows || '<tr><td colspan="3">No monthly trend data.</td></tr>',
        statusRows: statusRows || '<tr><td colspan="2">No reservation status data.</td></tr>'
    };
}

function getBrandedReportHtml(logoDataUri, includePrintStyles = false) {
    const kpis = reportData.kpis;
    const tables = getReportTablesHtml();
    const printStyles = includePrintStyles ? '@page{size:A4;margin:14mm}body{margin:0}' : '';
    return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
        <title>REFLITE Reports and Analytics</title>
        <style>
            ${printStyles}
            *{box-sizing:border-box}body{font-family:Arial,sans-serif;color:#172a35;margin:28px;line-height:1.45}
            .brand{display:flex;align-items:center;gap:14px;padding-bottom:14px;border-bottom:3px solid #1685ee}
            .brand img{width:72px;height:72px;object-fit:contain}.brand h1,.brand h2,.brand p{margin:0}
            .brand h1{font-size:20px}.brand p{color:#536779;font-size:12px}.report-title{margin-left:auto;text-align:right}
            .report-title h2{font-size:16px}.section{margin-top:22px;break-inside:avoid}
            h2{font-size:16px;margin:0 0 10px}.metrics{display:grid;grid-template-columns:repeat(4,1fr);gap:10px}
            .metric{padding:10px;border:1px solid #dbe3e7;border-radius:6px}.metric span{display:block;color:#536779;font-size:11px}
            .metric strong{display:block;margin-top:3px;font-size:15px}
            table{width:100%;border-collapse:collapse;font-size:11px}th,td{text-align:left;padding:8px;border:1px solid #dbe3e7}
            th{background:#edf4fa}tr{break-inside:avoid}
            .footnote{margin-top:20px;color:#536779;font-size:10px}
            @media print{body{margin:0}.section{break-inside:auto}}
        </style></head><body>
        ${getBrandingHtml(logoDataUri)}
        <section class="section"><h2>Platform summary</h2><div class="metrics">
            <div class="metric"><span>Reservations</span><strong>${Number(kpis.totalReservations) || 0}</strong></div>
            <div class="metric"><span>Booking value</span><strong>${escapeHtml(formatCurrency(kpis.bookingValue))}</strong></div>
            <div class="metric"><span>Unique guests</span><strong>${Number(kpis.uniqueGuests) || 0}</strong></div>
            <div class="metric"><span>Average booking</span><strong>${escapeHtml(formatCurrency(kpis.averageBookingValue))}</strong></div>
            <div class="metric"><span>Properties</span><strong>${Number(kpis.totalHotels) || 0}</strong></div>
            <div class="metric"><span>Registered users</span><strong>${Number(kpis.registeredUsers) || 0}</strong></div>
            <div class="metric"><span>Cancelled reservations</span><strong>${Number(kpis.cancelledReservations) || 0}</strong></div>
            ${kpis.payments ? `<div class="metric"><span>Payments collected</span><strong>${escapeHtml(formatCurrency(kpis.payments.paidAmount))}</strong></div>` : ''}
        </div></section>
        <section class="section"><h2>Hotel performance</h2><table><thead><tr>
            <th>Property</th><th>Rooms</th><th>Reservations</th><th>Guests</th><th>Confirmed</th><th>Booking value</th>
        </tr></thead><tbody>${tables.hotelRows}</tbody></table></section>
        <section class="section"><h2>Monthly reservation trends</h2><table><thead><tr>
            <th>Month</th><th>Reservations</th><th>Booking value</th>
        </tr></thead><tbody>${tables.trendRows}</tbody></table></section>
        <section class="section"><h2>Reservation status</h2><table><thead><tr>
            <th>Status</th><th>Reservations</th>
        </tr></thead><tbody>${tables.statusRows}</tbody></table></section>
        <p class="footnote">Booking value is based on reservation totals and excludes cancelled bookings; it does not represent collected payment revenue.</p>
        </body></html>`;
}

async function exportWord() {
    if (!canExportCurrentReport()) return;
    try {
        const logoDataUri = await getLogoDataUri();
        const documentHtml = getBrandedReportHtml(logoDataUri);
        downloadBlob(
            new Blob(['\ufeff', documentHtml], { type: 'application/msword;charset=utf-8' }),
            'reflite-reports-analytics.doc'
        );
    } catch (error) {
        console.error('Word report export failed:', error);
        showMessage(error.message || 'Unable to export the Word report.', true);
    }
}

function addWorkbookBranding(worksheet, workbook, logoId, finalColumn, reportTitle) {
    if (finalColumn > 2) {
        worksheet.mergeCells(1, 2, 1, finalColumn);
        worksheet.mergeCells(2, 2, 2, finalColumn);
        worksheet.mergeCells(3, 2, 3, finalColumn);
    }
    worksheet.getCell('B1').value = 'Reflite Technologies';
    worksheet.getCell('B1').font = { bold: true, size: 18, color: { argb: 'FF172A35' } };
    worksheet.getCell('B2').value = 'Technology . Creativity . Innovation';
    worksheet.getCell('B2').font = { size: 11, color: { argb: 'FF536779' } };
    worksheet.getCell('B3').value = `${reportTitle} | ${getReportPeriodLabel()}`;
    worksheet.getCell('B3').font = { bold: true, size: 12, color: { argb: 'FF1874CD' } };
    worksheet.addImage(logoId, { tl: { col: 0, row: 0 }, br: { col: 1, row: 3 } });
    worksheet.getRow(1).height = 25;
    worksheet.getRow(2).height = 20;
    worksheet.getRow(3).height = 21;
    worksheet.getRow(4).height = 8;
    worksheet.views = [{ state: 'frozen', ySplit: 5 }];
    worksheet.getColumn(1).width = 23;
    return workbook;
}

function styleWorksheetHeader(worksheet, rowNumber) {
    const row = worksheet.getRow(rowNumber);
    row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1874CD' } };
    row.alignment = { vertical: 'middle', wrapText: true };
    row.height = 24;
    row.eachCell((cell) => {
        cell.border = { bottom: { style: 'thin', color: { argb: 'FFDCE6F2' } } };
    });
}

async function exportExcel() {
    if (!canExportCurrentReport()) return;
    if (!window.ExcelJS) {
        showMessage('Excel export support did not load. Refresh the page and try again.', true);
        return;
    }

    try {
        const logoDataUri = await getLogoDataUri();
        const workbook = new window.ExcelJS.Workbook();
        workbook.creator = 'Reflite Technologies';
        workbook.subject = 'Reports and Analytics';
        workbook.title = 'REFLITE Reports and Analytics';
        workbook.created = new Date();
        const logoId = workbook.addImage({ base64: logoDataUri, extension: 'png' });

        const overview = workbook.addWorksheet('Overview');
        overview.columns = [
            { header: 'Metric', key: 'metric', width: 30 },
            { header: 'Value', key: 'value', width: 24 }
        ];
        addWorkbookBranding(overview, workbook, logoId, 2, 'Platform summary');
        overview.addRow([]);
        const overviewHeaderRow = overview.addRow(['Metric', 'Value']).number;
        [
            ['Reservations', Number(reportData.kpis.totalReservations) || 0],
            ['Booking value (KES)', Number(reportData.kpis.bookingValue) || 0],
            ['Unique guests', Number(reportData.kpis.uniqueGuests) || 0],
            ['Average booking (KES)', Number(reportData.kpis.averageBookingValue) || 0],
            ['Properties', Number(reportData.kpis.totalHotels) || 0],
            ['Registered users', Number(reportData.kpis.registeredUsers) || 0],
            ['Cancelled reservations', Number(reportData.kpis.cancelledReservations) || 0]
        ].forEach((row) => overview.addRow(row));
        if (reportData.kpis.payments) {
            overview.addRow(['Payments collected (KES)', Number(reportData.kpis.payments.paidAmount) || 0]);
            overview.addRow(['Refunds recorded (KES)', Number(reportData.kpis.payments.refundedAmount) || 0]);
        }
        styleWorksheetHeader(overview, overviewHeaderRow);
        overview.getColumn(2).numFmt = '"KSh" #,##0.00';
        overview.getCell(overviewHeaderRow + 1, 2).numFmt = '0';
        overview.getCell(overviewHeaderRow + 3, 2).numFmt = '0';
        overview.getCell(overviewHeaderRow + 5, 2).numFmt = '0';
        overview.getCell(overviewHeaderRow + 6, 2).numFmt = '0';
        overview.getCell(overviewHeaderRow + 7, 2).numFmt = '0';

        const hotels = workbook.addWorksheet('Hotel Performance');
        hotels.columns = [
            { header: 'Hotel ID', key: 'hotelId', width: 13 },
            { header: 'Property', key: 'hotelName', width: 30 },
            { header: 'Rooms', key: 'roomCount', width: 13 },
            { header: 'Reservations', key: 'reservationCount', width: 17 },
            { header: 'Guests', key: 'guestCount', width: 13 },
            { header: 'Confirmed', key: 'confirmedCount', width: 15 },
            { header: 'Booking value (KES)', key: 'bookingValue', width: 22 }
        ];
        addWorkbookBranding(hotels, workbook, logoId, 7, 'Hotel performance');
        hotels.addRow([]);
        const hotelsHeaderRow = hotels.addRow(hotels.columns.map((column) => column.header)).number;
        hotelPerformance.forEach((hotel) => hotels.addRow({
            hotelId: hotel.hotelId,
            hotelName: hotel.hotelName || `Hotel #${hotel.hotelId}`,
            roomCount: Number(hotel.roomCount) || 0,
            reservationCount: Number(hotel.reservationCount) || 0,
            guestCount: Number(hotel.guestCount) || 0,
            confirmedCount: Number(hotel.confirmedCount) || 0,
            bookingValue: Number(hotel.bookingValue) || 0
        }));
        styleWorksheetHeader(hotels, hotelsHeaderRow);
        hotels.getColumn(7).numFmt = '"KSh" #,##0.00';
        hotels.autoFilter = { from: { row: hotelsHeaderRow, column: 1 }, to: { row: hotelsHeaderRow, column: 7 } };

        const trends = workbook.addWorksheet('Monthly Trends');
        trends.columns = [
            { header: 'Month', key: 'month', width: 20 },
            { header: 'Reservations', key: 'reservationCount', width: 18 },
            { header: 'Booking value (KES)', key: 'bookingValue', width: 24 }
        ];
        addWorkbookBranding(trends, workbook, logoId, 3, 'Monthly reservation trends');
        trends.addRow([]);
        const trendHeaderRow = trends.addRow(trends.columns.map((column) => column.header)).number;
        (reportData.monthlyTrend || []).forEach((item) => trends.addRow({
            month: formatMonth(item.month),
            reservationCount: Number(item.reservationCount) || 0,
            bookingValue: Number(item.bookingValue) || 0
        }));
        styleWorksheetHeader(trends, trendHeaderRow);
        trends.getColumn(3).numFmt = '"KSh" #,##0.00';
        trends.autoFilter = { from: { row: trendHeaderRow, column: 1 }, to: { row: trendHeaderRow, column: 3 } };

        const statuses = workbook.addWorksheet('Reservation Status');
        statuses.columns = [
            { header: 'Status', key: 'status', width: 24 },
            { header: 'Reservations', key: 'count', width: 20 }
        ];
        addWorkbookBranding(statuses, workbook, logoId, 2, 'Reservation status');
        statuses.addRow([]);
        const statusHeaderRow = statuses.addRow(['Status', 'Reservations']).number;
        Object.entries(reportData.statusCounts || {}).forEach(([status, count]) => {
            statuses.addRow([status.replaceAll('_', ' '), Number(count) || 0]);
        });
        styleWorksheetHeader(statuses, statusHeaderRow);
        statuses.autoFilter = {
            from: { row: statusHeaderRow, column: 1 },
            to: { row: statusHeaderRow, column: 2 }
        };

        const buffer = await workbook.xlsx.writeBuffer();
        downloadBlob(
            new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
            'reflite-reports-analytics.xlsx'
        );
    } catch (error) {
        console.error('Excel report export failed:', error);
        showMessage(error.message || 'Unable to export the Excel workbook.', true);
    }
}

function printReport() {
    if (!canExportCurrentReport()) return;
    updatePrintHeader();
    void exportPdf();
}

function exportPdf() {
    if (!canExportCurrentReport()) return;
    if (!window.RefliteReportPdf) {
        showMessage('PDF report support did not load. Refresh the page and try again.', true);
        return;
    }
    const kpis = reportData.kpis;
    const selectedHotel = document.getElementById('reports-hotel');
    const property = selectedHotel?.selectedIndex > 0
        ? selectedHotel.options[selectedHotel.selectedIndex].text
        : 'All properties';
    const period = getReportPeriodLabel();
    Promise.resolve(window.RefliteReportPdf.open({
        title: 'Reports & Analytics',
        property,
        period,
        sections: [
            {
                title: 'Platform summary',
                columns: [{ label: 'Metric', key: 'metric' }, { label: 'Value', key: 'value' }],
                rows: [
                    { metric: 'Reservations', value: Number(kpis.totalReservations) || 0 },
                    { metric: 'Booking value', value: formatCurrency(kpis.bookingValue) },
                    { metric: 'Unique guests', value: Number(kpis.uniqueGuests) || 0 },
                    { metric: 'Average booking', value: formatCurrency(kpis.averageBookingValue) },
                    { metric: 'Properties', value: Number(kpis.totalHotels) || 0 },
                    { metric: 'Cancelled reservations', value: Number(kpis.cancelledReservations) || 0 }
                ]
            },
            {
                title: 'Hotel performance',
                columns: [
                    { label: 'Property', key: 'property' }, { label: 'Rooms', key: 'rooms' },
                    { label: 'Reservations', key: 'reservations' }, { label: 'Guests', key: 'guests' },
                    { label: 'Confirmed', key: 'confirmed' }, { label: 'Booking value', key: 'bookingValue' }
                ],
                rows: hotelPerformance.map((hotel) => ({
                    property: hotel.hotelName || `Hotel #${hotel.hotelId}`,
                    rooms: Number(hotel.roomCount) || 0,
                    reservations: Number(hotel.reservationCount) || 0,
                    guests: Number(hotel.guestCount) || 0,
                    confirmed: Number(hotel.confirmedCount) || 0,
                    bookingValue: formatCurrency(hotel.bookingValue)
                }))
            },
            {
                title: 'Monthly reservation trends',
                columns: [{ label: 'Month', key: 'month' }, { label: 'Reservations', key: 'reservations' }, { label: 'Booking value', key: 'bookingValue' }],
                rows: (reportData.monthlyTrend || []).map((item) => ({
                    month: formatMonth(item.month),
                    reservations: Number(item.reservationCount) || 0,
                    bookingValue: formatCurrency(item.bookingValue)
                }))
            },
            {
                title: 'Reservation status',
                columns: [{ label: 'Status', key: 'status' }, { label: 'Reservations', key: 'reservations' }],
                rows: Object.entries(reportData.statusCounts || {}).map(([status, count]) => ({
                    status: status.replaceAll('_', ' '),
                    reservations: Number(count) || 0
                }))
            }
        ]
    })).catch((error) => showMessage(error.message, true));
}

async function loadHotels() {
    const data = await readResponse(await authenticatedFetch(`${API_BASE_URL}/super-admin/hotels`));
    if (!Array.isArray(data.hotels)) throw new Error('The server returned an invalid hotel list.');
    const options = [new Option('All properties', '')];
    data.hotels.forEach((hotel) => options.push(
        new Option(hotel.hotel_name || `Hotel #${hotel.hotel_id}`, hotel.hotel_id)
    ));
    document.getElementById('reports-hotel').replaceChildren(...options);
}

async function loadReports() {
    const selectedFilters = getCurrentReportFilters();
    const { start_date: startDate, end_date: endDate } = selectedFilters;
    if (startDate && endDate && startDate > endDate) {
        showMessage('The start date must be on or before the end date.', true);
        return;
    }

    if (reportRequestController) reportRequestController.abort();
    reportRequestController = new AbortController();
    const controller = reportRequestController;
    const requestFilterKey = JSON.stringify(selectedFilters);
    const button = document.getElementById('reports-refresh');
    const params = new URLSearchParams();
    const hotelId = selectedFilters.hotel_id;
    if (hotelId) params.set('hotel_id', hotelId);
    if (startDate) params.set('start_date', startDate);
    if (endDate) params.set('end_date', endDate);

    button.disabled = true;
    button.innerHTML = '<i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i> Loading';
    showMessage('');
    try {
        const data = await readResponse(await authenticatedFetch(
            `${API_BASE_URL}/super-admin/reports?${params}`,
            { signal: controller.signal }
        ));
        if (!data.kpis || !Array.isArray(data.hotelPerformance)) {
            throw new Error('The server returned incomplete report data.');
        }
        reportData = data;
        appliedFilterKey = requestFilterKey;
        updatePrintHeader();
        setKpis(data.kpis);
        renderHotelTable(data.hotelPerformance);
        renderTrendChart(Array.isArray(data.monthlyTrend) ? data.monthlyTrend : []);
        renderStatusChart(data.statusCounts || {});
        renderPropertyChart(data.hotelPerformance);
        refreshExportButtons();
        if (!data.kpis.payments) {
            showMessage('Payment totals are unavailable until the optional payments table is installed. Reservation reports are still available.');
        }
    } catch (error) {
        if (error.name === 'AbortError') return;
        console.error('Failed to load analytics reports:', error);
        showMessage(error.message || 'Unable to load reports. Please try again.', true);
    } finally {
        if (reportRequestController === controller) {
            button.disabled = false;
            button.innerHTML = '<i class="fa-solid fa-rotate" aria-hidden="true"></i> Apply filters';
            refreshExportButtons();
        }
    }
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

function setTheme(theme) {
    const isDark = theme === 'dark';
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    const button = document.querySelector('.mode');
    button.querySelector('i').className = isDark ? 'fa-regular fa-sun' : 'fa-regular fa-moon';
    button.setAttribute('aria-label', `Switch to ${isDark ? 'light' : 'dark'} mode`);
    button.title = `Switch to ${isDark ? 'light' : 'dark'} mode`;
}

document.addEventListener('DOMContentLoaded', async () => {
    if (!localStorage.getItem('reflite_token')) {
        redirectToLogin();
        return;
    }
    if (!initializeProfile()) return;

    document.getElementById('reports-refresh').addEventListener('click', loadReports);
    document.getElementById('reports-export-excel').addEventListener('click', exportExcel);
    document.getElementById('reports-export-word').addEventListener('click', exportWord);
    document.getElementById('reports-export-pdf').addEventListener('click', exportPdf);
    document.getElementById('reports-print').addEventListener('click', printReport);
    ['reports-hotel', 'reports-date-from', 'reports-date-to'].forEach((id) => {
        document.getElementById(id).addEventListener('change', refreshExportButtons);
    });
    try {
        await loadHotels();
    } catch (error) {
        console.error('Failed to load report hotel filter:', error);
        showMessage(`Hotel filters could not be loaded: ${error.message}`, true);
    }
    await loadReports();
});
