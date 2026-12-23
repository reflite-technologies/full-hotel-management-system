const assert = require('node:assert/strict');
const test = require('node:test');
const { createRequireActiveSubscription } = require('../middleware/subscriptionMiddleware');
const { getPlan, publicPlans } = require('../services/subscriptionPlans');
const { normalizePhoneNumber, startStkPush } = require('../services/mpesaDaraja');
const { applySubscriptionPaymentApproval } = require('../services/subscriptionApproval');

function createResponse() {
    return {
        statusCode: null,
        body: null,
        status(statusCode) {
            this.statusCode = statusCode;
            return this;
        },
        json(body) {
            this.body = body;
            return this;
        }
    };
}

test('subscription plan prices and durations match the supported offers', () => {
    assert.deepEqual(
        ['trial', 'monthly', 'annual', 'biennial'].map((code) => {
            const { amount, months } = getPlan(code);
            return [amount, months];
        }),
        [[0, 0], [5000, 1], [50000, 12], [95000, 24]]
    );
    assert.equal(getPlan('unsupported'), null);
    assert.deepEqual(publicPlans().map(({ code, trialDays }) => [code, trialDays]), [
        ['monthly', 7],
        ['annual', 7],
        ['biennial', 7]
    ]);
});

test('normalizes Kenyan M-Pesa phone numbers and rejects invalid numbers', () => {
    assert.equal(normalizePhoneNumber('0712 345 678'), '254712345678');
    assert.equal(normalizePhoneNumber('+254 112 345 678'), '254112345678');
    assert.equal(normalizePhoneNumber('12345'), null);
});

test('marks a network-ambiguous M-Pesa push so checkout cannot be retried blindly', async () => {
    const names = [
        'MPESA_ENV',
        'MPESA_CONSUMER_KEY',
        'MPESA_CONSUMER_SECRET',
        'MPESA_SHORTCODE',
        'MPESA_PASSKEY',
        'MPESA_CALLBACK_URL',
        'MPESA_CALLBACK_TOKEN'
    ];
    const previousEnvironment = Object.fromEntries(names.map((name) => [name, process.env[name]]));
    const previousFetch = global.fetch;
    Object.assign(process.env, {
        MPESA_ENV: 'sandbox',
        MPESA_CONSUMER_KEY: 'test-key',
        MPESA_CONSUMER_SECRET: 'test-secret',
        MPESA_SHORTCODE: '174379',
        MPESA_PASSKEY: 'test-passkey',
        MPESA_CALLBACK_URL: 'https://callback.example.test',
        MPESA_CALLBACK_TOKEN: 'a'.repeat(32)
    });

    let requestCount = 0;
    global.fetch = async () => {
        requestCount += 1;
        if (requestCount === 1) {
            return { ok: true, json: async () => ({ access_token: 'test-token' }) };
        }
        throw new TypeError('Network connection lost.');
    };

    try {
        await assert.rejects(
            startStkPush({
                amount: 5000,
                phoneNumber: '254712345678',
                accountReference: 'HOTEL1',
                transactionDescription: 'Monthly plan'
            }),
            (error) => error.paymentMayHaveStarted === true
        );
    } finally {
        global.fetch = previousFetch;
        for (const name of names) {
            if (previousEnvironment[name] === undefined) delete process.env[name];
            else process.env[name] = previousEnvironment[name];
        }
    }
});

function createApprovalConnection(payment, subscription = { hotel_id: 8 }) {
    const calls = [];
    return {
        calls,
        async query(sql, params) {
            calls.push({ sql, params });
            if (sql.includes('FROM subscription_payments')) return [[payment].filter(Boolean)];
            if (sql.includes('FROM hotel_subscriptions')) return [[subscription].filter(Boolean)];
            if (sql.startsWith('UPDATE subscription_payments')) return [{ affectedRows: 1 }];
            return [{ affectedRows: 1 }];
        }
    };
}

test('only callback-confirmed subscription payments may activate a hotel', async () => {
    const unconfirmedConnection = createApprovalConnection({
        id: 12,
        hotel_id: 8,
        plan_code: 'monthly',
        status: 'pending'
    });
    const unconfirmed = await applySubscriptionPaymentApproval(unconfirmedConnection, 12, 4);
    assert.equal(unconfirmed.status, 409);
    assert.equal(unconfirmedConnection.calls.some(({ sql }) => sql.startsWith('UPDATE')), false);

    const confirmedConnection = createApprovalConnection({
        id: 12,
        hotel_id: 8,
        plan_code: 'annual',
        status: 'approval_pending'
    });
    const confirmed = await applySubscriptionPaymentApproval(confirmedConnection, 12, 4);
    assert.equal(confirmed.status, 200);
    assert.equal(
        confirmedConnection.calls.some(({ sql }) => sql.includes('INTERVAL 12 MONTH')),
        true
    );
    assert.deepEqual(
        confirmedConnection.calls.find(({ sql }) => sql.startsWith('UPDATE subscription_payments')).params,
        [4, 12]
    );
});

test('Super Admin approval is idempotent and does not extend an already approved plan twice', async () => {
    const connection = createApprovalConnection({
        id: 12,
        hotel_id: 8,
        plan_code: 'monthly',
        status: 'approved'
    });

    const result = await applySubscriptionPaymentApproval(connection, 12, 4);

    assert.equal(result.status, 200);
    assert.equal(connection.calls.some(({ sql }) => sql.startsWith('UPDATE')), false);
});

test('allows active trials and subscriptions through the access gate', async () => {
    for (const activeSubscription of [
        { trial_active: 1, plan_active: 0 },
        { trial_active: 0, plan_active: 1 }
    ]) {
        const middleware = createRequireActiveSubscription(async () => activeSubscription);
        const response = createResponse();
        let nextCalled = false;
        await middleware(
            { user: { role: 'staff', hotel_id: 8 } },
            response,
            () => { nextCalled = true; }
        );
        assert.equal(nextCalled, true);
        assert.equal(response.statusCode, null);
    }
});

test('redirects expired hotel admins to billing and denies other hotel roles', async () => {
    const middleware = createRequireActiveSubscription(async () => ({
        trial_active: 0,
        plan_active: 0
    }));
    for (const role of ['admin', 'hotel_admin']) {
        const adminResponse = createResponse();
        await middleware(
            { user: { role, hotel_id: 8 } },
            adminResponse,
            () => assert.fail('Expired hotel admin must not reach protected routes.')
        );
        assert.equal(adminResponse.statusCode, 402);
        assert.equal(adminResponse.body.redirect, '/administrator/payment-plan.html');
    }

    const staffResponse = createResponse();
    await middleware(
        { user: { role: 'staff', hotel_id: 8 } },
        staffResponse,
        () => assert.fail('Expired staff must not reach protected routes.')
    );
    assert.equal(staffResponse.statusCode, 403);
    assert.equal('redirect' in staffResponse.body, false);
});

test('does not apply hotel subscription restrictions to super admins', async () => {
    let subscriptionChecks = 0;
    const middleware = createRequireActiveSubscription(async () => {
        subscriptionChecks += 1;
        return null;
    });
    const response = createResponse();
    let nextCalled = false;
    await middleware(
        { user: { role: 'super_admin', hotel_id: null } },
        response,
        () => { nextCalled = true; }
    );
    assert.equal(nextCalled, true);
    assert.equal(subscriptionChecks, 0);
});
