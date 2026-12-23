const assert = require('node:assert/strict');
const Module = require('node:module');
const test = require('node:test');

const dbPath = require.resolve('../config/db');
const originalDbModule = require.cache[dbPath];
const fakeDb = { query: async () => [[], []] };
const fakeDbModule = new Module(dbPath);
fakeDbModule.filename = dbPath;
fakeDbModule.loaded = true;
fakeDbModule.exports = fakeDb;
require.cache[dbPath] = fakeDbModule;

let guestController;
try {
    guestController = require('../controllers/guestController');
} finally {
    if (originalDbModule) require.cache[dbPath] = originalDbModule;
    else delete require.cache[dbPath];
}

function createResponse() {
    return {
        statusCode: 200,
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(body) {
            this.body = body;
            return this;
        }
    };
}

test('guest invoice lookup can return only the requested reservation', async () => {
    const calls = [];
    const reservation = { reservation_id: 47, hotel_id: 9 };
    const hotel = { hotel_id: 9, hotel_name: 'Sample Hotel' };
    fakeDb.query = async (sql, params) => {
        calls.push({ sql, params });
        return sql.includes('FROM reservations b') ? [[reservation], []] : [[hotel], []];
    };
    const response = createResponse();

    await guestController.getInvoice({
        user: { userId: 5, role: 'guest' },
        query: { reservation_id: '47' }
    }, response);

    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.body.reservations, [reservation]);
    assert.match(calls[0].sql, /b\.user_id = \?/);
    assert.match(calls[0].sql, /b\.reservation_id = \?/);
    assert.deepEqual(calls[0].params, [5, 47]);
});

test('guest invoice lookup rejects an invalid reservation ID', async () => {
    let queries = 0;
    fakeDb.query = async () => {
        queries += 1;
        return [[], []];
    };
    const response = createResponse();

    await guestController.getInvoice({
        user: { userId: 5, role: 'guest' },
        query: { reservation_id: 'invalid' }
    }, response);

    assert.equal(response.statusCode, 400);
    assert.equal(queries, 0);
});
