
const sql = require('mssql');
const config = {
  user: 'sa', password: 'Admin@123', server: '192.168.1.28',
  database: 'CostAnalysisDB', options: { encrypt: false, trustServerCertificate: true }
};

(async () => {
  const pool = await sql.connect(config);
  
  // 导出cost_summary_v2到CSV
  const r = await pool.request().input('p', '202605')
    .query(`
      SELECT material_code, mat_rd_material, lab_rd_mech_hours, lab_rd_elec_hours, 
             lab_mfg_production_hours, lab_prod_hours, oh_rd_mech_welfare, oh_rd_elec_welfare,
             mat_subtotal, lab_subtotal, oh_subtotal
      FROM cost_summary_v2 
      WHERE period=@p
      ORDER BY material_code
    `);
  
  // 写CSV
  const fs = require('fs');
  const csvPath = 'C:/Users/38679/Desktop/成本分析系统/202605汇总_V0.199修复后.csv';
  
  let csv = '物料编码,材料成本,机械工时,电气工时,厂内生产工时,机械福利费,电气福利费,材料小计,人工小计,制费小计\n';
  for (const row of r.recordset) {
    csv += [
      row.material_code,
      row.mat_rd_material || 0,
      row.lab_rd_mech_hours || 0,
      row.lab_rd_elec_hours || 0,
      row.lab_mfg_production_hours || row.lab_prod_hours || 0,
      row.oh_rd_mech_welfare || 0,
      row.oh_rd_elec_welfare || 0,
      row.mat_subtotal || 0,
      row.lab_subtotal || 0,
      row.oh_subtotal || 0
    ].join(',') + '\n';
  }
  
  fs.writeFileSync(csvPath, '\uFEFF' + csv, 'utf-8');
  console.log('CSV已导出:', csvPath);
  console.log('共', r.recordset.length, '行');
  
  // 打印前5行
  console.log('\n前5行:');
  r.recordset.slice(0, 5).forEach(row => {
    console.log(row.material_code, 
      '机械工时=' + (row.lab_rd_mech_hours || 0),
      '电气工时=' + (row.lab_rd_elec_hours || 0),
      '厂内生产=' + (row.lab_prod_hours || 0));
  });
  
  pool.close();
})();
