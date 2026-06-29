/**
 * 导入最新项目信息 - 从 Excel 更新 materials 表
 * 用法: node import_projects.js
 */
const sql = require('mssql');
const cfg = require('./config');
const XLSX = require('xlsx');

async function main() {
    // 1. 读取 Excel
    console.log('📖 读取 Excel...');
    const wb = XLSX.readFile('维护项目信息20260526.xlsx');
    const ws = wb.Sheets[wb.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json(ws);
    console.log(`  共 ${rows.length} 行`);

    // 2. 清洗数据：去除不可见字符（ZWSP等统一清理）
    function clean(str) {
        if (!str) return str;
        return String(str)
            .replace(/\u200B/g, '')   // ZWSP 零宽空格
            .replace(/\u200C/g, '')   // ZWNJ
            .replace(/\u200D/g, '')   // ZWJ
            .replace(/\uFEFF/g, '')   // BOM
            .replace(/\u00A0/g, ' ')  // NBSP
            .replace(/\u2028/g, '')   // 行分隔符
            .replace(/\u2029/g, '')   // 段分隔符
            .replace(/\u200E/g, '')   // LTR
            .replace(/\u200F/g, '')   // RTL
            .trim();
    }

    const projects = rows.map(r => ({
        code: clean(r['项目编号']),
        name: clean(r['项目名称']),
        dept: clean(r['责任部门']) || null,
        status: clean(r['结案状态']) || null,
        start_date: r['开始日期'] ? new Date(r['开始日期']) : null,
        end_date: r['截止日期'] ? new Date(r['截止日期']) : null,
        desc: clean(r['项目描述']) || null,
    }));

    // 检查 code 长度超限的
    const longCodes = projects.filter(p => p.code && p.code.length > 20);
    if (longCodes.length > 0) {
        console.log(`⚠️ 项目编号超过20字符(${longCodes.length}条)，将被截断:`);
        longCodes.slice(0, 5).forEach(p => console.log(`  ${p.code} (${p.code.length}字)`));
    }

    // 3. 连接数据库
    console.log('🔗 连接数据库...');
    await sql.connect({
        server: cfg.db.server,
        user: cfg.db.user,
        password: cfg.db.password,
        database: cfg.db.database,
        options: { trustServerCertificate: true, encrypt: false },
    });

    // 4. 先确保表结构有责任部门等信息（如不存在则加列）
    console.log('🔍 检查表结构...');
    const cols = await sql.query(`SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME='materials'`);
    const colNames = cols.recordset.map(c => c.COLUMN_NAME);
    
    const alterSQLs = [];
    if (!colNames.includes('department')) alterSQLs.push(`ALTER TABLE materials ADD department NVARCHAR(50) NULL`);
    if (!colNames.includes('project_status')) alterSQLs.push(`ALTER TABLE materials ADD project_status NVARCHAR(20) NULL`);
    if (!colNames.includes('start_date')) alterSQLs.push(`ALTER TABLE materials ADD start_date DATE NULL`);
    if (!colNames.includes('end_date')) alterSQLs.push(`ALTER TABLE materials ADD end_date DATE NULL`);
    if (!colNames.includes('description')) alterSQLs.push(`ALTER TABLE materials ADD description NVARCHAR(200) NULL`);
    if (!colNames.includes('updated_at')) alterSQLs.push(`ALTER TABLE materials ADD updated_at DATETIME NULL`);
    
    for (const s of alterSQLs) {
        await sql.query(s);
        console.log(`  ${s}`);
    }

    // 5. 读取现有项目 + 去重
    const existing = await sql.query('SELECT material_code, material_name FROM materials');
    const existMap = {};
    existing.recordset.forEach(r => { existMap[r.material_code] = r.material_name; });
    console.log(`  数据库现有项目: ${existing.recordset.length} 个`);

    // Excel内部去重
    const seenCodes = new Set();
    const projectsDedup = [];
    let dupInExcel = 0;
    projects.forEach(p => {
        if (seenCodes.has(p.code)) {
            dupInExcel++;
            return;
        }
        seenCodes.add(p.code);
        projectsDedup.push(p);
    });
    if (dupInExcel > 0) console.log(`  Excel内部重复: ${dupInExcel} 条（已去重）`);
    console.log(`  去重后有效项目: ${projectsDedup.length} 个`);

    // 6. 分析命名规则
    const namingStats = { BOM: 0, KWP: 0, KWF: 0, digit: 0, other: 0 };
    projectsDedup.forEach(p => {
        const c = p.code;
        if (/^KWP.*(APBOM|AEBOM)$/.test(c)) namingStats.BOM++;
        else if (/^KWP/.test(c)) namingStats.KWP++;
        else if (/^KWF/.test(c)) namingStats.KWF++;
        else if (/^\d+$/.test(c)) namingStats.digit++;
        else namingStats.other++;
    });
    console.log('\n📊 项目命名规则分析:');
    console.log(`  KWPxx-APBOM/AEBOM (BOM类): ${namingStats.BOM}`);
    console.log(`  KWPxx (非BOM类): ${namingStats.KWP}`);
    console.log(`  KWFxx (非BOM类): ${namingStats.KWF}`);
    console.log(`  纯数字编号: ${namingStats.digit}`);
    console.log(`  其他格式: ${namingStats.other}`);

    // 名称规律
    const nameEqCode = projectsDedup.filter(p => p.name === p.code).length;
    console.log(`\n  项目名称==项目编号: ${nameEqCode}/${projectsDedup.length} (${(nameEqCode/projectsDedup.length*100).toFixed(1)}%)`);
    
    const meaningful = projectsDedup.filter(p => p.name !== p.code).slice(0, 10);
    console.log('  有独立名称的样例:');
    meaningful.forEach(p => console.log(`    [${p.code}] → "${p.name}" (${p.dept || '-'})`));

    // 7. 批量导入
    console.log('\n💾 开始更新数据库...');
    let newCount = 0, updateCount = 0, skipCount = 0;

    const transaction = new sql.Transaction();
    await transaction.begin();

    try {
        for (let i = 0; i < projectsDedup.length; i++) {
            const p = projectsDedup[i];
            const code = p.code.length > 20 ? p.code.substring(0, 20) : p.code;
            const name = (p.name || '').length > 50 ? (p.name || '').substring(0, 50) : (p.name || '');

            if (existMap[code] !== undefined) {
                // 更新已有项目
                if (existMap[code] !== name || p.dept || p.status) {
                    await transaction.request()
                        .input('code', sql.VarChar(20), code)
                        .input('name', sql.NVarChar(50), name)
                        .input('dept', sql.NVarChar(50), p.dept)
                        .input('status', sql.NVarChar(20), p.status)
                        .input('start_date', sql.Date, p.start_date)
                        .input('end_date', sql.Date, p.end_date)
                        .input('desc', sql.NVarChar(200), p.desc)
                        .query(`UPDATE materials SET material_name=@name, department=@dept, project_status=@status,
                               start_date=@start_date, end_date=@end_date, description=@desc, updated_at=GETDATE()
                               WHERE material_code=@code`);
                    updateCount++;
                } else {
                    skipCount++;
                }

                // 检查名称是否变化
                if (existMap[code] !== name && name) {
                    console.log(`  ✏️ [${code}] "${existMap[code]}" → "${name}"`);
                }
            } else {
                // 新项目
                await transaction.request()
                    .input('code', sql.VarChar(20), code)
                    .input('name', sql.NVarChar(50), name)
                    .input('dept', sql.NVarChar(50), p.dept)
                    .input('status', sql.NVarChar(20), p.status)
                    .input('start_date', sql.Date, p.start_date)
                    .input('end_date', sql.Date, p.end_date)
                    .input('desc', sql.NVarChar(200), p.desc)
                    .query(`INSERT INTO materials (material_code, material_name, department, project_status,
                           start_date, end_date, description, has_price, created_at, updated_at)
                           VALUES (@code, @name, @dept, @status, @start_date, @end_date, @desc, 0, GETDATE(), GETDATE())`);
                newCount++;
            }

            if ((i + 1) % 200 === 0) {
                console.log(`  进度: ${i + 1}/${projectsDedup.length} (新增${newCount}, 更新${updateCount}, 跳过${skipCount})`);
            }
        }

        await transaction.commit();
        console.log(`\n✅ 导入完成!`);
        console.log(`  新增项目: ${newCount}`);
        console.log(`  更新项目: ${updateCount}`);
        console.log(`  无变化跳过: ${skipCount}`);
        console.log(`  总计: ${newCount + updateCount + skipCount} / ${projectsDedup.length}`);
    } catch (err) {
        await transaction.rollback();
        console.error('❌ 导入失败:', err.message);
        throw err;
    }

    // 8. 验证
    const verify = await sql.query('SELECT COUNT(*) as n FROM materials');
    console.log(`\n📊 验证: materials 表共 ${verify.recordset[0].n} 条记录`);

    // 统计责任部门分布
    const deptStats = await sql.query(`SELECT department, COUNT(*) as cnt FROM materials GROUP BY department ORDER BY cnt DESC`);
    console.log('\n📊 责任部门分布:');
    deptStats.recordset.forEach(r => console.log(`  ${r.department || '(空)'}: ${r.cnt}`));

    await sql.close();
    console.log('\n🎉 项目信息更新完成!');
}

main().catch(err => { console.error(err); process.exit(1); });
