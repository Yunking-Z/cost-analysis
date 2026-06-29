
const sql = require('mssql');
const config = {
  user: 'sa', password: 'Admin@123', server: '192.168.1.28',
  database: 'CostAnalysisDB', options: { encrypt: false, trustServerCertificate: true }
};
sql.connect(config).then(async pool => {
  // 列名是 lab_rd_mech_hours 不是 rd_mech_labor_hours
  const rd = await pool.request().input('p', '202605')
    .query(`SELECT TOP 5 material_code, lab_rd_mech_hours, lab_rd_elec_hours 
            FROM intermediate_rd WHERE year_month=@p`);
  console.log("intermediate_rd 前5行:", JSON.stringify(rd.recordset, null, 2));
  
  // 查合计
  const sumRd = await pool.request().input('p', '202605')
    .query(`SELECT 
      SUM(lab_rd_mech_hours) as mech_total, 
      SUM(lab_rd_elec_hours) as elec_total,
      COUNT(*) as total_rows,
      SUM(CASE WHEN lab_rd_mech_hours>0 THEN 1 ELSE 0 END) as mech_nonzero,
      SUM(CASE WHEN lab_rd_elec_hours>0 THEN 1 ELSE 0 END) as elec_nonzero
    FROM intermediate_rd WHERE year_month=@p`);
  console.log("\nintermediate_rd 合计:", JSON.stringify(sumRd.recordset[0]));
  
  // 查 intermediate_mfg
  const cols2 = await pool.request().query(`
    SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS 
    WHERE TABLE_NAME='intermediate_mfg' ORDER BY ORDINAL_POSITION
  `);
  console.log("\nintermediate_mfg 列:", JSON.stringify(cols2.recordset.map(r=>r.COLUMN_NAME)));
  
  // 查厂内生产工时
  const mfg = await pool.request().input('p', '202605')
    .query(`SELECT TOP 5 material_code, lab_mfg_production_hours 
            FROM intermediate_mfg WHERE year_month=@p`);
  console.log("\nintermediate_mfg 前5行:", JSON.stringify(mfg.recordset, null, 2));
  
  const sumMfg = await pool.request().input('p', '202605')
    .query(`SELECT 
      SUM(lab_mfg_production_hours) as prod_total,
      COUNT(*) as total_rows,
      SUM(CASE WHEN lab_mfg_production_hours>0 THEN 1 ELSE 0 END) as prod_nonzero
    FROM intermediate_mfg WHERE year_month=@p`);
  console.log("\nintermediate_mfg 合计:", JSON.stringify(sumMfg.recordset[0]));
  
  pool.close();
}).catch(e => { console.error("ERROR:", e.message); process.exit(1); });
