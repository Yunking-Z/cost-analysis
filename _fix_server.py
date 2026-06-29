import socket, json, sys

BRIDGE = ('192.168.1.28', 9900)

def bridge(cmd, timeout=30):
    s = socket.socket()
    s.settimeout(timeout)
    s.connect(BRIDGE)
    s.sendall((json.dumps(cmd) + '\n').encode())
    buf = b''
    while True:
        try:
            d = s.recv(8192)
            if not d: break
            buf += d
        except: break
    s.close()
    return buf.decode(errors='replace').strip()

# Step 1: Kill existing process on port 9530
print('Step 1: Kill old process on port 9530...')
r = bridge({'action': 'shell', 'command': 'for /f "tokens=5" %a in (\'netstat -ano ^| findstr :9530 ^| findstr LISTENING\') do taskkill /F /PID %a 2>nul'})
print(r[:300])

# Step 2: Extract node_modules_full.zip
print('\nStep 2: Extract node_modules_full.zip...')
r = bridge({'action': 'shell', 'command': 'powershell -Command "Expand-Archive -Path \'C:\\Users\\Administrator\\Desktop\\node_modules_full.zip\' -DestinationPath \'D:\\AppServer\\cost-analysis\' -Force"'}, timeout=120)
print(r[:500])

# Step 3: Verify
print('\nStep 3: Verify node_modules...')
r = bridge({'action': 'shell', 'command': 'if exist D:\\AppServer\\cost-analysis\\node_modules\\express (echo EXPRESS_OK) else (echo EXPRESS_MISSING)'})
print(r[:300])

r = bridge({'action': 'shell', 'command': 'dir D:\\AppServer\\cost-analysis\\node_modules /AD /B 2>nul | find /c /v ""'})
print('Package count:', r[:200])

# Step 4: Start service
print('\nStep 4: Start service...')
r = bridge({'action': 'shell', 'command': 'sc start CostAnalysis'}, timeout=30)
print(r[:500])

# Step 5: Wait and check
import time
time.sleep(3)
r = bridge({'action': 'shell', 'command': 'netstat -ano | findstr :9530'})
print('Port 9530:', r[:300] if r else 'NOT LISTENING')

# Step 6: Quick HTTP test
print('\nStep 6: HTTP test...')
r = bridge({'action': 'shell', 'command': 'powershell -Command "try { $r = Invoke-WebRequest -Uri http://localhost:9530 -UseBasicParsing -TimeoutSec 5; $r.StatusCode } catch { $_.Exception.Message }"'}, timeout=15)
print(r[:300])
