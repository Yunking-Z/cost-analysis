const XLSX = require('xlsx');

function checkFile(path, label) {
    const wb = XLSX.readFile(path);
    const sheet = wb.Sheets[wb.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json(sheet, {header:1, defval:''});
    console.log('=== ' + label + ' ===');
    console.log('Sheet:', wb.SheetNames[0]);
    console.log('Rows:', rows.length);
    console.log('Headers:', JSON.stringify(rows[0]));
    console.log('Row 1:', JSON.stringify(rows[1]));
    console.log('Row 2:', JSON.stringify(rows[2]));
    console.log('Row 3:', JSON.stringify(rows[3]));
    console.log('Last:', JSON.stringify(rows[rows.length-1]));
    console.log();
}

const u = process.env.USERPROFILE;
// 5月 files
checkFile(u + '/m08.xlsx', '5月 电气工时');
checkFile(u + '/m07.xlsx', '5月 机械工时');

// 4月 files (from home dir where we copied them)
checkFile(u + '/t08.xlsx', '4月 电气工时');
checkFile(u + '/t07.xlsx', '4月 机械工时');
