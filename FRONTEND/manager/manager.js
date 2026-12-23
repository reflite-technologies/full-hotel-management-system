const API_BASE_URL = ['localhost', '127.0.0.1'].includes(window.location.hostname) &&
	window.location.port !== '5000'
	? `http://${window.location.hostname}:5000/api`
	: '/api';
const LOGIN_PAGE = '../LOG-IN%20PAGE/log-in_page.html';
const page = document.body.dataset.page;
const token = localStorage.getItem('reflite_token');
const storedUser = localStorage.getItem('reflite_user');
let currentSettings = {};
let reservations = [];
let rooms = [];
let staff = [];
let latestReport = null;

function signOut() {
	localStorage.removeItem('reflite_token');
	localStorage.removeItem('reflite_user');
	window.location.replace(LOGIN_PAGE);
}

if (!token) signOut();
if (storedUser) {
	try {
		const user = JSON.parse(storedUser);
		if (user?.role && user.role !== 'manager') signOut();
	} catch {
		localStorage.removeItem('reflite_user');
	}
}

async function apiRequest(path, options = {}) {
	const response = await fetch(`${API_BASE_URL}${path}`, {
		...options,
		headers: {
			Authorization: `Bearer ${localStorage.getItem('reflite_token')}`,
			...(options.body ? { 'Content-Type': 'application/json' } : {}),
			...options.headers
		}
	});
	let data;
	try {
		data = await response.json();
	} catch {
		throw new Error(`The manager service returned an unreadable response (HTTP ${response.status}).`);
	}
	if (response.status === 401 || response.status === 403) {
		signOut();
		throw new Error(data.message || 'Manager access is required.');
	}
	if (!response.ok) throw new Error(data.message || `Request failed (${response.status}).`);
	return data;
}

function showError(message) {
	let error = document.getElementById('manager-error');
	if (!error) {
		error = document.createElement('p');
		error.id = 'manager-error';
		error.className = 'manager-error';
		error.setAttribute('role', 'alert');
		document.querySelector('.dashboard-content')?.prepend(error);
	}
	error.textContent = message;
	error.hidden = false;
}

function clearError() {
	const error = document.getElementById('manager-error');
	if (error) {
		error.textContent = '';
		error.hidden = true;
	}
}

function showFeedback(element, message, isError = false) {
	if (!element) return;
	element.textContent = message;
	element.classList.toggle('error', isError);
	element.style.color = isError ? 'var(--red)' : 'var(--green)';
}

function localDateValue(date = new Date()) {
	return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function formatDate(value) {
	if (!value) return '—';
	const dateString = String(value).slice(0, 10);
	const date = new Date(`${dateString}T00:00:00`);
	return Number.isNaN(date.getTime())
		? dateString
		: new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }).format(date);
}

function formatCurrency(value) {
	const amount = Number(value) || 0;
	return new Intl.NumberFormat('en-KE', {
		style: 'currency',
		currency: 'KES',
		maximumFractionDigits: 2
	}).format(amount);
}

function setHotel(hotel) {
	const name = typeof hotel?.hotel_name === 'string' && hotel.hotel_name.trim()
		? hotel.hotel_name.trim()
		: 'Your hotel';
	document.querySelectorAll('#hotel-name, #hotel-name-top').forEach((element) => {
		element.textContent = name;
	});
	const logo = document.getElementById('hotel-logo');
	if (!logo) return;
	logo.alt = `${name} logo`;
	logo.onerror = () => {
		logo.onerror = null;
		logo.src = '../IMAGES/logo.png';
	};
	logo.src = typeof hotel?.logo === 'string' && hotel.logo.startsWith('data:image/')
		? hotel.logo
		: '../IMAGES/logo.png';
}

function setIdentity(user, settings = {}) {
	if (!user) return;
	const name = user.name || 'Hotel Manager';
	const role = settings.job_title || 'Hotel Manager';
	const nameElement = document.getElementById('manager-name');
	const roleElement = document.getElementById('manager-role');
	const avatar = document.getElementById('manager-avatar');
	if (nameElement) nameElement.textContent = name;
	if (roleElement) roleElement.textContent = role;
	if (avatar) {
		avatar.textContent = name.split(/\s+/).filter(Boolean).slice(0, 2)
			.map((part) => part[0]).join('').toUpperCase();
	}
	localStorage.setItem('reflite_user', JSON.stringify(user));
}

function setTheme(theme) {
	const resolved = theme === 'dark' ? 'dark' : 'light';
	document.body.dataset.theme = resolved;
	localStorage.setItem('manager-theme', resolved);
	const button = document.getElementById('theme-toggle');
	if (button) {
		button.setAttribute('aria-label', `Switch to ${resolved === 'dark' ? 'light' : 'dark'} mode`);
		button.title = `Switch to ${resolved === 'dark' ? 'light' : 'dark'} mode`;
		const icon = button.querySelector('i');
		if (icon) icon.className = `fa-regular ${resolved === 'dark' ? 'fa-sun' : 'fa-moon'}`;
	}
}

function initializeShell() {
	document.querySelectorAll('.dashboard-heading').forEach((heading) => {
		const images = document.createElement('div');
		images.className = 'manager-banner-images';
		images.setAttribute('aria-hidden', 'true');
		for (let index = 1; index <= 4; index += 1) {
			const image = document.createElement('img');
			image.src = `../IMAGES/banner-${index}.jpeg`;
			image.alt = '';
			images.append(image);
		}
		heading.append(images);
	});
	const icons = {
		'dashboard.html': 'fa-house',
		'operations.html': 'fa-list-check',
		'reservations.html': 'fa-calendar-check',
		'staff.html': 'fa-users',
		'reports.html': 'fa-chart-line',
		'settings.html': 'fa-gear'
	};
	document.querySelectorAll('.sidebar nav a').forEach((link) => {
		const iconName = icons[link.getAttribute('href')];
		if (iconName) {
			const icon = document.createElement('i');
			icon.className = `fa-solid ${iconName}`;
			icon.setAttribute('aria-hidden', 'true');
			link.prepend(icon);
		}
		if (link.getAttribute('href') === `${page}.html`) {
			link.classList.add('active');
			link.setAttribute('aria-current', 'page');
		} else {
			link.classList.remove('active');
		}
	});
	setTheme(localStorage.getItem('manager-theme') || 'light');
	document.getElementById('theme-toggle')?.addEventListener('click', () => {
		setTheme(document.body.dataset.theme === 'dark' ? 'light' : 'dark');
	});
	document.getElementById('sign-out')?.addEventListener('click', signOut);
	document.getElementById('refresh-dashboard')?.addEventListener('click', () => {
		void refreshPage();
	});
	const clock = document.getElementById('live-clock');
	const updateClock = () => {
		if (clock) clock.textContent = new Date().toLocaleTimeString('en-GB', { hour12: false });
	};
	updateClock();
	window.setInterval(updateClock, 1000);
	document.querySelectorAll('input[type="date"]').forEach((input) => {
		if (input.value) return;
		input.value = input.name === 'start_date' ? localDateValue(new Date(new Date().getFullYear(), new Date().getMonth(), 1)) : localDateValue();
	});
	document.getElementById('report-period')?.addEventListener('change', (event) => {
		const form = document.getElementById('manager-report-form');
		const end = form?.elements.end_date?.value;
		if (!form || !end) return;
		const endDate = new Date(`${end}T00:00:00`);
		if (Number.isNaN(endDate.getTime())) return;
		let startDate = new Date(endDate);
		switch (event.currentTarget.value) {
			case 'Daily':
				break;
			case 'Weekly':
				startDate.setDate(startDate.getDate() - 6);
				break;
			case 'Monthly':
				startDate = new Date(endDate.getFullYear(), endDate.getMonth(), 1);
				break;
			case 'Quarterly':
				startDate = new Date(endDate.getFullYear(), Math.floor(endDate.getMonth() / 3) * 3, 1);
				break;
			default:
				return;
		}
		form.elements.start_date.value = localDateValue(startDate);
	});
	const reportDate = document.getElementById('report-date');
	reportDate?.addEventListener('change', () => {
		if (page === 'dashboard') void refreshPage();
		else if (page === 'reports') {
			const form = document.getElementById('manager-report-form');
			if (form && reportDate.value) {
				form.elements.start_date.value = reportDate.value;
				form.elements.end_date.value = reportDate.value;
			}
			void loadReport();
		}
	});
	document.getElementById('occupancy-target')?.addEventListener('input', (event) => {
		const output = document.getElementById('target-value');
		if (output) output.textContent = `${event.currentTarget.value}%`;
	});
	if (page === 'reservations') {
		const checkIn = document.getElementById('manager-check-in');
		const checkOut = document.getElementById('manager-check-out');
		if (checkIn) checkIn.value = localDateValue();
		if (checkOut) checkOut.value = localDateValue(new Date(Date.now() + 86400000));
	}
}

function statusPill(value) {
	const status = String(value || 'Pending');
	const normalized = status.toLowerCase().replaceAll(/[\s_]+/g, '-');
	const className = ['approved', 'confirmed', 'checked-in', 'done', 'active', 'paid'].includes(normalized)
		? 'confirmed'
		: ['cancelled', 'checked-out', 'inactive', 'maintenance', 'rejected'].includes(normalized)
			? 'cancelled'
			: ['on-leave', 'late', 'urgent'].includes(normalized)
				? 'late'
				: 'pending';
	const element = document.createElement('span');
	element.className = `status ${className}`;
	element.textContent = status.replaceAll('_', ' ');
	return element;
}

function appendCell(row, value) {
	const cell = row.insertCell();
	if (value instanceof Node) cell.append(value);
	else cell.textContent = value === null || value === undefined || value === '' ? '—' : String(value);
	return cell;
}

function emptyTable(table, message) {
	const body = table?.tBodies[0];
	if (!body) return;
	body.replaceChildren();
	const row = body.insertRow();
	const cell = row.insertCell();
	cell.colSpan = table.tHead?.rows[0]?.cells.length || 1;
	cell.className = 'empty-state';
	cell.textContent = message;
}

function renderDashboard(data) {
	const summary = data.summary || {};
	const occupancy = `${Number(summary.occupancyRate) || 0}%`;
	const values = [
		['manager-occupancy', occupancy],
		['manager-revenue', formatCurrency(summary.revenue)],
		['manager-arrivals', summary.arrivals || 0],
		['manager-issues', (Number(summary.maintenance) || 0) + (Number(summary.openTasks) || 0)]
	];
	values.forEach(([id, value]) => {
		const element = document.getElementById(id);
		if (element) element.textContent = String(value);
	});
	const pending = document.getElementById('manager-pending-arrivals');
	if (pending) pending.textContent = `${summary.pendingArrivals || 0} pending check-in`;
	const occupancyValue = document.getElementById('occupancy-value');
	if (occupancyValue) occupancyValue.textContent = occupancy;
	const occupancyProgress = document.getElementById('occupancy-progress');
	if (occupancyProgress) occupancyProgress.style.width = `${Math.max(0, Math.min(100, Number(summary.occupancyRate) || 0))}%`;
	[
		['occupied-room-count', summary.occupiedRooms || 0],
		['ready-room-count', summary.roomsReady || 0],
		['maintenance-room-count', summary.maintenance || 0],
		['staff-active-count', `${summary.staffActive || 0} active staff`],
		['staff-leave-count', `${summary.staffOnLeave || 0} on leave`],
		['staff-duty-count', `${summary.staffOnDuty || 0} on duty today`]
	].forEach(([id, value]) => {
		const element = document.getElementById(id);
		if (element) element.textContent = String(value);
	});
	const dateLabel = document.getElementById('manager-date');
	if (dateLabel) dateLabel.textContent = formatDate(data.reportDate || localDateValue());
	const welcome = document.getElementById('manager-welcome');
	if (welcome) welcome.textContent = `Welcome, ${data.user?.name || 'Manager'}`;
	const openTasks = document.getElementById('dashboard-open-tasks');
	if (openTasks) openTasks.textContent = `${summary.openTasks || 0} open`;
	renderReservations(data.reservations || [], true);
	renderDashboardStaff(data.staff || []);
	renderDashboardTasks(data.tasks || []);
	renderAnnouncements(data.announcements || []);
}

function renderDashboardStaff(records) {
	const list = document.getElementById('staff-list');
	if (!list) return;
	list.replaceChildren();
	const activeStaff = records.filter((person) => person.status === 'Active').slice(0, 3);
	if (!activeStaff.length) {
		const empty = document.createElement('p');
		empty.className = 'empty-state';
		empty.textContent = 'No active staff members in the roster.';
		list.append(empty);
		return;
	}
	activeStaff.forEach((person) => {
		const item = document.createElement('div');
		const avatar = document.createElement('span');
		avatar.className = 'staff-avatar';
		avatar.textContent = person.name.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
		const details = document.createElement('span');
		const name = document.createElement('strong');
		const department = document.createElement('small');
		name.textContent = person.name;
		department.textContent = person.department;
		details.append(name, department);
		item.append(avatar, details, statusPill(person.shift || 'Active'));
		list.append(item);
	});
}

function renderDashboardTasks(tasks) {
	const list = document.getElementById('task-list');
	if (!list) return;
	list.replaceChildren();
	const openTasks = tasks.filter((task) => task.status !== 'Done').slice(0, 6);
	if (!openTasks.length) {
		const empty = document.createElement('li');
		empty.className = 'empty-state';
		empty.textContent = 'No open operations tasks.';
		list.append(empty);
		return;
	}
	openTasks.forEach((task) => {
		const item = document.createElement('li');
		const label = document.createElement('label');
		const checkbox = document.createElement('input');
		checkbox.type = 'checkbox';
		checkbox.setAttribute('aria-label', `Mark ${task.task_type} for ${task.task_area} as done`);
		checkbox.addEventListener('change', async () => {
			try {
				await apiRequest(`/manager/tasks/${encodeURIComponent(task.id)}/status`, {
					method: 'PATCH',
					body: JSON.stringify({ status: 'Done' })
				});
				await refreshPage();
			} catch (error) {
				showError(error.message);
			}
		});
		label.append(checkbox, document.createTextNode(`${task.task_type}: ${task.task_area}`));
		const due = document.createElement('span');
		due.textContent = `Due ${formatDate(task.due_date)} ${String(task.due_time || '').slice(0, 5)}`;
		item.append(label, due);
		list.append(item);
	});
}

function renderAnnouncements(records) {
	const list = document.getElementById('announcement-list');
	if (!list) return;
	list.replaceChildren();
	records.slice(0, 5).forEach((announcement) => {
		const item = document.createElement('li');
		const message = document.createElement('strong');
		const meta = document.createElement('small');
		message.textContent = announcement.message;
		meta.textContent = `${announcement.audience} · ${formatDate(announcement.created_at)}`;
		item.append(message, meta);
		list.append(item);
	});
	if (!records.length) {
		const empty = document.createElement('li');
		empty.className = 'empty-state';
		empty.textContent = 'No announcements posted yet.';
		list.append(empty);
	}
}

function normalizedStatus(value) {
	return String(value || '').toLowerCase().replaceAll('_', ' ');
}

function renderReservations(records, dashboard = false) {
	reservations = records;
	const table = document.getElementById('reservations-table');
	const body = table?.tBodies[0];
	if (!table || !body) return;
	body.replaceChildren();
	if (!records.length) {
		emptyTable(table, 'No reservations have been recorded for this hotel.');
		updateReservationCounts();
		return;
	}
	records.forEach((reservation) => {
		const row = body.insertRow();
		row.dataset.status = normalizedStatus(reservation.status);
		const guest = document.createElement('span');
		const guestName = document.createElement('strong');
		const guestEmail = document.createElement('small');
		guestName.textContent = reservation.guest_name;
		guestEmail.textContent = reservation.guest_email;
		guest.append(guestName, guestEmail);
		appendCell(row, guest);
		appendCell(row, `Room ${reservation.room_no} · ${reservation.room_type}`);
		if (dashboard) {
			appendCell(row, formatDate(reservation.check_in));
			appendCell(row, formatDate(reservation.check_out));
			appendCell(row, reservation.payment_status);
			appendCell(row, statusPill(reservation.status));
		} else {
			appendCell(row, `${formatDate(reservation.check_in)} – ${formatDate(reservation.check_out)}`);
			appendCell(row, reservation.payment_status);
			appendCell(row, statusPill(reservation.status));
			const action = document.createElement('button');
			action.type = 'button';
			action.className = 'row-action reservation-action';
			action.dataset.id = reservation.id;
			const status = normalizedStatus(reservation.status);
			const nextStatus = status === 'pending' ? 'confirmed'
				: status === 'confirmed' ? 'checked_in'
					: status === 'checked in' ? 'checked_out'
						: '';
			action.dataset.nextStatus = nextStatus;
			action.textContent = nextStatus
				? ({ confirmed: 'Confirm', checked_in: 'Check in', checked_out: 'Check out' })[nextStatus]
				: 'View';
			appendCell(row, action);
		}
	});
	filterReservations();
	updateReservationCounts();
}

function updateReservationCounts() {
	const total = document.getElementById('reservation-total');
	const pending = document.getElementById('reservation-pending');
	if (total) total.textContent = String(reservations.length).padStart(2, '0');
	if (pending) {
		pending.textContent = String(reservations.filter((item) => normalizedStatus(item.status) === 'pending').length).padStart(2, '0');
	}
}

function filterReservations() {
	const search = document.getElementById('reservation-search')?.value.trim().toLowerCase() || '';
	const status = document.getElementById('reservation-status')?.value || 'all';
	let visible = 0;
	document.querySelectorAll('#reservations-table tbody tr').forEach((row) => {
		const matchStatus = status === 'all' || row.dataset.status === status;
		const matchSearch = !search || row.textContent.toLowerCase().includes(search);
		row.hidden = !matchStatus || !matchSearch;
		if (!row.hidden) visible += 1;
	});
	const empty = document.getElementById('no-reservations');
	if (empty) empty.hidden = visible > 0;
}

function populateRoomOptions(roomList) {
	const roomType = document.getElementById('manager-room-type');
	const roomSelect = document.getElementById('manager-room-number');
	if (!roomType || !roomSelect) return;
	rooms = roomList;
	roomType.replaceChildren(new Option('Select room type', '', true, true));
	roomType.options[0].disabled = true;
	[...new Set(roomList.filter((room) => room.status !== 'maintenance').map((room) => room.room_type))]
		.sort()
		.forEach((type) => roomType.add(new Option(type, type)));
	const updateRooms = () => {
		const available = roomList.filter((room) =>
			room.status !== 'maintenance' && (!roomType.value || room.room_type === roomType.value)
		);
		roomSelect.replaceChildren(new Option('Select room', '', true, true));
		roomSelect.options[0].disabled = true;
		available.forEach((room) => {
			roomSelect.add(new Option(
				`Room ${room.room_number} · ${formatCurrency(room.price_per_night)} / night`,
				String(room.id)
			));
		});
	};
	roomType.onchange = updateRooms;
	updateRooms();
}

function renderOperations(roomsData, tasksData, staffData) {
	rooms = roomsData;
	staff = staffData;
	const table = document.getElementById('operations-table');
	const body = table?.tBodies[0];
	if (body) {
		body.replaceChildren();
		if (!rooms.length) {
			emptyTable(table, 'No rooms are registered for this hotel.');
		} else {
			rooms.forEach((room) => {
				const row = body.insertRow();
				row.dataset.status = room.status;
				const roomCell = appendCell(row, `Room ${room.room_number}`);
				const floor = document.createElement('small');
				floor.textContent = room.floor ? `${room.floor} floor` : '';
				roomCell.append(floor);
				appendCell(row, room.current_guest);
				appendCell(row, `${room.room_type}${room.floor ? ` · ${room.floor} floor` : ''}`);
				appendCell(row, room.maintenance_info);
				appendCell(row, statusPill(room.status));
				const action = document.createElement('button');
				action.type = 'button';
				action.className = 'row-action operation-action';
				action.dataset.room = `Room ${room.room_number}`;
				action.dataset.status = room.status;
				action.textContent = room.status === 'maintenance' ? 'Review' : 'Assign';
				appendCell(row, action);
			});
		}
	}
	const ready = rooms.filter((room) => room.status === 'available').length;
	const occupied = rooms.filter((room) => room.status === 'occupied').length;
	const maintenance = rooms.filter((room) => room.status === 'maintenance').length;
	[
		['operations-ready-count', ready],
		['operations-ready-summary', `${ready} / ${rooms.length}`],
		['operations-occupied-summary', occupied],
		['operations-maintenance-summary', maintenance],
		['operations-open-count', tasksData.filter((task) => task.status !== 'Done').length],
		['unassigned-task-count', tasksData.filter((task) => task.status !== 'Done').length]
	].forEach(([id, value]) => {
		const element = document.getElementById(id);
		if (element) element.textContent = String(value);
	});
	const staffSelect = document.getElementById('operation-assigned-to');
	if (staffSelect) {
		const presentStaff = staff.filter((person) => person.account_user_id && (
			['active', 'present', 'available', 'on duty', 'on_duty']
				.includes(String(person.status || '').trim().toLowerCase())
		));
		staffSelect.replaceChildren(new Option(
			presentStaff.length ? 'Select present team member' : 'No present staff available',
			'',
			true,
			true
		));
		staffSelect.options[0].disabled = true;
		staffSelect.disabled = presentStaff.length === 0;
		presentStaff.forEach((person) => {
			const assignmentId = person.account_user_id
				? `USER-${person.account_user_id}`
				: person.id;
			staffSelect.add(new Option(`${person.name} · ${person.department}`, assignmentId));
		});
	}
	renderOperationsTasks(tasksData);
	filterOperations();
}

function renderOperationsTasks(tasks) {
	const list = document.getElementById('operations-task-list');
	if (!list) return;
	list.replaceChildren();
	if (!tasks.length) {
		const empty = document.createElement('li');
		empty.className = 'empty-state';
		empty.textContent = 'No operations tasks have been assigned.';
		list.append(empty);
		return;
	}
	tasks.slice(0, 20).forEach((task) => {
		const item = document.createElement('li');
		const detail = document.createElement('span');
		const title = document.createElement('strong');
		const meta = document.createElement('small');
		const status = document.createElement('em');
		title.textContent = `${task.task_type}: ${task.task_area}`;
		meta.textContent = `${task.assigned_to} · ${task.priority} · ${task.status}`;
		status.textContent = `${formatDate(task.due_date)} ${String(task.due_time || '').slice(0, 5)}`;
		detail.append(title, meta);
		item.append(detail, status);
		if (task.status !== 'Done') {
			const button = document.createElement('button');
			button.type = 'button';
			button.className = 'row-action task-complete';
			button.dataset.id = task.id;
			button.textContent = 'Complete';
			item.append(button);
		}
		list.append(item);
	});
}

function filterOperations() {
	const query = document.getElementById('operation-search')?.value.trim().toLowerCase() || '';
	const selectedStatus = document.getElementById('operation-status')?.value || 'all';
	let visible = 0;
	document.querySelectorAll('#operations-table tbody tr').forEach((row) => {
		const matchesStatus = selectedStatus === 'all' || row.dataset.status === selectedStatus;
		const matchesText = !query || row.textContent.toLowerCase().includes(query);
		row.hidden = !matchesStatus || !matchesText;
		if (!row.hidden) visible += 1;
	});
	const empty = document.getElementById('no-operation-results');
	if (empty) empty.hidden = visible > 0;
}

function updateStaffSummary() {
	const active = staff.filter((person) => person.status === 'Active').length;
	const onLeave = staff.filter((person) => person.status === 'On Leave').length;
	const inactive = staff.filter((person) => person.status === 'Inactive').length;
	[
		['total-staff-count', staff.length],
		['active-staff-count', active],
		['staff-total', staff.length],
		['staff-active', active],
		['staff-leave', onLeave],
		['open-role-count', inactive]
	].forEach(([id, value]) => {
		const element = document.getElementById(id);
		if (element) element.textContent = String(value).padStart(2, '0');
	});
}

function renderStaff(records) {
	staff = records;
	const table = document.getElementById('staff-table');
	const body = table?.tBodies[0];
	if (!table || !body) return;
	body.replaceChildren();
	if (!records.length) {
		emptyTable(table, 'No staff have been added to this hotel roster.');
		updateStaffSummary();
		return;
	}
	records.forEach((person) => {
		const row = body.insertRow();
		row.dataset.status = person.status.toLowerCase();
		row.dataset.department = person.department.toLowerCase();
		appendCell(row, `${person.name} · ${person.id}`);
		appendCell(row, person.role);
		appendCell(row, person.department);
		appendCell(row, person.shift);
		appendCell(row, person.phone);
		appendCell(row, statusPill(person.status));
		appendCell(row, person.assigned_area);
		const action = document.createElement('button');
		action.type = 'button';
		action.className = 'row-action staff-action';
		action.dataset.id = person.id;
		action.textContent = 'Review';
		appendCell(row, action);
	});
	updateStaffSummary();
	filterStaff();
}

function scheduleRequestPeriod(request) {
	const requestedDate = request.requested_date;
	if (String(request.request_type).toLowerCase() !== 'leave') return formatDate(requestedDate);
	const startDate = request.leave_start_date || requestedDate;
	const endDate = request.leave_end_date || requestedDate;
	return startDate === endDate
		? formatDate(startDate)
		: `${formatDate(startDate)} – ${formatDate(endDate)}`;
}

function renderScheduleRequests(requests) {
	const body = document.getElementById('staff-schedule-request-rows');
	if (!body) return;
	body.replaceChildren();
	if (!requests.length) {
		const row = body.insertRow();
		const cell = row.insertCell();
		cell.colSpan = 7;
		cell.className = 'empty-state';
		cell.textContent = 'No staff leave or schedule requests have been submitted.';
		return;
	}

	requests.forEach((request) => {
		const row = body.insertRow();
		row.dataset.requestId = String(request.id);
		appendCell(row, request.staff_name);
		appendCell(row, String(request.request_type || '').replaceAll('_', ' ')
			.replace(/\b\w/g, (letter) => letter.toUpperCase()));
		appendCell(row, scheduleRequestPeriod(request));
		appendCell(row, request.preferred_shift || 'No preference');
		appendCell(row, request.reason);
		appendCell(row, statusPill(request.status));
		const actions = document.createElement('div');
		actions.className = 'schedule-review-actions';
		if (String(request.status).toLowerCase() === 'pending') {
			['Approved', 'Rejected'].forEach((status) => {
				const button = document.createElement('button');
				button.type = 'button';
				button.className = `schedule-review-action ${status.toLowerCase()}`;
				button.dataset.requestId = String(request.id);
				button.dataset.reviewStatus = status;
				button.textContent = status === 'Approved' ? 'Approve' : 'Reject';
				actions.append(button);
			});
		} else {
			actions.textContent = 'Reviewed';
		}
		appendCell(row, actions);
	});
}

async function loadScheduleRequests() {
	const feedback = document.getElementById('schedule-request-feedback');
	try {
		const data = await apiRequest('/manager/schedule-requests');
		if (!Array.isArray(data.requests)) {
			throw new Error('The server returned invalid staff schedule request data.');
		}
		renderScheduleRequests(data.requests);
		showFeedback(feedback, `${data.requests.filter((request) =>
			String(request.status).toLowerCase() === 'pending').length} request(s) awaiting review.`);
	} catch (error) {
		showFeedback(feedback, error.message, true);
	}
}

function filterStaff() {
	const query = document.getElementById('staff-search')?.value.trim().toLowerCase() || '';
	const department = document.getElementById('staff-department-filter')?.value || 'all';
	const status = document.getElementById('staff-status-filter')?.value || 'all';
	let visible = 0;
	document.querySelectorAll('#staff-table tbody tr').forEach((row) => {
		const matchesDepartment = department === 'all' || row.dataset.department === department;
		const matchesStatus = status === 'all' || row.dataset.status === status;
		const matchesSearch = !query || row.textContent.toLowerCase().includes(query);
		row.hidden = !matchesDepartment || !matchesStatus || !matchesSearch;
		if (!row.hidden) visible += 1;
	});
	const empty = document.getElementById('no-staff-results');
	if (empty) empty.hidden = visible > 0;
}

function renderReport(report) {
	latestReport = report;
	const metrics = report.metrics;
	const issueCount = (Number(metrics.maintenanceRooms) || 0) + (Number(metrics.openTasks) || 0);
	[
		['report-occupancy', `${metrics.occupancyRate}%`],
		['report-revenue', formatCurrency(metrics.revenue)],
		['report-arrivals', metrics.arrivals],
		['report-issues', issueCount]
	].forEach(([id, value]) => {
		const element = document.getElementById(id);
		if (element) element.textContent = String(value);
	});
	const keyMetrics = document.getElementById('report-key-metrics');
	const highlights = document.getElementById('report-highlights');
	if (keyMetrics) {
		keyMetrics.replaceChildren();
		[
			['Rooms occupied', `${metrics.occupiedRooms} / ${metrics.totalRooms}`],
			['Rooms ready', metrics.roomsReady],
			['Staff active', metrics.activeStaff],
			['Tasks completed', metrics.completedTasks],
			['Staff attendance', `${metrics.attendanceRate}%`]
		].forEach(([label, value]) => appendSummaryItem(keyMetrics, label, value));
	}
	if (highlights) {
		highlights.replaceChildren();
		[
			['Report period', `${formatDate(report.startDate)} – ${formatDate(report.endDate)}`],
			['Arrivals checked in', `${metrics.checkedIn} of ${metrics.arrivals}`],
			['Tasks still open', metrics.openTasks],
			['Staff on leave', metrics.staffOnLeave]
		].forEach(([label, value]) => appendSummaryItem(highlights, label, value));
	}
}

function appendSummaryItem(list, label, value) {
	const item = document.createElement('li');
	const labelNode = document.createElement('label');
	const valueNode = document.createElement('span');
	labelNode.textContent = label;
	valueNode.textContent = String(value);
	item.append(labelNode, valueNode);
	list.append(item);
}

async function loadReport() {
	const form = document.getElementById('manager-report-form');
	const start = form?.elements.start_date?.value || document.getElementById('report-date')?.value || localDateValue();
	const end = form?.elements.end_date?.value || start;
	const type = form?.elements.report_type?.value || 'Operations overview';
	try {
		const query = new URLSearchParams({ start_date: start, end_date: end, report_type: type });
		const data = await apiRequest(`/manager/reports?${query}`);
		renderReport(data.report);
		showFeedback(document.getElementById('report-form-feedback'), `${type} report generated.`);
	} catch (error) {
		showFeedback(document.getElementById('report-form-feedback'), error.message, true);
	}
}

function csvEscape(value) {
	return `"${String(value ?? '').replaceAll('"', '""')}"`;
}

function escapeHtml(value) {
	return String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

function exportReport(format) {
	if (!latestReport) {
		showFeedback(document.getElementById('report-form-feedback'), 'Generate a report before exporting.', true);
		return;
	}
	if (format === 'pdf') {
		const report = latestReport;
		const metrics = report.metrics || {};
		const property = document.getElementById('hotel-name')?.textContent?.trim() || '';
		Promise.resolve(window.RefliteReportPdf?.open({
			title: report.reportType || 'Management Report',
			property,
			period: `${report.startDate} to ${report.endDate}`,
			sections: [
				{
					title: 'Platform summary',
					columns: [{ label: 'Metric', key: 'metric' }, { label: 'Value', key: 'value' }],
					rows: Object.entries({
						'Occupancy rate': `${metrics.occupancyRate}%`,
						'Occupied rooms': `${metrics.occupiedRooms} / ${metrics.totalRooms}`,
						'Rooms ready': metrics.roomsReady,
						'Revenue': formatCurrency(metrics.revenue),
						'Payment count': metrics.paymentCount,
						'Check-ins': `${metrics.checkedIn} / ${metrics.arrivals}`,
						'Staff active': metrics.activeStaff,
						'Staff attendance': `${metrics.attendanceRate}%`,
						'Tasks completed': metrics.completedTasks,
						'Open tasks': metrics.openTasks
					}).map(([metric, value]) => ({ metric, value }))
				}
			]
		})).then(() => {
			showFeedback(document.getElementById('report-form-feedback'), 'Use the print dialog to save this report as PDF.');
		}).catch((error) => {
			showFeedback(document.getElementById('report-form-feedback'), error.message, true);
		});
		return;
	}
	const report = latestReport;
	const metrics = report.metrics;
	const rows = Object.entries(metrics);
	const dataByFormat = {
		csv: {
			mime: 'text/csv;charset=utf-8',
			content: [['Metric', 'Value'], ...rows].map((row) => row.map(csvEscape).join(',')).join('\n')
		},
		json: { mime: 'application/json;charset=utf-8', content: JSON.stringify(report, null, 2) },
		txt: { mime: 'text/plain;charset=utf-8', content: `${report.reportType}\n${report.startDate} – ${report.endDate}\n\n${rows.map(([key, value]) => `${key}: ${value}`).join('\n')}` },
		html: {
			mime: 'text/html;charset=utf-8',
			content: `<!doctype html><meta charset="utf-8"><title>${escapeHtml(report.reportType)}</title><h1>${escapeHtml(report.reportType)}</h1><p>${escapeHtml(report.startDate)} – ${escapeHtml(report.endDate)}</p><table><tbody>${rows.map(([key, value]) => `<tr><th>${escapeHtml(key)}</th><td>${escapeHtml(value)}</td></tr>`).join('')}</tbody></table>`
		}
	};
	const file = dataByFormat[format] || dataByFormat.csv;
	const url = URL.createObjectURL(new Blob([file.content], { type: file.mime }));
	const link = document.createElement('a');
	link.href = url;
	link.download = `manager-${report.reportType.toLowerCase().replaceAll(/[^a-z0-9]+/g, '-')}.${format}`;
	document.body.append(link);
	link.click();
	link.remove();
	URL.revokeObjectURL(url);
	showFeedback(document.getElementById('report-form-feedback'), `Report exported as ${format.toUpperCase()}.`);
}

function settingsPayload() {
	const form = document.getElementById('manager-settings-form');
	const payload = Object.fromEntries(new FormData(form).entries());
	document.querySelectorAll('.settings-toggle input[type="checkbox"][name]').forEach((input) => {
		payload[input.name] = input.checked;
	});
	[
		'auto_approve_room_status', 'maintenance_escalation_threshold', 'daily_report_schedule',
		'two_factor_authentication', 'data_retention_period', 'backup_frequency'
	].forEach((name) => {
		const control = document.querySelector(`[name="${name}"]`);
		if (control) payload[name] = control.value;
	});
	return payload;
}

function applySettings(data) {
	currentSettings = data.settings || {};
	const form = document.getElementById('manager-settings-form');
	if (form) {
		form.elements.manager_name.value = data.user?.name || '';
		form.elements.job_title.value = currentSettings.job_title || 'Hotel Manager';
		form.elements.email.value = data.user?.email || '';
		form.elements.phone.value = data.user?.phone || '';
		['timezone', 'currency', 'checkin_time', 'checkout_time'].forEach((name) => {
			if (form.elements[name]) form.elements[name].value = currentSettings[name] || '';
		});
	}
	document.querySelectorAll('.settings-toggle input[type="checkbox"][name]').forEach((input) => {
		input.checked = currentSettings[input.name] === true;
	});
	[
		'auto_approve_room_status', 'maintenance_escalation_threshold', 'daily_report_schedule',
		'two_factor_authentication', 'data_retention_period', 'backup_frequency'
	].forEach((name) => {
		const control = document.querySelector(`[name="${name}"]`);
		if (control) control.value = currentSettings[name] || '';
	});
}

async function loadSettings() {
	const data = await apiRequest('/manager/settings');
	applySettings(data);
	setIdentity(data.user, data.settings);
}

async function refreshPage() {
	clearError();
	try {
		if (page === 'dashboard') {
			const date = document.getElementById('report-date')?.value || localDateValue();
			const data = await apiRequest(`/manager/dashboard?date=${encodeURIComponent(date)}`);
			setHotel(data.hotel);
			setIdentity(data.user, data.settings);
			currentSettings = data.settings || {};
			renderDashboard(data);
			return;
		}
		const profile = await apiRequest('/manager/profile');
		setHotel(profile.hotel);
		setIdentity(profile.user, profile.settings);
		currentSettings = profile.settings || {};
		if (page === 'reservations') {
			const [reservationData, roomData] = await Promise.all([
				apiRequest('/manager/reservations'),
				apiRequest('/manager/rooms')
			]);
			populateRoomOptions(roomData.rooms || []);
			renderReservations(reservationData.reservations || []);
		} else if (page === 'operations') {
			const [roomData, taskData, staffData] = await Promise.all([
				apiRequest('/manager/rooms'),
				apiRequest('/manager/tasks'),
				apiRequest('/manager/staff')
			]);
			renderOperations(roomData.rooms || [], taskData.tasks || [], staffData.staff || []);
		} else if (page === 'staff') {
			const data = await apiRequest('/manager/staff');
			renderStaff(data.staff || []);
			await loadScheduleRequests();
		} else if (page === 'reports') {
			await loadReport();
		} else if (page === 'settings') {
			await loadSettings();
		}
	} catch (error) {
		showError(error.message);
	}
}

function setupForms() {
	document.getElementById('reservation-search')?.addEventListener('input', filterReservations);
	document.getElementById('reservation-status')?.addEventListener('change', filterReservations);
	document.getElementById('operation-search')?.addEventListener('input', filterOperations);
	document.getElementById('operation-status')?.addEventListener('change', filterOperations);
	document.getElementById('staff-search')?.addEventListener('input', filterStaff);
	document.getElementById('staff-department-filter')?.addEventListener('change', filterStaff);
	document.getElementById('staff-status-filter')?.addEventListener('change', filterStaff);
	document.getElementById('refresh-schedule-requests')?.addEventListener('click', () => {
		void loadScheduleRequests();
	});
	document.getElementById('staff-schedule-request-table')?.addEventListener('click', async (event) => {
		const button = event.target.closest('.schedule-review-action');
		if (!button) return;
		const requestId = button.dataset.requestId;
		const status = button.dataset.reviewStatus;
		const rowButtons = button.closest('tr')?.querySelectorAll('.schedule-review-action') || [];
		rowButtons.forEach((control) => { control.disabled = true; });
		try {
			const result = await apiRequest(
				`/manager/schedule-requests/${encodeURIComponent(requestId)}/status`,
				{ method: 'PATCH', body: JSON.stringify({ status }) }
			);
			showFeedback(document.getElementById('schedule-request-feedback'), result.message);
			await loadScheduleRequests();
		} catch (error) {
			showFeedback(document.getElementById('schedule-request-feedback'), error.message, true);
			rowButtons.forEach((control) => { control.disabled = false; });
		}
	});

	document.getElementById('manager-reservation-form')?.addEventListener('submit', async (event) => {
		event.preventDefault();
		const form = event.currentTarget;
		const submit = form.querySelector('[type="submit"]');
		if (submit) submit.disabled = true;
		try {
			const payload = Object.fromEntries(new FormData(form).entries());
			payload.room_id = Number(payload.room_id);
			payload.guest_count = Number(payload.guest_count);
			const result = await apiRequest('/manager/reservations', {
				method: 'POST',
				body: JSON.stringify(payload)
			});
			form.reset();
			form.elements.check_in.value = localDateValue();
			form.elements.check_out.value = localDateValue(new Date(Date.now() + 86400000));
			showFeedback(document.getElementById('reservation-form-feedback'), `${result.message} Total: ${formatCurrency(result.amount)}.`);
			await refreshPage();
		} catch (error) {
			showFeedback(document.getElementById('reservation-form-feedback'), error.message, true);
		} finally {
			if (submit) submit.disabled = false;
		}
	});

	document.getElementById('reservations-table')?.addEventListener('click', async (event) => {
		const button = event.target.closest('.reservation-action');
		if (!button) return;
		const nextStatus = button.dataset.nextStatus;
		if (!nextStatus) {
			const reservation = reservations.find((item) => String(item.id) === button.dataset.id);
			showFeedback(document.getElementById('reservation-form-feedback'),
				reservation ? `${reservation.guest_name}: ${reservation.status}, balance ${formatCurrency(reservation.balance)}.` : 'Reservation details unavailable.');
			return;
		}
		button.disabled = true;
		try {
			await apiRequest(`/manager/reservations/${encodeURIComponent(button.dataset.id)}/status`, {
				method: 'PATCH',
				body: JSON.stringify({ status: nextStatus })
			});
			await refreshPage();
		} catch (error) {
			showError(error.message);
			button.disabled = false;
		}
	});

	document.getElementById('operations-table')?.addEventListener('click', (event) => {
		const button = event.target.closest('.operation-action');
		if (!button) return;
		const room = rooms.find((item) => `Room ${item.room_number}` === button.dataset.room);
		const area = document.getElementById('operation-task-area');
		if (button.textContent === 'Assign' && area) {
			area.value = button.dataset.room;
			const type = document.getElementById('operation-task-type');
			if (type) type.value = room?.status === 'maintenance' ? 'Maintenance inspection' : 'Room cleaning';
			document.getElementById('operations-task-form')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
			return;
		}
		showFeedback(document.getElementById('operations-task-feedback'),
			room ? `${button.dataset.room}: ${room.status}. ${room.maintenance_info || ''}` : 'Room details unavailable.');
	});

	document.getElementById('operations-task-form')?.addEventListener('submit', async (event) => {
		event.preventDefault();
		const form = event.currentTarget;
		try {
			await apiRequest('/manager/tasks', {
				method: 'POST',
				body: JSON.stringify(Object.fromEntries(new FormData(form).entries()))
			});
			form.reset();
			document.getElementById('operation-due-date').value = localDateValue();
			showFeedback(document.getElementById('operations-task-feedback'), 'Task assigned successfully.');
			await refreshPage();
		} catch (error) {
			showFeedback(document.getElementById('operations-task-feedback'), error.message, true);
		}
	});

	document.getElementById('operations-task-list')?.addEventListener('click', async (event) => {
		const button = event.target.closest('.task-complete');
		if (!button) return;
		button.disabled = true;
		try {
			await apiRequest(`/manager/tasks/${encodeURIComponent(button.dataset.id)}/status`, {
				method: 'PATCH',
				body: JSON.stringify({ status: 'Done' })
			});
			await refreshPage();
		} catch (error) {
			showError(error.message);
			button.disabled = false;
		}
	});

	document.getElementById('manager-staff-form')?.addEventListener('submit', async (event) => {
		event.preventDefault();
		const form = event.currentTarget;
		try {
			await apiRequest('/manager/staff', {
				method: 'POST',
				body: JSON.stringify(Object.fromEntries(new FormData(form).entries()))
			});
			form.reset();
			showFeedback(document.getElementById('staff-form-feedback'), 'Staff member added to the hotel roster.');
			const data = await apiRequest('/manager/staff');
			renderStaff(data.staff || []);
		} catch (error) {
			showFeedback(document.getElementById('staff-form-feedback'), error.message, true);
		}
	});

	document.getElementById('staff-table')?.addEventListener('click', (event) => {
		const button = event.target.closest('.staff-action');
		if (!button) return;
		const person = staff.find((item) => item.id === button.dataset.id);
		showFeedback(document.getElementById('staff-form-feedback'), person
			? `${person.name} · ${person.reporting_line || 'No reporting line set'} · ${person.skills || 'No skills noted'}.`
			: 'Staff details unavailable.');
	});

	document.getElementById('announcement-form')?.addEventListener('submit', async (event) => {
		event.preventDefault();
		const form = event.currentTarget;
		try {
			const payload = {
				message: document.getElementById('announcement-message').value.trim(),
				audience: document.getElementById('announcement-audience').value
			};
			await apiRequest('/manager/announcements', { method: 'POST', body: JSON.stringify(payload) });
			form.reset();
			showFeedback(document.getElementById('announcement-feedback'), 'Announcement posted.');
			await refreshPage();
		} catch (error) {
			showFeedback(document.getElementById('announcement-feedback'), error.message, true);
		}
	});

	document.getElementById('manager-report-form')?.addEventListener('submit', async (event) => {
		event.preventDefault();
		await loadReport();
	});
	document.getElementById('generate-report')?.addEventListener('click', () => {
		if (page === 'dashboard') {
			void refreshPage();
			return;
		}
		const date = document.getElementById('report-date')?.value;
		const form = document.getElementById('manager-report-form');
		if (date && form) {
			form.elements.start_date.value = date;
			form.elements.end_date.value = date;
		}
		void loadReport();
	});
	document.getElementById('export-report-button')?.addEventListener('click', async () => {
		if (!latestReport) await loadReport();
		if (latestReport) {
			const format = document.querySelector('[name="export_format"]')?.value || 'csv';
			exportReport(format);
		}
	});

	document.getElementById('manager-settings-form')?.addEventListener('submit', async (event) => {
		event.preventDefault();
		const button = event.currentTarget.querySelector('[type="submit"]');
		if (button) button.disabled = true;
		try {
			const data = await apiRequest('/manager/settings', {
				method: 'PUT',
				body: JSON.stringify(settingsPayload())
			});
			applySettings(data);
			setIdentity(data.user, data.settings);
			showFeedback(document.getElementById('settings-feedback'), data.message);
		} catch (error) {
			showFeedback(document.getElementById('settings-feedback'), error.message, true);
		} finally {
			if (button) button.disabled = false;
		}
	});
	document.getElementById('manager-settings-form')?.addEventListener('reset', () => {
		window.setTimeout(() => {
			void loadSettings().catch((error) => showError(error.message));
		}, 0);
	});
	document.getElementById('manager-password-form')?.addEventListener('submit', async (event) => {
		event.preventDefault();
		const form = event.currentTarget;
		const data = Object.fromEntries(new FormData(form).entries());
		if (data.new_password !== data.confirm_password) {
			showFeedback(document.getElementById('password-feedback'), 'The new passwords do not match.', true);
			return;
		}
		try {
			await apiRequest('/manager/password', {
				method: 'PUT',
				body: JSON.stringify({
					current_password: data.current_password,
					new_password: data.new_password
				})
			});
			form.reset();
			showFeedback(document.getElementById('password-feedback'), 'Password updated successfully.');
		} catch (error) {
			showFeedback(document.getElementById('password-feedback'), error.message, true);
		}
	});
}

initializeShell();
void import('../notifications.js')
	.then(({ initializeNotificationCenter }) => initializeNotificationCenter())
	.catch((error) => console.error('Unable to initialize notifications:', error));
setupForms();
void refreshPage();
