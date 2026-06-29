// Auto-generated from server.js modularization
// Page routes

const path = require("path");
const fs = require("fs");
const sql = require("mssql");

module.exports = function(app, shared) {
    const { getPool, resetPool, logger, cfg, requireAuth, requireApiAuth, importTasks, engineTasks, annotatedCache, readImportRows, writeImportRows, upload, columnLabelMap, columnLabelReverse, INTERMEDIATE_COLUMNS, INTERMEDIATE_TABLE } = shared;

    app.get('/login', (req, res) => {
        res.sendFile(path.join(__dirname, '..', 'templates', 'login.html'));
    });
    
    // ==================== Forbidden Page ====================
    app.get('/forbidden', (req, res) => {
        res.status(403).send(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>无权访问</title>
    <style>*{margin:0;padding:0;box-sizing:border-box}body{font-family:-apple-system,sans-serif;background:#0d1117;color:#e6edf3;display:flex;align-items:center;justify-content:center;min-height:100vh}.card{background:#161b22;border:1px solid #30363d;border-radius:12px;padding:48px;text-align:center;max-width:480px}.icon{font-size:48px;margin-bottom:16px}.h1{font-size:22px;margin-bottom:8px}.p{color:#8b949e;margin-bottom:24px}.btn{display:inline-block;padding:10px 24px;background:#238636;color:#fff;text-decoration:none;border-radius:6px;font-size:14px}</style></head><body><div class='card'><div class='icon'>&#128683;</div><h1 class='h1'>无权访问</h1><p class='p'>您的账号没有权限访问此页面，请联系管理员。</p><a href='/' class='btn'>返回首页</a></div></body></html>`);
    });
    
    // ==================== Change Password ====================
    app.get('/change-password', requireAuth, (req, res) => {
        res.sendFile(path.join(__dirname, '..', 'templates', 'change-password.html'));
    });
    
    // ==================== Page routes below (will be patched with requireAuth) ====================
    app.get('/', requireAuth, (req, res) => {
        res.sendFile(path.join(__dirname, '..', 'templates', 'index.html'));
    });
    
    app.get('/logs', requireAuth, (req, res) => {
        res.sendFile(path.join(__dirname, '..', 'templates', 'logs.html'));
    });
    
    app.get('/report', requireAuth, (req, res) => {
        res.sendFile(path.join(__dirname, '..', 'templates', 'report.html'));
    });

    // V0.208: /bigscreen → /report redirect (merged in V0.203)
    app.get('/bigscreen', requireAuth, (req, res) => {
        res.redirect('/report');
    });
    
    app.get('/dashboard', requireAuth, (req, res) => {
        res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
        res.set('Pragma', 'no-cache');
        res.set('Expires', '0');
        res.sendFile(path.join(__dirname, '..', 'templates', 'dashboard.html'));
    });

    app.get('/trend-analysis', requireAuth, (req, res) => {
        res.sendFile(path.join(__dirname, '..', 'templates', 'trend-analysis.html'));
    });
    
    app.get('/intermediate', requireAuth, (req, res) => {
        res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
        res.set('Pragma', 'no-cache');
        res.set('Expires', '0');
        res.sendFile(path.join(__dirname, '..', 'templates', 'intermediate.html'));
    });
    
    app.get('/info', (req, res) => {
        res.json({
            name: cfg.app.name,
            version: cfg.app.version,
            port: cfg.app.port,
            description: '多维成本分析看板，支持项目维度期初/本期/累计成本查询与钻取'
        });
    });
    
    // ===== 引擎页面 =====
    app.get('/engine', requireAuth, (req, res) => {
        res.sendFile(path.join(__dirname, '..', 'templates', 'engine', 'index.html'));
    });
    
    app.get('/engine/import', requireAuth, (req, res) => {
        res.sendFile(path.join(__dirname, '..', 'templates', 'engine', 'import.html'));
    });
    
    // ---- API ----
    
};
