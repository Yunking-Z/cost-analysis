/**
 * 验证 202604 与 202605 数据一致性
 * 202605 导入的是 202604 同样的数据（测试用）
 */
const sql = require('mssql');
const cfg = require('./config');

async function verify() {
    const pool = await sql.connect({
        server: cfg.db.server,
        user: cfg.db.user,
        password: cfg.db.password,
        database: cfg.db.database,
        options: { trustServerCertificate: true, encrypt: false },
        pool: { max: 5, min: 0, idleTimeoutMillis: 30000 },
        connectionTimeout: 10000,
    });

    console.log('=== 验证 202604 vs 202605 数据一致性 ===\n');

    // 1. 202604 本期 vs 202605 本期（应是相同数据）
    console.log('【验证1】202604 本期 vs 202605 本期（应相等）');
    const r1 = await pool.request().query(`
        SELECT 
            a.material_code,
            a.cost_total AS [_202604_本期],
            b.cost_total AS [_202605_本期],
            ABS(a.cost_total - b.cost_total) AS [_差异]
        FROM cost_summary_v2 a
        JOIN cost_summary_v2 b ON a.material_code = b.material_code
        WHERE a.year_month = '202604' AND a.period_type = N'本期'
          AND b.year_month = '202605' AND b.period_type = N'本期'
          AND ABS(a.cost_total - b.cost_total) > 0.01
    `);
    console.log(`差异行数: ${r1.recordset.length}`);
    if (r1.recordset.length > 0) {
        console.log('前3行差异:', JSON.stringify(r1.recordset.slice(0, 3), null, 2));
    } else {
        console.log('✅ 202604 本期 = 202605 本期（数据一致）\n');
    }

    // 2. 202605 期初 vs 202604 本期（期初余额 = 上期期末）
    console.log('【验证2】202605 期初 vs 202604 本期（期初应=上期期末）');
    const r2 = await pool.request().query(`
        SELECT 
            a.material_code,
            a.cost_total AS [_202604_本期],
            b.cost_total AS [_202605_期初],
            ABS(a.cost_total - b.cost_total) AS [_差异]
        FROM cost_summary_v2 a
        JOIN cost_summary_v2 b ON a.material_code = b.material_code
        WHERE a.year_month = '202604' AND a.period_type = N'本期'
          AND b.year_month = '202605' AND b.period_type = N'期初'
          AND ABS(a.cost_total - b.cost_total) > 0.01
    `);
    console.log(`差异行数: ${r2.recordset.length}`);
    if (r2.recordset.length > 0) {
        console.log('前3行差异:', JSON.stringify(r2.recordset.slice(0, 3), null, 2));
    } else {
        console.log('✅ 202605 期初 = 202604 本期（期初余额正确）\n');
    }

    // 3. 202605 累计 vs (202604 累计 + 202605 本期）
    console.log('【验证3】202605 累计 vs (202604 累计 + 202605 本期)');
    const r3 = await pool.request().query(`
        SELECT 
            a.material_code,
            a.cost_total AS [_202604_累计],
            b.cost_total AS [_202605_本期],
            c.cost_total AS [_202605_累计],
            (a.cost_total + b.cost_total) AS [_计算累计],
            ABS(c.cost_total - (a.cost_total + b.cost_total)) AS [_差异]
        FROM cost_summary_v2 a
        JOIN cost_summary_v2 b ON a.material_code = b.material_code
        JOIN cost_summary_v2 c ON a.material_code = c.material_code
        WHERE a.year_month = '202604' AND a.period_type = N'累计'
          AND b.year_month = '202605' AND b.period_type = N'本期'
          AND c.year_month = '202605' AND c.period_type = N'累计'
          AND ABS(c.cost_total - (a.cost_total + b.cost_total)) > 0.01
    `);
    console.log(`差异行数: ${r3.recordset.length}`);
    if (r3.recordset.length > 0) {
        console.log('前3行差异:', JSON.stringify(r3.recordset.slice(0, 3), null, 2));
    } else {
        console.log('✅ 202605 累计 = 202604 累计 + 202605 本期（累计计算正确）\n');
    }

    // 4. 汇总统计对比
    console.log('【验证4】汇总统计对比');
    const r4 = await pool.request().query(`
        SELECT 
            year_month, period_type,
            COUNT(*) AS [项目数],
            SUM(material_grand_total) AS [材料成本],
            SUM(labor_grand_total) AS [人工成本],
            SUM(oh_grand_total) AS [制费成本],
            SUM(cost_total) AS [总成本]
        FROM cost_summary_v2
        WHERE year_month IN ('202604', '202605')
        GROUP BY year_month, period_type
        ORDER BY year_month, period_type
    `);
    console.table(r4.recordset);

    // 5. 检查 opening_balance 和 closing_balance 是否正确
    console.log('\n【验证5】opening_balance 和 closing_balance 检查');
    const r5 = await pool.request().query(`
        SELECT 
            year_month, period_type,
            COUNT(*) AS [行数],
            SUM(opening_balance_material) AS [期初材料],
            SUM(closing_balance_material) AS [期末材料]
        FROM cost_summary_v2
        WHERE year_month IN ('202604', '202605')
        GROUP BY year_month, period_type
        ORDER BY year_month, period_type
    `);
    console.table(r5.recordset);

    await pool.close();
    console.log('\n=== 验证完成 ===');
}

verify().catch(e => {
    console.error('验证失败:', e.message);
    process.exit(1);
});
