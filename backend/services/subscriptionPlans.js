const plans = Object.freeze({
    trial: Object.freeze({ code: 'trial', name: '7-day free trial', amount: 0, months: 0 }),
    monthly: Object.freeze({ code: 'monthly', name: 'Monthly', amount: 5000, months: 1, trialDays: 7 }),
    annual: Object.freeze({ code: 'annual', name: 'Annual', amount: 50000, months: 12, trialDays: 7 }),
    biennial: Object.freeze({ code: 'biennial', name: '24 months', amount: 95000, months: 24, trialDays: 7 })
});

function getPlan(code) {
    return typeof code === 'string' ? plans[code] || null : null;
}

function publicPlans() {
    return Object.values(plans)
        .filter(({ code }) => code !== 'trial')
        .map(({ code, name, amount, months, trialDays }) => ({
            code,
            name,
            amount,
            months,
            trialDays
        }));
}

module.exports = { getPlan, publicPlans };
