const fs = require('fs/promises');
const net = require('net');
const path = require('path');
const readline = require('readline/promises');

const schemaPath = path.join(__dirname, '..', 'database', 'schema.sql');

function getRailwayDatabaseConfig(env) {
    if (!env.RAILWAY_ENVIRONMENT) {
        throw new Error('Run this importer from a Railway environment.');
    }

    const { MYSQLHOST, MYSQLPORT, MYSQLUSER, MYSQLPASSWORD, MYSQLDATABASE } = env;
    if (![MYSQLHOST, MYSQLPORT, MYSQLUSER, MYSQLPASSWORD, MYSQLDATABASE].every(
        (value) => typeof value === 'string' && value.trim()
    )) {
        throw new Error('Railway MySQL variables are incomplete.');
    }

    const host = MYSQLHOST.trim();
    const normalizedHost = host.toLowerCase().replace(/^\[|\]$/g, '');
    if (
        normalizedHost === 'localhost'
        || normalizedHost.endsWith('.localhost')
        || net.isIP(normalizedHost)
    ) {
        throw new Error('The Railway MySQL host must be a hostname, not a local or IP address.');
    }

    const port = Number(MYSQLPORT);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
        throw new Error('Railway MYSQLPORT must be a valid TCP port.');
    }

    return {
        host,
        port,
        user: MYSQLUSER,
        password: MYSQLPASSWORD,
        database: MYSQLDATABASE
    };
}

function splitAlterClauses(statement) {
    const alterPrefix = /^ALTER TABLE\s+`?[\w$]+`?\s+/i;
    const match = statement.match(alterPrefix);
    if (!match) throw new Error('Unable to parse ALTER TABLE statement.');

    const clauses = [];
    let clauseStart = match[0].length;
    let parenthesisDepth = 0;
    let quote = null;
    let escaped = false;

    for (let index = clauseStart; index < statement.length; index += 1) {
        const character = statement[index];
        if (quote) {
            if (escaped) escaped = false;
            else if (character === '\\') escaped = true;
            else if (character === quote) quote = null;
            continue;
        }
        if (character === '`' || character === "'" || character === '"') {
            quote = character;
        } else if (character === '(') {
            parenthesisDepth += 1;
        } else if (character === ')') {
            parenthesisDepth -= 1;
            if (parenthesisDepth < 0) throw new Error('Malformed ALTER TABLE clause.');
        } else if (character === ',' && parenthesisDepth === 0) {
            clauses.push(statement.slice(clauseStart, index).trim());
            clauseStart = index + 1;
        }
    }

    if (quote || parenthesisDepth !== 0) throw new Error('Malformed ALTER TABLE clause.');
    clauses.push(statement.slice(clauseStart).trim());
    return clauses;
}

function validateAlterStatement(statement) {
    const allowedClauses = [
        /^ADD\s+PRIMARY\s+KEY\s*\([\s\S]+\)$/i,
        /^ADD\s+(?:UNIQUE\s+)?(?:KEY|INDEX)(?:\s+`?[\w$]+`?)?\s*\([\s\S]+\)$/i,
        /^ADD\s+CONSTRAINT\s+`?[\w$]+`?\s+FOREIGN\s+KEY\s*\([\s\S]+\)\s+REFERENCES\s+`?[\w$]+`?\s*\([\s\S]+\)(?:\s+ON\s+DELETE\s+(?:CASCADE|RESTRICT|SET NULL|NO ACTION))?$/i,
        /^MODIFY\s+`?[\w$]+`?\s+(?:INT|BIGINT)\(\d+\)(?:\s+UNSIGNED)?\s+NOT\s+NULL\s+AUTO_INCREMENT$/i
    ];

    try {
        const clauses = splitAlterClauses(statement);
        if (clauses.length === 0 || clauses.some((clause) => (
            !allowedClauses.some((allowedClause) => allowedClause.test(clause))
        ))) {
            throw new Error('ALTER TABLE contains an operation outside the reviewed safe allowlist.');
        }
    } catch (error) {
        throw new Error(`Unsafe ALTER TABLE statement: ${error.message}`);
    }
}

function getSchemaStatements(schema) {
    return schema
        .replace(/^\s*--[^\r\n]*$/gm, '')
        .split(';')
        .map((statement) => statement.trim())
        .filter(Boolean)
        .map((statement) => {
            if (/^CREATE TABLE\b/i.test(statement)) return statement;
            if (/^ALTER TABLE\b/i.test(statement)) {
                validateAlterStatement(statement);
                return statement;
            }
            throw new Error('Schema file contains a statement other than CREATE TABLE or ALTER TABLE.');
        });
}

function databaseErrorCode(error) {
    return typeof error?.code === 'string' ? error.code : 'UNKNOWN_ERROR';
}

async function queryDatabase(db, sql, failureDescription) {
    try {
        return await db.query(sql);
    } catch (error) {
        throw new Error(`${failureDescription} (${databaseErrorCode(error)}).`);
    }
}

async function confirmImport(databaseName) {
    if (!process.stdin.isTTY || !process.stdout.isTTY) {
        throw new Error('An interactive terminal is required to confirm the schema import.');
    }

    const prompt = readline.createInterface({
        input: process.stdin,
        output: process.stdout
    });
    try {
        const confirmation = await prompt.question(`Type "IMPORT ${databaseName}" to continue: `);
        return confirmation.trim() === `IMPORT ${databaseName}`;
    } finally {
        prompt.close();
    }
}

function createRailwayDbConnection(config) {
    process.env.DB_HOST = config.host;
    process.env.DB_PORT = String(config.port);
    process.env.DB_USER = config.user;
    process.env.DB_PASSWORD = config.password;
    process.env.DB_NAME = config.database;
    return require('../config/db');
}

async function main({
    env = process.env,
    dbConnection,
    confirm = confirmImport,
    schemaFile = schemaPath
} = {}) {
    let db = dbConnection;
    let completedStatements = 0;
    let exitCode = 0;

    try {
        const config = getRailwayDatabaseConfig(env);
        console.log(`Railway database: ${config.database}`);
        console.log(`Railway MySQL host: ${config.host}`);

        if (!db) db = createRailwayDbConnection(config);

        const [databaseRows] = await queryDatabase(
            db,
            'SELECT DATABASE() AS databaseName',
            'Unable to verify the selected database'
        );
        if (databaseRows[0]?.databaseName !== config.database) {
            throw new Error('The connected database does not match Railway MYSQLDATABASE.');
        }

        const [existingObjects] = await queryDatabase(
            db,
            `SELECT TABLE_NAME
             FROM INFORMATION_SCHEMA.TABLES
             WHERE TABLE_SCHEMA = DATABASE()
             LIMIT 1`,
            'Unable to verify that the target database is empty'
        );
        if (existingObjects.length > 0) {
            throw new Error('The target database is not empty; refusing to import the schema.');
        }

        const statements = getSchemaStatements(await fs.readFile(schemaFile, 'utf8'));
        if (statements.length === 0) {
            throw new Error('The schema file contains no SQL statements.');
        }

        const alterStatements = statements.filter((statement) => /^ALTER TABLE\b/i.test(statement));
        console.log(`Reviewed ${alterStatements.length} ALTER TABLE statements.`);
        for (const [index, statement] of alterStatements.entries()) {
            console.log(`ALTER ${index + 1}: ${statement.replace(/\s+/g, ' ')}`);
        }
        console.log('All ALTER operations are limited to adding keys/constraints or enabling AUTO_INCREMENT.');

        if (!await confirm(config.database)) {
            throw new Error('Import cancelled; no schema statements were executed.');
        }

        for (let index = 0; index < statements.length; index += 1) {
            await queryDatabase(
                db,
                statements[index],
                `Schema statement ${index + 1} of ${statements.length} failed`
            );
            completedStatements += 1;
        }

        console.log('Database schema import completed.');
    } catch (error) {
        console.error(`Database schema import failed: ${error.message}`);
        if (completedStatements > 0) {
            console.error(
                `${completedStatements} schema statements completed before the failure; no tables were dropped or overwritten.`
            );
        }
        exitCode = 1;
    } finally {
        if (db) {
            try {
                await db.end();
            } catch (error) {
                console.error(`Failed to close the database connection (${databaseErrorCode(error)}).`);
                exitCode = 1;
            }
        }
    }

    return exitCode;
}

if (require.main === module) {
    main().then((exitCode) => {
        process.exitCode = exitCode;
    });
}

module.exports = {
    getRailwayDatabaseConfig,
    getSchemaStatements,
    main,
    validateAlterStatement
};
