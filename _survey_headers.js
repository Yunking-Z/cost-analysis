var sql = require('mssql');
var config = require('./config');
(async () => {
  var pool = await sql.connect(config.db);
  
  var imports = await pool.request().query(
    "SELECT i.id, i.table_name, i.period, i.data_json, st.display_name " +
    "FROM standard_import_data i " +
    "JOIN standard_tables st ON st.table_name = i.table_name " +
    "WHERE i.id IN (SELECT MAX(id) FROM standard_import_data GROUP BY table_name, period) " +
    "ORDER BY st.id"
  );
  
  var allDeptCols = new Set();
  console.log("=== 各表最新导入 headers 中部门相关列 ===");
  for (var idx = 0; idx < imports.recordset.length; idx++) {
    var imp = imports.recordset[idx];
    var dj = typeof imp.data_json === 'string' ? JSON.parse(imp.data_json) : (imp.data_json || {});
    var headers = dj.headers || [];
    var deptHeaders = headers.filter(function(h) {
      return h.includes('部门') || h.includes('行政') || h.includes('单位') || h.includes('中心');
    });
    if (deptHeaders.length > 0) {
      console.log('表' + imp.table_name + ' (' + imp.display_name + '): ' + JSON.stringify(deptHeaders));
      deptHeaders.forEach(function(h) { allDeptCols.add(h); });
    }
  }
  console.log("\n=== 所有部门相关列名去重 ===");
  console.log(JSON.stringify(Array.from(allDeptCols)));
  
  // 2. 规则中使用的部门相关列名
  var rules = await pool.request().query(
    "SELECT id, name, filters_json FROM relationship_rules WHERE filters_json IS NOT NULL ORDER BY id"
  );
  
  var ruleDeptCols = new Set();
  console.log("\n=== 规则中使用的部门相关列名 ===");
  for (var ri = 0; ri < rules.recordset.length; ri++) {
    var r = rules.recordset[ri];
    var filters = typeof r.filters_json === 'string' ? JSON.parse(r.filters_json) : (r.filters_json || []);
    for (var fi = 0; fi < filters.length; fi++) {
      var col = filters[fi].column || '';
      if (col.includes('部门') || col.includes('行政')) {
        ruleDeptCols.add(col);
        console.log('  #' + r.id + ' ' + r.name + ': ' + col);
      }
    }
  }
  console.log("\n=== 规则部门列名去重 ===");
  console.log(JSON.stringify(Array.from(ruleDeptCols)));
  
  // 3. department_center_mapping 的字段
  var deptCols = await pool.request().query(
    "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME='department_center_mapping'"
  );
  console.log("\n=== department_center_mapping 列 ===");
  console.log(JSON.stringify(deptCols.recordset.map(function(x) { return x.COLUMN_NAME; })));
  
  pool.close();
})();
