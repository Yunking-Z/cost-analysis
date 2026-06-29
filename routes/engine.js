// Auto-generated from server.js modularization
// Engine APIs

const path = require("path");
const fs = require("fs");
const sql = require("mssql");
const engineImporter = require("../engine/importer");
const engineValidator = require("../engine/validator");
const engineSchema = require("../engine/schema-manager");
const engineErrorReport = require("../engine/error-report");
const engineExecutor = require("../engine/executor");
const engineReport = require("../engine/report-engine");
const projectCodeCleaner = require("../engine/project-code-cleaner");
const columnNameCleaner = require("../engine/column-name-cleaner");
const XLSX = require("xlsx");

module.exports = function(app, shared) {
    const { getPool, resetPool, logger, cfg, requireAuth, requireApiAuth, importTasks, engineTasks, annotatedCache, readImportRows, writeImportRows, upload, columnLabelMap, columnLabelReverse, INTERMEDIATE_COLUMNS, INTERMEDIATE_TABLE } = shared;

    // V0.212: 引擎API速率限制 — 每IP每分钟最多5次
    const rateLimit = require('express-rate-limit');
    const engineLimiter = rateLimit({
        windowMs: 60 * 1000,
        max: 5,
        standardHeaders: true,
        legacyHeaders: false,
        message: { success: false, error: '引擎操作过于频繁，请1分钟后再试' }
    });

    // V0.212: 引擎任务互斥锁 — 同一时间只允许一个引擎任务执行
    let engineRunning = false;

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
            const config = require('../config.js');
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
                        const aliases = require('../engine/column-name-aliases.json');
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
            const config = require('../config.js');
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
                const aliases = require('../engine/column-name-aliases.json');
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
                4: { nextStatus: 'SUMMARIZED',nextStep: 4, name: '汇总表生成' },
                5: { nextStatus: 'CLOSED',    nextStep: 5, name: '关账&报表' }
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
            } else if (step === 5) {
                engineTasks.get(taskId).message = `正在执行 Step 5：关账（事务化）与报表生成...`;
                const execResult = await engineExecutor.executeStep(5, period, pool, operator, INTERMEDIATE_COLUMNS);
                summary = execResult;
            }
    
            // Update period status
            engineTasks.get(taskId).message = `正在更新引擎状态...`;
            await engineSchema.updatePeriodStatus(pool, period, target.nextStep, target.nextStatus);
    
            // Step 5: 自动生成报表
            let _reportFiles = [];
            if (step === 5) {
                try {
                    const reportResult = await engineReport.generateReports(period, pool, INTERMEDIATE_COLUMNS);
                    if (reportResult.success) {
                        _reportFiles = reportResult.reports;
                        logger.system(`engine:step5 报表生成完成: ${period}, ${reportResult.count} 行, ${reportResult.reports.length} 个文件`, 'INFO');
                    }
                } catch (reportErr) {
                    logger.warn('engine:step5-report', `报表生成失败: ${reportErr.message}`);
                }
            }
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
    // 报表生成已迁移至 engine/report-engine.js
    
    app.post('/api/engine/execute-step', engineLimiter, async (req, res) => {
        // V0.212: 引擎互斥锁
        if (engineRunning) {
            return res.status(409).json({ success: false, error: '引擎正在执行中，请等待当前任务完成后再试' });
        }
        engineRunning = true;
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
    
            // V0.206: Async mode for slow steps (3,4,5)
            const asyncMode = (req.body && req.body.async === true) || (req.query && req.query.async === 'true');
            if (asyncMode && (step === 3 || step === 4 || step === 5)) {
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
                // Step 5：关账确认（事务化 + 完整明细列）
                try {
                    const execResult = await engineExecutor.executeStep5_ClosePeriod(p, period, operator, INTERMEDIATE_COLUMNS);
                    req._engineSummary = execResult;
                    logger.system(`engine:step5 关账完成: ${period} → CLOSED`, 'INFO');
                } catch (closeErr) {
                    return res.status(500).json({
                        success: false,
                        error: 'Step 5 关账失败：' + closeErr.message,
                        step: 5
                    });
                }
            }
    
            // 执行
            const action = isReplay ? '重新执行' : '执行';
            await engineSchema.updatePeriodStatus(p, period, target.nextStep, target.nextStatus);
    
            // Step 5: 自动生成报表
            let _reportFiles = [];
            if (step === 5) {
                try {
                    const reportResult = await engineReport.generateReports(period, p, INTERMEDIATE_COLUMNS);
                    if (reportResult.success) {
                        _reportFiles = reportResult.reports;
                        logger.system(`engine:step5 报表生成完成: ${period}, ${reportResult.count} 行, ${reportResult.reports.length} 个文件`, 'INFO');
                    }
                } catch (reportErr) {
                    logger.warn('engine:step5-report', `报表生成失败: ${reportErr.message}`);
                }
            }
    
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
                message: `${action}成功：Step ${step}（${target.name}）→ 引擎状态：${target.nextStatus}`,
                report_files: _reportFiles.length > 0 ? _reportFiles : undefined,
            });
        } catch (e) {
            logger.error('api:engine/execute-step', e);
            res.status(500).json({ success: false, error: e.message });
        } finally {
            engineRunning = false;
        }
    });
    
    /**
     * POST /api/engine/reset
     * 重置引擎到指定步骤（谨慎使用）
     */
    /**
     * GET /api/reports/download/:filename
     * 下载报表文件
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
    // ============ 反关账 API ============
    /**
     * POST /api/engine/reopen-period
     * 将已关账期间恢复为【已汇总】状态（允许重新导入和调整数据）
     * 前提：下一期尚未建立
     */
    app.post('/api/engine/reopen-period', async (req, res) => {
        try {
            const p = await getPool();
            const periodId = req.body && req.body.period_id;
            const yearMonth = req.body && req.body.year_month || periodId;
    
            // 获取期间信息（优先用year_month，其次用period_id）
            let perResult;
            if (yearMonth && /^\d{6}$/.test(yearMonth)) {
                perResult = await p.request()
                    .input('ym', sql.VarChar(6), yearMonth)
                    .query(`SELECT id, year_month, status, is_current FROM accounting_periods WHERE year_month = @ym`);
            } else {
                perResult = await p.request()
                    .input('pid', sql.Int, periodId)
                    .query(`SELECT id, year_month, status, is_current FROM accounting_periods WHERE id = @pid`);
            }
    
            if (perResult.recordset.length === 0) {
                return res.status(404).json({ success: false, error: '期间不存在' });
            }
    
            const perInfo = perResult.recordset[0];
            const period = perInfo.year_month;
    
            // 1. 检查当前引擎状态是否为 CLOSED
            const statusResult = await p.request()
                .input('p', sql.VarChar(6), period)
                .query("SELECT status FROM period_status WHERE period = @p");
    
            const engineStatus = statusResult.recordset.length > 0 ? statusResult.recordset[0].status : null;
    
            if (engineStatus !== 'CLOSED') {
                return res.status(400).json({ success: false, error: '该期间未处于关账状态，无需反关账' });
            }
    
            // 2. 检查下一期是否已建立（不允许反关账如果已有下一期）
            const nextResult = await p.request()
                .input('p', sql.VarChar(6), period)
                .query(`SELECT TOP 1 year_month, status FROM accounting_periods WHERE year_month > @p ORDER BY year_month ASC`);
    
            if (nextResult.recordset.length > 0) {
                const nextPeriod = nextResult.recordset[0];
                if (nextPeriod.status !== 'IDLE' && nextPeriod.status !== 'PREPARED' && nextPeriod.status !== 'OPEN') {
                    return res.status(400).json({ success: false, error: `下一期 ${nextPeriod.year_month} 已建立（状态:${nextPeriod.status}），不允许反关账` });
                }
            }
    
            // 3. 更新 period_status 为 SUMMARIZED
            await p.request()
                .input('p', sql.VarChar(6), period)
                .query("UPDATE period_status SET status='SUMMARIZED', current_step=4 WHERE period=@p");
    
            // 4. 更新 accounting_periods 状态为 OPEN
            await p.request()
                .input('ym', sql.VarChar(6), period)
                .query("UPDATE accounting_periods SET status='OPEN', closed_by=NULL, closed_at=NULL WHERE year_month=@ym");
    
            // 5. 记录日志
            const logReq = new sql.Request(p);
            logReq.input('p', sql.VarChar(6), period);
            logReq.input('operator', sql.NVarChar(50), req.body.operator || req.session?.user?.username || '系统');
            logReq.query(`
                INSERT INTO engine_execution_log (period, step, status, operator, summary, started_at, completed_at)
                VALUES (@p, 5, 'REOPENED', @operator, '反关账：状态从 CLOSED 恢复为 SUMMARIZED', GETDATE(), GETDATE())
            `);
    
            logger.system(`api:engine/reopen-period ${period} → SUMMARIZED`, 'INFO');
            res.json({ success: true, period, message: `期间 ${period} 已反关账，状态恢复为已汇总` });
    
        } catch (e) {
            logger.error('api:engine/reopen-period', e);
            res.status(500).json({ success: false, error: e.message });
        }
    });
    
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
    
};
