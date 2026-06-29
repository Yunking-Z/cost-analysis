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

# Check what should NOT be in app directory
# Expected files: server.js, config.js, config.server.js, package.json, package-lock.json,
#                  CHANGELOG.md, .gitignore, install.bat, nssm.exe, launcher.js, launcher.cmd
#                  templates/, static/, engine/, data/, ddl/, node_modules/, logs/

# Check nm_full and node_modules_full contents
print('=== nm_full ===')
r = bridge({'action': 'shell', 'command': 'dir D:\\AppServer\\cost-analysis\\nm_full /B 2>nul | find /c /v ""'})
print('File count:', r[:100])

print()
print('=== node_modules_full ===')
r = bridge({'action': 'shell', 'command': 'dir D:\\AppServer\\cost-analysis\\node_modules_full /B 2>nul | find /c /v ""'})
print('Dir count:', r[:100])

# Check .bin
print()
print('=== .bin ===')
r = bridge({'action': 'shell', 'command': 'dir D:\\AppServer\\cost-analysis\\.bin /B 2>nul'})
print(r[:200])

# Check nssm status
print()
print('=== NSSM ===')
r = bridge({'action': 'shell', 'command': 'D:\\AppServer\\cost-analysis\\nssm.exe status CostAnalysis 2>nul'})
print('NSSM status:', r[:200])

# Check launcher files
print()
print('=== LAUNCHER ===')
r = bridge({'action': 'shell', 'command': 'dir D:\\AppServer\\cost-analysis\\launcher* /B 2>nul'})
print(r[:200])
r = bridge({'action': 'shell', 'command': 'dir D:\\AppServer\\cost-analysis\\KZ-* /B 2>nul'})
print(r[:200])

# Check temp .js files in app root
print()
print('=== ROOT .JS FILES (non-package) ===')
for f in ['backfill_intermediate.js', 'diag.js', 'fix_reclean_86.js', 'fix_reclean_v2.js',
          'import_period_beginning.js', 'import_projects.js', 'logger.js']:
    r = bridge({'action': 'shell', 'command': f'if exist D:\\AppServer\\cost-analysis\\{f} echo EXISTS: {f}'})
    if 'EXISTS' in r:
        print(r)

# Check V0.190 backup on D:\
print()
print('=== V0.190 BACKUP FOLDER ===')
r = bridge({'action': 'shell', 'command': 'dir "D:\\成本分析系统_V0.190_备份" /B 2>nul | find /c /v ""'})
print('File count:', r[:100])
r = bridge({'action': 'shell', 'command': 'dir "D:\\成本分析系统_V0.190_备份.zip" 2>nul'})
print('Size:', r[:200])
