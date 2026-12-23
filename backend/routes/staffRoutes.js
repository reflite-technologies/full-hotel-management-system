const express = require('express');
const {
    getDashboard,
    listTasks,
    createTask,
    updateTask,
    getAttendance,
    getScheduleRequests,
    createScheduleRequest,
    getProfile,
    saveProfile,
    getSettings,
    saveSettings
} = require('../controllers/staffController');
const { verifyToken } = require('../middleware/authMiddleware');
const { requireActiveSubscription } = require('../middleware/subscriptionMiddleware');

const router = express.Router();

router.use(verifyToken, (req, res, next) => {
    if (req.user.role !== 'staff') {
        return res.status(403).json({ message: 'Staff access required.' });
    }
    return next();
}, requireActiveSubscription);

router.get('/dashboard', getDashboard);
router.get('/tasks', listTasks);
router.post('/tasks', createTask);
router.patch('/tasks/:id', updateTask);
router.get('/attendance', getAttendance);
router.get('/schedule-requests', getScheduleRequests);
router.post('/schedule-requests', createScheduleRequest);
router.get('/profile', getProfile);
router.put('/profile', saveProfile);
router.get('/settings', getSettings);
router.put('/settings', saveSettings);

module.exports = router;
