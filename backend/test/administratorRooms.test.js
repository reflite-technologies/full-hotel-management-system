const assert = require('node:assert/strict');
const test = require('node:test');

const dbPath = require.resolve('../config/db');
const notificationsPath = require.resolve('../services/notifications');
const controllerPath = require.resolve('../controllers/administratorController');
const originalDbModule = require.cache[dbPath];
const originalNotificationsModule = require.cache[notificationsPath];
let connectionFactory;

const fakeDb = {
    query: async () => {
        throw new Error('Unexpected non-transactional query.');
    },
    getConnection: async () => connectionFactory()
};
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: fakeDb };
require.cache[notificationsPath] = {
    id: notificationsPath,
    filename: notificationsPath,
    loaded: true,
    exports: { notifyHotelRoles: async () => {} }
};
delete require.cache[controllerPath];
const administratorController = require('../controllers/administratorController');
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

test('rejects reducing hotel floors below a floor that still contains rooms', async () => {
    let updated = false;
    connectionFactory = async () => createConnection(async (sql) => {
        if (sql.includes('SELECT hotel_id FROM hotels')) return [[{ hotel_id: 7 }], []];
        if (sql.includes('SELECT d.floor')) return [[{ floor: '2nd Floor' }], []];
        if (sql.startsWith('UPDATE hotels')) updated = true;
        return [{ affectedRows: 1 }, []];
    });

    const response = createResponse();
    await administratorController.updateHotelFloorCount(
        { user: { hotel_id: 7 }, body: { numberOfFloors: 2 } },
        response
    );

    assert.equal(response.statusCode, 409);
    assert.equal(updated, false);
});

test('creates a conference hall without requiring a bed type', async () => {
    let insertedRoom;
    let insertedDetails;
    connectionFactory = async () => createConnection(async (sql, params) => {
        if (sql.includes('SELECT number_of_floors')) return [[{ number_of_floors: 3 }], []];
        if (sql.startsWith('INSERT INTO rooms')) {
            insertedRoom = params;
            return [{ insertId: 81 }, []];
        }
        if (sql.includes('INSERT INTO administrator_room_details')) insertedDetails = params;
        return [{ affectedRows: 1 }, []];
    });

    const response = createResponse();
    await administratorController.createRoom({
        user: { hotel_id: 7, userId: 2 },
        body: {
            roomNumber: 'Hall A',
            floor: '2nd Floor',
            roomType: 'Conference Hall',
            bedType: '',
            capacity: 500,
            rate: 10000,
            status: 'available',
            features: ['Free Wi-Fi', 'Projector']
        }
    }, response);

    assert.equal(response.statusCode, 201);
    assert.equal(insertedRoom[2], 'Conference Hall');
    assert.equal(insertedRoom[3], 10000);
    assert.equal(insertedDetails[4], 500);
    assert.equal(insertedDetails[3], '');
    assert.deepEqual(JSON.parse(insertedDetails[5]), ['Free Wi-Fi', 'Projector']);
});

test('rejects rooms on floors outside the hotel floor count', async () => {
    let insertedRoom = false;
    connectionFactory = async () => createConnection(async (sql) => {
        if (sql.includes('SELECT number_of_floors')) return [[{ number_of_floors: 3 }], []];
        if (sql.startsWith('INSERT INTO rooms')) insertedRoom = true;
        return [{ affectedRows: 1 }, []];
    });

    const response = createResponse();
    await administratorController.createRoom({
        user: { hotel_id: 7, userId: 2 },
        body: {
            roomNumber: '301',
            floor: '3rd Floor',
            roomType: 'Suite',
            bedType: 'King Bed',
            capacity: 2,
            rate: 10000,
            status: 'available'
        }
    }, response);

    assert.equal(response.statusCode, 422);
    assert.equal(insertedRoom, false);
});
