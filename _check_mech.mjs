import pkg from 'mssql';
const { ConnectionPool } = pkg;

async function main() {
    const pool = new ConnectionPool({
        server: '192.168.1.28',
        port: 1433,
        user: 'sa',
        password: 'Admin@123',
        database: 'CostAnalysisDB',
        options: { trustServerCertificate: true, encrypt: false }
    });
    await pool.connect();
    const req = pool.request();
    
    const r1 = await req.query("SELECT id, data_json FROM standard_import_data WHERE id=476");
    const data = JSON.parse(r1.recordset[0].data_json);
    console.log('Headers (first 20):', data.headers.slice(0,20));
    
    const laborIdx = data.headers.findIndex(h => h.includes('工时'));
    console.log('工时 column:', laborIdx, data.headers[laborIdx]);
    
    const r2 = await req.query("SELECT TOP 10 row_index, row_data FROM standard_import_rows WHERE import_id=476 ORDER BY row_index");
    const laborKey = data.headers[laborIdx];
    for (const row of r2.recordset) {
        const rd = JSON.parse(row.row_data);
        console.log('Row', String(row.row_index).padStart(4), ':', laborKey, '=', rd[laborKey], '| 项目=', rd['项目'] || '', '| 线号=', rd['项目线号'] || '');
    }
    
    const r3 = await req.query("SELECT row_data FROM standard_import_rows WHERE import_id=476");
    let totalNonZero = 0, total = 0;
    for (const row of r3.recordset) {
        total++;
        const rd = JSON.parse(row.row_data);
        if (Number(rd[laborKey]) > 0) totalNonZero++;
    }
    console.log('Total:', total, '| Non-zero labor:', totalNonZero);
    
    try {
        const r4 = await req.query("SELECT SUM(CAST(JSON_VALUE(row_data, '$.工时（含加班）') AS FLOAT)) as total_hours FROM standard_import_rows WHERE import_id=476");
        console.log('SUM labor hours:', r4.recordset[0].total_hours);
    } catch(e) {
        console.log('JSON_VALUE failed, trying manual:', e.message);
    }
    
    await pool.close();
    process.exit(0);
}
main().catch(e => { console.error(e); process.exit(1); });
