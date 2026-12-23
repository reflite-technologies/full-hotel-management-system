const db = require('../config/db');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');

// 1. Register User with Automatic Hotel ID Resolution & Preferred Hotels
exports.register = async (req, res) => {
    const { name, email, password, phone, preferred_hotels } = req.body;

    try {
        // Check if user already exists
        const [existingUser] = await db.query('SELECT * FROM users WHERE email = ?', [email]);
        if (existingUser.length > 0) {
            return res.status(400).json({ message: 'Email is already registered' });
        }

        // Hash the password securely using bcrypt
        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(password, salt);

        let primaryHotelId = null;

        // Resolve preferred hotels only when they have completed hotel registration.
        if (preferred_hotels && Array.isArray(preferred_hotels) && preferred_hotels.length > 0) {
            const firstHotelName = preferred_hotels[0];

            const [hotels] = await db.query('SELECT hotel_id FROM hotels WHERE hotel_name = ?', [firstHotelName]);
            if (hotels.length > 0) {
                primaryHotelId = hotels[0].hotel_id;
            }
        }

        // Insert new user into database, including the resolved hotel_id
        const [result] = await db.query(
            'INSERT INTO users (name, email, password, phone, role, hotel_id) VALUES (?, ?, ?, ?, ?, ?)',
            [name, email, hashedPassword, phone, 'guest', primaryHotelId]
        );

        const userId = result.insertId;

        // Link all typed preferred hotels in the guest_hotels association table
        if (preferred_hotels && Array.isArray(preferred_hotels) && preferred_hotels.length > 0) {
            for (const hotelName of preferred_hotels) {
                const [hotels] = await db.query('SELECT hotel_id FROM hotels WHERE hotel_name = ?', [hotelName]);
                if (!hotels.length) continue;

                await db.query(
                    'INSERT IGNORE INTO guest_hotels (user_id, hotel_id) VALUES (?, ?)',
                    [userId, hotels[0].hotel_id]
                );
            }
        }

        res.status(201).json({
            message: 'User registered successfully and hotel ID assigned',
            userId,
            hotel_id: primaryHotelId
        });
    } catch (error) {
        console.error('Registration error:', error.message);
        res.status(500).json({ message: 'Server error during registration', error: error.message });
    }
};

// 2. Login User
exports.login = async (req, res) => {
    const { email, password } = req.body;

    try {
        const [users] = await db.query('SELECT * FROM users WHERE email = ?', [email]);
        if (users.length === 0) {
            return res.status(400).json({ message: 'Invalid email or password' });
        }

        const user = users[0];

        const isMatch = await bcrypt.compare(password, user.password);
        if (!isMatch) {
            return res.status(400).json({ message: 'Invalid email or password' });
        }

        let sessionTimeout = 30;
        if (user.hotel_id) {
            const [settingsRows] = user.role === 'accountant'
                ? await db.query(
                    'SELECT settings FROM accountant_settings WHERE hotel_id = ? AND user_id = ?',
                    [user.hotel_id, user.user_id]
                )
                : user.role === 'manager'
                    ? await db.query(
                        'SELECT settings FROM manager_settings WHERE hotel_id = ? AND user_id = ?',
                        [user.hotel_id, user.user_id]
                    )
                : await db.query(
                    'SELECT settings FROM administrator_settings WHERE hotel_id = ?',
                    [user.hotel_id]
                );
            const storedSettings = settingsRows[0]?.settings;
            const settings = typeof storedSettings === 'string'
                ? JSON.parse(storedSettings)
                : storedSettings || {};
            const configuredTimeout = Number(settings.sessionTimeout);
            if ([15, 30, 45, 60].includes(configuredTimeout)) sessionTimeout = configuredTimeout;
        }

        const token = jwt.sign(
            { 
                userId: user.user_id, 
                role: user.role, 
                hotel_id: user.hotel_id 
            },
            process.env.JWT_SECRET,
            { expiresIn: user.hotel_id ? `${sessionTimeout}m` : '1d' }
        );

        res.json({
            message: 'Login successful',
            token,
            user: {
                id: user.user_id,
                name: user.name,
                email: user.email,
                role: user.role,
                hotel_id: user.hotel_id
            }
        });
    } catch (error) {
        console.error('Login error:', error.message);
        res.status(500).json({ message: 'Server error during login', error: error.message });
    }
};

exports.checkEmailStatus = async (req, res) => {
    const email = typeof req.body?.email === 'string'
        ? req.body.email.trim().toLowerCase()
        : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({ message: 'Enter a valid email address.' });
    }

    try {
        const [users] = await db.query(
            'SELECT user_id FROM users WHERE LOWER(TRIM(email)) = ? LIMIT 1',
            [email]
        );
        return res.json({ registered: users.length > 0 });
    } catch (error) {
        console.error('Email status lookup error:', error.message);
        return res.status(500).json({ message: 'Unable to verify this email address.' });
    }
};

exports.getCurrentUser = async (req, res) => {
    try {
        const [users] = await db.query(
            'SELECT user_id, name, email, role, hotel_id FROM users WHERE user_id = ?',
            [req.user.userId]
        );

        if (users.length === 0) {
            return res.status(404).json({ message: 'User account not found' });
        }

        const user = users[0];
        return res.json({
            user: {
                id: user.user_id,
                name: user.name,
                email: user.email,
                role: user.role,
                hotel_id: user.hotel_id
            }
        });
    } catch (error) {
        console.error('Current user lookup error:', error.message);
        return res.status(500).json({ message: 'Server error while loading user profile' });
    }
};

