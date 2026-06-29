// Auto-generated from server.js modularization
// Data APIs

const path = require("path");
const fs = require("fs");
const sql = require("mssql");
const XLSX = require("xlsx");
const columnBuilder = require("../shared/column-builder.js");

module.exports = function(app, shared) {
    const { getPool, resetPool, logger, cfg, requireAuth, requireApiAuth, importTasks, engineTasks, annotatedCache, readImportRows, writeImportRows, upload, columnLabelMap, columnLabelReverse, INTERMEDIATE_COLUMNS, INTERMEDIATE_TABLE } = shared;

    // Pre-built column lists from column-builder (single source of truth)
    const DETAIL_SELECT = columnBuilder.buildDetailSelectClause();
    const { mat_details: MAT_DETAILS, lab_details: LAB_DETAILS, oh_details: OH_DETAILS } = columnBuilder.buildCategoryLabelMaps();
    const ALL_DETAIL_COLS = columnBuilder.getAllDetailColumns();

    // Build { chineseLabel: rowValue } mapping from column-builder label map
    function buildDetailObject(row, labelMap) {
        const obj = {};
        for (const [key, label] of Object.entries(labelMap)) {
            obj[label] = row[key];
        }
        return obj;
    }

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
            const cumulative = req.query.cumulative === '1';
            // V0.165: 自动检测最新 year_month，替代硬编码 202604
            let yearMonth = parseInt(req.query.year_month) || 0;
            if (!cumulative && !yearMonth) {
                const ymRes = await p.request().query(
                    'SELECT TOP 1 year_month FROM cost_summary_v2 GROUP BY year_month HAVING SUM(cost_total) != 0 ORDER BY year_month DESC'
                );
                yearMonth = ymRes.recordset[0] ? parseInt(ymRes.recordset[0].year_month) : 202604;
            }
            const period = req.query.period || '累计';
            let result;
            if (cumulative) {
                result = await p.request()
                    .input('period', sql.NVarChar, period)
                    .query(`
                    SELECT m.material_code, m.material_name, m.order_amount,
                           SUM(cs.material_grand_total) AS material_cost,
                           SUM(cs.labor_grand_total) AS labor_cost,
                           SUM(cs.oh_grand_total) AS overhead_cost,
                           SUM(cs.internal_total) AS internal_cost,
                           SUM(cs.sale_total) AS external_cost,
                           SUM(cs.cost_total) AS total_cost
                    FROM cost_summary_v2 cs
                    LEFT JOIN materials m ON cs.material_code = m.material_code
                    WHERE cs.period_type = @period
                    GROUP BY m.material_code, m.material_name, m.order_amount
                    ORDER BY SUM(cs.cost_total) DESC
                `);
            } else {
                result = await p.request()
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
            }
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
                       -- 三大中心小计 + subtotals
                       mat_subtotal, lab_subtotal, oh_subtotal,
                       prod_material_total, prod_labor_total, prod_oh_total,
                       rd_material_total, rd_labor_total, rd_oh_total,
                       -- 厂内/售后汇总
                       internal_material, internal_labor, internal_oh, internal_total,
                       sale_material, sale_labor, sale_oh, sale_total,
                       -- 大汇总
                       material_grand_total, labor_grand_total, oh_grand_total, cost_total,
${DETAIL_SELECT}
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
                    // 材料明细 (auto-generated from INTERMEDIATE_COLUMNS)
                    mat_details: buildDetailObject(r, MAT_DETAILS),
                    // 人工明细 (auto-generated from INTERMEDIATE_COLUMNS)
                    lab_details: buildDetailObject(r, LAB_DETAILS),
                    // 制费明细 (auto-generated from INTERMEDIATE_COLUMNS)
                    oh_details: buildDetailObject(r, OH_DETAILS)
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
    
            // V0.203: 历史趋势数据（多期 cost_total）
            const histResult = await p.request().input('code', sql.VarChar, code).query(`
                SELECT year_month, SUM(cost_total) as total_cost
                FROM cost_summary_v2
                WHERE material_code = @code AND period_type = N'本期'
                GROUP BY year_month ORDER BY year_month ASC
            `);
    
            res.json({
                code: mat.recordset[0].material_code,
                name: mat.recordset[0].material_name,
                order_amount: mat.recordset[0].order_amount,
                periods,
                history: histResult.recordset
            });
        } catch (e) {
            logger.error('api:detail', e, { url: req.url });
            res.status(500).json({ error: e.message });
        }
    });
    
    app.get('/api/stats', async (req, res) => {
        try {
            const p = await getPool();
            const cumulative = req.query.cumulative === '1';
            // V0.191: 支持前端传参指定期间，未传则自动检测最新有数据月份
            let yearMonth;
            if (!cumulative) {
                if (req.query.year_month && /^\d{6}$/.test(req.query.year_month)) {
                    yearMonth = req.query.year_month;
                } else {
                    const ymResult = await p.request()
                        .query('SELECT TOP 1 year_month FROM cost_summary_v2 GROUP BY year_month HAVING SUM(cost_total) != 0 ORDER BY year_month DESC');
                    yearMonth = ymResult.recordset[0] ? ymResult.recordset[0].year_month : '202604';
                }
            }
    
            // V0.95: 只统计项目信息表中存在的项目
            let query;
            if (cumulative) {
                query = await p.request().query(`
                SELECT cs.period_type,
                       SUM(cs.material_grand_total) as material, SUM(cs.labor_grand_total) as labor,
                       SUM(cs.oh_grand_total) as overhead,
                       SUM(cs.internal_total) as [internal], SUM(cs.sale_total) as [external],
                       SUM(cs.cost_total) as total, COUNT(*) as count
                FROM cost_summary_v2 cs
                INNER JOIN materials m ON cs.material_code = m.material_code
                GROUP BY cs.period_type ORDER BY cs.period_type
            `);
            } else {
                query = await p.request()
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
            }
            const stats = {};
            query.recordset.forEach(r => { stats[r.period_type] = r; });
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
            const cumulative = req.query.cumulative === '1';
            // V0.191: 支持前端传参指定期间，未传则自动检测最新有数据月份
            let yearMonth;
            if (!cumulative) {
                if (req.query.year_month && /^\d{6}$/.test(req.query.year_month)) {
                    yearMonth = req.query.year_month;
                } else {
                    const ymResult = await p.request()
                        .query('SELECT TOP 1 year_month FROM cost_summary_v2 GROUP BY year_month HAVING SUM(cost_total) != 0 ORDER BY year_month DESC');
                    yearMonth = ymResult.recordset[0] ? ymResult.recordset[0].year_month : '202604';
                }
            }
    
            // V0.95: 只统计项目信息表中存在的项目
            let result;
            if (cumulative) {
                result = await p.request().query(`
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
                GROUP BY cs.period_type ORDER BY cs.period_type
            `);
            } else {
                result = await p.request()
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
            }
            const stats = {};
            result.recordset.forEach(r => { stats[r.period_type] = r; });
            res.json(stats);
        } catch (e) {
            logger.error('api:center-stats', e, { url: req.url });
            res.status(500).json({ error: e.message });
        }
    });
    
    // ===== 累计模式：获取可用月份范围 =====
    app.get('/api/cumulative-period-range', async (req, res) => {
        try {
            const p = await getPool();
            const result = await p.request().query(`
                SELECT MIN(year_month) AS min_ym, MAX(year_month) AS max_ym,
                       COUNT(DISTINCT year_month) AS month_count
                FROM cost_summary_v2 WHERE cost_total != 0
            `);
            res.json(result.recordset[0] || { min_ym: '', max_ym: '', month_count: 0 });
        } catch (e) {
            logger.error('api:cumulative-period-range', e, { url: req.url });
            res.status(500).json({ error: e.message });
        }
    });
    
    // ============ 多期联析 API ============
    app.get('/api/multi-period-trend', async (req, res) => {
        try {
            const p = await getPool();
            const year = req.query.year ? String(req.query.year) : '2026';
            let monthFilter = '';
            let monthParams = [];
    
            if (req.query.months) {
                const months = req.query.months.split(',').map(m => m.trim()).filter(m => /^\d{1,2}$/.test(m));
                if (months.length > 0) {
                    const yms = months.map(m => year + m.padStart(2, '0'));
                    monthFilter = 'WHERE cs.year_month IN (' + yms.map((_, i) => '@ym' + i).join(',') + ')';
                    monthParams = yms;
                }
            } else {
                monthFilter = 'WHERE cs.year_month >= @ymStart AND cs.year_month < @ymEnd';
                monthParams = [year + '01', String(Number(year) + 1) + '01'];
            }
    
            // 1. Monthly aggregated stats
            let statsQuery = 'SELECT cs.year_month, cs.period_type, SUM(cs.material_grand_total) as material, SUM(cs.labor_grand_total) as labor, SUM(cs.oh_grand_total) as overhead, SUM(cs.cost_total) as total, SUM(cs.internal_total) as internal, SUM(cs.sale_total) as [external], COUNT(DISTINCT cs.material_code) as project_count FROM cost_summary_v2 cs INNER JOIN materials m ON cs.material_code = m.material_code ' + monthFilter + ' GROUP BY cs.year_month, cs.period_type ORDER BY cs.year_month, cs.period_type';
            let reqStat = p.request();
            monthParams.forEach((ym, i) => reqStat.input('ym' + i, sql.VarChar(6), ym));
            if (!req.query.months) {
                reqStat.input('ymStart', sql.VarChar(6), monthParams[0]);
                reqStat.input('ymEnd', sql.VarChar(6), monthParams[1]);
            }
            const statResult = await reqStat.query(statsQuery);
    
            // 2. Center stats per month
            let centerQuery = 'SELECT cs.year_month, cs.period_type, SUM(cs.prod_material_total) as prod_material, SUM(cs.prod_labor_total) as prod_labor, SUM(cs.prod_oh_total) as prod_oh, SUM(cs.prod_material_total+cs.prod_labor_total+cs.prod_oh_total) as prod_total, SUM(cs.rd_material_total) as rd_material, SUM(cs.rd_labor_total) as rd_labor, SUM(cs.rd_oh_total) as rd_oh, SUM(cs.rd_material_total+cs.rd_labor_total+cs.rd_oh_total) as rd_total, SUM(cs.sale_material) as sale_material, SUM(cs.sale_labor) as sale_labor, SUM(cs.sale_oh) as sale_oh, SUM(cs.sale_total) as sale_total FROM cost_summary_v2 cs INNER JOIN materials m ON cs.material_code = m.material_code ' + monthFilter + ' GROUP BY cs.year_month, cs.period_type ORDER BY cs.year_month, cs.period_type';
            let reqCenter = p.request();
            monthParams.forEach((ym, i) => reqCenter.input('ym' + i, sql.VarChar(6), ym));
            if (!req.query.months) {
                reqCenter.input('ymStart', sql.VarChar(6), monthParams[0]);
                reqCenter.input('ymEnd', sql.VarChar(6), monthParams[1]);
            }
            const centerResult = await reqCenter.query(centerQuery);
    
            // 3. Top 10 projects per month
            let topQuery = 'SELECT cs.year_month, cs.material_code, m.material_name, cs.cost_total FROM cost_summary_v2 cs LEFT JOIN materials m ON cs.material_code = m.material_code ' + monthFilter + ' AND cs.period_type = N\'累计\' ORDER BY cs.year_month, cs.cost_total DESC';
            let reqTop = p.request();
            monthParams.forEach((ym, i) => reqTop.input('ym' + i, sql.VarChar(6), ym));
            if (!req.query.months) {
                reqTop.input('ymStart', sql.VarChar(6), monthParams[0]);
                reqTop.input('ymEnd', sql.VarChar(6), monthParams[1]);
            }
            const topResult = await reqTop.query(topQuery);
    
            // Organize data
            const monthSet = new Set();
            const periodSet = new Set(['本期', '累计']);
            const statsMap = {}; // { year_month: { 本期: {...}, 累计: {...} } }
            const centerMap = {};
            const topByMonth = {};
    
            statResult.recordset.forEach(r => {
                const ym = r.year_month;
                monthSet.add(ym);
                if (!statsMap[ym]) statsMap[ym] = {};
                statsMap[ym][r.period_type] = {
                    material: r.material || 0, labor: r.labor || 0, overhead: r.overhead || 0,
                    total: r.total || 0, internal: r.internal || 0, external: r.external || 0,
                    project_count: r.project_count || 0
                };
            });
            centerResult.recordset.forEach(r => {
                const ym = r.year_month;
                if (!centerMap[ym]) centerMap[ym] = {};
                centerMap[ym][r.period_type] = {
                    prod_material: r.prod_material || 0, prod_labor: r.prod_labor || 0, prod_oh: r.prod_oh || 0, prod_total: r.prod_total || 0,
                    rd_material: r.rd_material || 0, rd_labor: r.rd_labor || 0, rd_oh: r.rd_oh || 0, rd_total: r.rd_total || 0,
                    sale_material: r.sale_material || 0, sale_labor: r.sale_labor || 0, sale_oh: r.sale_oh || 0, sale_total: r.sale_total || 0
                };
            });
            topResult.recordset.forEach(r => {
                const ym = r.year_month;
                if (!topByMonth[ym]) topByMonth[ym] = [];
                topByMonth[ym].push({ code: r.material_code, name: r.material_name || '', total: r.cost_total || 0 });
            });
    
            const months = Array.from(monthSet).sort();
    
            // Build series arrays for charts (cumulative period type)
            const series = months.map(ym => {
                const s = statsMap[ym] || {};
                const lj = s['累计'] || {};
                return { month: ym, ...lj };
            });
    
            // MoM growth
            const momGrowth = [];
            for (let i = 1; i < months.length; i++) {
                const prev = series[i-1];
                const curr = series[i];
                momGrowth.push({
                    month: months[i],
                    total: prev.total ? ((curr.total - prev.total) / prev.total * 100).toFixed(2) : null,
                    material: prev.material ? ((curr.material - prev.material) / prev.material * 100).toFixed(2) : null,
                    labor: prev.labor ? ((curr.labor - prev.labor) / prev.labor * 100).toFixed(2) : null,
                    overhead: prev.overhead ? ((curr.overhead - prev.overhead) / prev.overhead * 100).toFixed(2) : null,
                });
            }
    
            res.json({
                year,
                months,
                series,
                centerByMonth: centerMap,
                topByMonth,
                momGrowth,
                hasData: true
            });
        } catch (e) {
            logger.error('api:multi-period-trend', e);
            res.status(500).json({ error: e.message, hasData: false });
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
    
};
