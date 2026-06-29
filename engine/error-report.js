/**
 * 纠错 Excel 生成器
 * 将校验结果中的错误/警告导出为 Excel，方便用户修正后重新上传
 */

const XLSX = require('xlsx');

/**
 * 生成纠错 Excel 并返回 Buffer
 * @param {Object} validationResult validate() 的返回结果
 * @param {Buffer|Object} originalBuffer 原始上传文件的 Buffer（方案A：标注模式），或 options（兼容旧调用）
 * @param {Object} options
 * @param {string} options.period 核算期间
 * @param {string} options.tableName 标准表名称
 * @returns {{buffer: Buffer, annotatedBuffer: Buffer|null}} 纠错报告 + 标注版原始文件
 */
async function generateErrorReport(validationResult, originalBuffer, options = {}) {
    const { errors, summary } = validationResult;
    // 兼容旧调用: 如果第二个参数是对象（非 Buffer），说明是旧的 options 调用方式
    let opts = options;
    let origBuf = null;
    if (originalBuffer) {
        if (Buffer.isBuffer(originalBuffer)) {
            origBuf = originalBuffer;
        } else {
            // 旧调用方式：第二个参数是 options
            opts = originalBuffer;
        }
    }
    const { period = '', tableName = '' } = opts;

    const wb = XLSX.utils.book_new();

    // ---- Sheet 1: 校验汇总 ----
    const summaryData = [
        ['标准表校验报告'],
        [''],
        ['核算期间', period || '-'],
        ['标准表', tableName || '-'],
        ['校验时间', new Date().toLocaleString('zh-CN')],
        [''],
        ['校验结果', summary.block_count === 0 ? '通过（有警告）' : '未通过（有阻断错误）'],
        ['总行数', summary.total_rows],
        ['有效行数', summary.valid_rows],
        ['错误行数', summary.error_rows],
        [''],
        ['错误分级统计'],
        ['🔴阻断', summary.block_count, '需修复后才能继续'],
        ['🟠警告', summary.warn_count, '建议修复，可忽略继续'],
        ['🟡提示', summary.info_count, '仅供参考'],
        [''],
        ['修正说明：'],
        ['1. 请根据下方"错误明细"表中的提示，在原 Excel 中修正对应单元格'],
        ['2. 修正后重新上传校验'],
        ['3. 如有合理原因，可忽略警告继续推进'],
    ];

    const ws1 = XLSX.utils.aoa_to_sheet(summaryData);
    ws1['!cols'] = [{ wch: 20 }, { wch: 15 }, { wch: 40 }];
    XLSX.utils.book_append_sheet(wb, ws1, '校验汇总');

    // ---- Sheet 2: 错误明细 ----
    if (errors.length > 0) {
        const errorHeaders = ['错误级别', '行号', '列名', '当前值', '期望值/格式', '错误说明'];
        const errorData = [errorHeaders];
        errors.forEach(e => {
            const levelText = e.level === 'block' ? '🔴阻断' : e.level === 'warn' ? '🟠警告' : '🟡提示';
            errorData.push([
                levelText,
                e.row,
                e.column,
                e.current_value || '',
                e.expected || '',
                e.message || ''
            ]);
        });

        const ws2 = XLSX.utils.aoa_to_sheet(errorData);
        ws2['!cols'] = [
            { wch: 10 },  // 错误级别
            { wch: 8 },   // 行号
            { wch: 25 },  // 列名
            { wch: 30 },  // 当前值
            { wch: 30 },  // 期望值
            { wch: 50 },  // 错误说明
        ];
        // 冻结首行
        ws2['!freeze'] = { xSplit: 0, ySplit: 1, topLeftCell: 'A2', activePane: 'bottomLeft' };
        XLSX.utils.book_append_sheet(wb, ws2, '错误明细');
    } else {
        const ws2 = XLSX.utils.aoa_to_sheet([['无错误']]);
        XLSX.utils.book_append_sheet(wb, ws2, '错误明细');
    }

    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

    // ---- 方案A：在原 Excel 上标注错误（红色背景 + 注释），使用 exceljs 写样式 ----
    let annotatedBuffer = null;
    if (origBuf && errors.length > 0) {
        try {
            const ExcelJS = require('exceljs');
            // 1. 先用 XLSX 读取数据
            const origWb = XLSX.read(origBuf, { type: 'buffer', cellStyles: true });
            const firstSheetName = origWb.SheetNames[0];
            const ws = origWb.Sheets[firstSheetName];
            const headerRow = findHeaderRow(ws);
            const dataRange = XLSX.utils.decode_range(ws['!ref']);

            // 2. 收集错误信息，用 Map 建立 O(1) 查找
            const errorColumnSet = new Set();
            const errorCellMap = new Map(); // key: 'row,col' -> { err }
            const errorRowsSet = new Set();
            for (const err of errors) {
                if (!err.row || !err.column) continue;
                const colIndex = findColumnIndex(ws, headerRow, err.column);
                if (colIndex < 0) continue;
                errorColumnSet.add(colIndex);
                const actualRow = headerRow + err.row;
                const key = actualRow + ',' + colIndex;
                errorCellMap.set(key, err);
                errorRowsSet.add(actualRow);
            }

            // 3. 构建过滤行列表：仅包含表头 + 有错误的行（跳过全部通过的行以减少文件体积）
            const errorRowsSorted = Array.from(errorRowsSet).sort((a, b) => a - b);
            const filteredRows = [headerRow];  // 表头始终保留
            for (const er of errorRowsSorted) {
                if (er !== headerRow) filteredRows.push(er);
            }
            const totalDataRows = dataRange.e.r - headerRow;
            const skippedRows = totalDataRows - errorRowsSorted.length + (errorRowsSet.has(headerRow) ? 1 : 0);
            const rowErrorCount = {}; // actualRow -> count

            // 4. 用 exceljs 逐行逐列创建单元格并应用样式
            const eWb = new ExcelJS.Workbook();
            const eWs = eWb.addWorksheet(firstSheetName || 'Sheet1');

            // 摘要行：说明过滤情况
            const summaryRow = eWs.addRow([]);
            summaryRow.getCell(1).value = '【标注版】仅显示校验未通过的行。原表共 ' + totalDataRows + ' 行数据，其中 ' + errorRowsSorted.length + ' 行有错误（已过滤 ' + skippedRows + ' 行通过数据）';
            summaryRow.getCell(1).font = { bold: true, color: { argb: 'FF0000CC' }, size: 11 };

            for (let ri = 0; ri < filteredRows.length; ri++) {
                const r = filteredRows[ri];
                const row = eWs.addRow([]);
                let thisRowErrors = 0;
                for (let c = dataRange.s.c; c <= dataRange.e.c; c++) {
                    const excelCol = c - dataRange.s.c + 1;
                    const ecell = row.getCell(excelCol);
                    // 写入值
                    const cellRef = XLSX.utils.encode_cell({ r, c });
                    const xlsxCell = ws[cellRef];
                    ecell.value = xlsxCell ? (xlsxCell.v !== undefined ? xlsxCell.v : (xlsxCell.w || '')) : null;

                    // 判断是否需要标注
                    const isError = errorCellMap.has(r + ',' + c);
                    const isHeader = (r === headerRow && errorColumnSet.has(c));

                    if (isError) {
                        ecell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFDDDD' } };
                        ecell.font = { color: { argb: 'FFCC0000' }, bold: true };
                        const err = errorCellMap.get(r + ',' + c);
                        const levelLabel = err.level === 'block' ? '[阻断] ' : err.level === 'warn' ? '[警告] ' : '[提示] ';
                        ecell.note = { texts: [{ text: levelLabel + (err.message || '') + (err.expected ? ' (期望: ' + err.expected + ')' : '') + '; 当前值: ' + (err.current_value || '(空)'), fontFamily: 'Microsoft YaHei' }] };
                        thisRowErrors++;
                    }
                    if (isHeader) {
                        ecell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF3E0' } };
                        ecell.font = { color: { argb: 'FFE65100' }, bold: true };
                    }
                }
                // 行标记批注（在该行完成后再设置首列批注）
                if (thisRowErrors > 0) {
                    const firstCell = row.getCell(1);
                    if (!errorCellMap.has(r + ',' + dataRange.s.c)) {
                        firstCell.note = { texts: [{ text: '第' + (r - headerRow) + '行（原数据行号）有 ' + thisRowErrors + ' 个错误', fontFamily: 'Microsoft YaHei' }] };
                    }
                }
            }

            // 4. 输出 buffer
            annotatedBuffer = await eWb.xlsx.writeBuffer();
        } catch (e) {
            console.error('[ErrorReport] 标注原始 Excel 失败:', e.message, e.stack);
        }
    }    return { buffer: buf, annotatedBuffer };
}

/**
 * 查找 Excel 工作表的表头行号（0-based）
 * 通过搜索"项目编码"等关键词来定位表头行
 */
function findHeaderRow(ws) {
    const range = XLSX.utils.decode_range(ws['!ref']);
    const maxCheck = Math.min(range.e.r, 30); // 最多检查前 30 行

    for (let r = range.s.r; r <= maxCheck; r++) {
        // 检查当前行是否包含常见表头关键词（按实际标准表字段调整）
        const keywords = ['项目编码', '物料编码', '物料名称', '单位', '数量', '金额', '领用部门'];
        let matchCount = 0;
        for (let c = range.s.c; c <= Math.min(range.e.c, range.s.c + 50); c++) {
            const cellRef = XLSX.utils.encode_cell({ r, c });
            const cell = ws[cellRef];
            if (cell && cell.v && typeof cell.v === 'string') {
                for (const kw of keywords) {
                    if (cell.v.includes(kw)) matchCount++;
                }
            }
        }
        if (matchCount >= 2) return r; // 至少匹配 2 个关键词才认为是表头行
    }
    return 0; // 默认：第一行是表头
}

/**
 * 查找指定列名在表头行中的列索引
 * @returns {number} 列索引（0-based），未找到返回 -1
 */
function findColumnIndex(ws, headerRow, columnName) {
    const range = XLSX.utils.decode_range(ws['!ref']);
    const target = columnName.trim();

    // 第一轮：精确匹配
    for (let c = range.s.c; c <= range.e.c; c++) {
        const cellRef = XLSX.utils.encode_cell({ r: headerRow, c });
        const cell = ws[cellRef];
        if (cell && cell.v && typeof cell.v === 'string' && cell.v.trim() === target) {
            return c;
        }
    }

    // 第二轮：模糊匹配（去掉括号内容/空格差异/常见别名）
    const normalize = (s) => s.trim()
        .replace(/[(（].*?[)）]/g, '')  // 去掉括号及内容
        .replace(/\s+/g, '')             // 去空格
        .toLowerCase();

    const targetNorm = normalize(target);
    for (let c = range.s.c; c <= range.e.c; c++) {
        const cellRef = XLSX.utils.encode_cell({ r: headerRow, c });
        const cell = ws[cellRef];
        if (cell && cell.v && typeof cell.v === 'string') {
            const headerNorm = normalize(cell.v);
            if (headerNorm === targetNorm) return c;
            if (headerNorm.includes(targetNorm) || targetNorm.includes(headerNorm)) return c;
        }
    }
    return -1; // 列未找到
}

/**
 * 基于"01-领退料"表已知字段，按领料部门映射成本中心
 * 返回每个项目+部门+类型的归集结果
 * 此函数供关系表处理阶段使用，在导入校验阶段暂不调用
 */
function mapCostCenter(deptName) {
    const dept = (deptName || '').trim();
    const map = {
        '生产部': 'production_center',
        '研发部': 'rd_center',
        '客服部': 'sales_center',
    };
    // 空白/PMC/运营中心 暂归生产（待与财务确认后调整）
    return map[dept] || 'production_center';
}

module.exports = { generateErrorReport, mapCostCenter };
