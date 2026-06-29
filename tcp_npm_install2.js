const net = require('net');
const client = new net.Socket();

// Use Node.js built-in to extract .tgz files on the server
// Node.js v22 has zlib + tar support via built-in modules
const nodeScript = `
const fs=require('fs');const path=require('path');const zlib=require('zlib');
const base='D:\\\\AppServer\\\\cost-analysis';
const nm=path.join(base,'node_modules');
const pkgDir=path.join(base,'_offline_npm');
const tgzFiles=fs.readdirSync(pkgDir).filter(f=>f.endsWith('.tgz'));
console.log('Found '+tgzFiles.length+' packages to install');
tgzFiles.forEach(tgz=>{
  const name=tgz.replace('.tgz','');
  console.log('Installing '+name+'...');
  const tgzPath=path.join(pkgDir,tgz);
  const data=fs.readFileSync(tgzPath);
  const tarData=zlib.gunzipSync(data);
  // Simple tar parser for Node.js v22
  // tar header: 100 name, 8 mode, 8 uid, 8 gid, 12 size(octal), 12 mtime, 8 checksum, 1 type, 100 linkname...
  let offset=0;
  const files=[];
  while(offset<tarData.length){
    if(offset+512>tarData.length)break;
    const name=tarData.slice(offset,offset+100).toString().asciiSlice?tarData.slice(offset,offset+100).toString('ascii'):tarData.slice(offset,offset+100).toString('latin1');
    const nameStr=name.replace(/\\0.*$/,'').trim();
    if(!nameStr)break;
    const sizeStr=tarData.slice(offset+124,offset+136).toString('ascii').trim();
    const size=parseInt(sizeStr,8)||0;
    const typeFlag=String.fromCharCode(tarData[offset+156]||0);
    offset+=512;
    if(typeFlag==='0'||typeFlag===''){
      // Regular file
      const fileData=tarData.slice(offset,offset+size);
      files.push({name:nameStr,data:fileData});
    }
    offset+=Math.ceil(size/512)*512;
  }
  // Extract files - skip 'package/' prefix from npm pack
  let installed=0;
  files.forEach(f=>{
    let relPath=f.name;
    if(relPath.startsWith('package/'))relPath=relPath.substring(8);
    if(!relPath)return;
    const dest=path.join(nm,relPath);
    const dir=path.dirname(dest);
    if(!fs.existsSync(dir))fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(dest,f.data);
    installed++;
  });
  console.log('  '+name+': '+installed+' files extracted');
});
console.log('ALL_PACKAGES_INSTALLED');
`;

const encodedScript = nodeScript.replace(/\n/g, ' ').replace(/"/g, '\\"');
const cmd = JSON.stringify({
  type: 'exec',
  command: 'D:\\AppServer\\node.exe -e "' + encodedScript + '"',
  timeout: 30000
});

client.connect(9900, '192.168.1.28', () => { client.write(cmd + '\n'); console.log('[SENT]'); });

let buf = '';
setTimeout(() => {
  try {
    const p = JSON.parse(buf);
    console.log((p.result || p.stdout || p.output || p.error || '').replace(/\r\n/g, '\n').substring(0, 5000));
  } catch(e) { console.log('[RAW]', buf.substring(0, 5000)); }
  client.destroy(); process.exit(0);
}, 35000);
client.on('data', d => { buf += d.toString(); });
client.on('error', e => { console.log('[ERR]', e.message); process.exit(1); });
