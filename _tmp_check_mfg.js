
const sql = require('mssql');
const config = {
  user: 'sa', password: 'Admin@123', server: '192.168.1.28',
  database: 'CostAnalysisDB', options: { encrypt: false, trustServerCertificate: true }
};
sql.connect(config).then(async pool => {
  // 查intermediate_mfg
  const mfg = await pool.request().input('p', '202605')
    .query(`SELECT 
      SUM(lab_mfg_production_hours) as prod_total,
      SUM(lab_mfg_production_labor) as labor_total,
      COUNT(*) as cnt,
      SUM(CASE WHEN lab_mfg_production_hours>0 THEN 1 ELSE 0 END) as prod_nonzero
    FROM intermediate_mfg WHERE period=@p`);
  console.log("intermediate_mfg:", JSON.stringify(mfg.recordset[0]));
  
  // 查intermediate_rd (already fixed)
  const rd = await pool.request().input('p', '202605')
    .query(`SELECT 
      SUM(lab_rd_mech_hours) as mech_total,
      SUM(lab_rd_elec_hours) as elec_total
    FROM intermediate_rd WHERE period=@p`);
  console.log("intermediate_rd:", JSON.stringify(rd.recordset[0]));
  
  pool.close();
}).catch(e => console.error(e));
