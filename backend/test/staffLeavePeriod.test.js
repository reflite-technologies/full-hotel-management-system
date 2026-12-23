const assert = require('node:assert/strict');
const Module = require('node:module');
const test = require('node:test');

const dbPath = require.resolve('../config/db');
const notificationsPath = require.resolve('../services/notifications');
const controllerPath = require.resolve('../controllers/staffController');
const originalDbModule = require.cache[dbPath];
const originalNotificationsModule = require.cache[notificationsPath];
let connectionFactory;
let scheduleInsert;
const notificationCalls = [];
const fakeDb = {
    async query(sql) {
        if (sql.includes('FROM users WHERE user_id')) {
            return [[{ user_id: 23, hotel_id: 4, name: 'Staff member' }], []];
        }
        return [{ affectedRows: 1 }, []];
    },
    getConnection: async () => connectionFactory()
};
const fakeDbModule = new Module(dbPath);
fakeDbModule.filename = dbPath;
fakeDbModule.loaded = true;
fakeDbModule.exports = fakeDb;
const fakeNotificationsModule = new Module(notificationsPath);
fakeNotificationsModule.filename = notificationsPath;
fakeNotificationsModule.loaded = true;
fakeNotificationsModule.exports = {
    async notifyHotelRoles(...args) {
        notificationCalls.push(args);
    }
};
require.cache[dbPath] = fakeDbModule;
require.cache[notificationsPath] = fakeNotificationsModule;
delete require.cache[controllerPath];
const staffController = require(controllerPath);
if (originalDbModule) require.cache[dbPath] = originalDbModule;
else delete require.cache[dbPath];
if (originalNotificationsModule) require.cache[notificationsPath] = originalNotificationsModule;
else delete require.cache[notificationsPath];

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

function createConnection(queryHandler) {
    return {
        async beginTransaction() {},
        async commit() {},
        async rollback() {},
        release() {},
        query: queryHandler
    };
}

test('stores a requested leave period and notifies reviewers with both dates', async () => {
    notificationCalls.length = 0;
    connectionFactory = async () => createConnection(async (sql, params) => {
        if (sql.includes('INSERT INTO staff_schedule_requests')) {
            scheduleInsert = { sql, params };
        }
        return [{ affectedRows: 1 }, []];
    });
    const response = createResponse();

    await staffController.createScheduleRequest({
        user: { userId: 23 },
        body: {
            request_type: 'leave',
            leave_start_date: '2026-12-20',
            leave_end_date: '2026-12-24',
            preferred_shift: 'MORNING',
            reason: 'Family event'
        }
    }, response);

    assert.equal(response.statusCode, 201);
    assert.match(scheduleInsert.sql, /leave_start_date, leave_end_date/);
    assert.deepEqual(scheduleInsert.params, [
        4, 23, '2026-12-20', '2026-12-20', '2026-12-24', 'leave', 'morning', 'Family event'
    ]);
    assert.match(notificationCalls[0][1].message, /from 2026-12-20 to 2026-12-24/);
});

test('rejects a leave period whose end date is before its start date', async () => {
    notificationCalls.length = 0;
    let connected = false;
    connectionFactory = async () => {
        connected = true;
        return createConnection(async () => [{ affectedRows: 1 }, []]);
    };
    const response = createResponse();

    await staffController.createScheduleRequest({
        user: { userId: 23 },
        body: {
            request_type: 'leave',
            leave_start_date: '2026-12-24',
            leave_end_date: '2026-12-20'
        }
    }, response);

    assert.equal(response.statusCode, 422);
    assert.equal(connected, false);
    assert.equal(notificationCalls.length, 0);
});

test('keeps non-leave schedule requests on their existing single date', async () => {
    notificationCalls.length = 0;
    connectionFactory = async () => createConnection(async (sql, params) => {
        if (sql.includes('INSERT INTO staff_schedule_requests')) {
            scheduleInsert = { sql, params };
        }
        return [{ affectedRows: 1 }, []];
    });
    const response = createResponse();

    await staffController.createScheduleRequest({
        user: { userId: 23 },
        body: {
            request_type: 'shift_swap',
            requested_date: '2026-12-20'
        }
    }, response);

    assert.equal(response.statusCode, 201);
    assert.deepEqual(scheduleInsert.params, [
        4, 23, '2026-12-20', null, null, 'shift_swap', '', ''
    ]);
    assert.match(notificationCalls[0][1].message, /shift swap request for 2026-12-20/);
});
