const sandboxBaseUrl = 'https://sandbox.safaricom.co.ke';
const productionBaseUrl = 'https://api.safaricom.co.ke';

function getConfiguration() {
    const required = [
        'MPESA_CONSUMER_KEY',
        'MPESA_CONSUMER_SECRET',
        'MPESA_SHORTCODE',
        'MPESA_PASSKEY',
        'MPESA_CALLBACK_URL',
        'MPESA_CALLBACK_TOKEN'
    ];
    const missing = required.filter((name) => !process.env[name]);
    if (missing.length) {
        throw new Error(`M-Pesa is not configured. Set: ${missing.join(', ')}.`);
    }
    if (process.env.MPESA_CALLBACK_TOKEN.length < 32) {
        throw new Error('MPESA_CALLBACK_TOKEN must be at least 32 characters long.');
    }

    const baseUrl = process.env.MPESA_ENV === 'production' ? productionBaseUrl : sandboxBaseUrl;
    const callbackBaseUrl = new URL(process.env.MPESA_CALLBACK_URL);
    if (callbackBaseUrl.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(callbackBaseUrl.hostname)) {
        throw new Error('MPESA_CALLBACK_URL must use HTTPS.');
    }
    const callbackUrl = new URL('/api/subscriptions/mpesa/callback', callbackBaseUrl);
    callbackUrl.searchParams.set('token', process.env.MPESA_CALLBACK_TOKEN);

    return {
        baseUrl,
        callbackUrl: callbackUrl.toString(),
        callbackToken: process.env.MPESA_CALLBACK_TOKEN,
        consumerKey: process.env.MPESA_CONSUMER_KEY,
        consumerSecret: process.env.MPESA_CONSUMER_SECRET,
        passkey: process.env.MPESA_PASSKEY,
        shortcode: process.env.MPESA_SHORTCODE
    };
}

function normalizePhoneNumber(value) {
    if (typeof value !== 'string') return null;
    const digits = value.replace(/\D/g, '');
    const normalized = digits.startsWith('0') ? `254${digits.slice(1)}` : digits;
    return /^254[17]\d{8}$/.test(normalized) ? normalized : null;
}

async function fetchJson(url, options, { paymentRequest = false } = {}) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
        const response = await fetch(url, { ...options, signal: controller.signal });
        const data = await response.json().catch(() => null);
        if (!response.ok || !data) {
            const error = new Error(
                data?.errorMessage || data?.ResponseDescription || 'M-Pesa returned an invalid response.'
            );
            error.paymentMayHaveStarted = paymentRequest && response.ok;
            throw error;
        }
        return data;
    } finally {
        clearTimeout(timeout);
    }
}

async function getAccessToken(configuration) {
    const credentials = Buffer.from(
        `${configuration.consumerKey}:${configuration.consumerSecret}`
    ).toString('base64');
    const data = await fetchJson(
        `${configuration.baseUrl}/oauth/v1/generate?grant_type=client_credentials`,
        { headers: { Authorization: `Basic ${credentials}` } }
    );
    if (typeof data.access_token !== 'string' || !data.access_token) {
        throw new Error('M-Pesa did not return an access token.');
    }
    return data.access_token;
}

async function startStkPush({ amount, phoneNumber, accountReference, transactionDescription }) {
    const configuration = getConfiguration();
    const token = await getAccessToken(configuration);
    const timeParts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Africa/Nairobi',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23'
    }).formatToParts(new Date()).reduce((parts, part) => {
        if (part.type !== 'literal') parts[part.type] = part.value;
        return parts;
    }, {});
    const timestamp = `${timeParts.year}${timeParts.month}${timeParts.day}${timeParts.hour}${timeParts.minute}${timeParts.second}`;
    const password = Buffer.from(
        `${configuration.shortcode}${configuration.passkey}${timestamp}`
    ).toString('base64');
    let data;
    try {
        data = await fetchJson(`${configuration.baseUrl}/mpesa/stkpush/v1/processrequest`, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                BusinessShortCode: configuration.shortcode,
                Password: password,
                Timestamp: timestamp,
                TransactionType: 'CustomerPayBillOnline',
                Amount: Math.round(amount),
                PartyA: phoneNumber,
                PartyB: configuration.shortcode,
                PhoneNumber: phoneNumber,
                CallBackURL: configuration.callbackUrl,
                AccountReference: accountReference.slice(0, 12),
                TransactionDesc: transactionDescription.slice(0, 13)
            })
        }, { paymentRequest: true });
    } catch (error) {
        if (error.name === 'AbortError' || error.name === 'TypeError') {
            error.paymentMayHaveStarted = true;
        }
        throw error;
    }
    if (data.ResponseCode !== '0' || !data.CheckoutRequestID || !data.MerchantRequestID) {
        throw new Error(data.ResponseDescription || 'M-Pesa could not start the payment request.');
    }
    return {
        checkoutRequestId: data.CheckoutRequestID,
        merchantRequestId: data.MerchantRequestID,
        customerMessage: data.CustomerMessage || 'Approve the payment request on your phone.'
    };
}

module.exports = { getConfiguration, normalizePhoneNumber, startStkPush };
