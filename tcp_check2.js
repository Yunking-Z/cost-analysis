const net = require('net');
const client = new net.Socket();

const cmd = JSON.stringify({
  type: 'exec',
  command: 'dir D:\\AppServer\\node.exe && D:\\AppServer\\node.exe -v && dir "D:\\AppServer\\cost-analysis\\node_modules\\.package-lock.json" 2>nul && dir "D:\\Program Files\\nodejs\\npm.cmd" 2>nul && echo --- && dir D:\\AppServer\\cost-analysis\\_offline_npm\\*.tgz',
  timeout: 15000
});

client.connect(9900, '192.168.1.28', () => {
  client.write(cmd + '\n');
});

let buf = '';
setTimeout(() => {
  try {
    const parsed = JSON.parse(buf);
    const out = (parsed.result || parsed.stdout || parsed.output || '').replace(/\r\n/g, '\n');
    console.log(out.substring(0, 3000));
  } catch(e) {
    console.log('[RAW]', buf.substring(0, 3000));
  }
  client.destroy();
  process.exit(0);
}, 20000);

client.on('data', (data) => { buf += data.toString(); });
client.on('error', (e) => { console.log('[ERR]', e.message); process.exit(1); });
