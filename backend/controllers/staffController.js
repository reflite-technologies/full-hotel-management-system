const db = require('../config/db');
const { notifyHotelRoles } = require('../services/notifications');

const shifts = new Set(['morning', 'afternoon', 'evening', 'night']);
const attendanceStatuses = new Set(['present', 'late', 'break', 'off_duty', 'leave']);
const taskStatuses = new Set(['pending', 'in_progress', 'done']);
const taskPriorities = new Set(['low', 'medium', 'high', 'urgent']);
const requestTypes = new Set(['shift_swap', 'leave', 'overtime', 'availability_change']);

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

function validTime(value) {
    return value === '' || value === null || value === undefined ||
        (typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value));
}

function normalizeAttendance(record) {
    if (!record) return record;
    return {
        ...record,
        shift: String(record.shift || '').toLowerCase(),
        status: String(record.status || '').toLowerCase().replaceAll(' ', '_')
    };
}

function fail(res, status, message) {
    return res.status(status).json({ message });
}

async function getContext(req, res) {
    const userId = positiveId(req.user.userId);
    if (!userId) {
        fail(res, 401, 'Your staff account could not be verified.');
        return null;
    }

    const [[user]] = await db.query(
        `SELECT user_id, hotel_id, name, email, phone
         FROM users WHERE user_id = ? AND role = 'staff'`,
        [userId]
    );
    if (!user) {
        fail(res, 404, 'Staff account not found.');
        return null;
    }

    const hotelId = positiveId(user.hotel_id);
    if (!hotelId) {
        fail(res, 409, 'Your staff account is not assigned to a hotel.');
        return null;
    }

    await db.query(
        `INSERT IGNORE INTO staff_profiles (user_id, hotel_id, employee_code)
         VALUES (?, ?, ?)`,
        [userId, hotelId, `ST-${userId}`]
    );
    await db.query(
        'UPDATE staff_profiles SET hotel_id = ? WHERE user_id = ? AND hotel_id <> ?',
        [hotelId, userId, hotelId]
    );
    return { user, userId, hotelId };
}

async function run(res, action, callback) {
    try {
        return await callback();
    } catch (error) {
        console.error(`Staff ${action} error:`, error.message);
        return fail(res, 500, `Unable to ${action}.`);
    }
}

async function loadTasks(userId, hotelId) {
    const [tasks] = await db.query(
        `SELECT id, task_title AS title, task_category AS category, task_area AS area,
                priority, TIMESTAMP(due_date, due_time) AS due_at, task_status AS status,
                progress, task_notes AS notes,
                progress_notes, created_at, updated_at
         FROM staff_tasks
         WHERE assigned_user_id = ? AND hotel_id = ?
         ORDER BY CASE LOWER(REPLACE(task_status, ' ', '_'))
                    WHEN 'pending' THEN 0 WHEN 'in_progress' THEN 1 ELSE 2 END,
                  due_date ASC, due_time ASC, id DESC
         LIMIT 200`,
        [userId, hotelId]
    );
    return tasks.map((task) => ({
        ...task,
        status: String(task.status || '').toLowerCase().replaceAll(' ', '_'),
        priority: String(task.priority || '').toLowerCase()
    }));
}

exports.getDashboard = async (req, res) => run(res, 'load staff dashboard', async () => {
    const context = await getContext(req, res);
    if (!context) return;
    const { user, userId, hotelId } = context;
    const [[profile]] = await db.query(
        `SELECT employee_code, department, job_title, shift_pattern
         FROM staff_profiles WHERE user_id = ? AND hotel_id = ?`,
        [userId, hotelId]
    );
    const [[attendance]] = await db.query(
        `SELECT work_date AS attendance_date, shift, clock_in, clock_out, break_start, break_end,
                attendance_status AS status, notes
         FROM staff_attendance
         WHERE user_id = ? AND hotel_id = ? AND work_date = CURRENT_DATE()`,
        [userId, hotelId]
    );
    const [[summary]] = await db.query(
        `SELECT SUM(LOWER(task_status) <> 'done') AS open_tasks,
                SUM(LOWER(REPLACE(task_status, ' ', '_')) = 'in_progress') AS in_progress,
                SUM(LOWER(task_status) <> 'done' AND TIMESTAMP(due_date, due_time) < NOW()) AS overdue,
                SUM(LOWER(task_status) <> 'done' AND due_date = CURRENT_DATE()) AS due_today
         FROM staff_tasks WHERE assigned_user_id = ? AND hotel_id = ?`,
        [userId, hotelId]
    );
    return res.json({
        user,
        profile,
        attendance: normalizeAttendance(attendance),
        summary: {
            openTasks: Number(summary.open_tasks) || 0,
            inProgress: Number(summary.in_progress) || 0,
            overdue: Number(summary.overdue) || 0,
            dueToday: Number(summary.due_today) || 0
        },
        tasks: await loadTasks(userId, hotelId)
    });
});

exports.listTasks = async (req, res) => run(res, 'load tasks', async () => {
    const context = await getContext(req, res);
    if (!context) return;
    return res.json({ tasks: await loadTasks(context.userId, context.hotelId) });
});

exports.createTask = async (req, res) => run(res, 'create task', async () => {
    const context = await getContext(req, res);
    if (!context) return;
    const body = req.body || {};
    const title = text(body.title, 180);
    const category = text(body.category, 80);
    const area = text(body.area, 120);
    const priority = text(body.priority || 'medium', 16).toLowerCase();
    const dueDate = text(body.due_date, 10);
    const dueTime = text(body.due_time, 5);
    const notes = text(body.notes, 2000);
    if (!title || !category || !area || !taskPriorities.has(priority) ||
        !validDate(dueDate) || !validTime(dueTime) || !dueTime) {
        return fail(res, 422, 'Enter a task, category, area, priority, and valid due date and time.');
    }
    const [[profile]] = await db.query(
        'SELECT department FROM staff_profiles WHERE user_id = ? AND hotel_id = ?',
        [context.userId, context.hotelId]
    );
    const [result] = await db.query(
        `INSERT INTO staff_tasks
            (hotel_id, assigned_user_id, assigned_by, task_title, task_category, department,
             task_area, priority, due_date, due_time, task_status, task_notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', ?)`,
        [context.hotelId, context.userId, context.userId, title, category,
            profile.department, area, priority, dueDate, dueTime, notes]
    );
    return res.status(201).json({ id: result.insertId, message: 'Task created.' });
});

exports.updateTask = async (req, res) => run(res, 'update task', async () => {
    const context = await getContext(req, res);
    if (!context) return;
    const taskId = positiveId(req.params.id);
    const body = req.body || {};
    const status = text(body.status, 24).toLowerCase().replaceAll(' ', '_');
    const progress = Number(body.progress);
    const progressNotes = body.progress_notes === undefined ? null : text(body.progress_notes, 2000);
    if (!taskId) return fail(res, 400, 'A valid task ID is required.');
    if (!taskStatuses.has(status) || !Number.isInteger(progress) || progress < 0 || progress > 100) {
        return fail(res, 422, 'Choose a valid task status and progress from 0 to 100.');
    }
    const finalProgress = status === 'done' ? 100 : progress;
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();
        const [[task]] = await connection.query(
            `SELECT task_title, task_status, manager_task_id FROM staff_tasks
             WHERE id = ? AND assigned_user_id = ? AND hotel_id = ? FOR UPDATE`,
            [taskId, context.userId, context.hotelId]
        );
        if (!task) {
            await connection.rollback();
            return fail(res, 404, 'Task not found.');
        }
        await connection.query(
            `UPDATE staff_tasks
             SET task_status = ?, progress = ?, progress_notes = COALESCE(?, progress_notes)
             WHERE id = ? AND assigned_user_id = ? AND hotel_id = ?`,
            [status, finalProgress, progressNotes, taskId, context.userId, context.hotelId]
        );
        if (task.manager_task_id) {
            const managerTaskStatus = status === 'done'
                ? 'Done'
                : status === 'in_progress' ? 'In progress' : 'Pending';
            await connection.query(
                `UPDATE manager_tasks SET status = ?
                 WHERE id = ? AND hotel_id = ? AND assigned_user_id = ?`,
                [managerTaskStatus, task.manager_task_id, context.hotelId, context.userId]
            );
        }
        if (status === 'done' && String(task.task_status).toLowerCase() !== 'done') {
            await notifyHotelRoles(connection, {
                hotelId: context.hotelId,
                roles: ['manager', 'admin', 'hotel_admin'],
                actorUserId: context.userId,
                eventType: 'task.completed',
                title: 'Staff task completed',
                message: `${context.user.name} completed task ${task.task_title}.`,
                targetUrls: {
                    manager: '/manager/operations.html',
                    admin: '/administrator/staff.html',
                    hotel_admin: '/administrator/staff.html'
                }
            });
        }
        await connection.commit();
        return res.json({ message: 'Task progress saved.' });
    } catch (error) {
        await connection.rollback();
        throw error;
    } finally {
        connection.release();
    }
});

exports.getAttendance = async (req, res) => run(res, 'load attendance', async () => {
    const context = await getContext(req, res);
    if (!context) return;
    const [records] = await db.query(
        `SELECT work_date AS attendance_date, shift, clock_in, clock_out, break_start, break_end,
                attendance_status AS status, notes
         FROM staff_attendance
         WHERE user_id = ? AND hotel_id = ?
         ORDER BY work_date DESC LIMIT 90`,
        [context.userId, context.hotelId]
    );
    return res.json({ records: records.map(normalizeAttendance) });
});

exports.saveAttendance = async (req, res) => run(res, 'save attendance', async () => {
    return fail(res, 403, 'Only receptionists may mark staff attendance.');
});

exports.getScheduleRequests = async (req, res) => run(res, 'load schedule requests', async () => {
    const context = await getContext(req, res);
    if (!context) return;
    const [requests] = await db.query(
        `SELECT id, requested_date,
                DATE_FORMAT(leave_start_date, '%Y-%m-%d') AS leave_start_date,
                DATE_FORMAT(leave_end_date, '%Y-%m-%d') AS leave_end_date,
                request_type, preferred_shift, reason, status, created_at
         FROM staff_schedule_requests
         WHERE user_id = ? AND hotel_id = ?
         ORDER BY requested_date DESC, id DESC LIMIT 100`,
        [context.userId, context.hotelId]
    );
    const [shiftsForHistory] = await db.query(
        `SELECT work_date AS attendance_date, shift, clock_in, clock_out, attendance_status AS status
         FROM staff_attendance
         WHERE user_id = ? AND hotel_id = ?
         ORDER BY work_date DESC LIMIT 30`,
        [context.userId, context.hotelId]
    );
    return res.json({
        requests,
        shifts: shiftsForHistory.map(normalizeAttendance)
    });
});

exports.createScheduleRequest = async (req, res) => run(res, 'submit schedule request', async () => {
    const context = await getContext(req, res);
    if (!context) return;
    const body = req.body || {};
    const type = text(body.request_type, 32).toLowerCase();
    const leaveStartDate = text(body.leave_start_date, 10);
    const leaveEndDate = text(body.leave_end_date, 10);
    const date = type === 'leave'
        ? leaveStartDate
        : text(body.requested_date, 10);
    const preferredShift = text(body.preferred_shift || '', 24).toLowerCase();
    const reason = text(body.reason, 1000);
    const invalidLeavePeriod = type === 'leave' &&
        (!validDate(leaveStartDate) || !validDate(leaveEndDate) || leaveEndDate < leaveStartDate);
    if (!validDate(date) || !requestTypes.has(type) || invalidLeavePeriod ||
        (preferredShift && !shifts.has(preferredShift))) {
        return fail(res, 422, type === 'leave'
            ? 'Choose a valid leave start and end date, request type, and shift.'
            : 'Choose a valid requested date, request type, and shift.');
    }
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();
        await connection.query(
            `INSERT INTO staff_schedule_requests
                (hotel_id, user_id, requested_date, leave_start_date, leave_end_date,
                 request_type, preferred_shift, reason)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                context.hotelId,
                context.userId,
                date,
                type === 'leave' ? leaveStartDate : null,
                type === 'leave' ? leaveEndDate : null,
                type,
                preferredShift,
                reason
            ]
        );
        let requestPeriod = `for ${date}`;
        if (type === 'leave') {
            requestPeriod = leaveStartDate === leaveEndDate
                ? `for ${leaveStartDate}`
                : `from ${leaveStartDate} to ${leaveEndDate}`;
        }
        await notifyHotelRoles(connection, {
            hotelId: context.hotelId,
            roles: ['manager', 'admin', 'hotel_admin'],
            actorUserId: context.userId,
            eventType: 'schedule.requested',
            title: 'Schedule request submitted',
            message: `${context.user.name} submitted a ${type.replaceAll('_', ' ')} request ${requestPeriod}.`,
            targetUrls: {
                manager: '/manager/staff.html',
                admin: '/administrator/staff.html',
                hotel_admin: '/administrator/staff.html'
            }
        });
        await connection.commit();
    } catch (error) {
        await connection.rollback();
        throw error;
    } finally {
        connection.release();
    }
    return res.status(201).json({ message: 'Schedule request submitted.' });
});

exports.getProfile = async (req, res) => run(res, 'load profile', async () => {
    const context = await getContext(req, res);
    if (!context) return;
    const [[profile]] = await db.query(
        `SELECT u.name, u.email, u.phone, p.employee_code, p.department, p.job_title,
                p.shift_pattern, p.date_of_birth, p.home_address AS address,
                p.emergency_name AS emergency_contact_name,
                p.emergency_phone AS emergency_contact_phone
         FROM users u JOIN staff_profiles p ON p.user_id = u.user_id
         WHERE u.user_id = ? AND p.hotel_id = ?`,
        [context.userId, context.hotelId]
    );
    return res.json({ profile });
});

exports.saveProfile = async (req, res) => run(res, 'save profile', async () => {
    const context = await getContext(req, res);
    if (!context) return;
    const body = req.body || {};
    const name = text(body.name, 150);
    const phone = text(body.phone, 40);
    const dob = text(body.date_of_birth || '', 10);
    const address = text(body.address, 255);
    const emergencyName = text(body.emergency_contact_name, 150);
    const emergencyPhone = text(body.emergency_contact_phone, 40);
    if (!name || (dob && !validDate(dob))) {
        return fail(res, 422, 'Enter your name and a valid date of birth.');
    }
    await db.query(
        `UPDATE users SET name = ?, phone = ? WHERE user_id = ? AND hotel_id = ? AND role = 'staff'`,
        [name, phone, context.userId, context.hotelId]
    );
    await db.query(
        `UPDATE staff_profiles
         SET date_of_birth = ?, home_address = ?, emergency_name = ?, emergency_phone = ?
         WHERE user_id = ? AND hotel_id = ?`,
        [dob || null, address, emergencyName, emergencyPhone, context.userId, context.hotelId]
    );
    return res.json({ message: 'Profile saved.' });
});

const defaultPreferences = {
    language: 'English',
    timezone: 'Africa/Nairobi',
    date_format: 'DD/MM/YYYY',
    theme: 'light',
    task_alerts: true,
    attendance_alerts: true,
    shift_alerts: true,
    guest_escalations: false
};

function readPreferences(value) {
    if (typeof value === 'string') {
        try {
            value = JSON.parse(value);
        } catch {
            value = {};
        }
    }
    return { ...defaultPreferences, ...(value && typeof value === 'object' ? value : {}) };
}

exports.getSettings = async (req, res) => run(res, 'load settings', async () => {
    const context = await getContext(req, res);
    if (!context) return;
    const [[row]] = await db.query(
        'SELECT settings FROM staff_settings WHERE user_id = ?',
        [context.userId]
    );
    return res.json({ settings: readPreferences(row?.settings) });
});

exports.saveSettings = async (req, res) => run(res, 'save settings', async () => {
    const context = await getContext(req, res);
    if (!context) return;
    const body = req.body || {};
    const settings = {
        language: text(body.language, 24),
        timezone: text(body.timezone, 50),
        date_format: text(body.date_format, 16),
        theme: text(body.theme, 8).toLowerCase(),
        task_alerts: body.task_alerts === true,
        attendance_alerts: body.attendance_alerts === true,
        shift_alerts: body.shift_alerts === true,
        guest_escalations: body.guest_escalations === true
    };
    if (!['English', 'Swahili', 'French'].includes(settings.language) ||
        !['Africa/Nairobi', 'Africa/Kampala', 'UTC'].includes(settings.timezone) ||
        !['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD'].includes(settings.date_format) ||
        !['light', 'dark', 'auto'].includes(settings.theme)) {
        return fail(res, 422, 'Choose valid display and language preferences.');
    }
    await db.query(
        `INSERT INTO staff_settings (user_id, settings)
         VALUES (?, ?)
         ON DUPLICATE KEY UPDATE settings = VALUES(settings)`,
        [context.userId, JSON.stringify(settings)]
    );
    return res.json({ message: 'Settings saved.', settings });
});
