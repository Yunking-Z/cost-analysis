/**
 * Step D-3: 校验管线测试
 * 为领退料/入库/出库三张表构造含故意错误的测试数据，验证所有规则生效
 */
const sql = require('mssql');
const cfg = require('../config');
const { validate } = require('../engine/validator');

// ===== 测试数据：故意放置各类错误 =====
const TEST_DATA = {
    standard_requisition: {
        // 模拟领退料 Excel 行（第1行表头，后续为数据行）
        rows: [
            // 干净行 — 应通过
            { 仓库: '主仓库', 单据日期: '2026-04-15', 领退料单单号: 'LL20260401', 领退料日期: '2026-04-15',
              '领/退料': '领料', 材料品号: 'MAT001', 材料品名: '硅片', 领退料数量: 100,
              项目编号: 'KWP25001', 单位成本: 5.5, 成本金额: 550, 工单单号: 'GD20260401',
              品号: 'CP001', 品名: '组件A' },
            // 错误行 1: 缺少必填领退料日期
            { 仓库: '主仓库', 单据日期: '2026-04-15', 领退料单单号: 'LL20260402', 领退料日期: '',
              '领/退料': '领料', 材料品号: 'MAT002', 材料品名: '玻璃', 领退料数量: 50,
              项目编号: 'KWF25001', 单位成本: 20, 成本金额: 1000, 工单单号: 'GD20260402',
              品号: 'CP002', 品名: '面板B' },
            // 错误行 2: 单位成本为0（违反>0规则）
            { 仓库: '主仓库', 单据日期: '2026-04-15', 领退料单单号: 'LL20260403', 领退料日期: '2026-04-15',
              '领/退料': '退料', 材料品号: 'MAT003', 材料品名: '边框', 领退料数量: 5,
              项目编号: 'KWT24001', 单位成本: 0, 成本金额: 0, 工单单号: 'GD20260403',
              品号: 'CP003', 品名: '涂布C' },
            // 错误行 3: 项目编号格式错误（XYZ不是有效前缀）
            { 仓库: '主仓库', 单据日期: '2026-04-15', 领退料单单号: 'LL20260404', 领退料日期: '2026-04-15',
              '领/退料': '领料', 材料品号: 'MAT004', 材料品名: '接线盒', 领退料数量: 200,
              项目编号: 'XYZ25001', 单位成本: 3, 成本金额: 600, 工单单号: 'GD20260404',
              品号: 'CP004', 品名: '组件D' },
            // 错误行 4: 领退料数量=0（违反!=0规则）
            { 仓库: '主仓库', 单据日期: '2026-04-15', 领退料单单号: 'LL20260405', 领退料日期: '2026-04-15',
              '领/退料': '领料', 材料品号: 'MAT005', 材料品名: '密封胶', 领退料数量: 0,
              项目编号: 'KWS25001', 单位成本: 8, 成本金额: 0, 工单单号: 'GD20260405',
              品号: 'CP005', 品名: '半导体E' },
            // 错误行 5: 成本金额为负数（违反>0规则）
            { 仓库: '主仓库', 单据日期: '2026-04-15', 领退料单单号: 'LL20260406', 领退料日期: '2026-04-15',
              '领/退料': '领料', 材料品号: 'MAT006', 材料品名: '电缆', 领退料数量: 30,
              项目编号: 'KWP25002', 单位成本: -10, 成本金额: -300, 工单单号: 'GD20260406',
              品号: 'CP006', 品名: '光伏F' },
        ]
    },
    standard_inbound: {
        rows: [
            // 干净行
            { 单号: 'RK20260401', 单据日期: '2026-04-10', 交易日期: '2026-04-10',
              成本金额: 5000, 单位成本: 100, 业务数量: 50 },
            // 错误: 成本金额为负
            { 单号: 'RK20260402', 单据日期: '2026-04-11', 交易日期: '2026-04-11',
              成本金额: -200, 单位成本: 50, 业务数量: 10 },
            // 错误: 业务数量=0
            { 单号: 'RK20260403', 单据日期: '2026-04-12', 交易日期: '2026-04-12',
              成本金额: 3000, 单位成本: 150, 业务数量: 0 },
        ]
    },
    standard_outbound: {
        rows: [
            // 干净行
            { 单号: 'CK20260401', 单据日期: '2026-04-10', 交易日期: '2026-04-10',
              成本金额: 2000 },
            // 错误: 成本金额=0
            { 单号: 'CK20260402', 单据日期: '2026-04-11', 交易日期: '2026-04-11',
              成本金额: 0 },
            // 错误: 成本金额为负
            { 单号: 'CK20260403', 单据日期: '2026-04-12', 交易日期: '2026-04-12',
              成本金额: -500 },
        ]
    }
};

async function main() {
    console.log('🧪 Step D-3: 校验管线测试\n');
    console.log('='.repeat(60));

    const pool = await sql.connect({
        server: cfg.db.server, user: cfg.db.user, password: cfg.db.password,
        database: cfg.db.database,
        options: { trustServerCertificate: true, encrypt: false },
        connectionTimeout: 10000, requestTimeout: 30000,
    });

    let totalRows = 0, totalErrors = 0, totalBlocks = 0, totalWarns = 0, passedRows = 0;

    for (const [tableName, testData] of Object.entries(TEST_DATA)) {
        // 从 DB 获取当前 schema
        const r = new sql.Request(pool);
        r.input('t', sql.NVarChar(100), tableName);
        const schema = await r.query(`
            SELECT * FROM standard_table_schema
            WHERE table_name = @t ORDER BY display_order
        `);
        if (schema.recordset.length === 0) {
            console.log(`\n⚠️  ${tableName}: 无 schema 定义，跳过`);
            continue;
        }

        const result = validate(schema.recordset, testData.rows, { validCodes: [] });

        console.log(`\n📋 ${tableName}`);
        console.log(`   规则: ${schema.recordset.filter(c => c.is_required || c.validation_rule).length} 条`);
        console.log(`   测试: ${testData.rows.length} 行 → ✅${result.summary.valid_rows} 通过  ❌${result.summary.error_rows} 出错`);
        console.log(`   分级: 🔴${result.summary.block_count}阻断  🟠${result.summary.warn_count}警告  🟡${result.summary.info_count}提示`);

        if (result.errors.length > 0) {
            console.log('   ── 错误明细 ──');
            for (const e of result.errors) {
                const icon = e.level === 'block' ? '🔴' : e.level === 'warn' ? '🟠' : '🟡';
                console.log(`   ${icon} 行${e.row}「${e.column}」${e.message}`);
            }
        }

        totalRows += testData.rows.length;
        totalErrors += result.errors.length;
        totalBlocks += result.summary.block_count;
        totalWarns += result.summary.warn_count;
        passedRows += result.summary.valid_rows;
    }

    console.log('\n' + '='.repeat(60));
    console.log('📊 汇总');
    console.log(`   测试行数: ${totalRows} | 通过: ${passedRows} | 出错: ${totalRows - passedRows}`);
    console.log(`   总错误: ${totalErrors} (🔴${totalBlocks}阻断 🟠${totalWarns}警告)`);
    console.log(`   判定: ${totalBlocks > 0 ? '❌ 校验拦截 — 阻止入库' : '✅ 全部通过'}`);

    await pool.close();
    console.log('\n🎉 校验管线测试完成！');
}

main().catch(e => { console.error('❌', e.message); process.exit(1); });
