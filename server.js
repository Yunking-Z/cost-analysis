/**
 * 成本分析系统 - Node.js 服务端
 * 端口 9530，连接 SQL Server CostAnalysisDB
 * V0.192: User management, session auth, permission system：工作区往期汇总查询 + 表1数据源修复验证
 */
const express = require('express');
const path = require('path');
const sql = require('mssql');
const cfg = require('./config');
const XLSX = require('xlsx');
const logger = require('./logger');
const engineImporter = require('./engine/importer');
const projectCodeCleaner = require('./engine/project-code-cleaner');
const columnNameCleaner = require('./engine/column-name-cleaner');
const engineValidator = require('./engine/validator');
const engineSchema = require('./engine/schema-manager');
const engineErrorReport = require('./engine/error-report');
const engineExecutor = require('./engine/executor');
const fs = require('fs');
const multer = require('multer');
const session = require('express-session');
const bcrypt = require('bcryptjs');

// multer 配置：临时上传目录
const uploadDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });
const upload = multer({ dest: uploadDir, limits: { fileSize: 50 * 1024 * 1024 } });

// 加载列标签映射（中文→英文），并构建反向映射（英文→中文）
var columnLabelMap = {};
var columnLabelReverse = {};
try {
    columnLabelMap = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'column_label_map.json.bak'), 'utf8'));
    // 反向映射：英文列名 → 中文标签
    Object.keys(columnLabelMap).forEach(function(cn) {
        columnLabelReverse[columnLabelMap[cn]] = cn;
    });
    console.log('列标签映射加载完成: ' + Object.keys(columnLabelMap).length + ' 条');
} catch(e) {
    console.log('列标签映射加载失败（将不显示中文标签）: ' + e.message);
}

const app = express();
app.set('etag', false);          // 禁用ETag，避免304缓存导致前端拿不到更新
app.disable('view cache');       // EJS每次重新编译
app.use(express.json({ limit: '50mb' }));
app.use('/static', express.static(path.join(__dirname, 'static'), { etag: false, lastModified: false }));

// ==================== V0.159: Import Progress Tracking ====================
const importTasks = new Map();

app.get('/api/import/progress/:taskId', (req, res) => {
    const task = importTasks.get(req.params.taskId);
    if (!task) return res.json({ status: 'not_found' });
    res.json({
        taskId: task.taskId, total: task.total, processed: task.processed,
        inserted: task.inserted, updated: task.updated, skipped: task.skipped,
        errors: (task.errors || []).length,
        status: task.status, error: task.error || null
    });
});

// ==================== V0.160: Engine Execution Progress Tracking ====================
const engineTasks = new Map();

app.get('/api/engine/progress/:taskId', (req, res) => {
    const task = engineTasks.get(req.params.taskId);
    if (!task) return res.json({ status: 'not_found' });
    res.json({
        taskId: task.taskId, step: task.step, status: task.status,
        message: task.message || '', error: task.error || null,
        result: task.result || null
    });
});

// Cleanup stale tasks every 10 minutes
setInterval(() => {
    const cutoff = Date.now() - 30 * 60 * 1000;
    for (const [id, t] of importTasks) {
        if (t.createdAt < cutoff) importTasks.delete(id);
    }
    for (const [id, t] of engineTasks) {
        if (t.createdAt < cutoff) engineTasks.delete(id);
    }
}, 10 * 60 * 1000);

// ===== 稳定性：请求超时（30秒） =====
app.use((req, res, next) => {
    const timer = setTimeout(() => {
        if (!res.headersSent) {
            logger.warn('request-timeout', `请求超时 30s`, { url: req.url, method: req.method });
            res.status(504).json({ error: '请求超时，请稍后重试' });
        }
    }, 30000);
    res.on('finish', () => clearTimeout(timer));
    res.on('close', () => clearTimeout(timer));
    next();
});

// ===== 访问日志中间件 =====
app.use((req, res, next) => {
    const start = Date.now();
    res.on('finish', () => {
        logger.access(req, res, Date.now() - start);
    });
    next();
});

// ===== 连接池管理 =====
let pool = null;
let poolErrorCount = 0;
let poolLastError = 0;

// ===== 标注版Excel 进度缓存 =====
const annotatedCache = new Map(); // cacheId -> { buffer, filename, ts }
const ANNOTATED_CACHE_TTL = 300000; // 5分钟过期
setInterval(function() {
    var now = Date.now();
    annotatedCache.forEach(function(v, k) {
        if (now - v.ts > ANNOTATED_CACHE_TTL) annotatedCache.delete(k);
    });
}, 120000);
// ----- 导入行数据存取辅助函数 -----
// 从 standard_import_rows 批量读取行数据（不截断）
async function readImportRows(pool, importId) {
    try {
        const r = await pool.request()
            .input("import_id", sql.Int, importId)
            .query("SELECT row_data FROM standard_import_rows WHERE import_id = @import_id ORDER BY row_index");
        return r.recordset.map(row => JSON.parse(row.row_data));
    } catch (e) {
        // fallback: 表不存在则返回空
        return [];
    }
}

// 批量写入行数据到 standard_import_rows（不截断，支持大表）
async function writeImportRows(pool, importId, rows) {
    if (!rows || rows.length === 0) return;
    const BATCH = 500;
    for (let i = 0; i < rows.length; i += BATCH) {
        const batchRows = rows.slice(i, i + BATCH);
        const table = new sql.Table("standard_import_rows");
        table.create = false;
        table.columns.add("import_id", sql.Int, { nullable: false });
        table.columns.add("row_index", sql.Int, { nullable: false });
        table.columns.add("row_data", sql.NVarChar(sql.MAX), { nullable: false });
        for (let j = 0; j < batchRows.length; j++) {
            table.rows.add(importId, i + j, JSON.stringify(batchRows[j]));
        }
        await pool.request().bulk(table);
    }
}

const POOL_RETRY_INTERVAL = 5000; // 5秒后重试
const POOL_MAX_RETRIES = 3;

async function getPool() {
    // 如果连接正常，直接返回
    if (pool) {
        try {
            // 轻量级心跳检测（sql: SELECT 1）
            const test = new sql.Request(pool);
            await test.query('SELECT 1 AS alive');
            return pool;
        } catch (e) {
            logger.warn('pool-heartbeat', '连接池失效，重新建立连接...');
            try { pool.close(); } catch (_) {}
            pool = null;
        }
    }

    // 冷却期：上次失败 < 5s 且未超过最大重试，等待
    const elapsed = Date.now() - poolLastError;
    if (poolErrorCount >= POOL_MAX_RETRIES && elapsed < POOL_RETRY_INTERVAL) {
        throw new Error(`数据库连接失败（已重试${poolErrorCount}次），${Math.ceil((POOL_RETRY_INTERVAL - elapsed) / 1000)}秒后重试`);
    }

    logger.system('正在连接 SQL Server...', 'INFO');
    try {
        pool = await sql.connect({
            server: cfg.db.server,
            user: cfg.db.user,
            password: cfg.db.password,
            database: cfg.db.database,
            options: { trustServerCertificate: true, encrypt: false },
            pool: { max: 10, min: 0, idleTimeoutMillis: 30000 },
            connectionTimeout: 10000,
            requestTimeout: 30000,      // 单次查询30秒超时
            cancelTimeout: 5000,        // 取消超时5秒
        });
        poolErrorCount = 0;
        logger.system('SQL Server 连接成功', 'INFO');
        return pool;
    } catch (err) {
        poolErrorCount++;
        poolLastError = Date.now();
        logger.error('db-connect', err, { retry: `${poolErrorCount}/${POOL_MAX_RETRIES}` });
        try { if (pool) pool.close(); } catch (_) {}
        pool = null;
        throw err;
    }
}

// 重置连接池（外部触发，如手动重启 DB 后）
async function resetPool() {
    try { if (pool) pool.close(); } catch (_) {}
    pool = null;
    poolErrorCount = 0;
    poolLastError = 0;
}

// ---- 页面 ----
// ==================== V0.192: Session & Auth ====================
app.use(session({
    secret: cfg.session.secret,
    name: cfg.session.cookieName,
    resave: false,
    saveUninitialized: false,
    cookie: { maxAge: (cfg.session.defaultTimeout||30)*60*1000, httpOnly: true },
    rolling: true
}));

// Dynamic session timeout
app.use((req, res, next) => {
    if (req.session && req.session.user) {
        const t = req.session.user.session_timeout;
        req.session.cookie.maxAge = (t===0 ? 24*60*60*1000 : t*60*1000);
    }
    next();
});

// Permission matrices
const ROLE_DEFAULT_PERMISSIONS = {
    admin:   ['/', '/report', '/intermediate', '/workspace', '/engine', '/engine/import', '/projects', '/rules', '/relationship-rules', '/dept-mappings', '/account-categories', '/logs', '/settings', '/change-password'],
    operator: ['/', '/report', '/intermediate', '/workspace', '/engine', '/engine/import', '/change-password'],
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
            .query('SELECT access FROM sys_user_permissions WHERE user_id=@uid AND page_route=@rt');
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
            .query('SELECT access FROM sys_user_permissions WHERE user_id=@uid AND page_route=@rt');
        if (r.recordset.length > 0) {
            // Explicit DB record found: 1=grant, 0=revoke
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
        // Not authorized - redirect to home with error or show forbidden
        if (req.xhr || req.headers.accept?.includes('application/json')) {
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

// ==================== Login / Logout / Session / Change-Password APIs ====================
app.post('/api/login', async (req, res) => {
    try {
        const {username, password} = req.body;
        if (!username || !password) return res.status(400).json({error: 'missing credentials'});
        const pool = await getPool();
        const r = await pool.request()
            .input('u', sql.NVarChar(50), username)
            .query('SELECT * FROM sys_users WHERE username=@u AND is_active=1');
        const u = r.recordset[0];
        if (!u || !bcrypt.compareSync(password, u.password_hash))
            return res.status(401).json({error: 'bad credentials'});
        await pool.request()
            .input('id', sql.Int, u.id)
            .query('UPDATE sys_users SET last_login=GETDATE() WHERE id=@id');
        req.session.user = {
            id: u.id, username: u.username, display_name: u.display_name,
            role: u.role, session_timeout: u.session_timeout||0, must_change_pwd: u.must_change_pwd
        };
        try {
            await pool.request()
                .input('user', sql.NVarChar(50), u.username)
                .input('act', sql.NVarChar(200), 'user_login')
                .input('ip', sql.NVarChar(50), req.ip||'')
                .query('INSERT INTO sys_operation_log(username,action,target,ip) VALUES(@user,@act,\'\',@ip)');
        } catch(e) {}
        res.json({success: true, user: {id:u.id,username:u.username,display_name:u.display_name,role:u.role,must_change_pwd:u.must_change_pwd}});
    } catch(e) {
        console.error('Login error:', e); res.status(500).json({error: 'login failed'});
    }
});

app.post('/api/logout', (req, res) => {
    const un = req.session.user ? req.session.user.username : 'unknown';
    req.session.destroy(async (err) => {
        if (err) return res.status(500).json({error: 'logout failed'});
        try {
            const p = await getPool();
            await p.request()
                .input('user', sql.NVarChar(50), un)
                .input('act', sql.NVarChar(200), 'user_logout')
                .input('ip', sql.NVarChar(50), req.ip||'')
                .query('INSERT INTO sys_operation_log(username,action,target,ip) VALUES(@user,@act,\'\',@ip)');
        } catch(e) {}
        res.json({success: true});
    });
});

app.get('/api/session', (req, res) => {
    if (!req.session.user) return res.json({authenticated: false});
    res.json({authenticated: true, user: req.session.user});
});

app.post('/api/change-password', requireApiAuth, async (req, res) => {
    try {
        const {currentPassword, newPassword} = req.body;
        if (!currentPassword || !newPassword) return res.status(400).json({error: 'missing password'});
        if (newPassword.length < 6) return res.status(400).json({error: 'password too short'});
        const pool = await getPool();
        const r = await pool.request()
            .input('id', sql.Int, req.session.user.id)
            .query('SELECT password_hash FROM sys_users WHERE id=@id');
        if (!r.recordset.length) return res.status(404).json({error: 'user not found'});
        if (!bcrypt.compareSync(currentPassword, r.recordset[0].password_hash))
            return res.status(401).json({error: 'wrong current password'});
        const nh = bcrypt.hashSync(newPassword, 10);
        await pool.request()
            .input('id', sql.Int, req.session.user.id)
            .input('nh', sql.NVarChar(256), nh)
            .input('mc', sql.Bit, 0)
            .query('UPDATE sys_users SET password_hash=@nh,must_change_pwd=@mc WHERE id=@id');
        req.session.user.must_change_pwd = false;
        try {
            await pool.request()
                .input('user', sql.NVarChar(50), req.session.user.username)
                .input('act', sql.NVarChar(200), 'change_password')
                .input('ip', sql.NVarChar(50), req.ip||'')
                .query('INSERT INTO sys_operation_log(username,action,target,ip) VALUES(@user,@act,\'\',@ip)');
        } catch(e) {}
        res.json({success: true, message: 'password changed'});
    } catch(e) {
        console.error('ChangePwd error:', e); res.status(500).json({error: 'change password failed'});
    }
});

app.get('/login', (req, res) => {
    res.sendFile(path.join(__dirname, 'templates', 'login.html'));
});

// ==================== Forbidden Page ====================
app.get('/forbidden', (req, res) => {
    res.status(403).send(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>无权访问</title>
<style>*{margin:0;padding:0;box-sizing:border-box}body{font-family:-apple-system,sans-serif;background:#0d1117;color:#e6edf3;display:flex;align-items:center;justify-content:center;min-height:100vh}.card{background:#161b22;border:1px solid #30363d;border-radius:12px;padding:48px;text-align:center;max-width:480px}.icon{font-size:48px;margin-bottom:16px}.h1{font-size:22px;margin-bottom:8px}.p{color:#8b949e;margin-bottom:24px}.btn{display:inline-block;padding:10px 24px;background:#238636;color:#fff;text-decoration:none;border-radius:6px;font-size:14px}</style></head><body><div class='card'><div class='icon'>&#128683;</div><h1 class='h1'>无权访问</h1><p class='p'>您的账号没有权限访问此页面，请联系管理员。</p><a href='/' class='btn'>返回首页</a></div></body></html>`);
});

// ==================== Change Password ====================
app.get('/change-password', requireAuth, (req, res) => {
    res.sendFile(path.join(__dirname, 'templates', 'change-password.html'));
});

// ==================== Page routes below (will be patched with requireAuth) ====================
app.get('/', requireAuth, (req, res) => {
    res.sendFile(path.join(__dirname, 'templates', 'index.html'));
});

app.get('/logs', requireAuth, (req, res) => {
    res.sendFile(path.join(__dirname, 'templates', 'logs.html'));
});

app.get('/report', requireAuth, (req, res) => {
    res.sendFile(path.join(__dirname, 'templates', 'report.html'));
});

app.get('/intermediate', requireAuth, (req, res) => {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.set('Pragma', 'no-cache');
    res.set('Expires', '0');
    res.sendFile(path.join(__dirname, 'templates', 'intermediate.html'));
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
    res.sendFile(path.join(__dirname, 'templates', 'engine', 'index.html'));
});

app.get('/engine/import', requireAuth, (req, res) => {
    res.sendFile(path.join(__dirname, 'templates', 'engine', 'import.html'));
});

// ---- API ----

// CSV 导出：支持 period=期初/本期/累计/all，可选 search 关键字
app.get('/api/export', async (req, res) => {
    try {
        const p = await getPool();
        const yearMonth = parseInt(req.query.year_month) || 202604;
        const period = req.query.period || '累计';
        const search = (req.query.search || '').trim();

        // 构建查询条件
        let whereClause = 'WHERE cs.year_month = @ym';
        if (period !== 'all') {
            whereClause += ' AND cs.period_type = @period';
        }
        const querySQL = `
            SELECT m.material_code, m.material_name, m.order_amount,
                   cs.period_type,
                   cs.material_grand_total AS material_cost, cs.labor_grand_total AS labor_cost,
                   cs.oh_grand_total AS overhead_cost,
                   cs.internal_total AS internal_cost, cs.sale_total AS external_cost,
                   cs.cost_total AS total_cost
            FROM cost_summary_v2 cs
            LEFT JOIN materials m ON cs.material_code = m.material_code
            ${whereClause}
            ORDER BY cs.period_type, cs.cost_total DESC
        `;

        const request = p.request().input('ym', sql.VarChar(6), String(yearMonth));
        if (period !== 'all') request.input('period', sql.NVarChar, period);
        const result = await request.query(querySQL);

        // 前端搜索过滤
        let rows = result.recordset;
        if (search) {
            const kw = search.toUpperCase();
            rows = rows.filter(r => (r.material_code || '').toUpperCase().includes(kw));
        }

        // 生成 CSV（UTF-8 BOM，Excel 友好）
        const headers = ['项目编码', '项目名称', '订单金额', '期间',
            '材料成本总额', '人工成本总额', '制造费用总额', '厂内成本合计', '售后成本合计', '成本总计'];
        // 如果单期导出，去掉"期间"列
        const cols = period === 'all'
            ? ['material_code', 'material_name', 'order_amount', 'period_type',
               'material_grand_total', 'labor_grand_total', 'oh_grand_total',
               'internal_total', 'sale_total', 'cost_total']
            : ['material_code', 'material_name', 'order_amount',
               'material_grand_total', 'labor_grand_total', 'oh_grand_total',
               'internal_total', 'sale_total', 'cost_total'];
        const headLabels = period === 'all' ? headers : headers.filter(h => h !== '期间');

        // CSV 转义
        function csvEscape(val) {
            if (val === null || val === undefined) return '';
            const s = String(val);
            if (s.includes(',') || s.includes('"') || s.includes('\n') || s.includes('\r')) {
                return '"' + s.replace(/"/g, '""') + '"';
            }
            return s;
        }

        const csvRows = [headLabels.join(',')];
        rows.forEach(r => {
            csvRows.push(cols.map(c => csvEscape(r[c])).join(','));
        });

        const csvContent = '\uFEFF' + csvRows.join('\r\n');
        const filename = `成本分析_${period === 'all' ? '全部三期' : period}_${new Date().toISOString().slice(0,10)}.csv`;
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`);
        res.send(csvContent);
        logger.audit('export-csv', { period, rows: rows.length, format: 'csv' });
    } catch (e) {
        logger.error('api:export', e, { url: req.url });
        res.status(500).json({ error: e.message });
    }
});

// 管理看板导出 - XLSX 格式
app.get('/api/export/xlsx', async (req, res) => {
    try {
        const p = await getPool();
        const yearMonth = parseInt(req.query.year_month) || 202604;
        const period = req.query.period || '累计';
        const search = (req.query.search || '').trim();

        let whereClause = 'WHERE cs.year_month = @ym';
        if (period !== 'all') whereClause += ' AND cs.period_type = @period';
        const querySQL = `
            SELECT m.material_code, m.material_name, m.order_amount,
                   cs.period_type,
                   cs.material_grand_total AS material_cost, cs.labor_grand_total AS labor_cost,
                   cs.oh_grand_total AS overhead_cost,
                   cs.internal_total AS internal_cost, cs.sale_total AS external_cost,
                   cs.cost_total AS total_cost
            FROM cost_summary_v2 cs
            LEFT JOIN materials m ON cs.material_code = m.material_code
            ${whereClause}
            ORDER BY cs.period_type, cs.cost_total DESC
        `;

        const request = p.request().input('ym', sql.VarChar(6), String(yearMonth));
        if (period !== 'all') request.input('period', sql.NVarChar, period);
        const result = await request.query(querySQL);

        let rows = result.recordset;
        if (search) {
            const kw = search.toUpperCase();
            rows = rows.filter(r => (r.material_code || '').toUpperCase().includes(kw));
        }

        // 构建 sheet 数据
        const cols = period === 'all'
            ? ['项目编码', '项目名称', '订单金额', '期间', '材料成本总额', '人工成本总额', '制造费用总额', '厂内成本合计', '售后成本合计', '成本总计']
            : ['项目编码', '项目名称', '订单金额', '材料成本总额', '人工成本总额', '制造费用总额', '厂内成本合计', '售后成本合计', '成本总计'];
        
        const fields = period === 'all'
            ? ['material_code', 'material_name', 'order_amount', 'period_type',
               'material_grand_total', 'labor_grand_total', 'oh_grand_total',
               'internal_total', 'sale_total', 'cost_total']
            : ['material_code', 'material_name', 'order_amount',
               'material_grand_total', 'labor_grand_total', 'oh_grand_total',
               'internal_total', 'sale_total', 'cost_total'];

        const sheetData = [cols];
        rows.forEach(r => {
            sheetData.push(fields.map(f => r[f] !== null && r[f] != null ? r[f] : ''));
        });

        const wb = XLSX.utils.book_new();
        const ws = XLSX.utils.aoa_to_sheet(sheetData);
        ws['!cols'] = fields.map((f, i) => ({ wch: Math.max(String(cols[i] || '').length * 2.5, 10) }));
        XLSX.utils.book_append_sheet(wb, ws, '成本分析');
        const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

        const periodLabel = period === 'all' ? '全部三期' : period;
        const filename = encodeURIComponent(`成本分析_${periodLabel}_${new Date().toISOString().slice(0,10)}.xlsx`);
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${filename}`);
        res.send(buf);
        logger.audit('export-xlsx', { period: periodLabel, rows: rows.length, format: 'xlsx' });
    } catch (e) {
        logger.error('api:export/xlsx', e, { url: req.url });
        res.status(500).json({ error: e.message });
    }
});

app.get('/api/summary', async (req, res) => {
    try {
        const p = await getPool();
        // V0.165: 自动检测最新 year_month，替代硬编码 202604
        let yearMonth = parseInt(req.query.year_month) || 0;
        if (!yearMonth) {
            const ymRes = await p.request().query(
                'SELECT TOP 1 year_month FROM cost_summary_v2 GROUP BY year_month HAVING SUM(cost_total) != 0 ORDER BY year_month DESC'
            );
            yearMonth = ymRes.recordset[0] ? parseInt(ymRes.recordset[0].year_month) : 202604;
        }
        const period = req.query.period || '累计';
        const result = await p.request()
            .input('ym', sql.VarChar(6), String(yearMonth))
            .input('period', sql.NVarChar, period)
            .query(`
                SELECT m.material_code, m.material_name, m.order_amount,
                       cs.material_grand_total AS material_cost, cs.labor_grand_total AS labor_cost,
                       cs.oh_grand_total AS overhead_cost,
                       cs.internal_total AS internal_cost, cs.sale_total AS external_cost,
                       cs.cost_total AS total_cost
                FROM cost_summary_v2 cs
                LEFT JOIN materials m ON cs.material_code = m.material_code
                WHERE cs.year_month = @ym AND cs.period_type = @period
                ORDER BY cs.cost_total DESC
            `);
        res.json(result.recordset);
    } catch (e) {
        logger.error('api:summary', e, { url: req.url });
        res.status(500).json({ error: e.message });
    }
});

app.get('/api/detail/:code', async (req, res) => {
    try {
        const p = await getPool();
        const { code } = req.params;
        const mat = await p.request().input('code', sql.VarChar, code)
            .query('SELECT material_code, material_name, order_amount FROM materials WHERE material_code=@code');
        if (!mat.recordset[0]) return res.status(404).json({ error: 'Not found' });

        // 自动取最新 year_month（防止跨期数据混排）
        const ymResult = await p.request()
            .input('code', sql.VarChar, code)
            .query('SELECT TOP 1 year_month FROM cost_summary_v2 WHERE material_code = @code ORDER BY year_month DESC');
        const yearMonth = ymResult.recordset[0] ? ymResult.recordset[0].year_month : '202604';

        const rows = await p.request().input('code', sql.VarChar, code).input('ym', sql.VarChar(6), yearMonth).query(`
            SELECT period_type, year_month,
                   -- 三大中心小计
                   mat_subtotal, lab_subtotal, oh_subtotal,
                   prod_material_total, prod_labor_total, prod_oh_total,
                   rd_material_total, rd_labor_total, rd_oh_total,
                   -- 厂内/售后汇总
                   internal_material, internal_labor, internal_oh, internal_total,
                   sale_material, sale_labor, sale_oh, sale_total,
                   -- 大汇总
                   material_grand_total, labor_grand_total, oh_grand_total, cost_total,
                   -- 材料明细(V2)
                   mat_prod_issue, mat_prod_residual_issue, mat_prod_supply_issue,
                   mat_prod_other_residual, mat_cs_task, mat_cs_supply,
                   mat_as_issue, mat_as_dept_issue, mat_rd_dept_issue,
                   mat_prod_return, mat_prod_residual_return, mat_prod_supply_return,
                   mat_cs_task_return, mat_cs_supply_return,
                   mat_cs_dept_return, mat_rd_return,
                   -- 人工明细(V2)
                   lab_rd_mech_hours, lab_rd_elec_hours,
                   lab_rd_mech_labor, lab_rd_elec_labor,
                   lab_rd_mech_outsource, lab_rd_mech_outsource_alloc,
                   lab_rd_elec_outsource, lab_rd_elec_outsource_alloc,
                   lab_prod_hours, lab_prod_direct, lab_prod_indirect, lab_prod_other_indirect,
                   lab_prod_outsource_direct, lab_prod_outsource_alloc,
                   lab_as_hours, lab_as_labor,
                   lab_as_outsource_direct, lab_as_outsource_alloc,
                   -- 制费明细(V2)
                   oh_prod_packaging, oh_prod_packaging_alloc,
                   oh_prod_depreciation, oh_prod_power,
                   oh_rd_mech_welfare, oh_rd_elec_welfare, oh_prod_welfare,
                   oh_rd_mech_travel_direct, oh_rd_elec_travel_direct,
                   oh_rd_mech_travel_alloc, oh_rd_elec_travel_alloc,
                   oh_prod_travel_direct, oh_prod_travel_alloc,
                   oh_prod_repair_direct, oh_prod_repair,
                   oh_prod_material_consumption,
                   oh_rd_mech_rental, oh_rd_elec_rental, oh_rd_mech_tech_service_direct, oh_rd_mech_tech_service, oh_rd_elec_tech_service_direct, oh_rd_elec_tech_service, oh_prod_rental,
                   oh_prod_office, oh_prod_labor_protection, oh_prod_other,
                   oh_prod_transport_direct, oh_prod_transport_alloc,
                   oh_as_welfare, oh_as_travel_direct, oh_as_travel_alloc,
                   oh_as_repair_direct, oh_as_repair_alloc,
                   oh_as_rental, oh_as_office, oh_as_express,
                   oh_as_labor_protection, oh_as_tech_service, oh_as_other
            FROM cost_summary_v2 WHERE material_code = @code AND year_month = @ym
            ORDER BY CASE period_type WHEN N'期初' THEN 1 WHEN N'本期' THEN 2 WHEN N'累计' THEN 3 END
        `);

        const periods = {};
        rows.recordset.forEach(r => {
            periods[r.period_type] = {
                mat_subtotal: r.mat_subtotal, lab_subtotal: r.lab_subtotal,
                oh_subtotal: r.oh_subtotal,
                // 三大中心
                prod: {
                    material: r.prod_material_total, labor: r.prod_labor_total, oh: r.prod_oh_total,
                    total: (r.prod_material_total || 0) + (r.prod_labor_total || 0) + (r.prod_oh_total || 0)
                },
                rd: {
                    material: r.rd_material_total, labor: r.rd_labor_total, oh: r.rd_oh_total,
                    total: (r.rd_material_total || 0) + (r.rd_labor_total || 0) + (r.rd_oh_total || 0)
                },
                // 厂内 = 生产 + 研发
                internal: {
                    material: r.internal_material, labor: r.internal_labor,
                    oh: r.internal_oh, total: r.internal_total
                },
                // 售后
                sale: {
                    material: r.sale_material, labor: r.sale_labor,
                    oh: r.sale_oh, total: r.sale_total
                },
                // 大汇总（兼容 report.html 字段名）
                material_cost: r.material_grand_total,
                labor_cost: r.labor_grand_total,
                overhead_cost: r.oh_grand_total,
                internal_cost: r.internal_total,
                external_cost: r.sale_total,
                total_cost: r.cost_total,
                // 材料明细
                mat_details: {
                    '生产工单领料': r.mat_prod_issue, '残项工单领料': r.mat_prod_residual_issue,
                    '补料工单领料': r.mat_prod_supply_issue, '生产其他残项': r.mat_prod_other_residual,
                    '客服任务单': r.mat_cs_task, '客服补料': r.mat_cs_supply,
                    '售后领料': r.mat_as_issue,
                    '售后部门领料': r.mat_as_dept_issue, '研发部门领料': r.mat_rd_dept_issue,
                    '生产退料': r.mat_prod_return, '残项退料': r.mat_prod_residual_return,
                    '补料退料': r.mat_prod_supply_return,
                    '客服任务退料': r.mat_cs_task_return, '客服补料退料': r.mat_cs_supply_return,
                    '客服部门退料': r.mat_cs_dept_return, '研发退料': r.mat_rd_return
                },
                // 人工明细
                lab_details: {
                    '研发机械工时': r.lab_rd_mech_hours, '研发电气工时': r.lab_rd_elec_hours,
                    '研发机械人工': r.lab_rd_mech_labor, '研发电气人工': r.lab_rd_elec_labor,
                    '研发机械外协': r.lab_rd_mech_outsource, '研发机械外协分摊': r.lab_rd_mech_outsource_alloc,
                    '研发电气外协': r.lab_rd_elec_outsource, '研发电气外协分摊': r.lab_rd_elec_outsource_alloc,
                    '生产工时': r.lab_prod_hours, '生产直接人工': r.lab_prod_direct,
                    '生产间接人工': r.lab_prod_indirect, '生产其他间接': r.lab_prod_other_indirect,
                    '生产外协直接': r.lab_prod_outsource_direct, '生产外协分摊': r.lab_prod_outsource_alloc,
                    '售后工时': r.lab_as_hours, '售后人工': r.lab_as_labor,
                    '售后外协直接': r.lab_as_outsource_direct, '售后外协分摊': r.lab_as_outsource_alloc
                },
                // 制费明细
                oh_details: {
                    '包装费': r.oh_prod_packaging, '包装费分摊': r.oh_prod_packaging_alloc,
                    '折旧': r.oh_prod_depreciation, '动力': r.oh_prod_power,
                    '研发机械福利': r.oh_rd_mech_welfare, '研发电气福利': r.oh_rd_elec_welfare,
                    '生产福利': r.oh_prod_welfare,
                    '研发机械差旅-直接': r.oh_rd_mech_travel_direct, '研发电气差旅-直接': r.oh_rd_elec_travel_direct,
                    '研发机械差旅-分摊': r.oh_rd_mech_travel_alloc, '研发电气差旅-分摊': r.oh_rd_elec_travel_alloc,
                    '生产差旅-直接': r.oh_prod_travel_direct, '生产差旅-分摊': r.oh_prod_travel_alloc,
                    '生产修理-直接': r.oh_prod_repair_direct, '生产修理费': r.oh_prod_repair,
                    '物料消耗': r.oh_prod_material_consumption,
                    '研发机械租赁': r.oh_rd_mech_rental, '研发电气租赁': r.oh_rd_elec_rental, '研发机械技术服务-直接': r.oh_rd_mech_tech_service_direct, '研发机械技术服务': r.oh_rd_mech_tech_service, '研发电气技术服务-直接': r.oh_rd_elec_tech_service_direct, '研发电气技术服务': r.oh_rd_elec_tech_service,
                    '生产租赁': r.oh_prod_rental,
                    '办公费': r.oh_prod_office, '劳保费': r.oh_prod_labor_protection,
                    '生产其他': r.oh_prod_other,
                    '生产运费-直接': r.oh_prod_transport_direct, '生产运费-分摊': r.oh_prod_transport_alloc,
                    '售后福利': r.oh_as_welfare, '售后差旅-直接': r.oh_as_travel_direct,
                    '售后差旅-分摊': r.oh_as_travel_alloc,
                    '售后修理-直接': r.oh_as_repair_direct, '售后修理-分摊': r.oh_as_repair_alloc,
                    '售后租赁': r.oh_as_rental, '售后办公': r.oh_as_office,
                    '售后快递': r.oh_as_express, '售后劳保': r.oh_as_labor_protection, '售后技术服务': r.oh_as_tech_service,
                    '售后其他': r.oh_as_other
                }
            };
        });

        // 累计明细列补全：数据库累计行明细列可能为NULL，需=期初+本期
        if (periods['累计'] && periods['本期']) {
            const lj = periods['累计'], qc = periods['期初'] || {}, bq = periods['本期'];
            const detailGroups = ['mat_details', 'lab_details', 'oh_details'];
            let needsCompute = false;
            for (const g of detailGroups) {
                const vals = Object.values(lj[g] || {});
                const allZero = vals.every(v => v === 0 || v === null || v === undefined);
                if (allZero && vals.length > 0) { needsCompute = true; break; }
            }
            if (needsCompute) {
                for (const g of detailGroups) {
                    const keys = Object.keys(lj[g] || {});
                    for (const k of keys) {
                        lj[g][k] = ((qc[g] && qc[g][k]) || 0) + ((bq[g] && bq[g][k]) || 0);
                    }
                }
                lj.mat_subtotal = (qc.mat_subtotal || 0) + (bq.mat_subtotal || 0);
                lj.lab_subtotal = (qc.lab_subtotal || 0) + (bq.lab_subtotal || 0);
                lj.oh_subtotal = (qc.oh_subtotal || 0) + (bq.oh_subtotal || 0);
                lj.material_cost = (qc.material_cost || 0) + (bq.material_cost || 0);
                lj.labor_cost = (qc.labor_cost || 0) + (bq.labor_cost || 0);
                lj.overhead_cost = (qc.overhead_cost || 0) + (bq.overhead_cost || 0);
                lj.internal_cost = (qc.internal_cost || 0) + (bq.internal_cost || 0);
                lj.external_cost = (qc.external_cost || 0) + (bq.external_cost || 0);
                lj.total_cost = (qc.total_cost || 0) + (bq.total_cost || 0);
            }
        }

        res.json({
            code: mat.recordset[0].material_code,
            name: mat.recordset[0].material_name,
            order_amount: mat.recordset[0].order_amount,
            periods
        });
    } catch (e) {
        logger.error('api:detail', e, { url: req.url });
        res.status(500).json({ error: e.message });
    }
});

app.get('/api/stats', async (req, res) => {
    try {
        const p = await getPool();
        // V0.191: 支持前端传参指定期间，未传则自动检测最新有数据月份
        let yearMonth;
        if (req.query.year_month && /^\d{6}$/.test(req.query.year_month)) {
            yearMonth = req.query.year_month;
        } else {
            const ymResult = await p.request()
                .query('SELECT TOP 1 year_month FROM cost_summary_v2 GROUP BY year_month HAVING SUM(cost_total) != 0 ORDER BY year_month DESC');
            yearMonth = ymResult.recordset[0] ? ymResult.recordset[0].year_month : '202604';
        }

        // V0.95: 只统计项目信息表中存在的项目
        const result = await p.request()
            .input('ym', sql.VarChar(6), yearMonth)
            .query(`
            SELECT cs.period_type,
                   SUM(cs.material_grand_total) as material, SUM(cs.labor_grand_total) as labor,
                   SUM(cs.oh_grand_total) as overhead,
                   SUM(cs.internal_total) as [internal], SUM(cs.sale_total) as [external],
                   SUM(cs.cost_total) as total, COUNT(*) as count
            FROM cost_summary_v2 cs
            INNER JOIN materials m ON cs.material_code = m.material_code
            WHERE cs.year_month = @ym
            GROUP BY cs.period_type ORDER BY cs.period_type
        `);
        const stats = {};
        result.recordset.forEach(r => { stats[r.period_type] = r; });
        res.json(stats);
    } catch (e) {
        logger.error('api:stats', e, { url: req.url });
        res.status(500).json({ error: e.message });
    }
});

// ===== 三大成本中心汇总（生产/研发/售后） =====
app.get('/api/center-stats', async (req, res) => {
    try {
        const p = await getPool();
        // V0.191: 支持前端传参指定期间，未传则自动检测最新有数据月份
        let yearMonth;
        if (req.query.year_month && /^\d{6}$/.test(req.query.year_month)) {
            yearMonth = req.query.year_month;
        } else {
            const ymResult = await p.request()
                .query('SELECT TOP 1 year_month FROM cost_summary_v2 GROUP BY year_month HAVING SUM(cost_total) != 0 ORDER BY year_month DESC');
            yearMonth = ymResult.recordset[0] ? ymResult.recordset[0].year_month : '202604';
        }

        // V0.95: 只统计项目信息表中存在的项目
        const result = await p.request()
            .input('ym', sql.VarChar(6), yearMonth)
            .query(`
            SELECT cs.period_type,
                   -- 生产中心
                   SUM(cs.prod_material_total) as prod_material,
                   SUM(cs.prod_labor_total) as prod_labor,
                   SUM(cs.prod_oh_total) as prod_oh,
                   SUM(cs.prod_material_total + cs.prod_labor_total + cs.prod_oh_total) as prod_total,
                   -- 研发中心
                   SUM(cs.rd_material_total) as rd_material,
                   SUM(cs.rd_labor_total) as rd_labor,
                   SUM(cs.rd_oh_total) as rd_oh,
                   SUM(cs.rd_material_total + cs.rd_labor_total + cs.rd_oh_total) as rd_total,
                   -- 售后
                   SUM(cs.sale_material) as sale_material,
                   SUM(cs.sale_labor) as sale_labor,
                   SUM(cs.sale_oh) as sale_oh,
                   SUM(cs.sale_total) as sale_total,
                   -- 厂内 = 生产 + 研发
                   SUM(cs.internal_total) as internal_total,
                   SUM(cs.cost_total) as cost_total
            FROM cost_summary_v2 cs
            INNER JOIN materials m ON cs.material_code = m.material_code
            WHERE cs.year_month = @ym
            GROUP BY cs.period_type ORDER BY cs.period_type
        `);
        const stats = {};
        result.recordset.forEach(r => { stats[r.period_type] = r; });
        res.json(stats);
    } catch (e) {
        logger.error('api:center-stats', e, { url: req.url });
        res.status(500).json({ error: e.message });
    }
});

// ============ 趋势 API（多期汇总，供大屏趋势图使用）============
app.get('/api/trend', async (req, res) => {
    try {
        const p = await getPool();
        // 获取所有有数据的 year_month
        const ymResult = await p.request().query(`
            SELECT DISTINCT cs.year_month FROM cost_summary_v2 cs
            INNER JOIN materials m ON cs.material_code = m.material_code
            ORDER BY cs.year_month
        `);
        const yearMonths = ymResult.recordset.map(r => r.year_month);
        if (yearMonths.length === 0) return res.json({ months: [], series: [] });

        // 每个月份查累计数据
        const trendData = [];
        for (const ym of yearMonths) {
            const result = await p.request().input('ym', sql.VarChar(6), ym).query(`
                SELECT cs.period_type,
                    SUM(cs.material_grand_total) as material,
                    SUM(cs.labor_grand_total) as labor,
                    SUM(cs.oh_grand_total) as overhead,
                    SUM(cs.cost_total) as total,
                    SUM(cs.internal_total) as internal,
                    SUM(cs.sale_total) as [external]
                FROM cost_summary_v2 cs
                INNER JOIN materials m ON cs.material_code = m.material_code
                WHERE cs.year_month = @ym
                GROUP BY cs.period_type
            `);
            const periods = {};
            result.recordset.forEach(r => { periods[r.period_type] = r; });
            trendData.push({ year_month: ym, periods });
        }

        // 计算环比数据
        const series = [];
        for (let i = 0; i < trendData.length; i++) {
            const curr = trendData[i];
            const lj = curr.periods['累计'] || {};
            const prevLJ = i > 0 ? (trendData[i-1].periods['累计'] || {}) : null;
            series.push({
                year_month: curr.year_month,
                material: lj.material || 0,
                labor: lj.labor || 0,
                overhead: lj.overhead || 0,
                total: lj.total || 0,
                internal: lj.internal || 0,
                external: lj.external || 0,
                qoq_total: prevLJ && prevLJ.total ? ((lj.total - prevLJ.total) / prevLJ.total * 100).toFixed(2) : null,
                qoq_material: prevLJ && prevLJ.material ? ((lj.material - prevLJ.material) / prevLJ.material * 100).toFixed(2) : null,
                qoq_labor: prevLJ && prevLJ.labor ? ((lj.labor - prevLJ.labor) / prevLJ.labor * 100).toFixed(2) : null,
                qoq_overhead: prevLJ && prevLJ.overhead ? ((lj.overhead - prevLJ.overhead) / prevLJ.overhead * 100).toFixed(2) : null,
            });
        }

        res.json({ months: yearMonths, series });
    } catch (e) {
        logger.error('api:trend', e);
        res.status(500).json({ error: e.message });
    }
});

// ============ 财务工作区 API（V2 新表） ============

// 工作区页面
app.get('/workspace', requireAuth, (req, res) => {
    res.sendFile(path.join(__dirname, 'templates', 'workspace.html'));
});

// 列元数据
app.get('/api/workspace/columns', (req, res) => {
    res.sendFile(path.join(__dirname, 'data', 'column_meta.json'));
});

// 期间参数映射：前端参数 → DB period_type
function mapPeriod(param) {
    const map = { 'beginning': '期初', 'current': '本期', 'cumulative': '累计' };
    return map[param] || '本期';
}

// 汇总表数据（分页）
app.get('/api/workspace', async (req, res) => {
    try {
        const p = await getPool();
        const yearMonthParam = (req.query.year_month || '').trim();
        const period = req.query.period || 'current';
        const page = parseInt(req.query.page) || 1;
        const limit = Math.min(parseInt(req.query.limit) || 50, 200);
        const search = (req.query.search || '').trim();
        const offset = (page - 1) * limit;

        let dbPeriod, yearMonth;
        if (yearMonthParam) {
            // 直接指定历史会计期间（如 202604），取该期间的"本期"数据
            dbPeriod = '本期';
            yearMonth = yearMonthParam;
        } else {
            // 原有逻辑：本期/期初/累计，自动取最新 year_month
            dbPeriod = mapPeriod(period);
            const ymResult = await p.request()
                .input('pt', sql.NVarChar, dbPeriod)
                .query('SELECT TOP 1 year_month FROM cost_summary_v2 WHERE period_type = @pt ORDER BY year_month DESC');
            yearMonth = ymResult.recordset[0] ? ymResult.recordset[0].year_month : '202604';
        }

        // 动态加载列元数据
        const meta = require('./data/column_meta.json');
        const allFields = [];
        meta.groups.forEach(g => {
            g.columns.forEach(c => allFields.push(c.field));
        });
        meta.summaries.forEach(s => allFields.push(s.field));

        // ===== 服务端排序 =====
        const sortField = req.query.sort_field || null;
        const sortDir = (req.query.sort_dir === 'asc' || req.query.sort_dir === 'desc') ? req.query.sort_dir : null;
        const allowedSortFields = new Set(['material_code', 'material_name', ...allFields]);
        let orderSQL = 'ORDER BY v2.cost_total DESC';  // 默认排序
        if (sortField && sortDir && allowedSortFields.has(sortField)) {
            const sf = sortField === 'material_code' ? 'v2.material_code'
                : sortField === 'material_name' ? nameExpr
                : 'v2.' + sortField;
            orderSQL = `ORDER BY ${sf} ${sortDir.toUpperCase()}`;
        }

        // 构建查询
        let whereParts = ['WHERE v2.period_type = @period AND v2.year_month = @ym'];
        if (search) {
            whereParts.push('AND (v2.material_code LIKE @search OR v2.material_name LIKE @search)');
        }
        const whereSQL = whereParts.join(' ');

        // 字段列表（material_name 按前缀→分类名兜底：KWP→光伏, KWF→面板, KWT→涂布, KWS→半导体, KWM→售后改造, KT→面板, KHF→佛山项目）
        const nameExpr = `CASE 
            WHEN LEFT(v2.material_code, 3) = 'KWP' THEN N'光伏'
            WHEN LEFT(v2.material_code, 3) = 'KWF' THEN N'面板'
            WHEN LEFT(v2.material_code, 3) = 'KWT' THEN N'涂布'
            WHEN LEFT(v2.material_code, 3) = 'KWS' THEN N'半导体'
            WHEN LEFT(v2.material_code, 3) = 'KWM' THEN N'售后改造'
            WHEN LEFT(v2.material_code, 2) = 'KT' THEN N'面板'
            WHEN LEFT(v2.material_code, 3) = 'KHF' THEN N'佛山项目'
            ELSE COALESCE(m.material_name, v2.material_name)
        END`;
        const fields = ['id', 'v2.material_code', nameExpr + ' as material_name', ...allFields].join(', ');

        // 总数
        const countResult = await p.request()
            .input('period', sql.NVarChar, dbPeriod)
            .input('ym', sql.VarChar(6), yearMonth)
            .input('search', sql.NVarChar, search ? `%${search}%` : '%')
            .query(`SELECT COUNT(*) as cnt FROM cost_summary_v2 v2 ${whereSQL}`);
        const total = countResult.recordset[0].cnt;

        // 数据（LEFT JOIN materials 取分类命名：光伏/面板/涂布等）
        const dataResult = await p.request()
            .input('period', sql.NVarChar, dbPeriod)
            .input('ym', sql.VarChar(6), yearMonth)
            .input('search', sql.NVarChar, search ? `%${search}%` : '%')
            .query(`
                SELECT ${fields}
                FROM cost_summary_v2 v2
                LEFT JOIN materials m ON v2.material_code = m.material_code
                ${whereSQL}
                ${orderSQL}
                OFFSET ${offset} ROWS FETCH NEXT ${limit} ROWS ONLY
            `);

        res.json({
            year_month: yearMonth,
            period_type: dbPeriod,
            total,
            page,
            limit,
            totalPages: Math.ceil(total / limit),
            columns: allFields,
            rows: dataResult.recordset
        });
    } catch (e) {
        logger.error('api:workspace', e, { url: req.url });
        res.status(500).json({ error: e.message });
    }
});

// 工作区导出（支持自定义列选择，模板对齐）
app.get('/api/workspace/export', async (req, res) => {
    try {
        const p = await getPool();
        const yearMonthParam = (req.query.year_month || '').trim();
        const period = req.query.period || 'current';
        const search = (req.query.search || '').trim();
        const columns = req.query.columns ? req.query.columns.split(',') : null;
        const exportMode = req.query.mode || 'all';  // 'all' | 'currentPage'
        const page = parseInt(req.query.page) || 1;
        const limit = parseInt(req.query.limit) || 50;

        // 获取 year_month：直接指定 > 本期/期初/累计自动检测
        let yearMonth = null, dbPeriod = '本期';
        try {
            if (yearMonthParam) {
                yearMonth = yearMonthParam;
            } else {
                dbPeriod = mapPeriod(period);
                const ymR = await p.request().input('pt', sql.NVarChar, dbPeriod)
                    .query('SELECT TOP 1 year_month FROM cost_summary_v2 WHERE period_type = @pt ORDER BY year_month DESC');
                if (ymR.recordset.length > 0) yearMonth = ymR.recordset[0].year_month;
            }
        } catch (_) {}

        // 加载列元数据用于排序和标签
        const meta = require('./data/column_meta.json');
        
        // 构建模板顺序的字段列表
        const orderedFields = [];
        meta.groups.forEach(g => {
            g.columns.forEach(c => orderedFields.push(c));
        });
        meta.summaries.forEach(s => orderedFields.push(s));

        // 如果指定了 columns，过滤
        let selectedFields = orderedFields;
        if (columns && columns.length > 0) {
            const colSet = new Set(columns);
            // 始终包含 material_code, material_name
            selectedFields = orderedFields.filter(f => colSet.has(f.field));
        }

        const allFieldNames = selectedFields.map(f => f.field);
        // 项目名称：前缀→分类名兜底
        const nameExpr = `CASE WHEN LEFT(v2.material_code, 3) = 'KWP' THEN N'光伏' WHEN LEFT(v2.material_code, 3) = 'KWF' THEN N'面板' WHEN LEFT(v2.material_code, 3) = 'KWT' THEN N'涂布' WHEN LEFT(v2.material_code, 3) = 'KWS' THEN N'半导体' WHEN LEFT(v2.material_code, 3) = 'KWM' THEN N'售后改造' WHEN LEFT(v2.material_code, 2) = 'KT' THEN N'面板' WHEN LEFT(v2.material_code, 3) = 'KHF' THEN N'佛山项目' ELSE COALESCE(m.material_name, v2.material_name) END`;
        const fieldList = ['v2.material_code', nameExpr + ' as material_name', ...allFieldNames].join(', ');

        // 构建查询
        let whereParts = ['WHERE v2.period_type = @period'];
        if (yearMonth) whereParts.push('AND v2.year_month = @ym');
        if (search) {
            whereParts.push('AND (v2.material_code LIKE @search OR v2.material_name LIKE @search)');
        }
        const whereSQL = whereParts.join(' ');

        let querySQL;
        const request = p.request()
            .input('period', sql.NVarChar, dbPeriod)
            .input('ym', sql.NVarChar(6), yearMonth)
            .input('search', sql.NVarChar, search ? `%${search}%` : '%');

        if (exportMode === 'currentPage') {
            const offset = (page - 1) * limit;
            querySQL = `SELECT ${fieldList} FROM cost_summary_v2 v2 LEFT JOIN materials m ON v2.material_code = m.material_code ${whereSQL} ORDER BY v2.cost_total DESC OFFSET ${offset} ROWS FETCH NEXT ${limit} ROWS ONLY`;
        } else {
            querySQL = `SELECT ${fieldList} FROM cost_summary_v2 v2 LEFT JOIN materials m ON v2.material_code = m.material_code ${whereSQL} ORDER BY v2.cost_total DESC`;
        }

        const result = await request.query(querySQL);
        const rows = result.recordset;

        // 生成 CSV（UTF-8 BOM，Excel 友好）
        function csvEscape(val) {
            if (val === null || val === undefined) return '';
            const s = String(val);
            if (s.includes(',') || s.includes('"') || s.includes('\n') || s.includes('\r')) {
                return '"' + s.replace(/"/g, '""') + '"';
            }
            return s;
        }

        // 表头：物料编码, 物料名称, [各明细列], [各汇总列]
        const headLabels = ['项目编码', '项目名称', ...selectedFields.map(f => f.label)];
        
        // 第二行：成本中心标签（对应明细列）
        const centerLabels = ['', '', ...selectedFields.map(f => f.cost_center || '')];

        const csvRows = [];
        // 可选的第二行（成本中心标签行）
        csvRows.push(headLabels.join(','));
        
        rows.forEach(r => {
            const vals = [csvEscape(r.material_code), csvEscape(r.material_name)];
            allFieldNames.forEach(f => vals.push(csvEscape(r[f])));
            csvRows.push(vals.join(','));
        });

        const csvContent = '\uFEFF' + csvRows.join('\r\n');
        const periodLabel = period === 'cumulative' ? '累计' : period === 'beginning' ? '期初' : '本期';
        const filename = `成本汇总_${periodLabel}_${new Date().toISOString().slice(0,10)}.csv`;
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`);
        res.send(csvContent);
        logger.audit('workspace-export-csv', { period: periodLabel, yearMonth, rows: rows.length, format: 'csv' });
    } catch (e) {
        logger.error('api:workspace/export', e, { url: req.url });
        res.status(500).json({ error: e.message });
    }
});

// 工作区导出 - XLSX 格式（带样式）
app.get('/api/workspace/export/xlsx', async (req, res) => {
    try {
        const p = await getPool();
        const yearMonthParam = (req.query.year_month || '').trim();
        const period = req.query.period || 'current';
        const search = (req.query.search || '').trim();
        const columns = req.query.columns ? req.query.columns.split(',') : null;
        const exportMode = req.query.mode || 'all';
        const page = parseInt(req.query.page) || 1;
        const limit = parseInt(req.query.limit) || 50;

        // 获取 year_month：直接指定 > 本期/期初/累计自动检测
        let yearMonth = null, dbPeriod = '本期';
        try {
            if (yearMonthParam) {
                yearMonth = yearMonthParam;
            } else {
                dbPeriod = mapPeriod(period);
                const ymR = await p.request().input('pt', sql.NVarChar, dbPeriod)
                    .query('SELECT TOP 1 year_month FROM cost_summary_v2 WHERE period_type = @pt ORDER BY year_month DESC');
                if (ymR.recordset.length > 0) yearMonth = ymR.recordset[0].year_month;
            }
        } catch (_) {}

        const meta = require('./data/column_meta.json');
        
        const orderedFields = [];
        meta.groups.forEach(g => { g.columns.forEach(c => orderedFields.push(c)); });
        meta.summaries.forEach(s => orderedFields.push(s));

        let selectedFields = orderedFields;
        if (columns && columns.length > 0) {
            const colSet = new Set(columns);
            selectedFields = orderedFields.filter(f => colSet.has(f.field));
        }

        const allFieldNames = selectedFields.map(f => f.field);
        // 项目名称：前缀→分类名兜底
        const nameExpr = `CASE WHEN LEFT(v2.material_code, 3) = 'KWP' THEN N'光伏' WHEN LEFT(v2.material_code, 3) = 'KWF' THEN N'面板' WHEN LEFT(v2.material_code, 3) = 'KWT' THEN N'涂布' WHEN LEFT(v2.material_code, 3) = 'KWS' THEN N'半导体' WHEN LEFT(v2.material_code, 3) = 'KWM' THEN N'售后改造' WHEN LEFT(v2.material_code, 2) = 'KT' THEN N'面板' WHEN LEFT(v2.material_code, 3) = 'KHF' THEN N'佛山项目' ELSE COALESCE(m.material_name, v2.material_name) END`;
        const fieldList = ['v2.material_code', nameExpr + ' as material_name', ...allFieldNames].join(', ');

        let whereParts = ['WHERE v2.period_type = @period'];
        if (yearMonth) whereParts.push('AND v2.year_month = @ym');
        if (search) whereParts.push('AND (v2.material_code LIKE @search OR v2.material_name LIKE @search)');
        const whereSQL = whereParts.join(' ');

        let querySQL;
        const request = p.request()
            .input('period', sql.NVarChar, dbPeriod)
            .input('ym', sql.NVarChar(6), yearMonth)
            .input('search', sql.NVarChar, search ? `%${search}%` : '%');

        if (exportMode === 'currentPage') {
            const offset = (page - 1) * limit;
            querySQL = `SELECT ${fieldList} FROM cost_summary_v2 v2 LEFT JOIN materials m ON v2.material_code = m.material_code ${whereSQL} ORDER BY v2.cost_total DESC OFFSET ${offset} ROWS FETCH NEXT ${limit} ROWS ONLY`;
        } else {
            querySQL = `SELECT ${fieldList} FROM cost_summary_v2 v2 LEFT JOIN materials m ON v2.material_code = m.material_code ${whereSQL} ORDER BY v2.cost_total DESC`;
        }

        const result = await request.query(querySQL);
        const rows = result.recordset;

        // 构建 Excel 数据（两行表头：列名 + 成本中心标签）
        const headLabels = ['项目编码', '项目名称', ...selectedFields.map(f => f.label)];
        const centerLabels = ['', '', ...selectedFields.map(f => f.cost_center || '')];
        
        const sheetData = [headLabels];
        // 不添加成本中心行（保持简洁），如需要可取消下行注释
        // sheetData.push(centerLabels);
        
        rows.forEach(r => {
            const vals = [r.material_code, r.material_name];
            allFieldNames.forEach(f => vals.push(r[f] !== null ? r[f] : ''));
            sheetData.push(vals);
        });

        // 创建工作簿
        const wb = XLSX.utils.book_new();
        const ws = XLSX.utils.aoa_to_sheet(sheetData);

        // 设置列宽
        ws['!cols'] = [{ wch: 16 }, { wch: 22 }, ...selectedFields.map(f => {
            let label = f.label || '';
            return { wch: Math.max(label.length * 2.2, 10) };
        })];

        // 冻结首行
        ws['!freeze'] = { xSplit: 0, ySplit: 1, topLeftCell: 'A2', activePane: 'bottomLeft' };

        XLSX.utils.book_append_sheet(wb, ws, '成本汇总');
        const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

        const periodLabel = period === 'cumulative' ? '累计' : period === 'beginning' ? '期初' : '本期';
        const filename = encodeURIComponent(`成本汇总_${periodLabel}_${new Date().toISOString().slice(0,10)}.xlsx`);
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${filename}`);
        res.send(buf);
        logger.audit('workspace-export-xlsx', { period: periodLabel, yearMonth, rows: rows.length, format: 'xlsx' });
    } catch (e) {
        logger.error('api:workspace/export/xlsx', e, { url: req.url });
        res.status(500).json({ error: e.message });
    }
});

// ===== 健康检查 + 连接重置 =====
app.get('/api/health', async (req, res) => {
    const status = { app: cfg.app.version, uptime: process.uptime(), db: 'unknown', pool: !!pool };
    try {
        const p = await getPool();
        const r = await p.request().query('SELECT 1');
        status.db = 'connected';
    } catch (e) {
        status.db = 'error: ' + e.message;
    }
    res.json(status);
});

app.post('/api/reset-pool', async (req, res) => {
    await resetPool();
    logger.system('连接池已手动重置', 'WARN');
    res.json({ ok: true });
});

// ===== 日志查询 API =====
// 列出可用日志文件
app.get('/api/logs/files', (req, res) => {
    try {
        const files = logger.listFiles();
        res.json(files);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// 查询日志
app.get('/api/logs', (req, res) => {
    try {
        const { type, date, search, limit } = req.query;
        const results = logger.query(type || 'all', date, search, parseInt(limit) || 200);
        res.json(results);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// 日志统计
app.get('/api/logs/stats', (req, res) => {
    try {
        const stats = logger.getStats();
        const dailyStats = logger.getDailyStats(req.query.date);
        res.json({ ...stats, daily: dailyStats });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// ===== 中间表工作区 API =====
// 中间表列元数据（按中心+分组）
const INTERMEDIATE_COLUMNS = {
    mfg: {
        label: '生产中心',
        groups: [
            { id: 'mat', label: '材料成本', columns: [
                { key: 'mat_prod_issue', label: '生产工单领料' },
                { key: 'mat_prod_residual_issue', label: '生产残项工单领料' },
                { key: 'mat_prod_supply_issue', label: '生产补料工单' },
                { key: 'mat_prod_other_residual', label: '其他出库-残项领料单…' },
                { key: 'mat_prod_return', label: '生产工单退料' },
                { key: 'mat_prod_residual_return', label: '生产残项工单退料' },
                { key: 'mat_prod_supply_return', label: '生产补料工单退料' },
                { key: 'mat_mfg_dept_return', label: '厂内部门退料' },
            ]},
            { id: 'lab', label: '人工成本', columns: [
                { key: 'lab_prod_hours', label: '厂内生产工时', type: 'hours' },
                { key: 'lab_prod_direct', label: '厂内生产直接人工' },
                { key: 'lab_prod_indirect', label: '厂内生产间接人工' },
                { key: 'lab_prod_other_indirect', label: '厂内其他部门间接人工' },
                { key: 'lab_prod_outsource_direct', label: '厂内生产外协/直接归集' },
                { key: 'lab_prod_outsource_alloc', label: '厂内生产外协-分摊' },
                { key: 'lab_prod_outsource_pick', label: '厂内生产外协领料' },
                { key: 'lab_prod_outsource_pick_alloc', label: '厂内生产外协领料分摊' },
            ]},
            { id: 'oh', label: '制造费用', columns: [
                { key: 'oh_prod_packaging', label: '包装' },
                { key: 'oh_prod_packaging_alloc', label: '包装-分摊' },
                { key: 'oh_prod_depreciation', label: '折旧' },
                { key: 'oh_prod_power', label: '动力' },
                { key: 'oh_prod_welfare', label: '厂内福利费' },
                { key: 'oh_prod_travel_direct', label: '厂内差旅-直接归集' },
                { key: 'oh_prod_travel_alloc', label: '厂内差旅费分摊' },
                { key: 'oh_prod_repair_direct', label: '厂内修理-直接归集' },
                { key: 'oh_prod_repair', label: '厂内修理费' },
                { key: 'oh_prod_material_consumption', label: '厂内物料消耗（无项目号）' },
                { key: 'oh_prod_rental', label: '厂内租赁费' },
                { key: 'oh_prod_office', label: '厂内办公费' },
                { key: 'oh_prod_labor_protection', label: '厂内劳保费' },
                { key: 'oh_prod_other', label: '厂内-其他' },
                { key: 'oh_prod_transport_direct', label: '运输费直接归集' },
                { key: 'oh_prod_transport_alloc', label: '运输费-分摊' },
            ]},
        ]
    },
    sales: {
        label: '售后中心',
        groups: [
            { id: 'mat', label: '材料成本', columns: [
                { key: 'mat_cs_task', label: '客服任务单' },
                { key: 'mat_cs_supply', label: '客服补料工单' },
                { key: 'mat_as_issue', label: '其他出库-售后领料' },
                { key: 'mat_as_dept_issue', label: '售后部门领料-其他出库…' },
                { key: 'mat_cs_task_return', label: '客服任务单退料' },
                { key: 'mat_cs_supply_return', label: '客服补料工单退料' },
                { key: 'mat_cs_dept_return', label: '客服部门退料-售后' },
                { key: 'mat_mfg_dept_return', label: '厂内部门退料' },
            ]},
            { id: 'lab', label: '人工成本', columns: [
                { key: 'lab_as_hours', label: '售后工时', type: 'hours' },
                { key: 'lab_as_labor', label: '售后人工' },
                { key: 'lab_as_outsource_direct', label: '售后外协-直接归集' },
                { key: 'lab_as_outsource_alloc', label: '售后外协-分摊' },
                { key: 'lab_as_outsource_pick', label: '售后外协领料' },
                { key: 'lab_as_outsource_pick_alloc', label: '售后外协领料分摊' },
            ]},
            { id: 'oh', label: '制造费用', columns: [
                { key: 'oh_as_welfare', label: '售后福利' },
                { key: 'oh_as_travel_direct', label: '售后差旅直接归集' },
                { key: 'oh_as_travel_alloc', label: '售后差旅-分摊' },
                { key: 'oh_as_repair_direct', label: '售后修理费直接归集' },
                { key: 'oh_as_repair_alloc', label: '售后修理费分摊' },
                { key: 'oh_as_rental', label: '售后租赁' },
                { key: 'oh_as_office', label: '售后办公费' },
                { key: 'oh_as_express', label: '售后快递费' },
                { key: 'oh_as_labor_protection', label: '售后劳保' },
                { key: 'oh_as_tech_service', label: '售后技术服务' },
                { key: 'oh_as_other', label: '售后其他' },
            ]},
        ]
    },
    rd: {
        label: '研发中心',
        groups: [
            { id: 'mat', label: '材料成本', columns: [
                { key: 'mat_rd_dept_issue', label: '研发部门领料-其他出库-其他直接到线号' },
                { key: 'mat_rd_return', label: '研发部门-其他直接到线号退料' },
                { key: 'mat_mfg_dept_return', label: '厂内部门退料' },
            ]},
            { id: 'lab', label: '人工成本', columns: [
                { key: 'lab_rd_mech_hours', label: '机械工时', type: 'hours' },
                { key: 'lab_rd_elec_hours', label: '电气工时', type: 'hours' },
                { key: 'lab_rd_mech_labor', label: '机械人工' },
                { key: 'lab_rd_elec_labor', label: '电气人工' },
                { key: 'lab_rd_mech_outsource', label: '研发外协机械' },
                { key: 'lab_rd_mech_outsource_alloc', label: '研发外协机械分摊' },
                { key: 'lab_rd_mech_outsource_pick', label: '研发外协机械领料' },
                { key: 'lab_rd_mech_outsource_pick_alloc', label: '研发外协机械领料分摊' },
                { key: 'lab_rd_elec_outsource', label: '研发外协电气' },
                { key: 'lab_rd_elec_outsource_alloc', label: '研发外协电气分摊' },
                { key: 'lab_rd_elec_outsource_pick', label: '研发外协电气领料' },
                { key: 'lab_rd_elec_outsource_pick_alloc', label: '研发外协电气领料分摊' },
            ]},
            { id: 'oh', label: '制造费用', columns: [
                { key: 'oh_rd_mech_welfare', label: '机械福利费' },
                { key: 'oh_rd_elec_welfare', label: '电气福利费' },
                { key: 'oh_rd_mech_travel_direct', label: '机械差旅费直接归集' },
                { key: 'oh_rd_elec_travel_direct', label: '电气差旅费直接归集' },
                { key: 'oh_rd_mech_travel_alloc', label: '机械差旅费分摊' },
                { key: 'oh_rd_elec_travel_alloc', label: '电气差旅费分摊' },
                { key: 'oh_rd_mech_rental', label: '机械租赁费' },
                { key: 'oh_rd_elec_rental', label: '电气租赁费' },
                { key: 'oh_rd_mech_tech_service_direct', label: '机械技术服务费直接归集' },
                { key: 'oh_rd_mech_tech_service', label: '机械技术服务费' },
                { key: 'oh_rd_elec_tech_service_direct', label: '电气技术服务费直接归集' },
                { key: 'oh_rd_elec_tech_service', label: '电气技术服务费' },
            ]},
        ]
    }
};

// 中间表名映射
const INTERMEDIATE_TABLE = { mfg: 'intermediate_mfg', sales: 'intermediate_sales', rd: 'intermediate_rd' };

// V0.179: 获取中间表有数据的期间列表
app.get('/api/intermediate/periods', async (req, res) => {
    try {
        const p = await getPool();
        const result = await p.request().query(`
            SELECT DISTINCT period FROM (
                SELECT DISTINCT period FROM intermediate_mfg WHERE period IS NOT NULL
                UNION
                SELECT DISTINCT period FROM intermediate_sales WHERE period IS NOT NULL
                UNION
                SELECT DISTINCT period FROM intermediate_rd WHERE period IS NOT NULL
            ) t ORDER BY period DESC
        `);
        res.json({ periods: result.recordset.map(r => r.period) });
    } catch(e) {
        res.status(500).json({ error: e.message });
    }
});

// 获取中间表列元数据
app.get('/api/intermediate/columns', (req, res) => {
    const center = req.query.center || 'mfg';
    const meta = INTERMEDIATE_COLUMNS[center];
    if (!meta) return res.status(400).json({ error: '无效的中心: ' + center });
    res.json(meta);
});

// 查询中间表数据
app.get('/api/intermediate', async (req, res) => {
    try {
        const p = await getPool();
        const center = req.query.center || 'mfg';
        // V0.165: 自动检测最新有数据的期间，替代硬编码 202603
        let period = req.query.period;
        if (!period) {
            const ymRes = await p.request().query(
                'SELECT TOP 1 period FROM intermediate_mfg WHERE period IS NOT NULL ORDER BY period DESC'
            );
            period = ymRes.recordset[0] ? ymRes.recordset[0].period : '202604';
        }
        const tbl = INTERMEDIATE_TABLE[center];
        if (!tbl) return res.status(400).json({ error: '无效的中心: ' + center });
        // SELECT * 保证返回所有明细列（70项）+ 汇总列，前端按 INTERMEDIATE_COLUMNS 元数据动态渲染
        // V0.95: 只显示项目信息表中存在的项目
        const sqlStr = `SELECT t.* FROM ${tbl} t INNER JOIN materials m ON t.material_code = m.material_code WHERE t.period = @p ORDER BY t.material_code`;
        const r = await p.request().input('p', sql.VarChar(6), period).query(sqlStr);
        res.json({ center, period, rows: r.recordset });
    } catch (e) {
        logger.error('api:intermediate', e, { url: req.url });
        res.status(500).json({ error: e.message });
    }
});

// ============ 中间表导出 API ============
// exportType: all | material | labor | overhead
app.get('/api/intermediate/export', async (req, res) => {
    try {
        var p = await getPool();
        var exportType = req.query.exportType || 'all';
        // V0.165: 自动检测最新期间
        var period = req.query.period;
        if (!period) {
            const ymRes = await p.request().query(
                'SELECT TOP 1 period FROM intermediate_mfg ORDER BY period DESC'
            );
            period = ymRes.recordset[0] ? ymRes.recordset[0].period : '202604';
        }

        var CENTERS = [
            { key: 'mfg', label: '生产中心', table: 'intermediate_mfg' },
            { key: 'sales', label: '售后中心', table: 'intermediate_sales' },
            { key: 'rd', label: '研发中心', table: 'intermediate_rd' }
        ];

        var wb = XLSX.utils.book_new();

        for (var ci = 0; ci < CENTERS.length; ci++) {
            var c = CENTERS[ci];
            var result = await p.request()
                .input('p', sql.VarChar(6), period)
                .query('SELECT * FROM ' + c.table + ' WHERE period = @p ORDER BY material_code');
            var data = result.recordset;
            if (data.length === 0) continue;

            var allKeys = Object.keys(data[0]);
            var metaKeys = ['id', 'period', 'material_code', 'material_name', 'created_at', 'updated_at'];
            var dataCols;
            if (exportType === 'all') {
                dataCols = allKeys.filter(function(k) { return metaKeys.indexOf(k) < 0; });
            } else {
                var prefix = exportType === 'material' ? 'mat_' : exportType === 'labor' ? 'lab_' : 'oh_';
                dataCols = allKeys.filter(function(k) { return k.indexOf(prefix) === 0; });
            }
            if (dataCols.length === 0) continue;

            // Chinese label map from INTERMEDIATE_COLUMNS
            var labelMap = {};
            var centerMeta = INTERMEDIATE_COLUMNS[c.key];
            if (centerMeta && centerMeta.groups) {
                centerMeta.groups.forEach(function(g) {
                    g.columns.forEach(function(col) { labelMap[col.key] = col.label; });
                });
            }

            var headers = ['项目编码', '项目名称'];
            dataCols.forEach(function(k) { headers.push(labelMap[k] || k); });
            var sheetData = [headers];

            data.forEach(function(row) {
                var vals = [row.material_code, row.material_name || ''];
                dataCols.forEach(function(k) {
                    vals.push(row[k] != null ? row[k] : '');
                });
                sheetData.push(vals);
            });

            var ws = XLSX.utils.aoa_to_sheet(sheetData);
            var colWidths = [{ wch: 16 }, { wch: 22 }];
            dataCols.forEach(function(k) {
                var label = labelMap[k] || k;
                colWidths.push({ wch: Math.max(String(label).length * 2.2, 10) });
            });
            ws['!cols'] = colWidths;
            ws['!freeze'] = { xSplit: 0, ySplit: 1 };

            XLSX.utils.book_append_sheet(wb, ws, c.label);
        }

        var buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
        var typeLabels = { all: '全部', material: '材料成本', labor: '人工成本', overhead: '制造费用' };
        var typeLabel = typeLabels[exportType] || exportType;
        var filename = encodeURIComponent('中间表_' + typeLabel + '_' + new Date().toISOString().slice(0,10) + '.xlsx');
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', 'attachment; filename*=UTF-8\'\'' + filename);
        res.send(buf);
        logger.audit('intermediate-export', { type: exportType, period: period });
    } catch (e) {
        logger.error('api:intermediate/export', e);
        res.status(500).json({ error: e.message });
    }
});

// ============ 校验规则编辑器 API ============

// 获取所有标准表清单（用于左侧列表）
app.get('/api/rules/tables', async (req, res) => {
    try {
        const p = await getPool();
        const tables = await engineSchema.listTablesWithOrder(p);
        res.json(tables);
    } catch (e) {
        logger.error('api:rules/tables', e);
        res.status(500).json({ error: e.message });
    }
});

// 获取单张标准表的列定义
app.get('/api/rules/schema/:table', async (req, res) => {
    try {
        const p = await getPool();
        const schema = await engineSchema.getSchema(p, req.params.table);
        res.json(schema);
    } catch (e) {
        logger.error('api:rules/schema', e);
        res.status(500).json({ error: e.message });
    }
});

// 批量更新列定义
app.put('/api/rules/schema/:table', async (req, res) => {
    try {
        const p = await getPool();
        const { columns } = req.body;
        if (!columns || !Array.isArray(columns)) {
            return res.status(400).json({ error: '缺少 columns 数组' });
        }
        const result = await engineSchema.saveSchema(p, req.params.table, columns);
        logger.audit('rules-save', '更新校验规则: ' + req.params.table + ' (' + columns.length + '列)');
        res.json(result);
    } catch (e) {
        logger.error('api:rules/schema-save', e);
        res.status(500).json({ error: e.message });
    }
});

// ===== 全局校验规则 =====
const GLOBAL_RULES_FILE = path.join(__dirname, 'data', 'global-rules.json');

function readGlobalRules() {
    try {
        if (fs.existsSync(GLOBAL_RULES_FILE)) {
            const raw = fs.readFileSync(GLOBAL_RULES_FILE, 'utf-8');
            return JSON.parse(raw);
        }
    } catch (e) {
        logger.error('global-rules:read', e);
    }
    return { version: '1.0', updated_at: null, rules: [] };
}

function writeGlobalRules(data) {
    data.updated_at = new Date().toISOString();
    fs.writeFileSync(GLOBAL_RULES_FILE, JSON.stringify(data, null, 2), 'utf-8');
}

app.get('/api/rules/global', (req, res) => {
    try {
        const data = readGlobalRules();
        res.json(data);
    } catch (e) {
        logger.error('api:rules/global', e);
        res.status(500).json({ error: e.message });
    }
});

app.put('/api/rules/global', (req, res) => {
    try {
        const { rules } = req.body;
        if (!Array.isArray(rules)) {
            return res.status(400).json({ error: 'rules 必须是数组' });
        }
        const old = readGlobalRules();
        const data = { version: old.version || '1.0', rules };
        writeGlobalRules(data);
        logger.audit('global-rules:save', '保存全局规则 (' + rules.length + '条)');
        res.json({ success: true, count: rules.length });
    } catch (e) {
        logger.error('api:global-rules-save', e);
        res.status(500).json({ error: e.message });
    }
});

// ===== 规则验证 API =====
app.post('/api/rules/validate', (req, res) => {
    try {
        const { rule } = req.body;
        if (!rule || !rule.rule_type) {
            return res.status(400).json({ valid: false, errors: ['缺少规则类型'] });
        }
        const errors = [];
        const warnings = [];

        if (!rule.name || !rule.name.trim()) errors.push('规则名称不能为空');
        if (!rule.field_name || !rule.field_name.trim()) errors.push('应用字段不能为空');

        switch (rule.rule_type) {
            case 'regex':
                if (!rule.rule_value || !rule.rule_value.trim()) {
                    errors.push('正则表达式不能为空');
                } else {
                    try {
                        let p = rule.rule_value.trim(), f = '';
                        let m = p.match(/^\/(.+?)\/([gimsuy]*)$/);
                        if (m) { p = m[1]; f = m[2]; }
                        new RegExp(p, f);
                    } catch (e) { errors.push('正则语法错误: ' + e.message); }
                }
                break;
            case 'foreign_key':
                if (!rule.ref_table) errors.push('需指定参照表(ref_table)');
                if (!rule.ref_column) errors.push('需指定参照列(ref_column)');
                if (rule.ref_table) {
                    try {
                        let tables = JSON.parse(require('fs').readFileSync(require('path').join(__dirname,'data','standard_table_schema.json'),'utf-8'));
                        if (!tables.some(t=>t.table_name===rule.ref_table)) warnings.push('参照表未在标准表中找到');
                    } catch(_) { warnings.push('无法验证参照表'); }
                }
                break;
            case 'range':
                if (rule.rule_value) {
                    let parts = rule.rule_value.split(',');
                    let mn = parseFloat(parts[0]), mx = parseFloat(parts[1]);
                    if (isNaN(mn) && isNaN(mx)) errors.push('范围格式应为 最小值,最大值');
                    else if (!isNaN(mn) && !isNaN(mx) && mn > mx) errors.push('最小值不能大于最大值');
                } else errors.push('范围值不能为空');
                break;
            case 'required': break;
            default: warnings.push('未知规则类型: ' + rule.rule_type);
        }

        res.json({ valid: errors.length === 0, errors, warnings });
    } catch (e) {
        logger.error('api:rules/validate', e);
        res.status(500).json({ valid: false, errors: ['服务器错误: ' + e.message] });
    }
});

app.post('/api/rules/test-regex', (req, res) => {
    try {
        const { pattern, testValues } = req.body;
        if (!pattern) return res.status(400).json({ error: '正则不能为空' });
        let p = pattern.trim(), f = '';
        let m = p.match(/^\/(.+?)\/([gimsuy]*)$/);
        if (m) { p = m[1]; f = m[2]; }
        let regex;
        try { regex = new RegExp(p, f); } catch (e) {
            return res.json({ valid: false, error: '正则语法错误: ' + e.message, results: [] });
        }
        let vals = testValues || [];
        let results = vals.map(v => ({ value: String(v), matched: regex.test(String(v)) }));
        res.json({ valid: true, compiled: '/' + p + '/' + f, results });
    } catch (e) {
        logger.error('api:test-regex', e);
        res.status(500).json({ error: e.message });
    }
});


// ==================== 清洗规则 API ====================

// 读取清洗规则配置
app.get('/api/rules/cleaning', (req, res) => {
    try {
        const fs = require('fs');
        const path = require('path');
        const filePath = path.join(__dirname, 'data', 'cleaning-rules.json');
        if (!fs.existsSync(filePath)) {
            return res.json({ version: '1.0', rules: [] });
        }
        const data = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
        res.json(data);
    } catch (e) {
        logger.error('api:cleaning-rules', e);
        res.status(500).json({ error: e.message });
    }
});

// 保存清洗规则配置
app.put('/api/rules/cleaning', (req, res) => {
    try {
        const fs = require('fs');
        const path = require('path');
        const filePath = path.join(__dirname, 'data', 'cleaning-rules.json');
        const data = { version: '1.0', updated_at: new Date().toISOString(), rules: req.body.rules || [] };
        fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
        res.json({ success: true, count: data.rules.length });
    } catch (e) {
        logger.error('api:cleaning-rules-save', e);
        res.status(500).json({ error: e.message });
    }
});

// 获取清洗管道元数据（含当前 materials 缓存统计）
app.get('/api/rules/cleaning/pipeline', async (req, res) => {
    try {
        const p = await getPool();
        const cache = await projectCodeCleaner.loadMaterialsCache(p);
        const stats = {
            total_materials: cache.byCode.size,
            total_fixed_codes: cache.byFixed.size,
            total_number_index: cache.byNumber.size
        };
        const fs = require('fs');
        const path = require('path');
        const filePath = path.join(__dirname, 'data', 'cleaning-rules.json');
        let config = { version: '1.0', rules: [] };
        if (fs.existsSync(filePath)) {
            config = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
        }
        res.json({ config, stats });
    } catch (e) {
        logger.error('api:cleaning-pipeline', e);
        res.status(500).json({ error: e.message });
    }
});

// 测试编码清洗管道
app.post('/api/rules/cleaning/test', async (req, res) => {
    try {
        const { codes } = req.body;
        if (!codes || !Array.isArray(codes) || codes.length === 0) {
            return res.status(400).json({ error: '缺少 codes 数组' });
        }
        const p = await getPool();
        const cache = await projectCodeCleaner.loadMaterialsCache(p);
        const results = codes.map(rawCode => {
            const result = projectCodeCleaner.normalizeProjectCode(cache, rawCode);
            const fixed = projectCodeCleaner.extractFixedCode(rawCode);
            return {
                input: String(rawCode || '').trim(),
                output: result.code || null,
                method: result.method || 'unknown',
                error: result.error || null,
                skipped: result.skipped || false,
                fixed_code: result.fixed_code || fixed || null
            };
        });
        const summary = {
            total: results.length,
            matched: results.filter(r => r.output && !r.error).length,
            skipped: results.filter(r => r.skipped).length,
            unmatched: results.filter(r => r.error && !r.filtered).length,
            filtered: results.filter(r => r.error && r.filtered).length
        };
        res.json({ success: true, summary, results });
    } catch (e) {
        logger.error('api:cleaning-test', e);
        res.status(500).json({ error: e.message });
    }
});


// ========== V0.59: 列级校验规则 API ==========
app.get('/api/column-rules/:table', async (req, res) => {
    try {
        const p = await getPool();
        const r = await p.request()
            .input('t', sql.NVarChar, req.params.table)
            .query('SELECT * FROM standard_column_rules WHERE table_name = @t ORDER BY column_name');
        res.json({ success: true, rules: r.recordset });
    } catch (e) {
        logger.error('api:column-rules/get', e);
        res.status(500).json({ error: e.message });
    }
});

app.put('/api/column-rules/:table', async (req, res) => {
    try {
        const p = await getPool();
        const { rules } = req.body;
        if (!rules || !Array.isArray(rules)) {
            return res.status(400).json({ error: '缺少 rules 数组' });
        }
        for (const rule of rules) {
            await p.request()
                .input('t', sql.NVarChar, req.params.table)
                .input('c', sql.NVarChar, rule.column_name)
                .input('inc', sql.Bit, rule.include_in_calc ? 1 : 0)
                .input('req', sql.NVarChar(sql.MAX), rule.validation_requirement || null)
                .input('f', sql.NVarChar(sql.MAX), rule.calc_formula || null)
                .input('en', sql.Bit, rule.rule_enabled ? 1 : 0)
                .input('s', sql.NVarChar, rule.severity || 'warning')
                .query(`
                    UPDATE standard_column_rules
                    SET include_in_calc=@inc, validation_requirement=@req,
                        calc_formula=@f, rule_enabled=@en,
                        severity=@s, updated_at=GETDATE()
                    WHERE table_name=@t AND column_name=@c
                `);
        }
        logger.audit('column-rules:save', '保存列规则: ' + req.params.table + ' (' + rules.length + '列)');
        res.json({ success: true, count: rules.length });
    } catch (e) {
        logger.error('api:column-rules/put', e);
        res.status(500).json({ error: e.message });
    }
});


// ========== 条件校验规则 CRUD (V0.85 补充) ==========
app.get('/api/conditional-rules', async (req, res) => {
    try {
        const p = await getPool();
        const tn = req.query.table || '';
        let query = 'SELECT * FROM standard_conditional_rules';
        if (tn) { query += ' WHERE table_name=@tn'; }
        query += ' ORDER BY id';
        const r = await p.request().input('tn', sql.NVarChar(200), tn).query(query);
        res.json(r.recordset);
    } catch (e) {
        logger.error('api:conditional-rules/get', e);
        res.status(500).json({ error: e.message });
    }
});

app.post('/api/conditional-rules', async (req, res) => {
    try {
        const p = await getPool();
        const { table_name, condition_column, condition_value, target_column, allowed_values, level, description, enabled } = req.body;
        if (!table_name) return res.status(400).json({ error: '缺少 table_name' });
        const r = await p.request()
            .input('tn', sql.NVarChar(200), table_name)
            .input('cc', sql.NVarChar(200), condition_column || '')
            .input('cv', sql.NVarChar(500), condition_value || '')
            .input('tc', sql.NVarChar(200), target_column || '')
            .input('av', sql.NVarChar(sql.MAX), allowed_values || '')
            .input('lv', sql.NVarChar(50), level || 'block')
            .input('desc', sql.NVarChar(sql.MAX), description || '')
            .input('en', sql.Bit, enabled ? 1 : 0)
            .query('INSERT INTO standard_conditional_rules (table_name,condition_column,condition_value,target_column,allowed_values,level,description,enabled) OUTPUT INSERTED.id VALUES (@tn,@cc,@cv,@tc,@av,@lv,@desc,@en)');
        res.json({ success: true, id: r.recordset[0].id });
    } catch (e) {
        logger.error('api:conditional-rules/post', e);
        res.status(500).json({ error: e.message });
    }
});

app.put('/api/conditional-rules/:id', async (req, res) => {
    try {
        const p = await getPool();
        const id = parseInt(req.params.id);
        if (isNaN(id)) return res.status(400).json({ error: '无效的ID' });
        const updates = req.body;
        if (!updates || Object.keys(updates).length === 0) return res.status(400).json({ error: '无更新字段' });
        const sets = [];
        const req2 = p.request().input('id', sql.Int, id);
        for (const [k, v] of Object.entries(updates)) {
            const safe = k.replace(/[^a-zA-Z_]/g, '');
            const allowed = ['table_name','condition_column','condition_value','target_column','allowed_values','level','description','enabled'];
            if (!allowed.includes(safe)) continue;
            sets.push(safe + '=@' + safe);
            if (safe === 'enabled') req2.input(safe, sql.Bit, v ? 1 : 0);
            else if (safe === 'allowed_values' || safe === 'description') req2.input(safe, sql.NVarChar(sql.MAX), v || '');
            else if (safe === 'condition_value') req2.input(safe, sql.NVarChar(500), v || '');
            else req2.input(safe, sql.NVarChar(200), v || '');
        }
        if (sets.length === 0) return res.status(400).json({ error: '无有效更新字段' });
        await req2.query('UPDATE standard_conditional_rules SET ' + sets.join(',') + ' WHERE id=@id');
        res.json({ success: true });
    } catch (e) {
        logger.error('api:conditional-rules/put', e);
        res.status(500).json({ error: e.message });
    }
});

app.delete('/api/conditional-rules/:id', async (req, res) => {
    try {
        const p = await getPool();
        const id = parseInt(req.params.id);
        if (isNaN(id)) return res.status(400).json({ error: '无效的ID' });
        await p.request().input('id', sql.Int, id).query('DELETE FROM standard_conditional_rules WHERE id=@id');
        res.json({ success: true });
    } catch (e) {
        logger.error('api:conditional-rules/delete', e);
        res.status(500).json({ error: e.message });
    }
});


// ========== V0.59: 标准表 API ==========
app.get('/api/standard-tables', async (req, res) => {
    try {
        const p = await getPool();
        const tables = await engineSchema.listTables(p);
        const result = [];
        for (const t of tables) {
            const rows = await engineSchema.getSchema(p, t.table_name);
            const cols = (rows || []).map(r => ({
                column_name: r.column_name,
                column_type: r.column_type || '',
                is_required: r.is_required === true || r.is_required === 1,
                include_in_calc: Boolean(r.include_in_calc),
                display_order: r.display_order || 0,
                description: r.description || '',
            }));
            result.push({
                table_name: t.table_name,
                display_name: t.display_name || t.table_name,
                module: t.module || '',
                columns: cols,
            });
        }
        res.json({ success: true, data: { tables: result } });
    } catch (e) {
        logger.error('api:standard-tables', e);
        res.status(500).json({ error: e.message });
    }
});

// ========== V0.59: 中间表列清单 API ==========
app.get('/api/intermediate-columns/all', async (req, res) => {
    try {
        const p = await getPool();
        const tables = ['intermediate_mfg', 'intermediate_sales', 'intermediate_rd'];
        const result = { mfg: [], sales: [], rd: [] };
        const keys = ['mfg', 'sales', 'rd'];
        for (let i = 0; i < tables.length; i++) {
            const r = await p.request()
                .input('t', sql.NVarChar, tables[i])
                .query('SELECT COLUMN_NAME AS column_name, DATA_TYPE AS data_type FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = @t ORDER BY ORDINAL_POSITION');
            result[keys[i]] = r.recordset;
        }
        res.json({ success: true, data: result });
    } catch (e) {
        logger.error('api:intermediate-columns/all', e);
        res.status(500).json({ error: e.message });
    }
});
// ========== V0.59: 中间表列级关系规则 API ==========
app.get('/api/intermediate-rules/:table', async (req, res) => {
    try {
        const p = await getPool();
        const r = await p.request()
            .input('t', sql.NVarChar, req.params.table)
            .query('SELECT * FROM intermediate_column_rules WHERE intermediate_table = @t ORDER BY column_name');
        const rules = r.recordset.map(rule => { try { if (rule.source_tables && typeof rule.source_tables === "string") rule.source_tables = JSON.parse(rule.source_tables); } catch(e) {} return rule; });
        res.json({ success: true, rules });
    } catch (e) {
        logger.error('api:intermediate-rules/get', e);
        res.status(500).json({ error: e.message });
    }
});

app.put('/api/intermediate-rules/:table', async (req, res) => {
    try {
        const p = await getPool();
        const { rules } = req.body;
        if (!rules || !Array.isArray(rules)) {
            return res.status(400).json({ error: '缺少 rules 数组' });
        }
        for (const rule of rules) {
            await p.request()
                .input('t', sql.NVarChar, req.params.table)
                .input('c', sql.NVarChar, rule.column_name)
                .input('src', sql.NVarChar(sql.MAX), typeof rule.source_tables === 'string' ? rule.source_tables : JSON.stringify(rule.source_tables || []))
                .input('f', sql.NVarChar(sql.MAX), rule.calc_formula || null)
                .input('desc', sql.NVarChar(sql.MAX), rule.rule_description || null)
                .input('en', sql.Bit, rule.rule_enabled ? 1 : 0)
                .input('s', sql.NVarChar, rule.severity || 'warning')
                .query(`
                    MERGE intermediate_column_rules AS target
                    USING (SELECT @t AS intermediate_table, @c AS column_name) AS source
                    ON target.intermediate_table = source.intermediate_table
                       AND target.column_name = source.column_name
                    WHEN MATCHED THEN UPDATE SET
                        source_tables=@src, calc_formula=@f,
                        rule_description=@desc, rule_enabled=@en,
                        severity=@s, updated_at=GETDATE()
                    WHEN NOT MATCHED THEN INSERT
                        (intermediate_table, column_name, source_tables, calc_formula,
                         rule_description, rule_enabled, severity, created_at, updated_at)
                    VALUES
                        (@t, @c, @src, @f, @desc, @en, @s, GETDATE(), GETDATE())
                    ;
                `);
        }
        logger.audit('intermediate-rules:save', '保存中间表列规则: ' + req.params.table + ' (' + rules.length + '列)');
        res.json({ success: true, count: rules.length });
    } catch (e) {
        logger.error('api:intermediate-rules/put', e);
        res.status(500).json({ error: e.message });
    }
});

// ===== 项目信息管理 API =====

// 列表/搜索/分页
app.get('/api/projects', async (req, res) => {
    try {
        const p = await getPool();
        const page = parseInt(req.query.page) || 1;
        const limit = parseInt(req.query.limit) || 50;
        const offset = (page - 1) * limit;
        const search = req.query.search || '';
        const filterDept = req.query.department || '';
        const filterStatus = req.query.project_status || '';
        const filterPrefix = req.query.prefix || '';

        let where = [];
        if (search) {
            const s = search.replace(/'/g, "''");
            where.push("(m.material_code LIKE '%" + s + "%' COLLATE Chinese_PRC_CI_AS OR m.material_name LIKE N'%" + s + "%' COLLATE Chinese_PRC_CI_AS OR m.fixed_code LIKE '%" + s + "%')");
        }
        if (filterDept) where.push("m.department = N'" + filterDept.replace(/'/g, "''") + "'");
        if (filterStatus) where.push("m.project_status = N'" + filterStatus.replace(/'/g, "''") + "'");
        if (filterPrefix) where.push("m.material_code LIKE '" + filterPrefix.replace(/'/g, "''") + "%'");

        const whereSQL = where.length > 0 ? 'WHERE ' + where.join(' AND ') : '';

        const countResult = await p.request().query('SELECT COUNT(*) AS total FROM materials m ' + whereSQL);
        const total = countResult.recordset[0].total;

        const queryText = 'SELECT m.material_code, m.material_name, m.fixed_code, m.department, m.project_status, m.start_date, m.end_date, m.description, m.responsibility_person, m.close_person, m.close_date, m.close_note, m.order_amount, m.updated_at, (SELECT COUNT(*) FROM cost_summary_v2 cs WHERE cs.material_code = m.material_code AND cs.cost_total > 0) AS cost_count FROM materials m ' + whereSQL + ' ORDER BY m.material_code OFFSET ' + offset + ' ROWS FETCH NEXT ' + limit + ' ROWS ONLY';
        const data = await p.request().query(queryText);

        res.json({ total, page, limit, data: data.recordset });
    } catch (e) {
        logger.error('api-projects', e);
        res.status(500).json({ error: e.message });
    }
});

// 获取筛选选项（部门、状态、前缀列表）
app.get('/api/projects/filters', async (req, res) => {
    try {
        const p = await getPool();
        const depts = await p.request().query('SELECT DISTINCT department FROM materials WHERE department IS NOT NULL ORDER BY department');
        const statuses = await p.request().query('SELECT DISTINCT project_status FROM materials WHERE project_status IS NOT NULL ORDER BY project_status');
        const prefixes = await p.request().query("SELECT DISTINCT CASE WHEN material_code LIKE 'K___%' THEN LEFT(material_code, 3) WHEN material_code LIKE 'K__%' THEN LEFT(material_code, 2) ELSE LEFT(material_code, PATINDEX('%[0-9]%', material_code) - 1) END AS prefix FROM materials WHERE material_code IS NOT NULL ORDER BY prefix");
        res.json({
            departments: depts.recordset.map(r => r.department),
            statuses: statuses.recordset.map(r => r.project_status),
            prefixes: prefixes.recordset.map(r => r.prefix).filter(Boolean)
        });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});
// ==================== 项目信息 — 模板下载 ====================
// ==================== 项目信息 — 模板下载 ====================
app.get('/api/projects/template', async (req, res) => {
    try {
        const XLSX = require('xlsx');
        const wb = XLSX.utils.book_new();
        const header = ['项目编号', '项目名称', '项目描述', '责任部门', '结案状态', '开始日期', '截止日期', '责任人员', '结案人员', '结案日期', '结案说明'];
        const ws = XLSX.utils.aoa_to_sheet([header]);
        // Set column widths
        ws['!cols'] = header.map(h => ({ wch: h === '项目名称' ? 30 : h === '项目描述' || h === '结案说明' ? 25 : 15 }));
        XLSX.utils.book_append_sheet(wb, ws, '项目信息模板');
        const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        const fileName = encodeURIComponent('项目信息导入模板.xlsx');
        res.setHeader('Content-Disposition', 'attachment; filename*=UTF-8\'\'' + fileName);
        res.send(buf);
    } catch (e) {
        logger.error('api-project-template', e);
        res.status(500).json({ error: e.message });
    }
});

// ==================== 项目信息 — 数据导出 ====================
app.get('/api/projects/export', async (req, res) => {
    try {
        const p = await getPool();
        const XLSX = require('xlsx');
        const data = await p.request().query('SELECT material_code, material_name, description, department, project_status, start_date, end_date, responsibility_person, close_person, close_date, close_note FROM materials ORDER BY material_code');
        const wb = XLSX.utils.book_new();
        const header = ['项目编号', '项目名称', '项目描述', '责任部门', '结案状态', '开始日期', '截止日期', '责任人员', '结案人员', '结案日期', '结案说明'];
        const rows = data.recordset.map(r => [
            r.material_code, r.material_name, r.description || '',
            r.department || '', r.project_status || '',
            r.start_date ? new Date(r.start_date).toISOString().slice(0,10) : '',
            r.end_date ? new Date(r.end_date).toISOString().slice(0,10) : '',
            r.responsibility_person || '', r.close_person || '',
            r.close_date ? new Date(r.close_date).toISOString().slice(0,10) : '',
            r.close_note || ''
        ]);
        const ws = XLSX.utils.aoa_to_sheet([header, ...rows]);
        ws['!cols'] = header.map(h => ({ wch: h === '项目名称' ? 35 : h === '项目描述' || h === '结案说明' ? 25 : 16 }));
        XLSX.utils.book_append_sheet(wb, ws, '项目信息');
        const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        const fileName = encodeURIComponent('项目信息导出.xlsx');
        res.setHeader('Content-Disposition', 'attachment; filename*=UTF-8\'\'' + fileName);
        res.send(buf);
    } catch (e) {
        logger.error('api-project-export', e);
        res.status(500).json({ error: e.message });
    }
});


/************************** 项目信息 — 批量导入 **************************/

// V0.159: Background processing with progress tracking
async function _processProjectImport(taskId, rows) {
    const task = importTasks.get(taskId);
    if (!task) return;
    const p = await getPool();
    let inserted = 0, updated = 0;
    const errors = [];
    for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const code = String(r['项目编号'] || r['material_code'] || '').trim();
        if (!code) continue;
        const name = r['项目名称'] || r['material_name'] || '';
        const autoName = !name ? matchProjectNameByPrefix(code) : null;
        const finalName = name || autoName || '';
        const dept = r['责任部门'] || r['department'] || '';
        const status = r['结案状态'] || r['project_status'] || '';
        const desc = r['项目描述'] || r['description'] || '';
        const startDate = r['开始日期'] || r['start_date'] || null;
        const endDate = r['截止日期'] || r['end_date'] || null;
        const respPerson = r['责任人员'] || r['responsibility_person'] || '';
        const closePerson = r['结案人员'] || r['close_person'] || '';
        const closeDate = r['结案日期'] || r['close_date'] || null;
        const closeNote = r['结案说明'] || r['close_note'] || '';
        const fc = projectCodeCleaner.extractFixedCode(code);
        try {
            const existing = await p.request().input('code', sql.VarChar, code)
                .query('SELECT material_code FROM materials WHERE material_code = @code');
            if (existing.recordset.length > 0) {
                await p.request().input('code', sql.VarChar, code)
                    .input('name', sql.NVarChar, finalName || null)
                    .input('fixed_code', sql.VarChar, fc || null)
                    .input('dept', sql.NVarChar, dept || null)
                    .input('status', sql.NVarChar, status || null)
                    .input('start_date', startDate ? new Date(startDate) : null)
                    .input('end_date', endDate ? new Date(endDate) : null)
                    .input('desc', sql.NVarChar, desc || null)
                    .input('resp_person', sql.NVarChar, respPerson || null)
                    .input('close_person', sql.NVarChar, closePerson || null)
                    .input('close_date', closeDate ? new Date(closeDate) : null)
                    .input('close_note', sql.NVarChar, closeNote || null)
                    .query("UPDATE materials SET material_name=@name, fixed_code=@fixed_code, department=@dept, project_status=@status, start_date=@start_date, end_date=@end_date, description=@desc, responsibility_person=@resp_person, close_person=@close_person, close_date=@close_date, close_note=@close_note, year_month='" + cfg.defaultPeriod + "', updated_at=GETDATE() WHERE material_code=@code");
                updated++;
            } else {
                await p.request().input('code', sql.VarChar, code)
                    .input('name', sql.NVarChar, finalName || null)
                    .input('fixed_code', sql.VarChar, fc || null)
                    .input('dept', sql.NVarChar, dept || null)
                    .input('status', sql.NVarChar, status || null)
                    .input('start_date', startDate ? new Date(startDate) : null)
                    .input('end_date', endDate ? new Date(endDate) : null)
                    .input('desc', sql.NVarChar, desc || null)
                    .input('resp_person', sql.NVarChar, respPerson || null)
                    .input('close_person', sql.NVarChar, closePerson || null)
                    .input('close_date', closeDate ? new Date(closeDate) : null)
                    .input('close_note', sql.NVarChar, closeNote || null)
                    .query("INSERT INTO materials (material_code, material_name, fixed_code, department, project_status, start_date, end_date, description, responsibility_person, close_person, close_date, close_note, year_month, order_amount, updated_at) VALUES (@code, @name, @fixed_code, @dept, @status, @start_date, @end_date, @desc, @resp_person, @close_person, @close_date, @close_note, '" + cfg.defaultPeriod + "', 0, GETDATE())");
                inserted++;
            }
        } catch (e) { errors.push({ row: i + 1, code, error: e.message }); }
        task.processed = i + 1; task.inserted = inserted; task.updated = updated;
        task.errors = errors.slice(-20);
    }
    task.status = 'done'; task.processed = rows.length;
    task.inserted = inserted; task.updated = updated; task.errors = errors;
    projectCodeCleaner.clearMaterialsCache();
    logger.audit('project-import', 'Import done: new=' + inserted + ', updated=' + updated + ', errors=' + errors.length);
}

app.post('/api/projects/import', async (req, res) => {
    try {
        const XLSX = require('xlsx');
        const { file_data } = req.body;
        if (!file_data) return res.status(400).json({ error: 'missing file_data' });
        const buf = Buffer.from(file_data, 'base64');
        const wb = XLSX.read(buf, { type: 'buffer' });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json(ws, { defval: '' });
        if (!rows.length) return res.status(400).json({ error: 'Excel empty' });
        const taskId = 'imp_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6);
        importTasks.set(taskId, { taskId, total: rows.length, processed: 0, inserted: 0, updated: 0, skipped: 0, errors: [], status: 'running', createdAt: Date.now() });
        _processProjectImport(taskId, rows).catch(err => {
            const t = importTasks.get(taskId);
            if (t) { t.status = 'error'; t.error = err.message; }
            logger.error('project-import-task', err.message);
        });
        res.json({ success: true, taskId, total: rows.length });
    } catch (e) { logger.error('api-project-import', e); res.status(400).json({ success: false, error: e.message }); }
});


// ==================== 项目命名规则管理 API (V0.158) ====================
const PROJECT_NAME_RULES_FILE = path.join(__dirname, 'data', 'project-name-rules.json');

function loadNameRules() {
    try {
        const raw = fs.readFileSync(PROJECT_NAME_RULES_FILE, 'utf-8');
        return JSON.parse(raw);
    } catch (e) {
        return [];
    }
}

function saveNameRules(rules) {
    fs.writeFileSync(PROJECT_NAME_RULES_FILE, JSON.stringify(rules, null, 2), 'utf-8');
}

/** 根据编码前缀匹配项目名称（最长前缀匹配，大小写不敏感） */
function matchProjectNameByPrefix(code) {
    if (!code) return null;
    const rules = loadNameRules().filter(r => r.enabled !== false);
    // 按前缀长度降序排列，优先最长匹配
    rules.sort((a, b) => b.prefix.length - a.prefix.length);
    const upper = code.toUpperCase();
    for (const r of rules) {
        if (upper.startsWith(r.prefix.toUpperCase())) {
            return r.project_name;
        }
    }
    return null;
}

// 获取所有命名规则
app.get('/api/project-name-rules', (req, res) => {
    try {
        res.json(loadNameRules());
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// 新增命名规则
app.post('/api/project-name-rules', (req, res) => {
    try {
        const { prefix, project_name, description, enabled } = req.body;
        if (!prefix || !project_name) {
            return res.status(400).json({ error: '前缀和项目名称不能为空' });
        }
        const rules = loadNameRules();
        const maxId = rules.reduce((m, r) => Math.max(m, r.id), 0);
        const newRule = {
            id: maxId + 1,
            prefix: prefix.trim().toUpperCase(),
            project_name: project_name.trim(),
            description: description || '',
            enabled: enabled !== false
        };
        rules.push(newRule);
        saveNameRules(rules);
        res.json({ success: true, rule: newRule });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// 更新命名规则
app.put('/api/project-name-rules/:id', (req, res) => {
    try {
        const id = parseInt(req.params.id);
        const rules = loadNameRules();
        const idx = rules.findIndex(r => r.id === id);
        if (idx === -1) return res.status(404).json({ error: '规则不存在' });
        const { prefix, project_name, description, enabled } = req.body;
        if (prefix !== undefined) rules[idx].prefix = prefix.trim().toUpperCase();
        if (project_name !== undefined) rules[idx].project_name = project_name.trim();
        if (description !== undefined) rules[idx].description = description;
        if (enabled !== undefined) rules[idx].enabled = enabled;
        saveNameRules(rules);
        res.json({ success: true, rule: rules[idx] });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// 删除命名规则
app.delete('/api/project-name-rules/:id', (req, res) => {
    try {
        const id = parseInt(req.params.id);
        let rules = loadNameRules();
        const idx = rules.findIndex(r => r.id === id);
        if (idx === -1) return res.status(404).json({ error: '规则不存在' });
        rules.splice(idx, 1);
        saveNameRules(rules);
        res.json({ success: true });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});


// 删除项目（测试阶段直接操作，未来需高权限）
app.delete('/api/projects/:code', async (req, res) => {
    try {
        const p = await getPool();
        const code = req.params.code;

        const check = await p.request()
            .input('code', sql.VarChar, code)
            .query('SELECT material_code FROM materials WHERE material_code = @code');
        if (check.recordset.length === 0) {
            return res.status(404).json({ error: '项目不存在: ' + code });
        }

        await p.request()
            .input('code', sql.VarChar, code)
            .query('DELETE FROM materials WHERE material_code = @code');

        logger.audit('project-delete', '删除项目: ' + code + ' [测试阶段操作]');
        projectCodeCleaner.clearMaterialsCache();
        res.json({ success: true, material_code: code });
    } catch (e) {
        logger.error('api-project-delete', e);
        res.status(500).json({ error: e.message });
    }
});

// 单条查询
app.get('/api/projects/:code', async (req, res) => {
    try {
        const p = await getPool();
        const result = await p.request()
            .input('code', sql.VarChar, req.params.code)
            .query('SELECT m.*, (SELECT COUNT(*) FROM cost_summary_v2 cs WHERE cs.material_code = m.material_code AND cs.cost_total > 0) AS cost_count FROM materials m WHERE m.material_code = @code');
        if (result.recordset.length === 0) {
            return res.status(404).json({ error: '项目不存在' });
        }
        res.json(result.recordset[0]);
    } catch (e) {
        logger.error('api-project-get', e);
        res.status(500).json({ error: e.message });
    }
});

// 新增
app.post('/api/projects', async (req, res) => {
    try {
        const p = await getPool();
        const { material_code, material_name, fixed_code, department, project_status, start_date, end_date, description, responsibility_person, close_person, close_date, close_note, order_amount } = req.body;

        if (!material_code) {
            return res.status(400).json({ error: '项目编码必填' });
        }

        const check = await p.request()
            .input('code', sql.VarChar, material_code)
            .query('SELECT material_code FROM materials WHERE material_code = @code');
        if (check.recordset.length > 0) {
            return res.status(409).json({ error: '项目编码已存在: ' + material_code });
        }

        // Auto-extract fixed_code if not provided
        const fc = fixed_code || projectCodeCleaner.extractFixedCode(material_code);

        await p.request()
            .input('material_code', sql.VarChar, material_code)
            .input('material_name', sql.NVarChar, material_name || null)
            .input('fixed_code', sql.VarChar, fc || null)
            .input('department', sql.NVarChar, department || null)
            .input('project_status', sql.NVarChar, project_status || null)
            .input('start_date', sql.Date, start_date || null)
            .input('end_date', sql.Date, end_date || null)
            .input('description', sql.NVarChar, description || null)
            .input('responsibility_person', sql.NVarChar, responsibility_person || null)
            .input('close_person', sql.NVarChar, close_person || null)
            .input('close_date', sql.Date, close_date || null)
            .input('close_note', sql.NVarChar, close_note || null)
            .input('order_amount', sql.Float, order_amount || 0)
            .query('INSERT INTO materials (material_code, material_name, fixed_code, department, project_status, start_date, end_date, description, responsibility_person, close_person, close_date, close_note, year_month, order_amount, updated_at) VALUES (@material_code, @material_name, @fixed_code, @department, @project_status, @start_date, @end_date, @description, @responsibility_person, @close_person, @close_date, @close_note, \'' + cfg.defaultPeriod + '\', @order_amount, GETDATE())');

        logger.audit('project-create', '新增项目: ' + material_code);
        projectCodeCleaner.clearMaterialsCache();
        res.status(201).json({ success: true, material_code });
    } catch (e) {
        logger.error('api-project-create', e);
        res.status(500).json({ error: e.message });
    }
});

// V0.161: 一键建立缺失项目号（从导入弹窗调用）
app.post('/api/projects/quick-create', async (req, res) => {
    try {
        const p = await getPool();
        const { project_code, dept_name, project_name } = req.body;

        if (!project_code) {
            return res.status(400).json({ error: '项目编码必填' });
        }

        // 检查是否已存在
        const check = await p.request()
            .input('code', sql.VarChar, project_code)
            .query('SELECT material_code FROM materials WHERE material_code = @code');
        if (check.recordset.length > 0) {
            return res.status(409).json({ error: '项目编码已存在: ' + project_code, existed: true });
        }

        // 提取 fixed_code
        const fc = projectCodeCleaner.extractFixedCode(project_code);

        await p.request()
            .input('material_code', sql.VarChar, project_code)
            .input('material_name', sql.NVarChar, project_name || ('自动建立-' + project_code))
            .input('fixed_code', sql.VarChar, fc || null)
            .input('department', sql.NVarChar, dept_name || null)
            .input('project_status', sql.NVarChar, '进行中')
            .query('INSERT INTO materials (material_code, material_name, fixed_code, department, project_status, year_month, updated_at) VALUES (@material_code, @material_name, @fixed_code, @department, @project_status, \'' + cfg.defaultPeriod + '\', GETDATE())');

        logger.audit('project-quick-create', '一键建立项目: ' + project_code + ' (部门: ' + (dept_name || '无') + ')');
        projectCodeCleaner.clearMaterialsCache();
        res.status(201).json({ success: true, material_code: project_code, fixed_code: fc });
    } catch (e) {
        logger.error('api-project-quick-create', e);
        res.status(500).json({ error: e.message });
    }
});

// 更新
app.put('/api/projects/:code', async (req, res) => {
    try {
        const p = await getPool();
        const { material_name, fixed_code, department, project_status, start_date, end_date, description, responsibility_person, close_person, close_date, close_note, order_amount } = req.body;

        const check = await p.request()
            .input('code', sql.VarChar, req.params.code)
            .query('SELECT material_code FROM materials WHERE material_code = @code');
        if (check.recordset.length === 0) {
            return res.status(404).json({ error: '项目不存在: ' + req.params.code });
        }

        await p.request()
            .input('code', sql.VarChar, req.params.code)
            .input('material_name', sql.NVarChar, material_name || null)
            .input('fixed_code', sql.VarChar, fixed_code || null)
            .input('department', sql.NVarChar, department || null)
            .input('project_status', sql.NVarChar, project_status || null)
            .input('start_date', sql.Date, start_date || null)
            .input('end_date', sql.Date, end_date || null)
            .input('description', sql.NVarChar, description || null)
            .input('responsibility_person', sql.NVarChar, responsibility_person || null)
            .input('close_person', sql.NVarChar, close_person || null)
            .input('close_date', sql.Date, close_date || null)
            .input('close_note', sql.NVarChar, close_note || null)
            .input('order_amount', sql.Float, order_amount || 0)
            .query('UPDATE materials SET material_name = @material_name, fixed_code = @fixed_code, department = @department, project_status = @project_status, start_date = @start_date, end_date = @end_date, description = @description, responsibility_person = @responsibility_person, close_person = @close_person, close_date = @close_date, close_note = @close_note, order_amount = @order_amount, updated_at = GETDATE() WHERE material_code = @code');

        logger.audit('project-update', '更新项目: ' + req.params.code);
        projectCodeCleaner.clearMaterialsCache();
        res.json({ success: true, material_code: req.params.code });
    } catch (e) {
        logger.error('api-project-update', e);
        res.status(500).json({ error: e.message });
    }
});
// ==================== 规则模板库 API ====================
// GET - 获取所有规则模板
app.get('/api/rule-templates', async (req, res) => {
    try {
        const p = await getPool();
        const result = await p.request().query('SELECT * FROM rule_templates ORDER BY id');
        res.json({ success: true, templates: result.recordset });
    } catch (err) {
        logger.system('获取规则模板失败: ' + err.message, 'ERROR');
        res.status(500).json({ success: false, error: err.message });
    }
});
// ==================== 关系表计算规则 CRUD ====================
// GET - 获取所有关系表规则（管理用，含已禁用）
app.get('/api/relationship-rules', async (req, res) => {
    try {
        const p = await getPool();
        var tableName = req.query.table || '';
        var query = 'SELECT * FROM relationship_rules';
        if (tableName) {
            query += " WHERE target_center = '" + tableName.replace(/'/g, "''") + "'";
        }
        query += ' ORDER BY rule_order, id';
        const result = await p.request().query(query);
        res.json(result.recordset);
    } catch (err) {
        logger.system('获取关系表规则失败: ' + err.message, 'ERROR');
        res.status(500).json({ error: err.message });
    }
});

// GET - 获取启用的规则（计算引擎用）
app.get('/api/relationship-rules/active', async (req, res) => {
    try {
        const p = await getPool();
        const result = await p.request().query(
            'SELECT * FROM relationship_rules WHERE enabled = 1 ORDER BY rule_order, id'
        );
        res.json(result.recordset);
    } catch (err) {
        logger.system('获取启用规则失败: ' + err.message, 'ERROR');
        res.status(500).json({ error: err.message });
    }
});

// POST - 创建规则
app.post('/api/relationship-rules', async (req, res) => {
    try {
        const p = await getPool();
        var r = req.body;
        var result = await p.request().query(
            "INSERT INTO relationship_rules (name, rule_order, target_center, target_column, source_table_id, source_column, aggregation, filters_json, exclude_json, group_by, allocation_method, allocation_basis, custom_sql, enabled, description, display_name, phase, is_system) OUTPUT INSERTED.id VALUES ('" +
            (r.name || '').replace(/'/g, "''") + "', " +
            (r.rule_order || 0) + ", '" +
            (r.target_center || '').replace(/'/g, "''") + "', '" +
            (r.target_column || '').replace(/'/g, "''") + "', " +
            (r.source_table_id || 1) + ", '" +
            (r.source_column || '').replace(/'/g, "''") + "', '" +
            (r.aggregation || 'SUM').replace(/'/g, "''") + "', '" +
            (r.filters_json || '[]').replace(/'/g, "''") + "', '" +
            (r.exclude_json || '[]').replace(/'/g, "''") + "', '" +
            (r.group_by || '').replace(/'/g, "''") + "', '" +
            (r.allocation_method || '').replace(/'/g, "''") + "', '" +
            (r.allocation_basis || '').replace(/'/g, "''") + "', '" +
            (r.custom_sql || '').replace(/'/g, "''") + "', " +
            (r.enabled !== false ? 1 : 0) + ", '" +
            (r.description || '').replace(/'/g, "''") + "', '" +
            (r.display_name || r.name || '').replace(/'/g, "''") + "', " +
            (r.phase || 'NULL') + ", " + (r.is_system ? 1 : 0) + ")"
        );
        var newId = result.recordset[0].id;
        res.json({ success: true, id: newId, message: '创建成功' });
    } catch (err) {
        logger.system('创建关系表规则失败: ' + err.message, 'ERROR');
        res.status(500).json({ error: err.message });
    }
});

// PUT - 更新规则
app.put('/api/relationship-rules/:id', async (req, res) => {
    try {
        const p = await getPool();
        var id = parseInt(req.params.id);
        var r = req.body;
        var sets = [];
        if (r.name != null) sets.push("name = '" + r.name.replace(/'/g, "''") + "'");
        if (r.rule_order != null) sets.push("rule_order = " + r.rule_order);
        if (r.target_center != null) sets.push("target_center = '" + r.target_center.replace(/'/g, "''") + "'");
        if (r.target_column != null) sets.push("target_column = '" + r.target_column.replace(/'/g, "''") + "'");
        if (r.source_table_id != null) sets.push("source_table_id = " + r.source_table_id);
        if (r.source_column != null) sets.push("source_column = '" + r.source_column.replace(/'/g, "''") + "'");
        if (r.aggregation != null) sets.push("aggregation = '" + r.aggregation.replace(/'/g, "''") + "'");
        if (r.filters_json != null) sets.push("filters_json = '" + r.filters_json.replace(/'/g, "''") + "'");
        if (r.exclude_json != null) sets.push("exclude_json = '" + r.exclude_json.replace(/'/g, "''") + "'");
        if (r.group_by != null) sets.push("group_by = '" + r.group_by.replace(/'/g, "''") + "'");
        if (r.allocation_method != null) sets.push("allocation_method = '" + r.allocation_method.replace(/'/g, "''") + "'");
        if (r.allocation_basis != null) sets.push("allocation_basis = '" + r.allocation_basis.replace(/'/g, "''") + "'");
        if (r.custom_sql != null) sets.push("custom_sql = '" + r.custom_sql.replace(/'/g, "''") + "'");
        if (r.enabled != null) sets.push("enabled = " + (r.enabled ? 1 : 0));
        if (r.display_name != null) sets.push("display_name = '" + r.display_name.replace(/'/g, "''") + "'");
        if (r.phase != null) sets.push("phase = " + r.phase);
        if (r.description != null) sets.push("description = '" + r.description.replace(/'/g, "''") + "'");
        sets.push("updated_at = GETDATE()");
        
        var query = "UPDATE relationship_rules SET " + sets.join(', ') + " WHERE id = " + id;
        await p.request().query(query);
        res.json({ message: '更新成功' });
    } catch (err) {
        logger.system('更新关系表规则失败: ' + err.message, 'ERROR');
        res.status(500).json({ error: err.message });
    }
});

// DELETE - 删除规则（系统规则需要 force=true）
app.delete('/api/relationship-rules/:id', async (req, res) => {
    try {
        const p = await getPool();
        var id = parseInt(req.params.id);
        // Check if system rule
        var check = await p.request().query("SELECT is_system, name FROM relationship_rules WHERE id = " + id);
        if (check.recordset.length === 0) {
            return res.status(404).json({ error: '规则不存在' });
        }
        var rule = check.recordset[0];
        if (rule.is_system && req.query.force !== 'true') {
            return res.status(403).json({ error: '系统默认规则不可删除，需管理员权限（force=true）', is_system: true });
        }
        await p.request().query("DELETE FROM relationship_rules WHERE id = " + id);
        res.json({ message: '删除成功', name: rule.name });
    } catch (err) {
        logger.system('删除关系表规则失败: ' + err.message, 'ERROR');
        res.status(500).json({ error: err.message });
    }
});

// 获取标准表列名（用于规则向导下拉选择）
app.get('/api/standard-table/:id/columns', async (req, res) => {
    try {
        const p = await getPool();
        var tableId = parseInt(req.params.id);
        var calcOnly = req.query.calc_only === '1';
        var tableInfo = await p.request().query("SELECT table_name FROM standard_tables WHERE id = " + tableId);
        if (tableInfo.recordset.length === 0) {
            return res.json({ success: true, columns: [] });
        }
        var tableName = tableInfo.recordset[0].table_name;
        
        var cols;
        if (calcOnly) {
            // 只返回纳入计算的列（带中文名和英文标签）
            cols = await p.request().query(
                "SELECT DISTINCT sc.column_name, sc.include_in_calc, s.display_order" +
                " FROM standard_column_rules sc" +
                " INNER JOIN standard_table_schema s ON s.table_name = sc.table_name AND s.column_name = sc.column_name" +
                " WHERE sc.table_name = '" + tableName.replace(/'/g, "''") + "'" +
                " AND sc.include_in_calc = 1" +
                " ORDER BY s.display_order"
            );
        } else {
            cols = await p.request().query(
                "SELECT column_name FROM standard_table_schema WHERE table_name='" + tableName.replace(/'/g, "''") + 
                "' GROUP BY column_name ORDER BY MIN(display_order)"
            );
        }
        res.json({ 
            success: true, 
            table_name: tableName, 
            calc_only: calcOnly,
            columns: cols.recordset.map(function(c) { return c.column_name; }) 
        });
    } catch (err) {
        logger.system('获取标准表列名失败: ' + err.message, 'ERROR');
        res.status(500).json({ error: err.message });
    }
});

// 获取中间表列名（用于规则向导目标列下拉选择）
app.get('/api/intermediate/:center/columns', async (req, res) => {
    try {
        const p = await getPool();
        var center = req.params.center;
        var validCenters = ['intermediate_rd', 'intermediate_mfg', 'intermediate_sales'];
        if (!validCenters.includes(center)) {
            return res.status(400).json({ error: '无效的成本中心' });
        }
        var cols = await p.request().query(
            "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME='" + center + 
            "' AND COLUMN_NAME NOT IN ('id','year_month','project_code','project_name','created_at','updated_at') ORDER BY ORDINAL_POSITION"
        );
        res.json({ 
            success: true, 
            table_name: center, 
            columns: cols.recordset.map(function(c) { 
                var en = c.COLUMN_NAME;
                var cn = columnLabelReverse[en] || '';
                return { name: en, label: cn };
            }) 
        });
    } catch (err) {
        logger.system('获取中间表列名失败: ' + err.message, 'ERROR');
        res.status(500).json({ error: err.message });
    }
});





// ==================== 部门中心对应表 API ====================


/******************** 部门中心对应表 — 模板/导出/导入 ********************/
app.get('/api/dept-mappings/template', async (req, res) => {
    try {
        const XLSX = require('xlsx');
        const wb = XLSX.utils.book_new();
        const header = ['行政单元编码', '行政单元名称', '上级行政单元', '所属公司', '行政单元阶层编码', '成本中心类型1', '成本中心类型2', '生产中心细分', '其他出库归集中心', '制费分摊归集', '备注'];
        const ws = XLSX.utils.aoa_to_sheet([header]);
        ws['!cols'] = header.map(function(h) { return { wch: h.length > 7 ? 20 : 15 }; });
        XLSX.utils.book_append_sheet(wb, ws, '部门中心对应表模板');
        const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', 'attachment; filename*=UTF-8\'\'' + encodeURIComponent('部门中心对应表模板.xlsx'));
        res.send(buf);
    } catch (e) {
        logger.error('api-dept-mappings-template', e);
        res.status(500).json({ error: e.message });
    }
});

app.get('/api/dept-mappings/export', async (req, res) => {
    try {
        const p = await getPool();
        const XLSX = require('xlsx');
        const data = await p.request().query('SELECT dept_code, dept_name, parent_dept_name, company, dept_level_path, cost_center_type1, cost_center_type2, production_detail, other_outbound_center, expense_center, remark FROM department_center_mapping ORDER BY id');
        const wb = XLSX.utils.book_new();
        const header = ['行政单元编码', '行政单元名称', '上级行政单元', '所属公司', '行政单元阶层编码', '成本中心类型1', '成本中心类型2', '生产中心细分', '其他出库归集中心', '制费分摊归集', '备注'];
        const rows = data.recordset.map(function(r) {
            return [r.dept_code || '', r.dept_name || '', r.parent_dept_name || '', r.company || '',
                r.dept_level_path || '', r.cost_center_type1 || '', r.cost_center_type2 || '',
                r.production_detail || '', r.other_outbound_center || '', r.expense_center || '', r.remark || ''];
        });
        const ws = XLSX.utils.aoa_to_sheet([header].concat(rows));
        ws['!cols'] = header.map(function(h) { return { wch: h.length > 7 ? 20 : 15 }; });
        XLSX.utils.book_append_sheet(wb, ws, '部门中心对应表');
        const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', 'attachment; filename*=UTF-8\'\'' + encodeURIComponent('部门中心对应表导出.xlsx'));
        res.send(buf);
    } catch (e) {
        logger.error('api-dept-mappings-export', e);
        res.status(500).json({ error: e.message });
    }
});


// V0.159: Background processing for dept-mappings import
async function _processDeptImport(taskId, rows) {
    const task = importTasks.get(taskId);
    if (!task) return;

    const p = await getPool();
    let inserted = 0, updated = 0;
    const errors = [];

    for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const code = String(r['行政单元编码'] || r['dept_code'] || '').trim();
        if (!code) continue;

        try {
            const existing = await p.request()
                .input('code', sql.VarChar, code)
                .query('SELECT id FROM department_center_mapping WHERE dept_code = @code');

            const data = {
                dept_name: r['行政单元名称'] || r['dept_name'] || null,
                parent_dept_name: r['上级行政单元'] || r['parent_dept_name'] || null,
                company: r['所属公司'] || r['company'] || null,
                dept_level_path: r['行政单元阶层编码'] || r['dept_level_path'] || null,
                cost_center_type1: r['成本中心类型1'] || r['cost_center_type1'] || null,
                cost_center_type2: r['成本中心类型2'] || r['cost_center_type2'] || null,
                production_detail: r['生产中心细分'] || r['production_detail'] || null,
                other_outbound_center: r['其他出库归集中心'] || r['other_outbound_center'] || null,
                expense_center: r['制费分摊归集'] || r['expense_center'] || null,
                remark: r['备注'] || r['remark'] || null
            };

            if (existing.recordset.length > 0) {
                var sets = [], req2 = p.request();
                req2.input('code', sql.VarChar, code);
                if (data.dept_name != null) { sets.push('dept_name = @dn'); req2.input('dn', sql.NVarChar, data.dept_name); }
                if (data.parent_dept_name != null) { sets.push('parent_dept_name = @pdn'); req2.input('pdn', sql.NVarChar, data.parent_dept_name); }
                if (data.company != null) { sets.push('company = @co'); req2.input('co', sql.NVarChar, data.company); }
                if (data.dept_level_path != null) { sets.push('dept_level_path = @dlp'); req2.input('dlp', sql.NVarChar, data.dept_level_path); }
                if (data.cost_center_type1 != null) { sets.push('cost_center_type1 = @cct1'); req2.input('cct1', sql.NVarChar, data.cost_center_type1); }
                if (data.cost_center_type2 != null) { sets.push('cost_center_type2 = @cct2'); req2.input('cct2', sql.NVarChar, data.cost_center_type2); }
                if (data.production_detail != null) { sets.push('production_detail = @pd'); req2.input('pd', sql.NVarChar, data.production_detail); }
                if (data.other_outbound_center != null) { sets.push('other_outbound_center = @ooc'); req2.input('ooc', sql.NVarChar, data.other_outbound_center); }
                if (data.expense_center != null) { sets.push('expense_center = @ec'); req2.input('ec', sql.NVarChar, data.expense_center); }
                if (data.remark != null) { sets.push('remark = @rm'); req2.input('rm', sql.NVarChar, data.remark); }
                if (sets.length) {
                    sets.push('updated_at = GETDATE()');
                    await req2.query('UPDATE department_center_mapping SET ' + sets.join(', ') + ' WHERE dept_code = @code');
                }
                updated++;
            } else {
                await p.request()
                    .input('dept_code', sql.VarChar, code)
                    .input('dept_name', sql.NVarChar, data.dept_name)
                    .input('parent_dept_name', sql.NVarChar, data.parent_dept_name)
                    .input('company', sql.NVarChar, data.company)
                    .input('dept_level_path', sql.NVarChar, data.dept_level_path)
                    .input('cost_center_type1', sql.NVarChar, data.cost_center_type1)
                    .input('cost_center_type2', sql.NVarChar, data.cost_center_type2)
                    .input('production_detail', sql.NVarChar, data.production_detail)
                    .input('other_outbound_center', sql.NVarChar, data.other_outbound_center)
                    .input('expense_center', sql.NVarChar, data.expense_center)
                    .input('remark', sql.NVarChar, data.remark)
                    .query('INSERT INTO department_center_mapping (dept_code, dept_name, parent_dept_name, company, dept_level_path, cost_center_type1, cost_center_type2, production_detail, other_outbound_center, expense_center, remark) VALUES (@dept_code, @dept_name, @parent_dept_name, @company, @dept_level_path, @cost_center_type1, @cost_center_type2, @production_detail, @other_outbound_center, @expense_center, @remark)');
                inserted++;
            }
        } catch (e) {
            errors.push({ row: i + 1, code: code, error: e.message });
        }

        task.processed = i + 1;
        task.inserted = inserted;
        task.updated = updated;
        task.errors = errors.slice(-20);
    }

    task.status = 'done';
    task.processed = rows.length;
    task.inserted = inserted;
    task.updated = updated;
    task.errors = errors;
    logger.audit('dept-mapping-import', 'Import done: new=' + inserted + ', updated=' + updated + ', errors=' + errors.length);
}

app.post('/api/dept-mappings/import', async (req, res) => {
    try {
        const XLSX = require('xlsx');
        const { file_data } = req.body;
        if (!file_data) return res.status(400).json({ error: 'missing file_data' });
        const buf = Buffer.from(file_data, 'base64');
        const wb = XLSX.read(buf, { type: 'buffer' });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json(ws, { defval: '' });
        if (!rows.length) return res.status(400).json({ error: 'Excel empty' });

        const taskId = 'imp_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6);
        importTasks.set(taskId, {
            taskId, total: rows.length, processed: 0,
            inserted: 0, updated: 0, skipped: 0,
            errors: [], status: 'running',
            createdAt: Date.now()
        });

        _processDeptImport(taskId, rows).catch(err => {
            const task = importTasks.get(taskId);
            if (task) { task.status = 'error'; task.error = err.message; }
            logger.error('dept-import-task', err.message);
        });

        res.json({ success: true, taskId, total: rows.length });
    } catch (e) {
        logger.error('api-dept-mappings-import', e);
        res.status(400).json({ success: false, error: e.message });
    }
});

// CRUD: List all
app.get('/api/dept-mappings', async (req, res) => {
    try {
        const p = await getPool();
        var query = 'SELECT * FROM department_center_mapping';
        var search = req.query.search || '';
        var request = p.request();
        if (search) { query += ' WHERE (dept_code LIKE @search OR dept_name LIKE @search)'; request.input('search', '%' + search + '%'); }
        query += ' ORDER BY id';
        const result = await request.query(query);
        res.json(result.recordset);
    } catch (err) {
        logger.system('获取部门映射失败: ' + err.message, 'ERROR');
        res.status(500).json({ error: err.message });
    }
});

// CRUD: Create new
app.post('/api/dept-mappings', async (req, res) => {
    try {
        const p = await getPool();
        var r = req.body;
        var result = await p.request()
            .input('dept_code', r.dept_code)
            .input('dept_name', r.dept_name || null)
            .input('parent_dept_name', r.parent_dept_name || null)
            .input('dept_level_path', r.dept_level_path || null)
            .input('other_outbound_center', r.other_outbound_center || null)
            .input('expense_center', r.expense_center || null)
            .input('production_detail', r.production_detail || null)
            .input('remark', r.remark || null)
            .query('INSERT INTO department_center_mapping (dept_code, dept_name, parent_dept_name, dept_level_path, other_outbound_center, expense_center, production_detail, remark) OUTPUT INSERTED.id VALUES (@dept_code, @dept_name, @parent_dept_name, @dept_level_path, @other_outbound_center, @expense_center, @production_detail, @remark)');
        res.json({ id: result.recordset[0].id, message: '创建成功' });
    } catch (err) {
        logger.system('创建部门映射失败: ' + err.message, 'ERROR');
        res.status(500).json({ error: err.message });
    }
});

// CRUD: Get single
app.get('/api/dept-mappings/:id', async (req, res) => {
    try {
        const p = await getPool();
        var id = parseInt(req.params.id);
        const result = await p.request().input('id', id).query('SELECT * FROM department_center_mapping WHERE id = @id');
        if (result.recordset.length === 0) return res.status(404).json({ error: '记录不存在' });
        res.json(result.recordset[0]);
    } catch (err) {
        logger.system('获取部门映射详情失败: ' + err.message, 'ERROR');
        res.status(500).json({ error: err.message });
    }
});

// CRUD: Update
app.put('/api/dept-mappings/:id', async (req, res) => {
    try {
        const p = await getPool();
        var id = parseInt(req.params.id);
        var r = req.body;
        var request = p.request();
        var sets = [];
        if (r.dept_code != null) { sets.push('dept_code = @dc'); request.input('dc', r.dept_code); }
        if (r.dept_name != null) { sets.push('dept_name = @dn'); request.input('dn', r.dept_name || null); }
        if (r.parent_dept_name != null) { sets.push('parent_dept_name = @pdn'); request.input('pdn', r.parent_dept_name || null); }
        if (r.dept_level_path != null) { sets.push('dept_level_path = @dlp'); request.input('dlp', r.dept_level_path || null); }
        if (r.other_outbound_center != null) { sets.push('other_outbound_center = @oob'); request.input('oob', r.other_outbound_center || null); }
        if (r.expense_center != null) { sets.push('expense_center = @ec'); request.input('ec', r.expense_center || null); }
        if (r.production_detail != null) { sets.push('production_detail = @pd'); request.input('pd', r.production_detail || null); }
        if (r.remark != null) { sets.push('remark = @rm'); request.input('rm', r.remark || null); }
        sets.push('updated_at = GETDATE()');
        var query = 'UPDATE department_center_mapping SET ' + sets.join(', ') + ' WHERE id = @id';
        request.input('id', id);
        await request.query(query);
        res.json({ message: '更新成功' });
    } catch (err) {
        logger.system('更新部门映射失败: ' + err.message, 'ERROR');
        res.status(500).json({ error: err.message });
    }
});

// CRUD: Delete
app.delete('/api/dept-mappings/:id', async (req, res) => {
    try {
        const p = await getPool();
        var id = parseInt(req.params.id);
        await p.request().input('id', id).query('DELETE FROM department_center_mapping WHERE id = @id');
        res.json({ message: '删除成功' });
    } catch (err) {
        logger.system('删除部门映射失败: ' + err.message, 'ERROR');
        res.status(500).json({ error: err.message });
    }
});

// Reimport from Excel template
app.post('/api/dept-mappings/reimport', async (req, res) => {
    try {
        const excelPath = path.join(__dirname, '数据模板', '信息维护表', '部门中心对应表.xlsx');
        if (!fs.existsSync(excelPath)) {
            return res.status(404).json({ error: '找不到部门中心对应表文件: ' + excelPath });
        }
        const XLSX = require('xlsx');
        const workbook = XLSX.readFile(excelPath, { type: 'file' });
        const sheet = workbook.Sheets[workbook.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json(sheet, { defval: '', raw: false });
        if (rows.length === 0) {
            return res.status(400).json({ error: 'Excel 无数据行' });
        }
        const p = await getPool();
        let inserted = 0, updated = 0;
        for (const r of rows) {
            const code = String(r['行政单元编码'] || '').trim();
            if (!code) continue;
            const exist = await p.request().input('code', code).query('SELECT id FROM department_center_mapping WHERE dept_code = @code');
            const name = r['行政单元名称'] || '';
            const parent = r['上级行政单元'] || '';
            const company = r['所属公司'] || '';
            const levelPath = r['行政单元阶层编码'] || '';
            const ct1 = r['成本中心类型1'] || '';
            const ct2 = r['成本中心类型2'] || '';
            const pd = r['生产中心细分'] || '';
            const oob = r['其他出库归集中心'] || '';
            const ec = r['制费分摊归集'] || '';
            const remark = r['备注'] || '';
            if (exist.recordset.length > 0) {
                await p.request()
                    .input('code', code).input('name', name).input('parent', parent).input('company', company)
                    .input('levelPath', levelPath).input('ct1', ct1).input('ct2', ct2)
                    .input('pd', pd).input('oob', oob).input('ec', ec).input('remark', remark)
                    .query('UPDATE department_center_mapping SET dept_name=@name, parent_dept_name=@parent, company=@company, dept_level_path=@levelPath, cost_center_type1=@ct1, cost_center_type2=@ct2, production_detail=@pd, other_outbound_center=@oob, expense_center=@ec, remark=@remark WHERE dept_code=@code');
                updated++;
            } else {
                await p.request()
                    .input('code', code).input('name', name).input('parent', parent).input('company', company)
                    .input('levelPath', levelPath).input('ct1', ct1).input('ct2', ct2)
                    .input('pd', pd).input('oob', oob).input('ec', ec).input('remark', remark)
                    .query('INSERT INTO department_center_mapping (dept_code, dept_name, parent_dept_name, company, dept_level_path, cost_center_type1, cost_center_type2, production_detail, other_outbound_center, expense_center, remark) VALUES (@code, @name, @parent, @company, @levelPath, @ct1, @ct2, @pd, @oob, @ec, @remark)');
                inserted++;
            }
        }
        res.json({ message: '新增 ' + inserted + ' 条，更新 ' + updated + ' 条' });
    } catch (e) {
        logger.error('api-dept-mappings-reimport', e);
        res.status(500).json({ error: e.message });
    }
});


// ==================== 科目大类对应表 API ====================

app.get('/api/account-categories', async (req, res) => {
    try {
        const p = await getPool();
        var query = 'SELECT * FROM account_category_mapping';
        var search = req.query.search || '';
        var type = req.query.type || '';
        var conditions = [];
        var request = p.request();
        if (search) { conditions.push('(account_code LIKE @search OR account_full_name LIKE @search)'); request.input('search', '%' + search + '%'); }
        if (type) { conditions.push('account_type = @type'); request.input('type', type); }
        if (conditions.length > 0) query += ' WHERE ' + conditions.join(' AND ');
        query += " ORDER BY account_type, account_code";
        const result = await request.query(query);
        res.json(result.recordset);
    } catch (err) {
        logger.system('获取科目映射失败: ' + err.message, 'ERROR');
        res.status(500).json({ error: err.message });
    }
});
app.post('/api/account-categories', async (req, res) => {
    try {
        const p = await getPool();
        var r = req.body;
        var result = await p.request()
            .input('account_code', r.account_code)
            .input('account_full_name', r.account_full_name || null)
            .input('account_category', r.account_category || null)
            .input('account_type', r.account_type || null)
            .query('INSERT INTO account_category_mapping (account_code, account_full_name, account_category, account_type) OUTPUT INSERTED.id VALUES (@account_code, @account_full_name, @account_category, @account_type)');
        res.json({ id: result.recordset[0].id, message: '创建成功' });
    } catch (err) {
        logger.system('创建科目映射失败: ' + err.message, 'ERROR');
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/account-categories/:id', async (req, res) => {
    try {
        const p = await getPool();
        var id = parseInt(req.params.id);
        var r = req.body;
        var request = p.request();
        var sets = [];
        if (r.account_code != null) { sets.push('account_code = @ac'); request.input('ac', r.account_code); }
        if (r.account_full_name != null) { sets.push('account_full_name = @afn'); request.input('afn', r.account_full_name || null); }
        if (r.account_category != null) { sets.push('account_category = @acat'); request.input('acat', r.account_category || null); }
        if (r.account_type != null) { sets.push('account_type = @at'); request.input('at', r.account_type || null); }
        sets.push('updated_at = GETDATE()');
        var query = 'UPDATE account_category_mapping SET ' + sets.join(', ') + ' WHERE id = @id';
        request.input('id', id);
        await request.query(query);
        res.json({ message: '更新成功' });
    } catch (err) {
        logger.system('更新科目映射失败: ' + err.message, 'ERROR');
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/account-categories/:id', async (req, res) => {
    try {
        const p = await getPool();
        var id = parseInt(req.params.id);
        await p.request().input('id', id).query('DELETE FROM account_category_mapping WHERE id = @id');
        res.json({ message: '删除成功' });
    } catch (err) {
        logger.system('删除科目映射失败: ' + err.message, 'ERROR');
        res.status(500).json({ error: err.message });
    }
});

// V0.159: Background processing for account-categories import
async function _processAccountImport(taskId, rows) {
    const task = importTasks.get(taskId);
    if (!task) return;

    const p = await getPool();
    let inserted = 0, updated = 0;
    const errors = [];

    for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const code = String(r['科目编码'] || r['account_code'] || '').trim();
        if (!code) continue;

        const fullName = r['科目全称'] || r['account_full_name'] || '';
        const category = r['大类'] || r['account_category'] || '';
        const type = r['科目类型'] || r['account_type'] || '';

        try {
            const existing = await p.request()
                .input('code', sql.VarChar, code)
                .query('SELECT id FROM account_category_mapping WHERE account_code = @code');

            if (existing.recordset.length > 0) {
                await p.request()
                    .input('code', sql.VarChar, code)
                    .input('full_name', sql.NVarChar, fullName || null)
                    .input('category', sql.NVarChar, category || null)
                    .input('type', sql.NVarChar, type || null)
                    .query('UPDATE account_category_mapping SET account_full_name=@full_name, account_category=@category, account_type=@type, updated_at=GETDATE() WHERE account_code=@code');
                updated++;
            } else {
                await p.request()
                    .input('account_code', sql.VarChar, code)
                    .input('account_full_name', sql.NVarChar, fullName || null)
                    .input('account_category', sql.NVarChar, category || null)
                    .input('account_type', sql.NVarChar, type || null)
                    .query('INSERT INTO account_category_mapping (account_code, account_full_name, account_category, account_type) VALUES (@account_code, @account_full_name, @account_category, @account_type)');
                inserted++;
            }
        } catch (e) {
            errors.push({ row: i + 1, code: code, error: e.message });
        }

        task.processed = i + 1;
        task.inserted = inserted;
        task.updated = updated;
        task.errors = errors.slice(-20);
    }

    task.status = 'done';
    task.processed = rows.length;
    task.inserted = inserted;
    task.updated = updated;
    task.errors = errors;
    logger.audit('account-category-import', 'Import done: new=' + inserted + ', updated=' + updated + ', errors=' + errors.length);
}

app.post('/api/account-categories/import', async (req, res) => {
    try {
        const XLSX = require('xlsx');
        const { file_data } = req.body;
        if (!file_data) return res.status(400).json({ error: 'missing file_data' });
        const buf = Buffer.from(file_data, 'base64');
        const wb = XLSX.read(buf, { type: 'buffer' });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json(ws, { defval: '' });
        if (!rows.length) return res.status(400).json({ error: 'Excel empty' });

        const taskId = 'imp_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6);
        importTasks.set(taskId, {
            taskId, total: rows.length, processed: 0,
            inserted: 0, updated: 0, skipped: 0,
            errors: [], status: 'running',
            createdAt: Date.now()
        });

        _processAccountImport(taskId, rows).catch(err => {
            const task = importTasks.get(taskId);
            if (task) { task.status = 'error'; task.error = err.message; }
            logger.error('account-import-task', err.message);
        });

        res.json({ success: true, taskId, total: rows.length });
    } catch (e) {
        logger.error('api-account-categories-import', e);
        res.status(400).json({ success: false, error: e.message });
    }
});

// 重新导入科目大类对应表（清空后从 Excel 解析）
app.post('/api/account-categories/reimport', async (req, res) => {
    try {
        const excelPath = path.join(__dirname, '数据模板', '信息维护表', '科目大类对应表.xlsx');
        if (!fs.existsSync(excelPath)) {
            return res.status(404).json({ error: '找不到科目大类对应表文件: ' + excelPath });
        }
        const workbook = XLSX.readFile(excelPath, { type: 'file' });
        const sheet = workbook.Sheets[workbook.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: false });
        if (rows.length < 2) {
            return res.status(400).json({ error: 'Excel 无数据行' });
        }

        // 类型推导：按科目编码前4位
        function deriveType(code) {
            const prefix4 = code.substring(0, 4);
            const map = {
                '4105': '生产成本',
                '5101': '制造费用',
                '6601': '销售费用',
                '6602': '管理费用',
                '6604': '研发费用'
            };
            return map[prefix4] || null;
        }

        // 解析每一行：格式 51010701[制造费用-办公费-办公用品]
        const parsed = [];
        const errors = [];
        for (let i = 1; i < rows.length; i++) {
            const row = rows[i];
            const raw科目 = (row[0] || '').trim();
            const raw大类 = (row[1] || '').trim();
            if (!raw科目) continue;

            const m = raw科目.match(/^(\d+)\s*\[(.+)\]$/);
            if (!m) {
                errors.push(`行${i + 1}: 无法解析格式 "${raw科目}"`);
                continue;
            }
            const code = m[1];
            const fullName = m[2];
            const category = raw大类 || null;
            const atype = deriveType(code);

            parsed.push({
                account_code: code,
                account_full_name: fullName,
                account_category: category,
                account_type: atype
            });
        }

        if (parsed.length === 0) {
            return res.status(400).json({ error: '没有解析到任何有效记录', details: errors });
        }

        // 清空表并批量插入
        const p = await getPool();
        await p.request().query('TRUNCATE TABLE account_category_mapping');

        let inserted = 0;
        for (const item of parsed) {
            await p.request()
                .input('code', item.account_code)
                .input('name', item.account_full_name)
                .input('cat', item.account_category)
                .input('type', item.account_type)
                .query(`INSERT INTO account_category_mapping (account_code, account_full_name, account_category, account_type)
                        VALUES (@code, @name, @cat, @type)`);
            inserted++;
        }

        // 统计各类数量
        const stats = {};
        for (const item of parsed) {
            const key = item.account_type || '未分类';
            stats[key] = (stats[key] || 0) + 1;
        }

        logger.system(`科目大类重新导入完成: ${inserted}条`, 'OK');
        res.json({
            message: `导入完成`,
            count: inserted,
            stats,
            errors: errors.length > 0 ? errors : undefined
        });
    } catch (err) {
        logger.system('重新导入科目映射失败: ' + err.message, 'ERROR');
        res.status(500).json({ error: err.message });
    }
});

// 项目信息管理页面
app.get('/projects', requireAuth, (req, res) => {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.set('Pragma', 'no-cache');
    res.set('Expires', '0');
    res.sendFile(path.join(__dirname, 'templates', 'projects.html'));
});

app.get('/rules', requireAuth, (req, res) => {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.set('Pragma', 'no-cache');
    res.set('Expires', '0');
    res.sendFile(path.join(__dirname, 'templates', 'rules.html'));
});

// 关系规则编辑器页面
app.get('/relationship-rules', requireAuth, (req, res) => {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.set('Pragma', 'no-cache');
    res.set('Expires', '0');
    res.sendFile(path.join(__dirname, 'templates', 'relationship-rules.html'));
});



// 部门中心对应管理页面
app.get('/dept-mappings', requireAuth, (req, res) => {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.set('Pragma', 'no-cache');
    res.set('Expires', '0');
    res.sendFile(path.join(__dirname, 'templates', 'dept-mappings.html'));
});

// 科目大类对应管理页面
app.get('/account-categories', requireAuth, (req, res) => {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.set('Pragma', 'no-cache');
    res.set('Expires', '0');
    res.sendFile(path.join(__dirname, 'templates', 'account-categories.html'));
});


/**
 * GET /api/engine/progress
 * 引擎首页数据：状态、标准表定义、导入记录、规则统计等
 */
app.get('/api/engine/progress', async (req, res) => {
    try {
        const p = await getPool();
        // 动态获取当前期间（优先传参 → accounting_periods.is_current → 兜底202604）
        let period = (req.query.period || '').trim();
        if (!period || !/^\d{6}$/.test(period)) {
            try {
                const r = await p.request().query("SELECT year_month FROM accounting_periods WHERE is_current = 1");
                period = r.recordset.length > 0 ? r.recordset[0].year_month : '202604';
            } catch (_) {
                period = '202604';
            }
        }

        // 1. 引擎状态
        let status = { status: 'IDLE', current_step: 0, progress: 0 };
        try {
            const r = await p.request().input('period', sql.VarChar(6), period)
                .query('SELECT status, current_step FROM period_status WHERE period = @period');
            if (r.recordset.length > 0) {
                status.status = r.recordset[0].status || 'IDLE';
                status.current_step = r.recordset[0].current_step || 0;
                status.progress = Math.min(100, Math.round((status.current_step / 6) * 100));
            }
        } catch (_) { /* period_status 表可能不存在，使用默认值 */ }

        // 2. 标准表定义
        let schema_tables = [];
        try {
            const r = await p.request().query(`SELECT t.table_name, t.display_name, t.module, t.status,
    ISNULL(s.col_cnt, 0) AS column_count, ISNULL(s.req_cnt, 0) AS required_count
FROM standard_tables t
LEFT JOIN (SELECT table_name, COUNT(*) AS col_cnt, SUM(CASE WHEN is_required = 1 THEN 1 ELSE 0 END) AS req_cnt FROM standard_table_schema GROUP BY table_name) s ON t.table_name = s.table_name
ORDER BY t.table_order`);
            schema_tables = r.recordset;
        } catch (_) {}

        // 3. 本期导入记录
        let imports = [];
        try {
            const r = await p.request().input('period', sql.VarChar(6), period)
                .query('SELECT table_name, file_name, row_count, status, import_version, imported_at FROM standard_import_data WHERE period = @period ORDER BY imported_at DESC');
            imports = r.recordset;
        } catch (_) {}

        // 4. 表元数据（table_meta）：带 table_status 的状态汇总
        let table_meta = [];
        try {
            const r = await p.request().query(`
                SELECT t.table_name, t.display_name, ISNULL(c.col_cnt, 0) AS column_count,
                    COALESCE(i.status, 'NOT_IMPORTED') AS table_status,
                    COALESCE(i.row_count, 0) AS row_count,
                    i.imported_at
                FROM standard_tables t
                LEFT JOIN (SELECT table_name, COUNT(*) AS col_cnt FROM standard_table_schema GROUP BY table_name) c ON t.table_name = c.table_name
                LEFT JOIN standard_import_data i ON t.table_name = i.table_name AND i.period = '${period.replace(/'/g, "''")}'
                ORDER BY t.display_name
            `);
            table_meta = r.recordset;
        } catch (_) {}

        // 5. 规则统计
        let rule_count = 0, rule_coverage = 0;
        try {
            const r = await p.request().query('SELECT COUNT(*) AS cnt FROM relationship_rules WHERE enabled = 1');
            rule_count = r.recordset[0].cnt || 0;
            // 70 明细列覆盖率
            const r2 = await p.request().query('SELECT COUNT(DISTINCT target_column) AS covered FROM relationship_rules WHERE enabled = 1');
            const covered = r2.recordset[0].covered || 0;
            rule_coverage = 70 > 0 ? Math.min(100, Math.round((covered / 70) * 100)) : 0;
        } catch (_) {}

        // 6. 中间表状态
        let intermediate_status = { mfg: 0, sales: 0, rd: 0 };
        try {
            for (let [k, tbl] of [['mfg', 'intermediate_mfg'], ['sales', 'intermediate_sales'], ['rd', 'intermediate_rd']]) {
                try {
                    const r = await p.request().input('period', sql.VarChar(6), period)
                        .query('SELECT COUNT(*) AS cnt FROM ' + tbl + ' WHERE period = @period');
                    intermediate_status[k] = r.recordset[0].cnt || 0;
                } catch (_) { intermediate_status[k] = 0; }
            }
        } catch (_) {}

        // 7. 汇总表记录数
        let summary_count = 0;
        try {
            const r = await p.request().input('period', sql.VarChar(6), period)
                .query('SELECT COUNT(*) AS cnt FROM cost_summary_v2 WHERE year_month = @period');
            summary_count = r.recordset[0].cnt || 0;
        } catch (_) {}

        // 8. 数据准备摘要
        let prep_summary = { tables: [] };
        try {
            const r = await p.request().input('period', sql.VarChar(6), period)
                .query(`SELECT i.table_name, i.file_name, i.row_count, i.status, i.imported_at,
                    t.display_name, t.module
                    FROM standard_import_data i
                    LEFT JOIN standard_tables t ON i.table_name = t.table_name
                    WHERE i.period = @period ORDER BY i.imported_at DESC`);
            if (r.recordset.length > 0) {
                prep_summary.tables = r.recordset.map(row => ({
                    name: row.table_name,
                    display: row.display_name || row.table_name,
                    module: row.module || '',
                    file: row.file_name || '',
                    rows: row.row_count || 0,
                    status: row.status || ''
                }));
            }
        } catch (_) {}

        res.json({
            status,
            period,
            schema_tables,
            imports,
            table_meta,
            rule_count,
            rule_coverage,
            intermediate_status,
            summary_count,
            prep_summary
        });
    } catch (e) {
        logger.error('api:engine/progress', e);
        res.status(500).json({ success: false, error: e.message });
    }
});


/**
 * GET /api/engine/config (V0.95)
 * 前端获取引擎配置（测试模式等）
 */
app.get('/api/engine/config', (req, res) => {
    try {
        const config = require('./config.js');
        res.json({
            version: config.app.version,
            testMode: config.testMode || { bypass_validation: false }
        });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

/**
 * ==================== 引擎导入 API ====================
 * V0.85：补全 /engine/import 页面全部缺失路由
 */

/**
 * GET /api/engine/tables
 * 返回期间全部标准表及其导入状态
 */
app.get('/api/engine/tables', async (req, res) => {
    try {
        const p = await getPool();
        const period = req.query.period || '202604';
        const result = await p.request().input('period', sql.VarChar(6), period).query(`
            SELECT t.table_name, t.display_name, t.module, t.status AS table_cfg_status,
                ISNULL(c.col_cnt, 0) AS column_count, ISNULL(c.req_cnt, 0) AS required_count,
                ISNULL(i.status, 'NOT_IMPORTED') AS table_status,
                i.id AS latest_import_id, i.row_count, i.file_name, i.import_version, i.imported_at,
                i.validation_summary
            FROM standard_tables t
            LEFT JOIN (SELECT table_name, COUNT(*) AS col_cnt,
                SUM(CASE WHEN is_required=1 THEN 1 ELSE 0 END) AS req_cnt
                FROM standard_table_schema GROUP BY table_name) c ON t.table_name = c.table_name
            LEFT JOIN (SELECT * FROM standard_import_data WHERE period=@period) i
                ON t.table_name = i.table_name
            ORDER BY t.table_order`);
        res.json(result.recordset);
    } catch (e) {
        logger.error('api:engine/tables', e);
        res.status(500).json({ error: e.message });
    }
});

/**
 * GET /api/engine/schema/:tableName
 */
app.get('/api/engine/schema/:tableName', async (req, res) => {
    try {
        const p = await getPool();
        const result = await p.request()
            .input('table_name', sql.NVarChar(200), req.params.tableName)
            .query(`SELECT column_name, column_type, is_required, validation_rule, display_order
                FROM standard_table_schema WHERE table_name=@table_name ORDER BY display_order`);
        res.json(result.recordset);
    } catch (e) {
        logger.error('api:engine/schema', e);
        res.status(500).json({ error: e.message });
    }
});

/**
 * GET /api/engine/conditional-rules?table=xxx
 */
app.get('/api/engine/conditional-rules', async (req, res) => {
    try {
        const p = await getPool();
        const tn = req.query.table || '';
        const result = await p.request().input('table_name', sql.NVarChar(200), tn)
            .query(`SELECT id, table_name, condition_column, condition_value, target_column,
                allowed_values, level, description, enabled
                FROM standard_conditional_rules
                WHERE table_name=@table_name AND enabled=1 ORDER BY id`);
        res.json(result.recordset);
    } catch (e) {
        logger.error('api:engine/conditional-rules', e);
        res.status(500).json({ error: e.message });
    }
});

/**
 * POST /api/engine/import
 * 上传 Excel -> 解析 -> 校验 -> 入库
 */
app.post('/api/engine/import', upload.single('file'), async (req, res) => {
    try {
        const p = await getPool();
        const period = (req.body && req.body.period) || (req.query && req.query.period) || '202604';
        const tableName = req.body.table_name;
        if (!tableName) return res.status(400).json({ error: 'table_name is required' });
        if (!req.file) return res.status(400).json({ error: 'no file uploaded' });

        // 解析 Excel
        const workbook = XLSX.readFile(req.file.path);
        const sName = workbook.SheetNames[0];
        const sheet = workbook.Sheets[sName];
        if (!sheet || !sheet['!ref']) {
            fs.unlinkSync(req.file.path);
            return res.status(400).json({ error: 'Excel file is empty' });
        }
        // V0.106: 检测首行是否为中文说明行（合并单元格+长文本特征）
        // 如果是则自动跳过，用第二行做表头
        const rawFirstRows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
        let jsonData;
        let headerRowOffset = 0;  // 表头行偏移（行号+2 时用）
        if (rawFirstRows.length >= 2) {
            const r0 = rawFirstRows[0];
            const r1 = rawFirstRows[1];
            const r0NonEmpty = r0.filter(c => String(c || '').trim().length > 0).length;
            const r1NonEmpty = r1.filter(c => String(c || '').trim().length > 0).length;
            const r0TotalLen = r0.reduce((sum, c) => sum + String(c || '').length, 0);
            // 判定：首行 <=2 个非空列 + 总字符 >100（长文本说明）+ 第二行 >=3 个非空列（正常表头）
            if (r0NonEmpty <= 2 && r0TotalLen > 100 && r1NonEmpty >= 3) {
                const headers = r1.map(h => String(h != null ? h : ''));
                jsonData = rawFirstRows.slice(2).map(row => {
                    const obj = {};
                    headers.forEach((h, i) => { obj[h] = row[i] != null ? row[i] : ''; });
                    return obj;
                });
                headerRowOffset = 1;  // 数据行号需+3（跳过说明行+表头行）
                console.log('[import] 检测到首行说明行，已自动跳过，用第2行做表头，数据从第3行开始');
            } else {
                jsonData = XLSX.utils.sheet_to_json(sheet, { defval: '' });
            }
        } else {
            jsonData = XLSX.utils.sheet_to_json(sheet, { defval: '' });
        }
        if (jsonData.length === 0) {
            fs.unlinkSync(req.file.path);
            return res.status(400).json({ error: 'no data rows' });
        }

        // 获取列定义
        const schemaResult = await p.request()
            .input('table_name', sql.NVarChar(200), tableName)
            .query(`SELECT column_name, is_required, validation_rule
                FROM standard_table_schema WHERE table_name=@table_name ORDER BY display_order`);
        const schemaCols = schemaResult.recordset;
        const headers = Object.keys(jsonData[0]);

        // 逐行校验
        const errors = [];
        let validRows = 0, invalidRows = 0;
        for (let i = 0; i < jsonData.length; i++) {
            const row = jsonData[i];
            const rowNum = i + 2 + headerRowOffset;
            let hasErr = false;
            for (const col of schemaCols) {
                const mk = headers.find(h => h.trim().toLowerCase() === col.column_name.trim().toLowerCase());
                const val = mk != null ? String(row[mk] ?? '').trim() : '';
                if (col.is_required && val === '') {
                    errors.push({ row: rowNum, column: col.column_name, issue: 'required', value: '' });
                    hasErr = true;
                }
                if (col.validation_rule && val !== '') {
                    const rule = col.validation_rule.toUpperCase();
                    if (rule === 'NUMBER' || rule === 'DECIMAL') {
                        if (isNaN(Number(val))) {
                            errors.push({ row: rowNum, column: col.column_name, issue: 'not_number', value: val });
                            hasErr = true;
                        }
                    }
                }
            }
            if (hasErr) invalidRows++;
            else validRows++;
        }

        const totalRows = jsonData.length;

        // V0.148: 列名统一清洗（部门编号→行政单元编码 等）
        let colCleanReport = null;
        try {
            const cc = columnNameCleaner.normalizeImportData({ headers, data: jsonData }, tableName);
            // 替换 headers 和 jsonData 为清洗后的版本
            headers.length = 0;
            headers.push(...cc.jsonData.headers);
            jsonData.length = 0;
            jsonData.push(...(cc.jsonData.data));
            colCleanReport = cc.report;
        } catch (cleanErr) {
            console.warn('[import] 列名清洗失败（非致命）:', cleanErr.message);
            colCleanReport = { error: cleanErr.message };
        }

        const status = errors.length === 0 ? 'PASSED' : 'FAILED';
        const dataJson = JSON.stringify({ headers, errors });
        const vSummary = JSON.stringify({
            total: totalRows, valid: validRows, invalid: invalidRows, errors: errors.length
        });

        // 同一表+期间已存在则先删除旧记录（防止重复导入）
        const oldRec = await p.request()
            .input('tn', sql.NVarChar(200), tableName)
            .input('pd', sql.VarChar(6), period)
            .query('SELECT id FROM standard_import_data WHERE table_name=@tn AND period=@pd');
        if (oldRec.recordset.length > 0) {
            const oldId = oldRec.recordset[0].id;
            await p.request().query('DELETE FROM standard_import_rows WHERE import_id=' + oldId);
            await p.request().query('DELETE FROM standard_import_data WHERE id=' + oldId);
        }

        // 写入 import_data
        const importResult = await p.request()
            .input('period', sql.VarChar(6), period)
            .input('table_name', sql.NVarChar(200), tableName)
            .input('file_name', sql.NVarChar(500), Buffer.from(req.file.originalname, 'latin1').toString('utf8'))
            .input('row_count', sql.Int, totalRows)
            .input('status', sql.VarChar(20), status)
            .input('data_json', sql.NVarChar, dataJson)
            .input('validation_summary', sql.NVarChar, vSummary)
            .query(`INSERT INTO standard_import_data
                (period, table_name, file_name, row_count, status, data_json, import_version,
                 validation_summary, imported_at)
                OUTPUT INSERTED.id
                VALUES (@period, @table_name, @file_name, @row_count, @status, @data_json,
                    ISNULL((SELECT MAX(import_version) FROM standard_import_data
                     WHERE table_name=@table_name AND period=@period), 0) + 1,
                    @validation_summary, GETDATE())`);

        const importId = importResult.recordset[0].id;

        // V0.94: 导入后立即清洗项目编码
        let cleanupReport = null;
        try {
            const matCache = await projectCodeCleaner.loadMaterialsCache(p);
            const cr = projectCodeCleaner.cleanImportRows(matCache, jsonData);
            cleanupReport = cr.report;
            // V0.106: 更新 row_count（过滤后实际行数）
            await p.request()
                .input('newCount', sql.Int, jsonData.length)
                .input('id2', sql.Int, importId)
                .query('UPDATE standard_import_data SET row_count=@newCount WHERE id=@id2');

        } catch (cleanErr) {
            console.warn('[import] 项目编码清洗失败（非致命）:', cleanErr.message);
            cleanupReport = { error: cleanErr.message };
        }

        // V0.162: 持久化清洗报告，以便"查看校验"时回看
        try {
            await p.request()
                .input('id', sql.Int, importId)
                .input('cr', sql.NVarChar, JSON.stringify(cleanupReport))
                .query('UPDATE standard_import_data SET cleanup_report=@cr WHERE id=@id');
        } catch (_) { /* 非致命 */ }

        // 批量写 rows（使用 TVP/bulk，支持任意数量，每批500行）
        await writeImportRows(p, importId, jsonData);

        // 清理临时文件
        try { fs.unlinkSync(req.file.path); } catch (_) {}

        const blockErrors = errors;
        const resultSummary = {
            total_rows: totalRows,
            valid_rows: validRows,
            block_count: blockErrors.length,
            warn_count: 0,
            info_count: 0
        };
        const errorsPreview = blockErrors.slice(0, 50).map(e => ({
            row: e.row,
            column: e.column,
            level: 'block',
            current_value: e.value,
            message: e.issue === 'required' ? '必填列为空' : '应为数字'
        }));

        res.json({
            success: status === 'PASSED',
            import_id: importId,
            table_name: tableName,
            period: period,
            import: true,
            parsed: { rowCount: totalRows, sheet: sName },
            validation: {
                summary: resultSummary,
                error_count: blockErrors.length,
                errors_preview: errorsPreview
            },
            cleanup: cleanupReport,
            column_cleanup: colCleanReport
        });

    } catch (e) {
        logger.error('api:engine/import', e);
        if (req.file) try { fs.unlinkSync(req.file.path); } catch (_) {}
        res.status(500).json({ error: e.message });
    }
});


/**
 * V0.194: GET /api/engine/validate-columns
 * Column name consistency pre-validation - three-way consistency check
 * Checks: relationship_rules.source_column / standard_column_rules.column_name / actual import data keys
 */
app.get('/api/engine/validate-columns', async (req, res) => {
    try {
        const p = await getPool();
        const period = req.query.period || '';

        // 1. Get all enabled rules with source table info
        const rulesResult = await p.request()
            .query(`SELECT r.id, COALESCE(r.display_name, r.name) AS rule_name, r.source_table_id, r.source_column,
                       r.target_column, r.enabled, r.filters_json, r.custom_sql,
                       t.table_name, t.display_name
                    FROM relationship_rules r
                    LEFT JOIN standard_tables t ON r.source_table_id = t.id
                    WHERE r.enabled = 1
                    ORDER BY r.id`);
        const rules = rulesResult.recordset;

        if (rules.length === 0) {
            return res.json({ success: true, can_proceed: true, errors: [], warnings: [],
                summary: { total_rules: 0, passed: 0, blocked: 0, warning: 0 } });
        }

        // 2. Get all column_rules
        const colRulesResult = await p.request()
            .query('SELECT table_name, column_name, include_in_calc, rule_enabled FROM standard_column_rules ORDER BY table_name, column_name');
        const colRulesMap = {};
        for (const cr of colRulesResult.recordset) {
            if (!colRulesMap[cr.table_name]) colRulesMap[cr.table_name] = new Set();
            colRulesMap[cr.table_name].add(cr.column_name);
        }

        // 3. Get imported tables for period (if period specified)
        const importMap = {};
        const importHeaders = {};
        if (period) {
            const impResult = await p.request()
                .input('period', sql.VarChar(6), period)
                .query(`SELECT i.id, i.table_name, i.status, i.row_count,
                           t.display_name
                    FROM standard_import_data i
                    LEFT JOIN standard_tables t ON i.table_name = t.table_name
                    WHERE i.period = @period`);
            for (const row of impResult.recordset) {
                importMap[row.table_name] = { id: row.id, status: row.status, row_count: row.row_count, display_name: row.display_name };
                // Get actual data headers from first row of import_rows
                if (row.id) {
                    try {
                        const firstRow = await p.request()
                            .input('importId', sql.Int, row.id)
                            .query('SELECT TOP 1 row_data FROM standard_import_rows WHERE import_id = @importId');
                        if (firstRow.recordset.length > 0) {
                            const rd = JSON.parse(firstRow.recordset[0].row_data || '{}');
                            importHeaders[row.table_name] = new Set(Object.keys(rd));
                        }
                    } catch (_) { /* skip */ }
                }
            }
        }

        // 4. Get all standard_tables
        const allTablesResult = await p.request().query('SELECT id, table_name, display_name FROM standard_tables');
        const allTablesMap = {};
        for (const t of allTablesResult.recordset) allTablesMap[t.id] = t;

        // 5. Fuzzy match helpers
        function normalize(s) {
            return s.trim().replace(/\u3000/g, ' ').replace(/\uff08/g, '(').replace(/\uff09/g, ')').toLowerCase();
        }
        function findSimilar(target, candidates) {
            const results = [];
            const tNorm = normalize(target);
            for (const c of candidates) {
                if (c === target) continue;
                const cNorm = normalize(c);
                if (tNorm === cNorm) {
                    results.push({ column: c, reason: 'trim_or_width' });
                } else if (c.trim() === target.trim()) {
                    results.push({ column: c, reason: 'trim' });
                } else if (cNorm === tNorm) {
                    results.push({ column: c, reason: 'full_half_width' });
                } else {
                    const len = Math.max(target.length, c.length);
                    if (len > 0 && len <= 20) {
                        const dist = levenshtein(tNorm, cNorm);
                        if (dist <= 2 && dist / len <= 0.3) {
                            results.push({ column: c, reason: 'similar(dist=' + dist + ')' });
                        }
                    }
                }
            }
            return results;
        }
        function levenshtein(a, b) {
            const m = a.length, n = b.length;
            const dp = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
            for (let i = 0; i <= m; i++) dp[i][0] = i;
            for (let j = 0; j <= n; j++) dp[0][j] = j;
            for (let i = 1; i <= m; i++)
                for (let j = 1; j <= n; j++)
                    dp[i][j] = Math.min(dp[i-1][j] + 1, dp[i][j-1] + 1, dp[i-1][j-1] + (a[i-1] !== b[j-1] ? 1 : 0));
            return dp[m][n];
        }

        // 6. Check each rule
        const errors = [];
        const warnings = [];
        let checkedCount = 0;
        const reportedMissingTables = new Set();

        for (const rule of rules) {
            checkedCount++;
            const tableName = rule.table_name;
            const sourceCol = rule.source_column;
            const tableDisplay = rule.display_name || tableName;

            // Check 1: Rule references a valid table
            if (!tableName) {
                errors.push({
                    level: 'block', rule_id: rule.id, rule_name: rule.rule_name,
                    check: 'rule_table',
                    source_table_id: rule.source_table_id,
                    message: '\u89c4\u5219\u5f15\u7528\u7684 source_table_id=' + rule.source_table_id + ' \u5728 standard_tables \u4e2d\u4e0d\u5b58\u5728'
                });
                continue;
            }

            // Check 2: Source table imported for this period?
            if (period && !importMap[tableName]) {
                if (!reportedMissingTables.has(tableName)) {
                    reportedMissingTables.add(tableName);
                    warnings.push({
                        level: 'warn', table_name: tableName, display_name: tableDisplay,
                        check: 'table_not_imported',
                        message: tableDisplay + '(id=' + rule.source_table_id + ')本期(' + period + ')未导入数据，关联规则将无法执行'
                    });
                }
                continue;
            }

            // Check 3: source_column exists in column_rules?
            // Skip for custom_sql rules - they define their own data sources
            if (rule.custom_sql && rule.custom_sql.trim()) continue;
            const crSet = colRulesMap[tableName];
            if (crSet && !crSet.has(sourceCol)) {
                const similar = crSet ? findSimilar(sourceCol, [...crSet]) : [];
                const hasFuzzyMatch = similar.length > 0;
                if (!hasFuzzyMatch) {
                    errors.push({
                        level: 'block', rule_id: rule.id, rule_name: rule.rule_name,
                        check: 'rule_vs_column_rules',
                        source_column: sourceCol, table_name: tableName, display_name: tableDisplay,
                        message: '规则引用的列「' + sourceCol + '」在 ' + tableDisplay + ' 的 column_rules 中不存在',
                        similar_columns: similar,
                        suggestion: similar.length > 0 ? '是否应为「' + similar[0].column + '」？' : '请在列规则中添加该列或修正规则'
                    });
                } else {
                    warnings.push({
                        level: 'warn', rule_id: rule.id, rule_name: rule.rule_name,
                        check: 'rule_vs_column_rules_fuzzy',
                        source_column: sourceCol, table_name: tableName, display_name: tableDisplay,
                        matched_column: similar[0].column,
                        match_reason: similar[0].reason,
                        message: '规则列「' + sourceCol + '」与 column_rules 中的「' + similar[0].column + '」相似(' + similar[0].reason + ')，可能无法精确匹配',
                        fixable: similar[0].reason === 'trim' || similar[0].reason === 'trim_or_width',
                        fix_action: (similar[0].reason === 'trim' || similar[0].reason === 'trim_or_width')
                            ? { type: 'trim_column_rule', table_name: tableName, from: similar[0].column, to: sourceCol }
                            : null
                    });
                }
                continue;
            }

            // Check 4: column_rules.column_name exists in actual imported data keys?
            // Skip for custom_sql rules
            if (rule.custom_sql && rule.custom_sql.trim()) continue;
            if (period && importHeaders[tableName]) {
                const dataKeys = importHeaders[tableName];
                if (!dataKeys.has(sourceCol)) {
                    const similar = findSimilar(sourceCol, [...dataKeys]);
                    if (similar.length > 0) {
                        warnings.push({
                            level: 'warn', rule_id: rule.id, rule_name: rule.rule_name,
                            check: 'column_rules_vs_data_fuzzy',
                            source_column: sourceCol, table_name: tableName, display_name: tableDisplay,
                            matched_column: similar[0].column,
                            match_reason: similar[0].reason,
                            message: 'column_rules 列「' + sourceCol + '」与实际数据列「' + similar[0].column + '」相似(' + similar[0].reason + ')，导入文件表头可能需要修正'
                        });
                    } else {
                        errors.push({
                            level: 'block', rule_id: rule.id, rule_name: rule.rule_name,
                            check: 'column_rules_vs_data',
                            source_column: sourceCol, table_name: tableName, display_name: tableDisplay,
                            message: '列「' + sourceCol + '」在 column_rules 中存在但导入数据中无此列，Excel 表头可能不一致'
                        });
                    }
                }
            }
        }

        const blocked = errors.filter(e => e.level === 'block').length;
        const warnCount = warnings.filter(w => w.level === 'warn').length;

        res.json({
            success: true,
            can_proceed: blocked === 0,
            period: period,
            errors,
            warnings,
            summary: {
                total_rules: rules.length,
                checked: checkedCount,
                passed: checkedCount - blocked - warnCount,
                blocked,
                warning: warnCount
            }
        });
    } catch (e) {
        logger.error('api:validate-columns', e);
        res.status(500).json({ error: e.message });
    }
});

/**
 * V0.194: POST /api/engine/validate-columns/fix
 * One-click auto-fix simple column name inconsistencies (TRIM, full/half-width)
 */
app.post('/api/engine/validate-columns/fix', async (req, res) => {
    try {
        const p = await getPool();
        const { fixes } = req.body || [];
        if (!fixes || !Array.isArray(fixes) || fixes.length === 0) {
            return res.status(400).json({ error: '未指定修复项' });
        }

        let fixedCount = 0;
        const details = [];
        const seen = new Set();

        for (const fix of fixes) {
            const key = fix.table_name + '|' + fix.from + '|' + fix.to;
            if (seen.has(key)) continue;
            seen.add(key);

            if (fix.type === 'trim_column_rule') {
                const result = await p.request()
                    .input('tn', sql.NVarChar, fix.table_name)
                    .input('old_col', sql.NVarChar, fix.from)
                    .input('new_col', sql.NVarChar, fix.to)
                    .query('UPDATE standard_column_rules SET column_name = @new_col, updated_at = GETDATE() WHERE table_name = @tn AND column_name = @old_col');
                if (result.rowsAffected[0] > 0) {
                    fixedCount++;
                    details.push({ table_name: fix.table_name, from: fix.from, to: fix.to, type: 'trim', rows_affected: result.rowsAffected[0] });
                }
            } else if (fix.type === 'trim_rule_source_column') {
                const result = await p.request()
                    .input('rid', sql.Int, fix.rule_id)
                    .input('new_col', sql.NVarChar, fix.to)
                    .query('UPDATE relationship_rules SET source_column = @new_col, updated_at = GETDATE() WHERE id = @rid');
                if (result.rowsAffected[0] > 0) {
                    fixedCount++;
                    details.push({ rule_id: fix.rule_id, from: fix.from, to: fix.to, type: 'trim_rule', rows_affected: result.rowsAffected[0] });
                }
            } else if (fix.type === 'normalize_column_rules') {
                const result = await p.request()
                    .input('tn', sql.NVarChar, fix.table_name)
                    .query('UPDATE standard_column_rules SET column_name = LTRIM(RTRIM(column_name)), updated_at = GETDATE() WHERE table_name = @tn AND column_name <> LTRIM(RTRIM(column_name))');
                if (result.rowsAffected[0] > 0) {
                    fixedCount += result.rowsAffected[0];
                    details.push({ table_name: fix.table_name, type: 'global_trim', rows_affected: result.rowsAffected[0] });
                }
            }
        }

        logger.audit('validate-columns:fix', '自动修复 ' + fixedCount + ' 项: ' + JSON.stringify(details));
        res.json({ success: true, fixed_count: fixedCount, details });
    } catch (e) {
        logger.error('api:validate-columns/fix', e);
        res.status(500).json({ error: e.message });
    }
});


/**
 * GET /api/engine/imports/:importId/errors
 */
app.get('/api/engine/imports/:importId/errors', async (req, res) => {
    try {
        const p = await getPool();
        const result = await p.request().input('id', sql.Int, parseInt(req.params.importId))
            .query(`SELECT id, table_name, file_name, row_count, status, validation_summary, data_json, cleanup_report, imported_at
                FROM standard_import_data WHERE id=@id`);
        if (result.recordset.length === 0)
            return res.status(404).json({ error: 'import record not found' });
        const rec = result.recordset[0];
        let v = {}, d = {};
        try { v = JSON.parse(rec.validation_summary || '{}'); } catch (_) {}
        try { d = JSON.parse(rec.data_json || '{}'); } catch (_) {}
        // V0.162: 也返回清洗报告
        let cleanup = null;
        try { cleanup = JSON.parse(rec.cleanup_report || 'null'); } catch (_) {}
        // V0.163: 动态检查未匹配编码是否已在materials表建立
        if (cleanup && cleanup.unmatched_details && cleanup.unmatched_details.length > 0) {
            try {
                const uniqueCodes = [...new Set(cleanup.unmatched_details.map(u => u.raw))];
                const codeParams = uniqueCodes.map((_, i) => '@c' + i);
                const req2 = p.request();
                uniqueCodes.forEach((c, i) => req2.input('c' + i, sql.VarChar, c));
                const checkResult = await req2.query(
                    'SELECT material_code FROM materials WHERE material_code IN (' + codeParams.join(',') + ')'
                );
                const existingCodes = new Set(checkResult.recordset.map(r => r.material_code));
                cleanup.unmatched_details = cleanup.unmatched_details.map(u => ({
                    ...u,
                    actual_status: existingCodes.has(u.raw) ? 'created' : 'need_create'
                }));
            } catch (_) { /* 非致命 */ }
        }
        const vSummary = {
            total_rows: rec.row_count,
            valid_rows: rec.status === 'PASSED' ? rec.row_count : (rec.row_count - (d.errors?.length || 0)),
            block_count: d.errors?.length || 0,
            warn_count: d.warnings?.length || 0,
            info_count: 0
        };
        res.json({
            import_id: rec.id, table_name: rec.table_name, file_name: rec.file_name,
            row_count: rec.row_count, status: rec.status, imported_at: rec.imported_at,
            // V0.162: 清洗报告，支持"查看校验"时回看未匹配编码
            cleanup: cleanup,
            validation: {
                summary: vSummary,
                error_count: d.errors?.length || 0,
                errors: (d.errors || []).map(e => ({
                    row: e.row, column: e.column, level: 'block',
                    current_value: e.value || '', message: e.message || e.issue || ''
                }))
            }
        });
    } catch (e) {
        logger.error('api:engine/imports/errors', e);
        res.status(500).json({ error: e.message });
    }
});

/**
 * GET /api/engine/errors/:period/:tableName
 * ?annotated=1 返回标注版Excel（校验错误行红色高亮+校验结果列）
 */
app.get('/api/engine/errors/:period/:tableName', async (req, res) => {
    try {
        const p = await getPool();
        const annotated = req.query.annotated === '1';
        const result = await p.request()
            .input('period', sql.VarChar(6), req.params.period)
            .input('table_name', sql.NVarChar(200), req.params.tableName)
            .query(`SELECT TOP 1 id, period, table_name, file_name, row_count, status,
                validation_summary, data_json, cleanup_report, imported_at
                FROM standard_import_data
                WHERE period=@period AND table_name=@table_name ORDER BY id DESC`);
        if (result.recordset.length === 0)
            return res.status(404).json({ error: 'no import record' });
        const rec = result.recordset[0];

        // V0.160: 标注版Excel下载
        if (annotated) {
            // V0.164: 提取项目编码列名（避免硬编码"项目编号"）
            let projCodeKey2 = '项目编号'; // 默认兜底
            try {
                const cr2 = JSON.parse(rec.cleanup_report || 'null');
                if (cr2 && cr2.project_code_column) projCodeKey2 = cr2.project_code_column;
            } catch (_) {}

            const ExcelJS = require('exceljs');
            const wb = new ExcelJS.Workbook();
            const ws = wb.addWorksheet(rec.table_name.substring(0, 31));

            // 读取原始数据行
            let rows = [];
            try { rows = await readImportRows(p, rec.id); } catch (_) {}

            // 读取列schema（V0.161: 修复列名——display_order 而非 column_order；构建别名映射）
            let schemaCols = [];
            let colNameMap = {}; // schema名 → row_data实际键名
            try {
                const sr = await p.request()
                    .input('tn', sql.NVarChar(200), rec.table_name)
                    .query('SELECT column_name FROM standard_table_schema WHERE table_name=@tn ORDER BY display_order');
                schemaCols = sr.recordset.map(r => r.column_name);
                // 构建别名映射：schema列名 → row_data实际键名
                try {
                    const aliases = require('./engine/column-name-aliases.json');
                    const reverseMap = {};
                    for (const [standardName, aliasList] of Object.entries(aliases)) {
                        if (standardName.startsWith('_')) continue;
                        for (const alias of aliasList) {
                            reverseMap[alias] = standardName;
                        }
                    }
                    for (const sc of schemaCols) {
                        colNameMap[sc] = reverseMap[sc] || sc;
                    }
                } catch (_) {
                    // 无别名文件，使用原始名称
                    for (const sc of schemaCols) colNameMap[sc] = sc;
                }
            } catch (_) {}

            // 解析校验错误（按行号索引）
            let rowErrors = {};
            let d = {};
            try { d = JSON.parse(rec.data_json || '{}'); } catch (_) {}
            if (d.errors && Array.isArray(d.errors)) {
                d.errors.forEach(e => {
                    const rn = e.row || e.row_number || 0;
                    if (!rowErrors[rn]) rowErrors[rn] = [];
                    rowErrors[rn].push(e.message || e.issue || '校验未通过');
                });
            }

            // 表头行
            const headerStyle = { font: { bold: true, color: { argb: 'FFFFFFFF' } }, fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4472C4' } } };
            const errHeaderStyle = { font: { bold: true, color: { argb: 'FFC00000' } } };

            if (schemaCols.length > 0) {
                schemaCols.forEach((colName, i) => {
                    const cell = ws.getCell(1, i + 1);
                    cell.value = colName;
                    cell.font = headerStyle.font;
                    cell.fill = headerStyle.fill;
                });
            } else if (rows.length > 0) {
                Object.keys(rows[0]).filter(k => !k.startsWith('_')).forEach((k, i) => {
                    const cell = ws.getCell(1, i + 1);
                    cell.value = k;
                    cell.font = headerStyle.font;
                    cell.fill = headerStyle.fill;
                });
            }
            // V0.160: 三列标注 — 清洗状态 | 校验结果
            const dataColCount = Math.max((schemaCols.length || (rows.length > 0 ? Object.keys(rows[0]).filter(k => !k.startsWith('_')).length : 1)), 1);
            const cleanCol = dataColCount + 1;
            const annCol = dataColCount + 2;

            // 清洗状态表头
            const cleanHeaderCell = ws.getCell(1, cleanCol);
            cleanHeaderCell.value = '清洗状态';
            cleanHeaderCell.font = { bold: true, color: { argb: 'FF006100' } };
            cleanHeaderCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFC6EFCE' } };

            // 校验结果表头
            const annCell = ws.getCell(1, annCol);
            annCell.value = '校验结果';
            annCell.font = errHeaderStyle.font;
            annCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF2CC' } };

            // 颜色定义
            const redFill    = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFC7CE' } };
            const yellowFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFFCC' } };
            const greenFill  = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFC6EFCE' } };
            const orangeFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFD7B5' } };

            for (let i = 0; i < rows.length; i++) {
                const row = rows[i];
                const rowNum = i + 2; // Excel row (1-based, header is row 1)
                let hasErr = false;
                let errMsgs = [];

                // 写数据列
                if (schemaCols.length > 0) {
                    schemaCols.forEach((colName, ci) => {
                        const cell = ws.getCell(rowNum, ci + 1);
                        const actualKey = colNameMap[colName] || colName;
                        cell.value = row[actualKey] !== undefined ? row[actualKey] : '';
                    });
                } else {
                    const keys = Object.keys(row).filter(k => !k.startsWith('_'));
                    keys.forEach((k, ci) => {
                        ws.getCell(rowNum, ci + 1).value = row[k] !== undefined ? row[k] : '';
                    });
                }

                // ---- V0.160: 项目编码清洗三色标记（使用实际检测到的列名）----
                const origCode = (row[projCodeKey2] != null) ? String(row[projCodeKey2]).trim() : '';
                const hasStoredClean = '_project_code' in row;
                const cleanVal = row._project_code;
                let cleanStatus = '', cleanFill = null;

                if (!origCode || origCode === '' || origCode === '0') {
                    // 空项目号 → 黄色标记
                    cleanStatus = '空项目号';
                    cleanFill = yellowFill;
                } else if (!hasStoredClean || cleanVal === undefined || cleanVal === null) {
                    // 有原始项目号但无法匹配 → 红色标记
                    cleanStatus = '未匹配: ' + origCode;
                    cleanFill = redFill;
                } else if (String(cleanVal) !== origCode) {
                    // 清洗成功 → 绿色标记
                    cleanStatus = '已清洗: ' + origCode + ' → ' + cleanVal;
                    cleanFill = greenFill;
                }
                // 精确匹配则 cleanStatus 为空，不填颜色

                // ---- 校验错误检查（优先级最高） ----
                const checkKeys = [i + 1, i + 2, i]; // try 1-based, 2-based (header offset), 0-based
                for (const rk of checkKeys) {
                    if (rowErrors[rk]) { hasErr = true; errMsgs = errMsgs.concat(rowErrors[rk]); break; }
                }

                // 写清洗状态列
                const cleanDataCell = ws.getCell(rowNum, cleanCol);
                if (cleanStatus) {
                    cleanDataCell.value = cleanStatus;
                    cleanDataCell.font = { size: 10 };
                }

                // 写校验结果列
                const annDataCell = ws.getCell(rowNum, annCol);
                if (hasErr) {
                    annDataCell.value = errMsgs.join('; ');
                    annDataCell.font = { color: { argb: 'FFC00000' } };
                }

                // 整行填色（校验错误优先 → 清洗状态次之）
                if (hasErr) {
                    for (let ci = 1; ci <= annCol; ci++) {
                        ws.getCell(rowNum, ci).fill = redFill;
                    }
                } else if (cleanFill) {
                    for (let ci = 1; ci <= annCol; ci++) {
                        ws.getCell(rowNum, ci).fill = cleanFill;
                    }
                }
            }

            // 列宽
            ws.columns.forEach(col => { if (col) col.width = Math.min(40, Math.max(12, (col.width || 15))); });

            // 写入响应
            res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
            const safeName = (rec.file_name || rec.table_name).replace(/[^\x00-\x7F]/g, '').replace(/[^a-zA-Z0-9._-]/g, '_').substring(0, 50);
            const filename = safeName + '_annotated.xlsx';
            res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
            await wb.xlsx.write(res);
            res.end();
            return;
        }

        // 原有JSON返回
        let v = {}, d = {};
        try { v = JSON.parse(rec.validation_summary || '{}'); } catch (_) {}
        try { d = JSON.parse(rec.data_json || '{}'); } catch (_) {}
        const vSummary2 = {
            total_rows: rec.row_count,
            valid_rows: rec.status === 'PASSED' ? rec.row_count : (rec.row_count - (d.errors?.length || 0)),
            block_count: d.errors?.length || 0,
            warn_count: d.warnings?.length || 0,
            info_count: 0
        };
        res.json({
            table_name: rec.table_name, file_name: rec.file_name, period: rec.period,
            row_count: rec.row_count, imported_at: rec.imported_at,
            validation: {
                summary: vSummary2,
                error_count: d.errors?.length || 0,
                errors: (d.errors || []).map(e => ({
                    row: e.row, column: e.column, level: 'block',
                    current_value: e.value || '', message: e.message || e.issue || ''
                }))
            }
        });
    } catch (e) {
        logger.error('api:engine/errors', e);
        res.status(500).json({ error: e.message });
    }
});

/**
 * POST /api/engine/tables/:tableName/clean
 */
app.post('/api/engine/tables/:tableName/clean', async (req, res) => {
    try {
        const p = await getPool();
        const period = (req.body && req.body.period) || (req.query && req.query.period) || '202604';
        const result = await p.request()
            .input('period', sql.VarChar(6), period)
            .input('table_name', sql.NVarChar(200), req.params.tableName)
            .query(`UPDATE standard_import_data SET status='CLEANED'
                WHERE period=@period AND table_name=@table_name`);
        res.json({ success: true, cleaned: result.rowsAffected[0] > 0 });
    } catch (e) {
        logger.error('api:engine/tables/clean', e);
        res.status(500).json({ error: e.message });
    }
});

/**
 * POST /api/engine/tables/:tableName/unlock
 */
app.post('/api/engine/tables/:tableName/unlock', async (req, res) => {
    try {
        const p = await getPool();
        const period = (req.body && req.body.period) || (req.query && req.query.period) || '202604';
        const result = await p.request()
            .input('period', sql.VarChar(6), period)
            .input('table_name', sql.NVarChar(200), req.params.tableName)
            .query(`UPDATE standard_import_data SET status='CLEANED'
                WHERE period=@period AND table_name=@table_name AND status='LOCKED'`);
        res.json({ success: true, unlocked: result.rowsAffected[0] > 0 });
    } catch (e) {
        logger.error('api:engine/tables/unlock', e);
        res.status(500).json({ error: e.message });
    }
});

/**
 * POST /api/engine/tables/:tableName/bypass-validation (V0.95)
 * 测试模式：对非严重校验错误的表予以放行，直接标记为 PASSED
 * 仅在 config.testMode.bypass_validation = true 时可用
 */
app.post('/api/engine/tables/:tableName/bypass-validation', async (req, res) => {
    try {
        const config = require('./config.js');
        if (!config.testMode || !config.testMode.bypass_validation) {
            return res.status(403).json({
                error: '放行功能已关闭',
                hint: '测试阶段已结束，请通过正常校验流程导入数据。如需重新开启，修改 config.js 中 testMode.bypass_validation = true'
            });
        }
        const p = await getPool();
        const period = (req.body && req.body.period) || (req.query && req.query.period) || '202604';
        const tableName = req.params.tableName;

        // 检查当前状态
        const statusRes = await p.request()
            .input('period', sql.VarChar(6), period)
            .input('table_name', sql.NVarChar(200), tableName)
            .query('SELECT status FROM standard_tables WHERE table_name=@table_name'); // V0.96: 改查config表

        if (statusRes.recordset.length === 0) {
            return res.status(404).json({ error: '未找到该表的导入记录' });
        }

        const currentStatus = statusRes.recordset[0].status;
        const allowedStatuses = ['FAILED', 'WARNING']; // V0.96: 只有FAILED和WARNING需要放行，查standard_import_config
        if (!allowedStatuses.includes(currentStatus)) {
            return res.status(400).json({
                error: '当前状态不允许放行',
                current_status: currentStatus,
                allowed_statuses: allowedStatuses
            });
        }

        // 放行：标记为 PASSED（跳过校验阻断）
        const result = await p.request()
            .input('period', sql.VarChar(6), period)
            .input('table_name', sql.NVarChar(200), tableName)
            .query(`UPDATE standard_tables SET status='PASSED'
                WHERE table_name=@table_name`);

        res.json({
            success: true,
            bypassed: result.rowsAffected[0] > 0,
            message: '✅ 已放行！该表状态标记为「校验通过」，可进入下一步。',
            note: '⚠️ 测试阶段临时放行，正式上线前请确保数据质量。'
        });
    } catch (e) {
        logger.error('api:engine/tables/bypass-validation', e);
        res.status(500).json({ error: e.message });
    }
});

/**
 * GET /api/engine/tables/:tableName/preview?period=202604&limit=20
 */
app.get('/api/engine/tables/:tableName/preview', async (req, res) => {
    try {
        const p = await getPool();
        const period = req.query.period || '202604';
        const limit = Math.min(parseInt(req.query.limit) || 20, 200);
        const ir = await p.request()
            .input('period', sql.VarChar(6), period)
            .input('table_name', sql.NVarChar(200), req.params.tableName)
            .query(`SELECT TOP 1 id FROM standard_import_data
                WHERE period=@period AND table_name=@table_name ORDER BY id DESC`);
        if (ir.recordset.length === 0)
            return res.json({ rows: [], total: 0 });
        const importId = ir.recordset[0].id;
        const rs = await p.request().input('import_id', sql.Int, importId)
            .query(`SELECT TOP ${limit} row_index, row_data
                FROM standard_import_rows WHERE import_id=@import_id ORDER BY row_index`);
        const tr = await p.request().input('import_id', sql.Int, importId)
            .query(`SELECT COUNT(*) AS cnt FROM standard_import_rows WHERE import_id=@import_id`);
        const rows = rs.recordset.map(r => {
            try {
                const o = JSON.parse(r.row_data);
                o.__row = r.row_index;
                return o;
            } catch (_) {
                return { __raw: r.row_data, __row: r.row_index };
            }
        });
        const columns = rows.length > 0 ? Object.keys(rows[0]).filter(k => k !== '__row') : [];
        res.json({ rows, total: tr.recordset[0].cnt, columns });
    } catch (e) {
        logger.error('api:engine/tables/preview', e);
        res.status(500).json({ error: e.message });
    }
});



/**
 * GET /api/engine/imports/:importId/annotated-progress
 * SSE — 生成标注版Excel并推送进度，done时返回cacheId供下载
 */
app.get('/api/engine/imports/:importId/annotated-progress', async (req, res) => {
    try {
        const p = await getPool();
        const importId = parseInt(req.params.importId);
        const result = await p.request().input('id', sql.Int, importId)
            .query('SELECT id, table_name, status, row_count, file_name, cleanup_report FROM standard_import_data WHERE id=@id');
        res.setHeader('Content-Type', 'text/event-stream');
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Connection', 'keep-alive');
        if (result.recordset.length === 0) {
            res.write('data: ' + JSON.stringify({ type: 'error', message: 'not found' }) + '\n\n');
            res.end(); return;
        }
        const rec = result.recordset[0];
        const send = (data) => { try { res.write('data: ' + JSON.stringify(data) + '\n\n'); } catch(_) {} };

        // V0.164: 提取清洗报告中的项目编码列名（可能是"项目编号"/"项目线号"/"设备档案"等）
        let cleanupReport = null, projCodeKey = '项目编号'; // 默认兜底
        try { cleanupReport = JSON.parse(rec.cleanup_report || 'null'); } catch (_) {}
        if (cleanupReport && cleanupReport.project_code_column) projCodeKey = cleanupReport.project_code_column;

        send({ stage: 'processing', percent: 5, message: '正在读取数据...' });
        let rows = [];
        try { rows = await readImportRows(p, importId); } catch (_) {}
        send({ stage: 'processing', percent: 20, message: `已读取 ${rows.length} 行` });

        // 读schema
        let schemaCols = [];
        try {
            const sr = await p.request().input('tn', sql.NVarChar(200), rec.table_name)
                .query('SELECT column_name, display_name FROM standard_table_schema WHERE table_name=@tn ORDER BY column_order');
            schemaCols = sr.recordset;
        } catch (_) {}

        send({ stage: 'processing', percent: 30, message: '正在解析校验结果...' });
        // 解析校验错误
        const errResult = await p.request().input('id', sql.Int, importId)
            .query('SELECT data_json FROM standard_import_data WHERE id=@id');
        let rowErrors = {};
        if (errResult.recordset.length > 0) {
            try {
                const d = JSON.parse(errResult.recordset[0].data_json || '{}');
                if (d.errors && Array.isArray(d.errors)) {
                    d.errors.forEach(e => {
                        const rn = e.row || e.row_number || 0;
                        if (!rowErrors[rn]) rowErrors[rn] = [];
                        rowErrors[rn].push(e.message || e.issue || '校验未通过');
                    });
                }
            } catch (_) {}
        }

        send({ stage: 'processing', percent: 40, message: '正在生成Excel...' });
        const ExcelJS = require('exceljs');
        const wb = new ExcelJS.Workbook();
        const ws = wb.addWorksheet(rec.table_name.substring(0, 31));
        const headerStyle = { font: { bold: true, color: { argb: 'FFFFFFFF' } }, fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4472C4' } } };

        // V0.164: 构建列名别名映射（统一 schema 列名与 row_data 实际键名）
        let colNameMap = {};
        try {
            const aliases = require('./engine/column-name-aliases.json');
            const reverseMap = {};
            for (const [standardName, aliasList] of Object.entries(aliases)) {
                if (standardName.startsWith('_')) continue;
                for (const alias of aliasList) reverseMap[alias] = standardName;
            }
            for (const sc of schemaCols) colNameMap[sc.column_name] = reverseMap[sc.column_name] || sc.column_name;
        } catch (_) {
            for (const sc of schemaCols) colNameMap[sc.column_name] = sc.column_name;
        }

        // 数据列表头
        const dataColKeys = []; // 实际写 Excel 的列顺序
        if (schemaCols.length > 0) {
            schemaCols.forEach((sc, i) => {
                const cell = ws.getCell(1, i + 1);
                cell.value = sc.display_name || sc.column_name;
                cell.font = headerStyle.font; cell.fill = headerStyle.fill;
                dataColKeys.push(sc.column_name);
            });
        } else if (rows.length > 0) {
            const keys = Object.keys(rows[0]).filter(k => !k.startsWith('_'));
            keys.forEach((k, i) => {
                const cell = ws.getCell(1, i + 1);
                cell.value = k; cell.font = headerStyle.font; cell.fill = headerStyle.fill;
                dataColKeys.push(k);
            });
        }
        const dataColCount = Math.max(dataColKeys.length, 1);
        const cleanCol = dataColCount + 1;
        const annCol   = dataColCount + 2;

        // 清洗状态表头
        const cleanHeaderCell = ws.getCell(1, cleanCol);
        cleanHeaderCell.value = '清洗状态';
        cleanHeaderCell.font = { bold: true, color: { argb: 'FF006100' } };
        cleanHeaderCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFC6EFCE' } };

        // 校验结果表头
        const annHeaderCell = ws.getCell(1, annCol);
        annHeaderCell.value = '校验结果';
        annHeaderCell.font = { bold: true, color: { argb: 'FFC00000' } };
        annHeaderCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF2CC' } };

        send({ stage: 'processing', percent: 50, message: '正在写入数据行...' });
        const redFill    = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFC7CE' } };
        const yellowFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFFCC' } };
        const greenFill  = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFC6EFCE' } };
        const orangeFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFD7B5' } };
        const batchSize = 100;
        for (let i = 0; i < rows.length; i++) {
            const row = rows[i];
            const rowNum = i + 2;
            let hasErr = false, errMsgs = [];

            // 写数据列（使用别名映射）
            dataColKeys.forEach((colName, ci) => {
                const cell = ws.getCell(rowNum, ci + 1);
                const actualKey = colNameMap[colName] || colName;
                cell.value = row[actualKey] !== undefined ? row[actualKey] : '';
            });

            // V0.164: 三色标记 —— 项目编码清洗状态（使用实际检测到的列名）
            const origCode = (row[projCodeKey] != null) ? String(row[projCodeKey]).trim() : '';
            const hasStoredClean = '_project_code' in row;
            const cleanVal = row._project_code;
            let cleanStatus = '', cleanFill = null;

            if (!origCode || origCode === '' || origCode === '0') {
                cleanStatus = '空项目号';
                cleanFill = yellowFill;
            } else if (!hasStoredClean || cleanVal === undefined || cleanVal === null) {
                cleanStatus = '未匹配: ' + origCode;
                cleanFill = redFill;
            } else if (String(cleanVal) !== origCode) {
                cleanStatus = '已清洗: ' + origCode + ' → ' + cleanVal;
                cleanFill = greenFill;
            }

            // 校验错误检查
            for (const rk of [i + 1, i + 2, i]) {
                if (rowErrors[rk]) { hasErr = true; errMsgs = errMsgs.concat(rowErrors[rk]); break; }
            }

            // 写清洗状态列
            if (cleanStatus) {
                ws.getCell(rowNum, cleanCol).value = cleanStatus;
                ws.getCell(rowNum, cleanCol).font = { size: 10 };
            }

            // 写校验结果列
            if (hasErr) {
                ws.getCell(rowNum, annCol).value = errMsgs.join('; ');
                ws.getCell(rowNum, annCol).font = { color: { argb: 'FFC00000' } };
            }

            // 整行填色（校验错误优先 → 清洗状态次之）
            if (hasErr) {
                for (let ci = 1; ci <= annCol; ci++) ws.getCell(rowNum, ci).fill = redFill;
            } else if (cleanFill) {
                for (let ci = 1; ci <= annCol; ci++) ws.getCell(rowNum, ci).fill = cleanFill;
            }

            if (i % batchSize === 0 && i > 0) {
                send({ stage: 'processing', percent: 50 + Math.floor(40 * i / rows.length), message: `已写入 ${i}/${rows.length} 行...` });
            }
        }
        ws.columns.forEach(col => { if (col) col.width = Math.min(40, Math.max(12, (col.width || 15))); });

        send({ stage: 'processing', percent: 95, message: '正在打包文件...' });
        const buffer = await wb.xlsx.writeBuffer();
        const cacheId = 'annot_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6);
        annotatedCache.set(cacheId, {
            buffer, ts: Date.now(),
            filename: (rec.file_name || rec.table_name) + '_校验标注.xlsx'
        });

        send({ stage: 'done', percent: 100, message: '生成完成，下载即将开始...', cacheId });
        res.end();
    } catch (e) {
        logger.error('api:engine/imports/annotated-progress', e);
        try { res.write('data: ' + JSON.stringify({ type: 'error', stage: 'error', message: e.message }) + '\n\n'); res.end(); } catch(_) { res.status(500).end(); }
    }
});

/**
 * GET /api/engine/annotated-download/:cacheId
 * 下载缓存的标注版Excel
 */
app.get('/api/engine/annotated-download/:cacheId', async (req, res) => {
    const entry = annotatedCache.get(req.params.cacheId);
    if (!entry) return res.status(404).json({ error: '文件已过期，请重新生成' });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(entry.filename)}"`);
    res.send(Buffer.from(entry.buffer));
});


// ==================== 引擎执行 API ====================

/**
 * V0.160: Async engine step execution helper
 * Runs engine step in background and updates engineTasks map
 */
async function _processEngineStepAsync(taskId, step, period, operator) {
    let pool = null;
    try {
        engineTasks.get(taskId).message = `正在获取数据库连接...`;
        pool = await getPool();
        
        const stepStatusMap = {
            3: { nextStatus: 'INTERMED',  nextStep: 3, name: '中间表生成' },
            4: { nextStatus: 'SUMMARIZED',nextStep: 4, name: '汇总表生成' }
        };
        const target = stepStatusMap[step];
        if (!target) { engineTasks.get(taskId).status = 'error'; engineTasks.get(taskId).error = '无效步骤'; return; }
        
        let summary = null;
        
        if (step === 3) {
            engineTasks.get(taskId).message = `正在执行 Step 3：中间表生成（74条规则）...`;
            const execResult = await engineExecutor.executeStep(3, period, pool, operator);
            summary = execResult;
            
            if (execResult.has_unmatched && !(cfg.testMode && cfg.testMode.bypass_validation)) {
                engineTasks.get(taskId).status = 'blocked';
                engineTasks.get(taskId).error = '存在未匹配的项目编码，请修正工时表后重新导入和清洗。';
                engineTasks.get(taskId).result = { code_cleaning: execResult.code_cleaning };
                return;
            }
        } else if (step === 4) {
            engineTasks.get(taskId).message = `正在执行 Step 4：汇总表生成...`;
            const execResult = await engineExecutor.executeStep(4, period, pool, operator);
            summary = execResult;
        }
        
        // Update period status
        engineTasks.get(taskId).message = `正在更新引擎状态...`;
        await engineSchema.updatePeriodStatus(pool, period, target.nextStep, target.nextStatus);
        
        // Log
        const logReq = new sql.Request(pool);
        logReq.input('p', sql.VarChar(6), period);
        logReq.input('step', sql.Int, step);
        logReq.input('status', sql.VarChar(20), 'COMPLETED');
        logReq.input('operator', sql.NVarChar(50), operator);
        const logSummary = summary ? JSON.stringify(summary) : `异步执行 Step ${step}：${target.name} → ${target.nextStatus}`;
        logReq.input('summary', sql.NVarChar(sql.MAX), logSummary);
        await logReq.query(`
            INSERT INTO engine_execution_log (period, step, status, operator, summary, started_at, completed_at)
            VALUES (@p, @step, @status, @operator, @summary, GETDATE(), GETDATE())
        `);
        
        engineTasks.get(taskId).status = 'completed';
        engineTasks.get(taskId).message = `Step ${step}（${target.name}）执行完成 → ${target.nextStatus}`;
        engineTasks.get(taskId).result = {
            success: true, step, step_name: target.name,
            next_status: target.nextStatus, next_step: target.nextStep,
            period, summary
        };
        
        logger.system(`engine:execute-step-async ${period} Step${step} → ${target.nextStatus}`);
    } catch (e) {
        logger.error('engine:execute-step-async error', e);
        const task = engineTasks.get(taskId);
        if (task) { task.status = 'error'; task.error = e.message; }
    } finally {
        if (pool) try { pool.close(); } catch(_) {}
    }
}

/**
 * POST /api/engine/execute-step
 * 执行引擎某一步，驱动状态机推进
 * Body: { period, step, async } — step 1-5, async=true 用于耗时步骤(3/4)
 */
app.post('/api/engine/execute-step', async (req, res) => {
    try {
        const p = await getPool();
        const period = (req.body && req.body.period) || (req.query && req.query.period) || '202604';
        const step = parseInt(req.body.step) || 1;
        const operator = req.session.user ? req.session.user.display_name : (req.body.operator || '系统');

        const current = await engineSchema.getPeriodStatus(p, period);
        const currentStep = current.current_step || 0;
        const currentStatus = current.status || 'IDLE';

        // 状态校验：只能执行下一步
        if (step !== currentStep + 1 && step !== currentStep) {
            return res.status(400).json({
                success: false,
                error: `当前引擎状态为 ${currentStatus}（Step ${currentStep}），只能执行 Step ${currentStep + 1}`,
                current_step: currentStep,
                current_status: currentStatus
            });
        }

        // 重放当前步骤（step === currentStep 且 status 匹配）
        const isReplay = (step === currentStep);

        const stepStatusMap = {
            1: { nextStatus: 'PREPARED',  nextStep: 1, name: '数据准备' },
            2: { nextStatus: 'RELATED',   nextStep: 2, name: '关系表处理' },
            3: { nextStatus: 'INTERMED',  nextStep: 3, name: '中间表生成' },
            4: { nextStatus: 'SUMMARIZED',nextStep: 4, name: '汇总表生成' },
            5: { nextStatus: 'CLOSED',    nextStep: 5, name: '关账&报表' }
        };

        const target = stepStatusMap[step];
        if (!target) {
            return res.status(400).json({ success: false, error: `无效步骤: ${step}` });
        }

        req._engineSummary = null;

        if (step === 1) {
            // --- 数据准备：检查所有表是否已导入、校验、清洗、锁定 ---
            const importRows = await p.request()
                .input('p', sql.VarChar(6), period)
                .query(`SELECT i.table_name, i.file_name, i.row_count, i.status, i.imported_at,
                           t.display_name, t.module
                    FROM standard_import_data i
                    LEFT JOIN standard_tables t ON i.table_name = t.table_name
                    WHERE i.period = @p ORDER BY i.imported_at DESC`);
            const rows = importRows.recordset;
            if (rows.length === 0) {
                return res.status(400).json({ success: false, error: `期间 ${period} 尚未导入任何标准表`, hint: '/engine/import' });
            }
            const allTables = await p.request().query(`SELECT table_name, display_name FROM standard_tables`);
            const definedNames = allTables.recordset.map(r => r.table_name);
            const importedNames = rows.map(r => r.table_name);
            const missingTables = definedNames.filter(name => !importedNames.includes(name));
            const totalRows = rows.reduce((sum, r) => sum + (r.row_count || 0), 0);

            // 统计各状态表数
            const statusStats = { PASSED: 0, FAILED: 0, WARNING: 0, CLEANED: 0, LOCKED: 0, UPLOADED: 0 };
            rows.forEach(r => {
                const st = r.status || '';
                if (statusStats.hasOwnProperty(st)) statusStats[st]++;
            });
            const uncleanedCount = rows.length - statusStats.CLEANED - statusStats.LOCKED;

            // 检查：所有表是否都已清洗/锁定
            if (uncleanedCount > 0) {
                return res.status(400).json({
                    success: false,
                    error: `还有 ${uncleanedCount} 张表未完成清洗。请逐表校验并确认清洗后再执行。`,
                    hint: '/engine/import',
                    uncleaned_count: uncleanedCount
                });
            }

            // V0.194: Column name consistency pre-validation
            // Check rule source_columns vs column_rules vs actual data keys
            try {
                const vResult = await p.request()
                    .query(`SELECT r.id, COALESCE(r.display_name, r.name) AS rule_name, r.source_table_id, r.source_column,
                               r.custom_sql,
                               t.table_name, t.display_name
                            FROM relationship_rules r
                            LEFT JOIN standard_tables t ON r.source_table_id = t.id
                            WHERE r.enabled = 1`);
                const vRules = vResult.recordset;
                if (vRules.length > 0) {
                    const vColRules = await p.request()
                        .query('SELECT table_name, column_name FROM standard_column_rules');
                    const vColMap = {};
                    for (const vcr of vColRules.recordset) {
                        if (!vColMap[vcr.table_name]) vColMap[vcr.table_name] = new Set();
                        vColMap[vcr.table_name].add(vcr.column_name);
                    }
                    // Get import headers
                    const vImpMap = {};
                    for (const impRow of rows) {
                        try {
                            const vfr = await p.request()
                                .input('iid', sql.Int, impRow.id || 0)
                                .query('SELECT TOP 1 row_data FROM standard_import_rows WHERE import_id = @iid');
                            if (vfr.recordset.length > 0) {
                                const vrd = JSON.parse(vfr.recordset[0].row_data || '{}');
                                vImpMap[impRow.table_name] = new Set(Object.keys(vrd));
                            }
                        } catch (_) {}
                    }
                    const vErrors = [];
                    for (const vRule of vRules) {
                        const vtn = vRule.table_name;
                        const vsc = vRule.source_column;
                        if (!vtn) { vErrors.push('规则#' + vRule.id + ' ' + vRule.rule_name + ': source_table_id=' + vRule.source_table_id + ' 不存在'); continue; }
                        if (vRule.custom_sql && vRule.custom_sql.trim()) continue;
                        const vcrSet = vColMap[vtn] || new Set();
                        if (!vcrSet.has(vsc)) { vErrors.push('规则#' + vRule.id + ' ' + vRule.rule_name + ': 列「' + vsc + '」在 ' + (vRule.display_name || vtn) + ' 的column_rules中不存在'); continue; }
                        const vdk = vImpMap[vtn];
                        if (vdk && !vdk.has(vsc)) { vErrors.push('规则#' + vRule.id + ' ' + vRule.rule_name + ': 列「' + vsc + '」在导入数据中无此列'); }
                    }
                    if (vErrors.length > 0) {
                        return res.status(409).json({
                            success: false,
                            blocked: true,
                            reason: 'column_mismatch',
                            error: '列名一致性校验失败，发现 ' + vErrors.length + ' 个不匹配项。请先修复后再执行引擎。',
                            column_validation: { error_count: vErrors.length, errors: vErrors },
                            hint: '/engine'
                        });
                    }
                }
            } catch (vErr) {
                console.warn('[Step1] column validation check failed (non-blocking):', vErr.message);
            }

            req._engineSummary = {
                step: 'data_prep',
                period,
                total_tables_defined: definedNames.length,
                total_imported: rows.length,
                total_rows: totalRows,
                ...statusStats,
                tables: rows.map(r => ({
                    name: r.table_name,
                    display: r.display_name || r.table_name,
                    module: r.module || '',
                    file: r.file_name || '',
                    rows: r.row_count || 0,
                    status: r.status,
                    imported_at: r.imported_at
                })),
                missing_tables: missingTables
            };
        }

        if (step === 2) {
            // Step 2：检查是否有启用规则（从DB表读取）
            try {
                const r = await p.request().query("SELECT COUNT(*) AS cnt FROM relationship_rules WHERE enabled = 1");
                if (r.recordset[0].cnt === 0) {
                    return res.status(400).json({
                        success: false,
                        error: '尚未配置任何映射规则，请先在关系编辑器中配置',
                        hint: '/relationship-rules'
                    });
                }
            } catch (_) {
                return res.status(400).json({
                    success: false,
                    error: '关系规则表读取失败，请检查数据库连接',
                    hint: '/relationship-rules'
                });
            }
        }

        // V0.160: Async mode for slow steps (3,4)
        const asyncMode = (req.body && req.body.async === true) || (req.query && req.query.async === 'true');
        if (asyncMode && (step === 3 || step === 4)) {
            const taskId = 'eng_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6);
            engineTasks.set(taskId, {
                taskId, step, period, status: 'running',
                message: `正在启动 Step ${step} 异步执行...`,
                createdAt: Date.now()
            });
            // Run in background — do not await
            _processEngineStepAsync(taskId, step, period, operator);
            return res.json({
                success: true, async: true, taskId, step,
                message: `Step ${step} 异步任务已启动`,
                step_name: target.name
            });
        }

        if (step === 3) {
            // Step 3：执行中间表生成（调用 engine/executor.js）
            try {
                const execResult = await engineExecutor.executeStep(3, period, p, operator);
                req._engineSummary = execResult;

                // V2.0: 阻断检查 — 存在未匹配的项目编码时，禁止推进
                // V0.141: testMode.bypass_validation 为 true 时，放行（仅警告不阻断）
                if (execResult.has_unmatched && !(cfg.testMode && cfg.testMode.bypass_validation)) {
                    const unmatchedCount = (execResult.code_cleaning && execResult.code_cleaning.errors)
                        ? execResult.code_cleaning.errors.length : 0;
                    return res.status(409).json({
                        success: false,
                        blocked: true,
                        reason: 'unmatched_project_codes',
                        error: `Step 3 完成，但发现 ${unmatchedCount} 条项目编码无法匹配。`
                            + `请修正工时表中的项目编码后重新导入和清洗，再执行引擎。`,
                        step: 3,
                        code_cleaning: execResult.code_cleaning,
                        hint: '/engine/import'
                    });
                }
            } catch (execErr) {
                return res.status(500).json({
                    success: false,
                    error: 'Step 3 执行失败：' + execErr.message,
                    step: 3
                });
            }
        }

        if (step === 4) {
            // Step 4：执行汇总表生成（调用 engine/executor.js）
            try {
                const execResult = await engineExecutor.executeStep(4, period, p, operator);
                req._engineSummary = execResult;
            } catch (execErr) {
                return res.status(500).json({
                    success: false,
                    error: 'Step 4 执行失败：' + execErr.message,
                    step: 4
                });
            }
        }

        if (step === 5) {
            // Step 5：关账确认 — 同步更新 accounting_periods 状态和期末余额
            try {
                // 计算期末余额 & 累计（期初 + 本期发生额）
                await p.request()
                    .input('ym', sql.VarChar(6), period)
                    .query(`
                        UPDATE cost_summary_v2
                        SET
                            closing_balance_material = ISNULL(opening_balance_material, 0) + ISNULL(material_grand_total, 0),
                            closing_balance_labor   = ISNULL(opening_balance_labor, 0) + ISNULL(labor_grand_total, 0),
                            closing_balance_oh      = ISNULL(opening_balance_oh, 0) + ISNULL(oh_grand_total, 0),
                            cumulative_material = ISNULL(opening_balance_material, 0) + ISNULL(material_grand_total, 0),
                            cumulative_labor   = ISNULL(opening_balance_labor, 0) + ISNULL(labor_grand_total, 0),
                            cumulative_oh      = ISNULL(opening_balance_oh, 0) + ISNULL(oh_grand_total, 0)
                        WHERE year_month = @ym
                    `);

                // 生成"期初"和"累计" period_type 行（供 workspace/summary API 跨期查询）
                // "期初" = 上期结转（opening_balance），"累计" = 期初 + 本期
                await p.request()
                    .input('ym', sql.VarChar(6), period)
                    .query(`
                        -- 删除旧期初/累计（如有），准备重写
                        DELETE FROM cost_summary_v2 WHERE year_month = @ym AND period_type IN ('期初', '累计');

                        -- 从"本期"行复制生成"期初"行
                        INSERT INTO cost_summary_v2 (
                            year_month, period_type, material_code, material_name,
                            material_grand_total, labor_grand_total, oh_grand_total,
                            internal_total, sale_total, cost_total
                        )
                        SELECT @ym, '期初', material_code, material_name,
                            opening_balance_material, opening_balance_labor, opening_balance_oh,
                            ISNULL(opening_balance_material,0) + ISNULL(opening_balance_labor,0) + ISNULL(opening_balance_oh,0),
                            0,
                            ISNULL(opening_balance_material,0) + ISNULL(opening_balance_labor,0) + ISNULL(opening_balance_oh,0)
                        FROM cost_summary_v2
                        WHERE year_month = @ym AND period_type = '本期';

                        -- 从"本期"行复制生成"累计"行（期初 + 本期）
                        INSERT INTO cost_summary_v2 (
                            year_month, period_type, material_code, material_name,
                            material_grand_total, labor_grand_total, oh_grand_total,
                            internal_total, sale_total, cost_total
                        )
                        SELECT @ym, '累计', material_code, material_name,
                            ISNULL(cumulative_material, 0), ISNULL(cumulative_labor, 0), ISNULL(cumulative_oh, 0),
                            ISNULL(opening_balance_material,0) + ISNULL(opening_balance_labor,0) + ISNULL(opening_balance_oh,0) + ISNULL(internal_total, 0),
                            ISNULL(sale_total, 0),
                            ISNULL(cumulative_material, 0) + ISNULL(cumulative_labor, 0) + ISNULL(cumulative_oh, 0)
                        FROM cost_summary_v2
                        WHERE year_month = @ym AND period_type = '本期';
                    `);

                // 更新 accounting_periods 状态为 CLOSED
                await p.request()
                    .input('ym', sql.VarChar(6), period)
                    .input('operator', sql.NVarChar(50), operator)
                    .query(`
                        UPDATE accounting_periods
                        SET status = 'CLOSED', closed_by = @operator, closed_at = GETDATE()
                        WHERE year_month = @ym
                    `);

                logger.system(`engine:step5 关账同步完成: ${period} → CLOSED (含期初/累计)`, 'INFO');
            } catch (closeErr) {
                // 关账同步失败不阻断引擎推进（accounting_periods 表可能尚未建立）
                logger.warn('engine:step5-close-sync', `同步 accounting_periods 失败: ${closeErr.message}`);
            }
        }

        // 执行
        const action = isReplay ? '重新执行' : '执行';
        await engineSchema.updatePeriodStatus(p, period, target.nextStep, target.nextStatus);

        // 记录日志
        const logReq = new sql.Request(p);
        logReq.input('p', sql.VarChar(6), period);
        logReq.input('step', sql.Int, step);
        logReq.input('status', sql.VarChar(20), 'COMPLETED');
        logReq.input('operator', sql.NVarChar(50), operator);
        const logSummary = req._engineSummary ? JSON.stringify(req._engineSummary) : `${action} Step ${step}：${target.name} → ${target.nextStatus}`;
        logReq.input('summary', sql.NVarChar(sql.MAX), logSummary);
        await logReq.query(`
            INSERT INTO engine_execution_log (period, step, status, operator, summary, started_at, completed_at)
            VALUES (@p, @step, @status, @operator, @summary, GETDATE(), GETDATE())
        `);

        logger.system(`engine:execute-step ${period} Step${step} → ${target.nextStatus}`);

        res.json({
            success: true,
            action,
            step,
            step_name: target.name,
            next_status: target.nextStatus,
            next_step: target.nextStep,
            period,
            summary: req._engineSummary,
            message: `${action}成功：Step ${step}（${target.name}）→ 引擎状态：${target.nextStatus}`
        });
    } catch (e) {
        logger.error('api:engine/execute-step', e);
        res.status(500).json({ success: false, error: e.message });
    }
});

/**
 * POST /api/engine/reset
 * 重置引擎到指定步骤（谨慎使用）
 */
app.post('/api/engine/reset', async (req, res) => {
    try {
        const p = await getPool();
        const period = (req.body && req.body.period) || (req.query && req.query.period) || '202604';
        const toStep = parseInt(req.body.to_step) || 0;
        const statusMap = { 0: 'IDLE', 1: 'PREPARED', 2: 'RELATED', 3: 'INTERMED', 4: 'SUMMARIZED', 5: 'CLOSED' };
        const toStatus = statusMap[toStep] || 'IDLE';

        await engineSchema.updatePeriodStatus(p, period, Math.max(0, toStep - 1), toStatus);

        // 记录日志
        const logReq = new sql.Request(p);
        logReq.input('p', sql.VarChar(6), period);
        logReq.input('step', sql.Int, toStep);
        logReq.input('status', sql.VarChar(20), 'RESET');
        logReq.input('operator', sql.NVarChar(50), req.body.operator || '系统');
        logReq.input('summary', sql.NVarChar(sql.MAX), `引擎重置至 ${toStatus}（Step ${toStep}）`);
        await logReq.query(`
            INSERT INTO engine_execution_log (period, step, status, operator, summary, started_at, completed_at)
            VALUES (@p, @step, @status, @operator, @summary, GETDATE(), GETDATE())
        `);

        logger.system(`engine:reset ${period} → ${toStatus}`);
        res.json({ success: true, period, to_step: toStep, to_status: toStatus, message: `引擎已重置至 ${toStatus}` });
    } catch (e) {
        logger.error('api:engine/reset', e);
        res.status(500).json({ success: false, error: e.message });
    }
});

// ============ 清除当月数据 API ============
/**
 * DELETE /api/engine/clear-period/:period
 * 清除指定期间的所有业务数据（仅限当月+未关账状态）
 * 用于导入数据有误后清空重新导入
 */
app.delete('/api/engine/clear-period/:period', async (req, res) => {
    try {
        const p = await getPool();
        const period = req.params.period;

        if (!/^\d{6}$/.test(period)) {
            return res.status(400).json({ success: false, error: '期间格式错误（应为6位数字YYYYMM）' });
        }

        // 检查是否为当前期间 + 引擎真实状态
        const perResult = await p.request()
            .input('p', sql.VarChar(6), period)
            .query('SELECT ap.is_current, ap.status AS ap_status, ISNULL(ps.status, ap.status) AS engine_status FROM accounting_periods ap LEFT JOIN period_status ps ON ap.year_month = ps.period WHERE ap.year_month = @p');
        
        if (perResult.recordset.length === 0) {
            return res.status(404).json({ success: false, error: `期间 ${period} 不存在，请先开账` });
        }

        const perInfo = perResult.recordset[0];
        if (!perInfo.is_current) {
            return res.status(403).json({ success: false, error: `期间 ${period} 不是当前期间（当月），不允许清除历史数据` });
        }
        // 以引擎状态（period_status）为准判断是否真正关账，而非 accounting_periods 的会计状态
        if (perInfo.engine_status === 'CLOSED') {
            return res.status(403).json({ success: false, error: `期间 ${period} 引擎已真正关账完成，不允许清除数据` });
        }

        // 获取 standard_import_data 的 ID 列表（用于删除关联行）
        const importResult = await p.request()
            .input('p', sql.VarChar(6), period)
            .query('SELECT id FROM standard_import_data WHERE period = @p');
        const importIds = importResult.recordset.map(r => r.id);

        let deletedStats = {};

        // 1. 删除 standard_import_rows（关联行）
        if (importIds.length > 0) {
            const idList = importIds.map(id => String(id)).join(',');
            const r = await p.request().query(`DELETE FROM standard_import_rows WHERE import_id IN (${idList})`);
            deletedStats.import_rows = r.rowsAffected[0];
        } else {
            deletedStats.import_rows = 0;
        }

        // 2. 删除 standard_import_data
        {
            const r = await p.request().input('p', sql.VarChar(6), period)
                .query('DELETE FROM standard_import_data WHERE period = @p');
            deletedStats.import_data = r.rowsAffected[0];
        }

        // 3. 删除 intermediate_rd
        {
            const r = await p.request().input('p', sql.VarChar(6), period)
                .query('DELETE FROM intermediate_rd WHERE period = @p');
            deletedStats.intermediate_rd = r.rowsAffected[0];
        }

        // 4. 删除 intermediate_mfg
        {
            const r = await p.request().input('p', sql.VarChar(6), period)
                .query('DELETE FROM intermediate_mfg WHERE period = @p');
            deletedStats.intermediate_mfg = r.rowsAffected[0];
        }

        // 5. 删除 intermediate_sales
        {
            const r = await p.request().input('p', sql.VarChar(6), period)
                .query('DELETE FROM intermediate_sales WHERE period = @p');
            deletedStats.intermediate_sales = r.rowsAffected[0];
        }

        // 6. 删除 cost_summary_v2
        {
            const r = await p.request().input('p', sql.VarChar(6), period)
                .query('DELETE FROM cost_summary_v2 WHERE year_month = @p');
            deletedStats.cost_summary = r.rowsAffected[0];
        }

        // 7. 删除 engine_execution_log
        {
            const r = await p.request().input('p', sql.VarChar(6), period)
                .query('DELETE FROM engine_execution_log WHERE period = @p');
            deletedStats.execution_log = r.rowsAffected[0];
        }

        // 8. 删除 period_status
        {
            const r = await p.request().input('p', sql.VarChar(6), period)
                .query('DELETE FROM period_status WHERE period = @p');
            deletedStats.period_status = r.rowsAffected[0];
        }

        // 9. 删除 period_open_log
        {
            const r = await p.request().input('p', sql.VarChar(6), period)
                .query('DELETE FROM period_open_log WHERE year_month = @p');
            deletedStats.period_open_log = r.rowsAffected[0];
        }

        const totalDeleted = Object.values(deletedStats).reduce((a, b) => a + b, 0);

        logger.system(`engine:clear-period ${period} → 已清除 ${totalDeleted} 条记录 (import_data:${deletedStats.import_data}, import_rows:${deletedStats.import_rows}, rd:${deletedStats.intermediate_rd}, mfg:${deletedStats.intermediate_mfg}, sales:${deletedStats.intermediate_sales}, summary:${deletedStats.cost_summary}, exec_log:${deletedStats.execution_log}, period_status:${deletedStats.period_status}, open_log:${deletedStats.period_open_log})`);

        // V0.191: 重置期间状态（允许重新开账/导入）
        await p.request().input('p', sql.VarChar(6), period)
            .query("UPDATE accounting_periods SET status='OPEN' WHERE year_month=@p AND status='CLOSED'");
        await p.request().input('p', sql.VarChar(6), period)
            .query("IF NOT EXISTS (SELECT 1 FROM period_status WHERE period=@p) INSERT INTO period_status (period, status) VALUES (@p, 'IDLE')");

        res.json({
            success: true,
            period,
            message: `期间 ${period} 数据已清除（共 ${totalDeleted} 条记录）`,
            deleted: deletedStats,
            total: totalDeleted
        });

    } catch (e) {
        logger.error('api:engine/clear-period', e);
        res.status(500).json({ success: false, error: e.message });
    }
});

// ==================== 期间管理 API ====================
/**
 * GET /api/periods
 * 获取所有会计期间列表
 */
app.get('/api/periods', async (req, res) => {
    try {
        const p = await getPool();
        // LEFT JOIN period_status 获取引擎真实状态，优先用引擎状态作为显示状态
        const result = await p.request().query(`
            SELECT ap.id, ap.year_month, 
                   CASE WHEN ps.status IS NOT NULL THEN ps.status WHEN ap.status = 'CLOSED' AND ps.status IS NULL THEN 'IDLE' ELSE ap.status END AS status,
                   ISNULL(ps.current_step, 0) AS engine_step,
                   ap.period_label, ap.start_date, ap.end_date,
                   ap.is_current, ap.created_by, ap.created_at, ap.closed_by, ap.closed_at
            FROM accounting_periods ap
            LEFT JOIN period_status ps ON ap.year_month = ps.period
            ORDER BY ap.year_month DESC
        `);

        // 找到当前期间
        const current = result.recordset.find(r => r.is_current);

        res.json({
            success: true,
            periods: result.recordset,
            current_period: current ? current.year_month : null
        });
    } catch (err) {
        logger.error('api:periods', err);
        res.status(500).json({ success: false, error: err.message });
    }
});

/**
 * POST /api/periods/open
 * 新建期间/开账（财务操作）
 */
app.post('/api/periods/open', async (req, res) => {
    try {
        const p = await getPool();
        const { year_month, operator } = req.body;

        if (!year_month || !/^\d{6}$/.test(year_month)) {
            return res.status(400).json({ success: false, error: 'year_month 格式错误，应为6位数字（如202605）' });
        }

        // 开始事务
        const transaction = new sql.Transaction(p);
        await transaction.begin();

        try {
            // 1. 检查最新期间状态必须为 CLOSED
            const latestResult = await transaction.request().query(`
                SELECT TOP 1 year_month, status
                FROM accounting_periods
                ORDER BY year_month DESC
            `);

            if (latestResult.recordset.length === 0) {
                await transaction.rollback();
                return res.status(400).json({ success: false, error: '没有可用的会计期间，请先执行系统初始化开账' });
            }

            const latest = latestResult.recordset[0];
            if (latest.status !== 'CLOSED') {
                await transaction.rollback();
                return res.status(400).json({ success: false, error: `最新期间 ${latest.year_month} 状态为 ${latest.status}，必须关账后才能新建期间` });
            }

            // 2. 检查 year_month 唯一性
            const existResult = await transaction.request()
                .input('ym', sql.VarChar(6), year_month)
                .query('SELECT COUNT(*) as cnt FROM accounting_periods WHERE year_month = @ym');

            if (existResult.recordset[0].cnt > 0) {
                await transaction.rollback();
                return res.status(400).json({ success: false, error: `期间 ${year_month} 已存在` });
            }

            // 3. 插入新期间
            const periodLabel = `${year_month.substring(0,4)}年${year_month.substring(4,6)}期`;
            await transaction.request()
                .input('ym', sql.VarChar(6), year_month)
                .input('label', sql.NVarChar(20), periodLabel)
                .input('operator', sql.NVarChar(50), operator || 'system')
                .query(`
                    INSERT INTO accounting_periods (year_month, status, period_label, is_current, created_by, created_at)
                    VALUES (@ym, 'IDLE', @label, 1, @operator, GETDATE())
                `);

            // 4. 复制 cost_summary_v2（上期 → 新期）
            await transaction.request()
                .input('new_ym', sql.VarChar(6), year_month)
                .input('old_ym', sql.VarChar(6), latest.year_month)
                .query(`
                    INSERT INTO cost_summary_v2 (
                        year_month, period_type, material_code, material_name,
                        opening_balance_material, opening_balance_labor, opening_balance_oh,
                        cumulative_material, cumulative_labor, cumulative_oh,
                        closing_balance_material, closing_balance_labor, closing_balance_oh,
                        created_at
                    )
                    SELECT
                        @new_ym, period_type, material_code, material_name,
                        closing_balance_material, closing_balance_labor, closing_balance_oh,
                        cumulative_material, cumulative_labor, cumulative_oh,
                        NULL, NULL, NULL,
                        GETDATE()
                    FROM cost_summary_v2
                    WHERE year_month = @old_ym
                `);

            // 5. 更新 is_current（旧期间 → 0）
            await transaction.request()
                .input('ym', sql.VarChar(6), latest.year_month)
                .query(`UPDATE accounting_periods SET is_current = 0 WHERE year_month = @ym`);

            // 6. 记录开账日志
            await transaction.request()
                .input('ym', sql.VarChar(6), year_month)
                .input('operator', sql.NVarChar(50), operator || 'system')
                .input('from_ym', sql.VarChar(6), latest.year_month)
                .query(`
                    INSERT INTO period_open_log (year_month, operator, operate_type, from_period, operated_at)
                    VALUES (@ym, @operator, 'PERIOD_OPEN', @from_ym, GETDATE())
                `);

            await transaction.commit();

            logger.system(`期间开账成功: ${latest.year_month} → ${year_month}`, 'INFO');
            res.json({
                success: true,
                message: `期间 ${year_month} 开账成功`,
                from_period: latest.year_month,
                new_period: year_month
            });

        } catch (err) {
            await transaction.rollback();
            throw err;
        }

    } catch (err) {
        logger.error('api:periods/open', err);
        res.status(500).json({ success: false, error: err.message });
    }
});

/**
 * POST /api/periods/init
 * 系统初始化开账（管理员操作）
 * 清空所有业务数据，创建第一期
 */
app.post('/api/periods/init', async (req, res) => {
    try {
        const p = await getPool();
        const { year_month, operator, init_type, opening_data } = req.body;

        if (!year_month || !/^\d{6}$/.test(year_month)) {
            return res.status(400).json({ success: false, error: 'year_month 格式错误，应为6位数字（如202605）' });
        }

        if (!init_type || !['empty', 'import'].includes(init_type)) {
            return res.status(400).json({ success: false, error: 'init_type 必须为 "empty" 或 "import"' });
        }

        // 开始事务
        const transaction = new sql.Transaction(p);
        await transaction.begin();

        try {
            // 1. 清空业务数据（保留配置数据）
            // 1.1 清空 import_log, standard_import_data, standard_import_rows
            await transaction.request().query(`DELETE FROM import_log`);
            await transaction.request().query(`DELETE FROM standard_import_data`);
            await transaction.request().query(`DELETE FROM standard_import_rows`);

            // 1.2 清空 intermediate 表
            await transaction.request().query(`DELETE FROM intermediate_rd`);
            await transaction.request().query(`DELETE FROM intermediate_mfg`);
            await transaction.request().query(`DELETE FROM intermediate_sales`);

            // 1.3 清空 cost_summary_v2
            await transaction.request().query(`DELETE FROM cost_summary_v2`);

            // 注意事项: materials 表是项目信息/项目字典（即"三大信息表"之一），严禁清空！
            // 只清空以下业务数据，保留配置表：materials, department_center_mapping, account_category_mapping,
            // relationship_rules, standard_table_schema

            // 1.4 清空 period_open_log
            await transaction.request().query(`DELETE FROM period_open_log`);

            // 1.5 清空 accounting_periods
            await transaction.request().query(`DELETE FROM accounting_periods`);

            // 1.6 重置引擎状态（period_status 清空，让引擎从 IDLE 开始）
            await transaction.request().query(`DELETE FROM period_status`);

            // 2. 创建第一期
            const periodLabel = `${year_month.substring(0,4)}年${year_month.substring(4,6)}期`;
            await transaction.request()
                .input('ym', sql.VarChar(6), year_month)
                .input('label', sql.NVarChar(20), periodLabel)
                .input('operator', sql.NVarChar(50), operator || 'admin')
                .query(`
                    INSERT INTO accounting_periods (year_month, status, period_label, is_current, created_by, created_at)
                    VALUES (@ym, 'IDLE', @label, 1, @operator, GETDATE())
                `);

            // 3. 如果 init_type === 'import'，导入期初数据
            if (init_type === 'import' && opening_data && Array.isArray(opening_data)) {
                // opening_data 格式：[{ material_code, opening_balance_material, opening_balance_labor, opening_balance_oh }]
                for (const item of opening_data) {
                    await transaction.request()
                        .input('ym', sql.VarChar(6), year_month)
                        .input('material_code', sql.VarChar(50), item.material_code)
                        .input('ob_m', sql.Decimal(18,2), item.opening_balance_material || 0)
                        .input('ob_l', sql.Decimal(18,2), item.opening_balance_labor || 0)
                        .input('ob_o', sql.Decimal(18,2), item.opening_balance_oh || 0)
                        .query(`
                            INSERT INTO cost_summary_v2 (
                                year_month, material_code, period_type,
                                opening_balance_material, opening_balance_labor, opening_balance_oh,
                                cumulative_material, cumulative_labor, cumulative_oh,
                                closing_balance_material, closing_balance_labor, closing_balance_oh,
                                created_at
                            ) VALUES (
                                @ym, @material_code, 'product',
                                @ob_m, @ob_l, @ob_o,
                                @ob_m, @ob_l, @ob_o,
                                NULL, NULL, NULL,
                                GETDATE()
                            )
                        `);
                }
            }

            // 4. 记录日志
            await transaction.request()
                .input('ym', sql.VarChar(6), year_month)
                .input('operator', sql.NVarChar(50), operator || 'admin')
                .input('init_type', sql.VarChar(20), init_type)
                .query(`
                    INSERT INTO period_open_log (year_month, operator, operate_type, from_period, operated_at, note)
                    VALUES (@ym, @operator, 'INIT_OPEN', NULL, GETDATE(), @init_type)
                `);

            await transaction.commit();

            logger.system(`系统初始化开账完成: ${year_month}, 模式: ${init_type}`, 'INFO');
            res.json({
                success: true,
                message: `系统初始化开账完成，期间 ${year_month} 已创建（${init_type === 'empty' ? '无期初数据' : '已导入期初数据'}）`,
                year_month,
                init_type
            });

        } catch (err) {
            await transaction.rollback();
            throw err;
        }

    } catch (err) {
        logger.error('api:periods/init', err);
        res.status(500).json({ success: false, error: err.message });
    }
});

/**
 * POST /api/periods/close
 * 关账（财务操作）
 */
app.post('/api/periods/close', async (req, res) => {
    try {
        const p = await getPool();
        const { year_month, operator } = req.body;

        if (!year_month) {
            return res.status(400).json({ success: false, error: 'year_month 不能为空' });
        }

        // 开始事务
        const transaction = new sql.Transaction(p);
        await transaction.begin();

        try {
            // 1. 检查期间是否存在且状态允许关账
            const periodResult = await transaction.request()
                .input('ym', sql.VarChar(6), year_month)
                .query('SELECT status, is_current FROM accounting_periods WHERE year_month = @ym');

            if (periodResult.recordset.length === 0) {
                await transaction.rollback();
                return res.status(404).json({ success: false, error: `期间 ${year_month} 不存在` });
            }

            const period = periodResult.recordset[0];
            if (period.status === 'CLOSED') {
                await transaction.rollback();
                return res.status(400).json({ success: false, error: `期间 ${year_month} 已关账` });
            }

            // 检查：必须是 SUMMARIZED 状态才能关账
            if (period.status !== 'SUMMARIZED') {
                await transaction.rollback();
                return res.status(400).json({ success: false, error: `期间状态为 ${period.status}，必须为SUMMARIZED才能关账` });
            }

            // 2. 更新 cost_summary_v2 的 closing_balance_* 和 cumulative_*
            await transaction.request()
                .input('ym', sql.VarChar(6), year_month)
                .query(`
                    UPDATE cost_summary_v2
                    SET
                        closing_balance_material = ISNULL(opening_balance_material, 0) + ISNULL(material_grand_total, 0),
                        closing_balance_labor   = ISNULL(opening_balance_labor, 0) + ISNULL(labor_grand_total, 0),
                        closing_balance_oh      = ISNULL(opening_balance_oh, 0) + ISNULL(oh_grand_total, 0),
                        cumulative_material = ISNULL(opening_balance_material, 0) + ISNULL(material_grand_total, 0),
                        cumulative_labor   = ISNULL(opening_balance_labor, 0) + ISNULL(labor_grand_total, 0),
                        cumulative_oh      = ISNULL(opening_balance_oh, 0) + ISNULL(oh_grand_total, 0)
                    WHERE year_month = @ym
                `);

            // 3. 更新 accounting_periods 状态为 CLOSED
            await transaction.request()
                .input('ym', sql.VarChar(6), year_month)
                .input('operator', sql.NVarChar(50), operator || 'system')
                .query(`
                    UPDATE accounting_periods
                    SET status = 'CLOSED', closed_by = @operator, closed_at = GETDATE()
                    WHERE year_month = @ym
                `);

            await transaction.commit();

            logger.system(`期间关账完成: ${year_month}`, 'INFO');
            res.json({
                success: true,
                message: `期间 ${year_month} 关账完成`,
                year_month
            });

        } catch (err) {
            await transaction.rollback();
            throw err;
        }

    } catch (err) {
        logger.error('api:periods/close', err);
        res.status(500).json({ success: false, error: err.message });
    }
});


// ==================== 未来信息表占位 API ====================
// 部门中心对应表
app.get('/api/department-center-mapping', async (req, res) => {
    try {
        const p = await getPool();
        const result = await p.request().query('SELECT * FROM department_center_mapping ORDER BY id');
        res.json(result.recordset);
    } catch (err) { res.status(500).json({ error: err.message }); }
});

// 科目大类对应表
app.get('/api/account-category-mapping', async (req, res) => {
    try {
        const p = await getPool();
        const result = await p.request().query('SELECT * FROM account_category_mapping ORDER BY id');
        res.json(result.recordset);
    } catch (err) { res.status(500).json({ error: err.message }); }
});


// ---- Start ----
// ==================== V0.192: User CRUD + System APIs ====================
app.get('/api/users', requireApiAuth, async (req, res) => {
    try {
        if (req.session.user.role !== 'admin') return res.status(403).json({error: 'forbidden'});
        const pool = await getPool();
        const r = await pool.request().query('SELECT id,username,display_name,role,is_active,session_timeout,must_change_pwd,last_login,created_at,created_by FROM sys_users ORDER BY id');
        const pr = await pool.request().query('SELECT user_id,page_route,access FROM sys_user_permissions');
        const pm = {};
        pr.recordset.forEach(p => { if (!pm[p.user_id]) pm[p.user_id] = {}; pm[p.user_id][p.page_route] = p.access; });
        res.json(r.recordset.map(u => ({
            ...u,
            status: u.is_active ? 'active' : 'inactive',
            permissions: pm[u.id] || {}
        })));
    } catch(e) { console.error('GetUsers', e); res.status(500).json({error: 'failed'}); }
});

app.post('/api/users', requireApiAuth, async (req, res) => {
    try {
        if (req.session.user.role !== 'admin') return res.status(403).json({error: 'forbidden'});
        const {username, password, displayName, role, sessionTimeout} = req.body;
        if (!username || !password) return res.status(400).json({error: 'missing fields'});
        const pool = await getPool();
        const dup = await pool.request().input('u', sql.NVarChar(50), username).query('SELECT id FROM sys_users WHERE username=@u');
        if (dup.recordset.length > 0) return res.status(409).json({error: 'user exists'});
        const h = bcrypt.hashSync(password, 10);
        await pool.request()
            .input('u', sql.NVarChar(50), username)
            .input('h', sql.NVarChar(256), h)
            .input('d', sql.NVarChar(50), displayName || username)
            .input('r', sql.NVarChar(20), role || 'viewer')
            .input('t', sql.Int, sessionTimeout != null ? sessionTimeout : 30)
            .input('cb', sql.NVarChar(50), req.session.user.username)
            .query('INSERT INTO sys_users(username,password_hash,display_name,role,session_timeout,must_change_pwd,created_by) VALUES(@u,@h,@d,@r,@t,1,@cb)');
        try {
            await pool.request()
                .input('user', sql.NVarChar(50), req.session.user.username)
                .input('act', sql.NVarChar(200), 'create_user:'+username)
                .input('ip', sql.NVarChar(50), req.ip||'')
                .query('INSERT INTO sys_operation_log(username,action,target,ip) VALUES(@user,@act,\'\',@ip)');
        } catch(e) {}
        res.json({success: true, message: 'user created'});
    } catch(e) { console.error('CreateUser', e); res.status(500).json({error: 'failed'}); }
});

app.put('/api/users/:id', requireApiAuth, async (req, res) => {
    try {
        if (req.session.user.role !== 'admin') return res.status(403).json({error: 'forbidden'});
        const {displayName, role, sessionTimeout} = req.body;
        const pool = await getPool();
        const sets = [];
        if (displayName != null) sets.push('display_name=@d');
        if (role != null) sets.push('role=@r');
        if (sessionTimeout != null) sets.push('session_timeout=@t');
        if (!sets.length) return res.status(400).json({error: 'no fields'});
        await pool.request()
            .input('id', sql.Int, parseInt(req.params.id))
            .input('d', sql.NVarChar(50), displayName)
            .input('r', sql.NVarChar(20), role)
            .input('t', sql.Int, sessionTimeout)
            .query('UPDATE sys_users SET ' + sets.join(',') + ' WHERE id=@id');
        if (req.body.permissions && typeof req.body.permissions === 'object') {
            const uid = parseInt(req.params.id);
            await pool.request().input('uid', sql.Int, uid).query('DELETE FROM sys_user_permissions WHERE user_id=@uid');
            for (const [rt, ac] of Object.entries(req.body.permissions))
                await pool.request()
                    .input('uid', sql.Int, uid)
                    .input('rt', sql.NVarChar(100), rt)
                    .input('ac', sql.Bit, ac ? 1 : 0)
                    .query('INSERT INTO sys_user_permissions(user_id,page_route,access) VALUES(@uid,@rt,@ac)');
        }
        try {
            await pool.request()
                .input('user', sql.NVarChar(50), req.session.user.username)
                .input('act', sql.NVarChar(200), 'edit_user:id='+req.params.id)
                .input('ip', sql.NVarChar(50), req.ip||'')
                .query('INSERT INTO sys_operation_log(username,action,target,ip) VALUES(@user,@act,\'\',@ip)');
        } catch(e) {}
        res.json({success: true, message: 'user updated'});
    } catch(e) { console.error('UpdateUser', e); res.status(500).json({error: 'failed'}); }
});

app.delete('/api/users/:id', requireApiAuth, async (req, res) => {
    try {
        if (req.session.user.role !== 'admin') return res.status(403).json({error: 'forbidden'});
        const uid = parseInt(req.params.id);
        if (uid === req.session.user.id) return res.status(400).json({error: 'cannot delete self'});
        await (await getPool()).request().input('id', sql.Int, uid).query('DELETE FROM sys_users WHERE id=@id');
        try {
            const p = await getPool();
            await p.request()
                .input('user', sql.NVarChar(50), req.session.user.username)
                .input('act', sql.NVarChar(200), 'delete_user:id='+uid)
                .input('ip', sql.NVarChar(50), req.ip||'')
                .query('INSERT INTO sys_operation_log(username,action,target,ip) VALUES(@user,@act,\'\',@ip)');
        } catch(e) {}
        res.json({success: true, message: 'user deleted'});
    } catch(e) { console.error('DeleteUser', e); res.status(500).json({error: 'failed'}); }
});

app.post('/api/users/:id/reset-pwd', requireApiAuth, async (req, res) => {
    try {
        if (req.session.user.role !== 'admin') return res.status(403).json({error: 'forbidden'});
        const uid = parseInt(req.params.id);
        const pool = await getPool();
        const ur = await pool.request().input('id', sql.Int, uid).query('SELECT username FROM sys_users WHERE id=@id');
        if (!ur.recordset.length) return res.status(404).json({error: 'not found'});
        await pool.request()
            .input('id', sql.Int, uid)
            .input('h', sql.NVarChar(256), bcrypt.hashSync('A12345', 10))
            .query('UPDATE sys_users SET password_hash=@h,must_change_pwd=1 WHERE id=@id');
        try {
            await pool.request()
                .input('user', sql.NVarChar(50), req.session.user.username)
                .input('act', sql.NVarChar(200), 'reset_pwd:'+ur.recordset[0].username)
                .input('ip', sql.NVarChar(50), req.ip||'')
                .query('INSERT INTO sys_operation_log(username,action,target,ip) VALUES(@user,@act,\'\',@ip)');
        } catch(e) {}
        res.json({success: true, message: 'password reset to A12345'});
    } catch(e) { console.error('ResetPwd', e); res.status(500).json({error: 'failed'}); }
});

app.post('/api/users/:id/toggle', requireApiAuth, async (req, res) => {
    try {
        if (req.session.user.role !== 'admin') return res.status(403).json({error: 'forbidden'});
        const uid = parseInt(req.params.id);
        if (uid === req.session.user.id) return res.status(400).json({error: 'cannot disable self'});
        await (await getPool()).request().input('id', sql.Int, uid)
            .query('UPDATE sys_users SET is_active=CASE WHEN is_active=1 THEN 0 ELSE 1 END WHERE id=@id');
        try {
            const p = await getPool();
            await p.request()
                .input('user', sql.NVarChar(50), req.session.user.username)
                .input('act', sql.NVarChar(200), 'toggle_user:id='+uid)
                .input('ip', sql.NVarChar(50), req.ip||'')
                .query('INSERT INTO sys_operation_log(username,action,target,ip) VALUES(@user,@act,\'\',@ip)');
        } catch(e) {}
        res.json({success: true, message: 'user toggled'});
    } catch(e) { console.error('Toggle', e); res.status(500).json({error: 'failed'}); }
});

app.get('/api/system-info', requireApiAuth, async (req, res) => {
    try {
        if (req.session.user.role !== 'admin') return res.status(403).json({error: 'forbidden'});
        const pool = await getPool();
        const up = process.uptime();
        const tables = ['sys_users','sys_operation_log','materials','projects',
                       'intermediate_rd','intermediate_mfg','intermediate_sales',
                       'cost_summary_v2','relationship_rules','period_status'];
        const tc = {};
        for (const t of tables) {
            try {
                const cr = await pool.request().input('t', sql.NVarChar(100), t)
                    .query('SELECT COUNT(*) as c FROM [' + t + ']');
                tc[t] = cr.recordset[0].c;
            } catch(e) { tc[t] = -1; }
        }
        res.json({
            version: cfg.app.version, nodeVersion: process.version,
            uptime: Math.floor(up/3600)+'h'+Math.floor((up%3600)/60)+'m',
            dbServer: cfg.db.server, dbDatabase: cfg.db.database,
            tableCounts: tc,
            memoryMB: Math.round(process.memoryUsage().heapUsed/1024/1024)
        });
    } catch(e) { console.error('SysInfo', e); res.status(500).json({error: 'failed'}); }
});

app.get('/api/operation-logs', requireApiAuth, async (req, res) => {
    try {
        if (req.session.user.role !== 'admin') return res.status(403).json({error: 'forbidden'});
        const pool = await getPool();
        const pg = parseInt(req.query.page) || 1;
        const sz = parseInt(req.query.pageSize) || 50;
        const totR = await pool.request().query('SELECT COUNT(*) as t FROM sys_operation_log');
        const tot = totR.recordset[0].t;
        const r = await pool.request()
            .input('o', sql.Int, (pg-1)*sz)
            .input('s', sql.Int, sz)
            .query('SELECT * FROM sys_operation_log ORDER BY id DESC OFFSET @o ROWS FETCH NEXT @s ROWS ONLY');
        res.json({logs: r.recordset, total: tot, page: pg, pageSize: sz, totalPages: Math.ceil(tot/sz)});
    } catch(e) { console.error('OpLogs', e); res.status(500).json({error: 'failed'}); }
});

app.get('/settings', requireAuth, (req, res) => {
    if (req.session.user.role !== 'admin') return res.redirect('/');
    res.sendFile(path.join(__dirname, 'templates', 'settings.html'));
});

process.title = '成本分析系统';
const PORT = cfg.app.port;
const server = app.listen(PORT, '0.0.0.0', () => {
    logger.system(`成本分析系统 ${cfg.app.version} 启动成功`, 'INFO');
    logger.system(`数据库: ${cfg.db.server}/${cfg.db.database}`, 'INFO');
    logger.system(`访问: http://localhost:${PORT}`, 'INFO');
    logger.system(`日志查看: http://localhost:${PORT}/logs`, 'INFO');
    logger.system(`健康检查: http://localhost:${PORT}/api/health`, 'INFO');
});

server.on('error', (err) => {
    logger.error('server-startup', err);
    if (err.code === 'EADDRINUSE') {
        console.error(`端口 ${PORT} 已被占用，请先关闭占用进程`);
    }
    process.exit(1);
});
