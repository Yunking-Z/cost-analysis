// This script calls the executor directly (same as the API does internally)
const { ConnectionPool } = require('mssql');
const path = require('path');

// Load executor
const { executeAllRules } = require('./engine/executor');

async function main() {
    const period = '202605';
    
    const pool = new ConnectionPool({
        server: '192.168.1.28', port: 1433, user: 'sa', password: 'Admin@123',
        database: 'CostAnalysisDB', options: { trustServerCertificate: true, encrypt: false }
    });
    await pool.connect();

    console.log('Running Step 3 for period', period, '...');
    try {
        const result = await executeAllRules(pool, period, null);
        console.log('Step 3 result:', JSON.stringify(result, null, 2));
    } catch(e) {
        console.error('Step 3 failed:', e.message);
        console.error(e.stack);
    }

    await pool.close();
    process.exit(0);
}
main().catch(e => { console.error(e); process.exit(1); });
