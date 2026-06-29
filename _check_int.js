const config = require('./config');
const sql = require('mssql');
async function main() {
    const pool = await sql.connect(config.db);
    const r1 = await pool.request().input('p', sql.VarChar(6), '202605').query("SELECT COUNT(*) as cnt FROM intermediate_mfg WHERE period=@p");
    const r2 = await pool.request().input('p', sql.VarChar(6), '202605').query("SELECT COUNT(*) as cnt FROM intermediate_sales WHERE period=@p");
    const r3 = await pool.request().input('p', sql.VarChar(6), '202605').query("SELECT COUNT(*) as cnt FROM intermediate_rd WHERE period=@p");
    const r4 = await pool.request().input('p', sql.VarChar(6), '202605').query("SELECT COUNT(*) as cnt FROM cost_summary_v2 WHERE year_month=@p");
    console.log('intermediate_mfg:', r1.recordset[0].cnt);
    console.log('intermediate_sales:', r2.recordset[0].cnt);
    console.log('intermediate_rd:', r3.recordset[0].cnt);
    console.log('cost_summary_v2:', r4.recordset[0].cnt);
    await pool.close();
    process.exit(0);
}
main().catch(e => { console.error(e.message); process.exit(1); });
