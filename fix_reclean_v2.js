const sql = require('mssql');
const cfg = {server:'192.168.1.28',user:'sa',password:'Admin@123',database:'CostAnalysisDB',options:{trustServerCertificate:true,encrypt:false}};
const cleaner = require('./engine/project-code-cleaner');

(async () => {
  const pool = await sql.connect(cfg);
  console.log('Connected');

  // 1. Load cache
  const cache = await cleaner.loadMaterialsCache(pool);
  console.log('Cache loaded');

  // 2. Get import_id=86 rows (all 1323)
  const rowsResult = await pool.request()
    .query('SELECT id, row_data FROM standard_import_rows WHERE import_id=86');
  console.log('Rows:', rowsResult.recordset.length);

  // 3. Parse + clean
  const jsonData = rowsResult.recordset.map(r => {
    const d = JSON.parse(r.row_data);
    d.__id = r.id;
    return d;
  });

  const result = cleaner.cleanImportRows(cache, jsonData);
  console.log('Cleaned:', result.report.cleaned_count, 'unchanged:', result.report.unchanged_count, 'filtered:', result.report.filtered_count);
  console.log('project_code_column:', result.report.project_code_column);

  // 4. Write back: build CASE/WHEN bulk update
  // Use table-valued parameter or loop - loop is simpler
  let updated = 0;
  const batchSize = 200;
  for (let i = 0; i < jsonData.length; i++) {
    const row = jsonData[i];
    const newPC = row._project_code || null;
    // Build SQL: UPDATE standard_import_rows SET row_data = JSON_MODIFY(row_data, '$.project_code', 'newPC') WHERE id = @id
    const currentPC = JSON.parse(rowsResult.recordset[i].row_data)._project_code;
    if (currentPC === newPC) continue; // skip unchanged
    
    await pool.request()
      .input('id', sql.Int, row.__id)
      .input('pc', sql.VarChar(50), newPC)
      .query("UPDATE standard_import_rows SET row_data = JSON_MODIFY(row_data, '$.project_code', @pc) WHERE id=@id");
    updated++;
    if (updated % 200 === 0) console.log('Updated:', updated);
  }
  console.log('Total changed:', updated);

  // 5. Verify
  const v1 = await pool.request().input('id',sql.Int,180630)
    .query("SELECT JSON_VALUE(row_data,'$.project_code') as pc FROM standard_import_rows WHERE id=@id");
  console.log('Verify id=180630 _project_code:', v1.recordset[0].pc);
  const v2 = await pool.request().input('id',sql.Int,180292)
    .query("SELECT JSON_VALUE(row_data,'$.project_code') as pc FROM standard_import_rows WHERE id=@id");
  console.log('Verify id=180292 _project_code:', v2.recordset[0].pc);
  const v3 = await pool.request().input('id',sql.Int,180158)
    .query("SELECT JSON_VALUE(row_data,'$.project_code') as pc FROM standard_import_rows WHERE id=@id");
  console.log('Verify id=180158 _project_code:', v3.recordset[0].pc);

  await pool.close();
  console.log('DONE');
})().catch(e => { console.error(e.message); console.error(e.stack); process.exit(1); });
