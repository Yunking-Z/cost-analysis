/**
 * 项目编码清洗器 — 共享模块 (V3.0, 2026-06-08)
 *
 * 职责：加载 materials 表缓存、规范化项目编码、清洗导入数据
 * 使用方：
 *   - server.js 导入 API（导入时自动清洗）
 *   - engine/executor.js Step 3（fallback 清洗）
 *
 * V3.0 核心变更：取消 alias_codes，引入"固定编码"概念
 *   固定编码 = material_code 去掉前缀(2-3字母)和后缀(0-1字母)的核心段
 *   如：KWT24X13 -> fixed_code=24X13, KW23008L -> fixed_code=23008
 *   固定编码含数字+字母（如 24X13, 25X10），4-6 字符，全局唯一
 *
 * 清洗管道（十步降级），2026-06-08 确认：
 *   Step 0: 固定编码定义（从 material_code 提取 fixed_code，全局唯一）
 *   Step 1: 空值跳过（null/空/-/—/无）
 *   Step 2: 精确匹配 material_code
 *   Step 3: 🔴 固定编码最高优先级匹配（提取数据 fixed_code -> 查唯一映射 -> 统一清洗）
 *   Step 4: RD- 前缀剥离后递归 Step 2->3->4
 *   Step 5: "-" 一刀切后缀剥离后递归 Step 2->3
 *   Step 6: 4-6 位数字提取 -> byNumber 匹配
 *   Step 7: 6 位连续数字 LIKE 匹配
 *   Step 8: ERROR -> 含中文过滤，其他报错
 *   Step 9: 最终检查 -> 清洗结果不存在时提示用户
 */

// ===== 缓存（模块级单例） =====
let _materialsCache = null;

/**
 * 提取固定编码（V3.0 核心算法）
 * 格式：[前缀2-3字母] [固定编码核心 数字+字母混合 4-6字符] [后缀1字母?]
 *
 * 示例：
 *   KW23008L      -> 23008
 *   KWF24001R     -> 24001
 *   KWM258129N    -> 258129
 *   KWT24X13      -> 24X13
 *   KWT25X10N     -> 25X10
 *   KWT25046N     -> 25046
 *   2506011       -> 2506011  (无前缀无后缀)
 */
function extractFixedCode(code) {
    if (!code) return null;
    const trimmed = String(code).trim();
    if (trimmed.length < 3) return null;
    // 1. 去掉前缀（2-3个大写字母开头），取剩余部分
    let core = trimmed.replace(/^[A-Za-z]{2,3}/, '');
    // 2. 去掉末尾单字母后缀（最后一个字符若为单个大写字母则去掉）
    //    不去掉数字结尾，也不去掉多位字母结尾
    if (core.length >= 3 && /^[A-Za-z0-9]+[A-Z]$/.test(core)) {
        core = core.slice(0, -1);
    }
    // 3. 校验：核心段应为 3-6 字符，包含至少一个数字
    if (core.length >= 3 && core.length <= 6 && /\d/.test(core)) {
        return core;
    }
    return null;
}

/** 加载 materials 表缓存（idempotent） */
async function loadMaterialsCache(pool) {
    if (_materialsCache) return _materialsCache;
    const res = await pool.request().query(
        'SELECT material_code, fixed_code FROM materials WHERE fixed_code IS NOT NULL'
    );
    const byCode = new Map();     // material_code -> true
    const byFixed = new Map();    // fixed_code -> material_code（唯一映射）
    const byNumber = new Map();   // 数字段 -> [material_code, ...]

    for (const r of res.recordset) {
        byCode.set(r.material_code, true);

        // fixed_code 全局唯一索引（DB 层保证），一个 fixed_code 唯一对应一个 material_code
        if (r.fixed_code) {
            if (byFixed.has(r.fixed_code)) {
                console.warn('[project-code-cleaner] fixed_code duplicate: ' + r.fixed_code +
                    ' -> ' + byFixed.get(r.fixed_code) + ' & ' + r.material_code);
            }
            byFixed.set(r.fixed_code, r.material_code);
        }

        // 数字索引（用于 Step 6/7 fallback）
        const nums = r.fixed_code ? r.fixed_code.match(/\d{4,6}/g) : [];
        if (nums) {
            for (const n of nums) {
                if (!byNumber.has(n)) byNumber.set(n, []);
                if (!byNumber.get(n).includes(r.material_code)) {
                    byNumber.get(n).push(r.material_code);
                }
            }
        }
    }

    _materialsCache = { byCode, byFixed, byNumber };
    console.log('[project-code-cleaner] V3.0 缓存加载: ' + byCode.size + ' 编码, ' + byFixed.size + ' 固定编码');
    return _materialsCache;
}

/**
 * 项目编码规范化 & 校验 — V3.0 十步管道（2026-06-08 确认）
 *
 * 返回格式：{ code, skipped?, error?, method, fixed_code? }
 */
function normalizeProjectCode(cache, rawCode) {
    // ===== Step 1: 空值跳过 =====
    if (rawCode == null) return { code: null, skipped: true, method: 'skip' };
    const trimmed = String(rawCode).trim();

    if (!trimmed || trimmed === '-' || trimmed === '--' || trimmed === '\u2014' || trimmed === '\u65e0') {
        return { code: null, skipped: true, method: 'skip' };
    }

    // ===== Step 2: 精确匹配 material_code =====
    if (cache.byCode.has(trimmed)) return { code: trimmed, method: 'exact' };

    // ===== Step 3: 🔴 固定编码匹配（最高优先级）=====
    const dataFixed = extractFixedCode(trimmed);
    if (dataFixed && cache.byFixed.has(dataFixed)) {
        return { code: cache.byFixed.get(dataFixed), method: 'fixed_code', fixed_code: dataFixed };
    }

    // ===== Step 4: RD- 前缀剥离 =====
    const rdMatch = trimmed.match(/^RD\d{1,3}[-_](\S.*)$/i);
    if (rdMatch) {
        const inner = rdMatch[1];
        if (cache.byCode.has(inner)) return { code: inner, method: 'rd_strip' };
        const innerFixed = extractFixedCode(inner);
        if (innerFixed && cache.byFixed.has(innerFixed)) {
            return { code: cache.byFixed.get(innerFixed), method: 'rd_strip+fixed', fixed_code: innerFixed };
        }
        if (inner.includes('-')) {
            const innerBase = inner.split('-')[0].trim();
            if (innerBase && innerBase !== inner) {
                if (cache.byCode.has(innerBase)) return { code: innerBase, method: 'rd_strip+hyphen' };
                const ibFixed = extractFixedCode(innerBase);
                if (ibFixed && cache.byFixed.has(ibFixed)) {
                    return { code: cache.byFixed.get(ibFixed), method: 'rd_strip+hyphen+fixed', fixed_code: ibFixed };
                }
            }
        }
    }

    // ===== Step 5: "-" 一刀切后缀剥离 =====
    if (trimmed.includes('-')) {
        const base = trimmed.split('-')[0].trim();
        if (base && base !== trimmed) {
            if (cache.byCode.has(base)) return { code: base, method: 'hyphen_strip' };
            const bFixed = extractFixedCode(base);
            if (bFixed && cache.byFixed.has(bFixed)) {
                return { code: cache.byFixed.get(bFixed), method: 'hyphen+fixed', fixed_code: bFixed };
            }
        }
    }

    // ===== Step 6: 4-6 位连续数字提取匹配 =====
    const num45Match = trimmed.match(/\d{4,6}/);
    if (num45Match && cache.byNumber.has(num45Match[0])) {
        const candidates = cache.byNumber.get(num45Match[0]);
        if (candidates.length === 1) return { code: candidates[0], method: 'numeric_4_6' };
        if (candidates.length > 1) {
            return {
                code: null, method: 'ambiguous',
                error: '项目编号\uff08' + trimmed + '\uff09的数字部分 ' + num45Match[0]
                    + ' 匹配到多个项目(' + candidates.slice(0, 5).join(',')
                    + (candidates.length > 5 ? '\u2026' : '') + ')\uff0c无法自动确定',
                candidates: candidates
            };
        }
    }

    // ===== Step 7: 6 位连续数字 LIKE 匹配 =====
    const num6Match = trimmed.match(/\d{6}/);
    if (num6Match && cache.byNumber.has(num6Match[0])) {
        const candidates = cache.byNumber.get(num6Match[0]);
        if (candidates.length === 1) return { code: candidates[0], method: 'middle_6' };
        if (candidates.length > 1) {
            return {
                code: null, method: 'ambiguous',
                error: '项目编号\uff08' + trimmed + '\uff09的 6 位数字 ' + num6Match[0]
                    + ' 匹配到多个项目(' + candidates.slice(0, 5).join(',')
                    + (candidates.length > 5 ? '\u2026' : '') + ')\uff0c无法自动确定',
                candidates: candidates
            };
        }
    }

    // ===== Step 8: 不匹配 -> ERROR =====
    const hasChinese = /[一-鿿]/.test(trimmed);
    if (hasChinese) {
        return {
            code: null, method: 'unmatched',
            error: '项目编号\uff08' + trimmed
                + '\uff09含中文字符且在项目信息表中未找到，已过滤（不导入）',
            filtered: true
        };
    }

    // ===== Step 9: 最终检查 =====
    const finalFixed = dataFixed || extractFixedCode(trimmed);
    return {
        code: null, method: 'unmatched',
        error: '项目编号\uff08' + trimmed
            + '\uff09在项目信息表中未找到。'
            + (finalFixed ? '固定编码 [' + finalFixed + '] 不存在。' : '')
            + '请确认是否统计，或前往新增项目信息',
        fixed_code: finalFixed || null
    };
}

/**
 * 自动检测导入数据中的项目编码列名
 */
function detectProjectCodeColumn(headers) {
    const nonSub = headers.filter(h => !h.includes('子项') && !h.includes('子item'));
    const sub = headers.filter(h => h.includes('子项') || h.includes('子item'));
    for (const h of nonSub) if (h === '项目线号' || h === '项目编号' || h === '设备档案') return h;
    for (const h of nonSub) if (h.includes('项目线号')) return h;
    for (const h of nonSub) if (h.includes('项目编号')) return h;
    for (const h of nonSub) if (/^项目\d+$/.test(h)) return h;
    for (const h of nonSub) if (h === '项目') return h;
    for (const h of nonSub) if (h.includes('线号')) return h;
    for (const h of nonSub) if (h.includes('编码') && (h.includes('项目') || h.includes('物料'))) return h;
    for (const h of sub) if (h === '项目线号' || h === '项目编号') return h;
    for (const h of sub) if (h.includes('项目编号')) return h;
    return null;
}

/**
 * 清洗导入数据中的项目编码（V3.0）
 */
function cleanImportRows(cache, jsonData) {
    if (!jsonData || jsonData.length === 0) {
        return { report: { total_rows: 0, project_code_column: null, cleaned: false }, cleaned: false };
    }
    const headers = Object.keys(jsonData[0] || {});
    const projCol = detectProjectCodeColumn(headers);
    if (!projCol) {
        return { report: { total_rows: jsonData.length, project_code_column: null, message: '未检测到项目编码列' }, cleaned: false };
    }
    let cleanedCount = 0, skippedCount = 0, unchangedCount = 0;
    const unmatchedDetails = [], methodStats = {};
    let filteredCount = 0;
    const filteredDetails = [], filteredIndices = [];

    for (let i = 0; i < jsonData.length; i++) {
        const row = jsonData[i], rawCode = row[projCol];
        const result = normalizeProjectCode(cache, rawCode);

        if (result.skipped) {
            skippedCount++;
            row._project_code = null;
            methodStats['skip'] = (methodStats['skip'] || 0) + 1;
            continue;
        }
        if (result.error) {
            if (result.filtered) {
                filteredIndices.push(i); filteredCount++;
                filteredDetails.push({ row: (row.__rowNum || i + 2), raw: String(rawCode || '').trim(), method: result.method || 'unmatched' });
                methodStats[result.method || 'unmatched'] = (methodStats[result.method || 'unmatched'] || 0) + 1;
                continue;
            }
            unmatchedDetails.push({ row: (row.__rowNum || i + 2), raw: String(rawCode || '').trim(), error: result.error, method: result.method || 'unmatched' });
            methodStats[result.method || 'unmatched'] = (methodStats[result.method || 'unmatched'] || 0) + 1;
            continue;
        }
        if (result.code) {
            if (result.code !== String(rawCode || '').trim()) cleanedCount++;
            else unchangedCount++;
            row._project_code = result.code;
            methodStats[result.method || 'unknown'] = (methodStats[result.method || 'unknown'] || 0) + 1;
        }
    }

    for (let j = filteredIndices.length - 1; j >= 0; j--) jsonData.splice(filteredIndices[j], 1);

    const report = {
        total_rows: jsonData.length,
        project_code_column: projCol,
        cleaned_count: cleanedCount,
        skipped_count: skippedCount,
        unchanged_count: unchangedCount,
        unmatched_count: unmatchedDetails.length,
        unmatched_details: unmatchedDetails.slice(0, 100),
        has_unmatched: unmatchedDetails.length > 0,
        filtered_count: filteredCount,
        filtered_details: filteredDetails.slice(0, 100),
        method_stats: methodStats
    };
    console.log('[project-code-cleaner] V3.0 清洗完成: ' + jsonData.length + ' 行, 清洗' + cleanedCount + ', 跳过' + skippedCount + ', 未匹配' + unmatchedDetails.length + ', 过滤' + filteredCount);
    return { report, cleaned: cleanedCount > 0 || skippedCount > 0 };
}

/** 清空缓存 */
function clearMaterialsCache() {
    _materialsCache = null;
}

module.exports = {
    loadMaterialsCache,
    normalizeProjectCode,
    extractFixedCode,
    cleanImportRows,
    detectProjectCodeColumn,
    clearMaterialsCache
};
