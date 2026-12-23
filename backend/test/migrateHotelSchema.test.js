const assert = require('node:assert/strict');
const Module = require('node:module');
const test = require('node:test');

const dbPath = require.resolve('../config/db');
const migrationPath = require.resolve('../config/migrateHotelSchema');
const originalDbModule = require.cache[dbPath];
const originalMigrationModule = require.cache[migrationPath];
const queries = [];
const schemaColumns = [
    { COLUMN_NAME: 'hotel_phone_number', DATA_TYPE: 'varchar', CHARACTER_MAXIMUM_LENGTH: 32 },
    { COLUMN_NAME: 'number_of_floors', DATA_TYPE: 'smallint', CHARACTER_MAXIMUM_LENGTH: null },
    { COLUMN_NAME: 'logo', DATA_TYPE: 'mediumtext', CHARACTER_MAXIMUM_LENGTH: 16777215 }
];
const fakeDb = {
    async query(sql) {
        queries.push(sql);
        if (sql.startsWith('CREATE TABLE IF NOT EXISTS hotels')) return [[], []];
        if (sql.includes('INFORMATION_SCHEMA.COLUMNS')) return [schemaColumns, []];
        throw new Error(`Unexpected query: ${sql}`);
    }
};
const fakeDbModule = new Module(dbPath);
fakeDbModule.filename = dbPath;
fakeDbModule.loaded = true;
fakeDbModule.exports = fakeDb;
require.cache[dbPath] = fakeDbModule;
delete require.cache[migrationPath];
let migrateHotelSchema;
try {
    migrateHotelSchema = require('../config/migrateHotelSchema');
} finally {
    if (originalDbModule) require.cache[dbPath] = originalDbModule;
    else delete require.cache[dbPath];
    if (originalMigrationModule) require.cache[migrationPath] = originalMigrationModule;
    else delete require.cache[migrationPath];
}

test('creates the hotels table from the project schema before checking columns', async () => {
    queries.length = 0;

    await migrateHotelSchema();

    assert.equal(queries.length, 2);
    assert.match(queries[0], /CREATE TABLE IF NOT EXISTS hotels/);
    assert.match(queries[0], /hotel_id INT NOT NULL AUTO_INCREMENT/);
    assert.match(queries[0], /hotel_name VARCHAR\(100\) NOT NULL/);
    assert.match(queries[0], /location VARCHAR\(255\) DEFAULT NULL/);
    assert.match(queries[0], /website VARCHAR\(255\) NOT NULL/);
    assert.match(queries[0], /business_email VARCHAR\(255\) NOT NULL/);
    assert.match(queries[0], /hotel_phone_number VARCHAR\(32\) NOT NULL/);
    assert.match(queries[0], /number_of_floors SMALLINT UNSIGNED NOT NULL DEFAULT 5/);
    assert.match(queries[0], /logo MEDIUMTEXT NOT NULL/);
    assert.match(queries[0], /created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP/);
    assert.match(queries[0], /PRIMARY KEY \(hotel_id\)/);
    assert.match(queries[0], /UNIQUE KEY hotel_name \(hotel_name\)/);
    assert.match(queries[1], /INFORMATION_SCHEMA\.COLUMNS/);
});

test('leaves an existing compatible hotels table unchanged', async () => {
    queries.length = 0;

    await migrateHotelSchema();

    assert.equal(queries[0].startsWith('CREATE TABLE IF NOT EXISTS hotels'), true);
    assert.equal(queries.some((sql) => sql.startsWith('ALTER TABLE hotels')), false);
});
