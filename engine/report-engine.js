// ============================================================
// engine/report-engine.js — 关账报表引擎 (V0.206)
// ============================================================
// 职责：
//   - 数据库查询（从 cost_summary_v2 等获取数据）
//   - 报表计算（聚合/汇总/对比）
//   - Excel 文件生成（格式化、样式、多 Sheet）
//   - 报表文件管理（列出、清理）
//
// 调用方：routes/engine.js Step 5 关账后、routes/periods.js 报表下载

const XLSX = require('xlsx');
const fs = require('fs');
const path = require('path');
const sql = require('mssql');

// --- 常量：中心/类别标签 ---
const CENTER_LABELS = { mfg: '生产中心', sales: '售后中心', rd: '研发中心' };
const CATEGORY_LABELS = { mat: '材料成本', lab: '人工成本', oh: '制造费用' };

// --- 报表输出目录 ---
function reportsDir(baseDir) {
    const dir = path.join(baseDir || __dirname, '..', 'reports');
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    return dir;
}

// --- 工具：格式化金额 ---
function fmt(v, decimals) { return (v != null) ? Math.round(v * Math.pow(10, decimals || 2)) / Math.pow(10, decimals || 2) : 0; }

// --- 导出：获取详细列元数据（与 INTERMEDIATE_COLUMNS 对齐） ---
function getDetailColumns(columnGroups) {
    const cols = [];
    for (const [center, cfg] of Object.entries(columnGroups || {})) {
        for (const group of (cfg.groups || [])) {
            for (const col of (group.columns || [])) {
                cols.push({
                    key: col.key,
                    label: col.label,
                    center: CENTER_LABELS[center] || center,
                    category: CATEGORY_LABELS[group.id] || group.id,
                    type: col.type || 'amount'
                });
            }
        }
    }
    return cols;
}

// --- 核心：获取 cost_summary_v2 全部数据 ---
async function querySummaryData(pool, yearMonth, periodType) {
    let q = 'SELECT * FROM cost_summary_v2 WHERE year_month=@ym';
    const req = pool.request().input('ym', sql.VarChar(6), yearMonth);
    if (periodType) {
        q += ' AND period_type=@pt';
        req.input('pt', sql.NVarChar, periodType);
    }
    q += ' ORDER BY material_code';
    return (await req.query(q)).recordset;
}

// --- 核心：获取期间对比数据（期初/本期/累计） ---
async function queryPeriodComparison(pool, yearMonth) {
    const req = pool.request().input('ym', sql.VarChar(6), yearMonth);
    const rows = (await req.query(
        'SELECT material_code, material_name, period_type, ' +
        'opening_balance_material, opening_balance_labor, opening_balance_oh, ' +
        'material_grand_total, labor_grand_total, oh_grand_total, ' +
        'internal_total, sale_total, cost_total, ' +
        'cumulative_material, cumulative_labor, cumulative_oh, ' +
        'closing_balance_material, closing_balance_labor, closing_balance_oh ' +
        'FROM cost_summary_v2 WHERE year_month=@ym ORDER BY material_code, period_type'
    )).recordset;
    // 按项目编码合并期初/本期/累计
    const map = {};
    for (const r of rows) {
        const key = r.material_code || '(空)';
        if (!map[key]) {
            map[key] = {
                '项目编码': r.material_code || '',
                '项目名称': r.material_name || '',
                '期初材料余额': 0, '期初人工余额': 0, '期初制费余额': 0,
                '本期材料': 0, '本期人工': 0, '本期制费': 0,
                '累计材料': 0, '累计人工': 0, '累计制费': 0,
                '期末材料余额': 0, '期末人工余额': 0, '期末制费余额': 0,
                '内部合计': 0, '销售合计': 0, '总成本': 0
            };
        }
        const t = r.period_type;
        if (t === '期初') {
            map[key]['期初材料余额'] = r.opening_balance_material || 0;
            map[key]['期初人工余额'] = r.opening_balance_labor || 0;
            map[key]['期初制费余额'] = r.opening_balance_oh || 0;
        } else if (t === '本期') {
            map[key]['本期材料'] = r.material_grand_total || 0;
            map[key]['本期人工'] = r.labor_grand_total || 0;
            map[key]['本期制费'] = r.oh_grand_total || 0;
            map[key]['内部合计'] = r.internal_total || 0;
            map[key]['销售合计'] = r.sale_total || 0;
            map[key]['总成本'] = r.cost_total || 0;
        } else if (t === '累计') {
            map[key]['累计材料'] = r.cumulative_material || 0;
            map[key]['累计人工'] = r.cumulative_labor || 0;
            map[key]['累计制费'] = r.cumulative_oh || 0;
        }
        // 期末余额从任意行取（同一项目编码三行一致）
        if (r.closing_balance_material != null) {
            map[key]['期末材料余额'] = r.closing_balance_material;
            map[key]['期末人工余额'] = r.closing_balance_labor || 0;
            map[key]['期末制费余额'] = r.closing_balance_oh || 0;
        }
    }
    return Object.values(map).map(r => {
        for (const k of Object.keys(r)) {
            if (typeof r[k] === 'number') r[k] = fmt(r[k]);
        }
        return r;
    });
}

// --- 报表1：成本汇总明细 ---
function buildDetailReport(data, columnGroups) {
    return { name: '成本汇总明细', data };
}

// --- 报表2：按项目汇总 ---
function buildProjectSummary(data) {
    const map = {};
    for (const row of data) {
        const code = row.material_code || '(空)';
        if (!map[code]) {
            map[code] = {
                '项目编码': row.material_code || '',
                '项目名称': row.material_name || '',
                '行数': 0,
                '材料成本合计': 0, '人工成本合计': 0, '制费合计': 0, '总成本': 0
            };
        }
        map[code]['行数']++;
        map[code]['材料成本合计'] += row.material_grand_total || 0;
        map[code]['人工成本合计'] += row.labor_grand_total || 0;
        map[code]['制费合计'] += row.oh_grand_total || 0;
        map[code]['总成本'] += row.cost_total || 0;
    }
    return {
        name: '按项目汇总',
        data: Object.values(map).map(r => {
            r['材料成本合计'] = fmt(r['材料成本合计']);
            r['人工成本合计'] = fmt(r['人工成本合计']);
            r['制费合计'] = fmt(r['制费合计']);
            r['总成本'] = fmt(r['总成本']);
            return r;
        })
    };
}

// --- 报表3：按成本中心汇总 ---
function buildCenterSummary(data) {
    let rdMat = 0, rdLab = 0, rdOh = 0;
    let prodMat = 0, prodLab = 0, prodOh = 0;
    let saleMat = 0, saleLab = 0, saleOh = 0;
    for (const row of data) {
        rdMat += row.rd_material_total || 0;
        rdLab += row.rd_labor_total || 0;
        rdOh += row.rd_oh_total || 0;
        prodMat += row.prod_material_total || 0;
        prodLab += row.prod_labor_total || 0;
        prodOh += row.prod_oh_total || 0;
        saleMat += row.sale_material || 0;
        saleLab += row.sale_labor || 0;
        saleOh += row.sale_oh || 0;
    }
    return {
        name: '按成本中心汇总',
        data: [
            { '成本中心': '研发中心', '材料成本': fmt(rdMat), '人工成本': fmt(rdLab), '制费': fmt(rdOh), '合计': fmt(rdMat + rdLab + rdOh) },
            { '成本中心': '生产中心', '材料成本': fmt(prodMat), '人工成本': fmt(prodLab), '制费': fmt(prodOh), '合计': fmt(prodMat + prodLab + prodOh) },
            { '成本中心': '售后中心', '材料成本': fmt(saleMat), '人工成本': fmt(saleLab), '制费': fmt(saleOh), '合计': fmt(saleMat + saleLab + saleOh) }
        ]
    };
}

// --- 报表4（新）：期间对比 ---
function buildPeriodComparison(data) {
    return { name: '期间对比', data };
}

// --- 报表5（新）：成本中心明细 ---
async function buildCenterDetail(pool, yearMonth, columnGroups) {
    const data = await querySummaryData(pool, yearMonth, '本期');
    const detailCols = getDetailColumns(columnGroups);
    
    const rows = [];
    for (const row of data) {
        // 生产中心
        const mfgDetail = detailCols.filter(c => c.center === '生产中心');
        if (mfgDetail.length) {
            const mfgRow = { '项目编码': row.material_code || '', '项目名称': row.material_name || '', '成本中心': '生产中心' };
            let hasVal = false;
            for (const col of mfgDetail) {
                const v = row[col.key] || 0;
                mfgRow[col.label] = fmt(v);
                if (v !== 0) hasVal = true;
            }
            mfgRow['材料小计'] = fmt(row.prod_material_total || 0);
            mfgRow['人工小计'] = fmt(row.prod_labor_total || 0);
            mfgRow['制费小计'] = fmt(row.prod_oh_total || 0);
            mfgRow['合计'] = fmt((row.prod_material_total || 0) + (row.prod_labor_total || 0) + (row.prod_oh_total || 0));
            if (hasVal) rows.push(mfgRow);
        }
        // 研发中心
        const rdDetail = detailCols.filter(c => c.center === '研发中心');
        if (rdDetail.length) {
            const rdRow = { '项目编码': row.material_code || '', '项目名称': row.material_name || '', '成本中心': '研发中心' };
            let hasVal = false;
            for (const col of rdDetail) {
                const v = row[col.key] || 0;
                rdRow[col.label] = fmt(v);
                if (v !== 0) hasVal = true;
            }
            rdRow['材料小计'] = fmt(row.rd_material_total || 0);
            rdRow['人工小计'] = fmt(row.rd_labor_total || 0);
            rdRow['制费小计'] = fmt(row.rd_oh_total || 0);
            rdRow['合计'] = fmt((row.rd_material_total || 0) + (row.rd_labor_total || 0) + (row.rd_oh_total || 0));
            if (hasVal) rows.push(rdRow);
        }
        // 售后中心
        const saleDetail = detailCols.filter(c => c.center === '售后中心');
        if (saleDetail.length) {
            const saleRow = { '项目编码': row.material_code || '', '项目名称': row.material_name || '', '成本中心': '售后中心' };
            let hasVal = false;
            for (const col of saleDetail) {
                const v = row[col.key] || 0;
                saleRow[col.label] = fmt(v);
                if (v !== 0) hasVal = true;
            }
            saleRow['材料小计'] = fmt(row.sale_material || 0);
            saleRow['人工小计'] = fmt(row.sale_labor || 0);
            saleRow['制费小计'] = fmt(row.sale_oh || 0);
            saleRow['合计'] = fmt((row.sale_material || 0) + (row.sale_labor || 0) + (row.sale_oh || 0));
            if (hasVal) rows.push(saleRow);
        }
    }
    return { name: '成本中心明细', data: rows };
}

// --- 工具：写入 Excel（带基础格式化） ---
function writeFormattedWorkbook(sheetDataArray, filePath) {
    const wb = XLSX.utils.book_new();
    for (const { name, data } of sheetDataArray) {
        if (!data || data.length === 0) continue;
        const ws = XLSX.utils.json_to_sheet(data);
        
        // 自动列宽
        const cols = Object.keys(data[0]);
        ws['!cols'] = cols.map(k => {
            const maxLen = Math.max(k.length * 2, ...data.map(r => String(r[k] || '').length));
            return { wch: Math.min(maxLen + 4, 50) };
        });
        
        XLSX.utils.book_append_sheet(wb, ws, name);
    }
    XLSX.writeFile(wb, filePath);
}

// ============ 对外 API ============

/**
 * 生成关账报表（Step 5 调用）
 * @param {string} period - 核算期间，如 '202605'
 * @param {object} pool - mssql connection pool
 * @param {object} columnGroups - INTERMEDIATE_COLUMNS 配置
 * @param {string} baseDir - 项目根目录（用于确定 reports 输出路径）
 * @returns {{success, reports: [{name, file}], count}}
 */
async function generateReports(period, pool, columnGroups, baseDir) {
    const dir = reportsDir(baseDir);
    
    // 查询本期数据用于报表1-3
    const data = await querySummaryData(pool, period, null);  // 全部 period_type
    if (data.length === 0) {
        return { success: false, error: '该期间无汇总数据' };
    }
    
    const currentData = data.filter(r => r.period_type === '本期');
    const reports = [];
    
    // 报表1：成本汇总明细（全量原始数据）
    const r1 = buildDetailReport(data);
    reports.push({ name: r1.name, data: r1.data, file: `成本汇总明细_${period}.xlsx` });
    
    // 报表2：按项目汇总
    const r2 = buildProjectSummary(data);
    reports.push({ name: r2.name, data: r2.data, file: `按项目汇总_${period}.xlsx` });
    
    // 报表3：按成本中心汇总
    const r3 = buildCenterSummary(data);
    reports.push({ name: r3.name, data: r3.data, file: `按成本中心汇总_${period}.xlsx` });
    
    // 报表4：期间对比（期初/本期/累计）
    const compData = await queryPeriodComparison(pool, period);
    const r4 = buildPeriodComparison(compData);
    if (compData.length > 0) {
        reports.push({ name: r4.name, data: r4.data, file: `期间对比_${period}.xlsx` });
    }
    
    // 报表5：成本中心明细（按中心拆解）
    const r5 = await buildCenterDetail(pool, period, columnGroups);
    if (r5.data.length > 0) {
        reports.push({ name: r5.name, data: r5.data, file: `成本中心明细_${period}.xlsx` });
    }
    
    // 写入文件
    for (const r of reports) {
        const fPath = path.join(dir, r.file);
        writeFormattedWorkbook([{ name: r.name, data: r.data }], fPath);
    }
    
    return {
        success: true,
        reports: reports.map(r => ({ name: r.name, file: r.file })),
        count: data.length
    };
}

/**
 * 列出期间可用报表
 */
function listReports(period, baseDir) {
    const dir = reportsDir(baseDir);
    if (!fs.existsSync(dir)) return [];
    const prefix = `_${period}.xlsx`;
    return fs.readdirSync(dir)
        .filter(f => f.endsWith(prefix) && f.endsWith('.xlsx'))
        .map(f => ({ name: f.replace(prefix, '').replace(/_/g, ''), file: f }))
        .sort();
}

/**
 * 获取报表文件完整路径
 */
function getReportPath(filename, baseDir) {
    return path.join(reportsDir(baseDir), filename);
}

/**
 * 清理指定期间的报表文件
 */
function cleanReports(period, baseDir) {
    const dir = reportsDir(baseDir);
    if (!fs.existsSync(dir)) return 0;
    const prefix = `_${period}.xlsx`;
    let count = 0;
    for (const f of fs.readdirSync(dir)) {
        if (f.endsWith(prefix)) {
            fs.unlinkSync(path.join(dir, f));
            count++;
        }
    }
    return count;
}

module.exports = {
    generateReports,
    listReports,
    getReportPath,
    cleanReports,
    querySummaryData,
    queryPeriodComparison,
    getDetailColumns
};
