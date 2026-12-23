const API_BASE_URL = ['localhost', '127.0.0.1'].includes(window.location.hostname) &&
    window.location.port !== '5000'
    ? `http://${window.location.hostname}:5000/api`
    : '/api';
const forgotEl = document.getElementById('forgot-password');
const passwordEl = document.getElementById('password');
const showEl = document.getElementById('show-password');
const signupEl = document.getElementById('signup');
const loginButtonEl = document.getElementById('login-button');
const signupButtonEl = document.getElementById('create-account');
const LOGIN_FAILURES_PREFIX = 'reflite_login_failures:';

if (forgotEl) {
    forgotEl.addEventListener('click', (event) => {
        event.preventDefault();
        window.location.href = 'forgot-password.html';
    });
}

if (signupEl) {
    signupEl.addEventListener('click', (event) => {
        event.preventDefault();
        window.location.href = 'sign-in.html';
    });
}

function backLogin() {
    window.location.href = 'log-in_page.html';
}

if (showEl && passwordEl) {
    showEl.addEventListener('change', () => {
        passwordEl.type = showEl.checked ? 'text' : 'password';
    });
}

function showNotification(message, type) {
    let msgDiv = document.getElementById('notificationMessage');
    if (!msgDiv) {
        msgDiv = document.createElement('div');
        msgDiv.id = 'notificationMessage';
        msgDiv.setAttribute('role', 'alert');
        document.querySelector('.form').appendChild(msgDiv);
    }

    msgDiv.textContent = message;
    msgDiv.style.display = 'block';
    msgDiv.className = type === 'success' ? 'success-message' : 'error-message';
}

function hideNotification() {
    const msgDiv = document.getElementById('notificationMessage');
    if (msgDiv) msgDiv.style.display = 'none';
}

async function redirectAfterRepeatedLoginFailures(email) {
    const response = await fetch(`${API_BASE_URL}/auth/email-status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email })
    });
    const data = await response.json();
    if (!response.ok || typeof data.registered !== 'boolean') {
        throw new Error(data.message || 'Unable to verify this email address.');
    }

    const targetPage = data.registered ? 'forgot-password.html' : 'sign-in.html';
    const message = data.registered
        ? 'Too many unsuccessful attempts. Reset your password to continue.'
        : 'No account is registered with this email. Create an account to continue.';
    showNotification(message, 'error');
    window.setTimeout(() => {
        window.location.href = targetPage;
    }, 1200);
}

if (loginButtonEl) {
    loginButtonEl.addEventListener('click', async (event) => {
        event.preventDefault();

        const emailInput = document.getElementById('email');
        const email = emailInput.value.trim();
        const normalizedEmail = email.toLowerCase();
        const password = passwordEl.value;

        hideNotification();
        if (!emailInput.reportValidity() || !passwordEl.reportValidity()) return;

        try {
            const response = await fetch(`${API_BASE_URL}/auth/login`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ email, password })
            });
           const data = await response.json();

                if (response.ok) {
                    // Save JWT Token and user info to localStorage
                    sessionStorage.removeItem(`${LOGIN_FAILURES_PREFIX}${normalizedEmail}`);
                    localStorage.setItem('reflite_token', data.token);
                    localStorage.setItem('reflite_user', JSON.stringify(data.user));

                    showNotification('Login successful! Redirecting...', 'success');

                    // Route users based on their role
                    const role = data.user.role;
                    let targetPage = '../guests/dashboard.html';

                    if (role === 'super_admin') {
                        targetPage = '../SUPER_ADMIN/dashboard.html'; // Platform-wide admin
                        document.getElementById('email').value = '';
                        document.getElementById('password').value = '';
                    } else if (role === 'admin' || role === 'hotel_admin') {
                        targetPage = '../administrator/dashboard.html'; // Property administrator
                        document.getElementById('email').value = '';
                        document.getElementById('password').value = '';
                    } else if (role === 'staff') {
                        targetPage = '../staff/dashboard.html';
                        document.getElementById('email').value = '';
                        document.getElementById('password').value = '';
                    } else if (role === 'accountant') {
                        targetPage = '../accountant/dashboard.html';
                        document.getElementById('email').value = '';
                        document.getElementById('password').value = '';
                    } else if (role === 'manager') {
                        targetPage = '../manager/dashboard.html';
                        document.getElementById('email').value = '';
                        document.getElementById('password').value = '';
                    } else if (role === 'receptionist') {
                        targetPage = '../receptionist/dashboard.html';
                        document.getElementById('email').value = '';
                        document.getElementById('password').value = '';
                    } else if (role === 'guest') {
                        targetPage = '../guests/dashboard.html';
                        document.getElementById('email').value = '';
                        document.getElementById('password').value = '';
                    }

                    setTimeout(() => {
                        window.location.href = targetPage;
                    }, 1200);
                } else {
                    if (response.status === 400 && data.message === 'Invalid email or password') {
                        const storageKey = `${LOGIN_FAILURES_PREFIX}${normalizedEmail}`;
                        const previousAttempts = Number(sessionStorage.getItem(storageKey));
                        const attempts = Number.isSafeInteger(previousAttempts) && previousAttempts > 0
                            ? previousAttempts + 1
                            : 1;
                        sessionStorage.setItem(storageKey, String(attempts));
                        if (attempts > 3) {
                            await redirectAfterRepeatedLoginFailures(normalizedEmail);
                            return;
                        }
                    }
                    showNotification(data.message || 'Invalid email or password', 'error');
                }
        } catch (error) {
            console.error('Error during login:', error);
            showNotification(error.message || 'Unable to connect to REFLITE servers', 'error');
        }
    });
}

if (signupButtonEl) {
    signupButtonEl.addEventListener('click', async (event) => {
        event.preventDefault();

        const nameInput = document.getElementById('full-name');
        const emailInput = document.getElementById('email');
        const phoneInput = document.getElementById('phone');
        const signupPasswordInput = document.getElementById('password');
        const confirmPasswordInput = document.getElementById('confirm-password');
        const hotelInput = document.getElementById('hotel');
        const termsInput = document.getElementById('terms');
        const requiredInputs = [
            nameInput,
            emailInput,
            phoneInput,
            signupPasswordInput,
            confirmPasswordInput,
            hotelInput,
            termsInput
        ];

        if (!requiredInputs.every((input) => input.reportValidity())) return;

        const name = nameInput.value.trim();
        const email = emailInput.value.trim();
        const phone = phoneInput.value.trim();
        const password = signupPasswordInput.value;
        const confirmPassword = confirmPasswordInput.value;
        const hotel = hotelInput.value.trim();

        if (password !== confirmPassword) {
            showNotification('Passwords do not match.', 'error');
            return;
        }

        try {
            const response = await fetch(`${API_BASE_URL}/auth/register`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    name,
                    email,
                    phone,
                    password,
                    role: 'guest',
                    preferred_hotels: hotel ? [hotel] : []
                })
            });
            const data = await response.json();

            if (response.ok) {
                showNotification('Account created successfully! Redirecting to login...', 'success');
                setTimeout(() => {
                    window.location.href = 'log-in_page.html';
                }, 1500);
            } else {
                showNotification(data.message || 'Registration failed.', 'error');
            }
        } catch (error) {
            console.error('Signup connection error:', error);
            showNotification('Unable to connect to the REFLITE server.', 'error');
        }
    });
}

const addhotelEl = document.getElementById('add-hotel-button');
if (addhotelEl) {
    addhotelEl.addEventListener('click', (event) => {
        event.preventDefault();
        window.location.href = 'add-hotel.html';
    });
}   