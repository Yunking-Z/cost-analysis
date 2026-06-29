/**
 * 检查 intermediate_mfg.oh_prod_material_consumption (规则 #110 输出)
 */
const sql = require('mssql');
const cfg = require('./config');

async function check() {
    const pool = await sql.connect({
        server: cfg.db.server,
        user: cfg.db.user,
        password: cfg.db.password,
        database: cfg.db.database,
        options: { trustServerCertificate: true, encrypt: false },
        pool: { max: 5, min: 0, idleTimeoutMillis: 30000 },
        connectionTimeout: 10000,
    });

    console.log('=== 检查规则 #110 输出数据 ===\n');

    // 1. intermediate_mfg.oh_prod_material_consumption for 202605
    console.log('【intermediate_mfg.oh_prod_material_consumption 202605】');
    const r1 = await pool.request().query(`
        SELECT COUNT(*) AS [总行数],
               SUM(CASE WHEN oh_prod_material_consumption IS NOT NULL AND oh_prod_material_consumption != 0 THEN 1 ELSE 0 END) AS [非空行数],
               SUM(ISNULL(oh_prod_material_consumption, 0)) AS [合计],
               MIN(oh_prod_material_consumption) AS [最小值],
               MAX(oh_prod_material_consumption) AS [最大值]
        FROM intermediate_mfg
        WHERE period = '202605'
    `);
    console.log(r1.recordset[0]);

    // 2. 查看前5行详细数据
    console.log('\n【前5行详细数据】');
    const r2 = await pool.request().query(`
        SELECT TOP 5 material_code, oh_prod_material_consumption
        FROM intermediate_mfg
        WHERE period = '202605'
        ORDER BY oh_prod_material_consumption DESC
    `);
    console.table(r2.recordset);

    // 3. 对比 202604 数据
    console.log('\n【对比：202604 数据】');
    const r3 = await pool.request().query(`
        SELECT COUNT(*) AS [总行数],
               SUM(CASE WHEN oh_prod_material_consumption IS NOT NULL AND oh_prod_material_consumption != 0 THEN 1 ELSE 0 END) AS [非空行数],
               SUM(ISNULL(oh_prod_material_consumption, 0)) AS [合计]
        FROM intermediate_mfg
        WHERE period = '202604'
    `);
    console.log(r3.recordset[0]);

    await pool.close();
    console.log('\n=== 检查完成 ===');
}

check().catch(e => {
    console.error('检查失败:', e.message);
    process.exit(1);
});
