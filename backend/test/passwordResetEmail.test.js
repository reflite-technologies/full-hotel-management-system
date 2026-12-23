const assert = require('node:assert/strict');
const Module = require('node:module');
const test = require('node:test');

const dbPath = require.resolve('../config/db');
const emailPath = require.resolve('../config/email');
const controllerPath = require.resolve('../controllers/passwordresetController');
const originalModules = new Map(
    [dbPath, emailPath, controllerPath].map((path) => [path, require.cache[path]])
);

const calls = [];
const fakeDb = {
    async query(sql, params) {
        calls.push({ type: 'query', sql, params });
        if (sql.startsWith('SELECT')) {
            return [[{ user_id: 17, name: 'Registered User', email: 'registered@example.com' }]];
        }
        return [{ affectedRows: 1 }];
    }
};
const fakeTransporter = {
    async sendMail(mail) {
        calls.push({ type: 'mail', mail });
        return { messageId: 'test-message' };
    }
};

function mockModule(path, exports) {
    const mockedModule = new Module(path);
    mockedModule.filename = path;
    mockedModule.loaded = true;
    mockedModule.exports = exports;
    require.cache[path] = mockedModule;
}

mockModule(dbPath, fakeDb);
mockModule(emailPath, fakeTransporter);
delete require.cache[controllerPath];
const controller = require(controllerPath);
for (const [path, originalModule] of originalModules) {
    if (originalModule) require.cache[path] = originalModule;
    else delete require.cache[path];
}

function createResponse() {
    return {
        statusCode: 200,
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(body) {
            this.body = body;
            return this;
        }
    };
}

test('emails a reset link to the registered address without returning the token', async () => {
    calls.length = 0;
    const previousFrontendUrl = process.env.FRONTEND_URL;
    process.env.FRONTEND_URL = 'https://hotel.example';
    const response = createResponse();

    try {
        await controller.requestPasswordReset({
            body: { email: ' registered@example.com ' }
        }, response);
    } finally {
        if (previousFrontendUrl === undefined) delete process.env.FRONTEND_URL;
        else process.env.FRONTEND_URL = previousFrontendUrl;
    }

    const sentMail = calls.find((call) => call.type === 'mail').mail;
    const link = sentMail.html.match(/<a href="([^"]+)"/)[1];
    const resetUrl = new URL(link);

    assert.equal(response.statusCode, 200);
    assert.equal(sentMail.to, 'registered@example.com');
    assert.equal(resetUrl.origin, 'https://hotel.example');
    assert.equal(resetUrl.pathname, '/LOG-IN%20PAGE/linked-page.html');
    assert.ok(resetUrl.searchParams.get('token'));
    assert.equal(Object.hasOwn(response.body, 'reset_token'), false);
    assert.equal(calls.find((call) => call.type === 'query').params[0], 'registered@example.com');
});

test('does not send a reset email when the address is not registered', async () => {
    calls.length = 0;
    fakeDb.query = async (sql, params) => {
        calls.push({ type: 'query', sql, params });
        return [[]];
    };
    const response = createResponse();

    await controller.requestPasswordReset({ body: { email: 'unknown@example.com' } }, response);

    assert.equal(response.statusCode, 200);
    assert.equal(response.body.message, 'If the account exists, a reset link will be sent.');
    assert.equal(calls.some((call) => call.type === 'mail'), false);
});
