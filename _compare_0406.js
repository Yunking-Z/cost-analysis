const XLSX = require('xlsx');
const u = process.env.USERPROFILE;

function analyzeFile(path, label) {
    const wb = XLSX.readFile(path);
    const sheet = wb.SheetNames[0];
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheet], {header:1, defval:''});
    const headers = rows[0].map((h,i) => ({idx:i, name: String(h).trim()}));
    return { label, sheet, rows: rows.length, headers };
}

// Table 04 面板工时
console.log("=".repeat(80));
console.log("TABLE 04 - 面板工时 (standard_panel_labor)");
console.log("=".repeat(80));
const t04_4 = analyzeFile(u + '/t04.xlsx', '4月');
const t04_5 = analyzeFile(u + '/m04.xlsx', '5月');
console.log(`4月: ${t04_4.rows} rows | Sheet: ${t04_4.sheet}`);
console.log(`5月: ${t04_5.rows} rows | Sheet: ${t04_5.sheet}`);
console.log("4月:", JSON.stringify(t04_4.headers.map(h=>h.name)));
console.log("5月:", JSON.stringify(t04_5.headers.map(h=>h.name)));
const h44=t04_4.headers.map(h=>h.name); const h45=t04_5.headers.map(h=>h.name);
console.log("4月 only:", h44.filter(c=>!h45.includes(c)));
console.log("5月 only:", h45.filter(c=>!h44.includes(c)));
console.log("Match:", h44.filter(c=>h45.includes(c)).length, "/", h44.length);
console.log();

// Table 05 光伏工时
console.log("TABLE 05 - 光伏工时 (standard_pv_labor)");
const t05_4 = analyzeFile(u + '/t05.xlsx', '4月');
const t05_5 = analyzeFile(u + '/m05.xlsx', '5月');
console.log(`4月: ${t05_4.rows} rows | Sheet: ${t05_4.sheet}`);
console.log(`5月: ${t05_5.rows} rows | Sheet: ${t05_5.sheet}`);
console.log("4月:", JSON.stringify(t05_4.headers.map(h=>h.name)));
console.log("5月:", JSON.stringify(t05_5.headers.map(h=>h.name)));
const h54=t05_4.headers.map(h=>h.name); const h55=t05_5.headers.map(h=>h.name);
console.log("4月 only:", h54.filter(c=>!h55.includes(c)));
console.log("5月 only:", h55.filter(c=>!h54.includes(c)));
console.log("Match:", h54.filter(c=>h55.includes(c)).length, "/", h54.length);
console.log();

// Table 06 生产日报
console.log("TABLE 06 - 生产日报 (standard_mfg_labor)");
const t06_4 = analyzeFile(u + '/t06.xlsx', '4月');
const t06_5 = analyzeFile(u + '/m06.xlsx', '5月');
console.log(`4月: ${t06_4.rows} rows | Sheet: ${t06_4.sheet}`);
console.log(`5月: ${t06_5.rows} rows | Sheet: ${t06_5.sheet}`);
console.log("4月:", JSON.stringify(t06_4.headers.map(h=>h.name)));
console.log("5月:", JSON.stringify(t06_5.headers.map(h=>h.name)));
const h64=t06_4.headers.map(h=>h.name); const h65=t06_5.headers.map(h=>h.name);
console.log("4月 only:", h64.filter(c=>!h65.includes(c)));
console.log("5月 only:", h65.filter(c=>!h64.includes(c)));
console.log("Match:", h64.filter(c=>h65.includes(c)).length, "/", h64.length);
