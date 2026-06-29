/**
 * engine/executor.js — 成本分析引擎执行器（V0.94 编码清洗迁移）
 *
 * Step 3: 中间表生成
 *   - 读 relationship_rules（enabled=1）
 *   - 逐条规则：从 standard_import_rows 取源数据 → 筛选/聚合 → 写 intermediate_* 表
 *   - weighted_average 规则：已实现（V0.82），按基数比例分摊
 *   - custom_sql 规则：已实现（V0.82），支持多项目列 UNPIVOT 模式
 *
 * Step 4: 汇总表生成
 *   - intermediate_* → JOIN → cost_summary_v2
 *
 * 修复记录（2026-05-30）：
 *   - year_month → period（中间表列名修正）
 *   - project_code → material_code（中间表列名修正）
 *   - 新增 target_column 中文标签→英文键名映射（加载 data/column_label_map.json）
 */

const sql = require('mssql');
const fs = require('fs');
const pcc = require('./project-code-cleaner');
const path = require('path');

// ===== 加载中间表列分组（用于动态计算 subtotal） =====
const GROUPS_PATH = path.join(__dirname, '..', 'data', 'intermediate_column_groups.json');
let COLUMN_GROUPS = {};
try {
    COLUMN_GROUPS = JSON.parse(fs.readFileSync(GROUPS_PATH, 'utf-8'));
    console.log(`[executor] 加载列分组: ${Object.keys(COLUMN_GROUPS).length} 个中心`);
} catch (e) {
    console.warn('[executor] 无法加载列分组文件:', GROUPS_PATH, e.message);
}

// ===== 加载加权平均分摊基数映射 =====
const BASIS_MAP_PATH = path.join(__dirname, '..', 'data', 'allocation_basis_map.json');
let BASIS_MAP = {};
try {
    BASIS_MAP = JSON.parse(fs.readFileSync(BASIS_MAP_PATH, 'utf-8'));
    console.log(`[executor] 加载分摊基数映射: ${Object.keys(BASIS_MAP).length} 个`);
} catch (e) {
    console.warn('[executor] 无法加载分摊基数映射文件:', BASIS_MAP_PATH, e.message);
}


// ===== Column name alias resolution (V0.195) =====
let _COLUMN_ALIAS_REVERSE_MAP = null;
function getColumnAliasReverseMap() {
    if (_COLUMN_ALIAS_REVERSE_MAP) return _COLUMN_ALIAS_REVERSE_MAP;
    try {
        const aliasData = require('./column-name-aliases.json');
        _COLUMN_ALIAS_REVERSE_MAP = {};
        for (const [stdName, aliases] of Object.entries(aliasData)) {
            if (stdName.startsWith('_')) continue;
            for (const alias of aliases) {
                _COLUMN_ALIAS_REVERSE_MAP[alias] = stdName;
            }
        }
        console.log('[executor] column alias map loaded: ' + Object.keys(_COLUMN_ALIAS_REVERSE_MAP).length + ' aliases');
    } catch (e) {
        console.warn('[executor] failed to load column alias map:', e.message);
        _COLUMN_ALIAS_REVERSE_MAP = {};
    }
    return _COLUMN_ALIAS_REVERSE_MAP;
}
function resolveColumnName(rawCol) {
    const map = getColumnAliasReverseMap();
    return map[rawCol] || rawCol;
}

// ===== 项目编码规范化（V0.94: 已提取到 engine/project-code-cleaner.js） =====
const loadMaterialsCache = pcc.loadMaterialsCache;
const normalizeProjectCode = pcc.normalizeProjectCode;
const clearMaterialsCache = pcc.clearMaterialsCache;

/**
 * 动态计算某行数据的 subtotal（mat/lab/oh）
 */
function computeSubtotals(row, center) {
    const groups = COLUMN_GROUPS[center] || {};
    let mat = 0, lab = 0, oh = 0;
    for (const col of (groups.mat || [])) {
        mat += parseFloat(row[col]) || 0;
    }
    for (const col of (groups.lab || [])) {
        // 工时列（_hours 结尾）不参与金额 subtotal 计算
        if (!col.endsWith('_hours')) {
            lab += parseFloat(row[col]) || 0;
        }
    }
    for (const col of (groups.oh || [])) {
        oh += parseFloat(row[col]) || 0;
    }
    return { mat, lab, oh };
}

/**
 * 执行指定步骤
 */

/**
 * Step 3 收尾：计算各中间表的 mat_subtotal / lab_subtotal / oh_subtotal
 * 在规则执行完成后调用，根据 COLUMN_GROUPS 动态构建 SUM
 */
async function computeIntermediateSubtotals(pool, period) {
    const tables = {
        'intermediate_mfg': 'mfg',
        'intermediate_sales': 'sales',
        'intermediate_rd': 'rd'
    };

    const results = {};
    for (const [tableName, centerKey] of Object.entries(tables)) {
        const groups = COLUMN_GROUPS[centerKey];
        if (!groups) continue;

        // Build SET clause: ISNULL(col,0) + ISNULL(col,0) + ...
        const setClauses = [];
        for (const [prefix, cols] of Object.entries(groups)) {
            const targetCol = prefix + '_subtotal';
            // 工时列（_hours 结尾）不参与 subtotal 计算
            const moneyCols = cols.filter(c => !c.endsWith('_hours'));
            if (moneyCols.length > 0) {
                const sumExpr = moneyCols.map(c => 'ISNULL(' + c + ',0)').join(' + ');
                setClauses.push(targetCol + ' = ' + sumExpr);
            } else {
                setClauses.push(targetCol + ' = 0');
            }
        }

        if (setClauses.length === 0) continue;

        const updateSql = 'UPDATE ' + tableName + ' SET ' + setClauses.join(', ') +
                    ' WHERE period = @p';

        try {
            const r = await pool.request()
                .input('p', sql.VarChar(6), period)
                .query(updateSql);
            results[tableName] = r.rowsAffected[0] || 0;
        } catch (err) {
            results[tableName] = { error: err.message };
        }
    }
    return results;
}

async function executeStep(step, period, pool, operator, columnGroups) {
    if (step === 3) return await executeStep3_GenerateIntermediate(pool, period, operator);
    if (step === 4) return await executeStep4_GenerateSummary(pool, period, operator);
    if (step === 5) return await executeStep5_ClosePeriod(pool, period, operator, columnGroups);
    throw new Error('executeStep: 不支持的 step=' + step);
}

/**
 * Step 3：中间表生成（核心）
 */
async function executeStep3_GenerateIntermediate(pool, period, operator) {
    const t0 = Date.now();

    // 1. 加载项目编码缓存
    const matCache = await loadMaterialsCache(pool);

    // 2. 读规则
    const rulesRes = await pool.request().query(
        'SELECT * FROM relationship_rules WHERE enabled = 1 ORDER BY rule_order, id'
    );
    const rules = rulesRes.recordset;
    if (rules.length === 0) {
        throw new Error('没有启用的勾稽关系规则，请先在规则浏览器中启用规则');
    }

    // 2.5 加载列级别 include_in_calc 过滤（校验规则编辑器勾选列）
    const tableMap = {}; // source_table_id → table_name
    const tblRes = await pool.request().query('SELECT id, table_name FROM standard_tables');
    for (const t of tblRes.recordset) tableMap[t.id] = t.table_name;

    // 加载 include_in_calc=true 的列（display_name）
    const colRulesRes = await pool.request().query(
        'SELECT table_name, column_name FROM standard_column_rules WHERE include_in_calc = 1'
    );
    const includedCols = new Set();
    const configuredTables = new Set();  // 有列规则的表（没配置的表不过滤）
    for (const cr of colRulesRes.recordset) {
        includedCols.add(cr.table_name + '|' + cr.column_name);
        configuredTables.add(cr.table_name);
    }

    // V0.105 fix: 为 __EMPTY 列名表补充 raw_key 映射
    // 部分 Excel 导入后列名是 __EMPTY / __EMPTY_1 等原始键，
    // 但 standard_column_rules 存储的是用户可读的显示名（如"工时（含加班）"）。
    // 两者按列顺序对齐，需建立 raw_key → includedCols 映射。
    try {
        const hdrRes = await pool.request().query(
            `SELECT i.table_name, i.data_json
             FROM standard_import_data i
             INNER JOIN (SELECT table_name, MAX(id) AS max_id FROM standard_import_data GROUP BY table_name) latest
               ON i.id = latest.max_id`
        );
        for (const imp of hdrRes.recordset) {
            if (!configuredTables.has(imp.table_name)) continue;
            const dataJson = JSON.parse(imp.data_json);
            const headers = dataJson.headers || [];
            // 仅处理使用了 __EMPTY 原始键的表
            if (!headers.some(h => typeof h === 'string' && h.match(/^__EMPTY(_\d+)?$/))) continue;

            const tblCols = await pool.request()
                .input('tn', sql.VarChar(50), imp.table_name)
                .query('SELECT column_name, include_in_calc FROM standard_column_rules WHERE table_name=@tn ORDER BY id');
            for (let i = 0; i < Math.min(headers.length, tblCols.recordset.length); i++) {
                const rawKey = headers[i];
                if (typeof rawKey === 'string' && rawKey.match(/^__EMPTY(_\d+)?$/) && tblCols.recordset[i].include_in_calc) {
                    includedCols.add(imp.table_name + '|' + rawKey);
                }
            }
        }
    } catch (_) { /* 非致命：映射加载失败时，__EMPTY 列将由下一层检查放行 */ }

    // 3. 清空本期中间表
    for (const t of ['intermediate_mfg', 'intermediate_sales', 'intermediate_rd']) {
        await pool.request()
            .input('p', sql.VarChar(6), period)
            .query('DELETE FROM ' + t + ' WHERE period = @p');
    }

    // 4. 逐规则执行
    const summary = {
        period,
        step: 'intermediate_generation',
        total_rules: rules.length,
        skipped_custom_sql: 0,
        skipped_allocation: 0,
        skipped_no_column: 0,
        skipped_not_included: 0,   // V0.105: include_in_calc=false 的列跳过统计
        errors: [],
        warnings: [],
        code_cleaning: { skipped: 0, errors: [], details: [] },
        rows_written: { intermediate_mfg: 0, intermediate_sales: 0, intermediate_rd: 0 }
    };

    for (const rule of rules) {
        try {
            // 目标列直接使用英文列名（V0.151: 全部规则已统一为英文 target_column）
            const colKey = rule.target_column;

            // V0.105: 检查 source_column 是否纳入计算（校验规则编辑器勾选列）
            // 仅当源表已在 standard_column_rules 中配置时才过滤；未配置的表全部放行
            // custom_sql 规则自行管理列访问，不在此过滤
            if (!rule.custom_sql && rule.source_column) {
                const srcTn = tableMap[rule.source_table_id];
                if (srcTn && configuredTables.has(srcTn) && !includedCols.has(srcTn + '|' + rule.source_column)) {
                    summary.skipped_not_included++;
                    summary.warnings.push({
                        rule_id: rule.id,
                        rule_name: rule.name,
                        reason: '源列『' + rule.source_column + '』未纳入计算（include_in_calc=false），规则已跳过'
                    });
                    continue;
                }
            }

            // 加权平均分摊规则（须在 custom_sql 之前检查，因为 custom_sql 字段可能存有 JSON 元数据而非 SQL）
            if (rule.allocation_method === 'weighted_average') {
                const result = await executeWeightedAverageRule(pool, rule, period, colKey);
                summary.rows_written[rule.target_center] = (summary.rows_written[rule.target_center] || 0) + result.rows_written;
                if (result.warning) summary.warnings.push(result.warning);
                continue;
            }

            // custom_sql 规则（UNPIVOT 模式）
            if (rule.custom_sql && rule.custom_sql.trim()) {
                const result = await executeCustomSqlRule(pool, rule, period, colKey, matCache);
                summary.rows_written[rule.target_center] = (summary.rows_written[rule.target_center] || 0) + result.rows_written;
                if (result.warning) summary.warnings.push(result.warning);
                // V2.0: 收集 custom_sql 规则的清洗错误
                if (result.code_cleaning) {
                    summary.code_cleaning.skipped += result.code_cleaning.skipped || 0;
                    for (const e of result.code_cleaning.errors || []) {
                        summary.code_cleaning.errors.push(e);
                    }
                    for (const d of result.code_cleaning.details || []) {
                        summary.code_cleaning.details.push(d);
                    }
                }
                continue;
            }

            const result = await executeSingleRule(pool, rule, period, colKey, matCache);
            const center = rule.target_center;
            summary.rows_written[center] = (summary.rows_written[center] || 0) + result.rows_written;
            // V0.94: 收集编码清洗结果
            if (result.code_cleaning) {
                summary.code_cleaning.skipped += result.code_cleaning.skipped || 0;
                for (const e of result.code_cleaning.errors || []) {
                    summary.code_cleaning.errors.push('[规则' + rule.id + ':' + rule.name + '] ' + e);
                }
                for (const d of result.code_cleaning.details || []) {
                    summary.code_cleaning.details.push(d);
                }
            }
        } catch (err) {
            summary.errors.push({
                rule_id: rule.id,
                rule_name: rule.name,
                error: err.message
            });
        }
    }

    // 5. 计算中间表 subtotal 列
    try {
        const subtotalResults = await computeIntermediateSubtotals(pool, period);
        summary.subtotals = subtotalResults;
    } catch (subErr) {
        summary.warnings.push({
            rule_id: 0,
            rule_name: 'subtotal计算',
            reason: 'subtotal 列计算失败: ' + subErr.message
        });
    }

    summary.execution_time_ms = Date.now() - t0;

    // V2.0: 引擎阻断 — 有任何未匹配的项目编码时，禁止推进 Step 4
    summary.has_unmatched = (summary.code_cleaning.errors.length > 0);

    return summary;
}

/**
 * 执行 custom_sql 规则
 *
 * 当前实现：支持"多项目列 UNPIVOT + 工时聚合"模式
 *   - 从 raw_data 中提取 项目1/项目2/项目3 三列及对应的工数列
 *   - 按项目线号 GROUP BY，SUM 工时
 *   - UPSERT 到目标中间表
 */
async function executeCustomSqlRule(pool, rule, period, colKey, matCache) {
    // ---- a. 解析 SQL，获取源表名 ----
    const sqlText = rule.custom_sql;
    const tableMatch = sqlText.match(/FROM\s+(\w+)/i);
    if (!tableMatch) {
        return { rows_written: 0, warning: { rule_id: rule.id, rule_name: rule.name, reason: '无法解析 custom_sql 中的表名' } };
    }
    const srcTableName = tableMatch[1];

    // 查找 standard_tables 中的 table_name
    const tableRes = await pool.request()
        .input('tn', sql.VarChar(50), srcTableName)
        .query('SELECT id FROM standard_tables WHERE table_name = @tn');
    if (tableRes.recordset.length === 0) {
        return { rows_written: 0, warning: { rule_id: rule.id, rule_name: rule.name, reason: 'custom_sql 引用表『' + srcTableName + '』不在 standard_tables 中' } };
    }

    // ---- b. 读取源数据 ----
    const rowsRes = await pool.request()
        .input('p', sql.VarChar(6), period)
        .input('tn', sql.VarChar(50), srcTableName)
        .query(`SELECT r.row_data
                 FROM standard_import_rows r
                 INNER JOIN standard_import_data i ON r.import_id = i.id
                 WHERE i.period = @p AND i.table_name = @tn
                 ORDER BY r.row_index`);
    const rawRows = rowsRes.recordset;
    if (rawRows.length === 0) {
        return { rows_written: 0, message: 'custom_sql 源表 ' + srcTableName + ' 在期间 ' + period + ' 无数据' };
    }

    // ---- c. UNPIVOT：项目1/2/3 + 对应工数列 ----
    // 寻找 项目N / 项目N工时 列对
    const pairs = [];
    for (const rawRow of rawRows) {
        let rowObj;
        try {
            rowObj = typeof rawRow.row_data === 'string' ? JSON.parse(rawRow.row_data) : rawRow.row_data;
        } catch (_) { continue; }

        // 动态发现列对
        if (pairs.length === 0) {
            const keys = Object.keys(rowObj);
            for (const k of keys) {
                const m = k.match(/^项目(\d+)$/);
                if (m) {
                    const num = m[1];
                    const hoursKey = k + '工时';
                    if (keys.includes(hoursKey)) {
                        pairs.push([k, hoursKey]);
                    }
                }
            }
        }
    }

    // V0.99: 面板工时表 fallback — __EMPTY_x 列对（工作①②③各一组设备+工时）
    if (pairs.length === 0 && srcTableName === 'standard_panel_labor') {
        pairs.push(['__EMPTY_6', '__EMPTY_8']);    // 工作①：设备号 / 用时
        pairs.push(['__EMPTY_9', '__EMPTY_11']);   // 工作②：设备号 / 用时
        pairs.push(['__EMPTY_12', '__EMPTY_14']);   // 工作③：设备号 / 用时
    }
    // V0.99: 光伏工时表 fallback — 一条记录多个项目（逗号分隔）
    if (pairs.length === 0 && srcTableName === 'standard_pv_labor') {
        pairs.push(['设备档案', '总工时']);
    }

    if (pairs.length === 0) {
        return { rows_written: 0, warning: { rule_id: rule.id, rule_name: rule.name, reason: '未找到 项目N/项目N工时 列对' } };
    }

    // ---- d. 聚合 ----
    const agg = {}; // material_code → total_hours
    let totalRows = 0;
    for (const rawRow of rawRows) {
        let rowObj;
        try {
            rowObj = typeof rawRow.row_data === 'string' ? JSON.parse(rawRow.row_data) : rawRow.row_data;
        } catch (_) { continue; }
        totalRows++;

        for (const [projCol, hoursCol] of pairs) {
            const _rpc = resolveColumnName(projCol);
            const rawProj = (rowObj[_rpc] !== undefined ? rowObj[_rpc] : rowObj[projCol] || '').toString().trim();
            const _rhc = resolveColumnName(hoursCol);
            const hours = rowObj[_rhc] !== undefined ? parseFloat(rowObj[_rhc]) || 0 : parseFloat(rowObj[hoursCol]) || 0;
            if (!rawProj || hours <= 0) continue;

            // V0.99: 处理逗号分隔的多项目编码 → 平均分摊工时
            const codes = rawProj.includes(',')
                ? rawProj.split(',').map(c => c.trim()).filter(c => c)
                : [rawProj];

            // V0.99: 单项目编码且已有清洗结果 → 直接使用
            if (codes.length === 1 && rowObj._project_code) {
                agg[rowObj._project_code] = (agg[rowObj._project_code] || 0) + hours;
                continue;
            }

            const perCodeHours = hours / codes.length;
            for (const code of codes) {
                const norm = normalizeProjectCode(matCache, code);
                if (norm.skipped) continue;
                if (norm.error) {
                    if (norm.filtered) continue;  // 中文字符过滤行，不记录错误
                    rule._codeCleaning = rule._codeCleaning || { skipped: 0, errors: [], details: [] };
                    rule._codeCleaning.errors.push('[custom_sql:' + rule.name + '] ' + norm.error);
                    rule._codeCleaning.details.push({
                        rule_id: rule.id, rule_name: rule.name,
                        raw_code: code, error: norm.error, method: norm.method
                    });
                    continue;  // 无法匹配 → 跳过该行，但已记录进 errors（不再静默）
                }
                agg[norm.code] = (agg[norm.code] || 0) + perCodeHours;
            }
        }
    }

    // ---- e. UPSERT 到目标中间表 ----
    const centerTable = rule.target_center;
    let written = 0;

    for (const [mc, val] of Object.entries(agg)) {
        const uptRes = await pool.request()
            .input('p', sql.VarChar(6), period)
            .input('mc', sql.VarChar(50), mc)
            .input('v', sql.Float, val)
            .query(
                'UPDATE ' + centerTable + ' SET ' + colKey + ' = ISNULL(' + colKey + ', 0) + @v, updated_at = GETDATE() ' +
                'WHERE period = @p AND material_code = @mc'
            );

        if (uptRes.rowsAffected[0] === 0) {
            await pool.request()
                .input('p', sql.VarChar(6), period)
                .input('mc', sql.VarChar(50), mc)
                .input('v', sql.Float, val)
                .query(
                    'INSERT INTO ' + centerTable + ' (period, material_code, ' + colKey + ', created_at, updated_at) ' +
                    'VALUES (@p, @mc, @v, GETDATE(), GETDATE())'
                );
            written++;
        } else {
            written++;  // V0.104: UPDATE 也算写入（累加模式）
        }
    }

    return {
        rows_written: written,
        code_cleaning: rule._codeCleaning || null,  // V2.0: 向上传递清洗报告
        message: 'custom_sql『' + rule.name + '』→ ' + centerTable + '.' + colKey +
                 '：源表=' + srcTableName + '，' + totalRows + '行' +
                 '，UNPIVOT ' + pairs.length + '个项目列' +
                 '，聚合为 ' + Object.keys(agg).length + ' 个项目' +
                 '，写入 ' + written + ' 行'
    };
}

/**
 * 执行加权平均分摊规则
 *
 * 与 executeSingleRule 的区别：
 *   - 源数据聚合得到一个总额（通常 group_by=null）
 *   - 总额按 allocation_basis 列的比例分摊到各个项目
 *   - 基数列映射：col_85→lab_rd_mech_hours, col_86→lab_rd_elec_hours, ...
 */
async function executeWeightedAverageRule(pool, rule, period, colKey) {
    // ---- a. 聚合源数据，得到总额 ----
    const tableRes = await pool.request()
        .input('tid', sql.Int, rule.source_table_id)
        .query('SELECT table_name FROM standard_tables WHERE id = @tid');
    if (tableRes.recordset.length === 0) {
        throw new Error('源表 ID=' + rule.source_table_id + ' 在 standard_tables 中不存在');
    }
    const srcTableName = tableRes.recordset[0].table_name;

    const rowsRes = await pool.request()
        .input('p', sql.VarChar(6), period)
        .input('tn', sql.VarChar(50), srcTableName)
        .query(`SELECT r.row_data
                 FROM standard_import_rows r
                 INNER JOIN standard_import_data i ON r.import_id = i.id
                 WHERE i.period = @p AND i.table_name = @tn
                 ORDER BY r.row_index`);
    const rawRows = rowsRes.recordset;

    if (rawRows.length === 0) {
        return { rows_written: 0, message: '源表 ' + srcTableName + ' 在期间 ' + period + ' 无数据' };
    }

    const srcCol = rule.source_column;
    const agg = (rule.aggregation || 'SUM').toUpperCase();
    let sourceTotal = 0;
    let rowCount = 0, matchedCount = 0;

    for (const rawRow of rawRows) {
        let rowObj;
        try {
            rowObj = typeof rawRow.row_data === 'string'
                ? JSON.parse(rawRow.row_data)
                : rawRow.row_data;
        } catch (_) { continue; }
        rowCount++;

        if (rule.filters_json) {
            let fj;
            try { fj = typeof rule.filters_json === 'string' ? JSON.parse(rule.filters_json) : rule.filters_json; }
            catch (_) { fj = null; }
            if (fj && !matchCondition(rowObj, fj)) continue;
        }
        if (rule.exclude_json) {
            let ej;
            try { ej = typeof rule.exclude_json === 'string' ? JSON.parse(rule.exclude_json) : rule.exclude_json; }
            catch (_) { ej = null; }
            if (ej && matchCondition(rowObj, ej)) continue;
        }

        matchedCount++;
        const _rsc = resolveColumnName(srcCol);
        let val = rowObj[_rsc] !== undefined ? parseFloat(rowObj[_rsc]) || 0 : parseFloat(rowObj[srcCol]) || 0;
        if (agg === 'SUM_NEG') val = -val;
        sourceTotal += val;
    }

    const originalSourceTotal = sourceTotal; // 保存原始总额，用于消息展示
    let subtractedAmount = 0; // 被减除的金额
    let addedAmount = 0;      // 被加回的金额

    // ---- a.5 减去已归集金额（如有 subtract_column 配置）----
    if (rule.custom_sql) {
        let subtractConfig;
        try { subtractConfig = JSON.parse(rule.custom_sql); } catch (_) { subtractConfig = null; }
        if (subtractConfig && subtractConfig.subtract_column && subtractConfig.subtract_center) {
            const validCenters = ['intermediate_rd', 'intermediate_mfg', 'intermediate_sales'];
            if (validCenters.includes(subtractConfig.subtract_center)) {
                const subRes = await pool.request()
                    .input('p', sql.VarChar(6), period)
                    .query('SELECT ISNULL(SUM(' + subtractConfig.subtract_column + '), 0) AS sub_total FROM ' + subtractConfig.subtract_center + ' WHERE period = @p');
                const subTotal = subRes.recordset[0].sub_total || 0;
                subtractedAmount = subTotal;
                sourceTotal = Math.round((sourceTotal - subTotal) * 100) / 100;
                // V0.146: 允许负值分摊（倒扣），不再钳位为 0
            }
        }
    }

    // ---- a.6 add_column：减回退料金额 ----
    // 设计约定：add_column 对应的中间表列通常存负值（如 SUM_NEG），
    // 所以这里做减法（减负 = 加正 = 加回退料），而不是加法。
    // 例：mat_rd_return=-4000 → sourceTotal - (-4000) = +4000（加回退料）
    if (rule.custom_sql) {
        let addConfig;
        try { addConfig = JSON.parse(rule.custom_sql); } catch (_) { addConfig = null; }
        if (addConfig && addConfig.add_column && addConfig.add_center) {
            const validCenters = ['intermediate_rd', 'intermediate_mfg', 'intermediate_sales'];
            if (validCenters.includes(addConfig.add_center)) {
                const addRes = await pool.request()
                    .input('p', sql.VarChar(6), period)
                    .query('SELECT ISNULL(SUM(' + addConfig.add_column + '), 0) AS add_total FROM ' + addConfig.add_center + ' WHERE period = @p');
                const addTotal = addRes.recordset[0].add_total || 0;
                addedAmount = addTotal;
                sourceTotal = Math.round((sourceTotal - addTotal) * 100) / 100;  // 减法：减负=加正
            }
        }
    }

    if (sourceTotal === 0) {
        const reason = originalSourceTotal > 0 ? '减去已归集后总额为 0' : '源数据总额为 0';
        return { rows_written: 0, message: '规则『' + rule.name + '』' + reason + '，无需分摊' };
    }

    // ---- b. 获取分摊基数 ----
    const basisCode = rule.allocation_basis;
    const basisInfo = BASIS_MAP[basisCode];
    if (!basisInfo) {
        return {
            rows_written: 0,
            warning: {
                rule_id: rule.id,
                rule_name: rule.name,
                reason: '分摊基数『' + basisCode + '』在 allocation_basis_map.json 中无映射，已跳过'
            }
        };
    }
    const basisColumn = basisInfo.column;
    const basisTable = basisInfo.center;

    // ---- c. 读取所有项目的基数值 ----
    const basisRes = await pool.request()
        .input('p', sql.VarChar(6), period)
        .query('SELECT material_code, ISNULL(' + basisColumn + ',0) AS basis_val FROM ' + basisTable + ' WHERE period = @p');

    const basisRows = basisRes.recordset;
    if (basisRows.length === 0) {
        return {
            rows_written: 0,
            warning: {
                rule_id: rule.id,
                rule_name: rule.name,
                reason: '基数列『' + basisColumn + '』在表『' + basisTable + '』中无数据，无法分摊'
            }
        };
    }

    const totalBasis = basisRows.reduce((s, r) => s + r.basis_val, 0);
    if (totalBasis === 0) {
        return {
            rows_written: 0,
            warning: {
                rule_id: rule.id,
                rule_name: rule.name,
                reason: '基数列『' + basisColumn + '』合计为 0，无法分摊（可能工时尚未导入？）'
            }
        };
    }

    // ---- d. 按比例分配 ----
    const centerTable = rule.target_center;
    let written = 0;

    for (const br of basisRows) {
        const weight = br.basis_val / totalBasis;
        const allocation = Math.round(sourceTotal * weight * 100) / 100; // 保留 2 位小数
        if (allocation === 0) continue;

        const mc = br.material_code;

        // UPSERT
        const uptRes = await pool.request()
            .input('p', sql.VarChar(6), period)
            .input('mc', sql.VarChar(50), String(mc))
            .input('v', sql.Float, allocation)
            .query(
                'UPDATE ' + centerTable + ' SET ' + colKey + ' = ISNULL(' + colKey + ', 0) + @v, updated_at = GETDATE() ' +
                'WHERE period = @p AND material_code = @mc'
            );

        if (uptRes.rowsAffected[0] === 0) {
            await pool.request()
                .input('p', sql.VarChar(6), period)
                .input('mc', sql.VarChar(50), String(mc))
                .input('v', sql.Float, allocation)
                .query(
                    'INSERT INTO ' + centerTable + ' (period, material_code, ' + colKey + ', created_at, updated_at) ' +
                    'VALUES (@p, @mc, @v, GETDATE(), GETDATE())'
                );
            written++;
        } else {
            written++;  // V0.104: UPDATE 也算写入（累加模式）
        }
    }

    // ---- e. 构建返回消息 ----
    let msg = '规则『' + rule.name + '』→ ' + centerTable + '.' + colKey + '：源总额=';
    if (subtractedAmount > 0 || addedAmount > 0) {
        msg += originalSourceTotal.toFixed(2);
        if (subtractedAmount > 0) msg += ' - ' + subtractedAmount.toFixed(2);
        if (addedAmount > 0) msg += ' + ' + addedAmount.toFixed(2);
        msg += ' = ';
    }
    msg += sourceTotal.toFixed(2);
    msg += '，基数=' + basisColumn + '(总计=' + totalBasis.toFixed(2) + ')';
    msg += '，匹配=' + matchedCount + '/' + rowCount + '行';
    msg += '，分摊到' + written + '项目';

    return {
        rows_written: written,
        message: msg
    };
}

/**
 * 执行单条规则（无 custom_sql、无分摊的简化版）
 */
async function executeSingleRule(pool, rule, period, colKey, matCache) {
    // a. 找源表名称
    const tableRes = await pool.request()
        .input('tid', sql.Int, rule.source_table_id)
        .query('SELECT table_name FROM standard_tables WHERE id = @tid');
    if (tableRes.recordset.length === 0) {
        throw new Error('源表 ID=' + rule.source_table_id + ' 在 standard_tables 中不存在');
    }
    const srcTableName = tableRes.recordset[0].table_name;

    // b. 读源表数据行
    const rowsRes = await pool.request()
        .input('p2', sql.VarChar(6), period)
        .input('tn', sql.VarChar(50), srcTableName)
        .query(`SELECT r.row_data
                 FROM standard_import_rows r
                 INNER JOIN standard_import_data i ON r.import_id = i.id
                 WHERE i.period = @p2 AND i.table_name = @tn
                 ORDER BY r.row_index`);
    const rawRows = rowsRes.recordset;

    if (rawRows.length === 0) {
        return { rows_written: 0, message: '源表 ' + srcTableName + ' 在期间 ' + period + ' 无数据' };
    }

    // c. 解析 + 筛选 + 聚合
    const groups = {}; // key=groupByValue, value={total:number}
    const groupByCol = rule.group_by;
    const srcCol = rule.source_column;
    const agg = (rule.aggregation || 'SUM').toUpperCase();

    let rowCount = 0, matchedCount = 0;

    for (const rawRow of rawRows) {
        let rowObj;
        try {
            rowObj = typeof rawRow.row_data === 'string'
                ? JSON.parse(rawRow.row_data)
                : rawRow.row_data;
        } catch (_) { continue; }

        rowCount++;

        // 应用 filters_json
        if (rule.filters_json) {
            let fj;
            try {
                fj = typeof rule.filters_json === 'string'
                    ? JSON.parse(rule.filters_json) : rule.filters_json;
            } catch (_) { fj = null; }
            if (fj && !matchCondition(rowObj, fj)) continue;
        }

        // 应用 exclude_json（命中则跳过）
        if (rule.exclude_json) {
            let ej;
            try {
                ej = typeof rule.exclude_json === 'string'
                    ? JSON.parse(rule.exclude_json) : rule.exclude_json;
            } catch (_) { ej = null; }
            if (ej && matchCondition(rowObj, ej)) continue;
        }

        matchedCount++;

        const _rgc = resolveColumnName(groupByCol);
        const gk = rowObj[_rgc] !== undefined ? rowObj[_rgc] : rowObj[groupByCol];
        if (gk === undefined || gk === null) continue;

        // V0.94: 项目编码清洗 — 优先使用导入阶段预清洗的 _project_code
        let cleanCode = null;
        if (rowObj._project_code) {
            // 导入时已清洗，直接使用
            cleanCode = rowObj._project_code;
        } else {
            // fallback: 运行中清洗（兼容旧数据）
            const norm = normalizeProjectCode(matCache, gk);
            if (norm.skipped) {
                rule._codeCleaning = rule._codeCleaning || { skipped: 0, errors: [], details: [] };
                rule._codeCleaning.skipped++;
                continue;
            }
            if (norm.error) {
                if (norm.filtered) continue;  // 中文字符过滤行，不记录错误
                rule._codeCleaning = rule._codeCleaning || { skipped: 0, errors: [], details: [] };
                rule._codeCleaning.errors.push('[规则' + rule.id + ':' + rule.name + '] ' + norm.error);
                rule._codeCleaning.details.push({
                    rule_id: rule.id, rule_name: rule.name,
                    raw_code: String(gk).trim(), error: norm.error, method: norm.method
                });
                continue;  // 无法匹配 → 跳过该行，但已记录进 errors（不再静默）
            }
            cleanCode = norm.code;
        }

        if (!groups[cleanCode]) groups[cleanCode] = { total: 0 };

        const _rsc = resolveColumnName(srcCol);
        let val = rowObj[_rsc] !== undefined ? parseFloat(rowObj[_rsc]) || 0 : parseFloat(rowObj[srcCol]) || 0;
        // SUM_NEG：取反（退款/退料场景）
        if (agg === 'SUM_NEG') val = -val;

        // FIX V0.94: 必须用 cleanCode 而非原始 gk 做聚合
        groups[cleanCode].total += val;
    }

    // d. 写中间表（UPSERT）— 使用 colKey（英文列键名）
    const centerTable = rule.target_center;

    // 检查目标列是否存在
    const colCheck = await pool.request().query(
        `SELECT 1 AS ok FROM INFORMATION_SCHEMA.COLUMNS ` +
        `WHERE TABLE_NAME = '${centerTable}' AND COLUMN_NAME = '${colKey}'`
    );
    if (colCheck.recordset.length === 0) {
        throw new Error('目标列『' + colKey + '』不存在于表『' + centerTable + '』');
    }

    let written = 0;
    for (const [gk, gdata] of Object.entries(groups)) {
        const val = gdata.total;

        // UPSERT: 使用 period + material_code 作为唯一键
        const uptRes = await pool.request()
            .input('p', sql.VarChar(6), period)
            .input('mc', sql.VarChar(50), String(gk))
            .input('v', sql.Float, val)
            .query(
                `UPDATE ${centerTable} SET ${colKey} = ISNULL(${colKey}, 0) + @v, updated_at = GETDATE() ` +
                `WHERE period = @p AND material_code = @mc`
            );

        if (uptRes.rowsAffected[0] === 0) {
            await pool.request()
                .input('p', sql.VarChar(6), period)
                .input('mc', sql.VarChar(50), String(gk))
                .input('v', sql.Float, val)
                .query(
                    `INSERT INTO ${centerTable} (period, material_code, ${colKey}, created_at, updated_at) ` +
                    `VALUES (@p, @mc, @v, GETDATE(), GETDATE())`
                );
            written++;
        } else {
            written++;  // V0.104: UPDATE 也算写入（累加模式）
        }
    }

    const cc = rule._codeCleaning || { skipped: 0, errors: [], details: [] };
    return {
        rows_written: written,
        code_cleaning: { skipped: cc.skipped, errors: cc.errors, details: cc.details || [] },
        message: `规则『${rule.name}』→ ${centerTable}.${colKey}：${matchedCount}/${rowCount} 行匹配，写入 ${written} 项目` +
            (cc.skipped > 0 ? `（跳过 ${cc.skipped} 行空/无效编码）` : '') +
            (cc.errors.length > 0 ? `（${cc.errors.length} 行编码未匹配）` : '')
    };
}

/**
 * 匹配筛选/排除条件
 * condition: [{column, op, value}] 或 {col: val}（兼容旧格式）
 */
function matchCondition(rowObj, condition) {
    if (Array.isArray(condition)) {
        return condition.every(c => {
            const col = resolveColumnName(c.column);
            const rv = rowObj[col];
            const fv = c.value;
            switch (c.op) {
                case '=': case 'eq': return String(rv).trim() === String(fv).trim();
                case '!=': case 'ne': return String(rv).trim() !== String(fv).trim();
                case 'in': return Array.isArray(fv) && fv.map(String).includes(String(rv));
                case 'not_in': case 'nin':
                    return !Array.isArray(fv) || !fv.map(String).includes(String(rv));
                case 'contains': return String(rv || '').includes(String(fv));
                case 'contains_any':
                    return Array.isArray(fv) && fv.some(v => String(rv || '').includes(String(v)));
                case '>': return parseFloat(rv) > parseFloat(fv);
                case '>=': return parseFloat(rv) >= parseFloat(fv);
                case '<': return parseFloat(rv) < parseFloat(fv);
                case '<=': return parseFloat(rv) <= parseFloat(fv);
                default: return true;
            }
        });
    }
    // legacy format: {col: val} -> col == val (with alias resolution)
    return Object.keys(condition).every(k => {
        const cv = condition[k];
        const rk = resolveColumnName(k);
        const resolvedVal = rowObj[rk] !== undefined ? rowObj[rk] : rowObj[k];
        return Array.isArray(cv)
            ? cv.map(String).includes(String(resolvedVal))
            : String(resolvedVal) === String(cv);
    });
}

/**
 * Step 4：汇总表生成（intermediate_* → cost_summary_v2）
 * 注意：cost_summary_v2 使用 year_month + material_code 作为键
 */
async function executeStep4_GenerateSummary(pool, period, operator) {
    const t0 = Date.now();

    // 1. read three intermediate tables (use period column)
    const [mfgRes, salesRes, rdRes] = await Promise.all([
        pool.request().input('p', sql.VarChar(6), period)
            .query('SELECT * FROM intermediate_mfg WHERE period = @p'),
        pool.request().input('p', sql.VarChar(6), period)
            .query('SELECT * FROM intermediate_sales WHERE period = @p'),
        pool.request().input('p', sql.VarChar(6), period)
            .query('SELECT * FROM intermediate_rd WHERE period = @p')
    ]);

    // 2. collect all material_code
    const allCodes = new Set();
    mfgRes.recordset.forEach(r => allCodes.add(r.material_code));
    salesRes.recordset.forEach(r => allCodes.add(r.material_code));
    rdRes.recordset.forEach(r => allCodes.add(r.material_code));

    // V0.94: load materials cache, filter valid projects
    const matCache = await loadMaterialsCache(pool);
    let filteredCount = 0;
    const invalidCodes = [];
    for (const code of allCodes) {
        if (!matCache.byCode.has(code)) {
            invalidCodes.push(code);
            allCodes.delete(code);
            filteredCount++;
        }
    }
    console.log('[Step4] project filter: ' + allCodes.size + ' valid, ' + filteredCount + ' filtered');

    // V0.102: build all detail column names from COLUMN_GROUPS
    const allDetailCols = [];
    for (const center of ['mfg', 'sales', 'rd']) {
        const groups = COLUMN_GROUPS[center] || {};
        for (const category of ['mat', 'lab', 'oh']) {
            for (const col of (groups[category] || [])) {
                if (!allDetailCols.includes(col)) allDetailCols.push(col);
            }
        }
    }
    console.log('[Step4] detail columns total: ' + allDetailCols.length);

    let inserted = 0, updated = 0;

    for (const code of allCodes) {
        const m = mfgRes.recordset.find(r => r.material_code === code);
        const s = salesRes.recordset.find(r => r.material_code === code);
        const r = rdRes.recordset.find(r => r.material_code === code);

        // compute subtotals per center
        const mSub = m ? computeSubtotals(m, 'mfg') : { mat: 0, lab: 0, oh: 0 };
        const sSub = s ? computeSubtotals(s, 'sales') : { mat: 0, lab: 0, oh: 0 };
        const rSub = r ? computeSubtotals(r, 'rd') : { mat: 0, lab: 0, oh: 0 };

        // three grand totals
        const mat_gt = mSub.mat + sSub.mat + rSub.mat;
        const lab_gt = mSub.lab + sSub.lab + rSub.lab;
        const oh_gt  = mSub.oh  + sSub.oh  + rSub.oh;
        // internal = mfg + rd
        const int_t  = mSub.mat + mSub.lab + mSub.oh + rSub.mat + rSub.lab + rSub.oh;
        // after-sales
        const sale_t = sSub.mat + sSub.lab + sSub.oh;
        const cost_t = int_t + sale_t;

        // V0.150: compute sub-center breakdowns for 12 summary columns
        const int_mat = mSub.mat + rSub.mat;
        const int_lab = mSub.lab + rSub.lab;
        const int_oh  = mSub.oh  + rSub.oh;

        // V0.102: collect all detail column values from three intermediate tables
        const detailVals = {};
        const centerRows = { mfg: m, sales: s, rd: r };
        for (const center of ['mfg', 'sales', 'rd']) {
            const centerRow = centerRows[center];
            const groups = COLUMN_GROUPS[center] || {};
            for (const category of ['mat', 'lab', 'oh']) {
                for (const col of (groups[category] || [])) {
                    detailVals[col] = centerRow ? (parseFloat(centerRow[col]) || 0) : 0;
                }
            }
        }
        // subtotal columns
        detailVals['mat_subtotal'] = mat_gt;
        detailVals['lab_subtotal'] = lab_gt;
        detailVals['oh_subtotal'] = oh_gt;

        // UPSERT cost_summary_v2 (key: year_month + material_code)
        const existRes = await pool.request()
            .input('p', sql.VarChar(6), period)
            .input('mc', sql.VarChar(50), code)
            .query('SELECT id FROM cost_summary_v2 WHERE year_month = @p AND material_code = @mc');

        // build request: base params + detail column params
        let req = pool.request()
            .input('p', sql.VarChar(6), period)
            .input('mc', sql.VarChar(50), code)
            .input('mat_gt', sql.Float, mat_gt)
            .input('lab_gt', sql.Float, lab_gt)
            .input('oh_gt', sql.Float, oh_gt)
            .input('int_t', sql.Float, int_t)
            .input('sale_t', sql.Float, sale_t)
            .input('cost_t', sql.Float, cost_t)
            // V0.150: sub-center breakdown params (12 columns)
            .input('prod_mat_t', sql.Float, mSub.mat)
            .input('prod_lab_t', sql.Float, mSub.lab)
            .input('prod_oh_t', sql.Float, mSub.oh)
            .input('rd_mat_t', sql.Float, rSub.mat)
            .input('rd_lab_t', sql.Float, rSub.lab)
            .input('rd_oh_t', sql.Float, rSub.oh)
            .input('int_mat', sql.Float, int_mat)
            .input('int_lab', sql.Float, int_lab)
            .input('int_oh', sql.Float, int_oh)
            .input('sale_mat', sql.Float, sSub.mat)
            .input('sale_lab', sql.Float, sSub.lab)
            .input('sale_oh', sql.Float, sSub.oh);

        // V0.102: bind all detail column params (d_ prefix)
        for (const col of allDetailCols) {
            req = req.input('d_' + col, sql.Float, detailVals[col] || 0);
        }
        // bind subtotal params
        req = req.input('d_mat_subtotal', sql.Float, mat_gt)
               .input('d_lab_subtotal', sql.Float, lab_gt)
               .input('d_oh_subtotal', sql.Float, oh_gt);

        if (existRes.recordset.length > 0) {
            // build SET clause: detail cols + subtotals + grand totals
            const detailSetParts = allDetailCols.map(c => c + '=@d_' + c);
            const setClause = [
                ...detailSetParts,
                'mat_subtotal=@d_mat_subtotal',
                'lab_subtotal=@d_lab_subtotal',
                'oh_subtotal=@d_oh_subtotal',
                'material_grand_total=@mat_gt',
                'labor_grand_total=@lab_gt',
                'oh_grand_total=@oh_gt',
                'internal_total=@int_t',
                'sale_total=@sale_t',
                'cost_total=@cost_t',
                // V0.150: sub-center summary columns
                'prod_material_total=@prod_mat_t',
                'prod_labor_total=@prod_lab_t',
                'prod_oh_total=@prod_oh_t',
                'rd_material_total=@rd_mat_t',
                'rd_labor_total=@rd_lab_t',
                'rd_oh_total=@rd_oh_t',
                'internal_material=@int_mat',
                'internal_labor=@int_lab',
                'internal_oh=@int_oh',
                'sale_material=@sale_mat',
                'sale_labor=@sale_lab',
                'sale_oh=@sale_oh'
            ].join(', ');
            await req.query('UPDATE cost_summary_v2 SET ' + setClause + ' WHERE year_month=@p AND material_code=@mc');
            updated++;
        } else {
            // build INSERT columns and values
            const insertCols = [
                'year_month', 'material_code', 'period_type',
                ...allDetailCols,
                'mat_subtotal', 'lab_subtotal', 'oh_subtotal',
                'material_grand_total', 'labor_grand_total', 'oh_grand_total',
                'internal_total', 'sale_total', 'cost_total',
                // V0.150: sub-center summary columns
                'prod_material_total', 'prod_labor_total', 'prod_oh_total',
                'rd_material_total', 'rd_labor_total', 'rd_oh_total',
                'internal_material', 'internal_labor', 'internal_oh',
                'sale_material', 'sale_labor', 'sale_oh'
            ].join(',');
            const insertVals = [
                '@p', '@mc', "N'本期'",
                ...allDetailCols.map(c => '@d_' + c),
                '@d_mat_subtotal', '@d_lab_subtotal', '@d_oh_subtotal',
                '@mat_gt', '@lab_gt', '@oh_gt',
                '@int_t', '@sale_t', '@cost_t',
                // V0.150: sub-center summary values
                '@prod_mat_t', '@prod_lab_t', '@prod_oh_t',
                '@rd_mat_t', '@rd_lab_t', '@rd_oh_t',
                '@int_mat', '@int_lab', '@int_oh',
                '@sale_mat', '@sale_lab', '@sale_oh'
            ].join(',');
            await req.query('INSERT INTO cost_summary_v2 (' + insertCols + ') VALUES (' + insertVals + ')');
            inserted++;
        }
    }

    return {
        period, step: 'summary_generation',
        projects: allCodes.size, inserted, updated,
        detail_columns: allDetailCols.length,
        execution_time_ms: Date.now() - t0
    };
}
/**
 * Step 5：关账（事务化）
 *
 * 在一个数据库事务中完成：
 *   1. 计算期末余额 & 累计值（期初 + 本期发生额）
 *   2. 生成"期初"和"累计" period_type 行（含完整明细列）
 *   3. 更新 accounting_periods 状态为 CLOSED
 *
 * 事务保证：任何一步失败则全部回滚，避免数据不一致。
 */
async function executeStep5_ClosePeriod(pool, period, operator, columnGroups) {
    const t0 = Date.now();
    const transaction = new sql.Transaction(pool);

    // 构建 detail column key 列表
    const detailCols = [];
    if (columnGroups) {
        for (const [, cfg] of Object.entries(columnGroups)) {
            for (const group of (cfg.groups || [])) {
                for (const col of (group.columns || [])) {
                    detailCols.push(col.key);
                }
            }
        }
    }

    try {
        await transaction.begin();

        const req = new sql.Request(transaction);
        const ym = period;

        // 1. 计算期末余额 & 累计值
        await req.input('ym', sql.VarChar(6), ym).query(`
            UPDATE cost_summary_v2
            SET
                closing_balance_material = ISNULL(opening_balance_material, 0) + ISNULL(material_grand_total, 0),
                closing_balance_labor   = ISNULL(opening_balance_labor, 0)   + ISNULL(labor_grand_total, 0),
                closing_balance_oh      = ISNULL(opening_balance_oh, 0)      + ISNULL(oh_grand_total, 0),
                cumulative_material = ISNULL(opening_balance_material, 0) + ISNULL(material_grand_total, 0),
                cumulative_labor   = ISNULL(opening_balance_labor, 0)   + ISNULL(labor_grand_total, 0),
                cumulative_oh      = ISNULL(opening_balance_oh, 0)      + ISNULL(oh_grand_total, 0)
            WHERE year_month = @ym
        `);

        // 2. 构建全部列的 INSERT/SELECT 列表
        const colList = [];
        const subTotals = ['mat_subtotal', 'lab_subtotal', 'oh_subtotal'];
        const grandTotals = ['material_grand_total', 'labor_grand_total', 'oh_grand_total'];
        const internalCols = ['internal_total', 'sale_total', 'cost_total'];
        const subCenterCols = ['prod_material_total', 'prod_labor_total', 'prod_oh_total',
            'rd_material_total', 'rd_labor_total', 'rd_oh_total',
            'internal_material', 'internal_labor', 'internal_oh',
            'sale_material', 'sale_labor', 'sale_oh'];
        const balanceCols = ['opening_balance_material', 'opening_balance_labor', 'opening_balance_oh',
            'closing_balance_material', 'closing_balance_labor', 'closing_balance_oh',
            'cumulative_material', 'cumulative_labor', 'cumulative_oh'];
        const allCols = ['year_month', 'material_code', 'material_name', 'period_type',
            ...detailCols, ...subTotals, ...grandTotals, ...internalCols, ...subCenterCols, ...balanceCols];

        const colNames = allCols.map(c => '[' + c + ']').join(', ');

        // 2a. 删除旧的"期初"/"累计"行
        await req.input('ym', sql.VarChar(6), ym).query(`
            DELETE FROM cost_summary_v2 WHERE year_month = @ym AND period_type IN ('期初', '累计')
        `);

        // 2b. 生成"期初"行（复制本期行的全部列，期初余额置零，发生额置零）
        const blankDetailCols = detailCols.map(() => '0').join(', ');
        const blankSubTotals = subTotals.map(() => '0').join(', ');
        const blankGt = grandTotals.map(() => '0').join(', ');
        const blankInt = internalCols.map(() => '0').join(', ');
        const blankSubCenter = subCenterCols.map(() => '0').join(', ');
        const blankBalance = balanceCols.map(() => '0').join(', ');

        await req.input('ym', sql.VarChar(6), ym).query(`
            INSERT INTO cost_summary_v2 (${colNames})
            SELECT
                year_month,
                material_code,
                material_name,
                N'期初' AS period_type,
                ${blankDetailCols},
                ${blankSubTotals},
                ${blankGt},
                ${blankInt},
                ${blankSubCenter},
                ${blankBalance}
            FROM cost_summary_v2
            WHERE year_month = @ym AND period_type = '本期'
        `);

        // 2c. 生成"累计"行（复制全部列，cumulative 列已在步骤1中计算）
        await req.input('ym', sql.VarChar(6), ym).query(`
            INSERT INTO cost_summary_v2 (${colNames})
            SELECT
                year_month,
                material_code,
                material_name,
                N'累计' AS period_type,
                ${detailCols.map(c => '[' + c + ']').join(', ')},
                ${subTotals.map(c => '[' + c + ']').join(', ')},
                ${grandTotals.map(c => '[' + c + ']').join(', ')},
                ${internalCols.map(c => '[' + c + ']').join(', ')},
                ${subCenterCols.map(c => '[' + c + ']').join(', ')},
                ${balanceCols.map(c => '[' + c + ']').join(', ')}
            FROM cost_summary_v2
            WHERE year_month = @ym AND period_type = '本期'
        `);

        // 3. 更新 accounting_periods 状态
        await req.input('ym', sql.VarChar(6), ym)
            .input('operator', sql.NVarChar, operator || 'system')
            .query(`
                UPDATE accounting_periods
                SET status = 'CLOSED', closed_by = @operator, closed_at = GETDATE()
                WHERE year_month = @ym
            `);

        await transaction.commit();

        return {
            period, step: 'closing',
            execution_time_ms: Date.now() - t0
        };
    } catch (err) {
        try { await transaction.rollback(); } catch (rbErr) { /* ignore */ }
        throw err;
    }
}

module.exports = {
    executeStep,
    executeStep3_GenerateIntermediate,
    executeStep4_GenerateSummary,
    executeStep5_ClosePeriod
};
