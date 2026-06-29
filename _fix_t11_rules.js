var sql = require('mssql');
var config = require('./config');
(async () => {
  var pool = await sql.connect(config.db);
  
  // 查新导入的行数据
  var rows = await pool.request().query(
    "SELECT TOP 1 row_index, row_data FROM standard_import_rows r " +
    "INNER JOIN standard_import_data i ON r.import_id=i.id " +
    "WHERE i.table_name='standard_outsourcing_cost' AND i.period='202604' ORDER BY r.row_index"
  );
  var rd = typeof rows.recordset[0].row_data === 'string' ? JSON.parse(rows.recordset[0].row_data) : rows.recordset[0].row_data;
  console.log("=== 表11 row_data keys ===");
  console.log(JSON.stringify(Object.keys(rd)));
  console.log("=== row_data ===");
  console.log(JSON.stringify(rd));
  
  // Find the amount column key - could be "金额", " 金额 ", etc
  var amountKey = null;
  for (var k in rd) {
    if (k.trim() === '金额') { amountKey = k; break; }
  }
  console.log("\n金额列 key 名: '" + amountKey + "' (length=" + amountKey.length + ")");
  
  // Update rules 23, 25, 31 to use this key
  var rulesToUpdate = [23, 25, 31];
  for (var i=0; i<rulesToUpdate.length; i++) {
    var rid = rulesToUpdate[i];
    await pool.request()
      .input('id', sql.Int, rid)
      .input('col', sql.NVarChar(50), amountKey)
      .query("UPDATE relationship_rules SET source_column=@col WHERE id=@id");
    console.log("Rule #" + rid + " source_column updated to '" + amountKey + "'");
  }
  
  // Verify
  var verify = await pool.request().query(
    "SELECT id, name, source_column FROM relationship_rules WHERE id IN (23,25,31) ORDER BY id"
  );
  console.log("\n=== 验证 ===");
  for (var i=0; i<verify.recordset.length; i++) {
    var v = verify.recordset[i];
    console.log('#' + v.id + ' ' + v.name + ': source_column=' + v.source_column);
  }
  
  pool.close();
})();
