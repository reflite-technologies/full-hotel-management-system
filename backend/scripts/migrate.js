const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const db = require('../config/db');
const runMigrations = require('../config/runMigrations');

async function main() {
    try {
        await runMigrations();
        console.log('Database migrations completed.');
    } catch (error) {
        console.error('Database migrations failed:', error.message);
        process.exitCode = 1;
    } finally {
        await db.end();
    }
}

main();
