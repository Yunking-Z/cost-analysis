/**
 * 成本分析系统 - Node.js 服务端
 * 端口 9530，连接 SQL Server CostAnalysisDB
 * V0.204: Modularized architecture (server.js -> middleware/ + routes/ + shared/)
 */
const express = require('express');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const cfg = require('./config');
const rateLimit = require('express-rate-limit');
const logger = require('./logger');

// ===== 引擎模块（在路由中引用）=====
const engineImporter = require('./engine/importer');
const engineExecutor = require('./engine/executor');

// ===== Multer 配置 =====
const uploadDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });
const upload = multer({ dest: uploadDir, limits: { fileSize: 50 * 1024 * 1024 } });

// ===== 列标签映射 =====
var columnLabelMap = {};
var columnLabelReverse = {};
try {
    columnLabelMap = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'column_label_map.json.bak'), 'utf8'));
    Object.keys(columnLabelMap).forEach(function(cn) {
        columnLabelReverse[columnLabelMap[cn]] = cn;
    });
    console.log('列标签映射加载完成: ' + Object.keys(columnLabelMap).length + ' 条');
} catch(e) {
    console.log('列标签映射加载失败: ' + e.message);
}

// ===== Express App =====
const app = express();
app.set('etag', false);
app.disable('view cache');
app.use(express.json({ limit: '50mb' }));
app.use('/static', express.static(path.join(__dirname, 'static'), { etag: false, lastModified: false }));

// ===== 全局速率限制 (V0.212: 生产加固) =====
const globalLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,  // 15分钟
    max: 300,                    // 每IP最多300次请求
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, error: '请求过于频繁，请15分钟后再试' }
});
app.use('/api/', globalLimiter);

// ===== 中间件模块 =====
const { getPool, resetPool, readImportRows, writeImportRows, annotatedCache } = require('./middleware/db');
const { requireAuth, requireApiAuth, configureSession } = require('./middleware/auth');
const { importTasks, engineTasks } = require('./middleware/trackers');

// ===== 共享常量 =====
const { INTERMEDIATE_COLUMNS, INTERMEDIATE_TABLE } = require('./shared/constants');

// ===== 共享依赖对象 =====
const shared = {
    getPool, resetPool, readImportRows, writeImportRows, annotatedCache,
    importTasks, engineTasks,
    requireAuth, requireApiAuth,
    upload,
    columnLabelMap, columnLabelReverse,
    INTERMEDIATE_COLUMNS, INTERMEDIATE_TABLE,
    cfg, logger,
};

// ===== Session & Auth =====
configureSession(app);

// ===== 请求超时中间件 =====
app.use((req, res, next) => {
    const timeoutMs = 300000; // 5分钟
    const timer = setTimeout(() => {
        if (!res.headersSent) {
            res.status(504).json({ error: '请求超时' });
        }
    }, timeoutMs);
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

// ===== 路由模块 =====
require('./routes/tracking')(app);
require('./routes/auth')(app, shared);
require('./routes/pages')(app, shared);
require('./routes/data')(app, shared);
require('./routes/workspace')(app, shared);
require('./routes/intermediate')(app, shared);
require('./routes/rules')(app, shared);
require('./routes/projects')(app, shared);
require('./routes/relationship')(app, shared);
require('./routes/mappings')(app, shared);
require('./routes/engine')(app, shared);
require('./routes/periods')(app, shared);
require('./routes/adjustments')(app, shared);
// V0.208: bigscreen.js removed — dead code (4 APIs unused after V0.203 merge into /report)
require('./routes/users')(app, shared);

// ===== 全局错误处理 (V0.212: 生产加固) =====
app.use((err, req, res, next) => {
    logger.error('uncaught-error', err);
    if (res.headersSent) return next(err);
    if (err.type === 'entity.too.large') {
        return res.status(413).json({ success: false, error: '请求体过大（超过50MB限制）' });
    }
    res.status(500).json({ success: false, error: '服务器内部错误', detail: err.message });
});

// 防止未捕获异常导致进程崩溃
process.on('uncaughtException', (err) => {
    logger.error('uncaughtException', err);
});
process.on('unhandledRejection', (reason, promise) => {
    logger.error('unhandledRejection', { reason: reason && reason.message, stack: reason && reason.stack });
});

// ===== 启动服务 =====
process.title = '成本分析系统';
const PORT = cfg.app.port;
const server = app.listen(PORT, '0.0.0.0', () => {
    logger.system('成本分析系统 ' + cfg.app.version + ' 启动成功', 'INFO');
    logger.system('数据库: ' + cfg.db.server + '/' + cfg.db.database, 'INFO');
    logger.system('访问: http://localhost:' + PORT, 'INFO');
    logger.system('日志查看: http://localhost:' + PORT + '/logs', 'INFO');
    logger.system('健康检查: http://localhost:' + PORT + '/api/health', 'INFO');
    logger.system('架构模式: Modularized (middleware/ + routes/ + shared/)', 'INFO');
});

server.on('error', (err) => {
    logger.error('server-startup', err);
    if (err.code === 'EADDRINUSE') {
        console.error('端口 ' + PORT + ' 已被占用，请先关闭占用进程');
    }
    process.exit(1);
});

module.exports = app;
