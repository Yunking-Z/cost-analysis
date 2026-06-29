// Auto-generated from server.js modularization
// Health/Logs/Intermediate APIs

const path = require("path");
const fs = require("fs");
const sql = require("mssql");
const XLSX = require("xlsx");

module.exports = function(app, shared) {
    const { getPool, resetPool, logger, cfg, requireAuth, requireApiAuth, importTasks, engineTasks, annotatedCache, readImportRows, writeImportRows, upload, columnLabelMap, columnLabelReverse, INTERMEDIATE_COLUMNS, INTERMEDIATE_TABLE } = shared;

    app.get('/api/health', async (req, res) => {
        const status = { app: cfg.app.version, uptime: process.uptime(), db: 'unknown', pool: false };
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
            const { type, date, search, limit, level } = req.query;
            const results = logger.query(type || 'all', date, search, parseInt(limit) || 200, level || '');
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
    
};
