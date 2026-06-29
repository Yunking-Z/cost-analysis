const config = require('./config');
const sql = require('mssql');
async function main() {
    const pool = await sql.connect(config.db);
    
    // First check column names
    const cols = await pool.request().query("SELECT TOP 1 * FROM standard_import_data");
    console.log('Columns:', Object.keys(cols.recordset[0] || {}));
    
    // Import results for May
    const r = await pool.request().input('p', sql.VarChar(6), '202605').query(`
        SELECT table_name, row_count, status
        FROM standard_import_data 
        WHERE period=@p 
        ORDER BY id
    `);
    console.log('\n=== May 202605 ===');
    r.recordset.forEach(row => {
        console.log(`${row.table_name.padEnd(30)} rows=${row.row_count} ${row.status}`);
    });
    
    // April
    const r2 = await pool.request().input('p', sql.VarChar(6), '202604').query(`
        SELECT table_name, row_count, status
        FROM standard_import_data 
        WHERE period=@p 
        ORDER BY id
    `);
    console.log('\n=== April 202604 ===');
    r2.recordset.forEach(row => {
        console.log(`${row.table_name.padEnd(30)} rows=${row.row_count} ${row.status}`);
    });
    
    await pool.close();
    process.exit(0);
}
main().catch(e => { console.error(e.message); process.exit(1); });
