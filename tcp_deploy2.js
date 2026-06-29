const net = require('net');
const client = new net.Socket();

// Step 2 fix: Use PowerShell Expand-Archive instead of tar
const deployScript = `cd /d D:\\AppServer\\cost-analysis && ` +
  `echo STEP1_BACKUP_OK && ` +
  // Use PowerShell to extract zip
  `powershell -NoProfile -Command "Expand-Archive -Path 'D:\\AppServer\\cost-analysis\\_deploy_v193.zip' -DestinationPath 'D:\\AppServer\\cost-analysis' -Force" && echo STEP2_EXTRACT_OK && ` +
  // Install offline npm packages using D:\AppServer\node.exe
  `cd /d D:\\AppServer\\cost-analysis\\_offline_npm && ` +
  `D:\\AppServer\\node.exe D:\\AppServer\\cost-analysis\\node_modules\\npm\\bin\\npm-cli.js install --no-audit --no-fund .. && echo STEP3_NPM_OK && ` +
  // Restart service
  `net stop CostAnalysis && timeout /t 2 /nobreak >nul && net start CostAnalysis && echo STEP4_RESTART_OK`;

const cmd = JSON.stringify({
  type: 'exec',
  command: deployScript,
  timeout: 180000
});

client.connect(9900, '192.168.1.28', () => {
  client.write(cmd + '\n');
  console.log('[SENT] deploy command (4 steps)');
});

let buf = '';
const timeout = setTimeout(() => {
  console.log('[TIMEOUT] Partial output:');
  console.log(buf.substring(0, 8000));
  client.destroy();
  process.exit(0);
}, 180000);

client.on('data', (data) => {
  buf += data.toString();
  if (buf.includes('"result"') || buf.includes('"error"') || buf.includes('STEP4') || buf.includes('STEP3') || buf.includes('ERR') || buf.length > 200) {
    try {
      const parsed = JSON.parse(buf);
      const output = parsed.result || parsed.output || parsed.stderr || buf;
      console.log('[RESULT]', typeof output === 'string' ? output.substring(0, 10000) : JSON.stringify(output).substring(0, 10000));
    } catch(e) {
      console.log('[RECV RAW]', buf.substring(0, 10000));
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
