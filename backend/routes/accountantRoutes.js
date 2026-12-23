const express = require('express');
const {
    requireAccountant,
    getDashboard,
    listInvoices,
    createInvoice,
    listPayments,
    createPayment,
    listExpenses,
    createExpense,
    listPayroll,
    createPayroll,
    getReports,
    getSettings,
    saveSettings
} = require('../controllers/accountantController');
const { verifyToken } = require('../middleware/authMiddleware');
const { requireActiveSubscription } = require('../middleware/subscriptionMiddleware');

const router = express.Router();

router.use(verifyToken, requireAccountant, requireActiveSubscription);

router.get('/dashboard', getDashboard);
router.get('/invoices', listInvoices);
router.post('/invoices', createInvoice);
router.get('/payments', listPayments);
router.post('/payments', createPayment);
router.get('/expenses', listExpenses);
router.post('/expenses', createExpense);
router.get('/payroll', listPayroll);
router.post('/payroll', createPayroll);
router.get('/reports', getReports);
router.get('/settings', getSettings);
router.put('/settings', saveSettings);

module.exports = router;
