/**
 * auth-check.js - Shared authentication check for all pages
 * V0.192: User management
 *
 * - Checks session on page load
 * - Redirects to /login if not authenticated
 * - Injects user dropdown menu into sidebar header (avatar + name + dropdown)
 * - Dropdown: 个人设置 / 修改密码 / 退出登录
 * - Viewer role: hides non-viewer nav links
 */
(function() {
    'use strict';

    if (window.location.pathname === '/login') return;

    fetch('/api/session', { credentials: 'same-origin' })
        .then(r => r.json())
        .then(data => {
            if (!data.authenticated) {
                window.location.href = '/login';
                return;
            }
            const user = data.user;
            injectUserDropdown(user);
            applyRoleNavFilter(user.role);
        })
        .catch(() => {
            window.location.href = '/login';
        });

    function injectUserDropdown(user) {
        const sidebarHeader = document.querySelector('.sidebar-header');
        if (!sidebarHeader) return;
        if (document.getElementById('auth-user-widget')) return;

        const roleLabels = { admin: '管理员', operator: '操作员', viewer: '查看者' };
        const roleBgColors = { admin: '#dc3545', operator: '#0d6efd', viewer: '#198754' };

        // Wrapper container
        const wrapper = document.createElement('div');
        wrapper.id = 'auth-user-widget';
        wrapper.style.cssText = 'padding:8px 10px;margin-top:8px;border-top:1px solid var(--border-color,#e0e0e0);';

        // User trigger row (clickable)
        const trigger = document.createElement('div');
        trigger.id = 'user-trigger';
        trigger.style.cssText = 'display:flex;align-items:center;gap:8px;cursor:pointer;padding:6px 8px;border-radius:8px;transition:background 0.15s;';
        trigger.onmouseover = function() { this.style.background = 'var(--sidebar-hover,#e8e8e8)'; };
        trigger.onmouseout = function() { this.style.background = 'transparent'; };

        // Avatar circle
        const avatar = document.createElement('span');
        avatar.style.cssText = 'width:30px;height:30px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:' + (roleBgColors[user.role] || '#666') + ';color:#fff;font-size:13px;font-weight:700;flex-shrink:0;';
        avatar.textContent = (user.display_name || user.username).charAt(0);

        // Name + role
        const info = document.createElement('div');
        info.style.cssText = 'flex:1;min-width:0;';
        info.innerHTML = '<div style="font-size:13px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + escapeHtml(user.display_name || user.username) + '</div>'
            + '<div style="font-size:10px;color:var(--text-secondary,#999);">' + (roleLabels[user.role] || user.role) + '</div>';

        // Dropdown arrow
        const arrow = document.createElement('span');
        arrow.style.cssText = 'color:var(--text-secondary,#999);font-size:12px;transition:transform 0.2s;flex-shrink:0;';
        arrow.innerHTML = '&#x25BC;';
        arrow.id = 'dropdown-arrow';

        trigger.appendChild(avatar);
        trigger.appendChild(info);
        trigger.appendChild(arrow);

        // Dropdown menu
        const menu = document.createElement('div');
        menu.id = 'user-dropdown-menu';
        menu.style.cssText = 'display:none;margin-top:4px;background:var(--sidebar-bg,#fff);border:1px solid var(--border-color,#e0e0e0);border-radius:8px;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,0.1);z-index:1000;';

        var items = [
            { icon: '&#x1F464;', label: '个人设置', action: function() { window.location.href = '/change-password'; } },
            { icon: '&#x1F511;', label: '修改密码', action: function() { window.location.href = '/change-password'; } },
            'divider',
            { icon: '&#x2190;', label: '退出登录', action: function() {
                if (confirm('确定要退出登录吗？')) {
                    fetch('/api/logout', { method: 'POST', credentials: 'same-origin' })
                        .then(function() { window.location.href = '/login'; })
                        .catch(function() { window.location.href = '/login'; });
                }
            }, danger: true }
        ];

        items.forEach(function(item) {
            if (item === 'divider') {
                var hr = document.createElement('div');
                hr.style.cssText = 'height:1px;background:var(--border-color,#e0e0e0);margin:2px 0;';
                menu.appendChild(hr);
                return;
            }
            var row = document.createElement('div');
            row.style.cssText = 'display:flex;align-items:center;gap:8px;padding:8px 12px;cursor:pointer;font-size:13px;transition:background 0.12s;color:' + (item.danger ? '#dc3545' : 'var(--text,#333)') + ';';
            row.onmouseover = function() { this.style.background = 'var(--sidebar-hover,#f0f0f0)'; };
            row.onmouseout = function() { this.style.background = 'transparent'; };
            row.innerHTML = '<span style="font-size:14px;width:20px;text-align:center;">' + item.icon + '</span><span>' + item.label + '</span>';
            row.onclick = function(e) { e.stopPropagation(); item.action(); };
            menu.appendChild(row);
        });

        // Toggle dropdown
        trigger.onclick = function(e) {
            e.stopPropagation();
            var isVisible = menu.style.display !== 'none';
            menu.style.display = isVisible ? 'none' : 'block';
            arrow.style.transform = isVisible ? 'rotate(0)' : 'rotate(180deg)';
        };

        // Close dropdown when clicking outside
        document.addEventListener('click', function() {
            menu.style.display = 'none';
            arrow.style.transform = 'rotate(0)';
        });

        wrapper.appendChild(trigger);
        wrapper.appendChild(menu);
        sidebarHeader.appendChild(wrapper);
    }

    /** Filter nav links based on role */
    function applyRoleNavFilter(role) {
        if (role === 'admin') return; // Admin sees everything

        // Hide admin-only links
        var adminLinks = document.querySelectorAll('.admin-only');
        adminLinks.forEach(function(el) { el.style.display = 'none'; });

        if (role === 'viewer') {
            // Viewer can only see dashboard and report
            var allNavLinks = document.querySelectorAll('.nav-link-custom');
            var viewerPages = ['/', '/report'];
            allNavLinks.forEach(function(link) {
                var href = link.getAttribute('href');
                if (href && viewerPages.indexOf(href) === -1) {
                    link.style.display = 'none';
                }
            });
            // Also hide dropdown menus that contain non-viewer items
            var dropdowns = document.querySelectorAll('.dropdown');
            dropdowns.forEach(function(dd) { dd.style.display = 'none'; });
        }
    }

    function escapeHtml(text) {
        var d = document.createElement('div');
        d.textContent = text;
        return d.innerHTML;
    }
})();
