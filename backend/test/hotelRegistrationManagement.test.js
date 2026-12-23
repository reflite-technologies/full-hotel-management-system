const assert = require('node:assert/strict');
const test = require('node:test');
const {
    updateHotelRegistration,
    deleteHotelRegistration
} = require('../services/hotelRegistrationManagement');

function createConnection(registration, { existingHotel, existingRegistration } = {}) {
    const calls = [];
    return {
        calls,
        async query(sql, params) {
            calls.push({ sql, params });
            if (sql.includes('FROM hotel_registrations') && sql.includes('FOR UPDATE')) {
                return [[registration].filter(Boolean), []];
            }
            if (sql.includes('FROM hotels')) return [[existingHotel].filter(Boolean), []];
            if (sql.includes('registration_id <>')) return [[existingRegistration].filter(Boolean), []];
            if (sql.startsWith('DELETE FROM hotel_registrations')) return [{ affectedRows: 1 }, []];
            return [{ affectedRows: 1 }, []];
        }
    };
}

const hotel = {
    hotel_name: 'Lakeview Hotel',
    location: 'Nakuru',
    website: 'https://lakeview.example',
    business_email: 'info@lakeview.example',
    hotel_phone_number: '+254 700 000 000'
};

test('updates a pending registration profile without replacing its existing logo', async () => {
    const connection = createConnection({ registration_id: 7, status: 'approval_pending' });

    const result = await updateHotelRegistration(connection, 7, hotel);

    assert.equal(result.status, 200);
    const update = connection.calls.find(({ sql }) => sql.startsWith('UPDATE hotel_registrations'));
    assert.deepEqual(update.params, [
        hotel.hotel_name,
        hotel.location,
        hotel.website,
        hotel.business_email,
        hotel.hotel_phone_number,
        null,
        7
    ]);
});

test('rejects registration edits that duplicate an existing hotel name', async () => {
    const connection = createConnection(
        { registration_id: 7, status: 'cash_verification_pending' },
        { existingHotel: { hotel_id: 12 } }
    );

    const result = await updateHotelRegistration(connection, 7, hotel);

    assert.equal(result.status, 409);
    assert.equal(connection.calls.some(({ sql }) => sql.startsWith('UPDATE hotel_registrations')), false);
});

test('deletes an unpaid cash-verification registration', async () => {
    const connection = createConnection({ registration_id: 7, status: 'cash_verification_pending' });

    const result = await deleteHotelRegistration(connection, 7);

    assert.equal(result.status, 200);
    assert.equal(connection.calls.some(({ sql }) => sql.startsWith('DELETE FROM hotel_registrations')), true);
});

test('preserves registrations with pending or confirmed M-Pesa payments', async (context) => {
    for (const status of ['payment_pending', 'payment_review', 'approval_pending']) {
        await context.test(status, async () => {
            const connection = createConnection({ registration_id: 7, status });

            const result = await deleteHotelRegistration(connection, 7);

            assert.equal(result.status, 409);
            assert.equal(connection.calls.some(({ sql }) => sql.startsWith('DELETE FROM hotel_registrations')), false);
        });
    }
});
