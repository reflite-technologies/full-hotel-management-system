const SETTINGS_API_BASE = ['localhost', '127.0.0.1'].includes(window.location.hostname) &&
    window.location.port !== '5000'
    ? `http://${window.location.hostname}:5000/api`
    : '/api';
const SETTINGS_LOGIN_URL = '../LOG-IN%20PAGE/log-in_page.html';
const profileForm = document.getElementById('profile-form');
const passwordForm = document.getElementById('password-form');
const settingsMessage = document.getElementById('settings-message');

function showSettingsMessage(message, isError = false) {
    settingsMessage.textContent = message;
    settingsMessage.hidden = !message;
    settingsMessage.classList.toggle('is-error', isError);
    settingsMessage.setAttribute('role', isError ? 'alert' : 'status');
    if (message) settingsMessage.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function redirectToLogin() {
    localStorage.removeItem('reflite_token');
    localStorage.removeItem('reflite_user');
    window.location.replace(SETTINGS_LOGIN_URL);
}

function getToken() {
    const token = localStorage.getItem('reflite_token');
    if (typeof token !== 'string' || !token.trim()) {
        redirectToLogin();
        throw new Error('Your session has expired. Sign in again.');
    }
    return token;
}

async function settingsRequest(path, options = {}) {
    const headers = new Headers(options.headers || {});
    headers.set('Authorization', `Bearer ${getToken()}`);
    if (options.body && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
    }

    const response = await fetch(`${SETTINGS_API_BASE}/super-admin/settings/${path}`, {
        ...options,
        headers
    });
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

function setButtonBusy(button, busy, busyText, defaultText) {
    button.disabled = busy;
    if (!button.dataset.defaultMarkup) button.dataset.defaultMarkup = button.innerHTML;
    button.setAttribute('aria-busy', String(busy));
    button.textContent = busy ? busyText : '';
    if (!busy) button.innerHTML = button.dataset.defaultMarkup;
}

function renderProfile(profile) {
    document.getElementById('profile-name').value = profile.name || '';
    document.getElementById('profile-email').value = profile.email || '';
    document.getElementById('profile-phone').value = profile.phone || '';
    document.getElementById('settings-account-name').textContent = profile.name || 'Super Admin';
    document.getElementById('settings-account-email').textContent = profile.email || '';
    document.querySelectorAll('.user-information .name').forEach((element) => {
        element.textContent = profile.name || profile.email || 'Super Admin';
    });
    const email = document.querySelector('#profile-menu .user-information .email');
    if (email) email.textContent = profile.email || '';
    let savedUser = {};
    try {
        savedUser = JSON.parse(localStorage.getItem('reflite_user') || '{}');
    } catch (error) {
        console.error('Unable to read the saved super-admin profile:', error);
    }
    localStorage.setItem('reflite_user', JSON.stringify({
        ...savedUser,
        id: profile.userId,
        name: profile.name,
        email: profile.email,
        role: profile.role
    }));
}

async function loadProfile() {
    const data = await settingsRequest('profile');
    if (!data.profile || data.profile.role !== 'super_admin') {
        throw new Error('The server returned an invalid super-admin profile.');
    }
    renderProfile(data.profile);
}

async function saveProfile(event) {
    event.preventDefault();
    if (!profileForm.reportValidity()) return;

    const submitButton = profileForm.querySelector('[type="submit"]');
    setButtonBusy(submitButton, true, 'Saving…', 'Save profile');
    showSettingsMessage('');
    try {
        const data = await settingsRequest('profile', {
            method: 'PUT',
            body: JSON.stringify({
                name: document.getElementById('profile-name').value,
                email: document.getElementById('profile-email').value,
                phone: document.getElementById('profile-phone').value
            })
        });
        if (!data.profile) throw new Error('The server did not return the updated profile.');
        renderProfile(data.profile);
        showSettingsMessage(data.message || 'Profile updated successfully.');
    } catch (error) {
        console.error('Unable to update super-admin profile:', error);
        showSettingsMessage(error.message || 'Unable to update your profile.', true);
    } finally {
        setButtonBusy(submitButton, false, '', 'Save profile');
    }
}

async function changePassword(event) {
    event.preventDefault();
    if (!passwordForm.reportValidity()) return;

    const currentPassword = document.getElementById('current-password').value;
    const newPassword = document.getElementById('new-password').value;
    const confirmPassword = document.getElementById('confirm-password').value;
    if (new TextEncoder().encode(newPassword).length > 72) {
        showSettingsMessage('The new password must be no more than 72 bytes.', true);
        return;
    }
    if (newPassword !== confirmPassword) {
        showSettingsMessage('The new password and confirmation do not match.', true);
        document.getElementById('confirm-password').focus();
        return;
    }

    const submitButton = passwordForm.querySelector('[type="submit"]');
    setButtonBusy(submitButton, true, 'Updating…', 'Update password');
    showSettingsMessage('');
    try {
        const data = await settingsRequest('password', {
            method: 'PUT',
            body: JSON.stringify({ currentPassword, newPassword })
        });
        passwordForm.reset();
        showSettingsMessage(data.message || 'Password changed successfully.');
    } catch (error) {
        console.error('Unable to change super-admin password:', error);
        showSettingsMessage(error.message || 'Unable to change your password.', true);
    } finally {
        setButtonBusy(submitButton, false, '', 'Update password');
    }
}

function setTheme(theme, persist = true) {
    const normalizedTheme = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.dataset.theme = normalizedTheme;
    document.documentElement.style.colorScheme = normalizedTheme;
    if (persist) localStorage.setItem('super-admin-theme', normalizedTheme);
    document.querySelectorAll('[data-theme-option]').forEach((button) => {
        button.setAttribute('aria-pressed', String(button.dataset.themeOption === normalizedTheme));
    });
    const themeButton = document.querySelector('.mode');
    themeButton.querySelector('i').className = normalizedTheme === 'dark'
        ? 'fa-regular fa-sun'
        : 'fa-regular fa-moon';
    themeButton.setAttribute(
        'aria-label',
        `Switch to ${normalizedTheme === 'dark' ? 'light' : 'dark'} mode`
    );
    themeButton.title = `Switch to ${normalizedTheme === 'dark' ? 'light' : 'dark'} mode`;
}

function initializePreferences() {
    setTheme(localStorage.getItem('super-admin-theme') === 'dark' ? 'dark' : 'light', false);
    const compactLayout = localStorage.getItem('super-admin-compact-layout') === 'true';
    document.documentElement.dataset.density = compactLayout ? 'compact' : 'comfortable';
    document.getElementById('compact-layout').checked = compactLayout;

    document.querySelectorAll('[data-theme-option]').forEach((button) => {
        button.addEventListener('click', () => setTheme(button.dataset.themeOption));
    });
    document.querySelector('.mode').addEventListener('click', () => {
        setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
    });
    document.getElementById('compact-layout').addEventListener('change', (event) => {
        const isCompact = event.target.checked;
        document.documentElement.dataset.density = isCompact ? 'compact' : 'comfortable';
        localStorage.setItem('super-admin-compact-layout', String(isCompact));
        showSettingsMessage(`Compact layout ${isCompact ? 'enabled' : 'disabled'}.`);
    });
}

function initializeProfileMenu() {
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
    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') toggleMenu(false);
    });
    document.querySelector('.log-out').addEventListener('click', redirectToLogin);
    document.getElementById('settings-logout').addEventListener('click', redirectToLogin);
}

document.addEventListener('DOMContentLoaded', async () => {
    if (!localStorage.getItem('reflite_token')) {
        redirectToLogin();
        return;
    }
    let user;
    try {
        user = JSON.parse(localStorage.getItem('reflite_user') || 'null');
    } catch (error) {
        console.error('Unable to read the saved super-admin profile:', error);
    }
    if (!user || user.role !== 'super_admin') {
        redirectToLogin();
        return;
    }

    initializePreferences();
    initializeProfileMenu();
    profileForm.addEventListener('submit', saveProfile);
    passwordForm.addEventListener('submit', changePassword);

    try {
        await loadProfile();
    } catch (error) {
        console.error('Unable to load super-admin settings:', error);
        showSettingsMessage(error.message || 'Unable to load your account settings.', true);
    }
});
