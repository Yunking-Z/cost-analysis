/**
 * 成本分析系统 — 统一主题控制
 * V0.176 — 所有页面共享
 *
 * 通过 localStorage key "cost_theme" 实现跨页面主题同步。
 * 导航栏中的主题按钮调用 toggleTheme() 切换并持久化。
 */

(function() {
    // 页面加载时读取存储的主题，设置为 data-theme 属性
    var saved = localStorage.getItem('cost_theme');
    var html = document.documentElement;
    if (saved) {
        html.setAttribute('data-theme', saved);
    }
    // 如果没有存储值，不设置 data-theme（CSS 会用默认值）
})();

/**
 * 切换明/暗主题
 * 由导航栏主题按钮的 onclick 调用
 */
function toggleTheme() {
    var html = document.documentElement;
    var cur = html.getAttribute('data-theme') || 'light';
    var next = cur === 'light' ? 'dark' : 'light';
    html.setAttribute('data-theme', next);
    localStorage.setItem('cost_theme', next);
    updateThemeIcon();
    
    // 通知其他页面组件（如果存在图表等需要重绘的组件）
    if (typeof window.onThemeChanged === 'function') {
        window.onThemeChanged(next);
    }
}

/**
 * 更新主题按钮图标
 */
function updateThemeIcon() {
    var btn = document.getElementById('themeBtn');
    if (!btn) return;
    var theme = document.documentElement.getAttribute('data-theme') || 'light';
    btn.innerHTML = theme === 'dark'
        ? '<i class="bi bi-sun-fill"></i>'
        : '<i class="bi bi-moon-fill"></i>';
    btn.title = theme === 'dark' ? '切换到明色主题' : '切换到暗色主题';
}

// 页面加载完成后更新图标
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', updateThemeIcon);
} else {
    updateThemeIcon();
}
