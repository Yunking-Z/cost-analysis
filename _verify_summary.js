var sql = require('mssql');
var config = require('./config');
(async () => {
  var pool = await sql.connect(config.db);
  
  var cols = [
    'mat_subtotal','lab_subtotal','oh_subtotal',
    'internal_material','internal_labor','internal_oh','internal_total',
    'sale_material','sale_labor','sale_oh','sale_total',
    'material_grand_total','labor_grand_total','oh_grand_total','cost_total'
  ];
  
  console.log("=== cost_summary_v2 汇总列检查 ===\n");
  for (var i=0; i<cols.length; i++) {
    try {
      var r = await pool.request().query(
        "SELECT COUNT(*) AS nz, SUM(" + cols[i] + ") AS tv " +
        "FROM cost_summary_v2 WHERE year_month='202604' AND " + cols[i] + " IS NOT NULL AND " + cols[i] + "<>0"
      );
      var nz = r.recordset[0].nz;
      var tv = r.recordset[0].tv;
      var marker = (nz > 0) ? "✅" : "⚠️";
      console.log(marker + " " + cols[i] + ": " + nz + " rows, total=" + (tv ? tv.toFixed(2) : "NULL"));
    } catch(e) {
      console.log("❌ " + cols[i] + ": ERROR - " + e.message);
    }
  }
  
  // Also check the other center total columns
  console.log("\n=== 其他中心汇总列 ===\n");
  var otherCols = [
    'prod_material_total','prod_labor_total','prod_oh_total',
    'rd_material_total','rd_labor_total','rd_oh_total'
  ];
  for (var i=0; i<otherCols.length; i++) {
    try {
      var r = await pool.request().query(
        "SELECT COUNT(*) AS nz, SUM(" + otherCols[i] + ") AS tv " +
        "FROM cost_summary_v2 WHERE year_month='202604' AND " + otherCols[i] + " IS NOT NULL AND " + otherCols[i] + "<>0"
      );
      var nz = r.recordset[0].nz;
      var tv = r.recordset[0].tv;
      var marker = (nz > 0) ? "✅" : "⚠️";
      console.log(marker + " " + otherCols[i] + ": " + nz + " rows, total=" + (tv ? tv.toFixed(2) : "NULL"));
    } catch(e) {
      console.log("❌ " + otherCols[i] + ": ERROR - " + e.message);
    }
  }
  
  pool.close();
})();
