import socket, json, time

BRIDGE = ('192.168.1.28', 9900)

def bridge(cmd, timeout=60):
    s = socket.socket()
    s.settimeout(timeout)
    s.connect(BRIDGE)
    s.sendall((json.dumps(cmd) + '\n').encode())
    buf = b''
    while True:
        try:
            d = s.recv(65536)
            if not d: break
            buf += d
        except: break
    s.close()
    return buf.decode(errors='replace').strip()

def parse(r):
    if r.startswith('{"ok"'):
        d = json.loads(r)
        return d.get('stdout', '')
    return r

print("=" * 60)
print("FAST SERVER CLEANUP")
print("=" * 60)

# Strategy: write a batch file to server, then execute it in one shot
# This avoids 140+ individual TCP calls

# Step 1: Get list of dirs in node_modules
print("\n[1] Getting node_modules directory list...")
r = parse(bridge({'action': 'shell', 'command': 'dir /AD /B "D:\\AppServer\\cost-analysis\\node_modules\\"'}, timeout=30))
nm_dirs = [x.strip() for x in r.split('\r\n') if x.strip() and not x.strip().startswith('{')]
print(f"    Found {len(nm_dirs)} dirs in node_modules")

# Step 2: Get list of dirs in app root
print("[2] Getting app root directory list...")
r = parse(bridge({'action': 'shell', 'command': 'dir /AD /B "D:\\AppServer\\cost-analysis\\"'}, timeout=30))
root_dirs = [x.strip() for x in r.split('\r\n') if x.strip() and not x.strip().startswith('{')]
print(f"    Found {len(root_dirs)} dirs in app root")

# Step 3: Build batch script content
# Expected app dirs (not npm packages)
expected = {'templates', 'static', 'engine', 'data', 'ddl', 'node_modules', 'logs'}
to_delete_from_root = [d for d in root_dirs if d not in expected]

print(f"\n[3] Building cleanup script...")
print(f"    Leaked npm dirs in app root: {len(to_delete_from_root)}")
print(f"    D:\\ temp files: ~60")

# Build batch file content (pure ASCII!)
batch_lines = []
batch_lines.append('@echo off')
batch_lines.append('echo === PHASE 1: Leaked npm dirs from app root ===')
for d in to_delete_from_root:
    batch_lines.append(f'rmdir /S /Q "D:\\AppServer\\cost-analysis\\{d}" 2>nul')

batch_lines.append('echo === PHASE 2: D:\\ root b64/py/bat/log/txt ===')
# D:\ root cleanup
for ext in ['b64', 'py', 'bat', 'log', 'txt']:
    batch_lines.append(f'del /Q "D:\\*.{ext}" 2>nul')

batch_lines.append('echo === PHASE 3: V0.190 backup ===')
batch_lines.append(r'rmdir /S /Q "D:\成本分析系统_V0.190_备份" 2>nul')
batch_lines.append(r'del /Q "D:\成本分析系统_V0.190_备份.zip" 2>nul')

batch_lines.append('echo === PHASE 4: App dir temp files ===')
batch_lines.append('rmdir /S /Q "D:\\AppServer\\cost-analysis\\nm_full" 2>nul')
batch_lines.append('rmdir /S /Q "D:\\AppServer\\cost-analysis\\node_modules_full" 2>nul')
batch_lines.append('del /Q "D:\\AppServer\\cost-analysis\\_deploy_v193.zip" 2>nul')
batch_lines.append('del /Q "D:\\AppServer\\cost-analysis\\nssm_out.txt" 2>nul')
batch_lines.append('del /Q "D:\\AppServer\\cost-analysis\\nssm_out2.txt" 2>nul')
batch_lines.append('del /Q "D:\\AppServer\\cost-analysis\\nssm_app.txt" 2>nul')
for f in ["backfill_intermediate.js", "diag.js", "fix_reclean_86.js",
          "fix_reclean_v2.js", "import_period_beginning.js", "import_projects.js"]:
    batch_lines.append(f'del /Q "D:\\AppServer\\cost-analysis\\{f}" 2>nul')

batch_lines.append('echo === PHASE 5: Desktop old zips ===')
batch_lines.append('del /Q "C:\\Users\\Administrator\\Desktop\\node_modules_full.zip" 2>nul')
batch_lines.append('del /Q "C:\\Users\\Administrator\\Desktop\\V0.193_Update_Patch.zip" 2>nul')

batch_lines.append('echo === CLEANUP DONE ===')
batch_content = '\r\n'.join(batch_lines)

print(f"    Batch script: {len(batch_lines)} commands")

# Step 4: Send batch content line by line (echo >> file)
print("\n[4] Writing batch file to server...")
bat_path = r'D:\AppServer\cost-analysis\_cleanup.bat'
# Clear existing
bridge({'action': 'shell', 'command': f'del "{bat_path}" 2>nul'}, timeout=10)

# Write batch content using echo append
for line in batch_lines:
    escaped = line.replace('&', '^&').replace('|', '^|').replace('>', '^>').replace('<', '^<')
    cmd = f'echo {escaped} >> "{bat_path}"'
    bridge({'action': 'shell', 'command': cmd}, timeout=10)

# Verify file exists
r = parse(bridge({'action': 'shell', 'command': f'dir "{bat_path}"'}, timeout=10))
print(f"    File: {r[:200]}")

# Step 5: Execute the batch file
print("\n[5] Executing cleanup batch file (this will take a moment)...")
r = bridge({'action': 'shell', 'command': f'"{bat_path}"'}, timeout=120)
print(f"    Result: {r[:500]}")

# Step 6: Delete the batch file
bridge({'action': 'shell', 'command': f'del "{bat_path}"'}, timeout=10)

# Step 7: Verification
print("\n" + "=" * 60)
print("VERIFICATION")
print("=" * 60)

print("\n--- D:\\ root ---")
r = parse(bridge({'action': 'shell', 'command': 'dir D:\\ /B'}, timeout=30))
for l in r.split('\r\n'):
    if l.strip() and not l.strip().startswith('{'):
        print(f"  {l}")

print("\n--- App root ---")
r = parse(bridge({'action': 'shell', 'command': 'dir "D:\\AppServer\\cost-analysis\\" /B'}, timeout=30))
for l in r.split('\r\n'):
    if l.strip() and not l.strip().startswith('{'):
        print(f"  {l}")

print("\n--- Desktop zips ---")
r = parse(bridge({'action': 'shell', 'command': 'dir C:\\Users\\Administrator\\Desktop\\*.zip /B 2>nul'}, timeout=15))
for l in r.split('\r\n'):
    if l.strip() and not l.strip().startswith('{'):
        print(f"  {l}")

print("\n" + "=" * 60)
print("ALL DONE!")
print("=" * 60)
