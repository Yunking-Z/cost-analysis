
const sql = require('mssql');
const config = {
  user: 'sa', password: 'Admin@123', server: '192.168.1.28',
  database: 'CostAnalysisDB', options: { encrypt: false, trustServerCertificate: true }
};
sql.connect(config).then(async pool => {
  // 检查202605的状态
  const r = await pool.request().input('p', '202605')
    .query('SELECT * FROM period_status WHERE period=@p');
  console.log("期间状态:", JSON.stringify(r.recordset));
  
  // 检查intermediate_rd是否有数据
  const r2 = await pool.request().input('p', '202605')
    .query('SELECT COUNT(*) as cnt FROM intermediate_rd WHERE period=@p');
  console.log("intermediate_rd行数:", r2.recordset[0].cnt);
  
  pool.close();
}).catch(e => console.error(e));
