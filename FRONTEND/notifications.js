const API_BASE_URL = ['localhost', '127.0.0.1'].includes(window.location.hostname) &&
    window.location.port !== '5000'
    ? `http://${window.location.hostname}:5000/api`
    : '/api';

const notificationStyles = `
.notification-center{position:relative;display:inline-flex;align-items:center}
.notification-toggle{position:relative;display:inline-grid;place-items:center;width:42px;height:42px;padding:0;border:1px solid var(--line,var(--border,#d9e1e8));border-radius:12px;background:var(--surface,var(--card-bg,#fff));color:var(--ink,var(--text,var(--text-primary,#243449)));font:inherit;cursor:pointer;transition:background .18s ease,color .18s ease,transform .18s ease}
.notification-toggle:hover{background:var(--primary-soft,var(--blue-soft,#eef4ff));color:var(--primary,var(--blue,#3569d4));transform:translateY(-1px)}
.notification-toggle:focus-visible,.notification-dialog button:focus-visible{outline:2px solid #1685ee;outline-offset:2px}
.notification-toggle-count{position:absolute;top:-6px;right:-6px;min-width:19px;height:19px;padding:0 4px;border:2px solid var(--surface,var(--card-bg,#fff));border-radius:999px;background:#d83c4a;color:#fff;font-size:11px;font-weight:700;line-height:15px;text-align:center}
.notification-dialog{width:min(620px,calc(100vw - 32px));max-width:none;max-height:min(78vh,680px);box-sizing:border-box;margin:auto;padding:16px 18px;overflow:auto;color:var(--text-primary,var(--ink,#243449));background:var(--surface,var(--card-bg,#fff));border:1px solid var(--border-color,var(--line,var(--border,#d9e1e8)));border-radius:10px;box-shadow:0 24px 70px rgb(13 30 48 / 24%)}
.notification-dialog::backdrop{background:rgb(15 24 36 / 55%)}
.notification-dialog[open]{display:grid;gap:14px}
.notification-dialog-header{display:flex;align-items:flex-start;justify-content:space-between;gap:16px}
.notification-dialog-header h2{margin:0;color:var(--text-primary,var(--ink,#243449));font-size:.95rem}
.notification-dialog-header h2 i{margin-right:6px;color:#1685ee}
.notification-dialog-header p{margin:5px 0 0;color:var(--text-secondary,var(--muted,#667085));font-size:.75rem}
.notification-dialog-heading-copy{min-width:0}
.notification-actions,.notification-item-actions{display:flex;flex:0 0 auto;align-items:center;gap:8px}
.notification-unread-count{padding:5px 9px;color:#126fc1;background:#eaf4ff;border-radius:999px;font-size:.7rem;font-weight:700;white-space:nowrap}
.notification-actions button,.notification-item-actions button{padding:6px 9px;color:#126fc1;background:transparent;border:1px solid var(--border-color,var(--line,var(--border,#d9e1e8)));border-radius:5px;font:inherit;font-size:.7rem;font-weight:700;cursor:pointer}
.notification-actions .notification-close{display:grid;width:32px;height:32px;padding:0;place-items:center;color:var(--text-secondary,var(--muted,#667085));background:var(--surface-secondary,#f3f6f9);border-radius:50%}
.notification-actions button:disabled,.notification-item-actions button:disabled{cursor:wait;opacity:.6}
.notification-list{display:grid;gap:8px;max-height:55vh;margin:0;padding:0;overflow:auto;list-style:none}
.notification-item{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;padding:12px;background:var(--surface-secondary,#f3f6f9);border:1px solid var(--border-color,var(--line,var(--border,#d9e1e8)));border-radius:7px}
.notification-item.unread{border-left:3px solid #1685ee}
.notification-item h3{margin:0;color:var(--text-primary,var(--ink,#243449));font-size:.8rem;overflow-wrap:anywhere}
.notification-item p,.notification-item time{display:block;margin:4px 0 0;color:var(--text-secondary,var(--muted,#667085));font-size:.72rem;overflow-wrap:anywhere}
.notification-item>div:first-child{min-width:0}
.notification-item .notification-item-actions{margin-left:auto}
.notification-empty{padding:24px 12px;color:var(--text-secondary,var(--muted,#667085));font-size:.8rem;text-align:center}
body.accountant-panel[data-theme="dark"] .notification-dialog{--text-primary:#e5edf5;--text-secondary:#a7b6c4;--surface-secondary:#253646;--border-color:#3b5062;color:#e5edf5;background:#1b2835;border-color:#3b5062;box-shadow:0 24px 70px rgb(0 0 0 / 48%)}
body.accountant-panel[data-theme="dark"] .notification-unread-count{color:#c0ddff;background:#263f54}
body.accountant-panel[data-theme="dark"] .notification-actions button:not(.notification-close),
body.accountant-panel[data-theme="dark"] .notification-item-actions button{color:#b8d9ff;background:transparent;border-color:#526b80}
body.accountant-panel[data-theme="dark"] .notification-actions button:not(.notification-close):hover,
body.accountant-panel[data-theme="dark"] .notification-item-actions button:hover{color:#e5f2ff;background:#2a4358}
body.accountant-panel[data-theme="dark"] .notification-actions .notification-close{color:#a7b6c4;background:#253646;border-color:#3b5062}
body.accountant-panel[data-theme="dark"] .notification-actions .notification-close:hover{color:#e5edf5;background:#334b5f}
@media(max-width:520px){.notification-dialog{width:calc(100vw - 20px);max-height:calc(100vh - 20px);padding:14px}.notification-dialog-header{flex-direction:column}.notification-actions{width:100%;justify-content:space-between}.notification-item{flex-direction:column}.notification-item .notification-item-actions{margin-left:0}}
`;

function installStyles() {
    if (document.getElementById('hotel-notification-styles')) return;
    const style = document.createElement('style');
    style.id = 'hotel-notification-styles';
    style.textContent = notificationStyles;
    document.head.append(style);
}

function notificationApi(path, options = {}) {
    return fetch(`${API_BASE_URL}${path}`, {
        ...options,
        headers: {
            Authorization: `Bearer ${localStorage.getItem('reflite_token') || ''}`,
            ...(options.body ? { 'Content-Type': 'application/json' } : {}),
            ...options.headers
        }
    }).then(async (response) => {
        let data;
        try {
            data = await response.json();
        } catch {
            throw new Error(`Notification service returned an unreadable response (HTTP ${response.status}).`);
        }
        if (!response.ok) throw new Error(data.message || `Notification request failed (${response.status}).`);
        return data;
    });
}

function formatTime(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleString();
}

export function initializeNotificationCenter() {
    if (document.querySelector('.notification-center')) return;
    const header = document.querySelector('.topbar-actions, .staff-topbar, header');
    if (!header) return;
    installStyles();

    const center = document.createElement('div');
    center.className = 'notification-center';
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'notification-toggle';
    toggle.setAttribute('aria-label', 'Notifications, 0 unread');
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-haspopup', 'dialog');
    const icon = document.createElement('i');
    icon.className = 'fa-regular fa-bell';
    icon.setAttribute('aria-hidden', 'true');
    const badge = document.createElement('span');
    badge.className = 'notification-toggle-count';
    badge.hidden = true;
    badge.setAttribute('aria-hidden', 'true');
    toggle.append(icon, badge);

    const dialog = document.createElement('dialog');
    dialog.className = 'notification-dialog';
    dialog.id = 'notification-center-dialog';
    dialog.setAttribute('aria-labelledby', 'notification-center-title');
    const heading = document.createElement('div');
    heading.className = 'notification-dialog-header';
    const headingCopy = document.createElement('div');
    headingCopy.className = 'notification-dialog-heading-copy';
    const title = document.createElement('h2');
    title.id = 'notification-center-title';
    const titleIcon = document.createElement('i');
    titleIcon.className = 'fa-regular fa-bell';
    titleIcon.setAttribute('aria-hidden', 'true');
    title.append(titleIcon, document.createTextNode(' Notifications'));
    const status = document.createElement('p');
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    status.textContent = 'Loading notifications…';
    headingCopy.append(title, status);
    const actions = document.createElement('div');
    actions.className = 'notification-actions';
    const unreadCountLabel = document.createElement('span');
    unreadCountLabel.className = 'notification-unread-count';
    unreadCountLabel.textContent = '0 unread';
    const markAllButton = document.createElement('button');
    markAllButton.type = 'button';
    markAllButton.disabled = true;
    markAllButton.textContent = 'Mark all read';
    const closeButton = document.createElement('button');
    closeButton.type = 'button';
    closeButton.className = 'notification-close';
    closeButton.setAttribute('aria-label', 'Close notifications');
    const closeIcon = document.createElement('i');
    closeIcon.className = 'fa-solid fa-xmark';
    closeIcon.setAttribute('aria-hidden', 'true');
    closeButton.append(closeIcon);
    toggle.setAttribute('aria-controls', dialog.id);
    actions.append(unreadCountLabel, markAllButton, closeButton);
    heading.append(headingCopy, actions);
    const list = document.createElement('ul');
    list.className = 'notification-list';
    dialog.append(heading, status, list);
    center.append(toggle, dialog);

    const actionsContainer = document.querySelector('.topbar-actions');
    if (actionsContainer) {
        const themeButton = actionsContainer.querySelector('.mode, #theme-toggle');
        actionsContainer.insertBefore(center, themeButton || null);
    } else {
        const profileTrigger = header.querySelector('.user-details');
        header.insertBefore(center, profileTrigger || null);
    }

    let loading = false;
    let currentUnreadCount = 0;
    const render = async () => {
        if (loading) return;
        loading = true;
        try {
            const data = await notificationApi('/notifications');
            if (!Array.isArray(data.notifications)) throw new Error('The server returned invalid notifications.');
            currentUnreadCount = Number.isSafeInteger(data.unreadCount) ? Math.max(0, data.unreadCount) : 0;
            badge.textContent = currentUnreadCount > 99 ? '99+' : String(currentUnreadCount);
            badge.hidden = currentUnreadCount === 0;
            toggle.setAttribute('aria-label', `Notifications, ${currentUnreadCount} unread`);
            unreadCountLabel.textContent = `${currentUnreadCount} unread`;
            markAllButton.disabled = currentUnreadCount === 0;
            status.textContent = currentUnreadCount
                ? `${currentUnreadCount} unread notification${currentUnreadCount === 1 ? '' : 's'}.`
                : 'No unread notifications.';
            list.replaceChildren();
            if (!data.notifications.length) {
                const empty = document.createElement('li');
                empty.className = 'notification-empty';
                empty.textContent = 'No notifications yet.';
                list.append(empty);
                return;
            }
            for (const notification of data.notifications) {
                const item = document.createElement('li');
                item.className = `notification-item${notification.read_at ? '' : ' unread'}`;
                const content = document.createElement('div');
                const itemTitle = document.createElement('h3');
                itemTitle.textContent = notification.title;
                const message = document.createElement('p');
                message.textContent = notification.message;
                const time = document.createElement('time');
                time.dateTime = notification.created_at;
                time.textContent = formatTime(notification.created_at);
                content.append(itemTitle, message, time);
                item.append(content);
                const itemActions = document.createElement('div');
                itemActions.className = 'notification-item-actions';
                if (!notification.read_at) {
                    const readButton = document.createElement('button');
                    readButton.type = 'button';
                    readButton.textContent = 'Mark as read';
                    readButton.addEventListener('click', async () => {
                        readButton.disabled = true;
                        try {
                            await notificationApi(`/notifications/${encodeURIComponent(notification.notification_id)}/read`, {
                                method: 'PATCH'
                            });
                            await render();
                        } catch (error) {
                            readButton.disabled = false;
                            status.textContent = error.message || 'Unable to update the notification.';
                        }
                    });
                    itemActions.append(readButton);
                }
                const deleteButton = document.createElement('button');
                deleteButton.type = 'button';
                deleteButton.textContent = 'Delete';
                deleteButton.setAttribute('aria-label', `Delete notification: ${notification.title}`);
                deleteButton.addEventListener('click', async () => {
                    deleteButton.disabled = true;
                    try {
                        await notificationApi(`/notifications/${encodeURIComponent(notification.notification_id)}`, {
                            method: 'DELETE'
                        });
                        await render();
                    } catch (error) {
                        deleteButton.disabled = false;
                        status.textContent = error.message || 'Unable to delete the notification.';
                    }
                });
                itemActions.append(deleteButton);
                item.append(itemActions);
                list.append(item);
            }
        } catch (error) {
            status.textContent = error.message || 'Unable to load notifications.';
        } finally {
            loading = false;
        }
    };

    toggle.addEventListener('click', () => {
        if (dialog.open) {
            dialog.close();
            return;
        }
        dialog.showModal();
        toggle.setAttribute('aria-expanded', 'true');
        closeButton.focus();
        void render();
    });
    closeButton.addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => {
        toggle.setAttribute('aria-expanded', 'false');
        toggle.focus();
    });
    dialog.addEventListener('click', (event) => {
        if (event.target === dialog) dialog.close();
    });
    markAllButton.addEventListener('click', async () => {
        if (currentUnreadCount === 0) return;
        markAllButton.disabled = true;
        try {
            await notificationApi('/notifications/read-all', { method: 'PATCH' });
            await render();
        } catch (error) {
            status.textContent = error.message || 'Unable to update notifications.';
        } finally {
            markAllButton.disabled = false;
        }
    });
    window.setInterval(() => void render(), 30_000);
    void render();
}
