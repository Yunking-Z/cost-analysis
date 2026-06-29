/**
 * 列名统一清洗器
 *
 * 功能：导入时自动将各标准表的非标准列名统一为标准列名
 *   部门编号/行政单元编号/部门编码… → 行政单元编码
 *   部门名称/领料部门名称/责任部门… → 行政单元名称
 *   支持按表别名（_per_table），仅对指定表生效
 *
 * 用法：
 *   const { normalizeImportData } = require('./engine/column-name-cleaner');
 *   const { jsonData, report } = normalizeImportData(importDataJson, tableName);
 */

const path = require('path');

// 懒加载别名映射（避免循环依赖）
let aliasMap = null;
let reverseMap = null;

function loadAliases() {
  if (aliasMap) return;
  aliasMap = require('./column-name-aliases.json');
  reverseMap = {};
  for (const [standardName, aliases] of Object.entries(aliasMap)) {
    // 跳过注释键 和 _per_table
    if (standardName.startsWith('_')) continue;
    for (const alias of aliases) {
      reverseMap[alias] = standardName;
    }
  }
}

/**
 * 为特定表合并按表别名（仅影响该表，不污染全局 reverseMap）
 * @param {string} tableName - 标准表名（如 "01-领退料"）
 * @returns {Object} 该表专用的 reverseMap（全局 + 按表叠加）
 */
function buildTableReverseMap(tableName) {
  loadAliases();
  if (!tableName || !aliasMap._per_table) return reverseMap;

  // V0.186: 先通过 _table_name_map 将数据库表名解析为 per_table 的键
  const nameMap = aliasMap._table_name_map || {};
  const resolvedName = (nameMap[tableName]) || tableName;

  const perTable = aliasMap._per_table;
  const tableKey = Object.keys(perTable).find(k =>
    !k.startsWith('_') && (k === resolvedName || resolvedName.includes(k) || k.includes(resolvedName))
  );
  if (!tableKey) return reverseMap;

  // 合并全局 + 按表别名
  const merged = Object.assign({}, reverseMap);
  for (const [standardName, aliases] of Object.entries(perTable[tableKey])) {
    if (standardName.startsWith('_')) continue;
    for (const alias of aliases) {
      merged[alias] = standardName;
    }
  }
  return merged;
}

/**
 * 清洗单行 row_data 的列名
 * @param {Object} rowObj - row_data 对象 { "部门编号": "KZ08...", "科目编号": "5101..." }
 * @param {Object} [report] - 可选，收集清洗报告
 * @returns {Object} 清洗后的 row_data（新对象）
 */
function normalizeRow(rowObj, report, tableReverseMap) {
  loadAliases();
  if (!rowObj || typeof rowObj !== 'object') return rowObj;

  const map = tableReverseMap || reverseMap;
  const clean = {};
  let renamedCount = 0;

  for (const [key, value] of Object.entries(rowObj)) {
    const trimmedKey = key.trim();
    const standardName = map[trimmedKey];

    if (standardName) {
      // 别名命中映射 → 转为标准名
      // 如果标准列名已存在（可能由之前的别名设置过），保留先出现的值
      if (clean[standardName] !== undefined && standardName !== trimmedKey) {
        renamedCount++;
        continue;
      }
      clean[standardName] = value;
      renamedCount++;
    } else if (clean[trimmedKey] !== undefined) {
      // 本身就是标准名，但已被之前的别名先设置了——保留先出现的值
      renamedCount++;
    } else {
      // 未命中映射，保留原名
      clean[trimmedKey] = value;
    }
  }

  if (report && renamedCount > 0) {
    report.totalRenamed = (report.totalRenamed || 0) + renamedCount;
  }

  return clean;
}

/**
 * 清洗整个导入数据 JSON（standard_import_data 的 data_json 格式）
 * @param {Object} jsonData - { headers, data, rows, row_count, ... }
 * @returns {{ jsonData: Object, report: Object }}
 *   report: { totalRows, renamedRows, totalRenamed, samples: [...] }
 */
function normalizeImportData(jsonData, tableName) {
  loadAliases();
  if (!jsonData) return { jsonData, report: { error: 'empty input' } };

  const result = JSON.parse(JSON.stringify(jsonData)); // 深拷贝
  const tableRevMap = buildTableReverseMap(tableName);
  const report = {
    totalRows: 0,
    renamedRows: 0,
    totalRenamed: 0,
    colChanges: {},  // { "部门编号": "行政单元编码", ... }
    samples: []
  };

  // 1. 清洗 headers + 去重（别名映射后可能产生重复）
  if (Array.isArray(result.headers)) {
    const seenHeaders = new Set();
    result.headers = result.headers.map(h => {
      const standard = tableRevMap[h];
      if (standard && standard !== h) {
        report.colChanges[h] = standard;
        return standard;
      }
      return h;
    }).filter(h => {
      if (seenHeaders.has(h)) return false;
      seenHeaders.add(h);
      return true;
    });
  }

  // 2. 清洗 rows（兼容 data 和 rows 两种格式）
  const rows = result.data || result.rows || [];
  if (Array.isArray(rows)) {
    report.totalRows = rows.length;
    const cleanedRows = [];

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const rowRenamedBefore = report.totalRenamed;
      const cleanRow = normalizeRow(row, report, tableRevMap);
      const rowRenamedCount = report.totalRenamed - rowRenamedBefore;

      cleanedRows.push(cleanRow);

      if (rowRenamedCount > 0) {
        report.renamedRows++;
        if (report.samples.length < 5) {
          report.samples.push({
            rowIndex: i,
            colChanges: report.colChanges,
            count: rowRenamedCount
          });
        }
      }
    }

    // 写回
    if (result.data) result.data = cleanedRows;
    if (result.rows) result.rows = cleanedRows;
  }

  return { jsonData: result, report };
}

module.exports = {
  normalizeRow,
  normalizeImportData,
  loadAliases,
  buildTableReverseMap,
  getReverseMap: () => { loadAliases(); return reverseMap; }
};
