/**
 * 检查规则 #110 是否存在并配置正确
 */
const sql = require('mssql');
const cfg = require('./config');

async function checkRule110() {
    const pool = await sql.connect({
        server: cfg.db.server,
        user: cfg.db.user,
        password: cfg.db.password,
        database: cfg.db.database,
        options: { trustServerCertificate: true, encrypt: false },
        pool: { max: 5, min: 0, idleTimeoutMillis: 30000 },
        connectionTimeout: 10000,
    });

    console.log('=== 检查规则 #110 ===\n');

    // 1. 检查 relationship_rules 表中是否有 #110
    const r1 = await pool.request().query(`
        SELECT id, name, description, status, execution_order
        FROM relationship_rules
        WHERE id = 110 OR name LIKE '%厂内物料%' OR name LIKE '%物料消耗%'
        ORDER BY id
    `);
    
    console.log('【规则定义】');
    if (r1.recordset.length > 0) {
        console.table(r1.recordset);
    } else {
        console.log('❌ 未找到 #110 规则');
    }

    // 2. 检查规则的详细配置
    if (r1.recordset.length > 0) {
        const ruleId = r1.recordset[0].id;
        console.log(`\n【规则 #${ruleId} 详细配置】`);
        
        const r2 = await pool.request()
            .input('id', sql.Int, ruleId)
            .query('SELECT * FROM relationship_rules WHERE id = @id');
        
        if (r2.recordset.length > 0) {
            const rule = r2.recordset[0];
            console.log('ID:', rule.id);
            console.log('名称:', rule.name);
            console.log('描述:', rule.description);
            console.log('状态:', rule.status);
            console.log('执行顺序:', rule.execution_order);
            console.log('源表:', rule.source_table);
            console.log('源列:', rule.source_column);
            console.log('目标列:', rule.target_column);
            console.log('规则类型:', rule.rule_type);
            console.log('过滤条件:', rule.filter_condition);
            console.log('自定义SQL:', rule.custom_sql);
            console.log('add_column:', rule.add_column);
            console.log('subtract_column:', rule.subtract_column);
        }
    }

    // 3. 检查 intermediate_rd/mfg/sales 中是否有 #110 产生的数据
    console.log('\n【数据统计】');
    
    const tables = ['intermediate_rd', 'intermediate_mfg', 'intermediate_sales'];
    for (const table of tables) {
        const r3 = await pool.request().query(`
            SELECT COUNT(*) AS [总行数], 
                   SUM(CASE WHEN mat_rd_dept_issue IS NOT NULL AND mat_rd_dept_issue != 0 THEN 1 ELSE 0 END) AS [厂内物料消耗非空行数]
            FROM ${table}
            WHERE year_month = '202605'
        `);
        console.log(`${table}:`, r3.recordset[0]);
    }

    await pool.close();
    console.log('\n=== 检查完成 ===');
}

checkRule110().catch(e => {
    console.error('检查失败:', e.message);
    process.exit(1);
});
