import pkg from 'mssql';
const { ConnectionPool } = pkg;

async function main() {
    const pool = new ConnectionPool({
        server: '192.168.1.28', port: 1433, user: 'sa', password: 'Admin@123',
        database: 'CostAnalysisDB', options: { trustServerCertificate: true, encrypt: false }
    });
    await pool.connect();
    const req = pool.request();
    
    // 1. standard_column_rules for labor tables
    console.log('=== standard_column_rules (include_in_calc) for labor tables ===');
    const r1 = await req.query("SELECT table_name, column_name, include_in_calc FROM standard_column_rules WHERE table_name IN ('standard_mech_labor','standard_elec_labor','standard_mfg_labor','standard_panel_labor') ORDER BY table_name, column_name");
    for (const row of r1.recordset) {
        console.log(row.table_name, '|', row.column_name, '| include_in_calc=', row.include_in_calc);
    }
    
    // 2. relationship_rules referencing labor tables
    console.log('\n=== relationship_rules with labor table source ===');
    const r2 = await req.query("SELECT id, rule_name, source_table_id, source_column, target_column, allocation_method, enabled FROM relationship_rules WHERE source_table_id IN (SELECT id FROM standard_tables WHERE table_name IN ('standard_mech_labor','standard_elec_labor','standard_mfg_labor','standard_panel_labor')) ORDER BY id");
    for (const row of r2.recordset) {
        console.log('#' + row.id, row.rule_name, '| src_col:', row.source_column, '| tgt:', row.target_column, '| method:', row.allocation_method, '| enabled:', row.enabled);
    }
    
    // 3. Also check rules where allocation_basis or filters reference labor
    console.log('\n=== relationship_rules with labor-related target ===');
    const r3 = await req.query("SELECT id, rule_name, target_column, source_column, allocation_method, filters_json FROM relationship_rules WHERE target_column LIKE '%工时%' OR target_column LIKE '%labor%' ORDER BY id");
    for (const row of r3.recordset) {
        console.log('#' + row.id, row.rule_name, '| src:', row.source_column, '| tgt:', row.target_column, '| method:', row.allocation_method);
    }
    
    await pool.close();
    process.exit(0);
}
main().catch(e => { console.error(e); process.exit(1); });
