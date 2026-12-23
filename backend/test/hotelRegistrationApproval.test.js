const assert = require('node:assert/strict');
const test = require('node:test');
const { approveHotelRegistration } = require('../services/hotelRegistrationApproval');

function createConnection(registration) {
    const calls = [];
    return {
        calls,
        async query(sql, params) {
            calls.push({ sql, params });
            if (sql.includes('FROM hotel_registrations')) {
                return [[registration].filter(Boolean), []];
            }
            if (sql.includes('FROM hotels')) return [[], []];
            if (sql.startsWith('INSERT INTO hotels')) return [{ insertId: 42 }, []];
            if (sql.startsWith('INSERT INTO subscription_payments')) return [{ insertId: 91 }, []];
            return [{ affectedRows: 1 }, []];
        }
    };
}

test('does not create a hotel until the registration payment is callback-confirmed', async () => {
    const connection = createConnection({
        registration_id: 7,
        hotel_name: 'Lakeview Hotel',
        status: 'payment_pending'
    });

    const result = await approveHotelRegistration(connection, 7, 3);

    assert.equal(result.status, 409);
    assert.equal(connection.calls.some(({ sql }) => sql.startsWith('INSERT INTO hotels')), false);
});

test('approval creates the hotel, activates its paid plan, and records the confirmed payment', async () => {
    const connection = createConnection({
        registration_id: 7,
        hotel_id: null,
        hotel_name: 'Lakeview Hotel',
        location: 'Nakuru',
        website: 'https://lakeview.example',
        business_email: 'info@lakeview.example',
        hotel_phone_number: '+254 700 000 000',
        logo: 'data:image/png;base64,logo',
        plan_code: 'monthly',
        amount: 5000,
        payment_method: 'mpesa',
        mpesa_phone_number: '254700000000',
        mpesa_receipt_number: 'QWE1234567',
        status: 'approval_pending'
    });

    const result = await approveHotelRegistration(connection, 7, 3);

    assert.equal(result.status, 200);
    assert.equal(result.hotelId, 42);
    assert.equal(result.receipt.receipt_number, 'SUB-00000091');
    assert.equal(result.receipt.payment_id, 91);
    assert.equal(result.receipt.hotel_name, 'Lakeview Hotel');
    assert.equal(result.receipt.external_reference, 'QWE1234567');
    assert.ok(Number.isFinite(Date.parse(result.receipt.issued_at)));
    assert.equal(connection.calls.some(({ sql }) => sql.includes("VALUES (?, ?, 'active'")), true);
    assert.deepEqual(
        connection.calls.find(({ sql }) => sql.startsWith('INSERT INTO payments')).params,
        [42, 91, 5000, 'KES', 'mpesa', 'QWE1234567']
    );
    assert.equal(connection.calls.some(({ sql }) => sql.includes("SET status = 'approved'")), true);
});

test('Super Admin can verify a pending cash payment and store an optional reference', async () => {
    const connection = createConnection({
        registration_id: 8,
        hotel_id: null,
        hotel_name: 'Rift Valley Hotel',
        location: 'Nakuru',
        website: 'https://riftvalley.example',
        business_email: 'info@riftvalley.example',
        hotel_phone_number: '+254 700 000 000',
        logo: 'data:image/png;base64,logo',
        plan_code: 'annual',
        amount: 50000,
        payment_method: 'cash',
        mpesa_phone_number: null,
        mpesa_receipt_number: null,
        status: 'cash_verification_pending'
    });

    const result = await approveHotelRegistration(connection, 8, 3, 'CASH-REC-42');

    assert.equal(result.status, 200);
    assert.equal(result.hotelId, 42);
    assert.equal(result.receipt.receipt_number, 'SUB-00000091');
    assert.equal(result.receipt.payment_method, 'cash');
    assert.equal(result.receipt.external_reference, 'CASH-REC-42');
    const subscriptionPayment = connection.calls.find(({ sql }) =>
        sql.startsWith('INSERT INTO subscription_payments')
    );
    assert.deepEqual(subscriptionPayment.params.slice(3, 8), [
        null, 'cash', null, 'CASH-REC-42', 'Cash payment verified by Super Admin'
    ]);
    const ledgerPayment = connection.calls.find(({ sql }) => sql.startsWith('INSERT INTO payments'));
    assert.equal(ledgerPayment.params[4], 'cash');
    assert.equal(ledgerPayment.params[5], 'CASH-REC-42');
    const registrationUpdate = connection.calls.find(({ sql }) =>
        sql.startsWith('UPDATE hotel_registrations')
    );
    assert.equal(registrationUpdate.params[2], 'CASH-REC-42');
    assert.equal(registrationUpdate.params[5], 'cash_verification_pending');
});

test('cash verification does not require a receipt/reference', async () => {
    const connection = createConnection({
        registration_id: 9,
        hotel_name: 'Cash Hotel',
        plan_code: 'monthly',
        amount: 5000,
        payment_method: 'cash',
        status: 'cash_verification_pending'
    });

    const result = await approveHotelRegistration(connection, 9, 3);

    assert.equal(result.status, 200);
    const subscriptionPayment = connection.calls.find(({ sql }) =>
        sql.startsWith('INSERT INTO subscription_payments')
    );
    assert.equal(subscriptionPayment.params[6], null);
});

test('repeated registration approval is idempotent', async () => {
    const connection = createConnection({
        registration_id: 7,
        hotel_id: 42,
        status: 'approved'
    });

    const result = await approveHotelRegistration(connection, 7, 3);

    assert.equal(result.status, 200);
    assert.equal(result.hotelId, 42);
    assert.equal(connection.calls.some(({ sql }) => sql.startsWith('INSERT INTO hotels')), false);
});
