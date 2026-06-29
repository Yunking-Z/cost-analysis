const net = require('net');
const client = new net.Socket();

// Manually extract npm tgz packages using tar (Node.js built-in)
// Since server has Node v22.12.0, we can use its built-in zlib + manual extraction
// Or better: use PowerShell to extract each tgz (tgz = tar.gz, can use .NET)
const script = [
  'cd /d D:\\AppServer\\cost-analysis',
  // Check if express-session already exists
  'if exist node_modules\\express-session\\package.json (echo SESSION_EXISTS) else (echo SESSION_MISSING)',
  'if exist node_modules\\bcryptjs\\package.json (echo BCRYPT_EXISTS) else (echo BCRYPT_MISSING)',
  // Use PowerShell with .NET to extract tar.gz files
  'powershell -NoProfile -Command "foreach($f in Get-ChildItem D:\\AppServer\\cost-analysis\\_offline_npm\\*.tgz){$name=$f.BaseName; Write-Host EXTRACTING_$name; $dest=D:\\AppServer\\cost-analysis\\node_modules; $tmp=D:\\AppServer\\cost-analysis\\_offline_npm\\tmp_extract; if(Test-Path $tmp){Remove-Item $tmp -Recurse -Force}; New-Item $tmp -ItemType Directory | Out-Null; try{Add-Type -AssemblyName System.IO.Compression.FileSystem; $gz=[System.IO.Compression.ZipFile]::OpenRead($f.FullName); $tarEntry=$gz.Entries|Where-Object{$_.FullName -like \\\"package/*\\\"}|Select-Object -First 1; if($tarEntry){$tarDest=Join-Path $tmp \\\"package.tar\\\"; [System.IO.Compression.ZipFileExtensions]::ExtractToFile($tarEntry,$tarDest,$true); Remove-Item $tmp -Recurse -Force; New-Item $tmp -ItemType Directory | Out-Null; $tar=[System.IO.Compression.ZipFile]::OpenRead($tarDest); foreach($e in $tar.Entries){if($e.FullName -and !$e.FullName.EndsWith(\\\"/\\\")){$target=Join-Path $tmp $e.FullName; $targetDir=Split-Path $target; if(!(Test-Path $targetDir)){New-Item $targetDir -ItemType Directory -Force | Out-Null}; [System.IO.Compression.ZipFileExtensions]::ExtractToFile($e,$target,$true)}}; $tar.Close(); $pkgSrc=Join-Path $tmp \\\"package\\\"; $pkgName=(Get-Content (Join-Path $pkgSrc package.json) -Raw|ConvertFrom-Json).name; $pkgDest=Join-Path $dest $pkgName; if(Test-Path $pkgDest){Remove-Item $pkgDest -Recurse -Force}; Copy-Item $pkgSrc $pkgDest -Recurse -Force; Write-Host INSTALLED_$pkgName}else{Write-Host NO_PACKAGE_DIR_IN_$name}}catch{Write-Host ERROR_$($_.Exception.Message)}finally{if(Test-Path $tmp){Remove-Item $tmp -Recurse -Force}; $gz.Close()}}; Write-Host ALL_DONE"',
].join(' && ');

const cmd = JSON.stringify({ type: 'exec', command: script, timeout: 60000 });
client.connect(9900, '192.168.1.28', () => { client.write(cmd + '\n'); console.log('[SENT]'); });

let buf = '';
setTimeout(() => {
  try {
    const p = JSON.parse(buf);
    console.log((p.result || p.stdout || p.output || p.error || '').replace(/\r\n/g, '\n').substring(0, 5000));
  } catch(e) { console.log('[RAW]', buf.substring(0, 5000)); }
  client.destroy(); process.exit(0);
}, 65000);
client.on('data', d => { buf += d.toString(); });
client.on('error', e => { console.log('[ERR]', e.message); process.exit(1); });
