/**
 * 标准表校验引擎
 * 列名校验、数据类型校验、必填检查、编码一致性校验
 * 错误分级：🔴阻断(block) / 🟠警告(warn) / 🟡提示(info)
 */

/**
 * 校验单张标准表的数据
 * @param {Array} schemaColumns 列定义（从 standard_table_schema 获取）
 * @param {Array} excelRows Excel 解析后的行数据（每行为对象）
 * @param {Object} options 额外校验选项
 * @param {Array} options.validCodes 有效的项目编码列表（用于编码一致性校验）
 * @returns {Object} { valid: bool, errors: [], summary: {} }
 */
function validate(schemaColumns, excelRows, options = {}) {
    const errors = [];
    const stats = {
        total_rows: excelRows.length,
        total_cells: 0,
        valid_rows: 0,
        error_rows: 0,
        block_count: 0,
        warn_count: 0,
        info_count: 0
    };

    // 如果指定只校验计算列，则过滤 schemaColumns
    let colsToValidate = schemaColumns;
    if (options.calcColumnsOnly) {
        colsToValidate = schemaColumns.filter(c => {
            // 必填列始终校验（业务要求）
            if (c.is_required) return true;
            // 纳入计算的列需要校验
            if (c.include_in_calc !== false) return true;
            // 其他列跳过
            return false;
        });
    }

    // 构建 schema 查找表
    const schemaMap = {};
    colsToValidate.forEach(c => {
        schemaMap[c.column_name] = c;
    });
    const requiredCols = colsToValidate.filter(c => c.is_required).map(c => c.column_name);

    // Excel 表头（第一行）
    if (excelRows.length === 0) {
        return {
            valid: false,
            errors: [{ level: 'block', table_name: '', row: 0, column: '', message: 'Excel 文件为空' }],
            summary: stats
        };
    }

    const headerRow = excelRows[0];
    const excelHeaders = Object.keys(headerRow);

    // ===== 1. 列存在性校验 =====
    // 检查必填列是否缺失
    for (const reqCol of requiredCols) {
        if (!excelHeaders.includes(reqCol)) {
            errors.push({
                level: 'block',
                row: 0,
                column: reqCol,
                current_value: '(缺失)',
                expected: '必填列',
                message: `缺少必填列「${reqCol}」`,
                sheet: 'Sheet1'
            });
            stats.block_count++;
        }
    }

    // 检查 Excel 中有但 schema 中未定义的列（警告）
    // calcColumnsOnly=true 时不提示未定义列，避免未纳入计算的列产生噪音
    if (!options.calcColumnsOnly) {
        for (const h of excelHeaders) {
            if (!schemaMap[h] && h !== '__rowNum') {
                errors.push({
                    level: 'info',
                    row: 0,
                    column: h,
                    current_value: '',
                    expected: '',
                    message: `Excel 中存在未定义列「${h}」`,
                    sheet: 'Sheet1'
                });
                stats.info_count++;
            }
        }
    }

    // 如果有阻断错误，直接返回
    if (stats.block_count > 0) {
        stats.error_rows = stats.block_count;
        return { valid: false, errors, summary: stats };
    }

    // ===== 2. 逐行校验 =====
    const skipCols = new Set(['__rowNum']); // 跳过内部列

    for (let i = 0; i < excelRows.length; i++) {
        const row = excelRows[i];
        const rowNum = row.__rowNum || (i + 2); // Excel 行号（+2 因为第1行是表头）
        let rowHasError = false;

        for (const colName of excelHeaders) {
            if (skipCols.has(colName)) continue;

            const schemaCol = schemaMap[colName];
            if (!schemaCol) continue; // 未定义列已在上面处理

            const value = row[colName];
            stats.total_cells++;

            // 2a. 必填检查
            if (schemaCol.is_required) {
                if (value === null || value === undefined || String(value).trim() === '') {
                    errors.push({
                        level: 'block',
                        row: rowNum,
                        column: colName,
                        current_value: '(空)',
                        expected: '必填',
                        message: `第${rowNum}行「${colName}」为必填，当前为空`,
                        sheet: 'Sheet1'
                    });
                    stats.block_count++;
                    rowHasError = true;
                    continue;
                }
            }

            // 跳过空值的非必填列
            if (value === null || value === undefined || String(value).trim() === '') {
                continue;
            }

            // 2b. 数据类型校验
            const typeCheck = checkType(value, schemaCol.column_type);
            if (!typeCheck.valid) {
                errors.push({
                    level: 'warn',
                    row: rowNum,
                    column: colName,
                    current_value: String(value),
                    expected: typeCheck.expected,
                    message: `第${rowNum}行「${colName}」期望${schemaCol.column_type}类型，实际值为「${value}」`,
                    sheet: 'Sheet1'
                });
                stats.warn_count++;
                rowHasError = true;
                continue;
            }

            // 2c. 自定义校验规则
            if (schemaCol.validation_rule) {
                const ruleCheck = checkRule(value, schemaCol.validation_rule, colName);
                if (!ruleCheck.valid) {
                    errors.push({
                        level: ruleCheck.level || 'warn',
                        row: rowNum,
                        column: colName,
                        current_value: String(value),
                        expected: ruleCheck.expected || schemaCol.validation_rule,
                        message: `第${rowNum}行「${colName}」校验失败：${ruleCheck.message}`,
                        sheet: 'Sheet1'
                    });
                    if (ruleCheck.level === 'block') stats.block_count++;
                    else if (ruleCheck.level === 'warn') stats.warn_count++;
                    else stats.info_count++;
                    rowHasError = true;
                }
            }
        }

        if (rowHasError) {
            stats.error_rows++;
        } else {
            stats.valid_rows++;
        }
    }

    // ===== 2d. 条件规则校验（跨列条件）=====
    if (options.conditionalRules && options.conditionalRules.length > 0) {
        for (const rule of options.conditionalRules) {
            if (!rule.enabled) continue;
            const allowedSet = new Set(rule.allowed_values.split(',').map(v => v.trim()));
            for (let i = 0; i < excelRows.length; i++) {
                const row = excelRows[i];
                const condVal = String(row[rule.condition_column] || '').trim();
                // 条件列值匹配时才校验目标列
                if (condVal !== rule.condition_value) continue;
                
                const targetVal = String(row[rule.target_column] || '').trim();
                if (allowedSet.has(targetVal)) continue;
                
                const rowNum = row.__rowNum || (i + 2);
                const allowedList = rule.allowed_values.split(',').map(v => v.trim()).join('、');
                errors.push({
                    level: rule.level || 'block',
                    row: rowNum,
                    column: rule.target_column,
                    current_value: targetVal || '(空)',
                    expected: allowedList,
                    message: (rule.description || '') + ' 当前值「' + (targetVal || '(空)') + '」不在允许范围「' + allowedList + '」',
                    sheet: 'Sheet1'
                });
                if (rule.level === 'warn') stats.warn_count++;
                else if (rule.level === 'info') stats.info_count++;
                else stats.block_count++;
            }
        }
    }

    // ===== 3. 编码一致性校验 =====
    if (options.validCodes && options.validCodes.length > 0) {
        const codeCols = schemaColumns.filter(c => (c.column_name.includes('项目') && !c.column_name.includes('名称')) || c.column_name.includes('编码'));
        if (codeCols.length > 0) {
            const codeSet = new Set(options.validCodes);
            for (let i = 0; i < excelRows.length; i++) {
                const row = excelRows[i];
                // 遍历所有项目号列
                for (const codeCol of codeCols) {
                    const rawCode = String(row[codeCol.column_name] || '').trim();
                    if (!rawCode) continue;

                    // 尝试精确匹配
                    if (codeSet.has(rawCode)) continue;

                    // 尝试剥离 BOM 后缀再匹配（如 KWF25072R-APBOM → KWF25072R）
                    const stripped = rawCode.replace(/-[A-Z]+BOM$/i, '');
                    if (stripped !== rawCode && codeSet.has(stripped)) continue;

                    // 都不匹配，记录警告
                    const rowNum = row.__rowNum || (i + 2);
                    errors.push({
                        level: 'warn',
                        row: rowNum,
                        column: codeCol.column_name,
                        current_value: rawCode,
                        expected: '存在于 materials 表的有效项目编码',
                        message: `第${rowNum}行项目编码「${rawCode}」在系统中不存在`,
                        sheet: 'Sheet1'
                    });
                    stats.warn_count++;
                }
            }
        }
    }

    // 按错误级别和行号排序
    errors.sort((a, b) => {
        const levelOrder = { block: 0, warn: 1, info: 2 };
        const la = levelOrder[a.level] || 3;
        const lb = levelOrder[b.level] || 3;
        if (la !== lb) return la - lb;
        return (a.row || 0) - (b.row || 0);
    });

    return {
        valid: stats.block_count === 0,
        errors,
        summary: stats
    };
}

/**
 * 数据类型校验
 */
function checkType(value, type) {
    const s = String(value).trim();
    switch ((type || 'NVARCHAR').toUpperCase()) {
        case 'FLOAT':
        case 'DECIMAL':
        case 'MONEY':
        case 'NUMERIC':
            return {
                valid: !isNaN(parseFloat(s.replace(/,/g, ''))),
                expected: '数值'
            };
        case 'INT':
        case 'INTEGER':
            return {
                valid: /^-?\d+$/.test(s.trim()),
                expected: '整数'
            };
        case 'DATE':
        case 'DATETIME':
            // 支持常见日期格式
            const datePatterns = [
                /^\d{4}[-/]\d{1,2}[-/]\d{1,2}$/,
                /^\d{4}年\d{1,2}月\d{1,2}日$/,
                /^\d{6}$/,  // YYYYMM
                /^\d{8}$/   // YYYYMMDD
            ];
            return {
                valid: datePatterns.some(p => p.test(s)) || !isNaN(Date.parse(s)),
                expected: '日期格式'
            };
        default:
            return { valid: true, expected: '文本' };
    }
}

/**
 * 自定义校验规则
 * 支持的规则：
 * - ">0" / ">=0" 数值范围
 * - "!=0" 非零
 * - "length:N" 长度限制
 * - 正则表达式（以/开头和结尾）
 */
function checkRule(value, rule, colName) {
    const rawRule = (rule || '').trim();
    if (!rawRule) return { valid: true };

    const s = String(value).trim();

    // 数值比较
    const cmpMatch = rawRule.match(/^(>=|<=|>|<|!=|=)\s*(-?[\d.]+)$/);
    if (cmpMatch) {
        const op = cmpMatch[1];
        const target = parseFloat(cmpMatch[2]);
        const numVal = parseFloat(s);
        if (isNaN(numVal)) {
            return { valid: false, level: 'warn', message: `无法将「${s}」解析为数字` };
        }
        let valid = false;
        switch (op) {
            case '>': valid = numVal > target; break;
            case '>=': valid = numVal >= target; break;
            case '<': valid = numVal < target; break;
            case '<=': valid = numVal <= target; break;
            case '!=': valid = numVal !== target; break;
            case '=': valid = numVal === target; break;
        }
        return { valid, level: valid ? 'info' : 'warn', message: `期望值${op}${target}，实际值为${numVal}` };
    }

    // 长度限制
    const lenMatch = rawRule.match(/^length:(\d+)$/);
    if (lenMatch) {
        const maxLen = parseInt(lenMatch[1]);
        return {
            valid: s.length <= maxLen,
            level: 'warn',
            message: `长度限制${maxLen}，实际长度${s.length}`
        };
    }

    // 正则表达式
    if (rawRule.startsWith('/') && rawRule.endsWith('/')) {
        try {
            const regex = new RegExp(rawRule.slice(1, -1));
            return {
                valid: regex.test(s),
                level: 'warn',
                message: `不符合规则「${rawRule}」`
            };
        } catch (e) {
            return { valid: true }; // 正则无效，跳过
        }
    }

    return { valid: true };
}

module.exports = { validate };
