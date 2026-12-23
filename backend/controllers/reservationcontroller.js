const db = require('../config/db');
const { notifyHotelRoles } = require('../services/notifications');

// Create a new reservation (Guest) - Automatically inherits hotel_id from the room
exports.createReservation = async (req, res) => {
    const { room_id, check_in_date, check_out_date } = req.body;
    const user_id = req.user.userId;
    const reservationId = Number(room_id);
    const datePattern = /^\d{4}-\d{2}-\d{2}$/;
    const isValidDate = (value) => {
        if (typeof value !== 'string' || !datePattern.test(value)) return false;
        const date = new Date(`${value}T00:00:00Z`);
        return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
    };

    if (req.user.role !== 'guest') {
        return res.status(403).json({ message: 'Guest access required to create a reservation.' });
    }
    if (!Number.isSafeInteger(reservationId) || reservationId < 1 ||
        !isValidDate(check_in_date) || !isValidDate(check_out_date) ||
        check_out_date <= check_in_date || check_in_date < new Date().toISOString().slice(0, 10)) {
        return res.status(400).json({ message: 'Select a room and valid future check-in and check-out dates.' });
    }

    let connection;
    try {
        connection = await db.getConnection();
        await connection.beginTransaction();
        const [rooms] = await connection.query(
            'SELECT room_id, hotel_id, room_number, status, price_per_night FROM rooms WHERE room_id = ? FOR UPDATE',
            [reservationId]
        );
        if (rooms.length === 0) {
            await connection.rollback();
            return res.status(404).json({ message: 'Room not found' });
        }

        const room = rooms[0];
        if (room.status !== 'available') {
            await connection.rollback();
            return res.status(400).json({ message: 'Room is currently not available' });
        }

        const [conflicts] = await connection.query(
            `SELECT reservation_id
             FROM reservations
             WHERE room_id = ?
               AND COALESCE(reservation_status, 'pending') NOT IN ('cancelled', 'checked_out', 'rejected')
               AND check_in_date < ?
               AND check_out_date > ?
             LIMIT 1`,
            [reservationId, check_out_date, check_in_date]
        );
        if (conflicts.length) {
            await connection.rollback();
            return res.status(409).json({ message: 'This room is already reserved for part of those dates.' });
        }

        const nights = Math.round(
            (Date.parse(`${check_out_date}T00:00:00Z`) - Date.parse(`${check_in_date}T00:00:00Z`)) /
            (24 * 60 * 60 * 1000)
        );
        const total_price = nights * Number(room.price_per_night);

        const [result] = await connection.query(
            `INSERT INTO reservations
                (hotel_id, user_id, room_id, check_in_date, check_out_date, total_price, reservation_status)
             VALUES (?, ?, ?, ?, ?, ?, 'pending')`,
            [room.hotel_id, user_id, reservationId, check_in_date, check_out_date, total_price]
        );
        const [[guest]] = await connection.query(
            'SELECT name FROM users WHERE user_id = ? AND hotel_id = ?',
            [user_id, room.hotel_id]
        );
        await notifyHotelRoles(connection, {
            hotelId: room.hotel_id,
            roles: ['manager', 'admin', 'hotel_admin', 'receptionist'],
            actorUserId: user_id,
            eventType: 'reservation.created',
            title: 'Reservation created',
            message: `${guest?.name || 'A guest'} booked room ${room.room_number} for ${check_in_date} to ${check_out_date}.`,
            targetUrls: {
                manager: '/manager/reservations.html',
                admin: '/administrator/reservations.html',
                hotel_admin: '/administrator/reservations.html',
                receptionist: '/receptionist/dashboard.html'
            }
        });
        await connection.commit();

        return res.status(201).json({
            message: 'Reservation created successfully',
            reservation_id: result.insertId,
            hotel_id: room.hotel_id,
            total_price
        });
    } catch (error) {
        if (connection) await connection.rollback();
        console.error('Error creating reservation:', error.message);
        return res.status(500).json({ message: 'Server error while creating reservation' });
    } finally {
        connection?.release();
    }
};

// Get reservations (Admins/Staff see all for their hotel, Guests see only their own)
exports.getReservations = async (req, res) => {
    try {
        let query;
        let params = [];
        const hotelId = req.user.hotel_id;

        if (['admin', 'hotel_admin', 'staff', 'receptionist'].includes(req.user.role)) {
            // Filter by the staff/admin's specific hotel
            query = `
                SELECT
                    b.*,
                    COALESCE(ad.guest_name, u.name) AS guest_name,
                    u.email AS guest_email,
                    r.room_number,
                    r.room_type,
                    ad.notes,
                    ad.payment_status AS admin_payment_status,
                    ad.amount_paid AS admin_amount_paid,
                    (
                        SELECT p.payment_status
                        FROM payments p
                        WHERE p.reservation_id = b.reservation_id
                        ORDER BY p.created_at DESC, p.payment_id DESC
                        LIMIT 1
                    ) AS payment_status
                FROM reservations b
                JOIN users u ON b.user_id = u.user_id
                JOIN rooms r ON b.room_id = r.room_id
                LEFT JOIN administrator_reservation_details ad
                    ON ad.reservation_id = b.reservation_id AND ad.hotel_id = b.hotel_id
                WHERE b.hotel_id = ?
                ORDER BY b.created_at DESC, b.reservation_id DESC
            `;
            params = [hotelId];
        } else {
            // Guests see their personal reservations across hotels
            query = `
                SELECT b.*, r.room_number, r.room_type, COALESCE(d.amount_paid, 0) AS amount_paid
                FROM reservations b
                JOIN rooms r ON b.room_id = r.room_id
                LEFT JOIN administrator_reservation_details d
                    ON d.reservation_id = b.reservation_id AND d.hotel_id = b.hotel_id
                WHERE b.user_id = ?
                ORDER BY b.check_in_date DESC, b.reservation_id DESC
            `;
            params = [req.user.userId];
        }

        const [reservations] = await db.query(query, params);
        res.json({
            message: 'User reservations retrieved successfully',
            count: reservations.length,
            reservations
        });
    } catch (error) {
        console.error('Error fetching reservations:', error.message);
        res.status(500).json({ message: 'Server error while fetching reservations' });
    }
};

// Get Guest Reservation History specifically
exports.getUserReservations = async (req, res) => {
    try {
        const userId = req.user.userId; 

        const [reservations] = await db.query(
            `SELECT b.*, r.room_number, r.room_type, COALESCE(d.amount_paid, 0) AS amount_paid
             FROM reservations b 
             JOIN rooms r ON b.room_id = r.room_id 
             LEFT JOIN administrator_reservation_details d
                ON d.reservation_id = b.reservation_id AND d.hotel_id = b.hotel_id
             WHERE b.user_id = ? 
             ORDER BY b.check_in_date DESC, b.reservation_id DESC`,
            [userId]
        );

        res.json({
            message: 'User reservations retrieved successfully',
            count: reservations.length,
            reservations
        });
    } catch (error) {
        console.error('Get user reservations error:', error.message);
        res.status(500).json({ message: 'Server error while fetching reservation history' });
    }
};

exports.cancelGuestReservation = async (req, res) => {
    const reservationId = Number(req.params.id);
    if (req.user.role !== 'guest') {
        return res.status(403).json({ message: 'Guest access required to cancel a reservation.' });
    }
    if (!Number.isSafeInteger(reservationId) || reservationId < 1) {
        return res.status(400).json({ message: 'A valid reservation ID is required.' });
    }

    let connection;
    try {
        connection = await db.getConnection();
        await connection.beginTransaction();
        const [[reservation]] = await connection.query(
            `SELECT b.reservation_status, b.check_in_date, b.hotel_id, r.room_number,
                    COALESCE(d.guest_name, u.name, 'Guest') AS guest_name
             FROM reservations b
             JOIN rooms r ON r.room_id = b.room_id AND r.hotel_id = b.hotel_id
             JOIN users u ON u.user_id = b.user_id
             LEFT JOIN administrator_reservation_details d
               ON d.reservation_id = b.reservation_id AND d.hotel_id = b.hotel_id
             WHERE b.reservation_id = ? AND b.user_id = ? FOR UPDATE`,
            [reservationId, req.user.userId]
        );
        if (!reservation) {
            await connection.rollback();
            return res.status(404).json({ message: 'Reservation not found.' });
        }

        const checkIn = new Date(reservation.check_in_date);
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        if (
            !['pending', 'confirmed'].includes(String(reservation.reservation_status).toLowerCase()) ||
            checkIn <= today
        ) {
            await connection.rollback();
            return res.status(409).json({ message: 'Only upcoming pending or confirmed reservations can be cancelled.' });
        }

        await connection.query(
            `UPDATE reservations
             SET reservation_status = 'cancelled'
             WHERE reservation_id = ? AND user_id = ?`,
            [reservationId, req.user.userId]
        );
        await notifyHotelRoles(connection, {
            hotelId: reservation.hotel_id,
            roles: ['manager', 'admin', 'hotel_admin', 'receptionist'],
            actorUserId: req.user.userId,
            eventType: 'reservation.cancelled',
            title: 'Reservation cancelled',
            message: `${reservation.guest_name} cancelled the reservation for room ${reservation.room_number} (#${reservationId}).`,
            targetUrls: {
                manager: '/manager/reservations.html',
                admin: '/administrator/reservations.html',
                hotel_admin: '/administrator/reservations.html',
                receptionist: '/receptionist/dashboard.html'
            }
        });
        await connection.commit();
        return res.json({ message: 'Reservation cancelled successfully.' });
    } catch (error) {
        if (connection) await connection.rollback();
        console.error('Guest reservation cancellation error:', error.message);
        return res.status(500).json({ message: 'Unable to cancel reservation.' });
    } finally {
        connection?.release();
    }
};

// Update Reservation Status (Staff/Admin Only)
exports.updateReservationStatus = async (req, res) => {
    const { id } = req.params; 
    const { reservation_status } = req.body; 
    const reservationId = Number(id);

    const validStatuses = ['pending', 'confirmed', 'checked_in', 'checked_out', 'cancelled'];
    if (!Number.isSafeInteger(reservationId) || reservationId < 1) {
        return res.status(400).json({ message: 'A valid reservation ID is required.' });
    }
    if (!validStatuses.includes(reservation_status)) {
        return res.status(400).json({ message: 'Invalid reservation status provided' });
    }

    let connection;
    try {
        connection = await db.getConnection();
        await connection.beginTransaction();
        const isSuperAdmin = req.user.role === 'super_admin';
        const reservationScope = isSuperAdmin ? '' : ' AND b.hotel_id = ?';
        const params = isSuperAdmin ? [reservationId] : [reservationId, req.user.hotel_id];
        const [[reservation]] = await connection.query(
            `SELECT b.reservation_id, b.hotel_id, b.reservation_status,
                    COALESCE(d.guest_name, u.name, 'Guest') AS guest_name, r.room_number
             FROM reservations b
             JOIN rooms r ON r.room_id = b.room_id AND r.hotel_id = b.hotel_id
             JOIN users u ON u.user_id = b.user_id
             LEFT JOIN administrator_reservation_details d
               ON d.reservation_id = b.reservation_id AND d.hotel_id = b.hotel_id
             WHERE b.reservation_id = ?${reservationScope} FOR UPDATE`,
            params
        );
        if (!reservation) {
            await connection.rollback();
            return res.status(404).json({ message: 'Reservation not found' });
        }

        await connection.query(
            `UPDATE reservations SET reservation_status = ? WHERE reservation_id = ?${isSuperAdmin ? '' : ' AND hotel_id = ?'}`,
            isSuperAdmin
                ? [reservation_status, reservationId]
                : [reservation_status, reservationId, req.user.hotel_id]
        );

        const eventTypes = {
            cancelled: ['reservation.cancelled', 'Reservation cancelled'],
            checked_in: ['guest.checked_in', 'Guest checked in'],
            checked_out: ['reservation.checked_out', 'Guest checked out']
        };
        const event = eventTypes[reservation_status];
        if (event && String(reservation.reservation_status).toLowerCase() !== reservation_status) {
            await notifyHotelRoles(connection, {
                hotelId: reservation.hotel_id,
                roles: ['manager', 'admin', 'hotel_admin', 'receptionist'],
                actorUserId: req.user.userId,
                eventType: event[0],
                title: event[1],
                message: `${reservation.guest_name} ${reservation_status.replaceAll('_', ' ')} for room ${reservation.room_number} (reservation #${reservationId}).`,
                targetUrls: {
                    manager: '/manager/reservations.html',
                    admin: '/administrator/reservations.html',
                    hotel_admin: '/administrator/reservations.html',
                    receptionist: '/receptionist/dashboard.html'
                }
            });
        }
        await connection.commit();
        return res.json({
            message: 'Reservation status updated successfully',
            reservation_id: reservationId,
            updated_status: reservation_status
        });
    } catch (error) {
        if (connection) await connection.rollback();
        console.error('Update reservation status error:', error.message);
        res.status(500).json({ message: 'Server error while updating reservation status', error: error.message });
    } finally {
        connection?.release();
    }
};