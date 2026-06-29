/**
 * 检查 intermediate_rd 表结构
 */
const sql = require('mssql');
const cfg = require('./config');

async function checkSchema() {
    const pool = await sql.connect({
        server: cfg.db.server,
        user: cfg.db.user,
        password: cfg.db.password,
        database: cfg.db.database,
        options: { trustServerCertificate: true, encrypt: false },
        pool: { max: 5, min: 0, idleTimeoutMillis: 30000 },
        connectionTimeout: 10000,
    });

    console.log('=== intermediate_rd 表结构（前30列）===\n');
    
    const result = await pool.request().query(`
        SELECT TOP 30 COLUMN_NAME, DATA_TYPE, IS_NULLABLE
        FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_NAME = 'intermediate_rd'
        ORDER BY ORDINAL_POSITION
    `);
    
    console.table(result.recordset);
    
    await pool.close();
}

checkSchema().catch(e => {
    console.error('失败:', e.message);
    process.exit(1);
});
