
const sql = require('mssql');
const executor = require('./engine/executor.js');

const config = {
  user: 'sa', password: 'Admin@123', server: '192.168.1.28',
  database: 'CostAnalysisDB', options: { encrypt: false, trustServerCertificate: true }
};

(async () => {
  const pool = await sql.connect(config);
  console.log("[Step 4] 开始执行...");
  
  try {
    const result = await executor.executeStep4_GenerateSummary(pool, '202605', 'debug-fix');
    console.log("[Step 4] 完成:", JSON.stringify(result));
  } catch (e) {
    console.error("[ERROR]", e.message);
    console.error(e.stack);
  } finally {
    pool.close();
  }
})();
