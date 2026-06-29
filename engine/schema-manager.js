/**
 * 标准表 Schema 管理模块
 * 负责标准表元数据（列定义）的 CRUD 操作
 * 对应数据库表：standard_table_schema
 */

const sql = require('mssql');

/**
 * 确保引擎相关表存在（首次初始化）
 */
async function ensureTables(pool) {
    const r = new sql.Request(pool);

    // 1. 标准表元数据
    await r.query(`
        IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='standard_table_schema' AND xtype='U')
        CREATE TABLE standard_table_schema (
            id INT IDENTITY PRIMARY KEY,
            table_name NVARCHAR(100) NOT NULL,
            column_name NVARCHAR(100) NOT NULL,
            column_type NVARCHAR(50) DEFAULT 'NVARCHAR',
            is_required BIT DEFAULT 0,
            validation_rule NVARCHAR(500) NULL,
            display_order INT DEFAULT 0,
            description NVARCHAR(200) NULL,
            UNIQUE(table_name, column_name)
        )
    `);

    // 2. 引擎执行日志
    await r.query(`
        IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='engine_execution_log' AND xtype='U')
        CREATE TABLE engine_execution_log (
            id INT IDENTITY PRIMARY KEY,
            period VARCHAR(6) NOT NULL,
            step INT NOT NULL,
            status VARCHAR(20) NOT NULL DEFAULT 'RUNNING',
            started_at DATETIME DEFAULT GETDATE(),
            completed_at DATETIME NULL,
            operator NVARCHAR(50) NULL,
            summary NVARCHAR(MAX) NULL,
            error_detail NVARCHAR(MAX) NULL,
            created_at DATETIME DEFAULT GETDATE()
        )
    `);

    // 3. 期间状态
    await r.query(`
        IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='period_status' AND xtype='U')
        CREATE TABLE period_status (
            period VARCHAR(6) PRIMARY KEY,
            current_step INT DEFAULT 0,
            status VARCHAR(20) DEFAULT 'IDLE',
            locked_by NVARCHAR(50) NULL,
            locked_at DATETIME NULL,
            created_at DATETIME DEFAULT GETDATE(),
            updated_at DATETIME DEFAULT GETDATE()
        )
    `);

    // 4. 标准表导入数据存储（通用表，JSON 列存明细）
    await r.query(`
        IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='standard_import_data' AND xtype='U')
        CREATE TABLE standard_import_data (
            id INT IDENTITY PRIMARY KEY,
            period VARCHAR(6) NOT NULL,
            table_name NVARCHAR(100) NOT NULL,
            file_name NVARCHAR(500) NULL,
            row_count INT DEFAULT 0,
            status VARCHAR(20) DEFAULT 'IMPORTED',
            data_json NVARCHAR(MAX) NULL,
            import_version INT DEFAULT 1,
            imported_at DATETIME DEFAULT GETDATE(),
            validated_at DATETIME NULL,
            validation_summary NVARCHAR(MAX) NULL
        )
    `);

    // 5. 标准表元数据（模块分类 + 中文名称 + 状态追踪）
    await r.query(`
        IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='standard_tables' AND xtype='U')
        CREATE TABLE standard_tables (
            id INT IDENTITY PRIMARY KEY,
            table_name NVARCHAR(100) NOT NULL UNIQUE,
            display_name NVARCHAR(100) NOT NULL,
            module NVARCHAR(50) NOT NULL,
            module_order INT DEFAULT 0,
            table_order INT DEFAULT 0,
            description NVARCHAR(500) NULL,
            status VARCHAR(20) DEFAULT 'NOT_IMPORTED',
            created_at DATETIME DEFAULT GETDATE(),
            updated_at DATETIME DEFAULT GETDATE()
        )
    `);

    console.log('[SchemaManager] 引擎数据表初始化完成');
}

/**
 * 获取某张标准表的列定义
 * @param {sql.ConnectionPool} pool
 * @param {string} tableName 标准表名称
 * @returns {Array} 列定义数组
 */
async function getSchema(pool, tableName) {
    const r = new sql.Request(pool);
    r.input('table', sql.NVarChar(100), tableName);
    const result = await r.query(`
        SELECT s.id, s.table_name, s.column_name, s.column_type, s.is_required,
               s.validation_rule, s.display_order, s.description,
               ISNULL(cr.include_in_calc, 1) as include_in_calc
        FROM standard_table_schema s
        LEFT JOIN standard_column_rules cr
            ON s.table_name = cr.table_name AND s.column_name = cr.column_name
        WHERE s.table_name = @table
        ORDER BY s.display_order, s.id
    `);
    return result.recordset;
}

/**
 * 获取所有已定义的标准表清单
 */
async function listTables(pool) {
    const r = new sql.Request(pool);
    const result = await r.query(`
        SELECT DISTINCT table_name,
               COUNT(*) as column_count,
               SUM(CASE WHEN is_required=1 THEN 1 ELSE 0 END) as required_count
        FROM standard_table_schema
        GROUP BY table_name
        ORDER BY table_name
    `);
    return result.recordset;
}

/**
 * 保存某张标准表的列定义（先删后插）
 * @param {sql.ConnectionPool} pool
 * @param {string} tableName
 * @param {Array} columns [{column_name, column_type, is_required, validation_rule, display_order, description}]
 */
async function saveSchema(pool, tableName, columns) {
    const r = new sql.Request(pool);

    // 先删除旧定义
    r.input('table', sql.NVarChar(100), tableName);
    await r.query('DELETE FROM standard_table_schema WHERE table_name = @table');

    // 批量插入新定义
    for (const col of columns) {
        const r2 = new sql.Request(pool);
        r2.input('table', sql.NVarChar(100), tableName);
        r2.input('col_name', sql.NVarChar(100), col.column_name);
        r2.input('col_type', sql.NVarChar(50), col.column_type || 'NVARCHAR');
        r2.input('required', sql.Bit, col.is_required ? 1 : 0);
        r2.input('rule', sql.NVarChar(500), col.validation_rule || null);
        r2.input('order', sql.Int, col.display_order || 0);
        r2.input('desc', sql.NVarChar(200), col.description || null);
        await r2.query(`
            INSERT INTO standard_table_schema (table_name, column_name, column_type, is_required, validation_rule, display_order, description)
            VALUES (@table, @col_name, @col_type, @required, @rule, @order, @desc)
        `);
    }

    return { table_name: tableName, column_count: columns.length };
}

/**
 * 删除某张标准表的全部列定义
 */
async function deleteSchema(pool, tableName) {
    const r = new sql.Request(pool);
    r.input('table', sql.NVarChar(100), tableName);
    await r.query('DELETE FROM standard_table_schema WHERE table_name = @table');
    return { deleted: true, table_name: tableName };
}

/**
 * 获取期间状态
 */
async function getPeriodStatus(pool, period) {
    const r = new sql.Request(pool);
    r.input('p', sql.VarChar(6), period);
    const result = await r.query('SELECT * FROM period_status WHERE period = @p');
    if (result.recordset.length === 0) {
        // 初始化期间状态
        await r.query(`
            INSERT INTO period_status (period, current_step, status) VALUES (@p, 0, 'IDLE')
        `);
        return { period, current_step: 0, status: 'IDLE' };
    }
    return result.recordset[0];
}

/**
 * 更新期间状态
 */
async function updatePeriodStatus(pool, period, step, status) {
    const r = new sql.Request(pool);
    r.input('p', sql.VarChar(6), period);
    r.input('step', sql.Int, step);
    r.input('status', sql.VarChar(20), status);
    await r.query(`
        MERGE period_status AS target
        USING (SELECT @p as period) AS source
        ON target.period = source.period
        WHEN MATCHED THEN UPDATE SET current_step = @step, status = @status, updated_at = GETDATE()
        WHEN NOT MATCHED THEN INSERT (period, current_step, status) VALUES (@p, @step, @status);
    `);
}

/**
 * 获取所有标准表的元数据（含模块分类 + 显示名称 + 导入状态）
 * @param {sql.ConnectionPool} pool
 * @param {string} period 核算期间（用于关联最新导入记录）
 */
async function listTablesWithMeta(pool, period) {
    const r = new sql.Request(pool);
    r.input('period', sql.VarChar(6), period || '202604');
    const result = await r.query(`
        SELECT
            t.id, t.table_name, t.display_name, t.module,
            t.module_order, t.table_order, t.description,
            t.status AS table_status,
            s.column_count,
            s.required_count,
            i.id AS latest_import_id,
            i.file_name, i.row_count, i.status AS import_status,
            i.import_version, i.imported_at, i.validated_at,
            i.validation_summary
        FROM standard_tables t
        LEFT JOIN (
            SELECT table_name,
                   COUNT(*) as column_count,
                   SUM(CASE WHEN is_required=1 THEN 1 ELSE 0 END) as required_count
            FROM standard_table_schema
            GROUP BY table_name
        ) s ON t.table_name = s.table_name
        OUTER APPLY (
            SELECT TOP 1 *
            FROM standard_import_data
            WHERE table_name = t.table_name AND period = @period
            ORDER BY imported_at DESC
        ) i
        ORDER BY t.module_order, t.table_order, t.id
    `);
    return result.recordset;
}

/**
 * 获取单张标准表元数据
 */
async function getTableMeta(pool, tableName) {
    const r = new sql.Request(pool);
    r.input('table', sql.NVarChar(100), tableName);
    const result = await r.query(`
        SELECT * FROM standard_tables WHERE table_name = @table
    `);
    return result.recordset[0] || null;
}

/**
 * 更新标准表的状态（NOT_IMPORTED → UPLOADED → VALIDATING → PASSED/FAILED/WARNING → CLEANED → LOCKED）
 */
async function updateTableStatus(pool, tableName, newStatus) {
    const r = new sql.Request(pool);
    r.input('table', sql.NVarChar(100), tableName);
    r.input('status', sql.VarChar(20), newStatus);

    // 如果表不在 standard_tables 中则先插入基础记录
    const meta = await getTableMeta(pool, tableName);
    if (!meta) {
        const schemaList = await listTables(pool);
        const schemaInfo = schemaList.find(s => s.table_name === tableName);
        const r2 = new sql.Request(pool);
        r2.input('table', sql.NVarChar(100), tableName);
        r2.input('display', sql.NVarChar(100), tableName); // fallback
        r2.input('module', sql.NVarChar(50), '材料费用');
        r2.input('status', sql.VarChar(20), newStatus);
        await r2.query(`
            INSERT INTO standard_tables (table_name, display_name, module, status)
            VALUES (@table, @display, @module, @status)
        `);
    } else {
        await r.query(`
            UPDATE standard_tables SET status = @status, updated_at = GETDATE()
            WHERE table_name = @table
        `);
    }

    return { table_name: tableName, status: newStatus };
}

/**
 * 解除标准表锁定（LOCKED → NOT_IMPORTED，允许重新导入）
 * @param {sql.ConnectionPool} pool
 * @param {string} tableName 标准表名称
 */
async function unlockTable(pool, tableName) {
    const r = new sql.Request(pool);
    r.input('table', sql.NVarChar(100), tableName);
    r.input('status', sql.VarChar(20), 'NOT_IMPORTED');

    const meta = await getTableMeta(pool, tableName);
    if (!meta) throw new Error(`表 ${tableName} 不存在`);
    if (meta.status !== 'LOCKED') {
        throw new Error(`仅已锁定（LOCKED）的表可以解锁，当前状态：${meta.status}`);
    }

    await r.query(`
        UPDATE standard_tables SET status = @status, updated_at = GETDATE()
        WHERE table_name = @table
    `);

    return { table_name: tableName, status: 'NOT_IMPORTED' };
}

/**
 * 保存/更新标准表元数据
 */
async function saveTableMeta(pool, meta) {
    const r = new sql.Request(pool);
    r.input('table', sql.NVarChar(100), meta.table_name);
    r.input('display', sql.NVarChar(100), meta.display_name);
    r.input('module', sql.NVarChar(50), meta.module);
    r.input('m_order', sql.Int, meta.module_order || 0);
    r.input('t_order', sql.Int, meta.table_order || 0);
    r.input('desc', sql.NVarChar(500), meta.description || null);
    r.input('status', sql.VarChar(20), meta.status || 'NOT_IMPORTED');

    await r.query(`
        MERGE standard_tables AS target
        USING (SELECT @table AS table_name) AS source
        ON target.table_name = source.table_name
        WHEN MATCHED THEN UPDATE SET
            display_name = @display, module = @module,
            module_order = @m_order, table_order = @t_order,
            description = @desc, status = @status, updated_at = GETDATE()
        WHEN NOT MATCHED THEN INSERT
            (table_name, display_name, module, module_order, table_order, description, status)
            VALUES (@table, @display, @module, @m_order, @t_order, @desc, @status);
    `);

    return meta;
}


/**
 * 获取所有已定义的标准表清单（按 table_order 排序，含显示名）
 * JOIN standard_tables 获取排序字段
 */
async function listTablesWithOrder(pool) {
    const r = new sql.Request(pool);
    const result = await r.query(`
        SELECT s.table_name,
               COUNT(*) as column_count,
               SUM(CASE WHEN s.is_required=1 THEN 1 ELSE 0 END) as required_count,
               t.display_name,
               t.module,
               t.table_order
        FROM standard_table_schema s
        JOIN standard_tables t ON s.table_name = t.table_name
        GROUP BY s.table_name, t.display_name, t.module, t.table_order
        ORDER BY t.table_order
    `);
    return result.recordset;
}

module.exports = {
    ensureTables,
    getSchema,
    listTables,
    listTablesWithOrder,
    saveSchema,
    deleteSchema,
    getPeriodStatus,
    updatePeriodStatus,
    listTablesWithMeta,
    getTableMeta,
    updateTableStatus,
    unlockTable,
    saveTableMeta
};
