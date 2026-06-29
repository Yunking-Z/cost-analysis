var sql = require('mssql');
var config = require('./config');
(async () => {
  var pool = await sql.connect(config.db);
  var r = await pool.request().query(
    "SELECT table_name, period, status, row_count FROM standard_import_data ORDER BY id"
  );
  console.log("=== 导入汇总 ===");
  var total = 0;
  for (var i=0; i<r.recordset.length; i++) {
    var imp = r.recordset[i];
    console.log(imp.table_name + ' ' + imp.status + ' ' + imp.row_count + ' rows');
    total += imp.row_count;
  }
  console.log("Total: " + total + " rows across " + r.recordset.length + " tables");
  pool.close();
})();
