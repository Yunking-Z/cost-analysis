/**
 * 标准表 Schema 初始化脚本
 * 录入已知的 3 张标准表列定义 + 模块元数据
 * 运行方式：node engine/init-standard-schemas.js
 *
 * 模块分类：
 *   - 材料费用: 01-领退料明细表, 02-入库明细表, 03-其他出库表
 *   - 人工费用: (暂无标准表)
 *   - 制造费用: (暂无标准表)
 */

const sql = require('mssql');
const cfg = require('../config');
const schemaManager = require('./schema-manager');

// ===== 01-领退料（核心源表）38列（已按实际ERP导出版本对齐） =====
const SCHEMA_REQUISITION = {
    table_name: 'standard_requisition',
    columns: [
        { column_name: '仓库', column_type: 'NVARCHAR', is_required: true, display_order: 1 },
        { column_name: '单据日期', column_type: 'DATE', is_required: false, display_order: 2 },
        { column_name: '领退料单单号', column_type: 'NVARCHAR', is_required: true, display_order: 3, description: '领退料单号' },
        { column_name: '领退料日期', column_type: 'DATE', is_required: false, display_order: 4 },
        { column_name: '工作中心', column_type: 'NVARCHAR', is_required: false, display_order: 5 },
        { column_name: '领/退料', column_type: 'NVARCHAR', is_required: true, display_order: 6, description: '领料出库单/退料入库单' },
        { column_name: '领料部门名称', column_type: 'NVARCHAR', is_required: false, display_order: 7, description: '→ 成本中心映射键：生产部/研发部/客服部' },
        { column_name: '分类编号', column_type: 'NVARCHAR', is_required: false, display_order: 8 },
        { column_name: '材料品号', column_type: 'NVARCHAR', is_required: true, display_order: 9, description: '物料唯一标识' },
        { column_name: '材料品名', column_type: 'NVARCHAR', is_required: true, display_order: 10 },
        { column_name: '领退料数量', column_type: 'FLOAT', is_required: true, display_order: 11, validation_rule: '!=0' },
        { column_name: '材料规格', column_type: 'NVARCHAR', is_required: false, display_order: 12 },
        { column_name: '工单工作中心', column_type: 'NVARCHAR', is_required: false, display_order: 13 },
        { column_name: '库位', column_type: 'NVARCHAR', is_required: false, display_order: 14 },
        { column_name: '批号', column_type: 'NVARCHAR', is_required: false, display_order: 15 },
        { column_name: '批号说明', column_type: 'NVARCHAR', is_required: false, display_order: 16 },
        { column_name: '库位编号', column_type: 'NVARCHAR', is_required: false, display_order: 17 },
        { column_name: '供应商编号', column_type: 'NVARCHAR', is_required: false, display_order: 18 },
        { column_name: '工作中心编号', column_type: 'NVARCHAR', is_required: false, display_order: 19 },
        { column_name: '仓库编号', column_type: 'NVARCHAR', is_required: false, display_order: 20 },
        { column_name: '供应商简称', column_type: 'NVARCHAR', is_required: false, display_order: 21 },
        { column_name: '工单供应商', column_type: 'NVARCHAR', is_required: false, display_order: 22 },
        { column_name: '领料说明', column_type: 'NVARCHAR', is_required: false, display_order: 23 },
        { column_name: '项目编号', column_type: 'NVARCHAR', is_required: true, display_order: 24, description: '→ 关联 materials.project_code' },
        { column_name: '项目名称', column_type: 'NVARCHAR', is_required: false, display_order: 25 },
        { column_name: '领退料库存数量', column_type: 'FLOAT', is_required: false, display_order: 26 },
        { column_name: '小数位数', column_type: 'INT', is_required: false, display_order: 27 },
        { column_name: '单位', column_type: 'NVARCHAR', is_required: false, display_order: 28, description: 'PCS/EA等' },
        { column_name: '单位成本', column_type: 'FLOAT', is_required: true, display_order: 29, description: '含税单位成本' },
        { column_name: '成本金额', column_type: 'FLOAT', is_required: true, display_order: 30, description: '= 数量 × 单位成本' },
        { column_name: '备注', column_type: 'NVARCHAR', is_required: false, display_order: 31 },
        { column_name: '工单单号', column_type: 'NVARCHAR', is_required: true, display_order: 32, description: '生产工单号' },
        { column_name: '品号', column_type: 'NVARCHAR', is_required: true, display_order: 33, description: '产成品半成品品号' },
        { column_name: '品名', column_type: 'NVARCHAR', is_required: true, display_order: 34 },
        { column_name: '品号描述', column_type: 'NVARCHAR', is_required: false, display_order: 35 },
        { column_name: '领料类型', column_type: 'NVARCHAR', is_required: false, display_order: 36, description: '工单料件/非工单料件' },
        { column_name: '序号', column_type: 'INT', is_required: false, display_order: 37 },
        { column_name: '工单名称', column_type: 'NVARCHAR', is_required: false, display_order: 38 },
    ]
};

// ===== 02-入库明细（ERP 对账表）7列 =====
const SCHEMA_INBOUND = {
    table_name: 'standard_inbound',
    columns: [
        { column_name: '单号', column_type: 'NVARCHAR', is_required: true, display_order: 1, description: '入库单号' },
        { column_name: '系统侧金额', column_type: 'FLOAT', is_required: true, display_order: 2, description: '系统侧成本金额' },
        { column_name: 'ERP侧金额', column_type: 'FLOAT', is_required: true, display_order: 3, description: 'ERP侧成本金额' },
        { column_name: '差异', column_type: 'FLOAT', is_required: false, display_order: 4, description: '系统侧 - ERP侧' },
        { column_name: '入库日期', column_type: 'DATE', is_required: false, display_order: 5 },
        { column_name: '入库类型', column_type: 'NVARCHAR', is_required: false, display_order: 6, description: '采购入库/委外入库' },
        { column_name: '备注', column_type: 'NVARCHAR', is_required: false, display_order: 7 },
    ]
};

// ===== 03-出库明细（ERP 对账表）2列 =====
const SCHEMA_OUTBOUND = {
    table_name: 'standard_outbound',
    columns: [
        { column_name: '单号', column_type: 'NVARCHAR', is_required: true, display_order: 1, description: '出库单号' },
        { column_name: '成本金额', column_type: 'FLOAT', is_required: true, display_order: 2, description: 'ERP 出库成本金额' },
        { column_name: '出库类型', column_type: 'NVARCHAR', is_required: false, display_order: 3, description: '生产领料/委外出库' },
        { column_name: '出库日期', column_type: 'DATE', is_required: false, display_order: 4 },
        { column_name: '备注', column_type: 'NVARCHAR', is_required: false, display_order: 5 },
    ]
};

async function main() {
    console.log('[InitSchemas] 开始初始化标准表 Schema...');

    try {
        const pool = await sql.connect({
            server: cfg.db.server,
            user: cfg.db.user,
            password: cfg.db.password,
            database: cfg.db.database,
            options: { trustServerCertificate: true, encrypt: false },
            connectionTimeout: 10000,
            requestTimeout: 30000,
        });

        // 确保表存在
        await schemaManager.ensureTables(pool);
        console.log('[InitSchemas] 引擎数据表已确认');

        // 录入3张标准表定义
        const schemas = [
            { name: '领退料', config: SCHEMA_REQUISITION },
            { name: '入库明细', config: SCHEMA_INBOUND },
            { name: '出库明细', config: SCHEMA_OUTBOUND },
        ];

        for (const s of schemas) {
            const result = await schemaManager.saveSchema(pool, s.config.table_name, s.config.columns);
            console.log(`[InitSchemas] ✅ ${s.name} (${s.config.table_name}): ${result.column_count} 列`);
        }

        // 验证
        const tables = await schemaManager.listTables(pool);
        console.log(`\n[InitSchemas] ☑️  当前已定义 ${tables.length} 张标准表:`);
        tables.forEach(t => {
            console.log(`  - ${t.table_name}: ${t.column_count} 列 (${t.required_count} 必填)`);
        });

        // 录入标准表元数据（模块分类 + 中文名称）
        console.log('\n[InitSchemas] 录入标准表元数据...');
        const tableMetas = [
            { table_name: 'standard_requisition', display_name: '01-领退料明细表',   module: '材料费用', module_order: 1, table_order: 1, description: '领退料单据明细，核心材料成本源表' },
            { table_name: 'standard_inbound',      display_name: '02-入库明细表',     module: '材料费用', module_order: 1, table_order: 2, description: 'ERP入库对账明细' },
            { table_name: 'standard_outbound',     display_name: '03-其他出库表',     module: '材料费用', module_order: 1, table_order: 3, description: 'ERP出库对账明细' },
        ];
        for (const m of tableMetas) {
            await schemaManager.saveTableMeta(pool, m);
            console.log(`[InitSchemas] ✅ ${m.display_name} → ${m.module}`);
        }

        await pool.close();
        console.log('\n[InitSchemas] 🎉 初始化完成！');
    } catch (err) {
        console.error('[InitSchemas] ❌ 初始化失败:', err.message);
        process.exit(1);
    }
}

main();
