const db = require('./db');

async function ensureColumn(table, column, definition) {
    const [columns] = await db.query(
        `SELECT COLUMN_NAME FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
        [table, column]
    );
    if (!columns.length) {
        await db.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${definition}`);
    }
}

async function ensureIndex(table, index, definition) {
    const [indexes] = await db.query(
        `SELECT INDEX_NAME FROM information_schema.STATISTICS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?`,
        [table, index]
    );
    if (!indexes.length) {
        await db.query(`ALTER TABLE \`${table}\` ADD ${definition}`);
    }
}

async function migrateStaffSchema() {
    const statements = [
        `CREATE TABLE IF NOT EXISTS staff_profiles (
            user_id BIGINT UNSIGNED NOT NULL,
            hotel_id BIGINT UNSIGNED NULL,
            employee_code VARCHAR(32) NULL,
            department VARCHAR(100) NOT NULL DEFAULT 'Hotel Operations',
            job_title VARCHAR(100) NOT NULL DEFAULT 'Staff Member',
            shift_pattern VARCHAR(32) NOT NULL DEFAULT 'Rotating',
            date_of_birth DATE NULL,
            home_address VARCHAR(500) NOT NULL DEFAULT '',
            emergency_name VARCHAR(150) NOT NULL DEFAULT '',
            emergency_phone VARCHAR(40) NOT NULL DEFAULT '',
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (user_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
        `CREATE TABLE IF NOT EXISTS staff_attendance (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            hotel_id BIGINT UNSIGNED NOT NULL,
            user_id BIGINT UNSIGNED NOT NULL,
            work_date DATE NOT NULL,
            shift VARCHAR(24) NOT NULL DEFAULT 'Morning',
            clock_in TIME NULL,
            clock_out TIME NULL,
            break_start TIME NULL,
            break_end TIME NULL,
            attendance_status VARCHAR(24) NOT NULL DEFAULT 'Present',
            notes VARCHAR(1000) NOT NULL DEFAULT '',
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            UNIQUE KEY uq_staff_attendance_day (hotel_id, user_id, work_date),
            KEY idx_staff_attendance_user_date (user_id, work_date)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
        `CREATE TABLE IF NOT EXISTS staff_tasks (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            hotel_id BIGINT UNSIGNED NOT NULL,
            assigned_user_id BIGINT UNSIGNED NOT NULL,
            assigned_by BIGINT UNSIGNED NULL,
            manager_task_id BIGINT UNSIGNED NULL,
            task_title VARCHAR(180) NOT NULL,
            task_category VARCHAR(80) NOT NULL,
            department VARCHAR(80) NOT NULL DEFAULT '',
            task_area VARCHAR(120) NOT NULL DEFAULT '',
            priority VARCHAR(16) NOT NULL DEFAULT 'Medium',
            due_date DATE NOT NULL,
            due_time TIME NOT NULL,
            task_status VARCHAR(24) NOT NULL DEFAULT 'Pending',
            progress TINYINT UNSIGNED NOT NULL DEFAULT 0,
            task_notes VARCHAR(2000) NOT NULL DEFAULT '',
            progress_notes VARCHAR(2000) NOT NULL DEFAULT '',
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            KEY idx_staff_tasks_status (hotel_id, task_status),
            KEY idx_staff_tasks_user_due (hotel_id, assigned_user_id, due_date, due_time),
            UNIQUE KEY uq_staff_tasks_manager_task (hotel_id, manager_task_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
        `CREATE TABLE IF NOT EXISTS staff_schedule_requests (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            hotel_id BIGINT UNSIGNED NOT NULL,
            user_id BIGINT UNSIGNED NOT NULL,
            requested_date DATE NOT NULL,
            leave_start_date DATE NULL,
            leave_end_date DATE NULL,
            request_type VARCHAR(40) NOT NULL,
            preferred_shift VARCHAR(24) NOT NULL DEFAULT '',
            reason VARCHAR(1000) NOT NULL DEFAULT '',
            status VARCHAR(24) NOT NULL DEFAULT 'Pending',
            reviewed_by BIGINT UNSIGNED NULL,
            reviewed_at DATETIME NULL,
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            KEY idx_staff_schedule_hotel_status (hotel_id, status),
            KEY idx_staff_schedule_user_date (user_id, requested_date)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
        `CREATE TABLE IF NOT EXISTS staff_settings (
            user_id BIGINT UNSIGNED NOT NULL,
            settings JSON NOT NULL,
            updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (user_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
    ];

    for (const statement of statements) {
        await db.query(statement);
    }

    await ensureColumn('staff_schedule_requests', 'leave_start_date', 'DATE NULL');
    await ensureColumn('staff_schedule_requests', 'leave_end_date', 'DATE NULL');

    const profileColumns = [
        ['hotel_id', 'BIGINT UNSIGNED NULL'],
        ['employee_code', 'VARCHAR(32) NULL'],
        ['department', "VARCHAR(100) NOT NULL DEFAULT 'Hotel Operations'"],
        ['job_title', "VARCHAR(100) NOT NULL DEFAULT 'Staff Member'"],
        ['shift_pattern', "VARCHAR(32) NOT NULL DEFAULT 'Rotating'"],
        ['date_of_birth', 'DATE NULL'],
        ['home_address', "VARCHAR(500) NOT NULL DEFAULT ''"],
        ['emergency_name', "VARCHAR(150) NOT NULL DEFAULT ''"],
        ['emergency_phone', "VARCHAR(40) NOT NULL DEFAULT ''"]
    ];
    for (const [column, definition] of profileColumns) {
        await ensureColumn('staff_profiles', column, definition);
    }

    await ensureColumn('staff_tasks', 'manager_task_id', 'BIGINT UNSIGNED NULL');
    await ensureIndex(
        'staff_tasks',
        'uq_staff_tasks_manager_task',
        'UNIQUE INDEX uq_staff_tasks_manager_task (hotel_id, manager_task_id)'
    );

    await db.query(
        `UPDATE staff_profiles p
         JOIN users u ON u.user_id = p.user_id
         SET p.hotel_id = u.hotel_id
         WHERE u.role = 'staff' AND u.hotel_id IS NOT NULL
           AND (p.hotel_id IS NULL OR p.hotel_id <> u.hotel_id)`
    );
    await db.query(
        `UPDATE staff_profiles
         SET employee_code = CONCAT('ST-', user_id)
         WHERE employee_code IS NULL OR TRIM(employee_code) = ''`
    );
    await db.query(
        `INSERT IGNORE INTO staff_profiles (user_id, hotel_id, employee_code)
         SELECT user_id, hotel_id, CONCAT('ST-', user_id)
         FROM users
         WHERE role = 'staff' AND hotel_id IS NOT NULL`
    );

    await ensureIndex(
        'staff_profiles',
        'uq_staff_profiles_hotel_employee',
        'UNIQUE INDEX uq_staff_profiles_hotel_employee (hotel_id, employee_code)'
    );
    await ensureIndex(
        'staff_profiles',
        'idx_staff_profiles_hotel',
        'INDEX idx_staff_profiles_hotel (hotel_id)'
    );
}

module.exports = migrateStaffSchema;
