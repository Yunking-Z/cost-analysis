var sql = require('mssql');
var config = require('./config');
(async () => {
  var pool = await sql.connect(config.db);
  
  // 查这些规则详情
  var r = await pool.request()
    .query("SELECT id, name, source_table_id, target_column FROM relationship_rules WHERE id IN (44,45,48,50,55,57,66,68) ORDER BY id");
  console.log("=== 错误规则 ===");
  for (var i=0; i<r.recordset.length; i++) {
    var x = r.recordset[i];
    console.log('#' + x.id + ' ' + x.name + ' source_table_id=' + x.source_table_id + ' target=' + x.target_column);
  }
  
  // 查 standard_tables 确认 ID 10 是制造费用表
  var st = await pool.request()
    .query("SELECT id, table_name, display_name FROM standard_tables ORDER BY id");
  console.log("\n=== standard_tables ===");
  for (var i=0; i<st.recordset.length; i++) {
    var t = st.recordset[i];
    console.log('#' + t.id + ' ' + t.table_name + ' (' + t.display_name + ')');
  }
  
  // 这些规则的目标列是什么？确定是否都属于制造费用表
  // 差旅、修理、技术服务都是制造费用科目，源表应为 10 (standard_mfg_cost)
  
  // 修复：source_table_id=11 -> 10
  var u = await pool.request()
    .query("UPDATE relationship_rules SET source_table_id=10 WHERE source_table_id=11");
  console.log("\nUpdated:", u.rowsAffected ? u.rowsAffected[0] : '?', "rules from source_table_id=11 -> 10");
  
  pool.close();
})();
