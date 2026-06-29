// Auto-generated from server.js modularization
// Reports + Periods APIs

const path = require("path");
const fs = require("fs");
const sql = require("mssql");
const engineReport = require("../engine/report-engine");

module.exports = function(app, shared) {
    const { getPool, resetPool, logger, cfg, requireAuth, requireApiAuth, importTasks, engineTasks, annotatedCache, readImportRows, writeImportRows, upload, columnLabelMap, columnLabelReverse, INTERMEDIATE_COLUMNS, INTERMEDIATE_TABLE } = shared;

    app.get('/api/reports/download/:filename', (req, res) => {
        const filename = req.params.filename;
    
        // Security: only allow .xlsx files, prevent path traversal
        if (!filename.endsWith('.xlsx') || filename.includes('..')) {
            return res.status(400).json({ error: '无效的文件名' });
        }
    
        const filePath = engineReport.getReportPath(filename);
        if (!fs.existsSync(filePath)) {
            return res.status(404).json({ error: '文件不存在' });
        }
    
        res.download(filePath, filename, (err) => {
            if (err) {
                logger.error('api:reports/download', err);
                if (!res.headersSent) {
                    res.status(500).json({ error: '文件下载失败' });
                }
            }
        });
    });
    
    /**
     * GET /api/reports/list
     * 列出期间所有可用报表
     */
    app.get('/api/reports/list', async (req, res) => {
        try {
            const period = req.query.period || '';
            const reports = engineReport.listReports(period);
            const result = reports.map(r => {
                const fp = engineReport.getReportPath(r.file);
                const stat = fs.existsSync(fp) ? fs.statSync(fp) : { size: 0, ctime: new Date() };
                return {
                    file: r.file,
                    period: (r.file.match(/_(\d{6})/)?.[1]) || '',
                    name: r.name,
                    size: stat.size,
                    created_at: stat.ctime
                };
            }).sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    
            res.json({ success: true, reports: result });
        } catch (e) {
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
    
                // 4. 复制 cost_summary_v2（上期 → 新期）- 完整结转全部列
                // 构建完整列列表（排除 id 自增列）
                const allSummaryCols = [
                    'year_month', 'period_type', 'material_code', 'material_name',
                    'mat_subtotal', 'lab_subtotal', 'oh_subtotal',
                    'material_grand_total', 'labor_grand_total', 'oh_grand_total',
                    'internal_total', 'sale_total', 'cost_total',
                    'prod_material_total', 'prod_labor_total', 'prod_oh_total',
                    'rd_material_total', 'rd_labor_total', 'rd_oh_total',
                    'internal_material', 'internal_labor', 'internal_oh',
                    'sale_material', 'sale_labor', 'sale_oh',
                    'opening_balance_material', 'opening_balance_labor', 'opening_balance_oh',
                    'cumulative_material', 'cumulative_labor', 'cumulative_oh',
                    'closing_balance_material', 'closing_balance_labor', 'closing_balance_oh',
                    'created_at', 'updated_at'
                ];
                // 添加 82 个明细列（从 INTERMEDIATE_COLUMNS）
                for (const [, cfg] of Object.entries(INTERMEDIATE_COLUMNS || {})) {
                    for (const group of (cfg.groups || [])) {
                        for (const col of (group.columns || [])) {
                            if (!allSummaryCols.includes(col.key)) allSummaryCols.push(col.key);
                        }
                    }
                }
                const colNames = allSummaryCols.map(c => '[' + c + ']').join(', ');
                
                await transaction.request()
                    .input('new_ym', sql.VarChar(6), year_month)
                    .input('old_ym', sql.VarChar(6), latest.year_month)
                    .query(`
                        INSERT INTO cost_summary_v2 (${colNames})
                        SELECT '${year_month}' AS year_month, period_type, material_code, material_name,
                            mat_subtotal, lab_subtotal, oh_subtotal,
                            material_grand_total, labor_grand_total, oh_grand_total,
                            internal_total, sale_total, cost_total,
                            prod_material_total, prod_labor_total, prod_oh_total,
                            rd_material_total, rd_labor_total, rd_oh_total,
                            internal_material, internal_labor, internal_oh,
                            sale_material, sale_labor, sale_oh,
                            closing_balance_material, closing_balance_labor, closing_balance_oh,
                            cumulative_material, cumulative_labor, cumulative_oh,
                            NULL, NULL, NULL,
                            GETDATE(), NULL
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
    
    
};
