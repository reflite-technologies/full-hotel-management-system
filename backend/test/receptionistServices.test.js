const assert = require('node:assert/strict');
const test = require('node:test');
const bcrypt = require('bcrypt');

const dbPath = require.resolve('../config/db');
const controllerPath = require.resolve('../controllers/receptionistController');
const originalDbModule = require.cache[dbPath];
let queryHandler;
let connectionFactory;
const fakeDb = {
    query: (...args) => queryHandler(...args),
    getConnection: (...args) => connectionFactory(...args)
};

require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: fakeDb };
delete require.cache[controllerPath];
const receptionistController = require('../controllers/receptionistController');
if (originalDbModule) require.cache[dbPath] = originalDbModule;
else delete require.cache[dbPath];

function createResponse() {
    return {
        statusCode: 200,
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

test('receptionist profile lookup is scoped to the authenticated hotel and role', async () => {
    let query;
    queryHandler = async (statement, values) => {
        query = { statement, values };
        return [[{
            user_id: 31,
            name: 'Receptionist',
            email: 'reception@example.com',
            phone: '',
            role: 'receptionist',
            hotel_name: 'Hotel'
        }]];
    };
    const response = createResponse();
    await receptionistController.getProfile({ user: { userId: 31, hotel_id: 7 } }, response);

    assert.equal(response.statusCode, 200);
    assert.equal(response.body.profile.name, 'Receptionist');
    assert.deepEqual(query.values, [31, 7]);
    assert.match(query.statement, /role = 'receptionist'/);
});

test('receptionist password update rejects an incorrect current password', async () => {
    const currentHash = await bcrypt.hash('correct-password', 4);
    let passwordUpdated = false;
    queryHandler = async (statement) => {
        if (statement.includes('SELECT password')) return [[{ password: currentHash }]];
        if (statement.includes('UPDATE users SET password')) passwordUpdated = true;
        return [{ affectedRows: 1 }];
    };
    const response = createResponse();
    await receptionistController.updatePassword({
        user: { userId: 31, hotel_id: 7 },
        body: { current_password: 'wrong-password', new_password: 'new-password-123' }
    }, response);

    assert.equal(response.statusCode, 400);
    assert.equal(passwordUpdated, false);
});

test('receptionist payment ledger only returns the authenticated receptionist collections', async () => {
    const queries = [];
    queryHandler = async (statement, values) => {
        queries.push({ statement, values });
        if (statement.includes('SUM(ap.amount_paid)')) return [[{ total_collected: '125.50' }]];
        return [[{
            id: 8,
            reference: 'RCPT-001',
            payment_date: '2026-12-19',
            guest_name: 'Guest',
            unit: '201',
            method: 'Cash',
            total_amount: '100.00',
            amount: '50.00',
            balance: '25.00',
            status: 'Partially Paid'
        }]];
    };
    const response = createResponse();
    await receptionistController.listPayments({ user: { hotel_id: 7, userId: 31 } }, response);

    assert.equal(response.statusCode, 200);
    assert.equal(response.body.payments.length, 1);
    assert.equal(response.body.payments[0].total_amount, 100);
    assert.equal(response.body.payments[0].balance, 25);
    assert.equal(response.body.total_collected, 125.5);
    assert.equal(queries.length, 2);
    for (const query of queries) {
        assert.match(query.statement, /collected_by = \?/);
        assert.deepEqual(query.values, [7, 31]);
        assert.doesNotMatch(query.statement, /accountant_payments|administrator_refunds|accountant_expenses/);
        assert.match(query.statement, /ap\.amount_paid/);
    }
});

test('receptionist attendance cannot persist invalid time values', async () => {
    let connectionRequested = false;
    connectionFactory = async () => {
        connectionRequested = true;
        throw new Error('Invalid attendance must not open a database connection.');
    };
    const response = createResponse();
    await receptionistController.saveAttendance({
        user: { userId: 31, hotel_id: 7 },
        body: {
            date: '2026-12-19',
            shift: 'morning',
            status: 'present',
            clock_in: '25:88'
        }
    }, response);

    assert.equal(response.statusCode, 422);
    assert.equal(connectionRequested, false);
});

test('receptionist can save their own attendance', async () => {
    let insertedValues;
    connectionFactory = async () => ({
        async beginTransaction() {},
        async commit() {},
        async rollback() {},
        release() {},
        async query(statement, values) {
            if (statement.includes('SELECT user_id, name FROM users')) {
                return [[{ user_id: 31, name: 'Receptionist' }]];
            }
            if (statement.includes('INSERT INTO staff_attendance')) insertedValues = values;
            return [{ affectedRows: 1 }];
        }
    });
    const response = createResponse();
    await receptionistController.saveAttendance({
        user: { userId: 31, hotel_id: 7 },
        body: {
            date: '2026-12-19',
            shift: 'morning',
            status: 'present',
            clock_in: '08:00',
            clock_out: '17:00',
            staff_id: 31
        }
    }, response);

    assert.equal(response.statusCode, 200);
    assert.deepEqual(insertedValues.slice(0, 4), [7, 31, '2026-12-19', 'morning']);
    assert.equal(response.body.message, 'Attendance saved.');
});

test('receptionist attendance saves a staff member from the authenticated hotel', async () => {
    let insertedValues;
    connectionFactory = async () => ({
        async beginTransaction() {},
        async commit() {},
        async rollback() {},
        release() {},
        async query(statement, values) {
            if (statement.includes('SELECT user_id, name FROM users')) {
                return [[{ user_id: 33, name: 'Staff' }]];
            }
            if (statement.includes('INSERT INTO staff_attendance')) insertedValues = values;
            return [{ affectedRows: 1 }];
        }
    });
    const response = createResponse();
    await receptionistController.saveAttendance({
        user: { userId: 31, hotel_id: 7 },
        body: {
            date: '2026-12-19',
            shift: 'morning',
            status: 'present',
            clock_in: '08:00',
            staff_id: 33
        }
    }, response);

    assert.equal(response.statusCode, 200);
    assert.deepEqual(insertedValues.slice(0, 4), [7, 33, '2026-12-19', 'morning']);
    assert.equal(response.body.message, 'Attendance saved.');
});

test('receptionist payments cannot exceed the active reservation balance', async () => {
    let rollbackCalled = false;
    let paymentInserted = false;
    connectionFactory = async () => ({
        async beginTransaction() {},
        async commit() {},
        async rollback() { rollbackCalled = true; },
        release() {},
        async query(statement) {
            if (statement.includes('FROM reservations b')) {
                return [[{
                    reservation_id: 44,
                    total_price: 100,
                    reservation_status: 'confirmed',
                    room_number: '201',
                    guest_name: 'Guest',
                    detail_amount_paid: 80,
                    payments_amount_paid: 80
                }]];
            }
            if (statement.includes('INSERT INTO administrator_payments')) paymentInserted = true;
            return [{ affectedRows: 1 }];
        }
    });
    const response = createResponse();
    await receptionistController.createPayment({
        user: { userId: 31, hotel_id: 7 },
        body: {
            reservation_id: 44,
            amount: 20.01,
            date: '2026-12-19',
            method: 'Cash'
        }
    }, response);

    assert.equal(response.statusCode, 422);
    assert.equal(rollbackCalled, true);
    assert.equal(paymentInserted, false);
});

test('receptionist payments are recorded against the selected hotel reservation', async () => {
    let paymentValues;
    connectionFactory = async () => ({
        async beginTransaction() {},
        async commit() {},
        async rollback() {},
        release() {},
        async query(statement, values) {
            if (statement.includes('FROM reservations b')) {
                return [[{
                    reservation_id: 44,
                    total_price: 100,
                    reservation_status: 'confirmed',
                    room_number: '201',
                    guest_name: 'Guest',
                    detail_amount_paid: 40,
                    payments_amount_paid: 40,
                    notes: ''
                }]];
            }
            if (statement.includes('INSERT INTO administrator_payments')) paymentValues = values;
            if (statement.includes('SELECT user_id, role')) return [[]];
            return [{ affectedRows: 1 }];
        }
    });
    const response = createResponse();
    await receptionistController.createPayment({
        user: { userId: 31, hotel_id: 7 },
        body: {
            reservation_id: 44,
            amount: 25.25,
            date: '2026-12-19',
            method: 'Cash'
        }
    }, response);

    assert.equal(response.statusCode, 201);
    assert.equal(paymentValues[0], 7);
    assert.equal(paymentValues[1], 44);
    assert.equal(paymentValues[2], 31);
    assert.equal(paymentValues[5], 'Guest');
    assert.equal(paymentValues[10], 25.25);
    assert.equal(response.body.message, 'Payment recorded.');
});

test('reservation deposits are credited to the receptionist who collected them', async () => {
    let paymentValues;
    const checkIn = new Date();
    checkIn.setUTCDate(checkIn.getUTCDate() + 1);
    const checkOut = new Date(checkIn);
    checkOut.setUTCDate(checkOut.getUTCDate() + 1);
    connectionFactory = async () => ({
        async beginTransaction() {},
        async commit() {},
        async rollback() {},
        release() {},
        async query(statement, values) {
            if (statement.includes('SELECT user_id, name FROM users')) {
                return [[{ user_id: 28, name: 'Guest' }]];
            }
            if (statement.includes('SELECT room_id, room_number, price_per_night')) {
                return [[{ room_id: 12, room_number: '201', price_per_night: 200, status: 'available' }]];
            }
            if (statement.includes('SELECT reservation_id FROM reservations')) return [[]];
            if (statement.includes('INSERT INTO reservations')) return [{ insertId: 44 }];
            if (statement.includes('INSERT INTO administrator_payments')) paymentValues = values;
            return [{ affectedRows: 1 }];
        }
    });
    const response = createResponse();
    await receptionistController.createReservation({
        user: { userId: 31, hotel_id: 7 },
        body: {
            guest_id: 28,
            room_id: 12,
            check_in: checkIn.toISOString().slice(0, 10),
            check_out: checkOut.toISOString().slice(0, 10),
            status: 'confirmed',
            amount_paid: 50
        }
    }, response);

    assert.equal(response.statusCode, 201);
    assert.equal(paymentValues[0], 7);
    assert.equal(paymentValues[1], 44);
    assert.equal(paymentValues[2], 31);
    assert.equal(paymentValues[5], 'Guest');
    assert.equal(paymentValues[6], '201');
    assert.equal(paymentValues[10], 50);
});
