const db = require('./db');

async function migrateAccountantSchema() {
    const statements = [
        `CREATE TABLE IF NOT EXISTS accountant_invoices (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            hotel_id BIGINT UNSIGNED NOT NULL,
            invoice_number VARCHAR(64) NOT NULL,
            client_name VARCHAR(150) NOT NULL,
            unit VARCHAR(120) NOT NULL DEFAULT '',
            issue_date DATE NOT NULL,
            due_date DATE NOT NULL,
            tax_rate DECIMAL(5, 2) NOT NULL DEFAULT 0,
            subtotal DECIMAL(12, 2) NOT NULL,
            total_amount DECIMAL(12, 2) NOT NULL,
            paid_amount DECIMAL(12, 2) NOT NULL DEFAULT 0,
            currency CHAR(3) NOT NULL DEFAULT 'KES',
            notes VARCHAR(2000) NOT NULL DEFAULT '',
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            UNIQUE KEY uq_accountant_invoice_hotel_number (hotel_id, invoice_number),
            UNIQUE KEY uq_accountant_invoice_hotel_id (hotel_id, id),
            KEY idx_accountant_invoice_due (hotel_id, due_date)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
        `CREATE TABLE IF NOT EXISTS accountant_payments (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            hotel_id BIGINT UNSIGNED NOT NULL,
            invoice_id BIGINT UNSIGNED NULL,
            invoice_number VARCHAR(64) NOT NULL,
            reference_number VARCHAR(100) NOT NULL,
            guest_name VARCHAR(150) NOT NULL,
            unit VARCHAR(120) NOT NULL DEFAULT '',
            payment_date DATE NOT NULL,
            method VARCHAR(40) NOT NULL,
            amount DECIMAL(12, 2) NOT NULL,
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            UNIQUE KEY uq_accountant_payment_hotel_reference (hotel_id, reference_number),
            KEY idx_accountant_payment_date (hotel_id, payment_date),
            KEY idx_accountant_payment_invoice (hotel_id, invoice_id),
            CONSTRAINT fk_accountant_payment_invoice
                FOREIGN KEY (hotel_id, invoice_id)
                REFERENCES accountant_invoices (hotel_id, id)
                ON DELETE RESTRICT
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
        `CREATE TABLE IF NOT EXISTS accountant_expenses (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            hotel_id BIGINT UNSIGNED NOT NULL,
            expense_ref VARCHAR(64) NOT NULL,
            vendor_name VARCHAR(150) NOT NULL,
            category VARCHAR(80) NOT NULL,
            expense_date DATE NOT NULL,
            amount DECIMAL(12, 2) NOT NULL,
            payment_method VARCHAR(40) NOT NULL,
            description VARCHAR(2000) NOT NULL DEFAULT '',
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            UNIQUE KEY uq_accountant_expense_hotel_ref (hotel_id, expense_ref),
            KEY idx_accountant_expense_date (hotel_id, expense_date)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
        `CREATE TABLE IF NOT EXISTS accountant_payroll (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            hotel_id BIGINT UNSIGNED NOT NULL,
            employee_id VARCHAR(64) NOT NULL,
            employee_name VARCHAR(150) NOT NULL,
            department VARCHAR(100) NOT NULL,
            pay_period VARCHAR(24) NOT NULL,
            pay_date DATE NOT NULL,
            basic_salary DECIMAL(12, 2) NOT NULL,
            bonus DECIMAL(12, 2) NOT NULL DEFAULT 0,
            deductions DECIMAL(12, 2) NOT NULL DEFAULT 0,
            net_salary DECIMAL(12, 2) NOT NULL,
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            UNIQUE KEY uq_accountant_payroll_hotel_employee_period (hotel_id, employee_id, pay_period, pay_date),
            KEY idx_accountant_payroll_date (hotel_id, pay_date)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
        `CREATE TABLE IF NOT EXISTS accountant_settings (
            hotel_id BIGINT UNSIGNED NOT NULL,
            user_id BIGINT UNSIGNED NOT NULL,
            settings JSON NOT NULL,
            updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (hotel_id, user_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
    ];

    for (const statement of statements) {
        await db.query(statement);
    }
}

module.exports = migrateAccountantSchema;
