const net = require('net');
const client = new net.Socket();

const cmd = JSON.stringify({
  type: 'exec',
  command: 'where npm 2>nul || echo npm_not_in_path && dir D:\\AppServer\\npm* 2>nul || echo no_npm_in_appserver && dir "D:\\AppServer\\cost-analysis\\node_modules\\npm" 2>nul || echo no_npm_module && D:\\AppServer\\node.exe -v && D:\\AppServer\\node.exe -e "try{require.resolve(\\\\\"D:\\\\AppServer\\\\cost-analysis\\\\node_modules\\\\npm\\\\bin\\\\npm-cli.js\\\\\");console.log(\\\"npm_found\\\")}catch(e){console.log(\\\"npm_not_found\\\")}"',
  timeout: 15000
});

client.connect(9900, '192.168.1.28', () => {
  client.write(cmd + '\n');
  console.log('[SENT] check npm path');
});

let buf = '';
setTimeout(() => {
  try {
    const parsed = JSON.parse(buf);
    console.log('[RESULT]', (parsed.result || parsed.output || '').substring(0, 3000));
  } catch(e) {
    console.log('[RAW]', buf.substring(0, 3000));
  }
  client.destroy();
  process.exit(0);
}, 20000);

client.on('data', (data) => { buf += data.toString(); });
client.on('error', (e) => { console.log('[ERR]', e.message); process.exit(1); });
