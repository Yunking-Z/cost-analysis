var sql = require('mssql');
var config = require('./config');
(async () => {
  var pool = await sql.connect(config.db);
  
  // Check intermediate_rd and intermediate_mfg columns that have "lab" prefix
  for (var tn of ['intermediate_rd', 'intermediate_mfg', 'intermediate_sales']) {
    var cols = await pool.request().query(
      "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME='" + tn + "'"
    );
    var labCols = cols.recordset.map(x => x.COLUMN_NAME).filter(c => c.startsWith('lab'));
    console.log("\n=== " + tn + " lab 列 ===");
    
    for (var j=0; j<labCols.length; j++) {
      try {
        var r = await pool.request().query(
          "SELECT COUNT(*) AS cnt FROM " + tn + " WHERE year_month='202604' AND " + labCols[j] + " IS NOT NULL AND " + labCols[j] + "<>0"
        );
        if (r.recordset[0].cnt > 0) {
          var r2 = await pool.request().query(
            "SELECT SUM(" + labCols[j] + ") AS tv FROM " + tn + " WHERE year_month='202604' AND " + labCols[j] + "<>0"
          );
          console.log("✅ " + labCols[j] + ": " + r.recordset[0].cnt + " rows, total=" + (r2.recordset[0].tv ? r2.recordset[0].tv.toFixed(2) : '0'));
        } else {
          console.log("❌ " + labCols[j] + ": 0 rows");
        }
      } catch(e) {
        console.log("ERR " + labCols[j] + ": " + e.message);
      }
    }
  }
  
  // Also check if the Step 4 executor code has an issue
  pool.close();
})();
