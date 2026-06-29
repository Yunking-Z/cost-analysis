const net = require('net');

// Get command from args
const cmd = process.argv[2];
if (!cmd) { console.log('Usage: tcp_cmd.js <json_command>'); process.exit(1); }

const client = new net.Socket();
client.connect(9900, '192.168.1.28', () => {
  client.write(cmd + '\n');
  console.log('[SENT]', cmd.substring(0, 120) + '...');
});

let buf = '';
const timeout = setTimeout(() => {
  console.log('[RECV]', buf.substring(0, 2000));
  console.log('[TIMEOUT 60s]');
  client.destroy();
  process.exit(0);
}, 60000);

client.on('data', (data) => {
  buf += data.toString();
  // If received a complete JSON response (has "result" field and ends properly)
  if (buf.includes('"result"') || buf.includes('"error"')) {
    try {
      const parsed = JSON.parse(buf);
      console.log('[RESULT]', JSON.stringify(parsed, null, 2).substring(0, 3000));
    } catch(e) {
      console.log('[RECV]', buf.substring(0, 3000));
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
