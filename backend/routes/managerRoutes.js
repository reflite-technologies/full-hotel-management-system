const express = require('express');
const {
    requireManager,
    getProfile,
    getDashboard,
    listRooms,
    listReservations,
    createReservation,
    updateReservationStatus,
    listTasks,
    createTask,
    updateTaskStatus,
    listStaff,
    createStaff,
    listScheduleRequests,
    reviewScheduleRequest,
    createAnnouncement,
    getReport,
    getSettings,
    saveSettings,
    updatePassword
} = require('../controllers/managerController');
const { verifyToken } = require('../middleware/authMiddleware');
const { requireActiveSubscription } = require('../middleware/subscriptionMiddleware');

const router = express.Router();

router.use(verifyToken, requireManager, requireActiveSubscription);

router.get('/profile', getProfile);
router.get('/dashboard', getDashboard);
router.get('/rooms', listRooms);
router.get('/reservations', listReservations);
router.post('/reservations', createReservation);
router.patch('/reservations/:id/status', updateReservationStatus);
router.get('/tasks', listTasks);
router.post('/tasks', createTask);
router.patch('/tasks/:id/status', updateTaskStatus);
router.get('/staff', listStaff);
router.post('/staff', createStaff);
router.get('/schedule-requests', listScheduleRequests);
router.patch('/schedule-requests/:id/status', reviewScheduleRequest);
router.post('/announcements', createAnnouncement);
router.get('/reports', getReport);
router.get('/settings', getSettings);
router.put('/settings', saveSettings);
router.put('/password', updatePassword);

module.exports = router;