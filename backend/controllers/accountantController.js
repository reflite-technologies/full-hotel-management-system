const db = require('../config/db');
const { notifyHotelRoles } = require('../services/notifications');
const { HOTEL_CURRENCY } = require('../services/hotelCurrency');

const paymentMethods = new Set(['M-Pesa', 'Bank transfer', 'Cash', 'Card']);
const payPeriods = new Set(['Weekly', 'Biweekly', 'Monthly']);
const reportTypes = new Set(['Revenue summary', 'Expense overview', 'Payroll report', 'Cash flow']);
const paymentLedgerQuery = `
    SELECT id, invoice_number, reference_number, guest_name, unit, payment_date, method, amount,
           'Received' AS status, 'Accountant' AS source
    FROM accountant_payments
    WHERE hotel_id = ?
    UNION ALL
    SELECT id, payment_ref AS invoice_number, payment_ref AS reference_number, guest_name,
           room_number AS unit, payment_date, method, amount_paid AS amount, status,
           'Administrator' AS source
    FROM administrator_payments
    WHERE hotel_id = ? AND amount_paid > 0`;

const defaultSettings = {
    language: 'English',
    currency: 'KES',
    date_format: 'DD/MM/YYYY',
    theme: 'light',
    default_page: 'dashboard',
    session_timeout: 30,
    notifications: true
};

function fail(res, status, message) {
    return res.status(status).json({ message });
}

function text(value, maxLength = 255) {
    return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}

function positiveId(value) {
    const id = Number(value);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function validDate(value) {
    return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
        !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) &&
        new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
}

function positiveAmount(value, allowZero = false) {
    const amount = Number(value);
    return Number.isFinite(amount) && amount >= (allowZero ? 0 : 0.01) && amount <= 9999999999.99
        ? Math.round(amount * 100) / 100
        : null;
}

function hotelContext(req) {
    return req.accountantContext;
}

function reportError(res, error, action) {
    if (error.code === 'ER_DUP_ENTRY') {
        return fail(res, 409, 'That invoice, payment reference, expense ID, or payroll period already exists.');
    }
    console.error(`Accountant ${action} error:`, error.message);
    return fail(res, 500, `Unable to ${action}.`);
}

async function run(res, action, callback) {
    try {
        return await callback();
    } catch (error) {
        return reportError(res, error, action);
    }
}

exports.requireAccountant = async (req, res, next) => {
    const userId = positiveId(req.user?.userId);
    if (!userId) return fail(res, 401, 'Your accountant account could not be verified.');

    try {
        const [[user]] = await db.query(
            `SELECT user_id, hotel_id, name, email
             FROM users WHERE user_id = ? AND role = 'accountant'`,
            [userId]
        );
        if (!user) return fail(res, 403, 'Accountant access required.');

        const hotelId = positiveId(user.hotel_id);
        if (!hotelId) return fail(res, 409, 'Your accountant account is not assigned to a hotel.');

        req.accountantContext = { user, userId, hotelId };
        req.user.hotel_id = hotelId;
        return next();
    } catch (error) {
        console.error('Accountant authentication error:', error.message);
        return fail(res, 500, 'Unable to verify your accountant account.');
    }
};

function invoiceInput(body) {
    const invoice = {
        invoiceNumber: text(body.invoice_number, 64),
        clientName: text(body.client_name, 150),
        unit: text(body.unit, 120),
        issueDate: text(body.issue_date, 10),
        dueDate: text(body.due_date, 10),
        taxRate: Number(body.tax_rate),
        subtotal: positiveAmount(body.subtotal),
        currency: HOTEL_CURRENCY,
        notes: text(body.notes, 2000)
    };
    if (
        !invoice.invoiceNumber ||
        !invoice.clientName ||
        !validDate(invoice.issueDate) ||
        !validDate(invoice.dueDate) ||
        invoice.dueDate < invoice.issueDate ||
        !Number.isFinite(invoice.taxRate) ||
        invoice.taxRate < 0 ||
        invoice.taxRate > 100 ||
        invoice.subtotal === null
    ) {
        return { error: 'Enter a valid invoice number, client, dates, tax rate, subtotal, and currency.' };
    }
    invoice.totalAmount = Math.round(invoice.subtotal * (1 + invoice.taxRate / 100) * 100) / 100;
    return { invoice };
}

function paymentInput(body) {
    const payment = {
        invoiceNumber: text(body.invoice_number, 64),
        referenceNumber: text(body.reference_number, 100),
        guestName: text(body.guest_name || body.client_name, 150),
        unit: text(body.reservation || body.unit, 120),
        paymentDate: text(body.payment_date, 10),
        method: text(body.payment_method, 40),
        amount: positiveAmount(body.amount)
    };
    if (
        !payment.invoiceNumber ||
        !payment.referenceNumber ||
        !payment.guestName ||
        !validDate(payment.paymentDate) ||
        !paymentMethods.has(payment.method) ||
        payment.amount === null
    ) {
        return { error: 'Enter a valid invoice, client, payment date, method, amount, and reference number.' };
    }
    return { payment };
}

function expenseInput(body) {
    const expense = {
        reference: text(body.expense_id, 64),
        vendor: text(body.vendor_name, 150),
        category: text(body.category, 80),
        date: text(body.expense_date, 10),
        amount: positiveAmount(body.amount),
        method: text(body.payment_method, 40),
        description: text(body.description, 2000)
    };
    if (
        !expense.reference ||
        !expense.vendor ||
        !expense.category ||
        !validDate(expense.date) ||
        expense.amount === null ||
        !paymentMethods.has(expense.method)
    ) {
        return { error: 'Enter a valid expense ID, vendor, category, date, amount, and payment method.' };
    }
    return { expense };
}

function payrollInput(body) {
    const payroll = {
        employeeId: text(body.employee_id, 64),
        employeeName: text(body.employee_name, 150),
        department: text(body.department, 100),
        payPeriod: text(body.pay_period, 24),
        payDate: text(body.pay_date, 10),
        basicSalary: positiveAmount(body.basic_salary),
        bonus: positiveAmount(body.bonus || 0, true),
        deductions: positiveAmount(body.deductions || 0, true)
    };
    if (
        !payroll.employeeId ||
        !payroll.employeeName ||
        !payroll.department ||
        !payPeriods.has(payroll.payPeriod) ||
        !validDate(payroll.payDate) ||
        payroll.basicSalary === null ||
        payroll.bonus === null ||
        payroll.deductions === null ||
        payroll.deductions > payroll.basicSalary + payroll.bonus
    ) {
        return { error: 'Enter valid employee, pay period, pay date, salary, bonus, and deductions.' };
    }
    payroll.netSalary = Math.round((payroll.basicSalary + payroll.bonus - payroll.deductions) * 100) / 100;
    return { payroll };
}

async function reportTotals(hotelId, startDate, endDate) {
    const [[payments]] = await db.query(
        `SELECT COALESCE(SUM(amount), 0) AS received, COUNT(*) AS payment_count
         FROM (
             SELECT amount FROM accountant_payments
             WHERE hotel_id = ? AND payment_date BETWEEN ? AND ?
             UNION ALL
             SELECT amount_paid AS amount FROM administrator_payments
             WHERE hotel_id = ? AND payment_date BETWEEN ? AND ? AND amount_paid > 0
         ) AS received_payments`,
        [hotelId, startDate, endDate, hotelId, startDate, endDate]
    );
    const [[invoices]] = await db.query(
        `SELECT COALESCE(SUM(total_amount), 0) AS invoiced,
                COALESCE(SUM(paid_amount), 0) AS collected,
                COUNT(*) AS invoice_count
         FROM accountant_invoices WHERE hotel_id = ? AND issue_date BETWEEN ? AND ?`,
        [hotelId, startDate, endDate]
    );
    const [[expenses]] = await db.query(
        `SELECT COALESCE(SUM(amount), 0) AS total, COUNT(*) AS expense_count
         FROM accountant_expenses WHERE hotel_id = ? AND expense_date BETWEEN ? AND ?`,
        [hotelId, startDate, endDate]
    );
    const [[payroll]] = await db.query(
        `SELECT COALESCE(SUM(net_salary), 0) AS total,
                COALESCE(SUM(basic_salary + bonus), 0) AS gross,
                COALESCE(SUM(deductions), 0) AS deductions,
                COUNT(*) AS payroll_count
         FROM accountant_payroll WHERE hotel_id = ? AND pay_date BETWEEN ? AND ?`,
        [hotelId, startDate, endDate]
    );
    return {
        received: Number(payments.received) || 0,
        paymentCount: Number(payments.payment_count) || 0,
        invoiced: Number(invoices.invoiced) || 0,
        collected: Number(invoices.collected) || 0,
        invoiceCount: Number(invoices.invoice_count) || 0,
        expenses: Number(expenses.total) || 0,
        expenseCount: Number(expenses.expense_count) || 0,
        payroll: Number(payroll.total) || 0,
        payrollGross: Number(payroll.gross) || 0,
        payrollDeductions: Number(payroll.deductions) || 0,
        payrollCount: Number(payroll.payroll_count) || 0
    };
}

function monthRange() {
    const today = new Date();
    const endDate = today.toISOString().slice(0, 10);
    const startDate = `${endDate.slice(0, 7)}-01`;
    return { startDate, endDate };
}

exports.getDashboard = async (req, res) => run(res, 'load dashboard', async () => {
    const { user, hotelId } = hotelContext(req);
    const reportDate = req.query.date;
    if (reportDate !== undefined && !validDate(reportDate)) return fail(res, 422, 'Enter a valid dashboard date.');
    const { startDate, endDate } = reportDate
        ? { startDate: reportDate, endDate: reportDate }
        : monthRange();
    const [summary, [latestPayments], [latestExpenses], [[invoiceSummary]], [[hotel]]] = await Promise.all([
        reportTotals(hotelId, startDate, endDate),
        db.query(
            `SELECT * FROM (${paymentLedgerQuery}) AS payment_ledger
             ORDER BY payment_date DESC, source ASC, id DESC LIMIT 6`,
            [hotelId, hotelId]
        ),
        db.query(
            `SELECT id, expense_ref, vendor_name, category, expense_date, amount
             FROM accountant_expenses WHERE hotel_id = ? AND expense_date BETWEEN ? AND ?
             ORDER BY expense_date DESC, id DESC LIMIT 3`,
            [hotelId, startDate, endDate]
        ),
        db.query(
            `SELECT COUNT(*) AS outstanding_count,
                    COALESCE(SUM(total_amount - paid_amount), 0) AS outstanding_amount,
                    SUM(due_date < CURRENT_DATE() AND paid_amount < total_amount) AS overdue_count
             FROM accountant_invoices
             WHERE hotel_id = ? AND paid_amount < total_amount`,
            [hotelId]
        ),
        db.query(
            'SELECT hotel_name, logo, location, website, business_email, hotel_phone_number FROM hotels WHERE hotel_id = ?',
            [hotelId]
        )
    ]);
    if (!hotel) return fail(res, 404, 'The hotel assigned to your account was not found.');
    return res.json({
        user: { ...user, role: 'accountant' },
       hotel: { ...hotel, currency: HOTEL_CURRENCY },
        startDate,
        endDate,
        summary: {
            ...summary,
            outstandingInvoices: Number(invoiceSummary.outstanding_count) || 0,
            outstandingAmount: Number(invoiceSummary.outstanding_amount) || 0,
            overdueInvoices: Number(invoiceSummary.overdue_count) || 0
        },
        latestPayments,
        latestExpenses
    });
});

exports.listInvoices = async (req, res) => run(res, 'load invoices', async () => {
    const { hotelId } = hotelContext(req);
    const [invoices] = await db.query(
        `SELECT id, invoice_number, client_name, unit, issue_date, due_date, tax_rate,
                subtotal, total_amount, paid_amount, currency, notes,
                CASE WHEN paid_amount >= total_amount THEN 'Paid'
                     WHEN due_date < CURRENT_DATE() THEN 'Overdue'
                     WHEN paid_amount > 0 THEN 'Partially paid'
                     ELSE 'Unpaid' END AS status
         FROM accountant_invoices WHERE hotel_id = ?
         ORDER BY issue_date DESC, id DESC LIMIT 500`,
        [hotelId]
    );
    return res.json({ invoices });
});

exports.createInvoice = async (req, res) => run(res, 'create invoice', async () => {
    const { hotelId } = hotelContext(req);
    const [[hotel]] = await db.query('SELECT location FROM hotels WHERE hotel_id = ?', [hotelId]);
    if (!hotel) return fail(res, 404, 'The hotel assigned to your account was not found.');
    const { invoice, error } = invoiceInput(req.body || {});
    if (error) return fail(res, 422, error);
    const [result] = await db.query(
        `INSERT INTO accountant_invoices
            (hotel_id, invoice_number, client_name, unit, issue_date, due_date, tax_rate,
             subtotal, total_amount, currency, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [hotelId, invoice.invoiceNumber, invoice.clientName, invoice.unit,
            invoice.issueDate, invoice.dueDate, invoice.taxRate, invoice.subtotal,
            invoice.totalAmount, invoice.currency, invoice.notes]
    );
    return res.status(201).json({ id: result.insertId, message: 'Invoice created.' });
});

exports.listPayments = async (req, res) => run(res, 'load payments', async () => {
    const { hotelId } = hotelContext(req);
    const [payments] = await db.query(
        `SELECT * FROM (${paymentLedgerQuery}) AS payment_ledger
         ORDER BY payment_date DESC, source ASC, id DESC LIMIT 500`,
        [hotelId, hotelId]
    );
    return res.json({ payments });
});

exports.createPayment = async (req, res) => run(res, 'record payment', async () => {
    const { hotelId } = hotelContext(req);
    const { payment, error } = paymentInput(req.body || {});
    if (error) return fail(res, 422, error);

    let connection;
    try {
        connection = await db.getConnection();
        await connection.beginTransaction();
        const [[invoice]] = await connection.query(
            `SELECT id, total_amount, paid_amount FROM accountant_invoices
             WHERE hotel_id = ? AND invoice_number = ? FOR UPDATE`,
            [hotelId, payment.invoiceNumber]
        );
        if (invoice && payment.amount > Number(invoice.total_amount) - Number(invoice.paid_amount) + 0.001) {
            await connection.rollback();
            return fail(res, 422, 'The payment exceeds the invoice balance.');
        }
        const [result] = await connection.query(
            `INSERT INTO accountant_payments
                (hotel_id, invoice_id, invoice_number, reference_number, guest_name, unit, payment_date, method, amount)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [hotelId, invoice?.id || null, payment.invoiceNumber, payment.referenceNumber,
                payment.guestName, payment.unit, payment.paymentDate, payment.method, payment.amount]
        );
        if (invoice) {
            await connection.query(
                `UPDATE accountant_invoices
                 SET paid_amount = paid_amount + ?
                 WHERE hotel_id = ? AND id = ?`,
                [payment.amount, hotelId, invoice.id]
            );
        }
        await notifyHotelRoles(connection, {
            hotelId,
            roles: ['accountant', 'admin', 'hotel_admin'],
            actorUserId: req.user.userId,
            eventType: 'payment.received',
            title: 'Payment received',
            message: `${payment.guestName} paid ${payment.amount.toFixed(2)} for invoice ${payment.invoiceNumber}.`,
            targetUrls: {
                accountant: '/accountant/payments.html',
                admin: '/administrator/payment.html',
                hotel_admin: '/administrator/payment.html'
            }
        });
        await connection.commit();
        return res.status(201).json({ id: result.insertId, message: 'Payment recorded.' });
    } catch (error) {
        if (connection) await connection.rollback();
        return reportError(res, error, 'record payment');
    } finally {
        connection?.release();
    }
});

exports.listExpenses = async (req, res) => run(res, 'load expenses', async () => {
    const { hotelId } = hotelContext(req);
    const [expenses] = await db.query(
        `SELECT id, expense_ref, vendor_name, category, expense_date, amount, payment_method, description
         FROM accountant_expenses WHERE hotel_id = ?
         ORDER BY expense_date DESC, id DESC LIMIT 500`,
        [hotelId]
    );
    return res.json({ expenses });
});

exports.createExpense = async (req, res) => run(res, 'record expense', async () => {
    const { hotelId } = hotelContext(req);
    const { expense, error } = expenseInput(req.body || {});
    if (error) return fail(res, 422, error);
    const [result] = await db.query(
        `INSERT INTO accountant_expenses
            (hotel_id, expense_ref, vendor_name, category, expense_date, amount, payment_method, description)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [hotelId, expense.reference, expense.vendor, expense.category, expense.date,
            expense.amount, expense.method, expense.description]
    );
    return res.status(201).json({ id: result.insertId, message: 'Expense recorded.' });
});

exports.listPayroll = async (req, res) => run(res, 'load payroll', async () => {
    const { hotelId } = hotelContext(req);
    const [payroll] = await db.query(
        `SELECT id, employee_id, employee_name, department, pay_period, pay_date,
                basic_salary, bonus, deductions, net_salary
         FROM accountant_payroll WHERE hotel_id = ?
         ORDER BY pay_date DESC, id DESC LIMIT 500`,
        [hotelId]
    );
    return res.json({ payroll });
});

exports.createPayroll = async (req, res) => run(res, 'record payroll', async () => {
    const { hotelId } = hotelContext(req);
    const { payroll, error } = payrollInput(req.body || {});
    if (error) return fail(res, 422, error);
    const [result] = await db.query(
        `INSERT INTO accountant_payroll
            (hotel_id, employee_id, employee_name, department, pay_period, pay_date,
             basic_salary, bonus, deductions, net_salary)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [hotelId, payroll.employeeId, payroll.employeeName, payroll.department,
            payroll.payPeriod, payroll.payDate, payroll.basicSalary, payroll.bonus,
            payroll.deductions, payroll.netSalary]
    );
    return res.status(201).json({ id: result.insertId, message: 'Payroll recorded.' });
});

exports.getReports = async (req, res) => run(res, 'load reports', async () => {
    const { hotelId } = hotelContext(req);
    const defaults = monthRange();
    const startDate = text(req.query.start_date, 10) || defaults.startDate;
    const endDate = text(req.query.end_date, 10) || defaults.endDate;
    const reportType = text(req.query.report_type, 40) || 'Revenue summary';
    if (!validDate(startDate) || !validDate(endDate) || startDate > endDate) {
        return fail(res, 422, 'Enter a valid report date range.');
    }
    if (!reportTypes.has(reportType)) return fail(res, 422, 'Choose a supported report type.');
    const summary = await reportTotals(hotelId, startDate, endDate);
    return res.json({
        startDate,
        endDate,
        reportType,
        summary,
        netAfterCosts: summary.received - summary.expenses - summary.payroll
    });
});

function parseSettings(value) {
    if (value && typeof value === 'object') return value;
    if (typeof value === 'string') return JSON.parse(value);
    return {};
}

exports.getSettings = async (req, res) => run(res, 'load settings', async () => {
    const { hotelId, userId } = hotelContext(req);
    const [[row]] = await db.query(
        `SELECT a.settings, h.location
         FROM hotels h
         LEFT JOIN accountant_settings a ON a.hotel_id = h.hotel_id AND a.user_id = ?
         WHERE h.hotel_id = ?`,
        [userId, hotelId]
    );
    const settings = { ...defaultSettings, ...parseSettings(row?.settings) };
    settings.currency = HOTEL_CURRENCY;
    return res.json({ settings });
});

exports.saveSettings = async (req, res) => run(res, 'save settings', async () => {
    const { hotelId, userId } = hotelContext(req);
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const [[hotel]] = await db.query('SELECT location FROM hotels WHERE hotel_id = ?', [hotelId]);
    if (!hotel) return fail(res, 404, 'The hotel assigned to your account was not found.');
    const settings = {
        language: text(body.language, 20),
        currency: HOTEL_CURRENCY,
        date_format: text(body.date_format, 20),
        theme: text(body.theme, 12).toLowerCase(),
        default_page: text(body.default_page, 20).toLowerCase(),
        session_timeout: Number(body.session_timeout),
        notifications: body.notifications === true
    };
    if (
        !['English', 'Swahili'].includes(settings.language) ||
        !['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD'].includes(settings.date_format) ||
        !['light', 'dark'].includes(settings.theme) ||
        !['dashboard', 'payments', 'invoices', 'reports'].includes(settings.default_page) ||
        ![15, 30, 60].includes(settings.session_timeout)
    ) {
        return fail(res, 422, 'One or more accountant settings are invalid.');
    }
    await db.query(
        `INSERT INTO accountant_settings (hotel_id, user_id, settings)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE settings = VALUES(settings)`,
        [hotelId, userId, JSON.stringify(settings)]
    );
    return res.json({ settings, message: 'Settings saved.' });
});
