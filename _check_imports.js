const { ConnectionPool } = require('mssql');
async function main() {
    const pool = new ConnectionPool({
        server: '192.168.1.28', port: 1433, user: 'sa', password: 'Admin@123',
        database: 'CostAnalysisDB', options: { trustServerCertificate: true, encrypt: false }
    });
    await pool.connect();
    const req = pool.request();
    const r = await req.query("SELECT id, period, file_name, row_count, import_version, created_at, data_json FROM standard_import_data WHERE table_name='standard_mech_labor' ORDER BY created_at DESC");
    console.log('=== ALL standard_mech_labor imports ===');
    for (const row of r.recordset) {
        const dj = JSON.parse(row.data_json);
        console.log('ID=' + row.id + ' | period=' + row.period + ' | v' + row.import_version);
        console.log('  file: ' + row.file_name);
        console.log('  rows=' + row.row_count + ' | created=' + row.created_at);
        console.log('  headers(' + dj.headers.length + '): ' + JSON.stringify(dj.headers));
        console.log('');
    }
    await pool.close();
    process.exit(0);
}
main().catch(e => { console.error(e); process.exit(1); });
