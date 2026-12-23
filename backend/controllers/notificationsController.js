const db = require('../config/db');

const panelRoles = new Set(['admin', 'hotel_admin', 'manager', 'accountant', 'staff', 'receptionist', 'guest']);

function positiveId(value) {
    const id = Number(value);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
}

async function recipientFor(req, res) {
    const userId = positiveId(req.user?.userId);
    if (!userId || !panelRoles.has(req.user?.role)) {
        res.status(403).json({ message: 'A valid hotel account is required.' });
        return null;
    }
    const [[user]] = await db.query(
        'SELECT user_id, hotel_id FROM users WHERE user_id = ? AND role = ?',
        [userId, req.user.role]
    );
    const hotelId = positiveId(user?.hotel_id);
    if (!hotelId) {
        res.status(409).json({ message: 'Your account is not assigned to a hotel.' });
        return null;
    }
    return { userId, hotelId };
}

async function run(res, action, callback) {
    try {
        return await callback();
    } catch (error) {
        console.error(`Notifications ${action} error:`, error.message);
        return res.status(500).json({ message: `Unable to ${action}.` });
    }
}

exports.list = async (req, res) => run(res, 'load notifications', async () => {
    const recipient = await recipientFor(req, res);
    if (!recipient) return;
    const [notifications] = await db.query(
        `SELECT notification_id, event_type, title, message, target_url, created_at, read_at
         FROM notifications
         WHERE hotel_id = ? AND recipient_user_id = ?
         ORDER BY created_at DESC, notification_id DESC
         LIMIT 50`,
        [recipient.hotelId, recipient.userId]
    );
    const [[count]] = await db.query(
        `SELECT COUNT(*) AS unread_count FROM notifications
         WHERE hotel_id = ? AND recipient_user_id = ? AND read_at IS NULL`,
        [recipient.hotelId, recipient.userId]
    );
    return res.json({ notifications, unreadCount: Number(count.unread_count) || 0 });
});

exports.markRead = async (req, res) => run(res, 'update notification', async () => {
    const recipient = await recipientFor(req, res);
    if (!recipient) return;
    const notificationId = positiveId(req.params.id);
    if (!notificationId) return res.status(400).json({ message: 'A valid notification ID is required.' });
    const [result] = await db.query(
        `UPDATE notifications SET read_at = CURRENT_TIMESTAMP
         WHERE notification_id = ? AND hotel_id = ? AND recipient_user_id = ? AND read_at IS NULL`,
        [notificationId, recipient.hotelId, recipient.userId]
    );
    if (!result.affectedRows) {
        const [[existing]] = await db.query(
            `SELECT notification_id FROM notifications
             WHERE notification_id = ? AND hotel_id = ? AND recipient_user_id = ?`,
            [notificationId, recipient.hotelId, recipient.userId]
        );
        if (!existing) return res.status(404).json({ message: 'Notification not found.' });
    }
    return res.json({ message: 'Notification marked as read.' });
});

exports.markAllRead = async (req, res) => run(res, 'update notifications', async () => {
    const recipient = await recipientFor(req, res);
    if (!recipient) return;
    await db.query(
        `UPDATE notifications SET read_at = CURRENT_TIMESTAMP
         WHERE hotel_id = ? AND recipient_user_id = ? AND read_at IS NULL`,
        [recipient.hotelId, recipient.userId]
    );
    return res.json({ message: 'Notifications marked as read.' });
});

exports.deleteNotification = async (req, res) => run(res, 'delete notification', async () => {
    const recipient = await recipientFor(req, res);
    if (!recipient) return;
    const notificationId = positiveId(req.params.id);
    if (!notificationId) return res.status(400).json({ message: 'A valid notification ID is required.' });
    const [result] = await db.query(
        `DELETE FROM notifications
         WHERE notification_id = ? AND hotel_id = ? AND recipient_user_id = ?`,
        [notificationId, recipient.hotelId, recipient.userId]
    );
    if (!result.affectedRows) return res.status(404).json({ message: 'Notification not found.' });
    return res.json({ message: 'Notification deleted.' });
});
