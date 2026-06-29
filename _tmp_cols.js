
const sql = require('mssql');
const config = {
  user: 'sa', password: 'Admin@123', server: '192.168.1.28',
  database: 'CostAnalysisDB', options: { encrypt: false, trustServerCertificate: true }
};
sql.connect(config).then(async pool => {
  // 查intermediate_mfg列名
  const cols = await pool.request().query(`
    SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS 
    WHERE TABLE_NAME='intermediate_mfg' AND COLUMN_NAME LIKE '%lab%'
    ORDER BY ORDINAL_POSITION
  `);
  console.log("intermediate_mfg lab列:", JSON.stringify(cols.recordset.map(r=>r.COLUMN_NAME)));
  
  // 查工时相关列
  const cols2 = await pool.request().query(`
    SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS 
    WHERE TABLE_NAME='intermediate_mfg' AND (COLUMN_NAME LIKE '%hours%' OR COLUMN_NAME LIKE '%生产%')
    ORDER BY ORDINAL_POSITION
  `);
  console.log("工时相关列:", JSON.stringify(cols2.recordset.map(r=>r.COLUMN_NAME)));
  
  pool.close();
}).catch(e => console.error(e));
