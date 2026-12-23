const db = require('../config/db');

async function synchronizeReservationStatuses(database = db) {
    const connection = await database.getConnection();
    let checkedOutCount = 0;
    let checkedInCount = 0;

    try {
        await connection.beginTransaction();
        const [departures] = await connection.query(
            `SELECT reservation_id, hotel_id, room_id
             FROM reservations
            WHERE LOWER(TRIM(reservation_status)) = 'checked_in'
               AND check_out_date <= CURRENT_DATE()
             FOR UPDATE`
        );

        for (const departure of departures) {
            const [result] = await connection.query(
                `UPDATE reservations
                 SET reservation_status = 'checked_out'
                WHERE reservation_id = ? AND LOWER(TRIM(reservation_status)) = 'checked_in'`,
                [departure.reservation_id]
            );
            if (!result.affectedRows) continue;

            checkedOutCount += 1;
            await connection.query(
                `UPDATE rooms AS r
                 SET r.status = 'available'
                 WHERE r.room_id = ? AND r.hotel_id = ? AND LOWER(TRIM(r.status)) = 'occupied'
                   AND NOT EXISTS (
                       SELECT 1
                       FROM reservations AS active
                       WHERE active.room_id = r.room_id
                         AND active.hotel_id = r.hotel_id
                         AND LOWER(TRIM(active.reservation_status)) IN ('confirmed', 'checked_in')
                         AND active.check_in_date <= CURRENT_DATE()
                         AND active.check_out_date > CURRENT_DATE()
                   )`,
                [departure.room_id, departure.hotel_id]
            );
        }

        const [expiredReservations] = await connection.query(
            `UPDATE reservations
             SET reservation_status = 'checked_out'
            WHERE LOWER(TRIM(reservation_status)) = 'confirmed'
               AND check_out_date <= CURRENT_DATE()`
        );
        checkedOutCount += expiredReservations.affectedRows;

        const [arrivals] = await connection.query(
            `SELECT b.reservation_id, b.hotel_id, b.room_id, r.room_number,
                    r.status AS room_status, h.hotel_name
             FROM reservations AS b
             JOIN rooms AS r ON r.room_id = b.room_id AND r.hotel_id = b.hotel_id
             JOIN hotels AS h ON h.hotel_id = b.hotel_id
             WHERE LOWER(TRIM(b.reservation_status)) = 'confirmed'
               AND b.check_in_date <= CURRENT_DATE()
               AND b.check_out_date > CURRENT_DATE()
             ORDER BY b.hotel_id, b.reservation_id
             FOR UPDATE`
        );

        for (const arrival of arrivals) {
            const [result] = await connection.query(
                `UPDATE reservations
                 SET reservation_status = 'checked_in'
                 WHERE reservation_id = ? AND LOWER(TRIM(reservation_status)) = 'confirmed'`,
                [arrival.reservation_id]
            );
            if (!result.affectedRows) continue;

            checkedInCount += 1;
            const roomNeedsReview = String(arrival.room_status || '').trim().toLowerCase() === 'maintenance';
            if (!roomNeedsReview) {
                await connection.query(
                    `UPDATE rooms SET status = 'occupied' WHERE room_id = ? AND hotel_id = ?`,
                    [arrival.room_id, arrival.hotel_id]
                );
            }

            const message = roomNeedsReview
                ? `Reservation #${arrival.reservation_id} reached check-in at ${arrival.hotel_name}; Room ${arrival.room_number} is marked for maintenance and needs review.`
                : `Reservation #${arrival.reservation_id} reached check-in at ${arrival.hotel_name}; Room ${arrival.room_number} is now occupied.`;
            await connection.query(
                `INSERT IGNORE INTO administrator_notifications
                    (hotel_id, reservation_id, notification_type, title, message)
                 VALUES (?, ?, 'reservation_check_in', 'Automatic guest check-in', ?)`,
                [arrival.hotel_id, arrival.reservation_id, message]
            );
        }

        await connection.commit();
        return { checkedInCount, checkedOutCount };
    } catch (error) {
        await connection.rollback();
        throw error;
    } finally {
        connection.release();
    }
}

function startReservationStatusScheduler(intervalMs = 60_000) {
    let running = false;
    const run = async () => {
        if (running) return;
        running = true;
        try {
            const { checkedInCount, checkedOutCount } = await synchronizeReservationStatuses();
            if (checkedInCount || checkedOutCount) {
                console.info(
                    `Reservation status sync: ${checkedInCount} checked in, ${checkedOutCount} checked out.`
                );
            }
        } catch (error) {
            console.error('Reservation status synchronization failed:', error.message);
        } finally {
            running = false;
        }
    };

    void run();
    return setInterval(() => void run(), intervalMs);
}

module.exports = { synchronizeReservationStatuses, startReservationStatusScheduler };
