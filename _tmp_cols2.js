
const sql = require('mssql');
const config = {
  user: 'sa', password: 'Admin@123', server: '192.168.1.28',
  database: 'CostAnalysisDB', options: { encrypt: false, trustServerCertificate: true }
};

(async () => {
  const pool = await sql.connect(config);
  
  // 查所有列名
  const cols = await pool.request().query(`
    SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS 
    WHERE TABLE_NAME='cost_summary_v2'
    ORDER BY ORDINAL_POSITION
  `);
  console.log("cost_summary_v2 所有列:");
  cols.recordset.forEach((c, i) => console.log(`  [${i}] ${c.COLUMN_NAME}`));
  
  // 用*查前3行看看
  const r = await pool.request().input('p', '202605')
    .query(`SELECT TOP 3 * FROM cost_summary_v2 WHERE period=@p`);
  console.log("\n前3行数据:", JSON.stringify(r.recordset, null, 2));
  
  pool.close();
})();
