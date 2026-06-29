import pkg from 'mssql';
const { ConnectionPool } = pkg;

async function main() {
    const pool = new ConnectionPool({
        server: '192.168.1.28', port: 1433, user: 'sa', password: 'Admin@123',
        database: 'CostAnalysisDB', options: { trustServerCertificate: true, encrypt: false }
    });
    await pool.connect();
    const req = pool.request();
    
    // Get column names first
    const cols = await req.query("SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME='relationship_rules' ORDER BY ORDINAL_POSITION");
    console.log('Schema columns:', cols.recordset.map(x => x.COLUMN_NAME).join(', '));
    
    // Now query with SELECT *
    const r = await req.query("SELECT * FROM relationship_rules WHERE id IN (19,20,27,33,76) ORDER BY id");
    for (const row of r.recordset) {
        console.log('\nRule #' + row.id + ':');
        for (const [k,v] of Object.entries(row)) {
            if (v !== null && v !== '') console.log('  ' + k + ': ' + (typeof v === 'object' ? JSON.stringify(v) : v));
        }
    }
    
    await pool.close();
    process.exit(0);
}
main().catch(e => { console.error(e); process.exit(1); });
