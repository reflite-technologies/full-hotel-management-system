const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const bcrypt = require('bcrypt');
const db = require('../config/db');

async function createSuperAdmin() {
    const name = process.env.SUPER_ADMIN_NAME?.trim();
    const email = process.env.SUPER_ADMIN_EMAIL?.trim().toLowerCase();
    const password = process.env.SUPER_ADMIN_PASSWORD;

    if (!name || name.length > 100) {
        throw new Error('SUPER_ADMIN_NAME is required and must be 100 characters or fewer.');
    }
    if (!email || email.length > 100 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new Error('SUPER_ADMIN_EMAIL must be a valid email address of 100 characters or fewer.');
    }
    if (!password || password.length < 12) {
        throw new Error('SUPER_ADMIN_PASSWORD must be at least 12 characters.');
    }

    const [existingUsers] = await db.query(
        'SELECT user_id FROM users WHERE LOWER(email) = ? LIMIT 1',
        [email]
    );
    if (existingUsers.length > 0) {
        throw new Error('That email address is already registered.');
    }

    const hashedPassword = await bcrypt.hash(password, 12);
    await db.query(
        `INSERT INTO users (name, email, password, phone, role, hotel_id)
         VALUES (?, ?, ?, '', 'super_admin', NULL)`,
        [name, email, hashedPassword]
    );

    console.log('Initial Super Admin account created.');
}

async function main() {
    try {
        await createSuperAdmin();
    } catch (error) {
        console.error('Super Admin creation failed:', error.message);
        process.exitCode = 1;
    } finally {
        await db.end();
    }
}

main();
