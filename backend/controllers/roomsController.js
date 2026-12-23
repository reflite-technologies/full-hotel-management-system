const db = require('../config/db');

// Get rooms specific to the logged-in user's hotel (with super admin support)
exports.getAllRooms = async (req, res) => {
    try {
        const hotelId = req.user.hotel_id; // Extracted from verified JWT[cite: 1]

        // If user is a super_admin, they can query a specific hotel via query params, otherwise use their assigned hotel
        const targetHotelId = req.user.role === 'super_admin' && req.query.hotel_id 
            ? req.query.hotel_id 
            : hotelId;

        const [rooms] = await db.query(
            'SELECT * FROM rooms WHERE hotel_id = ?', 
            [targetHotelId]
        );
        
        res.json({ count: rooms.length, rooms });
    } catch (error) {
        console.error('Error fetching rooms:', error.message);
        res.status(500).json({ message: 'Server error while fetching rooms' });
    }
};

// Add a new room tied strictly to the user's hotel
exports.addRoom = async (req, res) => {
    const { room_number, room_type, price_per_night, description } = req.body;
    const hotelId = req.user.hotel_id; // Enforce hotel isolation[cite: 1]

    try {
        // Check if room number already exists within this specific hotel
        const [existing] = await db.query(
            'SELECT * FROM rooms WHERE hotel_id = ? AND room_number = ?', 
            [hotelId, room_number]
        );
        
        if (existing.length > 0) {
            return res.status(400).json({ message: 'Room number already exists in this hotel' });
        }

        const [result] = await db.query(
            'INSERT INTO rooms (hotel_id, room_number, room_type, price_per_night, description) VALUES (?, ?, ?, ?, ?)',
            [hotelId, room_number, room_type, price_per_night, description]
        );

        res.status(201).json({
            message: 'Room added successfully',
            roomId: result.insertId,
            hotel_id: hotelId
        });
    } catch (error) {
        console.error('Error adding room:', error.message);
        res.status(500).json({ message: 'Server error while adding room' });
    }
};