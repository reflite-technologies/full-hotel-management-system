const assert = require('node:assert/strict');
const Module = require('node:module');
const test = require('node:test');

const dbPath = require.resolve('../config/db');
const controllerPath = require.resolve('../controllers/authController');
const originalDbModule = require.cache[dbPath];
let users = [];
const calls = [];
const fakeDb = {
    async query(sql, params) {
        calls.push({ sql, params });
        return [users];
    }
};

require.cache[dbPath] = {
    id: dbPath,
    filename: dbPath,
    loaded: true,
    exports: fakeDb
};
delete require.cache[controllerPath];
const authController = require(controllerPath);
if (originalDbModule) require.cache[dbPath] = originalDbModule;
else delete require.cache[dbPath];

function createResponse() {
    return {
        statusCode: 200,
        body: null,
        status(statusCode) {
            this.statusCode = statusCode;
            return this;
        },
        json(body) {
            this.body = body;
            return this;
        }
    };
}

test('checks a normalized email and reports registered accounts', async () => {
    users = [{ user_id: 17 }];
    calls.length = 0;
    const response = createResponse();

    await authController.checkEmailStatus({
        body: { email: '  Registered@Example.com ' }
    }, response);

    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.body, { registered: true });
    assert.deepEqual(calls[0].params, ['registered@example.com']);
});

test('reports unregistered accounts and rejects invalid email input', async () => {
    users = [];
    calls.length = 0;
    const missingAccountResponse = createResponse();
    await authController.checkEmailStatus({
        body: { email: 'unknown@example.com' }
    }, missingAccountResponse);

    assert.deepEqual(missingAccountResponse.body, { registered: false });

    const invalidEmailResponse = createResponse();
    await authController.checkEmailStatus({ body: { email: 'invalid' } }, invalidEmailResponse);

    assert.equal(invalidEmailResponse.statusCode, 400);
    assert.equal(calls.length, 1);
});
