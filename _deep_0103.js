const XLSX = require('xlsx');
const u = process.env.USERPROFILE;

// Analyze deeper: project codes, data patterns
function deepAnalyze(path, label) {
    const wb = XLSX.readFile(path);
    const sheet = wb.SheetNames[0];
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheet], {header:1, defval:''});
    const headers = rows[0].map(h => String(h).trim());
    
    // Find key columns
    const projIdx = headers.findIndex(h => h === '项目编号' || h === '项目名称');
    const projNameIdx = headers.indexOf('项目名称');
    const projCodeIdx = headers.indexOf('项目编号');
    const deptIdx = headers.findIndex(h => h.includes('部门') && !h.includes('编号'));
    const deptCodeIdx = headers.findIndex(h => h.includes('部门编号') || h.includes('行政单元编号'));
    const amountIdx = headers.findIndex(h => h.includes('成本金额') || h.includes('金额'));
    const qtyIdx = headers.findIndex(h => h.includes('数量') && !h.includes('库存') && !h.includes('小数'));
    const dateIdx = headers.findIndex(h => h.includes('日期') && h !== '单据日期');
    
    const dataRows = rows.slice(1);
    
    // Sample some project codes
    const projCodes = new Set();
    const projNulls = [];
    const projStars = [];
    dataRows.forEach((r,i) => {
        const code = String(r[projCodeIdx] || '').trim();
        if (!code || code === '0') projNulls.push(i+2);
        else if (code.startsWith('★') || code.startsWith('*')) projStars.push({row:i+2, code});
        projCodes.add(code);
    });
    
    console.log('=== ' + label + ' ===');
    console.log('Data rows:', dataRows.length);
    console.log('Unique project codes:', projCodes.size);
    console.log('Empty/null project codes:', projNulls.length, projNulls.length > 0 ? '(rows: '+projNulls.slice(0,5).join(',')+')' : '');
    console.log('★-prefixed codes:', projStars.length, projStars.length > 0 ? JSON.stringify(projStars.slice(0,5)) : '');
    
    // Show some samples
    const sampleCodes = [...projCodes].filter(c => c && c !== '0').slice(0,10);
    console.log('Sample codes:', sampleCodes);
    
    // Department names sample
    if (deptIdx >= 0) {
        const depts = new Set();
        dataRows.forEach(r => { const v = String(r[deptIdx] || '').trim(); if (v) depts.add(v); });
        console.log('Unique departments:', depts.size, [...depts].slice(0,5));
    }
    
    // Amount range
    if (amountIdx >= 0) {
        let min=Infinity, max=-Infinity, sum=0, count=0;
        dataRows.forEach(r => {
            const v = parseFloat(r[amountIdx]);
            if (!isNaN(v)) { min=Math.min(min,v); max=Math.max(max,v); sum+=v; count++; }
        });
        console.log('Amount: min='+min.toFixed(2)+' max='+max.toFixed(2)+' sum='+sum.toFixed(2)+' non-null='+count);
    }
    console.log();
}

deepAnalyze(u + '/m01.xlsx', '5月 领退料');
deepAnalyze(u + '/m02.xlsx', '5月 入库');
deepAnalyze(u + '/m03.xlsx', '5月 出库');

// Compare: 4月
deepAnalyze(u + '/t01.xlsx', '4月 领退料');
deepAnalyze(u + '/t02.xlsx', '4月 入库');
deepAnalyze(u + '/t03.xlsx', '4月 出库');
