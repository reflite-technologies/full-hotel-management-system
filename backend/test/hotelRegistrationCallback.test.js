const assert = require('node:assert/strict');
const test = require('node:test');
const { processHotelRegistrationCallback } = require('../services/hotelRegistrationPayment');

function createConnection() {
    const calls = [];
    return {
        calls,
        async query(sql, params) {
            calls.push({ sql, params });
            return [{ affectedRows: 1 }, []];
        }
    };
}

test('a matching M-Pesa callback moves a hotel registration to Super Admin approval', async () => {
    const connection = createConnection();
    const registration = {
        registration_id: 7,
        plan_code: 'monthly',
        amount: 5000,
        mpesa_phone_number: '254712345678',
        status: 'payment_pending'
    };
    const callback = {
        ResultCode: 0,
        CallbackMetadata: {
            Item: [
                { Name: 'Amount', Value: 5000 },
                { Name: 'MpesaReceiptNumber', Value: 'QWE1234567' },
                { Name: 'PhoneNumber', Value: 254712345678 }
            ]
        }
    };

    const result = await processHotelRegistrationCallback(connection, registration, callback);

    assert.equal(result, 'Registration payment confirmed and awaiting Super Admin approval.');
    assert.equal(connection.calls.some(({ sql }) => sql.includes("SET status = 'approval_pending'")), true);
    assert.equal(connection.calls.some(({ sql }) => sql.startsWith('INSERT INTO hotels')), false);
});

test('a callback with mismatched payment details is held for review, not approved', async () => {
    const connection = createConnection();
    const result = await processHotelRegistrationCallback(connection, {
        registration_id: 7,
        plan_code: 'monthly',
        amount: 5000,
        mpesa_phone_number: '254712345678',
        status: 'payment_pending'
    }, {
        ResultCode: 0,
        CallbackMetadata: {
            Item: [
                { Name: 'Amount', Value: 100 },
                { Name: 'MpesaReceiptNumber', Value: 'QWE1234567' },
                { Name: 'PhoneNumber', Value: 254712345678 }
            ]
        }
    });

    assert.equal(result, 'Registration payment recorded for manual verification.');
    assert.equal(connection.calls.some(({ sql }) => sql.includes("SET status = 'payment_review'")), true);
    assert.equal(connection.calls.some(({ sql }) => sql.includes("SET status = 'approval_pending'")), false);
});

test('failed payments cannot be approved and repeated callbacks are idempotent', async () => {
    const connection = createConnection();
    const failure = await processHotelRegistrationCallback(connection, {
        registration_id: 7,
        status: 'payment_pending'
    }, { ResultCode: 1, ResultDesc: 'Payment cancelled.' });
    const repeated = await processHotelRegistrationCallback(connection, {
        registration_id: 7,
        status: 'payment_failed'
    }, { ResultCode: 0 });

    assert.equal(failure, 'Registration payment failure recorded.');
    assert.equal(repeated, 'Callback already processed.');
    assert.equal(connection.calls.some(({ sql }) => sql.includes("SET status = 'payment_failed'")), true);
    assert.equal(connection.calls.some(({ sql }) => sql.includes("SET status = 'approval_pending'")), false);
});
