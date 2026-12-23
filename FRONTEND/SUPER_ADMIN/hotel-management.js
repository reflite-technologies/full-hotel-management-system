const API_BASE_URL = ['localhost', '127.0.0.1'].includes(window.location.hostname) &&
    window.location.port !== '5000'
    ? `http://${window.location.hostname}:5000/api`
    : '/api';
const hotelTableBody = document.getElementById('hotel-table-body');
const registrationTableBody = document.getElementById('registration-table-body');
const hotelSearch = document.getElementById('hotel-search');
const hotelSort = document.getElementById('hotel-sort');
const hotelPageMessage = document.querySelector('.hotel-page-message');
const hotelChartMessage = document.getElementById('hotel-chart-message');
const hotelRefreshButton = document.getElementById('refresh-hotels');
const registrationRefreshButton = document.getElementById('refresh-registrations');
const registrationResultsCount = document.getElementById('registration-results-count');
const editRegistrationModal = document.getElementById('edit-registration-modal');
const editRegistrationForm = document.getElementById('edit-registration-form');
const editRegistrationMessage = editRegistrationForm.querySelector('.action-form-message');
const editRegistrationSubmitButton = editRegistrationForm.querySelector('[type="submit"]');
const editRegistrationLogoInput = editRegistrationForm.elements.logo;
const subscriptionReceiptModal = document.getElementById('subscription-receipt-modal');
const addHotelTrigger = document.getElementById('open-add-hotel');
const addHotelModal = document.getElementById('add-hotel-modal');
const addHotelForm = document.getElementById('add-hotel-form');
const addHotelMessage = addHotelForm.querySelector('.action-form-message');
const addHotelSubmitButton = addHotelForm.querySelector('[type="submit"]');
const addHotelTitle = document.getElementById('add-hotel-title');
const addHotelDescription = addHotelModal.querySelector('.action-modal-header p:last-child');
const hotelLogoInput = addHotelForm.elements.logo;
const hotelPlanInput = addHotelForm.elements.plan_code;
const hotelPlanField = addHotelForm.querySelector('.hotel-plan-field');
const hotelPaymentMethodField = addHotelForm.querySelector('.hotel-payment-method-field');
const hotelPaymentMethodInput = addHotelForm.elements.payment_method;
const hotelPaymentPhoneField = addHotelForm.querySelector('.hotel-payment-phone-field');
const hotelMpesaPhoneInput = addHotelForm.elements.mpesa_phone_number;
const hotelPaymentMethodHint = document.getElementById('hotel-payment-method-hint');
const hotelLogoRequired = addHotelForm.querySelector('.hotel-logo-required');
const hotelLogoHint = document.getElementById('hotel-logo-hint');
const hotelDetailModal = document.getElementById('hotel-detail-modal');
const hotelDetailContent = hotelDetailModal.querySelector('.hotel-detail-content');
const numberFormatter = new Intl.NumberFormat();
const currencyFormatter = new Intl.NumberFormat('en-KE', {
    style: 'currency',
    currency: 'KES',
    maximumFractionDigits: 0
});
let hotels = [];
let hotelRegistrations = [];
let previouslyFocusedElement = null;
let addHotelReturnFocus = null;
let editingHotelId = null;
let editingRegistrationId = null;
let registrationEditReturnFocus = null;

function getAuthorizationHeaders() {
    const token = localStorage.getItem('reflite_token');
    if (typeof token !== 'string' || !token.trim()) {
        throw new Error('Your super-admin login session is missing. Sign in again, then retry.');
    }
    return { Authorization: `Bearer ${token.trim()}` };
}

function authenticatedFetch(url, options = {}) {
    const headers = new Headers(options.headers || {});
    headers.set('Authorization', getAuthorizationHeaders().Authorization);
    return fetch(url, { ...options, headers });
}

function clearSessionAndRedirect() {
    localStorage.removeItem('reflite_token');
    localStorage.removeItem('reflite_user');
    window.location.replace('../LOG-IN%20PAGE/log-in_page.html');
}

function setTheme(theme) {
    const isDark = theme === 'dark';
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    const themeButton = document.querySelector('.mode');
    themeButton.querySelector('i').className = isDark ? 'fa-regular fa-sun' : 'fa-regular fa-moon';
    themeButton.setAttribute('aria-label', `Switch to ${isDark ? 'light' : 'dark'} mode`);
    themeButton.title = `Switch to ${isDark ? 'light' : 'dark'} mode`;
}

const profileTrigger = document.querySelector('.user-details');
const profileMenu = document.getElementById('profile-menu');
let profileName = 'account';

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

document.querySelector('.mode').addEventListener('click', () => {
    const theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    localStorage.setItem('super-admin-theme', theme);
    setTheme(theme);
});
setTheme(localStorage.getItem('super-admin-theme') === 'dark' ? 'dark' : 'light');

async function loadCurrentUser() {
    if (!localStorage.getItem('reflite_token')) {
        clearSessionAndRedirect();
        return false;
    }

    try {
        const response = await authenticatedFetch(`${API_BASE_URL}/auth/me`);
        const data = await response.json();

        if (response.status === 401 || response.status === 404) {
            clearSessionAndRedirect();
            return false;
        }
        if (!response.ok) throw new Error(data.message || 'Unable to load your profile.');
        if (!data.user || data.user.role !== 'super_admin' || !data.user.name || !data.user.email) {
            clearSessionAndRedirect();
            return false;
        }

        profileName = data.user.name || data.user.email;
        const role = String(data.user.role).replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
        document.querySelectorAll('.user-information .name').forEach((element) => {
            element.textContent = profileName;
        });
        document.querySelectorAll('.user-information .role').forEach((element) => {
            element.textContent = role;
        });
        profileMenu.querySelector('.user-information .email').textContent = data.user.email;
        profileTrigger.setAttribute('aria-label', `Open profile menu for ${profileName}`);
        localStorage.setItem('reflite_user', JSON.stringify(data.user));
        return true;
    } catch (error) {
        console.error('Failed to load hotel management profile:', error);
        showPageError(error.message || 'Unable to load your profile.');
        return false;
    }
}

function showPageError(message) {
    hotelPageMessage.textContent = message;
    hotelPageMessage.classList.remove('hotel-page-message-success');
    hotelPageMessage.hidden = false;
}

function showPageSuccess(message) {
    hotelPageMessage.textContent = message;
    hotelPageMessage.classList.add('hotel-page-message-success');
    hotelPageMessage.hidden = false;
}

function clearPageError() {
    hotelPageMessage.hidden = true;
    hotelPageMessage.textContent = '';
    hotelPageMessage.classList.remove('hotel-page-message-success');
}

function createTextElement(tagName, className, text) {
    const element = document.createElement(tagName);
    if (className) element.className = className;
    element.textContent = text;
    return element;
}

function createHotelLogo(hotel, className = 'hotel-property-logo') {
    const isDataImage = typeof hotel.logo === 'string' &&
        /^data:image\/(png|jpeg|webp);base64,/.test(hotel.logo);
    if (isDataImage) {
        const image = document.createElement('img');
        image.className = className;
        image.src = hotel.logo;
        image.alt = `${hotel.hotel_name || 'Hotel'} logo`;
        return image;
    }

    const placeholder = document.createElement('span');
    placeholder.className = className;
    placeholder.setAttribute('aria-label', 'No hotel logo');
    placeholder.innerHTML = '<i class="fa-solid fa-hotel" aria-hidden="true"></i>';
    return placeholder;
}

function formatDate(value) {
    if (!value) return '—';
    const date = new Date(value);
    return Number.isNaN(date.getTime())
        ? '—'
        : new Intl.DateTimeFormat(undefined, {
            year: 'numeric',
            month: 'short',
            day: 'numeric',
            timeZone: 'UTC'
        }).format(date);
}

function createContactLink(label, href, icon) {
    const link = document.createElement('a');
    link.className = 'hotel-contact-link';
    link.href = href;
    if (href.startsWith('http:') || href.startsWith('https:')) {
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
    }
    const iconElement = document.createElement('i');
    iconElement.className = `fa-solid ${icon}`;
    iconElement.setAttribute('aria-hidden', 'true');
    link.append(iconElement, document.createTextNode(` ${label}`));
    return link;
}

function renderHotelRow(hotel) {
    const row = document.createElement('tr');

    const propertyCell = document.createElement('td');
    const property = document.createElement('div');
    property.className = 'hotel-property-cell';
    property.append(createHotelLogo(hotel));
    const propertyCopy = document.createElement('div');
    propertyCopy.append(
        createTextElement('span', 'hotel-property-name', hotel.hotel_name || 'Unnamed hotel'),
        createTextElement('span', 'hotel-property-id', `ID #${hotel.hotel_id}`)
    );
    property.append(propertyCopy);
    propertyCell.append(property);

    const locationCell = createTextElement('td', 'hotel-location-cell', hotel.location || 'Location not provided');
    locationCell.title = hotel.location || '';

    const contactCell = document.createElement('td');
    if (hotel.business_email) {
        contactCell.append(createContactLink(hotel.business_email, `mailto:${hotel.business_email}`, 'fa-envelope'));
    }
    if (hotel.hotel_phone_number) {
        contactCell.append(createContactLink(
            hotel.hotel_phone_number,
            `tel:${hotel.hotel_phone_number.replace(/[^\d+]/g, '')}`,
            'fa-phone'
        ));
    }
    if (!hotel.business_email && !hotel.hotel_phone_number) {
        contactCell.append(createTextElement('span', 'hotel-contact-link', 'No contact details'));
    }

    const roomCell = createTextElement(
        'td',
        'hotel-count-cell',
        numberFormatter.format(Number(hotel.room_count) || 0)
    );
    const reservationCell = createTextElement(
        'td',
        'hotel-count-cell',
        numberFormatter.format(Number(hotel.reservation_count) || 0)
    );
    const createdCell = createTextElement('td', 'hotel-created-cell', formatDate(hotel.created_at));
    const actionCell = document.createElement('td');
    const viewButton = document.createElement('button');
    viewButton.className = 'hotel-view-button';
    viewButton.type = 'button';
    viewButton.dataset.hotelId = hotel.hotel_id;
    viewButton.setAttribute('aria-label', `View details for ${hotel.hotel_name || 'hotel'}`);
    viewButton.innerHTML = '<i class="fa-regular fa-eye" aria-hidden="true"></i> Details';
    const editButton = document.createElement('button');
    editButton.className = 'hotel-edit-button';
    editButton.type = 'button';
    editButton.dataset.hotelId = hotel.hotel_id;
    editButton.setAttribute('aria-label', `Edit ${hotel.hotel_name || 'hotel'}`);
    editButton.innerHTML = '<i class="fa-solid fa-pen" aria-hidden="true"></i> Edit';
    const deleteButton = document.createElement('button');
    deleteButton.className = 'hotel-delete-button';
    deleteButton.type = 'button';
    deleteButton.dataset.hotelId = hotel.hotel_id;
    deleteButton.setAttribute('aria-label', `Delete ${hotel.hotel_name || 'hotel'}`);
    deleteButton.innerHTML = '<i class="fa-regular fa-trash-can" aria-hidden="true"></i> Delete';
    actionCell.className = 'hotel-actions-cell';
    const actions = document.createElement('div');
    actions.className = 'hotel-row-actions';
    actions.append(viewButton, editButton, deleteButton);
    actionCell.append(actions);

    row.append(propertyCell, locationCell, contactCell, roomCell, reservationCell, createdCell, actionCell);
    return row;
}

function getVisibleHotels() {
    const query = hotelSearch.value.trim().toLocaleLowerCase();
    const filteredHotels = hotels.filter((hotel) => [
        hotel.hotel_name,
        hotel.location,
        hotel.business_email,
        hotel.hotel_phone_number,
        hotel.website,
        hotel.hotel_id
    ].some((value) => String(value || '').toLocaleLowerCase().includes(query)));

    return filteredHotels.sort((a, b) => {
        if (hotelSort.value === 'name') {
            return String(a.hotel_name || '').localeCompare(String(b.hotel_name || ''));
        }
        if (hotelSort.value === 'rooms') {
            return (Number(b.room_count) || 0) - (Number(a.room_count) || 0);
        }
        if (hotelSort.value === 'reservations') {
            return (Number(b.reservation_count) || 0) - (Number(a.reservation_count) || 0);
        }
        return new Date(b.created_at || 0) - new Date(a.created_at || 0);
    });
}

function updatePortfolioStats() {
    const roomTotal = hotels.reduce((sum, hotel) => sum + (Number(hotel.room_count) || 0), 0);
    const reservationTotal = hotels.reduce((sum, hotel) => sum + (Number(hotel.reservation_count) || 0), 0);
    const contactTotal = hotels.filter((hotel) => hotel.business_email && hotel.hotel_phone_number).length;

    document.getElementById('hotel-total').textContent = numberFormatter.format(hotels.length);
    document.getElementById('room-total').textContent = numberFormatter.format(roomTotal);
    document.getElementById('reservation-total').textContent = numberFormatter.format(reservationTotal);
    document.getElementById('contact-total').textContent = numberFormatter.format(contactTotal);
}

const svgNamespace = 'http://www.w3.org/2000/svg';

function createChartSvgElement(tagName, attributes = {}) {
    const element = document.createElementNS(svgNamespace, tagName);
    Object.entries(attributes).forEach(([name, value]) => {
        element.setAttribute(name, String(value));
    });
    return element;
}

function renderHotelRankingChart(list, metric, label) {
    list.replaceChildren();
    const rankedHotels = hotels
        .map((hotel) => {
            const value = Number(hotel[metric]);
            if (!Number.isFinite(value) || value < 0) {
                throw new Error(`The hotel ${label} chart contains invalid data.`);
            }
            return {
                name: String(hotel.hotel_name || 'Unnamed hotel'),
                value
            };
        })
        .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name))
        .slice(0, 5);

    if (!rankedHotels.length) {
        const empty = createTextElement('li', 'hotel-chart-empty', 'No hotel data is available yet.');
        empty.setAttribute('role', 'listitem');
        list.append(empty);
        return;
    }

    const maximum = Math.max(...rankedHotels.map((hotel) => hotel.value), 1);
    rankedHotels.forEach((hotel) => {
        const row = document.createElement('li');
        row.className = 'hotel-ranking-row';
        row.setAttribute('aria-label', `${hotel.name}: ${numberFormatter.format(hotel.value)} ${label}`);
        const name = createTextElement('span', 'hotel-ranking-name', hotel.name);
        name.title = hotel.name;
        const track = document.createElement('span');
        track.className = 'hotel-ranking-track';
        track.setAttribute('aria-hidden', 'true');
        const bar = document.createElement('span');
        bar.className = 'hotel-ranking-bar';
        bar.style.width = `${(hotel.value / maximum) * 100}%`;
        track.append(bar);
        const value = createTextElement('strong', '', numberFormatter.format(hotel.value));
        row.append(name, track, value);
        list.append(row);
    });
}

function renderHotelPerformanceCharts() {
    renderHotelRankingChart(
        document.getElementById('hotel-reservation-chart'),
        'reservation_count',
        'reservations'
    );
    renderHotelRankingChart(
        document.getElementById('hotel-room-chart'),
        'room_count',
        'rooms'
    );
}

function renderReservationTrend(monthlyTrend) {
    const svg = document.querySelector('.hotel-trend-chart');
    const grid = svg.querySelector('.hotel-trend-grid');
    const labels = svg.querySelector('.hotel-trend-labels');
    const area = svg.querySelector('.hotel-trend-area');
    const line = svg.querySelector('.hotel-trend-line');
    const points = svg.querySelector('.hotel-trend-points');
    const chartData = monthlyTrend.map((row) => {
        const count = Number(row.reservations_count);
        if (!Number.isFinite(count) || count < 0 || !row.month) {
            throw new Error('The monthly reservation chart contains invalid data.');
        }
        return { month: String(row.month), count };
    });
    const left = 54;
    const right = 584;
    const top = 18;
    const bottom = 176;
    const maximum = Math.max(...chartData.map((item) => item.count), 1);
    const step = Math.ceil(maximum / 4) || 1;
    const chartMaximum = step * 4;
    grid.replaceChildren();
    labels.replaceChildren();
    points.replaceChildren();

    for (let tick = 0; tick <= 4; tick += 1) {
        const y = bottom - (tick / 4) * (bottom - top);
        grid.append(createChartSvgElement('line', { x1: left, y1: y, x2: right, y2: y }));
        const label = createChartSvgElement('text', {
            x: left - 9,
            y: y + 4,
            'text-anchor': 'end'
        });
        label.textContent = numberFormatter.format(step * (4 - tick));
        labels.append(label);
    }

    const xPositions = chartData.map((_, index) =>
        chartData.length === 1
            ? (left + right) / 2
            : left + (index * (right - left)) / (chartData.length - 1)
    );
    const coordinates = chartData.map((item, index) => {
        const x = xPositions[index];
        const y = bottom - (item.count / chartMaximum) * (bottom - top);
        const monthLabel = createChartSvgElement('text', {
            x,
            y: bottom + 24,
            'text-anchor': 'middle'
        });
        monthLabel.textContent = item.month;
        labels.append(monthLabel);
        const point = createChartSvgElement('circle', { cx: x, cy: y, r: 4 });
        const pointTitle = createChartSvgElement('title');
        pointTitle.textContent = `${item.month}: ${numberFormatter.format(item.count)} reservations`;
        point.append(pointTitle);
        points.append(point);
        return { x, y };
    });

    if (!coordinates.length) {
        area.setAttribute('d', '');
        line.setAttribute('d', '');
        svg.querySelector('#hotel-trend-description').textContent = 'No monthly reservation data is available.';
        return;
    }

    const linePath = coordinates.map((point, index) =>
        `${index === 0 ? 'M' : 'L'}${point.x} ${point.y}`
    ).join(' ');
    line.setAttribute('d', linePath);
    area.setAttribute(
        'd',
        `${linePath} L${coordinates.at(-1).x} ${bottom} L${coordinates[0].x} ${bottom} Z`
    );
    svg.querySelector('#hotel-trend-description').textContent =
        `Monthly reservations: ${chartData.map((item) => `${item.month}: ${numberFormatter.format(item.count)}`).join(', ')}.`;
}

async function loadReservationTrend() {
    hotelChartMessage.hidden = true;
    try {
        const response = await authenticatedFetch(`${API_BASE_URL}/super-admin/overview`);
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || 'Unable to load reservation trend.');
        if (!Array.isArray(data.monthlyTrend)) {
            throw new Error('The monthly reservation trend response is invalid.');
        }
        renderReservationTrend(data.monthlyTrend);
    } catch (error) {
        console.error('Failed to load hotel reservation trend:', error);
        hotelChartMessage.textContent = error.message || 'Unable to load the reservation trend.';
        hotelChartMessage.hidden = false;
        renderReservationTrend([]);
    }
}

function renderHotels() {
    const visibleHotels = getVisibleHotels();
    hotelTableBody.replaceChildren();
    document.getElementById('hotel-results-count').textContent =
        `Showing ${numberFormatter.format(visibleHotels.length)} of ${numberFormatter.format(hotels.length)} properties`;

    if (!visibleHotels.length) {
        const row = document.createElement('tr');
        const cell = document.createElement('td');
        cell.className = 'hotel-table-state hotel-empty-state';
        cell.colSpan = 7;
        const icon = document.createElement('i');
        icon.className = 'fa-regular fa-building';
        icon.setAttribute('aria-hidden', 'true');
        const message = createTextElement(
            'span',
            '',
            hotels.length ? 'No properties match your search.' : 'No hotels have been registered yet.'
        );
        cell.append(icon, message);
        row.append(cell);
        hotelTableBody.append(row);
        return;
    }

    hotelTableBody.append(...visibleHotels.map(renderHotelRow));
}

function addDetailField(grid, label, value, href) {
    const field = document.createElement('div');
    field.className = 'hotel-detail-field';
    const term = createTextElement('dt', '', label);
    const description = document.createElement('dd');
    if (href) {
        const link = document.createElement('a');
        link.href = href;
        link.textContent = value || 'Not provided';
        if (href.startsWith('http:') || href.startsWith('https:')) {
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
        }
        description.append(link);
    } else {
        description.textContent = value || 'Not provided';
    }
    field.append(term, description);
    grid.append(field);
}

function openHotelDetails(hotel) {
    previouslyFocusedElement = document.activeElement;
    hotelDetailContent.replaceChildren();

    const identity = document.createElement('div');
    identity.className = 'hotel-detail-identity';
    identity.append(createHotelLogo(hotel));
    const identityCopy = document.createElement('div');
    identityCopy.append(
        createTextElement('h3', '', hotel.hotel_name || 'Unnamed hotel'),
        createTextElement('p', '', `Property ID #${hotel.hotel_id}`)
    );
    identity.append(identityCopy);

    const grid = document.createElement('dl');
    grid.className = 'hotel-detail-grid';
    addDetailField(grid, 'Location', hotel.location);
    addDetailField(grid, 'Business email', hotel.business_email, hotel.business_email ? `mailto:${hotel.business_email}` : null);
    addDetailField(
        grid,
        'Business phone',
        hotel.hotel_phone_number,
        hotel.hotel_phone_number ? `tel:${hotel.hotel_phone_number.replace(/[^\d+]/g, '')}` : null
    );
    addDetailField(grid, 'Website', hotel.website, isHttpUrl(hotel.website) ? hotel.website : null);
    addDetailField(grid, 'Rooms', numberFormatter.format(Number(hotel.room_count) || 0));
    addDetailField(grid, 'Reservations', numberFormatter.format(Number(hotel.reservation_count) || 0));
    addDetailField(grid, 'Date added', formatDate(hotel.created_at));
    hotelDetailContent.append(identity, grid);

    hotelDetailModal.hidden = false;
    document.body.style.overflow = 'hidden';
    hotelDetailModal.querySelector('.hotel-detail-close').focus();
}

function isHttpUrl(value) {
    try {
        return ['http:', 'https:'].includes(new URL(value).protocol);
    } catch {
        return false;
    }
}

function closeHotelDetails() {
    hotelDetailModal.hidden = true;
    document.body.style.overflow = '';
    if (previouslyFocusedElement) previouslyFocusedElement.focus();
}

function renderHotelRegistrations() {
    registrationResultsCount.textContent = `${numberFormatter.format(hotelRegistrations.length)} registration${hotelRegistrations.length === 1 ? '' : 's'} awaiting payment or approval`;
    if (!hotelRegistrations.length) {
        const row = document.createElement('tr');
        row.append(createTextElement('td', 'hotel-table-state', 'No new hotel registrations are awaiting review.'));
        row.firstElementChild.colSpan = 7;
        registrationTableBody.replaceChildren(row);
        return;
    }

    const rows = hotelRegistrations.map((registration) => {
        const row = document.createElement('tr');
        const hotelCell = document.createElement('td');
        hotelCell.append(
            createTextElement('strong', '', registration.hotel_name),
            createTextElement('small', 'hotel-registration-subtext', registration.business_email)
        );
        const planCell = document.createElement('td');
        planCell.append(
            createTextElement('span', '', `${registration.plan_code} — ${currencyFormatter.format(Number(registration.amount) || 0)}`),
            createTextElement('small', 'hotel-registration-subtext', `Submitted ${formatDate(registration.created_at)}`)
        );
        const statusCell = document.createElement('td');
        const readableStatus = {
            payment_pending: 'Awaiting M-Pesa confirmation',
            payment_review: 'Payment requires manual review',
            approval_pending: 'M-Pesa confirmed; approval required',
            cash_verification_pending: 'Awaiting cash verification'
        }[registration.status] || registration.status.replaceAll('_', ' ');
        statusCell.append(
            createTextElement('span', `hotel-registration-status ${registration.status}`, readableStatus),
            ...(registration.result_description
                ? [createTextElement('small', 'hotel-registration-subtext', registration.result_description)]
                : [])
        );
        const actionCell = document.createElement('td');
        const actions = document.createElement('div');
        actions.className = 'hotel-registration-actions';
        if (registration.status === 'approval_pending' && registration.mpesa_receipt_number) {
            const approveButton = createTextElement('button', 'hotel-registration-approve', 'Approve payment & registration');
            approveButton.type = 'button';
            approveButton.dataset.registrationId = registration.registration_id;
            approveButton.dataset.paymentMethod = 'mpesa';
            approveButton.setAttribute('aria-label', `Approve payment and registration for ${registration.hotel_name}`);
            actions.append(approveButton);
        } else if (registration.status === 'cash_verification_pending' && registration.payment_method === 'cash') {
            const referenceInput = document.createElement('input');
            referenceInput.className = 'hotel-cash-reference';
            referenceInput.type = 'text';
            referenceInput.maxLength = 100;
            referenceInput.placeholder = 'External cash receipt/reference *';
            referenceInput.required = true;
            referenceInput.setAttribute('aria-label', `External cash receipt or reference for ${registration.hotel_name}`);
            const confirmCashButton = createTextElement(
                'button',
                'hotel-registration-approve hotel-registration-confirm-direct',
                'Confirm cash & generate receipt'
            );
            confirmCashButton.type = 'button';
            confirmCashButton.dataset.registrationId = registration.registration_id;
            confirmCashButton.dataset.paymentMethod = 'cash';
            confirmCashButton.setAttribute('aria-label', `Confirm cash payment and generate a receipt for ${registration.hotel_name}`);
            actions.append(referenceInput, confirmCashButton);
        }
        const editButton = createTextElement('button', 'hotel-registration-edit', 'Edit');
        editButton.type = 'button';
        editButton.dataset.registrationId = registration.registration_id;
        editButton.setAttribute('aria-label', `Edit ${registration.hotel_name} registration details`);
        editButton.innerHTML = '<i class="fa-solid fa-pen" aria-hidden="true"></i> Edit';
        const deleteButton = createTextElement('button', 'hotel-registration-delete', 'Delete');
        deleteButton.type = 'button';
        deleteButton.dataset.registrationId = registration.registration_id;
        deleteButton.setAttribute('aria-label', `Delete ${registration.hotel_name} registration`);
        deleteButton.innerHTML = '<i class="fa-regular fa-trash-can" aria-hidden="true"></i> Delete';
        if (registration.status !== 'cash_verification_pending') {
            deleteButton.disabled = true;
            deleteButton.title = 'Registrations with pending, under-review, or confirmed M-Pesa payments cannot be deleted.';
        }
        actions.append(editButton, deleteButton);
        actionCell.append(actions);
        row.append(
            hotelCell,
            createTextElement('td', '', registration.location),
            planCell,
            createTextElement('td', '', registration.payment_method === 'cash' ? 'Cash' : 'M-Pesa'),
            createTextElement(
                'td',
                '',
                registration.payment_method === 'cash'
                    ? (registration.cash_reference || 'Awaiting verification')
                    : `${registration.mpesa_phone_number || '—'}${registration.mpesa_receipt_number ? ` · ${registration.mpesa_receipt_number}` : ''}`
            ),
            statusCell,
            actionCell
        );
        return row;
    });
    registrationTableBody.replaceChildren(...rows);
}

function setRegistrationEditMessage(message, type = 'error') {
    editRegistrationMessage.textContent = message;
    editRegistrationMessage.classList.toggle('success', type === 'success');
    editRegistrationMessage.classList.toggle('error', type === 'error');
    editRegistrationMessage.hidden = false;
}

function openRegistrationEditor(registration, returnFocus) {
    editingRegistrationId = registration.registration_id;
    registrationEditReturnFocus = returnFocus;
    editRegistrationForm.reset();
    editRegistrationMessage.textContent = '';
    editRegistrationMessage.hidden = true;
    editRegistrationMessage.classList.remove('success', 'error');
    editRegistrationForm.elements.hotel_name.value = registration.hotel_name || '';
    editRegistrationForm.elements.location.value = registration.location || '';
    editRegistrationForm.elements.website.value = registration.website || '';
    editRegistrationForm.elements.business_email.value = registration.business_email || '';
    editRegistrationForm.elements.hotel_phone_number.value = registration.hotel_phone_number || '';
    editRegistrationModal.hidden = false;
    document.body.style.overflow = 'hidden';
    editRegistrationForm.elements.hotel_name.focus();
}

function closeRegistrationEditor() {
    editRegistrationModal.hidden = true;
    document.body.style.overflow = '';
    editingRegistrationId = null;
    const returnFocus = registrationEditReturnFocus;
    registrationEditReturnFocus = null;
    if (returnFocus?.isConnected) returnFocus.focus();
}

editRegistrationModal.querySelector('.action-modal-close').addEventListener('click', closeRegistrationEditor);
editRegistrationModal.querySelector('.action-cancel').addEventListener('click', closeRegistrationEditor);
editRegistrationModal.addEventListener('click', (event) => {
    if (event.target === editRegistrationModal) closeRegistrationEditor();
});
editRegistrationModal.querySelector('[role="dialog"]').addEventListener('keydown', (event) => {
    if (event.key !== 'Tab') return;
    const focusable = [...editRegistrationModal.querySelectorAll('input, button')]
        .filter((element) => !element.disabled && !element.closest('[hidden]'));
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

editRegistrationForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    editRegistrationMessage.hidden = true;
    if (!editingRegistrationId || !editRegistrationForm.reportValidity()) return;

    const logoFile = editRegistrationLogoInput.files[0];
    if (logoFile && !['image/png', 'image/jpeg', 'image/webp'].includes(logoFile.type)) {
        setRegistrationEditMessage('Choose a PNG, JPEG or WebP image.');
        return;
    }
    if (logoFile && logoFile.size > 1.5 * 1024 * 1024) {
        setRegistrationEditMessage('The logo must be 1.5 MB or smaller.');
        return;
    }

    editRegistrationSubmitButton.disabled = true;
    editRegistrationSubmitButton.textContent = 'Saving changes...';
    try {
        const payload = {
            hotel_name: editRegistrationForm.elements.hotel_name.value.trim(),
            location: editRegistrationForm.elements.location.value.trim(),
            website: editRegistrationForm.elements.website.value.trim(),
            business_email: editRegistrationForm.elements.business_email.value.trim(),
            hotel_phone_number: editRegistrationForm.elements.hotel_phone_number.value.trim()
        };
        if (logoFile) payload.logo = await readLogoAsDataUrl(logoFile);
        const response = await authenticatedFetch(
            `${API_BASE_URL}/super-admin/hotel-registrations/${encodeURIComponent(editingRegistrationId)}`,
            {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            }
        );
        const data = await readApiResponse(response);
        const refreshed = await loadHotelRegistrations();
        closeRegistrationEditor();
        if (refreshed) {
            showPageSuccess(data.message || 'Hotel registration details updated successfully.');
        } else {
            showPageError(`${data.message || 'Hotel registration details updated successfully.'} The table could not be refreshed.`);
        }
    } catch (error) {
        console.error('Hotel registration update failed:', error);
        setRegistrationEditMessage(error.message || 'Unable to update hotel registration.');
    } finally {
        editRegistrationSubmitButton.disabled = false;
        editRegistrationSubmitButton.textContent = 'Save changes';
    }
});

async function deleteHotelRegistration(registration, button) {
    const name = registration.hotel_name || 'this registration';
    if (!window.confirm(`Delete the registration for "${name}"? This removes the pending cash registration.`)) {
        return;
    }
    button.disabled = true;
    try {
        const response = await authenticatedFetch(
            `${API_BASE_URL}/super-admin/hotel-registrations/${encodeURIComponent(registration.registration_id)}`,
            { method: 'DELETE' }
        );
        const data = await readApiResponse(response);
        if (await loadHotelRegistrations()) {
            showPageSuccess(data.message || 'Hotel registration deleted successfully.');
        } else {
            showPageError(`${data.message || 'Hotel registration deleted successfully.'} The table could not be refreshed.`);
        }
    } catch (error) {
        console.error('Hotel registration deletion failed:', error);
        showPageError(error.message || 'Unable to delete hotel registration.');
        button.disabled = false;
    }
}

function openSubscriptionReceipt(receipt) {
    if (!receipt || !receipt.receipt_number) {
        throw new Error('The payment was confirmed, but the receipt details were not returned.');
    }

    document.getElementById('subscription-receipt-number').textContent = receipt.receipt_number;
    document.getElementById('subscription-receipt-hotel').textContent = receipt.hotel_name || '—';
    document.getElementById('subscription-receipt-plan').textContent = receipt.plan_code || '—';
    document.getElementById('subscription-receipt-amount').textContent =
        currencyFormatter.format(Number(receipt.amount) || 0);
    document.getElementById('subscription-receipt-method').textContent =
        receipt.payment_method === 'cash' ? 'Cash' : 'M-Pesa';
    document.getElementById('subscription-receipt-reference').textContent =
        receipt.external_reference || '—';
    document.getElementById('subscription-receipt-issued').textContent = formatDate(receipt.issued_at);
    subscriptionReceiptModal.hidden = false;
    document.body.style.overflow = 'hidden';
    subscriptionReceiptModal.querySelector('.hotel-receipt-print').focus();
}

function closeSubscriptionReceipt() {
    subscriptionReceiptModal.hidden = true;
    document.body.style.overflow = '';
}

subscriptionReceiptModal.querySelector('.hotel-receipt-close').addEventListener('click', closeSubscriptionReceipt);
subscriptionReceiptModal.querySelector('.hotel-receipt-close-secondary').addEventListener('click', closeSubscriptionReceipt);
subscriptionReceiptModal.querySelector('.hotel-receipt-print').addEventListener('click', () => window.print());
subscriptionReceiptModal.addEventListener('click', (event) => {
    if (event.target === subscriptionReceiptModal) closeSubscriptionReceipt();
});

async function loadHotelRegistrations() {
    registrationRefreshButton.disabled = true;
    registrationRefreshButton.querySelector('i').classList.add('fa-spin');
    try {
        const response = await authenticatedFetch(`${API_BASE_URL}/super-admin/hotel-registrations`);
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || 'Unable to load hotel registrations.');
        if (!Array.isArray(data.registrations)) throw new Error('The hotel registration response is invalid.');
        hotelRegistrations = data.registrations;
        renderHotelRegistrations();
        return true;
    } catch (error) {
        console.error('Failed to load hotel registrations:', error);
        registrationTableBody.replaceChildren();
        const row = document.createElement('tr');
        const cell = createTextElement('td', 'hotel-table-state', error.message || 'Unable to load hotel registrations.');
        cell.colSpan = 7;
        row.append(cell);
        registrationTableBody.append(row);
        return false;
    } finally {
        registrationRefreshButton.disabled = false;
        registrationRefreshButton.querySelector('i').classList.remove('fa-spin');
    }
}

async function loadHotels() {
    clearPageError();
    hotelRefreshButton.disabled = true;
    const refreshIcon = hotelRefreshButton.querySelector('i');
    refreshIcon.classList.add('fa-spin');

    try {
        const response = await authenticatedFetch(`${API_BASE_URL}/super-admin/hotels`);
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || 'Unable to load hotel portfolio.');
        if (!Array.isArray(data.hotels)) throw new Error('The hotel portfolio response is invalid.');

        hotels = data.hotels;
        updatePortfolioStats();
        renderHotelPerformanceCharts();
        renderHotels();
        return true;
    } catch (error) {
        console.error('Failed to load hotels:', error);
        showPageError(error.message || 'Unable to load hotel portfolio.');
        hotelTableBody.replaceChildren();
        const row = document.createElement('tr');
        const cell = createTextElement('td', 'hotel-table-state', 'Hotel data could not be loaded. Please try again.');
        cell.colSpan = 7;
        row.append(cell);
        hotelTableBody.append(row);
        return false;
    } finally {
        hotelRefreshButton.disabled = false;
        refreshIcon.classList.remove('fa-spin');
    }
}

function setAddHotelMessage(message, type = 'error') {
    addHotelMessage.textContent = message;
    addHotelMessage.classList.toggle('success', type === 'success');
    addHotelMessage.classList.toggle('error', type === 'error');
    addHotelMessage.hidden = false;
}

function updateHotelPaymentMethodFields() {
    const usesMpesa = hotelPaymentMethodInput.value === 'mpesa';
    const isEditing = Boolean(editingHotelId);
    hotelPaymentPhoneField.hidden = isEditing || !usesMpesa;
    hotelMpesaPhoneInput.disabled = isEditing || !usesMpesa;
    hotelMpesaPhoneInput.required = !isEditing && usesMpesa;
    if (!isEditing) {
        addHotelSubmitButton.textContent = usesMpesa
            ? 'Pay and submit registration'
            : 'Submit cash registration';
        addHotelDescription.textContent = usesMpesa
            ? 'An M-Pesa request is sent immediately. The hotel is added after payment confirmation and Super Admin approval.'
            : 'Cash must be received and verified by a Super Admin before the hotel is added.';
    }
    hotelPaymentMethodHint.textContent = usesMpesa
        ? 'An M-Pesa payment request will be sent immediately.'
        : 'Cash payment must be received and manually verified by a Super Admin before the hotel is added.';
}

hotelPaymentMethodInput.addEventListener('change', updateHotelPaymentMethodFields);

function openAddHotelModal(hotel = null, returnFocus = addHotelTrigger) {
    editingHotelId = hotel ? hotel.hotel_id : null;
    addHotelReturnFocus = returnFocus;
    addHotelForm.reset();
    addHotelMessage.hidden = true;
    addHotelMessage.textContent = '';
    addHotelTitle.textContent = hotel ? 'Edit hotel details' : 'Register a hotel';
    addHotelDescription.textContent = hotel
        ? 'Update this property’s profile and business contact details.'
        : 'Choose M-Pesa or cash. The hotel is created only after payment confirmation or cash verification and Super Admin approval.';
    addHotelSubmitButton.textContent = hotel ? 'Save changes' : 'Pay and submit registration';
    hotelLogoInput.required = !hotel;
    hotelPlanInput.disabled = Boolean(hotel);
    hotelPlanField.hidden = Boolean(hotel);
    hotelPaymentMethodField.hidden = Boolean(hotel);
    hotelPaymentMethodInput.disabled = Boolean(hotel);
    hotelLogoRequired.hidden = Boolean(hotel);
    hotelLogoHint.textContent = hotel
        ? 'Leave this blank to keep the current logo. PNG, JPEG or WebP; maximum file size 1.5 MB.'
        : 'PNG, JPEG or WebP; maximum file size 1.5 MB.';
    if (hotel) {
        addHotelForm.elements.hotel_name.value = hotel.hotel_name || '';
        addHotelForm.elements.location.value = hotel.location || '';
        addHotelForm.elements.website.value = hotel.website || '';
        addHotelForm.elements.business_email.value = hotel.business_email || '';
        addHotelForm.elements.hotel_phone_number.value = hotel.hotel_phone_number || '';
    }
    updateHotelPaymentMethodFields();
    addHotelModal.hidden = false;
    document.body.style.overflow = 'hidden';
    addHotelForm.querySelector('#new-hotel-name').focus();
}

function closeAddHotelModal() {
    addHotelModal.hidden = true;
    document.body.style.overflow = '';
    const returnFocus = addHotelReturnFocus;
    addHotelReturnFocus = null;
    if (returnFocus?.isConnected) returnFocus.focus();
    else addHotelTrigger.focus();
}

function readLogoAsDataUrl(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.addEventListener('load', () => {
            if (typeof reader.result !== 'string') {
                reject(new Error('Unable to read the selected logo.'));
                return;
            }
            resolve(reader.result);
        });
        reader.addEventListener('error', () => reject(new Error('Unable to read the selected logo.')));
        reader.readAsDataURL(file);
    });
}

function setAddHotelBusy(isBusy) {
    addHotelForm.querySelectorAll('button').forEach((button) => {
        button.disabled = isBusy;
    });
    addHotelSubmitButton.textContent = isBusy
        ? (editingHotelId ? 'Saving...' : hotelPaymentMethodInput.value === 'cash'
            ? 'Submitting cash registration...'
            : 'Requesting M-Pesa payment...')
        : (editingHotelId ? 'Save changes' : hotelPaymentMethodInput.value === 'cash'
            ? 'Submit cash registration'
            : 'Pay and submit registration');
}

addHotelTrigger.addEventListener('click', () => openAddHotelModal());
addHotelModal.querySelector('.action-modal-close').addEventListener('click', closeAddHotelModal);
addHotelModal.querySelector('.action-cancel').addEventListener('click', closeAddHotelModal);
addHotelModal.addEventListener('click', (event) => {
    if (event.target === addHotelModal) closeAddHotelModal();
});
addHotelModal.querySelector('[role="dialog"]').addEventListener('keydown', (event) => {
    if (event.key !== 'Tab') return;
    const focusable = [...addHotelModal.querySelectorAll('input, select, button')]
        .filter((element) => !element.disabled && !element.closest('[hidden]'));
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
addHotelForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    addHotelMessage.hidden = true;

    if (!addHotelForm.reportValidity()) return;

    const logoFile = hotelLogoInput.files[0];
    if (!editingHotelId && !logoFile) {
        setAddHotelMessage('Please choose a hotel logo.');
        return;
    }
    if (logoFile && !['image/png', 'image/jpeg', 'image/webp'].includes(logoFile.type)) {
        setAddHotelMessage('Choose a PNG, JPEG or WebP image.');
        return;
    }
    if (logoFile && logoFile.size > 1.5 * 1024 * 1024) {
        setAddHotelMessage('The logo must be 1.5 MB or smaller.');
        return;
    }

    const isEditing = Boolean(editingHotelId);
    setAddHotelBusy(true);
    try {
        const logo = logoFile ? await readLogoAsDataUrl(logoFile) : undefined;
        const payload = {
            hotel_name: addHotelForm.elements.hotel_name.value.trim(),
            location: addHotelForm.elements.location.value.trim(),
            website: addHotelForm.elements.website.value.trim(),
            business_email: addHotelForm.elements.business_email.value.trim(),
            hotel_phone_number: addHotelForm.elements.hotel_phone_number.value.trim()
        };
        if (!isEditing) {
            payload.plan_code = hotelPlanInput.value;
            payload.payment_method = hotelPaymentMethodInput.value;
            if (hotelPaymentMethodInput.value === 'mpesa') {
                payload.mpesa_phone_number = hotelMpesaPhoneInput.value.trim();
            }
        }
        if (logo) payload.logo = logo;
        const response = await authenticatedFetch(
            editingHotelId
                ? `${API_BASE_URL}/super-admin/hotels/${encodeURIComponent(editingHotelId)}`
                : `${API_BASE_URL}/super-admin/hotels`,
            {
            method: editingHotelId ? 'PUT' : 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(payload)
        });

        const data = await readApiResponse(response);

        if (!isEditing) {
            addHotelForm.reset();
            updateHotelPaymentMethodFields();
            editingHotelId = null;
            hotelSearch.value = '';
            hotelSort.value = 'newest';
        }
        const successMessage = data.message ||
            (isEditing ? 'Hotel details updated successfully.' : 'Registration submitted and awaiting payment verification and Super Admin approval.');
        if (isEditing && await loadHotels()) {
            setAddHotelMessage(successMessage, 'success');
        } else if (!isEditing && await loadHotelRegistrations()) {
            setAddHotelMessage(successMessage, 'success');
        } else {
            setAddHotelMessage(`${successMessage} The list could not be refreshed; use Refresh to try again.`, 'success');
        }
    } catch (error) {
        console.error(editingHotelId ? 'Hotel update failed:' : 'Hotel registration failed:', error);
        setAddHotelMessage(error.message || 'Unable to connect to the hotel server.');
    } finally {
        setAddHotelBusy(false);
    }
});

async function readApiResponse(response) {
    const responseText = await response.text();
    let data;
    try {
        data = responseText ? JSON.parse(responseText) : {};
    } catch {
        throw new Error(`The server returned an unexpected response (HTTP ${response.status}). Restart the API server and try again.`);
    }
    if (!response.ok) throw new Error(data.message || `The request failed (HTTP ${response.status}).`);
    return data;
}

async function deleteHotel(hotel, button) {
    const name = hotel.hotel_name || 'this hotel';
    if (!window.confirm(`Delete "${name}"? Hotels with linked users, rooms, or reservations cannot be deleted.`)) {
        return;
    }

    button.disabled = true;
    try {
        const response = await authenticatedFetch(
            `${API_BASE_URL}/super-admin/hotels/${encodeURIComponent(hotel.hotel_id)}`,
            {
                method: 'DELETE',
                headers: { Authorization: `******` }
            }
        );
        const data = await readApiResponse(response);
        if (await loadHotels()) showPageSuccess(data.message || 'Hotel deleted successfully.');
    } catch (error) {
        console.error('Hotel deletion failed:', error);
        showPageError(error.message || 'Unable to delete this hotel.');
    } finally {
        button.disabled = false;
    }
}

hotelSearch.addEventListener('input', renderHotels);
hotelSort.addEventListener('change', renderHotels);
hotelRefreshButton.addEventListener('click', () => {
    loadHotels();
    loadReservationTrend();
});
registrationRefreshButton.addEventListener('click', loadHotelRegistrations);
registrationTableBody.addEventListener('click', async (event) => {
    const button = event.target.closest('button[data-registration-id]');
    if (!button || button.disabled) return;
    const registration = hotelRegistrations.find(
        (item) => String(item.registration_id) === button.dataset.registrationId
    );
    if (!registration) return;
    if (button.classList.contains('hotel-registration-edit')) {
        openRegistrationEditor(registration, button);
        return;
    }
    if (button.classList.contains('hotel-registration-delete')) {
        await deleteHotelRegistration(registration, button);
        return;
    }

    const isCashPayment = button.dataset.paymentMethod === 'cash';
    const isDirectCashConfirmation = button.classList.contains('hotel-registration-confirm-direct');
    const cashReferenceInput = isCashPayment
        ? button.parentElement.querySelector('.hotel-cash-reference')
        : null;
    if (isDirectCashConfirmation && !cashReferenceInput.checkValidity()) {
        cashReferenceInput.reportValidity();
        return;
    }
    const confirmation = isCashPayment
        ? `Confirm that the full ${currencyFormatter.format(Number(registration.amount) || 0)} cash payment has been received and generate a receipt for ${registration.hotel_name}?`
        : 'Confirm that the M-Pesa receipt is valid and approve this hotel registration?';
    if (!window.confirm(confirmation)) return;

    button.disabled = true;
    try {
        const requestBody = isCashPayment
            ? { cash_reference: cashReferenceInput.value.trim() }
            : {};
        const response = await authenticatedFetch(
            `${API_BASE_URL}/super-admin/hotel-registrations/${encodeURIComponent(button.dataset.registrationId)}/${isDirectCashConfirmation ? 'confirm-cash' : 'approve'}`,
            {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(requestBody)
            }
        );
        const data = await readApiResponse(response);
        await Promise.all([loadHotelRegistrations(), loadHotels()]);
        showPageSuccess(data.message || 'Payment and hotel registration approved.');
        if (data.receipt) openSubscriptionReceipt(data.receipt);
    } catch (error) {
        console.error(isCashPayment ? 'Direct hotel payment confirmation failed:' : 'Hotel registration approval failed:', error);
        showPageError(error.message || 'Unable to confirm hotel subscription payment.');
        button.disabled = false;
    }
});
hotelTableBody.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-hotel-id]');
    if (!button) return;
    const hotel = hotels.find((item) => String(item.hotel_id) === button.dataset.hotelId);
    if (!hotel) return;
    if (button.classList.contains('hotel-view-button')) {
        openHotelDetails(hotel);
    } else if (button.classList.contains('hotel-edit-button')) {
        openAddHotelModal(hotel, button);
    } else if (button.classList.contains('hotel-delete-button')) {
        deleteHotel(hotel, button);
    }
});
hotelDetailModal.querySelector('.hotel-detail-close').addEventListener('click', closeHotelDetails);
hotelDetailModal.addEventListener('click', (event) => {
    if (event.target === hotelDetailModal) closeHotelDetails();
});
hotelDetailModal.querySelector('[role="dialog"]').addEventListener('keydown', (event) => {
    if (event.key !== 'Tab') return;
    const focusable = [...hotelDetailModal.querySelectorAll('button, a[href]')]
        .filter((element) => !element.closest('[hidden]'));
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
document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (!subscriptionReceiptModal.hidden) closeSubscriptionReceipt();
    else if (!editRegistrationModal.hidden) closeRegistrationEditor();
    else if (!addHotelModal.hidden) closeAddHotelModal();
    else if (!hotelDetailModal.hidden) closeHotelDetails();
});

function logout(event) {
    event.preventDefault();
    localStorage.removeItem('reflite_token');
    localStorage.removeItem('reflite_user');
    window.location.replace('../LOG-IN%20PAGE/log-in_page.html');
}

document.querySelector('.log-out').addEventListener('click', logout);
document.getElementById('sidebar-logout').addEventListener('click', logout);

async function initializeHotelManagement() {
    if (await loadCurrentUser()) {
        await Promise.all([loadHotels(), loadReservationTrend(), loadHotelRegistrations()]);
    }
}

initializeHotelManagement();
