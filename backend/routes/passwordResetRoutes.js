
const express = require("express");
const router = express.Router();

const {
    requestPasswordReset,
    resetPassword
} = require("../controllers/passwordresetController");

// Request password reset email
router.post("/forgot-password", requestPasswordReset);

// Submit new password
router.post("/reset-password", resetPassword);

module.exports = router;
