const { ConnectionPool } = require('mssql');
async function main() {
    const pool = new ConnectionPool({
        server: '192.168.1.28', port: 1433, user: 'sa', password: 'Admin@123',
        database: 'CostAnalysisDB', options: { trustServerCertificate: true, encrypt: false }
    });
    await pool.connect();
    const req = pool.request();
    
    console.log('=== BEFORE FIX: intermediate_rd mech hours ===');
    const r1 = await req.query("SELECT TOP 5 material_code, lab_rd_mech_hours FROM intermediate_rd WHERE period='202605' AND lab_rd_mech_hours IS NOT NULL AND lab_rd_mech_hours != 0");
    for (const r of r1.recordset) console.log(r.material_code, r.lab_rd_mech_hours);
    if (r1.recordset.length === 0) console.log('(no data - mech hours are zero or null)');
    
    console.log('\n=== BEFORE FIX: intermediate_rd elec hours ===');
    const r2 = await req.query("SELECT TOP 5 material_code, lab_rd_elec_hours FROM intermediate_rd WHERE period='202605' AND lab_rd_elec_hours IS NOT NULL AND lab_rd_elec_hours != 0");
    for (const r of r2.recordset) console.log(r.material_code, r.lab_rd_elec_hours);
    if (r2.recordset.length === 0) console.log('(no data)');
    
    console.log('\n=== BEFORE FIX: intermediate_mfg prod hours ===');
    const r3 = await req.query("SELECT TOP 5 material_code, lab_prod_hours FROM intermediate_mfg WHERE period='202605' AND lab_prod_hours IS NOT NULL AND lab_prod_hours != 0");
    for (const r of r3.recordset) console.log(r.material_code, r.lab_prod_hours);
    if (r3.recordset.length === 0) console.log('(no data)');
    
    await pool.close();
    process.exit(0);
}
main().catch(e => { console.error(e.message); process.exit(1); });
