// Auth middleware for cost analysis system
const sql = require('mssql');
const session = require('express-session');
const cfg = require('../config');
const { getPool } = require('./db');

// Permission matrices
const ROLE_DEFAULT_PERMISSIONS = {
    admin:   ['/', '/report', '/intermediate', '/workspace', '/engine', '/engine/import', '/projects', '/rules', '/relationship-rules', '/dept-mappings', '/account-categories', '/logs', '/settings', '/change-password'],
    operator: ['/', '/report', '/intermediate', '/workspace', '/engine', '/engine/import', '/adjustments', '/change-password'],
    viewer:   ['/', '/report', '/change-password']
};
const API_PERMISSIONS = {
    admin:   true,
    operator: { deny: ['/api/users','/api/system-info','/api/operation-logs'] },
    viewer:   { deny: true }
};

async function hasApiPermission(pool, user, route) {
    if (!user || user.role==='admin') return true;
    const cfg_ = API_PERMISSIONS[user.role];
    if (!cfg_) return false;
    try {
        const r = await pool.request()
            .input('uid', sql.Int, user.id)
            .input('rt', sql.NVarChar(100), route)
            .query('SELECT access FROM sys_user_permissions WHERE user_id=@uid AND page_route=%40rt');
        if (r.recordset.length > 0) return r.recordset[0].access;
    } catch(e) {}
    if (cfg_ === true) return false;
    if (cfg_.deny === true) return (cfg_.allow||[]).some(r => route.startsWith(r));
    return !((cfg_.deny||[]).some(r => route.startsWith(r)));
}

async function hasPagePermission(pool, user, route) {
    if (!user || user.role === 'admin') return true;
    // Step 1: Check DB override FIRST (explicit grant/revoke takes priority)
    try {
        const r = await pool.request()
            .input('uid', sql.Int, user.id)
            .input('rt', sql.NVarChar(100), route)
            .query('SELECT access FROM sys_user_permissions WHERE user_id=%40uid AND page_route=%40rt');
        if (r.recordset.length > 0) {
            return r.recordset[0].access === 1 || r.recordset[0].access === true;
        }
    } catch(e) {}
    // Step 2: Fall back to role defaults
    const allowed = (ROLE_DEFAULT_PERMISSIONS[user.role] || []);
    if (allowed.includes(route)) return true;
    return false;
}

function requireAuth(req, res, next) {
    if (!req.session.user) return res.redirect('/login');
    // Admin always passes
    if (req.session.user.role === 'admin') return next();
    // For non-admin, check page permission asynchronously
    getPool().then(pool => {
        return hasPagePermission(pool, req.session.user, req.path);
    }).then(allowed => {
        if (allowed) return next();
        if (req.xhr || req.headers.accept && req.headers.accept.includes('application/json')) {
            return res.status(403).json({error: 'no_permission', message:'无权访问此页面'});
        }
        return res.status(403).send('<!DOCTYPE html><html><head><meta charset="utf-8"><title>无权访问</title><style>*{margin:0;padding:0;box-sizing:border-box}body{font-family:-apple-system,sans-serif;background:#0d1117;color:#e6edf3;display:flex;align-items:center;justify-content:center;min-height:100vh}.card{background:#161b22;border:1px solid #30363d;border-radius:12px;padding:48px;text-align:center;max-width:480px}.icon{font-size:48px;margin-bottom:16px}.h1{font-size:22px;margin-bottom:8px}.p{color:#8b949e;margin-bottom:24px}.btn{display:inline-block;padding:10px 24px;background:#238636;color:#fff;text-decoration:none;border-radius:6px;font-size:14px}</style></head><body><div class="card"><div class="icon">&#128683;</div><h1 class="h1">无权访问</h1><p class="p">您的账号没有权限访问此页面，联系管理员。</p><a href="/" class="btn">返回首页</a></div></body></html>');
    }).catch(() => {
        return res.status(500).send('<h1>Server Error</h1>');
    });
}

function requireApiAuth(req, res, next) {
    if (!req.session.user) return res.status(401).json({error: 'unauthenticated'});
    next();
}

function configureSession(app) {
    app.use(session({
        secret: cfg.session.secret,
        name: cfg.session.cookieName,
        resave: false,
        saveUninitialized: false,
        cookie: { maxAge: (cfg.session.defaultTimeout||30)*60*1000, httpOnly: true },
        rolling: true
    }));
    app.use((req, res, next) => {
        if (req.session && req.session.user) {
            const t = req.session.user.session_timeout;
            req.session.cookie.maxAge = (t===0 ? 24*60*60*1000 : t*60*1000);
        }
        next();
    });
}

module.exports = { requireAuth, requireApiAuth, configureSession, ROLE_DEFAULT_PERMISSIONS, API_PERMISSIONS };
