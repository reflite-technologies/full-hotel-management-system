const assert = require('node:assert/strict');
const Module = require('node:module');
const test = require('node:test');

const dbPath = require.resolve('../config/db');
const controllerPath = require.resolve('../controllers/administratorController');
const originalDbModule = require.cache[dbPath];
const payrollRecords = [{
    id: 21,
    employee_id: 'EMP-021',
    employee_name: 'Staff Member',
    department: 'Front desk',
    pay_period: 'Monthly',
    pay_date: '2026-12-25',
    basic_salary: '50000.00',
    bonus: '2000.00',
    deductions: '3500.00',
    net_salary: '48500.00'
}];
let query;
let params;
const fakeDb = {
    async query(sql, values) {
        query = sql;
        params = values;
        return [payrollRecords, []];
    }
};
const fakeDbModule = new Module(dbPath);
fakeDbModule.filename = dbPath;
fakeDbModule.loaded = true;
fakeDbModule.exports = fakeDb;
require.cache[dbPath] = fakeDbModule;
delete require.cache[controllerPath];
const administratorController = require(controllerPath);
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

test('returns hotel-scoped accountant payroll for administrator viewing', async () => {
    const response = createResponse();

    await administratorController.listAccountantPayroll({
        user: { hotel_id: 17 }
    }, response);

    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.body, { payroll: payrollRecords });
    assert.match(query, /FROM accountant_payroll WHERE hotel_id = \?/);
    assert.match(query, /ORDER BY pay_date DESC, id DESC LIMIT 500/);
    assert.deepEqual(params, [17]);
});
