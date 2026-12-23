const db = require('./db');

async function migrateNotificationsSchema() {
    await db.query(
        `CREATE TABLE IF NOT EXISTS notifications (
            notification_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            hotel_id BIGINT UNSIGNED NOT NULL,
            recipient_user_id BIGINT UNSIGNED NOT NULL,
            actor_user_id BIGINT UNSIGNED NULL,
            event_type VARCHAR(64) NOT NULL,
            title VARCHAR(120) NOT NULL,
            message VARCHAR(500) NOT NULL,
            target_url VARCHAR(255) NOT NULL DEFAULT '',
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            read_at TIMESTAMP NULL DEFAULT NULL,
            PRIMARY KEY (notification_id),
            KEY idx_notifications_recipient (hotel_id, recipient_user_id, created_at),
            KEY idx_notifications_unread (hotel_id, recipient_user_id, read_at, created_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
    );
    await db.query(
        `CREATE TABLE IF NOT EXISTS super_admin_notifications (
            notification_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            hotel_id BIGINT UNSIGNED NOT NULL,
            recipient_user_id BIGINT UNSIGNED NOT NULL,
            actor_user_id BIGINT UNSIGNED NULL,
            event_type VARCHAR(64) NOT NULL,
            title VARCHAR(120) NOT NULL,
            message VARCHAR(500) NOT NULL,
            target_url VARCHAR(255) NOT NULL DEFAULT '',
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            read_at TIMESTAMP NULL DEFAULT NULL,
            PRIMARY KEY (notification_id),
            KEY idx_super_admin_notifications_recipient
                (recipient_user_id, created_at, notification_id),
            KEY idx_super_admin_notifications_unread
                (recipient_user_id, read_at, created_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
    );
}

module.exports = migrateNotificationsSchema;
