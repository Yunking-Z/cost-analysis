/**
 * Step D 脚本：为 3 张标准表配置首批数据校验规则
 * 运行方式：node engine/seed-validation-rules.js
 */
const sql = require('mssql');
const cfg = require('../config');

// ===== 规则定义 =====
const RULES = {
    standard_requisition: [
        // 必填列设置
        { column_name: '领退料日期', is_required: 1 },
        // 数值必须 >0
        { column_name: '单位成本', validation_rule: '>0', description: '含税单位成本必须大于0' },
        { column_name: '成本金额', validation_rule: '>0', description: '成本金额 = 数量 × 单位成本' },
        { column_name: '领退料数量', validation_rule: '!=0', description: '数量不能为0' },
        // 项目编码格式：KWP/KWF/KWT 等前缀 + 数字
        { column_name: '项目编号', validation_rule: '/^(KWP|KWF|KWT|KWS|KWM|KT|KHF)\\d/', description: '项目编号须以有效前缀开头' },
    ],
    standard_inbound: [
        { column_name: '系统侧金额', validation_rule: '>=0', description: '金额不能为负' },
        { column_name: 'ERP侧金额', validation_rule: '>=0', description: '金额不能为负' },
    ],
    standard_outbound: [
        { column_name: '成本金额', validation_rule: '>0', description: '出库成本金额必须大于0' },
    ],
};

async function main() {
    console.log('[Step D] 配置首批数据校验规则...\n');

    const pool = await sql.connect({
        server: cfg.db.server,
        user: cfg.db.user,
        password: cfg.db.password,
        database: cfg.db.database,
        options: { trustServerCertificate: true, encrypt: false },
        connectionTimeout: 15000,
        requestTimeout: 30000,
    });

    let totalUpdated = 0;
    for (const [tableName, rules] of Object.entries(RULES)) {
        console.log(`  📋 ${tableName}:`);
        for (const rule of rules) {
            const r = new sql.Request(pool);
            r.input('table', sql.NVarChar(100), tableName);
            r.input('col', sql.NVarChar(100), rule.column_name);

            // 构建 SET 子句
            const sets = [];
            if (rule.is_required !== undefined) {
                r.input('req', sql.Bit, rule.is_required);
                sets.push('is_required = @req');
            }
            if (rule.validation_rule !== undefined) {
                r.input('val', sql.NVarChar(500), rule.validation_rule);
                sets.push('validation_rule = @val');
            }
            if (rule.description !== undefined) {
                r.input('desc', sql.NVarChar(200), rule.description);
                sets.push('description = @desc');
            }

            if (sets.length === 0) continue;

            const result = await r.query(`
                UPDATE standard_table_schema
                SET ${sets.join(', ')}
                WHERE table_name = @table AND column_name = @col
            `);
            const status = result.rowsAffected[0] > 0 ? '✅' : '⚠️ 未找到';
            console.log(`      ${status} ${rule.column_name}: ${rule.validation_rule || '必填=' + rule.is_required}`);
            totalUpdated += result.rowsAffected[0];
        }
        console.log('');
    }

    // 验证结果
    console.log('='.repeat(55));
    console.log('验证当前规则配置：\n');
    const verify = new sql.Request(pool);
    const allRules = await verify.query(`
        SELECT table_name, column_name, is_required, validation_rule, description
        FROM standard_table_schema
        WHERE is_required = 1 OR validation_rule IS NOT NULL
        ORDER BY table_name, display_order
    `);

    const byTable = {};
    for (const row of allRules.recordset) {
        byTable[row.table_name] = byTable[row.table_name] || [];
        byTable[row.table_name].push(row);
    }

    for (const [table, rules] of Object.entries(byTable)) {
        console.log(`📊 ${table} (${rules.length} 条规则):`);
        for (const r of rules) {
            const flags = [];
            if (r.is_required) flags.push('必填');
            if (r.validation_rule) flags.push(`规则:${r.validation_rule}`);
            console.log(`   ${flags.join(' | ')} → ${r.column_name}${r.description ? ' — ' + r.description : ''}`);
        }
        console.log('');
    }

    const total = allRules.recordset.length;
    console.log(`\n🎉 共 ${total} 条规则生效 (${totalUpdated} 条本次更新)`);
    await pool.close();
}

main().catch(err => {
    console.error('❌', err.message);
    process.exit(1);
});
