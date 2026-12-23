const isLocalStaticServer = ['localhost', '127.0.0.1'].includes(window.location.hostname) &&
    window.location.port !== '5000';
const API_BASE_URL = isLocalStaticServer
    ? `http://${window.location.hostname}:5000/api`
    : '/api';
const LOGIN_PAGE = '../LOG-IN%20PAGE/log-in_page.html';
const token = localStorage.getItem('reflite_token');
let guestProfile = null;
let reservations = [];
let availableRooms = [];
let payments = [];
let roomView = 'cards';
let displayedRooms = null;


function signOut() {
    localStorage.removeItem('reflite_token');
    localStorage.removeItem('reflite_user');
    window.location.replace(LOGIN_PAGE);
}

function showMessage(message, type = 'error') {
    const main = document.querySelector('main');
    if (!main) return;
    let notice = document.getElementById('guest-page-notice');
    if (!notice) {
        notice = document.createElement('p');
        notice.id = 'guest-page-notice';
        notice.setAttribute('role', type === 'error' ? 'alert' : 'status');
        main.prepend(notice);
    }
    notice.className = `guest-page-notice ${type}`;
    notice.setAttribute('role', type === 'error' ? 'alert' : 'status');
    notice.textContent = message;
    notice.hidden = false;
}

async function apiRequest(path, options = {}) {
    if (!token) {
        signOut();
        throw new Error('Your session has expired. Please sign in again.');
    }
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 15000);
    let response;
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
    } catch (error) {
        if (error.name === 'AbortError') throw new Error('The server request timed out. Please try again.');
        throw new Error('Unable to reach REFLITE. Check your connection and try again.');
    } finally {
        window.clearTimeout(timeout);
    }

    let data;
    try {
        data = await response.json();
    } catch {
        throw new Error(`The server returned an invalid response (HTTP ${response.status}).`);
    }
    if (response.status === 401) {
        signOut();
        throw new Error(data.message || 'Your session has expired. Please sign in again.');
    }
    if (!response.ok) throw new Error(data.message || `Request failed (${response.status}).`);
    return data;
}

function formatCurrency(value) {
    const amount = Number(value || 0);
    return new Intl.NumberFormat('en-KE', {
        style: 'currency',
        currency: 'KES',
        maximumFractionDigits: 2
    }).format(amount);
}

function formatDate(value) {
    if (!value) return '—';
    const raw = String(value).slice(0, 10);
    const isoMatch = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (isoMatch) return `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}`;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? raw : date.toLocaleDateString('en-GB');
}

function reservationPeriodsText(periods) {
    if (!Array.isArray(periods) || periods.length === 0) return 'No upcoming reservations';
    return periods.map((period) =>
        `${formatDate(period.check_in)} – ${formatDate(period.check_out)} (${String(period.status || 'pending').replaceAll('_', ' ')})`
    ).join('; ');
}

function dateToInput(value) {
    if (!value) return '';
    const raw = String(value).slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function setText(id, value) {
    const element = document.getElementById(id);
    if (element) element.textContent = value == null || value === '' ? '—' : String(value);
}

function statusBadge(value) {
    const status = String(value || 'pending');
    const badge = document.createElement('span');
    badge.className = `status-badge ${status.toLowerCase().replaceAll(/[^a-z0-9]+/g, '-')}`;
    badge.textContent = status.replaceAll('_', ' ');
    return badge;
}

function createCell(row, value) {
    const cell = row.insertCell();
    if (value instanceof Node) cell.append(value);
    else cell.textContent = value == null ? '—' : String(value);
    return cell;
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

function updateGuestIdentity(profile) {
    const name = profile?.name || 'Guest';
    const initials = name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('') || 'G';
    const action = document.querySelector('body > header .action, body > .container > header .action');
    if (action && !action.querySelector('.guest-account')) {
        const account = document.createElement('div');
        account.className = 'guest-account';
        const avatar = document.createElement('span');
        avatar.className = 'guest-avatar';
        const copy = document.createElement('span');
        copy.className = 'guest-account-copy';
        const accountName = document.createElement('strong');
        const accountRole = document.createElement('small');
        copy.append(accountName, accountRole);
        account.append(avatar, copy);
        action.prepend(account);
    }
    document.querySelectorAll('.guest-account-copy strong, #profile-name, .profile-overview h2').forEach((el) => {
        el.textContent = name;
    });
    document.querySelectorAll('.guest-avatar, #profile-avatar-initials, .avatar').forEach((el) => {
        el.textContent = initials;
    });
    document.querySelectorAll('.guest-account-copy small').forEach((el) => { el.textContent = 'Guest'; });
    const welcome = document.querySelector('.welcome span');
    if (welcome) welcome.textContent = name.split(/\s+/)[0];
    setText('profile-email', profile?.email);
    setText('profile-phone', profile?.phone);
}

async function loadProfile() {
    const { profile } = await apiRequest('/guest/profile');
    guestProfile = profile;
    updateGuestIdentity(profile);
    const form = document.getElementById('profile-form');
    if (form) {
        const values = {
            full_name: profile.name,
            email: profile.email,
            phone: profile.phone,
            date_of_birth: dateToInput(profile.date_of_birth),
            address: profile.address,
            language: profile.language,
            room_preference: profile.room_preference,
            emergency_contact: profile.emergency_contact
        };
        Object.entries(values).forEach(([name, value]) => {
            if (form.elements.namedItem(name)) form.elements.namedItem(name).value = value || '';
        });
        const photo = document.getElementById('profile-avatar-image');
        const initials = document.getElementById('profile-avatar-initials');
        if (photo) {
            photo.src = profile.profile_photo || '';
            photo.hidden = !profile.profile_photo;
        }
        if (initials) initials.hidden = Boolean(profile.profile_photo);
        const removePhoto = document.getElementById('remove-profile-photo');
        if (removePhoto) removePhoto.hidden = !profile.profile_photo;
        setText('profile-created-at', formatDate(profile.created_at));
    }
}

async function loadRooms(search = {}) {
    const params = new URLSearchParams();
    if (search.checkIn && search.checkOut) {
        params.set('check_in_date', search.checkIn);
        params.set('check_out_date', search.checkOut);
    }
    const suffix = params.size ? `?${params}` : '';
    const data = await apiRequest(`/guest/rooms${suffix}`);
    availableRooms = data.rooms || [];
    return availableRooms;
}

function setReservationRoomOptions(rooms) {
    const typeSelect = document.getElementById('room-type');
    const numberSelect = document.getElementById('room-number');
    if (!typeSelect || !numberSelect) return;
    const selectedType = typeSelect.value;
    const selectedRoomId = numberSelect.value;
    const types = [...new Set(rooms.map((room) => room.room_type))];
    typeSelect.replaceChildren(new Option('Select room type', '', true, true));
    typeSelect.options[0].disabled = true;
    types.forEach((type) => typeSelect.add(new Option(type, type)));
    if (types.includes(selectedType)) typeSelect.value = selectedType;

    const filteredRooms = rooms.filter((room) => !typeSelect.value || room.room_type === typeSelect.value);
    numberSelect.replaceChildren(new Option('Select a room', '', true, true));
    numberSelect.options[0].disabled = true;
    filteredRooms.forEach((room) => {
        const option = new Option(`${room.hotel_name} · ${room.room_number} · ${formatCurrency(room.price_per_night)}/night`, room.room_id);
        option.dataset.roomNumber = room.room_number;
        option.dataset.roomType = room.room_type;
        option.dataset.price = room.price_per_night;
        option.dataset.hotel = room.hotel_name;
        numberSelect.add(option);
    });
    if ([...numberSelect.options].some((option) => option.value === selectedRoomId)) {
        numberSelect.value = selectedRoomId;
    }
}

function getRoomById(id) {
    return availableRooms.find((room) => String(room.room_id) === String(id));
}

function updateBookingEstimate() {
    const room = getRoomById(document.getElementById('room-number')?.value);
    const checkIn = document.getElementById('checkin-date')?.value;
    const checkOut = document.getElementById('checkout-date')?.value;
    const total = room && checkIn && checkOut
        ? Math.max(0, Math.round((Date.parse(`${checkOut}T00:00:00`) - Date.parse(`${checkIn}T00:00:00`)) / 86400000)) * Number(room.price_per_night)
        : 0;
    const amount = document.getElementById('total-amount');
    if (amount) amount.value = formatCurrency(total);
}

function populateGuestFields() {
    if (!guestProfile) return;
    const mappings = [
        ['booking-guest-name', guestProfile.name],
        ['booking-guest-email', guestProfile.email],
        ['booking-guest-phone', guestProfile.phone],
        ['guest-name', guestProfile.name],
        ['guest-email', guestProfile.email],
        ['guest-phone', guestProfile.phone],
        ['billing-email', guestProfile.email]
    ];
    mappings.forEach(([id, value]) => {
        const element = document.getElementById(id);
        if (element && value) element.value = value;
    });
}

async function createReservation(form) {
    const roomId = document.getElementById('room-number')?.value;
    const checkIn = document.getElementById('checkin-date')?.value;
    const checkOut = document.getElementById('checkout-date')?.value;
    const errorEl = document.getElementById('booking-error');
    if (!roomId || !checkIn || !checkOut || checkOut <= checkIn) {
        const message = 'Choose a room and valid check-in and check-out dates.';
        if (errorEl) {
            errorEl.textContent = message;
            errorEl.hidden = false;
        } else showMessage(message);
        return;
    }
    if (errorEl) errorEl.hidden = true;
    const reservation = await apiRequest('/reservations', {
        method: 'POST',
        body: JSON.stringify({ room_id: roomId, check_in_date: checkIn, check_out_date: checkOut })
    });
    form.reset();
    document.getElementById('total-amount').value = '—';
    closeModal();
    showReservationInvoicePrompt(reservation.reservation_id);
    await Promise.all([loadDashboard(), loadReservationHistory()]);
}

function showReservationInvoicePrompt(reservationId) {
    if (!reservationId) {
        showMessage('Reservation submitted. You can print your invoice from the dashboard.', 'success');
        return;
    }

    const main = document.querySelector('main');
    if (!main) return;
    let notice = document.getElementById('reservation-invoice-notice');
    if (!notice) {
        notice = document.createElement('section');
        notice.id = 'reservation-invoice-notice';
        notice.className = 'reservation-invoice-notice';
        notice.setAttribute('role', 'status');
        notice.setAttribute('aria-live', 'polite');

        const copy = document.createElement('div');
        const heading = document.createElement('h2');
        heading.textContent = 'Reservation submitted';
        const description = document.createElement('p');
        description.textContent = 'Download or print this check-in invoice and bring it with you. Choose “Save as PDF” in the print dialog to download it.';
        copy.append(heading, description);

        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'primary-action';
        button.textContent = 'Download check-in invoice';
        button.addEventListener('click', async () => {
            button.disabled = true;
            try {
                await generateGuestInvoice(button.dataset.reservationId);
            } finally {
                button.disabled = false;
            }
        });
        notice.append(copy, button);
    }

    const invoiceButton = notice.querySelector('button');
    invoiceButton.dataset.reservationId = String(reservationId);
    notice.hidden = false;
    main.prepend(notice);
}

function renderDashboardTable(records) {
    const body = document.querySelector('#upcoming-table tbody');
    if (!body) return;
    body.replaceChildren();
    records.slice(0, 5).forEach((item) => {
        const row = body.insertRow();
        createCell(row, item.room_number);
        createCell(row, formatDate(item.check_in_date));
        createCell(row, formatDate(item.check_out_date));
        createCell(row, statusBadge(item.reservation_status));
        const action = document.createElement('a');
        action.href = 'reservations.html';
        action.textContent = 'View';
        createCell(row, action);
    });
    if (!records.length) {
        const row = body.insertRow();
        const cell = row.insertCell();
        cell.colSpan = 5;
        cell.className = 'admin-empty-state';
        cell.textContent = 'No reservations yet. Browse available rooms to plan a stay.';
    }
}

function renderReservationHistory(records) {
    const body = document.querySelector('#upcoming-table tbody');
    if (!body) return;
    body.replaceChildren();
    records.forEach((item) => {
        const row = body.insertRow();
        row.dataset.reservationId = item.reservation_id;
        createCell(row, item.room_number);
        createCell(row, formatDate(item.check_in_date));
        createCell(row, formatDate(item.check_out_date));
        createCell(row, formatCurrency(item.total_price));
        createCell(row, formatCurrency(item.amount_paid));
        createCell(row, formatCurrency(Math.max(0, Number(item.total_price) - Number(item.amount_paid || 0))));
        createCell(row, statusBadge(item.reservation_status));
        const actions = document.createElement('div');
        actions.className = 'table-actions';
        const view = document.createElement('button');
        view.type = 'button';
        view.className = 'table-action view-action';
        view.textContent = 'View';
        actions.append(view);
        const today = new Date().toISOString().slice(0, 10);
        const status = String(item.reservation_status).toLowerCase();
        if (['pending', 'confirmed'].includes(status) &&
            dateToInput(item.check_in_date) <= today &&
            dateToInput(item.check_out_date) > today) {
            const checkIn = document.createElement('button');
            checkIn.type = 'button';
            checkIn.className = 'table-action self-checkin';
            checkIn.dataset.id = item.reservation_id;
            checkIn.textContent = 'Check in';
            actions.append(checkIn);
        }
        if (['pending', 'confirmed'].includes(String(item.reservation_status).toLowerCase()) &&
            dateToInput(item.check_in_date) > new Date().toISOString().slice(0, 10)) {
            const cancel = document.createElement('button');
            cancel.type = 'button';
            cancel.className = 'table-action delete-action cancel-reservation';
            cancel.dataset.id = item.reservation_id;
            cancel.textContent = 'Cancel';
            actions.append(cancel);
        }
        createCell(row, actions);
    });
    if (!records.length) {
        const row = body.insertRow();
        const cell = row.insertCell();
        cell.colSpan = 8;
        cell.className = 'admin-empty-state';
        cell.textContent = 'Your reservation history will appear here.';
    }
}

async function loadReservationHistory() {
    if (!document.querySelector('.reservations-page')) return;
    const data = await apiRequest('/reservations/my-reservations');
    reservations = data.reservations || [];
    renderReservationHistory(reservations);
    updateSummaryCards(reservations);
}

function updateSummaryCards(records) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const active = records.filter((item) => {
        const status = String(item.reservation_status || '').toLowerCase();
        const start = new Date(`${dateToInput(item.check_in_date)}T00:00:00`);
        const end = new Date(`${dateToInput(item.check_out_date)}T00:00:00`);
        return ['confirmed', 'checked_in'].includes(status) && start <= today && end > today;
    });
    const upcoming = records.filter((item) =>
        !['cancelled', 'rejected', 'checked_out'].includes(String(item.reservation_status || '').toLowerCase()) &&
        dateToInput(item.check_in_date) >= today.toISOString().slice(0, 10)
    );
    const balance = records.reduce((sum, item) =>
        sum + Math.max(0, Number(item.total_price || 0) - Number(item.amount_paid || 0)), 0);
    setText('total-reservations', String(records.length).padStart(2, '0'));
    setText('current-stay', String(active.length).padStart(2, '0'));
    setText('upcoming-summary', String(upcoming.length).padStart(2, '0'));
    setText('balance-summary', formatCurrency(balance));
    setText('stay-room', active[0] ? `${active[0].room_type} ${active[0].room_number}` : 'No current stay');
    setText('stay-checkin', active[0] ? formatDate(active[0].check_in_date) : '—');
    setText('stay-checkout', active[0] ? formatDate(active[0].check_out_date) : '—');
    setText('stay-status', active[0]?.reservation_status || '—');
    setText('profile-next-stay', upcoming[0] ? formatDate(upcoming[0].check_in_date) : '—');

    const activityList = document.getElementById('recent-activity');
    if (activityList) {
        activityList.replaceChildren();
        records.slice(0, 4).forEach((item) => {
            const li = document.createElement('li');
            const description = document.createElement('span');
            description.textContent = `${item.room_type} ${item.room_number} · ${formatDate(item.check_in_date)}`;
            const status = document.createElement('small');
            status.append(statusBadge(item.reservation_status));
            li.append(description, status);
            activityList.append(li);
        });
        if (!records.length) {
            const li = document.createElement('li');
            li.textContent = 'No recent activity yet.';
            activityList.append(li);
        }
    }
}

async function loadDashboard() {
    if (!document.getElementById('total-reservations')) return;
    const data = await apiRequest('/guest/dashboard');
    guestProfile = data.user;
    reservations = data.reservations || [];
    availableRooms = data.rooms || [];
    updateGuestIdentity(data.user);
    populateGuestFields();
    updateSummaryCards(reservations);
    renderDashboardTable(reservations.filter((item) =>
        !['cancelled', 'rejected', 'checked_out'].includes(String(item.reservation_status).toLowerCase())
    ));
    setReservationRoomOptions(availableRooms);
}

async function loadGuestHotelBrand() {
    const logo = document.getElementById('guest-hotel-logo');
    if (!logo) return;
    const fallbackLogo = '../IMAGES/logo.png';
    logo.onerror = () => {
        logo.onerror = null;
        logo.src = fallbackLogo;
        logo.alt = 'Hotel logo';
    };

    try {
        const { hotel } = await apiRequest('/guest/branding');
        const hotelName = typeof hotel?.hotel_name === 'string' ? hotel.hotel_name.trim() : '';
        const title = document.getElementById('guest-hotel-name');
        if (hotelName && title) title.textContent = hotelName;
        if (typeof hotel?.logo === 'string' && hotel.logo.startsWith('data:image/')) {
            logo.alt = `${hotelName || 'Hotel'} logo`;
            logo.src = hotel.logo;
        }
    } catch (error) {
        console.error('Unable to load guest hotel branding:', error);
    }
}

function renderRooms(rooms) {
    const result = document.getElementById('room-results');
    if (!result) return;
    displayedRooms = rooms;
    result.replaceChildren();
    result.classList.toggle('table-view', roomView === 'table');

    if (roomView === 'table' && rooms.length) {
        const wrapper = document.createElement('div');
        wrapper.className = 'room-table-wrap';
        const table = document.createElement('table');
        table.className = 'room-table';
        const caption = document.createElement('caption');
        caption.textContent = 'Available rooms and nightly rates';
        table.append(caption);

        const headers = ['Hotel', 'Room', 'Type', 'Guests', 'Rate / night', 'Reserved periods', 'Description', 'Features', 'Action'];
        const head = table.createTHead();
        const headerRow = head.insertRow();
        headers.forEach((label) => {
            const cell = document.createElement('th');
            cell.scope = 'col';
            cell.textContent = label;
            headerRow.append(cell);
        });

        const body = table.createTBody();
        rooms.forEach((room) => {
            const row = body.insertRow();
            [
                room.hotel_name,
                room.room_number,
                room.room_type,
                room.capacity || 1,
                formatCurrency(room.price_per_night),
                reservationPeriodsText(room.reserved_periods),
                room.description || 'A comfortable room with hotel amenities.',
                (Array.isArray(room.features) ? room.features : ['Wi-Fi']).join(', ')
            ].forEach((value) => {
                const cell = row.insertCell();
                cell.textContent = String(value ?? '');
            });
            const action = row.insertCell();
            action.append(createRoomReservationButton(room, true));
        });

        wrapper.append(table);
        result.append(wrapper);
        return;
    }

    rooms.forEach((room) => {
        const card = document.createElement('article');
        card.className = 'room-card';
        card.dataset.roomType = room.room_type;
        card.dataset.capacity = room.capacity || 1;
        const image = document.createElement('img');
        image.className = 'room-image';
        image.src = '../IMAGES/banner-1.jpeg';
        image.alt = `${room.room_type} at ${room.hotel_name}`;
        const title = document.createElement('h3');
        title.textContent = room.room_type;
        const info = document.createElement('p');
        info.textContent = `${room.hotel_name} · Room ${room.room_number}`;
        const price = document.createElement('p');
        const priceStrong = document.createElement('strong');
        priceStrong.textContent = `${formatCurrency(room.price_per_night)} per night`;
        price.append(priceStrong);
        const description = document.createElement('p');
        description.textContent = room.description || 'A comfortable room with hotel amenities.';
        const reservedPeriods = document.createElement('p');
        reservedPeriods.className = 'room-reservation-periods';
        reservedPeriods.textContent = `Reserved periods: ${reservationPeriodsText(room.reserved_periods)}`;
        const features = document.createElement('div');
        features.className = 'room-features';
        const featureList = Array.isArray(room.features) ? room.features : ['Wi-Fi'];
        featureList.forEach((feature) => {
            const tag = document.createElement('span');
            tag.className = 'room-feature';
            tag.textContent = feature;
            features.append(tag);
        });
        const button = createRoomReservationButton(room);
        card.append(image, title, info, price, reservedPeriods, description, features, button);
        result.append(card);
    });
    if (!rooms.length) {
        const empty = document.createElement('p');
        empty.id = 'no-room-results';
        empty.className = 'no-results';
        empty.textContent = 'No rooms match those dates and requirements.';
        result.append(empty);
    }
}

function createRoomReservationButton(room, compact = false) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = compact ? 'reserve-room table-reserve-room' : 'reserve-room';
    button.textContent = compact ? 'Reserve' : 'Reserve this room';
    button.addEventListener('click', () => {
        const checkIn = document.getElementById('rooms-checkin')?.value || '';
        const checkOut = document.getElementById('rooms-checkout')?.value || '';
        const params = new URLSearchParams({
            room_id: room.room_id,
            room_type: room.room_type,
            checkin: checkIn,
            checkout: checkOut
        });
        window.location.href = `reservations.html?${params}`;
    });
    return button;
}

function setRoomView(view) {
    roomView = view === 'table' ? 'table' : 'cards';
    document.querySelectorAll('[data-room-view]').forEach((button) => {
        button.setAttribute('aria-pressed', String(button.dataset.roomView === roomView));
    });
    if (displayedRooms) renderRooms(displayedRooms);
}

async function initializeRoomsPage() {
    const form = document.getElementById('room-search-form');
    if (!form) return;
    document.querySelectorAll('[data-room-view]').forEach((button) => {
        button.addEventListener('click', () => setRoomView(button.dataset.roomView));
    });
    const results = await loadRooms();
    const typeSelect = document.getElementById('rooms-type');
    typeSelect.replaceChildren(new Option('Any room type', 'all'));
    [...new Set(results.map((room) => room.room_type))].forEach((type) => {
        typeSelect.add(new Option(type, type));
    });
    const today = new Date().toISOString().slice(0, 10);
    const checkInInput = document.getElementById('rooms-checkin');
    const checkOutInput = document.getElementById('rooms-checkout');
    checkInInput.min = today;
    checkOutInput.min = today;
    checkInInput.addEventListener('change', () => {
        checkOutInput.min = checkInInput.value || today;
    });
    renderRooms(results);
    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const checkIn = document.getElementById('rooms-checkin').value;
        const checkOut = document.getElementById('rooms-checkout').value;
        if (checkOut <= checkIn) {
            showMessage('Check-out must be after check-in.');
            return;
        }
        try {
            const rooms = await loadRooms({ checkIn, checkOut });
            const type = document.getElementById('rooms-type').value;
            const guests = Number(document.getElementById('rooms-guests').value);
            renderRooms(rooms.filter((room) =>
                (type === 'all' || !type || room.room_type === type) &&
                Number(room.capacity || 1) >= guests
            ));
        } catch (error) {
            showMessage(error.message);
        }
    });
    form.addEventListener('reset', () => {
        window.setTimeout(async () => {
            try {
                renderRooms(await loadRooms());
                checkOutInput.min = today;
            } catch (error) {
                showMessage(error.message);
            }
        }, 0);
    });
}

function initializeReservationForm() {
    const form = document.getElementById('reservation-form');
    if (!form) return;
    const dashboard = Boolean(document.getElementById('booking-error'));
    const roomType = document.getElementById('room-type');
    const roomNumber = document.getElementById('room-number');
    const checkIn = document.getElementById('checkin-date');
    const checkOut = document.getElementById('checkout-date');
    const today = new Date().toISOString().slice(0, 10);
    if (checkIn) checkIn.min = today;
    if (checkOut) checkOut.min = today;
    checkIn?.addEventListener('change', () => {
        if (checkOut) checkOut.min = checkIn.value || today;
        updateBookingEstimate();
    });
    checkOut?.addEventListener('change', updateBookingEstimate);
    roomType?.addEventListener('change', () => setReservationRoomOptions(availableRooms));
    roomNumber?.addEventListener('change', updateBookingEstimate);
    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        try {
            await createReservation(form);
        } catch (error) {
            showMessage(error.message);
        }
    });

    const params = new URLSearchParams(window.location.search);
    if (!dashboard && params.has('room_id')) {
        setReservationRoomOptions(availableRooms);
        roomNumber.value = params.get('room_id');
        roomType.value = params.get('room_type') || '';
        setReservationRoomOptions(availableRooms);
        roomNumber.value = params.get('room_id');
        checkIn.value = params.get('checkin') || '';
        checkOut.value = params.get('checkout') || '';
        updateBookingEstimate();
    }
}

async function initializeReservationsPage() {
    if (!document.getElementById('upcoming-table') || !document.querySelector('.reservations-page')) return;
    const [rooms] = await Promise.all([loadRooms(), loadProfile()]);
    setReservationRoomOptions(rooms);
    populateGuestFields();
    await loadReservationHistory();
}

async function initializePaymentsPage() {
    const form = document.getElementById('payment-form');
    if (!form) return;
    const data = await apiRequest('/guest/payments');
    reservations = data.reservations || [];
    payments = data.payments || [];
    const select = document.getElementById('payment-reservation');
    select.replaceChildren(new Option('Select reservation', '', true, true));
    select.options[0].disabled = true;
    reservations.forEach((reservation) => {
        const balance = Math.max(0, Number(reservation.total_price) - Number(reservation.amount_paid || 0));
        const option = new Option(
            `${reservation.room_type} ${reservation.room_number} · ${formatDate(reservation.check_in_date)} · ${formatCurrency(balance)} due`,
            reservation.reservation_id
        );
        option.dataset.balance = balance;
        select.add(option);
    });
    const billed = reservations.reduce((sum, item) => sum + Number(item.total_price || 0), 0);
    const paid = reservations.reduce((sum, item) => sum + Number(item.amount_paid || 0), 0);
    setText('payment-total-billed', formatCurrency(billed));
    setText('payment-total-paid', formatCurrency(paid));
    setText('payment-balance-due', formatCurrency(Math.max(0, billed - paid)));
    populateGuestFields();

    const body = document.querySelector('#payment-history-table tbody');
    body.replaceChildren();
    payments.forEach((payment) => {
        const row = body.insertRow();
        createCell(row, formatDate(payment.paid_at || payment.created_at));
        createCell(row, `${payment.room_number} · ${formatDate(payment.check_in_date)}`);
        createCell(row, payment.payment_method);
        createCell(row, payment.transaction_reference || '—');
        createCell(row, formatCurrency(payment.amount));
        createCell(row, statusBadge(payment.payment_status));
    });
    if (!payments.length) {
        const row = body.insertRow();
        const cell = row.insertCell();
        cell.colSpan = 6;
        cell.className = 'admin-empty-state';
        cell.textContent = 'No payment history yet.';
    }

    const balanceInput = document.getElementById('payment-reservation-balance');
    const afterInput = document.getElementById('payment-balance-after');
    const amountInput = document.getElementById('payment-amount');
    const updateBalance = () => {
        const selected = select.options[select.selectedIndex];
        const balance = Number(selected?.dataset.balance || 0);
        const after = Math.max(0, balance - Number(amountInput.value || 0));
        balanceInput.value = formatCurrency(balance);
        afterInput.value = formatCurrency(after);
        amountInput.max = String(balance);
    };
    if (form.dataset.initialized === 'true') return;
    select.addEventListener('change', updateBalance);
    amountInput.addEventListener('input', updateBalance);
    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const selected = select.options[select.selectedIndex];
        const amount = Number(amountInput.value);
        if (!selected?.value || amount <= 0 || amount > Number(selected.dataset.balance)) {
            showMessage('Enter a payment amount within the selected reservation balance.');
            return;
        }
        try {
            const result = await apiRequest('/guest/payments', {
            method: 'POST',
            body: JSON.stringify({
                reservation_id: Number(selected.value),
                amount,
                payment_method: document.getElementById('payment-method-page').value,
                transaction_reference: document.getElementById('payment-reference').value.trim()
            })
            });
            form.reset();
            showMessage(result.message, 'success');
            await initializePaymentsPage();
        } catch (error) {
            showMessage(error.message);
        }
    });
    form.dataset.initialized = 'true';
}

function initializeServiceForm() {
    const form = document.getElementById('service-form');
    if (!form) return;
    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const roomInput = document.getElementById('service-room');
        const roomNumber = roomInput.value.trim().replace(/^.*\s/, '');
        try {
            const result = await apiRequest('/guest/services', {
            method: 'POST',
            body: JSON.stringify({
                service_type: document.getElementById('service-type').value,
                room_number: roomNumber,
                preferred_time: document.getElementById('service-time')?.value || '',
                priority: document.getElementById('service-priority')?.value || 'Normal',
                details: document.getElementById('service-notes').value.trim()
            })
            });
            form.reset();
            showMessage(result.message, 'success');
            await loadServiceHistory();
        } catch (error) {
            showMessage(error.message);
        }
    });
}

async function loadServiceHistory() {
    const history = document.getElementById('service-history');
    if (!history) return;
    const { requests } = await apiRequest('/guest/services');
    history.replaceChildren();
    requests.forEach((request) => {
        const row = document.createElement('article');
        row.className = 'service-history-row';
        const heading = document.createElement('h3');
        heading.textContent = request.service_type;
        const details = document.createElement('p');
        details.textContent = `Room ${request.room_number} · ${request.priority} · ${formatDate(request.created_at)}`;
        row.append(heading, details, statusBadge(request.status));
        history.append(row);
    });
    if (!requests.length) history.textContent = 'Your service requests will appear here.';
}

async function initializeProfileForm() {
    const form = document.getElementById('profile-form');
    if (!form) return;
    await loadProfile();
    const photoInput = document.getElementById('profile-photo');
    const removePhoto = document.getElementById('remove-profile-photo');
    let profilePhoto = guestProfile.profile_photo || '';
    photoInput?.addEventListener('change', () => {
        const file = photoInput.files?.[0];
        if (!file) return;
        if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 2 * 1024 * 1024) {
            showMessage('Choose a PNG, JPEG, or WebP image smaller than 2 MB.');
            photoInput.value = '';
            return;
        }
        const reader = new FileReader();
        reader.addEventListener('load', () => {
            profilePhoto = String(reader.result || '');
            const image = document.getElementById('profile-avatar-image');
            image.src = profilePhoto;
            image.hidden = false;
            document.getElementById('profile-avatar-initials').hidden = true;
            removePhoto.hidden = false;
        });
        reader.readAsDataURL(file);
    });
    removePhoto?.addEventListener('click', () => {
        profilePhoto = '';
        photoInput.value = '';
        document.getElementById('profile-avatar-image').hidden = true;
        document.getElementById('profile-avatar-initials').hidden = false;
        removePhoto.hidden = true;
    });
    form.elements.full_name?.addEventListener('input', (event) => updateGuestIdentity({ ...guestProfile, name: event.target.value }));
    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const payload = Object.fromEntries(new FormData(form).entries());
        payload.name = payload.full_name;
        payload.profile_photo = profilePhoto;
        delete payload.full_name;
        const newPassword = payload.new_password;
        const confirmPassword = payload.confirm_password;
        if (newPassword && newPassword !== confirmPassword) {
            showMessage('New password and confirmation do not match.');
            return;
        }
        delete payload.confirm_password;
        try {
            const response = await apiRequest('/guest/profile', {
                method: 'PUT',
                body: JSON.stringify(payload)
            });
            form.querySelectorAll('[type="password"]').forEach((input) => { input.value = ''; });
            showMessage(response.message, 'success');
            await loadProfile();
        } catch (error) {
            showMessage(error.message);
        }
    });
    form.addEventListener('reset', (event) => {
        event.preventDefault();
        loadProfile().catch((error) => showMessage(error.message));
        form.querySelectorAll('[type="password"]').forEach((input) => { input.value = ''; });
    });
}

async function initializeSettingsForm() {
    const form = document.getElementById('settings-form');
    if (!form) return;
    const defaults = {
        language: 'English',
        timezone: 'Africa/Nairobi',
        date_format: 'DD/MM/YYYY',
        theme: 'light',
        reservation_notifications: true,
        payment_notifications: true,
        service_notifications: true,
        marketing_notifications: false,
        session_timeout: '30',
        default_page: 'dashboard.html',
        remember_device: true
    };
    const applySettings = (settings) => {
        const values = { ...defaults, ...settings };
        form.querySelectorAll('[name]').forEach((field) => {
            if (field.type === 'checkbox') field.checked = Boolean(values[field.name]);
            else field.value = values[field.name] ?? '';
        });
    };
    const { preferences } = await apiRequest('/guest/settings');
    applySettings(preferences);
    if (preferences.theme === 'dark' || preferences.theme === 'light') setTheme(preferences.theme);
    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const values = {};
        form.querySelectorAll('[name]').forEach((field) => {
            values[field.name] = field.type === 'checkbox' ? field.checked : field.value;
        });
        try {
            const { message } = await apiRequest('/guest/settings', {
                method: 'PUT',
                body: JSON.stringify({ preferences: values })
            });
            if (values.theme === 'dark' || values.theme === 'light') setTheme(values.theme);
            showMessage(message, 'success');
        } catch (error) {
            showMessage(error.message);
        }
    });
    form.addEventListener('reset', (event) => {
        event.preventDefault();
        applySettings(defaults);
    });
}

function setTheme(theme) {
    const normalized = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.dataset.theme = normalized;
    document.documentElement.style.colorScheme = normalized;
    localStorage.setItem('guest-theme', normalized);
    const button = document.querySelector('.mode');
    if (button) {
        const icon = button.querySelector('i');
        if (icon) icon.className = normalized === 'dark' ? 'fa-regular fa-sun' : 'fa-regular fa-moon';
        button.setAttribute('aria-label', `Switch to ${normalized === 'dark' ? 'light' : 'dark'} mode`);
        button.title = `Switch to ${normalized === 'dark' ? 'light' : 'dark'} mode`;
    }
}

function initializeTheme() {
    setTheme(localStorage.getItem('guest-theme') || 'light');
    document.querySelector('.mode')?.addEventListener('click', () => {
        setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
    });
}

function openModal(type) {
    const overlay = document.getElementById('modal-container');
    if (!overlay) return;
    overlay.classList.add('is-open');
    overlay.setAttribute('aria-hidden', 'false');
    overlay.querySelectorAll('.notification-modal, .add-reservation-modal, .room-details-modal').forEach((modal) => {
        modal.classList.remove('is-open');
        modal.setAttribute('aria-hidden', 'true');
    });
    const targetId = type === 'notifications'
        ? 'notification-modal'
        : type === 'service'
            ? 'service-modal'
            : type === 'room-details'
                ? 'room-details-modal'
                : 'add-reservation-modal';
    const target = document.getElementById(targetId);
    target?.classList.add('is-open');
    target?.setAttribute('aria-hidden', 'false');
    if (type === 'notifications') void loadGuestNotifications();
}

async function loadGuestNotifications() {
    const content = document.querySelector('#notification-modal .notification-content');
    if (!content) return;
    content.textContent = 'Loading notifications...';
    try {
        const data = await apiRequest('/notifications');
        if (!Array.isArray(data.notifications)) throw new Error('The server returned an invalid notification list.');
        const count = document.querySelector('#notification-button .not-count');
        if (count) {
            count.textContent = String(data.unreadCount || 0);
            count.hidden = !data.unreadCount;
        }
        content.replaceChildren();
        if (!data.notifications.length) {
            const empty = document.createElement('div');
            empty.className = 'content read';
            empty.textContent = "You're all caught up. Reservation and payment updates will appear here.";
            content.append(empty);
            return;
        }
        data.notifications.forEach((notification) => {
            const item = document.createElement('article');
            item.className = `guest-notification-item${notification.read_at ? '' : ' unread'}`;
            const title = document.createElement('h3');
            title.textContent = notification.title;
            const message = document.createElement('p');
            message.textContent = notification.message;
            const time = document.createElement('time');
            time.dateTime = notification.created_at;
            time.textContent = new Date(notification.created_at).toLocaleString();
            const remove = document.createElement('button');
            remove.type = 'button';
            remove.className = 'guest-notification-delete';
            remove.textContent = 'Delete';
            remove.setAttribute('aria-label', `Delete notification: ${notification.title}`);
            remove.addEventListener('click', async () => {
                remove.disabled = true;
                try {
                    await apiRequest(`/notifications/${encodeURIComponent(notification.notification_id)}`, {
                        method: 'DELETE'
                    });
                    await loadGuestNotifications();
                } catch (error) {
                    remove.disabled = false;
                    showMessage(error.message, 'error');
                }
            });
            item.append(title, message, time, remove);
            content.append(item);
        });
    } catch (error) {
        const message = document.createElement('p');
        message.className = 'guest-notification-error';
        message.setAttribute('role', 'alert');
        message.textContent = error.message || 'Unable to load notifications.';
        content.replaceChildren(message);
    }
}

function closeModal() {
    const overlay = document.getElementById('modal-container');
    if (!overlay) return;
    overlay.classList.remove('is-open');
    overlay.setAttribute('aria-hidden', 'true');
    overlay.querySelectorAll('.notification-modal, .add-reservation-modal, .room-details-modal').forEach((modal) => {
        modal.classList.remove('is-open');
        modal.setAttribute('aria-hidden', 'true');
    });
}

function initializeShell() {
    document.getElementById('sign-out-btn')?.addEventListener('click', signOut);
    document.getElementById('notification-button')?.addEventListener('click', () => openModal('notifications'));
    document.querySelectorAll(
        '#close-notifications, #close-reservation-form, #cancel-reservation, #close-room-details, #close-service-form, #cancel-service'
    )
        .forEach((button) => button.addEventListener('click', closeModal));
    document.getElementById('modal-container')?.addEventListener('click', (event) => {
        if (event.target.id === 'modal-container') closeModal();
    });
    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') closeModal();
    });
    document.querySelectorAll('.add-reservation').forEach((button) => {
        button.addEventListener('click', () => openModal('reservation'));
    });
    initializeTheme();
}

function initializeClock() {
    const update = () => {
        const now = new Date();
        document.querySelector('.hr')?.replaceChildren(String(now.getHours()).padStart(2, '0'));
        document.querySelector('.min')?.replaceChildren(String(now.getMinutes()).padStart(2, '0'));
        document.querySelector('.sec')?.replaceChildren(String(now.getSeconds()).padStart(2, '0'));
    };
    update();
    window.setInterval(update, 1000);
}

async function initializeGuestPage() {
    if (!token) {
        signOut();
        return;
    }
    const { user } = await apiRequest('/auth/me');
    if (user.role !== 'guest') {
        const target = user.role === 'super_admin'
            ? '../SUPER_ADMIN/dashboard.html'
            : '../administrator/dashboard.html';
        window.location.replace(target);
        return;
    }
    updateGuestIdentity(user);
    initializeShell();
    initializeClock();
    await Promise.all([
        loadGuestHotelBrand(),
        loadDashboard(),
        initializeRoomsPage(),
        initializeReservationsPage(),
        initializePaymentsPage(),
        initializeServicePage(),
        initializeProfileForm(),
        initializeSettingsForm()
    ]);
    initializeReservationForm();
}

async function initializeServicePage() {
    initializeServiceForm();
    await loadServiceHistory();
}

document.addEventListener('click', async (event) => {
    const checkInButton = event.target.closest('.self-checkin');
    if (checkInButton) {
        checkInButton.disabled = true;
        try {
            const result = await apiRequest(`/guest/reservations/${checkInButton.dataset.id}/check-in`, { method: 'PATCH' });
            showMessage(result.message, 'success');
            await Promise.all([loadDashboard(), loadReservationHistory()]);
        } catch (error) {
            showMessage(error.message);
            checkInButton.disabled = false;
        }
        return;
    }
    const cancelButton = event.target.closest('.cancel-reservation');
    if (cancelButton) {
        if (!window.confirm('Cancel this reservation?')) return;
        try {
            const result = await apiRequest(`/reservations/${cancelButton.dataset.id}/cancel`, { method: 'PATCH' });
            showMessage(result.message, 'success');
            await Promise.all([loadDashboard(), loadReservationHistory()]);
        } catch (error) {
            showMessage(error.message);
        }
    }
    const viewButton = event.target.closest('.view-action');
    if (viewButton) {
        const row = viewButton.closest('tr');
        const record = reservations.find((item) => String(item.reservation_id) === row?.dataset.reservationId);
        if (record) {
            showMessage(
                `Room ${record.room_number} · ${record.room_type} · ${formatDate(record.check_in_date)} – ${formatDate(record.check_out_date)} · ${formatCurrency(record.total_price)}`,
                'success'
            );
        }
    }
});

async function generateGuestInvoice(reservationId = null) {
    const invoice = window.open('', '_blank', 'width=900,height=700');
    if (!invoice) {
        showMessage('Allow pop-ups to print your invoice.');
        return;
    }
    invoice.document.write('<!doctype html><html lang="en"><body>Preparing your invoice…</body></html>');
    invoice.document.close();

    try {
        const invoicePath = reservationId
            ? `/guest/invoice?reservation_id=${encodeURIComponent(reservationId)}`
            : '/guest/invoice';
        const { reservations: rows = [], hotels = [] } = await apiRequest(invoicePath);
        if (!rows.length) {
            invoice.close();
            showMessage(reservationId
                ? 'The invoice for this reservation could not be found.'
                : 'There are no reservations to include in an invoice.');
            return;
        }

        const hotelById = new Map(hotels.map((hotel) => [String(hotel.hotel_id), hotel]));
        const reservationsByHotel = new Map();
        rows.forEach((row) => {
            const hotelId = String(row.hotel_id);
            if (!reservationsByHotel.has(hotelId)) reservationsByHotel.set(hotelId, []);
            reservationsByHotel.get(hotelId).push(row);
        });

        const sections = [...reservationsByHotel].map(([hotelId, hotelRows]) => {
            const hotel = hotelById.get(hotelId) || {};
            const hotelName = hotel.hotel_name || hotelRows[0].hotel_name || 'Hotel';
            const logo = typeof hotel.logo === 'string' && hotel.logo.startsWith('data:image/')
                ? hotel.logo
                : '../IMAGES/logo.png';
            const total = hotelRows.reduce((sum, item) => sum + Number(item.total_price || 0), 0);
            const paid = hotelRows.reduce((sum, item) => sum + Number(item.amount_paid || 0), 0);
            const items = hotelRows.map((item) => `
                <tr><td>${escapeHtml(item.reservation_id)}</td>
                <td>${escapeHtml(item.room_type)} ${escapeHtml(item.room_number)}</td>
                <td>${escapeHtml(formatDate(item.check_in_date))} – ${escapeHtml(formatDate(item.check_out_date))}</td>
                <td>${escapeHtml(item.reservation_status || 'Pending')}</td>
                <td>${escapeHtml(formatCurrency(item.total_price))}</td></tr>
            `).join('');

            return `<section class="hotel-invoice">
                <header>
                    <div class="hotel-heading">
                        <img src="${escapeHtml(logo)}" alt="${escapeHtml(hotelName)} logo">
                        <div>
                            <h1>${escapeHtml(hotelName)}</h1>
                            <p><strong>Website:</strong> ${escapeHtml(hotel.website || 'Not provided')}</p>
                            <p><strong>Email:</strong> ${escapeHtml(hotel.business_email || 'Not provided')}</p>
                            <p><strong>Telephone:</strong> ${escapeHtml(hotel.hotel_phone_number || 'Not provided')}</p>
                        </div>
                    </div>
                    <div class="invoice-meta">
                        <h2>CHECK-IN INVOICE</h2>
                        <p>${escapeHtml(new Date().toLocaleDateString('en-GB'))}</p>
                    </div>
                </header>
                <p class="guest-details"><strong>Guest:</strong> ${escapeHtml(guestProfile?.name || 'Guest')}
                    · ${escapeHtml(guestProfile?.email || '')}</p>
                <table><thead><tr><th>Reservation ID</th><th>Stay</th><th>Dates</th><th>Status</th><th>Amount</th></tr></thead><tbody>${items}</tbody></table>
                <section class="totals">
                    <p><span>Total billed</span><strong>${escapeHtml(formatCurrency(total))}</strong></p>
                    <p><span>Amount paid</span><strong>${escapeHtml(formatCurrency(paid))}</strong></p>
                    <p class="total"><span>Balance due</span><strong>${escapeHtml(formatCurrency(Math.max(0, total - paid)))}</strong></p>
                </section>
            </section>`;
        }).join('');

        invoice.document.open();
        invoice.document.write(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Guest Invoice</title>
            <style>
                *{box-sizing:border-box}body{font:15px Arial,sans-serif;color:#172a35;margin:40px}
                .hotel-invoice{page-break-after:always}.hotel-invoice:last-child{page-break-after:auto}
                header{display:flex;justify-content:space-between;align-items:flex-start;gap:24px;border-bottom:2px solid #1685ee;padding-bottom:16px}
                .hotel-heading{display:flex;align-items:center;gap:20px}.hotel-heading img{width:150px;height:100px;object-fit:contain}
                h1{color:#126fc1;margin:0 0 8px}.hotel-heading p{margin:4px 0}.invoice-meta{text-align:right}
                .guest-details{margin-top:22px}table{width:100%;border-collapse:collapse;margin:28px 0}
                th,td{text-align:left;padding:12px;border-bottom:1px solid #dbe3e7}th{background:#eaf4ff}
                .totals{margin-left:auto;width:280px}.totals p{display:flex;justify-content:space-between}
                .total{font-weight:bold;border-top:2px solid #1685ee;padding-top:10px}
                @media print{body{margin:0}.hotel-invoice{break-after:page}.hotel-invoice:last-child{break-after:auto}}
            </style></head><body>${sections}
            <script>window.addEventListener('load', () => window.print(), { once: true });</script></body></html>`);
        invoice.document.close();
    } catch (error) {
        invoice.close();
        showMessage(error.message || 'Unable to load invoice details.');
    }
}

document.getElementById('view-invoice-btn')?.addEventListener('click', () => {
    void generateGuestInvoice();
});
document.getElementById('contact-front-desk-btn')?.addEventListener('click', () => {
    window.location.href = 'services.html';
});
document.getElementById('request-service-btn')?.addEventListener('click', (event) => {
    event.preventDefault();
    window.location.href = 'services.html';
});

initializeGuestPage().catch((error) => {
    console.error('Guest portal initialization failed:', error);
    showMessage(error.message);
});
