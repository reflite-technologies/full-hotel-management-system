const editableStatuses = new Set([
    'payment_pending',
    'payment_review',
    'approval_pending',
    'cash_verification_pending'
]);

async function updateHotelRegistration(connection, registrationId, hotel) {
    const [[registration]] = await connection.query(
        `SELECT registration_id, status
         FROM hotel_registrations
         WHERE registration_id = ?
         FOR UPDATE`,
        [registrationId]
    );
    if (!registration) return { status: 404, message: 'Hotel registration not found.' };
    if (!editableStatuses.has(registration.status)) {
        return { status: 409, message: 'This hotel registration can no longer be edited.' };
    }

    const [[existingHotel]] = await connection.query(
        'SELECT hotel_id FROM hotels WHERE hotel_name = ? LIMIT 1',
        [hotel.hotel_name]
    );
    if (existingHotel) {
        return { status: 409, message: 'A hotel with this name already exists.' };
    }

    const [[existingRegistration]] = await connection.query(
        `SELECT registration_id FROM hotel_registrations
         WHERE hotel_name = ? AND registration_id <> ? AND status IN
             ('payment_pending', 'payment_review', 'approval_pending', 'cash_verification_pending')
         LIMIT 1`,
        [hotel.hotel_name, registrationId]
    );
    if (existingRegistration) {
        return { status: 409, message: 'Another pending registration already uses this hotel name.' };
    }

    await connection.query(
        `UPDATE hotel_registrations
         SET hotel_name = ?, location = ?, website = ?, business_email = ?,
             hotel_phone_number = ?, logo = COALESCE(?, logo)
         WHERE registration_id = ?`,
        [
            hotel.hotel_name,
            hotel.location,
            hotel.website,
            hotel.business_email,
            hotel.hotel_phone_number,
            hotel.logo ?? null,
            registrationId
        ]
    );
    return { status: 200, message: 'Hotel registration details updated successfully.' };
}

async function deleteHotelRegistration(connection, registrationId) {
    const [[registration]] = await connection.query(
        `SELECT registration_id, status
         FROM hotel_registrations
         WHERE registration_id = ?
         FOR UPDATE`,
        [registrationId]
    );
    if (!registration) return { status: 404, message: 'Hotel registration not found.' };
    if (registration.status !== 'cash_verification_pending') {
        return {
            status: 409,
            message: 'This registration cannot be deleted while its M-Pesa payment is pending, under review, or confirmed.'
        };
    }

    const [result] = await connection.query(
        `DELETE FROM hotel_registrations
         WHERE registration_id = ? AND status = 'cash_verification_pending'`,
        [registrationId]
    );
    if (!result.affectedRows) {
        return { status: 409, message: 'This hotel registration has changed and could not be deleted.' };
    }
    return { status: 200, message: 'Hotel registration deleted successfully.' };
}

module.exports = { updateHotelRegistration, deleteHotelRegistration };
