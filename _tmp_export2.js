
const sql = require('mssql');
const config = {
  user: 'sa', password: 'Admin@123', server: '192.168.1.28',
  database: 'CostAnalysisDB', options: { encrypt: false, trustServerCertificate: true }
};

(async () => {
  const pool = await sql.connect(config);
  
  // 查cost_summary_v2列名（工时相关）
  const cols = await pool.request().query(`
    SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS 
    WHERE TABLE_NAME='cost_summary_v2' AND COLUMN_NAME LIKE '%hours%'
    ORDER BY ORDINAL_POSITION
  `);
  console.log("工时列:", JSON.stringify(cols.recordset.map(r=>r.COLUMN_NAME)));
  
  // 导出关键列
  const r = await pool.request().input('p', '202605')
    .query(`
      SELECT TOP 5 material_code, lab_rd_mech_hours, lab_rd_elec_hours
      FROM cost_summary_v2 
      WHERE period=@p
    `);
  console.log("\n前5行:", JSON.stringify(r.recordset));
  
  pool.close();
})();
