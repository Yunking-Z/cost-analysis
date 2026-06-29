var sql = require('mssql');
var config = require('./config');
(async () => {
  var pool = await sql.connect(config.db);
  var r = await pool.request()
    .query("UPDATE standard_import_data SET status='CLEANED' WHERE period='202604'");
  console.log("Updated:", r.rowsAffected ? r.rowsAffected[0] : '?', "rows to CLEANED");
  pool.close();
})();
