const bcrypt = require('bcrypt');
const crypto = require('crypto');
const db = require('../config/db');
const { notifyHotelRoles } = require('../services/notifications');
const { HOTEL_CURRENCY } = require('../services/hotelCurrency');
const {
    listStaffScheduleRequests,
    reviewStaffScheduleRequest
} = require('../services/staffScheduleRequests');
const {
    createImportTemplate,
    getTemplateDefinition,
    parseImportWorkbook
} = require('../services/administratorSpreadsheet');

const roomStatuses = new Map([
    ['available', 'available'],
    ['occupied', 'occupied'],
    ['reserved', 'reserved'],
    ['maintenance', 'maintenance']
]);
const reservationStatuses = new Map([
    ['pending', 'pending'],
    ['confirmed', 'confirmed'],
    ['checked in', 'checked_in'],
    ['checked out', 'checked_out'],
    ['cancelled', 'cancelled']
]);
const paymentMethods = new Set(['Mpesa', 'Cash', 'Card', 'Bank Transfer']);
const refundStatuses = new Set(['Pending', 'Approved', 'Processed', 'Rejected']);
const allowedUserRoles = new Set(['staff', 'receptionist', 'guest', 'accountant', 'manager']);
const allowedRoomTypes = new Set(['Single', 'Double', 'Deluxe', 'Suite', 'Conference Hall']);
const MIN_FLOORS = 1;
const MAX_FLOORS = 200;

function hotelIdFor(req, res) {
    const hotelId = Number(req.user.hotel_id);
    if (!Number.isSafeInteger(hotelId) || hotelId < 1) {
        res.status(409).json({ message: 'Your account is not assigned to a hotel.' });
        return null;
    }
    return hotelId;
}

function text(value, maxLength = 255) {
    return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}

function numericId(value) {
    const id = Number(value);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function floorIndex(value) {
    if (value === 'Ground Floor' || value === '') return 0;
    const match = typeof value === 'string' && value.match(/^(\d+)(?:st|nd|rd|th) Floor$/);
    if (!match) return -1;
    const index = Number(match[1]);
    if (index < 1) return -1;
    const suffix = index % 100 >= 11 && index % 100 <= 13
        ? 'th'
        : ({ 1: 'st', 2: 'nd', 3: 'rd' }[index % 10] || 'th');
    return value === `${index}${suffix} Floor` ? index : -1;
}

function floorIsInRange(floor, numberOfFloors) {
    const index = floorIndex(floor);
    return index >= 0 && index < numberOfFloors;
}

function dateValue(value) {
    return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
        !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) &&
        new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
}

function parseJson(value, fallback) {
    if (value === null || value === undefined) return fallback;
    if (typeof value === 'object') return value;
    try {
        return JSON.parse(value);
    } catch {
        return fallback;
    }
}

function fail(res, status, message) {
    return res.status(status).json({ message });
}

function reportError(res, error, action) {
    if (error.code === 'ER_DUP_ENTRY') {
        return fail(res, 409, 'That ID or reference already exists.');
    }
    console.error(`Administrator ${action} error:`, error.message);
    return fail(res, 500, `Unable to ${action}.`);
}

async function loadRooms(hotelId) {
    const [rows] = await db.query(
        `SELECT r.room_id, r.room_number, r.room_type, r.price_per_night, r.description, r.status,
                d.floor, d.bed_type, d.capacity, d.features, d.images, d.maintenance_info,
                d.maintenance_priority
         FROM rooms r
         LEFT JOIN administrator_room_details d
           ON d.room_id = r.room_id AND d.hotel_id = r.hotel_id
         WHERE r.hotel_id = ?
         ORDER BY r.room_number`,
        [hotelId]
    );
    const [reservations] = await db.query(
        `SELECT room_id, check_in_date, check_out_date, reservation_status
         FROM reservations
         WHERE hotel_id = ?
           AND COALESCE(reservation_status, 'pending') NOT IN ('cancelled', 'checked_out', 'rejected')
           AND check_out_date >= CURDATE()
         ORDER BY check_in_date, reservation_id`,
        [hotelId]
    );
    return rows.map((room) => ({
        ...room,
        id: room.room_id,
        room_no: room.room_number,
        floor: room.floor || 'Ground Floor',
        bed_type: room.bed_type || (room.room_type === 'Conference Hall' ? '' : 'Queen Size'),
        capacity: Number(room.capacity || 1),
        rate_per_night: Number(room.price_per_night || 0),
        status: String(room.status || 'available').replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()),
        current_guest: '',
        reserved_periods: reservations
            .filter((reservation) => Number(reservation.room_id) === Number(room.room_id))
            .map((reservation) => ({
                check_in: reservation.check_in_date,
                check_out: reservation.check_out_date,
                status: reservation.reservation_status || 'pending'
            })),
        features: parseJson(room.features, []),
        images: parseJson(room.images, [])
    }));
}

function roomInput(body) {
    const status = roomStatuses.get(text(body.status, 32).toLowerCase());
    const room = {
        roomNumber: text(body.roomNumber || body.room_no, 40),
        floor: text(body.floor, 40),
        roomType: text(body.roomType || body.room_type, 60),
        bedType: text(body.bedType || body.bed_type, 40),
        capacity: Number(body.capacity),
        rate: Number(body.rate ?? body.rate_per_night ?? body.price_per_night),
        status,
        maintenanceInfo: text(body.maintenanceInfo || body.maintenance_info, 2000),
        maintenancePriority: text(body.maintenancePriority || body.maintenance_priority, 16),
        features: Array.isArray(body.features) ? body.features.filter((item) => typeof item === 'string').slice(0, 20) : [],
        images: Array.isArray(body.images) ? body.images.filter((image) =>
            image && typeof image.name === 'string' && typeof image.src === 'string' &&
            /^data:image\/(?:png|jpeg|webp);base64,/.test(image.src) && image.src.length <= 1_500_000
        ).slice(0, 5) : []
    };
    if (!room.roomNumber || !allowedRoomTypes.has(room.roomType) || !room.floor ||
        (room.roomType !== 'Conference Hall' && !room.bedType) ||
        !Number.isSafeInteger(room.capacity) || room.capacity < 1 ||
        room.capacity > (room.roomType === 'Conference Hall' ? 65535 : 100) ||
        !Number.isFinite(room.rate) || room.rate < 0 || !room.status) {
        return { error: 'Enter a room number, floor, room type, valid capacity, rate, and status. Bed type is required except for conference halls.' };
    }
    if (room.status === 'maintenance' && !room.maintenanceInfo) {
        return { error: 'Add maintenance information for rooms under maintenance.' };
    }
    if (!['Low', 'Medium', 'High', 'Urgent', ''].includes(room.maintenancePriority)) {
        return { error: 'Choose a valid maintenance priority.' };
    }
    return { room };
}

async function getHotelFloorCount(connection, hotelId) {
    const [[hotel]] = await connection.query(
        'SELECT number_of_floors FROM hotels WHERE hotel_id = ? FOR UPDATE',
        [hotelId]
    );
    return Number(hotel?.number_of_floors) || 0;
}

async function writeRoomDetails(connection, roomId, hotelId, room) {
    await connection.query(
        `INSERT INTO administrator_room_details
            (room_id, hotel_id, floor, bed_type, capacity, features, images, maintenance_info, maintenance_priority)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE floor = VALUES(floor), bed_type = VALUES(bed_type),
            capacity = VALUES(capacity), features = VALUES(features), images = VALUES(images),
            maintenance_info = VALUES(maintenance_info), maintenance_priority = VALUES(maintenance_priority)`,
        [
            roomId, hotelId, room.floor, room.bedType, room.capacity,
            JSON.stringify(room.features), JSON.stringify(room.images),
            room.status === 'maintenance' ? room.maintenanceInfo : null,
            room.status === 'maintenance' ? room.maintenancePriority || 'Medium' : null
        ]
    );
}

exports.listRooms = async (req, res) => {
    const hotelId = hotelIdFor(req, res);
    if (!hotelId) return;
    try {
        const [[hotel]] = await db.query(
            'SELECT number_of_floors FROM hotels WHERE hotel_id = ?',
            [hotelId]
        );
        if (!hotel) return fail(res, 404, 'Hotel not found.');
        const rooms = await loadRooms(hotelId);
        return res.json({ rooms, numberOfFloors: Number(hotel.number_of_floors) });
    } catch (error) {
        return reportError(res, error, 'load rooms');
    }
};

exports.updateHotelFloorCount = async (req, res) => {
    const hotelId = hotelIdFor(req, res);
    if (!hotelId) return;
    const numberOfFloors = Number(req.body?.numberOfFloors);
    if (!Number.isSafeInteger(numberOfFloors) || numberOfFloors < MIN_FLOORS || numberOfFloors > MAX_FLOORS) {
        return fail(res, 422, `Enter a whole number of floors between ${MIN_FLOORS} and ${MAX_FLOORS}, including the ground floor.`);
    }

    let connection;
    try {
        connection = await db.getConnection();
        await connection.beginTransaction();
        const [[hotel]] = await connection.query(
            'SELECT hotel_id FROM hotels WHERE hotel_id = ? FOR UPDATE',
            [hotelId]
        );
        if (!hotel) {
            await connection.rollback();
            return fail(res, 404, 'Hotel not found.');
        }
        const [roomFloors] = await connection.query(
            `SELECT d.floor
             FROM rooms r
             LEFT JOIN administrator_room_details d
               ON d.room_id = r.room_id AND d.hotel_id = r.hotel_id
             WHERE r.hotel_id = ?`,
            [hotelId]
        );
        if (roomFloors.some(({ floor }) => {
            const index = floorIndex(floor || '');
            return index >= numberOfFloors;
        })) {
            await connection.rollback();
            return fail(res, 409, 'Move rooms on floors above the new limit to a valid floor before reducing the hotel floor count.');
        }
        await connection.query(
            'UPDATE hotels SET number_of_floors = ? WHERE hotel_id = ?',
            [numberOfFloors, hotelId]
        );
        await connection.commit();
        return res.json({ message: 'Hotel floor count updated.', numberOfFloors });
    } catch (error) {
        if (connection) await connection.rollback();
        return reportError(res, error, 'update hotel floor count');
    } finally {
        connection?.release();
    }
};

exports.createRoom = async (req, res) => {
    const hotelId = hotelIdFor(req, res);
    if (!hotelId) return;
    const { room, error } = roomInput(req.body);
    if (error) return fail(res, 422, error);
    let connection;
    try {
        connection = await db.getConnection();
        await connection.beginTransaction();
        const numberOfFloors = await getHotelFloorCount(connection, hotelId);
        if (!numberOfFloors) {
            await connection.rollback();
            return fail(res, 404, 'Hotel not found.');
        }
        if (!floorIsInRange(room.floor, numberOfFloors)) {
            await connection.rollback();
            return fail(res, 422, 'Choose a floor within this hotel\'s configured floor count.');
        }
        const [result] = await connection.query(
            `INSERT INTO rooms (hotel_id, room_number, room_type, price_per_night, description, status)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [hotelId, room.roomNumber, room.roomType, room.rate, room.maintenanceInfo || '', room.status]
        );
        await writeRoomDetails(connection, result.insertId, hotelId, room);
        await notifyHotelRoles(connection, {
            hotelId,
            roles: ['manager', 'admin', 'hotel_admin', 'receptionist'],
            actorUserId: req.user.userId,
            eventType: 'room.created',
            title: 'Room added',
            message: `Room ${room.roomNumber} was added with status ${room.status}.`,
            targetUrls: {
                manager: '/manager/operations.html',
                admin: '/administrator/rooms.html',
                hotel_admin: '/administrator/rooms.html',
                receptionist: '/receptionist/dashboard.html'
            }
        });
        await connection.commit();
        return res.status(201).json({ id: result.insertId, message: 'Room created.' });
    } catch (error) {
        if (connection) await connection.rollback();
        return reportError(res, error, 'create room');
    } finally {
        connection?.release();
    }
};

exports.updateRoom = async (req, res) => {
    const hotelId = hotelIdFor(req, res);
    if (!hotelId) return;
    const roomId = numericId(req.params.id);
    const { room, error } = roomInput(req.body);
    if (!roomId) return fail(res, 400, 'A valid room ID is required.');
    if (error) return fail(res, 422, error);
    let connection;
    try {
        connection = await db.getConnection();
        await connection.beginTransaction();
        const numberOfFloors = await getHotelFloorCount(connection, hotelId);
        if (!numberOfFloors) {
            await connection.rollback();
            return fail(res, 404, 'Hotel not found.');
        }
        if (!floorIsInRange(room.floor, numberOfFloors)) {
            await connection.rollback();
            return fail(res, 422, 'Choose a floor within this hotel\'s configured floor count.');
        }
        const [[previousRoom]] = await connection.query(
            'SELECT room_number, status FROM rooms WHERE room_id = ? AND hotel_id = ? FOR UPDATE',
            [roomId, hotelId]
        );
        if (!previousRoom) {
            await connection.rollback();
            return fail(res, 404, 'Room not found.');
        }
        await connection.query(
            `UPDATE rooms SET room_number = ?, room_type = ?, price_per_night = ?, description = ?, status = ?
             WHERE room_id = ? AND hotel_id = ?`,
            [room.roomNumber, room.roomType, room.rate, room.maintenanceInfo || '', room.status, roomId, hotelId]
        );
        await writeRoomDetails(connection, roomId, hotelId, room);
        if (String(previousRoom.status).toLowerCase() !== room.status) {
            await notifyHotelRoles(connection, {
                hotelId,
                roles: ['manager', 'admin', 'hotel_admin', 'receptionist'],
                actorUserId: req.user.userId,
                eventType: 'room.status_changed',
                title: room.status === 'maintenance' ? 'Room under maintenance' : 'Room status changed',
                message: `Room ${previousRoom.room_number} changed from ${previousRoom.status} to ${room.status}.`,
                targetUrls: {
                    manager: '/manager/operations.html',
                    admin: '/administrator/rooms.html',
                    hotel_admin: '/administrator/rooms.html',
                    receptionist: '/receptionist/dashboard.html'
                }
            });
        }
        await connection.commit();
        return res.json({ message: 'Room updated.' });
    } catch (error) {
        if (connection) await connection.rollback();
        return reportError(res, error, 'update room');
    } finally {
        connection?.release();
    }
};

exports.deleteRoom = async (req, res) => {
    const hotelId = hotelIdFor(req, res);
    if (!hotelId) return;
    const roomId = numericId(req.params.id);
    if (!roomId) return fail(res, 400, 'A valid room ID is required.');
    try {
        const [linkedReservations] = await db.query(
            'SELECT reservation_id FROM reservations WHERE room_id = ? AND hotel_id = ? LIMIT 1',
            [roomId, hotelId]
        );
        if (linkedReservations.length) {
            return fail(res, 409, 'This room has reservation history and cannot be removed.');
        }
        await db.query('DELETE FROM administrator_room_details WHERE room_id = ? AND hotel_id = ?', [roomId, hotelId]);
        const [result] = await db.query('DELETE FROM rooms WHERE room_id = ? AND hotel_id = ?', [roomId, hotelId]);
        if (!result.affectedRows) return fail(res, 404, 'Room not found.');
        return res.json({ message: 'Room removed.' });
    } catch (error) {
        return reportError(res, error, 'delete room');
    }
};

function reservationInput(body) {
    const status = reservationStatuses.get(text(body.status, 32).toLowerCase());
    const paymentStatus = text(body.paymentStatus || 'Unpaid', 24);
    const checkIn = text(body.checkIn || body.check_in_date, 10);
    const checkOut = text(body.checkOut || body.check_out_date, 10);
    const amount = Number(body.amount ?? body.total_price);
    const amountPaid = Number(body.amountPaid ?? 0);
    const reservation = {
        guest: text(body.guest || body.guest_name, 150),
        room: text(body.room || body.room_no || body.room_number, 40),
        checkIn,
        checkOut,
        notes: text(body.notes, 2000),
        status: status || 'pending',
        paymentStatus,
        amount,
        amountPaid
    };
    if (!reservation.guest || !reservation.room || !dateValue(checkIn) || !dateValue(checkOut) || checkOut <= checkIn ||
        !Number.isFinite(amount) || amount < 0 || !Number.isFinite(amountPaid) || amountPaid < 0 || amountPaid > amount ||
        !['Unpaid', 'Partially Paid', 'Paid'].includes(paymentStatus)) {
        return { error: 'Enter valid guest, room, dates, amount, and payment details.' };
    }
    return { reservation };
}

exports.listReservations = async (req, res) => {
    const hotelId = hotelIdFor(req, res);
    if (!hotelId) return;
    try {
        const [reservations] = await db.query(
            `SELECT b.reservation_id AS id, b.room_id, r.room_number AS room_no, r.room_type,
                    b.check_in_date AS check_in, b.check_out_date AS check_out,
                    b.total_price AS amount, b.reservation_status AS status, b.created_at,
                    COALESCE(d.guest_name, u.name, 'Guest') AS guest_name,
                    COALESCE(d.notes, '') AS notes,
                    COALESCE(d.payment_status, 'Unpaid') AS payment_status,
                    COALESCE(d.amount_paid, 0) AS amount_paid,
                    GREATEST(0, b.total_price - COALESCE(d.amount_paid, 0)) AS balance
             FROM reservations b
             JOIN rooms r ON r.room_id = b.room_id AND r.hotel_id = b.hotel_id
             LEFT JOIN users u ON u.user_id = b.user_id
             LEFT JOIN administrator_reservation_details d
               ON d.reservation_id = b.reservation_id AND d.hotel_id = b.hotel_id
             WHERE b.hotel_id = ?
             ORDER BY b.created_at DESC, b.reservation_id DESC`,
            [hotelId]
        );
        return res.json({
            reservations: reservations.map((reservation) => ({
                ...reservation,
                status: String(reservation.status || 'pending').replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()),
                amount: Number(reservation.amount || 0),
                amount_paid: Number(reservation.amount_paid || 0),
                balance: Number(reservation.balance || 0)
            }))
        });
    } catch (error) {
        return reportError(res, error, 'load reservations');
    }
};

async function findReservationRoom(connection, hotelId, roomNumber) {
    const [rooms] = await connection.query(
        'SELECT room_id, price_per_night FROM rooms WHERE hotel_id = ? AND room_number = ? FOR UPDATE',
        [hotelId, roomNumber]
    );
    return rooms[0] || null;
}

async function assertRoomDatesAvailable(connection, hotelId, roomId, checkIn, checkOut, reservationId = null) {
    const [conflicts] = await connection.query(
        `SELECT reservation_id FROM reservations
         WHERE hotel_id = ? AND room_id = ?
           AND reservation_status NOT IN ('cancelled', 'checked_out')
           AND check_in_date < ? AND check_out_date > ?
           AND (? IS NULL OR reservation_id <> ?)
         LIMIT 1`,
        [hotelId, roomId, checkOut, checkIn, reservationId, reservationId]
    );
    return conflicts.length === 0;
}

async function writeReservationDetails(connection, reservationId, hotelId, reservation) {
    await connection.query(
        `INSERT INTO administrator_reservation_details
            (reservation_id, hotel_id, guest_name, notes, payment_status, amount_paid)
         VALUES (?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE guest_name = VALUES(guest_name), notes = VALUES(notes),
            payment_status = VALUES(payment_status), amount_paid = VALUES(amount_paid)`,
        [reservationId, hotelId, reservation.guest, reservation.notes, reservation.paymentStatus, reservation.amountPaid]
    );
}

function reservationPaymentStatus(amount, amountPaid) {
    if (amountPaid >= amount && amount > 0) return 'Paid';
    if (amountPaid > 0) return 'Partially Paid';
    return 'Unpaid';
}

async function recalculateReservationPayment(connection, hotelId, reservationId) {
    if (!reservationId) return;
    const [[reservation]] = await connection.query(
        `SELECT b.reservation_id, b.total_price,
                COALESCE(d.guest_name, u.name, 'Guest') AS guest_name,
                COALESCE(d.notes, '') AS notes,
                COALESCE(SUM(p.amount_paid), 0) AS amount_paid
         FROM reservations b
         LEFT JOIN administrator_payments p
           ON p.reservation_id = b.reservation_id AND p.hotel_id = b.hotel_id
         LEFT JOIN users u ON u.user_id = b.user_id
         LEFT JOIN administrator_reservation_details d
           ON d.reservation_id = b.reservation_id AND d.hotel_id = b.hotel_id
         WHERE b.hotel_id = ? AND b.reservation_id = ?
         GROUP BY b.reservation_id, b.total_price, d.guest_name, d.notes, u.name
         FOR UPDATE`,
        [hotelId, reservationId]
    );
    if (!reservation) return;
    const total = Number(reservation.total_price || 0);
    const amountPaid = Math.min(total, Number(reservation.amount_paid || 0));
    const [updated] = await connection.query(
        `UPDATE administrator_reservation_details
         SET amount_paid = ?, payment_status = ?
         WHERE hotel_id = ? AND reservation_id = ?`,
        [amountPaid, reservationPaymentStatus(total, amountPaid), hotelId, reservationId]
    );
    if (!updated.affectedRows) {
        await connection.query(
            `INSERT INTO administrator_reservation_details
                (reservation_id, hotel_id, guest_name, notes, payment_status, amount_paid)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [reservationId, hotelId, reservation.guest_name, reservation.notes,
                reservationPaymentStatus(total, amountPaid), amountPaid]
        );
    }
}

async function findReservationForPayment(connection, hotelId, guestName, roomNumber) {
    const [reservations] = await connection.query(
        `SELECT b.reservation_id, b.total_price, r.room_number,
                COALESCE(d.guest_name, u.name, 'Guest') AS guest_name,
                COALESCE(d.amount_paid, 0) AS amount_paid
         FROM reservations b
         JOIN rooms r ON r.room_id = b.room_id AND r.hotel_id = b.hotel_id
         LEFT JOIN users u ON u.user_id = b.user_id
         LEFT JOIN administrator_reservation_details d
           ON d.reservation_id = b.reservation_id AND d.hotel_id = b.hotel_id
         WHERE b.hotel_id = ? AND r.room_number = ?
           AND b.reservation_status NOT IN ('cancelled', 'checked_out')
         ORDER BY b.check_out_date ASC, b.reservation_id ASC
         FOR UPDATE`,
        [hotelId, roomNumber]
    );
    const normalizedGuest = guestName.trim().toLocaleLowerCase();
    const matching = reservations.filter((reservation) =>
        String(reservation.guest_name || '').trim().toLocaleLowerCase() === normalizedGuest
    );
    if (!matching.length) return null;
    return matching.find((reservation) =>
        Number(reservation.amount_paid) < Number(reservation.total_price)
    ) || matching[0];
}

async function syncReservationPayment(connection, hotelId, reservationId, reservation) {
    const [automatic] = await connection.query(
        `SELECT id FROM administrator_payments
         WHERE hotel_id = ? AND reservation_id = ?
           AND payment_details = 'Automatic payment recorded at reservation'
         LIMIT 1`,
        [hotelId, reservationId]
    );
    if (reservation.amountPaid > 0) {
        const receipt = `RES-${String(reservationId).padStart(6, '0')}`;
        const paidStatus = reservationPaymentStatus(reservation.amount, reservation.amountPaid);
        if (automatic.length) {
            await connection.query(
                `UPDATE administrator_payments
                 SET payment_ref = ?, payment_date = ?, guest_name = ?, room_number = ?,
                     amount = ?, amount_paid = ?, status = ?
                 WHERE hotel_id = ? AND id = ?`,
                [receipt, reservation.checkIn, reservation.guest, reservation.room,
                    reservation.amount, reservation.amountPaid, paidStatus, hotelId, automatic[0].id]
            );
        } else {
            await connection.query(
                `INSERT INTO administrator_payments
                    (hotel_id, reservation_id, payment_ref, payment_date, guest_name, room_number,
                     method, payment_details, amount, amount_paid, status)
                 VALUES (?, ?, ?, ?, ?, ?, 'Cash', 'Automatic payment recorded at reservation', ?, ?, ?)`,
                [hotelId, reservationId, receipt, reservation.checkIn,
                    reservation.guest, reservation.room, reservation.amount, reservation.amountPaid, paidStatus]
            );
        }
    } else if (automatic.length) {
        await connection.query(
            'DELETE FROM administrator_payments WHERE hotel_id = ? AND id = ?',
            [hotelId, automatic[0].id]
        );
    }
    await recalculateReservationPayment(connection, hotelId, reservationId);
}

exports.createReservation = async (req, res) => {
    const hotelId = hotelIdFor(req, res);
    if (!hotelId) return;
    const { reservation, error } = reservationInput(req.body);
    if (error) return fail(res, 422, error);
    let connection;
    try {
        connection = await db.getConnection();
        await connection.beginTransaction();
        const [settingsRows] = await connection.query(
            'SELECT settings FROM administrator_settings WHERE hotel_id = ?',
            [hotelId]
        );
        const preferences = {
            ...defaultSettings,
            ...parseJson(settingsRows[0]?.settings, {})
        };
        if (preferences.requireDeposit === true && reservation.amount > 0 && reservation.amountPaid <= 0) {
            await connection.rollback();
            return fail(res, 422, 'A deposit is required before this reservation can be created.');
        }
        if (preferences.allowWalkins === false && reservation.status === 'checked_in') {
            await connection.rollback();
            return fail(res, 422, 'Walk-in reservations are disabled for this hotel.');
        }
        if (preferences.autoConfirmBookings === true) reservation.status = 'confirmed';
        const room = await findReservationRoom(connection, hotelId, reservation.room);
        if (!room) {
            await connection.rollback();
            return fail(res, 404, 'Room not found.');
        }
        if (!await assertRoomDatesAvailable(connection, hotelId, room.room_id, reservation.checkIn, reservation.checkOut)) {
            await connection.rollback();
            return fail(res, 409, 'That room is already reserved for part of those dates.');
        }
        const [result] = await connection.query(
            `INSERT INTO reservations
                (hotel_id, user_id, room_id, check_in_date, check_out_date, total_price, reservation_status)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [hotelId, req.user.userId, room.room_id, reservation.checkIn, reservation.checkOut, reservation.amount, reservation.status]
        );
        await writeReservationDetails(connection, result.insertId, hotelId, reservation);
        if (reservation.amountPaid > 0) {
            const receipt = `RES-${String(result.insertId).padStart(6, '0')}`;
            const paidStatus = reservationPaymentStatus(reservation.amount, reservation.amountPaid);
            await connection.query(
                `INSERT INTO administrator_payments
                    (hotel_id, reservation_id, payment_ref, payment_date, guest_name, room_number,
                     method, payment_details, amount, amount_paid, status)
                 VALUES (?, ?, ?, ?, ?, ?, 'Cash', 'Automatic payment recorded at reservation', ?, ?, ?)`,
                [hotelId, result.insertId, receipt, reservation.checkIn,
                    reservation.guest, reservation.room, reservation.amount, reservation.amountPaid, paidStatus]
            );
        }
        await notifyHotelRoles(connection, {
            hotelId,
            roles: ['manager', 'admin', 'hotel_admin', 'receptionist'],
            actorUserId: req.user.userId,
            eventType: reservation.status === 'checked_in' ? 'guest.checked_in' : 'reservation.created',
            title: reservation.status === 'checked_in' ? 'Guest checked in' : 'Reservation created',
            message: `${reservation.guest} ${reservation.status === 'checked_in' ? 'checked in to' : 'booked'} room ${reservation.room} for ${reservation.checkIn} to ${reservation.checkOut}.`,
            targetUrls: {
                manager: '/manager/reservations.html',
                admin: '/administrator/reservations.html',
                hotel_admin: '/administrator/reservations.html',
                receptionist: '/receptionist/dashboard.html'
            }
        });
        if (reservation.amountPaid > 0) {
            await notifyHotelRoles(connection, {
                hotelId,
                roles: ['accountant', 'admin', 'hotel_admin'],
                actorUserId: req.user.userId,
                eventType: 'payment.received',
                title: 'Payment received',
                message: `${reservation.guest} paid ${reservation.amountPaid.toFixed(2)} for room ${reservation.room}.`,
                targetUrls: {
                    accountant: '/accountant/payments.html',
                    admin: '/administrator/payment.html',
                    hotel_admin: '/administrator/payment.html'
                }
            });
        }
        await connection.commit();
        return res.status(201).json({ id: result.insertId, message: 'Reservation created.' });
    } catch (error) {
        if (connection) await connection.rollback();
        return reportError(res, error, 'create reservation');
    } finally {
        connection?.release();
    }
};

exports.updateReservation = async (req, res) => {
    const hotelId = hotelIdFor(req, res);
    if (!hotelId) return;
    const reservationId = numericId(req.params.id);
    const { reservation, error } = reservationInput(req.body);
    if (!reservationId) return fail(res, 400, 'A valid reservation ID is required.');
    if (error) return fail(res, 422, error);
    let connection;
    try {
        connection = await db.getConnection();
        await connection.beginTransaction();
        const [current] = await connection.query(
            'SELECT reservation_id, reservation_status FROM reservations WHERE reservation_id = ? AND hotel_id = ? FOR UPDATE',
            [reservationId, hotelId]
        );
        if (!current.length) {
            await connection.rollback();
            return fail(res, 404, 'Reservation not found.');
        }
        const [[previousDetails]] = await connection.query(
            `SELECT guest_name, amount_paid FROM administrator_reservation_details
             WHERE reservation_id = ? AND hotel_id = ? FOR UPDATE`,
            [reservationId, hotelId]
        );
        const room = await findReservationRoom(connection, hotelId, reservation.room);
        if (!room) {
            await connection.rollback();
            return fail(res, 404, 'Room not found.');
        }
        if (!await assertRoomDatesAvailable(connection, hotelId, room.room_id, reservation.checkIn, reservation.checkOut, reservationId)) {
            await connection.rollback();
            return fail(res, 409, 'That room is already reserved for part of those dates.');
        }
        await connection.query(
            `UPDATE reservations SET room_id = ?, check_in_date = ?, check_out_date = ?,
                total_price = ?, reservation_status = ?
             WHERE reservation_id = ? AND hotel_id = ?`,
            [room.room_id, reservation.checkIn, reservation.checkOut, reservation.amount, reservation.status, reservationId, hotelId]
        );
        await writeReservationDetails(connection, reservationId, hotelId, reservation);
        await syncReservationPayment(connection, hotelId, reservationId, reservation);
        const status = reservation.status;
        if (status !== String(current[0].reservation_status).toLowerCase()) {
            const eventTypes = {
                cancelled: ['reservation.cancelled', 'Reservation cancelled'],
                checked_in: ['guest.checked_in', 'Guest checked in'],
                checked_out: ['reservation.checked_out', 'Guest checked out']
            };
            const event = eventTypes[status];
            if (event) {
                await notifyHotelRoles(connection, {
                    hotelId,
                    roles: ['manager', 'admin', 'hotel_admin', 'receptionist'],
                    actorUserId: req.user.userId,
                    eventType: event[0],
                    title: event[1],
                    message: `${reservation.guest} ${status.replaceAll('_', ' ')} for room ${reservation.room} (reservation #${reservationId}).`,
                    targetUrls: {
                        manager: '/manager/reservations.html',
                        admin: '/administrator/reservations.html',
                        hotel_admin: '/administrator/reservations.html',
                        receptionist: '/receptionist/dashboard.html'
                    }
                });
            }
        }
        if (reservation.amountPaid > Number(previousDetails?.amount_paid || 0)) {
            await notifyHotelRoles(connection, {
                hotelId,
                roles: ['accountant', 'admin', 'hotel_admin'],
                actorUserId: req.user.userId,
                eventType: 'payment.received',
                title: 'Payment received',
                message: `${reservation.guest} paid ${reservation.amountPaid.toFixed(2)} for room ${reservation.room}.`,
                targetUrls: {
                    accountant: '/accountant/payments.html',
                    admin: '/administrator/payment.html',
                    hotel_admin: '/administrator/payment.html'
                }
            });
        }
        await connection.commit();
        return res.json({ message: 'Reservation updated.' });
    } catch (error) {
        if (connection) await connection.rollback();
        return reportError(res, error, 'update reservation');
    } finally {
        connection?.release();
    }
};

exports.deleteReservation = async (req, res) => {
    const hotelId = hotelIdFor(req, res);
    if (!hotelId) return;
    const reservationId = numericId(req.params.id);
    if (!reservationId) return fail(res, 400, 'A valid reservation ID is required.');
    let connection;
    try {
        connection = await db.getConnection();
        await connection.beginTransaction();
        const [[reservation]] = await connection.query(
            `SELECT COALESCE(d.guest_name, u.name, 'Guest') AS guest_name, r.room_number
             FROM reservations b
             JOIN rooms r ON r.room_id = b.room_id AND r.hotel_id = b.hotel_id
             LEFT JOIN users u ON u.user_id = b.user_id
             LEFT JOIN administrator_reservation_details d
               ON d.reservation_id = b.reservation_id AND d.hotel_id = b.hotel_id
             WHERE b.reservation_id = ? AND b.hotel_id = ? FOR UPDATE`,
            [reservationId, hotelId]
        );
        if (!reservation) {
            await connection.rollback();
            return fail(res, 404, 'Reservation not found.');
        }
        await connection.query(
            'DELETE FROM administrator_reservation_details WHERE reservation_id = ? AND hotel_id = ?',
            [reservationId, hotelId]
        );
        await connection.query(
            'DELETE FROM reservations WHERE reservation_id = ? AND hotel_id = ?',
            [reservationId, hotelId]
        );
        await notifyHotelRoles(connection, {
            hotelId,
            roles: ['manager', 'admin', 'hotel_admin', 'receptionist'],
            actorUserId: req.user.userId,
            eventType: 'reservation.cancelled',
            title: 'Reservation cancelled',
            message: `${reservation.guest_name} reservation for room ${reservation.room_number} was removed.`,
            targetUrls: {
                manager: '/manager/reservations.html',
                admin: '/administrator/reservations.html',
                hotel_admin: '/administrator/reservations.html',
                receptionist: '/receptionist/dashboard.html'
            }
        });
        await connection.commit();
        return res.json({ message: 'Reservation removed.' });
    } catch (error) {
        if (connection) await connection.rollback();
        return reportError(res, error, 'delete reservation');
    } finally {
        connection?.release();
    }
};

function inventoryInput(body) {
    const item = {
        id: text(body.id || body.itemId, 64).toUpperCase(),
        name: text(body.name, 150),
        category: text(body.category, 80),
        unit: text(body.unit, 40),
        quantity: Number(body.quantity),
        reorderLevel: Number(body.reorderLevel),
        unitCost: Number(body.unitCost),
        supplier: text(body.supplier, 150)
    };
    if (!item.id || !item.name || !item.category || !item.unit ||
        !Number.isSafeInteger(item.quantity) || item.quantity < 0 ||
        !Number.isSafeInteger(item.reorderLevel) || item.reorderLevel < 0 ||
        !Number.isFinite(item.unitCost) || item.unitCost < 0) {
        return { error: 'Enter valid inventory ID, item details, quantities, and cost.' };
    }
    return { item };
}

exports.listInventory = async (req, res) => {
    const hotelId = hotelIdFor(req, res);
    if (!hotelId) return;
    try {
        const [items] = await db.query(
            `SELECT item_id AS id, item_name AS name, category, unit, in_stock AS quantity,
                    reorder_level AS reorderLevel, unit_cost AS unitCost, supplier
             FROM administrator_inventory WHERE hotel_id = ? ORDER BY item_id`,
            [hotelId]
        );
        return res.json({ items });
    } catch (error) {
        return reportError(res, error, 'load inventory');
    }
};

exports.createInventoryItem = async (req, res) => {
    const hotelId = hotelIdFor(req, res);
    if (!hotelId) return;
    const { item, error } = inventoryInput(req.body);
    if (error) return fail(res, 422, error);
    try {
        await db.query(
            `INSERT INTO administrator_inventory
                (hotel_id, item_id, item_name, category, unit, in_stock, reorder_level, unit_cost, supplier)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [hotelId, item.id, item.name, item.category, item.unit, item.quantity, item.reorderLevel, item.unitCost, item.supplier]
        );
        return res.status(201).json({ message: 'Inventory item created.' });
    } catch (error) {
        return reportError(res, error, 'create inventory item');
    }
};

exports.updateInventoryItem = async (req, res) => {
    const hotelId = hotelIdFor(req, res);
    if (!hotelId) return;
    const itemId = text(req.params.itemId, 64).toUpperCase();
    const { item, error } = inventoryInput({ ...req.body, id: itemId });
    if (error) return fail(res, 422, error);
    try {
        const [result] = await db.query(
            `UPDATE administrator_inventory SET item_name = ?, category = ?, unit = ?, in_stock = ?,
                reorder_level = ?, unit_cost = ?, supplier = ?
             WHERE hotel_id = ? AND item_id = ?`,
            [item.name, item.category, item.unit, item.quantity, item.reorderLevel, item.unitCost, item.supplier, hotelId, itemId]
        );
        if (!result.affectedRows) {
            const [existing] = await db.query(
                'SELECT item_id FROM administrator_inventory WHERE hotel_id = ? AND item_id = ?',
                [hotelId, itemId]
            );
            if (!existing.length) return fail(res, 404, 'Inventory item not found.');
        }
        return res.json({ message: 'Inventory item updated.' });
    } catch (error) {
        return reportError(res, error, 'update inventory item');
    }
};

exports.adjustInventory = async (req, res) => {
    const hotelId = hotelIdFor(req, res);
    if (!hotelId) return;
    const itemId = text(req.params.itemId, 64).toUpperCase();
    const adjustment = Number(req.body.adjustment);
    const operation = req.body.operation;
    if (!itemId || !Number.isSafeInteger(adjustment) || adjustment < 0 ||
        !['receive', 'issue', 'set'].includes(operation)) {
        return fail(res, 422, 'Enter a valid stock adjustment.');
    }
    const expression = operation === 'receive' ? 'in_stock + ?'
        : operation === 'issue' ? 'in_stock - ?' : '?';
    const condition = operation === 'issue' ? ' AND in_stock >= ?' : '';
    const values = operation === 'issue'
        ? [adjustment, hotelId, itemId, adjustment]
        : [adjustment, hotelId, itemId];
    try {
        const [result] = await db.query(
            `UPDATE administrator_inventory SET in_stock = ${expression}
             WHERE hotel_id = ? AND item_id = ?${condition}`,
            values
        );
        if (!result.affectedRows) {
            const [existing] = await db.query(
                'SELECT in_stock FROM administrator_inventory WHERE hotel_id = ? AND item_id = ?',
                [hotelId, itemId]
            );
            if (!existing.length) return fail(res, 404, 'Inventory item not found.');
            if (operation === 'issue' && Number(existing[0].in_stock) < adjustment) {
                return fail(res, 409, 'The issue exceeds current stock.');
            }
        }
        return res.json({ message: 'Stock updated.' });
    } catch (error) {
        return reportError(res, error, 'adjust inventory');
    }
};

exports.deleteInventoryItem = async (req, res) => {
    const hotelId = hotelIdFor(req, res);
    if (!hotelId) return;
    try {
        const [result] = await db.query(
            'DELETE FROM administrator_inventory WHERE hotel_id = ? AND item_id = ?',
            [hotelId, text(req.params.itemId, 64).toUpperCase()]
        );
        if (!result.affectedRows) return fail(res, 404, 'Inventory item not found.');
        return res.json({ message: 'Inventory item removed.' });
    } catch (error) {
        return reportError(res, error, 'delete inventory item');
    }
};

const staffStatuses = new Set(['Active', 'On Leave', 'Inactive']);
const staffShifts = new Set(['Morning', 'Evening', 'Night']);

function staffInput(body) {
    const staff = {
        id: text(body.id || body.staffId, 64).toUpperCase(),
        name: text(body.name, 150),
        role: text(body.role, 100),
        department: text(body.department, 100),
        phone: text(body.phone, 40),
        shift: text(body.shift, 24),
        status: text(body.status || 'Active', 24)
    };
    if (!staff.id || !staff.name || !staff.role || !staff.department || !staff.phone ||
        !staffShifts.has(staff.shift) || !staffStatuses.has(staff.status)) {
        return { error: 'Complete all required staff fields with valid values.' };
    }
    return { staff };
}

exports.listStaff = async (req, res) => {
    const hotelId = hotelIdFor(req, res);
    if (!hotelId) return;
    try {
        const [staff] = await db.query(
            `SELECT staff_id AS id, name, role, department, phone, shift, status
             FROM administrator_staff WHERE hotel_id = ? ORDER BY staff_id`,
            [hotelId]
        );
        return res.json({ staff });
    } catch (error) {
        return reportError(res, error, 'load staff');
    }
};

exports.listScheduleRequests = async (req, res) => {
    const hotelId = hotelIdFor(req, res);
    if (!hotelId) return;
    try {
        return res.json({ requests: await listStaffScheduleRequests(hotelId) });
    } catch (error) {
        return reportError(res, error, 'load staff schedule requests');
    }
};

exports.reviewScheduleRequest = async (req, res) => {
    const hotelId = hotelIdFor(req, res);
    if (!hotelId) return;
    const reviewerUserId = numericId(req.user.userId);
    const requestId = numericId(req.params.id);
    const status = text(req.body?.status, 24).toLowerCase();
    if (!reviewerUserId) return fail(res, 401, 'Your administrator account could not be verified.');
    if (!requestId) return fail(res, 400, 'A valid schedule request ID is required.');
    if (!['approved', 'rejected'].includes(status)) {
        return fail(res, 422, 'Choose Approved or Rejected for the schedule request.');
    }
    try {
        const result = await reviewStaffScheduleRequest({
            hotelId,
            reviewerUserId,
            requestId,
            status: status === 'approved' ? 'Approved' : 'Rejected'
        });
        if (result.error === 'not_found') return fail(res, 404, 'Schedule request not found.');
        if (result.error === 'already_reviewed') {
            return fail(res, 409, 'This schedule request has already been reviewed.');
        }
        return res.json({ message: `Schedule request ${status}.` });
    } catch (error) {
        return reportError(res, error, 'review staff schedule request');
    }
};

exports.createStaff = async (req, res) => {
    const hotelId = hotelIdFor(req, res);
    if (!hotelId) return;
    const { staff, error } = staffInput(req.body);
    if (error) return fail(res, 422, error);
    try {
        await db.query(
            `INSERT INTO administrator_staff (hotel_id, staff_id, name, role, department, phone, shift, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [hotelId, staff.id, staff.name, staff.role, staff.department, staff.phone, staff.shift, staff.status]
        );
        return res.status(201).json({ message: 'Staff member created.' });
    } catch (error) {
        return reportError(res, error, 'create staff member');
    }
};

exports.updateStaff = async (req, res) => {
    const hotelId = hotelIdFor(req, res);
    if (!hotelId) return;
    const staffId = text(req.params.staffId, 64).toUpperCase();
    const { staff, error } = staffInput({ ...req.body, id: staffId });
    if (error) return fail(res, 422, error);
    try {
        const [result] = await db.query(
            `UPDATE administrator_staff SET name = ?, role = ?, department = ?, phone = ?, shift = ?, status = ?
             WHERE hotel_id = ? AND staff_id = ?`,
            [staff.name, staff.role, staff.department, staff.phone, staff.shift, staff.status, hotelId, staffId]
        );
        if (!result.affectedRows) {
            const [existing] = await db.query(
                'SELECT staff_id FROM administrator_staff WHERE hotel_id = ? AND staff_id = ?',
                [hotelId, staffId]
            );
            if (!existing.length) return fail(res, 404, 'Staff member not found.');
        }
        return res.json({ message: 'Staff member updated.' });
    } catch (error) {
        return reportError(res, error, 'update staff member');
    }
};

exports.deleteStaff = async (req, res) => {
    const hotelId = hotelIdFor(req, res);
    if (!hotelId) return;
    try {
        const [result] = await db.query(
            'DELETE FROM administrator_staff WHERE hotel_id = ? AND staff_id = ?',
            [hotelId, text(req.params.staffId, 64).toUpperCase()]
        );
        if (!result.affectedRows) return fail(res, 404, 'Staff member not found.');
        return res.json({ message: 'Staff member removed.' });
    } catch (error) {
        return reportError(res, error, 'delete staff member');
    }
};

function paymentInput(body) {
    const payment = {
        receipt: text(body.receipt || body.payment_ref, 100),
        date: text(body.date || body.payment_date, 10),
        guest: text(body.guest || body.guest_name, 150),
        room: text(body.room || body.room_number, 40),
        method: text(body.method, 40),
        details: text(body.details || body.payment_details, 255),
        amount: Number(body.amount),
        amountPaid: Number(body.amountPaid ?? body.amount_paid)
    };
    if (!dateValue(payment.date) || !payment.guest || !payment.room ||
        !paymentMethods.has(payment.method) || !Number.isFinite(payment.amount) || payment.amount < 0 ||
        !Number.isFinite(payment.amountPaid) || payment.amountPaid < 0 || payment.amountPaid > payment.amount) {
        return { error: 'Complete all required payment fields with valid values.' };
    }
    payment.status = payment.amount > 0 && payment.amountPaid >= payment.amount
        ? 'Paid'
        : payment.amountPaid > 0 ? 'Partially Paid' : 'Unpaid';
    return { payment };
}

exports.listPayments = async (req, res) => {
    const hotelId = hotelIdFor(req, res);
    if (!hotelId) return;
    try {
        const [[payments], [refunds], [expenses]] = await Promise.all([
            db.query(
                `SELECT p.id, p.payment_ref, p.payment_date, p.guest_name, p.room_number,
                        p.method, p.payment_details, p.amount, p.amount_paid, p.status,
                        CASE WHEN p.reservation_id IS NULL
                            THEN GREATEST(COALESCE(p.amount, 0) - COALESCE(p.amount_paid, 0), 0)
                            ELSE GREATEST(
                                COALESCE(r.total_price, p.amount, 0) - COALESCE(d.amount_paid, 0),
                                0
                            )
                        END AS balance
                 FROM administrator_payments p
                 LEFT JOIN reservations r
                   ON r.reservation_id = p.reservation_id AND r.hotel_id = p.hotel_id
                 LEFT JOIN administrator_reservation_details d
                   ON d.reservation_id = p.reservation_id AND d.hotel_id = p.hotel_id
                 WHERE p.hotel_id = ? ORDER BY p.payment_date DESC, p.id DESC`,
                [hotelId]
            ),
            db.query(
                `SELECT r.id, r.refund_ref, r.refund_date, p.payment_ref, p.guest_name, r.amount,
                        r.reason, r.method, r.status
                 FROM administrator_refunds r
                 JOIN administrator_payments p ON p.id = r.payment_id AND p.hotel_id = r.hotel_id
                 WHERE r.hotel_id = ? ORDER BY r.refund_date DESC, r.id DESC`,
                [hotelId]
            ),
            db.query(
                `SELECT id, expense_ref, vendor_name, category, expense_date, amount,
                        payment_method, description
                 FROM accountant_expenses WHERE hotel_id = ?
                 ORDER BY expense_date DESC, id DESC LIMIT 500`,
                [hotelId]
            )
        ]);
        return res.json({ payments, refunds, expenses });
    } catch (error) {
        return reportError(res, error, 'load payments');
    }
};

exports.listAccountantPayroll = async (req, res) => {
    const hotelId = hotelIdFor(req, res);
    if (!hotelId) return;
    try {
        const [payroll] = await db.query(
            `SELECT id, employee_id, employee_name, department, pay_period, pay_date,
                    basic_salary, bonus, deductions, net_salary
             FROM accountant_payroll WHERE hotel_id = ?
             ORDER BY pay_date DESC, id DESC LIMIT 500`,
            [hotelId]
        );
        return res.json({ payroll });
    } catch (error) {
        return reportError(res, error, 'load accountant payroll');
    }
};

exports.createPayment = async (req, res) => {
    const hotelId = hotelIdFor(req, res);
    if (!hotelId) return;
    const { payment, error } = paymentInput(req.body);
    if (error) return fail(res, 422, error);
    let connection;
    try {
        connection = await db.getConnection();
        await connection.beginTransaction();
        const reservation = await findReservationForPayment(connection, hotelId, payment.guest, payment.room);
        const reservationId = reservation?.reservation_id || null;
        if (reservationId) {
            const remaining = Math.max(0, Number(reservation.total_price || 0) - Number(reservation.amount_paid || 0));
            if (payment.amountPaid > remaining) {
                await connection.rollback();
                return fail(res, 422, `The payment exceeds the remaining balance of ${remaining.toFixed(2)}.`);
            }
        }
        const generatedReceipt = `RCPT-${payment.date.replaceAll('-', '')}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
        const [result] = await connection.query(
            `INSERT INTO administrator_payments
                (hotel_id, reservation_id, payment_ref, payment_date, guest_name, room_number,
                 method, payment_details, amount, amount_paid, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [hotelId, reservationId, generatedReceipt, payment.date, payment.guest, payment.room,
                payment.method, payment.details, payment.amount, payment.amountPaid, payment.status]
        );
        await recalculateReservationPayment(connection, hotelId, reservationId);
        if (payment.amountPaid > 0) {
            await notifyHotelRoles(connection, {
                hotelId,
                roles: ['accountant', 'admin', 'hotel_admin'],
                actorUserId: req.user.userId,
                eventType: 'payment.received',
                title: 'Payment received',
                message: `${payment.guest} paid ${payment.amountPaid.toFixed(2)} for room ${payment.room}.`,
                targetUrls: {
                    accountant: '/accountant/payments.html',
                    admin: '/administrator/payment.html',
                    hotel_admin: '/administrator/payment.html'
                }
            });
        }
        await connection.commit();
        return res.status(201).json({ id: result.insertId, receipt: generatedReceipt, message: 'Payment created.' });
    } catch (error) {
        if (connection) await connection.rollback();
        return reportError(res, error, 'create payment');
    } finally {
        connection?.release();
    }
};

exports.updatePayment = async (req, res) => {
    const hotelId = hotelIdFor(req, res);
    if (!hotelId) return;
    const id = numericId(req.params.id);
    const { payment, error } = paymentInput(req.body);
    if (!id) return fail(res, 400, 'A valid payment ID is required.');
    if (error) return fail(res, 422, error);
    let connection;
    try {
        connection = await db.getConnection();
        await connection.beginTransaction();
        const [[existing]] = await connection.query(
            'SELECT id, reservation_id, payment_ref, amount_paid FROM administrator_payments WHERE hotel_id = ? AND id = ? FOR UPDATE',
            [hotelId, id]
        );
        if (!existing) {
            await connection.rollback();
            return fail(res, 404, 'Payment not found.');
        }
        const reservation = await findReservationForPayment(connection, hotelId, payment.guest, payment.room);
        const reservationId = reservation?.reservation_id || null;
        const receipt = existing.payment_ref;
        const [result] = await connection.query(
            `UPDATE administrator_payments
             SET payment_ref = ?, payment_date = ?, guest_name = ?, room_number = ?, method = ?,
                 payment_details = ?, amount = ?, amount_paid = ?, status = ?, reservation_id = ?
             WHERE hotel_id = ? AND id = ?`,
            [receipt, payment.date, payment.guest, payment.room, payment.method, payment.details,
                payment.amount, payment.amountPaid, payment.status, reservationId, hotelId, id]
        );
        await recalculateReservationPayment(connection, hotelId, existing.reservation_id);
        if (reservationId !== existing.reservation_id) {
            await recalculateReservationPayment(connection, hotelId, reservationId);
        }
        if (payment.amountPaid > Number(existing.amount_paid || 0)) {
            await notifyHotelRoles(connection, {
                hotelId,
                roles: ['accountant', 'admin', 'hotel_admin'],
                actorUserId: req.user.userId,
                eventType: 'payment.verified',
                title: 'Payment verified',
                message: `Payment of ${payment.amountPaid.toFixed(2)} from ${payment.guest} was recorded for room ${payment.room}.`,
                targetUrls: {
                    accountant: '/accountant/payments.html',
                    admin: '/administrator/payment.html',
                    hotel_admin: '/administrator/payment.html'
                }
            });
        }
        await connection.commit();
        return res.json({ message: 'Payment updated.' });
    } catch (error) {
        if (connection) await connection.rollback();
        return reportError(res, error, 'update payment');
    } finally {
        connection?.release();
    }
};

exports.deletePayment = async (req, res) => {
    const hotelId = hotelIdFor(req, res);
    if (!hotelId) return;
    let connection;
    try {
        connection = await db.getConnection();
        await connection.beginTransaction();
        const [[existing]] = await connection.query(
            'SELECT id, reservation_id FROM administrator_payments WHERE hotel_id = ? AND id = ? FOR UPDATE',
            [hotelId, numericId(req.params.id)]
        );
        if (!existing) {
            await connection.rollback();
            return fail(res, 404, 'Payment not found.');
        }
        const [result] = await connection.query(
            'DELETE FROM administrator_payments WHERE hotel_id = ? AND id = ?',
            [hotelId, numericId(req.params.id)]
        );
        await recalculateReservationPayment(connection, hotelId, existing.reservation_id);
        await connection.commit();
        return res.json({ message: 'Payment removed.' });
    } catch (error) {
        if (connection) await connection.rollback();
        return reportError(res, error, 'delete payment');
    } finally {
        connection?.release();
    }
};

function refundInput(body) {
    const refund = {
        reference: text(body.refundId || body.refund_ref, 100),
        date: text(body.date || body.refund_date, 10),
        receipt: text(body.receipt || body.payment_ref, 100),
        amount: Number(body.amount),
        method: text(body.method, 40),
        status: text(body.status || 'Pending', 24),
        reason: text(body.reason, 255)
    };
    if (!refund.reference || !dateValue(refund.date) || !refund.receipt ||
        !Number.isFinite(refund.amount) || refund.amount <= 0 ||
        !paymentMethods.has(refund.method) || !refundStatuses.has(refund.status) || !refund.reason) {
        return { error: 'Complete all required refund fields with valid values.' };
    }
    return { refund };
}

exports.createRefund = async (req, res) => {
    const hotelId = hotelIdFor(req, res);
    if (!hotelId) return;
    const { refund, error } = refundInput(req.body);
    if (error) return fail(res, 422, error);
    let connection;
    try {
        connection = await db.getConnection();
        await connection.beginTransaction();
        const [payments] = await connection.query(
            'SELECT id FROM administrator_payments WHERE hotel_id = ? AND payment_ref = ?',
            [hotelId, refund.receipt]
        );
        if (!payments.length) {
            await connection.rollback();
            return fail(res, 422, 'The payment receipt does not exist.');
        }
        const [result] = await connection.query(
            `INSERT INTO administrator_refunds
                (hotel_id, refund_ref, payment_id, refund_date, amount, reason, method, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [hotelId, refund.reference, payments[0].id, refund.date, refund.amount, refund.reason, refund.method, refund.status]
        );
        await notifyHotelRoles(connection, {
            hotelId,
            roles: ['accountant', 'admin', 'hotel_admin'],
            actorUserId: req.user.userId,
            eventType: 'payment.refunded',
            title: 'Refund recorded',
            message: `Refund ${refund.reference} for ${refund.amount.toFixed(2)} is ${refund.status.toLowerCase()}.`,
            targetUrls: {
                accountant: '/accountant/payments.html',
                admin: '/administrator/payment.html',
                hotel_admin: '/administrator/payment.html'
            }
        });
        await connection.commit();
        return res.status(201).json({ id: result.insertId, message: 'Refund created.' });
    } catch (error) {
        if (connection) await connection.rollback();
        return reportError(res, error, 'create refund');
    } finally {
        connection?.release();
    }
};

exports.updateRefund = async (req, res) => {
    const hotelId = hotelIdFor(req, res);
    if (!hotelId) return;
    const id = numericId(req.params.id);
    const { refund, error } = refundInput(req.body);
    if (!id) return fail(res, 400, 'A valid refund ID is required.');
    if (error) return fail(res, 422, error);
    let connection;
    try {
        connection = await db.getConnection();
        await connection.beginTransaction();
        const [[existingRefund]] = await connection.query(
            'SELECT status FROM administrator_refunds WHERE hotel_id = ? AND id = ? FOR UPDATE',
            [hotelId, id]
        );
        if (!existingRefund) {
            await connection.rollback();
            return fail(res, 404, 'Refund not found.');
        }
        const [payments] = await connection.query(
            'SELECT id FROM administrator_payments WHERE hotel_id = ? AND payment_ref = ?',
            [hotelId, refund.receipt]
        );
        if (!payments.length) {
            await connection.rollback();
            return fail(res, 422, 'The payment receipt does not exist.');
        }
        await connection.query(
            `UPDATE administrator_refunds
             SET refund_ref = ?, payment_id = ?, refund_date = ?, amount = ?, reason = ?, method = ?, status = ?
             WHERE hotel_id = ? AND id = ?`,
            [refund.reference, payments[0].id, refund.date, refund.amount, refund.reason, refund.method, refund.status, hotelId, id]
        );
        if (String(existingRefund.status).toLowerCase() !== refund.status.toLowerCase()) {
            await notifyHotelRoles(connection, {
                hotelId,
                roles: ['accountant', 'admin', 'hotel_admin'],
                actorUserId: req.user.userId,
                eventType: 'payment.refunded',
                title: 'Refund status updated',
                message: `Refund ${refund.reference} for ${refund.amount.toFixed(2)} is now ${refund.status.toLowerCase()}.`,
                targetUrls: {
                    accountant: '/accountant/payments.html',
                    admin: '/administrator/payment.html',
                    hotel_admin: '/administrator/payment.html'
                }
            });
        }
        await connection.commit();
        return res.json({ message: 'Refund updated.' });
    } catch (error) {
        if (connection) await connection.rollback();
        return reportError(res, error, 'update refund');
    } finally {
        connection?.release();
    }
};

exports.deleteRefund = async (req, res) => {
    const hotelId = hotelIdFor(req, res);
    if (!hotelId) return;
    try {
        const [result] = await db.query(
            'DELETE FROM administrator_refunds WHERE hotel_id = ? AND id = ?',
            [hotelId, numericId(req.params.id)]
        );
        if (!result.affectedRows) return fail(res, 404, 'Refund not found.');
        return res.json({ message: 'Refund removed.' });
    } catch (error) {
        return reportError(res, error, 'delete refund');
    }
};

exports.listUsers = async (req, res) => {
    const hotelId = hotelIdFor(req, res);
    if (!hotelId) return;
    try {
        const [users] = await db.query(
            `SELECT user_id AS id, name AS full_name, email, phone, role
             FROM users WHERE hotel_id = ? AND role <> 'super_admin'
             ORDER BY user_id DESC`,
            [hotelId]
        );
        return res.json({ users });
    } catch (error) {
        return reportError(res, error, 'load users');
    }
};

function userInput(body, creating) {
    const user = {
        name: text(body.full_name || body.name, 150),
        email: text(body.email, 255).toLowerCase(),
        phone: text(body.phone, 40),
        role: text(body.role || 'staff', 32).toLowerCase(),
        password: typeof body.password === 'string' ? body.password : ''
    };
    if (!user.name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(user.email) ||
        !allowedUserRoles.has(user.role) ||
        (creating && user.password.length < 8) ||
        (!creating && user.password && user.password.length < 8)) {
        return { error: 'Enter a valid name, email, staff/receptionist/guest/accountant/manager role, and password of at least 8 characters.' };
    }
    return { user };
}

function spreadsheetRowInput(resource, data) {
    if (resource === 'rooms') {
        return roomInput({
            roomNumber: data.room_number,
            floor: data.floor,
            roomType: data.room_type,
            bedType: data.bed_type,
            capacity: data.capacity,
            rate: data.price_per_night,
            status: data.status,
            maintenanceInfo: data.maintenance_info,
            maintenancePriority: data.maintenance_priority,
            features: text(data.features, 1000).split(',').map((feature) => feature.trim()).filter(Boolean)
        });
    }
    if (resource === 'reservations') {
        return reservationInput({
            guest: data.guest_name,
            room: data.room_number,
            checkIn: data.check_in_date,
            checkOut: data.check_out_date,
            amount: data.total_price,
            status: data.status || 'pending',
            paymentStatus: data.payment_status || 'Unpaid',
            amountPaid: data.amount_paid || 0,
            notes: data.notes
        });
    }
    return userInput({
        full_name: data.full_name,
        email: data.email,
        phone: data.phone,
        role: data.role || 'staff',
        password: data.password
    }, true);
}

exports.downloadSpreadsheetTemplate = async (req, res) => {
    const definition = getTemplateDefinition(req.params.resource);
    if (!definition) return fail(res, 404, 'Spreadsheet template not found.');
    try {
        const workbook = await createImportTemplate(req.params.resource);
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename="${definition.fileName}"`);
        return res.send(workbook);
    } catch (error) {
        console.error('Unable to generate administrator spreadsheet template:', error.message);
        return fail(res, 500, 'Unable to generate the spreadsheet template.');
    }
};

exports.importSpreadsheet = async (req, res) => {
    const hotelId = hotelIdFor(req, res);
    if (!hotelId) return;
    const resource = req.params.resource;
    const definition = getTemplateDefinition(resource);
    if (!definition) return fail(res, 404, 'Spreadsheet import type not found.');
    if (!req.file?.buffer?.length) return fail(res, 400, 'Choose an .xlsx workbook to import.');
    if (!req.file.originalname.toLowerCase().endsWith('.xlsx') ||
        req.file.buffer[0] !== 0x50 || req.file.buffer[1] !== 0x4b) {
        return fail(res, 400, 'Upload a valid .xlsx workbook generated from the matching template.');
    }

    let rows;
    try {
        rows = await parseImportWorkbook(req.file.buffer, resource);
    } catch (error) {
        return fail(res, 422, error.message || 'The workbook could not be read.');
    }

    const preparedRows = [];
    const rowErrors = [];
    const seenIdentifiers = new Set();
    for (const row of rows) {
        const missing = definition.columns
            .filter((column) => column.required && !String(row.data[column.key] ?? '').trim())
            .map((column) => column.key);
        if (missing.length) {
            rowErrors.push({ row: row.rowNumber, message: `Required value missing: ${missing.join(', ')}.` });
            continue;
        }

        const parsed = spreadsheetRowInput(resource, row.data);
        if (parsed.error) {
            rowErrors.push({ row: row.rowNumber, message: parsed.error });
            continue;
        }
        const record = resource === 'rooms' ? parsed.room
            : resource === 'reservations' ? parsed.reservation
                : parsed.user;
        const identifier = resource === 'rooms' ? record.roomNumber.toLowerCase()
            : resource === 'users' ? record.email.toLowerCase()
                : null;
        if (identifier && seenIdentifiers.has(identifier)) {
            rowErrors.push({
                row: row.rowNumber,
                message: resource === 'rooms'
                    ? 'Room number is repeated in this worksheet.'
                    : 'Email address is repeated in this worksheet.'
            });
            continue;
        }
        if (identifier) seenIdentifiers.add(identifier);
        preparedRows.push({ rowNumber: row.rowNumber, record });
    }
    if (rowErrors.length) {
        return res.status(422).json({
            message: `${rowErrors.length} worksheet row(s) need correction. No rows were imported.`,
            errors: rowErrors
        });
    }
    let connection;
    let currentRow = preparedRows[0].rowNumber;
    try {
        if (resource === 'users') {
            for (const { rowNumber, record } of preparedRows) {
                currentRow = rowNumber;
                record.passwordHash = await bcrypt.hash(record.password, 12);
                delete record.password;
            }
        }
        connection = await db.getConnection();
        await connection.beginTransaction();

        let preferences;
        if (resource === 'rooms') {
            const [[hotel]] = await connection.query(
                'SELECT number_of_floors FROM hotels WHERE hotel_id = ? FOR UPDATE',
                [hotelId]
            );
            const numberOfFloors = Number(hotel?.number_of_floors) || 0;
            const invalidFloors = preparedRows.filter(({ record }) =>
                !floorIsInRange(record.floor, numberOfFloors)
            );
            if (invalidFloors.length) {
                await connection.rollback();
                return res.status(422).json({
                    message: 'Some worksheet floors are outside this hotel\'s configured floor count. No rows were imported.',
                    errors: invalidFloors.map(({ rowNumber }) => ({
                        row: rowNumber,
                        message: 'Choose a floor within this hotel\'s configured floor count.'
                    }))
                });
            }
        }
        if (resource === 'reservations') {
            const [settingsRows] = await connection.query(
                'SELECT settings FROM administrator_settings WHERE hotel_id = ?',
                [hotelId]
            );
            preferences = { ...defaultSettings, ...parseJson(settingsRows[0]?.settings, {}) };
        }

        for (const { rowNumber, record } of preparedRows) {
            currentRow = rowNumber;
            if (resource === 'rooms') {
                const [result] = await connection.query(
                    `INSERT INTO rooms (hotel_id, room_number, room_type, price_per_night, description, status)
                     VALUES (?, ?, ?, ?, ?, ?)`,
                    [hotelId, record.roomNumber, record.roomType, record.rate, record.maintenanceInfo || '', record.status]
                );
                await writeRoomDetails(connection, result.insertId, hotelId, record);
                continue;
            }

            if (resource === 'reservations') {
                if (preferences.requireDeposit === true && record.amount > 0 && record.amountPaid <= 0) {
                    throw Object.assign(new Error('A deposit is required before this reservation can be created.'), { status: 422 });
                }
                if (preferences.allowWalkins === false && record.status === 'checked_in') {
                    throw Object.assign(new Error('Walk-in reservations are disabled for this hotel.'), { status: 422 });
                }
                if (preferences.autoConfirmBookings === true) record.status = 'confirmed';
                const room = await findReservationRoom(connection, hotelId, record.room);
                if (!room) {
                    throw Object.assign(new Error(`Room "${record.room}" was not found in this hotel.`), { status: 404 });
                }
                if (!await assertRoomDatesAvailable(
                    connection, hotelId, room.room_id, record.checkIn, record.checkOut
                )) {
                    throw Object.assign(new Error(`Room "${record.room}" is already reserved for part of those dates.`), { status: 409 });
                }
                const [result] = await connection.query(
                    `INSERT INTO reservations
                        (hotel_id, user_id, room_id, check_in_date, check_out_date, total_price, reservation_status)
                     VALUES (?, ?, ?, ?, ?, ?, ?)`,
                    [hotelId, req.user.userId, room.room_id, record.checkIn, record.checkOut, record.amount, record.status]
                );
                await writeReservationDetails(connection, result.insertId, hotelId, record);
                if (record.amountPaid > 0) {
                    const receipt = `RES-${String(result.insertId).padStart(6, '0')}`;
                    await connection.query(
                        `INSERT INTO administrator_payments
                            (hotel_id, reservation_id, payment_ref, payment_date, guest_name, room_number,
                             method, payment_details, amount, amount_paid, status)
                         VALUES (?, ?, ?, ?, ?, ?, 'Cash', 'Automatic payment recorded at reservation', ?, ?, ?)`,
                        [hotelId, result.insertId, receipt, record.checkIn, record.guest, record.room,
                            record.amount, record.amountPaid, reservationPaymentStatus(record.amount, record.amountPaid)]
                    );
                }
                await notifyHotelRoles(connection, {
                    hotelId,
                    roles: ['manager', 'admin', 'hotel_admin', 'receptionist'],
                    actorUserId: req.user.userId,
                    eventType: record.status === 'checked_in' ? 'guest.checked_in' : 'reservation.created',
                    title: record.status === 'checked_in' ? 'Guest checked in' : 'Reservation created',
                    message: `${record.guest} ${record.status === 'checked_in' ? 'checked in to' : 'booked'} room ${record.room} for ${record.checkIn} to ${record.checkOut}.`,
                    targetUrls: {
                        manager: '/manager/reservations.html',
                        admin: '/administrator/reservations.html',
                        hotel_admin: '/administrator/reservations.html',
                        receptionist: '/receptionist/dashboard.html'
                    }
                });
                if (record.amountPaid > 0) {
                    await notifyHotelRoles(connection, {
                        hotelId,
                        roles: ['accountant', 'admin', 'hotel_admin'],
                        actorUserId: req.user.userId,
                        eventType: 'payment.received',
                        title: 'Payment received',
                        message: `${record.guest} paid ${record.amountPaid.toFixed(2)} for room ${record.room}.`,
                        targetUrls: {
                            accountant: '/accountant/payments.html',
                            admin: '/administrator/payment.html',
                            hotel_admin: '/administrator/payment.html'
                        }
                    });
                }
                continue;
            }

            await connection.query(
                'INSERT INTO users (name, email, phone, password, role, hotel_id) VALUES (?, ?, ?, ?, ?, ?)',
                [record.name, record.email, record.phone, record.passwordHash, record.role, hotelId]
            );
        }

        if (resource === 'rooms') {
            await notifyHotelRoles(connection, {
                hotelId,
                roles: ['manager', 'admin', 'hotel_admin', 'receptionist'],
                actorUserId: req.user.userId,
                eventType: 'rooms.bulk_imported',
                title: 'Rooms imported',
                message: `${preparedRows.length} room(s) were added from a spreadsheet.`,
                targetUrls: {
                    manager: '/manager/operations.html',
                    admin: '/administrator/rooms.html',
                    hotel_admin: '/administrator/rooms.html',
                    receptionist: '/receptionist/dashboard.html'
                }
            });
        }
        await connection.commit();
        return res.status(201).json({
            imported: preparedRows.length,
            message: `${preparedRows.length} ${resource} row(s) imported successfully.`
        });
    } catch (error) {
        if (connection) {
            try {
                await connection.rollback();
            } catch (rollbackError) {
                console.error('Unable to roll back spreadsheet import:', rollbackError.message);
            }
        }
        if (error.code === 'ER_DUP_ENTRY') {
            return fail(res, 409, `Row ${currentRow}: a value conflicts with an existing ${resource} record. No rows were imported.`);
        }
        if (error.status) {
            return fail(res, error.status, `Row ${currentRow}: ${error.message} No rows were imported.`);
        }
        console.error('Administrator spreadsheet import error:', error.message);
        return fail(res, 500, `Unable to import ${resource} data.`);
    } finally {
        connection?.release();
    }
};

exports.createUser = async (req, res) => {
    const hotelId = hotelIdFor(req, res);
    if (!hotelId) return;
    const { user, error } = userInput(req.body, true);
    if (error) return fail(res, 422, error);
    try {
        const hash = await bcrypt.hash(user.password, 12);
        const [result] = await db.query(
            'INSERT INTO users (name, email, phone, password, role, hotel_id) VALUES (?, ?, ?, ?, ?, ?)',
            [user.name, user.email, user.phone, hash, user.role, hotelId]
        );
        return res.status(201).json({ id: result.insertId, message: 'User created.' });
    } catch (error) {
        return reportError(res, error, 'create user');
    }
};

exports.updateUser = async (req, res) => {
    const hotelId = hotelIdFor(req, res);
    if (!hotelId) return;
    const id = numericId(req.params.id);
    const { user, error } = userInput(req.body, false);
    if (!id) return fail(res, 400, 'A valid user ID is required.');
    if (error) return fail(res, 422, error);
    try {
        const assignments = ['name = ?', 'email = ?', 'phone = ?', 'role = ?'];
        const values = [user.name, user.email, user.phone, user.role];
        if (user.password) {
            assignments.push('password = ?');
            values.push(await bcrypt.hash(user.password, 12));
        }
        values.push(hotelId, id);
        const [result] = await db.query(
            `UPDATE users SET ${assignments.join(', ')} WHERE hotel_id = ? AND user_id = ? AND role <> 'super_admin'`,
            values
        );
        if (!result.affectedRows) {
            const [existing] = await db.query(
                `SELECT user_id FROM users WHERE hotel_id = ? AND user_id = ? AND role <> 'super_admin'`,
                [hotelId, id]
            );
            if (!existing.length) return fail(res, 404, 'User not found.');
        }
        return res.json({ message: 'User updated.' });
    } catch (error) {
        return reportError(res, error, 'update user');
    }
};

exports.deleteUser = async (req, res) => {
    const hotelId = hotelIdFor(req, res);
    if (!hotelId) return;
    const id = numericId(req.params.id);
    if (!id) return fail(res, 400, 'A valid user ID is required.');
    if (id === Number(req.user.userId)) return fail(res, 409, 'You cannot remove your own account.');
    try {
        const [result] = await db.query(
            `DELETE FROM users WHERE hotel_id = ? AND user_id = ? AND role <> 'super_admin'`,
            [hotelId, id]
        );
        if (!result.affectedRows) return fail(res, 404, 'User not found.');
        return res.json({ message: 'User removed.' });
    } catch (error) {
        if (error.code === 'ER_ROW_IS_REFERENCED_2') {
            return fail(res, 409, 'This user has linked records and cannot be removed.');
        }
        return reportError(res, error, 'delete user');
    }
};

const defaultSettings = {
    hotelName: '', hotelEmail: '', hotelPhone: '', hotelLocation: '',
    hotelTimezone: 'Africa/Nairobi', hotelCurrency: 'KES', adminEmail: '',
    sessionTimeout: '30', lockoutAttempts: '5', defaultRole: 'Front Desk',
    autoConfirmBookings: false, requireDeposit: true, allowWalkins: true,
    arrivalReminders: true, emailNotifications: true, smsNotifications: false,
    lowStockAlerts: true, themeMode: 'light', dateFormat: 'DD/MM/YYYY',
    language: 'English', backupFrequency: 'Daily'
};

const settingChoices = {
    hotelTimezone: new Set(['Africa/Nairobi', 'UTC', 'Africa/Kampala', 'Africa/Dar_es_Salaam']),
    sessionTimeout: new Set(['15', '30', '45', '60']),
    lockoutAttempts: new Set(['3', '5', '8']),
    defaultRole: new Set(['Front Desk', 'Housekeeping', 'Accounts', 'Manager']),
    themeMode: new Set(['light', 'dark', 'auto']),
    dateFormat: new Set(['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY/MM/DD']),
    language: new Set(['English', 'Swahili', 'French']),
    backupFrequency: new Set(['Daily', 'Weekly', 'Monthly'])
};

exports.getSettings = async (req, res) => {
    const hotelId = hotelIdFor(req, res);
    if (!hotelId) return;
    try {
        const [[rows], [hotels], [users]] = await Promise.all([
            db.query('SELECT settings FROM administrator_settings WHERE hotel_id = ?', [hotelId]),
            db.query(
                `SELECT hotel_name, location, business_email, hotel_phone_number
                 FROM hotels WHERE hotel_id = ?`,
                [hotelId]
            ),
            db.query('SELECT email FROM users WHERE user_id = ?', [req.user.userId])
        ]);
        const hotel = hotels[0] || {};
        const user = users[0] || {};
        return res.json({
            settings: {
                ...defaultSettings,
                hotelName: hotel.hotel_name || '',
                hotelEmail: hotel.business_email || '',
                hotelPhone: hotel.hotel_phone_number || '',
                hotelLocation: hotel.location || '',
                adminEmail: user.email || '',
                ...(rows[0] ? parseJson(rows[0].settings, {}) : {}),
                hotelCurrency: HOTEL_CURRENCY
            }
        });
    } catch (error) {
        return reportError(res, error, 'load settings');
    }
};

exports.saveSettings = async (req, res) => {
    const hotelId = hotelIdFor(req, res);
    if (!hotelId) return;
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
        return fail(res, 422, 'Settings must be a JSON object.');
    }
    const settings = { ...defaultSettings };
    for (const key of Object.keys(defaultSettings)) {
        const value = req.body[key];
        if (typeof defaultSettings[key] === 'boolean') {
            if (typeof value !== 'boolean') return fail(res, 422, `Invalid setting: ${key}.`);
            settings[key] = value;
        } else if (value !== undefined) {
            if (typeof value !== 'string' || value.length > 255) return fail(res, 422, `Invalid setting: ${key}.`);
            settings[key] = value.trim();
        }
    }
    settings.hotelCurrency = HOTEL_CURRENCY;
    if (!settings.hotelName || settings.hotelName.length > 100 ||
        !settings.hotelLocation || settings.hotelLocation.length > 255) {
        return fail(res, 422, 'Enter a hotel name and location within the allowed length.');
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(settings.hotelEmail) ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(settings.adminEmail)) {
        return fail(res, 422, 'Enter valid hotel and notification email addresses.');
    }
    const phoneDigits = settings.hotelPhone.replace(/\D/g, '').length;
    if (!/^[+()\d.\-\s]{7,32}$/.test(settings.hotelPhone) || phoneDigits < 7 || phoneDigits > 15) {
        return fail(res, 422, 'Enter a valid hotel phone number.');
    }
    for (const [key, choices] of Object.entries(settingChoices)) {
        if (!choices.has(settings[key])) return fail(res, 422, `Invalid setting: ${key}.`);
    }
    let connection;
    try {
        connection = await db.getConnection();
        await connection.beginTransaction();
        const [hotelRows] = await connection.query(
            'SELECT hotel_id FROM hotels WHERE hotel_id = ? FOR UPDATE',
            [hotelId]
        );
        if (!hotelRows.length) {
            await connection.rollback();
            return fail(res, 404, 'Hotel not found.');
        }
        const [duplicateHotels] = await connection.query(
            'SELECT hotel_id FROM hotels WHERE hotel_name = ? AND hotel_id <> ? LIMIT 1',
            [settings.hotelName, hotelId]
        );
        if (duplicateHotels.length) {
            await connection.rollback();
            return fail(res, 409, 'A hotel with this name already exists.');
        }
        await connection.query(
            `UPDATE hotels
             SET hotel_name = ?, business_email = ?, hotel_phone_number = ?, location = ?
             WHERE hotel_id = ?`,
            [settings.hotelName, settings.hotelEmail, settings.hotelPhone, settings.hotelLocation, hotelId]
        );
        await connection.query(
            `INSERT INTO administrator_settings (hotel_id, settings) VALUES (?, ?)
             ON DUPLICATE KEY UPDATE settings = VALUES(settings)`,
            [hotelId, JSON.stringify(settings)]
        );
        await connection.commit();
        return res.json({ settings, message: 'Settings saved.' });
    } catch (error) {
        if (connection) await connection.rollback();
        return reportError(res, error, 'save settings');
    } finally {
        connection?.release();
    }
};

exports.getReports = async (req, res) => {
    const hotelId = hotelIdFor(req, res);
    if (!hotelId) return;
    const start = dateValue(req.query.start) ? req.query.start : '1000-01-01';
    const end = dateValue(req.query.end) ? req.query.end : '9999-12-31';
    if (start > end) return fail(res, 422, 'Report start date must be before its end date.');
    try {
        const [[payments], [reservations], [rooms], [inventory]] = await Promise.all([
            db.query(
                `SELECT payment_date AS date, payment_ref AS receipt, guest_name AS guest, room_number AS room,
                        method, amount, amount_paid AS paid, status
                 FROM administrator_payments WHERE hotel_id = ? AND payment_date BETWEEN ? AND ?
                 ORDER BY payment_date DESC`,
                [hotelId, start, end]
            ),
            db.query(
                `SELECT DATE(b.created_at) AS date, b.reservation_id AS id,
                        d.guest_name AS guest, r.room_number AS room,
                        b.check_in_date AS checkIn, b.check_out_date AS checkOut,
                        b.reservation_status AS status, b.total_price AS amount
                 FROM reservations b
                 JOIN rooms r ON r.room_id = b.room_id AND r.hotel_id = b.hotel_id
                 LEFT JOIN administrator_reservation_details d
                   ON d.reservation_id = b.reservation_id AND d.hotel_id = b.hotel_id
                 WHERE b.hotel_id = ? AND DATE(b.created_at) BETWEEN ? AND ?
                 ORDER BY b.created_at DESC`,
                [hotelId, start, end]
            ),
            db.query(
                `SELECT r.room_number AS room, r.room_type AS type, '' AS guest,
                        '' AS checkIn, '' AS checkOut,
                        r.status
                 FROM rooms r WHERE r.hotel_id = ? ORDER BY r.room_number`,
                [hotelId]
            ),
            db.query(
                `SELECT item_id AS id, item_name AS name, category, unit, in_stock AS quantity,
                        reorder_level AS reorderLevel, unit_cost AS unitCost, supplier
                 FROM administrator_inventory WHERE hotel_id = ? ORDER BY item_id`,
                [hotelId]
            )
        ]);
        return res.json({
            revenue: payments,
            reservations: reservations.map((row) => ({
                ...row,
                reservation: `RES-${row.id}`,
                status: String(row.status || '').replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()),
                amount: Number(row.amount || 0)
            })),
            occupancy: rooms,
            inventory
        });
    } catch (error) {
        return reportError(res, error, 'load reports');
    }
};

exports.listNotifications = async (req, res) => {
    const hotelId = hotelIdFor(req, res);
    if (!hotelId) return;
    try {
        const [[{ unreadCount }], [notifications]] = await Promise.all([
            db.query(
                'SELECT COUNT(*) AS unreadCount FROM administrator_notifications WHERE hotel_id = ? AND read_at IS NULL',
                [hotelId]
            ),
            db.query(
                `SELECT notification_id, reservation_id, notification_type, title, message, created_at, read_at
                 FROM administrator_notifications
                 WHERE hotel_id = ?
                ORDER BY (read_at IS NULL) DESC, created_at DESC, notification_id DESC
                 LIMIT 20`,
                [hotelId]
            )
        ]);
        return res.json({ unreadCount: Number(unreadCount), notifications });
    } catch (error) {
        return reportError(res, error, 'load notifications');
    }
};

exports.markNotificationRead = async (req, res) => {
    const hotelId = hotelIdFor(req, res);
    if (!hotelId) return;
    const notificationId = numericId(req.params.id);
    if (!notificationId) return fail(res, 400, 'A valid notification ID is required.');
    try {
        const [result] = await db.query(
            `UPDATE administrator_notifications
             SET read_at = COALESCE(read_at, CURRENT_TIMESTAMP)
             WHERE notification_id = ? AND hotel_id = ?`,
            [notificationId, hotelId]
        );
        if (!result.affectedRows) {
            const [[notification]] = await db.query(
                'SELECT notification_id FROM administrator_notifications WHERE notification_id = ? AND hotel_id = ?',
                [notificationId, hotelId]
            );
            if (!notification) return fail(res, 404, 'Notification not found.');
        }
        return res.json({ message: 'Notification marked as read.' });
    } catch (error) {
        return reportError(res, error, 'mark notification as read');
    }
};

