const API_BASE_URL = ['localhost', '127.0.0.1'].includes(window.location.hostname) &&
    window.location.port !== '5000'
    ? `http://${window.location.hostname}:5000/api`
    : '/api';
const pageDefinitions = {
    rooms: {
        title: 'Rooms',
        description: 'Manage room availability, details, and nightly rates.',
        endpoint: '/administrator/rooms',
        listKey: 'rooms',
        recordKey: 'room_id',
        columns: [
            ['room_no', 'Room'], ['floor', 'Floor'], ['room_type', 'Type'], ['capacity', 'Capacity'],
            ['rate_per_night', 'Rate'], ['status', 'Status'], ['reserved_periods', 'Reserved periods']
        ],
        fields: [
            ['roomNumber', 'Room number', 'text', true],
            ['floor', 'Floor', 'select', true, ['Ground Floor', '1st Floor', '2nd Floor', '3rd Floor', '4th Floor']],
            ['roomType', 'Room type', 'select', true, ['Single', 'Double', 'Deluxe', 'Suite', 'Conference Hall']],
            ['bedType', 'Bed type', 'select', true, ['Single Bed', 'Double Bed', 'Queen Size', 'King Bed', 'Twin Beds']],
            ['capacity', 'Capacity', 'number', true],
            ['rate', 'Rate per night', 'number', true],
            ['status', 'Status', 'select', true, ['Available', 'Occupied', 'Reserved', 'Maintenance']],
            ['maintenanceInfo', 'Maintenance information', 'textarea', false],
            ['maintenancePriority', 'Maintenance priority', 'select', false, ['Low', 'Medium', 'High', 'Urgent']],
            ['features', 'Features (comma separated)', 'text', false]
        ],
        mapRecord: (record) => ({
            ...record,
            roomNumber: record.room_no || record.room_number,
            roomType: record.room_type,
            rate: record.rate_per_night ?? record.price_per_night,
            maintenanceInfo: record.maintenance_info || '',
            maintenancePriority: record.maintenance_priority || '',
            features: Array.isArray(record.features) ? record.features.join(', ') : ''
        }),
        payload: (data) => ({
            ...data,
            capacity: Number(data.capacity),
            rate: Number(data.rate),
            features: data.features ? data.features.split(',').map((feature) => feature.trim()).filter(Boolean) : [],
            images: []
        }),
        display: (key, value, record) => key === 'rate_per_night'
            ? `${currency(value)} / ${record.room_type === 'Conference Hall' ? 'day' : 'night'}`
            : key === 'reserved_periods'
                ? formatReservedPeriods(value)
                : value
    },
    reservations: {
        title: 'Reservations',
        description: 'Create and manage guest reservations and payment balances.',
        endpoint: '/administrator/reservations',
        listKey: 'reservations',
        recordKey: 'id',
        columns: [
            ['guest_name', 'Guest'], ['room_no', 'Room'], ['check_in', 'Check-in'], ['check_out', 'Check-out'],
            ['status', 'Status'], ['amount', 'Amount'], ['payment_status', 'Payment'], ['balance', 'Balance']
        ],
        fields: [
            ['guest', 'Guest name', 'text', true],
            ['room', 'Room number', 'select', true],
            ['ratePerNight', 'Rate per night', 'number', false],
            ['checkIn', 'Check-in', 'date', true],
            ['checkOut', 'Check-out', 'date', true],
            ['status', 'Reservation status', 'select', true, ['Pending', 'Confirmed', 'Checked In', 'Checked Out', 'Cancelled']],
            ['amount', 'Total amount', 'number', true],
            ['paymentStatus', 'Payment status', 'select', true, ['Unpaid', 'Partially Paid', 'Paid']],
            ['amountPaid', 'Amount paid', 'number', true],
            ['notes', 'Notes', 'textarea', false]
        ],
        mapRecord: (record) => ({
            ...record,
            guest: record.guest_name,
            room: record.room_no,
            checkIn: String(record.check_in || '').slice(0, 10),
            checkOut: String(record.check_out || '').slice(0, 10),
            paymentStatus: record.payment_status || 'Unpaid',
            amountPaid: record.amount_paid || 0
        }),
        payload: (data) => ({
            ...data,
            amount: Number(data.amount),
            amountPaid: Number(data.amountPaid)
        }),
        display: (key, value) => ['amount', 'balance'].includes(key) ? currency(value) : value
    },
    inventory: {
        title: 'Inventory',
        description: 'Track supplies, quantities, suppliers, and reorder levels.',
        endpoint: '/administrator/inventory',
        listKey: 'items',
        recordKey: 'id',
        columns: [
            ['id', 'Item ID'], ['name', 'Item'], ['category', 'Category'], ['quantity', 'In stock'],
            ['reorderLevel', 'Reorder level'], ['unitCost', 'Unit cost'], ['supplier', 'Supplier']
        ],
        fields: [
            ['id', 'Item ID', 'text', true], ['name', 'Item name', 'text', true],
            ['category', 'Category', 'select', true, ['Guest Amenities', 'Housekeeping', 'Kitchen', 'Linen', 'Maintenance', 'Office']],
            ['unit', 'Unit', 'select', true, ['Piece', 'Bottle', 'Box', 'Kg', 'Litre', 'Pack', 'Set']],
            ['quantity', 'Quantity in stock', 'number', true], ['reorderLevel', 'Reorder level', 'number', true],
            ['unitCost', 'Unit cost', 'number', true], ['supplier', 'Supplier', 'text', false]
        ],
        payload: (data) => ({ ...data, quantity: Number(data.quantity), reorderLevel: Number(data.reorderLevel), unitCost: Number(data.unitCost) }),
        display: (key, value) => key === 'unitCost' ? currency(value) : value
    },
    staff: {
        title: 'Staff',
        description: 'Manage staff contact information, departments, shifts, and status.',
        endpoint: '/administrator/staff',
        listKey: 'staff',
        recordKey: 'id',
        columns: [
            ['id', 'Staff ID'], ['name', 'Name'], ['role', 'Role'], ['department', 'Department'],
            ['phone', 'Phone'], ['shift', 'Shift'], ['status', 'Status']
        ],
        fields: [
            ['id', 'Staff ID', 'text', true], ['name', 'Full name', 'text', true],
            ['role', 'Role', 'text', true],
            ['department', 'Department', 'select', true, ['Reception', 'Kitchen', 'Housekeeping', 'Security', 'Management']],
            ['phone', 'Phone', 'tel', true],
            ['shift', 'Shift', 'select', true, ['Morning', 'Evening', 'Night']],
            ['status', 'Status', 'select', true, ['Active', 'On Leave', 'Inactive']]
        ]
    },
    payments: {
        title: 'Payments',
        description: 'Record hotel payments and manage associated refunds.',
        endpoint: '/administrator/payments',
        listKey: 'payments',
        recordKey: 'id',
        columns: [
            ['payment_ref', 'Receipt'], ['payment_date', 'Date'], ['guest_name', 'Guest'], ['room_number', 'Room'],
            ['method', 'Method'], ['amount', 'Amount'], ['amount_paid', 'Received'], ['status', 'Status']
        ],
        fields: [
            ['date', 'Payment date', 'date', true],
            ['guest', 'Guest name', 'text', true], ['room', 'Room number', 'text', true],
            ['method', 'Method', 'select', true, ['Mpesa', 'Cash', 'Card', 'Bank Transfer']],
            ['amount', 'Amount', 'number', true], ['amountPaid', 'Amount paid', 'number', true],
            ['details', 'Details', 'text', false]
        ],
        mapRecord: (record) => ({
            ...record, receipt: record.payment_ref, date: String(record.payment_date || '').slice(0, 10),
            guest: record.guest_name, room: record.room_number, amountPaid: record.amount_paid, details: record.payment_details
        }),
        payload: (data) => ({ ...data, amount: Number(data.amount), amountPaid: Number(data.amountPaid) }),
        display: (key, value) => ['amount', 'amount_paid'].includes(key) ? currency(value) : value
    },
    users: {
        title: 'Users',
        description: 'Manage staff, guest, accountant, and manager accounts assigned to this hotel.',
        endpoint: '/administrator/users',
        listKey: 'users',
        recordKey: 'id',
        columns: [['full_name', 'Full name'], ['email', 'Email'], ['phone', 'Phone'], ['role', 'Role']],
        fields: [
            ['full_name', 'Full name', 'text', true], ['email', 'Email', 'email', true],
            ['phone', 'Phone', 'tel', false],
            ['role', 'Role', 'select', true, ['staff', 'receptionist', 'guest', 'accountant', 'manager']],
            ['password', 'Password (leave blank to keep current)', 'password', false]
        ],
        mapRecord: (record) => ({ ...record, password: '' })
    }
};

const pageError = document.getElementById('page-error');
const content = document.getElementById('admin-page-content');
const recordDialog = document.getElementById('record-dialog');
const recordForm = document.getElementById('record-form');
const recordFields = document.getElementById('record-form-fields');
const formError = document.getElementById('form-error');
const section = document.body.dataset.section || 'rooms';
let activeDefinition = null;
let records = [];
let hotelFloorCount = 5;
let editingRecord = null;
let reservationRooms = [];
let paymentReservations = [];
let receiptHotel = null;
let receiptAdministrator = null;
let currentSettings = {
    hotelCurrency: 'KES',
    dateFormat: localStorage.getItem('hotel-date-format') || 'DD/MM/YYYY',
    themeMode: localStorage.getItem('hotel-theme-mode') || 'light'
};

function currency(value) {
    return new Intl.NumberFormat(undefined, {
        style: 'currency',
        currency: 'KES',
        maximumFractionDigits: 2
    }).format(Number(value || 0));
}

function ordinalFloorLabel(floor) {
    const suffix = floor % 100 >= 11 && floor % 100 <= 13
        ? 'th'
        : ({ 1: 'st', 2: 'nd', 3: 'rd' }[floor % 10] || 'th');
    return `${floor}${suffix} Floor`;
}

function hotelFloorOptions() {
    return [
        'Ground Floor',
        ...Array.from({ length: Math.max(0, hotelFloorCount - 1) }, (_, index) => ordinalFloorLabel(index + 1))
    ];
}

function formattedDate(value) {
    const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!match) return value;
    const [, year, month, day] = match;
    if (currentSettings.dateFormat === 'MM/DD/YYYY') return `${month}/${day}/${year}`;
    if (currentSettings.dateFormat === 'YYYY/MM/DD') return `${year}/${month}/${day}`;
    return `${day}/${month}/${year}`;
}

function formatReservedPeriods(periods) {
    if (!Array.isArray(periods) || periods.length === 0) return 'No upcoming reservation';
    return periods.map((period) =>
        `${formattedDate(period.check_in)} – ${formattedDate(period.check_out)} (${String(period.status || 'pending').replaceAll('_', ' ')})`
    ).join('; ');
}

function applyAdministratorSettings(settings) {
    currentSettings = { ...settings, hotelCurrency: 'KES' };
    localStorage.setItem('hotel-currency', 'KES');
    localStorage.setItem('hotel-date-format', settings.dateFormat);
    localStorage.setItem('hotel-theme-mode', settings.themeMode);
    const hotelName = document.getElementById('hotel-name');
    if (hotelName) hotelName.textContent = settings.hotelName;
    const hotelLogo = document.getElementById('hotel-logo');
    if (hotelLogo) hotelLogo.alt = `${settings.hotelName} logo`;
    setTheme(settings.themeMode, false);
}

function applyHotelBrand(hotel) {
    const hotelName = typeof hotel?.hotel_name === 'string' && hotel.hotel_name.trim()
        ? hotel.hotel_name.trim()
        : 'Your hotel';
    const nameElement = document.getElementById('hotel-name');
    const logo = document.getElementById('hotel-logo');
    const fallbackLogo = '../IMAGES/logo.png';

    if (nameElement) nameElement.textContent = hotelName;
    if (!logo) return;

    logo.alt = `${hotelName} logo`;
    logo.onerror = () => {
        logo.onerror = null;
        logo.src = fallbackLogo;
    };
    logo.src = typeof hotel?.logo === 'string' && hotel.logo.startsWith('data:image/')
        ? hotel.logo
        : fallbackLogo;
}

function showPageError(message) {
    pageError.textContent = message;
    pageError.hidden = false;
}

function hidePageError() {
    pageError.hidden = true;
    pageError.textContent = '';
}

function signOut() {
    localStorage.removeItem('reflite_token');
    localStorage.removeItem('reflite_user');
    window.location.replace('../LOG-IN%20PAGE/log-in_page.html');
}

async function apiRequest(path, options = {}) {
    const token = localStorage.getItem('reflite_token');
    if (!token) {
        signOut();
        throw new Error('Your session has expired. Sign in again.');
    }
    let response;
    try {
        response = await fetch(`${API_BASE_URL}${path}`, {
            ...options,
            headers: {
                Authorization: `Bearer ${token}`,
                ...(options.body ? { 'Content-Type': 'application/json' } : {}),
                ...options.headers
            }
        });
    } catch {
        throw new Error('Unable to reach the REFLITE API. Confirm the Express server is running.');
    }
    const contentType = response.headers.get('content-type') || '';
    const data = contentType.includes('application/json') ? await response.json() : null;
    if (response.status === 401) {
        signOut();
        throw new Error(data?.message || 'Your session has expired. Sign in again.');
    }
    if (response.status === 402 && data?.code === 'HOTEL_SUBSCRIPTION_REQUIRED') {
        window.location.replace('payment-plan.html');
        throw new Error(data.message || 'Your hotel subscription requires payment.');
    }
    if (!response.ok) throw new Error(data?.message || `Request failed (${response.status}).`);
    if (!data) throw new Error('The API returned an invalid response.');
    return data;
}

function setTheme(theme, persist = true) {
    const mode = ['light', 'dark', 'auto'].includes(theme) ? theme : 'light';
    const isDark = mode === 'dark' ||
        (mode === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    const normalized = isDark ? 'dark' : 'light';
    document.documentElement.dataset.theme = normalized;
    document.documentElement.dataset.themeMode = mode;
    document.documentElement.style.colorScheme = normalized;
    const button = document.querySelector('.mode');
    button.querySelector('i').className = isDark ? 'fa-regular fa-sun' : 'fa-regular fa-moon';
    button.setAttribute('aria-label', `Switch to ${isDark ? 'light' : 'dark'} mode`);
    button.title = `Switch to ${isDark ? 'light' : 'dark'} mode`;
    if (persist) {
        localStorage.setItem('super-admin-theme', normalized);
        localStorage.setItem('hotel-theme-mode', mode);
    }
}

function initializeShell(user) {
    const displayName = user.name || user.email || 'Administrator';
    document.getElementById('administrator-name').textContent = displayName;
    document.getElementById('profile-name').textContent = displayName;
    document.getElementById('profile-email').textContent = user.email || '';
    const profileTrigger = document.getElementById('profile-trigger');
    const profileMenu = document.getElementById('profile-menu');
    const setMenu = (open) => {
        profileMenu.hidden = !open;
        profileTrigger.setAttribute('aria-expanded', String(open));
    };
    profileTrigger.addEventListener('click', () => setMenu(profileMenu.hidden));
    document.addEventListener('click', (event) => {
        if (!profileTrigger.contains(event.target) && !profileMenu.contains(event.target)) setMenu(false);
    });
    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') setMenu(false);
    });
    document.querySelectorAll('[data-sign-out]').forEach((button) => button.addEventListener('click', signOut));
    document.querySelector('.mode').addEventListener('click', () => {
        setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
    });
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
        if (document.documentElement.dataset.themeMode === 'auto') setTheme('auto', false);
    });
    setTheme(
        localStorage.getItem('hotel-theme-mode') ||
            (localStorage.getItem('super-admin-theme') === 'dark' ? 'dark' : 'light'),
        false
    );
    document.querySelectorAll('[data-nav]').forEach((link) => {
        link.classList.toggle('active', link.dataset.nav === section);
        if (link.dataset.nav === section) link.setAttribute('aria-current', 'page');
    });
}

function createPanel(
    title,
    tableId,
    columns,
    rows,
    recordKey = activeDefinition.recordKey,
    includeActions = true
) {
    const panel = document.createElement('section');
    panel.className = 'admin-table-panel';
    const heading = document.createElement('h2');
    heading.textContent = title;
    const wrapper = document.createElement('div');
    wrapper.className = 'dashboard-table-wrap';
    const table = document.createElement('table');
    table.className = 'dashboard-table';
    table.id = tableId;
    const head = document.createElement('thead');
    const headRow = document.createElement('tr');
    (includeActions ? [...columns, ['actions', 'Actions']] : columns).forEach(([, label]) => {
        const cell = document.createElement('th');
        cell.scope = 'col';
        cell.textContent = label;
        headRow.append(cell);
    });
    head.append(headRow);
    const body = document.createElement('tbody');
    rows.forEach((record) => body.append(renderRow(record, columns, recordKey, includeActions)));
    table.append(head, body);
    wrapper.append(table);
    panel.append(heading, wrapper);
    return panel;
}

function renderRow(record, columns, recordKey = activeDefinition.recordKey, includeActions = true) {
    const row = document.createElement('tr');
    row.dataset.recordId = record[recordKey];
    columns.forEach(([key]) => {
        const cell = document.createElement('td');
        const value = activeDefinition.display
            ? activeDefinition.display(key, record[key], record)
            : record[key];
        cell.textContent = value === null || value === undefined || value === '' ? '—' : String(value);
        row.append(cell);
    });
    if (includeActions) {
        const actions = document.createElement('td');
        const actionGroup = document.createElement('div');
        actionGroup.className = 'admin-table-actions';
        const edit = document.createElement('button');
        edit.type = 'button';
        edit.dataset.action = 'edit';
        edit.textContent = 'Edit';
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.dataset.action = 'delete';
        remove.textContent = 'Remove';
        actionGroup.append(edit, remove);
        if (section === 'payments') {
            const print = document.createElement('button');
            print.type = 'button';
            print.dataset.action = 'print';
            print.innerHTML = '<i class="fa-solid fa-print" aria-hidden="true"></i> Print receipt';
            actionGroup.append(print);
        }
        actions.append(actionGroup);
        row.append(actions);
    }
    row.querySelectorAll('td').forEach((cell, index) => {
        const key = columns[index]?.[0];
        if (key && /date|check.?in|check.?out|created_at/i.test(key)) {
            cell.textContent = formattedDate(cell.textContent);
        }
    });
    return row;
}

function createChartPanel(title, entries, valueFormatter = (value) => String(value)) {
    const panel = document.createElement('section');
    panel.className = 'admin-chart-panel';
    const heading = document.createElement('h2');
    heading.textContent = title;
    panel.append(heading);
    if (!entries.length) {
        const empty = document.createElement('p');
        empty.className = 'admin-chart-empty';
        empty.textContent = 'No data available yet.';
        panel.append(empty);
        return panel;
    }
    const isTimeSeries = /month|trend|received|revenue/i.test(title) && entries.length > 1;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', isTimeSeries ? '0 0 520 280' : '0 0 520 320');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', `${title}: ${entries.map(({ label, value }) => `${label}, ${valueFormatter(value)}`).join('; ')}`);

    if (isTimeSeries) {
        const chartLeft = 42;
        const chartRight = 505;
        const chartTop = 20;
        const chartBottom = 238;
        const maxValue = Math.max(1, ...entries.map((entry) => Number(entry.value) || 0));
        const xFor = (index) => chartLeft + ((chartRight - chartLeft) * index / Math.max(1, entries.length - 1));
        const yFor = (value) => chartBottom - ((Math.max(0, Number(value) || 0) / maxValue) * (chartBottom - chartTop));
        [0, 0.25, 0.5, 0.75, 1].forEach((fraction) => {
            const y = chartBottom - fraction * (chartBottom - chartTop);
            const line = document.createElementNS(svg.namespaceURI, 'line');
            line.setAttribute('class', 'admin-chart-gridline');
            line.setAttribute('x1', String(chartLeft));
            line.setAttribute('x2', String(chartRight));
            line.setAttribute('y1', String(y));
            line.setAttribute('y2', String(y));
            svg.append(line);
        });
        const points = entries.map((entry, index) => `${xFor(index)},${yFor(entry.value)}`).join(' ');
        const polyline = document.createElementNS(svg.namespaceURI, 'polyline');
        polyline.setAttribute('class', 'admin-chart-line');
        polyline.setAttribute('points', points);
        polyline.setAttribute('fill', 'none');
        svg.append(polyline);
        entries.forEach((entry, index) => {
            const circle = document.createElementNS(svg.namespaceURI, 'circle');
            circle.setAttribute('class', 'admin-chart-point');
            circle.setAttribute('cx', String(xFor(index)));
            circle.setAttribute('cy', String(yFor(entry.value)));
            circle.setAttribute('r', '5');
            const label = document.createElementNS(svg.namespaceURI, 'text');
            label.setAttribute('class', 'admin-chart-label');
            label.setAttribute('x', String(xFor(index)));
            label.setAttribute('y', '260');
            label.setAttribute('text-anchor', 'middle');
            label.textContent = entry.label.length > 10 ? entry.label.slice(0, 9) : entry.label;
            const valueText = document.createElementNS(svg.namespaceURI, 'text');
            valueText.setAttribute('class', 'admin-chart-value');
            valueText.setAttribute('x', String(xFor(index)));
            valueText.setAttribute('y', String(Math.max(12, yFor(entry.value) - 9)));
            valueText.setAttribute('text-anchor', 'middle');
            valueText.textContent = valueFormatter(entry.value);
            svg.append(circle, label, valueText);
        });
    } else {
        const total = entries.reduce((sum, entry) => sum + Math.max(0, Number(entry.value) || 0), 0);
        const safeTotal = total || 1;
        const centerX = 155;
        const centerY = 145;
        const radius = 92;
        const colors = ['#1685ee', '#22a06b', '#f59e0b', '#7c3aed', '#ef4444', '#0891b2', '#db2777', '#64748b'];
        let startAngle = -90;
        entries.forEach((entry, index) => {
            const fraction = Math.max(0, Number(entry.value) || 0) / safeTotal;
            const endAngle = startAngle + fraction * 360;
            const polar = (angle) => ({
                x: centerX + radius * Math.cos(angle * Math.PI / 180),
                y: centerY + radius * Math.sin(angle * Math.PI / 180)
            });
            const start = polar(startAngle);
            const end = polar(endAngle);
            const largeArc = endAngle - startAngle > 180 ? 1 : 0;
            const path = document.createElementNS(svg.namespaceURI, 'path');
            path.setAttribute('d', fraction >= 0.999999
                ? `M ${centerX} ${centerY - radius} A ${radius} ${radius} 0 1 1 ${centerX - 0.01} ${centerY - radius} Z`
                : `M ${centerX} ${centerY} L ${start.x} ${start.y} A ${radius} ${radius} 0 ${largeArc} 1 ${end.x} ${end.y} Z`);
            path.setAttribute('fill', colors[index % colors.length]);
            path.setAttribute('stroke', '#ffffff');
            path.setAttribute('stroke-width', '2');
            svg.append(path);
            startAngle = endAngle;
        });
        const hole = document.createElementNS(svg.namespaceURI, 'circle');
        hole.setAttribute('cx', String(centerX));
        hole.setAttribute('cy', String(centerY));
        hole.setAttribute('r', '48');
        hole.setAttribute('fill', 'var(--surface)');
        svg.append(hole);
        entries.slice(0, 8).forEach((entry, index) => {
            const y = 55 + index * 28;
            const swatch = document.createElementNS(svg.namespaceURI, 'rect');
            swatch.setAttribute('x', '290');
            swatch.setAttribute('y', String(y - 10));
            swatch.setAttribute('width', '12');
            swatch.setAttribute('height', '12');
            swatch.setAttribute('rx', '3');
            swatch.setAttribute('fill', colors[index % colors.length]);
            const label = document.createElementNS(svg.namespaceURI, 'text');
            label.setAttribute('class', 'admin-chart-label');
            label.setAttribute('x', '310');
            label.setAttribute('y', String(y));
            label.textContent = `${entry.label.length > 24 ? `${entry.label.slice(0, 23)}…` : entry.label} · ${valueFormatter(entry.value)}`;
            svg.append(swatch, label);
        });
    }
    panel.append(svg);
    return panel;
}

function chartForCurrentSection() {
    const groupedCounts = (key) => {
        const groups = new Map();
        records.forEach((record) => {
            const label = String(record[key] || 'Unknown');
            groups.set(label, (groups.get(label) || 0) + 1);
        });
        return [...groups].map(([label, value]) => ({ label, value }));
    };
    if (section === 'rooms') {
        return createChartPanel('Rooms by status', groupedCounts('status'));
    }
    if (section === 'reservations') {
        return createChartPanel('Reservations by status', groupedCounts('status'));
    }
    if (section === 'inventory') {
        return createChartPanel('Stock levels by item', records
            .map(({ name, unit, quantity }) => ({ label: `${name} (${unit})`, value: Number(quantity || 0) }))
            .sort((first, second) => second.value - first.value)
            .slice(0, 8));
    }
    if (section === 'staff') {
        return createChartPanel('Staff by department', groupedCounts('department'));
    }
    if (section === 'users') {
        return createChartPanel('Accounts by role', groupedCounts('role'));
    }
    if (section === 'payments') {
        const months = Array.from({ length: 6 }, (_, index) => {
            const date = new Date();
            date.setDate(1);
            date.setMonth(date.getMonth() - 5 + index);
            return {
                key: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`,
                label: new Intl.DateTimeFormat(undefined, { month: 'short' }).format(date),
                value: 0
            };
        });
        const monthsByKey = new Map(months.map((month) => [month.key, month]));
        records.forEach((payment) => {
            const month = monthsByKey.get(String(payment.payment_date || '').slice(0, 7));
            if (month) month.value += Number(payment.amount_paid || 0);
        });
        return createChartPanel('Payments received · last 6 months', months, currency);
    }
    return null;
}

function summaryForPage() {
    let stats = [];
    if (section === 'rooms') {
        stats = [
            ['Total rooms', records.length],
            ['Available', records.filter((row) => row.status.toLowerCase() === 'available').length],
            ['Occupied', records.filter((row) => row.status.toLowerCase() === 'occupied').length],
            ['Maintenance', records.filter((row) => row.status.toLowerCase() === 'maintenance').length]
        ];
    } else if (section === 'reservations') {
        stats = [
            ['Total reservations', records.length],
            ['Confirmed', records.filter((row) => row.status.toLowerCase() === 'confirmed').length],
            ['Pending', records.filter((row) => row.status.toLowerCase() === 'pending').length],
            ['Outstanding', currency(records.reduce((sum, row) => sum + Number(row.balance || 0), 0))]
        ];
    } else if (section === 'inventory') {
        stats = [
            ['Items tracked', records.length],
            ['Low stock', records.filter((row) => Number(row.quantity) <= Number(row.reorderLevel) && Number(row.quantity) > 0).length],
            ['Out of stock', records.filter((row) => Number(row.quantity) === 0).length],
            ['Stock value', currency(records.reduce((sum, row) => sum + Number(row.quantity) * Number(row.unitCost), 0))]
        ];
    } else if (section === 'staff') {
        stats = [
            ['Total staff', records.length],
            ['Active', records.filter((row) => row.status === 'Active').length],
            ['On leave', records.filter((row) => row.status === 'On Leave').length],
            ['Departments', new Set(records.map((row) => row.department)).size]
        ];
    } else if (section === 'payments') {
        stats = [
            ['Transactions', records.length],
            ['Received', currency(records.reduce((sum, row) => sum + Number(row.amount_paid || 0), 0))],
            ['Outstanding', currency(records.reduce((sum, row) => sum + Number(row.amount || 0) - Number(row.amount_paid || 0), 0))],
            ['Paid in full', records.filter((row) => row.status === 'Paid').length]
        ];
    } else if (section === 'users') {
        stats = [
            ['Total users', records.length],
            ['Staff accounts', records.filter((row) => row.role === 'staff').length],
            ['Guest accounts', records.filter((row) => row.role === 'guest').length]
        ];
    }
    if (!stats.length) return null;
    const sectionElement = document.createElement('section');
    sectionElement.className = 'static-cards admin-summary-cards';
    sectionElement.setAttribute('aria-label', `${activeDefinition.title} summary`);
    stats.forEach(([label, value], index) => {
        const card = document.createElement('article');
        card.className = 'card';
        const icon = document.createElement('span');
        icon.className = `admin-summary-icon summary-color-${index % 4}`;
        icon.innerHTML = '<i class="fa-solid fa-chart-simple" aria-hidden="true"></i>';
        const details = document.createElement('div');
        details.className = 'details';
        const amount = document.createElement('h1');
        amount.textContent = String(value);
        const caption = document.createElement('h3');
        caption.textContent = label;
        details.append(amount, caption);
        card.append(icon, details);
        sectionElement.append(card);
    });
    return sectionElement;
}

function updateImportStatus(element, message, isError = false) {
    element.textContent = message;
    element.hidden = !message;
    element.classList.toggle('is-error', isError);
}

async function requestSpreadsheet(url, options = {}) {
    const token = localStorage.getItem('reflite_token');
    if (!token) {
        signOut();
        throw new Error('Your session has expired. Sign in again.');
    }
    let response;
    try {
        response = await fetch(url, {
            ...options,
            headers: { Authorization: `Bearer ${token}`, ...options.headers }
        });
    } catch {
        throw new Error('Unable to reach the REFLITE API. Confirm the Express server is running.');
    }
    if (response.status === 401) {
        signOut();
        throw new Error('Your session has expired. Sign in again.');
    }
    if (response.status === 402) {
        const data = await response.json().catch(() => null);
        if (data?.code === 'HOTEL_SUBSCRIPTION_REQUIRED') {
            window.location.replace('payment-plan.html');
            throw new Error(data.message || 'Your hotel subscription requires payment.');
        }
    }
    return response;
}

async function downloadSpreadsheetTemplate(button, status) {
    button.disabled = true;
    updateImportStatus(status, 'Generating your spreadsheet template…');
    try {
        const response = await requestSpreadsheet(
            `${API_BASE_URL}/administrator/spreadsheets/${encodeURIComponent(section)}/template`
        );
        if (!response.ok) {
            const data = await response.json().catch(() => null);
            throw new Error(data?.message || `Template request failed (${response.status}).`);
        }
        const filename = response.headers.get('content-disposition')
            ?.match(/filename="?([^";]+)"?/i)?.[1] || `hotel-${section}-template.xlsx`;
        const url = URL.createObjectURL(await response.blob());
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        link.click();
        URL.revokeObjectURL(url);
        updateImportStatus(status, 'Template downloaded. Fill in the Data worksheet and keep its column headers unchanged.');
    } catch (error) {
        updateImportStatus(status, error.message || 'Unable to download the template.', true);
    } finally {
        button.disabled = false;
    }
}

async function importSpreadsheetFile(file, button, status) {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.xlsx')) {
        updateImportStatus(status, 'Choose an .xlsx workbook generated from the matching template.', true);
        return;
    }
    if (file.size > 5 * 1024 * 1024) {
        updateImportStatus(status, 'The workbook must be 5 MB or smaller.', true);
        return;
    }

    button.disabled = true;
    updateImportStatus(status, 'Validating and importing worksheet rows…');
    try {
        const formData = new FormData();
        formData.append('file', file);
        const response = await requestSpreadsheet(
            `${API_BASE_URL}/administrator/spreadsheets/${encodeURIComponent(section)}/import`,
            { method: 'POST', body: formData }
        );
        const data = await response.json().catch(() => null);
        if (!response.ok) {
            const rowErrors = Array.isArray(data?.errors)
                ? `\n${data.errors.map((item) => `Row ${item.row}: ${item.message}`).join('\n')}`
                : '';
            throw new Error(`${data?.message || `Import failed (${response.status}).`}${rowErrors}`);
        }
        await loadPage();
        updateImportStatus(
            content.querySelector('.admin-import-status'),
            data?.message || 'Worksheet imported successfully.'
        );
    } catch (error) {
        updateImportStatus(
            content.querySelector('.admin-import-status') || status,
            error.message || 'Unable to import this workbook.',
            true
        );
    } finally {
        button.disabled = false;
    }
}

function renderTablePage() {
    const definition = activeDefinition;
    document.title = `${definition.title} | REFLITE`;
    document.getElementById('page-title').textContent = definition.title;
    document.getElementById('page-description').textContent = definition.description;
    const intro = document.createElement('div');
    intro.className = 'admin-page-intro';
    const heading = document.createElement('div');
    const title = document.createElement('h2');
    title.textContent = definition.title;
    const description = document.createElement('p');
    description.textContent = definition.description;
    heading.append(title, description);
    const actions = document.createElement('div');
    actions.className = 'admin-page-actions';
    const supportsSpreadsheetImport = ['rooms', 'reservations', 'users'].includes(section);
    let importStatus = null;
    if (supportsSpreadsheetImport) {
        const templateButton = document.createElement('button');
        templateButton.type = 'button';
        templateButton.innerHTML = '<i class="fa-solid fa-file-arrow-down" aria-hidden="true"></i> Download template';
        templateButton.addEventListener('click', () => downloadSpreadsheetTemplate(templateButton, importStatus));

        const importButton = document.createElement('button');
        importButton.type = 'button';
        importButton.innerHTML = '<i class="fa-solid fa-file-import" aria-hidden="true"></i> Import worksheet';
        const fileInput = document.createElement('input');
        fileInput.type = 'file';
        fileInput.accept = '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
        fileInput.hidden = true;
        fileInput.addEventListener('change', () => {
            void importSpreadsheetFile(fileInput.files?.[0], importButton, importStatus);
            fileInput.value = '';
        });
        importButton.addEventListener('click', () => fileInput.click());
        actions.append(templateButton, importButton, fileInput);

        importStatus = document.createElement('p');
        importStatus.className = 'admin-import-status';
        importStatus.setAttribute('role', 'status');
        importStatus.setAttribute('aria-live', 'polite');
        importStatus.hidden = true;
    }
    const addButton = document.createElement('button');
    addButton.type = 'button';
    addButton.innerHTML = '<i class="fa-solid fa-plus" aria-hidden="true"></i> Add';
    addButton.addEventListener('click', () => openRecordDialog());
    actions.append(addButton);
    intro.append(heading, actions);

    const controls = document.createElement('div');
    controls.className = 'admin-table-controls';
    if (section === 'rooms') {
        const floorSetting = document.createElement('label');
        floorSetting.className = 'admin-floor-setting';
        floorSetting.textContent = 'Number of floors (including ground floor)';
        const floorInput = document.createElement('input');
        floorInput.type = 'number';
        floorInput.name = 'numberOfFloors';
        floorInput.min = '1';
        floorInput.max = '200';
        floorInput.step = '1';
        floorInput.required = true;
        floorInput.value = String(hotelFloorCount);
        floorInput.setAttribute('aria-label', 'Number of hotel floors, including ground floor');
        floorSetting.append(floorInput);
        const saveFloorsButton = document.createElement('button');
        saveFloorsButton.type = 'button';
        saveFloorsButton.textContent = 'Save floors';
        const floorStatus = document.createElement('span');
        floorStatus.className = 'admin-floor-status';
        floorStatus.setAttribute('role', 'status');
        saveFloorsButton.addEventListener('click', async () => {
            if (!floorInput.reportValidity()) return;
            saveFloorsButton.disabled = true;
            floorStatus.textContent = '';
            floorStatus.classList.remove('is-error');
            try {
                const result = await apiRequest('/administrator/rooms/floors', {
                    method: 'PUT',
                    body: JSON.stringify({ numberOfFloors: Number(floorInput.value) })
                });
                hotelFloorCount = result.numberOfFloors;
                floorInput.value = String(hotelFloorCount);
                floorStatus.textContent = 'Floor count saved.';
            } catch (error) {
                floorStatus.textContent = error.message || 'Unable to save the floor count.';
                floorStatus.classList.add('is-error');
            } finally {
                saveFloorsButton.disabled = false;
            }
        });
        controls.append(floorSetting, saveFloorsButton, floorStatus);
    }
    const search = document.createElement('input');
    search.type = 'search';
    search.placeholder = `Search ${definition.title.toLowerCase()}`;
    search.setAttribute('aria-label', `Search ${definition.title.toLowerCase()}`);
    controls.append(search);
    const tablePanel = createPanel(definition.title, 'admin-record-table', definition.columns, records);
    const summary = summaryForPage();
    const chart = chartForCurrentSection();
    const stockAlertCount = section === 'inventory' && currentSettings.lowStockAlerts
        ? records.filter((row) => Number(row.quantity) <= Number(row.reorderLevel)).length
        : 0;
    const charts = chart ? Object.assign(document.createElement('div'), {
        className: 'admin-chart-grid'
    }) : null;
    if (charts) charts.append(chart);
    const stockAlert = stockAlertCount ? document.createElement('p') : null;
    if (stockAlert) {
        stockAlert.className = 'admin-stock-alert';
        stockAlert.setAttribute('role', 'status');
        stockAlert.textContent = `${stockAlertCount} inventory item${stockAlertCount === 1 ? '' : 's'} at or below reorder level.`;
    }
    content.replaceChildren(
        intro,
        ...(summary ? [summary] : []),
        ...(stockAlert ? [stockAlert] : []),
        controls,
        ...(importStatus ? [importStatus] : []),
        tablePanel
    );

    search.addEventListener('input', () => {
        const query = search.value.trim().toLowerCase();
        tablePanel.querySelectorAll('tbody tr').forEach((row) => {
            row.hidden = !row.textContent.toLowerCase().includes(query);
        });
    });
    tablePanel.addEventListener('click', (event) => {
        const button = event.target.closest('button[data-action]');
        const row = button?.closest('tr');
        if (!button || !row) return;
        const record = records.find((item) => String(item[definition.recordKey]) === row.dataset.recordId);
        if (!record) return;
        if (button.dataset.action === 'edit') openRecordDialog(record);
        if (button.dataset.action === 'delete') removeRecord(record);
        if (button.dataset.action === 'print') printPaymentReceipt(record);
    });

    if (section === 'payments') {
        renderRefunds();
        renderAccountantExpenses();
        renderAccountantPayroll();
    }
    if (charts) content.append(charts);
    if (section === 'staff') renderStaffScheduleRequestsPanel();
}

function renderStaffScheduleRequestsPanel() {
    const panel = document.createElement('section');
    panel.className = 'admin-table-panel admin-schedule-request-panel';
    panel.setAttribute('aria-labelledby', 'admin-schedule-request-title');

    const intro = document.createElement('div');
    intro.className = 'admin-page-intro';
    const heading = document.createElement('div');
    const title = document.createElement('h2');
    title.id = 'admin-schedule-request-title';
    title.textContent = 'Staff leave and schedule requests';
    const description = document.createElement('p');
    description.textContent = 'Review submitted leave, shift-swap, overtime, and availability requests.';
    heading.append(title, description);
    const actions = document.createElement('div');
    actions.className = 'admin-page-actions';
    const refresh = document.createElement('button');
    refresh.id = 'admin-schedule-request-refresh';
    refresh.type = 'button';
    refresh.textContent = 'Refresh requests';
    actions.append(refresh);
    intro.append(heading, actions);

    const feedback = document.createElement('p');
    feedback.id = 'admin-schedule-request-feedback';
    feedback.className = 'admin-schedule-request-feedback';
    feedback.setAttribute('role', 'status');
    feedback.setAttribute('aria-live', 'polite');

    const wrapper = document.createElement('div');
    wrapper.className = 'dashboard-table-wrap';
    const table = document.createElement('table');
    table.id = 'admin-schedule-request-table';
    table.className = 'dashboard-table';
    const head = document.createElement('thead');
    const headerRow = document.createElement('tr');
    ['Staff member', 'Request', 'Leave period / date', 'Preferred shift', 'Reason', 'Status', 'Review']
        .forEach((label) => {
            const cell = document.createElement('th');
            cell.scope = 'col';
            cell.textContent = label;
            headerRow.append(cell);
        });
    head.append(headerRow);
    const body = document.createElement('tbody');
    body.id = 'admin-schedule-request-rows';
    table.append(head, body);
    wrapper.append(table);
    panel.append(intro, feedback, wrapper);
    content.append(panel);
}

function scheduleRequestPeriod(request) {
    const requestedDate = request.requested_date;
    if (String(request.request_type).toLowerCase() !== 'leave') return formattedDate(requestedDate);
    const startDate = request.leave_start_date || requestedDate;
    const endDate = request.leave_end_date || requestedDate;
    return startDate === endDate
        ? formattedDate(startDate)
        : `${formattedDate(startDate)} – ${formattedDate(endDate)}`;
}

function renderStaffScheduleRequests(requests) {
    const body = document.getElementById('admin-schedule-request-rows');
    if (!body) return;
    body.replaceChildren();
    if (!requests.length) {
        const row = body.insertRow();
        const cell = row.insertCell();
        cell.colSpan = 7;
        cell.className = 'table-message';
        cell.textContent = 'No staff leave or schedule requests have been submitted.';
        return;
    }

    requests.forEach((request) => {
        const row = body.insertRow();
        row.dataset.requestId = String(request.id);
        const values = [
            request.staff_name,
            String(request.request_type || '').replaceAll('_', ' ')
                .replace(/\b\w/g, (letter) => letter.toUpperCase()),
            scheduleRequestPeriod(request),
            request.preferred_shift || 'No preference',
            request.reason || '—'
        ];
        values.forEach((value) => {
            const cell = row.insertCell();
            cell.textContent = value === null || value === undefined || value === ''
                ? '—'
                : String(value);
        });
        const statusCell = row.insertCell();
        const badge = document.createElement('span');
        const status = String(request.status || 'Pending').toLowerCase();
        badge.className = `status-badge schedule-request-status ${status}`;
        badge.textContent = request.status || 'Pending';
        statusCell.append(badge);

        const actionsCell = row.insertCell();
        if (status === 'pending') {
            const actions = document.createElement('div');
            actions.className = 'admin-table-actions';
            ['Approved', 'Rejected'].forEach((decision) => {
                const button = document.createElement('button');
                button.type = 'button';
                button.dataset.requestId = String(request.id);
                button.dataset.requestReview = decision;
                button.dataset.action = decision === 'Approved' ? 'approve' : 'reject';
                button.textContent = decision === 'Approved' ? 'Approve' : 'Reject';
                actions.append(button);
            });
            actionsCell.append(actions);
        } else {
            actionsCell.textContent = 'Reviewed';
        }
    });
}

async function loadStaffScheduleRequests() {
    const feedback = document.getElementById('admin-schedule-request-feedback');
    if (!feedback) return;
    try {
        const data = await apiRequest('/administrator/schedule-requests');
        if (!Array.isArray(data.requests)) {
            throw new Error('The server returned invalid staff schedule request data.');
        }
        renderStaffScheduleRequests(data.requests);
        const pending = data.requests.filter((request) =>
            String(request.status).toLowerCase() === 'pending').length;
        feedback.textContent = `${pending} request(s) awaiting review.`;
        feedback.classList.remove('is-error');
    } catch (error) {
        feedback.textContent = error.message || 'Unable to load staff schedule requests.';
        feedback.classList.add('is-error');
    }
}

content.addEventListener('click', async (event) => {
    const refreshButton = event.target.closest('#admin-schedule-request-refresh');
    if (refreshButton) {
        refreshButton.disabled = true;
        await loadStaffScheduleRequests();
        refreshButton.disabled = false;
        return;
    }
    const button = event.target.closest('[data-request-review]');
    if (!button) return;
    const requestId = button.dataset.requestId;
    const status = button.dataset.requestReview;
    const rowButtons = button.closest('tr')?.querySelectorAll('[data-request-review]') || [];
    rowButtons.forEach((control) => { control.disabled = true; });
    try {
        const result = await apiRequest(
            `/administrator/schedule-requests/${encodeURIComponent(requestId)}/status`,
            { method: 'PATCH', body: JSON.stringify({ status }) }
        );
        await loadStaffScheduleRequests();
        const feedback = document.getElementById('admin-schedule-request-feedback');
        if (feedback) {
            feedback.textContent = result.message;
            feedback.classList.remove('is-error');
        }
    } catch (error) {
        await loadStaffScheduleRequests();
        const feedback = document.getElementById('admin-schedule-request-feedback');
        if (feedback) {
            feedback.textContent = error.message || 'Unable to review this schedule request.';
            feedback.classList.add('is-error');
        }
        rowButtons.forEach((control) => { control.disabled = false; });
    }
});

function renderAccountantExpenses() {
    const expensesPanel = createPanel(
        'Accountant Expenses',
        'admin-accountant-expense-table',
        [
            ['expense_ref', 'Expense ID'],
            ['vendor_name', 'Vendor'],
            ['expense_date', 'Date'],
            ['category', 'Category'],
            ['payment_method', 'Method'],
            ['description', 'Description'],
            ['amount', 'Amount']
        ],
        window.currentExpenses || [],
        'id',
        false
    );
    content.append(expensesPanel);
}

function renderAccountantPayroll() {
    const columns = [
        ['employee_id', 'Employee ID'],
        ['employee_name', 'Employee'],
        ['department', 'Department'],
        ['pay_period', 'Pay period'],
        ['pay_date', 'Pay date'],
        ['basic_salary', 'Basic salary'],
        ['bonus', 'Bonus'],
        ['deductions', 'Deductions'],
        ['net_salary', 'Net salary']
    ];
    const payroll = (window.currentPayroll || []).map((record) => ({
        ...record,
        basic_salary: currency(record.basic_salary),
        bonus: currency(record.bonus),
        deductions: currency(record.deductions),
        net_salary: currency(record.net_salary)
    }));
    const panel = createPanel(
        'Accountant Payroll',
        'admin-accountant-payroll-table',
        columns,
        payroll,
        'id',
        false
    );
    if (!payroll.length) {
        const row = panel.querySelector('tbody').insertRow();
        const cell = row.insertCell();
        cell.colSpan = columns.length;
        cell.className = 'empty-state';
        cell.textContent = 'No payroll records have been added yet.';
    }
    content.append(panel);
}

function renderRefunds() {
    const addRefund = document.createElement('button');
    addRefund.type = 'button';
    addRefund.innerHTML = '<i class="fa-solid fa-plus" aria-hidden="true"></i> Add refund';
    addRefund.addEventListener('click', () => openRecordDialog(null, 'refund'));
    document.querySelector('.admin-page-actions').append(addRefund);
    const refundPanel = createPanel(
        'Refunds',
        'admin-refund-table',
        [['refund_ref', 'Refund'], ['refund_date', 'Date'], ['payment_ref', 'Receipt'], ['guest_name', 'Guest'],
            ['amount', 'Amount'], ['reason', 'Reason'], ['method', 'Method'], ['status', 'Status']],
        window.currentRefunds || [],
        'id'
    );
    const table = refundPanel.querySelector('table');
    table.addEventListener('click', (event) => {
        const button = event.target.closest('button[data-action]');
        const row = button?.closest('tr');
        if (!button || !row) return;
        const refund = (window.currentRefunds || []).find((item) => String(item.id) === row.dataset.recordId);
        if (!refund) return;
        if (button.dataset.action === 'edit') openRecordDialog(refund, 'refund');
        if (button.dataset.action === 'delete') removeRecord(refund, 'refund');
    });
    content.append(refundPanel);
}

function openRecordDialog(record = null, resource = section) {
    editingRecord = record;
    const fields = resource === 'refund' ? [
        ['refundId', 'Refund reference', 'text', true],
        ['date', 'Refund date', 'date', true],
        ['receipt', 'Payment receipt', 'text', true],
        ['amount', 'Amount', 'number', true],
        ['reason', 'Reason', 'text', true],
        ['method', 'Method', 'select', true, ['Mpesa', 'Cash', 'Card', 'Bank Transfer']],
        ['status', 'Status', 'select', true, ['Pending', 'Approved', 'Processed', 'Rejected']]
    ] : (resource === 'settings' ? [] : activeDefinition.fields);
    const mappedRecord = resource === 'refund' && record
        ? {
            ...record,
            refundId: record.refund_ref,
            date: String(record.refund_date || '').slice(0, 10),
            receipt: record.payment_ref
        }
        : record && activeDefinition.mapRecord
            ? activeDefinition.mapRecord(record)
            : record || {};
    recordFields.replaceChildren();
    formError.hidden = true;
    document.getElementById('record-dialog-title').textContent =
        `${record ? 'Edit' : 'Add'} ${resource === 'refund' ? 'refund' : activeDefinition.title.toLowerCase().replace(/s$/, '')}`;
    fields.forEach(([name, label, type, required, options]) => {
        const fieldLabel = document.createElement('label');
        fieldLabel.textContent = label;
        const input = type === 'textarea'
            ? document.createElement('textarea')
            : type === 'select' ? document.createElement('select') : document.createElement('input');
        input.name = name;
        input.required = Boolean(required);
        const currencyFields = {
            rooms: ['rate'],
            reservations: ['amount', 'amountPaid', 'ratePerNight'],
            inventory: ['unitCost'],
            payments: ['amount', 'amountPaid']
        };
        if (currencyFields[resource]?.includes(name)) {
            fieldLabel.textContent = `${label} (${currentSettings.hotelCurrency})`;
        }
        if (resource === 'users' && name === 'password') input.required = !record;
        if (type !== 'select' && type !== 'textarea') input.type = type;
        if (type === 'number') {
            input.min = '0';
            input.step = name === 'rate' || ['unitCost', 'amount', 'amountPaid', 'ratePerNight'].includes(name) ? '0.01' : '1';
            if (resource === 'rooms' && name === 'capacity') input.max = '100';
        }
        if (resource === 'reservations' && name === 'ratePerNight') input.readOnly = true;
        if (type === 'select') {
            const selectOptions = resource === 'rooms' && name === 'floor'
                ? hotelFloorOptions().map((value) => ({ value, label: value }))
                : resource === 'reservations' && name === 'room'
                ? reservationRooms.map((room) => ({
                    value: String(room.room_no),
                    label: `Room ${room.room_no} · ${room.room_type} · ${currency(room.rate_per_night)} / ${room.room_type === 'Conference Hall' ? 'day' : 'night'}`
                }))
                : (options || []).map((value) => ({ value, label: value }));
            if (resource === 'reservations' && name === 'room') {
                const placeholder = document.createElement('option');
                placeholder.value = '';
                placeholder.textContent = 'Select a room';
                placeholder.disabled = true;
                placeholder.selected = true;
                input.append(placeholder);
            }
            selectOptions.forEach(({ value, label: optionLabel }) => {
                const option = document.createElement('option');
                option.value = value;
                option.textContent = optionLabel;
                input.append(option);
            });
        }
        if (name === 'password') input.autocomplete = 'new-password';
        input.value = mappedRecord[name] ?? (resource === 'staff' && name === 'role' ? currentSettings.defaultRole : '');
        fieldLabel.append(input);
        fieldLabel.dataset.fieldName = name;
        recordFields.append(fieldLabel);
    });
    if (resource === 'rooms') {
        const roomTypeInput = recordFields.querySelector('[name="roomType"]');
        const bedTypeInput = recordFields.querySelector('[name="bedType"]');
        const capacityInput = recordFields.querySelector('[name="capacity"]');
        const featuresInput = recordFields.querySelector('[name="features"]');
        const bedTypeLabel = recordFields.querySelector('[data-field-name="bedType"]');
        const capacityLabel = recordFields.querySelector('[data-field-name="capacity"]');
        const rateLabel = recordFields.querySelector('[data-field-name="rate"]');
        const statusInput = recordFields.querySelector('[name="status"]');
        const maintenanceInfoInput = recordFields.querySelector('[name="maintenanceInfo"]');
        const maintenanceInfoLabel = recordFields.querySelector('[data-field-name="maintenanceInfo"]');
        const maintenancePriorityLabel = recordFields.querySelector('[data-field-name="maintenancePriority"]');
        const updateRoomTypeFields = () => {
            const isConferenceHall = roomTypeInput.value === 'Conference Hall';
            const isUnderMaintenance = statusInput.value === 'Maintenance';
            bedTypeLabel.hidden = isConferenceHall;
            bedTypeInput.required = !isConferenceHall;
            if (isConferenceHall) bedTypeInput.value = '';
            else if (!bedTypeInput.value) bedTypeInput.value = 'Single Bed';
            capacityInput.max = isConferenceHall ? '65535' : '100';
            featuresInput.placeholder = isConferenceHall
                ? 'Free Wi-Fi, Projector, Whiteboard, Sound system'
                : 'Balcony, Sea view';
            capacityLabel.firstChild.textContent = isConferenceHall ? 'Capacity (attendees)' : 'Capacity';
            rateLabel.firstChild.textContent =
                `${isConferenceHall ? 'Rate per day' : 'Rate per night'} (${currentSettings.hotelCurrency})`;
            maintenanceInfoLabel.hidden = !isUnderMaintenance;
            maintenancePriorityLabel.hidden = !isUnderMaintenance;
            maintenanceInfoInput.required = isUnderMaintenance;
        };
        roomTypeInput.addEventListener('change', updateRoomTypeFields);
        statusInput.addEventListener('change', updateRoomTypeFields);
        updateRoomTypeFields();
    }
    if (resource === 'reservations') updateReservationPrice(record);
    if (resource === 'payments' && !record) addPaymentBalanceLookup();
    recordDialog.dataset.resource = resource;
    recordDialog.showModal();
}

function updateReservationPrice(record) {
    const roomInput = recordFields.querySelector('[name="room"]');
    const rateInput = recordFields.querySelector('[name="ratePerNight"]');
    const rateLabel = recordFields.querySelector('[data-field-name="ratePerNight"]');
    const amountInput = recordFields.querySelector('[name="amount"]');
    const checkInInput = recordFields.querySelector('[name="checkIn"]');
    const checkOutInput = recordFields.querySelector('[name="checkOut"]');
    const updatePrice = (recalculateTotal) => {
        const room = reservationRooms.find((item) => String(item.room_no) === roomInput.value);
        rateLabel.firstChild.textContent =
            `${room?.room_type === 'Conference Hall' ? 'Rate per day' : 'Rate per night'} (${currentSettings.hotelCurrency})`;
        rateInput.value = room ? Number(room.rate_per_night || 0).toFixed(2) : '';
        if (!recalculateTotal || !room || !checkInInput.value || !checkOutInput.value) return;
        const checkIn = Date.parse(`${checkInInput.value}T00:00:00Z`);
        const checkOut = Date.parse(`${checkOutInput.value}T00:00:00Z`);
        const nights = Math.round((checkOut - checkIn) / 86_400_000);
        if (nights > 0) amountInput.value = (Number(room.rate_per_night || 0) * nights).toFixed(2);
    };
    roomInput.addEventListener('change', () => updatePrice(true));
    checkInInput.addEventListener('change', () => updatePrice(true));
    checkOutInput.addEventListener('change', () => updatePrice(true));
    updatePrice(!record);
}

function addPaymentBalanceLookup() {
    const guestInput = recordFields.querySelector('[name="guest"]');
    const roomInput = recordFields.querySelector('[name="room"]');
    const amountInput = recordFields.querySelector('[name="amount"]');
    const balances = new Map();
    paymentReservations.forEach((reservation) => {
        const guest = String(reservation.guest_name || '').trim();
        const key = guest.toLocaleLowerCase();
        const balance = Number(reservation.balance || 0);
        if (!guest || balance <= 0 || ['cancelled', 'canceled'].includes(String(reservation.status || '').toLowerCase())) return;
        const entry = balances.get(key) || { name: guest, balance: 0, rooms: new Set() };
        entry.balance += balance;
        if (reservation.room_no) entry.rooms.add(String(reservation.room_no));
        balances.set(key, entry);
    });
    const list = document.createElement('datalist');
    list.id = 'payment-guest-suggestions';
    balances.forEach((entry) => {
        const option = document.createElement('option');
        option.value = entry.name;
        option.label = `${currency(entry.balance)} outstanding`;
        list.append(option);
    });
    guestInput.setAttribute('list', list.id);
    guestInput.insertAdjacentElement('afterend', list);
    guestInput.addEventListener('input', () => {
        const entry = balances.get(guestInput.value.trim().toLocaleLowerCase());
        if (entry) {
            amountInput.value = entry.balance.toFixed(2);
            amountInput.dataset.autoBalance = 'true';
            if (entry.rooms.size === 1 && (!roomInput.value || roomInput.dataset.autoBalance === 'true')) {
                roomInput.value = [...entry.rooms][0];
                roomInput.dataset.autoBalance = 'true';
            } else if (entry.rooms.size !== 1 && roomInput.dataset.autoBalance === 'true') {
                roomInput.value = '';
                delete roomInput.dataset.autoBalance;
            }
            return;
        }
        if (amountInput.dataset.autoBalance === 'true') {
            amountInput.value = '';
            delete amountInput.dataset.autoBalance;
        }
        if (roomInput.dataset.autoBalance === 'true') {
            roomInput.value = '';
            delete roomInput.dataset.autoBalance;
        }
    });
    amountInput.addEventListener('input', () => delete amountInput.dataset.autoBalance);
    roomInput.addEventListener('input', () => delete roomInput.dataset.autoBalance);
}

function closeRecordDialog() {
    recordDialog.close();
    recordForm.reset();
    editingRecord = null;
    formError.hidden = true;
}

function endpointFor(resource, record) {
    if (resource === 'refund') {
        return `/administrator/refunds${record?.id ? `/${encodeURIComponent(record.id)}` : ''}`;
    }
    const key = activeDefinition.recordKey;
    const id = record?.[key];
    const routeId = resource === 'inventory'
        ? encodeURIComponent(id)
        : resource === 'staff' ? encodeURIComponent(id) : encodeURIComponent(id);
    return `${activeDefinition.endpoint}${id ? `/${routeId}` : ''}`;
}

function payloadFor(resource, data) {
    if (resource === 'refund') return data;
    return activeDefinition.payload ? activeDefinition.payload(data) : data;
}

async function saveRecord(event) {
    event.preventDefault();
    if (!recordForm.reportValidity()) return;
    const resource = recordDialog.dataset.resource || section;
    const raw = Object.fromEntries(new FormData(recordForm).entries());
    if (resource === 'users' && !raw.password) delete raw.password;
    const body = payloadFor(resource, raw);
    const path = endpointFor(resource, editingRecord);
    const isUpdate = Boolean(editingRecord);
    const method = isUpdate ? 'PUT' : 'POST';
    formError.hidden = true;
    try {
        await apiRequest(path, { method, body: JSON.stringify(body) });
        closeRecordDialog();
        await loadPage();
    } catch (error) {
        formError.textContent = error.message;
        formError.hidden = false;
    }
}

async function removeRecord(record, resource = section) {
    if (!window.confirm(`Remove this ${resource === 'refund' ? 'refund' : activeDefinition.title.toLowerCase().replace(/s$/, '')}?`)) return;
    try {
        await apiRequest(`${endpointFor(resource, record)}`, { method: 'DELETE' });
        await loadPage();
    } catch (error) {
        showPageError(error.message);
    }
}

function escapeReceiptText(value) {
    const element = document.createElement('span');
    element.textContent = value == null ? '' : String(value);
    return element.innerHTML;
}

function printPaymentReceipt(payment) {
    const hotelName = escapeReceiptText(currentSettings.hotelName || receiptHotel?.hotel_name || 'REFLITE Hotel');
    const hotelLocation = escapeReceiptText(receiptHotel?.location || '');
    const hotelWebsite = escapeReceiptText(receiptHotel?.website || '');
    const hotelEmail = escapeReceiptText(receiptHotel?.business_email || currentSettings.hotelEmail || '');
    const hotelPhone = escapeReceiptText(receiptHotel?.hotel_phone_number || currentSettings.hotelPhone || '');
    const logo = receiptHotel?.logo
        ? `<img src="${escapeReceiptText(receiptHotel.logo)}" alt="${hotelName} logo">`
        : '';
    const generatedBy = escapeReceiptText(receiptAdministrator?.name || receiptAdministrator?.email || 'Administrator');
    const generatedAt = new Intl.DateTimeFormat(undefined, {
        dateStyle: 'long',
        timeStyle: 'short'
    }).format(new Date());
    const amount = escapeReceiptText(currency(payment.amount));
    const received = escapeReceiptText(currency(payment.amount_paid));
    const balance = escapeReceiptText(currency(
        payment.balance ?? Math.max(0, Number(payment.amount || 0) - Number(payment.amount_paid || 0))
    ));
    const generatedDate = escapeReceiptText(generatedAt);
    const receiptWindow = window.open('', '_blank', 'width=820,height=900');
    if (!receiptWindow) {
        showPageError('Allow pop-ups to print the payment receipt.');
        return;
    }
    receiptWindow.document.write(`<!doctype html>
<html>
<head>
    <meta charset="utf-8">
    <title>Payment Receipt ${escapeReceiptText(payment.payment_ref)}</title>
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
        .totals { margin-top: 18px; border: 1px solid #d1d5db; border-radius: 8px; }
        .totals td { font-size: 16px; }
        .totals tr:last-child td { border-bottom: 0; }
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
                ${hotelWebsite ? `<p>${hotelWebsite}</p>` : ''}
                ${hotelEmail ? `<p>Email: ${hotelEmail}</p>` : ''}
                ${hotelPhone ? `<p>Phone: ${hotelPhone}</p>` : ''}
            </div>
        </header>
        <div class="receipt-title">
            <h2>Payment Receipt</h2>
            <span>Receipt No: ${escapeReceiptText(payment.payment_ref)}</span>
        </div>
        <table>
            <tbody>
                <tr><th>Payment date</th><td>${escapeReceiptText(formattedDate(payment.payment_date))}</td></tr>
                <tr><th>Guest / Customer</th><td>${escapeReceiptText(payment.guest_name)}</td></tr>
                <tr><th>Room number</th><td>${escapeReceiptText(payment.room_number)}</td></tr>
                <tr><th>Payment method</th><td>${escapeReceiptText(payment.method)}</td></tr>
                <tr><th>Status</th><td>${escapeReceiptText(payment.status)}</td></tr>
                ${payment.payment_details ? `<tr><th>Details</th><td>${escapeReceiptText(payment.payment_details)}</td></tr>` : ''}
            </tbody>
        </table>
        <table class="totals">
            <tbody>
                <tr><th>Amount due</th><td>${amount}</td></tr>
                <tr><th>Amount received</th><td>${received}</td></tr>
                <tr><th>Balance remaining</th><td>${balance}</td></tr>
            </tbody>
        </table>
        <footer class="footer">
            <div>
                <strong>Receipt generated</strong><br>
                ${generatedDate}
            </div>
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

function renderSettings(settings) {
    applyAdministratorSettings(settings);
    document.title = 'Settings | REFLITE';
    document.getElementById('page-title').textContent = 'Settings';
    document.getElementById('page-description').textContent = 'Configure property details and hotel operating preferences.';
    const form = document.createElement('form');
    form.className = 'admin-settings-form';
    const sections = [
        ['Hotel profile', [
            ['hotelName', 'Hotel name', 'text'], ['hotelEmail', 'Hotel email', 'email'],
            ['hotelPhone', 'Phone number', 'tel'], ['hotelLocation', 'Location', 'text'],
            ['hotelTimezone', 'Timezone', 'select', ['Africa/Nairobi', 'UTC', 'Africa/Kampala', 'Africa/Dar_es_Salaam']],
            ['hotelCurrency', 'Currency', 'text']
        ]],
        ['Security and bookings', [
            ['adminEmail', 'Administrator notification email', 'email'],
            ['sessionTimeout', 'Session timeout (minutes)', 'select', ['15', '30', '45', '60']],
            ['lockoutAttempts', 'Lockout attempts', 'select', ['3', '5', '8']],
            ['defaultRole', 'Default staff role', 'select', ['Front Desk', 'Housekeeping', 'Accounts', 'Manager']],
            ['autoConfirmBookings', 'Auto-confirm bookings', 'checkbox'],
            ['requireDeposit', 'Require deposit', 'checkbox'],
            ['allowWalkins', 'Allow walk-ins', 'checkbox'],
            ['arrivalReminders', 'Send arrival reminders', 'checkbox']
        ]],
        ['Notifications and platform', [
            ['emailNotifications', 'Email notifications', 'checkbox'],
            ['smsNotifications', 'SMS notifications', 'checkbox'],
            ['lowStockAlerts', 'Low-stock alerts', 'checkbox'],
            ['themeMode', 'Theme', 'select', ['light', 'dark', 'auto']],
            ['dateFormat', 'Date format', 'select', ['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY/MM/DD']],
            ['language', 'Language', 'select', ['English', 'Swahili', 'French']],
            ['backupFrequency', 'Backup frequency', 'select', ['Daily', 'Weekly', 'Monthly']]
        ]]
    ];
    sections.forEach(([sectionTitle, fields]) => {
        const sectionElement = document.createElement('section');
        sectionElement.className = 'admin-settings-section';
        const heading = document.createElement('h2');
        heading.textContent = sectionTitle;
        const grid = document.createElement('div');
        grid.className = 'admin-settings-grid';
        fields.forEach(([name, label, type, options]) => {
            const fieldLabel = document.createElement('label');
            fieldLabel.textContent = label;
            const input = type === 'select' ? document.createElement('select') : document.createElement('input');
            input.name = name;
            input.type = type === 'checkbox' ? 'checkbox' : type;
            if (name === 'hotelCurrency') input.readOnly = true;
            input.required = ['hotelName', 'hotelEmail', 'hotelPhone', 'hotelLocation', 'adminEmail'].includes(name);
            if (type === 'select') {
                options.forEach((value) => {
                    const option = document.createElement('option');
                    option.value = value;
                    option.textContent = value;
                    input.append(option);
                });
            }
            if (type === 'checkbox') input.checked = Boolean(settings[name]);
            else input.value = settings[name] ?? '';
            fieldLabel.append(input);
            grid.append(fieldLabel);
        });
        sectionElement.append(heading, grid);
        form.append(sectionElement);
    });
    const notice = document.createElement('p');
    notice.className = 'admin-settings-notice';
    notice.setAttribute('role', 'status');
    notice.setAttribute('aria-live', 'polite');
    notice.hidden = true;
    const actions = document.createElement('div');
    actions.className = 'admin-settings-actions';
    const reset = document.createElement('button');
    reset.className = 'settings-secondary';
    reset.type = 'button';
    reset.textContent = 'Reset form';
    reset.addEventListener('click', async () => {
        reset.disabled = true;
        try {
            await loadPage();
        } catch (error) {
            showPageError(error.message);
        } finally {
            reset.disabled = false;
        }
    });
    const save = document.createElement('button');
    save.className = 'payment-save-button';
    save.type = 'submit';
    save.textContent = 'Save settings';
    actions.append(reset, save);
    form.append(notice, actions);
    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const values = {};
        new FormData(form).forEach((value, key) => { values[key] = value; });
        form.querySelectorAll('input[type="checkbox"]').forEach((input) => { values[input.name] = input.checked; });
        save.disabled = true;
        try {
            const response = await apiRequest('/administrator/settings', { method: 'PUT', body: JSON.stringify(values) });
            applyAdministratorSettings(response.settings);
            notice.className = 'admin-settings-notice';
            notice.textContent = response.message;
            notice.hidden = false;
        } catch (error) {
            notice.className = 'admin-form-error';
            notice.textContent = error.message;
            notice.hidden = false;
        } finally {
            save.disabled = false;
        }
    });
    content.replaceChildren(form);
}

function renderReports(reportData) {
    document.title = 'Reports | REFLITE';
    document.getElementById('page-title').textContent = 'Reports';
    document.getElementById('page-description').textContent = 'Review and export hotel performance data.';
    const controls = document.createElement('div');
    controls.className = 'admin-table-controls';
    const type = document.createElement('select');
    type.setAttribute('aria-label', 'Report type');
    [['revenue', 'Revenue'], ['reservations', 'Reservations'], ['occupancy', 'Occupancy'], ['inventory', 'Inventory']]
        .forEach(([value, label]) => {
            const option = document.createElement('option');
            option.value = value;
            option.textContent = label;
            type.append(option);
        });
    const start = document.createElement('input');
    start.type = 'date';
    start.setAttribute('aria-label', 'From');
    start.value = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0, 10);
    const end = document.createElement('input');
    end.type = 'date';
    end.setAttribute('aria-label', 'To');
    end.value = new Date().toISOString().slice(0, 10);
    const search = document.createElement('input');
    search.type = 'search';
    search.placeholder = 'Search report';
    const exportButton = document.createElement('button');
    exportButton.type = 'button';
    exportButton.textContent = 'Export PDF';
    controls.append(type, start, end, search, exportButton);
    const tablePanel = document.createElement('section');
    tablePanel.className = 'admin-table-panel';
    const heading = document.createElement('h2');
    const wrapper = document.createElement('div');
    wrapper.className = 'dashboard-table-wrap';
    const table = document.createElement('table');
    table.className = 'dashboard-table';
    wrapper.append(table);
    tablePanel.append(heading, wrapper);
    const charts = document.createElement('div');
    charts.className = 'admin-chart-grid';
    content.replaceChildren(controls, tablePanel, charts);

    const definitions = {
        revenue: {
            rows: reportData.revenue || [],
            columns: [['date', 'Date'], ['receipt', 'Receipt'], ['guest', 'Guest'], ['room', 'Room'], ['method', 'Method'], ['amount', 'Amount'], ['paid', 'Received'], ['status', 'Status']]
        },
        reservations: {
            rows: reportData.reservations || [],
            columns: [['date', 'Created'], ['reservation', 'Reservation'], ['guest', 'Guest'], ['room', 'Room'], ['checkIn', 'Check-in'], ['checkOut', 'Check-out'], ['amount', 'Amount'], ['status', 'Status']]
        },
        occupancy: {
            rows: reportData.occupancy || [],
            columns: [['room', 'Room'], ['type', 'Type'], ['guest', 'Guest'], ['checkIn', 'Check-in'], ['checkOut', 'Check-out'], ['status', 'Status']]
        },
        inventory: {
            rows: reportData.inventory || [],
            columns: [['id', 'Item ID'], ['name', 'Item'], ['category', 'Category'], ['quantity', 'Quantity'], ['reorderLevel', 'Reorder level'], ['unitCost', 'Unit cost'], ['supplier', 'Supplier']]
        }
    };
    let visibleRows = [];
    function render() {
        const definition = definitions[type.value];
        heading.textContent = `${type.options[type.selectedIndex].text} report`;
        const filtered = definition.rows.filter((row) => {
            const rowDate = String(row.date || row.checkIn || '').slice(0, 10);
            const withinDate = type.value === 'occupancy' || type.value === 'inventory' ||
                (!rowDate || (rowDate >= start.value && rowDate <= end.value));
            return withinDate && JSON.stringify(row).toLowerCase().includes(search.value.trim().toLowerCase());
        });
        visibleRows = filtered;
        if (type.value === 'revenue') {
            const months = new Map();
            filtered.forEach((row) => {
                const month = String(row.date || '').slice(0, 7);
                if (month) months.set(month, (months.get(month) || 0) + Number(row.paid || 0));
            });
            charts.replaceChildren(createChartPanel(
                'Revenue received by month',
                [...months].sort(([first], [second]) => first.localeCompare(second))
                    .map(([label, value]) => ({ label, value })),
                currency
            ));
        } else {
            const key = type.value === 'reservations' || type.value === 'occupancy' ? 'status' : 'name';
            const groups = new Map();
            filtered.forEach((row) => {
                const label = type.value === 'inventory'
                    ? `${row.name || 'Unknown'} (${row.unit || 'units'})`
                    : String(row[key] || 'Unknown');
                const value = type.value === 'inventory' ? Number(row.quantity || 0) : 1;
                groups.set(label, (groups.get(label) || 0) + value);
            });
            charts.replaceChildren(createChartPanel(
                type.value === 'reservations' ? 'Reservations by status'
                    : type.value === 'occupancy' ? 'Rooms by status' : 'Stock levels by item',
                [...groups].map(([label, value]) => ({ label, value }))
                    .sort((first, second) => second.value - first.value)
                    .slice(0, 8)
            ));
        }
        table.replaceChildren();
        const head = document.createElement('thead');
        const headRow = document.createElement('tr');
        definition.columns.forEach(([, label]) => {
            const cell = document.createElement('th');
            cell.scope = 'col';
            cell.textContent = label;
            headRow.append(cell);
        });
        head.append(headRow);
        const body = document.createElement('tbody');
        filtered.forEach((row) => {
            const tableRow = document.createElement('tr');
            definition.columns.forEach(([key]) => {
                const cell = document.createElement('td');
                const value = key === 'amount' || key === 'paid' || key === 'unitCost'
                    ? currency(row[key])
                    : /date|check.?in|check.?out/i.test(key) ? formattedDate(row[key])
                    : row[key];
                cell.textContent = value === null || value === undefined || value === '' ? '—' : String(value);
                tableRow.append(cell);
            });
            body.append(tableRow);
        });
        if (!filtered.length) {
            const emptyRow = document.createElement('tr');
            const emptyCell = document.createElement('td');
            emptyCell.colSpan = definition.columns.length;
            emptyCell.className = 'admin-empty-state';
            emptyCell.textContent = 'No report data matches these filters.';
            emptyRow.append(emptyCell);
            body.append(emptyRow);
        }
        table.append(head, body);
    }
    [type, start, end, search].forEach((input) => input.addEventListener('input', render));
    exportButton.addEventListener('click', () => {
        const columns = definitions[type.value].columns;
        const property = currentSettings?.hotelName ||
            document.getElementById('hotel-name')?.textContent?.trim() || '';
        Promise.resolve(window.RefliteReportPdf?.open({
            title: `${type.options[type.selectedIndex].text} Report`,
            property,
            period: `${start.value} to ${end.value}`,
            sections: [{
                title: `${type.options[type.selectedIndex].text} report`,
                columns: columns.map(([key, label]) => ({ key, label })),
                rows: visibleRows
            }]
        })).catch((error) => showPageError(error.message));
    });
    render();
}

async function loadPage() {
    if (section === 'settings') {
        const { settings } = await apiRequest('/administrator/settings');
        renderSettings(settings);
        return;
    }
    if (section === 'reports') {
        const reportData = await apiRequest('/administrator/reports');
        renderReports(reportData);
        return;
    }
    activeDefinition = pageDefinitions[section];
    const path = activeDefinition.endpoint;
    let response;
    let roomResponse = null;
    let reservationResponse = null;
    let payrollResponse = null;
    if (section === 'reservations') {
        [response, roomResponse] = await Promise.all([
            apiRequest(path),
            apiRequest('/administrator/rooms')
        ]);
    } else if (section === 'payments') {
        [response, reservationResponse, payrollResponse] = await Promise.all([
            apiRequest(path),
            apiRequest('/administrator/reservations'),
            apiRequest('/administrator/payroll')
        ]);
    } else {
        response = await apiRequest(path);
    }
    if (!Array.isArray(response[activeDefinition.listKey])) {
        throw new Error(`The server returned invalid ${activeDefinition.title.toLowerCase()} data.`);
    }
    if (section === 'rooms') {
        const floorCount = Number(response.numberOfFloors);
        if (!Number.isSafeInteger(floorCount) || floorCount < 1 || floorCount > 200) {
            throw new Error('The server returned an invalid hotel floor count.');
        }
        hotelFloorCount = floorCount;
    }
    if (section === 'reservations') {
        if (!Array.isArray(roomResponse?.rooms)) {
            throw new Error('The server returned invalid room data for reservations.');
        }
        reservationRooms = roomResponse.rooms;
    }
    if (section === 'payments') {
        if (!Array.isArray(reservationResponse?.reservations)) {
            throw new Error('The server returned invalid reservation data for payments.');
        }
        if (!Array.isArray(response.expenses)) {
            throw new Error('The server returned invalid accountant expense data for payments.');
        }
        if (!Array.isArray(payrollResponse?.payroll)) {
            throw new Error('The server returned invalid accountant payroll data for payments.');
        }
        paymentReservations = reservationResponse.reservations;
        window.currentExpenses = response.expenses;
        window.currentPayroll = payrollResponse.payroll;
    }
    records = response[activeDefinition.listKey];
    window.currentRefunds = response.refunds || [];
    renderTablePage();
    if (section === 'staff') await loadStaffScheduleRequests();
}

async function initialize() {
    if (!pageDefinitions[section] && !['settings', 'reports'].includes(section)) {
        window.location.replace('rooms.html');
        return;
    }
    try {
        const profile = await apiRequest('/auth/me');
        if (!profile.user || !['admin', 'hotel_admin'].includes(profile.user.role)) {
            signOut();
            return;
        }
        receiptAdministrator = profile.user;
        initializeShell(profile.user);
        void import('../notifications.js')
            .then(({ initializeNotificationCenter }) => initializeNotificationCenter())
            .catch((error) => console.error('Unable to initialize notifications:', error));
        if (section !== 'settings') {
            try {
                const { settings } = await apiRequest('/administrator/settings');
                applyAdministratorSettings(settings);
            } catch (error) {
                console.error('Unable to load administrator preferences:', error);
            }
        }
        try {
            const { hotel } = await apiRequest('/hotels/my-hotel');
            receiptHotel = hotel || null;
            applyHotelBrand(hotel);
            if (hotel?.hotel_name && !currentSettings.hotelName) currentSettings.hotelName = hotel.hotel_name;
        } catch (error) {
            console.error('Unable to load hotel branding:', error);
        }
        await loadPage();
    } catch (error) {
        console.error('Unable to load administrator page:', error);
        showPageError(error.message || 'Unable to load administrator page.');
    }
}

recordForm.addEventListener('submit', saveRecord);
document.querySelector('.admin-dialog-close').addEventListener('click', closeRecordDialog);
document.getElementById('record-cancel').addEventListener('click', closeRecordDialog);
recordDialog.addEventListener('click', (event) => {
    if (event.target === recordDialog) closeRecordDialog();
});
initialize();
