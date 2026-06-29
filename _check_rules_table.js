const sql = require('mssql');
const config = require('./config.js');

async function checkTable() {
  const pool = await sql.connect(config.db);
  
  // 检查表结构
  const columns = await pool.request().query(`
    SELECT COLUMN_NAME, DATA_TYPE, IS_NULLABLE
    FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_NAME = 'relationship_rules'
    ORDER BY ORDINAL_POSITION
  `);
  
  console.log('=== relationship_rules 表结构 ===\n');
  columns.recordset.forEach(col => {
    console.log(`${col.COLUMN_NAME} (${col.DATA_TYPE}${col.IS_NULLABLE === 'YES' ? ', NULL' : ''})`);
  });
  
  await pool.close();
}

checkTable().catch(console.error);
