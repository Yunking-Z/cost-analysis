const sql = require('mssql');
const config = require('./config.js');

async function analyzeRules() {
  const pool = await sql.connect(config.db);
  
  console.log('=== 规则模式分析 ===\n');
  
  // 1. 统计各规则类型数量
  const typeStats = await pool.request().query(`
    SELECT rule_type, COUNT(*) as cnt
    FROM relationship_rules
    WHERE is_active = 1
    GROUP BY rule_type
    ORDER BY cnt DESC
  `);
  
  console.log('规则类型统计:');
  typeStats.recordset.forEach(r => {
    console.log(`  ${r.rule_type}: ${r.cnt}条`);
  });
  
  // 2. 分析每种规则类型的配置模式
  console.log('\n=== 详细分析 ===\n');
  
  for (const type of typeStats.recordset) {
    const rules = await pool.request()
      .input('type', sql.NVarChar, type.rule_type)
      .query(`
        SELECT TOP 3 id, name, source_table, target_column, filter_condition, custom_sql
        FROM relationship_rules
        WHERE rule_type = @type AND is_active = 1
        ORDER BY id
      `);
    
    console.log(`\n【${type.rule_type}】示例规则:`);
    rules.recordset.forEach(r => {
      console.log(`  #${r.id} ${r.name}`);
      console.log(`    源表: ${r.source_table}`);
      console.log(`    目标: ${r.target_column}`);
      console.log(`    过滤: ${r.filter_condition ? r.filter_condition.substring(0, 100) : '无'}`);
      if (r.custom_sql) {
        console.log(`    自定义SQL: ${JSON.stringify(r.custom_sql).substring(0, 150)}`);
      }
    });
  }
  
  // 3. 分析 weighted_average 规则的 custom_sql 结构
  console.log('\n\n=== weighted_average 规则 custom_sql 结构 ===\n');
  const waRules = await pool.request().query(`
    SELECT id, name, custom_sql
    FROM relationship_rules
    WHERE rule_type = 'weighted_average' AND is_active = 1
    ORDER BY id
  `);
  
  const waStructures = new Set();
  waRules.recordset.forEach(r => {
    if (r.custom_sql) {
      const keys = Object.keys(r.custom_sql).sort().join(',');
      waStructures.add(keys);
    }
  });
  
  console.log('custom_sql 键组合:');
  waStructures.forEach(s => {
    console.log(`  ${s}`);
  });
  
  // 4. 分析 subtract_column/add_column 规则
  console.log('\n\n=== subtract_column/add_column 规则 ===\n');
  const subRules = await pool.request().query(`
    SELECT id, name, rule_type, custom_sql
    FROM relationship_rules
    WHERE rule_type IN ('subtract_column', 'add_column') AND is_active = 1
    ORDER BY id
  `);
  
  subRules.recordset.forEach(r => {
    console.log(`  #${r.id} [${r.rule_type}] ${r.name}`);
    if (r.custom_sql) {
      console.log(`    custom_sql: ${JSON.stringify(r.custom_sql)}`);
    }
  });
  
  await pool.close();
}

analyzeRules().catch(console.error);
