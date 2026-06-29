// Auto-generated from server.js modularization
// Workspace APIs

const path = require("path");
const fs = require("fs");
const sql = require("mssql");
const XLSX = require("xlsx");

module.exports = function(app, shared) {
    const { getPool, resetPool, logger, cfg, requireAuth, requireApiAuth, importTasks, engineTasks, annotatedCache, readImportRows, writeImportRows, upload, columnLabelMap, columnLabelReverse, INTERMEDIATE_COLUMNS, INTERMEDIATE_TABLE } = shared;

    app.get('/workspace', requireAuth, (req, res) => {
        res.sendFile(path.join(__dirname, '..', 'templates', 'workspace.html'));
    });
    
    // 列元数据
    app.get('/api/workspace/columns', (req, res) => {
        res.sendFile(path.join(__dirname, '..', 'data', 'column_meta.json'));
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
            const meta = require('../data/column_meta.json');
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
            const meta = require('../data/column_meta.json');
    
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
    
            const meta = require('../data/column_meta.json');
    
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
    
};
