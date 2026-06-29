const { ConnectionPool } = require('mssql');
const { executeStep3_GenerateIntermediate } = require('./engine/executor');

async function main() {
    const pool = new ConnectionPool({
        server: '192.168.1.28', port: 1433, user: 'sa', password: 'Admin@123',
        database: 'CostAnalysisDB', options: { trustServerCertificate: true, encrypt: false }
    });
    await pool.connect();
    
    const period = '202605';
    console.log('Running Step 3 for period', period, '...');
    try {
        const result = await executeStep3_GenerateIntermediate(pool, period, 'auto-fix');
        console.log('Step 3 completed!');
        console.log(JSON.stringify(result, null, 2));
    } catch(e) {
        console.error('Step 3 failed:', e.message);
        console.error(e.stack);
    }
    
    await pool.close();
    process.exit(0);
}
main().catch(e => { console.error(e); process.exit(1); });
