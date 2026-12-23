const db = require('./db');

async function migrateHotelSchema() {
    await db.query(
        `CREATE TABLE IF NOT EXISTS hotels (
            hotel_id INT NOT NULL AUTO_INCREMENT,
            hotel_name VARCHAR(100) NOT NULL,
            location VARCHAR(255) DEFAULT NULL,
            website VARCHAR(255) NOT NULL,
            business_email VARCHAR(255) NOT NULL,
            hotel_phone_number VARCHAR(32) NOT NULL,
            number_of_floors SMALLINT UNSIGNED NOT NULL DEFAULT 5,
            logo MEDIUMTEXT NOT NULL,
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (hotel_id),
            UNIQUE KEY hotel_name (hotel_name)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
    );

    const [columns] = await db.query(
        `SELECT COLUMN_NAME, DATA_TYPE, CHARACTER_MAXIMUM_LENGTH
         FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE()
           AND TABLE_NAME = 'hotels'
           AND COLUMN_NAME IN ('hotel_phone_number', 'logo', 'number_of_floors')`
    );
    const columnDefinitions = new Map(columns.map(({ COLUMN_NAME, DATA_TYPE, CHARACTER_MAXIMUM_LENGTH }) => [
        COLUMN_NAME,
        { type: DATA_TYPE, length: CHARACTER_MAXIMUM_LENGTH }
    ]));

    if (!columnDefinitions.has('hotel_phone_number') || !columnDefinitions.has('logo')) {
        throw new Error('The hotels table must contain hotel_phone_number and logo columns.');
    }

    const phone = columnDefinitions.get('hotel_phone_number');
    const logo = columnDefinitions.get('logo');
    if (phone.type !== 'varchar' || phone.length < 32 || logo.type !== 'mediumtext') {
        await db.query(
            `ALTER TABLE hotels
             MODIFY COLUMN hotel_phone_number VARCHAR(32) NOT NULL,
             MODIFY COLUMN logo MEDIUMTEXT NOT NULL`
        );
    }

    if (!columnDefinitions.has('number_of_floors')) {
        await db.query(
            'ALTER TABLE hotels ADD COLUMN number_of_floors SMALLINT UNSIGNED NOT NULL DEFAULT 5 AFTER hotel_phone_number'
        );
    }
}

module.exports = migrateHotelSchema;
