// Column Builder: single source of truth for all column definitions
// Derives everything from INTERMEDIATE_COLUMNS in constants.js

const { INTERMEDIATE_COLUMNS } = require('./constants.js');

// ===== Center names mapping (constants.js key -> Chinese label) =====
const CENTER_LABELS = {
    mfg: '生产中心',
    sales: '售后中心',
    rd: '研发中心'
};

// ===== Group names mapping =====
const GROUP_CATEGORIES = {
    mat: 'material',
    lab: 'labor',
    oh: 'overhead'
};

const GROUP_NAMES = {
    mat: '材料成本',
    lab: '人工成本',
    oh: '制造费用'
};

// ===== Summary column definitions (all in one place) =====
const SUMMARY_COLUMNS = {
    // Center-level subtotals
    center: [
        { field: 'prod_material_total', label: '生产中心材料', section: 'center' },
        { field: 'prod_labor_total',   label: '生产中心人工', section: 'center' },
        { field: 'prod_oh_total',      label: '生产中心制费', section: 'center' },
        { field: 'rd_material_total',  label: '研发材料',     section: 'center' },
        { field: 'rd_labor_total',     label: '研发人工',     section: 'center' },
        { field: 'rd_oh_total',        label: '研发制费',     section: 'center' },
    ],
    // Scope-level (internal vs sale)
    scope: [
        { field: 'internal_material',  label: '厂内材料',     section: 'scope' },
        { field: 'internal_labor',     label: '厂内人工',     section: 'scope' },
        { field: 'internal_oh',        label: '厂内制费',     section: 'scope' },
        { field: 'internal_total',     label: '厂内成本合计', section: 'scope' },
        { field: 'sale_material',      label: '售后材料',     section: 'scope' },
        { field: 'sale_labor',         label: '售后人工',     section: 'scope' },
        { field: 'sale_oh',            label: '售后制费',     section: 'scope' },
        { field: 'sale_total',         label: '售后成本合计', section: 'scope' },
    ],
    // Grand totals
    grand: [
        { field: 'material_grand_total', label: '材料成本总额', section: 'grand' },
        { field: 'labor_grand_total',    label: '人工成本总额', section: 'grand' },
        { field: 'oh_grand_total',       label: '制造费用总额', section: 'grand' },
        { field: 'cost_total',           label: '成本总计',     section: 'grand' },
    ],
    // Balance columns (for period close/open)
    balance: [
        { field: 'opening_balance_material', label: '期初材料余额', section: 'balance' },
        { field: 'opening_balance_labor',    label: '期初人工余额', section: 'balance' },
        { field: 'opening_balance_oh',       label: '期初制费余额', section: 'balance' },
        { field: 'cumulative_material',      label: '累计材料',     section: 'balance' },
        { field: 'cumulative_labor',         label: '累计人工',     section: 'balance' },
        { field: 'cumulative_oh',            label: '累计制费',     section: 'balance' },
        { field: 'closing_balance_material', label: '期末材料余额', section: 'balance' },
        { field: 'closing_balance_labor',    label: '期末人工余额', section: 'balance' },
        { field: 'closing_balance_oh',       label: '期末制费余额', section: 'balance' },
    ],
    // Subtotal markers
    subtotals: [
        { field: 'mat_subtotal', label: '材料小计' },
        { field: 'lab_subtotal', label: '人工小计' },
        { field: 'oh_subtotal',  label: '制费小计' },
    ],
};

// ===== ALL summary column fields (for INSERT/UPDATE/SELECT) =====
function getAllSummaryFields() {
    const fields = [];
    for (const section of ['center', 'scope', 'grand', 'balance']) {
        for (const col of SUMMARY_COLUMNS[section]) {
            fields.push(col.field);
        }
    }
    // Add subtotals at the end
    for (const col of SUMMARY_COLUMNS.subtotals) {
        fields.push(col.field);
    }
    return fields;
}

// ===== Balance column fields only =====
function getBalanceFields() {
    return SUMMARY_COLUMNS.balance.map(c => c.field);
}

// ===== Detail columns: flat helpers =====
function getAllDetailColumns() {
    const result = [];
    for (const [center, centerDef] of Object.entries(INTERMEDIATE_COLUMNS)) {
        for (const group of centerDef.groups) {
            for (const col of group.columns) {
                result.push(col.key);
            }
        }
    }
    return result;
}

function getDetailColumnsByCenter(center) {
    const def = INTERMEDIATE_COLUMNS[center];
    if (!def) return [];
    const result = [];
    for (const group of def.groups) {
        for (const col of group.columns) {
            result.push(col.key);
        }
    }
    return result;
}

function getDetailColumnsByGroup(center, groupId) {
    const def = INTERMEDIATE_COLUMNS[center];
    if (!def) return [];
    const group = def.groups.find(g => g.id === groupId);
    if (!group) return [];
    return group.columns.map(c => c.key);
}

// ===== Build SELECT clause for all detail columns (for cost_summary_v2) =====
function buildDetailSelectClause(indent = '                       ') {
    const lines = [];
    const allCols = getAllDetailColumns();
    let line = indent;
    for (let i = 0; i < allCols.length; i++) {
        const col = allCols[i];
        if (i > 0 && i % 4 === 0) {
            line = line.replace(/,\s*$/, '');
            lines.push(line);
            line = indent;
        }
        line += col + ', ';
    }
    line = line.replace(/,\s*$/, '');
    if (line.trim()) lines.push(line);
    return lines.join('\n');
}

// ===== Build INSERT column list for detail columns =====
function buildDetailInsertCols() {
    return getAllDetailColumns().join(', ');
}

// ===== Build full cost_summary_v2 column list (detail + summary) =====
function buildCostSummaryAllCols() {
    const detail = getAllDetailColumns();
    const summary = getAllSummaryFields();
    return [...detail, ...summary];
}

// ===== Build Chinese label map { field: label } =====
function buildLabelMap() {
    const map = {};
    // Detail columns
    for (const [center, centerDef] of Object.entries(INTERMEDIATE_COLUMNS)) {
        for (const group of centerDef.groups) {
            for (const col of group.columns) {
                map[col.key] = col.label;
            }
        }
    }
    // Summary columns
    for (const section of ['center', 'scope', 'grand', 'balance', 'subtotals']) {
        for (const col of SUMMARY_COLUMNS[section]) {
            map[col.field] = col.label;
        }
    }
    return map;
}

// ===== Build intermediate_column_groups.json structure =====
function buildColumnGroups() {
    const result = {};
    for (const [center, centerDef] of Object.entries(INTERMEDIATE_COLUMNS)) {
        result[center] = {};
        for (const group of centerDef.groups) {
            result[center][group.id] = group.columns.map(c => c.key);
        }
    }
    return result;
}

// ===== Build column_meta.json groups section =====
function buildColumnMetaGroups() {
    const groups = [];
    for (const [catId, catName] of [['material','材料成本'],['labor','人工成本'],['overhead','制造费用']]) {
        const groupId = catId === 'material' ? 'mat' : catId === 'labor' ? 'lab' : 'oh';
        const columns = [];
        const centers = new Set();
        for (const [center, centerDef] of Object.entries(INTERMEDIATE_COLUMNS)) {
            const group = centerDef.groups.find(g => g.id === groupId);
            if (group) {
                centers.add(CENTER_LABELS[center]);
                for (const col of group.columns) {
                    columns.push({
                        field: col.key,
                        label: col.label,
                        cost_center: CENTER_LABELS[center],
                        category: catId,
                    });
                }
            }
        }
        // Sort columns by center then by field name
        columns.sort((a, b) => {
            if (a.cost_center !== b.cost_center) return a.cost_center.localeCompare(b.cost_center);
            return a.field.localeCompare(b.field);
        });
        // Add subtotal marker
        columns.push({
            field: groupId + '_subtotal',
            label: catName + '小计',
            cost_center: null,
            category: catId,
            is_subtotal: true,
        });
        groups.push({
            id: catId,
            name: catName,
            cost_centers: [...centers],
            columns,
        });
    }
    return groups;
}

// ===== Build column_meta.json summaries section (includes balances) =====
function buildColumnMetaSummaries() {
    const summaries = [];
    for (const section of ['center', 'scope', 'grand']) {
        for (const col of SUMMARY_COLUMNS[section]) {
            summaries.push({ ...col });
        }
    }
    return summaries;
}

// ===== Build DDL for intermediate tables =====
function buildIntermediateDDL() {
    let ddl = `-- Auto-generated from shared/constants.js INTERMEDIATE_COLUMNS
-- DO NOT EDIT MANUALLY — run scripts/sync-column-defs.js to regenerate

`;
    for (const [center, centerDef] of Object.entries(INTERMEDIATE_COLUMNS)) {
        const tableName = `intermediate_${center}`;
        ddl += `IF OBJECT_ID('${tableName}', 'U') IS NOT NULL DROP TABLE ${tableName};\n`;
        ddl += `CREATE TABLE ${tableName} (\n`;
        ddl += `    id              INT IDENTITY(1,1) PRIMARY KEY,\n`;
        ddl += `    period          VARCHAR(6)  NOT NULL,\n`;
        ddl += `    material_code   VARCHAR(50) NOT NULL,\n\n`;

        let totalCols = 0;
        for (const group of centerDef.groups) {
            ddl += `    -- ${group.label} (${group.columns.length}项)\n`;
            for (const col of group.columns) {
                ddl += `    ${col.key.padEnd(30)} DECIMAL(18,2) NULL DEFAULT 0,  -- ${col.label}\n`;
                totalCols++;
            }
            const sub = group.id + '_subtotal';
            ddl += `    ${sub.padEnd(30)} DECIMAL(18,2) NULL,\n`;
            ddl += `\n`;
        }

        ddl += `    -- ===== 审计字段 =====\n`;
        ddl += `    created_at      DATETIME       DEFAULT GETDATE(),\n`;
        ddl += `    updated_at      DATETIME       DEFAULT GETDATE(),\n`;
        ddl += `    created_by      VARCHAR(50)   NULL,\n`;
        ddl += `    source          VARCHAR(20)    DEFAULT 'engine',\n`;
        ddl += `    remark          NVARCHAR(500) NULL,\n\n`;
        ddl += `    CONSTRAINT UQ_${tableName}_period_material UNIQUE (period, material_code)\n`;
        ddl += `);\n`;
        ddl += `CREATE INDEX IX_${tableName}_period ON ${tableName}(period);\n`;
        ddl += `CREATE INDEX IX_${tableName}_material ON ${tableName}(material_code);\n`;
        ddl += `GO\n\n`;
    }

    return ddl;
}

// ===== Build category-grouped label map (like data.js mat_details/lab_details/oh_details) =====
function buildCategoryLabelMaps() {
    const maps = { mat_details: {}, lab_details: {}, oh_details: {} };
    const groupMap = { mat: 'mat_details', lab: 'lab_details', oh: 'oh_details' };
    for (const [center, centerDef] of Object.entries(INTERMEDIATE_COLUMNS)) {
        for (const group of centerDef.groups) {
            const targetMap = groupMap[group.id];
            if (targetMap) {
                for (const col of group.columns) {
                    maps[targetMap][col.key] = col.label;
                }
            }
        }
    }
    return maps;
}

// ===== Build detail column list for a specific center for periods.js carry-over =====
function getDetailColumnsWithLabels(center) {
    const def = INTERMEDIATE_COLUMNS[center];
    if (!def) return [];
    const result = [];
    for (const group of def.groups) {
        for (const col of group.columns) {
            result.push({ key: col.key, label: col.label, group: group.id });
        }
    }
    return result;
}

// ===== Build all detail columns flat array for INSERT into intermediate tables =====
function buildIntermediateInsertColumns(center) {
    const detailCols = getDetailColumnsByCenter(center);
    const subtotals = ['mat_subtotal', 'lab_subtotal', 'oh_subtotal'];
    return [...detailCols, ...subtotals];
}

module.exports = {
    INTERMEDIATE_COLUMNS,
    CENTER_LABELS,
    GROUP_CATEGORIES,
    GROUP_NAMES,
    SUMMARY_COLUMNS,

    // Query helpers
    getAllDetailColumns,
    getDetailColumnsByCenter,
    getDetailColumnsByGroup,
    getAllSummaryFields,
    getBalanceFields,
    buildCostSummaryAllCols,
    getDetailColumnsWithLabels,

    // SQL builders
    buildDetailSelectClause,
    buildDetailInsertCols,
    buildIntermediateInsertColumns,

    // File generators
    buildColumnGroups,
    buildColumnMetaGroups,
    buildColumnMetaSummaries,
    buildIntermediateDDL,
    buildLabelMap,
    buildCategoryLabelMaps,
};
