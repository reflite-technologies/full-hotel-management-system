const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });
const express = require('express');
const cors = require('cors');

const db = require('./config/db');
const runMigrations = require('./config/runMigrations');
const roomRoutes = require('./routes/roomRoutes');
const authRoutes = require('./routes/authRoutes'); // 👈 Import auth routes
const reservationRoutes = require('./routes/reservationRoutes');
const administratorRoutes = require('./routes/administratorRoutes');
const superAdminRoutes = require('./routes/super-adminroute');
const hotelRoutes = require('./routes/hotelRoutes');
const guestRoutes = require('./routes/guestRoutes');
const { startReservationStatusScheduler } = require('./services/reservationStatusScheduler');
const staffRoutes = require('./routes/staffRoutes');
const accountantRoutes = require('./routes/accountantRoutes');
const managerRoutes = require('./routes/managerRoutes');
const notificationRoutes = require('./routes/notificationsRoutes');
const subscriptionRoutes = require('./routes/subscriptionRoutes');
const passwordResetRoutes = require("./routes/passwordResetRoutes");
const receptionistRoutes = require('./routes/receptionistRoutes');

const app = express();
const frontendDirectory = path.join(__dirname, '..', 'FRONTEND');
const interfaceDirectory = path.join(__dirname, '..', 'INTERFACE');
const defaultCorsOrigins = [
    'http://localhost:5000',
    'http://127.0.0.1:5000',
    'http://localhost:5500',
    'http://127.0.0.1:5500'
];
const allowedCorsOrigins = new Set(
    (process.env.CORS_ORIGINS || defaultCorsOrigins.join(','))
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean)
);

// Middleware
app.use((req, res, next) => {
    const requestOrigin = `${req.protocol}://${req.get('host')}`;
    return cors({
        origin(origin, callback) {
            if (!origin || origin === requestOrigin || allowedCorsOrigins.has(origin)) {
                return callback(null, true);
            }
            return callback(new Error('Origin is not allowed by CORS'));
        }
    })(req, res, next);
});
app.use(express.json({ limit: '3mb' }));



// Routes
app.use('/api/auth', authRoutes); // 👈 Mount auth routes
app.use('/api/rooms', roomRoutes);
app.use('/api/reservations', reservationRoutes);
app.use('/api/administrator', administratorRoutes);
app.use('/api/super-admin', superAdminRoutes);
app.use('/api/hotels', hotelRoutes);
app.use('/api/guest', guestRoutes);
app.use('/api/staff', staffRoutes);
app.use('/api/accountant', accountantRoutes);
app.use('/api/manager', managerRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/subscriptions', subscriptionRoutes);
app.use('/api/password-reset', passwordResetRoutes);
app.use('/api/receptionist', receptionistRoutes);

app.get('/api/health', async (req, res) => {
    try {
        await db.query('SELECT 1');
        return res.status(200).json({ status: 'ok' });
    } catch (error) {
        console.error('Health check failed:', error.message);
        return res.status(503).json({ status: 'unavailable' });
    }
});

app.use(
    '/vendor/exceljs',
    express.static(path.join(path.dirname(require.resolve('exceljs')), 'dist'))
);
app.use(express.static(interfaceDirectory));
app.use('/FRONTEND', express.static(frontendDirectory));
app.use(express.static(frontendDirectory));

app.use((error, req, res, next) => {
    if (error.type === 'entity.too.large') {
        return res.status(413).json({ message: 'Request is too large. Hotel logos must be 1.5 MB or smaller.' });
    }
    if (error instanceof SyntaxError && error.status === 400 && 'body' in error) {
        return res.status(400).json({ message: 'Request body must contain valid JSON.' });
    }
    return next(error);
});

// Start Server
const PORT = process.env.PORT || 5000;
const HOST = process.env.HOST || '0.0.0.0';
const databasePreparation = (async () => {
    if (process.env.MIGRATE_ON_STARTUP !== 'false') {
        await runMigrations();
    }
    await db.query('SELECT 1');
})();

databasePreparation
    .then(() => {
        app.listen(PORT, HOST, () => {
            console.log(`Server is running on port ${PORT}`);
            startReservationStatusScheduler();
        });
    })
    .catch(async (error) => {
        console.error('Failed to prepare application database:', error.message);
        await db.end();
        process.exitCode = 1;
    });