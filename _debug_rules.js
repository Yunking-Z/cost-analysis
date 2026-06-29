var sql = require('mssql');
var config = require('./config');
(async function() {
  var pool = await sql.connect(config.db);
  
  // 查所有往 lab_rd_mech_labor, lab_rd_elec_labor, lab_prod_direct 等列写的规则
  var cols = ['lab_rd_mech_labor', 'lab_rd_elec_labor', 'lab_prod_direct', 'lab_prod_indirect', 'lab_as_labor'];
  for (var i = 0; i < cols.length; i++) {
    var r = await pool.request()
      .input('col', sql.VarChar(100), cols[i])
      .query("SELECT id, name, source_table_id, aggregation, source_column FROM relationship_rules WHERE target_column = @col AND enabled = 1 ORDER BY id");
    console.log('\n=== 往 ' + cols[i] + ' 写的规则 (' + r.recordset.length + ' 条) ===');
    for (var j = 0; j < r.recordset.length; j++) {
      var x = r.recordset[j];
      console.log('#' + x.id + ' ' + x.name + ' srcTable=' + x.source_table_id + ' agg=' + x.aggregation + ' srcCol=' + (x.source_column || '(row_data keys)'));
    }
  }
  
  // 再查看标准表6 机械工时表 有哪些值列
  var t6 = await pool.request()
    .query("SELECT TOP 1 row_data FROM standard_import_rows r JOIN standard_import_data i ON r.import_id=i.id WHERE i.table_name='standard_mech_labor' AND i.period='202604'");
  var rd = typeof t6.recordset[0].row_data === 'string' ? JSON.parse(t6.recordset[0].row_data) : t6.recordset[0].row_data;
  console.log('\n=== standard_mech_labor row_data keys ===');
  console.log(JSON.stringify(Object.keys(rd)));
  
  pool.close();
})();
