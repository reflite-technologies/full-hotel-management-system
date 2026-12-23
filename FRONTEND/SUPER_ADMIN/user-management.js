const API_BASE_URL = ['localhost', '127.0.0.1'].includes(window.location.hostname) &&
    window.location.port !== '5000'
    ? `http://${window.location.hostname}:5000/api`
    : '/api';
const userTableBody = document.getElementById('user-table-body');
const userPageMessage = document.querySelector('.user-page-message');
const userSearch = document.getElementById('user-search');
const userRoleFilter = document.getElementById('user-role-filter');
const userHotelFilter = document.getElementById('user-hotel-filter');
const userPageSize = document.getElementById('user-page-size');
const userRefreshButton = document.getElementById('refresh-users');
const userDonutSegments = document.querySelector('.user-donut-segments');
const userDonutLegend = document.getElementById('user-donut-legend');
const userHotelBars = document.getElementById('user-hotel-bars');
const addUserTrigger = document.getElementById('open-add-user');
const addUserModal = document.getElementById('add-user-modal');
const addUserForm = document.getElementById('add-user-form');
const addUserMessage = addUserForm.querySelector('.action-form-message');
const addUserSubmitButton = addUserForm.querySelector('[type="submit"]');
const addUserHotel = document.getElementById('new-user-hotel');
const addUserRole = document.getElementById('new-user-role');
const editUserModal = document.getElementById('edit-user-modal');
const editUserForm = document.getElementById('edit-user-form');
const editUserMessage = editUserForm.querySelector('.action-form-message');
const editUserSubmitButton = editUserForm.querySelector('[type="submit"]');
const editUserHotel = document.getElementById('edit-user-hotel');
const viewUserModal = document.getElementById('view-user-modal');
const userDetailGrid = document.getElementById('user-detail-grid');
const numberFormatter = new Intl.NumberFormat();
let users = [];
let hotels = [];
let currentPage = 1;
let previouslyFocusedElement = null;
let editUserReturnFocus = null;
let viewUserReturnFocus = null;
let editingUserId = null;
let profileName = 'account';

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
        const role = String(data.user.role)
            .replaceAll('_', ' ')
            .replace(/\b\w/g, (letter) => letter.toUpperCase());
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
        console.error('Failed to load user-management profile:', error);
        showPageError(error.message || 'Unable to load your profile.');
        return false;
    }
}

function showPageError(message) {
    userPageMessage.textContent = message;
    userPageMessage.classList.remove('user-page-message-success');
    userPageMessage.hidden = false;
}

function showPageSuccess(message) {
    userPageMessage.textContent = message;
    userPageMessage.classList.add('user-page-message-success');
    userPageMessage.hidden = false;
}

function clearPageError() {
    userPageMessage.textContent = '';
    userPageMessage.classList.remove('user-page-message-success');
    userPageMessage.hidden = true;
}

function createTextElement(tagName, className, text) {
    const element = document.createElement(tagName);
    if (className) element.className = className;
    element.textContent = text;
    return element;
}

function formatRole(role) {
    return String(role || 'unknown')
        .replaceAll('_', ' ')
        .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatDate(value) {
    if (!value) return '—';
    const date = new Date(value);
    return Number.isNaN(date.getTime())
        ? '—'
        : new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric' }).format(date);
}

function updateUserStats() {
    const administrators = users.filter((user) =>
        ['super_admin', 'admin', 'hotel_admin'].includes(user.role)
    ).length;
    const staff = users.filter((user) => user.role === 'staff').length;
    const guests = users.filter((user) => user.role === 'guest').length;
    document.getElementById('user-total').textContent = numberFormatter.format(users.length);
    document.getElementById('admin-total').textContent = numberFormatter.format(administrators);
    document.getElementById('staff-total').textContent = numberFormatter.format(staff);
    document.getElementById('guest-total').textContent = numberFormatter.format(guests);
    renderUserHotelCharts();
}

const chartColors = ['#1685ee', '#10a87a', '#7650ed', '#e88719', '#e14d72', '#19a6b8', '#8a9b2d', '#9165cf'];
const donutCircumference = 2 * Math.PI * 52;

function getUserCountsByHotel() {
    const counts = new Map(
        hotels.map((hotel) => [
            String(hotel.hotel_id),
            { id: String(hotel.hotel_id), name: hotel.hotel_name || `Hotel #${hotel.hotel_id}`, count: 0 }
        ])
    );
    let unassigned = 0;

    users.forEach((user) => {
        if (user.hotel_id === null || user.hotel_id === undefined || user.hotel_id === '') {
            unassigned += 1;
            return;
        }
        const id = String(user.hotel_id);
        if (!counts.has(id)) {
            counts.set(id, {
                id,
                name: user.hotel_name || `Hotel #${id}`,
                count: 0
            });
        }
        counts.get(id).count += 1;
    });

    const hotelCounts = [...counts.values()].sort((a, b) =>
        b.count - a.count || a.name.localeCompare(b.name)
    );
    return {
        hotels: hotelCounts,
        all: [...hotelCounts, { id: 'unassigned', name: 'No hotel assigned', count: unassigned }]
    };
}

function renderUserHotelCharts() {
    const distribution = getUserCountsByHotel();
    const totalUsers = users.length;
    const pieHotels = distribution.hotels.filter((item) => item.count > 0);
    const pieCategories = pieHotels.length > 6
        ? [
            ...pieHotels.slice(0, 6),
            {
                id: 'other',
                name: 'Other hotels',
                count: pieHotels.slice(6).reduce((sum, item) => sum + item.count, 0)
            }
        ]
        : pieHotels;
    const unassignedCount = distribution.all.find((item) => item.id === 'unassigned').count;
    if (unassignedCount > 0) {
        pieCategories.push({ id: 'unassigned', name: 'No hotel assigned', count: unassignedCount });
    }
    userDonutSegments.replaceChildren();
    userDonutLegend.replaceChildren();
    const donutDescription = document.getElementById('user-donut-description');
    const totalLabel = document.querySelector('.user-donut-total');
    totalLabel.textContent = numberFormatter.format(totalUsers);

    if (!totalUsers) {
        donutDescription.textContent = 'There are no user accounts to distribute by hotel.';
        userDonutLegend.append(createTextElement('li', 'user-chart-empty', 'No user data available yet.'));
    } else {
        let offset = 0;
        pieCategories.forEach((item, index) => {
            const segmentLength = (item.count / totalUsers) * donutCircumference;
            const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
            circle.setAttribute('class', 'user-donut-segment');
            circle.setAttribute('cx', '90');
            circle.setAttribute('cy', '90');
            circle.setAttribute('r', '52');
            circle.setAttribute('stroke', chartColors[index % chartColors.length]);
            circle.setAttribute('stroke-dasharray', `${segmentLength} ${donutCircumference - segmentLength}`);
            circle.setAttribute('stroke-dashoffset', String(-offset));
            const title = document.createElementNS('http://www.w3.org/2000/svg', 'title');
            title.textContent = `${item.name}: ${numberFormatter.format(item.count)} users`;
            circle.append(title);
            userDonutSegments.append(circle);
            offset += segmentLength;

            const legendItem = document.createElement('li');
            legendItem.className = 'user-donut-legend-item';
            const swatch = document.createElement('span');
            swatch.className = 'user-donut-swatch';
            swatch.style.backgroundColor = chartColors[index % chartColors.length];
            swatch.setAttribute('aria-hidden', 'true');
            const name = createTextElement('span', 'user-donut-category', item.name);
            name.title = item.name;
            const value = createTextElement(
                'strong',
                '',
                `${numberFormatter.format(item.count)} · ${Math.round((item.count / totalUsers) * 100)}%`
            );
            legendItem.append(swatch, name, value);
            userDonutLegend.append(legendItem);
        });
        donutDescription.textContent =
            `User accounts by hotel: ${pieCategories.map((item) => `${item.name}, ${item.count}`).join('; ')}. Total ${totalUsers} users.`;
    }

    userHotelBars.replaceChildren();
    const barCategories = [
        ...distribution.hotels,
        {
            id: 'unassigned',
            name: 'No hotel assigned',
            count: distribution.all.find((item) => item.id === 'unassigned').count
        }
    ];
    if (!barCategories.some((item) => item.count > 0)) {
        userHotelBars.append(createTextElement('li', 'user-chart-empty', 'No hotel assignments to display yet.'));
        return;
    }

    const maximum = Math.max(...barCategories.map((item) => item.count), 1);
    barCategories.forEach((item, index) => {
        const row = document.createElement('li');
        row.className = 'user-hotel-bar-row';
        row.setAttribute('aria-label', `${item.name}: ${numberFormatter.format(item.count)} users`);
        const name = createTextElement('span', 'user-hotel-bar-name', item.name);
        name.title = item.name;
        const track = document.createElement('span');
        track.className = 'user-hotel-bar-track';
        track.setAttribute('aria-hidden', 'true');
        const bar = document.createElement('span');
        bar.className = 'user-hotel-bar';
        bar.style.width = `${(item.count / maximum) * 100}%`;
        bar.style.backgroundColor = chartColors[index % chartColors.length];
        track.append(bar);
        const value = createTextElement('strong', '', numberFormatter.format(item.count));
        row.append(name, track, value);
        userHotelBars.append(row);
    });
}

function getVisibleUsers() {
    const query = userSearch.value.trim().toLocaleLowerCase();
    return users.filter((user) => {
        const matchesQuery = [
            user.user_id,
            user.name,
            user.email,
            user.phone,
            user.hotel_name
        ].some((value) => String(value || '').toLocaleLowerCase().includes(query));
        const matchesRole = !userRoleFilter.value || user.role === userRoleFilter.value;
        const matchesHotel = !userHotelFilter.value ||
            (userHotelFilter.value === 'unassigned'
                ? user.hotel_id === null || user.hotel_id === undefined || user.hotel_id === ''
                : String(user.hotel_id) === userHotelFilter.value);
        return matchesQuery && matchesRole && matchesHotel;
    }).sort((a, b) => Number(b.user_id) - Number(a.user_id));
}

function createUserRow(user) {
    const row = document.createElement('tr');
    const personCell = document.createElement('td');
    const person = document.createElement('div');
    person.className = 'user-person-cell';
    const avatar = createTextElement(
        'span',
        'user-avatar',
        String(user.name || '?').trim().charAt(0).toLocaleUpperCase() || '?'
    );
    avatar.setAttribute('aria-hidden', 'true');
    const identity = document.createElement('div');
    const name = createTextElement('span', 'user-person-name', user.name || 'Unnamed user');
    const id = createTextElement('span', 'user-person-id', `ID #${user.user_id ?? '—'}`);
    identity.append(name, id);
    person.append(avatar, identity);
    personCell.append(person);

    const contactCell = document.createElement('td');
    const email = document.createElement('a');
    email.className = 'user-email-link';
    email.href = `mailto:${user.email || ''}`;
    email.textContent = user.email || 'No email';
    contactCell.append(email);
    if (user.phone) {
        const phone = document.createElement('a');
        phone.className = 'user-contact-secondary';
        phone.href = `tel:${String(user.phone).replace(/[^\d+]/g, '')}`;
        phone.textContent = user.phone;
        contactCell.append(phone);
    }

    const roleCell = document.createElement('td');
    const role = createTextElement('span', `user-role-badge ${user.role || ''}`, formatRole(user.role));
    roleCell.append(role);
    const hotelCell = createTextElement('td', 'user-hotel-cell', user.hotel_name || 'No hotel assigned');
    const createdCell = createTextElement('td', 'user-created-cell', formatDate(user.created_at));
    const actionCell = document.createElement('td');
    actionCell.className = 'user-actions-cell';
    const actions = document.createElement('div');
    actions.className = 'user-row-actions';
    const addAction = (action, label, icon, extraClass = '') => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = `user-action-button ${extraClass}`.trim();
        button.dataset.userId = String(user.user_id);
        button.dataset.userAction = action;
        button.setAttribute('aria-label', `${label} ${user.name || 'user'}`);
        button.title = `${label}${user.role === 'super_admin' && action !== 'view' ? ' unavailable for super admins' : ''}`;
        const iconElement = document.createElement('i');
        iconElement.className = `fa-solid ${icon}`;
        iconElement.setAttribute('aria-hidden', 'true');
        button.append(iconElement);
        actions.append(button);
    };
    addAction('view', 'View', 'fa-eye');
    if (user.role !== 'super_admin') {
        addAction('edit', 'Edit', 'fa-pen-to-square');
        addAction('delete', 'Delete', 'fa-trash-can', 'delete');
    }
    actionCell.append(actions);
    row.append(personCell, contactCell, roleCell, hotelCell, createdCell, actionCell);
    return row;
}

function renderUsers() {
    const visibleUsers = getVisibleUsers();
    const pageSize = Number(userPageSize.value);
    const pageCount = Math.max(1, Math.ceil(visibleUsers.length / pageSize));
    currentPage = Math.min(currentPage, pageCount);
    const start = (currentPage - 1) * pageSize;
    const pageUsers = visibleUsers.slice(start, start + pageSize);
    userTableBody.replaceChildren();
    document.getElementById('user-results-count').textContent =
        `Showing ${visibleUsers.length ? start + 1 : 0}–${Math.min(start + pageSize, visibleUsers.length)} of ${numberFormatter.format(visibleUsers.length)} users`;
    document.getElementById('user-page-status').textContent =
        `Page ${currentPage} of ${pageCount}`;
    document.getElementById('user-previous-page').disabled = currentPage <= 1;
    document.getElementById('user-next-page').disabled = currentPage >= pageCount;

    if (!pageUsers.length) {
        const row = document.createElement('tr');
        const cell = document.createElement('td');
        cell.className = 'user-table-state user-empty-state';
        cell.colSpan = 6;
        const icon = document.createElement('i');
        icon.className = 'fa-regular fa-user';
        icon.setAttribute('aria-hidden', 'true');
        const message = createTextElement(
            'span',
            '',
            users.length ? 'No users match the selected search or filters.' : 'No user accounts have been created yet.'
        );
        cell.append(icon, message);
        row.append(cell);
        userTableBody.append(row);
        return;
    }

    userTableBody.append(...pageUsers.map(createUserRow));
}

async function readApiResponse(response) {
    const responseText = await response.text();
    let data;
    try {
        data = responseText ? JSON.parse(responseText) : {};
    } catch {
        throw new Error(`The server returned an unexpected response (HTTP ${response.status}).`);
    }
    if (!response.ok) throw new Error(data.message || `The request failed (HTTP ${response.status}).`);
    return data;
}

async function loadUsers() {
    clearPageError();
    userRefreshButton.disabled = true;
    userRefreshButton.querySelector('i').classList.add('fa-spin');
    try {
        const response = await authenticatedFetch(`${API_BASE_URL}/super-admin/users`);
        const data = await readApiResponse(response);
        if (!Array.isArray(data.users)) throw new Error('The user directory response is invalid.');
        users = data.users;
        currentPage = 1;
        updateUserStats();
        renderUsers();
        return true;
    } catch (error) {
        console.error('Failed to load user directory:', error);
        showPageError(error.message || 'Unable to load user accounts.');
        userTableBody.replaceChildren();
        const row = document.createElement('tr');
        row.append(createTextElement('td', 'user-table-state', 'User data could not be loaded. Please try again.'));
        row.firstElementChild.colSpan = 6;
        userTableBody.append(row);
        return false;
    } finally {
        userRefreshButton.disabled = false;
        userRefreshButton.querySelector('i').classList.remove('fa-spin');
    }
}

function renderHotelOptions(select, includeFilters = false) {
    const firstOption = select.querySelector('option');
    select.replaceChildren(firstOption);
    hotels.forEach((hotel) => {
        const option = document.createElement('option');
        option.value = hotel.hotel_id;
        option.textContent = hotel.hotel_name || `Hotel #${hotel.hotel_id}`;
        select.append(option);
    });
    if (includeFilters) {
        const unassigned = document.createElement('option');
        unassigned.value = 'unassigned';
        unassigned.textContent = 'No hotel assigned';
        select.append(unassigned);
    }
}

async function loadHotels() {
    const response = await authenticatedFetch(`${API_BASE_URL}/super-admin/hotels`);
    const data = await readApiResponse(response);
    if (!Array.isArray(data.hotels)) throw new Error('The hotel list response is invalid.');
    hotels = data.hotels;
    renderHotelOptions(addUserHotel);
    renderHotelOptions(userHotelFilter, true);
    renderHotelOptions(editUserHotel);
    renderUserHotelCharts();
}

function openUserDialog(modal, focusTarget, returnFocusSetter) {
    returnFocusSetter(document.activeElement);
    modal.hidden = false;
    document.body.style.overflow = 'hidden';
    focusTarget.focus();
}

function closeUserDialog(modal, getReturnFocus, clearReturnFocus) {
    modal.hidden = true;
    document.body.style.overflow = '';
    const returnFocus = getReturnFocus();
    clearReturnFocus();
    if (returnFocus?.isConnected) returnFocus.focus();
    else userSearch.focus();
}

function showUserDetails(user) {
    userDetailGrid.replaceChildren();
    const fields = [
        ['Full name', user.name || '—'],
        ['User ID', user.user_id ?? '—'],
        ['Email address', user.email || '—'],
        ['Phone', user.phone || '—'],
        ['Role', formatRole(user.role)],
        ['Assigned hotel', user.hotel_name || 'No hotel assigned'],
        ['Date created', formatDate(user.created_at)]
    ];
    fields.forEach(([label, value]) => {
        const field = document.createElement('div');
        field.className = 'user-detail-field';
        const term = createTextElement('dt', '', label);
        const description = createTextElement('dd', '', String(value));
        field.append(term, description);
        userDetailGrid.append(field);
    });
    document.getElementById('view-user-title').textContent = user.name || 'User details';
}

function openViewUserModal(user, trigger) {
    showUserDetails(user);
    openUserDialog(viewUserModal, viewUserModal.querySelector('.action-modal-close'), (element) => {
        viewUserReturnFocus = trigger;
    });
}

function closeViewUserModal() {
    closeUserDialog(viewUserModal, () => viewUserReturnFocus, () => {
        viewUserReturnFocus = null;
    });
}

function openEditUserModal(user, trigger) {
    editingUserId = user.user_id;
    editUserReturnFocus = trigger;
    editUserForm.reset();
    editUserMessage.hidden = true;
    editUserMessage.textContent = '';
    editUserForm.elements.name.value = user.name || '';
    editUserForm.elements.email.value = user.email || '';
    editUserForm.elements.phone.value = user.phone || '';
    editUserForm.elements.role.value = user.role || 'staff';
    editUserHotel.value = user.hotel_id === null || user.hotel_id === undefined ? '' : String(user.hotel_id);
    openUserDialog(editUserModal, editUserForm.elements.name, () => {});
}

function closeEditUserModal() {
    editingUserId = null;
    closeUserDialog(editUserModal, () => editUserReturnFocus, () => {
        editUserReturnFocus = null;
    });
}

function setAddUserMessage(message, type = 'error') {
    addUserMessage.textContent = message;
    addUserMessage.classList.toggle('success', type === 'success');
    addUserMessage.classList.toggle('error', type === 'error');
    addUserMessage.hidden = false;
}

function openAddUserModal() {
    previouslyFocusedElement = document.activeElement;
    addUserForm.reset();
    addUserMessage.hidden = true;
    addUserMessage.textContent = '';
    addUserModal.hidden = false;
    document.body.style.overflow = 'hidden';
    addUserForm.elements.name.focus();
}

function closeAddUserModal() {
    addUserModal.hidden = true;
    document.body.style.overflow = '';
    if (previouslyFocusedElement?.isConnected) previouslyFocusedElement.focus();
}

function setAddUserBusy(isBusy) {
    addUserForm.querySelectorAll('button').forEach((button) => {
        button.disabled = isBusy;
    });
    addUserSubmitButton.textContent = isBusy ? 'Creating user...' : 'Create user';
}

function updateHotelAssignmentAvailability() {
    const isSuperAdmin = addUserRole.value === 'super_admin';
    addUserHotel.disabled = isSuperAdmin;
    document.getElementById('user-hotel-hint').textContent = isSuperAdmin
        ? 'Super admin accounts are not assigned to a hotel.'
        : 'Choose a property for hotel-specific accounts.';
    if (isSuperAdmin) addUserHotel.value = '';
}

addUserTrigger.addEventListener('click', async () => {
    openAddUserModal();
    try {
        if (!hotels.length) await loadHotels();
    } catch (error) {
        console.error('Failed to load hotels for user form:', error);
        setAddUserMessage(error.message || 'Unable to load hotel assignments.');
    }
});
addUserModal.querySelector('.action-modal-close').addEventListener('click', closeAddUserModal);
addUserModal.querySelector('.action-cancel').addEventListener('click', closeAddUserModal);
addUserModal.addEventListener('click', (event) => {
    if (event.target === addUserModal) closeAddUserModal();
});
addUserRole.addEventListener('change', updateHotelAssignmentAvailability);
addUserModal.querySelector('[role="dialog"]').addEventListener('keydown', (event) => {
    if (event.key !== 'Tab') return;
    const focusable = [...addUserModal.querySelectorAll(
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
document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !addUserModal.hidden) closeAddUserModal();
});

addUserForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!addUserForm.reportValidity()) return;
    setAddUserBusy(true);
    addUserMessage.hidden = true;
    try {
        const formData = new FormData(addUserForm);
        const payload = {
            name: String(formData.get('name')).trim(),
            email: String(formData.get('email')).trim(),
            password: formData.get('password'),
            phone: String(formData.get('phone') || '').trim(),
            role: formData.get('role'),
            hotel_id: addUserRole.value === 'super_admin' ? '' : formData.get('hotel_id')
        };
        const response = await authenticatedFetch(`${API_BASE_URL}/super-admin/users`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        const data = await readApiResponse(response);
        addUserForm.reset();
        updateHotelAssignmentAvailability();
        const refreshed = await loadUsers();
        setAddUserMessage(
            refreshed
                ? (data.message || 'User created successfully.')
                : `${data.message || 'User created successfully.'} The user list could not be refreshed.`,
            'success'
        );
    } catch (error) {
        console.error('Failed to create user:', error);
        setAddUserMessage(error.message || 'Unable to create user.');
    } finally {
        setAddUserBusy(false);
    }
});

userSearch.addEventListener('input', () => {
    currentPage = 1;
    renderUsers();
});
userRoleFilter.addEventListener('change', () => {
    currentPage = 1;
    renderUsers();
});
userHotelFilter.addEventListener('change', () => {
    currentPage = 1;
    renderUsers();
});
userPageSize.addEventListener('change', () => {
    currentPage = 1;
    renderUsers();
});
document.getElementById('user-previous-page').addEventListener('click', () => {
    currentPage -= 1;
    renderUsers();
});
document.getElementById('user-next-page').addEventListener('click', () => {
    currentPage += 1;
    renderUsers();
});
userRefreshButton.addEventListener('click', async () => {
    await Promise.all([
        loadUsers(),
        loadHotels().catch((error) => {
            console.error('Failed to refresh hotel filters:', error);
            showPageError(error.message || 'Unable to refresh hotel filters.');
        })
    ]);
});

userTableBody.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-user-action][data-user-id]');
    if (!button) return;
    const user = users.find((item) => String(item.user_id) === button.dataset.userId);
    if (!user) return;

    if (button.dataset.userAction === 'view') {
        openViewUserModal(user, button);
    } else if (button.dataset.userAction === 'edit' && user.role !== 'super_admin') {
        openEditUserModal(user, button);
    } else if (button.dataset.userAction === 'delete' && user.role !== 'super_admin') {
        deleteUser(user, button);
    }
});

async function deleteUser(user, button) {
    const name = user.name || 'this user';
    if (!window.confirm(`Delete "${name}"? Users with linked reservations or hotel links cannot be deleted.`)) {
        return;
    }

    button.disabled = true;
    try {
        const response = await authenticatedFetch(
            `${API_BASE_URL}/super-admin/users/${encodeURIComponent(user.user_id)}`,
            { method: 'DELETE' }
        );
        const data = await readApiResponse(response);
        const refreshed = await loadUsers();
        if (refreshed) {
            showPageSuccess(data.message || 'User deleted successfully.');
            userSearch.focus();
        }
    } catch (error) {
        console.error('User deletion failed:', error);
        showPageError(error.message || 'Unable to delete this user.');
    } finally {
        button.disabled = false;
    }
}

editUserModal.querySelector('.action-modal-close').addEventListener('click', closeEditUserModal);
editUserModal.querySelector('.action-cancel').addEventListener('click', closeEditUserModal);
editUserModal.addEventListener('click', (event) => {
    if (event.target === editUserModal) closeEditUserModal();
});
editUserModal.querySelector('[role="dialog"]').addEventListener('keydown', (event) => {
    if (event.key !== 'Tab') return;
    const focusable = [...editUserModal.querySelectorAll(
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

viewUserModal.querySelector('.action-modal-close').addEventListener('click', closeViewUserModal);
viewUserModal.querySelector('.action-cancel').addEventListener('click', closeViewUserModal);
viewUserModal.addEventListener('click', (event) => {
    if (event.target === viewUserModal) closeViewUserModal();
});
viewUserModal.querySelector('[role="dialog"]').addEventListener('keydown', (event) => {
    if (event.key !== 'Tab') return;
    const focusable = [...viewUserModal.querySelectorAll('button:not([disabled])')];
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

editUserForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!editingUserId || !editUserForm.reportValidity()) return;
    setEditUserBusy(true);
    editUserMessage.hidden = true;
    try {
        const formData = new FormData(editUserForm);
        const payload = {
            name: String(formData.get('name')).trim(),
            email: String(formData.get('email')).trim(),
            phone: String(formData.get('phone') || '').trim(),
            role: formData.get('role'),
            hotel_id: formData.get('hotel_id')
        };
        const response = await authenticatedFetch(
            `${API_BASE_URL}/super-admin/users/${encodeURIComponent(editingUserId)}`,
            {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            }
        );
        const data = await readApiResponse(response);
        const refreshed = await loadUsers();
        if (refreshed) {
            showPageSuccess(data.message || 'User details updated successfully.');
            closeEditUserModal();
        } else {
            editUserMessage.textContent = `${data.message || 'User details updated successfully.'} The user list could not be refreshed.`;
            editUserMessage.classList.add('success');
            editUserMessage.hidden = false;
        }
    } catch (error) {
        console.error('User update failed:', error);
        editUserMessage.textContent = error.message || 'Unable to update user details.';
        editUserMessage.classList.remove('success');
        editUserMessage.classList.add('error');
        editUserMessage.hidden = false;
    } finally {
        setEditUserBusy(false);
    }
});

function logout(event) {
    event.preventDefault();
    localStorage.removeItem('reflite_token');
    localStorage.removeItem('reflite_user');
    window.location.replace('../LOG-IN%20PAGE/log-in_page.html');
}

document.querySelector('.log-out').addEventListener('click', logout);
document.getElementById('sidebar-logout').addEventListener('click', logout);

function setEditUserBusy(isBusy) {
    editUserForm.querySelectorAll('button').forEach((button) => {
        button.disabled = isBusy;
    });
    editUserSubmitButton.textContent = isBusy ? 'Saving...' : 'Save changes';
}

document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (!viewUserModal.hidden) closeViewUserModal();
    else if (!editUserModal.hidden) closeEditUserModal();
    else if (!addUserModal.hidden) closeAddUserModal();
});

async function initializeUserManagement() {
    if (!(await loadCurrentUser())) return;
    const results = await Promise.allSettled([loadUsers(), loadHotels()]);
    const hotelResult = results[1];
    if (hotelResult.status === 'rejected') {
        console.error('Failed to load hotel filters:', hotelResult.reason);
        showPageError(hotelResult.reason.message || 'Unable to load hotel filters.');
    }
}

updateHotelAssignmentAvailability();
initializeUserManagement();
