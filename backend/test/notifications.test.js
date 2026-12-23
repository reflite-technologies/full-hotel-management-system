const assert = require('node:assert/strict');
const test = require('node:test');
const { notifyHotelRoles, notifySuperAdmins, notifyUser } = require('../services/notifications');

test('sends an in-app notification to an explicit guest account', async () => {
    const calls = [];
    const executor = {
        async query(sql, params) {
            calls.push({ sql, params });
            return [{ affectedRows: 1 }];
        }
    };

    await notifyUser(executor, {
        hotelId: 42,
        userId: 55,
        actorUserId: 10,
        eventType: 'reservation.confirmed',
        title: 'Reservation confirmed',
        message: 'Your reservation is confirmed.',
        targetUrl: '/guests/reservations.html'
    });

    assert.equal(calls.length, 1);
    assert.match(calls[0].sql, /INSERT INTO notifications/);
    assert.deepEqual(calls[0].params, [
        42,
        55,
        10,
        'reservation.confirmed',
        'Reservation confirmed',
        'Your reservation is confirmed.',
        '/guests/reservations.html'
    ]);
});

test('skips explicit user notifications for invalid recipient IDs', async () => {
    let queries = 0;
    await notifyUser({ async query() { queries += 1; } }, {
        hotelId: 42,
        userId: 0,
        eventType: 'reservation.confirmed',
        title: 'Reservation confirmed',
        message: 'Your reservation is confirmed.'
    });
    assert.equal(queries, 0);
});

test('dispatches hotel notifications to matching roles and explicit users once', async () => {
    const calls = [];
    const executor = {
        async query(sql, params) {
            calls.push({ sql, params });
            if (sql.startsWith('SELECT user_id, role')) {
                return [[
                    { user_id: 7, role: 'manager' },
                    { user_id: 8, role: 'admin' },
                    { user_id: 9, role: 'staff' }
                ]];
            }
            return [{ affectedRows: 3 }];
        }
    };

    await notifyHotelRoles(executor, {
        hotelId: 42,
        roles: ['manager', 'admin'],
        userIds: [9, 8, -1],
        actorUserId: 99,
        eventType: 'task.assigned',
        title: 'Work assigned',
        message: 'A task was assigned.',
        targetUrls: {
            manager: '/manager/operations.html',
            staff: '/staff/tasks.html'
        }
    });

    assert.equal(calls.length, 2);
    assert.match(calls[0].sql, /hotel_id = \? AND \(role IN \(\?, \?\) OR user_id IN \(\?, \?\)\)/);
    assert.deepEqual(calls[0].params, [42, 'manager', 'admin', 9, 8]);
    assert.match(calls[1].sql, /INSERT INTO notifications/);
    const inserted = calls[1].params;
    assert.equal(inserted.length, 21);
    assert.deepEqual([inserted[1], inserted[8], inserted[15]], [7, 8, 9]);
    assert.equal(inserted[6], '/manager/operations.html');
    assert.equal(inserted[13], '/administrator/dashboard.html');
    assert.equal(inserted[20], '/staff/tasks.html');
});

test('skips database work when no eligible role or user is provided', async () => {
    let queries = 0;
    const executor = {
        async query() {
            queries += 1;
            return [[]];
        }
    };

    await notifyHotelRoles(executor, {
        hotelId: 42,
        roles: ['super_admin'],
        userIds: [0, -5],
        eventType: 'task.assigned',
        title: 'Work assigned',
        message: 'A task was assigned.'
    });

    assert.equal(queries, 0);
});

test('sends hotel registration notifications only to Super Admin recipients', async () => {
    const calls = [];
    const executor = {
        async query(sql, params) {
            calls.push({ sql, params });
            if (sql.startsWith('SELECT user_id FROM users')) {
                return [[{ user_id: 3 }, { user_id: 4 }]];
            }
            return [{ affectedRows: 2 }];
        }
    };

    await notifySuperAdmins(executor, {
        hotelId: 42,
        actorUserId: 99,
        eventType: 'hotel.registered',
        title: 'New hotel registration',
        message: 'Hotel 42 registered.',
        targetUrl: 'hotel-management.html'
    });

    assert.equal(calls.length, 2);
    assert.deepEqual(calls[0].params, ['super_admin']);
    assert.match(calls[1].sql, /INSERT INTO super_admin_notifications/);
    assert.equal(calls[1].params.length, 14);
    assert.deepEqual([calls[1].params[1], calls[1].params[8]], [3, 4]);
    assert.equal(calls[1].params[3], 'hotel.registered');
});
