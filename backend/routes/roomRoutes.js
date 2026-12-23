const express = require('express');
const router = express.Router();
const { getAllRooms, addRoom } = require('../controllers/roomsController');
const { verifyToken, verifyAdminOrStaff } = require('../middleware/authMiddleware');
const { requireActiveSubscription } = require('../middleware/subscriptionMiddleware');

// Room queries are scoped to the authenticated user's hotel.
router.get('/', verifyToken, requireActiveSubscription, getAllRooms);

// Route to add a new room (Restricted to Admin or Staff)
router.post('/', verifyAdminOrStaff, requireActiveSubscription, addRoom);

module.exports = router;