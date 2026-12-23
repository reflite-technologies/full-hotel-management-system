const express = require('express');
const router = express.Router();
const {
    register,
    login,
    checkEmailStatus,
    getCurrentUser
} = require('../controllers/authController');
const {
    requestPasswordReset: forgotPassword,
    resetPassword
} = require('../controllers/passwordresetController');
const { verifyToken } = require('../middleware/authMiddleware');

router.post('/register', register);
router.post('/login', login);
router.post('/email-status', checkEmailStatus);
router.get('/me', verifyToken, getCurrentUser);
router.post('/reset-password', resetPassword);
router.post('/forgot-password', forgotPassword);

module.exports = router; // or module.exports = router;