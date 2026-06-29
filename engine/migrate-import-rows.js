// migrate-import-rows.js: data_json -> standard_import_rows
const sql = require("mssql");
const config = require("../config");

async function main() {
    const pool = await sql.connect({ ...config.db, options: { ...config.db.options, trustServerCertificate: true } });
    console.log("Connected to DB");

    // 1. Create table
    await pool.request().query(`
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'standard_import_rows')
CREATE TABLE standard_import_rows (
    id INT IDENTITY(1,1) PRIMARY KEY,
    import_id INT NOT NULL,
    row_index INT NOT NULL,
    row_data NVARCHAR(MAX) NOT NULL,
    created_at DATETIME DEFAULT GETDATE()
)`);
    console.log("Table ready");

    // 2. Create index
    try { await pool.request().query("CREATE INDEX IX_import_rows_import_id ON standard_import_rows(import_id)"); } catch(_) {}

    // 3. Migrate existing data
    const imports = await pool.request().query("SELECT id, data_json, row_count FROM standard_import_data WHERE data_json IS NOT NULL");
    console.log("Found " + imports.recordset.length + " records to migrate");

    let totalRows = 0, truncatedIds = [];
    for (const rec of imports.recordset) {
        try {
            const data = JSON.parse(rec.data_json || "{}");
            const rows = Array.isArray(data) ? data : (data.rows || []);
            if (rows.length === 0) { console.log("  id=" + rec.id + ": empty, skip"); continue; }

            const existing = await pool.request().input("import_id", sql.Int, rec.id)
                .query("SELECT COUNT(*) AS cnt FROM standard_import_rows WHERE import_id = @import_id");
            if (existing.recordset[0].cnt > 0) {
                console.log("  id=" + rec.id + ": already migrated (" + existing.recordset[0].cnt + " rows), skip");
                totalRows += existing.recordset[0].cnt;
                continue;
            }

            const BATCH = 500;
            for (let i = 0; i < rows.length; i += BATCH) {
                const batchRows = rows.slice(i, i + BATCH);
                const table = new sql.Table("standard_import_rows");
                table.create = false;
                table.columns.add("import_id", sql.Int, { nullable: false });
                table.columns.add("row_index", sql.Int, { nullable: false });
                table.columns.add("row_data", sql.NVarChar(sql.MAX), { nullable: false });

                for (let j = 0; j < batchRows.length; j++) {
                    table.rows.add(rec.id, i + j, JSON.stringify(batchRows[j]));
                }
                await pool.request().bulk(table);
            }

            totalRows += rows.length;
            const truncated = data._truncated ? " (was " + data._total_rows + ", TRUNCATED!)" : "";
            if (data._truncated) truncatedIds.push(rec.id);
            console.log("  id=" + rec.id + ": " + rows.length + " rows" + truncated);
        } catch (e) {
            console.log("  id=" + rec.id + ": FAIL - " + e.message);
        }
    }

    if (truncatedIds.length > 0) {
        console.log("\nWARNING: " + truncatedIds.length + " records were truncated (ids: " + truncatedIds.join(",") + ")");
        console.log("These will need re-import for full historical validation.");
    }

    const verify = await pool.request().query("SELECT COUNT(*) AS cnt FROM standard_import_rows");
    console.log("\nDone! standard_import_rows total: " + verify.recordset[0].cnt + " rows");
    await pool.close();
}

main().catch(e => { console.error(e); process.exit(1); });
