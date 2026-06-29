// 执行 create_intermediate_tables.sql — 按 GO 分批，逐段 query()
const sql = require('mssql');
const fs = require('fs');
const path = require('path');

const config = {
  server: '192.168.1.28',
  user: 'sa',
  password: 'Admin@123',
  database: 'CostAnalysisDB',
  options: { trustServerCertificate: true },
  pool: { max: 1 }
};

async function runSqlFile(filePath) {
  const pool = new sql.ConnectionPool(config);
  await pool.connect();
  console.log('✅ 数据库连接成功');

  const content = fs.readFileSync(filePath, 'utf8');
  // 按行分割，找 GO 所在行，按 GO 切分批次
  const lines = content.split('\n');
  const batches = [];
  let current = [];
  for (const line of lines) {
    if (line.trim().toUpperCase() === 'GO') {
      const batch = current.join('\n').trim();
      if (batch.length > 0) batches.push(batch);
      current = [];
    } else {
      current.push(line);
    }
  }
  if (current.join('\n').trim().length > 0) batches.push(current.join('\n').trim());

  console.log(`共 ${batches.length} 个批次`);

  for (let i = 0; i < batches.length; i++) {
    const batch = batches[i];
    try {
      await pool.request().query(batch);
      console.log(`✅ Batch ${i + 1}/${batches.length} 执行成功`);
    } catch (e) {
      console.error(`❌ Batch ${i + 1} 失败:`, e.message);
      console.error('SQL 前300字:', batch.substring(0, 300));
    }
  }

  await pool.close();
  console.log('🎉 全部执行完成');
}

runSqlFile(path.join(__dirname, 'create_intermediate_tables.sql'))
  .catch(e => { console.error('致命错误:', e); process.exit(1); });
