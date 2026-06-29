
const sql = require('mssql');
const config = {
  user: 'sa', password: 'Admin@123', server: '192.168.1.28',
  database: 'CostAnalysisDB', options: { encrypt: false, trustServerCertificate: true }
};
sql.connect(config).then(async pool => {
  // 先检查表是否存在，有哪些列
  const cols = await pool.request().query(`
    SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS 
    WHERE TABLE_NAME='intermediate_rd' ORDER BY ORDINAL_POSITION
  `);
  console.log("intermediate_rd 列数:", cols.recordset.length);
  console.log("列名:", JSON.stringify(cols.recordset.map(r=>r.COLUMN_NAME)));
  
  // 查机械工时相关列的实际数据
  const rd = await pool.request().input('p', '202605')
    .query(`SELECT TOP 5 proj_code, rd_mech_labor_hours, rd_elec_labor_hours 
            FROM intermediate_rd WHERE year_month=@p`);
  console.log("\n前5行:", JSON.stringify(rd.recordset, null, 2));
  
  // 查合计
  const sumRd = await pool.request().input('p', '202605')
    .query(`SELECT 
      SUM(rd_mech_labor_hours) as mech_total, 
      SUM(rd_elec_labor_hours) as elec_total,
      COUNT(*) as total_rows,
      SUM(CASE WHEN rd_mech_labor_hours>0 THEN 1 ELSE 0 END) as mech_nonzero,
      SUM(CASE WHEN rd_elec_labor_hours>0 THEN 1 ELSE 0 END) as elec_nonzero
    FROM intermediate_rd WHERE year_month=@p`);
  console.log("\n合计:", JSON.stringify(sumRd.recordset[0]));
  
  pool.close();
}).catch(e => { console.error("ERROR:", e.message); process.exit(1); });
