const sql = require('mssql');
const config = require('./config.js');
const fs = require('fs');

async function executeSQLFile() {
  const pool = await sql.connect(config.db);
  
  // 读取 SQL 文件
  const sqlFile = fs.readFileSync('./create_rule_templates_table.sql', 'utf8');
  
  console.log('开始执行 SQL 脚本...\n');
  
  try {
    // 分割 SQL 语句（按 GO 分割）
    const batches = sqlFile.split(/\bGO\b/gi).map(b => b.trim()).filter(b => b.length > 0);
    
    for (let i = 0; i < batches.length; i++) {
      const batch = batches[i];
      if (batch.length === 0) continue;
      
      console.log(`执行批次 ${i + 1}/${batches.length}...`);
      try {
        const result = await pool.request().batch(batch);
        if (result.recordsets && result.recordsets.length > 0) {
          console.log(`  查询返回 ${result.recordsets[0].length} 行`);
          console.table(result.recordsets[0].slice(0, 10)); // 只显示前10行
        }
      } catch(e) {
        console.error(`  错误: ${e.message}`);
      }
    }
    
    console.log('\n✅ SQL 脚本执行完成！');
    
    // 验证表是否创建成功
    console.log('\n验证 rule_templates 表:');
    const check = await pool.request().query('SELECT * FROM rule_templates');
    console.table(check.recordset);
    
  } catch(e) {
    console.error('执行失败:', e);
  }
  
  await pool.close();
}

executeSQLFile().catch(console.error);
