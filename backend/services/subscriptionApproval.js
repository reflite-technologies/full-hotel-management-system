const { getPlan } = require('./subscriptionPlans');

async function applySubscriptionPaymentApproval(connection, paymentId, approvedBy) {
    const [[payment]] = await connection.query(
        `SELECT id, hotel_id, plan_code, status
         FROM subscription_payments
         WHERE id = ?
         FOR UPDATE`,
        [paymentId]
    );
    if (!payment) {
        return { status: 404, message: 'Subscription payment not found.' };
    }
    if (payment.status === 'approved') {
        return { status: 200, message: 'This subscription payment was already approved.' };
    }
    if (payment.status !== 'approval_pending') {
        return {
            status: 409,
            message: 'Only M-Pesa payments confirmed by the callback can be approved.'
        };
    }

    const plan = getPlan(payment.plan_code);
    if (!plan || plan.months < 1) {
        throw new Error('The confirmed subscription payment has an invalid plan.');
    }
    const [[subscription]] = await connection.query(
        'SELECT hotel_id FROM hotel_subscriptions WHERE hotel_id = ? FOR UPDATE',
        [payment.hotel_id]
    );
    if (!subscription) {
        return { status: 404, message: 'The hotel subscription record was not found.' };
    }

    await connection.query(
        `UPDATE hotel_subscriptions
         SET period_ends_at = DATE_ADD(
                 GREATEST(UTC_TIMESTAMP(), COALESCE(period_ends_at, trial_ends_at, UTC_TIMESTAMP())),
                 INTERVAL ${plan.months} MONTH
             ),
             trial_ends_at = NULL,
             status = 'active',
             plan_code = ?
         WHERE hotel_id = ?`,
        [plan.code, payment.hotel_id]
    );
    const [updated] = await connection.query(
        `UPDATE subscription_payments
         SET status = 'approved', approved_by = ?, approved_at = UTC_TIMESTAMP(),
             result_description = 'Payment approved by Super Admin'
         WHERE id = ? AND status = 'approval_pending'`,
        [approvedBy, paymentId]
    );
    if (updated.affectedRows !== 1) {
        return { status: 409, message: 'This payment is no longer awaiting approval.' };
    }

    return { status: 200, message: 'Payment approved and hotel subscription activated.' };
}

module.exports = { applySubscriptionPaymentApproval };
