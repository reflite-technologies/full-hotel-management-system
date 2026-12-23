const assert = require('node:assert/strict');
const test = require('node:test');

const dbPath = require.resolve('../config/db');
const notificationsPath = require.resolve('../controllers/notificationsController');
const superAdminPath = require.resolve('../controllers/super-admin-controller');
const originalDbModule = require.cache[dbPath];
let queryHandler;
const fakeDb = {
    query: (...args) => queryHandler(...args)
};

require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: fakeDb };
delete require.cache[notificationsPath];
delete require.cache[superAdminPath];
const notificationsController = require('../controllers/notificationsController');
const superAdminController = require('../controllers/super-admin-controller');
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

test('hotel users can delete only notifications addressed to their account', async () => {
    const calls = [];
    queryHandler = async (statement, values) => {
        calls.push({ statement, values });
        if (statement.startsWith('SELECT user_id, hotel_id')) {
            return [[{ user_id: 31, hotel_id: 7 }]];
        }
        return [{ affectedRows: 1 }];
    };
    const response = createResponse();
    await notificationsController.deleteNotification({
        user: { userId: 31, role: 'receptionist' },
        params: { id: '84' }
    }, response);

    assert.equal(response.statusCode, 200);
    assert.equal(response.body.message, 'Notification deleted.');
    assert.match(calls[1].statement, /notification_id = \? AND hotel_id = \? AND recipient_user_id = \?/);
    assert.deepEqual(calls[1].values, [84, 7, 31]);
});

test('guests can delete notifications addressed to their account', async () => {
    let deleteValues;
    queryHandler = async (statement, values) => {
        if (statement.startsWith('SELECT user_id, hotel_id')) {
            return [[{ user_id: 55, hotel_id: 7 }]];
        }
        deleteValues = values;
        return [{ affectedRows: 1 }];
    };
    const response = createResponse();
    await notificationsController.deleteNotification({
        user: { userId: 55, role: 'guest' },
        params: { id: '85' }
    }, response);

    assert.equal(response.statusCode, 200);
    assert.deepEqual(deleteValues, [85, 7, 55]);
});

test("users cannot delete another recipient's notifications", async () => {
    queryHandler = async (statement) => {
        if (statement.startsWith('SELECT user_id, hotel_id')) {
            return [[{ user_id: 31, hotel_id: 7 }]];
        }
        return [{ affectedRows: 0 }];
    };
    const response = createResponse();
    await notificationsController.deleteNotification({
        user: { userId: 31, role: 'staff' },
        params: { id: '86' }
    }, response);

    assert.equal(response.statusCode, 404);
    assert.equal(response.body.message, 'Notification not found.');
});

test('Super Admin can delete only their own notifications', async () => {
    let query;
    queryHandler = async (statement, values) => {
        query = { statement, values };
        return [{ affectedRows: 1 }];
    };
    const response = createResponse();
    await superAdminController.deleteSuperAdminNotification({
        user: { userId: 3 },
        params: { notificationId: '91' }
    }, response);

    assert.equal(response.statusCode, 200);
    assert.equal(response.body.message, 'Notification deleted.');
    assert.match(query.statement, /notification_id = \? AND recipient_user_id = \?/);
    assert.deepEqual(query.values, [91, 3]);
});

test("Super Admin cannot delete another recipient's notifications", async () => {
    let query;
    queryHandler = async (statement, values) => {
        query = { statement, values };
        return [{ affectedRows: 0 }];
    };
    const response = createResponse();
    await superAdminController.deleteSuperAdminNotification({
        user: { userId: 3 },
        params: { notificationId: '92' }
    }, response);

    assert.equal(response.statusCode, 404);
    assert.equal(response.body.message, 'Notification not found.');
    assert.deepEqual(query.values, [92, 3]);
});
