const db = require('./db');

async function migrateSubscriptionSchema() {
    await db.query(
        `CREATE TABLE IF NOT EXISTS hotel_subscriptions (
            hotel_id BIGINT UNSIGNED NOT NULL,
            plan_code VARCHAR(24) NOT NULL,
            status VARCHAR(20) NOT NULL,
            trial_ends_at DATETIME NULL,
            period_ends_at DATETIME NULL,
            updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (hotel_id),
            KEY idx_hotel_subscriptions_expiry (status, trial_ends_at, period_ends_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
    );
    await db.query(
        `CREATE TABLE IF NOT EXISTS subscription_payments (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            hotel_id BIGINT UNSIGNED NOT NULL,
            plan_code VARCHAR(24) NOT NULL,
            amount DECIMAL(12, 2) NOT NULL,
            phone_number VARCHAR(16) NULL,
            payment_method VARCHAR(24) NOT NULL DEFAULT 'mpesa',
            merchant_request_id VARCHAR(100) NULL,
            checkout_request_id VARCHAR(100) NULL,
            mpesa_receipt_number VARCHAR(32) NULL,
            cash_reference VARCHAR(100) NULL,
            status VARCHAR(20) NOT NULL DEFAULT 'pending',
            result_description VARCHAR(255) NOT NULL DEFAULT '',
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            completed_at DATETIME NULL,
            PRIMARY KEY (id),
            UNIQUE KEY uq_subscription_payment_checkout (checkout_request_id),
            KEY idx_subscription_payments_hotel (hotel_id, created_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
    );
    const [paymentColumns] = await db.query(
        'SELECT COLUMN_NAME, IS_NULLABLE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?',
        ['subscription_payments']
    );
    const existingColumns = new Set(paymentColumns.map((column) => column.COLUMN_NAME));
    if (!existingColumns.has('payment_method')) {
        await db.query(
            "ALTER TABLE subscription_payments ADD COLUMN payment_method VARCHAR(24) NOT NULL DEFAULT 'mpesa' AFTER phone_number"
        );
    }
    if (!existingColumns.has('cash_reference')) {
        await db.query(
            'ALTER TABLE subscription_payments ADD COLUMN cash_reference VARCHAR(100) NULL AFTER mpesa_receipt_number'
        );
    }
    const phoneNumberColumn = paymentColumns.find((column) => column.COLUMN_NAME === 'phone_number');
    if (phoneNumberColumn?.IS_NULLABLE === 'NO') {
        await db.query('ALTER TABLE subscription_payments MODIFY COLUMN phone_number VARCHAR(16) NULL');
    }
    if (!existingColumns.has('approved_by')) {
        await db.query(
            'ALTER TABLE subscription_payments ADD COLUMN approved_by BIGINT UNSIGNED NULL AFTER completed_at'
        );
    }
    if (!existingColumns.has('approved_at')) {
        await db.query(
            'ALTER TABLE subscription_payments ADD COLUMN approved_at DATETIME NULL AFTER approved_by'
        );
    }

    const [ledgerColumns] = await db.query(
        'SELECT COLUMN_NAME, IS_NULLABLE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?',
        ['payments']
    );
    const existingLedgerColumns = new Map(
        ledgerColumns.map((column) => [column.COLUMN_NAME, column.IS_NULLABLE])
    );
    if (!existingLedgerColumns.has('reservation_id')) {
        throw new Error('The payments table is missing its reservation_id column.');
    }
    if (existingLedgerColumns.get('reservation_id') === 'NO') {
        await db.query('ALTER TABLE payments MODIFY COLUMN reservation_id BIGINT UNSIGNED NULL');
    }
    if (!existingLedgerColumns.has('payment_type')) {
        await db.query(
            "ALTER TABLE payments ADD COLUMN payment_type VARCHAR(24) NOT NULL DEFAULT 'reservation' AFTER user_id"
        );
    }
    if (!existingLedgerColumns.has('subscription_payment_id')) {
        await db.query(
            'ALTER TABLE payments ADD COLUMN subscription_payment_id BIGINT UNSIGNED NULL AFTER payment_type'
        );
    }
    const [ledgerIndexes] = await db.query(
        `SELECT INDEX_NAME
         FROM information_schema.STATISTICS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?
           AND NON_UNIQUE = 0`,
        ['payments', 'subscription_payment_id']
    );
    if (!ledgerIndexes.length) {
        await db.query(
            'ALTER TABLE payments ADD UNIQUE KEY uq_payments_subscription_payment_id (subscription_payment_id)'
        );
    }

    await db.query(
        `INSERT INTO payments
            (reservation_id, hotel_id, user_id, payment_type, subscription_payment_id, amount,
             currency, payment_method, payment_status, transaction_reference, paid_at)
         SELECT NULL, sp.hotel_id, NULL, 'subscription', sp.id, sp.amount, 'KES', 'mpesa',
                CASE
                    WHEN sp.status IN ('approval_pending', 'approved', 'paid') THEN 'paid'
                    WHEN sp.status = 'failed' THEN 'failed'
                    ELSE 'pending'
                END,
                sp.mpesa_receipt_number,
                CASE
                    WHEN sp.status IN ('approval_pending', 'approved', 'paid') THEN sp.completed_at
                    ELSE NULL
                END
         FROM subscription_payments sp
         LEFT JOIN payments p ON p.subscription_payment_id = sp.id
         WHERE p.payment_id IS NULL`
    );

    await db.query(
        "UPDATE hotel_subscriptions SET plan_code = 'monthly' WHERE plan_code = 'trial'"
    );
    await db.query(
        `INSERT INTO hotel_subscriptions (hotel_id, plan_code, status, trial_ends_at)
         SELECT h.hotel_id, 'monthly', 'trialing', DATE_ADD(UTC_TIMESTAMP(), INTERVAL 7 DAY)
         FROM hotels h
         LEFT JOIN hotel_subscriptions s ON s.hotel_id = h.hotel_id
         WHERE s.hotel_id IS NULL`
    );
}

module.exports = migrateSubscriptionSchema;
