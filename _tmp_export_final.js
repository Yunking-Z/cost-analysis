
const sql = require('mssql');
const fs = require('fs');
const config = {
  user: 'sa', password: 'Admin@123', server: '192.168.1.28',
  database: 'CostAnalysisDB', options: { encrypt: false, trustServerCertificate: true }
};

(async () => {
  const pool = await sql.connect(config);
  
  const r = await pool.request().input('p', '202605')
    .query(`SELECT material_code, lab_rd_mech_hours, lab_rd_elec_hours, lab_prod_hours,
             mat_subtotal, lab_subtotal, oh_subtotal, cost_total
      FROM cost_summary_v2 
      WHERE period=@p
      ORDER BY material_code
    `);
  
  const csvPath = 'C:/Users/38679/Desktop/成本分析系统/202605汇总_V0.199修复后.csv';
  
  let csv = '物料编码,机械工时,电气工时,厂内生产工时,材料小计,人工小计,制费小计,总成本\n';
  for (const row of r.recordset) {
    csv += [
      row.material_code,
      row.lab_rd_mech_hours || 0,
      row.lab_rd_elec_hours || 0,
      row.lab_prod_hours || 0,
      row.mat_subtotal || 0,
      row.lab_subtotal || 0,
      row.oh_subtotal || 0,
      row.cost_total || 0
    ].join(',') + '\n';
  }
  
  fs.writeFileSync(csvPath, '\uFEFF' + csv, 'utf-8');
  console.log('CSV已导出:', csvPath);
  console.log('共', r.recordset.length, '行');
  console.log('\n前5行:');
  r.recordset.slice(0, 5).forEach(row => {
    console.log(row.material_code, 
      '机械=' + (row.lab_rd_mech_hours || 0),
      '电气=' + (row.lab_rd_elec_hours || 0),
      '生产=' + (row.lab_prod_hours || 0));
  });
  
  pool.close();
})();
