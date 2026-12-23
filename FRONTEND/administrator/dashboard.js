const isLocalStaticServer = ['localhost', '127.0.0.1'].includes(window.location.hostname) &&
    window.location.port !== '5000';
const API_BASE_URL = isLocalStaticServer
    ? `http://${window.location.hostname}:5000/api`
    : '/api';
const LOGIN_PAGE = '../LOG-IN%20PAGE/log-in_page.html';
const dashboardError = document.getElementById('dashboard-data-error');
let dashboardDateFormat = localStorage.getItem('hotel-date-format') || 'DD/MM/YYYY';
let notificationRequestPending = false;
let notificationUnreadCount = 0;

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

    let response;
    let responseText;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 15000);
    try {
        response = await fetch(`${API_BASE_URL}${path}`, {
            ...options,
            headers: {
                Authorization: `Bearer ${token}`,
                ...(options.body ? { 'Content-Type': 'application/json' } : {}),
                ...options.headers
            },
            signal: controller.signal
        });
        responseText = await response.text();
    } catch (error) {
        if (error.name === 'AbortError') {
            throw new Error('The REFLITE API request timed out. Confirm the Express server is running and try again.');
        }
        throw new Error('Unable to reach the REFLITE API. Confirm the Express server is running and open this page through that server.');
    } finally {
        window.clearTimeout(timeout);
    }
    let data;
    try {
        data = JSON.parse(responseText);
    } catch {
        const contentType = response.headers.get('content-type') || 'unknown content type';
        const isHtmlResponse = contentType.includes('text/html') || responseText.trimStart().startsWith('<');
        if (isHtmlResponse) {
            throw new Error(`The API request returned an HTML page (HTTP ${response.status}). Start the Express server and open the dashboard through it, or use Live Server with the API running on port 5000.`);
        }
        throw new Error(`The API returned an unreadable response (HTTP ${response.status}, ${contentType}).`);
    }

    if (response.status === 401 || (path === '/auth/me' && response.status === 404)) {
        signOut();
        throw new Error(data.message || 'Your session has expired. Sign in again.');
    }
    if (response.status === 402 && data.code === 'HOTEL_SUBSCRIPTION_REQUIRED') {
        window.location.replace('payment-plan.html');
        throw new Error(data.message || 'Your hotel subscription requires payment.');
    }
    if (!response.ok) {
        throw new Error(data.message || `Unable to load dashboard data (${response.status}).`);
    }
    return data;
}

async function loadAdministratorNotifications() {
    if (notificationRequestPending) return;
    const list = document.getElementById('admin-notification-list');
    const summary = document.getElementById('admin-notifications-summary');
    const count = document.getElementById('admin-notification-count');
    const badge = document.getElementById('notification-toggle-count');
    const toggle = document.getElementById('notification-toggle');
    if (!list || !summary || !count || !badge || !toggle) return;

    notificationRequestPending = true;
    try {
        const data = await apiRequest('/notifications');
        if (!Array.isArray(data.notifications)) throw new Error('The server returned invalid notifications.');
        notificationUnreadCount = Number.isSafeInteger(data.unreadCount) ? Math.max(0, data.unreadCount) : 0;
        badge.textContent = notificationUnreadCount > 99 ? '99+' : String(notificationUnreadCount);
        badge.hidden = notificationUnreadCount === 0;
        toggle.setAttribute('aria-label', `Notifications, ${notificationUnreadCount} unread`);
        count.textContent = `${notificationUnreadCount} unread`;
        summary.textContent = notificationUnreadCount
            ? `${notificationUnreadCount} unread notification${notificationUnreadCount === 1 ? '' : 's'}.`
            : 'No unread notifications.';

        list.replaceChildren();
        if (!data.notifications.length) {
            const empty = document.createElement('li');
            empty.className = 'admin-notification-empty';
            empty.textContent = 'No notifications yet.';
            list.append(empty);
        }
        data.notifications.forEach((notification) => {
            const item = document.createElement('li');
            item.className = `admin-notification${notification.read_at ? '' : ' unread'}`;
            const content = document.createElement('div');
            const title = document.createElement('h3');
            title.textContent = notification.title;
            const message = document.createElement('p');
            message.textContent = notification.message;
            const time = document.createElement('time');
            time.dateTime = notification.created_at;
            const date = new Date(notification.created_at);
            time.textContent = Number.isNaN(date.getTime()) ? '' : date.toLocaleString();
            content.append(title, message, time);
            item.append(content);
            const actions = document.createElement('div');
            actions.className = 'admin-notification-actions';
            if (!notification.read_at) {
                const readButton = document.createElement('button');
                readButton.type = 'button';
                readButton.dataset.notificationId = notification.notification_id;
                readButton.textContent = 'Mark as read';
                actions.append(readButton);
            }
            const deleteButton = document.createElement('button');
            deleteButton.type = 'button';
            deleteButton.dataset.deleteNotificationId = notification.notification_id;
            deleteButton.textContent = 'Delete';
            deleteButton.setAttribute('aria-label', `Delete notification: ${notification.title}`);
            actions.append(deleteButton);
            item.append(actions);
            list.append(item);
        });
    } catch (error) {
        console.error('Unable to load administrator notifications:', error);
        summary.textContent = error.message || 'Unable to load notifications.';
    } finally {
        notificationRequestPending = false;
    }
}

function initializeAdministratorNotifications() {
    const dialog = document.getElementById('admin-notifications');
    const toggle = document.getElementById('notification-toggle');
    const closeButton = document.getElementById('admin-notifications-close');
    const markAllButton = document.getElementById('admin-notifications-mark-all');
    if (!dialog || !toggle || !closeButton || !markAllButton) return;

    toggle.addEventListener('click', () => {
        if (dialog.open) {
            dialog.close();
            return;
        }
        dialog.showModal();
        void loadAdministratorNotifications();
    });
    closeButton.addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', (event) => {
        if (event.target === dialog) dialog.close();
    });
    dialog.addEventListener('click', async (event) => {
        const deleteButton = event.target.closest('button[data-delete-notification-id]');
        if (deleteButton) {
            deleteButton.disabled = true;
            try {
                await apiRequest(`/notifications/${encodeURIComponent(deleteButton.dataset.deleteNotificationId)}`, {
                    method: 'DELETE'
                });
                await loadAdministratorNotifications();
            } catch (error) {
                deleteButton.disabled = false;
                console.error('Unable to delete administrator notification:', error);
                document.getElementById('admin-notifications-summary').textContent =
                    error.message || 'Unable to delete the notification.';
            }
            return;
        }
        const button = event.target.closest('button[data-notification-id]');
        if (!button) return;
        button.disabled = true;
        try {
            await apiRequest(`/notifications/${encodeURIComponent(button.dataset.notificationId)}/read`, {
                method: 'PATCH'
            });
            await loadAdministratorNotifications();
        } catch (error) {
            button.disabled = false;
            console.error('Unable to mark administrator notification as read:', error);
            document.getElementById('admin-notifications-summary').textContent =
                error.message || 'Unable to update the notification.';
        }
    });
    markAllButton.addEventListener('click', async () => {
        if (notificationUnreadCount === 0) return;
        markAllButton.disabled = true;
        try {
            await apiRequest('/notifications/read-all', { method: 'PATCH' });
            await loadAdministratorNotifications();
        } catch (error) {
            console.error('Unable to mark administrator notifications as read:', error);
            document.getElementById('admin-notifications-summary').textContent =
                error.message || 'Unable to update notifications.';
        } finally {
            markAllButton.disabled = false;
        }
    });
    void loadAdministratorNotifications();
    window.setInterval(loadAdministratorNotifications, 30_000);
}

function setTheme(theme, persist = true) {
    const mode = ['light', 'dark', 'auto'].includes(theme) ? theme : 'light';
    const isDark = mode === 'dark' ||
        (mode === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    const normalizedTheme = isDark ? 'dark' : 'light';
    document.documentElement.dataset.theme = normalizedTheme;
    document.documentElement.dataset.themeMode = mode;
    document.documentElement.style.colorScheme = normalizedTheme;
    const themeButton = document.querySelector('.mode');
    themeButton.querySelector('i').className = isDark ? 'fa-regular fa-sun' : 'fa-regular fa-moon';
    themeButton.setAttribute('aria-label', `Switch to ${isDark ? 'light' : 'dark'} mode`);
    themeButton.title = `Switch to ${isDark ? 'light' : 'dark'} mode`;
    if (persist) {
        localStorage.setItem('super-admin-theme', normalizedTheme);
        localStorage.setItem('hotel-theme-mode', mode);
    }
}

function initializeProfileMenu() {
    const trigger = document.querySelector('.user-details');
    const menu = document.getElementById('profile-menu');
    const setOpen = (open) => {
        menu.classList.toggle('is-open', open);
        trigger.setAttribute('aria-expanded', String(open));
    };

    trigger.addEventListener('click', () => setOpen(!menu.classList.contains('is-open')));
    trigger.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            setOpen(!menu.classList.contains('is-open'));
        }
    });
    document.addEventListener('click', (event) => {
        if (!trigger.contains(event.target) && !menu.contains(event.target)) setOpen(false);
    });
    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') {
            setOpen(false);
            trigger.focus();
        }
    });
    document.getElementById('profile-signout').addEventListener('click', signOut);
    document.getElementById('sidebar-signout').addEventListener('click', signOut);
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
}

function updateProfile(user) {
    const name = user.name || user.email || 'Administrator';
    document.querySelectorAll('.user-information .name').forEach((element) => {
        element.textContent = name;
    });
    document.querySelector('.user-information .email').textContent = user.email || '';
    document.querySelector('.welcome-name').textContent = name;
    const roleLabel = user.role === 'hotel_admin' ? 'Hotel Administrator' : 'Administrator';
    document.querySelectorAll('.user-information .role').forEach((element) => {
        element.textContent = roleLabel;
    });
    localStorage.setItem('reflite_user', JSON.stringify(user));
}

function updateHotelBrand(hotel) {
    const logo = document.getElementById('hotel-logo');
    const fallbackLogo = '../IMAGES/logo.png';
    const hotelName = typeof hotel.hotel_name === 'string' && hotel.hotel_name.trim()
        ? hotel.hotel_name.trim()
        : 'Your hotel';

    document.getElementById('hotel-name').textContent = hotelName;
    logo.alt = `${hotelName} logo`;
    logo.onerror = () => {
        logo.onerror = null;
        logo.src = fallbackLogo;
    };
    if (typeof hotel.logo === 'string' && hotel.logo.startsWith('data:image/')) {
        logo.src = hotel.logo;
    } else {
        logo.src = fallbackLogo;
    }
}

function normalizeStatus(value) {
    return String(value || 'unknown').trim().toLowerCase().replaceAll(/[\s_]+/g, '-');
}

function getReservationStatus(reservation) {
    return normalizeStatus(reservation.reservation_status || reservation.status);
}

function updateKpi(name, value) {
    const element = document.querySelector(`[data-kpi="${name}"]`);
    if (element) element.textContent = new Intl.NumberFormat().format(value);
}

function createSvgElement(name, attributes = {}) {
    const element = document.createElementNS('http://www.w3.org/2000/svg', name);
    Object.entries(attributes).forEach(([attribute, value]) => element.setAttribute(attribute, String(value)));
    return element;
}

function renderRoomStatus(rooms) {
    const chart = document.getElementById('room-status-chart');
    chart.replaceChildren();
    if (!rooms.length) {
        const message = createSvgElement('text', { x: 250, y: 112, 'text-anchor': 'middle', class: 'chart-axis-labels' });
        message.textContent = 'No room data available';
        chart.append(message);
        return;
    }

    const categories = [
        { label: 'Available', color: 'bar-green', count: 0 },
        { label: 'Occupied', color: 'bar-purple', count: 0 },
        { label: 'Other', color: 'bar-orange', count: 0 }
    ];
    rooms.forEach((room) => {
        const status = normalizeStatus(room.status);
        const category = status === 'available'
            ? categories[0]
            : status === 'occupied'
                ? categories[1]
                : categories[2];
        category.count += 1;
    });

    const maxCount = Math.max(1, ...categories.map(({ count }) => count));
    const grid = createSvgElement('g', { class: 'chart-grid' });
    const labels = createSvgElement('g', { class: 'chart-axis-labels' });
    const bars = createSvgElement('g', { class: 'performance-bars' });
    const values = createSvgElement('g', { class: 'performance-values' });
    const categoryLabels = createSvgElement('g', { class: 'performance-labels' });

    for (let tick = 0; tick <= 4; tick += 1) {
        const y = 18 + tick * 35;
        grid.append(createSvgElement('line', { x1: 50, y1: y, x2: 490, y2: y }));
        const label = createSvgElement('text', { x: 40, y: y + 4, 'text-anchor': 'end' });
        label.textContent = String(Math.round(maxCount * (4 - tick) / 4));
        labels.append(label);
    }

    categories.forEach((category, index) => {
        const x = 95 + index * 135;
        const height = category.count ? Math.max(2, (category.count / maxCount) * 126) : 0;
        const y = 158 - height;
        bars.append(createSvgElement('rect', {
            class: category.color,
            x,
            y,
            width: 62,
            height,
            rx: 3
        }));
        const value = createSvgElement('text', { x: x + 31, y: Math.max(14, y - 7), 'text-anchor': 'middle' });
        value.textContent = String(category.count);
        values.append(value);
        const label = createSvgElement('text', { x: x + 31, y: 178, 'text-anchor': 'middle' });
        label.textContent = category.label;
        categoryLabels.append(label);
    });

    chart.append(grid, labels, bars, values, categoryLabels);
}

function renderReservationTrend(reservations) {
    const chart = document.getElementById('bookings-chart');
    chart.replaceChildren();
    const currentMonth = new Date();
    const months = Array.from({ length: 6 }, (_, index) => {
        const date = new Date(currentMonth.getFullYear(), currentMonth.getMonth() - 5 + index, 1);
        return {
            year: date.getFullYear(),
            month: date.getMonth(),
            label: new Intl.DateTimeFormat(undefined, { month: 'short' }).format(date),
            count: 0
        };
    });

    reservations.forEach((reservation) => {
        const rawDate = reservation.created_at || reservation.check_in_date;
        if (!rawDate) return;
        const date = new Date(rawDate);
        if (Number.isNaN(date.getTime())) return;
        const bucket = months.find(({ year, month }) => year === date.getFullYear() && month === date.getMonth());
        if (bucket) bucket.count += 1;
    });

    const maxCount = Math.max(1, ...months.map(({ count }) => count));
    const grid = createSvgElement('g', { class: 'chart-grid' });
    const labels = createSvgElement('g', { class: 'chart-axis-labels' });
    const coordinates = months.map((month, index) => ({
        ...month,
        x: 62 + index * (526 / (months.length - 1)),
        y: 158 - (month.count / maxCount) * 126
    }));

    for (let tick = 0; tick <= 4; tick += 1) {
        const y = 18 + tick * 35;
        grid.append(createSvgElement('line', { x1: 62, y1: y, x2: 588, y2: y }));
        const label = createSvgElement('text', { x: 50, y: y + 4, 'text-anchor': 'end' });
        label.textContent = String(Math.round(maxCount * (4 - tick) / 4));
        labels.append(label);
    }
    coordinates.forEach((month) => {
        grid.append(createSvgElement('line', { x1: month.x, y1: 18, x2: month.x, y2: 158 }));
        const label = createSvgElement('text', { x: month.x, y: 184, 'text-anchor': 'middle' });
        label.textContent = month.label;
        labels.append(label);
    });

    if (months.some(({ count }) => count > 0)) {
        const definitions = createSvgElement('defs');
        const gradient = createSvgElement('linearGradient', { id: 'bookings-area-fill', x1: 0, x2: 0, y1: 0, y2: 1 });
        gradient.append(
            createSvgElement('stop', { offset: '0%', 'stop-color': '#1685ee', 'stop-opacity': '.24' }),
            createSvgElement('stop', { offset: '100%', 'stop-color': '#1685ee', 'stop-opacity': '.02' })
        );
        definitions.append(gradient);
        const pathPoints = coordinates.map(({ x, y }, index) => `${index ? 'L' : 'M'}${x} ${y}`).join(' ');
        const area = createSvgElement('path', {
            class: 'bookings-area',
            d: `${pathPoints} L588 158 L62 158 Z`
        });
        const line = createSvgElement('path', { class: 'bookings-line', d: pathPoints });
        const points = createSvgElement('g', { class: 'bookings-points' });
        coordinates.forEach(({ x, y, count }) => {
            const point = createSvgElement('circle', { cx: x, cy: y, r: 4 });
            const title = createSvgElement('title');
            title.textContent = `${count} reservations`;
            point.append(title);
            points.append(point);
        });
        chart.append(definitions, area, line, points);
    } else {
        const message = createSvgElement('text', { x: 325, y: 90, 'text-anchor': 'middle', class: 'chart-axis-labels' });
        message.textContent = 'No reservations recorded in this period';
        chart.append(message);
    }
    chart.append(grid, labels);
}

function formatDate(value) {
    if (!value) return '—';
    const match = String(value).match(/^(\d{4})-(\d{2})-(\d{2})/);
    const date = match
        ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
        : new Date(value);
    if (Number.isNaN(date.getTime())) return '—';
    const parts = {
        year: String(date.getFullYear()),
        month: String(date.getMonth() + 1).padStart(2, '0'),
        day: String(date.getDate()).padStart(2, '0')
    };
    if (dashboardDateFormat === 'MM/DD/YYYY') return `${parts.month}/${parts.day}/${parts.year}`;
    if (dashboardDateFormat === 'YYYY/MM/DD') return `${parts.year}/${parts.month}/${parts.day}`;
    return `${parts.day}/${parts.month}/${parts.year}`;
}

function renderReservations(reservations) {
    const sorted = [...reservations].sort((first, second) => {
        const firstDate = new Date(first.created_at || first.check_in_date || 0).getTime();
        const secondDate = new Date(second.created_at || second.check_in_date || 0).getTime();
        return secondDate - firstDate;
    });
    const list = document.getElementById('recent-reservations');
    list.replaceChildren();

    if (!sorted.length) {
        const empty = document.createElement('li');
        empty.className = 'activity-description';
        empty.textContent = 'No reservations have been recorded yet.';
        list.append(empty);
        return;
    }

    sorted.slice(0, 6).forEach((reservation) => {
        const item = document.createElement('li');
        const icon = document.createElement('span');
        icon.className = 'activity-icon activity-booking';
        const iconGlyph = document.createElement('i');
        iconGlyph.className = 'fa-solid fa-calendar-check';
        iconGlyph.setAttribute('aria-hidden', 'true');
        icon.append(iconGlyph);
        const description = document.createElement('span');
        description.className = 'activity-description';
        const guest = reservation.guest_name || reservation.guest_email || 'Guest';
        const room = reservation.room_number ? ` · Room ${reservation.room_number}` : '';
        const status = getReservationStatus(reservation).replaceAll('-', ' ');
        description.textContent = `${guest}${room} · ${status}`;
        const time = document.createElement('time');
        time.dateTime = reservation.created_at || reservation.check_in_date || '';
        time.textContent = formatDate(reservation.created_at || reservation.check_in_date);
        item.append(icon, description, time);
        list.append(item);
    });
}

function renderHotelStatus(hotel, rooms, reservations) {
    const items = [
        ['Hotel profile', hotel.hotel_name || 'Assigned'],
        ['Room records', `${rooms.length} loaded`],
        ['Reservations', `${reservations.length} loaded`]
    ];
    const list = document.getElementById('hotel-status-list');
    list.replaceChildren();
    items.forEach(([label, value]) => {
        const item = document.createElement('li');
        const itemLabel = document.createElement('span');
        itemLabel.textContent = label;
        const itemValue = document.createElement('strong');
        itemValue.textContent = value;
        const indicator = document.createElement('i');
        indicator.setAttribute('aria-hidden', 'true');
        itemValue.append(indicator);
        item.append(itemLabel, itemValue);
        list.append(item);
    });
    document.getElementById('hotel-connection-status').textContent = 'Connected to hotel data';
}

async function initializeDashboard() {
    if (!localStorage.getItem('reflite_token')) {
        signOut();
        return;
    }

    initializeProfileMenu();
    dashboardError.hidden = true;

    try {
        const profileData = await apiRequest('/auth/me');
        if (!profileData.user || !['admin', 'hotel_admin'].includes(profileData.user.role)) {
            signOut();
            return;
        }
        updateProfile(profileData.user);
        initializeAdministratorNotifications();
        try {
            const { settings } = await apiRequest('/administrator/settings');
            dashboardDateFormat = settings.dateFormat;
            localStorage.setItem('hotel-date-format', settings.dateFormat);
            localStorage.setItem('hotel-currency', settings.hotelCurrency);
            localStorage.setItem('hotel-theme-mode', settings.themeMode);
            setTheme(settings.themeMode, false);
        } catch (error) {
            console.error('Unable to load administrator preferences:', error);
        }

        const [hotelData, roomData, reservationData] = await Promise.all([
            apiRequest('/hotels/my-hotel'),
            apiRequest('/rooms'),
            apiRequest('/reservations')
        ]);
        if (!hotelData.hotel || !Array.isArray(roomData.rooms) || !Array.isArray(reservationData.reservations)) {
            throw new Error('The server returned incomplete dashboard data.');
        }

        updateHotelBrand(hotelData.hotel);
        const rooms = roomData.rooms;
        const reservations = reservationData.reservations;
        const activeReservations = reservations.filter((reservation) => (
            !['cancelled', 'canceled', 'checked-out', 'completed', 'rejected']
                .includes(getReservationStatus(reservation))
        ));
        updateKpi('totalRooms', rooms.length);
        updateKpi('availableRooms', rooms.filter((room) => normalizeStatus(room.status) === 'available').length);
        updateKpi('occupiedRooms', rooms.filter((room) => normalizeStatus(room.status) === 'occupied').length);
        updateKpi('activeReservations', activeReservations.length);
        updateKpi('totalReservations', reservations.length);
        renderRoomStatus(rooms);
        renderReservationTrend(reservations);
        renderReservations(reservations);
        renderHotelStatus(hotelData.hotel, rooms, reservations);
    } catch (error) {
        console.error('Unable to load hotel dashboard:', error);
        dashboardError.textContent = error.message || 'Unable to load hotel dashboard data.';
        dashboardError.hidden = false;
        document.getElementById('hotel-connection-status').textContent = 'Unable to load hotel data';
        document.querySelectorAll('#hotel-status-list strong').forEach((value) => {
            value.textContent = 'Unavailable';
        });
        renderReservations([]);
    }
}

initializeDashboard();
