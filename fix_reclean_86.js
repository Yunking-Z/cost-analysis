const sql = require('mssql');
const cfg = {server:'192.168.1.28',user:'sa',password:'Admin@123',database:'CostAnalysisDB',options:{trustServerCertificate:true,encrypt:false}};
const cleaner = require('./engine/project-code-cleaner');

(async () => {
  const pool = await sql.connect(cfg);
  console.log('Connected');

  // 1. Load cache
  const cache = await cleaner.loadMaterialsCache(pool);
  console.log('Cache loaded, byCode:', cache.byCode.size);

  // 2. Get import_id=86 rows
  const rowsResult = await pool.request()
    .query('SELECT id, row_index, row_data FROM standard_import_rows WHERE import_id=86 ORDER BY row_index');
  console.log('Rows to re-clean:', rowsResult.recordset.length);

  // 3. Parse
  const jsonData = rowsResult.recordset.map(r => {
    const d = JSON.parse(r.row_data);
    d.__dbId = r.id;
    return d;
  });

  // 4. Clean
  const result = cleaner.cleanImportRows(cache, jsonData);
  console.log('Clean result:', JSON.stringify(result.report).slice(0, 600));

  // 5. Write back
  let updated = 0;
  for (const row of jsonData) {
    const newPC = row._project_code || null;
    await pool.request()
      .input('id', sql.Int, row.__dbId)
      .input('pc', sql.VarChar(50), newPC)
      .query('UPDATE standard_import_rows SET row_data = JSON_MODIFY(row_data, \'$.project_code\', @pc) WHERE id=@id');
    updated++;
    if (updated % 200 === 0) console.log('Updated:', updated);
  }
  console.log('Total updated:', updated);

  await pool.close();
  console.log('Done');
})().catch(e => { console.error(e.message); console.error(e.stack); });
