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

let accountantController;
try {
    accountantController = require('../controllers/accountantController');
} finally {
    if (originalDbModule) require.cache[dbPath] = originalDbModule;
    else delete require.cache[dbPath];
}

test('accountant payment register includes received administrator payments', async () => {
    let query;
    let params;
    const payments = [
        {
            invoice_number: 'INV-2048',
            amount: 1200,
            status: 'Received',
            source: 'Accountant'
        },
        {
            invoice_number: 'RCPT-20261203-AB12CD34',
            amount: 600,
            status: 'Partially Paid',
            source: 'Administrator'
        }
    ];
    fakeDb.query = async (sql, values) => {
        query = sql;
        params = values;
        return [payments, []];
    };
    const response = {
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

    await accountantController.listPayments(
        { accountantContext: { hotelId: 23 } },
        response
    );

    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.body.payments, payments);
    assert.match(query, /FROM accountant_payments/);
    assert.match(query, /UNION ALL/);
    assert.match(query, /FROM administrator_payments/);
    assert.match(query, /amount_paid AS amount/);
    assert.match(query, /amount_paid > 0/);
    assert.deepEqual(params, [23, 23]);
});

test('accountant report totals include administrator payments received in the date range', async () => {
    const calls = [];
    fakeDb.query = async (sql, params) => {
        calls.push({ sql, params });
        if (sql.includes('AS received_payments')) {
            return [[{ received: 1800, payment_count: 3 }], []];
        }
        if (sql.includes('FROM accountant_invoices')) {
            return [[{ invoiced: 0, collected: 0, invoice_count: 0 }], []];
        }
        if (sql.includes('FROM accountant_expenses')) {
            return [[{ total: 0, expense_count: 0 }], []];
        }
        if (sql.includes('FROM accountant_payroll')) {
            return [[{ total: 0, gross: 0, deductions: 0, payroll_count: 0 }], []];
        }
        throw new Error(`Unexpected query: ${sql}`);
    };
    const response = {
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

    await accountantController.getReports({
        accountantContext: { hotelId: 23 },
        query: {
            start_date: '2026-12-01',
            end_date: '2026-12-31',
            report_type: 'Revenue summary'
        }
    }, response);

    assert.equal(response.statusCode, 200);
    assert.equal(response.body.summary.received, 1800);
    assert.equal(response.body.summary.paymentCount, 3);
    assert.match(calls[0].sql, /FROM administrator_payments/);
    assert.match(calls[0].sql, /amount_paid AS amount/);
    assert.deepEqual(calls[0].params, [
        23, '2026-12-01', '2026-12-31',
        23, '2026-12-01', '2026-12-31'
    ]);
});
