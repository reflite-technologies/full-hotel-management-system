const assert = require('node:assert/strict');
const test = require('node:test');

const dbPath = require.resolve('../config/db');
const notificationsPath = require.resolve('../services/notifications');
const servicePath = require.resolve('../services/staffScheduleRequests');
const originalDbModule = require.cache[dbPath];
const originalNotificationsModule = require.cache[notificationsPath];
let connectionFactory;
let listQueryHandler;
const notificationCalls = [];

const fakeDb = {
    query: (...args) => listQueryHandler(...args),
    getConnection: async () => connectionFactory()
};

require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: fakeDb };
require.cache[notificationsPath] = {
    id: notificationsPath,
    filename: notificationsPath,
    loaded: true,
    exports: {
        notifyHotelRoles: async (...args) => notificationCalls.push(args)
    }
};
delete require.cache[servicePath];
const {
    listStaffScheduleRequests,
    reviewStaffScheduleRequest
} = require('../services/staffScheduleRequests');
if (originalDbModule) require.cache[dbPath] = originalDbModule;
else delete require.cache[dbPath];
if (originalNotificationsModule) require.cache[notificationsPath] = originalNotificationsModule;
else delete require.cache[notificationsPath];

function createConnection(queryHandler) {
    return {
        async beginTransaction() {},
        async commit() {},
        async rollback() {},
        release() {},
        query: queryHandler
    };
}

test('lists schedule requests scoped to the requested hotel', async () => {
    let query;
    let params;
    listQueryHandler = async (sql, values) => {
        query = sql;
        params = values;
        return [[{
            id: 8,
            staff_name: 'Staff member',
            requested_date: '2026-12-20',
            leave_start_date: '2026-12-20',
            leave_end_date: '2026-12-24',
            status: 'Pending'
        }], []];
    };

    const requests = await listStaffScheduleRequests(4);

    assert.equal(params[0], 4);
    assert.match(query, /WHERE schedule_request\.hotel_id = \?/);
    assert.equal(requests[0].id, 8);
    assert.equal(requests[0].leave_start_date, '2026-12-20');
    assert.equal(requests[0].leave_end_date, '2026-12-24');
});

test('approves a pending request, records its reviewer, and notifies the staff member', async () => {
    const updates = [];
    notificationCalls.length = 0;
    connectionFactory = async () => createConnection(async (sql, params) => {
        if (sql.includes('FOR UPDATE')) {
            return [[{
                user_id: 23,
                request_type: 'leave',
                requested_date: '2026-12-20',
                leave_start_date: '2026-12-20',
                leave_end_date: '2026-12-24',
                status: 'Pending'
            }], []];
        }
        updates.push({ sql, params });
        return [{ affectedRows: 1 }, []];
    });

    const result = await reviewStaffScheduleRequest({
        hotelId: 4,
        reviewerUserId: 9,
        requestId: 8,
        status: 'Approved'
    });

    assert.deepEqual(result, { status: 'Approved' });
    assert.equal(updates[0].params[0], 'Approved');
    assert.equal(updates[0].params[1], 9);
    assert.equal(updates[0].params[2], 8);
    assert.deepEqual(notificationCalls[0][1].userIds, [23]);
    assert.match(notificationCalls[0][1].message, /leave request from 2026-12-20 to 2026-12-24 was approved/i);
});

test('does not change or notify an already-reviewed request', async () => {
    let changed = false;
    notificationCalls.length = 0;
    connectionFactory = async () => createConnection(async (sql) => {
        if (sql.includes('FOR UPDATE')) return [[{ status: 'Rejected' }], []];
        changed = true;
        return [{ affectedRows: 1 }, []];
    });

    const result = await reviewStaffScheduleRequest({
        hotelId: 4,
        reviewerUserId: 9,
        requestId: 8,
        status: 'Approved'
    });

    assert.deepEqual(result, { error: 'already_reviewed' });
    assert.equal(changed, false);
    assert.equal(notificationCalls.length, 0);
});
