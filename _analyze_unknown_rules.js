const sql = require('mssql');
const config = require('./config.js');

async function analyzeUnknown() {
  const pool = await sql.connect(config.db);
  
  console.log('=== 分析 unknown 类型规则 ===\n');
  
  const unknownRules = await pool.request().query(`
    SELECT id, name, allocation_method, custom_sql, target_column, filters_json
    FROM relationship_rules
    WHERE enabled = 1 
      AND (custom_sql IS NOT NULL AND custom_sql != '{}' AND custom_sql != '')
    ORDER BY id
  `);
  
  console.log(`共有 ${unknownRules.recordset.length} 条规则有 custom_sql\n`);
  
  unknownRules.recordset.forEach(r => {
    console.log(`#${r.id} [${r.allocation_method}] ${r.name}`);
    console.log(`  目标: ${r.target_column}`);
    
    if (r.custom_sql) {
      try {
        const sqlObj = JSON.parse(r.custom_sql);
        console.log(`  custom_sql 键: ${Object.keys(sqlObj).join(', ')}`);
        
        // 详细显示 custom_sql 内容
        if (sqlObj.sql) {
          console.log(`  SQL: ${sqlObj.sql.substring(0, 200)}`);
        }
        if (sqlObj.subtract_column) {
          console.log(`  subtract_column: ${sqlObj.subtract_column}`);
        }
        if (sqlObj.add_column) {
          console.log(`  add_column: ${sqlObj.add_column}`);
        }
        if (sqlObj.subtract_center) {
          console.log(`  subtract_center: ${sqlObj.subtract_center}`);
        }
      } catch(e) {
        console.log(`  custom_sql 解析失败: ${e.message}`);
        console.log(`  原始内容: ${r.custom_sql.substring(0, 150)}`);
      }
    }
    
    if (r.filters_json) {
      try {
        const filters = JSON.parse(r.filters_json);
        console.log(`  过滤条件数量: ${filters.length}`);
      } catch(e) {
        console.log(`  过滤条件解析失败`);
      }
    }
    
    console.log('');
  });
  
  await pool.close();
}

analyzeUnknown().catch(console.error);
