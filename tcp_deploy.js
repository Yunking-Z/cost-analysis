const net = require('net');
const client = new net.Socket();

// Server deployment script: extract zip, install npm, run DDL, restart service
// Using tar (built into Windows Server 2019+) to extract zip
const deployScript = `cd /d D:\\AppServer\\cost-analysis && ` +
  // Step 1: Backup existing server.js
  `copy /y server.js server.js.bak >nul && ` +
  `echo STEP1_BACKUP_OK && ` +
  // Step 2: Extract zip (tar works with zip on Windows 10+)
  `tar -xf _deploy_v193.zip && echo STEP2_EXTRACT_OK && ` +
  // Step 3: Install offline npm packages
  `cd /d D:\\AppServer\\cost-analysis\\_offline_npm && ` +
  `D:\\AppServer\\node.exe D:\\AppServer\\node_modules\\npm\\bin\\npm-cli.js install --no-audit --no-fund .. && ` +
  `echo STEP3_NPM_OK && ` +
  // Step 4: Run DDL to create sys tables
  `cd /d D:\\AppServer\\cost-analysis && ` +
  `D:\\AppServer\\node.exe -e "const fs=require('fs');const sql=require('D:\\\\AppServer\\\\cost-analysis\\\\node_modules\\\\mssql');const cfg=JSON.parse(fs.readFileSync('D:\\\\AppServer\\\\cost-analysis\\\\config.js','utf8'));const p=sql.connect({server:cfg.db.server,database:cfg.db.database,user:cfg.db.user,password:cfg.db.password,options:{trustServerCertificate:true}});p.then(pool=>{const ddl=fs.readFileSync('ddl/02_create_sys_users.sql','utf8');const batches=ddl.split(/^GO\\s*$/im).filter(b=>b.trim());return batches.reduce((chain,batch)=>chain.then(()=>pool.request().query(batch)),Promise.resolve())}).then(()=>{console.log('STEP4_DDL_OK')}).catch(e=>{console.log('STEP4_DDL_ERR:',e.message)})" && ` +
  // Step 5: Restart service
  `net stop CostAnalysis && timeout /t 2 /nobreak >nul && net start CostAnalysis && echo STEP5_RESTART_OK`;

const cmd = JSON.stringify({
  type: 'exec',
  command: deployScript,
  timeout: 120000
});

client.connect(9900, '192.168.1.28', () => {
  client.write(cmd + '\n');
  console.log('[SENT] deploy command (5 steps)');
});

let buf = '';
const timeout = setTimeout(() => {
  console.log('[TIMEOUT] Partial output:');
  console.log(buf.substring(0, 5000));
  client.destroy();
  process.exit(0);
}, 120000);

client.on('data', (data) => {
  buf += data.toString();
  if (buf.includes('"result"') || buf.includes('"error"') || buf.includes('STEP5')) {
    try {
      const parsed = JSON.parse(buf);
      const output = parsed.result || parsed.output || parsed.stderr || buf;
      console.log('[RESULT]', typeof output === 'string' ? output.substring(0, 8000) : JSON.stringify(output).substring(0, 8000));
    } catch(e) {
      console.log('[RECV RAW]', buf.substring(0, 8000));
    }
    clearTimeout(timeout);
    client.destroy();
    process.exit(0);
  }
});

client.on('error', (e) => {
  console.log('[ERR]', e.message);
  clearTimeout(timeout);
  process.exit(1);
});
