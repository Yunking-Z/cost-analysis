import pkg from 'mssql';
const { ConnectionPool } = pkg;

async function check(tableName, displayName) {
    const pool = new ConnectionPool({
        server: '192.168.1.28', port: 1433, user: 'sa', password: 'Admin@123',
        database: 'CostAnalysisDB', options: { trustServerCertificate: true, encrypt: false }
    });
    await pool.connect();
    const req = pool.request();
    
    // Get latest import
    const r = await req.query("SELECT TOP 1 id, data_json, row_count FROM standard_import_data WHERE table_name='" + tableName + "' AND period='202605' ORDER BY import_version DESC");
    if (r.recordset.length === 0) {
        console.log(displayName + ': NO IMPORT DATA\n');
        await pool.close();
        return;
    }
    const rec = r.recordset[0];
    const data = JSON.parse(rec.data_json);
    
    console.log('=== ' + displayName + ' (id=' + rec.id + ', rows=' + rec.row_count + ') ===');
    console.log('Headers:', data.headers);
    
    // Check labor column
    const laborIdx = data.headers.findIndex(h => h.includes('工时'));
    console.log('工时 col:', data.headers[laborIdx] || 'NOT FOUND');
    
    // Check project column - 项目线号 / 项目号 / 项目编号 / 项目
    for (const h of data.headers) {
        if (h.includes('项目')) console.log('  项目-related:', h);
    }
    
    // Query some rows
    const r2 = await req.query("SELECT TOP 3 row_index, row_data FROM standard_import_rows WHERE import_id=" + rec.id + " ORDER BY row_index");
    if (r2.recordset.length > 0) {
        for (const row of r2.recordset) {
            const rd = JSON.parse(row.row_data);
            const laborVal = data.headers[laborIdx] ? rd[data.headers[laborIdx]] : 'N/A';
            console.log('  Row', row.row_index, ': 工时=', laborVal);
        }
    }
    
    await pool.close();
    console.log();
}

async function main() {
    await check('standard_mech_labor', '07-机械工时表');
    await check('standard_elec_labor', '08-电气工时表');
    await check('standard_mfg_labor', '06-生产工时表');
    await check('standard_panel_labor', '04-客服面板工时');
    process.exit(0);
}
main().catch(e => { console.error(e); process.exit(1); });
