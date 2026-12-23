const db = require('./db');

async function migrateGuestSchema() {
    const statements = [
        `CREATE TABLE IF NOT EXISTS guest_profiles (
            user_id BIGINT UNSIGNED NOT NULL,
            date_of_birth DATE NULL,
            address VARCHAR(255) NOT NULL DEFAULT '',
            language VARCHAR(40) NOT NULL DEFAULT 'English',
            room_preference VARCHAR(80) NOT NULL DEFAULT 'No preference',
            emergency_contact VARCHAR(150) NOT NULL DEFAULT '',
            profile_photo MEDIUMTEXT NULL,
            updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (user_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
        `CREATE TABLE IF NOT EXISTS guest_preferences (
            user_id BIGINT UNSIGNED NOT NULL,
            preferences JSON NOT NULL,
            updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (user_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
        `CREATE TABLE IF NOT EXISTS guest_service_requests (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            user_id BIGINT UNSIGNED NOT NULL,
            reservation_id BIGINT UNSIGNED NOT NULL,
            service_type VARCHAR(60) NOT NULL,
            room_number VARCHAR(40) NOT NULL,
            preferred_time TIME NULL,
            priority VARCHAR(16) NOT NULL DEFAULT 'Normal',
            details VARCHAR(2000) NOT NULL DEFAULT '',
            status VARCHAR(24) NOT NULL DEFAULT 'Pending',
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            KEY idx_guest_services_user_created (user_id, created_at),
            KEY idx_guest_services_reservation (reservation_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
        `CREATE TABLE IF NOT EXISTS payments (
            payment_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            reservation_id BIGINT UNSIGNED NULL,
            hotel_id BIGINT UNSIGNED NOT NULL,
            user_id BIGINT UNSIGNED NULL,
            payment_type VARCHAR(24) NOT NULL DEFAULT 'reservation',
            subscription_payment_id BIGINT UNSIGNED NULL,
            amount DECIMAL(12, 2) NOT NULL,
            refunded_amount DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
            currency CHAR(3) NOT NULL DEFAULT 'KES',
            payment_method VARCHAR(50) NOT NULL DEFAULT 'other',
            payment_status VARCHAR(24) NOT NULL DEFAULT 'pending',
            transaction_reference VARCHAR(191) NULL,
            paid_at DATETIME NULL,
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (payment_id),
            UNIQUE KEY uq_payments_transaction_reference (transaction_reference),
            KEY idx_payments_hotel_created (hotel_id, created_at),
            KEY idx_payments_status_created (payment_status, created_at),
            KEY idx_payments_reservation (reservation_id),
            KEY idx_payments_user (user_id),
            UNIQUE KEY uq_payments_subscription_payment_id (subscription_payment_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
    ];

    for (const statement of statements) {
        await db.query(statement);
    }

    await db.query(
        "ALTER TABLE payments MODIFY COLUMN currency CHAR(3) NOT NULL DEFAULT 'KES'"
    );
}

module.exports = migrateGuestSchema;
