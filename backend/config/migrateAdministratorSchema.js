const db = require('./db');

async function migrateAdministratorSchema() {
    const statements = [
        `CREATE TABLE IF NOT EXISTS administrator_room_details (
            room_id BIGINT UNSIGNED NOT NULL,
            hotel_id BIGINT UNSIGNED NOT NULL,
            floor VARCHAR(40) NOT NULL DEFAULT '',
            bed_type VARCHAR(40) NOT NULL DEFAULT '',
            capacity SMALLINT UNSIGNED NOT NULL DEFAULT 1,
            features JSON NULL,
            images JSON NULL,
            maintenance_info TEXT NULL,
            maintenance_priority VARCHAR(16) NULL,
            PRIMARY KEY (room_id),
            KEY idx_admin_room_details_hotel (hotel_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
        `CREATE TABLE IF NOT EXISTS administrator_reservation_details (
            reservation_id BIGINT UNSIGNED NOT NULL,
            hotel_id BIGINT UNSIGNED NOT NULL,
            guest_name VARCHAR(150) NOT NULL,
            notes TEXT NULL,
            payment_status VARCHAR(24) NOT NULL DEFAULT 'Unpaid',
            amount_paid DECIMAL(12, 2) NOT NULL DEFAULT 0,
            PRIMARY KEY (reservation_id),
            KEY idx_admin_reservation_details_hotel (hotel_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
        `CREATE TABLE IF NOT EXISTS administrator_inventory (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            hotel_id BIGINT UNSIGNED NOT NULL,
            item_id VARCHAR(64) NOT NULL,
            item_name VARCHAR(150) NOT NULL,
            category VARCHAR(80) NOT NULL,
            unit VARCHAR(40) NOT NULL,
            in_stock INT UNSIGNED NOT NULL DEFAULT 0,
            reorder_level INT UNSIGNED NOT NULL DEFAULT 0,
            unit_cost DECIMAL(12, 2) NOT NULL DEFAULT 0,
            supplier VARCHAR(150) NOT NULL DEFAULT '',
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            UNIQUE KEY uq_admin_inventory_hotel_item (hotel_id, item_id),
            KEY idx_admin_inventory_hotel (hotel_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
        `CREATE TABLE IF NOT EXISTS administrator_staff (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            hotel_id BIGINT UNSIGNED NOT NULL,
            staff_id VARCHAR(64) NOT NULL,
            name VARCHAR(150) NOT NULL,
            role VARCHAR(100) NOT NULL,
            department VARCHAR(100) NOT NULL,
            phone VARCHAR(40) NOT NULL,
            shift VARCHAR(24) NOT NULL,
            status VARCHAR(24) NOT NULL DEFAULT 'Active',
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            UNIQUE KEY uq_admin_staff_hotel_id (hotel_id, staff_id),
            KEY idx_admin_staff_hotel (hotel_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
        `CREATE TABLE IF NOT EXISTS administrator_payments (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            hotel_id BIGINT UNSIGNED NOT NULL,
            payment_ref VARCHAR(100) NOT NULL,
            collected_by BIGINT UNSIGNED NULL,
            payment_date DATE NOT NULL,
            guest_name VARCHAR(150) NOT NULL,
            room_number VARCHAR(40) NOT NULL,
            method VARCHAR(40) NOT NULL,
            payment_details VARCHAR(255) NOT NULL DEFAULT '',
            amount DECIMAL(12, 2) NOT NULL,
            amount_paid DECIMAL(12, 2) NOT NULL DEFAULT 0,
            status VARCHAR(24) NOT NULL DEFAULT 'Unpaid',
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            UNIQUE KEY uq_admin_payments_hotel_ref (hotel_id, payment_ref),
            KEY idx_admin_payments_hotel_date (hotel_id, payment_date)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
        `CREATE TABLE IF NOT EXISTS administrator_refunds (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            hotel_id BIGINT UNSIGNED NOT NULL,
            refund_ref VARCHAR(100) NOT NULL,
            payment_id BIGINT UNSIGNED NOT NULL,
            refund_date DATE NOT NULL,
            amount DECIMAL(12, 2) NOT NULL,
            reason VARCHAR(255) NOT NULL,
            method VARCHAR(40) NOT NULL,
            status VARCHAR(24) NOT NULL DEFAULT 'Pending',
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            UNIQUE KEY uq_admin_refunds_hotel_ref (hotel_id, refund_ref),
            KEY idx_admin_refunds_hotel_date (hotel_id, refund_date),
            CONSTRAINT fk_admin_refunds_payment FOREIGN KEY (payment_id)
                REFERENCES administrator_payments (id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
        `CREATE TABLE IF NOT EXISTS administrator_settings (
            hotel_id BIGINT UNSIGNED NOT NULL,
            settings JSON NOT NULL,
            updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (hotel_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
        `CREATE TABLE IF NOT EXISTS administrator_notifications (
            notification_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            hotel_id BIGINT UNSIGNED NOT NULL,
            reservation_id BIGINT UNSIGNED NOT NULL,
            notification_type VARCHAR(48) NOT NULL,
            title VARCHAR(120) NOT NULL,
            message VARCHAR(255) NOT NULL,
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            read_at TIMESTAMP NULL DEFAULT NULL,
            PRIMARY KEY (notification_id),
            UNIQUE KEY uq_admin_notifications_event (hotel_id, reservation_id, notification_type),
            KEY idx_admin_notifications_hotel_created (hotel_id, created_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
    ];

    for (const statement of statements) {
        await db.query(statement);
    }

    const [paymentColumns] = await db.query(
        'SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?',
        ['administrator_payments']
    );
    const hasReservationId = paymentColumns.some((column) => column.COLUMN_NAME === 'reservation_id');
    if (!hasReservationId) {
        await db.query(
            'ALTER TABLE administrator_payments ADD COLUMN reservation_id BIGINT UNSIGNED NULL AFTER hotel_id'
        );
    }
    const hasCollector = paymentColumns.some((column) => column.COLUMN_NAME === 'collected_by');
    if (!hasCollector) {
        await db.query(
            'ALTER TABLE administrator_payments ADD COLUMN collected_by BIGINT UNSIGNED NULL AFTER reservation_id'
        );
    }
    const [paymentIndexes] = await db.query(
        'SHOW INDEX FROM administrator_payments'
    );
    const hasReservationIndex = paymentIndexes.some((index) => index.Key_name === 'idx_admin_payments_reservation');
    if (!hasReservationIndex) {
        await db.query(
            'ALTER TABLE administrator_payments ADD INDEX idx_admin_payments_reservation (hotel_id, reservation_id)'
        );
    }
    const hasCollectorIndex = paymentIndexes.some((index) => index.Key_name === 'idx_admin_payments_collector');
    if (!hasCollectorIndex) {
        await db.query(
            'ALTER TABLE administrator_payments ADD INDEX idx_admin_payments_collector (hotel_id, collected_by, payment_date)'
        );
    }
}

module.exports = migrateAdministratorSchema;
