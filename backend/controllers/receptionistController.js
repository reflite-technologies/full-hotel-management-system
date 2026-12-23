const bcrypt = require('bcrypt');
const crypto = require('crypto');
const db = require('../config/db');
const { HOTEL_CURRENCY } = require('../services/hotelCurrency');
const { notifyHotelRoles } = require('../services/notifications');

function hotelIdFor(req, res) {
    const hotelId = Number(req.user.hotel_id);
    if (!Number.isSafeInteger(hotelId) || hotelId < 1) {
        res.status(409).json({ message: 'Your account is not assigned to a hotel.' });
        return null;
    }
    return hotelId;
}

function dateValue(value) {
    return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
        !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) &&
        new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
}

function fail(res, status, message) {
    return res.status(status).json({ message });
}

exports.getProfile = async (req, res) => {
    const hotelId = hotelIdFor(req, res);
    if (!hotelId) return;
    try {
        const [[profile]] = await db.query(
            `SELECT u.user_id, u.name, u.email, u.phone, u.role,
                    h.hotel_name, h.location, h.website, h.business_email, h.hotel_phone_number, h.logo
             FROM users u
             LEFT JOIN hotels h ON h.hotel_id = u.hotel_id
             WHERE u.user_id = ? AND u.hotel_id = ? AND u.role = 'receptionist'`,
            [req.user.userId, hotelId]
        );
        if (!profile) return fail(res, 404, 'Receptionist account not found.');
        return res.json({ profile });
    } catch (error) {
        console.error('Receptionist profile load error:', error.message);
        return fail(res, 500, 'Unable to load your settings.');
    }
};

exports.saveProfile = async (req, res) => {
    const hotelId = hotelIdFor(req, res);
    if (!hotelId) return;
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim() : '';
    if (!name || name.length > 150 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
        email.length > 255 || phone.length > 40) {
        return fail(res, 422, 'Enter a name, valid email address, and phone number up to 40 characters.');
    }
    try {
        const [[user]] = await db.query(
            `SELECT user_id FROM users
             WHERE user_id = ? AND hotel_id = ? AND role = 'receptionist'`,
            [req.user.userId, hotelId]
        );
        if (!user) return fail(res, 404, 'Receptionist account not found.');
        const [duplicates] = await db.query(
            'SELECT user_id FROM users WHERE email = ? AND user_id <> ? LIMIT 1',
            [email, req.user.userId]
        );
        if (duplicates.length) return fail(res, 409, 'That email address is already in use.');
        const [result] = await db.query(
            `UPDATE users SET name = ?, email = ?, phone = ?
             WHERE user_id = ? AND hotel_id = ? AND role = 'receptionist'`,
            [name, email, phone, req.user.userId, hotelId]
        );
        return res.json({ profile: { name, email, phone }, message: 'Profile saved.' });
    } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') return fail(res, 409, 'That email address is already in use.');
        console.error('Receptionist profile save error:', error.message);
        return fail(res, 500, 'Unable to save your profile.');
    }
};

exports.updatePassword = async (req, res) => {
    const hotelId = hotelIdFor(req, res);
    if (!hotelId) return;
    const currentPassword = typeof req.body?.current_password === 'string' ? req.body.current_password : '';
    const newPassword = typeof req.body?.new_password === 'string' ? req.body.new_password : '';
    if (!currentPassword || newPassword.length < 8 || newPassword.length > 128) {
        return fail(res, 422, 'Enter your current password and a new password between 8 and 128 characters.');
    }
    try {
        const [[user]] = await db.query(
            `SELECT password FROM users
             WHERE user_id = ? AND hotel_id = ? AND role = 'receptionist'`,
            [req.user.userId, hotelId]
        );
        if (!user) return fail(res, 404, 'Receptionist account not found.');
        if (!await bcrypt.compare(currentPassword, user.password)) {
            return fail(res, 400, 'The current password is incorrect.');
        }
        const password = await bcrypt.hash(newPassword, 12);
        await db.query(
            `UPDATE users SET password = ?
             WHERE user_id = ? AND hotel_id = ? AND role = 'receptionist'`,
            [password, req.user.userId, hotelId]
        );
        return res.json({ message: 'Password updated successfully.' });
    } catch (error) {
        console.error('Receptionist password update error:', error.message);
        return fail(res, 500, 'Unable to update your password.');
    }
};

exports.getDashboard = async (req, res) => {
    const hotelId = hotelIdFor(req, res);
    if (!hotelId) return;
    try {
        const [[roomSummary]] = await db.query(
            `SELECT COUNT(*) AS total,
                    SUM(status = 'available') AS available,
                    SUM(status = 'occupied') AS occupied,
                    SUM(status = 'reserved') AS reserved
             FROM rooms WHERE hotel_id = ?`,
            [hotelId]
        );
        const [[reservationSummary]] = await db.query(
            `SELECT COUNT(*) AS total,
                    SUM(reservation_status IN ('pending','confirmed','checked_in')) AS active,
                    SUM(reservation_status = 'pending') AS pending,
                    SUM(check_in_date = CURDATE()) AS arriving_today
             FROM reservations WHERE hotel_id = ?`,
            [hotelId]
        );
        const [[guestCount]] = await db.query(
            `SELECT COUNT(*) AS total FROM users WHERE hotel_id = ? AND role = 'guest'`,
            [hotelId]
        );
        const [[attendance]] = await db.query(
            `SELECT work_date AS attendance_date, shift, clock_in, clock_out, break_start, break_end,
                    attendance_status AS status, notes
             FROM staff_attendance
             WHERE user_id = ? AND hotel_id = ? AND work_date = CURRENT_DATE()`,
            [req.user.userId, hotelId]
        );
        const [[taskSummary]] = await db.query(
            `SELECT SUM(LOWER(task_status) <> 'done') AS open_tasks,
                    SUM(LOWER(REPLACE(task_status, ' ', '_')) = 'in_progress') AS in_progress,
                    SUM(LOWER(task_status) <> 'done' AND TIMESTAMP(due_date, due_time) < NOW()) AS overdue,
                    SUM(LOWER(task_status) <> 'done' AND due_date = CURRENT_DATE()) AS due_today
             FROM staff_tasks WHERE assigned_user_id = ? AND hotel_id = ?`,
            [req.user.userId, hotelId]
        );
        const [tasks] = await db.query(
            `SELECT id, task_title AS title, task_category AS category, task_area AS area,
                    priority, TIMESTAMP(due_date, due_time) AS due_at, task_status AS status,
                    progress, task_notes AS notes
             FROM staff_tasks
             WHERE assigned_user_id = ? AND hotel_id = ?
             ORDER BY CASE LOWER(REPLACE(task_status, ' ', '_'))
                        WHEN 'pending' THEN 0 WHEN 'in_progress' THEN 1 ELSE 2 END,
                      due_date ASC, due_time ASC, id DESC
             LIMIT 100`,
            [req.user.userId, hotelId]
        );
        const [recent] = await db.query(
            `SELECT b.reservation_id, r.room_number, b.check_in_date, b.check_out_date,
                    b.reservation_status, COALESCE(d.guest_name, u.name, 'Guest') AS guest_name
             FROM reservations b
             JOIN rooms r ON r.room_id = b.room_id
             JOIN users u ON u.user_id = b.user_id
             LEFT JOIN administrator_reservation_details d
               ON d.reservation_id = b.reservation_id AND d.hotel_id = b.hotel_id
             WHERE b.hotel_id = ?
             ORDER BY b.created_at DESC, b.reservation_id DESC LIMIT 8`,
            [hotelId]
        );
        return res.json({
            rooms: roomSummary,
            reservations: reservationSummary,
            guests: guestCount,
            recent,
            attendance: attendance ? {
                ...attendance,
                status: String(attendance.status || '').toLowerCase().replaceAll(' ', '_')
            } : null,
            summary: {
                openTasks: Number(taskSummary.open_tasks) || 0,
                inProgress: Number(taskSummary.in_progress) || 0,
                overdue: Number(taskSummary.overdue) || 0,
                dueToday: Number(taskSummary.due_today) || 0
            },
            tasks: tasks.map((task) => ({
                ...task,
                status: String(task.status || '').toLowerCase().replaceAll(' ', '_'),
                priority: String(task.priority || '').toLowerCase()
            }))
        });
    } catch (error) {
        console.error('Receptionist dashboard error:', error.message);
        return fail(res, 500, 'Unable to load receptionist dashboard.');
    }
};

exports.getAttendance = async (req, res) => {
    const hotelId = hotelIdFor(req, res);
    if (!hotelId) return;
    try {
        const [staff] = await db.query(
            `SELECT u.user_id AS id, u.name, COALESCE(p.department, 'Hotel Operations') AS department
             FROM users u
             LEFT JOIN staff_profiles p ON p.user_id = u.user_id AND p.hotel_id = u.hotel_id
             WHERE u.hotel_id = ? AND u.role IN ('staff', 'receptionist')
             ORDER BY u.name`,
            [hotelId]
        );
        const [records] = await db.query(
            `SELECT a.user_id AS staff_id, u.name AS staff_name,
                    a.work_date AS attendance_date, a.shift, a.clock_in, a.clock_out,
                    a.break_start, a.break_end, a.attendance_status AS status, a.notes
             FROM staff_attendance a
             JOIN users u ON u.user_id = a.user_id AND u.hotel_id = a.hotel_id
               AND u.role IN ('staff', 'receptionist')
             WHERE a.hotel_id = ?
             ORDER BY a.work_date DESC, u.name ASC LIMIT 500`,
            [hotelId]
        );
        return res.json({
            staff,
            self_user_id: req.user.userId,
            records: records.map((record) => ({
                ...record,
                shift: String(record.shift || '').toLowerCase(),
                status: String(record.status || '').toLowerCase().replaceAll(' ', '_')
            }))
        });
    } catch (error) {
        console.error('Receptionist attendance list error:', error.message);
        return fail(res, 500, 'Unable to load attendance records.');
    }
};

exports.saveAttendance = async (req, res) => {
    const hotelId = hotelIdFor(req, res);
    if (!hotelId) return;
    const body = req.body || {};
    const date = typeof body.date === 'string' ? body.date.trim() : '';
    const shift = typeof body.shift === 'string' ? body.shift.trim().toLowerCase() : '';
    const status = typeof body.status === 'string'
        ? body.status.trim().toLowerCase().replaceAll(' ', '_')
        : '';
    const staffId = Number(body.staff_id);
    const times = ['clock_in', 'clock_out', 'break_start', 'break_end']
        .map((key) => typeof body[key] === 'string' ? body[key].trim() : '');
    const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 1000) : '';
    const validTime = (value) => value === '' || /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
    if (!Number.isInteger(staffId) || staffId < 1 || !dateValue(date) || !['morning', 'afternoon', 'evening', 'night'].includes(shift) ||
        !['present', 'late', 'break', 'off_duty', 'leave'].includes(status) ||
        times.some((value) => !validTime(value))) {
        return fail(res, 422, 'Select a staff member and enter a valid date, shift, attendance status, and times.');
    }
    let connection;
    try {
        connection = await db.getConnection();
        await connection.beginTransaction();
        const [[staff]] = await connection.query(
            `SELECT user_id, name FROM users
             WHERE user_id = ? AND hotel_id = ?
               AND (role = 'staff' OR (role = 'receptionist' AND user_id = ?))`,
            [staffId, hotelId, req.user.userId]
        );
        if (!staff) {
            await connection.rollback();
            return fail(res, 404, 'Staff member not found.');
        }
        await connection.query(
            `INSERT INTO staff_attendance
                (hotel_id, user_id, work_date, shift, clock_in, clock_out, break_start, break_end, attendance_status, notes)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE shift = VALUES(shift), clock_in = VALUES(clock_in),
                clock_out = VALUES(clock_out), break_start = VALUES(break_start),
                break_end = VALUES(break_end), attendance_status = VALUES(attendance_status), notes = VALUES(notes)`,
            [hotelId, staffId, date, shift, ...times.map((value) => value || null), status, notes]
        );
        await connection.commit();
        return res.json({ message: 'Attendance saved.' });
    } catch (error) {
        if (connection) await connection.rollback();
        console.error('Receptionist attendance save error:', error.message);
        return fail(res, 500, 'Unable to save attendance.');
    } finally {
        if (connection) connection.release();
    }
};

exports.listPayments = async (req, res) => {
    const hotelId = hotelIdFor(req, res);
    if (!hotelId) return;
    try {
        const [payments] = await db.query(
            `SELECT ap.id, ap.payment_ref AS reference, ap.payment_date, ap.guest_name,
                    ap.room_number AS unit, ap.method, ap.amount_paid AS amount,
                    COALESCE(r.total_price, ap.amount, 0) AS total_amount,
                    GREATEST(
                        COALESCE(r.total_price, ap.amount, 0) - COALESCE(rd.amount_paid, 0),
                        0
                    ) AS balance,
                    ap.status
             FROM administrator_payments ap
             LEFT JOIN reservations r
               ON r.reservation_id = ap.reservation_id AND r.hotel_id = ap.hotel_id
             LEFT JOIN administrator_reservation_details rd
               ON rd.reservation_id = ap.reservation_id AND rd.hotel_id = ap.hotel_id
             WHERE ap.hotel_id = ? AND ap.collected_by = ?
             ORDER BY ap.payment_date DESC, ap.id DESC
             LIMIT 500`,
            [hotelId, req.user.userId]
        );
        const [[summary]] = await db.query(
            `SELECT COALESCE(SUM(ap.amount_paid), 0) AS total_collected
             FROM administrator_payments ap
             WHERE ap.hotel_id = ? AND ap.collected_by = ?`,
            [hotelId, req.user.userId]
        );
        return res.json({
            payments: payments.map((payment) => ({
                ...payment,
                amount: Number(payment.amount) || 0,
                total_amount: Number(payment.total_amount) || 0,
                balance: Number(payment.balance) || 0,
                currency: HOTEL_CURRENCY
            })),
            total_collected: Number(summary.total_collected) || 0
        });
    } catch (error) {
        console.error('Receptionist payment list error:', error.message);
        return fail(res, 500, 'Unable to load payment records.');
    }
};

exports.createPayment = async (req, res) => {
    const hotelId = hotelIdFor(req, res);
    if (!hotelId) return;
    const reservationId = Number(req.body?.reservation_id);
    const rawAmount = Number(req.body?.amount);
    const amount = Math.round(rawAmount * 100) / 100;
    const date = typeof req.body?.date === 'string' ? req.body.date.trim() : '';
    const method = typeof req.body?.method === 'string' ? req.body.method.trim() : '';
    const details = typeof req.body?.details === 'string' ? req.body.details.trim().slice(0, 255) : '';
    if (!Number.isSafeInteger(reservationId) || reservationId < 1 ||
        !Number.isFinite(rawAmount) || amount < 0.01 || amount > 9999999999.99 ||
        !dateValue(date) || !['Mpesa', 'Cash', 'Card', 'Bank Transfer'].includes(method)) {
        return fail(res, 422, 'Select a reservation and enter a valid amount, date, and payment method.');
    }

    let connection;
    try {
        connection = await db.getConnection();
        await connection.beginTransaction();
        const [[reservation]] = await connection.query(
            `SELECT b.reservation_id, b.total_price, b.reservation_status, r.room_number,
                    COALESCE(d.guest_name, u.name, 'Guest') AS guest_name,
                    COALESCE(d.notes, '') AS notes,
                    COALESCE(d.amount_paid, 0) AS detail_amount_paid,
                    (SELECT COALESCE(SUM(p.amount_paid), 0)
                     FROM administrator_payments p
                     WHERE p.hotel_id = b.hotel_id AND p.reservation_id = b.reservation_id) AS payments_amount_paid
             FROM reservations b
             JOIN rooms r ON r.room_id = b.room_id AND r.hotel_id = b.hotel_id
             JOIN users u ON u.user_id = b.user_id
             LEFT JOIN administrator_reservation_details d
               ON d.reservation_id = b.reservation_id AND d.hotel_id = b.hotel_id
             WHERE b.reservation_id = ? AND b.hotel_id = ?
             FOR UPDATE`,
            [reservationId, hotelId]
        );
        if (!reservation) {
            await connection.rollback();
            return fail(res, 404, 'Reservation not found.');
        }
        if (!['pending', 'confirmed', 'checked_in'].includes(String(reservation.reservation_status).toLowerCase())) {
            await connection.rollback();
            return fail(res, 409, 'Payments can only be recorded for active reservations.');
        }
        const total = Number(reservation.total_price) || 0;
        const paid = Math.max(Number(reservation.detail_amount_paid) || 0, Number(reservation.payments_amount_paid) || 0);
        const balance = Math.max(0, total - paid);
        if (amount > balance) {
            await connection.rollback();
            return fail(res, 422, `The payment exceeds the remaining balance of ${balance.toFixed(2)}.`);
        }

        const receipt = `RCPT-${date.replaceAll('-', '')}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
        const totalPaid = Math.min(total, Math.round((paid + amount) * 100) / 100);
        const paymentStatus = totalPaid >= total ? 'Paid' : totalPaid > 0 ? 'Partially Paid' : 'Unpaid';
        await connection.query(
            `INSERT INTO administrator_payments
                (hotel_id, reservation_id, collected_by, payment_ref, payment_date, guest_name,
                 room_number, method, payment_details, amount, amount_paid, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [hotelId, reservationId, req.user.userId, receipt, date, reservation.guest_name,
                reservation.room_number, method, details, total, amount, paymentStatus]
        );
        const [updatedDetails] = await connection.query(
            `UPDATE administrator_reservation_details
             SET amount_paid = ?, payment_status = ?
             WHERE reservation_id = ? AND hotel_id = ?`,
            [totalPaid, paymentStatus, reservationId, hotelId]
        );
        if (!updatedDetails.affectedRows) {
            await connection.query(
                `INSERT INTO administrator_reservation_details
                    (reservation_id, hotel_id, guest_name, notes, payment_status, amount_paid)
                 VALUES (?, ?, ?, ?, ?, ?)`,
                [reservationId, hotelId, reservation.guest_name, reservation.notes, paymentStatus, totalPaid]
            );
        }
        await notifyHotelRoles(connection, {
            hotelId,
            roles: ['accountant', 'admin', 'hotel_admin'],
            actorUserId: req.user.userId,
            eventType: 'payment.received',
            title: 'Payment received',
            message: `${reservation.guest_name} paid ${amount.toFixed(2)} for room ${reservation.room_number}.`,
            targetUrls: {
                accountant: '/accountant/payments.html',
                admin: '/administrator/payment.html',
                hotel_admin: '/administrator/payment.html'
            }
        });
        await connection.commit();
        return res.status(201).json({ id: reservationId, receipt, message: 'Payment recorded.' });
    } catch (error) {
        if (connection) await connection.rollback();
        if (error.code === 'ER_DUP_ENTRY') return fail(res, 409, 'A payment with that receipt already exists.');
        console.error('Receptionist payment create error:', error.message);
        return fail(res, 500, 'Unable to record payment.');
    } finally {
        if (connection) connection.release();
    }
};

exports.listRooms = async (req, res) => {
    const hotelId = hotelIdFor(req, res);
    if (!hotelId) return;
    try {
        const [rooms] = await db.query(
            `SELECT r.*, d.floor, d.capacity, d.features
             FROM rooms r
             LEFT JOIN administrator_room_details d
               ON d.room_id = r.room_id AND d.hotel_id = r.hotel_id
             WHERE r.hotel_id = ?
             ORDER BY r.room_number`,
            [hotelId]
        );
        const [reservations] = await db.query(
            `SELECT b.room_id, b.check_in_date, b.check_out_date, b.reservation_status
             FROM reservations b
             WHERE b.hotel_id = ?
               AND b.reservation_status NOT IN ('cancelled', 'checked_out')
               AND b.check_out_date >= CURDATE()
             ORDER BY b.check_in_date, b.reservation_id`,
            [hotelId]
        );
        const roomsWithPeriods = rooms.map((room) => ({
            ...room,
            reserved_periods: reservations
                .filter((reservation) => reservation.room_id === room.room_id)
                .map((reservation) => ({
                    check_in: reservation.check_in_date,
                    check_out: reservation.check_out_date,
                    status: reservation.reservation_status
                }))
        }));
        return res.json({ rooms: roomsWithPeriods });
    } catch (error) {
        console.error('Receptionist room list error:', error.message);
        return fail(res, 500, 'Unable to load rooms.');
    }
};

exports.listGuests = async (req, res) => {
    const hotelId = hotelIdFor(req, res);
    if (!hotelId) return;
    try {
        const [guests] = await db.query(
            `SELECT user_id AS id, name, email, phone, created_at
             FROM users WHERE hotel_id = ? AND role = 'guest'
             ORDER BY name`,
            [hotelId]
        );
        return res.json({ guests });
    } catch (error) {
        console.error('Receptionist guest list error:', error.message);
        return fail(res, 500, 'Unable to load guests.');
    }
};

exports.createGuest = async (req, res) => {
    const hotelId = hotelIdFor(req, res);
    if (!hotelId) return;
    const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 150) : '';
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase().slice(0, 255) : '';
    const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim().slice(0, 40) : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 8) {
        return fail(res, 422, 'Enter a name, valid email, and password of at least 8 characters.');
    }
    try {
        const hash = await bcrypt.hash(password, 12);
        const [result] = await db.query(
            'INSERT INTO users (name, email, phone, password, role, hotel_id) VALUES (?, ?, ?, ?, ?, ?)',
            [name, email, phone, hash, 'guest', hotelId]
        );
        return res.status(201).json({ id: result.insertId, message: 'Guest account created.' });
    } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') return fail(res, 409, 'A user with that email already exists.');
        console.error('Receptionist guest create error:', error.message);
        return fail(res, 500, 'Unable to create guest account.');
    }
};

exports.listReservations = async (req, res) => {
    const hotelId = hotelIdFor(req, res);
    if (!hotelId) return;
    try {
        const [reservations] = await db.query(
            `SELECT b.reservation_id AS id, b.room_id, r.room_number,
                    b.check_in_date AS check_in, b.check_out_date AS check_out,
                    b.total_price AS amount, b.reservation_status AS status,
                    COALESCE(d.guest_name, u.name, 'Guest') AS guest_name,
                    u.email AS guest_email, u.phone AS guest_phone,
                    COALESCE(d.notes, '') AS notes,
                    COALESCE(d.payment_status, 'Unpaid') AS payment_status,
                    COALESCE(d.amount_paid, 0) AS amount_paid,
                    GREATEST(0, b.total_price - COALESCE(d.amount_paid, 0)) AS balance
             FROM reservations b
             JOIN rooms r ON r.room_id = b.room_id AND r.hotel_id = b.hotel_id
             JOIN users u ON u.user_id = b.user_id
             LEFT JOIN administrator_reservation_details d
               ON d.reservation_id = b.reservation_id AND d.hotel_id = b.hotel_id
             WHERE b.hotel_id = ?
             ORDER BY b.check_in_date, b.reservation_id DESC`,
            [hotelId]
        );
        return res.json({ reservations });
    } catch (error) {
        console.error('Receptionist reservation list error:', error.message);
        return fail(res, 500, 'Unable to load reservations.');
    }
};

exports.createReservation = async (req, res) => {
    const hotelId = hotelIdFor(req, res);
    if (!hotelId) return;
    const guestId = Number(req.body?.guest_id);
    const roomId = Number(req.body?.room_id);
    const checkIn = req.body?.check_in;
    const checkOut = req.body?.check_out;
    const status = ['pending', 'confirmed', 'checked_in'].includes(req.body?.status)
        ? req.body.status : 'confirmed';
    const amountPaid = Number(req.body?.amount_paid || 0);
    const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim().slice(0, 2000) : '';
    if (!Number.isSafeInteger(guestId) || guestId < 1 ||
        !Number.isSafeInteger(roomId) || roomId < 1 ||
        !dateValue(checkIn) || !dateValue(checkOut) || checkOut <= checkIn ||
        checkIn < new Date().toISOString().slice(0, 10) ||
        !Number.isFinite(amountPaid) || amountPaid < 0) {
        return fail(res, 422, 'Select a guest and room, and enter valid future stay dates.');
    }
    let connection;
    try {
        connection = await db.getConnection();
        await connection.beginTransaction();
        const [[guest]] = await connection.query(
            'SELECT user_id, name FROM users WHERE user_id = ? AND hotel_id = ? AND role = ?',
            [guestId, hotelId, 'guest']
        );
        if (!guest) {
            await connection.rollback();
            return fail(res, 404, 'Guest account not found.');
        }
        const [[room]] = await connection.query(
            'SELECT room_id, room_number, price_per_night, status FROM rooms WHERE room_id = ? AND hotel_id = ? FOR UPDATE',
            [roomId, hotelId]
        );
        if (!room) {
            await connection.rollback();
            return fail(res, 404, 'Room not found.');
        }
        if (room.status === 'maintenance') {
            await connection.rollback();
            return fail(res, 409, 'This room is under maintenance.');
        }
        const [conflicts] = await connection.query(
            `SELECT reservation_id FROM reservations
             WHERE hotel_id = ? AND room_id = ?
               AND reservation_status NOT IN ('cancelled', 'checked_out')
               AND check_in_date < ? AND check_out_date > ?
             LIMIT 1`,
            [hotelId, roomId, checkOut, checkIn]
        );
        if (conflicts.length) {
            await connection.rollback();
            return fail(res, 409, 'That room is already reserved for part of those dates.');
        }
        const nights = Math.round(
            (Date.parse(`${checkOut}T00:00:00Z`) - Date.parse(`${checkIn}T00:00:00Z`)) / 86400000
        );
        const total = nights * Number(room.price_per_night);
        if (amountPaid > total) {
            await connection.rollback();
            return fail(res, 422, 'Amount paid cannot exceed the reservation total.');
        }
        const [result] = await connection.query(
            `INSERT INTO reservations
                (hotel_id, user_id, room_id, check_in_date, check_out_date, total_price, reservation_status)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [hotelId, guestId, roomId, checkIn, checkOut, total, status]
        );
        const paymentStatus = amountPaid <= 0 ? 'Unpaid' : amountPaid >= total ? 'Paid' : 'Partially Paid';
        await connection.query(
            `INSERT INTO administrator_reservation_details
                (reservation_id, hotel_id, guest_name, notes, payment_status, amount_paid)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [result.insertId, hotelId, guest.name, notes, paymentStatus, amountPaid]
        );
        if (amountPaid > 0) {
            const paymentDate = new Date().toISOString().slice(0, 10);
            const receipt = `RCPT-${paymentDate.replaceAll('-', '')}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
            await connection.query(
                `INSERT INTO administrator_payments
                    (hotel_id, reservation_id, collected_by, payment_ref, payment_date, guest_name,
                     room_number, method, payment_details, amount, amount_paid, status)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [hotelId, result.insertId, req.user.userId, receipt, paymentDate, guest.name,
                    room.room_number, 'Cash', 'Initial payment recorded at reservation', total,
                    amountPaid, paymentStatus]
            );
        }
        if (status === 'checked_in') {
            await connection.query('UPDATE rooms SET status = ? WHERE room_id = ? AND hotel_id = ?', ['occupied', roomId, hotelId]);
        } else if (status === 'confirmed') {
            await connection.query('UPDATE rooms SET status = ? WHERE room_id = ? AND hotel_id = ?', ['reserved', roomId, hotelId]);
        }
        await connection.commit();
        return res.status(201).json({
            id: result.insertId,
            message: 'Reservation created.',
            total,
            room_number: room.room_number
        });
    } catch (error) {
        if (connection) await connection.rollback();
        console.error('Receptionist reservation create error:', error.message);
        return fail(res, 500, 'Unable to create reservation.');
    } finally {
        if (connection) connection.release();
    }
};

exports.updateReservationStatus = async (req, res) => {
    const hotelId = hotelIdFor(req, res);
    if (!hotelId) return;
    const id = Number(req.params.id);
    const statusMap = { pending: 'pending', confirmed: 'confirmed', checked_in: 'checked_in', checked_out: 'checked_out', cancelled: 'cancelled' };
    const status = statusMap[req.body?.status];
    if (!Number.isSafeInteger(id) || id < 1 || !status) return fail(res, 422, 'Choose a valid reservation status.');
    let connection;
    try {
        connection = await db.getConnection();
        await connection.beginTransaction();
        const [[reservation]] = await connection.query(
            'SELECT reservation_id, room_id FROM reservations WHERE reservation_id = ? AND hotel_id = ? FOR UPDATE',
            [id, hotelId]
        );
        if (!reservation) {
            await connection.rollback();
            return fail(res, 404, 'Reservation not found.');
        }
        await connection.query(
            'UPDATE reservations SET reservation_status = ? WHERE reservation_id = ? AND hotel_id = ?',
            [status, id, hotelId]
        );
        const roomStatus = status === 'checked_in' ? 'occupied' : status === 'checked_out' || status === 'cancelled' ? 'available' : 'reserved';
        await connection.query('UPDATE rooms SET status = ? WHERE room_id = ? AND hotel_id = ?', [roomStatus, reservation.room_id, hotelId]);
        await connection.commit();
        return res.json({ message: 'Reservation status updated.' });
    } catch (error) {
        if (connection) await connection.rollback();
        console.error('Receptionist reservation status error:', error.message);
        return fail(res, 500, 'Unable to update reservation status.');
    } finally {
        if (connection) connection.release();
    }
};
