
const sql = require('mssql');
const config = {
  user: 'sa', password: 'Admin@123', server: '192.168.1.28',
  database: 'CostAnalysisDB', options: { encrypt: false, trustServerCertificate: true }
};

// 模拟 resolveColumnName
const aliases = {
  "项目编号": ["项目号", "项目线号", "项目编码"]
};
function resolveColumnName(raw) {
  for (const [std, list] of Object.entries(aliases)) {
    if (list.includes(raw)) return std;
  }
  return raw;
}

sql.connect(config).then(async pool => {
  // 读表7所有数据
  const r = await pool.request()
    .input('tn', 'standard_mech_labor')
    .input('p', '202605')
    .query(`
      SELECT ir.row_data
      FROM standard_import_rows ir
      JOIN standard_import_data i ON i.id = ir.import_id
      WHERE i.table_name = @tn AND i.period = @p
    `);
  
  console.log(`表7共${r.recordset.length}行`);
  
  // 模拟规则#19：按"项目线号"分组，SUM"工时（含加班）"
  const groupByCol = "项目线号";  // 规则配置
  const srcCol = "工时（含加班）";  // 规则配置
  
  const resolvedGroupBy = resolveColumnName(groupByCol);
  const resolvedSrcCol = srcCol;  // source_column 不需要解析（它不是别名）
  
  console.log(`\n规则#19配置: group_by="${groupByCol}" source_column="${srcCol}"`);
  console.log(`解析后: group_by="${resolvedGroupBy}" source_column="${resolvedSrcCol}"`);
  
  // 分组汇总
  const groups = {};
  let emptyProjRows = 0;
  let noSrcColRows = 0;
  
  for (const row of r.recordset) {
    const rd = JSON.parse(row.row_data || '{}');
    
    // 试用解析后的名字，找不到再用原名
    let projVal = rd[resolvedGroupBy];
    if (projVal === undefined) projVal = rd[groupByCol];
    
    let srcVal = rd[resolvedSrcCol];
    if (srcVal === undefined) srcVal = rd[srcCol];
    
    if (!projVal || projVal.toString().trim() === '') {
      emptyProjRows++;
      continue;
    }
    
    if (srcVal === undefined) {
      noSrcColRows++;
      continue;
    }
    
    const key = projVal.toString().trim();
    const val = parseFloat(srcVal) || 0;
    
    if (!groups[key]) groups[key] = 0;
    groups[key] += val;
  }
  
  console.log(`\n分组结果:`);
  console.log(`  - 项目编号非空: ${Object.keys(groups).length} 个组`);
  console.log(`  - 项目编号为空: ${emptyProjRows} 行（跳过）`);
  console.log(`  - 工时列未找到: ${noSrcColRows} 行`);
  
  const totalHours = Object.values(groups).reduce((s, v) => s + v, 0);
  console.log(`  - 工时合计: ${totalHours}`);
  
  console.log(`\n前10个组:`);
  Object.entries(groups).slice(0, 10).forEach(([k, v]) => {
    console.log(`  "${k}": ${v}`);
  });
  
  pool.close();
}).catch(e => { console.error("ERROR:", e.message); process.exit(1); });
