const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const {
    getRailwayDatabaseConfig,
    getSchemaStatements,
    main,
    validateAlterStatement
} = require('../scripts/importSchema');

const railwayEnv = {
    RAILWAY_ENVIRONMENT: 'production',
    MYSQLHOST: 'mysql.railway.internal',
    MYSQLPORT: '3306',
    MYSQLUSER: 'railway',
    MYSQLPASSWORD: 'not-logged',
    MYSQLDATABASE: 'railway'
};
const schemaPath = path.join(__dirname, '..', 'database', 'schema.sql');

function createFakeDb() {
    return {
        queries: [],
        existingObjects: [],
        selectedDatabase: railwayEnv.MYSQLDATABASE,
        failOnStatement: null,
        async query(sql) {
            this.queries.push(sql);
            if (sql === 'SELECT DATABASE() AS databaseName') {
                return [[{ databaseName: this.selectedDatabase }], []];
            }
            if (sql.includes('INFORMATION_SCHEMA.TABLES')) {
                return [this.existingObjects, []];
            }
            if (/^(CREATE TABLE|ALTER TABLE)\b/i.test(sql)) {
                const statementCount = this.queries.filter((query) =>
                    /^(CREATE TABLE|ALTER TABLE)\b/i.test(query)
                ).length;
                if (statementCount === this.failOnStatement) {
                    throw Object.assign(new Error('do not log this database credential'), {
                        code: 'ER_IMPORT_TEST'
                    });
                }
                return [[], []];
            }
            throw new Error(`Unexpected query: ${sql}`);
        },
        async end() {}
    };
}

async function runMainAndCapture(options) {
    const originalConsoleLog = console.log;
    const originalConsoleError = console.error;
    const logs = [];
    const errors = [];
    console.log = (message) => logs.push(message);
    console.error = (message) => errors.push(message);
    try {
        const exitCode = await main(options);
        return { logs, errors, exitCode };
    } finally {
        console.log = originalConsoleLog;
        console.error = originalConsoleError;
    }
}

test('requires Railway variables and rejects local or IP database hosts', () => {
    assert.throws(
        () => getRailwayDatabaseConfig({ ...railwayEnv, RAILWAY_ENVIRONMENT: '' }),
        /Railway environment/
    );
    for (const host of ['localhost', '127.0.0.1', '::1', 'mysql.localhost']) {
        assert.throws(
            () => getRailwayDatabaseConfig({ ...railwayEnv, MYSQLHOST: host }),
            /local or IP address/
        );
    }
    assert.deepEqual(getRailwayDatabaseConfig(railwayEnv), {
        host: railwayEnv.MYSQLHOST,
        port: 3306,
        user: railwayEnv.MYSQLUSER,
        password: railwayEnv.MYSQLPASSWORD,
        database: railwayEnv.MYSQLDATABASE
    });
});

test('parses project schema and validates every ALTER as non-destructive', () => {
    const statements = getSchemaStatements(fs.readFileSync(schemaPath, 'utf8'));
    const alterStatements = statements.filter((statement) => /^ALTER TABLE\b/i.test(statement));

    assert.ok(statements.length > 0);
    assert.ok(alterStatements.length > 0);
    for (const statement of alterStatements) assert.doesNotThrow(() => validateAlterStatement(statement));
});

test('rejects destructive and unreviewed ALTER operations', () => {
    for (const statement of [
        'ALTER TABLE hotels DROP COLUMN hotel_name',
        'ALTER TABLE hotels RENAME TO hotels_old',
        'ALTER TABLE hotels MODIFY hotel_name VARCHAR(10)',
        'ALTER TABLE hotels CHANGE hotel_name old_name VARCHAR(100)'
    ]) {
        assert.throws(() => validateAlterStatement(statement), /Unsafe ALTER TABLE statement/);
    }
});

test('rejects statements other than CREATE TABLE and ALTER TABLE', () => {
    assert.throws(
        () => getSchemaStatements('DROP TABLE hotels;'),
        /other than CREATE TABLE or ALTER TABLE/
    );
});

test('refuses to import when the configured database already has tables', async () => {
    const db = createFakeDb();
    db.existingObjects = [{ TABLE_NAME: 'hotels' }];
    const result = await runMainAndCapture({
        env: railwayEnv,
        dbConnection: db,
        confirm: async () => true
    });

    assert.equal(result.exitCode, 1);
    assert.match(result.errors[0], /database is not empty/);
    assert.equal(db.queries.some((sql) => /^(CREATE TABLE|ALTER TABLE)\b/i.test(sql)), false);
});

test('requires confirmation before executing schema statements', async () => {
    const db = createFakeDb();
    let promptedDatabase;
    const result = await runMainAndCapture({
        env: railwayEnv,
        dbConnection: db,
        confirm: async (database) => {
            promptedDatabase = database;
            return false;
        }
    });

    assert.equal(result.exitCode, 1);
    assert.equal(promptedDatabase, railwayEnv.MYSQLDATABASE);
    assert.match(result.errors[0], /Import cancelled/);
    assert.equal(db.queries.some((sql) => /^(CREATE TABLE|ALTER TABLE)\b/i.test(sql)), false);
});

test('imports only after confirming the selected Railway database is empty', async () => {
    const db = createFakeDb();
    const statements = getSchemaStatements(fs.readFileSync(schemaPath, 'utf8'));
    const result = await runMainAndCapture({
        env: railwayEnv,
        dbConnection: db,
        confirm: async (database) => database === railwayEnv.MYSQLDATABASE
    });

    assert.equal(result.exitCode, 0, result.errors.join('\n'));
    assert.ok(result.logs.includes(`Railway database: ${railwayEnv.MYSQLDATABASE}`));
    assert.ok(result.logs.includes(`Railway MySQL host: ${railwayEnv.MYSQLHOST}`));
    assert.ok(result.logs.some((message) => message.startsWith('Reviewed ')));
    assert.ok(result.logs.includes('Database schema import completed.'));
    assert.equal(
        db.queries.filter((sql) => /^(CREATE TABLE|ALTER TABLE)\b/i.test(sql)).length,
        statements.length
    );
});

test('reports SQL error codes without logging database error details', async () => {
    const db = createFakeDb();
    db.failOnStatement = 1;
    const result = await runMainAndCapture({
        env: railwayEnv,
        dbConnection: db,
        confirm: async () => true
    });

    assert.equal(result.exitCode, 1);
    assert.match(result.errors[0], /ER_IMPORT_TEST/);
    assert.doesNotMatch(result.errors.join('\n'), /do not log this database credential/);
});
