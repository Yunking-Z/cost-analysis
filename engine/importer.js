/**
 * 标准表 Excel 导入器 V3 — 内存优化版
 * 核心优化：range-based 分块读取，避免 sheet_to_json 全量加载
 */

const XLSX = require('xlsx');
const path = require('path');
const fs = require('fs');

function parseExcel(filePathOrBuffer, options = {}) {
    const isFile = typeof filePathOrBuffer === 'string';
    const workbook = XLSX.read(filePathOrBuffer, { 
        type: isFile ? 'file' : 'buffer',
        cellFormula: false, cellStyles: false 
    });
    const sheetName = options.sheetName || workbook.SheetNames[0];
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) throw new Error('Sheet「' + sheetName + '」不存在');

    const ref = sheet['!ref'];
    if (!ref) throw new Error('Excel 文件为空');
    const decoded = XLSX.utils.decode_range(ref);
    const totalRows = decoded.e.r;
    const totalCols = decoded.e.c;

    const headerRow = (options.headerRow || 1) - 1;
    const skipRows = options.skipRows || 0;
    const dataStartRow = Math.max(headerRow + 1, skipRows);

    // 读表头
    const hdrRange = { s: { r: headerRow, c: 0 }, e: { r: headerRow, c: totalCols } };
    const hdrData = XLSX.utils.sheet_to_json(sheet, { header: 1, range: hdrRange, defval: '', raw: true });
    const hdrRow = hdrData[0] || [];
    const headers = hdrRow.map((h, i) => {
        const v = String(h || '').trim();
        return v || '__col_' + i;
    });

    // 分块读数据行（每块3000行，逐块GC）
    const CHUNK = 3000;
    const rows = [];
    for (let sr = dataStartRow; sr <= totalRows; sr += CHUNK) {
        const er = Math.min(sr + CHUNK - 1, totalRows);
        const cr = { s: { r: sr, c: 0 }, e: { r: er, c: totalCols } };
        const chunk = XLSX.utils.sheet_to_json(sheet, { header: 1, range: cr, defval: '', raw: true });
        for (const rd of chunk) {
            if (!rd || rd.every(c => c === '' || c == null)) continue;
            const obj = { __rowNum: sr + rows.length + 1 };
            for (let ci = 0; ci < headers.length; ci++) {
                let v = rd[ci];
                const hn = headers[ci];
                if (typeof v === 'number' && v > 40000 && v < 60000 && hn.includes('日期')) {
                    v = excelDateToStr(v);
                }
                obj[hn] = v !== undefined && v != null ? v : '';
            }
            rows.push(obj);
        }
        // 清空 chunk 引用帮助 GC
        chunk.length = 0;
    }

    return { sheetName, headers, rows, rowCount: rows.length, originalRowCount: totalRows - headerRow };
}

function excelDateToStr(serial) {
    const date = XLSX.SSF.parse_date_code(serial);
    if (!date) return String(serial);
    return date.y + '-' + String(date.m).padStart(2,'0') + '-' + String(date.d).padStart(2,'0');
}

function getExcelInfo(filePath) {
    const wb = XLSX.readFile(filePath, { sheetRows: 1 });
    return {
        sheets: wb.SheetNames,
        sheetCount: wb.SheetNames.length,
        fileSize: fs.statSync(filePath).size,
        fileName: path.basename(filePath)
    };
}

function saveImportFile(period, tableName, fileBuffer, originalName, baseDir) {
    const dir = path.join(baseDir, period, 'standard');
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const ext = path.extname(originalName);
    const ts = new Date().toISOString().replace(/[:.]/g, '-');
    const name = tableName + '_' + ts + ext;
    const p = path.join(dir, name);
    fs.writeFileSync(p, fileBuffer);
    return { savedPath: p, savedName: name };
}

module.exports = { parseExcel, getExcelInfo, saveImportFile };
