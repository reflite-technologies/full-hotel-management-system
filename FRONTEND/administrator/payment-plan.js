const API_BASE_URL = ['localhost', '127.0.0.1'].includes(window.location.hostname) &&
    window.location.port !== '5000'
    ? `http://${window.location.hostname}:5000/api`
    : '/api';
const LOGIN_PAGE = '../LOG-IN%20PAGE/log-in_page.html';
const checkoutForm = document.getElementById('checkout-form');
const planSelect = document.getElementById('plan-code');
const phoneInput = document.getElementById('phone-number');
const payButton = document.getElementById('pay-button');
const summary = document.getElementById('subscription-summary');
const checkoutMessage = document.getElementById('checkout-message');
const pageError = document.getElementById('plan-error');
const dashboardLink = document.getElementById('dashboard-link');
const refreshStatusButton = document.getElementById('refresh-status-button');
let paymentNeedsResolution = false;

function signOut() {
    localStorage.removeItem('reflite_token');
    localStorage.removeItem('reflite_user');
    window.location.replace(LOGIN_PAGE);
}

function showError(message) {
    pageError.textContent = message;
    pageError.hidden = false;
}

function showCheckoutMessage(message) {
    checkoutMessage.textContent = message;
    checkoutMessage.hidden = false;
}

async function apiRequest(path, options = {}) {
    const token = localStorage.getItem('reflite_token');
    if (!token) {
        signOut();
        throw new Error('Your session has expired. Sign in again.');
    }

    const response = await fetch(`${API_BASE_URL}${path}`, {
        ...options,
        headers: {
            Authorization: `Bearer ${token}`,
            ...(options.body ? { 'Content-Type': 'application/json' } : {}),
            ...options.headers
        }
    });
    const data = await response.json().catch(() => null);
    if (response.status === 401) {
        signOut();
        throw new Error(data?.message || 'Your session has expired. Sign in again.');
    }
    if (!response.ok) {
        throw new Error(data?.message || `Request failed (${response.status}).`);
    }
    return data;
}

function formatDate(value) {
    if (!value) return '';
    const date = new Date(value);
    return Number.isNaN(date.getTime())
        ? ''
        : new Intl.DateTimeFormat('en-KE', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

function renderPlans(plans, selectedPlan) {
    planSelect.replaceChildren();
    let hasSelectedPlan = false;
    plans.filter((plan) => plan.code !== 'trial').forEach((plan) => {
        const option = document.createElement('option');
        option.value = plan.code;
        option.textContent = `${plan.name} — KSh ${Number(plan.amount).toLocaleString('en-KE')}`;
        option.selected = plan.code === selectedPlan;
        hasSelectedPlan ||= option.selected;
        planSelect.append(option);
    });
    if (!planSelect.options.length) throw new Error('No paid subscription plans are available.');
    if (!hasSelectedPlan) planSelect.selectedIndex = 0;
}

function renderStatus(data) {
    const subscription = data.subscription;
    const latestPayment = data.latestPayment;
    const plan = data.plans.find((item) => item.code === subscription.plan_code);
    const currentPlanName = plan?.name || 'Hotel plan';
    const endingDate = subscription.status === 'trialing'
        ? subscription.trial_ends_at
        : subscription.period_ends_at;
    if (subscription.status === 'trialing') {
        summary.textContent = `${currentPlanName} is active until ${formatDate(endingDate)}. M-Pesa checkout will be available after the trial ends.`;
    } else if (subscription.active) {
        summary.textContent = `${currentPlanName} is active until ${formatDate(endingDate)}.`;
    } else if (subscription.status === 'pending') {
        summary.textContent = `${currentPlanName} is selected and is awaiting payment.`;
    } else {
        summary.textContent = 'Your subscription has expired. Complete payment to restore hotel access.';
    }

    if (latestPayment?.status === 'approval_pending') {
        summary.textContent = 'M-Pesa confirmed your payment. Hotel access will be activated after Super Admin approval.';
    } else if (latestPayment?.status === 'review') {
        summary.textContent = 'M-Pesa reported a payment that needs manual verification. Do not retry this payment until it is resolved.';
    }

    paymentNeedsResolution = ['pending', 'approval_pending', 'review'].includes(latestPayment?.status);
    payButton.disabled = paymentNeedsResolution || subscription.status === 'trialing';
    refreshStatusButton.hidden = !paymentNeedsResolution;

    if (latestPayment) {
        const payment = latestPayment;
        const paymentPlan = data.plans.find((item) => item.code === payment.plan_code);
        const amount = `KSh ${Number(payment.amount).toLocaleString('en-KE')}`;
        const receipt = payment.mpesa_receipt_number ? ` Receipt: ${payment.mpesa_receipt_number}.` : '';
        const statusText = payment.status === 'approval_pending'
            ? 'awaiting Super Admin approval'
            : payment.status;
        const paymentStatus = document.createElement('span');
        const result = payment.result_description ? ` ${payment.result_description}` : '';
        paymentStatus.textContent = ` Latest payment: ${paymentPlan?.name || 'Plan'} (${amount}) — ${statusText}.${receipt}${result}`;
        summary.append(paymentStatus);
    }

    dashboardLink.hidden = !subscription.active;
}

async function loadStatus() {
    const data = await apiRequest('/subscriptions/status');
    if (!data.subscription || !Array.isArray(data.plans)) {
        throw new Error('The server returned incomplete subscription information.');
    }
    renderPlans(
        data.plans,
        ['pending', 'approval_pending', 'review'].includes(data.latestPayment?.status)
            ? data.latestPayment.plan_code
            : data.subscription.plan_code
    );
    renderStatus(data);
    if (!phoneInput.value && data.phone) phoneInput.value = data.phone;
    return data;
}

async function pollPaymentStatus() {
    const deadline = Date.now() + 120_000;
    while (Date.now() < deadline) {
        await new Promise((resolve) => window.setTimeout(resolve, 5000));
        const data = await loadStatus();
        if (data.latestPayment?.status !== 'pending') return data;
    }
    return loadStatus();
}

document.getElementById('sign-out').addEventListener('click', signOut);
checkoutForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    pageError.hidden = true;
    checkoutMessage.hidden = true;
    if (!checkoutForm.reportValidity()) return;

    payButton.disabled = true;
    try {
        const data = await apiRequest('/subscriptions/checkout', {
            method: 'POST',
            body: JSON.stringify({
                plan_code: planSelect.value,
                phone_number: phoneInput.value.trim()
            })
        });
        showCheckoutMessage(data.message || 'Approve the M-Pesa payment prompt on your phone.');
        const status = await pollPaymentStatus();
        if (status.latestPayment?.status === 'approved' && status.subscription.active) {
            showCheckoutMessage('Payment approved. Your hotel subscription is active.');
        } else if (status.latestPayment?.status === 'approval_pending') {
            showCheckoutMessage('M-Pesa confirmed your payment. Hotel access will be activated after Super Admin approval.');
        } else if (status.latestPayment?.status === 'failed') {
            showError(status.latestPayment.result_description || 'The payment was not completed. Try again.');
        } else if (status.latestPayment?.status === 'review') {
            showError('M-Pesa reported a payment that needs manual verification. Do not retry this payment until it is resolved.');
        } else {
            showCheckoutMessage('Payment request is still pending. Approve the prompt or refresh its status; do not start another checkout.');
        }
    } catch (error) {
        showError(error.message || 'Unable to start M-Pesa checkout.');
        try {
            await loadStatus();
        } catch (statusError) {
            showError(`${error.message || 'Unable to start M-Pesa checkout.'} ${statusError.message || ''}`.trim());
        }
    } finally {
        payButton.disabled = paymentNeedsResolution;
    }
});

refreshStatusButton.addEventListener('click', async () => {
    refreshStatusButton.disabled = true;
    pageError.hidden = true;
    try {
        await loadStatus();
    } catch (error) {
        showError(error.message || 'Unable to refresh payment status.');
    } finally {
        refreshStatusButton.disabled = false;
    }
});

let user = null;
try {
    user = JSON.parse(localStorage.getItem('reflite_user') || 'null');
} catch {
    localStorage.removeItem('reflite_user');
}
if (!user || !['admin', 'hotel_admin'].includes(user.role)) {
    showError('Only a hotel administrator can manage the subscription.');
    checkoutForm.hidden = true;
} else {
    void loadStatus().catch((error) => showError(error.message || 'Unable to load payment plans.'));
}
