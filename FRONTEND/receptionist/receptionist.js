const API_BASE_URL = ['localhost', '127.0.0.1'].includes(window.location.hostname) &&
    window.location.port !== '5000'
    ? `http://${window.location.hostname}:5000/api`
    : '/api';
const LOGIN_PAGE = '../LOG-IN%20PAGE/log-in_page.html';
let rooms = [];
let guests = [];
let reservations = [];
let attendanceRecords = [];
let attendanceStaff = [];
let payments = [];
let totalCollected = 0;
let receptionistProfile = null;
let hotelBrand = null;

function signOut() {
    localStorage.removeItem('reflite_token');
    localStorage.removeItem('reflite_user');
    window.location.replace(LOGIN_PAGE);
}

async function apiRequest(path, options = {}) {
    const token = localStorage.getItem('reflite_token');
    if (!token) {
        signOut();
        throw new Error('Your session has expired.');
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
    try { data = await response.json(); } catch { throw new Error('The reception service returned an unreadable response.'); }
    if (response.status === 401 || response.status === 403) {
        signOut();
        throw new Error(data.message || 'Your session has expired.');
    }
    if (!response.ok) throw new Error(data.message || `Request failed (${response.status}).`);
    return data;
}

function showError(message) {
    const el = document.getElementById('page-error');
    el.textContent = message;
    el.hidden = false;
}
function clearError() {
    const el = document.getElementById('page-error');
    el.textContent = '';
    el.hidden = true;
}
function feedback(id, message, error = false) {
    const el = document.getElementById(id);
    el.textContent = message;
    el.classList.toggle('error', error);
}
function dateValue(date = new Date()) {
    const offset = date.getTimezoneOffset();
    return new Date(date.getTime() - offset * 60000).toISOString().slice(0, 10);
}
function statusText(status) {
    return String(status || 'pending').replaceAll('_', ' ');
}
function escapeHtml(value) {
    const div = document.createElement('div');
    div.textContent = String(value ?? '');
    return div.innerHTML;
}

function formatReservationDate(value) {
    if (value instanceof Date && !Number.isNaN(value.getTime())) {
        return new Intl.DateTimeFormat(undefined, {
            day: 'numeric',
            month: 'short',
            year: 'numeric'
        }).format(value);
    }
    const date = new Date(`${String(value).slice(0, 10)}T00:00:00`);
    if (Number.isNaN(date.getTime())) return String(value || '—');
    return new Intl.DateTimeFormat(undefined, {
        day: 'numeric',
        month: 'short',
        year: 'numeric'
    }).format(date);
}

function formatTime(value) {
    const time = String(value || '').slice(0, 5);
    return /^\d{2}:\d{2}$/.test(time) ? time : '—';
}

function formatMoney(value) {
    return new Intl.NumberFormat(undefined, {
        style: 'currency',
        currency: 'KES',
        maximumFractionDigits: 2
    }).format(Number(value) || 0);
}

function displayStatus(value) {
    return String(value || 'pending').replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function applyReceptionTheme(theme) {
    const selectedTheme = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.dataset.theme = selectedTheme;
    localStorage.setItem('reception-theme', selectedTheme);
    const themeSelect = document.querySelector('#appearance-settings-form [name="theme"]');
    if (themeSelect) themeSelect.value = selectedTheme;
}

async function loadReceptionistProfile() {
    const data = await apiRequest('/receptionist/profile');
    receptionistProfile = data.profile;
    const form = document.getElementById('profile-settings-form');
    for (const [name, value] of Object.entries({
        name: receptionistProfile.name,
        email: receptionistProfile.email,
        phone: receptionistProfile.phone || ''
    })) {
        form.elements.namedItem(name).value = value;
    }
    document.getElementById('settings-hotel-name').value = receptionistProfile.hotel_name || 'Hotel not assigned';
    document.getElementById('reception-name').textContent = receptionistProfile.name;
    document.getElementById('reception-avatar').textContent = receptionistProfile.name.charAt(0).toUpperCase();
    const storedUser = JSON.parse(localStorage.getItem('reflite_user') || '{}');
    localStorage.setItem('reflite_user', JSON.stringify({ ...storedUser, ...receptionistProfile }));
}

async function loadDashboard() {
    clearError();
    try {
        const data = await apiRequest('/receptionist/dashboard');
        document.getElementById('metric-total-rooms').textContent = data.rooms.total || 0;
        document.getElementById('metric-available-rooms').textContent = data.rooms.available || 0;
        document.getElementById('metric-arrivals').textContent = data.reservations.arriving_today || 0;
        document.getElementById('metric-guests').textContent = data.guests.total || 0;
        const attendance = data.attendance;
        const attendanceStatus = attendance ? displayStatus(attendance.status) : 'Not recorded';
        document.getElementById('metric-attendance').textContent = attendanceStatus;
        document.getElementById('metric-clock-in').textContent = attendance?.clock_in
            ? `Clocked in ${formatTime(attendance.clock_in)}`
            : attendance ? 'No clock-in recorded' : 'Record today’s shift';
        document.getElementById('attendance-today-status').textContent = attendanceStatus;
        document.getElementById('attendance-today-status').className = `status-pill ${attendance?.status || 'pending'}`;
        document.getElementById('attendance-today-summary').textContent = attendance
            ? `${displayStatus(attendance.shift)} shift${attendance.clock_in ? ` · Clocked in ${formatTime(attendance.clock_in)}` : ''}${attendance.clock_out ? ` · Clocked out ${formatTime(attendance.clock_out)}` : ''}`
            : 'Record your shift attendance for today.';
        const summary = data.summary || {};
        document.getElementById('metric-open-tasks').textContent = summary.openTasks || 0;
        document.getElementById('metric-due-today').textContent = summary.dueToday || 0;
        document.getElementById('metric-in-progress').textContent = summary.inProgress || 0;
        document.getElementById('metric-overdue').textContent = summary.overdue || 0;
        document.getElementById('workload-due').textContent = summary.dueToday || 0;
        document.getElementById('workload-progress').textContent = summary.inProgress || 0;
        document.getElementById('workload-open').textContent = summary.openTasks || 0;
        document.getElementById('workload-overdue').textContent = summary.overdue || 0;
        renderDashboardTasks(Array.isArray(data.tasks) ? data.tasks : []);
        document.getElementById('recent-reservations').innerHTML = data.recent.length
            ? data.recent.map((row) => `<tr><td>${escapeHtml(row.guest_name)}</td><td>${escapeHtml(row.room_number)}</td><td>${escapeHtml(String(row.check_in_date).slice(0, 10))} - ${escapeHtml(String(row.check_out_date).slice(0, 10))}</td><td><span class="status-pill ${escapeHtml(row.reservation_status)}">${escapeHtml(statusText(row.reservation_status))}</span></td></tr>`).join('')
            : '<tr><td colspan="4">No reservations yet.</td></tr>';
    } catch (error) {
        showError(error.message);
    }
}

function renderDashboardTasks(tasks) {
    const body = document.getElementById('dashboard-task-rows');
    const empty = document.getElementById('dashboard-task-empty');
    document.getElementById('task-count').textContent = `${tasks.length} task${tasks.length === 1 ? '' : 's'}`;
    body.innerHTML = tasks.length
        ? tasks.map((task) => `<tr><td>${escapeHtml(task.title)}</td><td>${escapeHtml(task.area || task.category || '—')}</td><td>${escapeHtml(displayStatus(task.priority))}</td><td>${escapeHtml(formatReservationDate(task.due_at))}</td><td><span class="status-pill ${escapeHtml(task.status)}">${escapeHtml(displayStatus(task.status))}</span></td></tr>`).join('')
        : '';
    empty.hidden = tasks.length > 0;
}

async function loadRooms() {
    const data = await apiRequest('/receptionist/rooms');
    rooms = data.rooms;
    renderRooms();
    const roomSelect = document.getElementById('reservation-room');
    roomSelect.innerHTML = '<option value="">Select available room</option>' +
        rooms.filter((room) => room.status === 'available')
            .map((room) => `<option value="${room.room_id}">Room ${escapeHtml(room.room_number)} - ${escapeHtml(room.room_type)} (${escapeHtml(room.price_per_night)} / night)</option>`).join('');
}

async function loadGuests() {
    const data = await apiRequest('/receptionist/guests');
    guests = data.guests;
    renderGuests();
    document.getElementById('reservation-guest').innerHTML = '<option value="">Select guest</option>' +
        guests.map((guest) => `<option value="${guest.id}">${escapeHtml(guest.name)} - ${escapeHtml(guest.email)}</option>`).join('');
}

async function loadReservations() {
    const data = await apiRequest('/receptionist/reservations');
    reservations = data.reservations;
    renderReservations();
    renderPaymentReservationOptions();
}

async function loadAttendance() {
    const data = await apiRequest('/receptionist/attendance');
    attendanceStaff = Array.isArray(data.staff) ? data.staff : [];
    attendanceRecords = Array.isArray(data.records) ? data.records : [];
    const selfId = String(data.self_user_id || '');
    document.querySelectorAll('.attendance-staff-select').forEach((select) => {
        const current = select.value;
        select.innerHTML = '<option value="">Select staff member</option>' + attendanceStaff.map((staff) =>
            `<option value="${escapeHtml(staff.id)}">${escapeHtml(staff.name)}${staff.department ? ` — ${escapeHtml(staff.department)}` : ''}</option>`
        ).join('');
        if (attendanceStaff.some((staff) => String(staff.id) === String(current))) {
            select.value = current;
        } else if (selfId && attendanceStaff.some((staff) => String(staff.id) === selfId)) {
            select.value = selfId;
        }
        const form = select.closest('form');
        if (form && select.value) {
            const date = String(form.elements.namedItem('date')?.value || dateValue()).slice(0, 10);
            const record = attendanceRecords.find((item) =>
                String(item.staff_id) === String(select.value) &&
                String(item.attendance_date).slice(0, 10) === date
            );
            if (record) fillAttendanceForm(form, record);
        }
    });
    renderAttendance();
}

function fillAttendanceForm(form, record) {
    for (const [name, value] of Object.entries({
        date: String(record.attendance_date).slice(0, 10),
        shift: record.shift,
        clock_in: formatTime(record.clock_in) === '—' ? '' : formatTime(record.clock_in),
        clock_out: formatTime(record.clock_out) === '—' ? '' : formatTime(record.clock_out),
        break_start: formatTime(record.break_start) === '—' ? '' : formatTime(record.break_start),
        break_end: formatTime(record.break_end) === '—' ? '' : formatTime(record.break_end),
        status: record.status,
        notes: record.notes || ''
    })) {
        if (form.elements.namedItem(name)) form.elements.namedItem(name).value = value;
    }
}

function renderAttendance() {
    const body = document.getElementById('attendance-rows');
    const empty = document.getElementById('attendance-empty');
    body.innerHTML = attendanceRecords.length
        ? attendanceRecords.map((record) => `<tr><td>${escapeHtml(record.staff_name || '—')}</td><td>${escapeHtml(formatReservationDate(record.attendance_date))}</td><td>${escapeHtml(displayStatus(record.shift))}</td><td>${escapeHtml(formatTime(record.clock_in))}</td><td>${escapeHtml(formatTime(record.clock_out))}</td><td>${escapeHtml(record.break_start || record.break_end ? `${formatTime(record.break_start)} – ${formatTime(record.break_end)}` : '—')}</td><td><span class="status-pill ${escapeHtml(record.status)}">${escapeHtml(displayStatus(record.status))}</span></td><td>${escapeHtml(record.notes || '—')}</td></tr>`).join('')
        : '';
    empty.hidden = attendanceRecords.length > 0;
    document.getElementById('attendance-count').textContent = `${attendanceRecords.length} record${attendanceRecords.length === 1 ? '' : 's'}`;
}

async function saveAttendance(form, feedbackId) {
    const values = Object.fromEntries(new FormData(form).entries());
    values.shift = String(values.shift).toLowerCase();
    values.status = String(values.status).toLowerCase().replaceAll(' ', '_');
    const result = await apiRequest('/receptionist/attendance', {
        method: 'PUT',
        body: JSON.stringify(values)
    });
    feedback(feedbackId, result.message);
    await Promise.all([loadAttendance(), loadDashboard()]);
}

async function loadPayments() {
    const data = await apiRequest('/receptionist/payments');
    payments = data.payments;
    totalCollected = Number(data.total_collected) || 0;
    renderPayments();
    renderPaymentReservationOptions();
}

function renderPaymentReservationOptions() {
    const select = document.getElementById('payment-reservation');
    const eligible = reservations.filter((reservation) =>
        !['cancelled', 'checked_out', 'rejected'].includes(String(reservation.status).toLowerCase().replaceAll(' ', '_')) &&
        Number(reservation.balance) > 0
    );
    select.innerHTML = '<option value="">Select a reservation</option>' +
        eligible.map((reservation) => `<option value="${reservation.id}" data-guest="${escapeHtml(reservation.guest_name)}" data-room="${escapeHtml(reservation.room_number)}" data-balance="${Number(reservation.balance)}">${escapeHtml(reservation.guest_name)} · Room ${escapeHtml(reservation.room_number)} · Balance ${escapeHtml(formatMoney(reservation.balance))}</option>`).join('');
}

function renderPayments() {
    const query = document.getElementById('payment-search').value.trim().toLowerCase();
    const filtered = payments.filter((payment) =>
        [payment.guest_name, payment.reference, payment.unit, payment.method]
            .some((value) => String(value || '').toLowerCase().includes(query))
    );
    document.getElementById('payment-rows').innerHTML = filtered.length
        ? filtered.map((payment) => `<tr><td>${escapeHtml(payment.guest_name)}</td><td>${escapeHtml(payment.reference || '—')}</td><td>${escapeHtml(formatReservationDate(payment.payment_date))}</td><td>${escapeHtml(payment.unit || '—')}</td><td>${escapeHtml(payment.method || '—')}</td><td>${escapeHtml(formatMoney(payment.amount))}</td><td><span class="status-pill ${escapeHtml(String(payment.status || '').toLowerCase().replaceAll(' ', '_'))}">${escapeHtml(payment.status || 'Received')}</span></td><td><button type="button" class="secondary-button receipt-button" data-receipt-id="${escapeHtml(payment.id)}">Generate receipt</button></td></tr>`).join('')
        : '';
    document.getElementById('payment-empty').hidden = filtered.length > 0;
    document.getElementById('payment-total').textContent = formatMoney(totalCollected);
}

function generatePaymentReceipt(payment) {
    const receiptWindow = window.open('', '_blank', 'width=820,height=900');
    if (!receiptWindow) {
        feedback('receipt-feedback', 'Allow pop-ups to generate the payment receipt.', true);
        return;
    }

    const hotelName = document.getElementById('hotel-name').textContent.trim() || 'Hotel';
    const logo = document.getElementById('hotel-logo').src;
    const receptionistName = document.getElementById('reception-name').textContent.trim() || 'Receptionist';
    const hotelLocation = hotelBrand?.location || '';
    const hotelWebsite = hotelBrand?.website || receptionistProfile?.website || '';
    const hotelEmail = hotelBrand?.business_email || receptionistProfile?.business_email || '';
    const hotelPhone = hotelBrand?.hotel_phone_number || receptionistProfile?.hotel_phone_number || '';
    receiptWindow.document.write(`<!doctype html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Payment receipt ${escapeHtml(payment.reference || '')}</title>
    <style>
        @page { size: 80mm auto; margin: 4mm; }
        * { box-sizing: border-box; }
        body { margin: 0; padding: 8px; color: #172033; font: 11px/1.35 Arial, sans-serif; }
        .receipt { width: 72mm; max-width: 72mm; margin: auto; }
        header { display: flex; align-items: center; gap: 16px; padding-bottom: 20px; border-bottom: 2px solid #1d4ed8; }
        header img { width: 68px; height: 68px; object-fit: contain; }
        header h1 { margin: 0; font-size: 22px; }
        header p, .muted { margin: 4px 0 0; color: #667085; }
        .hotel-contact { margin: 3px 0 0; color: #667085; font-size: 12px; }
        .title { display: flex; justify-content: space-between; gap: 16px; margin: 24px 0 12px; }
        .title h2 { margin: 0; font-size: 18px; }
        table { width: 100%; border-collapse: collapse; }
        th, td { padding: 12px 10px; border-bottom: 1px solid #e4e7ec; text-align: left; }
        th { width: 38%; color: #667085; font-weight: 500; }
        .amount { margin-top: 20px; border: 1px solid #d1d5db; border-radius: 8px; background: #eff6ff; overflow: hidden; }
        .amount th { width: 62%; color: #475467; text-align: left; }
        .amount td { font-size: 16px; font-weight: 700; text-align: right; }
        .amount tr:last-child th, .amount tr:last-child td { border-bottom: 0; }
        footer { margin-top: 28px; padding-top: 12px; border-top: 1px solid #e4e7ec; color: #667085; font-size: 12px; }
        @media print { body { padding: 0; } }
    </style>
</head>
<body>
    <main class="receipt">
        <header><img src="${escapeHtml(logo)}" alt=""><div><h1>${escapeHtml(hotelName)}</h1><p>Payment receipt</p>${hotelLocation ? `<p class="hotel-contact">${escapeHtml(hotelLocation)}</p>` : ''}${hotelWebsite ? `<p class="hotel-contact">${escapeHtml(hotelWebsite)}</p>` : ''}${hotelEmail ? `<p class="hotel-contact">${escapeHtml(hotelEmail)}</p>` : ''}${hotelPhone ? `<p class="hotel-contact">${escapeHtml(hotelPhone)}</p>` : ''}</div></header>
        <div class="title"><h2>Receipt details</h2><span class="muted">${escapeHtml(formatReservationDate(payment.payment_date))}</span></div>
        <table>
            <tbody>
                <tr><th>Receipt number</th><td>${escapeHtml(payment.reference || '—')}</td></tr>
                <tr><th>Guest</th><td>${escapeHtml(payment.guest_name || 'Guest')}</td></tr>
                <tr><th>Room / unit</th><td>${escapeHtml(payment.unit || '—')}</td></tr>
                <tr><th>Payment method</th><td>${escapeHtml(payment.method || '—')}</td></tr>
                <tr><th>Status</th><td>${escapeHtml(payment.status || 'Received')}</td></tr>
            </tbody>
        </table>
        <table class="amount">
            <tbody>
                <tr><th>Total amount to be paid</th><td>${escapeHtml(formatMoney(payment.total_amount))}</td></tr>
                <tr><th>Amount paid</th><td>${escapeHtml(formatMoney(payment.amount))}</td></tr>
                <tr><th>Balance</th><td>${escapeHtml(formatMoney(payment.balance))}</td></tr>
            </tbody>
        </table>
        <footer>Received by ${escapeHtml(receptionistName)}. Thank you for your payment.</footer>
    </main>
    <script>window.onload = () => window.print();<\/script>
</body>
</html>`);
    receiptWindow.document.close();
    feedback('receipt-feedback', '');
}

function isReceptionNotification(notification) {
    const type = String(notification.event_type || '').toLowerCase();
    return type.startsWith('room.') || type.startsWith('rooms.') ||
        type.startsWith('reservation.') || type === 'guest.checked_in';
}

function renderNotifications(notifications) {
    const list = document.getElementById('notification-list');
    list.replaceChildren();
    if (!notifications.length) {
        const empty = document.createElement('li');
        empty.className = 'notification-empty';
        empty.textContent = 'No room or reservation updates yet.';
        list.append(empty);
        return;
    }
    notifications.forEach((notification) => {
        const item = document.createElement('li');
        item.className = `notification-item${notification.read_at ? '' : ' unread'}`;
        const content = document.createElement('div');
        const title = document.createElement('h3');
        title.textContent = notification.title;
        const message = document.createElement('p');
        message.textContent = notification.message;
        const time = document.createElement('time');
        time.dateTime = notification.created_at;
        time.textContent = new Date(notification.created_at).toLocaleString();
        content.append(title, message, time);
        item.append(content);
        const actions = document.createElement('div');
        actions.className = 'notification-item-actions';
        if (!notification.read_at) {
            const markRead = document.createElement('button');
            markRead.type = 'button';
            markRead.className = 'notification-read-button';
            markRead.textContent = 'Mark read';
            markRead.addEventListener('click', async () => {
                markRead.disabled = true;
                try {
                    await apiRequest(`/notifications/${encodeURIComponent(notification.notification_id)}/read`, {
                        method: 'PATCH'
                    });
                    await loadNotifications();
                } catch (error) {
                    showError(error.message);
                    markRead.disabled = false;
                }
            });
            actions.append(markRead);
        }
        const deleteButton = document.createElement('button');
        deleteButton.type = 'button';
        deleteButton.className = 'notification-delete-button';
        deleteButton.textContent = 'Delete';
        deleteButton.setAttribute('aria-label', `Delete notification: ${notification.title}`);
        deleteButton.addEventListener('click', async () => {
            deleteButton.disabled = true;
            try {
                await apiRequest(`/notifications/${encodeURIComponent(notification.notification_id)}`, {
                    method: 'DELETE'
                });
                await loadNotifications();
            } catch (error) {
                document.getElementById('notification-status').textContent = error.message;
                deleteButton.disabled = false;
            }
        });
        actions.append(deleteButton);
        item.append(actions);
        list.append(item);
    });
}

async function loadNotifications() {
    try {
        const data = await apiRequest('/notifications');
        const notifications = data.notifications.filter(isReceptionNotification);
        const unreadCount = notifications.filter((notification) => !notification.read_at).length;
        const badge = document.getElementById('notification-count');
        badge.textContent = unreadCount > 99 ? '99+' : String(unreadCount);
        badge.hidden = unreadCount === 0;
        document.getElementById('notification-toggle').setAttribute(
            'aria-label',
            `Room and reservation notifications, ${unreadCount} unread`
        );
        document.getElementById('notification-status').textContent = unreadCount
            ? `${unreadCount} unread update${unreadCount === 1 ? '' : 's'}`
            : 'No unread room or reservation updates.';
        renderNotifications(notifications);
    } catch (error) {
        document.getElementById('notification-status').textContent = error.message;
    }
}

function renderGuests() {
    const query = document.getElementById('guest-search').value.trim().toLowerCase();
    const filtered = guests.filter((guest) => [guest.name, guest.email, guest.phone].some((value) => String(value || '').toLowerCase().includes(query)));
    document.getElementById('guest-list').innerHTML = filtered.length
        ? filtered.map((guest) => `<tr><td>${escapeHtml(guest.name)}</td><td>${escapeHtml(guest.email)}</td><td>${escapeHtml(guest.phone || '—')}</td></tr>`).join('')
        : '<tr><td colspan="3">No guest accounts found.</td></tr>';
}

function renderReservations() {
    const query = document.getElementById('reservation-search').value.trim().toLowerCase();
    const filtered = reservations.filter((reservation) => [reservation.guest_name, reservation.room_number, reservation.status].some((value) => String(value || '').toLowerCase().includes(query)));
    document.getElementById('reservation-list').innerHTML = filtered.length
        ? filtered.map((reservation) => `<tr><td><strong>${escapeHtml(reservation.guest_name)}</strong><br><small>${escapeHtml(reservation.guest_email || '')}</small></td><td>${escapeHtml(reservation.room_number)}</td><td>${escapeHtml(String(reservation.check_in).slice(0, 10))}<br>${escapeHtml(String(reservation.check_out).slice(0, 10))}</td><td>${escapeHtml(reservation.payment_status)}<br><small>Balance ${Number(reservation.balance || 0).toFixed(2)}</small></td><td><span class="status-pill ${escapeHtml(reservation.status)}">${escapeHtml(statusText(reservation.status))}</span></td><td><select class="row-action" data-status-for="${reservation.id}" aria-label="Change reservation status"><option value="">Update status</option><option value="confirmed">Confirmed</option><option value="checked_in">Checked in</option><option value="checked_out">Checked out</option><option value="cancelled">Cancelled</option></select></td></tr>`).join('')
        : '<tr><td colspan="6">No reservations found.</td></tr>';
}

function renderRooms() {
    const status = document.getElementById('room-status-filter').value;
    const query = document.getElementById('room-search').value.trim().toLowerCase();
    const filtered = rooms.filter((room) =>
        (status === 'all' || room.status === status) &&
        [room.room_number, room.room_type, room.description].some((value) => String(value || '').toLowerCase().includes(query))
    );
    document.getElementById('room-grid').innerHTML = filtered.length
        ? filtered.map((room) => {
            const periods = Array.isArray(room.reserved_periods) ? room.reserved_periods : [];
            const periodMarkup = periods.length
                ? `<div class="room-reservation-periods"><span>Reserved period${periods.length > 1 ? 's' : ''}</span>${periods.map((period) =>
                    `<p><i class="fa-solid fa-calendar-days" aria-hidden="true"></i> ${escapeHtml(formatReservationDate(period.check_in))} – ${escapeHtml(formatReservationDate(period.check_out))}<small>${escapeHtml(statusText(period.status))}</small></p>`
                ).join('')}</div>`
                : '<div class="room-reservation-periods empty"><span>Reserved period</span><p>No upcoming reservation</p></div>';
            return `<article class="room-card"><div class="room-card-head"><h3>Room ${escapeHtml(room.room_number)}</h3><span class="status-pill ${escapeHtml(room.status)}">${escapeHtml(statusText(room.status))}</span></div><p>${escapeHtml(room.room_type)} · Floor ${escapeHtml(room.floor || '—')} · Capacity ${escapeHtml(room.capacity || 1)}</p><strong>${Number(room.price_per_night || 0).toFixed(2)} / night</strong>${periodMarkup}</article>`;
        }).join('')
        : '<p>No rooms match the selected filters.</p>';
}

function showSection(section) {
    document.querySelectorAll('.reception-sidebar nav button').forEach((button) => button.classList.toggle('active', button.dataset.section === section));
    document.querySelectorAll('.panel-section').forEach((panel) => panel.classList.toggle('active', panel.dataset.panel === section));
}

async function loadHotelBrand() {
    try {
        const { hotel } = await apiRequest('/hotels/my-hotel');
        hotelBrand = hotel || null;
        const hotelName = typeof hotel?.hotel_name === 'string' && hotel.hotel_name.trim()
            ? hotel.hotel_name.trim()
            : 'Your hotel';
        const nameElement = document.getElementById('hotel-name');
        const nameTopElement = document.getElementById('hotel-name-top');
        const logoElement = document.getElementById('hotel-logo');

        if (nameElement) nameElement.textContent = hotelName;
        if (nameTopElement) nameTopElement.textContent = hotelName;
        if (logoElement) {
            logoElement.alt = `${hotelName} logo`;
            logoElement.onerror = () => {
                logoElement.onerror = null;
                logoElement.src = '../IMAGES/logo.png';
            };
            if (typeof hotel?.logo === 'string' && hotel.logo.startsWith('data:image/')) {
                logoElement.src = hotel.logo;
            }
        }
    } catch (error) {
        showError(error.message);
    }
}

async function initialize() {
    const user = JSON.parse(localStorage.getItem('reflite_user') || '{}');
    if (user.role && user.role !== 'receptionist') {
        signOut();
        return;
    }
    document.getElementById('reception-name').textContent = user.name || 'Receptionist';
    document.getElementById('reception-avatar').textContent = (user.name || 'R').charAt(0).toUpperCase();
    const today = dateValue();
    document.querySelector('[name="check_in"]').value = today;
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    document.querySelector('[name="check_out"]').value = dateValue(tomorrow);
    document.querySelectorAll('.attendance-form [name="date"]').forEach((input) => { input.value = today; });
    document.querySelector('#payment-form [name="date"]').value = today;
    await Promise.all([
        loadHotelBrand(),
        loadReceptionistProfile(),
        loadDashboard(),
        loadRooms(),
        loadGuests(),
        loadReservations(),
        loadAttendance(),
        loadPayments(),
        loadNotifications()
    ]);
}

document.querySelectorAll('.reception-sidebar nav button').forEach((button) => button.addEventListener('click', () => showSection(button.dataset.section)));
document.querySelectorAll('[data-section-link]').forEach((button) => button.addEventListener('click', () => showSection(button.dataset.sectionLink)));
document.querySelectorAll('[data-show-reservation]').forEach((button) => button.addEventListener('click', () => showSection('reservations')));
document.getElementById('sign-out').addEventListener('click', signOut);
document.getElementById('theme-toggle').addEventListener('click', () => {
    applyReceptionTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
});
applyReceptionTheme(localStorage.getItem('reception-theme'));

document.getElementById('profile-settings-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form).entries());
    feedback('profile-settings-feedback', 'Saving profile...');
    try {
        const result = await apiRequest('/receptionist/profile', {
            method: 'PUT',
            body: JSON.stringify(values)
        });
        receptionistProfile = { ...receptionistProfile, ...result.profile };
        const storedUser = JSON.parse(localStorage.getItem('reflite_user') || '{}');
        localStorage.setItem('reflite_user', JSON.stringify({ ...storedUser, ...result.profile }));
        document.getElementById('reception-name').textContent = result.profile.name;
        document.getElementById('reception-avatar').textContent = result.profile.name.charAt(0).toUpperCase();
        feedback('profile-settings-feedback', result.message);
    } catch (error) {
        feedback('profile-settings-feedback', error.message, true);
    }
});

document.getElementById('appearance-settings-form').addEventListener('submit', (event) => {
    event.preventDefault();
    applyReceptionTheme(event.currentTarget.elements.namedItem('theme').value);
    feedback('appearance-settings-feedback', 'Appearance saved.');
});

document.getElementById('password-settings-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form).entries());
    if (values.new_password !== values.confirm_password) {
        feedback('password-settings-feedback', 'New password and confirmation do not match.', true);
        return;
    }
    delete values.confirm_password;
    feedback('password-settings-feedback', 'Updating password...');
    try {
        const result = await apiRequest('/receptionist/password', {
            method: 'PUT',
            body: JSON.stringify(values)
        });
        form.reset();
        feedback('password-settings-feedback', result.message);
    } catch (error) {
        feedback('password-settings-feedback', error.message, true);
    }
});

document.getElementById('room-status-filter').addEventListener('change', renderRooms);
document.getElementById('room-search').addEventListener('input', renderRooms);
document.getElementById('guest-search').addEventListener('input', renderGuests);
document.getElementById('reservation-search').addEventListener('input', renderReservations);
document.getElementById('payment-search').addEventListener('input', renderPayments);
document.getElementById('payment-rows').addEventListener('click', (event) => {
    const button = event.target.closest('[data-receipt-id]');
    if (!button) return;
    const payment = payments.find((item) => String(item.id) === button.dataset.receiptId);
    if (!payment) {
        feedback('receipt-feedback', 'That payment is no longer available. Refresh the payment list.', true);
        return;
    }
    generatePaymentReceipt(payment);
});
document.getElementById('refresh-rooms').addEventListener('click', () => loadRooms().catch((error) => showError(error.message)));
document.getElementById('refresh-payments').addEventListener('click', () => Promise.all([loadPayments(), loadReservations()]).catch((error) => showError(error.message)));
document.getElementById('reservation-reset').addEventListener('click', () => document.getElementById('reservation-form').reset());
document.getElementById('payment-reservation').addEventListener('change', (event) => {
    const option = event.currentTarget.selectedOptions[0];
    const amountInput = document.querySelector('#payment-form [name="amount"]');
    if (option?.dataset.balance) {
        amountInput.max = option.dataset.balance;
        amountInput.placeholder = `Up to ${Number(option.dataset.balance).toFixed(2)}`;
    } else {
        amountInput.removeAttribute('max');
        amountInput.placeholder = '';
    }
});

document.querySelectorAll('.attendance-form').forEach((form) => {
    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const feedbackId = form.id === 'attendance-overview-form'
            ? 'attendance-overview-feedback'
            : 'attendance-feedback';
        feedback(feedbackId, 'Saving attendance...');
        try {
            await saveAttendance(form, feedbackId);
        } catch (error) {
            feedback(feedbackId, error.message, true);
        }
    });
});

document.querySelectorAll('.attendance-staff-select').forEach((select) => {
    select.addEventListener('change', () => {
        const form = select.closest('form');
        if (!form) return;
        const date = String(form.elements.namedItem('date')?.value || dateValue()).slice(0, 10);
        const record = attendanceRecords.find((item) =>
            String(item.staff_id) === String(select.value) &&
            String(item.attendance_date).slice(0, 10) === date
        );
        if (record) fillAttendanceForm(form, record);
    });
});

document.getElementById('payment-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const select = document.getElementById('payment-reservation');
    const option = select.selectedOptions[0];
    if (!option?.dataset.guest || !option?.dataset.room) {
        feedback('payment-feedback', 'Select a reservation.', true);
        return;
    }
    const formValues = Object.fromEntries(new FormData(form).entries());
    const amount = Number(formValues.amount);
    if (!Number.isFinite(amount) || amount <= 0 || amount > Number(option.dataset.balance)) {
        feedback('payment-feedback', `Enter an amount above zero and no greater than the remaining balance (${formatMoney(option.dataset.balance)}).`, true);
        return;
    }
    feedback('payment-feedback', 'Recording payment...');
    try {
        const result = await apiRequest('/receptionist/payments', {
            method: 'POST',
            body: JSON.stringify({
                guest: option.dataset.guest,
                room: option.dataset.room,
                date: formValues.date,
                method: formValues.method,
                details: formValues.details,
                reservation_id: Number(formValues.reservation_id),
                amount
            })
        });
        feedback('payment-feedback', `${result.message} Receipt: ${result.receipt}.`);
        form.reset();
        document.querySelector('#payment-form [name="date"]').value = dateValue();
        document.querySelector('#payment-form [name="amount"]').removeAttribute('max');
        await Promise.all([loadPayments(), loadReservations(), loadDashboard()]);
    } catch (error) {
        feedback('payment-feedback', error.message, true);
    }
});

const notificationDialog = document.getElementById('reception-notifications');
document.getElementById('notification-toggle').addEventListener('click', () => {
    notificationDialog.showModal();
    loadNotifications();
});
document.getElementById('close-notifications').addEventListener('click', () => notificationDialog.close());
notificationDialog.addEventListener('click', (event) => {
    if (event.target === notificationDialog) notificationDialog.close();
});
document.getElementById('mark-notifications-read').addEventListener('click', async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
        const data = await apiRequest('/notifications');
        const unread = data.notifications.filter((notification) => !notification.read_at && isReceptionNotification(notification));
        for (const notification of unread) {
            await apiRequest(`/notifications/${encodeURIComponent(notification.notification_id)}/read`, {
                method: 'PATCH'
            });
        }
        await loadNotifications();
    } catch (error) {
        showError(error.message);
    } finally {
        button.disabled = false;
    }
});
window.setInterval(() => {
    loadNotifications();
    loadDashboard();
}, 60_000);

document.getElementById('guest-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const payload = Object.fromEntries(new FormData(form).entries());
    feedback('guest-feedback', 'Creating account...');
    try {
        await apiRequest('/receptionist/guests', {
            method: 'POST',
            body: JSON.stringify(payload)
        });
        feedback('guest-feedback', 'Guest account created successfully.');
        form.reset();
        await loadGuests();
    } catch (error) {
        feedback('guest-feedback', error.message, true);
    }
});

document.getElementById('reservation-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const payload = Object.fromEntries(new FormData(form).entries());
    payload.guest_id = Number(payload.guest_id);
    payload.room_id = Number(payload.room_id);
    payload.amount_paid = Number(payload.amount_paid || 0);
    feedback('reservation-feedback', 'Creating reservation...');
    try {
        const result = await apiRequest('/receptionist/reservations', {
            method: 'POST',
            body: JSON.stringify(payload)
        });
        feedback('reservation-feedback', `${result.message} Total: ${Number(result.total || 0).toFixed(2)}.`);
        form.reset();
        await Promise.all([loadRooms(), loadReservations(), loadPayments(), loadDashboard()]);
    } catch (error) {
        feedback('reservation-feedback', error.message, true);
    }
});

document.getElementById('reservation-list').addEventListener('change', async (event) => {
    const select = event.target.closest('[data-status-for]');
    if (!select || !select.value) return;
    select.disabled = true;
    try {
        await apiRequest(`/receptionist/reservations/${select.dataset.statusFor}/status`, {
            method: 'PATCH',
            body: JSON.stringify({ status: select.value })
        });
        await Promise.all([loadReservations(), loadRooms(), loadDashboard()]);
    } catch (error) {
        showError(error.message);
        select.disabled = false;
    }
});

function updateClock() {
    const clock = document.getElementById('live-clock');
    clock.textContent = new Intl.DateTimeFormat(undefined, {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
    }).format(new Date());
}
updateClock();
setInterval(updateClock, 1000);
initialize().catch((error) => showError(error.message));
