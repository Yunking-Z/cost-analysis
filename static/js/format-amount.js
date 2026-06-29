/**
 * 成本分析系统 - 统一金额格式化工具
 * V0.213
 * 
 * 使用方式：
 *   formatAmount(12345678)     → "¥1,234.57万"
 *   formatAmount(12345678, 0)  → "¥1,235万"
 *   formatAmount(12345678, 2, false) → "1,234.57万"  (不带¥)
 *   formatAmountRaw(12345678)  → "12,345,678.00"  (元，千分位)
 */

/**
 * 格式化为万元（带¥符号）
 * @param {number} v - 金额（元）
 * @param {number} decimals - 小数位数，默认2
 * @param {boolean} showSymbol - 是否显示¥符号，默认true
 * @returns {string}
 */
function formatAmount(v, decimals, showSymbol) {
    if (decimals === undefined) decimals = 2;
    if (showSymbol === undefined) showSymbol = true;
    if (v === null || v === undefined || isNaN(v)) return showSymbol ? '¥--' : '--';
    var val = (Number(v) / 10000);
    // 保留精度: 小于0.01万时显示为0
    if (Math.abs(val) < Math.pow(10, -decimals)) val = 0;
    var str = val.toFixed(decimals);
    // 千分位分隔
    var parts = str.split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    str = parts.join('.');
    return (showSymbol ? '¥' : '') + str + '万';
}

/**
 * 格式化为元（千分位，2位小数）
 * @param {number} v
 * @returns {string}
 */
function formatAmountRaw(v) {
    if (v === null || v === undefined || isNaN(v)) return '--';
    return Number(v).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/**
 * 格式化变化量（带正负号）
 * @param {number} v - 变化量（元）
 * @param {number} decimals - 小数位数，默认2
 * @returns {string} 如 "+12.35万" 或 "-3.21万"
 */
function formatDelta(v, decimals) {
    if (decimals === undefined) decimals = 2;
    if (v === null || v === undefined || isNaN(v)) return '--';
    var sign = v >= 0 ? '+' : '';
    var val = Math.abs(Number(v)) / 10000;
    if (val < Math.pow(10, -decimals)) val = 0;
    var str = val.toFixed(decimals);
    var parts = str.split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    str = parts.join('.');
    return sign + str + '万';
}

/**
 * 格式化为百分比
 * @param {number} v - 0-1 或 0-100
 * @param {number} decimals - 小数位数，默认1
 * @returns {string} 如 "35.2%"
 */
function formatPct(v, decimals) {
    if (decimals === undefined) decimals = 1;
    if (v === null || v === undefined || isNaN(v)) return '--';
    // 如果值 > 1，认为已经是百分比
    var pct = v > 1 ? v : v * 100;
    return pct.toFixed(decimals) + '%';
}
