const db = require('./db');

async function migrateHotelRegistrationSchema() {
    await db.query(
        `CREATE TABLE IF NOT EXISTS hotel_registrations (
            registration_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            hotel_name VARCHAR(100) NOT NULL,
            location VARCHAR(255) NOT NULL,
            website VARCHAR(255) NOT NULL,
            business_email VARCHAR(255) NOT NULL,
            hotel_phone_number VARCHAR(32) NOT NULL,
            logo MEDIUMTEXT NOT NULL,
            plan_code VARCHAR(24) NOT NULL,
            amount DECIMAL(12, 2) NOT NULL,
            payment_method VARCHAR(16) NOT NULL DEFAULT 'mpesa',
            mpesa_phone_number VARCHAR(16) NULL,
            cash_reference VARCHAR(100) NULL,
            merchant_request_id VARCHAR(100) NULL,
            checkout_request_id VARCHAR(100) NULL,
            mpesa_receipt_number VARCHAR(32) NULL,
            status VARCHAR(32) NOT NULL DEFAULT 'payment_pending',
            result_description VARCHAR(255) NOT NULL DEFAULT '',
            hotel_id BIGINT UNSIGNED NULL,
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            completed_at DATETIME NULL,
            approved_by BIGINT UNSIGNED NULL,
            approved_at DATETIME NULL,
            PRIMARY KEY (registration_id),
            UNIQUE KEY uq_hotel_registration_checkout (checkout_request_id),
            UNIQUE KEY uq_hotel_registration_receipt (mpesa_receipt_number),
            KEY idx_hotel_registration_status_created (status, created_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
    );

    const [columns] = await db.query(
        `SELECT COLUMN_NAME, IS_NULLABLE, CHARACTER_MAXIMUM_LENGTH
         FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
        ['hotel_registrations']
    );
    const existingColumns = new Map(columns.map(({ COLUMN_NAME, IS_NULLABLE, CHARACTER_MAXIMUM_LENGTH }) => [
        COLUMN_NAME,
        { nullable: IS_NULLABLE, length: CHARACTER_MAXIMUM_LENGTH }
    ]));
    if (!existingColumns.has('payment_method')) {
        await db.query(
            "ALTER TABLE hotel_registrations ADD COLUMN payment_method VARCHAR(16) NOT NULL DEFAULT 'mpesa' AFTER amount"
        );
    }
    if (!existingColumns.has('cash_reference')) {
        await db.query(
            'ALTER TABLE hotel_registrations ADD COLUMN cash_reference VARCHAR(100) NULL AFTER mpesa_phone_number'
        );
    }
    if (existingColumns.get('mpesa_phone_number')?.nullable === 'NO') {
        await db.query(
            'ALTER TABLE hotel_registrations MODIFY COLUMN mpesa_phone_number VARCHAR(16) NULL'
        );
    }
    if (Number(existingColumns.get('status')?.length) < 32) {
        await db.query(
            "ALTER TABLE hotel_registrations MODIFY COLUMN status VARCHAR(32) NOT NULL DEFAULT 'payment_pending'"
        );
    }
}

module.exports = migrateHotelRegistrationSchema;
