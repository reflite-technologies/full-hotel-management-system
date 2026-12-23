const express = require('express');
const router = express.Router();
const {
    createReservation,
    getReservations,
    getUserReservations,
    updateReservationStatus,
    cancelGuestReservation
} = require('../controllers/reservationcontroller');
const { verifyToken, verifyAdminOrStaff } = require('../middleware/authMiddleware');
const { requireActiveSubscription } = require('../middleware/subscriptionMiddleware');

router.post('/', verifyToken, requireActiveSubscription, createReservation);
router.get('/', verifyToken, requireActiveSubscription, getReservations);

// Route for logged-in users to view their own reservations
router.get('/my-reservations', verifyToken, requireActiveSubscription, getUserReservations);
router.patch('/:id/cancel', verifyToken, requireActiveSubscription, cancelGuestReservation);
// Route for staff/admin to update reservation status
router.patch('/:id/status', verifyAdminOrStaff, requireActiveSubscription, updateReservationStatus);

module.exports = router;