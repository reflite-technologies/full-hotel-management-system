const hotelAdminRoles = new Set(['admin', 'hotel_admin']);

function subscriptionIsActive(subscription) {
    return Boolean(
        subscription &&
        (Number(subscription.trial_active) === 1 || Number(subscription.plan_active) === 1)
    );
}

function createRequireActiveSubscription(loadSubscription) {
    return async function requireActiveSubscription(req, res, next) {
        if (req.user.role === 'super_admin') return next();

        const hotelId = Number(req.user.hotel_id);
        if (!Number.isSafeInteger(hotelId) || hotelId < 1) {
            return res.status(403).json({
                code: 'HOTEL_SUBSCRIPTION_REQUIRED',
                message: 'Your account is not assigned to a subscribed hotel.'
            });
        }

        try {
            const subscription = await loadSubscription(hotelId);
            if (subscriptionIsActive(subscription)) {
                return next();
            }

            const isHotelAdmin = hotelAdminRoles.has(req.user.role);
            return res.status(isHotelAdmin ? 402 : 403).json({
                code: 'HOTEL_SUBSCRIPTION_REQUIRED',
                message: 'This hotel subscription has expired or requires payment.',
                ...(isHotelAdmin ? { redirect: '/administrator/payment-plan.html' } : {})
            });
        } catch (error) {
            console.error('Unable to verify hotel subscription:', error.message);
            return res.status(500).json({ message: 'Unable to verify hotel subscription.' });
        }
    };
}

const requireActiveSubscription = createRequireActiveSubscription(async (hotelId) => {
    const db = require('../config/db');
    const [[subscription]] = await db.query(
        `SELECT status,
                (status = 'trialing' AND trial_ends_at > UTC_TIMESTAMP()) AS trial_active,
                (status = 'active' AND period_ends_at > UTC_TIMESTAMP()) AS plan_active
         FROM hotel_subscriptions
         WHERE hotel_id = ?`,
        [hotelId]
    );
    return subscription;
});

module.exports = { createRequireActiveSubscription, requireActiveSubscription, subscriptionIsActive };
