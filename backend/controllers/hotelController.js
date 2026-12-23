const db = require('../config/db');
const { getPlan } = require('../services/subscriptionPlans');
const { HOTEL_CURRENCY } = require('../services/hotelCurrency');
const { normalizePhoneNumber, startStkPush } = require('../services/mpesaDaraja');
const hotelDashboardRoles = new Set(['admin', 'hotel_admin', 'staff', 'receptionist', 'manager']);

const maximumLogoBytes = 1.5 * 1024 * 1024;

function isValidLogo(logo) {
    if (typeof logo !== 'string') return false;

    const match = logo.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/);
    if (!match) return false;

    const [, type, encodedImage] = match;
    const image = Buffer.from(encodedImage, 'base64');
    if (!image.length || image.length > maximumLogoBytes || image.toString('base64') !== encodedImage) {
        return false;
    }

    if (type === 'png') {
        return image.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    }
    if (type === 'jpeg') {
        return image[0] === 0xff && image[1] === 0xd8 && image[2] === 0xff;
    }
    return image.subarray(0, 4).toString() === 'RIFF' &&
        image.subarray(8, 12).toString() === 'WEBP';
}

function validateHotel(body, { requireLogo = true } = {}) {
    const values = body && typeof body === 'object' && !Array.isArray(body) ? body : {};
    const hotel = {
        hotel_name: typeof values.hotel_name === 'string' ? values.hotel_name.trim() : '',
        location: typeof values.location === 'string' ? values.location.trim() : '',
        website: typeof values.website === 'string' ? values.website.trim() : '',
        business_email: typeof values.business_email === 'string' ? values.business_email.trim() : '',
        hotel_phone_number: typeof values.hotel_phone_number === 'string'
            ? values.hotel_phone_number.trim()
            : '',
        logo: values.logo
    };

    if (!hotel.hotel_name || hotel.hotel_name.length > 100) {
        return { error: 'Hotel name is required and must be 100 characters or fewer.' };
    }
    if (!hotel.location || hotel.location.length > 255) {
        return { error: 'Hotel location is required and must be 255 characters or fewer.' };
    }
    if (hotel.website.length > 255) {
        return { error: 'Website must be 255 characters or fewer.' };
    }
    try {
        const websiteUrl = new URL(hotel.website);
        if (!['http:', 'https:'].includes(websiteUrl.protocol)) throw new Error('Unsupported website protocol');
    } catch {
        return { error: 'Enter a valid website URL beginning with http:// or https://.' };
    }
    if (
        !hotel.business_email ||
        hotel.business_email.length > 255 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(hotel.business_email)
    ) {
        return { error: 'Enter a valid business email address.' };
    }
    const phoneDigits = hotel.hotel_phone_number.replace(/\D/g, '').length;
    if (!/^[+()\d.\-\s]{7,32}$/.test(hotel.hotel_phone_number) || phoneDigits < 7 || phoneDigits > 15) {
        return { error: 'Enter a valid business phone number.' };
    }
    if (hotel.logo === undefined && !requireLogo) {
        return { hotel };
    }
    if (!isValidLogo(hotel.logo)) {
        return { error: 'Upload a valid PNG, JPEG or WebP logo up to 1.5 MB.' };
    }

    return { hotel };
}

exports.validateHotel = validateHotel;

function parseHotelId(value) {
    if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) return null;
    const hotelId = Number(value);
    return Number.isSafeInteger(hotelId) ? hotelId : null;
}

exports.getMyHotel = async (req, res) => {
    if (!hotelDashboardRoles.has(req.user.role)) {
        return res.status(403).json({ message: 'Hotel administrator access required.' });
    }

    const hotelId = Number(req.user.hotel_id);
    if (!Number.isSafeInteger(hotelId) || hotelId < 1) {
        return res.status(409).json({ message: 'Your account is not assigned to a hotel.' });
    }

    try {
        const [hotels] = await db.query(
            'SELECT hotel_id, hotel_name, location, website, business_email, hotel_phone_number, logo FROM hotels WHERE hotel_id = ?',
            [hotelId]
        );
        if (!hotels.length) {
            return res.status(404).json({ message: 'The hotel assigned to your account was not found.' });
        }

        const hotel = hotels[0];
        return res.json({ hotel: { ...hotel, currency: HOTEL_CURRENCY } });
    } catch (error) {
        console.error('Error loading assigned hotel:', error.message);
        return res.status(500).json({ message: 'Server error while loading your hotel.' });
    }
};

exports.submitHotelRegistration = async (req, res) => {
    const { hotel, error: validationError } = validateHotel(req.body);
    if (validationError) return res.status(400).json({ message: validationError });

    const planCode = typeof req.body?.plan_code === 'string' ? req.body.plan_code : 'monthly';
    const plan = getPlan(planCode);
    if (!plan || plan.code === 'trial') {
        return res.status(400).json({ message: 'Choose a paid hotel subscription plan.' });
    }
    const paymentMethod = req.body?.payment_method === undefined ? 'mpesa' : req.body.payment_method;
    if (!['mpesa', 'cash'].includes(paymentMethod)) {
        return res.status(400).json({ message: 'Choose M-Pesa or cash as the registration payment method.' });
    }
    const phoneNumber = paymentMethod === 'mpesa'
        ? normalizePhoneNumber(req.body?.mpesa_phone_number)
        : null;
    if (paymentMethod === 'mpesa' && !phoneNumber) {
        return res.status(400).json({ message: 'Enter a valid Kenyan M-Pesa number for immediate payment.' });
    }
    const registrationStatus = paymentMethod === 'cash' ? 'cash_verification_pending' : 'payment_pending';
    const resultDescription = paymentMethod === 'cash'
        ? 'Cash payment reported; awaiting Super Admin verification'
        : '';

    let registrationId;
    let connection;
    try {
        connection = await db.getConnection();
        await connection.beginTransaction();
        const [[existingHotel]] = await connection.query(
            'SELECT hotel_id FROM hotels WHERE hotel_name = ? LIMIT 1',
            [hotel.hotel_name]
        );
        if (existingHotel) {
            await connection.rollback();
            return res.status(409).json({ message: 'A hotel with this name already exists.' });
        }
        const [[existingRegistration]] = await connection.query(
            `SELECT registration_id FROM hotel_registrations
             WHERE hotel_name = ? AND status IN
                 ('payment_pending', 'payment_review', 'approval_pending', 'cash_verification_pending')
             LIMIT 1`,
            [hotel.hotel_name]
        );
        if (existingRegistration) {
            await connection.rollback();
            return res.status(409).json({
                message: 'A registration for this hotel is already awaiting payment confirmation or approval.'
            });
        }
        const [result] = await connection.query(
            `INSERT INTO hotel_registrations
                (hotel_name, location, website, business_email, hotel_phone_number, logo,
                 plan_code, amount, payment_method, mpesa_phone_number, status, result_description)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                hotel.hotel_name,
                hotel.location,
                hotel.website,
                hotel.business_email,
                hotel.hotel_phone_number,
                hotel.logo,
                plan.code,
                plan.amount,
                paymentMethod,
                phoneNumber,
                registrationStatus,
                resultDescription
            ]
        );
        registrationId = result.insertId;
        await connection.commit();
    } catch (error) {
        if (connection) {
            try {
                await connection.rollback();
            } catch (rollbackError) {
                console.error('Unable to roll back hotel registration submission:', rollbackError.message);
            }
        }
        console.error('Unable to save pending hotel registration:', error.message);
        return res.status(500).json({ message: 'Unable to prepare hotel registration and payment.' });
    } finally {
        connection?.release();
    }

    if (paymentMethod === 'cash') {
        return res.status(202).json({
            message: 'Cash payment registration recorded. A Super Admin must verify receipt before the hotel is added.',
            registration: {
                registration_id: registrationId,
                plan_code: plan.code,
                amount: plan.amount,
                payment_method: paymentMethod,
                status: registrationStatus
            }
        });
    }

    let checkout;
    try {
        checkout = await startStkPush({
            amount: plan.amount,
            phoneNumber,
            accountReference: `REG${registrationId}`,
            transactionDescription: `${plan.name} hotel plan`
        });
    } catch (error) {
        const status = error.paymentMayHaveStarted ? 'payment_pending' : 'payment_failed';
        const description = String(error.message || 'Unable to start M-Pesa payment.').slice(0, 255);
        try {
            await db.query(
                `UPDATE hotel_registrations
                 SET status = ?, result_description = ?
                 WHERE registration_id = ? AND status = 'payment_pending'`,
                [status, description, registrationId]
            );
        } catch (updateError) {
            console.error('Unable to record hotel registration checkout failure:', updateError.message);
        }
        console.error('Unable to start hotel registration payment:', error.message);
        return res.status(503).json({
            message: error.paymentMayHaveStarted
                ? 'M-Pesa may have received the payment request. Do not submit again until its status is confirmed.'
                : error.message || 'Unable to start M-Pesa payment.'
        });
    }

    try {
        await db.query(
            `UPDATE hotel_registrations
             SET merchant_request_id = ?, checkout_request_id = ?
             WHERE registration_id = ? AND status = 'payment_pending'`,
            [checkout.merchantRequestId, checkout.checkoutRequestId, registrationId]
        );
    } catch (error) {
        console.error('M-Pesa accepted a hotel registration payment but its identifiers could not be saved:', error.message);
        return res.status(503).json({
            message: 'M-Pesa may have received the payment request, but the checkout could not be recorded. Do not submit again until its status is confirmed.'
        });
    }

    return res.status(202).json({
        message: `${checkout.customerMessage} Your hotel will be added after the payment is confirmed and approved by a Super Admin.`,
        registration: {
            registration_id: registrationId,
            plan_code: plan.code,
            amount: plan.amount,
            payment_method: paymentMethod,
            status: 'payment_pending'
        }
    });
};

exports.createHotel = exports.submitHotelRegistration;

exports.updateHotel = async (req, res) => {
    const hotelId = parseHotelId(req.params.hotelId);
    if (!hotelId) {
        return res.status(400).json({ message: 'A valid hotel ID is required.' });
    }

    const { hotel, error: validationError } = validateHotel(req.body, { requireLogo: false });
    if (validationError) return res.status(400).json({ message: validationError });

    try {
        const [hotelRows] = await db.query(
            'SELECT hotel_id FROM hotels WHERE hotel_id = ?',
            [hotelId]
        );
        if (!hotelRows.length) return res.status(404).json({ message: 'Hotel not found.' });

        const [existingHotels] = await db.query(
            'SELECT hotel_id FROM hotels WHERE hotel_name = ? AND hotel_id <> ? LIMIT 1',
            [hotel.hotel_name, hotelId]
        );
        if (existingHotels.length) {
            return res.status(409).json({ message: 'A hotel with this name already exists.' });
        }

        const [result] = await db.query(
            `UPDATE hotels
             SET hotel_name = ?, location = ?, website = ?, business_email = ?,
                 hotel_phone_number = ?, logo = COALESCE(?, logo)
             WHERE hotel_id = ?`,
            [
                hotel.hotel_name,
                hotel.location,
                hotel.website,
                hotel.business_email,
                hotel.hotel_phone_number,
                hotel.logo === undefined ? null : hotel.logo,
                hotelId
            ]
        );
        if (!result.affectedRows) {
            const [stillExists] = await db.query(
                'SELECT hotel_id FROM hotels WHERE hotel_id = ?',
                [hotelId]
            );
            if (!stillExists.length) return res.status(404).json({ message: 'Hotel not found.' });
        }

        return res.json({ message: 'Hotel details updated successfully.' });
    } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') {
            return res.status(409).json({ message: 'A hotel with this name already exists.' });
        }
        console.error('Error updating hotel:', error.message);
        return res.status(500).json({ message: 'Server error while updating hotel.' });
    }
};

exports.deleteHotel = async (req, res) => {
    const hotelId = parseHotelId(req.params.hotelId);
    if (!hotelId) {
        return res.status(400).json({ message: 'A valid hotel ID is required.' });
    }

    try {
        const [hotels] = await db.query('SELECT hotel_id FROM hotels WHERE hotel_id = ?', [hotelId]);
        if (!hotels.length) return res.status(404).json({ message: 'Hotel not found.' });

        const [[references]] = await db.query(
            `SELECT
                (SELECT COUNT(*) FROM rooms WHERE hotel_id = ?) AS rooms,
                (SELECT COUNT(*) FROM reservations WHERE hotel_id = ?) AS reservations,
                (SELECT COUNT(*) FROM users WHERE hotel_id = ?) AS users,
                (SELECT COUNT(*) FROM guest_hotels WHERE hotel_id = ?) AS guestLinks`,
            [hotelId, hotelId, hotelId, hotelId]
        );
        const recordLabels = {
            rooms: 'room',
            reservations: 'reservation',
            users: 'user',
            guestLinks: 'guest link'
        };
        const linkedRecords = Object.entries(references)
            .filter(([, count]) => Number(count) > 0)
            .map(([type, count]) => `${count} ${recordLabels[type]}${Number(count) === 1 ? '' : 's'}`);

        if (linkedRecords.length) {
            return res.status(409).json({
                message: `This hotel cannot be deleted while it has linked records: ${linkedRecords.join(', ')}.`
            });
        }

        const [result] = await db.query('DELETE FROM hotels WHERE hotel_id = ?', [hotelId]);
        if (!result.affectedRows) return res.status(404).json({ message: 'Hotel not found.' });

        return res.json({ message: 'Hotel deleted successfully.' });
    } catch (error) {
        if (error.code === 'ER_ROW_IS_REFERENCED_2') {
            return res.status(409).json({
                message: 'This hotel cannot be deleted while it has linked records.'
            });
        }
        console.error('Error deleting hotel:', error.message);
        return res.status(500).json({ message: 'Server error while deleting hotel.' });
    }
};