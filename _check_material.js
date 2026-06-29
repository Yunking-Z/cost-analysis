const config = require('./config');
const sql = require('mssql');
async function main() {
    const pool = await sql.connect(config.db);
    
    // Check intermediate_mfg for material columns from tables 01-03
    const r = await pool.request().input('p', sql.VarChar(6), '202605').query(`
        SELECT TOP 3 * FROM intermediate_mfg WHERE period=@p
    `);
    console.log('=== intermediate_mfg sample (May) ===');
    if (r.recordset.length > 0) {
        console.log('Columns:', Object.keys(r.recordset[0]).length);
        console.log('Sample keys:', Object.keys(r.recordset[0]).slice(0,15));
        console.log('All cols:', Object.keys(r.recordset[0]).join(', '));
    }
    console.log('Rows:', r.recordset.length);
    
    // Check for material columns specifically
    const cols = Object.keys(r.recordset[0] || {});
    const matCols = cols.filter(c => c.includes('mat_') || c.includes('material'));
    console.log('Material columns:', matCols);
    
    // Sum some key material columns
    if (cols.length > 0 && matCols.length > 0) {
        const sums = {};
        matCols.forEach(c => sums[c] = 0);
        const r2 = await pool.request().input('p', sql.VarChar(6), '202605').query(`
            SELECT ${matCols.map(c => `SUM(${c}) as ${c}`).join(',')} FROM intermediate_mfg WHERE period=@p
        `);
        console.log('Material column sums:', JSON.stringify(r2.recordset[0]));
    }
    
    await pool.close();
    process.exit(0);
}
main().catch(e => { console.error(e.message); process.exit(1); });
