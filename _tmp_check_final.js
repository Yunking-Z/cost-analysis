
const sql = require('mssql');
const config = {
  user: 'sa', password: 'Admin@123', server: '192.168.1.28',
  database: 'CostAnalysisDB', options: { encrypt: false, trustServerCertificate: true }
};
sql.connect(config).then(async pool => {
  // 查intermediate_mfg厂内生产工时
  const mfg = await pool.request().input('p', '202605')
    .query(`SELECT 
      SUM(lab_prod_hours) as prod_total,
      COUNT(*) as cnt,
      SUM(CASE WHEN lab_prod_hours>0 THEN 1 ELSE 0 END) as prod_nonzero
    FROM intermediate_mfg WHERE period=@p`);
  console.log("intermediate_mfg 厂内生产工时:", JSON.stringify(mfg.recordset[0]));
  
  // 查intermediate_rd (已修复)
  const rd = await pool.request().input('p', '202605')
    .query(`SELECT 
      SUM(lab_rd_mech_hours) as mech_total,
      SUM(lab_rd_elec_hours) as elec_total,
      COUNT(*) as cnt
    FROM intermediate_rd WHERE period=@p`);
  console.log("intermediate_rd 机械/电气工时:", JSON.stringify(rd.recordset[0]));
  
  pool.close();
}).catch(e => console.error(e));
