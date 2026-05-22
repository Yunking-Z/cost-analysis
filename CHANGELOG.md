# 变更记录

## V0.02 (2026-05-22)
- **技术栈切换**：Flask → Node.js + Express（MS Store Python 无法绑定端口）
- 改用 mssql 模块连接 SQL Server，替代 pymssql
- **Bug 修复**：`require('mssql')` 懒加载改顶层加载，解决 async 函数内模块解析异常
- **Bug 修复**：`external` 是 T-SQL 保留关键字，用 `[external]` 包裹列别名
- 实现 3 个 API 端点并验证通过：
  - `GET /api/stats` — 三期汇总统计（期初/本期/累计）
  - `GET /api/summary?period=累计` — 项目成本列表（支持期数切换）
  - `GET /api/detail/:code` — 单物料钻取明细（含材料/人工/制造费用子项）
- 前端看板：Bootstrap 5 + ECharts（饼图 + 柱状图 + 数据表 + 钻取弹窗）
- 数据校验：期初 ¥968.9M、累计 ¥989.3M，与 Excel 源数据一致

## V0.01 (2026-05-22)
- 初始版本
- 搭建 Flask 项目骨架
- SQL Server 数据库设计（materials, cost_summary, import_log）
- 导入期初 Excel 数据（274 物料，822 条成本记录）
- 实现核心报表页面：项目成本列表
