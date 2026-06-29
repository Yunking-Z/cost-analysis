
const sql = require('mssql');
const config = {
  user: 'sa', password: 'Admin@123', server: '192.168.1.28',
  database: 'CostAnalysisDB', options: { encrypt: false, trustServerCertificate: true }
};
sql.connect(config).then(async pool => {
  // 先查表结构
  const cols = await pool.request().query("SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME='standard_import_data' ORDER BY ORDINAL_POSITION");
  console.log('standard_import_data columns:', JSON.stringify(cols.recordset.map(r => r.COLUMN_NAME)));
  
  // 查三张表的 row_data keys
  const tables = [
    { name: 'standard_mfg_labor' },
    { name: 'standard_mech_labor' },
    { name: 'standard_elec_labor' }
  ];
  
  for (const t of tables) {
    const r = await pool.request()
      .input('tn', t.name)
      .input('p', sql.VarChar(6), '202605')
      .query(`
        SELECT TOP 1 i.id, i.table_name, i.data_json, ir.row_data, i.imported_at
        FROM standard_import_data i
        LEFT JOIN standard_import_rows ir ON ir.import_id = i.id
        WHERE i.table_name = @tn AND i.period = @p
        ORDER BY i.id DESC
      `);
    
    if (r.recordset.length > 0) {
      const row = r.recordset[0];
      const rdKeys = Object.keys(JSON.parse(row.row_data || '{}'));
      console.log('\n=== ' + t.name + ' (id=' + row.id + ') ===');
      console.log('imported_at:', row.imported_at);
      
      // 找项目相关key
      const projKeys = rdKeys.filter(k => k.includes('项目') || k.includes('线号') || k.includes('编号'));
      if (projKeys.length > 0) {
        console.log('[PROJECT KEYS]:', JSON.stringify(projKeys));
      }
      
      // data_json headers
      if (row.data_json) {
        const dj = JSON.parse(row.data_json);
        if (dj.headers) {
          const hdrProj = dj.headers.filter(h => h.includes('项目') || h.includes('线号') || h.includes('编号'));
          if (hdrProj.length > 0) {
            console.log('[DATA_JSON HEADERS with project]:', JSON.stringify(hdrProj));
          }
        }
      }
    } else {
      console.log('\n=== ' + t.name + ': NO DATA for 202605 ===');
    }
  }
  pool.close();
}).catch(e => console.error(e));
