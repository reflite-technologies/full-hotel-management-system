const express = require('express');
const {
    getDashboard,
    getProfile,
    saveProfile,
    updatePassword,
    listRooms,
    listGuests,
    createGuest,
    listReservations,
    createReservation,
    updateReservationStatus,
    getAttendance,
    saveAttendance,
    listPayments,
    createPayment
} = require('../controllers/receptionistController');
const { verifyToken } = require('../middleware/authMiddleware');
const { requireActiveSubscription } = require('../middleware/subscriptionMiddleware');

const router = express.Router();

const verifyReceptionist = (req, res, next) => {
    if (req.user.role !== 'receptionist') {
        return res.status(403).json({ message: 'Receptionist access required.' });
    }
    return next();
};

router.use(verifyToken, verifyReceptionist, requireActiveSubscription);

router.get('/dashboard', getDashboard);
router.get('/profile', getProfile);
router.put('/profile', saveProfile);
router.put('/password', updatePassword);
router.get('/rooms', listRooms);
router.get('/guests', listGuests);
router.post('/guests', createGuest);
router.get('/reservations', listReservations);
router.post('/reservations', createReservation);
router.patch('/reservations/:id/status', updateReservationStatus);
router.get('/attendance', getAttendance);
router.put('/attendance', saveAttendance);
router.get('/payments', listPayments);
router.post('/payments', createPayment);

module.exports = router;
