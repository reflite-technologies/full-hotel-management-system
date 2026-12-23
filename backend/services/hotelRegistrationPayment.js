const { getPlan } = require('./subscriptionPlans');
const { normalizePhoneNumber } = require('./mpesaDaraja');

async function processHotelRegistrationCallback(connection, registration, callback) {
    if (registration.status !== 'payment_pending') {
        return 'Callback already processed.';
    }

    if (Number(callback.ResultCode) !== 0) {
        await connection.query(
            `UPDATE hotel_registrations
             SET status = 'payment_failed', result_description = ?, completed_at = UTC_TIMESTAMP()
             WHERE registration_id = ? AND status = 'payment_pending'`,
            [
                String(callback.ResultDesc || 'M-Pesa payment was not completed.').slice(0, 255),
                registration.registration_id
            ]
        );
        return 'Registration payment failure recorded.';
    }

    const metadata = new Map(
        (Array.isArray(callback.CallbackMetadata?.Item) ? callback.CallbackMetadata.Item : [])
            .filter((item) => item && typeof item.Name === 'string')
            .map((item) => [item.Name, item.Value])
    );
    const receipt = metadata.get('MpesaReceiptNumber');
    const callbackAmount = Number(metadata.get('Amount'));
    const callbackPhone = normalizePhoneNumber(String(metadata.get('PhoneNumber') || ''));
    const validPayment = typeof receipt === 'string' &&
        receipt.length > 0 &&
        callbackAmount === Number(registration.amount) &&
        callbackPhone === registration.mpesa_phone_number;
    if (!validPayment) {
        await connection.query(
            `UPDATE hotel_registrations
             SET status = 'payment_review',
                 result_description = 'Payment details require manual verification.',
                 completed_at = UTC_TIMESTAMP()
             WHERE registration_id = ? AND status = 'payment_pending'`,
            [registration.registration_id]
        );
        console.error(`M-Pesa callback details did not match hotel registration ${registration.registration_id}.`);
        return 'Registration payment recorded for manual verification.';
    }

    const plan = getPlan(registration.plan_code);
    if (!plan || plan.months < 1 || Number(registration.amount) !== plan.amount) {
        throw new Error('The hotel registration subscription plan is invalid.');
    }
    const [updated] = await connection.query(
        `UPDATE hotel_registrations
         SET status = 'approval_pending', mpesa_receipt_number = ?,
             result_description = 'Payment confirmed; awaiting Super Admin approval',
             completed_at = UTC_TIMESTAMP()
         WHERE registration_id = ? AND status = 'payment_pending'`,
        [receipt, registration.registration_id]
    );
    if (updated.affectedRows !== 1) {
        return 'Registration callback already processed.';
    }
    return 'Registration payment confirmed and awaiting Super Admin approval.';
}

module.exports = { processHotelRegistrationCallback };
