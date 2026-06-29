const sql = require('mssql');
const config = require('./config.js');

async function analyzeRules() {
  const pool = await sql.connect(config.db);
  
  console.log('=== 规则模式分析 ===\n');
  
  // 1. 统计各 allocation_method 数量
  const methodStats = await pool.request().query(`
    SELECT allocation_method, COUNT(*) as cnt
    FROM relationship_rules
    WHERE enabled = 1
    GROUP BY allocation_method
    ORDER BY cnt DESC
  `);
  
  console.log('allocation_method 统计:');
  methodStats.recordset.forEach(r => {
    console.log(`  ${r.allocation_method || 'NULL'}: ${r.cnt}条`);
  });
  
  // 2. 分析 custom_sql 内容，判断规则类型
  console.log('\n=== 分析 custom_sql 判断规则类型 ===\n');
  
  const allRules = await pool.request().query(`
    SELECT id, name, allocation_method, custom_sql, target_column
    FROM relationship_rules
    WHERE enabled = 1
    ORDER BY id
  `);
  
  const ruleTypes = {};
  allRules.recordset.forEach(r => {
    let type = 'unknown';
    if (r.custom_sql) {
      try {
        const sql = JSON.parse(r.custom_sql);
        if (sql.subtract_column && sql.subtract_center) type = 'weighted_average_subtract';
        else if (sql.subtract_column && !sql.subtract_center) type = 'subtract_column';
        else if (sql.add_column && sql.add_center) type = 'add_column';
        else if (sql.sql) type = 'custom_sql';
        else type = 'weighted_average_simple';
      } catch(e) {
        type = 'parse_error';
      }
    } else if (r.allocation_method === 'direct_aggregate') {
      type = 'direct_aggregate';
    } else if (r.allocation_method === 'weighted_average') {
      type = 'weighted_average';
    }
    
    if (!ruleTypes[type]) ruleTypes[type] = [];
    ruleTypes[type].push({id: r.id, name: r.name, target: r.target_column});
  });
  
  console.log('规则类型分类:');
  Object.keys(ruleTypes).sort((a,b) => ruleTypes[b].length - ruleTypes[a].length).forEach(type => {
    console.log(`\n【${type}】${ruleTypes[type].length}条`);
    ruleTypes[type].slice(0, 3).forEach(r => {
      console.log(`  #${r.id} ${r.name} → ${r.target}`);
    });
    if (ruleTypes[type].length > 3) {
      console.log(`  ... 还有 ${ruleTypes[type].length - 3} 条`);
    }
  });
  
  // 3. 详细分析每种类型的配置模式
  console.log('\n\n=== 详细配置模式分析 ===\n');
  
  // direct_aggregate 模式
  const daRules = await pool.request().query(`
    SELECT TOP 2 id, name, source_table_id, source_column, aggregation, filters_json, group_by, target_column
    FROM relationship_rules
    WHERE enabled = 1 AND allocation_method = 'direct_aggregate'
    ORDER BY id
  `);
  
  console.log('【direct_aggregate 模式】');
  daRules.recordset.forEach(r => {
    console.log(`  #${r.id} ${r.name}`);
    console.log(`    源表ID: ${r.source_table_id}, 源列: ${r.source_column}, 聚合: ${r.aggregation}`);
    console.log(`    过滤: ${r.filters_json ? r.filters_json.substring(0, 120) : '无'}`);
    console.log(`    分组: ${r.group_by}, 目标: ${r.target_column}`);
  });
  
  // weighted_average 模式 (无 custom_sql)
  const waRules = await pool.request().query(`
    SELECT TOP 2 id, name, source_table_id, source_column, aggregation, filters_json, allocation_basis, target_column, custom_sql
    FROM relationship_rules
    WHERE enabled = 1 AND allocation_method = 'weighted_average' AND (custom_sql IS NULL OR custom_sql = '{}')
    ORDER BY id
  `);
  
  console.log('\n【weighted_average 简单模式】');
  waRules.recordset.forEach(r => {
    console.log(`  #${r.id} ${r.name}`);
    console.log(`    源表ID: ${r.source_table_id}, 源列: ${r.source_column}, 聚合: ${r.aggregation}`);
    console.log(`    过滤: ${r.filters_json ? r.filters_json.substring(0, 120) : '无'}`);
    console.log(`    分摊依据: ${r.allocation_basis}, 目标: ${r.target_column}`);
  });
  
  await pool.close();
}

analyzeRules().catch(console.error);
