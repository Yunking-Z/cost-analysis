const XLSX = require('xlsx');
const u = process.env.USERPROFILE;

function analyzeFile(path, label) {
    const wb = XLSX.readFile(path);
    const sheet = wb.SheetNames[0];
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheet], {header:1, defval:''});
    const headers = rows[0].map((h,i) => ({idx:i, name: String(h).trim()}));
    return { label, sheet, rows: rows.length, headers };
}

const pairs = [
    ['07-机械工时', u+'/t07.xlsx', u+'/m07.xlsx'],
    ['08-电气工时', u+'/t08.xlsx', u+'/m08.xlsx'],
    ['09-安装调试', u+'/t09.xlsx', u+'/m09.xlsx'],
    ['10-制造费用', u+'/t10.xlsx', u+'/m10.xlsx'],
    ['11-外协费用', u+'/t11.xlsx', u+'/m11.xlsx'],
];

pairs.forEach(([name, p4, p5]) => {
    const a4 = analyzeFile(p4, '4月');
    const a5 = analyzeFile(p5, '5月');
    console.log('='.repeat(80));
    console.log('TABLE ' + name);
    console.log('='.repeat(80));
    console.log(`4月: ${a4.rows} rows | Sheet: "${a4.sheet}"`);
    console.log(`5月: ${a5.rows} rows | Sheet: "${a5.sheet}"`);
    const h4 = a4.headers.map(h=>h.name);
    const h5 = a5.headers.map(h=>h.name);
    const only4 = h4.filter(c=>!h5.includes(c));
    const only5 = h5.filter(c=>!h4.includes(c));
    const match = h4.filter(c=>h5.includes(c)).length;
    console.log(`Match: ${match}/${h4.length}`);
    if (only4.length > 0) console.log(' 4月 only:', JSON.stringify(only4));
    if (only5.length > 0) console.log(' 5月 only:', JSON.stringify(only5));
    if (only4.length===0 && only5.length===0) console.log('  PERFECT MATCH ✓');
    console.log();
});
