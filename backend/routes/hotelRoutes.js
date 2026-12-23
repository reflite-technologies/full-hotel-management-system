const express = require('express');
const { submitHotelRegistration, getMyHotel } = require('../controllers/hotelController');
const { verifyToken } = require('../middleware/authMiddleware');
const { requireActiveSubscription } = require('../middleware/subscriptionMiddleware');

const router = express.Router();

router.get('/my-hotel', verifyToken, requireActiveSubscription, getMyHotel);
router.post('/', submitHotelRegistration);

module.exports = router;