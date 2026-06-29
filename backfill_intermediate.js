// 倒灌脚本：将 cost_summary_v2 期初数据的汇总级小计灌入三张中间表
const sql = require('mssql');
const config = {
  server: '192.168.1.28', user: 'sa', password: 'Admin@123',
  database: 'CostAnalysisDB', options: { trustServerCertificate: true }, pool: { max: 1 }
};

async function backfill() {
  const pool = new sql.ConnectionPool(config);
  await pool.connect();
  console.log('✅ 数据库连接成功');

  // 1. intermediate_mfg — 生产中心（prod_* 全为0，填0占位）
  console.log('\n--- 灌入 intermediate_mfg ---');
  const r1 = await pool.request().query(`
    INSERT INTO intermediate_mfg (period, material_code, mat_subtotal, lab_subtotal, oh_subtotal, source, created_by)
    SELECT '202603', material_code, 0, 0, 0, 'backfill', 'system'
    FROM cost_summary_v2
    WHERE period_type='期初' AND year_month='202603'
  `);
  console.log(`✅ intermediate_mfg 插入 ${r1.rowsAffected[0]} 行（prod_* 全0）`);

  // 2. intermediate_rd — 研发中心（rd_* 全为0，填0占位）
  console.log('\n--- 灌入 intermediate_rd ---');
  const r2 = await pool.request().query(`
    INSERT INTO intermediate_rd (period, material_code, mat_subtotal, lab_subtotal, oh_subtotal, source, created_by)
    SELECT '202603', material_code, 0, 0, 0, 'backfill', 'system'
    FROM cost_summary_v2
    WHERE period_type='期初' AND year_month='202603'
  `);
  console.log(`✅ intermediate_rd 插入 ${r2.rowsAffected[0]} 行（rd_* 全0）`);

  // 3. intermediate_sales — 售后中心（sale_* 有数据，填小计）
  console.log('\n--- 灌入 intermediate_sales ---');
  const r3 = await pool.request().query(`
    INSERT INTO intermediate_sales (period, material_code, mat_subtotal, lab_subtotal, oh_subtotal, source, created_by)
    SELECT '202603', material_code,
      ISNULL(sale_material,0) as mat_subtotal,
      ISNULL(sale_labor,0) as lab_subtotal,
      ISNULL(sale_oh,0) as oh_subtotal,
      'backfill', 'system'
    FROM cost_summary_v2
    WHERE period_type='期初' AND year_month='202603'
  `);
  console.log(`✅ intermediate_sales 插入 ${r3.rowsAffected[0]} 行（sale_* 有数据）`);

  // 4. 验证：查各表行数 + 售后中心小计汇总
  console.log('\n--- 验证 ---');
  const v = await pool.request().query(`
    SELECT 'intermediate_mfg' as tbl, COUNT(*) as rows FROM intermediate_mfg WHERE period='202603'
    UNION ALL
    SELECT 'intermediate_rd', COUNT(*) FROM intermediate_rd WHERE period='202603'
    UNION ALL
    SELECT 'intermediate_sales', COUNT(*) FROM intermediate_sales WHERE period='202603'
    UNION ALL
    SELECT 'sales_.mat_subtotal', SUM(mat_subtotal) FROM intermediate_sales WHERE period='202603'
    UNION ALL
    SELECT 'sales.lab_subtotal', SUM(lab_subtotal) FROM intermediate_sales WHERE period='202603'
    UNION ALL
    SELECT 'sales.oh_subtotal', SUM(oh_subtotal) FROM intermediate_sales WHERE period='202603'
  `);
  console.table(v.recordset);

  await pool.close();
  console.log('\n🎉 倒灌完成');
}

backfill().catch(e => { console.error('错误:', e); process.exit(1); });
