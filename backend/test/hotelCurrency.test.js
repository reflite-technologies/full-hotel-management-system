const test = require('node:test');
const assert = require('node:assert/strict');
const { HOTEL_CURRENCY } = require('../services/hotelCurrency');

test('uses Kenyan shillings as the currency for all panels', () => {
    assert.equal(HOTEL_CURRENCY, 'KES');
});
