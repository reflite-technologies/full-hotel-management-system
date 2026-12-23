const bcrypt = require('bcrypt');
const db = require('../config/db');
const { notifyHotelRoles } = require('../services/notifications');
const { HOTEL_CURRENCY } = require('../services/hotelCurrency');

const isGuest = (req, res) => {
    if (req.user.role === 'guest') return true;
    res.status(403).json({ message: 'Guest access required.' });
    return false;
};

const validId = (value) => Number.isSafeInteger(Number(value)) && Number(value) > 0;
const validDate = (value) => {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

exports.getDashboard = async (req, res) => {
    if (!isGuest(req, res)) return;
    try {
        const [[user]] = await db.query(
            'SELECT user_id, name, email, phone FROM users WHERE user_id = ? AND role = ?',
            [req.user.userId, 'guest']
        );
        if (!user) return res.status(404).json({ message: 'Guest account not found.' });

        const [reservations] = await db.query(
            `SELECT b.reservation_id, b.check_in_date, b.check_out_date, b.total_price,
                    b.reservation_status, b.created_at, COALESCE(d.amount_paid, 0) AS amount_paid,
                    r.room_id, r.room_number, r.room_type, r.price_per_night, h.hotel_name
             FROM reservations b
             JOIN rooms r ON r.room_id = b.room_id
             JOIN hotels h ON h.hotel_id = b.hotel_id
             LEFT JOIN administrator_reservation_details d
                ON d.reservation_id = b.reservation_id AND d.hotel_id = b.hotel_id
             WHERE b.user_id = ?
             ORDER BY b.check_in_date DESC, b.reservation_id DESC`,
            [req.user.userId]
        );

        const [rooms] = await db.query(
            `SELECT r.room_id, r.room_number, r.room_type, r.price_per_night,
                    r.description, r.hotel_id, h.hotel_name
             FROM rooms r
             JOIN hotels h ON h.hotel_id = r.hotel_id
             WHERE r.status = 'available'
               AND r.hotel_id = ?
             ORDER BY h.hotel_name, r.room_number`,
            [req.user.hotel_id]
        );
        const [[hotel]] = await db.query(
            'SELECT hotel_name, logo, location FROM hotels WHERE hotel_id = ?',
            [req.user.hotel_id]
        );

        return res.json({
            user,
            hotel: hotel ? { ...hotel, currency: HOTEL_CURRENCY } : null,
            reservations,
            rooms: rooms.map((room) => ({ ...room, currency: HOTEL_CURRENCY }))
        });
    } catch (error) {
        console.error('Guest dashboard error:', error.message);
        return res.status(500).json({ message: 'Unable to load guest dashboard data.' });
    }
};

exports.getBranding = async (req, res) => {
    if (!isGuest(req, res)) return;
    try {
        const [[hotel]] = await db.query(
            'SELECT hotel_name, logo, location FROM hotels WHERE hotel_id = ?',
            [req.user.hotel_id]
        );
        return res.json({
            hotel: hotel ? { ...hotel, currency: HOTEL_CURRENCY } : null
        });
    } catch (error) {
        console.error('Guest branding error:', error.message);
        return res.status(500).json({ message: 'Unable to load hotel branding.' });
    }
};

exports.getInvoice = async (req, res) => {
    if (!isGuest(req, res)) return;
    const reservationId = req.query.reservation_id === undefined
        ? null
        : Number(req.query.reservation_id);
    if (reservationId !== null && (!Number.isSafeInteger(reservationId) || reservationId < 1)) {
        return res.status(400).json({ message: 'A valid reservation ID is required.' });
    }

    try {
        const reservationFilter = reservationId === null ? '' : ' AND b.reservation_id = ?';
        const reservationParams = reservationId === null
            ? [req.user.userId]
            : [req.user.userId, reservationId];
        const [reservations] = await db.query(
            `SELECT b.reservation_id, b.hotel_id, b.check_in_date, b.check_out_date,
                    b.total_price, b.reservation_status,
                    COALESCE(d.amount_paid, 0) AS amount_paid,
                    r.room_number, r.room_type, h.hotel_name
             FROM reservations b
             JOIN rooms r ON r.room_id = b.room_id
             JOIN hotels h ON h.hotel_id = b.hotel_id
             LEFT JOIN administrator_reservation_details d
                ON d.reservation_id = b.reservation_id AND d.hotel_id = b.hotel_id
             WHERE b.user_id = ?
               AND LOWER(COALESCE(b.reservation_status, '')) NOT IN ('cancelled', 'canceled', 'rejected')
               ${reservationFilter}
             ORDER BY h.hotel_name, b.check_in_date DESC, b.reservation_id DESC`,
            reservationParams
        );

        if (!reservations.length) return res.json({ reservations, hotels: [] });

        const hotelIds = [...new Set(reservations.map((reservation) => reservation.hotel_id))];
        const [hotels] = await db.query(
            `SELECT hotel_id, hotel_name, logo, website, business_email, hotel_phone_number
             FROM hotels
             WHERE hotel_id IN (?)`,
            [hotelIds]
        );
        return res.json({ reservations, hotels });
    } catch (error) {
        console.error('Guest invoice error:', error.message);
        return res.status(500).json({ message: 'Unable to load invoice details.' });
    }
};

exports.getRooms = async (req, res) => {
    if (!isGuest(req, res)) return;
    const { check_in_date: checkIn, check_out_date: checkOut } = req.query;
    if ((checkIn || checkOut) &&
        (!validDate(checkIn) || !validDate(checkOut) || checkOut <= checkIn)) {
        return res.status(400).json({ message: 'Provide valid check-in and check-out dates.' });
    }

    try {
        const params = [req.user.hotel_id];
        let availability = '';
        if (checkIn && checkOut) {
            availability = `AND NOT EXISTS (
                SELECT 1 FROM reservations b
                WHERE b.room_id = r.room_id
                  AND COALESCE(b.reservation_status, 'pending')
                      NOT IN ('cancelled', 'checked_out', 'rejected')
                  AND b.check_in_date < ? AND b.check_out_date > ?
            )`;
            params.push(checkOut, checkIn);
        }
        const [rooms] = await db.query(
            `SELECT r.room_id, r.room_number, r.room_type, r.price_per_night,
                    r.description, r.hotel_id, h.hotel_name,
                    COALESCE(d.capacity, 1) AS capacity, d.features
             FROM rooms r
             JOIN hotels h ON h.hotel_id = r.hotel_id
             LEFT JOIN administrator_room_details d
                ON d.room_id = r.room_id AND d.hotel_id = r.hotel_id
             WHERE r.status = 'available'
               AND r.hotel_id = ? ${availability}
             ORDER BY h.hotel_name, r.price_per_night, r.room_number`,
            params
        );
        const [reservations] = await db.query(
            `SELECT room_id, check_in_date, check_out_date, reservation_status
             FROM reservations
             WHERE hotel_id = ?
               AND COALESCE(reservation_status, 'pending') NOT IN ('cancelled', 'checked_out', 'rejected')
               AND check_out_date >= CURDATE()
             ORDER BY check_in_date, reservation_id`,
            [req.user.hotel_id]
        );
        const roomsWithPeriods = rooms.map((room) => ({
            ...room,
            reserved_periods: reservations
                .filter((reservation) => Number(reservation.room_id) === Number(room.room_id))
                .map((reservation) => ({
                    check_in: reservation.check_in_date,
                    check_out: reservation.check_out_date,
                    status: reservation.reservation_status || 'pending'
                }))
        }));
        return res.json({ count: roomsWithPeriods.length, rooms: roomsWithPeriods });
    } catch (error) {
        console.error('Guest rooms error:', error.message);
        return res.status(500).json({ message: 'Unable to load available rooms.' });
    }
};

exports.getProfile = async (req, res) => {
    if (!isGuest(req, res)) return;
    try {
        const [[profile]] = await db.query(
            `SELECT u.user_id, u.name, u.email, u.phone, p.date_of_birth, p.address,
                    p.language, p.room_preference, p.emergency_contact, p.profile_photo,
                    u.created_at
             FROM users u
             LEFT JOIN guest_profiles p ON p.user_id = u.user_id
             WHERE u.user_id = ? AND u.role = 'guest'`,
            [req.user.userId]
        );
        if (!profile) return res.status(404).json({ message: 'Guest account not found.' });
        return res.json({ profile });
    } catch (error) {
        console.error('Guest profile error:', error.message);
        return res.status(500).json({ message: 'Unable to load your profile.' });
    }
};

exports.updateProfile = async (req, res) => {
    if (!isGuest(req, res)) return;
    const body = req.body || {};
    const {
        name, email, phone, date_of_birth: dateOfBirth, address, language,
        room_preference: roomPreference, emergency_contact: emergencyContact,
        profile_photo: profilePhoto, current_password: currentPassword,
        new_password: newPassword
    } = body;

    if (typeof name !== 'string' || !name.trim() || name.trim().length > 150 ||
        typeof email !== 'string' || email.trim().length > 255 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ||
        typeof phone !== 'string' || !phone.trim() || phone.trim().length > 40) {
        return res.status(400).json({ message: 'Name, valid email, and phone number are required.' });
    }
    if (dateOfBirth && !validDate(dateOfBirth)) {
        return res.status(400).json({ message: 'Enter a valid date of birth.' });
    }
    if (profilePhoto && (typeof profilePhoto !== 'string' ||
        !/^data:image\/(?:png|jpeg|webp);base64,/.test(profilePhoto) ||
        profilePhoto.length > 2_800_000)) {
        return res.status(400).json({ message: 'Profile photo must be a PNG, JPEG, or WebP under 2 MB.' });
    }
    if (newPassword && (typeof newPassword !== 'string' || typeof currentPassword !== 'string' ||
        !currentPassword || newPassword.length < 8)) {
        return res.status(400).json({ message: 'Enter your current password and a new password of at least 8 characters.' });
    }
    const optionalProfileFields = [
        [address, 255], [language, 40], [roomPreference, 80], [emergencyContact, 150]
    ];
    if (optionalProfileFields.some(([value, maxLength]) => value !== undefined &&
        (typeof value !== 'string' || value.length > maxLength))) {
        return res.status(400).json({ message: 'Profile preference fields must be valid text under 255 characters.' });
    }

    let connection;
    try {
        connection = await db.getConnection();
        await connection.beginTransaction();
        const [[user]] = await connection.query(
            'SELECT password FROM users WHERE user_id = ? AND role = ? FOR UPDATE',
            [req.user.userId, 'guest']
        );
        if (!user) {
            await connection.rollback();
            return res.status(404).json({ message: 'Guest account not found.' });
        }
        if (newPassword && !await bcrypt.compare(currentPassword, user.password)) {
            await connection.rollback();
            return res.status(400).json({ message: 'Current password is incorrect.' });
        }

        const [duplicateEmail] = await connection.query(
            'SELECT user_id FROM users WHERE email = ? AND user_id <> ? LIMIT 1',
            [email.trim(), req.user.userId]
        );
        if (duplicateEmail.length) {
            await connection.rollback();
            return res.status(409).json({ message: 'That email address is already in use.' });
        }

        const passwordHash = newPassword ? await bcrypt.hash(newPassword, 10) : user.password;
        await connection.query(
            'UPDATE users SET name = ?, email = ?, phone = ?, password = ? WHERE user_id = ?',
            [name.trim(), email.trim(), phone.trim(), passwordHash, req.user.userId]
        );
        await connection.query(
            `INSERT INTO guest_profiles
                (user_id, date_of_birth, address, language, room_preference, emergency_contact, profile_photo)
             VALUES (?, ?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE date_of_birth = VALUES(date_of_birth),
                address = VALUES(address), language = VALUES(language),
                room_preference = VALUES(room_preference),
                emergency_contact = VALUES(emergency_contact), profile_photo = VALUES(profile_photo)`,
            [req.user.userId, dateOfBirth || null, address || '', language || 'English',
                roomPreference || 'No preference', emergencyContact || '', profilePhoto || null]
        );
        await connection.commit();
        return res.json({ message: 'Profile updated successfully.' });
    } catch (error) {
        if (connection) await connection.rollback();
        if (error.code === 'ER_DUP_ENTRY') {
            return res.status(409).json({ message: 'That email address is already in use.' });
        }
        console.error('Guest profile update error:', error.message);
        return res.status(500).json({ message: 'Unable to update your profile.' });
    } finally {
        connection?.release();
    }
};

exports.getSettings = async (req, res) => {
    if (!isGuest(req, res)) return;
    try {
        const [[row]] = await db.query(
            'SELECT preferences FROM guest_preferences WHERE user_id = ?',
            [req.user.userId]
        );
        const preferences = typeof row?.preferences === 'string'
            ? JSON.parse(row.preferences)
            : row?.preferences || {};
        return res.json({ preferences });
    } catch (error) {
        console.error('Guest settings error:', error.message);
        return res.status(500).json({ message: 'Unable to load your settings.' });
    }
};

exports.updateSettings = async (req, res) => {
    if (!isGuest(req, res)) return;
    const preferences = req.body?.preferences;
    if (!preferences || typeof preferences !== 'object' || Array.isArray(preferences)) {
        return res.status(400).json({ message: 'Valid settings are required.' });
    }
    try {
        await db.query(
            `INSERT INTO guest_preferences (user_id, preferences) VALUES (?, ?)
             ON DUPLICATE KEY UPDATE preferences = VALUES(preferences)`,
            [req.user.userId, JSON.stringify(preferences)]
        );
        return res.json({ message: 'Settings saved successfully.' });
    } catch (error) {
        console.error('Guest settings update error:', error.message);
        return res.status(500).json({ message: 'Unable to save your settings.' });
    }
};

exports.getServices = async (req, res) => {
    if (!isGuest(req, res)) return;
    try {
        const [requests] = await db.query(
            `SELECT id, service_type, room_number, preferred_time, priority, details, status, created_at
             FROM guest_service_requests WHERE user_id = ? ORDER BY created_at DESC, id DESC`,
            [req.user.userId]
        );
        return res.json({ requests });
    } catch (error) {
        console.error('Guest service history error:', error.message);
        return res.status(500).json({ message: 'Unable to load service requests.' });
    }
};

exports.createService = async (req, res) => {
    if (!isGuest(req, res)) return;
    const body = req.body || {};
    const { service_type: serviceType, room_number: roomNumber, preferred_time: preferredTime,
        priority, details } = body;
    const serviceTypes = new Set([
        'Housekeeping', 'Room Service', 'Extra Towels', 'Laundry Service',
        'Airport Transfer', 'Wake-up Call'
    ]);
    if (!serviceTypes.has(serviceType) || typeof roomNumber !== 'string' ||
        !roomNumber.trim() || roomNumber.trim().length > 40 ||
        (preferredTime !== undefined && preferredTime !== '' &&
            (typeof preferredTime !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(preferredTime))) ||
        !['Normal', 'Urgent'].includes(priority || 'Normal') ||
        (details !== undefined && (typeof details !== 'string' || details.length > 2000))) {
        return res.status(400).json({ message: 'Provide valid service request details.' });
    }
    try {
        const [activeStays] = await db.query(
            `SELECT b.reservation_id, b.hotel_id, r.room_number
             FROM reservations b JOIN rooms r ON r.room_id = b.room_id
             WHERE b.user_id = ? AND r.room_number = ?
               AND b.hotel_id = ?
               AND LOWER(b.reservation_status) IN ('confirmed', 'checked_in')
               AND b.check_in_date <= CURRENT_DATE() AND b.check_out_date > CURRENT_DATE()
             LIMIT 1`,
            [req.user.userId, roomNumber.trim(), req.user.hotel_id]
        );
        if (!activeStays.length) {
            return res.status(403).json({ message: 'Service requests are available only for your current stay.' });
        }
        const [result] = await db.query(
            `INSERT INTO guest_service_requests
                (user_id, reservation_id, service_type, room_number, preferred_time, priority, details)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [req.user.userId, activeStays[0].reservation_id, serviceType, roomNumber.trim(),
                preferredTime || null, priority || 'Normal', details || '']
        );
        await notifyHotelRoles(db, {
            hotelId: activeStays[0].hotel_id,
            roles: ['manager'],
            actorUserId: req.user.userId,
            eventType: 'room_service_request',
            title: serviceType === 'Room Service' ? 'New room service request' : 'New guest service request',
            message: `${serviceType} requested for Room ${roomNumber.trim()}${priority === 'Urgent' ? ' (Urgent)' : ''}.`,
            targetUrls: { manager: '/manager/dashboard.html' }
        });
        return res.status(201).json({ message: 'Service request submitted.', id: result.insertId });
    } catch (error) {
        console.error('Guest service request error:', error.message);
        return res.status(500).json({ message: 'Unable to submit your service request.' });
    }
};

exports.checkInReservation = async (req, res) => {
    if (!isGuest(req, res)) return;
    const reservationId = Number(req.params.id);
    if (!validId(reservationId)) {
        return res.status(400).json({ message: 'A valid reservation ID is required.' });
    }

    let connection;
    try {
        connection = await db.getConnection();
        await connection.beginTransaction();
        const [[reservation]] = await connection.query(
            `SELECT b.reservation_id, b.hotel_id, b.room_id, b.check_in_date, b.check_out_date,
                    b.reservation_status
             FROM reservations b
             WHERE b.reservation_id = ? AND b.user_id = ? AND b.hotel_id = ?
             FOR UPDATE`,
            [reservationId, req.user.userId, req.user.hotel_id]
        );
        if (!reservation) {
            await connection.rollback();
            return res.status(404).json({ message: 'Reservation not found.' });
        }
        if (!['pending', 'confirmed'].includes(String(reservation.reservation_status).toLowerCase())) {
            await connection.rollback();
            return res.status(409).json({ message: 'This reservation cannot be checked in.' });
        }
        const today = new Date().toISOString().slice(0, 10);
        const startDate = reservation.check_in_date instanceof Date
            ? reservation.check_in_date.toISOString().slice(0, 10)
            : String(reservation.check_in_date).slice(0, 10);
        const endDate = reservation.check_out_date instanceof Date
            ? reservation.check_out_date.toISOString().slice(0, 10)
            : String(reservation.check_out_date).slice(0, 10);
        if (startDate > today || endDate <= today) {
            await connection.rollback();
            return res.status(409).json({ message: 'Self check-in is available only on or after your check-in date.' });
        }

        await connection.query(
            'UPDATE reservations SET reservation_status = ? WHERE reservation_id = ? AND hotel_id = ?',
            ['checked_in', reservationId, reservation.hotel_id]
        );
        await connection.query(
            'UPDATE rooms SET status = ? WHERE room_id = ? AND hotel_id = ?',
            ['occupied', reservation.room_id, reservation.hotel_id]
        );
        await connection.commit();
        return res.json({ message: 'Check-in complete. Welcome!' });
    } catch (error) {
        if (connection) await connection.rollback();
        console.error('Guest self check-in error:', error.message);
        return res.status(500).json({ message: 'Unable to complete self check-in.' });
    } finally {
        if (connection) connection.release();
    }
};

exports.getPayments = async (req, res) => {
    if (!isGuest(req, res)) return;
    try {
        const [payments] = await db.query(
            `SELECT p.payment_id, p.reservation_id, p.amount, p.currency, p.payment_method,
                    p.payment_status, p.transaction_reference, p.paid_at, p.created_at,
                    r.room_number, b.check_in_date, b.total_price
             FROM payments p
             JOIN reservations b ON b.reservation_id = p.reservation_id AND b.user_id = p.user_id
             JOIN rooms r ON r.room_id = b.room_id
             WHERE p.user_id = ?
             ORDER BY p.created_at DESC, p.payment_id DESC`,
            [req.user.userId]
        );
        const [hotelPayments] = await db.query(
            `            SELECT p.id AS payment_id, p.reservation_id,
                   CASE WHEN p.amount_paid = 0 AND
                       p.payment_details = 'Guest-submitted transaction reference pending verification'
                       THEN p.amount ELSE p.amount_paid END AS amount,
                   p.method AS payment_method,
                   CASE WHEN p.amount_paid = 0 AND
                       p.payment_details = 'Guest-submitted transaction reference pending verification'
                       THEN 'pending' ELSE LOWER(p.status) END AS payment_status,
                   p.payment_ref AS transaction_reference,
                    p.payment_date AS paid_at, p.created_at,
                    p.room_number, b.check_in_date, b.total_price
             FROM administrator_payments p
             JOIN reservations b ON b.reservation_id = p.reservation_id AND b.user_id = ?
            WHERE p.reservation_id IS NOT NULL
              AND (p.amount_paid > 0 OR
                   p.payment_details = 'Guest-submitted transaction reference pending verification')
             ORDER BY p.payment_date DESC, p.id DESC`,
            [req.user.userId]
        );
        const [reservations] = await db.query(
            `SELECT b.reservation_id, b.total_price, COALESCE(d.amount_paid, 0) AS amount_paid,
                    b.reservation_status, r.room_number, r.room_type, b.check_in_date
             FROM reservations b
             JOIN rooms r ON r.room_id = b.room_id
             LEFT JOIN administrator_reservation_details d
                ON d.reservation_id = b.reservation_id AND d.hotel_id = b.hotel_id
             WHERE b.user_id = ? AND COALESCE(b.reservation_status, '') <> 'cancelled'
             ORDER BY b.check_in_date DESC`,
            [req.user.userId]
        );
        return res.json({
            payments: [...payments, ...hotelPayments].map((payment) => ({
                ...payment,
                currency: HOTEL_CURRENCY
            }))
                .sort((a, b) =>
                    new Date(b.created_at || b.paid_at) - new Date(a.created_at || a.paid_at)),
            reservations
        });
    } catch (error) {
        console.error('Guest payments error:', error.message);
        return res.status(500).json({ message: 'Unable to load payment information.' });
    }
};

exports.createPayment = async (req, res) => {
    if (!isGuest(req, res)) return;
    const body = req.body || {};
    const { reservation_id: reservationId, amount, payment_method: paymentMethod,
        transaction_reference: reference } = body;
    const numericAmount = Number(amount);
    const methods = new Set(['Mpesa', 'Card', 'Bank Transfer']);
    if (!validId(reservationId) || !Number.isFinite(numericAmount) || numericAmount <= 0 ||
        numericAmount > 10000000 || !methods.has(paymentMethod) ||
        Number(numericAmount.toFixed(2)) !== numericAmount ||
        typeof reference !== 'string' || !/^[A-Za-z0-9-]{4,100}$/.test(reference.trim())) {
        return res.status(400).json({ message: 'Provide a valid reservation, amount, payment method, and transaction reference.' });
    }
    let connection;
    try {
        connection = await db.getConnection();
        await connection.beginTransaction();
        const [[reservation]] = await connection.query(
            `SELECT b.reservation_id, b.hotel_id, b.total_price,
                    COALESCE(d.amount_paid, 0) AS amount_paid,
                    r.room_number, u.name AS guest_name
             FROM reservations b
             JOIN rooms r ON r.room_id = b.room_id
             JOIN users u ON u.user_id = b.user_id
             LEFT JOIN administrator_reservation_details d
                ON d.reservation_id = b.reservation_id AND d.hotel_id = b.hotel_id
             WHERE b.reservation_id = ? AND b.user_id = ? AND b.reservation_status <> 'cancelled'`,
            [reservationId, req.user.userId]
        );
        if (!reservation) {
            await connection.rollback();
            return res.status(404).json({ message: 'Reservation not found.' });
        }
        const balance = Math.max(0, Number(reservation.total_price) - Number(reservation.amount_paid));
        if (numericAmount > balance) {
            await connection.rollback();
            return res.status(400).json({ message: 'Payment amount cannot exceed the reservation balance.' });
        }
        const [result] = await connection.query(
            `INSERT INTO administrator_payments
                (hotel_id, reservation_id, payment_ref, payment_date, guest_name, room_number,
                 method, payment_details, amount, amount_paid, status)
             VALUES (?, ?, ?, CURRENT_DATE(), ?, ?, ?, ?, ?, 0, 'Unpaid')`,
            [reservation.hotel_id, reservation.reservation_id, reference.trim(),
                reservation.guest_name, reservation.room_number, paymentMethod,
                'Guest-submitted transaction reference pending verification', numericAmount]
        );
        await notifyHotelRoles(connection, {
            hotelId: reservation.hotel_id,
            roles: ['accountant', 'admin', 'hotel_admin'],
            actorUserId: req.user.userId,
            eventType: 'payment.verification_requested',
            title: 'Payment needs verification',
            message: `${reservation.guest_name} submitted payment reference ${reference.trim()} for reservation #${reservation.reservation_id}.`,
            targetUrls: {
                accountant: '/accountant/payments.html',
                admin: '/administrator/payment.html',
                hotel_admin: '/administrator/payment.html'
            }
        });
        await connection.commit();
        return res.status(201).json({
            message: 'Payment reference submitted for administrator verification. Your balance will update when it is confirmed.',
            payment_id: result.insertId
        });
    } catch (error) {
        if (connection) await connection.rollback();
        if (error.code === 'ER_DUP_ENTRY') {
            return res.status(409).json({ message: 'That transaction reference has already been submitted.' });
        }
        console.error('Guest payment submission error:', error.message);
        return res.status(500).json({ message: 'Unable to submit your payment for verification.' });
    } finally {
        connection?.release();
    }
};
