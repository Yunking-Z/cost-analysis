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
            d = s.recv(32768)
            if not d: break
            buf += d
        except: break
    s.close()
    return buf.decode(errors='replace').strip()

# 1. Check D:\ root directory
print('=== D:\\ ROOT ===')
r = bridge({'action': 'shell', 'command': 'dir D:\\ /B'})
print(r[:2000])

print()
print('=== D:\\AppServer\\cost-analysis\\ ROOT ===')
r = bridge({'action': 'shell', 'command': 'dir D:\\AppServer\\cost-analysis\\ /B'})
print(r[:2000])

print()
print('=== TEMP ZIP FILES ON DESKTOP ===')
r = bridge({'action': 'shell', 'command': 'dir C:\\Users\\Administrator\\Desktop\\*.zip /B 2>nul'})
print(r[:1000])

print()
print('=== TEMP FILES IN APP DIR ===')
r = bridge({'action': 'shell', 'command': 'dir D:\\AppServer\\cost-analysis\\_*.zip /B D:\\AppServer\\cost-analysis\\_*.txt /B D:\\AppServer\\cost-analysis\\_*.py /B D:\\AppServer\\cost-analysis\\_*.js /B D:\\AppServer\\cost-analysis\\_b64* /B 2>nul'})
print(r[:1000])

print()
print('=== D:\\ TEMP FOLDERS ===')
r = bridge({'action': 'shell', 'command': 'dir D:\\ /AD /B'})
print(r[:1000])

print()
print('=== D:\\nm_full etc ===')
r = bridge({'action': 'shell', 'command': 'dir D:\\nm_full /B 2>nul & dir D:\\nm_server /B 2>nul & echo DONE'})
print(r[:500])
