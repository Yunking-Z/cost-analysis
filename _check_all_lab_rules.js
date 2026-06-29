var sql = require('mssql');
var config = require('./config');
(async function() {
  var pool = await sql.connect(config.db);
  
  // 查所有 target_column 包含 lab_ 的规则
  var r = await pool.request()
    .query("SELECT id, name, target_column, source_table_id, source_column, aggregation FROM relationship_rules WHERE target_column LIKE 'lab_%' AND enabled=1 ORDER BY target_column, id");
  console.log('=== 所有 target_column LIKE lab_% 的启用规则 ===\n');
  console.log('Total:', r.recordset.length, 'rules');
  
  var byTarget = {};
  for (var i=0; i<r.recordset.length; i++) {
    var x = r.recordset[i];
    if (!byTarget[x.target_column]) byTarget[x.target_column] = [];
    byTarget[x.target_column].push('#' + x.id + ' ' + x.name + ' (srcTable=' + x.source_table_id + ',agg=' + x.aggregation + ',srcCol=' + (x.source_column||'null') + ')');
  }
  
  var targets = Object.keys(byTarget).sort();
  for (var j=0; j<targets.length; j++) {
    console.log(targets[j] + ' (' + byTarget[targets[j]].length + ' rules):');
    for (var k=0; k<byTarget[targets[j]].length; k++) {
      console.log('  ' + byTarget[targets[j]][k]);
    }
  }
  
  pool.close();
})();
