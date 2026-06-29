
const sql = require('mssql');
const config = {
  user: 'sa', password: 'Admin@123', server: '192.168.1.28',
  database: 'CostAnalysisDB', options: { encrypt: false, trustServerCertificate: true }
};
sql.connect(config).then(async pool => {
  // 查表7有多少行的"项目编号"非空
  const r = await pool.request()
    .input('tn', 'standard_mech_labor')
    .input('p', '202605')
    .query(`
      SELECT COUNT(*) as total, 
             SUM(CASE WHEN row_data LIKE '%"项目编号":"%"' THEN 1 ELSE 0 END) as has_proj_code
      FROM standard_import_rows ir
      JOIN standard_import_data i ON i.id = ir.import_id
      WHERE i.table_name = @tn AND i.period = @p
    `);
  console.log("表7行数统计:", JSON.stringify(r.recordset[0]));
  
  // 直接查几行看看"项目编号"的值
  const r2 = await pool.request()
    .input('tn', 'standard_mech_labor')
    .input('p', '202605')
    .query(`
      SELECT TOP 10 ir.row_data
      FROM standard_import_rows ir
      JOIN standard_import_data i ON i.id = ir.import_id
      WHERE i.table_name = @tn AND i.period = @p
    `);
  
  console.log("\n前10行的项目编号:");
  r2.recordset.forEach((row, i) => {
    const rd = JSON.parse(row.row_data || '{}');
    console.log(`  [${i}] 项目="${rd["项目"]}" 项目编号="${rd["项目编号"]}" 工时="${rd["工时（含加班）"]}" _project_code="${rd["_project_code"]}"`);
  });
  
  pool.close();
}).catch(e => { console.error("ERROR:", e.message); process.exit(1); });
