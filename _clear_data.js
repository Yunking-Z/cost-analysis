var sql = require('mssql');
var config = require('./config');
(async () => {
  var pool = await sql.connect(config.db);
  
  var tables = [
    'standard_import_rows',
    'standard_import_data',
    'standard_imports',
    'engine_execution_log',
    'period_status',
    'intermediate_rd',
    'intermediate_mfg',
    'intermediate_sales',
    'cost_summary_v2'
  ];
  
  for (var i=0; i<tables.length; i++) {
    try {
      var result = await pool.request().query('DELETE FROM ' + tables[i]);
      console.log(tables[i] + ': ' + (result.rowsAffected ? result.rowsAffected[0] : 0) + ' row(s) deleted');
    } catch(e) {
      console.log(tables[i] + ': ERROR - ' + e.message);
    }
  }
  
  console.log('\n=== 数据清除完成 ===');
  pool.close();
})();
