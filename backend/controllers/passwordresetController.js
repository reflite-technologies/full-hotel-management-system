
const crypto = require("crypto");
const bcrypt = require("bcrypt");
const db = require("../config/db");
const transporter = require("../config/email");

const RESET_PAGE_PATH = "/LOG-IN%20PAGE/linked-page.html";

// REQUEST PASSWORD RESET
exports.requestPasswordReset = async (req, res) => {
    try {
        const email = typeof req.body?.email === "string"
            ? req.body.email.trim()
            : "";

        if (!email) {
            return res.status(400).json({
                message: "Email address is required"
            });
        }

        const [users] = await db.query(
            "SELECT user_id, name, email FROM users WHERE email = ?",
            [email]
        );

        // Always return a generic response
        if (users.length === 0) {
            return res.json({
                message: "If the account exists, a reset link will be sent."
            });
        }

        const user = users[0];
        if (!user.email) {
            throw new Error("Registered account has no email address");
        }

        // Generate secure token
        const resetToken = crypto.randomBytes(32).toString("hex");

        // Store only the token hash
        const tokenHash = crypto
            .createHash("sha256")
            .update(resetToken)
            .digest("hex");

        // Token expires in 15 minutes
        const expiry = new Date(Date.now() + 15 * 60 * 1000);

        await db.query(
            `UPDATE users
             SET reset_token = ?, reset_token_expires = ?
             WHERE user_id = ?`,
            [tokenHash, expiry, user.user_id]
        );

        const frontendUrl = process.env.FRONTEND_URL
            || `http://localhost:${process.env.PORT || 5000}`;
        const resetUrl = new URL(RESET_PAGE_PATH, frontendUrl);
        resetUrl.searchParams.set("token", resetToken);

        await transporter.sendMail({
            from: `"REFLITE TECHNOLOGIES" <${process.env.EMAIL_USER}>`,
            to: user.email,
            subject: "Hotel Management System - Password Reset",
            html: `
                <h2>Hello ${escapeHtml(user.name || "there")},</h2>
                <p>You requested to reset your password.</p>
                <p>Click below to create a new password:</p>
                <a href="${escapeHtml(resetUrl.href)}"
                   style="background:#2563eb;color:white;
                   padding:12px 20px;text-decoration:none;">
                   Reset Password
                </a>
                <p>This link expires in 15 minutes.</p>
                <p>If you did not request this, ignore this email.</p>
            `,
            text: `Reset your password using this link: ${resetUrl.href}\n\nThis link expires in 15 minutes.`
        });

        res.json({
            message: "If the account exists, a reset link will be sent."
        });

    } catch (error) {
        console.error("Password reset error:", error);

        res.status(500).json({
            message: "Unable to process your request."
        });
    }
};

function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (character) => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[character]);
}

// RESET PASSWORD
exports.resetPassword = async (req, res) => {
    try {
        const { token, newPassword } = req.body || {};

        if (typeof token !== "string"
            || typeof newPassword !== "string"
            || newPassword.length < 8) {
            return res.status(400).json({
                message: "Provide a valid token and password of at least 8 characters."
            });
        }

        const tokenHash = crypto
            .createHash("sha256")
            .update(token)
            .digest("hex");

        const [users] = await db.query(
            `SELECT user_id FROM users
             WHERE reset_token = ?
             AND reset_token_expires > NOW()`,
            [tokenHash]
        );

        if (users.length === 0) {
            return res.status(400).json({
                message: "Invalid or expired reset link."
            });
        }

        const hashedPassword = await bcrypt.hash(newPassword, 10);

        await db.query(
            `UPDATE users
             SET password = ?,
                 reset_token = NULL,
                 reset_token_expires = NULL
             WHERE user_id = ?`,
            [hashedPassword, users[0].user_id]
        );

        res.json({
            message: "Password successfully reset. You can now log in."
        });

    } catch (error) {
        console.error("Password update error:", error);

        res.status(500).json({
            message: "Unable to reset password."
        });
    }
};
