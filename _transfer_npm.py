import socket, json, base64, sys

BRIDGE = ('192.168.1.28', 9900)
ZIP = r'C:\Users\38679\WorkBuddy\2026-05-22-16-12-40\cost-analysis\_node_modules.zip'

def bridge(cmd, timeout=20):
    s = socket.socket()
    s.settimeout(timeout)
    s.connect(BRIDGE)
    s.sendall((json.dumps(cmd)+chr(10)).encode())
    buf = b''
    while True:
        try:
            d = s.recv(8192)
            if not d: break
            buf += d
        except: break
    s.close()
    return buf.decode(errors='replace').strip()

with open(ZIP,'rb') as f:
    data = f.read()
print(f'Size: {len(data)}, B64 len will be: {len(base64.b64encode(data))}')

b64 = base64.b64encode(data).decode()
SZ = 50000
chunks = [b64[i:i+SZ] for i in range(0,len(b64),SZ)]
total = len(chunks)
print(f'Sending {total} chunks via TCP Bridge...')

# Clear temp file first
r = bridge({'action':'shell','command':'del D:\\AppServer\\cost-analysis\\_b64tmp.txt 2>nul & echo READY'})
print(f'Prepare: {r}')

for i, c in enumerate(chunks):
    # Write base64 chunk using PowerShell (avoid cmd.exe)
    ps_cmd = f"Add-Content -Path 'D:\\AppServer\\cost-analysis\\_b64tmp.txt' -Value '{c}' -NoNewline"
    r = bridge({'action':'shell','command': ps_cmd}, timeout=30)
    if i % 3 == 0:
        print(f'  {i+1}/{total} ({int((i+1)/total*100)}%)')

print('All chunks sent. Decoding...')
# Use certutil to decode (certutil works on Windows Server 2016)
r = bridge({'action':'shell','command':'certutil -decode D:\\AppServer\\cost-analysis\\_b64tmp.txt D:\\AppServer\\cost-analysis\\_node_modules.zip'}, timeout=30)
print(f'Decode result: {r[:300]}')

# Verify
r = bridge({'action':'shell','command':'dir D:\\AppServer\\cost-analysis\\_node_modules.zip'}, timeout=10)
print(f'Verify: {r[:300]}')

# Cleanup
bridge({'action':'shell','command':'del D:\\AppServer\\cost-analysis\\_b64tmp.txt'}, timeout=10)
print('Transfer complete!')
