import pkg from 'mssql';
const { ConnectionPool } = pkg;

async function main() {
    const pool = new ConnectionPool({
        server: '192.168.1.28', port: 1433, user: 'sa', password: 'Admin@123',
        database: 'CostAnalysisDB', options: { trustServerCertificate: true, encrypt: false }
    });
    await pool.connect();
    const req = pool.request();

    const tables = [
        { name: 'standard_panel_labor', label: '04-面板' },
        { name: 'standard_solar_labor', label: '05-光伏' },
        { name: 'standard_mfg_labor',   label: '06-生产' },
        { name: 'standard_mech_labor',  label: '07-机械' },
        { name: 'standard_elec_labor',  label: '08-电气' },
    ];

    // === standard_column_rules (include_in_calc=true) ===
    console.log('=== standard_column_rules (include_in_calc=1) ===\n');
    for (const t of tables) {
        const r = await req.query("SELECT column_name, include_in_calc FROM standard_column_rules WHERE table_name='" + t.name + "' AND include_in_calc=1 ORDER BY column_name");
        console.log(t.label + ': ' + r.recordset.map(x => x.column_name).join(', '));
    }

    // === standard_table_schema (include_in_calc=true) ===
    console.log('\n=== standard_table_schema (include_in_calc=1) ===\n');
    for (const t of tables) {
        const r = await req.query("SELECT column_name FROM standard_table_schema WHERE table_name='" + t.name + "' AND include_in_calc=1 ORDER BY display_order");
        console.log(t.label + ': ' + r.recordset.map(x => x.column_name).join(', '));
    }

    // === relationship_rules full columns ===
    console.log('\n=== relationship_rules (all fields for #19,20,27,33,76) ===\n');
    const r2 = await req.query("SELECT * FROM relationship_rules WHERE id IN (19,20,27,33,76) ORDER BY id");
    for (const row of r2.recordset) {
        console.log('Rule #' + row.id + ':');
        for (const [k,v] of Object.entries(row)) {
            if (v !== null && v !== '') console.log('  ' + k + ': ' + JSON.stringify(v));
        }
        console.log();
    }

    // Check engine's column-name-aliases.json
    console.log('=== column-name-aliases.json ===\n');

    await pool.close();
    process.exit(0);
}
main().catch(e => { console.error(e); process.exit(1); });
