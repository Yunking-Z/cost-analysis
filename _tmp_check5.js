
const sql = require('mssql');
const config = {
  user: 'sa', password: 'Admin@123', server: '192.168.1.28',
  database: 'CostAnalysisDB', options: { encrypt: false, trustServerCertificate: true }
};
sql.connect(config).then(async pool => {
  // 查表7的所有row_data keys
  const r = await pool.request()
    .input('tn', 'standard_mech_labor')
    .input('p', '202605')
    .query(`
      SELECT TOP 1 ir.row_data
      FROM standard_import_data i
      LEFT JOIN standard_import_rows ir ON ir.import_id = i.id
      WHERE i.table_name = @tn AND i.period = @p
    `);
  
  if (r.recordset.length > 0) {
    const rd = JSON.parse(r.recordset[0].row_data || '{}');
    const keys = Object.keys(rd);
    console.log("表7 row_data 所有key:");
    keys.forEach((k, i) => console.log(`  [${i}] "${k}"`));
    
    // 找工时相关key
    const hourKeys = keys.filter(k => k.includes('工时') || k.includes('加班'));
    console.log("\n工时相关key:", JSON.stringify(hourKeys));
    
    // 找项目相关key
    const projKeys = keys.filter(k => k.includes('项目') || k.includes('线号'));
    console.log("项目相关key:", JSON.stringify(projKeys));
    
    // 打印第一行完整数据
    console.log("\n第一行数据:");
    for (const [k, v] of Object.entries(rd)) {
      console.log(`  "${k}": "${v}"`);
    }
  } else {
    console.log("表7无数据");
  }
  
  pool.close();
}).catch(e => { console.error("ERROR:", e.message); process.exit(1); });
