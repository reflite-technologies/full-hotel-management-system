const express = require('express');
const router = express.Router();
const { verifySuperAdmin } = require('../middleware/authMiddleware');
const {
    getOverview,
    getHotels,
    createHotel,
    getHotelRegistrations,
    approveHotelRegistration,
    confirmCashHotelRegistration,
    updateHotelRegistration,
    deleteHotelRegistration,
    updateHotel,
    deleteHotel,
    getUsers,
    createUser,
    updateUser,
    deleteUser,
    getReservations,
    updateReservationStatus,
    getPayments,
    getSubscriptionPayments,
    approveSubscriptionPayment,
    getSuperAdminNotifications,
    markSuperAdminNotificationRead,
    deleteSuperAdminNotification,
    markAllSuperAdminNotificationsRead,
    getReports,
    getSettingsProfile,
    updateSettingsProfile,
    updateSettingsPassword
} = require('../controllers/super-admin-controller');

// All Super Admin routes require a valid JWT with role === 'super_admin'
router.use(verifySuperAdmin);

router.get('/overview', getOverview);
router.get('/hotels', getHotels);
router.post('/hotels', createHotel);
router.get('/hotel-registrations', getHotelRegistrations);
router.put('/hotel-registrations/:registrationId', updateHotelRegistration);
router.delete('/hotel-registrations/:registrationId', deleteHotelRegistration);
router.post('/hotel-registrations/:registrationId/confirm-cash', confirmCashHotelRegistration);
router.post('/hotel-registrations/:registrationId/approve', approveHotelRegistration);
router.put('/hotels/:hotelId', updateHotel);
router.delete('/hotels/:hotelId', deleteHotel);
router.get('/users', getUsers);
router.post('/users', createUser);
router.put('/users/:userId', updateUser);
router.delete('/users/:userId', deleteUser);
router.get('/reservations', getReservations);
router.patch('/reservations/:reservationId/status', updateReservationStatus);
router.get('/payments', getPayments);
router.get('/subscription-payments', getSubscriptionPayments);
router.post('/subscription-payments/:paymentId/approve', approveSubscriptionPayment);
router.get('/notifications', getSuperAdminNotifications);
router.patch('/notifications/read-all', markAllSuperAdminNotificationsRead);
router.patch('/notifications/:notificationId/read', markSuperAdminNotificationRead);
router.delete('/notifications/:notificationId', deleteSuperAdminNotification);
router.get('/reports', getReports);
router.get('/settings/profile', getSettingsProfile);
router.put('/settings/profile', updateSettingsProfile);
router.put('/settings/password', updateSettingsPassword);

module.exports = router;