
const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });

const transporter = require("../config/email");

async function testEmail() {
    try {
        const recipient = process.env.EMAIL_TEST_TO;
        if (!recipient) {
            throw new Error("Set EMAIL_TEST_TO in .env to an address that should receive the test email.");
        }

        const info = await transporter.sendMail({
            from: `"REFLITE TECHNOLOGIES" <${process.env.EMAIL_USER}>`,
            to: recipient,
            subject: "Hotel Management System - Email Test",
            html: `
                <h2>REFLITE TECHNOLOGIES</h2>
                <p>Your Hotel Management System email service is working!</p>
                <p>This is a successful test of Nodemailer.</p>
            `
        });

        console.log("Email sent successfully!");
        console.log("Message ID:", info.messageId);

    } catch (error) {
        console.error("Email sending failed:", error.message);
        process.exitCode = 1;
    }
}

testEmail();
