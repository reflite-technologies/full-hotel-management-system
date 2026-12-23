const db = require('../config/db');
const bcrypt = require('bcrypt');
const { applySubscriptionPaymentApproval } = require('../services/subscriptionApproval');
const { approveHotelRegistration } = require('../services/hotelRegistrationApproval');
const {
    submitHotelRegistration,
    validateHotel,
    updateHotel,
    deleteHotel
} = require('./hotelController');
const {
    updateHotelRegistration: saveHotelRegistration,
    deleteHotelRegistration: removeHotelRegistration
} = require('../services/hotelRegistrationManagement');

// 1. Platform Overview Stats & Monthly Reservation Trend
exports.getOverview = async (req, res) => {
    try {
        const [[{ totalHotels }]] = await db.query('SELECT COUNT(*) AS totalHotels FROM hotels');
        const [[{ totalUsers }]] = await db.query('SELECT COUNT(*) AS totalUsers FROM users');
        const [[{ totalReservations }]] = await db.query('SELECT COUNT(*) AS totalReservations FROM reservations');
        const [[{ totalRevenue }]] = await db.query(
            "SELECT COALESCE(SUM(total_price), 0) AS totalRevenue FROM reservations WHERE reservation_status != 'cancelled'"
        );

        // Last 6 months reservation counts for the line chart
        const [monthlyTrend] = await db.query(`
            SELECT 
                DATE_FORMAT(created_at, '%b') AS month,
                COUNT(*) AS reservations_count,
                COALESCE(SUM(total_price), 0) AS revenue
            FROM reservations
            WHERE created_at >= DATE_SUB(NOW(), INTERVAL 6 MONTH)
            GROUP BY YEAR(created_at), MONTH(created_at), DATE_FORMAT(created_at, '%b')
            ORDER BY YEAR(created_at), MONTH(created_at)
        `);

        // Per-hotel reservation / occupancy summary for the bar chart
        const [hotelPerformance] = await db.query(`
            SELECT 
                h.hotel_id,
                h.hotel_name,
                (SELECT COUNT(*) FROM rooms r WHERE r.hotel_id = h.hotel_id) AS total_rooms,
                (SELECT COUNT(*) FROM reservations b WHERE b.hotel_id = h.hotel_id) AS total_reservations
            FROM hotels h
            ORDER BY h.hotel_id ASC
        `);

        res.json({
            kpis: {
                totalHotels,
                totalUsers,
                totalReservations,
                totalRevenue: Number(totalRevenue)
            },
            monthlyTrend,
            hotelPerformance
        });
    } catch (error) {
        console.error('Super Admin overview error:', error.message);
        res.status(500).json({ message: 'Failed to load platform overview', error: error.message });
    }
};

// 2. Get All Hotels
exports.getHotels = async (req, res) => {
    try {
        const [hotels] = await db.query(`
            SELECT 
                h.hotel_id,
                h.hotel_name,
                h.location,
                h.website,
                h.business_email,
                h.hotel_phone_number,
                h.logo,
                h.created_at,
                COUNT(DISTINCT r.room_id) AS room_count,
                COUNT(DISTINCT b.reservation_id) AS reservation_count
            FROM hotels h
            LEFT JOIN rooms r ON h.hotel_id = r.hotel_id
            LEFT JOIN reservations b ON h.hotel_id = b.hotel_id
            GROUP BY h.hotel_id
            ORDER BY h.hotel_id DESC
        `);

        res.json({ count: hotels.length, hotels });
    } catch (error) {
        console.error('Error fetching hotels:', error.message);
        res.status(500).json({ message: 'Server error while fetching hotels' });
    }
};

// 3. Add a New Hotel
exports.createHotel = submitHotelRegistration;
exports.updateHotel = updateHotel;
exports.deleteHotel = deleteHotel;

exports.getHotelRegistrations = async (req, res) => {
    try {
        const [registrations] = await db.query(
            `SELECT registration_id, hotel_name, location, website, business_email,
                    hotel_phone_number, plan_code, amount, payment_method, mpesa_phone_number,
                    mpesa_receipt_number, cash_reference, status, result_description,
                    created_at, completed_at
             FROM hotel_registrations
             WHERE status IN
                 ('payment_pending', 'payment_review', 'approval_pending', 'cash_verification_pending')
             ORDER BY created_at DESC, registration_id DESC
             LIMIT 250`
        );
        return res.json({ registrations });
    } catch (error) {
        console.error('Error fetching hotel registrations:', error.message);
        return res.status(500).json({ message: 'Unable to load hotel registrations.' });
    }
};

function parseRegistrationId(value) {
    if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) return null;
    const registrationId = Number(value);
    return Number.isSafeInteger(registrationId) ? registrationId : null;
}

exports.updateHotelRegistration = async (req, res) => {
    const registrationId = parseRegistrationId(req.params.registrationId);
    if (!registrationId) {
        return res.status(400).json({ message: 'A valid hotel registration ID is required.' });
    }

    const { hotel, error: validationError } = validateHotel(req.body, { requireLogo: false });
    if (validationError) return res.status(400).json({ message: validationError });

    let connection;
    try {
        connection = await db.getConnection();
        await connection.beginTransaction();
        const result = await saveHotelRegistration(connection, registrationId, hotel);
        if (result.status >= 400) {
            await connection.rollback();
            return res.status(result.status).json({ message: result.message });
        }
        await connection.commit();
        return res.json({ message: result.message });
    } catch (error) {
        if (connection) {
            try {
                await connection.rollback();
            } catch (rollbackError) {
                console.error('Unable to roll back hotel registration update:', rollbackError.message);
            }
        }
        console.error('Error updating hotel registration:', error.message);
        return res.status(500).json({ message: 'Unable to update hotel registration.' });
    } finally {
        connection?.release();
    }
};

exports.deleteHotelRegistration = async (req, res) => {
    const registrationId = parseRegistrationId(req.params.registrationId);
    if (!registrationId) {
        return res.status(400).json({ message: 'A valid hotel registration ID is required.' });
    }

    let connection;
    try {
        connection = await db.getConnection();
        await connection.beginTransaction();
        const result = await removeHotelRegistration(connection, registrationId);
        if (result.status >= 400) {
            await connection.rollback();
            return res.status(result.status).json({ message: result.message });
        }
        await connection.commit();
        return res.json({ message: result.message });
    } catch (error) {
        if (connection) {
            try {
                await connection.rollback();
            } catch (rollbackError) {
                console.error('Unable to roll back hotel registration deletion:', rollbackError.message);
            }
        }
        console.error('Error deleting hotel registration:', error.message);
        return res.status(500).json({ message: 'Unable to delete hotel registration.' });
    } finally {
        connection?.release();
    }
};

exports.confirmCashHotelRegistration = async (req, res) => {
    const registrationId = parseRegistrationId(req.params.registrationId);
    if (!registrationId) {
        return res.status(400).json({ message: 'A valid hotel registration ID is required.' });
    }

    const cashReference = typeof req.body?.cash_reference === 'string'
        ? req.body.cash_reference.trim()
        : '';
    if (!cashReference || cashReference.length > 100) {
        return res.status(400).json({
            message: 'Enter the external cash receipt/reference (100 characters or fewer).'
        });
    }

    let connection;
    try {
        connection = await db.getConnection();
        await connection.beginTransaction();
        const approval = await approveHotelRegistration(
            connection,
            registrationId,
            req.user.userId,
            cashReference
        );
        if (approval.status >= 400) {
            await connection.rollback();
            return res.status(approval.status).json({ message: approval.message });
        }
        await connection.commit();
        return res.json({
            message: approval.message,
            hotel_id: approval.hotelId,
            receipt: approval.receipt
        });
    } catch (error) {
        if (connection) {
            try {
                await connection.rollback();
            } catch (rollbackError) {
                console.error('Unable to roll back direct hotel payment confirmation:', rollbackError.message);
            }
        }
        console.error('Error confirming direct hotel payment:', error.message);
        return res.status(500).json({ message: 'Unable to confirm direct hotel payment.' });
    } finally {
        connection?.release();
    }
};

exports.approveHotelRegistration = async (req, res) => {
    const registrationId = Number(req.params.registrationId);
    if (!Number.isSafeInteger(registrationId) || registrationId < 1) {
        return res.status(400).json({ message: 'A valid hotel registration ID is required.' });
    }

    let connection;
    try {
        connection = await db.getConnection();
        await connection.beginTransaction();
        const approval = await approveHotelRegistration(
            connection,
            registrationId,
            req.user.userId,
            req.body?.cash_reference ?? null
        );
        if (approval.status >= 400) {
            await connection.rollback();
            return res.status(approval.status).json({ message: approval.message });
        }
        await connection.commit();
        return res.json({
            message: approval.message,
            hotel_id: approval.hotelId,
            receipt: approval.receipt
        });
    } catch (error) {
        if (connection) {
            try {
                await connection.rollback();
            } catch (rollbackError) {
                console.error('Unable to roll back hotel registration approval:', rollbackError.message);
            }
        }
        console.error('Error approving hotel registration:', error.message);
        return res.status(500).json({ message: 'Unable to approve hotel registration.' });
    } finally {
        connection?.release();
    }
};

// 4. Get All Users (with Hotel Name)
exports.getUsers = async (req, res) => {
    try {
        const [users] = await db.query(`
            SELECT 
                u.user_id,
                u.hotel_id,
                h.hotel_name,
                u.name,
                u.email,
                u.phone,
                u.role,
                u.created_at
            FROM users u
            LEFT JOIN hotels h ON u.hotel_id = h.hotel_id
            ORDER BY u.user_id DESC
        `);

        res.json({ count: users.length, users });
    } catch (error) {
        console.error('Error fetching users:', error.message);
        res.status(500).json({ message: 'Server error while fetching users' });
    }
};

const parseUserId = (value) => {
    const userId = Number(value);
    return Number.isSafeInteger(userId) && userId > 0 ? userId : null;
};

exports.updateUser = async (req, res) => {
    const userId = parseUserId(req.params.userId);
    if (!userId) return res.status(400).json({ message: 'A valid user ID is required.' });

    const { name, email, phone, role, hotel_id: hotelIdValue } = req.body || {};
    const allowedRoles = new Set(['super_admin', 'admin', 'hotel_admin', 'staff', 'guest']);
    const normalizedName = typeof name === 'string' ? name.trim() : '';
    const normalizedEmail = typeof email === 'string' ? email.trim() : '';
    if (
        !normalizedName ||
        normalizedName.length > 150 ||
        !normalizedEmail ||
        normalizedEmail.length > 255 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) ||
        !allowedRoles.has(role) ||
        (typeof phone === 'string' && phone.trim().length > 32)
    ) {
        return res.status(400).json({
            message: 'Provide a name, valid email, supported role, and phone number no longer than 32 characters.'
        });
    }

    const hotelId = hotelIdValue === '' || hotelIdValue === null || hotelIdValue === undefined
        ? null
        : Number(hotelIdValue);
    if (hotelId !== null && (!Number.isSafeInteger(hotelId) || hotelId < 1)) {
        return res.status(400).json({ message: 'A valid hotel assignment is required.' });
    }

    try {
        const [targetUsers] = await db.query(
            'SELECT user_id, role FROM users WHERE user_id = ?',
            [userId]
        );
        if (!targetUsers.length) return res.status(404).json({ message: 'User not found.' });
        if (targetUsers[0].role === 'super_admin') {
            return res.status(403).json({ message: 'Super admin accounts can only be viewed.' });
        }

        if (role === 'super_admin') {
            return res.status(400).json({ message: 'A user cannot be promoted to super admin from this page.' });
        }

        if (hotelId !== null) {
            const [hotelRows] = await db.query('SELECT hotel_id FROM hotels WHERE hotel_id = ?', [hotelId]);
            if (!hotelRows.length) return res.status(400).json({ message: 'Selected hotel does not exist.' });
        }

        const [existingUsers] = await db.query(
            'SELECT user_id FROM users WHERE email = ? AND user_id != ?',
            [normalizedEmail, userId]
        );
        if (existingUsers.length) {
            return res.status(409).json({ message: 'Email address is already registered.' });
        }

        await db.query(
            'UPDATE users SET name = ?, email = ?, phone = ?, role = ?, hotel_id = ? WHERE user_id = ?',
            [
                normalizedName,
                normalizedEmail,
                typeof phone === 'string' && phone.trim() ? phone.trim() : null,
                role,
                hotelId,
                userId
            ]
        );

        return res.json({ message: 'User details updated successfully.' });
    } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') {
            return res.status(409).json({ message: 'Email address is already registered.' });
        }
        console.error('Error updating user:', error.message);
        return res.status(500).json({ message: 'Server error while updating user.' });
    }
};

exports.deleteUser = async (req, res) => {
    const userId = parseUserId(req.params.userId);
    if (!userId) return res.status(400).json({ message: 'A valid user ID is required.' });

    if (String(req.user.userId) === String(userId)) {
        return res.status(403).json({ message: 'You cannot delete your own account.' });
    }

    try {
        const [targetUsers] = await db.query(
            'SELECT user_id, role FROM users WHERE user_id = ?',
            [userId]
        );
        if (!targetUsers.length) return res.status(404).json({ message: 'User not found.' });
        if (targetUsers[0].role === 'super_admin') {
            return res.status(403).json({ message: 'Super admin accounts can only be viewed.' });
        }

        const [[references]] = await db.query(
            `SELECT
                (SELECT COUNT(*) FROM reservations WHERE user_id = ?) AS reservations,
                (SELECT COUNT(*) FROM guest_hotels WHERE user_id = ?) AS guestLinks`,
            [userId, userId]
        );
        const linkedRecords = [];
        if (Number(references.reservations) > 0) {
            linkedRecords.push(`${references.reservations} reservation${Number(references.reservations) === 1 ? '' : 's'}`);
        }
        if (Number(references.guestLinks) > 0) {
            linkedRecords.push(`${references.guestLinks} hotel link${Number(references.guestLinks) === 1 ? '' : 's'}`);
        }
        if (linkedRecords.length) {
            return res.status(409).json({
                message: `This user cannot be deleted while linked records exist: ${linkedRecords.join(', ')}.`
            });
        }

        const [result] = await db.query('DELETE FROM users WHERE user_id = ?', [userId]);
        if (!result.affectedRows) return res.status(404).json({ message: 'User not found.' });
        return res.json({ message: 'User deleted successfully.' });
    } catch (error) {
        if (error.code === 'ER_ROW_IS_REFERENCED_2') {
            return res.status(409).json({
                message: 'This user cannot be deleted while linked records exist.'
            });
        }
        console.error('Error deleting user:', error.message);
        return res.status(500).json({ message: 'Server error while deleting user.' });
    }
};

// 5. Add a New User ("+ Add User" Quick Action)
exports.createUser = async (req, res) => {
    const { name, email, password, phone, role, hotel_id } = req.body;

    if (!name || !email || !password) {
        return res.status(400).json({ message: 'Name, email, and password are required' });
    }

    const allowedRoles = ['super_admin', 'admin', 'hotel_admin', 'staff', 'guest'];
    const assignedRole = allowedRoles.includes(role) ? role : 'staff';

    // Super admins and standalone guests should have hotel_id = NULL unless explicitly assigned
    const resolvedHotelId =
        assignedRole === 'super_admin' || hotel_id === '' || hotel_id === undefined
            ? null
            : Number(hotel_id);

    try {
        const [existing] = await db.query('SELECT user_id FROM users WHERE email = ?', [email.trim()]);
        if (existing.length > 0) {
            return res.status(400).json({ message: 'Email address is already registered' });
        }

        if (resolvedHotelId !== null) {
            const [hotelRows] = await db.query('SELECT hotel_id FROM hotels WHERE hotel_id = ?', [resolvedHotelId]);
            if (hotelRows.length === 0) {
                return res.status(400).json({ message: 'Selected hotel does not exist' });
            }
        }

        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(password, salt);

        const [result] = await db.query(
            'INSERT INTO users (hotel_id, name, email, password, phone, role) VALUES (?, ?, ?, ?, ?, ?)',
            [resolvedHotelId, name.trim(), email.trim(), hashedPassword, phone || null, assignedRole]
        );

        res.status(201).json({
            message: 'User created successfully',
            userId: result.insertId,
            role: assignedRole,
            hotel_id: resolvedHotelId
        });
    } catch (error) {
        console.error('Error creating user:', error.message);
        res.status(500).json({ message: 'Server error while creating user' });
    }
};

const reservationStatuses = ['pending', 'confirmed', 'checked_in', 'checked_out', 'cancelled'];
const paymentStatuses = ['pending', 'paid', 'failed', 'refunded', 'partially_refunded'];

function isValidDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

// Get reservations across all or filtered properties with KPIs and chart series.
exports.getReservations = async (req, res) => {
    try {
        const { hotel_id, status, search, start_date, end_date } = req.query;
        const hotelId = hotel_id === undefined || hotel_id === '' ? null : Number(hotel_id);
        const searchTerm = typeof search === 'string' ? search.trim() : '';

        if (
            hotel_id &&
            hotel_id !== 'all' &&
            (typeof hotel_id !== 'string' || !/^[1-9]\d*$/.test(hotel_id) || !Number.isSafeInteger(hotelId))
        ) {
            return res.status(400).json({ message: 'A valid hotel ID is required' });
        }
        if (status && status !== 'all' && !reservationStatuses.includes(status)) {
            return res.status(400).json({ message: 'Invalid reservation status' });
        }
        if (search !== undefined && typeof search !== 'string') {
            return res.status(400).json({ message: 'Search must be a string' });
        }
        if (searchTerm.length > 120) {
            return res.status(400).json({ message: 'Search must be 120 characters or fewer' });
        }
        if ((start_date && !isValidDate(start_date)) || (end_date && !isValidDate(end_date))) {
            return res.status(400).json({ message: 'Dates must be valid in YYYY-MM-DD format' });
        }
        if (start_date && end_date && start_date > end_date) {
            return res.status(400).json({ message: 'Start date must be on or before end date' });
        }

        let baseSql = `
            FROM reservations resv
            LEFT JOIN hotels h ON resv.hotel_id = h.hotel_id
            LEFT JOIN users u ON resv.user_id = u.user_id
            LEFT JOIN rooms r ON resv.room_id = r.room_id
            WHERE 1=1
        `;
        const params = [];

        if (hotel_id && hotel_id !== 'all') {
            baseSql += ' AND resv.hotel_id = ?';
            params.push(hotelId);
        }

        if (status && status !== 'all') {
            baseSql += ' AND resv.reservation_status = ?';
            params.push(status);
        }

        if (start_date) {
            baseSql += ' AND DATE(resv.check_in_date) >= ?';
            params.push(start_date);
        }

        if (end_date) {
            baseSql += ' AND DATE(resv.check_in_date) <= ?';
            params.push(end_date);
        }

        if (searchTerm) {
            const term = `%${searchTerm}%`;
            baseSql += `
                AND (
                    CAST(resv.reservation_id AS CHAR) LIKE ?
                    OR COALESCE(u.name, '') LIKE ?
                    OR COALESCE(u.email, '') LIKE ?
                    OR COALESCE(h.hotel_name, '') LIKE ?
                    OR COALESCE(r.room_number, '') LIKE ?
                )
            `;
            params.push(term, term, term, term, term);
        }

        // 1. Fetch matching reservation rows
        const [reservations] = await db.query(
            `
            SELECT 
                resv.reservation_id,
                resv.hotel_id,
                resv.user_id,
                resv.room_id,
                resv.check_in_date,
                resv.check_out_date,
                resv.total_price,
                resv.reservation_status,
                resv.created_at,
                h.hotel_name,
                u.name AS guest_name,
                u.email AS guest_email,
                r.room_number,
                r.room_type
            ${baseSql}
            ORDER BY resv.created_at DESC, resv.reservation_id DESC
            `,
            params
        );

        // 2. Compute KPI cards from matching rows
        const totalReservations = reservations.length;
        const pendingCount = reservations.filter(r => r.reservation_status === 'pending').length;
        const confirmedCount = reservations.filter(r =>
            ['confirmed', 'checked_in'].includes(r.reservation_status)
        ).length;
        const bookingValue = reservations
            .filter(r => r.reservation_status !== 'cancelled')
            .reduce((sum, r) => sum + Number(r.total_price || 0), 0);

        // 3. Status breakdown for "Status overview" chart
        const statusCounts = reservations.reduce((acc, r) => {
            const key = r.reservation_status || 'unknown';
            acc[key] = (acc[key] || 0) + 1;
            return acc;
        }, {});

        // 4. Date trend grouping for "Reservation trends" chart
        const trendMap = new Map();
        for (const row of reservations) {
            const rawDate = row.check_in_date || row.created_at;
            const label = rawDate instanceof Date
                ? rawDate.toISOString().slice(0, 10)
                : String(rawDate || '').slice(0, 10) || 'Unknown';
            trendMap.set(label, (trendMap.get(label) || 0) + 1);
        }
        const trendSeries = Array.from(trendMap.entries())
            .sort((a, b) => a[0].localeCompare(b[0]))
            .map(([date, count]) => ({ date, count }));

        res.json({
            count: totalReservations,
            kpis: {
                totalReservations,
                pendingCount,
                confirmedCount,
                bookingValue
            },
            statusCounts,
            trendSeries,
            reservations
        });
    } catch (error) {
        console.error('Error fetching reservations:', error.message);
        res.status(500).json({ message: 'Server error while fetching reservations' });
    }
};

exports.updateReservationStatus = async (req, res) => {
    const reservationId = Number(req.params.reservationId);
    const { reservation_status: reservationStatus } = req.body || {};

    if (!Number.isInteger(reservationId) || reservationId < 1) {
        return res.status(400).json({ message: 'A valid reservation ID is required' });
    }
    if (!reservationStatuses.includes(reservationStatus)) {
        return res.status(400).json({ message: 'Invalid reservation status' });
    }

    try {
        const [result] = await db.query(
            'UPDATE reservations SET reservation_status = ? WHERE reservation_id = ?',
            [reservationStatus, reservationId]
        );
        if (result.affectedRows === 0) {
            const [reservations] = await db.query(
                'SELECT reservation_id FROM reservations WHERE reservation_id = ?',
                [reservationId]
            );
            if (reservations.length === 0) {
                return res.status(404).json({ message: 'Reservation not found' });
            }
        }

        return res.json({
            message: 'Reservation status updated successfully',
            reservation_id: reservationId,
            updated_status: reservationStatus
        });
    } catch (error) {
        console.error('Error updating reservation status:', error.message);
        return res.status(500).json({ message: 'Server error while updating reservation status' });
    }
};

exports.getPayments = async (req, res) => {
    try {
        const {
            hotel_id: hotelIdValue,
            payment_status: paymentStatus,
            payment_method: paymentMethod,
            start_date: startDate,
            end_date: endDate,
            search
        } = req.query;
        const hotelId = hotelIdValue ? Number(hotelIdValue) : null;
        const searchTerm = typeof search === 'string' ? search.trim() : '';

        if (
            hotelIdValue &&
            hotelIdValue !== 'all' &&
            (typeof hotelIdValue !== 'string' || !/^[1-9]\d*$/.test(hotelIdValue) || !Number.isSafeInteger(hotelId))
        ) {
            return res.status(400).json({ message: 'A valid hotel ID is required' });
        }
        if (paymentStatus && paymentStatus !== 'all' && !paymentStatuses.includes(paymentStatus)) {
            return res.status(400).json({ message: 'Invalid payment status' });
        }
        if (
            paymentMethod !== undefined &&
            (typeof paymentMethod !== 'string' || paymentMethod.length > 50)
        ) {
            return res.status(400).json({ message: 'Invalid payment method' });
        }
        if (search !== undefined && typeof search !== 'string') {
            return res.status(400).json({ message: 'Search must be a string' });
        }
        if (searchTerm.length > 120) {
            return res.status(400).json({ message: 'Search must be 120 characters or fewer' });
        }
        if ((startDate && !isValidDate(startDate)) || (endDate && !isValidDate(endDate))) {
            return res.status(400).json({ message: 'Dates must be valid in YYYY-MM-DD format' });
        }
        if (startDate && endDate && startDate > endDate) {
            return res.status(400).json({ message: 'Start date must be on or before end date' });
        }

        let whereSql = ' WHERE 1 = 1';
        const params = [];
        if (hotelIdValue && hotelIdValue !== 'all') {
            whereSql += ' AND p.hotel_id = ?';
            params.push(hotelId);
        }
        if (paymentStatus && paymentStatus !== 'all') {
            whereSql += ' AND p.payment_status = ?';
            params.push(paymentStatus);
        }
        if (paymentMethod && paymentMethod !== 'all') {
            whereSql += ' AND p.payment_method = ?';
            params.push(paymentMethod);
        }
        if (startDate) {
            whereSql += ' AND DATE(COALESCE(p.paid_at, p.created_at)) >= ?';
            params.push(startDate);
        }
        if (endDate) {
            whereSql += ' AND DATE(COALESCE(p.paid_at, p.created_at)) <= ?';
            params.push(endDate);
        }
        if (searchTerm) {
            const term = `%${searchTerm}%`;
            whereSql += ` AND (
                CAST(p.payment_id AS CHAR) LIKE ?
                OR CAST(p.reservation_id AS CHAR) LIKE ?
                OR COALESCE(p.transaction_reference, sp.cash_reference, '') LIKE ?
                OR COALESCE(sp.plan_code, '') LIKE ?
                OR COALESCE(sp.phone_number, '') LIKE ?
                OR COALESCE(u.name, '') LIKE ?
                OR COALESCE(u.email, '') LIKE ?
                OR COALESCE(h.hotel_name, '') LIKE ?
            )`;
            params.push(term, term, term, term, term, term, term, term);
        }

        const fromSql = `
            FROM payments p
            LEFT JOIN hotels h ON p.hotel_id = h.hotel_id
            LEFT JOIN users u ON p.user_id = u.user_id
            LEFT JOIN subscription_payments sp ON p.subscription_payment_id = sp.id
            ${whereSql}
        `;
        const [payments] = await db.query(
            `SELECT
                p.payment_id,
                p.reservation_id,
                p.payment_type,
                sp.id AS subscription_payment_id,
                sp.plan_code AS subscription_plan_code,
                sp.phone_number AS subscription_phone_number,
                sp.status AS subscription_payment_status,
                p.hotel_id,
                p.user_id,
                p.amount,
                p.refunded_amount,
                p.currency,
                p.payment_method,
                p.payment_status,
                COALESCE(p.transaction_reference, sp.cash_reference) AS transaction_reference,
                p.paid_at,
                p.created_at,
                h.hotel_name,
                u.name AS guest_name
             ${fromSql}
             ORDER BY COALESCE(p.paid_at, p.created_at) DESC, p.payment_id DESC`,
            params
        );

        const [statusRows] = await db.query(
            `SELECT p.payment_status, COUNT(*) AS payment_count
             ${fromSql}
             GROUP BY p.payment_status`,
            params
        );
        const [trendSeries] = await db.query(
            `SELECT
                DATE(COALESCE(p.paid_at, p.created_at)) AS date,
                COALESCE(SUM(CASE WHEN p.payment_status = 'paid' THEN p.amount ELSE 0 END), 0) AS paid_amount
             ${fromSql}
             GROUP BY DATE(COALESCE(p.paid_at, p.created_at))
             ORDER BY date`,
            params
        );
        const [methodRows] = await db.query(
            `SELECT
                p.payment_method,
                COUNT(*) AS payment_count,
                COALESCE(SUM(CASE WHEN p.payment_status = 'paid' THEN p.amount ELSE 0 END), 0) AS paid_amount
             ${fromSql}
             GROUP BY p.payment_method
             ORDER BY paid_amount DESC, payment_count DESC`,
            params
        );

        const kpis = payments.reduce((summary, payment) => {
            const amount = Number(payment.amount) || 0;
            summary.transactionCount += 1;
            if (payment.payment_status === 'paid') summary.paidAmount += amount;
            if (payment.payment_status === 'pending') summary.pendingAmount += amount;
            summary.refundedAmount += Number(payment.refunded_amount) || 0;
            return summary;
        }, { transactionCount: 0, paidAmount: 0, pendingAmount: 0, refundedAmount: 0 });

        return res.json({
            count: payments.length,
            kpis,
            statusCounts: Object.fromEntries(statusRows.map((row) => [row.payment_status, Number(row.payment_count)])),
            trendSeries: trendSeries.map((row) => ({
                date: row.date instanceof Date ? row.date.toISOString().slice(0, 10) : String(row.date).slice(0, 10),
                paidAmount: Number(row.paid_amount) || 0
            })),
            methodCounts: methodRows.map((row) => ({
                paymentMethod: row.payment_method,
                paymentCount: Number(row.payment_count),
                paidAmount: Number(row.paid_amount) || 0
            })),
            payments
        });
    } catch (error) {
        console.error('Error fetching finance data:', error.message);
        if (error.code === 'ER_NO_SUCH_TABLE') {
            return res.status(503).json({
                message: 'The payments table is not set up. Run database/payments-schema.sql, then retry.'
            });
        }
        return res.status(500).json({ message: 'Server error while fetching finance data' });
    }
};

exports.getSubscriptionPayments = async (req, res) => {
    try {
        const [payments] = await db.query(
            `SELECT p.id AS payment_id, p.hotel_id, h.hotel_name, p.plan_code, p.amount,
                    p.phone_number, p.payment_method, p.mpesa_receipt_number, p.cash_reference,
                    p.result_description,
                    p.created_at, p.completed_at, p.approved_at, approved_user.name AS approved_by_name,
                    CASE WHEN p.status = 'paid' THEN 'approved' ELSE p.status END AS status
             FROM subscription_payments p
             JOIN hotels h ON h.hotel_id = p.hotel_id
             LEFT JOIN users approved_user ON approved_user.user_id = p.approved_by
             ORDER BY p.created_at DESC, p.id DESC
             LIMIT 250`
        );
        return res.json({ payments });
    } catch (error) {
        console.error('Error fetching hotel subscription payments:', error.message);
        return res.status(500).json({ message: 'Unable to load subscription payments.' });
    }
};

exports.approveSubscriptionPayment = async (req, res) => {
    const paymentId = parseUserId(req.params.paymentId);
    if (!paymentId) return res.status(400).json({ message: 'A valid payment ID is required.' });

    let connection;
    try {
        connection = await db.getConnection();
        await connection.beginTransaction();
        const approval = await applySubscriptionPaymentApproval(
            connection,
            paymentId,
            req.user.userId
        );
        if (approval.status >= 400) {
            await connection.rollback();
            return res.status(approval.status).json({ message: approval.message });
        }

        await connection.commit();
        return res.json({ message: approval.message });
    } catch (error) {
        if (connection) {
            try {
                await connection.rollback();
            } catch (rollbackError) {
                console.error('Unable to roll back subscription approval:', rollbackError.message);
            }
        }
        console.error('Error approving hotel subscription payment:', error.message);
        return res.status(500).json({ message: 'Unable to approve subscription payment.' });
    } finally {
        connection?.release();
    }
};

exports.getSuperAdminNotifications = async (req, res) => {
    try {
        const [notifications] = await db.query(
            `SELECT notification_id, event_type, title, message, target_url, created_at, read_at
             FROM super_admin_notifications
             WHERE recipient_user_id = ?
             ORDER BY created_at DESC, notification_id DESC
             LIMIT 50`,
            [req.user.userId]
        );
        const [[count]] = await db.query(
            `SELECT COUNT(*) AS unread_count
             FROM super_admin_notifications
             WHERE recipient_user_id = ? AND read_at IS NULL`,
            [req.user.userId]
        );
        return res.json({
            notifications,
            unreadCount: Number(count.unread_count) || 0
        });
    } catch (error) {
        console.error('Error fetching Super Admin notifications:', error.message);
        return res.status(500).json({ message: 'Unable to load Super Admin notifications.' });
    }
};

exports.markSuperAdminNotificationRead = async (req, res) => {
    const notificationId = parseUserId(req.params.notificationId);
    if (!notificationId) return res.status(400).json({ message: 'A valid notification ID is required.' });

    try {
        const [updated] = await db.query(
            `UPDATE super_admin_notifications SET read_at = CURRENT_TIMESTAMP
             WHERE notification_id = ? AND recipient_user_id = ? AND read_at IS NULL`,
            [notificationId, req.user.userId]
        );
        if (!updated.affectedRows) {
            const [[existing]] = await db.query(
                `SELECT notification_id FROM super_admin_notifications
                 WHERE notification_id = ? AND recipient_user_id = ?`,
                [notificationId, req.user.userId]
            );
            if (!existing) return res.status(404).json({ message: 'Notification not found.' });
        }
        return res.json({ message: 'Notification marked as read.' });
    } catch (error) {
        console.error('Error marking Super Admin notification as read:', error.message);
        return res.status(500).json({ message: 'Unable to update notification.' });
    }
};

exports.deleteSuperAdminNotification = async (req, res) => {
    const notificationId = parseUserId(req.params.notificationId);
    if (!notificationId) return res.status(400).json({ message: 'A valid notification ID is required.' });
    try {
        const [deleted] = await db.query(
            `DELETE FROM super_admin_notifications
             WHERE notification_id = ? AND recipient_user_id = ?`,
            [notificationId, req.user.userId]
        );
        if (!deleted.affectedRows) return res.status(404).json({ message: 'Notification not found.' });
        return res.json({ message: 'Notification deleted.' });
    } catch (error) {
        console.error('Error deleting Super Admin notification:', error.message);
        return res.status(500).json({ message: 'Unable to delete notification.' });
    }
};

exports.markAllSuperAdminNotificationsRead = async (req, res) => {
    try {
        await db.query(
            `UPDATE super_admin_notifications SET read_at = CURRENT_TIMESTAMP
             WHERE recipient_user_id = ? AND read_at IS NULL`,
            [req.user.userId]
        );
        return res.json({ message: 'Notifications marked as read.' });
    } catch (error) {
        console.error('Error marking Super Admin notifications as read:', error.message);
        return res.status(500).json({ message: 'Unable to update notifications.' });
    }
};

exports.getReports = async (req, res) => {
    try {
        const { hotel_id: hotelIdValue, start_date: startDate, end_date: endDate } = req.query;
        const hotelId = hotelIdValue ? Number(hotelIdValue) : null;

        if (
            hotelIdValue &&
            hotelIdValue !== 'all' &&
            (typeof hotelIdValue !== 'string' || !/^[1-9]\d*$/.test(hotelIdValue) || !Number.isSafeInteger(hotelId))
        ) {
            return res.status(400).json({ message: 'A valid hotel ID is required' });
        }
        if ((startDate && !isValidDate(startDate)) || (endDate && !isValidDate(endDate))) {
            return res.status(400).json({ message: 'Dates must be valid in YYYY-MM-DD format' });
        }
        if (startDate && endDate && startDate > endDate) {
            return res.status(400).json({ message: 'Start date must be on or before end date' });
        }

        const reservationConditions = [];
        const reservationParams = [];
        const reservationJoinConditions = [];
        const reservationJoinParams = [];
        if (hotelIdValue && hotelIdValue !== 'all') {
            reservationConditions.push('h.hotel_id = ?');
            reservationParams.push(hotelId);
            reservationJoinConditions.push('r.hotel_id = ?');
            reservationJoinParams.push(hotelId);
        }
        if (startDate) {
            reservationConditions.push('DATE(r.created_at) >= ?');
            reservationParams.push(startDate);
            reservationJoinConditions.push('DATE(r.created_at) >= ?');
            reservationJoinParams.push(startDate);
        }
        if (endDate) {
            reservationConditions.push('DATE(r.created_at) <= ?');
            reservationParams.push(endDate);
            reservationJoinConditions.push('DATE(r.created_at) <= ?');
            reservationJoinParams.push(endDate);
        }
        const whereReservations = reservationConditions.length
            ? `WHERE ${reservationConditions.join(' AND ')}`
            : '';
        const joinReservationFilter = reservationJoinConditions.length
            ? `AND ${reservationJoinConditions.join(' AND ')}`
            : '';

        const [[reservationSummary]] = await db.query(
            `SELECT
                COUNT(r.reservation_id) AS total_reservations,
                COUNT(DISTINCT r.user_id) AS unique_guests,
                COALESCE(SUM(CASE WHEN r.reservation_status != 'cancelled' THEN r.total_price ELSE 0 END), 0) AS booking_value,
                COALESCE(AVG(CASE WHEN r.reservation_status != 'cancelled' THEN r.total_price END), 0) AS average_booking_value,
                SUM(CASE WHEN r.reservation_status = 'cancelled' THEN 1 ELSE 0 END) AS cancelled_reservations
             FROM reservations r
             LEFT JOIN hotels h ON r.hotel_id = h.hotel_id
             ${whereReservations}`,
            reservationParams
        );

        const hotelConditions = hotelIdValue && hotelIdValue !== 'all' ? 'WHERE h.hotel_id = ?' : '';
        const hotelParams = hotelIdValue && hotelIdValue !== 'all' ? [hotelId] : [];
        const [[hotelSummary]] = await db.query(
            `SELECT COUNT(*) AS total_hotels FROM hotels h ${hotelConditions}`,
            hotelParams
        );

        const userConditions = [];
        const userParams = [];
        if (hotelIdValue && hotelIdValue !== 'all') {
            userConditions.push('u.hotel_id = ?');
            userParams.push(hotelId);
        }
        if (startDate) {
            userConditions.push('DATE(u.created_at) >= ?');
            userParams.push(startDate);
        }
        if (endDate) {
            userConditions.push('DATE(u.created_at) <= ?');
            userParams.push(endDate);
        }
        const userWhere = userConditions.length ? `WHERE ${userConditions.join(' AND ')}` : '';
        const [[userSummary]] = await db.query(
            `SELECT COUNT(*) AS registered_users FROM users u ${userWhere}`,
            userParams
        );

        const [statusRows] = await db.query(
            `SELECT r.reservation_status, COUNT(*) AS reservation_count
             FROM reservations r
             LEFT JOIN hotels h ON r.hotel_id = h.hotel_id
             ${whereReservations}
             GROUP BY r.reservation_status
             ORDER BY reservation_count DESC`,
            reservationParams
        );

        const [monthlyTrend] = await db.query(
            `SELECT
                DATE_FORMAT(r.created_at, '%Y-%m-01') AS month,
                COUNT(*) AS reservation_count,
                COALESCE(SUM(CASE WHEN r.reservation_status != 'cancelled' THEN r.total_price ELSE 0 END), 0) AS booking_value
             FROM reservations r
             LEFT JOIN hotels h ON r.hotel_id = h.hotel_id
             ${whereReservations}
             GROUP BY YEAR(r.created_at), MONTH(r.created_at)
             ORDER BY YEAR(r.created_at), MONTH(r.created_at)`,
            reservationParams
        );

        const [hotelPerformance] = await db.query(
            `SELECT
                h.hotel_id,
                h.hotel_name,
                COUNT(r.reservation_id) AS reservation_count,
                COUNT(DISTINCT r.user_id) AS guest_count,
                SUM(CASE WHEN r.reservation_status = 'confirmed' THEN 1 ELSE 0 END) AS confirmed_count,
                COALESCE(SUM(CASE WHEN r.reservation_status != 'cancelled' THEN r.total_price ELSE 0 END), 0) AS booking_value,
                (SELECT COUNT(*) FROM rooms rooms WHERE rooms.hotel_id = h.hotel_id) AS room_count
             FROM hotels h
             LEFT JOIN reservations r ON r.hotel_id = h.hotel_id ${joinReservationFilter}
             ${hotelConditions}
             GROUP BY h.hotel_id, h.hotel_name
             ORDER BY booking_value DESC, reservation_count DESC, h.hotel_name ASC`,
            [...reservationJoinParams, ...hotelParams]
        );

        let paymentSummary = null;
        try {
            const paymentConditions = [];
            const paymentParams = [];
            if (hotelIdValue && hotelIdValue !== 'all') {
                paymentConditions.push('p.hotel_id = ?');
                paymentParams.push(hotelId);
            }
            if (startDate) {
                paymentConditions.push('DATE(COALESCE(p.paid_at, p.created_at)) >= ?');
                paymentParams.push(startDate);
            }
            if (endDate) {
                paymentConditions.push('DATE(COALESCE(p.paid_at, p.created_at)) <= ?');
                paymentParams.push(endDate);
            }
            const paymentWhere = paymentConditions.length ? `WHERE ${paymentConditions.join(' AND ')}` : '';
            const [[payments]] = await db.query(
                `SELECT
                    COUNT(*) AS transaction_count,
                    COALESCE(SUM(CASE WHEN p.payment_status = 'paid' THEN p.amount ELSE 0 END), 0) AS paid_amount,
                    COALESCE(SUM(p.refunded_amount), 0) AS refunded_amount
                 FROM payments p
                 ${paymentWhere}`,
                paymentParams
            );
            paymentSummary = {
                transactionCount: Number(payments.transaction_count) || 0,
                paidAmount: Number(payments.paid_amount) || 0,
                refundedAmount: Number(payments.refunded_amount) || 0
            };
        } catch (error) {
            if (error.code !== 'ER_NO_SUCH_TABLE') throw error;
            console.warn('Reports payment totals are unavailable because the payments table is not installed.');
        }

        return res.json({
            filters: {
                hotelId: hotelIdValue && hotelIdValue !== 'all' ? hotelId : null,
                startDate: startDate || null,
                endDate: endDate || null
            },
            kpis: {
                totalReservations: Number(reservationSummary.total_reservations) || 0,
                uniqueGuests: Number(reservationSummary.unique_guests) || 0,
                bookingValue: Number(reservationSummary.booking_value) || 0,
                averageBookingValue: Number(reservationSummary.average_booking_value) || 0,
                cancelledReservations: Number(reservationSummary.cancelled_reservations) || 0,
                totalHotels: Number(hotelSummary.total_hotels) || 0,
                registeredUsers: Number(userSummary.registered_users) || 0,
                payments: paymentSummary
            },
            statusCounts: Object.fromEntries(statusRows.map((row) => [
                row.reservation_status || 'unknown',
                Number(row.reservation_count) || 0
            ])),
            monthlyTrend: monthlyTrend.map((row) => ({
                month: row.month instanceof Date
                    ? row.month.toISOString().slice(0, 10)
                    : String(row.month).slice(0, 10),
                reservationCount: Number(row.reservation_count) || 0,
                bookingValue: Number(row.booking_value) || 0
            })),
            hotelPerformance: hotelPerformance.map((row) => ({
                hotelId: Number(row.hotel_id),
                hotelName: row.hotel_name,
                reservationCount: Number(row.reservation_count) || 0,
                guestCount: Number(row.guest_count) || 0,
                confirmedCount: Number(row.confirmed_count) || 0,
                bookingValue: Number(row.booking_value) || 0,
                roomCount: Number(row.room_count) || 0
            }))
        });
    } catch (error) {
        console.error('Error generating reports:', error.message);
        return res.status(500).json({ message: 'Server error while generating reports' });
    }
};

exports.getSettingsProfile = async (req, res) => {
    try {
        const [users] = await db.query(
            'SELECT user_id, name, email, phone, role FROM users WHERE user_id = ? AND role = ?',
            [req.user.userId, 'super_admin']
        );
        if (!users.length) return res.status(404).json({ message: 'Super-admin account not found.' });

        const user = users[0];
        return res.json({
            profile: {
                userId: user.user_id,
                name: user.name,
                email: user.email,
                phone: user.phone,
                role: user.role
            }
        });
    } catch (error) {
        console.error('Error loading super-admin settings profile:', error.message);
        return res.status(500).json({ message: 'Server error while loading account settings.' });
    }
};

exports.updateSettingsProfile = async (req, res) => {
    const body = req.body || {};
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const phone = typeof body.phone === 'string' ? body.phone.trim() : '';

    if (
        !name ||
        name.length > 150 ||
        !email ||
        email.length > 255 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
        phone.length > 32
    ) {
        return res.status(400).json({
            message: 'Enter a name, valid email address, and phone number no longer than 32 characters.'
        });
    }

    try {
        const [users] = await db.query(
            'SELECT user_id FROM users WHERE user_id = ? AND role = ?',
            [req.user.userId, 'super_admin']
        );
        if (!users.length) return res.status(404).json({ message: 'Super-admin account not found.' });

        const [existingUsers] = await db.query(
            'SELECT user_id FROM users WHERE email = ? AND user_id != ?',
            [email, req.user.userId]
        );
        if (existingUsers.length) {
            return res.status(409).json({ message: 'Email address is already registered.' });
        }

        await db.query(
            'UPDATE users SET name = ?, email = ?, phone = ? WHERE user_id = ? AND role = ?',
            [name, email, phone || null, req.user.userId, 'super_admin']
        );

        return res.json({
            message: 'Account profile updated successfully.',
            profile: {
                userId: req.user.userId,
                name,
                email,
                phone: phone || null,
                role: 'super_admin'
            }
        });
    } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') {
            return res.status(409).json({ message: 'Email address is already registered.' });
        }
        console.error('Error updating super-admin settings profile:', error.message);
        return res.status(500).json({ message: 'Server error while updating account settings.' });
    }
};

exports.updateSettingsPassword = async (req, res) => {
    const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

    if (
        !currentPassword ||
        Buffer.byteLength(newPassword, 'utf8') < 8 ||
        Buffer.byteLength(newPassword, 'utf8') > 72
    ) {
        return res.status(400).json({
            message: 'Enter your current password and a new password between 8 and 72 bytes.'
        });
    }
    if (currentPassword === newPassword) {
        return res.status(400).json({ message: 'Your new password must be different from your current password.' });
    }

    try {
        const [users] = await db.query(
            'SELECT user_id, password FROM users WHERE user_id = ? AND role = ?',
            [req.user.userId, 'super_admin']
        );
        if (!users.length) return res.status(404).json({ message: 'Super-admin account not found.' });

        const matches = await bcrypt.compare(currentPassword, users[0].password);
        if (!matches) return res.status(400).json({ message: 'Current password is incorrect.' });

        const passwordHash = await bcrypt.hash(newPassword, 10);
        await db.query(
            'UPDATE users SET password = ?, reset_token = NULL, reset_token_expires = NULL WHERE user_id = ? AND role = ?',
            [passwordHash, req.user.userId, 'super_admin']
        );

        return res.json({ message: 'Password changed successfully.' });
    } catch (error) {
        console.error('Error changing super-admin password:', error.message);
        return res.status(500).json({ message: 'Server error while changing password.' });
    }
};