const config = require('./config');
const sql = require('mssql');
async function main() {
    const pool = await sql.connect(config.db);
    
    // Get one sample row to find numeric columns
    const sample = await pool.request().input('p', sql.VarChar(6), '202605').query(`
        SELECT TOP 1 * FROM intermediate_mfg WHERE period=@p
    `);
    const cols = Object.keys(sample.recordset[0]);
    
    // Find numeric material/labor columns (exclude _code, id, period, text)
    const numCols = cols.filter(c => 
        !['id','period','material_code','created_at','updated_at','created_by','source','remark'].includes(c)
    );
    console.log('Numeric columns:', numCols.join(', '));
    console.log();
    
    // Sum May
    const selectMay = numCols.map(c => `SUM(CAST(${c} AS FLOAT)) as ${c}`).join(',');
    const rMay = await pool.request().input('p', sql.VarChar(6), '202605').query(`
        SELECT ${selectMay} FROM intermediate_mfg WHERE period=@p
    `);
    
    // Sum April
    const rApr = await pool.request().input('p', sql.VarChar(6), '202604').query(`
        SELECT ${selectMay} FROM intermediate_mfg WHERE period=@p
    `);
    
    console.log('=== intermediate_mfg column totals ===');
    console.log('Column'.padEnd(35) + 'April(202604)'.padEnd(18) + 'May(202605)');
    console.log('-'.repeat(70));
    const maySums = rMay.recordset[0];
    const aprSums = rApr.recordset[0];
    
    numCols.forEach(c => {
        const mv = maySums[c] || 0;
        const av = aprSums[c] || 0;
        const pm = av !== 0 ? ((mv - av) / Math.abs(av) * 100).toFixed(1) : 'N/A';
        console.log(c.padEnd(35) + String(av.toFixed(2)).padEnd(18) + 
                    String(mv.toFixed(2)).padEnd(12) + (pm + '%'));
    });
    
    await pool.close();
    process.exit(0);
}
main().catch(e => { console.error(e.message); process.exit(1); });
