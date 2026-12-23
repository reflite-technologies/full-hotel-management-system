const express = require('express');
const { verifyToken } = require('../middleware/authMiddleware');
const { requireActiveSubscription } = require('../middleware/subscriptionMiddleware');
const {
    list,
    markRead,
    markAllRead,
    deleteNotification
} = require('../controllers/notificationsController');

const router = express.Router();

router.use(verifyToken, requireActiveSubscription);
router.get('/', list);
router.patch('/read-all', markAllRead);
router.patch('/:id/read', markRead);
router.delete('/:id', deleteNotification);

module.exports = router;
