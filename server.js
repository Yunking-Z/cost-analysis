/**
 * 成本分析系统 - Node.js 服务端
 * 端口 9530，连接 SQL Server CostAnalysisDB
 */
const express = require('express');
const path = require('path');
const sql = require('mssql');
const cfg = require('./config');

const app = express();
app.use(express.json());
app.use('/static', express.static(path.join(__dirname, 'static')));

// 连接池（延迟初始化，首次 API 请求时建立）
let pool = null;

async function getPool() {
    if (pool) return pool;
    console.log('正在连接 SQL Server...');
    try {
        pool = await sql.connect({
            server: cfg.db.server,
            user: cfg.db.user,
            password: cfg.db.password,
            database: cfg.db.database,
            options: { trustServerCertificate: true, encrypt: false },
            pool: { max: 10, min: 0, idleTimeoutMillis: 30000 },
            connectionTimeout: 10000,
        });
        console.log('SQL Server 连接成功');
        return pool;
    } catch (err) {
        console.error('SQL Server 连接失败:', err.message);
        pool = null;  // 重置，下次重试
        throw err;
    }
}

// ---- 页面 ----
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'templates', 'index.html'));
});

app.get('/report', (req, res) => {
    res.sendFile(path.join(__dirname, 'templates', 'report.html'));
});

app.get('/info', (req, res) => {
    res.json({
        name: cfg.app.name,
        version: cfg.app.version,
        port: cfg.app.port,
        description: '多维成本分析看板，支持项目维度期初/本期/累计成本查询与钻取'
    });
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
                   cs.material_cost_total, cs.labor_cost_total, cs.overhead_cost_total,
                   cs.internal_cost, cs.external_cost, cs.total_cost
            FROM cost_summary cs
            JOIN materials m ON cs.material_code = m.material_code
            ${whereClause}
            ORDER BY cs.period_type, cs.total_cost DESC
        `;

        const request = p.request().input('ym', sql.Int, yearMonth);
        if (period !== 'all') request.input('period', sql.NVarChar, period);
        const result = await request.query(querySQL);

        // 前端搜索过滤
        let rows = result.recordset;
        if (search) {
            const kw = search.toUpperCase();
            rows = rows.filter(r => (r.material_code || '').toUpperCase().includes(kw));
        }

        // 生成 CSV（UTF-8 BOM，Excel 友好）
        const headers = ['物料编码', '物料名称', '订单金额', '期间',
            '材料成本', '人工成本', '制造费用', '厂内成本', '厂外成本', '成本总计'];
        // 如果单期导出，去掉"期间"列
        const cols = period === 'all'
            ? ['material_code', 'material_name', 'order_amount', 'period_type',
               'material_cost_total', 'labor_cost_total', 'overhead_cost_total',
               'internal_cost', 'external_cost', 'total_cost']
            : ['material_code', 'material_name', 'order_amount',
               'material_cost_total', 'labor_cost_total', 'overhead_cost_total',
               'internal_cost', 'external_cost', 'total_cost'];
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
    } catch (e) {
        console.error('/api/export 错误:', e.message);
        res.status(500).json({ error: e.message });
    }
});

app.get('/api/summary', async (req, res) => {
    try {
        const p = await getPool();
        const yearMonth = parseInt(req.query.year_month) || 202604;
        const period = req.query.period || '累计';
        const result = await p.request()
            .input('ym', sql.Int, yearMonth)
            .input('period', sql.NVarChar, period)
            .query(`
                SELECT m.material_code, m.material_name, m.order_amount,
                       cs.material_cost_total, cs.labor_cost_total, cs.overhead_cost_total,
                       cs.internal_cost, cs.external_cost, cs.total_cost
                FROM cost_summary cs
                JOIN materials m ON cs.material_code = m.material_code
                WHERE cs.year_month = @ym AND cs.period_type = @period
                ORDER BY cs.total_cost DESC
            `);
        res.json(result.recordset);
    } catch (e) {
        console.error('/api/summary 错误:', e.message);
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

        const rows = await p.request().input('code', sql.VarChar, code).query(`
            SELECT period_type, mat_subtotal, lab_subtotal, oh_subtotal,
                   material_cost_total, labor_cost_total, overhead_cost_total,
                   internal_cost, external_cost, total_cost,
                   mat_production_order, mat_residual_order, mat_dept_residual_receipt,
                   mat_service_task, mat_service_supplement, mat_after_sales_receipt,
                   mat_dept_other_direct, mat_residual_return, mat_order_return,
                   mat_service_return, mat_dept_return_internal, mat_dept_return_after,
                   lab_internal_hours, lab_after_hours, lab_mechanical_hours, lab_electrical_hours,
                   lab_direct_internal, lab_indirect_production, lab_mechanical, lab_electrical,
                   lab_indirect_other, lab_outsource_direct, lab_outsource_allocated,
                   lab_after_service, lab_after_outsource_direct, lab_after_outsource_allocated,
                   oh_packaging, oh_depreciation, oh_energy, oh_welfare, oh_travel, oh_repair,
                   oh_consumables, oh_rental, oh_office, oh_labor_insurance
            FROM cost_summary WHERE material_code = @code
            ORDER BY CASE period_type WHEN N'期初' THEN 1 WHEN N'本期' THEN 2 WHEN N'累计' THEN 3 END
        `);

        const periods = {};
        rows.recordset.forEach(r => {
            periods[r.period_type] = {
                mat_subtotal: r.mat_subtotal, lab_subtotal: r.lab_subtotal,
                oh_subtotal: r.oh_subtotal, material_cost: r.material_cost_total,
                labor_cost: r.labor_cost_total, overhead_cost: r.overhead_cost_total,
                internal_cost: r.internal_cost, external_cost: r.external_cost,
                total_cost: r.total_cost,
                mat_details: {
                    '生产工单领料': r.mat_production_order, '残项工单领料': r.mat_residual_order,
                    '部门领料-残项': r.mat_dept_residual_receipt, '客服任务单': r.mat_service_task,
                    '客服补料工单': r.mat_service_supplement, '售后领料': r.mat_after_sales_receipt,
                    '部门领料-其他': r.mat_dept_other_direct, '残项工单退料': r.mat_residual_return,
                    '工单退料': r.mat_order_return, '客服退料': r.mat_service_return,
                    '部门退料-厂内': r.mat_dept_return_internal, '部门退料-售后': r.mat_dept_return_after
                },
                lab_details: {
                    '厂内工时': r.lab_internal_hours, '售后工时': r.lab_after_hours,
                    '机械工时': r.lab_mechanical_hours, '电气工时': r.lab_electrical_hours,
                    '厂内直接人工': r.lab_direct_internal, '厂内间接人工': r.lab_indirect_production,
                    '机械人工': r.lab_mechanical, '电气人工': r.lab_electrical,
                    '间接人工其他': r.lab_indirect_other, '外协直接归集': r.lab_outsource_direct,
                    '外协分摊': r.lab_outsource_allocated, '售后人工': r.lab_after_service,
                    '售后外协直接': r.lab_after_outsource_direct, '售后外协分摊': r.lab_after_outsource_allocated
                },
                oh_details: {
                    '包装': r.oh_packaging, '折旧': r.oh_depreciation, '动力': r.oh_energy,
                    '福利费': r.oh_welfare, '差旅费': r.oh_travel, '修理费': r.oh_repair,
                    '物料消耗': r.oh_consumables, '租赁费': r.oh_rental,
                    '办公费': r.oh_office, '劳保费': r.oh_labor_insurance
                }
            };
        });

        res.json({
            code: mat.recordset[0].material_code,
            name: mat.recordset[0].material_name,
            order_amount: mat.recordset[0].order_amount,
            periods
        });
    } catch (e) {
        console.error('/api/detail 错误:', e.message);
        res.status(500).json({ error: e.message });
    }
});

app.get('/api/stats', async (req, res) => {
    try {
        const p = await getPool();
        const result = await p.request().query(`
            SELECT period_type,
                   SUM(material_cost_total) as material, SUM(labor_cost_total) as labor,
                   SUM(overhead_cost_total) as overhead,
                   SUM(internal_cost) as [internal], SUM(external_cost) as [external],
                   SUM(total_cost) as total, COUNT(*) as count
            FROM cost_summary WHERE year_month = 202604
            GROUP BY period_type ORDER BY period_type
        `);
        const stats = {};
        result.recordset.forEach(r => { stats[r.period_type] = r; });
        res.json(stats);
    } catch (e) {
        console.error('/api/stats 错误:', e.message);
        res.status(500).json({ error: e.message });
    }
});

// ---- Start ----
const PORT = cfg.app.port;
const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`成本分析系统 ${cfg.app.version} 启动成功`);
    console.log(`数据库: ${cfg.db.server}/${cfg.db.database}`);
    console.log(`访问: http://localhost:${PORT}`);
});

server.on('error', (err) => {
    console.error('Server error:', err.message);
    process.exit(1);
});
