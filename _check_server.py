import socket, json

BRIDGE = ('192.168.1.28', 9900)

def bridge(cmd, timeout=15):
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

print('=== DESKTOP ZIP FILES ===')
r = bridge({'action': 'shell', 'command': 'dir C:\\Users\\Administrator\\Desktop\\*.zip'})
print(r[:600])
print()

print('=== APP DIR JS FILES ===')
r = bridge({'action': 'shell', 'command': 'dir D:\\AppServer\\cost-analysis\\*.js'})
print(r[:600])
print()

print('=== NODE_MODULES EXISTS? ===')
r = bridge({'action': 'shell', 'command': 'if exist D:\\AppServer\\cost-analysis\\node_modules (echo EXISTS) else (echo NOT_EXISTS)'})
print(r)
r = bridge({'action': 'shell', 'command': 'dir D:\\AppServer\\cost-analysis\\node_modules\\ /AD /B 2>nul | find /c /v ""'})
print('Dir count:', r)
print()

print('=== EXPRESS EXISTS? ===')
r = bridge({'action': 'shell', 'command': 'if exist D:\\AppServer\\cost-analysis\\node_modules\\express (echo YES) else (echo NO)'})
print(r)
print()

print('=== PORT 9530 ===')
r = bridge({'action': 'shell', 'command': 'netstat -ano | findstr :9530'})
print(r if r else 'Port 9530 not in use')
print()

print('=== NSSM SERVICE ===')
r = bridge({'action': 'shell', 'command': 'sc query CostAnalysis'})
print(r[:600])
print()

print('=== TEMPLATES COUNT ===')
r = bridge({'action': 'shell', 'command': 'dir D:\\AppServer\\cost-analysis\\templates\\*.html /B 2>nul | find /c /v ""'})
print('Templates:', r)
print()

print('=== CONFIG.JS EXISTS? ===')
r = bridge({'action': 'shell', 'command': 'if exist D:\\AppServer\\cost-analysis\\config.js (echo YES) else (echo NO)'})
print(r)
