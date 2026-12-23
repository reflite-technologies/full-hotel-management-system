const bcrypt = require('bcrypt');
const db = require('../config/db');
const { notifyHotelRoles, notifyUser } = require('../services/notifications');
const { HOTEL_CURRENCY } = require('../services/hotelCurrency');
const {
    listStaffScheduleRequests,
    reviewStaffScheduleRequest
} = require('../services/staffScheduleRequests');

const defaultSettings = {
    job_title: 'Hotel Manager',
    timezone: 'Africa/Nairobi',
    currency: 'KES',
    checkin_time: '14:00',
    checkout_time: '11:00',
    reservation_alerts: true,
    maintenance_alerts: true,
    attendance_alerts: true,
    daily_summary: false,
    auto_approve_room_status: 'Enabled',
    maintenance_escalation_threshold: '4 hours',
    daily_report_schedule: '7:00 AM',
    two_factor_authentication: 'Required',
    data_retention_period: '12 months',
    backup_frequency: 'Daily'
};

const reservationStatuses = new Set(['pending', 'confirmed', 'checked_in', 'checked_out', 'cancelled']);
const taskTypes = new Set(['Room cleaning', 'Maintenance inspection', 'Guest request', 'Room inspection']);
const taskPriorities = new Set(['Normal', 'High', 'Urgent']);
const taskStatuses = new Set(['Pending', 'In progress', 'Done']);
const staffStatuses = new Set(['Active', 'On Leave', 'Inactive']);
const staffShifts = new Set(['Morning', 'Evening', 'Night']);
const audiences = new Set(['All staff', 'Front desk', 'Housekeeping', 'Restaurant', 'Kitchen', 'Security', 'Maintenance']);

function fail(res, status, message) {
    return res.status(status).json({ message });
}

function text(value, maxLength = 255) {
    return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}

function positiveId(value) {
    const id = Number(value);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function validDate(value) {
    return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
        !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) &&
        new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
}

function validTime(value) {
    return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function parseJson(value) {
    if (value && typeof value === 'object') return value;
    if (typeof value !== 'string') return {};
    return JSON.parse(value);
}

function reportError(res, error, action) {
    if (error.code === 'ER_DUP_ENTRY') {
        return fail(res, 409, 'That record already exists.');
    }
    console.error(`Manager ${action} error:`, error.message);
    return fail(res, 500, `Unable to ${action}.`);
}

async function run(res, action, callback) {
    try {
        return await callback();
    } catch (error) {
        return reportError(res, error, action);
    }
}

function context(req) {
    return req.managerContext;
}

exports.requireManager = async (req, res, next) => {
    const userId = positiveId(req.user?.userId);
    if (!userId) return fail(res, 401, 'Your manager account could not be verified.');
    try {
        const [[user]] = await db.query(
            `SELECT user_id, hotel_id, name, email, phone, role
             FROM users WHERE user_id = ? AND role = 'manager'`,
            [userId]
        );
        if (!user) return fail(res, 403, 'Manager access required.');
        const hotelId = positiveId(user.hotel_id);
        if (!hotelId) return fail(res, 409, 'Your manager account is not assigned to a hotel.');
        req.managerContext = { user, userId, hotelId };
        return next();
    } catch (error) {
        console.error('Manager authentication error:', error.message);
        return fail(res, 500, 'Unable to verify your manager account.');
    }
};

async function loadReservations(hotelId) {
    const [reservations] = await db.query(
        `SELECT b.reservation_id AS id, b.room_id, r.room_number AS room_no, r.room_type,
                b.check_in_date AS check_in, b.check_out_date AS check_out,
                b.total_price AS amount, b.reservation_status AS status, b.created_at,
                COALESCE(d.guest_name, u.name, 'Guest') AS guest_name,
                COALESCE(d.guest_email, u.email, '') AS guest_email,
                COALESCE(d.guest_phone, u.phone, '') AS guest_phone,
                COALESCE(d.guest_count, 1) AS guest_count,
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
         ORDER BY b.check_in_date DESC, b.reservation_id DESC
         LIMIT 500`,
        [hotelId]
    );
    return reservations.map((reservation) => ({
        ...reservation,
        status: String(reservation.status || 'pending').replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()),
        amount: Number(reservation.amount) || 0,
        amount_paid: Number(reservation.amount_paid) || 0,
        balance: Number(reservation.balance) || 0
    }));
}

async function loadRooms(hotelId) {
    const [rooms] = await db.query(
        `SELECT r.room_id AS id, r.room_number, r.room_type, r.status, r.price_per_night,
                COALESCE(d.floor, '') AS floor, COALESCE(d.maintenance_info, '') AS maintenance_info,
                COALESCE(guest.guest_name, guest.user_name, 'Vacant') AS current_guest,
                COALESCE(staff.name, assigned_staff.name, '') AS assigned_to,
                task.task_type, task.priority AS task_priority, task.due_time AS task_due_time
         FROM rooms r
         LEFT JOIN administrator_room_details d
           ON d.room_id = r.room_id AND d.hotel_id = r.hotel_id
         LEFT JOIN (
             SELECT b.room_id, b.hotel_id, details.guest_name, u.name AS user_name
             FROM reservations b
             LEFT JOIN administrator_reservation_details details
               ON details.reservation_id = b.reservation_id AND details.hotel_id = b.hotel_id
             LEFT JOIN users u ON u.user_id = b.user_id
             WHERE CURRENT_DATE() >= b.check_in_date AND CURRENT_DATE() < b.check_out_date
               AND b.reservation_status IN ('confirmed', 'checked_in')
         ) guest ON guest.room_id = r.room_id AND guest.hotel_id = r.hotel_id
         LEFT JOIN manager_tasks task ON task.id = (
             SELECT t.id FROM manager_tasks t
             WHERE t.hotel_id = r.hotel_id
               AND t.task_area COLLATE utf8mb4_unicode_ci =
                   CONCAT(_utf8mb4'Room ', r.room_number) COLLATE utf8mb4_unicode_ci
               AND t.status <> 'Done' AND t.due_date = CURRENT_DATE()
             ORDER BY t.due_time, t.id DESC LIMIT 1
         )
         LEFT JOIN administrator_staff staff
           ON staff.hotel_id = task.hotel_id AND staff.staff_id = task.staff_id
         LEFT JOIN users assigned_staff
           ON assigned_staff.user_id = task.assigned_user_id
          AND assigned_staff.hotel_id = task.hotel_id AND assigned_staff.role = 'staff'
         WHERE r.hotel_id = ?
         ORDER BY r.room_number`,
        [hotelId]
    );
    return rooms.map((room) => ({
        ...room,
        status: ['maintenance', 'maintainance'].includes(String(room.status || '').toLowerCase())
            ? 'maintenance'
            : String(room.status || 'available').toLowerCase(),
        price_per_night: Number(room.price_per_night) || 0
    }));
}

async function loadTasks(hotelId) {
    const [tasks] = await db.query(
        `SELECT t.id, t.task_type, t.task_area, t.priority, t.due_date, t.due_time,
                t.instructions, t.status, t.staff_id, t.assigned_user_id,
                COALESCE(u.name, s.name, t.staff_id) AS assigned_to,
                s.department, t.created_at
         FROM manager_tasks t
         LEFT JOIN administrator_staff s
           ON s.hotel_id = t.hotel_id AND s.staff_id = t.staff_id
         LEFT JOIN users u
           ON u.user_id = t.assigned_user_id AND u.hotel_id = t.hotel_id AND u.role = 'staff'
         WHERE t.hotel_id = ?
         ORDER BY CASE t.status WHEN 'Pending' THEN 0 WHEN 'In progress' THEN 1 ELSE 2 END,
                  t.due_date, t.due_time, t.id DESC
         LIMIT 200`,
        [hotelId]
    );
    return tasks;
}

async function loadStaff(hotelId) {
    const [[roster], [accounts]] = await Promise.all([
        db.query(
        `SELECT s.staff_id AS id, s.name, s.role, s.department, s.phone, s.shift, s.status,
                COALESCE(d.assigned_area, '') AS assigned_area,
                COALESCE(d.reporting_line, '') AS reporting_line,
                COALESCE(d.skills, '') AS skills,
                (SELECT MIN(u.user_id) FROM users u
                 WHERE u.hotel_id = s.hotel_id AND u.role = 'staff'
                   AND TRIM(u.phone) <> ''
                   AND CONVERT(u.phone USING utf8mb4) COLLATE utf8mb4_unicode_ci =
                       CONVERT(s.phone USING utf8mb4) COLLATE utf8mb4_unicode_ci) AS account_user_id
         FROM administrator_staff s
         LEFT JOIN manager_staff_details d
           ON d.hotel_id = s.hotel_id AND d.staff_id = s.staff_id
         WHERE s.hotel_id = ?
         ORDER BY s.name`,
            [hotelId]
        ),
        db.query(
            `SELECT CONCAT('USER-', u.user_id) AS id, u.name,
                    COALESCE(p.job_title, 'Staff') AS role,
                    COALESCE(p.department, 'Hotel Operations') AS department,
                    COALESCE(u.phone, '') AS phone,
                    COALESCE(p.shift_pattern, '') AS shift,
                    'Active' AS status, '' AS assigned_area, '' AS reporting_line,
                    '' AS skills, u.user_id AS account_user_id
             FROM users u
             LEFT JOIN staff_profiles p ON p.user_id = u.user_id AND p.hotel_id = u.hotel_id
             WHERE u.hotel_id = ? AND u.role = 'staff'
               AND NOT EXISTS (
                   SELECT 1 FROM administrator_staff s
                   WHERE s.hotel_id = u.hotel_id AND TRIM(u.phone) <> ''
                     AND CONVERT(s.phone USING utf8mb4) COLLATE utf8mb4_unicode_ci =
                         CONVERT(u.phone USING utf8mb4) COLLATE utf8mb4_unicode_ci
               )
             ORDER BY u.name`,
            [hotelId]
        )
    ]);
    return [...roster, ...accounts];
}

exports.getProfile = async (req, res) => run(res, 'load manager profile', async () => {
    const { user, userId, hotelId } = context(req);
    const [[hotel]] = await db.query(
        'SELECT hotel_name, logo, location FROM hotels WHERE hotel_id = ?',
        [hotelId]
    );
    if (!hotel) return fail(res, 404, 'The hotel assigned to your account was not found.');
    return res.json({
        user,
        hotel: { ...hotel, currency: HOTEL_CURRENCY },
        settings: await readSettings(userId, hotelId)
    });
});

exports.getDashboard = async (req, res) => run(res, 'load dashboard', async () => {
    const { user, userId, hotelId } = context(req);
    const reportDate = req.query.date;
    if (reportDate !== undefined && !validDate(reportDate)) {
        return fail(res, 422, 'Enter a valid dashboard date.');
    }
    const [[hotel]] = await db.query(
        'SELECT hotel_name, logo, location, CURRENT_DATE() AS today FROM hotels WHERE hotel_id = ?',
        [hotelId]
    );
    if (!hotel) return fail(res, 404, 'The hotel assigned to your account was not found.');
    const [
        [roomRows],
        [reservationRows],
        [revenueRows],
        [staffRows],
        [attendanceRows],
        [taskRows],
        staffRoster,
        [announcements],
        reservations,
        tasks
    ] = await Promise.all([
        db.query(
            `SELECT COUNT(*) AS total,
                    SUM(LOWER(status) = 'available') AS ready,
                    SUM(LOWER(status) IN ('maintenance', 'maintainance')) AS maintenance,
                    SUM(LOWER(status) = 'occupied') AS occupied
             FROM rooms WHERE hotel_id = ?`,
            [hotelId]
        ),
        db.query(
            `SELECT COUNT(*) AS arrivals,
                    SUM(reservation_status = 'pending') AS pending,
                    SUM(reservation_status = 'checked_in') AS checked_in
             FROM reservations WHERE hotel_id = ? AND check_in_date = COALESCE(?, CURRENT_DATE())
               AND reservation_status NOT IN ('cancelled', 'checked_out')`,
            [hotelId, reportDate || null]
        ),
        db.query(
            `SELECT COALESCE(SUM(amount_paid), 0) AS revenue
             FROM administrator_payments
             WHERE hotel_id = ? AND payment_date = COALESCE(?, CURRENT_DATE())`,
            [hotelId, reportDate || null]
        ),
        db.query(
            `SELECT COUNT(*) AS total,
                    SUM(status = 'Active') AS active,
                    SUM(status = 'On Leave') AS on_leave
             FROM administrator_staff WHERE hotel_id = ?`,
            [hotelId]
        ),
        db.query(
            `SELECT COUNT(DISTINCT a.user_id) AS on_duty
             FROM staff_attendance a
             JOIN users u ON u.user_id = a.user_id AND u.hotel_id = a.hotel_id
             WHERE a.hotel_id = ? AND a.work_date = CURRENT_DATE()
               AND a.attendance_status IN ('Present', 'Late')`,
            [hotelId]
        ),
        db.query(
            `SELECT COUNT(*) AS open_tasks,
                    SUM(status = 'Pending') AS pending_tasks,
                    SUM(status = 'In progress') AS active_tasks
             FROM manager_tasks WHERE hotel_id = ? AND status <> 'Done'`,
            [hotelId]
        ),
        loadStaff(hotelId),
        db.query(
            `SELECT id, message, audience, created_at
             FROM manager_announcements WHERE hotel_id = ?
             ORDER BY created_at DESC, id DESC LIMIT 5`,
            [hotelId]
        ),
        loadReservations(hotelId),
        loadTasks(hotelId)
    ]);
    const userSettings = await db.query(
        'SELECT settings FROM manager_settings WHERE user_id = ? AND hotel_id = ?',
        [userId, hotelId]
    );
    const roomCount = Number(roomRows[0].total) || 0;
    const occupied = Number(roomRows[0].occupied) || 0;
    const ready = Number(roomRows[0].ready) || 0;
    return res.json({
        user,
        hotel: { ...hotel, currency: HOTEL_CURRENCY },
        settings: { ...defaultSettings, ...parseJson(userSettings[0][0]?.settings) },
        reportDate: reportDate || String(hotel.today).slice(0, 10),
        summary: {
            occupancyRate: roomCount ? Math.round((occupied / roomCount) * 100) : 0,
            revenue: Number(revenueRows[0].revenue) || 0,
            arrivals: Number(reservationRows[0].arrivals) || 0,
            pendingArrivals: Number(reservationRows[0].pending) || 0,
            roomsReady: ready,
            totalRooms: roomCount,
            maintenance: Number(roomRows[0].maintenance) || 0,
            openTasks: Number(taskRows[0].open_tasks) || 0,
            activeTasks: Number(taskRows[0].active_tasks) || 0,
            pendingTasks: Number(taskRows[0].pending_tasks) || 0,
            staffTotal: Number(staffRows[0].total) || 0,
            staffActive: Number(staffRows[0].active) || 0,
            staffOnLeave: Number(staffRows[0].on_leave) || 0,
            staffOnDuty: Number(attendanceRows[0].on_duty) || 0
        },
        reservations: reservations.slice(0, 8),
        tasks: tasks.filter((task) => task.status !== 'Done').slice(0, 8),
        staff: staffRoster,
        announcements
    });
});

exports.listRooms = async (req, res) => run(res, 'load room operations', async () => {
    return res.json({ rooms: await loadRooms(context(req).hotelId) });
});

exports.listReservations = async (req, res) => run(res, 'load reservations', async () => {
    return res.json({ reservations: await loadReservations(context(req).hotelId) });
});

exports.createReservation = async (req, res) => run(res, 'create reservation', async () => {
    const { userId, hotelId } = context(req);
    const body = req.body || {};
    const guest = text(body.guest_name, 150);
    const email = text(body.guest_email, 255).toLowerCase();
    const phone = text(body.guest_phone, 40);
    const roomId = positiveId(body.room_id);
    const checkIn = text(body.check_in, 10);
    const checkOut = text(body.check_out, 10);
    const guestCount = Number(body.guest_count);
    const paymentStatus = text(body.payment_status, 24);
    const specialRequests = text(body.special_requests, 1500);
    if (!guest || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !phone || !roomId ||
        !validDate(checkIn) || !validDate(checkOut) || checkOut <= checkIn ||
        !Number.isSafeInteger(guestCount) || guestCount < 1 || guestCount > 20 ||
        !['Unpaid', 'Paid'].includes(paymentStatus)) {
        return fail(res, 422, 'Enter valid guest contact details, room, dates, guest count, and payment status.');
    }

    let connection;
    try {
        connection = await db.getConnection();
        await connection.beginTransaction();
        const [[room]] = await connection.query(
            `SELECT room_id, room_number, price_per_night, status
             FROM rooms WHERE room_id = ? AND hotel_id = ? FOR UPDATE`,
            [roomId, hotelId]
        );
        if (!room) {
            await connection.rollback();
            return fail(res, 404, 'The selected room was not found for this hotel.');
        }
        if (['maintenance', 'maintainance'].includes(String(room.status).toLowerCase())) {
            await connection.rollback();
            return fail(res, 409, 'A room under maintenance cannot be reserved.');
        }
        const [[guestUser]] = await connection.query(
            `SELECT user_id, hotel_id FROM users
             WHERE role = 'guest' AND LOWER(TRIM(email)) = ?
               AND (hotel_id = ? OR hotel_id IS NULL)
             ORDER BY (hotel_id = ?) DESC, user_id
             LIMIT 1 FOR UPDATE`,
            [email, hotelId, hotelId]
        );
        if (guestUser?.hotel_id === null) {
            await connection.query(
                'UPDATE users SET hotel_id = ? WHERE user_id = ? AND hotel_id IS NULL',
                [hotelId, guestUser.user_id]
            );
        }
        const [[conflict]] = await connection.query(
            `SELECT reservation_id FROM reservations
             WHERE hotel_id = ? AND room_id = ?
               AND reservation_status NOT IN ('cancelled', 'checked_out')
               AND check_in_date < ? AND check_out_date > ?
             LIMIT 1`,
            [hotelId, roomId, checkOut, checkIn]
        );
        if (conflict) {
            await connection.rollback();
            return fail(res, 409, 'That room is already reserved for part of those dates.');
        }
        const nights = Math.round(
            (Date.parse(`${checkOut}T00:00:00Z`) - Date.parse(`${checkIn}T00:00:00Z`)) / 86400000
        );
        const amount = Math.round(Number(room.price_per_night) * nights * 100) / 100;
        const [result] = await connection.query(
            `INSERT INTO reservations
                (hotel_id, user_id, room_id, check_in_date, check_out_date, total_price, reservation_status)
             VALUES (?, ?, ?, ?, ?, ?, 'pending')`,
            [hotelId, guestUser?.user_id || userId, roomId, checkIn, checkOut, amount]
        );
        const notes = [
            `Phone: ${phone}`,
            `Guests: ${guestCount}`,
            specialRequests ? `Requests: ${specialRequests}` : ''
        ].filter(Boolean).join('\n');
        const amountPaid = paymentStatus === 'Paid' ? amount : 0;
        await connection.query(
            `INSERT INTO administrator_reservation_details
                (reservation_id, hotel_id, guest_name, guest_email, guest_phone, guest_count,
                 notes, payment_status, amount_paid)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [result.insertId, hotelId, guest, email, phone, guestCount, notes, paymentStatus, amountPaid]
        );
        if (amountPaid > 0) {
            const receipt = `RES-${String(result.insertId).padStart(6, '0')}`;
            await connection.query(
                `INSERT INTO administrator_payments
                    (hotel_id, reservation_id, payment_ref, payment_date, guest_name, room_number,
                     method, payment_details, amount, amount_paid, status)
                 VALUES (?, ?, ?, CURRENT_DATE(), ?, ?, 'Cash', 'Payment recorded by manager', ?, ?, 'Paid')`,
                [hotelId, result.insertId, receipt, guest, room.room_number, amount, amountPaid]
            );
        }
        await notifyHotelRoles(connection, {
            hotelId,
            roles: ['manager', 'admin', 'hotel_admin', 'receptionist'],
            actorUserId: userId,
            eventType: 'reservation.created',
            title: 'Reservation created',
            message: `${guest} booked room ${room.room_number} for ${checkIn} to ${checkOut}.`,
            targetUrls: {
                manager: '/manager/reservations.html',
                admin: '/administrator/reservations.html',
                hotel_admin: '/administrator/reservations.html',
                receptionist: '/receptionist/dashboard.html'
            }
        });
        if (guestUser) {
            await notifyUser(connection, {
                hotelId,
                userId: guestUser.user_id,
                actorUserId: userId,
                eventType: 'reservation.created',
                title: 'Reservation request received',
                message: `Your reservation for room ${room.room_number}, ${checkIn} to ${checkOut}, has been created and is pending confirmation.`,
                targetUrl: '/guests/reservations.html'
            });
        }
        if (amountPaid > 0) {
            await notifyHotelRoles(connection, {
                hotelId,
                roles: ['accountant', 'admin', 'hotel_admin'],
                actorUserId: userId,
                eventType: 'payment.received',
                title: 'Payment received',
                message: `${guest} paid ${amountPaid.toFixed(2)} for room ${room.room_number}.`,
                targetUrls: {
                    accountant: '/accountant/payments.html',
                    admin: '/administrator/payment.html',
                    hotel_admin: '/administrator/payment.html'
                }
            });
        }
        await connection.commit();
        return res.status(201).json({ id: result.insertId, message: 'Reservation created.', amount });
    } catch (error) {
        if (connection) await connection.rollback();
        return reportError(res, error, 'create reservation');
    } finally {
        connection?.release();
    }
});

exports.updateReservationStatus = async (req, res) => run(res, 'update reservation', async () => {
    const { hotelId, userId } = context(req);
    const id = positiveId(req.params.id);
    const status = text(req.body?.status, 24).toLowerCase().replaceAll(' ', '_');
    if (!id) return fail(res, 400, 'A valid reservation ID is required.');
    if (!reservationStatuses.has(status)) return fail(res, 422, 'Choose a valid reservation status.');
    const transitions = {
        pending: ['confirmed', 'cancelled'],
        confirmed: ['checked_in', 'cancelled'],
        checked_in: ['checked_out']
    };
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();
        const [[reservation]] = await connection.query(
            `SELECT CASE WHEN u.role = 'guest' THEN b.user_id ELSE NULL END AS guest_user_id,
                    b.reservation_status, COALESCE(d.guest_name, u.name, 'Guest') AS guest_name,
                    r.room_number
             FROM reservations b
             JOIN rooms r ON r.room_id = b.room_id AND r.hotel_id = b.hotel_id
             LEFT JOIN users u ON u.user_id = b.user_id
             LEFT JOIN administrator_reservation_details d
               ON d.reservation_id = b.reservation_id AND d.hotel_id = b.hotel_id
             WHERE b.reservation_id = ? AND b.hotel_id = ? FOR UPDATE`,
            [id, hotelId]
        );
        if (!reservation) {
            await connection.rollback();
            return fail(res, 404, 'Reservation not found.');
        }
        const currentStatus = String(reservation.reservation_status).toLowerCase();
        if (!transitions[currentStatus]?.includes(status)) {
            await connection.rollback();
            return fail(res, 409, 'That reservation status transition is not allowed.');
        }
        await connection.query(
            `UPDATE reservations SET reservation_status = ?
             WHERE reservation_id = ? AND hotel_id = ?`,
            [status, id, hotelId]
        );
        const eventTypes = {
            confirmed: ['reservation.confirmed', 'Reservation confirmed'],
            cancelled: ['reservation.cancelled', 'Reservation cancelled'],
            checked_in: ['guest.checked_in', 'Guest checked in'],
            checked_out: ['reservation.checked_out', 'Guest checked out']
        };
        const event = eventTypes[status];
        if (event) {
            await notifyHotelRoles(connection, {
                hotelId,
                roles: ['manager', 'admin', 'hotel_admin', 'receptionist'],
                actorUserId: userId,
                eventType: event[0],
                title: event[1],
                message: `${reservation.guest_name} ${status.replaceAll('_', ' ')} for room ${reservation.room_number} (reservation #${id}).`,
                targetUrls: {
                    manager: '/manager/reservations.html',
                    admin: '/administrator/reservations.html',
                    hotel_admin: '/administrator/reservations.html',
                    receptionist: '/receptionist/dashboard.html'
                }
            });
            if (reservation.guest_user_id) {
                await notifyUser(connection, {
                    hotelId,
                    userId: reservation.guest_user_id,
                    actorUserId: userId,
                    eventType: event[0],
                    title: event[1],
                    message: `Your reservation #${id} for room ${reservation.room_number} is now ${status.replaceAll('_', ' ')}.`,
                    targetUrl: '/guests/reservations.html'
                });
            }
        }
        await connection.commit();
        return res.json({ message: 'Reservation status updated.' });
    } catch (error) {
        await connection.rollback();
        throw error;
    } finally {
        connection.release();
    }
});

exports.listTasks = async (req, res) => run(res, 'load operations tasks', async () => {
    return res.json({ tasks: await loadTasks(context(req).hotelId) });
});

exports.createTask = async (req, res) => run(res, 'create operations task', async () => {
    const { userId, hotelId } = context(req);
    const body = req.body || {};
    const taskType = text(body.task_type, 80);
    const area = text(body.task_area, 120);
    const staffId = text(body.staff_id, 64).toUpperCase();
    const priority = text(body.priority, 16);
    const dueDate = text(body.due_date, 10);
    const dueTime = text(body.due_time, 5);
    const instructions = text(body.instructions, 2000);
    if (!taskTypes.has(taskType) || !area || !staffId || !taskPriorities.has(priority) ||
        !validDate(dueDate) || !validTime(dueTime)) {
        return fail(res, 422, 'Complete the task, staff assignment, priority, and due date and time.');
    }
    let assignedUserId = null;
    let staffUser = null;
    const userMatch = /^USER-(\d+)$/i.exec(staffId);
    if (userMatch) {
        assignedUserId = positiveId(userMatch[1]);
        [[staffUser]] = await db.query(
            `SELECT u.user_id, u.name, COALESCE(p.department, 'Hotel Operations') AS department
             FROM users u
             LEFT JOIN staff_profiles p ON p.user_id = u.user_id AND p.hotel_id = u.hotel_id
             WHERE u.user_id = ? AND u.hotel_id = ? AND u.role = 'staff'`,
            [assignedUserId, hotelId]
        );
        if (!staffUser) return fail(res, 422, 'Choose a staff member from this hotel.');
    } else {
        const [[staff]] = await db.query(
            `SELECT s.staff_id,
                    (SELECT MIN(u.user_id) FROM users u
                     WHERE u.hotel_id = s.hotel_id AND u.role = 'staff'
                       AND TRIM(u.phone) <> ''
                       AND CONVERT(u.phone USING utf8mb4) COLLATE utf8mb4_unicode_ci =
                           CONVERT(s.phone USING utf8mb4) COLLATE utf8mb4_unicode_ci) AS account_user_id
             FROM administrator_staff s
             WHERE s.hotel_id = ? AND s.staff_id = ?
               AND LOWER(TRIM(s.status)) IN ('active', 'present', 'available', 'on duty', 'on_duty')`,
            [hotelId, staffId]
        );
        if (!staff) return fail(res, 422, 'Choose a present staff member from this hotel.');
        assignedUserId = positiveId(staff.account_user_id);
        if (assignedUserId) {
            [[staffUser]] = await db.query(
                `SELECT u.user_id, u.name, COALESCE(p.department, 'Hotel Operations') AS department
                 FROM users u
                 LEFT JOIN staff_profiles p ON p.user_id = u.user_id AND p.hotel_id = u.hotel_id
                 WHERE u.user_id = ? AND u.hotel_id = ? AND u.role = 'staff'`,
                [assignedUserId, hotelId]
            );
        }
    }
    if (!assignedUserId || !staffUser) {
        return fail(res, 422, 'Choose a present staff member with a staff account.');
    }
    const connection = await db.getConnection();
    let result;
    try {
        await connection.beginTransaction();
        [result] = await connection.query(
            `INSERT INTO manager_tasks
                (hotel_id, assigned_by, staff_id, assigned_user_id, task_type, task_area, priority, due_date, due_time, instructions)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [hotelId, userId, staffId, assignedUserId, taskType, area, priority, dueDate, dueTime, instructions]
        );
        await connection.query(
            `INSERT INTO staff_tasks
                (hotel_id, assigned_user_id, assigned_by, manager_task_id, task_title, task_category,
                 department, task_area, priority, due_date, due_time, task_status, task_notes)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', ?)`,
            [hotelId, assignedUserId, userId, result.insertId, taskType, taskType,
                staffUser.department, area, priority, dueDate, dueTime, instructions]
        );
        await notifyHotelRoles(connection, {
            hotelId,
            roles: ['manager', 'admin', 'hotel_admin'],
            userIds: [assignedUserId],
            actorUserId: userId,
            eventType: 'task.assigned',
            title: 'New work assigned',
            message: `${taskType} task assigned to ${staffUser.name} for ${area} is due ${dueDate} at ${dueTime}.`,
            targetUrls: {
                manager: '/manager/operations.html',
                admin: '/administrator/staff.html',
                hotel_admin: '/administrator/staff.html',
                staff: '/staff/tasks.html'
            }
        });
        await connection.commit();
    } catch (error) {
        await connection.rollback();
        throw error;
    } finally {
        connection.release();
    }
    return res.status(201).json({ id: result.insertId, message: 'Operations task assigned.' });
});

exports.updateTaskStatus = async (req, res) => run(res, 'update task status', async () => {
    const { hotelId, userId } = context(req);
    const id = positiveId(req.params.id);
    const status = text(req.body?.status, 24);
    if (!id) return fail(res, 400, 'A valid task ID is required.');
    if (!taskStatuses.has(status)) return fail(res, 422, 'Choose a valid task status.');
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();
        const [[task]] = await connection.query(
            `SELECT task_type, task_area, status FROM manager_tasks
             WHERE id = ? AND hotel_id = ? FOR UPDATE`,
            [id, hotelId]
        );
        if (!task) {
            await connection.rollback();
            return fail(res, 404, 'Operations task not found.');
        }
        await connection.query(
            'UPDATE manager_tasks SET status = ? WHERE id = ? AND hotel_id = ?',
            [status, id, hotelId]
        );
        const staffTaskStatus = status === 'Done'
            ? 'done'
            : status === 'In progress' ? 'in_progress' : 'pending';
        const staffProgressUpdate = status === 'Done'
            ? ', progress = 100'
            : status === 'Pending' ? ', progress = 0' : '';
        await connection.query(
            `UPDATE staff_tasks SET task_status = ?${staffProgressUpdate}
             WHERE hotel_id = ? AND manager_task_id = ?`,
            [staffTaskStatus, hotelId, id]
        );
        if (status === 'Done' && String(task.status).toLowerCase() !== 'done') {
            await notifyHotelRoles(connection, {
                hotelId,
                roles: ['manager', 'admin', 'hotel_admin'],
                actorUserId: userId,
                eventType: 'task.completed',
                title: 'Operations task completed',
                message: `${task.task_type} for ${task.task_area} was marked done.`,
                targetUrls: {
                    manager: '/manager/operations.html',
                    admin: '/administrator/staff.html',
                    hotel_admin: '/administrator/staff.html'
                }
            });
        }
        await connection.commit();
        return res.json({ message: 'Task status updated.' });
    } catch (error) {
        await connection.rollback();
        throw error;
    } finally {
        connection.release();
    }
});

exports.listStaff = async (req, res) => run(res, 'load staff roster', async () => {
    return res.json({ staff: await loadStaff(context(req).hotelId) });
});

exports.listScheduleRequests = async (req, res) => run(res, 'load staff schedule requests', async () => {
    const { hotelId } = context(req);
    return res.json({ requests: await listStaffScheduleRequests(hotelId) });
});

exports.reviewScheduleRequest = async (req, res) => run(res, 'review staff schedule request', async () => {
    const { hotelId, userId } = context(req);
    const requestId = positiveId(req.params.id);
    const status = text(req.body?.status, 24).toLowerCase();
    if (!requestId) return fail(res, 400, 'A valid schedule request ID is required.');
    if (!['approved', 'rejected'].includes(status)) {
        return fail(res, 422, 'Choose Approved or Rejected for the schedule request.');
    }
    const result = await reviewStaffScheduleRequest({
        hotelId,
        reviewerUserId: userId,
        requestId,
        status: status === 'approved' ? 'Approved' : 'Rejected'
    });
    if (result.error === 'not_found') return fail(res, 404, 'Schedule request not found.');
    if (result.error === 'already_reviewed') {
        return fail(res, 409, 'This schedule request has already been reviewed.');
    }
    return res.json({ message: `Schedule request ${status}.` });
});

exports.createStaff = async (req, res) => run(res, 'add staff member', async () => {
    const { hotelId } = context(req);
    const body = req.body || {};
    const id = text(body.employee_id, 64).toUpperCase();
    const name = text(body.full_name, 150);
    const role = text(body.role, 100);
    const department = text(body.department, 100);
    const shift = text(body.shift, 24);
    const phone = text(body.phone, 40);
    const status = text(body.status, 24);
    const assignedArea = text(body.assigned_area, 150);
    const reportingLine = text(body.reporting_line, 150);
    const skills = text(body.skills, 2000);
    if (!id || !name || !role || !department || !phone || !assignedArea ||
        !staffShifts.has(shift) || !staffStatuses.has(status)) {
        return fail(res, 422, 'Complete all required staff fields with valid values.');
    }
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();
        await connection.query(
            `INSERT INTO administrator_staff
                (hotel_id, staff_id, name, role, department, phone, shift, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [hotelId, id, name, role, department, phone, shift, status]
        );
        await connection.query(
            `INSERT INTO manager_staff_details
                (hotel_id, staff_id, assigned_area, reporting_line, skills)
             VALUES (?, ?, ?, ?, ?)`,
            [hotelId, id, assignedArea, reportingLine, skills]
        );
        await connection.commit();
        return res.status(201).json({ message: 'Staff member added to the hotel roster.' });
    } catch (error) {
        await connection.rollback();
        return reportError(res, error, 'add staff member');
    } finally {
        connection.release();
    }
});

exports.createAnnouncement = async (req, res) => run(res, 'post announcement', async () => {
    const { userId, hotelId } = context(req);
    const message = text(req.body?.message, 1000);
    const audience = text(req.body?.audience, 80);
    if (!message || !audiences.has(audience)) {
        return fail(res, 422, 'Enter an announcement and choose a valid audience.');
    }
    const [result] = await db.query(
        `INSERT INTO manager_announcements (hotel_id, manager_user_id, message, audience)
         VALUES (?, ?, ?, ?)`,
        [hotelId, userId, message, audience]
    );
    return res.status(201).json({ id: result.insertId, message: 'Announcement posted.' });
});

exports.getReport = async (req, res) => run(res, 'generate report', async () => {
    const { hotelId } = context(req);
    const startDate = text(req.query.start_date, 10);
    const endDate = text(req.query.end_date, 10);
    const reportType = text(req.query.report_type, 80);
    if (!validDate(startDate) || !validDate(endDate) || endDate < startDate ||
        !['Occupancy summary', 'Revenue analysis', 'Staff attendance', 'Operations overview'].includes(reportType)) {
        return fail(res, 422, 'Choose a report type and valid report date range.');
    }
    const [
        [roomRows],
        [reservationRows],
        [revenueRows],
        [staffRows],
        [attendanceRows],
        [taskRows]
    ] = await Promise.all([
        db.query(
            `SELECT COUNT(*) AS total,
                    SUM(LOWER(status) = 'occupied') AS occupied,
                    SUM(LOWER(status) = 'available') AS ready,
                    SUM(LOWER(status) IN ('maintenance', 'maintainance')) AS maintenance
             FROM rooms WHERE hotel_id = ?`,
            [hotelId]
        ),
        db.query(
            `SELECT COUNT(*) AS arrivals,
                    SUM(reservation_status = 'checked_in') AS checked_in,
                    SUM(reservation_status = 'pending') AS pending
             FROM reservations
             WHERE hotel_id = ? AND check_in_date BETWEEN ? AND ?
               AND reservation_status <> 'cancelled'`,
            [hotelId, startDate, endDate]
        ),
        db.query(
            `SELECT COALESCE(SUM(amount_paid), 0) AS revenue, COUNT(*) AS payment_count
             FROM administrator_payments
             WHERE hotel_id = ? AND payment_date BETWEEN ? AND ?`,
            [hotelId, startDate, endDate]
        ),
        db.query(
            `SELECT COUNT(*) AS total,
                    SUM(status = 'Active') AS active,
                    SUM(status = 'On Leave') AS on_leave
             FROM administrator_staff WHERE hotel_id = ?`,
            [hotelId]
        ),
        db.query(
            `SELECT COUNT(*) AS records,
                    SUM(attendance_status IN ('Present', 'Late')) AS attended
             FROM staff_attendance
             WHERE hotel_id = ? AND work_date BETWEEN ? AND ?`,
            [hotelId, startDate, endDate]
        ),
        db.query(
            `SELECT COUNT(*) AS total,
                    SUM(status = 'Done') AS completed,
                    SUM(status <> 'Done') AS open
             FROM manager_tasks
             WHERE hotel_id = ? AND due_date BETWEEN ? AND ?`,
            [hotelId, startDate, endDate]
        )
    ]);
    const roomCount = Number(roomRows[0].total) || 0;
    const occupancyRate = roomCount ? Math.round((Number(roomRows[0].occupied || 0) / roomCount) * 100) : 0;
    const metrics = {
        occupancyRate,
        totalRooms: roomCount,
        occupiedRooms: Number(roomRows[0].occupied) || 0,
        roomsReady: Number(roomRows[0].ready) || 0,
        maintenanceRooms: Number(roomRows[0].maintenance) || 0,
        revenue: Number(revenueRows[0].revenue) || 0,
        paymentCount: Number(revenueRows[0].payment_count) || 0,
        arrivals: Number(reservationRows[0].arrivals) || 0,
        checkedIn: Number(reservationRows[0].checked_in) || 0,
        pendingArrivals: Number(reservationRows[0].pending) || 0,
        totalStaff: Number(staffRows[0].total) || 0,
        activeStaff: Number(staffRows[0].active) || 0,
        staffOnLeave: Number(staffRows[0].on_leave) || 0,
        attendanceRecords: Number(attendanceRows[0].records) || 0,
        attendanceRate: Number(attendanceRows[0].records)
            ? Math.round((Number(attendanceRows[0].attended || 0) / Number(attendanceRows[0].records)) * 100)
            : 0,
        tasks: Number(taskRows[0].total) || 0,
        completedTasks: Number(taskRows[0].completed) || 0,
        openTasks: Number(taskRows[0].open) || 0
    };
    return res.json({
        report: {
            reportType,
            startDate,
            endDate,
            generatedAt: new Date().toISOString(),
            metrics
        }
    });
});

async function readSettings(userId, hotelId) {
    const [[record]] = await db.query(
        `SELECT ms.settings, h.location
         FROM hotels h
         LEFT JOIN manager_settings ms ON ms.hotel_id = h.hotel_id AND ms.user_id = ?
         WHERE h.hotel_id = ?`,
        [userId, hotelId]
    );
    return {
        ...defaultSettings,
        ...parseJson(record?.settings),
        currency: HOTEL_CURRENCY
    };
}

exports.getSettings = async (req, res) => run(res, 'load settings', async () => {
    const { user, userId, hotelId } = context(req);
    return res.json({ user, settings: await readSettings(userId, hotelId) });
});

exports.saveSettings = async (req, res) => run(res, 'save settings', async () => {
    const { userId, hotelId } = context(req);
    const body = req.body || {};
    const name = text(body.manager_name, 150);
    const email = text(body.email, 255).toLowerCase();
    const phone = text(body.phone, 40);
    const [[hotel]] = await db.query('SELECT location FROM hotels WHERE hotel_id = ?', [hotelId]);
    if (!hotel) return fail(res, 404, 'The hotel assigned to your account was not found.');
    const settings = {
        ...defaultSettings,
        job_title: text(body.job_title, 100),
        timezone: text(body.timezone, 50),
        currency: HOTEL_CURRENCY,
        checkin_time: text(body.checkin_time, 5),
        checkout_time: text(body.checkout_time, 5),
        reservation_alerts: body.reservation_alerts === true,
        maintenance_alerts: body.maintenance_alerts === true,
        attendance_alerts: body.attendance_alerts === true,
        daily_summary: body.daily_summary === true,
        auto_approve_room_status: text(body.auto_approve_room_status, 32),
        maintenance_escalation_threshold: text(body.maintenance_escalation_threshold, 32),
        daily_report_schedule: text(body.daily_report_schedule, 32),
        two_factor_authentication: text(body.two_factor_authentication, 32),
        data_retention_period: text(body.data_retention_period, 32),
        backup_frequency: text(body.backup_frequency, 32)
    };
    if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !phone ||
        !settings.job_title ||
        !['Africa/Nairobi', 'Africa/Kampala', 'UTC'].includes(settings.timezone) ||
        !validTime(settings.checkin_time) || !validTime(settings.checkout_time) ||
        !['Enabled', 'Manual review'].includes(settings.auto_approve_room_status) ||
        !['2 hours', '4 hours', '8 hours'].includes(settings.maintenance_escalation_threshold) ||
        !['7:00 AM', '9:00 AM', '12:00 PM'].includes(settings.daily_report_schedule) ||
        !['Required', 'Optional'].includes(settings.two_factor_authentication) ||
        !['12 months', '24 months', '36 months'].includes(settings.data_retention_period) ||
        !['Daily', 'Weekly', 'Monthly'].includes(settings.backup_frequency)) {
        return fail(res, 422, 'Enter valid profile and operational preference values.');
    }
    await db.query(
        'UPDATE users SET name = ?, email = ?, phone = ? WHERE user_id = ? AND hotel_id = ? AND role = ?',
        [name, email, phone, userId, hotelId, 'manager']
    );
    await db.query(
        `INSERT INTO manager_settings (user_id, hotel_id, settings)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE hotel_id = VALUES(hotel_id), settings = VALUES(settings)`,
        [userId, hotelId, JSON.stringify(settings)]
    );
    const [[user]] = await db.query(
        'SELECT user_id, name, email, phone, role, hotel_id FROM users WHERE user_id = ?',
        [userId]
    );
    return res.json({ user, settings, message: 'Manager settings saved.' });
});

exports.updatePassword = async (req, res) => run(res, 'update password', async () => {
    const { userId, hotelId } = context(req);
    const currentPassword = typeof req.body?.current_password === 'string' ? req.body.current_password : '';
    const newPassword = typeof req.body?.new_password === 'string' ? req.body.new_password : '';
    if (newPassword.length < 8 || newPassword.length > 128) {
        return fail(res, 422, 'The new password must be between 8 and 128 characters.');
    }
    const [[user]] = await db.query(
        'SELECT password FROM users WHERE user_id = ? AND hotel_id = ? AND role = ?',
        [userId, hotelId, 'manager']
    );
    if (!user || !await bcrypt.compare(currentPassword, user.password)) {
        return fail(res, 400, 'The current password is incorrect.');
    }
    const password = await bcrypt.hash(newPassword, 12);
    await db.query(
        'UPDATE users SET password = ? WHERE user_id = ? AND hotel_id = ? AND role = ?',
        [password, userId, hotelId, 'manager']
    );
    return res.json({ message: 'Password updated successfully.' });
});