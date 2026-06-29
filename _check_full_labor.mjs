import pkg from 'mssql';
const { ConnectionPool } = pkg;

async function main() {
    const pool = new ConnectionPool({
        server: '192.168.1.28', port: 1433, user: 'sa', password: 'Admin@123',
        database: 'CostAnalysisDB', options: { trustServerCertificate: true, encrypt: false }
    });
    await pool.connect();
    const req = pool.request();

    // ===== 1. Import data headers for all 5 tables =====
    console.log('=== PART 1: 导入数据 Headers (202605) ===\n');
    const tables = [
        { name: 'standard_panel_labor', label: '04-客服面板工时', ruleId: 33 },
        { name: 'standard_mfg_labor',   label: '06-生产工时',     ruleId: 27 },
        { name: 'standard_mech_labor',  label: '07-机械工时',     ruleId: 19 },
        { name: 'standard_elec_labor',  label: '08-电气工时',     ruleId: 20 },
        { name: 'standard_solar_labor', label: '05-客服光伏工时',  ruleId: 76 },
    ];

    for (const t of tables) {
        const r = await req.query("SELECT TOP 1 id, data_json, row_count FROM standard_import_data WHERE table_name='" + t.name + "' AND period='202605' ORDER BY import_version DESC");
        if (r.recordset.length === 0) {
            console.log(t.label + ': NO DATA\n');
            continue;
        }
        const d = JSON.parse(r.recordset[0].data_json);
        console.log(t.label + ' (id=' + r.recordset[0].id + ', rows=' + r.recordset[0].row_count + ')');
        console.log('  Headers:', JSON.stringify(d.headers));
        console.log();
    }

    // ===== 2. standard_column_rules =====
    console.log('=== PART 2: standard_column_rules (include_in_calc) ===\n');
    for (const t of tables) {
        const r = await req.query("SELECT column_name, include_in_calc, is_required FROM standard_column_rules WHERE table_name='" + t.name + "' AND include_in_calc=1 ORDER BY column_name");
        if (r.recordset.length === 0) {
            console.log(t.label + ': NO include_in_calc columns!');
            continue;
        }
        console.log(t.label + ' include_in_calc columns:');
        for (const row of r.recordset) {
            console.log('  ' + row.column_name + ' (required=' + row.is_required + ')');
        }
        console.log();
    }

    // ===== 3. standard_table_schema =====
    console.log('=== PART 3: standard_table_schema (include_in_calc) ===\n');
    for (const t of tables) {
        const r = await req.query("SELECT column_name, include_in_calc FROM standard_table_schema WHERE table_name='" + t.name + "' AND include_in_calc=1 ORDER BY display_order");
        console.log(t.label + ' schema include_in_calc:');
        for (const row of r.recordset) {
            console.log('  ' + row.column_name);
        }
        console.log();
    }

    // ===== 4. relationship_rules details =====
    console.log('=== PART 4: relationship_rules details ===\n');
    const r = await req.query("SELECT id, source_column, target_column, allocation_method, filters_json, group_by, enabled FROM relationship_rules WHERE id IN (19,20,27,33,76) ORDER BY id");
    for (const row of r.recordset) {
        console.log('Rule #' + row.id + ':');
        console.log('  source_column: "' + row.source_column + '"');
        console.log('  target_column: "' + row.target_column + '"');
        console.log('  allocation_method: ' + row.allocation_method);
        console.log('  group_by: ' + (row.group_by || '(null)'));
        console.log('  filters_json: ' + (row.filters_json || '(null)'));
        console.log('  enabled: ' + row.enabled);
        console.log();
    }

    // ===== 5. Check for column_name_aliases =====
    console.log('=== PART 5: Column Name Aliases ===\n');
    try {
        const ra = await req.query("SELECT * FROM column_name_aliases");
        if (ra.recordset.length > 0) {
            for (const row of ra.recordset) {
                console.log(JSON.stringify(row));
            }
        } else {
            console.log('No aliases found');
        }
    } catch(e) {
        console.log('Table column_name_aliases not found');
    }

    // Also check column_meta
    try {
        const rm = await req.query("SELECT column_name, display_name FROM column_meta WHERE column_name LIKE '%工时%' OR column_name LIKE '%hours%'");
        if (rm.recordset.length > 0) {
            console.log('\n=== column_meta (工时 related) ===');
            for (const row of rm.recordset) {
                console.log('  ' + row.column_name + ' -> ' + row.display_name);
            }
        }
    } catch(e) {
        console.log('No column_meta table');
    }

    await pool.close();
    process.exit(0);
}
main().catch(e => { console.error(e); process.exit(1); });
