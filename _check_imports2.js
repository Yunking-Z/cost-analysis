const { ConnectionPool } = require('mssql');
async function main() {
    const pool = new ConnectionPool({
        server: '192.168.1.28', port: 1433, user: 'sa', password: 'Admin@123',
        database: 'CostAnalysisDB', options: { trustServerCertificate: true, encrypt: false }
    });
    await pool.connect();
    const req = pool.request();
    // First check column names
    const cols = await req.query("SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME='standard_import_data' ORDER BY ORDINAL_POSITION");
    console.log('Columns in standard_import_data:');
    for (const c of cols.recordset) console.log('  ', c.COLUMN_NAME);
    console.log('');
    // Now query the data
    const r = await req.query("SELECT * FROM standard_import_data WHERE table_name='standard_mech_labor' ORDER BY id DESC");
    console.log('=== ALL standard_mech_labor imports ===');
    for (const row of r.recordset) {
        console.log('ID=' + row.id + ' | period=' + row.period + ' | v' + row.import_version + ' | rows=' + row.row_count);
        console.log('  file: ' + row.file_name);
        if (row.data_json) {
            const dj = JSON.parse(row.data_json);
            console.log('  headers(' + dj.headers.length + '): ' + JSON.stringify(dj.headers));
        }
        console.log('');
    }
    await pool.close();
    process.exit(0);
}
main().catch(e => { console.error(e.message); process.exit(1); });
