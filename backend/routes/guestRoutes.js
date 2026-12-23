const express = require('express');
const {
    getDashboard,
    getBranding,
    getInvoice,
    getRooms,
    getProfile,
    updateProfile,
    getSettings,
    updateSettings,
    getServices,
    createService,
    checkInReservation,
    getPayments,
    createPayment
} = require('../controllers/guestController');
const { verifyToken } = require('../middleware/authMiddleware');
const { requireActiveSubscription } = require('../middleware/subscriptionMiddleware');

const router = express.Router();

router.use(verifyToken, requireActiveSubscription);

router.get('/dashboard', getDashboard);
router.get('/branding', getBranding);
router.get('/invoice', getInvoice);
router.get('/rooms', getRooms);
router.get('/profile', getProfile);
router.put('/profile', updateProfile);
router.get('/settings', getSettings);
router.put('/settings', updateSettings);
router.get('/services', getServices);
router.post('/services', createService);
router.patch('/reservations/:id/check-in', checkInReservation);
router.get('/payments', getPayments);
router.post('/payments', createPayment);

module.exports = router;
