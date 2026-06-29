
const sql = require('mssql');
const config = {
  user: 'sa', password: 'Admin@123', server: '192.168.1.28',
  database: 'CostAnalysisDB', options: { encrypt: false, trustServerCertificate: true }
};
sql.connect(config).then(async pool => {
  // 查列名
  const cols = await pool.request().query(`
    SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS 
    WHERE TABLE_NAME='intermediate_rd'
  `);
  const colNames = cols.recordset.map(r=>r.COLUMN_NAME);
  console.log("intermediate_rd 有 period 列?", colNames.includes('period'));
  // 找期间列
  const periodCol = colNames.find(c => c.includes('period') || c.includes('month') || c === 'year_month');
  console.log("期间列:", periodCol);
  
  // 用正确的列名查
  const periodColName = periodCol || 'period';
  const rd = await pool.request().input('p', '202605')
    .query(`SELECT TOP 5 material_code, lab_rd_mech_hours, lab_rd_elec_hours 
            FROM intermediate_rd WHERE ${periodColName}=@p`);
  console.log("\n前5行:", JSON.stringify(rd.recordset, null, 2));
  
  const sumRd = await pool.request().input('p', '202605')
    .query(`SELECT 
      SUM(lab_rd_mech_hours) as mech_total, 
      SUM(lab_rd_elec_hours) as elec_total,
      COUNT(*) as total_rows,
      SUM(CASE WHEN lab_rd_mech_hours>0 THEN 1 ELSE 0 END) as mech_nonzero,
      SUM(CASE WHEN lab_rd_elec_hours>0 THEN 1 ELSE 0 END) as elec_nonzero
    FROM intermediate_rd WHERE ${periodColName}=@p`);
  console.log("合计:", JSON.stringify(sumRd.recordset[0]));
  
  pool.close();
}).catch(e => { console.error("ERROR:", e.message); process.exit(1); });
