/**
 * 检查 intermediate_rd 是否有 mat_rd_dept_issue 列
 */
const sql = require('mssql');
const cfg = require('./config');

async function checkColumn() {
    const pool = await sql.connect({
        server: cfg.db.server,
        user: cfg.db.user,
        password: cfg.db.password,
        database: cfg.db.database,
        options: { trustServerCertificate: true, encrypt: false },
        pool: { max: 5, min: 0, idleTimeoutMillis: 30000 },
        connectionTimeout: 10000,
    });

    console.log('=== 检查 mat_rd_dept_issue 列 ===\n');

    // 检查列是否存在
    const r1 = await pool.request().query(`
        SELECT COLUMN_NAME
        FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_NAME = 'intermediate_rd' AND COLUMN_NAME = 'mat_rd_dept_issue'
    `);
    
    if (r1.recordset.length > 0) {
        console.log('✅ mat_rd_dept_issue 列存在\n');
    } else {
        console.log('❌ mat_rd_dept_issue 列不存在\n');
        
        // 列出所有 mat_ 开头的列
        const r2 = await pool.request().query(`
            SELECT COLUMN_NAME
            FROM INFORMATION_SCHEMA.COLUMNS
            WHERE TABLE_NAME = 'intermediate_rd' AND COLUMN_NAME LIKE 'mat_%'
            ORDER BY COLUMN_NAME
        `);
        console.log('intermediate_rd 表中所有 mat_ 列:');
        r2.recordset.forEach(r => console.log(' -', r.COLUMN_NAME));
    }

    // 检查 202605 期数据
    console.log('\n\n【202605 期数据检查】');
    const r3 = await pool.request().query(`
        SELECT COUNT(*) AS [总行数],
               SUM(CASE WHEN mat_rd_return IS NOT NULL AND mat_rd_return != 0 THEN 1 ELSE 0 END) AS [研发退料非空行数],
               SUM(ISNULL(mat_rd_return, 0)) AS [研发退料合计]
        FROM intermediate_rd
        WHERE period = '202605'
    `);
    console.log('intermediate_rd (202605):', r3.recordset[0]);

    // 尝试查询 mat_rd_dept_issue（如果列存在）
    try {
        const r4 = await pool.request().query(`
            SELECT COUNT(*) AS [总行数],
                   SUM(CASE WHEN mat_rd_dept_issue IS NOT NULL AND mat_rd_dept_issue != 0 THEN 1 ELSE 0 END) AS [研发部门领料非空行数],
                   SUM(ISNULL(mat_rd_dept_issue, 0)) AS [研发部门领料合计]
            FROM intermediate_rd
            WHERE period = '202605'
        `);
        console.log('intermediate_rd mat_rd_dept_issue (202605):', r4.recordset[0]);
    } catch(e) {
        console.log('❌ 查询 mat_rd_dept_issue 失败:', e.message);
    }

    await pool.close();
    console.log('\n=== 检查完成 ===');
}

checkColumn().catch(e => {
    console.error('检查失败:', e.message);
    process.exit(1);
});
