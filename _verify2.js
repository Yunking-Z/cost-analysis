var sql = require('mssql');
var config = require('./config');
(async () => {
  var pool = await sql.connect(config.db);
  
  // 查 cost_summary_v2 列名
  var cols = await pool.request().query(
    "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME='cost_summary_v2'"
  );
  console.log("=== cost_summary_v2 列名 ===");
  console.log(JSON.stringify(cols.recordset.map(x => x.COLUMN_NAME)));
  
  pool.close();
})();
