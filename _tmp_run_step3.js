
const sql = require('mssql');
const path = require('path');
const executor = require('./engine/executor.js');

const config = {
  user: 'sa', password: 'Admin@123', server: '192.168.1.28',
  database: 'CostAnalysisDB', options: { encrypt: false, trustServerCertificate: true }
};

(async () => {
  const pool = await sql.connect(config);
  console.log("[Step 3] 开始重新执行...");
  
  try {
    // 先清空intermediate_rd的机械工时列（或者删除重插）
    // 简单做法：删除202605的intermediate_rd数据，重新生成
    await pool.request().input('p', '202605')
      .query('DELETE FROM intermediate_rd WHERE period=@p');
    console.log("  - 已清空intermediate_rd");
    
    // 执行Step 3
    const result = await executor.executeStep3_GenerateIntermediate(pool, '202605', 'debug-fix');
    console.log("[Step 3] 完成:", JSON.stringify(result));
    
    // 检查结果
    const chk = await pool.request().input('p', '202605')
      .query(`SELECT 
        SUM(lab_rd_mech_hours) as mech_total,
        SUM(lab_rd_elec_hours) as elec_total,
        COUNT(*) as cnt,
        SUM(CASE WHEN lab_rd_mech_hours>0 THEN 1 ELSE 0 END) as mech_nonzero
      FROM intermediate_rd WHERE period=@p`);
    console.log("\n[验证] intermediate_rd:");
    console.log(JSON.stringify(chk.recordset[0]));
    
  } catch (e) {
    console.error("[ERROR]", e.message);
    console.error(e.stack);
  } finally {
    pool.close();
  }
})();
