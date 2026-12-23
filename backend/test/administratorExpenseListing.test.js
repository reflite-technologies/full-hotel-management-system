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

let administratorController;
try {
    administratorController = require('../controllers/administratorController');
} finally {
    if (originalDbModule) require.cache[dbPath] = originalDbModule;
    else delete require.cache[dbPath];
}

test('administrator payments response includes hotel-scoped accountant expenses', async () => {
    const calls = [];
    const expenses = [{
        id: 8,
        expense_ref: 'EXP-108',
        vendor_name: 'Hotel Supplies',
        category: 'Supplies',
        expense_date: '2026-12-03',
        amount: 4200,
        payment_method: 'Cash',
        description: 'Cleaning products'
    }];
    fakeDb.query = async (sql, params) => {
        calls.push({ sql, params });
        return sql.includes('FROM accountant_expenses') ? [expenses, []] : [[], []];
    };
    const response = {
        json(body) {
            this.body = body;
            return this;
        },
        status(code) {
            this.statusCode = code;
            return this;
        }
    };

    await administratorController.listPayments({ user: { hotel_id: 31 } }, response);

    const expenseQuery = calls.find(({ sql }) => sql.includes('FROM accountant_expenses'));
    assert.deepEqual(response.body.expenses, expenses);
    assert.match(expenseQuery.sql, /WHERE hotel_id = \?/);
    assert.deepEqual(expenseQuery.params, [31]);
    assert.match(expenseQuery.sql, /LIMIT 500/);
});
