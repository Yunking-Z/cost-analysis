var sql = require('mssql');
var config = require('./config');
(async () => {
  var pool = await sql.connect(config.db);
  
  // Fix schema: 分摊金额 -> 金额
  var r = await pool.request()
    .query("UPDATE standard_table_schema SET column_name='金额' WHERE table_name='standard_outsourcing_cost' AND column_name='分摊金额'");
  console.log("Schema updated:", r.rowsAffected ? r.rowsAffected[0] : '?');
  
  // Delete the failed import
  var d = await pool.request().query("DELETE FROM standard_import_rows WHERE import_id=144");
  console.log("Import rows deleted:", d.rowsAffected ? d.rowsAffected[0] : '?');
  
  var d2 = await pool.request().query("DELETE FROM standard_import_data WHERE id=144");
  console.log("Import data deleted:", d2.rowsAffected ? d2.rowsAffected[0] : '?');
  
  // Check if column_name_cn exists in relationship_rules
  var cols = await pool.request().query(
    "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME='relationship_rules'"
  );
  console.log("relationship_rules 列:", JSON.stringify(cols.recordset.map(function(x){return x.COLUMN_NAME})));
  
  pool.close();
  console.log('Done. Now re-import table 11.');
})();
