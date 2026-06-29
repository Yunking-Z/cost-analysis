// Auto-sync column definitions from INTERMEDIATE_COLUMNS (single source of truth)
// Run: node scripts/sync-column-defs.js
// Regenerates: intermediate_column_groups.json, column_meta.json, create_intermediate_tables.sql

const fs = require('fs');
const path = require('path');
const { buildColumnGroups, buildColumnMetaGroups, buildColumnMetaSummaries, buildIntermediateDDL } = require('../shared/column-builder.js');

const ROOT = path.join(__dirname, '..');
const DATA = path.join(ROOT, 'data');

// 1. intermediate_column_groups.json
const colGroups = buildColumnGroups();
fs.writeFileSync(path.join(DATA, 'intermediate_column_groups.json'), JSON.stringify(colGroups, null, 2), 'utf-8');
console.log('[OK] data/intermediate_column_groups.json updated');

// 2. column_meta.json
const meta = {
    groups: buildColumnMetaGroups(),
    summaries: buildColumnMetaSummaries(),
};
fs.writeFileSync(path.join(DATA, 'column_meta.json'), JSON.stringify(meta, null, 2), 'utf-8');
console.log('[OK] data/column_meta.json updated');

// 3. create_intermediate_tables.sql
const ddl = buildIntermediateDDL();
fs.writeFileSync(path.join(ROOT, 'create_intermediate_tables.sql'), ddl, 'utf-8');
console.log('[OK] create_intermediate_tables.sql regenerated');

// 4. Diff report
console.log('\n=== Generated Files ===');
console.log(`intermediate_column_groups.json: ${Object.values(colGroups).reduce((s, c) => s + Object.values(c).reduce((t, a) => t + a.length, 0), 0)} detail columns`);
console.log(`column_meta.json: groups=${meta.groups.length}, summaries=${meta.summaries.length}`);
console.log(`create_intermediate_tables.sql: 3 tables (mfg/sales/rd)`);
