var sql = require('mssql');
var XLSX = require('xlsx');
var config = require('./config');
(async () => {
  // 读 Excel 原始数据
  var wb = XLSX.readFile('C:/Users/PC/Desktop/成本分析系统/数据模板/标准表/标准表/11-外协费用表.xlsx');
  var sn = wb.SheetNames[0];
  var sheet = wb.Sheets[sn];
  var raw = XLSX.utils.sheet_to_json(sheet, {header:1, defval:''});
  console.log("=== Excel 原始内容（前10行）===");
  for (var i=0; i<Math.min(raw.length, 10); i++) {
    console.log('Row ' + (i+1) + ': ' + JSON.stringify(raw[i]));
  }
  console.log('Total rows:', raw.length);
  
  // 查 schema
  var pool = await sql.connect(config.db);
  var schema = await pool.request().input('tn', sql.NVarChar, 'standard_outsourcing_cost')
    .query("SELECT column_name, is_required, validation_rule FROM standard_table_schema WHERE table_name=@tn ORDER BY display_order");
  console.log("\n=== 表11 Schema ===");
  for (var i=0; i<schema.recordset.length; i++) {
    var s = schema.recordset[i];
    console.log(s.column_name + ' required=' + s.is_required + ' rule=' + s.validation_rule);
  }
  
  // 查导入的rows
  var rows = await pool.request().query(
    "SELECT row_index, row_data FROM standard_import_rows r " +
    "INNER JOIN standard_import_data i ON r.import_id=i.id " +
    "WHERE i.table_name='standard_outsourcing_cost' AND i.period='202604' ORDER BY r.row_index"
  );
  console.log("\n=== 导入行数据 ===");
  for (var i=0; i<rows.recordset.length; i++) {
    var rd = typeof rows.recordset[i].row_data === 'string' ? JSON.parse(rows.recordset[i].row_data) : rows.recordset[i].row_data;
    console.log('row ' + rows.recordset[i].row_index + ': ' + JSON.stringify(rd));
  }
  
  pool.close();
})();
