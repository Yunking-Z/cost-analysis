const config = require('./config');
const sql = require('mssql');
async function main() {
    const pool = await sql.connect(config.db);
    await pool.request().input('ym', sql.VarChar(6), '202604').query("UPDATE accounting_periods SET status='SUMMARIZED' WHERE year_month=@ym");
    const r = await pool.request().input('ym', sql.VarChar(6), '202604').query("SELECT year_month, status FROM accounting_periods WHERE year_month=@ym");
    console.log(JSON.stringify(r.recordset));
    await pool.close();
    process.exit(0);
}
main().catch(e => { console.error(e.message); process.exit(1); });
