const reservationRoutes = require('./routes/reservationRoutes'); // 👈 Import reservation routes

// ... (existing code)

app.use('/api/auth', authRoutes);
app.use('/api/rooms', roomRoutes);
app.use('/api/reservations', reservationRoutes); // 👈 Mount reservation routes

const roomRoutes = require('./routes/roomRoutes');

// ... other routes ...
app.use('/api/rooms', roomRoutes);