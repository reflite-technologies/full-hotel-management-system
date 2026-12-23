const db = require('../config/db');
const { notifyHotelRoles } = require('./notifications');

async function listStaffScheduleRequests(hotelId) {
    const [requests] = await db.query(
        `SELECT schedule_request.id, staff_user.name AS staff_name,
                DATE_FORMAT(schedule_request.requested_date, '%Y-%m-%d') AS requested_date,
                DATE_FORMAT(schedule_request.leave_start_date, '%Y-%m-%d') AS leave_start_date,
                DATE_FORMAT(schedule_request.leave_end_date, '%Y-%m-%d') AS leave_end_date,
                schedule_request.request_type, schedule_request.preferred_shift,
                schedule_request.reason, schedule_request.status
         FROM staff_schedule_requests AS schedule_request
         JOIN users AS staff_user
           ON staff_user.user_id = schedule_request.user_id
          AND staff_user.hotel_id = schedule_request.hotel_id
          AND staff_user.role = 'staff'
         WHERE schedule_request.hotel_id = ?
         ORDER BY CASE WHEN LOWER(schedule_request.status) = 'pending' THEN 0 ELSE 1 END,
                  schedule_request.requested_date DESC, schedule_request.id DESC
         LIMIT 200`,
        [hotelId]
    );
    return requests;
}

async function reviewStaffScheduleRequest({ hotelId, reviewerUserId, requestId, status }) {
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();
        const [[request]] = await connection.query(
            `SELECT user_id, request_type,
                    DATE_FORMAT(requested_date, '%Y-%m-%d') AS requested_date,
                    DATE_FORMAT(leave_start_date, '%Y-%m-%d') AS leave_start_date,
                    DATE_FORMAT(leave_end_date, '%Y-%m-%d') AS leave_end_date,
                    status
             FROM staff_schedule_requests
             WHERE id = ? AND hotel_id = ?
             FOR UPDATE`,
            [requestId, hotelId]
        );
        if (!request) {
            await connection.rollback();
            return { error: 'not_found' };
        }
        if (String(request.status).toLowerCase() !== 'pending') {
            await connection.rollback();
            return { error: 'already_reviewed' };
        }

        await connection.query(
            `UPDATE staff_schedule_requests
             SET status = ?, reviewed_by = ?, reviewed_at = CURRENT_TIMESTAMP
             WHERE id = ? AND hotel_id = ?`,
            [status, reviewerUserId, requestId, hotelId]
        );
        const decision = status.toLowerCase();
        const requestType = String(request.request_type).replaceAll('_', ' ');
        let period = `for ${request.requested_date}`;
        if (String(request.request_type).toLowerCase() === 'leave') {
            const startDate = request.leave_start_date || request.requested_date;
            const endDate = request.leave_end_date || request.requested_date;
            period = startDate === endDate
                ? `for ${startDate}`
                : `from ${startDate} to ${endDate}`;
        }
        await notifyHotelRoles(connection, {
            hotelId,
            roles: [],
            userIds: [request.user_id],
            actorUserId: reviewerUserId,
            eventType: 'schedule.request.reviewed',
            title: `Schedule request ${decision}`,
            message: `Your ${requestType} request ${period} was ${decision}.`,
            targetUrls: { staff: '/staff/schedule.html' }
        });
        await connection.commit();
        return { status };
    } catch (error) {
        await connection.rollback();
        throw error;
    } finally {
        connection.release();
    }
}

module.exports = { listStaffScheduleRequests, reviewStaffScheduleRequest };
