// 从 Excel 导入期初 1,316 条数据到 cost_summary_v2
const sql = require('mssql');
const cfg = require('./config');
const XLSX = require('xlsx');

const EXCEL_FILE = '成本计算表20260522（截止26年4月份）(20260526).xlsx';
const SHEET = '202604 (2)';
const YEAR_MONTH = '202603';

// Excel 列号 → V2 列名
const COL_MAP = [
    [55, 'internal_material'],      // 厂内材料
    [56, 'internal_labor'],         // 厂内人工
    [57, 'internal_oh'],            // 厂内制费
    [58, 'internal_total'],         // 厂内成本合计
    [59, 'sale_material'],          // 售后材料（原厂外材料）
    [60, 'sale_labor'],             // 售后人工
    [61, 'sale_oh'],                // 售后制费
    [63, 'material_grand_total'],   // 材料成本总额
    [64, 'labor_grand_total'],      // 人工成本总额
    [65, 'oh_grand_total'],         // 制造费用总额
    [62, 'sale_total'],             // 售后成本合计（原厂外成本合计）
    [66, 'cost_total'],             // 成本总计
];

async function main() {
    console.log('=== 读取 Excel ===');
    const wb = XLSX.readFile(EXCEL_FILE);
    const ws = wb.Sheets[SHEET];
    const raw = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null });
    console.log(`Sheet ${SHEET}: ${raw.length} 行`);

    // 解析数据行（从第4行开始）
    const rows = [];
    for (let i = 4; i < raw.length; i++) {
        const code = raw[i][0];
        if (!code) break;
        const row = { code: String(code).trim() };
        for (const [colIdx, colName] of COL_MAP) {
            const v = raw[i][colIdx];
            row[colName] = (v != null) ? parseFloat(v) : 0;
        }
        rows.push(row);
    }
    console.log(`解析到 ${rows.length} 条期初数据`);

    // 连接数据库
    console.log('\n=== 连接数据库 ===');
    const dbCfg = { ...cfg.db, options: { trustServerCertificate: true } };
    await sql.connect(dbCfg);

    // 查 materials 获取物料名称
    const matResult = await sql.query`SELECT material_code, material_name FROM materials`;
    const nameMap = {};
    matResult.recordset.forEach(r => { nameMap[r.material_code] = r.material_name || ''; });
    console.log(`从 materials 表获取到 ${Object.keys(nameMap).length} 个物料名称`);

    // 批量插入（参数化 INSERT，分批提交）
    console.log('\n=== 批量插入 ===');
    const colList = COL_MAP.map(([, cn]) => cn);
    const allCols = ['year_month', 'period_type', 'material_code', 'material_name', ...colList];
    const placeholders = allCols.map((_, i) => `@p${i}`).join(', ');

    let inserted = 0;
    let noName = 0;
    const BATCH = 100;

    for (let start = 0; start < rows.length; start += BATCH) {
        const batch = rows.slice(start, start + BATCH);
        const tx = new sql.Transaction();
        await tx.begin();

        try {
            for (const r of batch) {
                const name = nameMap[r.code] || '';
                if (!name) noName++;

                const req = new sql.Request(tx);
                req.input('p0', sql.VarChar(6), YEAR_MONTH);
                req.input('p1', sql.VarChar(10), '期初');
                req.input('p2', sql.VarChar(50), r.code);
                req.input('p3', sql.NVarChar(200), name);
                for (let j = 0; j < colList.length; j++) {
                    req.input(`p${4 + j}`, sql.Decimal(18, 2), r[colList[j]]);
                }
                await req.query(`INSERT INTO cost_summary_v2 (${allCols.join(', ')}) VALUES (${placeholders})`);
                inserted++;
            }
            await tx.commit();
        } catch (e) {
            await tx.rollback();
            throw e;
        }
        console.log(`  已插入 ${inserted}/${rows.length}`);
    }

    console.log(`\n=== 完成 ===`);
    console.log(`总计插入: ${inserted} 条`);
    console.log(`无名称: ${noName} 条`);

    // 验证汇总
    const verify = await sql.query(`
        SELECT COUNT(*) as cnt,
            SUM(internal_material) as im, SUM(internal_labor) as il, SUM(internal_oh) as io,
            SUM(internal_total) as it,
            SUM(sale_material) as sm, SUM(sale_labor) as sl, SUM(sale_oh) as so,
            SUM(sale_total) as st,
            SUM(material_grand_total) as mgt, SUM(labor_grand_total) as lgt,
            SUM(oh_grand_total) as ogt, SUM(cost_total) as ct
        FROM cost_summary_v2 WHERE period_type = '期初'`);
    const d = verify.recordset[0];
    console.log('\n=== 验证汇总 ===');
    console.log(`行数: ${d.cnt}`);
    console.log(`内部材料: ${d.im?.toFixed(2)}, 内部人工: ${d.il?.toFixed(2)}, 内部制费: ${d.io?.toFixed(2)}, 内部合计: ${d.it?.toFixed(2)}`);
    console.log(`售后材料: ${d.sm?.toFixed(2)}, 售后人工: ${d.sl?.toFixed(2)}, 售后制费: ${d.so?.toFixed(2)}, 售后合计: ${d.st?.toFixed(2)}`);
    console.log(`材料总额: ${d.mgt?.toFixed(2)}, 人工总额: ${d.lgt?.toFixed(2)}, 制费总额: ${d.ogt?.toFixed(2)}`);
    console.log(`成本总计: ${d.ct?.toFixed(2)}`);

    await sql.close();
}

main().catch(e => { console.error(e); process.exit(1); });
