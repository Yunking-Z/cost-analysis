const { ConnectionPool } = require('mssql');
const { executeStep4_GenerateSummary } = require('./engine/executor');

async function main() {
    const pool = new ConnectionPool({
        server: '192.168.1.28', port: 1433, user: 'sa', password: 'Admin@123',
        database: 'CostAnalysisDB', options: { trustServerCertificate: true, encrypt: false }
    });
    await pool.connect();
    
    const period = '202605';
    console.log('Running Step 4 for period', period, '...');
    try {
        const result = await executeStep4_GenerateSummary(pool, period, 'auto-fix');
        console.log('Step 4 completed!');
        console.log(JSON.stringify(result, null, 2));
    } catch(e) {
        console.error('Step 4 failed:', e.message);
        console.error(e.stack);
    }
    
    await pool.close();
    process.exit(0);
}
main().catch(e => { console.error(e); process.exit(1); });
