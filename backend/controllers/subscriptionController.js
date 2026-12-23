const crypto = require('node:crypto');
const db = require('../config/db');
const { getPlan, publicPlans } = require('../services/subscriptionPlans');
const { getConfiguration, normalizePhoneNumber, startStkPush } = require('../services/mpesaDaraja');
const { processHotelRegistrationCallback } = require('../services/hotelRegistrationPayment');

function getHotelId(req) {
    const hotelId = Number(req.user.hotel_id);
    return Number.isSafeInteger(hotelId) && hotelId > 0 ? hotelId : null;
}

function callbackTokenMatches(receivedToken, expectedToken) {
    if (typeof receivedToken !== 'string' || typeof expectedToken !== 'string') return false;
    const received = Buffer.from(receivedToken);
    const expected = Buffer.from(expectedToken);
    return received.length === expected.length && crypto.timingSafeEqual(received, expected);
}

exports.getSubscriptionStatus = async (req, res) => {
    const hotelId = getHotelId(req);
    if (!hotelId) {
        return res.status(409).json({ message: 'Your account is not assigned to a hotel.' });
    }

    try {
        const [[subscription]] = await db.query(
            `SELECT plan_code, status, trial_ends_at, period_ends_at,
                    (status = 'trialing' AND trial_ends_at > UTC_TIMESTAMP()) AS trial_active,
                    (status = 'active' AND period_ends_at > UTC_TIMESTAMP()) AS plan_active
             FROM hotel_subscriptions
             WHERE hotel_id = ?`,
            [hotelId]
        );
        if (!subscription) {
            return res.status(404).json({ message: 'No payment plan is configured for this hotel.' });
        }

        const [[latestPayment]] = await db.query(
            `SELECT plan_code, amount, status, mpesa_receipt_number, result_description, created_at
             FROM subscription_payments
             WHERE hotel_id = ?
             ORDER BY id DESC LIMIT 1`,
            [hotelId]
        );
        const [[user]] = await db.query(
            'SELECT phone FROM users WHERE user_id = ? AND hotel_id = ?',
            [req.user.userId, hotelId]
        );
        const active = Number(subscription.trial_active) === 1 || Number(subscription.plan_active) === 1;
        const effectiveStatus = active
            ? subscription.status
            : subscription.status === 'pending'
                ? 'pending'
                : 'expired';

        return res.json({
            subscription: {
                plan_code: subscription.plan_code,
                status: effectiveStatus,
                trial_ends_at: subscription.trial_ends_at,
                period_ends_at: subscription.period_ends_at,
                active
            },
            latestPayment: latestPayment || null,
            phone: user?.phone || '',
            plans: publicPlans()
        });
    } catch (error) {
        console.error('Unable to load subscription status:', error.message);
        return res.status(500).json({ message: 'Unable to load subscription status.' });
    }
};

exports.startSubscriptionCheckout = async (req, res) => {
    const hotelId = getHotelId(req);
    if (!hotelId) {
        return res.status(409).json({ message: 'Your account is not assigned to a hotel.' });
    }
    const plan = getPlan(req.body?.plan_code);
    if (!plan || plan.code === 'trial') {
        return res.status(400).json({ message: 'Choose a paid subscription plan.' });
    }
    const phoneNumber = normalizePhoneNumber(req.body?.phone_number);
    if (!phoneNumber) {
        return res.status(400).json({ message: 'Enter a valid Kenyan M-Pesa number.' });
    }

    let paymentId;
    let connection;
    try {
        connection = await db.getConnection();
        await connection.beginTransaction();
        const [[subscription]] = await connection.query(
            `SELECT hotel_id, status, trial_ends_at,
                    (status = 'trialing' AND trial_ends_at > UTC_TIMESTAMP()) AS trial_active
             FROM hotel_subscriptions
             WHERE hotel_id = ?
             FOR UPDATE`,
            [hotelId]
        );
        if (!subscription) {
            await connection.rollback();
            return res.status(404).json({ message: 'No payment plan is configured for this hotel.' });
        }

        const [[pendingPayment]] = await connection.query(
            `SELECT id FROM subscription_payments
             WHERE hotel_id = ? AND status IN ('pending', 'review', 'approval_pending')
             ORDER BY id DESC LIMIT 1`,
            [hotelId]
        );
        if (pendingPayment) {
            await connection.rollback();
            return res.status(409).json({
                message: 'An M-Pesa payment is pending or requires verification. Resolve that payment before starting another checkout.'
            });
        }
        if (Number(subscription.trial_active) === 1) {
            await connection.rollback();
            return res.status(409).json({
                message: 'Your 7-day free trial is still active. M-Pesa checkout will be available after it ends.'
            });
        }

        const [result] = await connection.query(
            `INSERT INTO subscription_payments (hotel_id, plan_code, amount, phone_number, status)
             VALUES (?, ?, ?, ?, 'pending')`,
            [hotelId, plan.code, plan.amount, phoneNumber]
        );
        paymentId = result.insertId;
        await connection.query(
            `INSERT INTO payments
                (reservation_id, hotel_id, payment_type, subscription_payment_id, amount,
                 currency, payment_method, payment_status)
             VALUES (NULL, ?, 'subscription', ?, ?, 'KES', 'mpesa', 'pending')`,
            [hotelId, paymentId, plan.amount]
        );
        await connection.commit();
    } catch (error) {
        if (connection) {
            try {
                await connection.rollback();
            } catch (rollbackError) {
                console.error('Unable to roll back subscription checkout reservation:', rollbackError.message);
            }
        }
        console.error('Unable to reserve subscription checkout:', error.message);
        return res.status(500).json({ message: 'Unable to prepare M-Pesa checkout.' });
    } finally {
        connection?.release();
    }

    let checkout;
    try {
        checkout = await startStkPush({
            amount: plan.amount,
            phoneNumber,
            accountReference: `HOTEL${hotelId}`,
            transactionDescription: `${plan.name} plan`
        });
    } catch (error) {
        if (!error.paymentMayHaveStarted) {
            await db.query(
                `UPDATE subscription_payments
                 SET status = 'failed', result_description = ?
                 WHERE id = ? AND status = 'pending'`,
                [String(error.message || 'Unable to start M-Pesa payment.').slice(0, 255), paymentId]
            ).catch((updateError) => {
                console.error('Unable to record failed subscription checkout:', updateError.message);
            });
            await db.query(
                `UPDATE payments
                 SET payment_status = 'failed'
                 WHERE subscription_payment_id = ? AND payment_type = 'subscription' AND payment_status = 'pending'`,
                [paymentId]
            ).catch((updateError) => {
                console.error('Unable to update failed subscription payment in the finance ledger:', updateError.message);
            });
        }
        console.error('Unable to start subscription payment:', error.message);
        return res.status(503).json({
            message: error.paymentMayHaveStarted
                ? 'M-Pesa may have received the request. Do not retry until the payment status is confirmed.'
                : error.message || 'Unable to start M-Pesa payment.'
        });
    }

    try {
        await db.query(
            `UPDATE subscription_payments
             SET merchant_request_id = ?, checkout_request_id = ?
             WHERE id = ? AND status = 'pending'`,
            [checkout.merchantRequestId, checkout.checkoutRequestId, paymentId]
        );

        return res.status(202).json({
            message: checkout.customerMessage,
            payment: { plan_code: plan.code, amount: plan.amount, status: 'pending' }
        });
    } catch (error) {
        console.error('M-Pesa accepted a checkout but its identifiers could not be saved:', error.message);
        return res.status(503).json({
            message: 'M-Pesa may have received the request, but the checkout could not be recorded. Do not retry until the payment status is confirmed.'
        });
    }
};

exports.receiveMpesaCallback = async (req, res) => {
    const expectedToken = process.env.MPESA_CALLBACK_TOKEN;
    if (!callbackTokenMatches(req.query.token, expectedToken)) {
        return res.status(403).json({ message: 'Invalid M-Pesa callback token.' });
    }

    const callback = req.body?.Body?.stkCallback;
    const checkoutRequestId = callback?.CheckoutRequestID;
    if (typeof checkoutRequestId !== 'string' || !checkoutRequestId) {
        return res.status(400).json({ message: 'Invalid M-Pesa callback payload.' });
    }
    if (
        !['number', 'string'].includes(typeof callback.ResultCode) ||
        String(callback.ResultCode).trim() === '' ||
        !Number.isFinite(Number(callback.ResultCode))
    ) {
        return res.status(400).json({ message: 'Invalid M-Pesa callback result code.' });
    }

    let connection;
    try {
        connection = await db.getConnection();
        await connection.beginTransaction();
        const [[payment]] = await connection.query(
            `SELECT id, hotel_id, plan_code, amount, phone_number, status
             FROM subscription_payments
             WHERE checkout_request_id = ?
             FOR UPDATE`,
            [checkoutRequestId]
        );
        if (!payment) {
            const [[registration]] = await connection.query(
                `SELECT registration_id, plan_code, amount, mpesa_phone_number, status
                 FROM hotel_registrations
                 WHERE checkout_request_id = ?
                 FOR UPDATE`,
                [checkoutRequestId]
            );
            if (!registration) {
                await connection.rollback();
                return res.status(404).json({ message: 'M-Pesa checkout was not found.' });
            }
            const resultDescription = await processHotelRegistrationCallback(connection, registration, callback);
            await connection.commit();
            return res.json({ ResultCode: 0, ResultDesc: resultDescription });
        }
        if (payment.status !== 'pending') {
            await connection.commit();
            return res.json({ ResultCode: 0, ResultDesc: 'Callback already processed.' });
        }

        const resultCode = Number(callback.ResultCode);
        if (resultCode !== 0) {
            await connection.query(
                `UPDATE subscription_payments
                 SET status = 'failed', result_description = ?, completed_at = UTC_TIMESTAMP()
                 WHERE id = ?`,
                [String(callback.ResultDesc || 'M-Pesa payment was not completed.').slice(0, 255), payment.id]
            );
            await connection.query(
                `UPDATE payments
                 SET payment_status = 'failed'
                 WHERE subscription_payment_id = ? AND payment_type = 'subscription'`,
                [payment.id]
            );
            await connection.commit();
            return res.json({ ResultCode: 0, ResultDesc: 'Payment failure recorded.' });
        }

        const metadata = new Map(
            (callback.CallbackMetadata?.Item || []).map((item) => [item.Name, item.Value])
        );
        const receipt = metadata.get('MpesaReceiptNumber');
        const callbackAmount = Number(metadata.get('Amount'));
        const callbackPhone = normalizePhoneNumber(String(metadata.get('PhoneNumber') || ''));
        if (
            typeof receipt !== 'string' ||
            !receipt ||
            callbackAmount !== Number(payment.amount) ||
            callbackPhone !== payment.phone_number
        ) {
            const resultDescription = 'Payment details require manual verification.';
            await connection.query(
                `UPDATE subscription_payments
                 SET status = 'review', result_description = ?, completed_at = UTC_TIMESTAMP()
                 WHERE id = ? AND status = 'pending'`,
                [resultDescription, payment.id]
            );
            await connection.commit();
            console.error(`M-Pesa callback details did not match subscription payment ${payment.id}.`);
            return res.json({ ResultCode: 0, ResultDesc: 'Payment details recorded for manual verification.' });
        }

        const plan = getPlan(payment.plan_code);
        if (!plan || plan.months < 1) {
            throw new Error('The paid subscription plan is invalid.');
        }
        const [updated] = await connection.query(
            `UPDATE subscription_payments
             SET status = 'approval_pending', mpesa_receipt_number = ?, result_description = 'Payment confirmed; awaiting Super Admin approval',
                 completed_at = UTC_TIMESTAMP()
             WHERE id = ? AND status = 'pending'`,
            [receipt, payment.id]
        );
        if (updated.affectedRows !== 1) {
            await connection.rollback();
            return res.json({ ResultCode: 0, ResultDesc: 'Payment callback already processed.' });
        }
        const [ledgerUpdated] = await connection.query(
            `UPDATE payments
             SET payment_status = 'paid', transaction_reference = ?, paid_at = UTC_TIMESTAMP()
             WHERE subscription_payment_id = ? AND payment_type = 'subscription'`,
            [receipt, payment.id]
        );
        if (ledgerUpdated.affectedRows !== 1) {
            throw new Error(`Finance ledger row for subscription payment ${payment.id} was not found.`);
        }

        await connection.commit();
        return res.json({ ResultCode: 0, ResultDesc: 'Payment confirmed and awaiting Super Admin approval.' });
    } catch (error) {
        if (connection) {
            try {
                await connection.rollback();
            } catch (rollbackError) {
                console.error('Unable to roll back M-Pesa subscription callback:', rollbackError.message);
            }
        }
        console.error('Unable to process M-Pesa subscription callback:', error.message);
        return res.status(500).json({ message: 'Unable to process M-Pesa payment callback.' });
    } finally {
        connection?.release();
    }
};
