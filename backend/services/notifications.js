const rolePanels = {
    admin: '/administrator/dashboard.html',
    hotel_admin: '/administrator/dashboard.html',
    manager: '/manager/dashboard.html',
    accountant: '/accountant/dashboard.html',
    staff: '/staff/dashboard.html',
    receptionist: '/receptionist/dashboard.html'
};

async function notifyUser(executor, {
    hotelId,
    userId,
    actorUserId = null,
    eventType,
    title,
    message,
    targetUrl = ''
}) {
    const normalizedHotelId = Number(hotelId);
    const normalizedUserId = Number(userId);
    if (!Number.isSafeInteger(normalizedHotelId) || normalizedHotelId < 1 ||
        !Number.isSafeInteger(normalizedUserId) || normalizedUserId < 1) return;

    const actorId = Number(actorUserId);
    const normalizedActorId = Number.isSafeInteger(actorId) && actorId > 0 ? actorId : null;
    await executor.query(
        `INSERT INTO notifications
            (hotel_id, recipient_user_id, actor_user_id, event_type, title, message, target_url)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [normalizedHotelId, normalizedUserId, normalizedActorId, eventType, title, message, targetUrl]
    );
}

async function notifyHotelRoles(executor, {
    hotelId,
    roles,
    userIds = [],
    actorUserId = null,
    eventType,
    title,
    message,
    targetUrls = {}
}) {
    const roleList = [...new Set(roles)].filter((role) => rolePanels[role]);
    const explicitUserIds = [...new Set(userIds.map(Number))]
        .filter((userId) => Number.isSafeInteger(userId) && userId > 0);
    if (!roleList.length && !explicitUserIds.length) return;

    const predicates = [];
    const values = [hotelId];
    if (roleList.length) {
        predicates.push(`role IN (${roleList.map(() => '?').join(', ')})`);
        values.push(...roleList);
    }
    if (explicitUserIds.length) {
        predicates.push(`user_id IN (${explicitUserIds.map(() => '?').join(', ')})`);
        values.push(...explicitUserIds);
    }
    const [recipients] = await executor.query(
        `SELECT user_id, role FROM users
         WHERE hotel_id = ? AND (${predicates.join(' OR ')})`,
        values
    );
    const uniqueRecipients = new Map(
        recipients.map((recipient) => [Number(recipient.user_id), recipient])
    );
    if (!uniqueRecipients.size) return;

    const rows = [...uniqueRecipients.values()].map((recipient) => {
        const role = String(recipient.role || '');
        const targetUrl = targetUrls[role] || rolePanels[role] || 'dashboard.html';
        return [
            hotelId,
            recipient.user_id,
            actorUserId,
            eventType,
            title,
            message,
            targetUrl
        ];
    });
    const tuples = rows.map(() => '(?, ?, ?, ?, ?, ?, ?)').join(', ');
    await executor.query(
        `INSERT INTO notifications
            (hotel_id, recipient_user_id, actor_user_id, event_type, title, message, target_url)
         VALUES ${tuples}`,
        rows.flat()
    );
}

async function notifySuperAdmins(executor, {
    hotelId,
    actorUserId = null,
    eventType,
    title,
    message,
    targetUrl = ''
}) {
    const normalizedHotelId = Number(hotelId);
    if (!Number.isSafeInteger(normalizedHotelId) || normalizedHotelId < 1) return;

    const actorId = Number(actorUserId);
    const normalizedActorId = Number.isSafeInteger(actorId) && actorId > 0 ? actorId : null;
    const [recipients] = await executor.query(
        'SELECT user_id FROM users WHERE role = ?',
        ['super_admin']
    );
    if (!recipients.length) return;

    const rows = recipients.map((recipient) => [
        normalizedHotelId,
        recipient.user_id,
        normalizedActorId,
        eventType,
        title,
        message,
        targetUrl
    ]);
    await executor.query(
        `INSERT INTO super_admin_notifications
            (hotel_id, recipient_user_id, actor_user_id, event_type, title, message, target_url)
         VALUES ${rows.map(() => '(?, ?, ?, ?, ?, ?, ?)').join(', ')}`,
        rows.flat()
    );
}

module.exports = { notifyUser, notifyHotelRoles, notifySuperAdmins };
