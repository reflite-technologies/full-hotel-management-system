const API_BASE_URL = ['localhost', '127.0.0.1'].includes(window.location.hostname) &&
  window.location.port !== '5000'
  ? `http://${window.location.hostname}:5000/api`
  : '/api';
const LOGIN_PAGE = '../LOG-IN%20PAGE/log-in_page.html';
const page = document.body.dataset.page;
let currentTasks = [];
let currentSettings = {};

function signOut() {
  localStorage.removeItem('reflite_token');
  localStorage.removeItem('reflite_user');
  window.location.replace(LOGIN_PAGE);
}

async function apiRequest(path, options = {}) {
  const token = localStorage.getItem('reflite_token');
  if (!token) {
    signOut();
    throw new Error('Your session has expired. Sign in again.');
  }
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers
    }
  });
  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error(`The staff service returned an unreadable response (HTTP ${response.status}).`);
  }
  if (response.status === 401 || response.status === 403) {
    signOut();
    throw new Error(data.message || 'Your session has expired. Sign in again.');
  }
  if (!response.ok) throw new Error(data.message || `Request failed (${response.status}).`);
  return data;
}

function showError(message) {
  const error = document.getElementById('staff-error');
  if (error) {
    error.textContent = message;
    error.hidden = false;
  }
}

function clearError() {
  const error = document.getElementById('staff-error');
  if (error) {
    error.textContent = '';
    error.hidden = true;
  }
}

function showFeedback(element, message, isError = false) {
  if (!element) return;
  element.textContent = message;
  element.classList.toggle('error', isError);
}

function localDateValue(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function dateLabel(value) {
  if (!value) return '—';
  const part = String(value).slice(0, 10);
  const [year, month, day] = part.split('-');
  if (!year || !month || !day) return part;
  const format = currentSettings.date_format || localStorage.getItem('hotel-date-format') || 'DD/MM/YYYY';
  if (format === 'MM/DD/YYYY') return `${month}/${day}/${year}`;
  if (format === 'YYYY-MM-DD') return part;
  return `${day}/${month}/${year}`;
}

function scheduleRequestPeriod(request) {
  const requestedDate = request.requested_date;
  if (String(request.request_type).toLowerCase() !== 'leave') return dateLabel(requestedDate);
  const start = request.leave_start_date || requestedDate;
  const end = request.leave_end_date || requestedDate;
  return start === end
    ? dateLabel(start)
    : `${dateLabel(start)} – ${dateLabel(end)}`;
}

function timeLabel(value) {
  if (!value) return '—';
  return String(value).slice(0, 5);
}

function dateTimeLabel(value) {
  if (!value) return '—';
  const text = String(value).replace('T', ' ');
  const date = text.slice(0, 10);
  const time = text.slice(11, 16);
  return `${dateLabel(date)}${time ? ` ${time}` : ''}`;
}

function setIdentity(user, profile) {
  if (!user) return;
  const name = user.name || 'Staff member';
  const nameElement = document.getElementById('staff-name');
  const roleElement = document.getElementById('staff-role');
  const avatar = document.getElementById('staff-avatar');
  const welcome = document.getElementById('welcome-name');
  if (nameElement) nameElement.textContent = name;
  if (roleElement) roleElement.textContent = profile?.department || 'Hotel staff';
  if (avatar) avatar.textContent = name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
  if (welcome) welcome.textContent = name.split(/\s+/)[0] || 'Staff member';
}

function setHotelBrand(hotel) {
  const brand = document.querySelector('.staff-brand');
  const logo = brand?.querySelector('img');
  const name = brand?.querySelector('span');
  if (!logo || !name) return;

  const hotelName = typeof hotel?.hotel_name === 'string' && hotel.hotel_name.trim()
    ? hotel.hotel_name.trim()
    : 'Your hotel';
  name.textContent = hotelName;
  logo.alt = `${hotelName} logo`;
  logo.onerror = () => {
    logo.onerror = null;
    logo.src = '../IMAGES/logo.png';
  };
  logo.src = typeof hotel?.logo === 'string' && hotel.logo.startsWith('data:image/')
    ? hotel.logo
    : '../IMAGES/logo.png';
}

async function loadHotelBrand() {
  const data = await apiRequest('/hotels/my-hotel');
  setHotelBrand(data.hotel);
}

function updateClock() {
  const clock = document.getElementById('live-clock');
  if (!clock) return;
  try {
    clock.textContent = new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
      timeZone: currentSettings.timezone || undefined
    }).format(new Date());
  } catch {
    clock.textContent = new Date().toLocaleTimeString('en-GB', { hour12: false });
  }
}

function applyTheme(theme) {
  const resolved = theme === 'dark' ||
    (theme === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = resolved ? 'dark' : 'light';
  document.documentElement.style.colorScheme = resolved ? 'dark' : 'light';
  const button = document.querySelector('.mode');
  if (button) {
    button.innerHTML = `<i class="fa-regular ${resolved ? 'fa-sun' : 'fa-moon'}" aria-hidden="true"></i>`;
    button.setAttribute('aria-label', `Switch to ${resolved ? 'light' : 'dark'} mode`);
    button.title = `Switch to ${resolved ? 'light' : 'dark'} mode`;
  }
}

function initializeShell() {
  document.getElementById('sign-out')?.addEventListener('click', signOut);
  const storedTheme = localStorage.getItem('hotel-theme-mode') || 'light';
  applyTheme(storedTheme);
  document.querySelector('.mode')?.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    currentSettings.theme = next;
    localStorage.setItem('hotel-theme-mode', next);
    applyTheme(next);
  });
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (currentSettings.theme === 'auto') applyTheme('auto');
  });
  updateClock();
  window.setInterval(updateClock, 1000);

  try {
    const user = JSON.parse(localStorage.getItem('reflite_user') || 'null');
    if (user) setIdentity(user);
  } catch {
    localStorage.removeItem('reflite_user');
  }
  void loadHotelBrand().catch((error) => showError(error.message));
}

function setStatusBadge(status) {
  const normalized = String(status || '').toLowerCase().replaceAll(' ', '_');
  const badge = document.createElement('span');
  badge.className = `status-badge ${normalized}`;
  badge.textContent = normalized.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()) || 'Unknown';
  return badge;
}

function createCell(text) {
  const cell = document.createElement('td');
  cell.textContent = text || '—';
  return cell;
}

function renderDashboardTasks(tasks) {
  const body = document.getElementById('dashboard-task-rows');
  const empty = document.getElementById('dashboard-task-empty');
  if (!body) return;
  body.replaceChildren();
  tasks.slice(0, 6).forEach((task) => {
    const row = document.createElement('tr');
    row.append(createCell(task.title), createCell(task.area), createCell(task.priority), createCell(dateTimeLabel(task.due_at)));
    const status = document.createElement('td');
    status.append(setStatusBadge(task.status));
    row.append(status);
    body.append(row);
  });
  if (empty) empty.hidden = tasks.length > 0;
}

async function loadDashboard() {
  const data = await apiRequest('/staff/dashboard');
  setIdentity(data.user, data.profile);
  const summary = data.summary || {};
  const attendance = data.attendance;
  document.getElementById('metric-attendance').textContent = attendance
    ? String(attendance.status).replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
    : 'Not recorded';
  document.getElementById('metric-clock-in').textContent = attendance?.clock_in
    ? `Clocked in ${timeLabel(attendance.clock_in)}`
    : attendance ? 'No clock-in recorded' : 'Not marked by receptionist';
  const viewStatus = document.getElementById('view-attendance-status');
  const viewClockIn = document.getElementById('view-attendance-clock-in');
  if (viewStatus) viewStatus.textContent = document.getElementById('metric-attendance').textContent;
  if (viewClockIn) viewClockIn.textContent = document.getElementById('metric-clock-in').textContent;
  document.getElementById('metric-open-tasks').textContent = String(summary.openTasks ?? 0);
  document.getElementById('metric-due-today').textContent = String(summary.dueToday ?? 0);
  document.getElementById('metric-in-progress').textContent = String(summary.inProgress ?? 0);
  document.getElementById('metric-overdue').textContent = String(summary.overdue ?? 0);
  document.getElementById('workload-due').textContent = String(summary.dueToday ?? 0);
  document.getElementById('workload-progress').textContent = String(summary.inProgress ?? 0);
  document.getElementById('workload-open').textContent = String(summary.openTasks ?? 0);
  document.getElementById('workload-overdue').textContent = String(summary.overdue ?? 0);
  currentTasks = Array.isArray(data.tasks) ? data.tasks : [];
  renderDashboardTasks(currentTasks);
}

async function loadAttendance() {
  const { records } = await apiRequest('/staff/attendance');
  const body = document.getElementById('attendance-rows');
  if (!body) return;
  body.replaceChildren();
  records.forEach((record) => {
    const row = document.createElement('tr');
    row.append(createCell(dateLabel(record.attendance_date)), createCell(record.shift));
    row.append(createCell(timeLabel(record.clock_in)), createCell(timeLabel(record.clock_out)));
    const breakText = record.break_start || record.break_end
      ? `${timeLabel(record.break_start)} – ${timeLabel(record.break_end)}`
      : '—';
    row.append(createCell(breakText));
    const status = document.createElement('td');
    status.append(setStatusBadge(record.status));
    row.append(status);
    body.append(row);
  });
  const empty = document.getElementById('attendance-empty');
  if (empty) empty.hidden = records.length > 0;
  document.getElementById('attendance-count').textContent = String(records.length);
  document.getElementById('attendance-present').textContent = String(records.filter((item) => ['present', 'late'].includes(item.status)).length);
  document.getElementById('attendance-leave').textContent = String(records.filter((item) => item.status === 'leave').length);
}

function filteredTasks() {
  const status = document.getElementById('task-status-filter')?.value || 'all';
  const query = document.getElementById('task-search')?.value.trim().toLowerCase() || '';
  return currentTasks.filter((task) =>
    (status === 'all' || task.status === status) &&
    (!query || `${task.title} ${task.category} ${task.area}`.toLowerCase().includes(query))
  );
}

function renderTasks() {
  const body = document.getElementById('task-rows');
  const empty = document.getElementById('task-empty');
  if (!body) return;
  const tasks = filteredTasks();
  body.replaceChildren();
  tasks.forEach((task) => {
    const row = document.createElement('tr');
    row.append(createCell(task.title), createCell(task.category), createCell(task.area), createCell(task.priority), createCell(dateTimeLabel(task.due_at)));
    const updateCell = document.createElement('td');
    const controls = document.createElement('div');
    controls.className = 'task-edit';
    const status = document.createElement('select');
    status.setAttribute('aria-label', `Status for ${task.title}`);
    [['pending', 'Pending'], ['in_progress', 'In progress'], ['done', 'Done']].forEach(([value, label]) => {
      const option = new Option(label, value, false, task.status === value);
      status.add(option);
    });
    const progress = document.createElement('input');
    progress.type = 'number';
    progress.min = '0';
    progress.max = '100';
    progress.value = String(task.progress ?? 0);
    progress.setAttribute('aria-label', `Progress for ${task.title}`);
    const save = document.createElement('button');
    save.type = 'button';
    save.dataset.taskId = String(task.id);
    save.textContent = 'Save';
    controls.append(status, progress, save);
    updateCell.append(controls);
    const badgeCell = document.createElement('td');
    badgeCell.append(setStatusBadge(task.status));
    row.append(badgeCell, updateCell);
    body.append(row);
  });
  if (empty) empty.hidden = tasks.length > 0;
}

async function loadTasks() {
  const { tasks } = await apiRequest('/staff/tasks');
  currentTasks = Array.isArray(tasks) ? tasks : [];
  renderTasks();
}

async function createTask(form) {
  const values = Object.fromEntries(new FormData(form).entries());
  values.priority = String(values.priority).toLowerCase();
  const result = await apiRequest('/staff/tasks', { method: 'POST', body: JSON.stringify(values) });
  showFeedback(document.getElementById('task-feedback'), result.message);
  form.reset();
  await loadTasks();
}

function initializeTasks() {
  const form = document.getElementById('task-form');
  form?.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearError();
    try {
      await createTask(form);
    } catch (error) {
      showFeedback(document.getElementById('task-feedback'), error.message, true);
    }
  });
  document.getElementById('task-status-filter')?.addEventListener('change', renderTasks);
  document.getElementById('task-search')?.addEventListener('input', renderTasks);
  document.getElementById('task-rows')?.addEventListener('click', async (event) => {
    const button = event.target.closest('button[data-task-id]');
    if (!button) return;
    const row = button.closest('tr');
    const status = row.querySelector('select').value;
    const progress = Number(row.querySelector('input[type="number"]').value);
    button.disabled = true;
    clearError();
    try {
      const result = await apiRequest(`/staff/tasks/${encodeURIComponent(button.dataset.taskId)}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, progress })
      });
      await loadTasks();
      showFeedback(document.getElementById('task-feedback'), result.message);
    } catch (error) {
      showError(error.message);
      button.disabled = false;
    }
  });
}

async function loadSchedule() {
  const { requests, shifts } = await apiRequest('/staff/schedule-requests');
  const shiftBody = document.getElementById('schedule-shift-rows');
  shiftBody.replaceChildren();
  shifts.forEach((shift) => {
    const row = document.createElement('tr');
    row.append(createCell(dateLabel(shift.attendance_date)), createCell(shift.shift), createCell(timeLabel(shift.clock_in)), createCell(timeLabel(shift.clock_out)));
    const status = document.createElement('td');
    status.append(setStatusBadge(shift.status));
    row.append(status);
    shiftBody.append(row);
  });
  document.getElementById('schedule-shift-empty').hidden = shifts.length > 0;
  const requestBody = document.getElementById('schedule-request-rows');
  requestBody.replaceChildren();
  requests.forEach((request) => {
    const row = document.createElement('tr');
    const type = String(request.request_type).replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
    row.append(createCell(scheduleRequestPeriod(request)), createCell(type), createCell(request.preferred_shift || 'No preference'));
    const status = document.createElement('td');
    status.append(setStatusBadge(request.status));
    row.append(status);
    requestBody.append(row);
  });
  document.getElementById('schedule-request-empty').hidden = requests.length > 0;
}

function initializeSchedule() {
  const form = document.getElementById('schedule-request-form');
  if (!form) return;
  const requestType = form.elements.namedItem('request_type');
  const requestedDate = form.elements.namedItem('requested_date');
  const leaveStartDate = form.elements.namedItem('leave_start_date');
  const leaveEndDate = form.elements.namedItem('leave_end_date');
  const requestedDateField = document.getElementById('schedule-requested-date-field');
  const leaveStartField = document.getElementById('schedule-leave-start-field');
  const leaveEndField = document.getElementById('schedule-leave-end-field');
  const today = localDateValue();
  requestedDate.min = today;
  leaveStartDate.min = today;
  leaveEndDate.min = today;
  const updateDateFields = () => {
    const isLeaveRequest = requestType.value === 'leave';
    requestedDateField.hidden = isLeaveRequest;
    requestedDate.disabled = isLeaveRequest;
    requestedDate.required = !isLeaveRequest;
    leaveStartField.hidden = !isLeaveRequest;
    leaveStartDate.disabled = !isLeaveRequest;
    leaveStartDate.required = isLeaveRequest;
    leaveEndField.hidden = !isLeaveRequest;
    leaveEndDate.disabled = !isLeaveRequest;
    leaveEndDate.required = isLeaveRequest;
    leaveEndDate.min = leaveStartDate.value || today;
    if (isLeaveRequest) requestedDate.value = '';
    else {
      leaveStartDate.value = '';
      leaveEndDate.value = '';
      leaveEndDate.min = today;
    }
  };
  requestType.addEventListener('change', updateDateFields);
  leaveStartDate.addEventListener('change', () => {
    leaveEndDate.min = leaveStartDate.value || today;
    if (leaveEndDate.value && leaveEndDate.value < leaveEndDate.min) {
      leaveEndDate.value = leaveEndDate.min;
    }
  });
  updateDateFields();
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearError();
    const values = Object.fromEntries(new FormData(form).entries());
    values.request_type = String(values.request_type).toLowerCase();
    values.preferred_shift = String(values.preferred_shift).toLowerCase();
    try {
      const result = await apiRequest('/staff/schedule-requests', { method: 'POST', body: JSON.stringify(values) });
      showFeedback(document.getElementById('schedule-feedback'), result.message);
      form.reset();
      updateDateFields();
      await loadSchedule();
    } catch (error) {
      showFeedback(document.getElementById('schedule-feedback'), error.message, true);
    }
  });
}

async function loadProfile() {
  const { profile } = await apiRequest('/staff/profile');
  const form = document.getElementById('profile-form');
  ['name', 'email', 'phone', 'date_of_birth', 'address', 'emergency_contact_name', 'emergency_contact_phone'].forEach((name) => {
    const control = form.elements.namedItem(name);
    if (control) {
      const value = profile[name];
      control.value = !value ? '' : name === 'date_of_birth' ? String(value).slice(0, 10) : String(value);
    }
  });
  document.getElementById('profile-employee-code').textContent = profile.employee_code || '—';
  document.getElementById('profile-job-title').textContent = profile.job_title || '—';
  document.getElementById('profile-department').textContent = profile.department || '—';
  document.getElementById('profile-shift-pattern').textContent = profile.shift_pattern || '—';
  setIdentity({ name: profile.name }, profile);
}

function initializeProfile() {
  const form = document.getElementById('profile-form');
  form?.addEventListener('reset', () => window.setTimeout(() => {
    void loadProfile().catch((error) => showError(error.message));
  }, 0));
  form?.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearError();
    const values = Object.fromEntries(new FormData(form).entries());
    try {
      const result = await apiRequest('/staff/profile', { method: 'PUT', body: JSON.stringify(values) });
      showFeedback(document.getElementById('profile-feedback'), result.message);
      await loadProfile();
    } catch (error) {
      showFeedback(document.getElementById('profile-feedback'), error.message, true);
    }
  });
}

async function saveSettings() {
  const form = document.getElementById('settings-form');
  const alertForm = document.getElementById('notification-settings-form');
  const values = Object.fromEntries(new FormData(form).entries());
  new FormData(alertForm).forEach((value, key) => { values[key] = value === 'on'; });
  ['task_alerts', 'attendance_alerts', 'shift_alerts', 'guest_escalations'].forEach((key) => {
    values[key] = Boolean(alertForm.elements.namedItem(key).checked);
  });
  const result = await apiRequest('/staff/settings', { method: 'PUT', body: JSON.stringify(values) });
  currentSettings = result.settings;
  localStorage.setItem('hotel-theme-mode', currentSettings.theme);
  localStorage.setItem('hotel-date-format', currentSettings.date_format);
  applyTheme(currentSettings.theme);
  updateClock();
  showFeedback(document.getElementById('settings-feedback'), result.message);
}

async function loadSettings() {
  const { settings } = await apiRequest('/staff/settings');
  currentSettings = settings;
  const form = document.getElementById('settings-form');
  Object.entries(settings).forEach(([key, value]) => {
    const control = form.elements.namedItem(key);
    if (control) control.value = value;
  });
  const alertForm = document.getElementById('notification-settings-form');
  ['task_alerts', 'attendance_alerts', 'shift_alerts', 'guest_escalations'].forEach((key) => {
    alertForm.elements.namedItem(key).checked = Boolean(settings[key]);
  });
  localStorage.setItem('hotel-theme-mode', settings.theme);
  localStorage.setItem('hotel-date-format', settings.date_format);
  applyTheme(settings.theme);
}

function initializeSettings() {
  const form = document.getElementById('settings-form');
  form?.addEventListener('reset', () => window.setTimeout(() => {
    void loadSettings().catch((error) => showError(error.message));
  }, 0));
  form?.addEventListener('submit', async (event) => {
    event.preventDefault();
    try {
      await saveSettings();
    } catch (error) {
      showFeedback(document.getElementById('settings-feedback'), error.message, true);
    }
  });
  document.getElementById('notification-settings-form')?.addEventListener('change', async () => {
    try {
      await saveSettings();
    } catch (error) {
      showFeedback(document.getElementById('settings-feedback'), error.message, true);
    }
  });
}

async function refreshPage() {
  clearError();
  try {
    if (page === 'dashboard') await loadDashboard();
    if (page === 'tasks') await loadTasks();
    if (page === 'attendance') await loadAttendance();
    if (page === 'schedule') await loadSchedule();
    if (page === 'profile') await loadProfile();
    if (page === 'settings') await loadSettings();
  } catch (error) {
    showError(error.message);
  }
}

initializeShell();
void import('../notifications.js')
  .then(({ initializeNotificationCenter }) => initializeNotificationCenter())
  .catch((error) => console.error('Unable to initialize notifications:', error));
initializeTasks();
initializeSchedule();
initializeProfile();
initializeSettings();
document.getElementById('refresh-dashboard')?.addEventListener('click', refreshPage);

const taskDueDate = document.querySelector('#task-form [name="due_date"]');
if (taskDueDate) taskDueDate.min = localDateValue();
void refreshPage();
