    const API_BASE_URL = ['localhost', '127.0.0.1'].includes(window.location.hostname) &&
        window.location.port !== '5000'
        ? `http://${window.location.hostname}:5000/api`
        : '/api';
    const notificationTrigger = document.querySelector('.notification');
    const notificationModal = document.querySelector('.modal-container');
    const notificationDialog = document.querySelector('.notification-modal');
    const closeNotificationButton = document.querySelector('.close');
    const markAllReadButton = document.querySelector('.mark-all-read');
    const notificationCount = document.querySelector('.notification-count');
    const unreadTotal = document.querySelector('.unread-total');
    const notificationList = document.querySelector('.notification-list');
    const notificationError = document.getElementById('notification-error');
    const themeToggle = document.querySelector('.mode');
    const themeIcon = themeToggle.querySelector('i');
    const profileTrigger = document.querySelector('.user-details');
    const profileMenu = document.querySelector('.drop-down');
    let profileName = 'account';
    let previouslyFocusedElement = null;

    function setProfileMenuOpen(isOpen) {
        profileMenu.classList.toggle('is-open', isOpen);
        profileTrigger.setAttribute('aria-expanded', String(isOpen));
        profileTrigger.setAttribute('aria-label', `${isOpen ? 'Close' : 'Open'} profile menu for ${profileName}`);
    }

    profileTrigger.addEventListener('click', () => {
        setProfileMenuOpen(!profileMenu.classList.contains('is-open'));
    });
    profileTrigger.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            setProfileMenuOpen(!profileMenu.classList.contains('is-open'));
        }
    });
    document.addEventListener('click', (event) => {
        if (!profileTrigger.contains(event.target) && !profileMenu.contains(event.target)) {
            setProfileMenuOpen(false);
        }
    });
    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && profileMenu.classList.contains('is-open')) {
            setProfileMenuOpen(false);
            profileTrigger.focus();
        }
    });

    function setTheme(theme) {
        const isDark = theme === 'dark';
        document.documentElement.dataset.theme = theme;
        document.documentElement.style.colorScheme = theme;
        themeIcon.className = isDark ? 'fa-regular fa-sun' : 'fa-regular fa-moon';
        themeToggle.setAttribute('aria-label', `Switch to ${isDark ? 'light' : 'dark'} mode`);
        themeToggle.title = `Switch to ${isDark ? 'light' : 'dark'} mode`;
    }

    setTheme(localStorage.getItem('super-admin-theme') === 'dark' ? 'dark' : 'light');
    themeToggle.addEventListener('click', () => {
        const nextTheme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
        localStorage.setItem('super-admin-theme', nextTheme);
        setTheme(nextTheme);
    });

    function updateUnreadCount(unreadCount) {
        notificationCount.textContent = unreadCount;
        unreadTotal.textContent = unreadCount;
        notificationCount.hidden = unreadCount === 0;
        notificationCount.setAttribute('aria-label', `${unreadCount} unread notifications`);
        markAllReadButton.disabled = unreadCount === 0;
    }

    function openNotifications() {
        previouslyFocusedElement = document.activeElement;
        notificationModal.hidden = false;
        document.body.style.overflow = 'hidden';
        closeNotificationButton.focus();
        void loadSuperAdminNotifications();
    }

    function closeNotifications() {
        notificationModal.hidden = true;
        document.body.style.overflow = '';
        if (previouslyFocusedElement) previouslyFocusedElement.focus();
    }

    function showNotificationError(message) {
        notificationError.textContent = message;
        notificationError.hidden = !message;
    }

    function renderNotifications(notifications) {
        if (!notifications.length) {
            const empty = document.createElement('p');
            empty.className = 'notification-empty';
            empty.textContent = 'No hotel registration notifications yet.';
            notificationList.replaceChildren(empty);
            return;
        }

        const items = notifications.map((notification) => {
            const item = document.createElement('article');
            item.className = `notification-item${notification.read_at ? '' : ' unread'}`;
            item.dataset.notificationId = notification.notification_id;
            const icon = document.createElement('div');
            icon.className = 'notification-icon user';
            const iconGlyph = document.createElement('i');
            iconGlyph.className = 'fa-solid fa-hotel';
            iconGlyph.setAttribute('aria-hidden', 'true');
            icon.append(iconGlyph);

            const copy = document.createElement('div');
            copy.className = 'notification-copy';
            const title = document.createElement('h2');
            title.textContent = notification.title;
            const message = document.createElement('p');
            message.textContent = notification.message;
            const time = document.createElement('time');
            const date = new Date(notification.created_at);
            if (!Number.isNaN(date.getTime())) {
                time.dateTime = date.toISOString();
                time.textContent = new Intl.DateTimeFormat('en-KE', {
                    dateStyle: 'medium',
                    timeStyle: 'short'
                }).format(date);
            } else {
                time.textContent = 'Date unavailable';
            }
            copy.append(title, message, time);
            item.append(icon, copy);
            const actions = document.createElement('div');
            actions.className = 'notification-item-actions';

            if (!notification.read_at) {
                const readButton = document.createElement('button');
                readButton.className = 'mark-read';
                readButton.type = 'button';
                readButton.setAttribute('aria-label', `Mark ${notification.title} as read`);
                const checkIcon = document.createElement('i');
                checkIcon.className = 'fa fa-check';
                checkIcon.setAttribute('aria-hidden', 'true');
                readButton.append(checkIcon);
                actions.append(readButton);
            }
            const deleteButton = document.createElement('button');
            deleteButton.className = 'delete-notification';
            deleteButton.type = 'button';
            deleteButton.setAttribute('aria-label', `Delete ${notification.title}`);
            const deleteIcon = document.createElement('i');
            deleteIcon.className = 'fa fa-trash';
            deleteIcon.setAttribute('aria-hidden', 'true');
            deleteButton.append(deleteIcon);
            actions.append(deleteButton);
            item.append(actions);
            return item;
        });
        notificationList.replaceChildren(...items);
    }

    async function requestSuperAdminApi(path, options = {}) {
        const response = await fetch(`${API_BASE_URL}/super-admin${path}`, {
            ...options,
            headers: {
                ...(options.body ? { 'Content-Type': 'application/json' } : {}),
                Authorization: `Bearer ${token}`,
                ...options.headers
            }
        });
        const data = await response.json().catch(() => null);
        if (response.status === 401) {
            clearSessionAndRedirect();
            throw new Error(data?.message || 'Your session has expired. Sign in again.');
        }
        if (!response.ok) throw new Error(data?.message || `Request failed (${response.status}).`);
        return data;
    }

    async function loadSuperAdminNotifications() {
        try {
            const data = await requestSuperAdminApi('/notifications');
            if (!Array.isArray(data.notifications)) {
                throw new Error('The server returned an invalid notification list.');
            }
            renderNotifications(data.notifications);
            updateUnreadCount(Number(data.unreadCount) || 0);
            showNotificationError('');
        } catch (error) {
            console.error('Failed to load Super Admin notifications:', error);
            showNotificationError(error.message || 'Unable to load notifications.');
        }
    }

    async function markNotificationRead(notificationId) {
        try {
            await requestSuperAdminApi(`/notifications/${encodeURIComponent(notificationId)}/read`, {
                method: 'PATCH'
            });
            await loadSuperAdminNotifications();
        } catch (error) {
            console.error('Failed to mark Super Admin notification as read:', error);
            showNotificationError(error.message || 'Unable to update notification.');
        }
    }

    async function deleteNotification(notificationId) {
        try {
            await requestSuperAdminApi(`/notifications/${encodeURIComponent(notificationId)}`, {
                method: 'DELETE'
            });
            await loadSuperAdminNotifications();
        } catch (error) {
            console.error('Failed to delete Super Admin notification:', error);
            showNotificationError(error.message || 'Unable to delete notification.');
        }
    }

    notificationTrigger.addEventListener('click', openNotifications);
    notificationTrigger.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            openNotifications();
        }
    });

    closeNotificationButton.addEventListener('click', closeNotifications);
    notificationModal.addEventListener('click', (event) => {
        if (event.target === notificationModal) closeNotifications();
    });
    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && !notificationModal.hidden) closeNotifications();
    });
    markAllReadButton.addEventListener('click', async () => {
        markAllReadButton.disabled = true;
        try {
            await requestSuperAdminApi('/notifications/read-all', { method: 'PATCH' });
            await loadSuperAdminNotifications();
        } catch (error) {
            console.error('Failed to mark Super Admin notifications as read:', error);
            showNotificationError(error.message || 'Unable to update notifications.');
            markAllReadButton.disabled = false;
        }
    });
    notificationList.addEventListener('click', (event) => {
        const deleteButton = event.target.closest('.delete-notification');
        if (deleteButton) {
            const item = deleteButton.closest('.notification-item');
            if (item) void deleteNotification(item.dataset.notificationId);
            return;
        }
        const button = event.target.closest('.mark-read');
        if (!button) return;
        const item = button.closest('.notification-item');
        if (item) void markNotificationRead(item.dataset.notificationId);
    });
    notificationDialog.addEventListener('keydown', (event) => {
        if (event.key !== 'Tab') return;
        const focusable = [...notificationDialog.querySelectorAll('button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])')];
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
        }
    });

    updateUnreadCount(0);

    const token = localStorage.getItem('reflite_token');
const loginPage = '../LOG-IN PAGE/log-in_page.html';
const dashboardErrorMessage = document.querySelector('.dashboard-data-error');

function clearSessionAndRedirect() {
    localStorage.removeItem('reflite_token');
    localStorage.removeItem('reflite_user');
    window.location.replace(loginPage);
}

function renderCurrentUser(user) {
    profileName = user.name || user.email || 'account';
    const formattedRole = String(user.role)
        .replaceAll('_', ' ')
        .replace(/\b\w/g, (letter) => letter.toUpperCase());

    document.querySelectorAll('.user-information .name').forEach((element) => {
        element.textContent = profileName;
    });
    document.querySelector('.welcome .welcome-name').textContent = profileName;
    document.querySelectorAll('.user-information .role').forEach((element) => {
        element.textContent = formattedRole;
    });
    const emailElement = profileMenu.querySelector('.user-information .email');
    emailElement.textContent = user.email || '';
    profileTrigger.setAttribute('aria-label', `Open profile menu for ${profileName}`);
    localStorage.setItem('reflite_user', JSON.stringify(user));
}

async function loadCurrentUser() {
    if (!token) {
        clearSessionAndRedirect();
        return false;
    }

    try {
        const res = await fetch(`${API_BASE_URL}/auth/me`, {
            headers: { Authorization: `Bearer ${token}` }
        });
        const data = await res.json();
        if (res.status === 401 || res.status === 404) {
            clearSessionAndRedirect();
            return false;
        }
        if (!res.ok) {
            throw new Error(data.message || 'Unable to load your profile.');
        }
        if (!data.user || !data.user.role || !data.user.name || !data.user.email) {
            throw new Error('The profile response is missing account details.');
        }
        if (data.user.role !== 'super_admin') {
            clearSessionAndRedirect();
            return false;
        }

        renderCurrentUser(data.user);
        return true;
    } catch (error) {
        console.error('Failed to load current user:', error);
        dashboardErrorMessage.textContent = error.message || 'Unable to load your profile.';
        dashboardErrorMessage.hidden = false;
        return false;
    }
}

async function loadSuperAdminOverview() {
    dashboardErrorMessage.hidden = true;

    try {
        const res = await fetch(`${API_BASE_URL}/super-admin/overview`, {
            headers: { Authorization: `Bearer ${token}` }
        });
        const data = await res.json();
        if (!res.ok) {
            throw new Error(data.message || 'Unable to load dashboard overview.');
        }
        if (
            !data.kpis ||
            !Array.isArray(data.monthlyTrend) ||
            !Array.isArray(data.hotelPerformance)
        ) {
            throw new Error('The dashboard overview response is incomplete.');
        }

        updateKpiCards(data.kpis);
        renderMonthlyTrend(data.monthlyTrend);
        renderHotelPerformance(data.hotelPerformance);
    } catch (error) {
        console.error('Failed to load dashboard overview:', error);
        dashboardErrorMessage.textContent = error.message || 'Unable to load dashboard data.';
        dashboardErrorMessage.hidden = false;
    }
}

const numberFormatter = new Intl.NumberFormat();
const svgNamespace = 'http://www.w3.org/2000/svg';

function toChartNumber(value, fieldName) {
    const number = Number(value);
    if (!Number.isFinite(number) || number < 0) {
        throw new Error(`Invalid ${fieldName} in dashboard overview.`);
    }
    return number;
}

function updateKpiCards(kpis) {
    const values = {
        totalHotels: toChartNumber(kpis.totalHotels, 'hotel count'),
        totalUsers: toChartNumber(kpis.totalUsers, 'user count'),
        totalReservations: toChartNumber(kpis.totalReservations, 'reservation count'),
        totalRevenue: toChartNumber(kpis.totalRevenue, 'revenue')
    };

    Object.entries(values).forEach(([key, value]) => {
        const cardValue = document.querySelector(`[data-kpi="${key}"]`);
        cardValue.textContent = key === 'totalRevenue'
            ? `KSh ${numberFormatter.format(value)}`
            : numberFormatter.format(value);
    });
}

function createSvgElement(tagName, attributes = {}) {
    const element = document.createElementNS(svgNamespace, tagName);
    Object.entries(attributes).forEach(([name, value]) => {
        element.setAttribute(name, String(value));
    });
    return element;
}

function getChartScale(values) {
    const maximum = Math.max(0, ...values);
    const rawStep = maximum / 4 || 1;
    const magnitude = 10 ** Math.floor(Math.log10(rawStep));
    const normalizedStep = rawStep / magnitude;
    const step = (normalizedStep <= 1 ? 1 : normalizedStep <= 2 ? 2 : normalizedStep <= 5 ? 5 : 10) * magnitude;
    return { step, maximum: step * 4 };
}

function renderChartAxes(grid, labels, values, bounds, xPositions, xLabels) {
    const { left, right, top, bottom } = bounds;
    const { step, maximum } = getChartScale(values);
    grid.replaceChildren();
    labels.replaceChildren();

    for (let tick = 0; tick <= 4; tick += 1) {
        const y = bottom - (tick / 4) * (bottom - top);
        grid.append(createSvgElement('line', { x1: left, y1: y, x2: right, y2: y }));
        const label = createSvgElement('text', {
            x: left - 10,
            y: y + 4,
            'text-anchor': 'end'
        });
        label.textContent = numberFormatter.format(step * (4 - tick));
        labels.append(label);
    }

    xPositions.forEach((x, index) => {
        grid.append(createSvgElement('line', { x1: x, y1: top, x2: x, y2: bottom }));
        const label = createSvgElement('text', {
            x,
            y: bottom + 26,
            'text-anchor': 'middle'
        });
        label.textContent = xLabels[index];
        labels.append(label);
    });

    return maximum;
}

function renderMonthlyTrend(monthlyTrend) {
    const svg = document.querySelector('.bookings-chart .chart');
    const grid = svg.querySelector('.chart-grid');
    const labels = svg.querySelector('.chart-axis-labels');
    const area = svg.querySelector('.bookings-area');
    const line = svg.querySelector('.bookings-line');
    const points = svg.querySelector('.bookings-points');
    const chartData = monthlyTrend.map((row) => ({
        month: String(row.month),
        count: toChartNumber(row.reservations_count, 'monthly reservation count')
    }));
    const left = 62;
    const right = 588;
    const top = 18;
    const bottom = 158;
    const xPositions = chartData.map((_, index) =>
        chartData.length === 1 ? (left + right) / 2 : left + (index * (right - left)) / (chartData.length - 1)
    );
    const maximum = renderChartAxes(
        grid,
        labels,
        chartData.map((item) => item.count),
        { left, right, top, bottom },
        xPositions,
        chartData.map((item) => item.month)
    );
    const coordinates = chartData.map((item, index) => ({
        x: xPositions[index],
        y: bottom - (item.count / maximum) * (bottom - top)
    }));

    if (!coordinates.length) {
        area.setAttribute('d', '');
        line.setAttribute('d', '');
        svg.querySelector('#bookings-chart-description').textContent = 'No monthly reservation data is available.';
        points.replaceChildren();
        return;
    }

    const linePath = coordinates.map((point, index) =>
        `${index === 0 ? 'M' : 'L'}${point.x} ${point.y}`
    ).join(' ');
    line.setAttribute('d', linePath);
    area.setAttribute('d', `${linePath} L${coordinates.at(-1).x} ${bottom} L${coordinates[0].x} ${bottom} Z`);
    points.replaceChildren(...coordinates.map((point) =>
        createSvgElement('circle', { cx: point.x, cy: point.y, r: 4 })
    ));
    svg.querySelector('#bookings-chart-description').textContent =
        `Monthly reservations for ${chartData.map((item) => `${item.month}: ${numberFormatter.format(item.count)}`).join(', ')}.`;
}

function renderHotelPerformance(hotelPerformance) {
    const svg = document.querySelector('.performance-chart .chart');
    const grid = svg.querySelector('.chart-grid');
    const labels = svg.querySelector('.chart-axis-labels');
    const bars = svg.querySelector('.performance-bars');
    const values = svg.querySelector('.performance-values');
    const hotelLabels = svg.querySelector('.performance-labels');
    const hotels = hotelPerformance
        .map((hotel) => ({
            name: String(hotel.hotel_name || 'Unnamed hotel'),
            reservations: toChartNumber(hotel.total_reservations, 'hotel reservation count')
        }))
        .sort((a, b) => b.reservations - a.reservations)
        .slice(0, 4);
    const left = 50;
    const right = 490;
    const top = 18;
    const bottom = 158;
    const centers = hotels.map((_, index) =>
        left + ((index + 0.5) * (right - left)) / Math.max(hotels.length, 1)
    );
    const maximum = renderChartAxes(
        grid,
        labels,
        hotels.map((hotel) => hotel.reservations),
        { left, right, top, bottom },
        [],
        []
    );
    bars.replaceChildren();
    values.replaceChildren();
    hotelLabels.replaceChildren();
    svg.querySelector('#performance-chart-description').textContent = hotels.length
        ? `Reservation counts by hotel: ${hotels.map((hotel) => `${hotel.name}, ${numberFormatter.format(hotel.reservations)}`).join('; ')}.`
        : 'No hotel performance data is available.';

    hotels.forEach((hotel, index) => {
        const x = centers[index];
        const barHeight = (hotel.reservations / maximum) * (bottom - top);
        const bar = createSvgElement('rect', {
            class: ['bar-blue', 'bar-purple', 'bar-green', 'bar-orange'][index],
            x: x - 31,
            y: bottom - barHeight,
            width: 62,
            height: barHeight,
            rx: 3
        });
        const value = createSvgElement('text', {
            x,
            y: bottom - barHeight - 7,
            'text-anchor': 'middle'
        });
        value.textContent = numberFormatter.format(hotel.reservations);

        const label = createSvgElement('text', {
            x,
            y: 177,
            'text-anchor': 'middle'
        });
        const words = hotel.name.split(/\s+/);
        let line = '';
        let lineNumber = 0;
        words.forEach((word) => {
            const nextLine = line ? `${line} ${word}` : word;
            if (nextLine.length > 14 && line) {
                const tspan = createSvgElement('tspan', { x, dy: lineNumber ? 14 : 0 });
                tspan.textContent = line;
                label.append(tspan);
                line = word;
                lineNumber += 1;
            } else {
                line = nextLine;
            }
        });
        if (line) {
            const tspan = createSvgElement('tspan', { x, dy: lineNumber ? 14 : 0 });
            tspan.textContent = line;
            label.append(tspan);
        }
        bars.append(bar);
        values.append(value);
        hotelLabels.append(label);
    });
}

const addHotelModal = document.getElementById('add-hotel-modal');
const addUserModal = document.getElementById('add-user-modal');
const addHotelForm = document.getElementById('add-hotel-form');
const addHotelPaymentMethod = addHotelForm.elements.payment_method;
const addHotelMpesaPhone = addHotelForm.elements.mpesa_phone_number;
const addHotelMpesaPhoneField = addHotelMpesaPhone.closest('.hotel-payment-phone-field');
let actionModalTrigger = null;
let hotelsLoadedForUserForm = false;

function updateAddHotelPaymentFields() {
    const usesMpesa = addHotelPaymentMethod.value === 'mpesa';
    addHotelMpesaPhoneField.hidden = !usesMpesa;
    addHotelMpesaPhone.disabled = !usesMpesa;
    addHotelMpesaPhone.required = usesMpesa;
    addHotelForm.querySelector('[type="submit"]').textContent = usesMpesa
        ? 'Pay and submit registration'
        : 'Submit cash registration';
}

addHotelPaymentMethod.addEventListener('change', updateAddHotelPaymentFields);
updateAddHotelPaymentFields();

function openActionModal(modal) {
    actionModalTrigger = document.activeElement;
    modal.hidden = false;
    document.body.style.overflow = 'hidden';
    modal.querySelector('input, select, button').focus();
}

function closeActionModal(modal) {
    modal.hidden = true;
    document.body.style.overflow = '';
    if (actionModalTrigger) actionModalTrigger.focus();
}

function setActionFormMessage(form, message, type) {
    const messageElement = form.querySelector('.action-form-message');
    messageElement.textContent = message;
    messageElement.className = `action-form-message ${type}`;
    messageElement.hidden = false;
}

function setActionFormBusy(form, isBusy) {
    form.querySelectorAll('button').forEach((button) => {
        button.disabled = isBusy;
    });
}

function readHotelLogo(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.addEventListener('load', () => {
            if (typeof reader.result !== 'string') {
                reject(new Error('Unable to read the selected hotel logo.'));
                return;
            }
            resolve(reader.result);
        });
        reader.addEventListener('error', () => reject(new Error('Unable to read the selected hotel logo.')));
        reader.readAsDataURL(file);
    });
}

async function postSuperAdminForm(resource, payload) {
    const response = await fetch(`${API_BASE_URL}/super-admin/${resource}`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(payload)
    });
    const data = await response.json();
    if (!response.ok) {
        throw new Error(data.message || `Unable to create ${resource === 'hotels' ? 'hotel' : 'user'}.`);
    }
    return data;
}

async function loadHotelsForUserForm() {
    if (hotelsLoadedForUserForm) return;

    const response = await fetch(`${API_BASE_URL}/super-admin/hotels`, {
        headers: { Authorization: `Bearer ${token}` }
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Unable to load hotels.');

    const hotelSelect = document.getElementById('new-user-hotel');
    hotelSelect.querySelectorAll('option:not(:first-child)').forEach((option) => option.remove());
    data.hotels.forEach((hotel) => {
        const option = document.createElement('option');
        option.value = hotel.hotel_id;
        option.textContent = hotel.hotel_name;
        hotelSelect.append(option);
    });
    hotelsLoadedForUserForm = true;
}

document.getElementById('open-add-hotel').addEventListener('click', () => {
    openActionModal(addHotelModal);
});
document.getElementById('open-add-user').addEventListener('click', async () => {
    openActionModal(addUserModal);
    try {
        await loadHotelsForUserForm();
    } catch (error) {
        console.error('Failed to load hotels for user form:', error);
        setActionFormMessage(
            document.getElementById('add-user-form'),
            error.message || 'Unable to load hotels.',
            'error'
        );
    }
});

document.querySelectorAll('.action-modal-container').forEach((modal) => {
    modal.querySelectorAll('.action-modal-close, .action-cancel').forEach((button) => {
        button.addEventListener('click', () => closeActionModal(modal));
    });
    modal.addEventListener('click', (event) => {
        if (event.target === modal) closeActionModal(modal);
    });
    modal.querySelector('[role="dialog"]').addEventListener('keydown', (event) => {
        if (event.key !== 'Tab') return;
        const focusable = [...modal.querySelectorAll(
            'button:not([disabled]), input:not([disabled]), select:not([disabled])'
        )].filter((element) => !element.closest('[hidden]'));
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable.at(-1);
        if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
        }
    });
});

document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    const openModal = [addHotelModal, addUserModal].find((modal) => !modal.hidden);
    if (openModal) closeActionModal(openModal);
});

document.getElementById('add-hotel-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    if (!form.reportValidity()) return;

    const logoFile = document.getElementById('new-hotel-logo').files[0];
    if (!logoFile || !['image/png', 'image/jpeg', 'image/webp'].includes(logoFile.type)) {
        setActionFormMessage(form, 'Choose a PNG, JPEG or WebP hotel logo.', 'error');
        return;
    }
    if (logoFile.size > 1.5 * 1024 * 1024) {
        setActionFormMessage(form, 'The hotel logo must be 1.5 MB or smaller.', 'error');
        return;
    }

    setActionFormBusy(form, true);
    form.querySelector('.action-form-message').hidden = true;
    try {
        const formData = new FormData(form);
        const paymentMethod = addHotelPaymentMethod.value;
        const payload = {
            hotel_name: String(formData.get('hotel_name')).trim(),
            location: String(formData.get('location')).trim(),
            website: String(formData.get('website')).trim(),
            business_email: String(formData.get('business_email')).trim(),
            hotel_phone_number: String(formData.get('hotel_phone_number')).trim(),
            payment_method: paymentMethod,
            plan_code: String(formData.get('plan_code')),
            logo: await readHotelLogo(logoFile)
        };
        if (paymentMethod === 'mpesa') {
            payload.mpesa_phone_number = String(formData.get('mpesa_phone_number')).trim();
        }
        const data = await postSuperAdminForm('hotels', payload);
        form.reset();
        updateAddHotelPaymentFields();
        hotelsLoadedForUserForm = false;
        setActionFormMessage(
            form,
            data.message || (paymentMethod === 'cash'
                ? 'Cash registration submitted and awaiting Super Admin verification.'
                : 'M-Pesa payment requested. Await confirmation and Super Admin approval.'),
            'success'
        );
        await loadSuperAdminOverview();
    } catch (error) {
        console.error('Failed to create hotel:', error);
        setActionFormMessage(form, error.message || 'Unable to create hotel.', 'error');
    } finally {
        setActionFormBusy(form, false);
    }
});

document.getElementById('add-user-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    if (!form.reportValidity()) return;

    setActionFormBusy(form, true);
    form.querySelector('.action-form-message').hidden = true;
    try {
        const formData = new FormData(form);
        const payload = {
            name: String(formData.get('name')).trim(),
            email: String(formData.get('email')).trim(),
            password: formData.get('password'),
            phone: String(formData.get('phone') || '').trim(),
            role: formData.get('role'),
            hotel_id: formData.get('hotel_id')
        };
        const data = await postSuperAdminForm('users', payload);
        form.reset();
        setActionFormMessage(form, data.message || 'User created successfully.', 'success');
        await loadSuperAdminOverview();
    } catch (error) {
        console.error('Failed to create user:', error);
        setActionFormMessage(form, error.message || 'Unable to create user.', 'error');
    } finally {
        setActionFormBusy(form, false);
    }
});

document.querySelector('.quick-action.action-settings').addEventListener('click', () => {
    window.location.href = 'settings.html';
});

async function initializeDashboard() {
    if (await loadCurrentUser()) {
        await Promise.all([loadSuperAdminOverview(), loadSuperAdminNotifications()]);
    }
}

initializeDashboard();

/*const API_URL = '/api';
//const tokenEl = localStorage.getItem('reflite_token');
let user = null;

try{
    user = JSON.parse(localStorage.getItem('reflite_user') || 'null');
} catch (e) {
    user = null
};
if(!token){
    window.location = '../log-in_page.html';
}
function parseJwt(jwtToken){
    try{
        const base64Url = jwtToken.split('.')[1];
        const base64 = base64Url.replace(/-/g, '+').replace(/-/g, '/');
        return JSON.parse(atob(base64));
    }catch (e){
        return null;
    }
}
const payload = parseJwt(token);
const role =user?.role || payload?.role;

if(role !== 'super_admin'){
    window.location = '../log-in_page.html';
}
const displayName = user?.name || 'Super Admin';
//const displayEmail = user?.email || 'Super Admin';
const displayRole = role === 'super_admin' ? 'Super Admin' : (role || 'user');

const profileNameEl = document.querySelector('#user .name');
const profileRoleEl = document.querySelector('#user .role');
//const profileEmailEl = document.querySelector('.user-information .email');
const welcomeNameEl = document.querySelector('.banner h1 .welcome-name')

if(profileNameEl) profileNameEl.textContent = displayName;
if(profileRoleEl) profileRoleEl.textContent = displayRole;
//if(profileEmailEl) profileEmailEl.textContent = displayEmail;
if(welcomeNameEl) welcomeNameEl.textContent = displayName;*/
