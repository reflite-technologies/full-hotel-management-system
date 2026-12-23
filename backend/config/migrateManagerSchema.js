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

async function migrateManagerSchema() {
    const statements = [
        `CREATE TABLE IF NOT EXISTS manager_settings (
            user_id BIGINT UNSIGNED NOT NULL,
            hotel_id BIGINT UNSIGNED NOT NULL,
            settings JSON NOT NULL,
            updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (user_id),
            KEY idx_manager_settings_hotel (hotel_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
        `CREATE TABLE IF NOT EXISTS manager_announcements (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            hotel_id BIGINT UNSIGNED NOT NULL,
            manager_user_id BIGINT UNSIGNED NOT NULL,
            message VARCHAR(1000) NOT NULL,
            audience VARCHAR(80) NOT NULL DEFAULT 'All staff',
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            KEY idx_manager_announcements_hotel_created (hotel_id, created_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
        `CREATE TABLE IF NOT EXISTS manager_tasks (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            hotel_id BIGINT UNSIGNED NOT NULL,
            assigned_by BIGINT UNSIGNED NOT NULL,
            staff_id VARCHAR(64) NOT NULL,
            assigned_user_id BIGINT UNSIGNED NULL,
            task_type VARCHAR(80) NOT NULL,
            task_area VARCHAR(120) NOT NULL,
            priority VARCHAR(16) NOT NULL DEFAULT 'Normal',
            due_date DATE NOT NULL,
            due_time TIME NOT NULL,
            instructions VARCHAR(2000) NOT NULL DEFAULT '',
            status VARCHAR(24) NOT NULL DEFAULT 'Pending',
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            KEY idx_manager_tasks_hotel_status (hotel_id, status),
            KEY idx_manager_tasks_hotel_due (hotel_id, due_date, due_time),
            KEY idx_manager_tasks_staff (hotel_id, staff_id),
            KEY idx_manager_tasks_assigned_user (hotel_id, assigned_user_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
        `CREATE TABLE IF NOT EXISTS manager_staff_details (
            hotel_id BIGINT UNSIGNED NOT NULL,
            staff_id VARCHAR(64) NOT NULL,
            assigned_area VARCHAR(150) NOT NULL DEFAULT '',
            reporting_line VARCHAR(150) NOT NULL DEFAULT '',
            skills TEXT NOT NULL,
            PRIMARY KEY (hotel_id, staff_id),
            CONSTRAINT fk_manager_staff_details_roster
                FOREIGN KEY (hotel_id, staff_id)
                REFERENCES administrator_staff (hotel_id, staff_id)
                ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
    ];

    for (const statement of statements) {
        await db.query(statement);
    }

    await ensureColumn('manager_announcements', 'manager_user_id', 'BIGINT UNSIGNED NULL');
    const [legacyCreatorColumns] = await db.query(
        `SELECT COLUMN_NAME FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'manager_announcements'
           AND COLUMN_NAME = 'created_by'`
    );
    if (legacyCreatorColumns.length) {
        await db.query(
            `UPDATE manager_announcements SET manager_user_id = created_by
             WHERE manager_user_id IS NULL`
        );
    }
    const [[creatorColumn]] = await db.query(
        `SELECT IS_NULLABLE FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'manager_announcements'
           AND COLUMN_NAME = 'manager_user_id'`
    );
    if (creatorColumn?.IS_NULLABLE === 'YES') {
        const [[missingCreator]] = await db.query(
            'SELECT COUNT(*) AS count FROM manager_announcements WHERE manager_user_id IS NULL'
        );
        if (Number(missingCreator.count) > 0) {
            throw new Error('Cannot migrate manager announcements with no manager user ID.');
        }
        await db.query(
            'ALTER TABLE manager_announcements MODIFY manager_user_id BIGINT UNSIGNED NOT NULL'
        );
    }

    await ensureColumn('manager_settings', 'hotel_id', 'BIGINT UNSIGNED NULL');
    await ensureColumn('manager_tasks', 'assigned_user_id', 'BIGINT UNSIGNED NULL');
    await ensureIndex(
        'manager_tasks',
        'idx_manager_tasks_assigned_user',
        'INDEX idx_manager_tasks_assigned_user (hotel_id, assigned_user_id)'
    );
    await db.query(
        `UPDATE manager_tasks mt
         JOIN administrator_staff s
           ON s.hotel_id = mt.hotel_id AND s.staff_id = mt.staff_id
         SET mt.assigned_user_id = (
             SELECT MIN(u.user_id)
             FROM users u
             WHERE u.hotel_id = s.hotel_id AND u.role = 'staff'
               AND TRIM(u.phone) <> ''
               AND CONVERT(u.phone USING utf8mb4) COLLATE utf8mb4_unicode_ci =
                   CONVERT(s.phone USING utf8mb4) COLLATE utf8mb4_unicode_ci
         )
         WHERE mt.assigned_user_id IS NULL`
    );
    await db.query(
        `INSERT IGNORE INTO staff_tasks
            (hotel_id, assigned_user_id, assigned_by, manager_task_id, task_title, task_category,
             department, task_area, priority, due_date, due_time, task_status, progress, task_notes)
         SELECT mt.hotel_id, mt.assigned_user_id, mt.assigned_by, mt.id, mt.task_type, mt.task_type,
                COALESCE(p.department, 'Hotel Operations'), mt.task_area, mt.priority,
                mt.due_date, mt.due_time,
                CASE LOWER(REPLACE(mt.status, ' ', '_'))
                    WHEN 'done' THEN 'done'
                    WHEN 'in_progress' THEN 'in_progress'
                    ELSE 'pending'
                END,
                CASE WHEN LOWER(mt.status) = 'done' THEN 100 ELSE 0 END,
                mt.instructions
         FROM manager_tasks mt
         JOIN users u ON u.user_id = mt.assigned_user_id
                     AND u.hotel_id = mt.hotel_id AND u.role = 'staff'
         LEFT JOIN staff_profiles p ON p.user_id = u.user_id AND p.hotel_id = u.hotel_id
         WHERE mt.assigned_user_id IS NOT NULL`
    );

    await db.query(
        `UPDATE manager_settings settings
         JOIN users manager ON manager.user_id = settings.user_id
         SET settings.hotel_id = manager.hotel_id
         WHERE settings.hotel_id IS NULL
           AND manager.role = 'manager'
           AND manager.hotel_id IS NOT NULL`
    );

    await ensureColumn('administrator_reservation_details', 'guest_email', "VARCHAR(255) NOT NULL DEFAULT ''");
    await ensureColumn('administrator_reservation_details', 'guest_phone', "VARCHAR(40) NOT NULL DEFAULT ''");
    await ensureColumn('administrator_reservation_details', 'guest_count', 'SMALLINT UNSIGNED NOT NULL DEFAULT 1');
}

module.exports = migrateManagerSchema;