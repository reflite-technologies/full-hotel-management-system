const express = require('express');
const {
    getSubscriptionStatus,
    startSubscriptionCheckout,
    receiveMpesaCallback
} = require('../controllers/subscriptionController');
const { verifyToken } = require('../middleware/authMiddleware');

const router = express.Router();

router.post('/mpesa/callback', receiveMpesaCallback);
router.use(verifyToken, (req, res, next) => {
    if (!['admin', 'hotel_admin'].includes(req.user.role)) {
        return res.status(403).json({ message: 'Hotel administrator access required.' });
    }
    return next();
});
router.get('/status', getSubscriptionStatus);
router.post('/checkout', startSubscriptionCheckout);

module.exports = router;
