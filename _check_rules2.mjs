import pkg from 'mssql';
const { ConnectionPool } = pkg;

async function main() {
    const pool = new ConnectionPool({
        server: '192.168.1.28', port: 1433, user: 'sa', password: 'Admin@123',
        database: 'CostAnalysisDB', options: { trustServerCertificate: true, encrypt: false }
    });
    await pool.connect();
    const req = pool.request();
    
    // Get standard_tables ids
    const st = await req.query("SELECT id, table_name FROM standard_tables WHERE table_name IN ('standard_mech_labor','standard_elec_labor','standard_mfg_labor','standard_panel_labor')");
    const ids = st.recordset.map(r => r.id);
    console.log('Table IDs:', st.recordset);
    
    // Query relationship_rules
    const r = await req.query("SELECT id, source_column, target_column, allocation_method, enabled, filters_json, allocation_basis FROM relationship_rules WHERE source_table_id IN (" + ids.join(',') + ") ORDER BY id");
    console.log('\n=== relationship_rules (labor source tables) ===');
    for (const row of r.recordset) {
        console.log('#' + row.id, '| src:', row.source_column, '| tgt:', row.target_column, '| method:', row.allocation_method, '| basis:', row.allocation_basis, '| enabled:', row.enabled);
    }
    
    // Also check rules targeting labor columns
    console.log('\n=== relationship_rules targeting labor columns ===');
    const r2 = await req.query("SELECT id, source_column, target_column, allocation_method, filters_json FROM relationship_rules WHERE target_column LIKE '%工时%' OR target_column LIKE '%labor%' OR target_column LIKE '%hours%' ORDER BY id");
    for (const row of r2.recordset) {
        console.log('#' + row.id, '| src:', row.source_column, '| tgt:', row.target_column, '| method:', row.allocation_method);
    }
    
    await pool.close();
    process.exit(0);
}
main().catch(e => { console.error(e); process.exit(1); });
