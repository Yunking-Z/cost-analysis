var sql = require('mssql');
var config = require('./config');
(async () => {
  var pool = await sql.connect(config.db);
  
  // Check standard_mech_labor data - what are the column values?
  var r = await pool.request()
    .query("SELECT TOP 5 row_data FROM standard_import_rows r JOIN standard_import_data i ON r.import_id=i.id WHERE i.table_name='standard_mech_labor' AND i.period='202604' ORDER BY r.row_index");
  
  console.log("=== standard_mech_labor row_data samples ===");
  for (var i=0; i<r.recordset.length; i++) {
    var rd = typeof r.recordset[i].row_data === 'string' ? JSON.parse(r.recordset[i].row_data) : r.recordset[i].row_data;
    console.log("Row " + r.recordset[i].row_index + ":", JSON.stringify(rd));
  }
  
  // Check: are there any rules that write to lab_*_labor columns?
  var r2 = await pool.request()
    .query("SELECT id, name, target_column, source_table_id, source_column FROM relationship_rules WHERE target_column LIKE '%labor%' ORDER BY id");
  console.log("\n=== Rules writing to *_labor columns ===");
  console.log("Count:", r2.recordset.length);
  for (var i=0; i<r2.recordset.length; i++) {
    console.log("#" + r2.recordset[i].id + " " + r2.recordset[i].name + " target=" + r2.recordset[i].target_column + " srcTable=" + r2.recordset[i].source_table_id + " srcCol=" + (r2.recordset[i].source_column||'null'));
  }
  
  pool.close();
})();
