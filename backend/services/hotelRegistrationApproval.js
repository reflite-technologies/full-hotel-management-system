const { getPlan } = require('./subscriptionPlans');
const { HOTEL_CURRENCY } = require('./hotelCurrency');

async function approveHotelRegistration(connection, registrationId, approvedBy, submittedCashReference = null) {
    const [[registration]] = await connection.query(
        `SELECT registration_id, hotel_id, hotel_name, location, website, business_email,
                hotel_phone_number, logo, plan_code, amount, mpesa_phone_number,
                payment_method, mpesa_receipt_number, cash_reference, status
         FROM hotel_registrations
         WHERE registration_id = ?
         FOR UPDATE`,
        [registrationId]
    );
    if (!registration) {
        return { status: 404, message: 'Hotel registration not found.' };
    }
    if (registration.status === 'approved') {
        return {
            status: 200,
            message: 'This hotel registration was already approved.',
            hotelId: registration.hotel_id
        };
    }
    const isCashPayment = registration.payment_method === 'cash';
    const expectedStatus = isCashPayment ? 'cash_verification_pending' : 'approval_pending';
    if (
        !['cash', 'mpesa'].includes(registration.payment_method) ||
        registration.status !== expectedStatus ||
        (!isCashPayment && !registration.mpesa_receipt_number)
    ) {
        return {
            status: 409,
            message: isCashPayment
                ? 'Only cash registrations awaiting Super Admin verification can be approved.'
                : 'Only registrations with callback-confirmed M-Pesa payments can be approved.'
        };
    }
    if (
        submittedCashReference !== null &&
        (typeof submittedCashReference !== 'string' || submittedCashReference.trim().length > 100)
    ) {
        return { status: 400, message: 'Cash receipt/reference must be 100 characters or fewer.' };
    }
    const cashReference = isCashPayment
        ? (submittedCashReference?.trim() || null)
        : null;

    const plan = getPlan(registration.plan_code);
    if (!plan || plan.months < 1 || Number(registration.amount) !== plan.amount) {
        throw new Error('The confirmed hotel registration has an invalid subscription plan or amount.');
    }

    const [[existingHotel]] = await connection.query(
        'SELECT hotel_id FROM hotels WHERE hotel_name = ? LIMIT 1',
        [registration.hotel_name]
    );
    if (existingHotel) {
        return { status: 409, message: 'A hotel with this name already exists.' };
    }

    const [hotelResult] = await connection.query(
        `INSERT INTO hotels
            (hotel_name, location, website, business_email, hotel_phone_number, logo)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
            registration.hotel_name,
            registration.location,
            registration.website,
            registration.business_email,
            registration.hotel_phone_number,
            registration.logo
        ]
    );
    const hotelId = hotelResult.insertId;
    await connection.query(
        `INSERT INTO hotel_subscriptions (hotel_id, plan_code, status, period_ends_at)
         VALUES (?, ?, 'active', DATE_ADD(UTC_TIMESTAMP(), INTERVAL ${plan.months} MONTH))`,
        [hotelId, plan.code]
    );
    const [subscriptionPayment] = await connection.query(
        `INSERT INTO subscription_payments
            (hotel_id, plan_code, amount, phone_number, payment_method, mpesa_receipt_number,
             cash_reference, status, result_description, completed_at, approved_by, approved_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'approved', ?, UTC_TIMESTAMP(), ?, UTC_TIMESTAMP())`,
        [
            hotelId,
            plan.code,
            plan.amount,
            isCashPayment ? null : registration.mpesa_phone_number,
            registration.payment_method,
            registration.mpesa_receipt_number,
            cashReference,
            isCashPayment ? 'Cash payment verified by Super Admin' : 'Payment and hotel registration approved',
            approvedBy
        ]
    );
    await connection.query(
        `INSERT INTO payments
            (reservation_id, hotel_id, user_id, payment_type, subscription_payment_id, amount,
             currency, payment_method, payment_status, transaction_reference, paid_at)
         VALUES (NULL, ?, NULL, 'subscription', ?, ?, ?, ?, 'paid', ?, UTC_TIMESTAMP())`,
        [
            hotelId,
            subscriptionPayment.insertId,
            plan.amount,
            HOTEL_CURRENCY,
            registration.payment_method,
            isCashPayment ? cashReference : registration.mpesa_receipt_number
        ]
    );
    await connection.query(
        `UPDATE hotel_registrations
         SET status = 'approved', hotel_id = ?, approved_by = ?, approved_at = UTC_TIMESTAMP(),
             cash_reference = ?, result_description = ?
         WHERE registration_id = ? AND status = ?`,
        [
            hotelId,
            approvedBy,
            cashReference,
            isCashPayment ? 'Cash payment verified by Super Admin' : 'Payment and hotel registration approved',
            registrationId,
            expectedStatus
        ]
    );

    return {
        status: 200,
        message: isCashPayment
            ? 'Cash payment verified and hotel registration completed.'
            : 'Payment approved and hotel registration completed.',
        hotelId,
        receipt: {
            receipt_number: `SUB-${String(subscriptionPayment.insertId).padStart(8, '0')}`,
            payment_id: subscriptionPayment.insertId,
            hotel_id: hotelId,
            hotel_name: registration.hotel_name,
            plan_code: plan.code,
            amount: plan.amount,
            currency: HOTEL_CURRENCY,
            payment_method: registration.payment_method,
            external_reference: isCashPayment ? cashReference : registration.mpesa_receipt_number,
            issued_at: new Date().toISOString()
        }
    };
}

module.exports = { approveHotelRegistration };
