
const sql = require('mssql');
const config = {
  user: 'sa', password: 'Admin@123', server: '192.168.1.28',
  database: 'CostAnalysisDB', options: { encrypt: false, trustServerCertificate: true }
};
sql.connect(config).then(async pool => {
  console.log("=== intermediate_rd 机械/电气工时数据 ===");
  const rd = await pool.request().input('p', sql.VarChar(6), '202605')
    .query("SELECT proj_code, rd_mech_labor_hours, rd_elec_labor_hours FROM intermediate_rd WHERE year_month=@p ORDER BY rd_mech_labor_hours DESC");
  console.log("机械工时合计:", rd.recordset.reduce((s,r)=>s+(r.rd_mech_labor_hours||0),0));
  console.log("电气工时合计:", rd.recordset.reduce((s,r)=>s+(r.rd_elec_labor_hours||0),0));
  console.log("机械工时>0的行数:", rd.recordset.filter(r=>r.rd_mech_labor_hours>0).length);
  console.log("电气工时>0的行数:", rd.recordset.filter(r=>r.rd_elec_labor_hours>0).length);
  console.log("前5行:", JSON.stringify(rd.recordset.slice(0,5), null, 2));
  
  console.log("\n=== intermediate_mfg 厂内生产工时数据 ===");
  const mfg = await pool.request().input('p', sql.VarChar(6), '202605')
    .query("SELECT proj_code, mfg_production_labor_hours FROM intermediate_mfg WHERE year_month=@p ORDER BY mfg_production_labor_hours DESC");
  console.log("厂内生产工时合计:", mfg.recordset.reduce((s,r)=>s+(r.mfg_production_labor_hours||0),0));
  console.log("厂内生产工时>0的行数:", mfg.recordset.filter(r=>r.mfg_production_labor_hours>0).length);
  console.log("前5行:", JSON.stringify(mfg.recordset.slice(0,5), null, 2));
  
  pool.close();
}).catch(e => console.error(e));
