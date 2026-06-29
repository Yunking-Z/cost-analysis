const net = require('net');
const client = new net.Socket();
client.connect(9900, '192.168.1.28', () => {
  // Use certutil to download file (no powershell needed)
  const cmd = JSON.stringify({
    type: 'exec',
    command: 'certutil -urlcache -split -f http://10.10.60.66:8899/deploy.zip D:\\AppServer\\cost-analysis\\_deploy_v193.zip && dir D:\\AppServer\\cost-analysis\\_deploy_v193.zip',
    timeout: 120000
  });
  client.write(cmd + '\n');
  console.log('[SENT] certutil download command');
});

let buf = '';
const timeout = setTimeout(() => {
  console.log('[RECV]', buf.substring(0, 5000));
  console.log('[TIMEOUT]');
  client.destroy();
  process.exit(0);
}, 120000);

client.on('data', (data) => {
  buf += data.toString();
  if (buf.includes('"result"') || buf.includes('"error"') || buf.length > 100) {
    try {
      // TCP bridge wraps in JSON, try to extract
      const parsed = JSON.parse(buf);
      const output = parsed.result || parsed.output || parsed.error || buf;
      console.log('[RESULT]', typeof output === 'string' ? output.substring(0, 5000) : JSON.stringify(output).substring(0, 5000));
    } catch(e) {
      console.log('[RECV RAW]', buf.substring(0, 5000));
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
