

## V0.213 (2026-06-26)

### 🧹 项目打磨优化（6项）

**① 修复 column_label_map.json.bak 文件名隐患**
- `data/column_label_map.json.bak` → 重命名为 `column_label_map.json`
- `server.js` 第 27 行路径同步修改
- 双文件同步（workspace + desktop backup）

**② 清理根目录临时文件（~93 个文件）**
- 删除 82 个 `_` 前缀调试脚本（js/mjs/py）
- 删除 `_deploy_v193.zip`（13MB）、`_node_modules.zip`
- 删除 `__pycache__/`、`_offline_npm/`
- 删除 `engine/` 下 4 个旧版本 `.bak` 文件
- 删除 5 个 `t11_*.xlsx` 测试文件

**③ 日志页增强（/logs）**
- 新增级别过滤按钮组（全部级别/ERROR/WARN/INFO/DEBUG）
- 后端 `logger.js` query() 新增 `level` 参数支持
- 后端 `routes/intermediate.js` API 透传 `level` 参数
- 新增自动刷新间隔选择器（5s/15s/30s/60s，默认30s）
- 新增搜索关键字高亮（`<mark>` 标签，黄色背景）
- 新增搜索清除按钮 + 结果计数提示

**④ 引擎页 UX 优化（/engine）**
- 新增 409 冲突友好弹窗（🔒 引擎忙碌），含"刷新状态"按钮
- 新增前端执行历史追踪（最近 5 条，显示在 Step 详情面板底部）
- 新增 Step 卡片 loading 脉冲动画（`executing` class）
- 执行期间 Step 卡片视觉反馈

**⑤ 统一大屏/监控平台金额格式**
- 新建 `static/js/format-amount.js` 共享格式化工具
  - `formatAmount(v, decimals, showSymbol)` — 万元格式化
  - `formatAmountRaw(v)` — 元千分位格式化
  - `formatDelta(v, decimals)` — 变化量格式化（带 ±）
  - `formatPct(v, decimals)` — 百分比格式化
- `report.html` 接入，fmtWan/fmtNum 改为兼容包装
- `dashboard.html` 接入，fmtW 增加千分位分隔符

**⑥ 无临时文件残留验证**
- 确认 `_*` 文件、`__pycache__`、engine `.bak` 全部删除

**文件变更：**
- `logger.js` — query() 新增 level 参数（+6 行）
- `routes/intermediate.js` — API 透传 level 参数
- `templates/logs.html` — 完全重构搜索/过滤区域（+80 行）
- `templates/engine/index.html` — 409 modal + exec history + step loading（+60 行）
- `static/js/format-amount.js` — 新建（+90 行）
- `templates/report.html` — 接入 format-amount.js
- `templates/dashboard.html` — 接入 format-amount.js + fmtW 增强
- `server.js` — 版本号 + column_label_map 路径修复
- `data/column_label_map.json` — 从 .bak 重命名
- 双文件同步：workspace + desktop backup

---

### 🛡️ 生产加固（3项）

**① 全局速率限制 (Rate Limit)**
- 新增 `express-rate-limit` 依赖
- 全局 `/api/` 限制：每 IP 15 分钟最多 300 次请求
- 引擎 API 限制：每 IP 每分钟最多 5 次 `/api/engine/execute-step` 请求
- 超限返回 429 + 中文提示

**② 全局 Error Handler**
- 新增 4 参数错误处理中间件（routes 之后），捕获所有未处理异常
- 特殊处理 `entity.too.large` → 413
- 通用错误 → 500 + 错误详情
- 新增 `process.on('uncaughtException')` 和 `process.on('unhandledRejection')`，防止进程崩溃

**③ 引擎任务互斥队列**
- `routes/engine.js` 新增 `engineRunning` 全局标志
- `execute-step` 入口检查：若引擎正在执行，返回 409 + 中文提示
- `finally` 块确保标志释放（无论成功/失败/异常）

**文件变更：**
- `server.js` — +22 行（rateLimit require + globalLimiter + error handler + process handlers）
- `routes/engine.js` — +16 行（engineLimiter + engineRunning flag + mutex check + finally block）
- `config.js` — 版本号 V0.210 → V0.212
- `package.json` — 新增 `express-rate-limit` 依赖
- 双文件同步：workspace + desktop backup


## V0.210 (2026-06-27)

### ✨ 新增：成本分析监控平台

- **新增 `/dashboard` 页面**：暗色科技风监控大屏，集成到系统导航栏
- **KPI 卡片**（6 个）：当期总成本 / 材料成本 / 人工成本 / 制造费用 / 厂内厂外 / 涉及项目数
- **成本构成分析**：ECharts 环形图，展示材料/人工/制费占比
- **月度趋势图**：ECharts 堆叠柱状图，多期间成本变化趋势
- **三大中心卡片**：生产/研发/售后中心的成本概览 + 占比进度条
- **项目成本排行**：从 `/api/multi-period-trend` 拉取真实数据，表格展示 TOP 项目
- **三大中心对比**：ECharts 分组柱状图，材料/人工/制费按中心对比
- **环比变化曲线**：ECharts 折线图，展示 MoM 环比百分比变化
- **主题自适应**：暗色/亮色模式切换后图表自动重绘配色
- **期间选择器**：动态加载期间列表，支持切换查看不同月份数据

### 🔧 导航栏更新
- 14 个模板全部添加「监控平台」导航入口（含 engine 子模板 + trend-analysis 遗留模板）


## V0.209 (2026-06-27)

### P2-6: 管理看板样式优化

**Bug 修复：**
- 🔴 `showEmptyState()` 引用 3 个不存在的元素 ID（`chartArea`/`centerChartArea`/`dataTableBody`）→ 修正为实际 DOM ID
- 🔴 `showEmptyState()` 使用 `var(--border)` 但 CSS 定义的是 `var(--border-color)` → 修正
- 🔴 详情弹窗 stat-value 缺颜色类 → 暗色主题下文字不可见，补齐 `s-blue`/`s-green`/`s-orange`

**CDN → 本地化：**
- ECharts: `cdn.jsdelivr.net` → `/static/js/echarts.min.js`
- Axios: `cdn.jsdelivr.net` → `/static/js/axios.min.js`（新增本地文件 62KB）
- Bootstrap JS: `cdn.jsdelivr.net` → `/static/js/bootstrap.bundle.min.js`（新增本地文件 80KB）
- 修复内网服务器（192.168.1.28）无法访问 CDN 的问题

**功能增强：**
- 期间选择器从硬编码改为动态加载 `/api/periods`，自动选中当前期间，关账期间显示 ✓
- 主题切换后自动重绘图表（`window.onThemeChanged` 回调）
- 图表轴标签/网格线适配明暗主题（`getChartTextColor()`/`getChartGridColor()`）

**暗色主题适配：**
- Modal header 移除 `bg-light`，改用 CSS 变量
- `table-light`/`table-secondary`/`table-bordered` 添加暗色覆盖
- `nav-pills` 添加暗色适配


## V0.208 (2026-06-27)

### P1-4: 汇报大屏修复 + 打磨

**Bug 修复：**
- 🔴 `/bigscreen` 页面 404 → 添加 302 重定向到 `/report`（V0.203 合并后遗留）
- 🔴 `drillDown` 函数重复定义（775行+784行）→ 合并为单一定义
- 🔴 `showScreenEmpty()` 引用不存在的元素 ID（`stackChartArea` 等旧 ID）→ 修正为 `chartStacked`/`chartTrend`/`chartCenterDonut`

**清理：**
- 移除 `routes/bigscreen.js`（4 个死 API：`/api/bigscreen/summary|projects|project-detail|trend`，V0.203 合并后无人调用）
- `server.js` 移除 `require('./routes/bigscreen')` 引用

**增强：**
- 期间选择器从硬编码 3 个选项 → 动态从 `/api/periods` 加载，自动选中当前期间
- 关账期间显示 ✓ 标记

## V0.207 (2026-06-26)

### P0-2: 列定义统一化 — 单一数据源管理

**核心改动：**
- `shared/constants.js` 中 `INTERMEDIATE_COLUMNS` 成为列定义的**唯一权威来源**
- 新增 `shared/column-builder.js`（~250行）— 从 INTERMEDIATE_COLUMNS 程序化生成所有衍生文件和运行时数据结构
  - 导出：`getAllDetailColumns()`, `getAllSummaryFields()`, `getBalanceFields()`, `buildDetailSelectClause()`, `buildColumnGroups()`, `buildColumnMetaGroups()`, `buildColumnMetaSummaries()`, `buildIntermediateDDL()`, `buildLabelMap()`, `buildCategoryLabelMaps()`
  - `SUMMARY_COLUMNS` 对象统一管理 30 个汇总列（中心/范围/总计/余额/小计），此前分散在 executor.js/periods.js/adjustments.js
- 新增 `scripts/sync-column-defs.js` — 一键重新生成 3 个衍生文件

**消除硬编码：**
- `routes/data.js`：删除 ~130 行硬编码的 SQL SELECT 列清单和 JS label map → 改用 `DETAIL_SELECT` 和 `buildDetailObject()`
- `routes/adjustments.js`：删除手动 `Object.assign` 补充余额列（~16 行）→ 改用 `columnBuilder.buildLabelMap()`

**修复：**
- 🔴 `mat_mfg_dept_return` 在 sales.mat/rd.mat 中缺失 → 现纳入 col_groups.json（导致小计计算差错的潜在 bug）
- 🔴 `column_meta.json` 标签不一致 → 28 个标签现已与 INTERMEDIATE_COLUMNS 精确对齐
- 🔴 `create_intermediate_tables.sql` DDL 与实际表结构不一致 → 自动同步（10 列缺失已修复，`mat_non_rd_dept` 孤儿列已移除）

**衍生文件重新生成：**
- `data/intermediate_column_groups.json` — 84 明细列，9 组一致
- `data/column_meta.json` — 114 字段（84 明细 + 30 汇总），0 缺失标签
- `create_intermediate_tables.sql` — 匹配实际表结构

## V0.206 (2026-06-26)

### P1-3: Step 5 关账 + 报表引擎重构

**新模块：**
- `engine/report-engine.js` - 独立报表引擎模块
  - 5 种报表：成本汇总明细 / 按项目汇总 / 按成本中心汇总 / 期间对比 / 成本中心明细
  - 自动列宽、格式化输出
  - 从 routes/engine.js 抽取，职责清晰

**Step 5 关账事务化：**
- `engine/executor.js` 新增 `executeStep5_ClosePeriod()` 函数
- 期末余额计算、期初/累计行生成、accounting_periods 更新三步**包裹在数据库事务中**
- 任何一步失败自动回滚，保证数据一致性

**修复：**
- 🔴 开账结转缺明细列：`POST /api/periods/open` 从只结转 9 列 → 完整结转 100+ 列（82 明细 + 12 拆分 + 余额）
- 🔴 期初/累计 period_type 行缺明细列：从只写 6 个汇总列 → 完整写入全部列
- 🔴 异步模式不支持 Step 5：新增 async Step 5 执行路径

**重构：**
- routes/engine.js Step 5 调用链：内联 SQL → `executor.executeStep5()` + `engineReport.generateReports()`
- routes/periods.js 报表下载/列表改用 `engineReport` 模块
- 删除 `generatePeriodReports()` 内联函数（~90 行）

## V0.205 (2026-06-26)

### 架构重构：server.js 模块化拆分
- 将 6883 行 server.js 拆分为 3 中间件 + 1 共享常量 + 14 路由模块
- **middleware/**: `db.js`（连接池）、`auth.js`（认证权限）、`trackers.js`（进度追踪）
- **shared/**: `constants.js`（INTERMEDIATE_COLUMNS 单一定义源）
- **routes/**: 14 个模块按功能域拆分（auth/pages/data/workspace/intermediate/rules/projects/relationship/mappings/engine/periods/adjustments/bigscreen/users + tracking）
- 新 server.js 精简至 ~123 行，作为入口编排器
- 共享依赖注入模式：route(app, shared) 避免循环依赖
- 双 server.js 同步（工作区 + 桌面备份）

## V0.204 (2026-06-26)

### UI 优化
- 管理看板暗色模式统一：表格表头/悬停行/数值颜色/统计卡片全面暗色适配
- 暗色模式文字对比度提升：label/text-muted/card-title 颜色提亮（GitHub 暗色色板）
- 项目成本列表表头点击排序：8列均可点击切换升降序，箭头指示器
- 标题栏新增项目搜索框：与侧边栏搜索框双向同步
- 移除侧边栏"数据概览"区块（展开/折叠/校验规则按钮）
- 移除排序下拉框（SortSelect），改由表头点击替代

## V0.203 (2026-06-26)

### 性能优化
- ECharts 本地化：CDN → /static/js/echarts.min.js（消 2-5s 加载延迟，支持离线服务器）
- 消除 /bigscreen 重复 API 调用：init() 与 loadSummary() 不再重复请求

### 大屏合并
- 将 /bigscreen 功能合并到 /report（汇报大屏）
  - MoM 环比变化率（材料/人工/制费 KPI 卡片）
  - 环形饼图（成本结构占比，柱状/饼图切换）
  - 项目列表分页（15条/页，支持全部钻取）
  - 项目历史趋势迷你折线图（详情弹窗）
- 删除 /bigscreen 路由和模板，清理12个页面的导航栏
- /api/detail/:code 新增 history 字段（多期趋势数据）

## V0.202 (2026-06-26)

### 新增功能
- **展示大屏**：全新 `/bigscreen` 暗色科技感大屏展示页面
  - 暗色深蓝黑主题 + 科技感边框发光效果 + 入场动画
  - 顶部导航栏：期间选择器 + 全局项目搜索 + 返回系统链接
  - 4 个 KPI 卡片：本期总成本 / 材料成本 / 人工成本 / 制造费用（含环比变化）
  - 月度成本趋势图：ECharts 折线图（总成本 + 材料/人工/制费分线）
  - 三大中心对比图：ECharts 堆叠柱状图（研发/生产/售后 各中心材料+人工+制费）
  - 成本结构饼图：材料/人工/制费占比环形图
  - 项目成本钻取模块：搜索 + 分页排名列表 + 点击弹窗查看项目明细
  - 项目明细弹窗：总成本/材料/人工/制费 KPI + 三大中心分布表 + 历史趋势表
- **大屏 API 接口**（4个新端点）：
  - GET /api/bigscreen/summary?year_month= → 整体KPI + 期间列表 + 环比计算 + 三中心明细
  - GET /api/bigscreen/projects?year_month=&search=&page=&pageSize= → 项目列表（分页+搜索+排名）
  - GET /api/bigscreen/project-detail?material_code=&year_month= → 单项目全字段明细 + 历史趋势
  - GET /api/bigscreen/trend → 所有期间月度趋势数据
- 所有主模板导航栏新增"展示大屏"链接（12/12 模板同步）
- ECharts 5.5 CDN 集成

### 技术记录
- 数据源：cost_summary_v2 表，过滤 period_type='本期'（排除累计/期初）
- period_type 三种值：本期/累计/期初，大屏只取本期
- 环比计算：查找上一 CLOSED 期间做对比
- 项目按 total_cost DESC 排名，支持分页（每页50条）
- 三大中心数据：prod_material_total/labor_total/oh_total 等列

## V0.201 (2026-06-25)

### 新增功能
- **反关账功能**：引擎 Step5 区域新增反关账按钮
  - 允许将已关账期间恢复为已汇总状态
  - 后端 API: POST /api/engine/reopen-period (接受 year_month 参数)
  - 前端函数: reopenPeriod() (内联在引擎页主 script 块中)
  - 业务逻辑: 检查期间状态=CLOSED + 下一期未建立 -> 更新 period_status=SUMMARIZED + accounting_periods=OPEN

### 修复
- 导航栏补全: 引擎页添加成本调整导航链接 (/adjustments)
- 导出报表修复: 字段映射 r.file/r.size 替代不存在的 r.filename/r.size_kb
- 按钮ID补全: 反关账按钮添加 id=reopenPeriodBtn

### 技术记录
- 关键教训: script src 标签内部的内联代码会被浏览器忽略
- 关键教训: periodSelect.value 是 year_month 字符串(如202605), 不是数字ID
- 备份: 成本分析系统_V0.201_20260625.zip (494.2 MB, 270 文件)
## V0.198 (2026-06-25)

### 修复：executor.js 列名别名解析遗漏导致工时数据归零

**问题根因**：
- `column-name-cleaner.js` 在导入时将 "项目线号" 重命名为 "项目编号"（别名映射）
- 但 `executor.js` 执行规则时，`group_by` 和 `source_column` 读取未调用 `resolveColumnName()`
- 导致 `rowObj["项目线号"]` 返回 undefined，工时规则全部跳过
- 影响规则：#19(机械工时)、#27(生产工时)

**修复内容**（executor.js 4处）：
1. `executeWeightedAverageRule` 第552行：`rowObj[srcCol]` → `rowObj[resolveColumnName(srcCol)]`
2. `executeSingleRule` 第772行：`rowObj[groupByCol]` → `rowObj[resolveColumnName(groupByCol)]`
3. `executeSingleRule` 第803行：`rowObj[srcCol]` → `rowObj[resolveColumnName(srcCol)]`
4. `executeCustomSqlRule` 第418-419行：`projCol/hoursCol` 加别名解析

**验证结果**：
- 机械工时合计：0 → 9,105h ✅
- 生产工时合计：0 → 66,280h ✅
- 电气工时合计：6,281h（本来正确）✅
- Step 3/4 全部通过，570个项目正常汇总

**受影响文件**：
- `engine/executor.js`

---

## V0.197 (2026-06-24)

### 新增：成本调整功能

**需求**：关账前（SUMMARIZED 状态）允许对汇总表数据进行手工调整，支持按项目+列维度修改，自动保存调整历史和快照。

**新增组件**：
1. **DB 表**：cost_snapshots（7列，调整前快照）、cost_adjustments（12列，调整记录）、cost_adjustable_columns（8列，可调整列配置）
2. **API 路由**（7个）：
   - GET /api/adjustments/status — 检查期间是否可调整
   - GET /api/adjustments/columns — 获取可调整列（admin 可看到全部+启用状态）
   - POST /api/adjustments/columns — admin 更新列启用状态
   - GET /api/adjustments/search — 搜索项目
   - GET /api/adjustments/project — 获取项目调整数据
   - POST /api/adjustments/create — 创建调整（保存快照+写入调整记录+更新汇总表）
   - DELETE /api/adjustments/undo — 撤销调整（恢复快照）
   - GET /api/adjustments/history — 调整历史
3. **页面模板**：templates/adjustments.html（569行，含项目管理+列选择+调整表单+历史记录）
4. **导航栏**：10个侧边导航模板全部添加成本调整链接
5. **权限配置**：settings.html 新增 cost_adjustment 权限 checkbox，operator 角色默认含 /adjustments 页面权限

**安全机制**：
- 仅 SUMMARIZED 状态、未关账的期间可调整
- 调整前自动保存快照（cost_snapshots），支持撤销
- 调整记录含操作人、时间、原值、新值、原因
- admin 可管理可调整列的启用/禁用

**验证结果**：
- 页面加载 200 ✅
- API status/columns/search 全部正常返回 ✅
- 202605 期间 adjustable=true ✅
- 90 个可调整列（材料18+人工27+制造费用45）✅

### 修复：中间表页面缺失外协领料8列（2026-06-23）

**问题**：V0.196 新增的8列仅在 DB DDL、intermediate_column_groups.json、column_meta.json 中添加，遗漏了 server.js 中 INTERMEDIATE_COLUMNS 硬编码对象，导致中间表页面（/intermediate）不显示外协领料列。

**修复**：
- **server.js INTERMEDIATE_COLUMNS**：mfg.lab 新增 lab_prod_outsource_pick/pick_alloc，sales.lab 新增 lab_as_outsource_pick/pick_alloc，rd.lab 新增 lab_rd_mech/elec_outsource_pick/pick_alloc
- **双文件同步**：server.js 同步到桌面备份
- **重启服务**后中间表三个中心均正常显示

**教训（坑20）**：新增列必须同步更新三处——DB DDL + column_groups.json + column_meta.json + server.js INTERMEDIATE_COLUMNS，任何一处遗漏都会导致对应页面不显示。

## V0.196 (2026-06-16)

### 新增：人工成本—外协领料4列（机械/电气/生产/售后）

**需求**：人工成本中间表新增4列外协领料数据，从表3-出库明细表按部门编码区分，归集依据：单据名称=包工点工出库单/包工点工出库单分摊。

**数据源**：表3 standard_outbound（出库明细表），单据名称 IN ('包工点工出库单', '包工点工出库单分摊')

**成本中心归属（按行政单元编码）**：
| 列 | 目标中心 | 部门编码 | 部门 |
|----|---------|---------|------|
| lab_rd_mech_outsource_pick | RD | KZ030202, KZ030203 | 机械开发一部/二部 |
| lab_rd_elec_outsource_pick | RD | KZ030206 | 电气开发部 |
| lab_prod_outsource_pick | MFG | KZ080202 | 生产部 |
| lab_as_outsource_pick | Sales | KZ040202 | 客服部 |

**变更**：
- **列组配置** ：rd.lab 新增 ///，mfg.lab 新增 /，sales.lab 新增 /
- **DB DDL**：/// 各新增 8 列 DECIMAL(18,2) DEFAULT 0
- **规则 #119-126**：每条列 2 条规则（direct_aggregate + weighted_average 分摊）
  - direct_aggregate（phase=2）：筛选单据名称+行政单元编码，exclude 项目编号为空，group_by 项目编号，SUM 金额
  - weighted_average（phase=3）：净额（总金额-直接归集）按工时加权分摊
  - 分摊基准：机械→lab_rd_mech_hours，电气→lab_rd_elec_hours，生产→lab_prod_hours，售后→lab_as_hours
- **预存修复**： 为外协费用表添加金额列（解决 Step1 列名校验失败）

**5月验证**：
- 售后外协领料：direct=557,015.84, alloc=0（31行包工点工均有项目号）
- 生产外协领料：direct=39,017.82, alloc=0（6行均有项目号）
- 研发机械/电气：0（KZ0302xx 5月无包工点工出库单数据）
- 合计列（subtotal/grand_total）自动覆盖，无需代码改动

**关键经验**：
- subtotal 列由  遍历 COLUMN_GROUPS 动态计算，新增列自动纳入
- IDENTITY_INSERT 在 mssql 中不能跨 request() 共享，改用 OUTPUT INSERTED.id
- 分摊规则的标准模板：direct_aggregate（排除空项目号）→ weighted_average（subtract 直接归集列，按工时分摊）

## V0.188 (2026-06-12)

### 新增：厂内部门退料列 `mat_mfg_dept_return`

**需求**：材料成本新增"厂内部门退料"列，从表2入库明细表中筛选「其他入库单」+ 部门归集中心=生产中心的数据，SUM_NEG归集。

**数据源**：表2 standard_inbound，筛选 单据名称=其他入库单，行政单元编码 IN (17个生产中心部门)

**变更**：
- `intermediate_mfg` + `cost_summary_v2` 新增列 `mat_mfg_dept_return DECIMAL(18,2)`
- 新增规则 #118：厂内部门退料，direct_aggregate / SUM_NEG / 17部门
- `data/column_label_map.json.bak` 新增映射 `"厂内部门退料": "mat_mfg_dept_return"`
- `data/intermediate_column_groups.json` mfg.mat 新增 `mat_mfg_dept_return`

**5月验证**：8个项目产生退料，合计 -13,478.78元

## V0.187 (2026-06-12)

### 🔴 Bug #1 修复：表1列名别名映射未生效（材料成本12列全空根因）

**问题**：`column-name-aliases.json` `_per_table` 的 key 是显示名（如 `"01-领退料"`），
但 `server.js` `normalizeImportData(jsonData, tableName)` 传入的是数据库表名（如 `"standard_requisition"`），
两者不匹配 → 表1的 `单据名称` 未重命名为 `工单名称` → 所有筛选 `工单名称` 列的规则命中0行

**修复**：
- `column-name-aliases.json`：新增 `_table_name_map` 映射（DB表名→显示名）
- `column-name-cleaner.js`：`buildTableReverseMap()` 先通过 `_table_name_map` 解析 DB 表名，再匹配 `_per_table`

**效果**：修复前 10+ 列材料成本全空，修复后数据恢复：mat_prod_issue 182行、mat_prod_return 77行、mat_cs_task 130行等

### 5月全链路重跑验证
- 清空→导入12张标准表（含新增表12-制费线号归集表）→清洗→Step1-4
- 汇总表：561项目，73列明细，数据完整性大幅提升
- 表3 unmatched：DR99/00001/RD48 共46行（无对应项目编码，属数据源问题）

## V0.186 (2026-06-12)

### 工作区往期汇总查询 + 表1数据源修复验证

**工作区往期汇总查询**：
- `/api/workspace`、`/api/workspace/export`、`/api/workspace/export/xlsx` 三个端点新增 `year_month` 参数
- `year_month` 优先于 `period`，直接指定时跳过视图映射
- 前端 `workspace.html` 期间选择器改为两组：视图（本期/期初/累计）+ 历史期间（动态加载 `/api/periods`）
- 选择 `hist:202604` → 查202604汇总539行，`hist:202605` → 查202605汇总657行

**表1修复验证**：
- 新5月CSV列名 `单据名称` ≠ 旧版 `工单名称`，在 `column-name-aliases.json` 添加映射 `"工单名称": ["单据名称"]`
- 重新导入后6列表1相关列全部恢复，确认系统代码无Bug，100%财务数据源格式问题

---

## V0.185 (2026-06-11)

### 🚀 启动器后台运行：CMD 自动关闭 + 浏览器独立打开

用户双击启动器图标后，CMD 窗口闪现提示文字后自动关闭，
launcher.js 在后台静默运行，浏览器自动打开管理页面。

**实现**：
- `launcher.cmd`：PowerShell `Start-Process -WindowStyle Hidden` 启动 node 在完全后台运行
  - CMD 打印提示后 `exit`，窗口自动关闭
- `launcher.js`：新增 `POST /api/shutdown` — 页面关闭按钮 → 杀主服务 → 自杀
  - 使用 `taskkill /F /PID` 确保后台模式下可靠退出
- `launcher.html`：导航栏新增电源按钮 <kbd>⏻</kbd> 关闭启动器

**用户体验**：
- 双击 → CMD 闪一下（显示启动信息）→ 自动关闭 → 浏览器打开 `http://localhost:9600`
- 任务栏无残留窗口，启动器完全后台运行
- 页面电源按钮可安全退出

---

## V0.184 (2026-06-11)

### 🔧 修复 launcher.cmd 中文编码导致 CMD 报错

V0.183 用 Write 工具重写的 `.cmd` 文件出现编码问题：`echo 中文` 行被 CMD
解析为独立命令（`'在启动完成后自动打开。' is not recognized...`）。

**根因**：Write 工具写入的 UTF-8 without BOM 文件在 Windows CMD 中无法正确
解析中文字符，`echo` 关键字被截断/破坏，剩余中文变成裸命令。

**修复**：所有 `.cmd`/`.bat` 文件全面 ASCII 化——零中文字符。
- `launcher.cmd`：echo 全部英文，中文输出交回 `launcher.js`（Node.js UTF-8 原生命令）
- `KZ-...bat`：极简版
- `start.cmd`：同步 ASCII 化

**验证**：启动器启动/主服务启停/浏览器自启全部正常。

**经验**：Windows CMD 批处理文件永远不要包含非 ASCII 字符，
所有中文输出一律放在 Node.js/PowerShell 中。

---

## V0.183 (2026-06-11)

### 🔧 彻底重构启动器：放弃 CMD 复杂逻辑，改用 Node.js 自启浏览器

**旧方案致命缺陷**：
1. `start /MIN cmd /c "cd /d 中文路径 && ..."` — 新 CMD 窗口用 GBK 编码，中文路径乱码，cd 静默失败
2. 嵌套引号解析不可靠（CMD 语法怪癖，反复踩坑）
3. 浏览器打开依赖 CMD 的 `start http://...`，链路过长

**新方案：CMD 只做一件事 — 启动 Node.js**
- `launcher.cmd`：极简 — `cd /d "%~dp0" && node launcher.js`（无嵌套、无 start /MIN、无子进程）
- `launcher.js`：自行搞定浏览器自动打开（`exec('start "" url')`），跨平台兼容
- `KZ-...bat`：极简 — `cd /d "%~dp0" && call launcher.cmd`
- `start.cmd`：同步极简化

**效果**：
- 双击 `.cmd` / `.bat` → CMD 窗口显示启动日志 → 自动弹出浏览器 → 可视化启动器页面
- 启动器页面：主服务启停/日志查看/局域网分享/QR码/快捷链接

---

## V0.182 (2026-06-11)

### 🔧 修复双击 launcher.cmd / .bat 无法弹出网页

**根因**：两个文件各有一个致命 bug：
1. `launcher.cmd` 第 25 行：`cmd /c "..."%NODE_EXE%"..."` 嵌套双引号导致 CMD 解析失败闪退
2. `KZ-成本分析系统服务端启动器.bat`：仍硬编码 `C:\Users\PC\Desktop\成本分析系统`（V0.181 漏修）

**修复内容**：
- `launcher.cmd`：移除 `%NODE_EXE%` 外层的多余双引号（WorkBuddy 路径无空格，安全）
- `KZ-成本分析系统服务端启动器.bat`：改用 `pushd "%~dp0"` + `call launcher.cmd`，自动适配任何用户
- 验证：启动器正常启动 → 主服务启停可控 → 浏览器自动打开 `http://localhost:9600`

---

## V0.181 (2026-06-11)

### 🔧 修复服务端启动器启动失败

**根因**：`launcher.js` / `launcher.cmd` / `start.cmd` 三处硬编码 `C:\Users\PC\.workbuddy\...` 路径，当前用户文件夹为 `38679` 导致 Node.exe 找不到。

**修复内容**：
- `launcher.js`：新增 `detectNodePath()` 函数，三级降级检测（`process.execPath` → `os.homedir()/.workbuddy/...` → `node`），自动适配不同用户
- `launcher.cmd`：改用 `%USERPROFILE%` 环境变量动态定位 Node.js
- `start.cmd`：同上
- `checkPort()`：增加 `stdout` 空值保护
- `killPort()`：改用 PowerShell `Get-NetTCPConnection` 替代 `taskkill`，更可靠
- `/api/status`：PID 获取改用 PowerShell 替代已弃用的 `wmic`

**验证结果**：
- ✅ 启动器正常启动（端口 9600）
- ✅ 启动主服务成功（端口 9530）
- ✅ 停止主服务成功
- ✅ 重启主服务成功

---

## V0.180 (2026-06-10)

### 📊 管理看板左侧导航栏 + 汇报大屏面包屑优化

**管理看板（index.html）重写**：
- Flexbox 侧边栏布局（240px + 自适应内容区）
- 可折叠侧边栏 + 展开按钮
- 四大区域：数据概览 / 数据明细 / 概览统计 / 快捷操作
- 搜索过滤表格（项目名称实时搜索）
- 导出按钮（Excel 导出汇总数据）
- 双主题 CSS 变量（暗色/亮色自适应）
- NaN 全面防护（`(a||0)/(b||0)` 模式）

**汇报大屏（report.html）面包屑修复**：
- 动态渲染面包屑（根据钻取层次判断"全部项目"是否可点击）
- 根节点灰色不可点击，钻取后蓝色可回退

**🔴 已知问题**：汇报大屏"全部项目"面包屑点击无反应，留待明天修复。

---

## V0.179 (2026-06-10)

### 🐛 期间数据、NaN 值、图表标签修复

**期间自动检测修复**：
- server.js 三处 `GROUP BY year_month HAVING SUM(cost_total) != 0` 防止空数据期间被选中
- 新增 `/api/intermediate/periods` 端点返回有数据的期间
- 清空 cost_summary_v2 中 202606 空数据（1617行全部 cost=0）

**NaN 值修复**：
- 管理看板字段名对齐（`material_cost` 而非 `material_cost_total`）
- 统计卡片 NaN 防护（`(internal||0)/(total||0)`）
- 期间切换残留数据清理（`sticky-clone-wrapper` + `main-table` 双重清理）

**图表优化**：
- 汇报大屏图表 label 截断修复（grid left margin 增大）
- 图表图例间距调整

**主题按钮恢复**：
- V0.178 重写丢失的主题切换按钮 → 恢复

---

## V0.178 (2026-06-10)

### 🔧 全页面 navigation + 数据修复（server.js 重写后遗症）

**问题**：双 server.js 同步 → 工作区运行的是精简版 server.js，缺少多个路由
**修复**：
- 补齐缺失路由（/api/summary, /api/periods, /api/intermediate 等）
- 期间自动检测逻辑修正（避免选中空数据的 202606）
- SQL Server 保留字 `external` 加 `[external]` 转义
- 模板导航栏统一恢复（7个模板）

**影响页面**：管理看板 / 工作区 / 中间表 / 汇报大屏

---

**改造范围**：所有 11 个模板页面

**核心变更**：
- 创建 `static/theme.js` — 共享主题逻辑（`toggleTheme`/`updateThemeIcon`/`onThemeChanged`），使用 `localStorage.cost_theme` 跨页面同步
- 升级 `common-nav.css` — 新增 `.nav-theme-btn` 样式 + 扩展页面级变量（`--surface`/`--card-bg`/`--modal-bg`/`--text-secondary` 等）
- **每个页面导航栏右侧统一添加主题按钮** — 一键切换明/暗色，全站同步
- 所有页面 CSS 改为双主题：`[data-theme="dark"]` + `[data-theme="light"]`
- 移除 index.html 和 workspace.html 的独立主题代码，改用共享 `theme.js`
- 图表页面保留 `onThemeChanged` 回调自动重建图表

**改造文件**：
| 文件 | 变更 |
|------|------|
| `static/theme.js` | **新建** — 共享主题逻辑 |
| `static/common-nav.css` | 升级至 V0.177 |
| `templates/index.html` | 导航栏加按钮 + 移除旧代码 |
| `templates/workspace.html` | 同上 |
| `templates/intermediate.html` | 导航栏加按钮 + 双主题 |
| `templates/relationship-rules.html` | 同上 |
| `templates/rules.html` | 同上 |
| `templates/projects.html` | 同上 |
| `templates/dept-mappings.html` | 同上 |
| `templates/account-categories.html` | 同上 |
| `templates/logs.html` | 同上 |
| `templates/engine/index.html` | 同上 |
| `templates/engine/import.html` | 同上 |
| `templates/report.html` | 保持固定暗色（设计如此） |

---

## V0.176 (2026-06-10)

### 🐛 编辑模态框 bug 修复

**问题1：目标列/源列下拉框卡在「加载中...」**
- **根因**：`editRule()` 中 `shown.bs.modal` 回调里调用了 `document.getElementById('editModal').removeEventListener(...)`，但元素ID是 `ruleModal`，导致 `null.removeEventListener()` 抛出 TypeError，阻断后续 `loadEditTargetCols/loadEditSourceCols` 执行
- **修复**：删除错误的 `removeEventListener` 行（`{ once: true }` 已自动清理监听器）

**问题2：规则#110 target_column 被误清空**
- 从 V0.147 CHANGELOG 恢复：`target_column = 'oh_prod_material_consumption'`

---

## V0.175 (2026-06-10)

### 关系规则编辑器 — 编辑模式 UI 升级

**目标**：将规则编辑弹窗的纯文本输入框升级为下拉选择框，与新增向导 Step3 保持一致。

**1. 编辑弹窗字段升级**
- [x] `target_column`（目标列）：从文本输入 → 异步下拉框（从 `/api/intermediate/{center}/columns` 加载）
- [x] `source_column`（源列）：从文本输入 → 异步下拉框（从 `/api/standard-table/{id}/columns?calc_only=1` 加载）
- [x] `aggregation`（聚合方式）：文本输入 → 下拉框（SUM/AVG/COUNT/MAX/MIN）
- [x] `allocation_method`（分摊方式）：文本输入 → 下拉框（direct_aggregate/weighted_average/...）

**2. 异步加载逻辑**
- [x] `loadEditTargetCols(rule)` — 根据 `rule.target_center` 加载目标列，并选中当前值
- [x] `loadEditSourceCols(rule)` — 根据 `rule.source_table_id` 加载源列
- [x] `onEditCenterChange()` — 成本中心变更时重新加载目标列
- [x] `onEditSourceTableChange()` — 源表变更时重新加载源列

**3. 保存守卫**
- [x] `saveRule()` 增加守卫：若列下拉框未加载完（元素不存在），提示"加载中，请稍候"

**修改文件**：`templates/relationship-rules.html`

---

## V0.174 (2026-06-10)

### 管理看板页面样式/功能修复

**目标**：修复管理看板页面 HTML 结构错误、主题冲突、样式优化。

**1. HTML 结构修复**
- [x] 删除 2 处孤儿闭合标签（`</div></nav>`），修复 DOM 结构错误
- [x] 删除导出模态框后的多余 `</div>`

**2. 主题系统修复**
- [x] `common-nav.css` 升级：body/toolbar/search-input/btn-toolbar 全部改用 CSS 变量支持明暗主题
- [x] 新增 `:root` / `[data-theme="light"]` / `[data-theme="dark"]` 变量块
- [x] 导航栏保持深色 chrome 风格不变，工具栏/内容区随主题切换

**3. 动态信息**
- [x] 工具栏版本号：动态显示 `V0.174`（从 `/info` API）
- [x] 工具栏描述：动态显示当前期间（如"数据截止：2026年5月"，从 `/api/periods`）

**4. 侧栏优化**
- [x] 新增「概览」区域：项目总数 + 累计总成本（实时更新）
- [x] 统计卡片样式美化：蓝色调圆角卡片
- [x] 按钮 hover 微动画（平移 2px）

**文件清单**：
- 修改：`templates/index.html`、`static/common-nav.css`、`config.js`

---

### 可视化启动器 + 局域网访问功能

**目标**：提供可视化启动器管理主服务，并支持局域网访问方便公司用户测试。

**1. 可视化启动器（launcher.js，端口9600）**
- [x] 独立启动器服务，管理主服务(9530)
- [x] 仪表板UI（`launcher.html`）：服务状态指示灯、启动/停止/重启按钮、日志查看、LAN访问信息
- [x] API端点：`/api/status`、`/api/start`、`/api/stop`、`/api/restart`、`/api/logs`、`/api/launcher-info`
- [x] 实时日志查看（server.log / error.log），支持自动刷新
- [x] 快捷链接：管理看板/规则编辑/工作区/系统日志

**2. 局域网访问功能**
- [x] 自动检测局域网IP（如 `10.10.60.66`）
- [x] 显示局域网访问地址：`http://10.10.60.66:9530`
- [x] 生成QR码（手机扫码访问）
- [x] 一键复制分享地址

**3. 批处理脚本**
- [x] `start.cmd`：启动主服务（后台）
- [x] `stop.cmd`：停止主服务（杀进程）
- [x] `launcher.cmd`：启动可视化启动器（双击运行）

**文件清单**：
- 新增：`launcher.js`、`templates/launcher.html`、`start.cmd`、`stop.cmd`、`launcher.cmd`
- 修改：`config.js`（V0.172→V0.173）

---

## V0.172 (2026-06-10)

### 规则编辑器重构 — 保存修复 + 列联动 + 中文标签

**目标**：修复保存BUG、列下拉联动校验规则、增加中文标签。

**1. 🔴 修复保存"成功但显示失败"的BUG**
- [x] **根因**：服务器返回 `{id, message}` 但前端检查 `data.success`（不存在）
- [x] 修复：服务器响应加 `success: true`，前端兼容 `data.success || data.id`

**2. 列下拉联动「纳入计算」**
- [x] 源列/过滤列下拉只显示 `include_in_calc=1` 的列（与校验规则页面联动）
- [x] API `GET /api/standard-table/:id/columns?calc_only=1` 新增过滤参数
- [x] 源表选"生产领退料"：32列→12列（仅纳入计算的列）
- [x] 无纳入计算列时提示"请在检验规则中勾选"

**3. 目标列增加中文标签**
- [x] 中间表列 API 返回 `{name, label}` 格式
- [x] 从 `column_label_map.json.bak` 反向映射（英文→中文）
- [x] 目标列下拉显示：`mat_prod_issue (生产工单领料)`
- [x] 过滤列下拉同样支持中文标签

**4. 清理**
- [x] 清理测试规则 #111（乱码，#111 系V0.170测试创建的垃圾数据）
- [x] 清理测试规则 #113~#116

**5. 版本管理**
- [x] V0.170 → V0.171 → V0.172
- [x] 备份 `成本分析系统_V0.168_20260610.zip`

## V0.171 (2026-06-10)

### 规则编辑器重构 — 向导增强 + 系统规则 + 删除功能

**目标**：优化用户体验、增加数据安全、完善规则生命周期管理。

**1. 修复保存失败**
- [x] 定位到 `description` 行 SQL 拼接缺少下一列引号，导致 `display_name` 未引号
- [x] 修复：`"', " +` → `"', '" +`

**2. 系统规则分级**
- [x] `relationship_rules` 新增 `is_system` BIT 字段（default 0）
- [x] 已有 75 条规则全部设为 `is_system=1`（系统默认规则）
- [x] POST API：新规则自动 `is_system=0`（用户规则）
- [x] 前端列表：系统规则显示 🔒 系统 徽标
- [x] 删除保护：系统规则需 `?force=true` 参数

**3. 规则删除功能**
- [x] DELETE API 增加权限检查（系统规则需 force=true）
- [x] 前端删除按钮（系统规则半透明+确认，用户规则直接删除）

**4. Step3 配置表单全面改造**
- [x] **源列**：下拉选择 → 选择源表后自动加载该表所有列
- [x] **目标列**：下拉选择 → 自动加载目标中间表所有列
- [x] **过滤条件**：结构化表单 → 列名下拉 + 运算符选择 + 值输入
- [x] 新增 API：`GET /api/standard-table/:id/columns`（取 standard_table_schema 列名）
- [x] 新增 API：`GET /api/intermediate/:center/columns`
- [x] 新增辅助函数：`onSourceTableChange()`, `loadTargetColumns()`, `loadFilterColumns()`, `addFilterRow()`, `removeFilterRow()`, `collectFilters()`
- [x] HTML/JS 完整性验证通过（div: 165/165, script: 3/3, Syntax OK）

**5. 版本管理**
- [x] V0.169 → V0.170 → V0.171
- [x] 备份 `成本分析系统_V0.168_20260610.zip`

## V0.170 (2026-06-10)

### 规则编辑器重构 — 向导 Bug 修复

**修复问题**：
- [x] **Bug 1：无法选择模板** — `onmouseout` 中 `wizardData.template`（对象）与 `t.template_code`（字符串）比较永远为 false，导致点击后鼠标移出时边框颜色被重置。修复为 `(!wizardData.template || wizardData.template.template_code !== t.template_code)`
- [x] **Bug 2：Step2 下一步无效** — 代码引用 `document.getElementById('wizEnabled').checked` 但 HTML 中缺少该元素，导致 TypeError。已在 Step 2 中新增「启用规则」复选框
- [x] HTML 标签平衡检查通过（div: 152/152 ✅）
- [x] JavaScript 语法检查通过（2个 script 块 ✅）
- [x] 版本号升级 V0.169 → V0.170

## V0.169 (2026-06-10)

### 规则编辑器重构 — 新增规则向导 Bug修复

**目标**：修复新增规则向导中的bug，确保功能正常工作。

**今日完成**：
- [x] 修复 `collectConfigData()` 函数中缺少 `weighted_average` 模板处理代码的bug
  - 原代码从 `direct_aggregate` 直接跳到 `weighted_average_subtract`，缺少 `weighted_average` 处理
  - 已添加 `weighted_average` 模板的 `source_table_id/source_column/target_column/allocation_basis/filters_json` 收集逻辑
- [x] HTML 标签平衡检查通过（div: 151/151, script: 3/3, style: 1/1）
- [x] JavaScript 语法检查通过（2个script块均无语法错误）
- [x] 版本号升级 V0.168 → V0.169
- [x] 备份 `成本分析系统_V0.168_20260610.zip`

**测试准备**：
- 新增规则向导功能已就绪，等待用户测试
- 测试重点：5个模板类型（direct_aggregate/weighted_average/weighted_average_subtract/weighted_average_add/custom_sql）的向导流程

## V0.168 (2026-06-09)

### 规则编辑器重构 — 规则模板库 Phase 1

**目标**：降低规则配置门槛，让财务/业务人员能独立配置规则。

**今日完成**：
- [x] 创建 `rule_templates` 表（含 template_code/name/description/icon/color/config_schema/example_rule_id）
- [x] 插入 5 种模板定义数据：
  - direct_aggregate (直接归集) - 示例规则 #80
  - weighted_average (加权平均分摊) - 示例规则 #28
  - weighted_average_subtract (加权平均分摊-减项) - 示例规则 #24
  - weighted_average_add (加权平均分摊-加项) - 示例规则 #110
  - custom_sql (自定义SQL) - 示例规则 #20
- [x] 实现 `GET /api/rule-templates` API（返回所有模板及 config_schema）
- [x] 前端规则列表页添加"模板类型"列（`relationship-rules.html`）
  - 表头添加"模板类型"列（第180-189行）
  - `renderTable()` 函数添加模板类型渲染（第292-295行）
  - 添加 `getTemplateType()` 函数判断规则模板类型（第314-327行）
  - 添加 CSS 样式 `.badge-template` 及各种模板类型颜色（第129-135行）
- [x] 备份 `成本分析系统_V0.167_20260609.zip`

**下一步**：
- [ ] 前端规则列表页添加"模板类型"列
- [ ] 实现"新增规则"向导（4步：选择模板→基本信息→配置规则→确认保存）
- [ ] 实现规则预览功能（试运行）

## V0.167 (2026-06-08)

### 管理看板 + 工作区期间标签修复 — 显示5月

**问题**：新增 202605 引擎跑完后，管理看板和工作区的期间选择器标签仍显示"4月"，虽然后端已正确返回 202605 数据，但用户无法从标签判断当前显示的是哪个月。

**根因**：V0.166 的 `loadCurrentPeriod()` 只更新了 `data-ym` 属性，未更新 `<option>` 标签文本。

**修复**：
- **`index.html`**：重写 `loadCurrentPeriod()` — 完全重新生成 `<option>` 元素，标签含正确的年月（如"本期（2026年05月）"）
- **`workspace.html`**：新增 `loadCurrentPeriodLabel()` — 从 `/api/periods` 获取当前期间后更新三个选项标签，在 `init()` 中最早执行

## V0.166 (2026-06-08)

### 多页面期间适配 — 新增期间后其他模块显示新数据

**问题**：新增 202605 期间引擎跑完后，管理看板、中间表、汇总表等工作区页面仍显示 202604 旧数据或空白。

**根因**：多个页面/API 硬编码了 `year_month=202604`，且 `cost_summary_v2` 只有"本期"period_type，缺少"期初""累计"行。

**修复**：
- **Step 5 关账逻辑扩展**：同步生成 `cost_summary_v2` 的"期初"和"累计" period_type 行（含 `internal_total` / `sale_total`），确保 workspace/summary API 能查到全部三期数据
- **`/api/summary`**：自动检测最新 `year_month` 替代硬编码 `202604`
- **`/api/intermediate` + `/api/intermediate/export`**：默认期间从 `202603` 改为自动取最新有数据的期间
- **`intermediate.html`**：期间下拉框从硬编码 `202603/202604` 改为从 `/api/periods` 动态加载
- **`index.html`（管理看板）**：期间选择器 `data-ym` 属性从 API 动态获取当前期间
- 数据库 202605 期已手动生成期初/累计行（539×3 行）

## V0.165 (2026-06-08)

### 关账同步 accounting_periods — 新建期间按钮修复

**问题**：引擎 Step 5 关账后，页面显示「已关账」，但点击「新建期间」按钮弹出错误提示「状态为 IDLE，必须关账后才能新建期间」。

**根因**：Step 5 关账只更新了引擎状态机（`period_status` 表 → `CLOSED`），没有同步更新 `accounting_periods` 表（仍为 `IDLE`）。而「新建期间」按钮 (`showOpenModal`) 和 `POST /api/periods/open` 都检查的是 `accounting_periods.status`。

**修复**：
- Step 5 关账处理块（`POST /api/engine/execute-step`）新增同步逻辑：
  - 计算 `cost_summary_v2` 期末余额和累计（`closing_balance_*` / `cumulative_*`）
  - 更新 `accounting_periods` 表状态为 `CLOSED`，记录关账人/时间
- `/api/periods` 现在正确返回 `"status":"CLOSED"`
- 数据库 202604 期已手动同步修复

## V0.164 (2026-06-08)

### 标注版Excel三色标记真正生效

**问题**：下载的标注版Excel中没有三色标记（黄=空/红=未匹配/绿=已清洗）。

**根因**：V0.161 三色标记只加在了直接下载端点（`?annotated=1`），但前端实际下载走的是 SSE 进度端点（`annotated-progress`），该端点完全没有三色逻辑。

**修复**：
- `annotated-progress` 端点补全三色标记逻辑：清洗状态列 + 黄/红/绿整行填色
- 两个端点统一使用动态列名（从 `cleanup_report.project_code_column` 读取），避免硬编码"项目编号"
- 列名别名映射（`column-name-aliases.json`）同步到进度端点
- 过滤内部字段（`_` 前缀）避免 `_project_code` 等出现在 Excel 数据列

## V0.163 (2026-06-08)

### 一键建立状态持久化 — 已建立不再重复提示

**问题**：一键建立项目号后关闭页面再打开，又变回「➕ 一键建立」，无法区分已建立/未建立。

**修复**：
- `GET /api/engine/imports/:importId/errors` 返回 cleanup 时动态查询 materials 表
- 未匹配编码标记 `actual_status`: `need_create`(未建立) / `created`(已建立)
- 前端按 status 渲染：未建立→蓝色「➕ 一键建立」按钮，已建立→绿色「✅ 已建立 ✨需重新导入」提示
- 一键建立成功后自动刷新弹窗内容（`currentViewImportId`），无需手动刷新页面

## V0.162 (2026-06-08)

### 查看校验持久化 — 一键建立随时可用

**问题**：导入后的清洗报告中的「一键建立」按钮关闭页面后无法复现，只能重新导入。

**修复**：
- `standard_import_data` 表新增 `cleanup_report` 列，导入时持久化清洗报告
- `GET /api/engine/imports/:importId/errors` 接口新增返回 `cleanup` 字段
- 「查看校验」弹窗现在也展示项目编码清洗报告，包含「一键建立」按钮
- 关闭页面重新打开后，点击任意表的「查看校验」即可看到未匹配编码并建立

## V0.161 (2026-06-08)

### 标注Excel三色标记 + 一键建立缺失项目号

**标注版Excel增强**：
- 新增「清洗状态」列（绿色表头），位于数据列和「校验结果」之间
- 🟡 **黄色**标记空项目编号行（371行）→ 提示"空项目号"
- 🔴 **红色**标记无法匹配的项目编号行（38行，DR99/00001）→ 提示"未匹配: XXX"
- 🟢 **绿色**标记清洗成功的项目编号行（196行）→ 提示"已清洗: 原始 → 清洗后"
- 校验错误红色标记优先级最高，覆盖清洗颜色
- 修复 Content-Disposition 双编码导致500错误
- 修复 standard_table_schema 查询列名（display_order/column_name）
- 修复 schema 列名与 row_data 键名不匹配（行政单元编号→行政单元编码等别名映射）
- 过滤 row_data 中的内部字段（`_`前缀）

**一键建立缺失项目号**：
- 新增 `POST /api/projects/quick-create` API（接受 project_code + dept_name）
- 导入弹窗清洗报告中，未匹配项目编码按编码聚合显示
- 每行增加「➕ 一键建立」按钮，点击即创建项目到 materials 表
- 自动计算 fixed_code，默认状态=进行中
- 建立后提示重新导入该表以使清洗生效

**未来优化方向（已记录）**：
- Plan B：引擎页面统一「待建立项目」面板，汇总所有表的未匹配编码，支持批量建立

## V0.160 (2026-06-08)

### 7 Bug修复 + 引擎异步化 + 基准数据体系

- **Bug#1** 引擎 Step3/4 前端超时 → 异步+进度轮询（engineTasks Map + _processEngineStepAsync + 前端进度模态框）
- **Bug#2** 校验Excel下载连接中断 → 完整实现标注Excel生成（SSE生成 + 缓存下载 + errors?annotated=1路径）
- **Bug#3** 数据准备摘要 undefined 表名 → SQL加JOIN获取display_name/module，属性名改为name/display/module
- **Bug#4** Step 1 状态显示「进行中」→ 改为「已完成」+complete样式
- **Bug#5** 标准表排序混乱 → DB修复 table_order（09从11→9）
- **Bug#6** 表12 归入「其他导入」→ DB修复 module（制造费用→其他导入）
- **Bug#7** period_status 未随 init 重置（已确认修复）

**基准数据体系**：每次跑完引擎导出 data/benchmark/ 便于多轮对比

## V0.159 (2026-06-08)

### 导入进度条 + 成本统计修复

**背景**：用户导入1315条项目信息后发现在页面等待无反馈，且「有成本数据」异常显示2。

**功能新增：导入进度条**
- 所有三个信息维护页面（项目信息/部门中心对应表/科目大类对应表）导入均增加实时进度条
- 后端改为异步任务模式：POST 导入立即返回 taskId，后台处理并实时更新进度
- 前端轮询 `/api/import/progress/:taskId`（500ms 间隔），显示进度百分比和统计
- 进度条渐变色（蓝→绿），含旋转 spinner、实时新增/更新/错误计数

**Bug 修复：有成本数据统计异常**
- 根因：`cost_summary_v2` 残留 2 条测试数据（year_month=202609, cost_total=0）
- 清理残留数据
- 查询改为 `cost_count > 0` 过滤（仅统计真正有成本的记录）
- 同时修改了列表查询和单项目查询两处 SQL

**后端架构**：
- `importTasks` Map：内存中管理所有导入任务（TTL 30分钟，每10分钟清理）
- `/api/import/progress/:taskId`：提供任务进度查询
- 三个导入端点重构为 `_processProjectImport` / `_processDeptImport` / `_processAccountImport` 后台处理函数

**前端（3个模板）**：
- projects.html / dept-mappings.html / account-categories.html
- 统一的进度条 CSS + 模态框 HTML + `pollImportProgress` JS 函数

**变更文件**：
- server.js: +200行（进度追踪 + 3端点重构 + cost_count修复）
- templates/projects.html: +150行
- templates/dept-mappings.html: +150行
- templates/account-categories.html: +150行
- config.js: V0.158→V0.159
- CHANGELOG.md: V0.159条目

---

### 项目名称自动匹配规则 + 导入增强

**背景**：用户导入项目信息时只填项目编码，系统应自动根据编码前缀匹配项目名称（如 KWP→光伏，KWF→面板）。

**功能新增**：
- 项目信息页面新增「命名规则」面板（点击统计条 📋 命名规则 按钮展开）
- 支持新增/编辑/删除 编码前缀→项目名称 规则
- 每条规则可单独启用/停用
- 编码前缀匹配规则优先最长匹配，大小写不敏感

**后端 API（4个新路由）**：
- GET /api/project-name-rules — 获取所有命名规则
- POST /api/project-name-rules — 新增规则（prefix + project_name + description）
- PUT /api/project-name-rules/:id — 编辑规则（含启用/停用）
- DELETE /api/project-name-rules/:id — 删除规则

**导入增强**：
- `/api/projects/import` 在项目名称为空时自动根据编码前缀匹配名称
- Excel 中手动填写的项目名称优先于自动匹配

**新增文件**：
- `data/project-name-rules.json` — 预设 7 条初始规则（KWP/KWF/KWT/KWS/KWM/KT/KHF）

**前端 (templates/projects.html)**：
- 统计条右侧新增「命名规则」按钮
- 可折叠命名规则面板（表格形式展示所有规则）
- 规则编辑 Modal（编辑前缀/名称/说明）
- 模板导入时展示自动匹配结果提示

---



### 校验规则页面新增清洗规则统一管理

**背景**：项目编码清洗器 V3.0 缺少可视化页面，三大信息表未来也会有各自的清洗规则，需要统一管理入口。

**设计原则**：清洗规则聚焦数据转换（清理->标准化->映射），校验规则聚焦格式检查；清洗在前修正，校验在后确认；三大信息表 + 标准表共用同一套规则体系。

**前端 (templates/rules.html)**：
- 左侧边栏「系统规则」下新增「清洗规则」nav-item（蓝色水滴图标）
- 展开子项：项目编码清洗 (V3.0) | 部门编码清洗 (规划) | 科目编码清洗 (规划)
- 右侧面板：9步降级管道可视化（绿色=普通，橙色=priority fixed_code，红色=错误过滤）
- 管道统计卡片：项目信息记录数、固定编码唯一数、数字索引条目数
- 编码测试器：输入编码 -> POST pipeline -> 显示每一步匹配方法+清洗结果

**后端 (server.js)**：
- GET /api/rules/cleaning — 读取清洗规则配置
- PUT /api/rules/cleaning — 保存清洗规则配置
- GET /api/rules/cleaning/pipeline — 管道元数据 + materials 缓存统计
- POST /api/rules/cleaning/test — 测试编码清洗管道（normalizeProjectCode）

**新增文件**：data/cleaning-rules.json（3条规则，含完整10-step pipeline定义）

---

## V0.156 (2026-06-05)

### 三大信息表 — 模板导出/数据导出/Excel导入 全覆盖

**背景**：项目信息、部门中心对应表、科目大类对应表三大信息表均需模板下载、数据导出、Excel批量导入功能，方便用户自助维护基础数据。

**API 新增（3表 x 3操作 = 9个路由）**：

| 表名 | 模板下载 | 数据导出 | Excel导入 |
|------|----------|----------|----------|
| 项目信息 | GET /api/projects/template | GET /api/projects/export | POST /api/projects/import |
| 部门中心对应表 | GET /api/dept-mappings/template | GET /api/dept-mappings/export | POST /api/dept-mappings/import |
| 科目大类对应表 | GET /api/account-categories/template | GET /api/account-categories/export | POST /api/account-categories/import |

**功能特性**：
1. 模板下载：空白Excel，中文表头，列宽预设
2. 数据导出：从DB直接查询，Excel格式，列名与模板一致
3. 批量导入：base64传Excel -> 解析 -> upsert（按唯一字段：材料编码/行政单元编码/科目编码）
4. 所有Content-Disposition使用 filename*=UTF-8 编码，支持中文文件名

**前端更新**：
- dept-mappings.html：工具栏新增 模板/导出/导入 三按钮 + JS函数
- account-categories.html：工具栏新增 模板/导出/导入 三按钮 + JS函数
- projects.html：已有模板/导出/导入，本次补全后端POST /api/projects/import路由

**路由安全**：静态路径（/template, /export, /import）均置于参数化路由（/:code, /:id）之前，避免被捕获。

---

## V0.155 (2026-06-08)

### 关账与期间管理 — DDL 执行

**背景**：为支持多期间关账管理，需新建会计期间表、为业务表添加期间字段。

**DDL 执行内容**：
1. ✅ 新建 `accounting_periods` 表（会计期间主表）
   - 字段：`id/year_month/status/period_label/start_date/end_date/is_current/created_by/created_at/closed_by/closed_at/reopened_by/reopened_at/note`
   - 索引：`IX_accounting_periods_year_month/status/is_current`
2. ✅ 新建 `period_open_log` 表（开账操作日志表）
   - 字段：`id/year_month/operator/operate_type/from_period/operated_at/note`
3. ✅ `materials` 表添加 `year_month CHAR(6) NOT NULL` 字段
   - 现有数据填充默认值 `202604`
   - 创建索引 `IX_materials_year_month`
4. ✅ `cost_summary_v2` 表添加期初/累计/期末字段
   - `opening_balance_material/labor/oh DECIMAL(18,2) DEFAULT 0`
   - `cumulative_material/labor/oh DECIMAL(18,2) DEFAULT 0`
   - `closing_balance_material/labor/oh DECIMAL(18,2) DEFAULT 0`
5. ✅ 初始化 `accounting_periods` 第一条记录（`202604, CLOSED`）
6. ✅ 更新 `202604` 期 `cost_summary_v2` 的 `cumulative_*` 和 `closing_balance_*` 字段
   - `cumulative_material = material_grand_total`
   - `closing_balance_material = material_grand_total`

**验证结果**：
- `accounting_periods` 表：1条记录（202604, CLOSED）
- `period_open_log` 表：已创建
- `materials.year_month` 字段：NOT NULL，0条空值
- `cost_summary_v2` 新字段：已全部添加
- `202604` 期数据：`cumulative_material = material_grand_total` ✅

**备份**：`backups/成本分析系统_V0.154_pre_period_ddl_20260608.zip`

---

## V0.154 (2026-06-05)

### 工作区列排序重构（根因修复 v4）

**问题**：V0.152/V0.153 在 renderTable 中"按需补全"列顺序，但补全逻辑在排序时执行，存在竞态和状态不一致。

**根因**：columnOrder 来自 localStorage 拖拽快照，不完整。renderTable 内补全只在列排序时生效，但页面初始化路径（loadColumnPrefs）不补全，导致每次页面加载后 columnOrder 仍然不完整。

**重构方案**：
- 新增 `WS_VERSION` 常量 + localStorage 版本检测 → 版本变更自动清空旧 columnOrder
- 新增 `rebuildColumnOrder()` 函数 → 在 `loadColumnPrefs` 中基于 columnMeta 补全 columnOrder
  - 删除旧版已失效字段
  - 按 allFields 自然顺序插入缺失字段
  - 保留用户拖拽自定义的相对顺序
- `renderTable` 排序简化为直接使用 columnOrder（不再运行时补全）
- 新增 `console.log` 调试输出

**关键变更点**：
- `loadColumnPrefs`：增加版本检测 + rebuildColumnOrder
- `renderTable`：移除复杂的 auto-complete 逻辑，简化为纯排序
- 新增 `WS_VERSION = 'V0.154'` 常量

## V0.153 (2026-06-05)

### 工作区列排序修订（根因修复）

**问题**：V0.152 将 fallback=9999 改为 `columnOrder.length + allColumns.indexOf()` 后仍不够。当 columnOrder 由拖拽初始化时只含当时可见列，后续勾选的列不在 columnOrder 中，fallback 位置 ≥ columnOrder.length，仍在所有已有列之后。

**根因**：`columnOrder` 不完整——只有拖拽时可见的列。新勾选的列缺失，排序时全部堆到右侧。

**修复**：`renderTable` 中排序前自动补全 columnOrder——检测 visibleCols 中缺失的列，基于 `columnMeta` 的全字段顺序（与后端 allFields 一致）找到正确插入位置，插入后自动保存。

## V0.152 (2026-06-05)

### 工作区汇总表列排序修复

**问题**：勾选左侧导航中的列后，新列被排到表格最右侧（position=9999），逐条向右累积而非按自然顺序排列。
**根因**：`renderTable` 中 `columnOrder`（拖拽列后保存的顺序）未包含新勾选的列，排序时 fallback 为 9999。
**修复**：`templates/workspace.html` line 797 — fallback 从 `9999` 改为 `columnOrder.length + allColumns.indexOf(列名)`，确保新列排在已拖拽排序的列之后，但保持 `allColumns` 的自然顺序。
**备份**：`backups/成本分析系统_V0.151_pre_column_sort_fix_20260605.zip`

## V0.151 (2026-06-05)

### 关系规则编辑器重构 — 完成

**规则清理**：
- 删除32条重复/废弃规则（106→74条）：26条旧版制造费用规则（已有新版替代）+ 3条废弃(order=0) + 1条#52（被#110替代）+ 1条#76（保留，名称改为"售后工时光伏"）+ 1条自动清理
- 全部74条 `target_column` 转英文（34条首次转换 + 12条手动转换）
- 规则备份：`backups/rules_backup_20260605.sql`

**数据库DDL**：
- `relationship_rules` 表新增 `display_name`(NVARCHAR)、`phase`(INT) 字段
- 全部74条填充 display_name（反向映射 column_label_map）和 phase（1=材料/2=工时/3=制费）
- 阶段分布：材料16条 + 工时18条 + 制费40条

**后端（server.js）**：
- POST/PUT 路由支持 `display_name`、`phase` 字段读写

**前端（relationship-rules.html）**：
- #列改为规则ID显示
- 中心列旁加阶段标签（phase1/2/3 不同颜色）
- 目标列显示 display_name（hover 显示英文 target_column）
- 源表ID：数字输入框→下拉框（含表名）
- 编辑表单新增：阶段下拉、显示名称、源表下拉
- 详情页显示阶段和英文列名
- rule_order 标签改为"执行顺序"
- CSS 新增 phase-badge、rule-id 样式

**引擎清理（executor.js）**：
- 移除 `labelToKey()` 函数和 `COLUMN_MAP` 加载逻辑
- `rule.target_column` 直接使用英文列名（不再做中文→英文映射）
- `column_label_map.json` → 备份为 `.bak`

**备份**：`backups/成本分析系统_V0.150_pre_relationship_editor_20260605.zip`（回退快照）

## V0.150 (2026-06-05)

### Step 4 分中心汇总列补齐 — 12 列

**背景**：`cost_summary_v2` 有 12 个分中心拆分列（`prod_material_total`、`prod_labor_total`、`rd_material_total`、`internal_material`、`sale_material` 等），Step 4 已通过 `computeSubtotals()` 算出值但漏写了这 12 列，导致全部为零。

**修复**（`engine/executor.js`）：
- 新增 `int_mat` / `int_lab` / `int_oh` 变量（internal = mfg + rd）
- UPSERT 的 SET/INSERT 子句补齐 12 个分中心汇总列参数绑定
- 涉及列：`prod_material_total`, `prod_labor_total`, `prod_oh_total`, `rd_material_total`, `rd_labor_total`, `rd_oh_total`, `internal_material`, `internal_labor`, `internal_oh`, `sale_material`, `sale_labor`, `sale_oh`

### V0.149 列名清洗生效验证

**根因确认**：V0.149 列名清洗代码已写好，但服务跑的是旧版 V0.144 代码未重启。重启后表10 `部门编号`→`行政单元编码` 清洗生效，14条人工费用规则全部命中，`labor_grand_total` 从 0 变为 6,308,291。

**数据验证结果**（202604 期次，537 项目）：
- material_grand_total: 37,597,993 ✅
- labor_grand_total: 6,308,291 ✅
- oh_grand_total: 4,197,414 ✅
- cost_total: 48,103,698 ✅

**仍为零的列**：`lab_*_outsource` 系列（外协直接归集/分摊列）—— 外协数据仅 3 行（表11），且当前只写到制费列。

## V0.149 (2026-06-05)

### 列名统一清洗机制 — 行政单元编码/名称

**背景**：不同标准表对同一概念使用不同列名（`部门编号`/`行政单元编号`/`部门名称`/`领料部门名称` 等），规则中也混用，维护成本高且容易出错。

**新增文件**：
- `engine/column-name-aliases.json` — 列名别名映射表（标准列名 → 各表变体列表）
- `engine/column-name-cleaner.js` — 导入时自动清洗模块（`normalizeImportData` / `normalizeRow`）

**导入流程变更**（server.js）：
- 导入 pipeline 新增列名清洗步骤（在项目编码清洗之前）
- 返回 `column_cleanup` 报告

**规则批量更新**：

| 旧列名 | 新列名 | 影响规则数 |
|--------|--------|-----------|
| `部门编号` (36) | `行政单元编码` | 49 条 |
| `行政单元编号` (13) | `行政单元编码` | |
| `部门名称` (15) | `行政单元名称` | 17 条 |
| `领料部门名称` (2) | `行政单元名称` | |

**总计 66 条规则、66 处列名统一**，`领料类型`（2 处）非部门概念，保留不变。

**标准列名规范**（之后所有规则统一使用）：
- `行政单元编码` — 对应 `department_center_mapping.dept_code`
- `行政单元名称` — 对应 `department_center_mapping.dept_name`

**扩展性**：未来新表出现新的变体列名，只需在 `column-name-aliases.json` 加一行映射即可。

---

## V0.148 (2026-06-05)

### 外协8条规则（#23~#36）逐条核对修复

**背景**：表11外协费用表重新导入（列名从`分摊金额`→` 分摊金额 `带空格），表10制造费用表列名是`部门编号`（非`行政单元编号`）。

**修复内容**（6条规则，共14处）：

| 规则 | 修复项 | 修复前 | 修复后 |
|------|--------|--------|--------|
| #23 研发外协机械归集 | 列名 | `细分` eq `机械项` | `研发细分` eq `机械` |
| #23 | source_column | `分摊金额` | ` 分摊金额 ` |
| #25 研发外协电气归集 | 列名 | `细分` eq `电气项` | `研发细分` eq `电气` |
| #25 | source_column | `分摊金额` | ` 分摊金额 ` |
| #31 厂内生产外协归集 | source_column | `分摊金额` | ` 分摊金额 ` |
| #26 研发外协电气分摊 | 科目过滤 | `科目名称` eq `"劳务费"` | `科目编号` in 5个劳务费科目 |
| #26 | custom_sql | null | subtract `lab_rd_elec_outsource` |
| #32 厂内生产外协分摊 | 部门过滤 | `部门名称` eq `"生产中心"` | `部门编号` in 17个行政单元 |
| #32 | 科目过滤 | `科目名称` eq `"劳务费"` | `科目编号` in 5个劳务费科目 |
| #32 | custom_sql | null | subtract `lab_prod_outsource_direct` |
| #36 售后外协分摊 | 部门过滤 | `部门名称` eq `"售后中心"` | `部门编号` in 4个售后行政单元 |
| #36 | 科目过滤 | `科目名称` eq `"劳务费"` | `科目编号` in 5个劳务费科目 |
| #36 | custom_sql | null | subtract `lab_as_outsource_direct` |

**重要发现**：
- 导入 row_data 键名为 `部门编号`（非 `行政单元编号`），#24 等旧规则用 `行政单元编号` 过滤—在无匹配数据时"碰巧"不报错，但需后续统一修正
- 表12列 ` 分摊金额 ` 首尾有空格，`parseFloat(rowObj["分摊金额"])` = NaN→0，静默吞数据

**劳务费5科目**：51010601, 51010602, 51010603, 51010604, 51010699
**生产中心17部门**：KZ080101~KZ080312 + KZ100201~KZ100203
**售后中心4部门**：KZ040101, KZ040202, KZ040301, KZ040302

---

## V0.147 (2026-06-05)

### 厂内物料消耗规则（#110）

| # | 规则名 | order | 目标列 | 部门 | 科目数 | 分摊依据 |
|---|--------|:---:|--------|------|:---:|------|
| #110 | 厂内物料消耗 | 110 | `oh_prod_material_consumption` | 27生产+3研发 | 5 | `lab_prod_hours` |

- `weighted_average`，源表 `standard_mfg_cost`(id=10)，源列 `本期发生`
- 5科目：510129/510130/510133/660429/660430（来自 `account_category_mapping` 物料消耗）
- **减除列**：`mat_rd_dept_issue`（研发领料），中心 `intermediate_rd`
- **加回列**：`mat_rd_return`（研发退料），中心 `intermediate_rd`
- `custom_sql` 字段存储 JSON：`{"subtract_column":"mat_rd_dept_issue","subtract_center":"intermediate_rd","add_column":"mat_rd_return","add_center":"intermediate_rd"}`

### 引擎扩展：weighted_average 支持 add_column（加回）

- `executeWeightedAverageRule` 新增 `add_column`/`add_center` 解析（line 591-606）
- 减除（subtract）在加回（add）之前执行，顺序：源总额 - 减除 + 加回 = 分摊基数
- 返回消息展示：`源总额=原始 - 减除 + 加回 = 最终`

### 验证结果（Step 3→4，202604）

| 表 | `oh_prod_material_consumption` 总额 | 行数 | 状态 |
|---|:---:|:---:|:---:|
| `intermediate_mfg` | ¥-55,304.62 | 211 | ✅ |
| `cost_summary_v2` | ¥-55,304.62 | 543 | ✅ |

- 中间表 → 汇总表 **0 偏差**
- 减除/加回未生效（`intermediate_rd.mat_rd_dept_issue` 为 null，`mat_rd_return`=0），待 Step 3 跑通研发领料规则后生效

---

## V0.146 (2026-06-04)

### 厂内制造费用三大类规则（#107-#109）

| # | 规则名 | order | 目标列 | 部门 | 科目数 | 分摊依据 |
|---|--------|:---:|--------|------|:---:|------|
| #107 | 厂内办公费 | 105 | `oh_prod_office` | 27生产+3研发 | 9 | `lab_prod_hours` |
| #108 | 厂内劳保费 | 106 | `oh_prod_labor_protection` | 27生产+3研发 | 4 | `lab_prod_hours` |
| #109 | 厂内-其他 | 107 | `oh_prod_other` | 27生产+3研发 | 43 | `lab_prod_hours` |

- 三条均为 `weighted_average`，无减除列，纯加权分摊
- 源表：`standard_mfg_cost` (id=10)，源列：`本期发生`
- 部门/科目均硬编码 IN，来源 `department_center_mapping` + `account_category_mapping`
- 目标列已在 `intermediate_mfg` 中存在，`column_label_map.json` 已注册

### 引擎验证结果（Step 3→4，202604）

| 列 | intermediate_mfg | cost_summary_v2 | non_zero | 状态 |
|---|:---:|:---:|:---:|:---:|
| `oh_prod_office` | ¥14,931.23 | ¥14,931.23 | 131/211 | ✅ |
| `oh_prod_labor_protection` | ¥51,694.89 | ¥51,694.89 | 131/211 | ✅ |
| `oh_prod_other` | ¥1,478,670.77 | ¥1,478,670.77 | 131/211 | ✅ |

- 中间表 → 汇总表 **0 偏差**，三列数据完美传导
- 131 个有工时项目参与加权分摊，211 total

## V0.145 (2026-06-04)

### 租赁费规则清理 & 执行
- **禁用旧规则** #53 #54 #59 #70（目标列为中文名，中间表无对应列，跑也白跑）
- **启用新规则** #98-#101，用科目编号精确匹配 6 个租赁费科目（51011201~66021299）
- **重新跑引擎 Step 3→4**，租赁费结果：

| 规则 | 目标列 | 行数 | 金额 | 状态 |
|------|--------|------|------|------|
| #98 研发-机械 | oh_rd_mech_rental | 0 | ¥0 | ✅ 无源数据 |
| #99 研发-电气 | oh_rd_elec_rental | 71 | ¥25,941.30 | ✅ |
| #100 生产中心 | oh_prod_rental | 131 | ¥1,797.82 | ✅ |
| #101 售后中心 | oh_as_rental | 362 | ¥100,591.67 | ✅ |

- 分摊基础：各中心按对应工时 weighted_average
- **任务列表清理**：376→10 个有效工作项，删除 366 个历史僵尸/已完成任务

## V0.144 (2026-06-03)

### 福利费规则 #41-#43 完成
- **#41 机械福利费**：KZ030202+030203，14个福利费科目编码，加权平均 → `oh_rd_mech_welfare`，¥42,909.70 ✅
- **#42 电气福利费**：KZ030206，14个福利费科目编码，加权平均 → `oh_rd_elec_welfare`，¥25,525.08 ✅
- **#43 厂内福利费**：27生产部门，14个福利费科目编码，加权平均 → `oh_prod_welfare`，¥315,902.54 ✅
- 科目编码来源：`account_category_mapping WHERE account_category='福利费'` → 14个叶子编码（含660405）
- 分摊基础：#41 `col_85`(机械工时)，#42 `col_86`(电气工时)，#43 `col_93`(生产工时)

### 科目编码铁律强化（写入 MEMORY.md）
- **必须从 `account_category_mapping` 取官方 `account_code` 全部编码**，不多不少不自行增减
- **严禁用中文名称匹配**（`contains_any`/`eq` 中文），只用精确编码 IN
- **严禁用父级编号代替子级**，必须全部叶子编码
- 写完后必须对照 `account_category_mapping` 逐一验证

### 引擎全链路测试
- Step 1→4 全链路重置重跑，74条规则全部执行，0 skip 0 error
- 四大工时(生产/售后/机械/电气) intermediate↔cost_summary_v2 完全一致 ✅
- 7条制造费用规则(#37-#43) 4条精确匹配，3条福利费浮点误差<0.1元
- 成本总计：¥46,266,898.50（材料¥37,597,993.23 + 人工¥6,208,289.48 + 制费¥2,460,615.79）

---

## V0.143 (2026-06-03)

### 关键Bug修复
- **#39/#40 用错字段**：之前取的 N列 `other_outbound_center`（其他出库部门归集），应取 O列 `expense_center`（制费分摊部门归集）
  - 两个字段值完全不同：`other_outbound_center`=42部门 vs `expense_center`=30部门（研发3+生产27）
- **页面错别字修正**：`dept-mappings.html` O列表头 "副费分摊部门归集集" → "制费分摊部门归集"

### 验证结果
| 规则 | 科目数 | 部门数 | 结果 | 确认 |
|------|--------|--------|------|------|
| #39 折旧 | 7 | 30 | ¥287,672.03 | ✅ |
| #40 动力 | 6 | 30 | ¥120,365.67 | ✅ |

### 制费分摊规范化
- 部门筛选：严格用 `expense_center` 字段，WHERE IN ('研发中心','生产中心')
- 科目筛选：严格用 `account_category_mapping` 的 `account_category` 归类

## V0.141 (2026-06-03)
## V0.142 (2026-06-03)

### 规则更新
- **#39 折旧摊销**：过滤条件改为 部门编号 IN (42个行政编码) + 科目编号 IN (7个折旧科目)
  - 从 department_center_mapping O列="研发中心/生产中心" 查行政编码
  - 从 account_category_mapping 科目大类="折旧摊销" 查科目编号(510117,510118,510119,660117,660217,660218,660417)
  - 按厂内生产工时(col_93)加权平均分摊
  - 结果：209项目，¥358,220.74
- **#40 动力费**：过滤条件改为 部门编号 IN (42个行政编码) + 科目编号 IN (6个动力科目)
  - 科目编号：51010801,51010802,66020801,66020802,66040801,66040802
  - 结果：209项目，¥126,861.78

### 规范化
- 确立规则：制费分摊类规则统一用 部门编号+科目编号 精确匹配，通过映射表查询，不靠中文名称
- engine/executor.js already had proper trim() for eq/ne (V0.141 fix)

### 制造费用进度
- 包装列 ✅ (V0.141)
- 折旧列 ✅ (V0.142)
- 动力列 ✅ (V0.142)
- 进度：3/39 列完成


### 制造费用-包装列规则优化（#37 #38）

**1. 品名过滤精确化**
- #37, #38: `品名 contains "整机包装费用"` → `品名 eq "整机包装费用"`

**2. 项目编号分流逻辑（核心变更）**
- **#37 包装直接归集**: 新增 `项目编号 ne ""` — 带项目编号的直接归集到对应项目
- **#38 包装-分摊**: 新增 `项目编号 eq ""` — 不带项目编号的公共包装费汇总后按厂内生产工时分摊
- 分流依据：表3 AD列项目编号有无

**3. 分摊基准确认**
- #38 `allocation_basis = col_93`（`lab_prod_hours`厂内生产工时）— 已有配置不变
- BOSS确认使用 cost_summary_v2 中已统计的厂内生产工时，比直接用表6原始数据更准

**4. 单据名称补充** — 数据中"包工点工出库单分摊"缺少末尾"单据"二字，补入过滤列表

**5. 引擎 Bug 修复（2处）**
- Step 3 阻断逻辑: `testMode.bypass_validation = true` 未生效 → `cfg.testMode?.bypass_validation` 放行
- **filter eq/ne trim 修复**: ERP 空字段导出为空格 `" "` 而非空字符串 `""` → `matchCondition` 中 `eq`/`ne` 操作符改为 `String().trim()` 比对
  - 影响: 解决了 #38 项目编号=空(`" "`) 匹配不到 `eq ""` 的问题

### 验证结果
| 规则 | 产出 | 备注 |
|------|------|------|
| #37 包装直接归集 | 11条, ¥703,172.93 | 全部带项目编号 |
| #38 包装-分摊 | 131条, ¥22,700.91 | 按厂内生产工时分摊（原始 ¥22,700.88，差 0.03 舍入） |

---

## V0.140 (2026-06-03)

### 退料规则 SUM_NEG 统一 + #18 研发部门退料修复

**1. 退料聚合方式统一 —— 7/7 全部 SUM_NEG**
- #16 (客服部门退料) `SUM` → `SUM_NEG`: ¥847,173.37 → **-¥847,173.37**（退料减成本）
- #18 (研发部门退料) `SUM` → `SUM_NEG` + 25编码精确匹配
- 现有 SUM_NEG 规则: #7,8,9,14,15 — 本次补全 #16,18，7条退料规则全部统一

**2. #18 filters 编码化**
- `行政单元名称 eq 研发` → `行政单元编号 in` 25个研发编码（来自 department_center_mapping, other_outbound_center='研发中心'）

**3. 引擎验证**
- `mat_cs_dept_return`: -¥847,173.37（36项目，全负值 ✅）
- `mat_rd_return`: 0（研发中心无退料数据，规则正确）
- `material_grand_total`: ¥37,597,993.23（V0.139: ¥39,292,339.97；因退料取负减少 ¥1,694,346.74 = 2×¥847,173.37）

**退料规则全集（7/7 SUM_NEG）**:
| # | 名称 | 中心 |
|---|------|------|
| 7 | 生产工单退料 | mfg |
| 8 | 生产残项工单退料 | mfg |
| 9 | 生产补料工单退料 | mfg |
| 14 | 客服任务单退料 | sales |
| 15 | 客服补料工单退料 | sales |
| 16 | 客服部门退料入库 | sales |
| 18 | 研发部门退料入库 | rd |

---

## V0.139 (2026-06-03)

### Rule #16 修复 — 客服部门退料-售后（表2其他入库单）

**修复**：
- filters_json: `行政单元名称 eq 客服` → `行政单元编号 in [KZ040101~KZ040302]` 5编码
- 不加仓库排除（退料入库与出库场景不同）
- 标签映射：`客服部门退料-售后` → `mat_cs_dept_return`（已存在 ✅）

**引擎验证**：
- `mat_cs_dept_return`: 36 项目，总计 ¥847,173.37
- `material_grand_total`: ¥39,292,339.97（V0.138: ¥38,445,166.60，增量 +¥847,173.37 = Rule #16）

---

## V0.138 (2026-06-03)

### Rule #13 引擎验证 — 售后部门领料数据产出确认

**引擎重跑验证**：
- Rule #13 新过滤条件生效：`行政单元编号 in` 5编码 + `仓库排除` ✅
- 中间表 `mat_as_dept_issue`: 12 项目，总计 ¥68,746.26
- 汇总表 `mat_as_dept_issue`: 12 项目，总计 ¥68,746.26 ✅（中间表/汇总表一致）
- `material_grand_total`: ¥38,445,166.60（V0.136: ¥38,376,320.34，增量 +¥68,846.26 ≈ Rule #13）
- 材料成本 16 列全部产出 ✅

**编码清洗报告**：
- 18条 `00001` 无法匹配（行政领料，非项目维度，可忽略）
- `DR99` 不在 materials → 全链路自然过滤

---

## V0.137 (2026-06-03)

### Rule #13 修复 + KWM258106N 补入 + MEMORY.md 整理

**1. Rule #13 按 #78 模式调整**
- filters_json: `行政单元名称 eq 售后中心` → `行政单元编号 in [KZ040101-KZ040302]` + `仓库名称 not_in [成品仓,半成品仓]`
- 参照 #78 模式：5 个客服中心编码 + 仓库排除，解决旧条件 0 行命中问题

**2. KWM258106N 补入 materials**
- BOSS 指定 fixed_code = 258106，名称「售后改造」
- DR99 不在 materials 表 → 由 Step 4 全链路过滤自然排除

**3. MEMORY.md 整理**
- 从 247 行压缩到 ~80 行，去除过时版本细节和重复内容
- 保留：开发规范、架构、当前状态、核心原则

---

## V0.136 (2026-06-03)

### 材料成本列处理收尾（最后三条）

**修复1：Rule #12 target_column 解析**
- 根因修复: executor.js labelToKey() 增加英文键名直通容错
- Rule #12 target_column 'mat_as_issue' → '其他出库-售后领料'（中文标签统一）
- 验证: mat_as_issue 成功产出 ¥121,028.09

**修复2：清理 intermediate_mfg 售后死列**
- DROP 6列: mat_cs_task, mat_cs_supply, mat_cs_task_return, mat_cs_supply_return, mat_cs_dept_return, mat_dept_issue
- 全为空/NULL，成本归零 — 售后材料列仅属 intermediate_sales
- 代码无影响：server.js 中 mat_cs_* 引用均在 cost_summary_v2 / sales 合法上下文

**修复3：引擎 Step 3-4 重新执行验证**
- 期次回退至 Step 2 → 重跑 Step 3 → Step 4
- Step 3: 被 DR99/KWM258106N 阻断（unmatched 项目编码）
- 数据已写入中间表（engine 先写后查）
- Step 4: 523 项目，520 更新 + 3 新增，73 列

### 标准化后材料成本列验证

| # | 列名 | 标签 | 金额 | 状态 |
|---|------|------|------|------|
| 1 | mat_prod_issue | 生产工单领料 | ¥36,014,797.65 | ✅ |
| 2 | mat_prod_residual_issue | 残项工单领料 | ¥1,491,617.16 | ✅ |
| 3 | mat_prod_supply_issue | 补料工单领料 | ¥7,644.09 | ✅ |
| 4 | mat_prod_other_residual | 其他残项 | ¥29,486.56 | ✅ |
| 5 | mat_prod_return | 生产退料 | -¥271,632.46 | ✅ |
| 6 | mat_prod_residual_return | 残项退料 | ¥0 | 无数据 |
| 7 | mat_prod_supply_return | 补料退料 | ¥0 | 无数据 |
| 8 | mat_rd_dept_issue | 研发部门领料 | ¥0 | DR99 全被过滤 |
| 9 | mat_rd_return | 研发退料 | ¥0 | 无规则 |
| 10 | mat_cs_task | 客服任务单 | ¥918,060.18 | ✅ |
| 11 | mat_cs_supply | 客服补料 | ¥66,022.95 | ✅ |
| 12 | mat_as_issue | 售后领料 | ¥121,028.09 | ✅ Rule#12修复 |
| 13 | mat_as_dept_issue | 售后部门领料 | ¥0 | Rule#13待排查 |
| 14 | mat_cs_task_return | 客服退料 | -¥703.88 | ✅ |
| 15 | mat_cs_supply_return | 补料退料(售后) | ¥0 | 无数据 |
| 16 | mat_cs_dept_return | 部门退料(售后) | ¥0 | 无数据 |
| **∑** | **material_grand_total** | **材料总计** | **¥38,376,320.34** | ✅ |

### 已知遗留

- Rule #13 (售后部门领料单): 启用了但 mat_as_dept_issue=0。Rule #78 有更精确的 行政单元编号+仓库排除过滤但被禁用。
  待用户确认：用 #13 的 行政单元名称=售后中心 过滤还是把 #78 的过滤条件合并到 #13
- DR99 / KWM258106N 项目编码不在 materials 表中，需用户决定是否添加或忽略
- 残项退料/补料退料/售后补料退料/售后部门退料 等列为0是正常现象（该期次无相关业务数据）

## V0.135 (2026-06-03)

### 材料成本列标准化清理

基于截图标准整理汇总表材料成本列，禁用冗余规则，删除死列，统一中间表列分组。

**规则处理**：
| Rule | 名称 | 处理 | 原因 |
|------|------|------|------|
| #77 | 非工单料件领料-生产中心 | 禁用 | 生产中心无此列，target_column 英文 labelToKey 无法解析 |
| #78 | 售后部门领料出库 | 禁用 | 与 #13 重复写同一列 mat_as_dept_issue |
| #79 | 非工单料件领料-研发中心 | 禁用 | 与 #17 重复写同一列 mat_rd_dept_issue |

**数据库清理**：
- intermediate_rd: DROP mat_rd_issue（死列，SUM=0，无规则映射）
- cost_summary_v2: DROP mat_rd_issue（死列，SUM=0）

**配置文件修正**：
- intermediate_column_groups.json: rd.mat 删除 mat_rd_issue，仅保留 mat_rd_dept_issue + mat_rd_return
- column_meta.json: 删除 mat_rd_issue 条目，mat_rd_dept_issue 标签统一为「研发部门领料」
- server.js: 清理 3 处 mat_rd_issue 引用（SQL SELECT / mat_details / INTERMEDIATE_COLUMNS）
- create_intermediate_tables.sql: 删除 mat_rd_issue 列定义

**三中心材料成本列（标准化后）**：
| 中心 | 列数 | 列名 |
|------|------|------|
| 生产中心 | 7 | mat_prod_issue/residual_issue/supply_issue/other_residual/return/residual_return/supply_return |
| 研发中心 | 2 | mat_rd_dept_issue, mat_rd_return |
| 售后中心 | 7 | mat_cs_task/cs_supply/as_issue/as_dept_issue/cs_task_return/cs_supply_return/cs_dept_return |

**已知遗留**：
- intermediate_mfg 表含 6 个售后类死列（mat_cs_*, mat_dept_issue），均为 NULL，待后续清理
- Rule #12 (售后领料+辅料出库) target_column 为英文 mat_as_issue，labelToKey 无法解析，待修正

## V0.134 (2026-06-03)

### Rule #78「售后部门领料出库」过滤条件重构

参照 Rule #17 (研发部门领料) 模式，将规则从领退料明细表切换到其他出库表，用部门编码过滤替代名称匹配。

**修改清单**：

| 字段 | 修改前 | 修改后 |
|------|--------|--------|
| `name` | 非工单料件领料-售后中心 | 售后部门领料出库 |
| `source_table_id` | 1 (领退料明细表) | 3 (其他出库表) |
| `filters_json` | 领料类型+领/退料+领料部门名称 | 单据名称+行政单元编号+仓库名称 |
| `exclude_json` | 仓库(列名错误) | 仓库名称(修正) |
| `description` | 客服部→售后中心 | N列编码过滤 |

**过滤逻辑**：
- 单据名称 = 部门领料单
- 行政单元编号 in [KZ040101, KZ040201, KZ040202, KZ040301, KZ040302] (客服中心5个编码)
- 仓库名称 NOT IN (成品仓, 半成品仓)

**数据验证**：其他出库表 100 行 ¥76,260.12，含 00001 (¥7,513) 等无效项目，将被 Step 4 materials 过滤排除。

## V0.133 (2026-06-03)

### cost_summary_v2 缺列补齐 + 全链路 mat_rd_dept_issue 同步

V0.132 修复了 column_label_map 和 intermediate_column_groups，但遗漏了汇总表和前端展示层。

**修复清单**：

| 位置 | 修改 | 说明 |
|------|------|------|
| `cost_summary_v2` DDL | `ALTER TABLE ADD mat_rd_dept_issue DECIMAL(18,2) DEFAULT 0` | 汇总表缺列，Step 4 会报错 |
| `server.js:390` | SQL SELECT 加 `mat_rd_dept_issue` | 看板明细查询缺列 |
| `server.js:458` | `mat_details` 加 `'研发部门领料': r.mat_rd_dept_issue` | 前端展示缺入口 |
| `server.js:1041` | `INTERMEDIATE_COLUMNS.rd.mat` 加列 | 中间表页面缺列 |
| `data/column_meta.json` | 新增 mat_rd_dept_issue 元数据 | 看板字段列表缺列 |
| `create_intermediate_tables.sql` | DDL 参考更新，2项→3项 | 文档同步 |

**需注意**：DR99 等无效项目编码在 Step 4 会被 materials 过滤排除，但一旦有合规项目触达 Rule #17，现在能完整走通：
```
Rule#17 → intermediate_rd.mat_rd_dept_issue → computeSubtotals(rd.material) → cost_summary_v2.mat_rd_dept_issue → 看板展示
```

## V0.132 (2026-06-03)

### column_label_map 列映射修正 + intermediate_column_groups 补全

**问题发现（BOSS）**：Rule #17 数据中项目编号为 DR99，不在 materials 表中，按 V0.95 全链路过滤策略应该被 Step 4 过滤掉。

**验证结论**：
- ✅ DR99 不在 materials 表（0 条 D/R 开头项目）
- ✅ `loadMaterialsCache` + `byCode.has()` 会过滤掉 DR99
- ✅ intermediate_rd 当前无 DR99 数据（0 条不在 materials 的记录）
- ✅ Step 4 第 906-910 行使用 `matCache.byCode.has(code)` 排除无效项目

**深挖发现 column_label_map.json 映射错误**：

| 规则 | target_column | 旧映射 | 新映射 | 原因 |
|------|--------------|--------|--------|------|
| Rule 17 | 研发部门领料-其他出库-其他直接到线号 | `mat_rd_issue` ❌ | `mat_rd_dept_issue` ✅ | "研发部门领料"对应 dept_issue |
| — | 研发部门领料-其他出库… | `mat_rd_issue` ❌ | `mat_rd_dept_issue` ✅ | 同理 |
| Rule 79 | 研发部门领料 | (缺失) ❌ | `mat_rd_dept_issue` ✅ | 新增精确 key |

**命名规律验证**：
- `mat_as_issue` (Rule 12: 售后领料) vs `mat_as_dept_issue` (Rule 78: 非工单料件领料-售后中心)
- 结论：`_dept_issue` = 部门领料，`_issue` = 通用领料

**intermediate_column_groups.json 补全**：
- rd.mat 新增 `mat_rd_dept_issue`（原仅 `mat_rd_issue, mat_rd_return`）
- 否则 subtotal 计算和 cost_summary_v2 回写会遗漏该列

**当前状态**：
- Rule 7 (生产工单退料 → mat_prod_return)：不受影响 ✅
- mat_rd_issue 列暂时无规则对应（保留备用）
- 三张中间表 519 行全部 INNER JOIN materials 有效

---

## V0.131 (2026-06-03)

### Rule #17 研发部门领料出库 — 行政单元名称→行政单元编号过滤

**问题**：Rule #17 `filters_json` 使用 `行政单元名称 eq 研发中心`，但标准表中无部门名称直接为"研发中心"的数据，导致结果 0 条 ¥0。

**修正**：
- 从部门中心对应表 N列（other_outbound_center='研发中心'）提取 25 个行政单元编号
- filters_json 改为 `行政单元编号 in [25 codes]`
- 补充原来缺失的仓库过滤：`仓库名称 not_in [成品仓, 半成品仓]`

**数据验证**：
- 旧过滤（名称=研发中心）：**0 条 ¥0** ❌
- 新过滤（编码 in 25个研发部门）：**20 条 ¥6,936.24** ✅
- 仅 KZ030101（技术开发中心）本期有部门领料单数据
- 对应中间表列：`mat_rd_issue`（通过 column_label_map.json 映射）

**新 filters_json**：
```json
[
  {"column":"单据名称","op":"eq","value":"部门领料单"},
  {"column":"行政单元编号","op":"in","value":["KZ030101","KZ030201","KZ030202","KZ030203","KZ030204","KZ030205","KZ030206","KZ030207","KZ030208","KZ030209","KZ030210","KZ030212","KZ120201","KZ120202","KZ120203","KZ120204","KZ120301","KZ120302","KZ120304","KZ120305","KZ120306","KZ120307","KZ120308","KZ120309","KZ130101"]},
  {"column":"仓库名称","op":"not_in","value":["成品仓","半成品仓"]}
]
```

**技术发现**：mssql 驱动不兼容中文 JSON 路径（JSON_VALUE/OPENJSON WITH PATH），独立脚本需用 OPENJSON 无路径参数 + CASE WHEN 聚合方案绕过。

---

## V0.130 (2026-06-03)

### 部门中心对应表 UI 美化 + 客服中心/售后中心统一 + 分页修复 + 影响分析

**问题**：
1. UI 需要美化
2. "客服中心"和"售后中心"含义相同但分散显示
3. 分页按钮点击无反应
4. 需确认部门表变更是否影响校验/清洗/勾稽规则

**修正**：

**1. UI 全面美化**（templates/dept-mappings.html）：
- 统计卡片：6 张设计卡片（总记录/已归集/未归集/客服售后中心/生产中心/研发中心）
- 新增 info-banner 提示条：声明"客服中心 = 售后中心"
- 归集中心值改为彩色徽章（badge）样式显示
- 加载态改为 spinner 动画
- 模态框居中、遮罩模糊、阴影加深
- 按钮/输入框 hover 态更明显，卡片 hover 边框高亮
- 新增每页条数选择器（25/50/100/200）
- 响应式适配小屏幕

**2. 客服中心/售后中心统一**：
- 统计卡片标签："客服/售后中心"（合并计数）
- 过滤下拉："客服中心/售后中心"单一选项（内部同时匹配 DB 中"客服中心"和"售后中心"两条值）
- 表格显示：凡值="客服中心"或"售后中心"均显示为"客服中心/售后中心"徽章
- 编辑弹窗下拉：两个值均显示为"客服中心/售后中心"
- **DB 值不变**：保持原值（Excel N列有的写"客服中心"、有的可能写"售后中心"）

**3. 分页修复**：
- 原因：旧代码使用内联 `onclick="goPage(N)"` 属性，在动态 innerHTML 替换时事件绑定失效
- 修复：改为 JavaScript `addEventListener` 事件委托，分页按钮重新生成后重新绑定
- 新增 `goPage()` 防御性检查：`p === currentPage` 时跳过避免重复渲染
- 每页条数切换后自动重置到第 1 页

**4. 影响分析结论** ✅：

| 功能模块 | 是否受影响 | 原因 |
|----------|-----------|------|
| 校验规则 (validation_rules) | ❌ 不影响 | 规则使用列名+操作符，不涉及部门映射表 |
| 清洗规则 (project-code-cleaner) | ❌ 不影响 | 仅处理项目编码，与部门无关 |
| 勾稽规则 (relationship_rules) | ❌ 不影响 | 规则使用行政单元**编码**（如 KZ040101）过滤，不依赖中心名称 |
| 引擎 Step 3（关系表处理） | ❌ 不影响 | 读取 relationship_rules.filters_json 中的编码列表构建 SQL |
| 中间表生成 | ❌ 不影响 | 中间表按编码聚合，中心标签来自 column_meta |
| 引擎 Step 4（汇总表） | ❌ 不影响 | cost_summary_v2 列映射使用固定列名 |
| 管理看板/财务工作区/引擎 UI | ❌ 不影响 | 各页面使用 `intermediate_sales` 表名 + 固定 center label "售后中心" |
| 本次仅改 dept-mappings.html 显示层 | — | DB `other_outbound_center` 值未变，所有查询/过滤逻辑无变化 |

**关键结论**：`department_center_mapping` 表是只读对照表，被其他模块间接引用时只使用行政单元编码（dept_code），不依赖中心名称字段。修改页面显示标签不影响任何功能。

---

## V0.129 (2026-06-03)

### 部门中心对应页面重构 + DB补全N/O列

**问题**：DB表 `department_center_mapping` 缺失 Excel N列"其他出库部门归集中心"和 O列"副费分摊部门归集集"

**修正**：
1. **DB加列**：`other_outbound_center`(N列)、`expense_center`(O列)
2. **数据回填**：从 Excel 部门中心对应表.xlsx 重新 upsert 78行 → N/O/P 列全部填充
3. **页面重写** (`/dept-mappings`)：
   - 标题改为"部门中心对应表"
   - 7列表头对齐源Excel：行政单元编码 / 名称 / 上级 / 阶层编码 / 其他出库部门归集中心(N) / 副费分摊部门归集集(O) / 生产中心细分(P)
   - 字体放大（body 14px, table 13px）
   - 过滤器改为按"其他出库部门归集中心"筛选
   - 新增"刷新导入"按钮，一键从Excel重新同步
   - 统计栏新增客服中心/生产中心计数
4. **API更新**：POST/PUT 路由支持 `other_outbound_center` + `expense_center`
5. **新增路由**：`POST /api/dept-mappings/reimport` — 一键从Excel重新导入

---

## V0.128 (2026-06-03)

### Rule #12 修正 — 部门过滤改用行政单元编号 + 补全5个部门

**V0.127 遗留问题**：
- `行政单元名称 in [客服部,客服1课,客服2课]` → 只覆盖3个部门（漏了 Z040201 售后业务部 和 Z040202 客服部）
- 用名称过滤存在重名风险（Z040101 和 Z040202 都叫"客服部"）

**V0.128 修正**：
- 过滤列：`行政单元名称` → `行政单元编号`
- 部门来源：`department_center_mapping.其他出库部门归集中心 = '客服中心'`（Excel N列），共5个编码
  - KZ040101 客服部 / KZ040201 售后业务部 / KZ040202 客服部 / KZ040301 客服1课 / KZ040302 客服2课
- `filters_json`:
```json
{"column":"单据名称","op":"in","value":["售后领料单","辅料出库单"]}
{"column":"行政单元编号","op":"in","value":["KZ040101","KZ040201","KZ040202","KZ040301","KZ040302"]}
{"column":"仓库名称","op":"not_in","value":["成品仓","半成品仓"]}
```

**验证**：本期数据均为 KZ040101 客服部 ¥121,128.09（197行），其余4个编码无本期交易 ✅
仓库分布：返修良品仓 ¥85,356 + 原材料仓 ¥21,534 + 辅料仓 ¥7,692 + 借料仓 ¥6,077 + 工具备品仓 ¥469

---

## V0.127 (2026-06-03)

### Rule #12 其他出库-售后领料 — 补全勾稽关系 + 修正部门归属

**修正前**：
```json
{"column":"单据名称","op":"in","value":["售后领料单","辅料出库单"]}
{"column":"行政单元名称","op":"eq","value":"售后中心"}  ← 错误！数据中无"售后中心"值
```
→ **¥0.00 / 0行**（规则从未生效）

**修正后**：
- `target_column`: `其他出库-售后领料` → `mat_as_issue`（修正列名映射）
- `filters_json`:
```json
{"column":"单据名称","op":"in","value":["售后领料单","辅料出库单"]}
{"column":"行政单元名称","op":"in","value":["客服部","客服1课","客服2课"]}  ← 来自department_center_mapping.cost_center_type2='售后中心'
{"column":"仓库名称","op":"not_in","value":["成品仓","半成品仓"]}
```

**验证**：197 行 / ¥121,128.09 ✅（售后领料单 ¥88,444.30 + 辅料出库单 ¥32,683.79）

**备注**：部门归属通过 `department_center_mapping` 表的 `cost_center_type2` 列确定（客服部/客服1课/客服2课 → 售后中心）。仓库排除无影响（无成品仓/半成品仓数据）。源表为标准出库单（表3，import_id=121）。

---

## V0.126 (2026-06-03)

### Rule #6 残项领料出库单（其他出库） — 补全勾稽关系

**修正前**：仅 `单据名称 eq 残项领料出库单`——缺少仓库过滤
**修正后**：
```json
{"column":"单据名称","op":"eq","value":"残项领料出库单"}
{"column":"仓库名称","op":"not_in","value":["成品仓","半成品仓"]}
```

**验证**：332 行 / ¥29,486.56 ✅

**备注**：修正前后结果一致（残项领料出库单 100% 为原材料仓）。源表为标准出库单（表3），过滤列为"仓库名称"而非"仓库"。

---

## V0.125 (2026-06-03)

### Rule #15 客服补料工单退料 — 补全勾稽关系

**修正前**：`contains "客服补料工单"` + `退料入库单`——缺少仓库过滤，且用模糊匹配不够精确
**修正后**：
```json
{"column":"领/退料","op":"eq","value":"退料入库单"}
{"column":"工单名称","op":"eq","value":"客服补料工单"}
{"column":"仓库","op":"not_in","value":["成品仓","半成品仓"]}
```

**验证**：源数据中无 客服补料工单+退料入库单 记录，`mat_cs_supply_return` 当前为 0 ✅

**备注**：本期客服补料工单仅有领料（Rule #11，¥66,022.95），无退料发生。规则仍补全以保持一致性。

---

## V0.124 (2026-06-03)

### Rule #14 客服任务单退料 — 补全勾稽关系

**修正前**：`contains "客服任务单"` + `退料入库单`——缺少仓库过滤，且用模糊匹配不够精确
**修正后**：
```json
{"column":"领/退料","op":"eq","value":"退料入库单"}
{"column":"工单名称","op":"eq","value":"客服任务单"}
{"column":"仓库","op":"not_in","value":["成品仓","半成品仓"]}
```

**验证**：5 行 / ¥703.88（退料），`mat_cs_task_return` 当前值 -703.88（SUM_NEG）✅

**备注**：修正前后结果一致（客服任务单退料 100% 为原材料仓），`contains`→`eq` 改为精确匹配。

---

## V0.123 (2026-06-03)

### Rule #9 生产补料工单退料 — 补全勾稽关系

**修正前**：`contains "补料工单"` + `退料入库单`——缺少仓库过滤，且用模糊匹配不够精确
**修正后**：
```json
{"column":"领/退料","op":"eq","value":"退料入库单"}
{"column":"工单名称","op":"eq","value":"补料工单"}
{"column":"仓库","op":"not_in","value":["成品仓","半成品仓"]}
```

**验证**：源数据中无 补料工单+退料入库单 记录，`mat_prod_supply_return` 当前为 0 ✅

**备注**：本期补料工单仅有领料（Rule #5，¥7,644.09），无退料发生。规则仍补全以保持一致性。

---

## V0.122 (2026-06-03)

### Rule #8 生产残项工单退料 — 补全勾稽关系

**修正前**：`contains "完工-残项工单"` + `退料入库单`——缺少仓库过滤，且用模糊匹配不够精确
**修正后**：
```json
{"column":"领/退料","op":"eq","value":"退料入库单"}
{"column":"工单名称","op":"eq","value":"完工-残项工单"}
{"column":"仓库","op":"not_in","value":["成品仓","半成品仓"]}
```

**验证**：源数据中无 完工-残项工单+退料入库单 记录，`mat_prod_residual_return` 当前为 0 ✅

**备注**：本期数据中残项工单仅有领料（Rule #4，¥1,491,617.16），无退料发生。规则仍补全以保持一致性。

---

## V0.121 (2026-06-03)

### Rule #7 生产工单退料 — 补全勾稽关系

**修正前**：`contains_any [生产任务单, 研发工单]` + `退料入库单`——缺少仓库过滤，且用模糊匹配不够精确
**修正后**：
```json
{"column":"领/退料","op":"eq","value":"退料入库单"}
{"column":"工单名称","op":"in","value":["生产任务单","研发工单"]}
{"column":"仓库","op":"not_in","value":["成品仓","半成品仓"]}
```

**验证**：285 行 / 总金额 -271,632.46 元（退料为负）✅

**备注**：修正前后结果一致（源数据中相关退料 100% 为退料入库单、仓库为原材料仓/退货仓）。`contains_any`→`in` 改为精确匹配。

---

## V0.120 (2026-06-03)

### Rule #11 客服补料工单领料 — 补全勾稽关系

**修正前**：仅 `工单名称 contains "客服补料工单"`——缺少领/退料和仓库过滤
**修正后**：
```json
{"column":"领/退料","op":"eq","value":"领料出库单"}
{"column":"工单名称","op":"eq","value":"客服补料工单"}
{"column":"仓库","op":"not_in","value":["成品仓","半成品仓"]}
```

**验证**：63 行 / 总金额 66,022.95 元 ✅

**备注**：修正前后结果一致（源数据中客服补料工单 100% 为领料出库单，仓库不在成品仓/半成品仓）。无需重跑引擎。

---

## V0.119 (2026-06-03)

### Rule #5 生产补料工单领料 — 补全勾稽关系

**修正前**：仅 `工单名称 eq "补料工单"`——缺少领/退料和仓库过滤
**修正后**：
```json
{"column":"领/退料","op":"eq","value":"领料出库单"}
{"column":"工单名称","op":"eq","value":"补料工单"}
{"column":"仓库","op":"not_in","value":["成品仓","半成品仓"]}
```

**验证**：14 行 / 总金额 7,644.09 元 ✅（BOSS 核对通过）

**备注**：修正前后结果一致（源数据中补料工单 100% 为领料出库单、仓库为原材料仓/售后备品仓/借料仓）。另有 63 行「客服补料工单」被 `eq` 精确匹配排除，不归入此列。

---

## V0.118 (2026-06-03)

### Rule #4 生产残项工单领料 — 补全勾稽关系

**修正前**：仅 `工单名称 contains "完工-残项工单"`——缺少领/退料和仓库过滤
**修正后**：
```json
{"column":"领/退料","op":"eq","value":"领料出库单"}
{"column":"工单名称","op":"eq","value":"完工-残项工单"}
{"column":"仓库","op":"not_in","value":["成品仓","半成品仓"]}
```

**验证**：1,181 行 / 总金额 1,491,617.16 元 ✅（BOSS 核对通过）

**备注**：修正前后结果一致（源数据中残项工单 100% 为领料出库单且无成品/半成品仓），但规则完整性要求补全过滤条件。

---

## V0.117 (2026-06-03)

### 重导标准表 + 引擎全链路重跑（202604）

**操作**：
1. 清除 202604 旧导入数据（21,970 行 + 18 条记录）
2. 重新导入 12 张标准表（59,860 行），领退料从 0→36,052 行
3. 批量清洗 12 张表编码
4. 引擎 Step 1→2→3→4 全链路执行成功

**验证结果**：
- 生产工单领料总计：36,014,797.65 元 ✅（BOSS 核对通过）
- 残项领料：1,491,617.16 | 补料领料：7,644.09 | 生产退料：-271,632.46
- 材料小计：37,271,913.00 元
- TOP10 项目金额 BOSS 核对通过 ✅

**Rule #3 勾稽关系**（V0.116 已修改，本次确认无误）：
```json
{"column":"工单名称","op":"contains_any","value":["生产任务单","研发工单"]}
{"column":"领/退料","op":"eq","value":"领料出库单"}
{"column":"仓库","op":"not_in","value":["成品仓","半成品仓"]}
```

---

## V0.116 (2026-06-03)

### 功能：Rule #24 研发外协机械分摊 — 支持减去已归集金额

**需求**：研发外协机械分摊 = (劳务费 KZ030202/KZ030203 总额) - (已归集 研发外协机械) ，按机械工时加权分摊

**实现**：
1. **Rule #24 配置更新**（`relationship_rules` id=24）：
   - `custom_sql` = `{"subtract_column": "研发外协机械", "subtract_center": "intermediate_rd"}`（JSON 配置，告知执行器减去已归集金额）
   - `allocation_method` 保持 `weighted_average`
   - **🔧 修正**：`filters_json` 科目过滤从"科目名称 eq 劳务费"改为"科目编号 IN (51010601~51010699)"（源表实际值为"制造费用-劳务费"，非"劳务费"；改用科目编号精确匹配）
2. **执行器升级**（`engine/executor.js` `executeWeightedAverageRule`）：
   - 新增 a.5 步骤：解析 `rule.custom_sql`，如有 `subtract_column` 配置，查询 `subtract_center` 表获取已归集金额并减除
   - 处理 `sourceTotal < 0` 情况（已归集超过源总额 → 剩余为0）
   - 返回消息展示：`源总额=原始 - 减除 = 最终`（如有减除）

**待测试**：本期 KZ030202/KZ030203 无劳务费数据，待导入后测试准确性。

### 🔧 Rule #3 生产工单领料 — 补充仓库过滤条件

- **问题**：`filters_json` 仅有 2 个过滤条件（工单名称 + 领/退料），缺少「仓库」列过滤
- **BOSS 要求**：`仓库` 去除"成品仓""半成品仓"，取其他
- **修正**：添加第 3 条过滤 `{"column":"仓库","op":"not_in","value":["成品仓","半成品仓"]}`
- **影响**：排除 204 行（成品仓 243行 + 半成品仓 21行，均为零金额行）

### 🚨 规则过滤铁律确立

- **过滤必须用编码，严禁用名称**（2026-06-03 确立）
  - 部门 → `部门编号`，不用 `部门名称`
  - 科目 → `科目编号`，不用 `科目名称`
  - 提到科目大类 → 必须列出该大类所有科目编号做 IN 过滤

---

## V0.115 (2026-06-02)

### 修复：售后人工空值 — Rule 76 排序冲突

**根因**：Rule 76（售后工时光伏, order=79）在 11 条 WA 规则之后执行，导致 WA 分摊时工时数据不完整。

- **修复**：Rule 76 `rule_order` 79 → 34，与 Rule 33（售后工时面板光伏）同层，确保全部工时在 WA 分摊前就绪
- **影响**：11 条售后中心 WA 规则全部受益（#34、36、65、67、69、70、71、72、73、74、75）
- **修复效果**：362 有工时项目 → 362 有金额（修复前仅 159，203 项目漏掉）

## V0.114 (2026-06-02)

### 功能：售后人工 — 部门范围+科目规则修正

**Rule 34「售后人工薪金」修复（三处Bug）**：

1. **部门不完整**：原仅含 KZ040101（客服部）+ KZ040202（客服部），遗漏 KZ040301（客服1课）、KZ040302（客服2课）→ 按 Excel O列「制费分摊部门归集」=客服中心 补全至 **4 部门**
2. **科目过滤错误**：原 `科目编号 eq "5101"` 无法匹配任何实际科目（实际为 51010101 等精细编码）→ 改为与直接人工相同的 25 个科目代码 + `in` 操作符
3. **target_column 错误**：曾误改为英文 `lab_as_labor`，导致 `labelToKey()` 映射失败跳过规则。最终保留中文 `售后人工`（与 column_label_map.json 一致）

**注意**：KZ040201（售后业务部）虽 `cost_center_type1=售后中心`，但 O列 不是「客服中心」，**不纳入售后人工**

**修复效果（202604）**：
- 售后人工：0 → ¥1,474,589.05（159 个项目，4部门）
- 按 CV 售后工时加权平均分摊

## V0.113 (2026-06-02)

### Bug修复：售后工时统计偏差（_project_code 字段名不匹配）

**问题**：财务反馈三个项目售后工时与手动统计不一致
- KWF25126L: 系统 915.25h vs 手动 901.75h (+13.5h)
- KWF24X29L: 系统 25.00h vs 手动 34.00h (-9.0h)
- KWP23126L: 系统 229.25h vs 手动 242.75h (-13.5h)

**根因（两层Bug）**：
1. `detectProjectCodeColumn()` 在光伏工时表中将 `质量子项项目编号`（含"项目编号"关键字）优先于 `设备档案` 识别为项目编码列（V0.112 已修）
2. 修复脚本 `fix_reclean_v2.js` 将正确编码写入 `project_code`（无下划线），但引擎 executor.js:438 读的是 `_project_code`（有下划线）→ 字段名不匹配导致修复未生效

**修复**：
- 数据修复：将 import_id=86 中 `project_code` ≠ `_project_code` 的 17 行统一为 `_project_code`
- 重新执行 Step 3 + Step 4，三个项目工时全部与手动统计一致

**验证（202604）**：
| 项目 | 手动统计 | 系统(修复后) | 差异 |
|------|---------|------------|------|
| KWF25126L | 901.75h | 901.75h | 0 ✅ |
| KWF24X29L | 34.00h | 34.00h | 0 ✅ |
| KWP23126L | 242.75h | 242.75h | 0 ✅ |

## V0.112 (2026-06-02)

### 功能：厂内其他部门间接人工 (lab_prod_other_indirect) — 规则30修正

**问题**：规则30「厂内其他间接人工」配置与规则29不一致
- 部门筛选用 `not_in` 排除4部门（逻辑相反）
- 科目过滤仅 `eq '5101'`（4位精确），缺少 6601 系列科目

**修复**：
- 部门筛选改为 `op:in` → 12个"生产中心-其他"行政编码（KZ070101/KZ070202/KZ080101/KZ090101/KZ100101/KZ100201/KZ100202/KZ100203/KZ110101/KZ110201/KZ110202/KZ110203）
- 科目筛选改为 `op:in` → 与规则29一致的25个薪金科目（5101/6601系列）
- 部门来源依据：部门中心对应表 `production_detail` = "生产中心-其他"

**验证（202604）**：
- 中间表：lab_prod_other_indirect = ¥965,693.12（131/131条）
- 汇总表：lab_prod_other_indirect = ¥965,693.12（459条）
- 间接人工 ¥125,073.46 + 其他间接 ¥965,693.12 = 合计 ¥1,090,766.58

**生产中心人工费全貌**：
| 列 | 金额 |
|----|------|
| lab_prod_direct | ¥1,945,885.46 |
| lab_prod_indirect | ¥125,073.46 |
| lab_prod_other_indirect | ¥965,693.12 |
| **合计** | **¥3,036,652.04** |

## V0.111 (2026-06-02)

### Bug修复：202604 期间厂内间接人工显示为 0

**现象**：中间表工作区和财务工作区查看 202604 数据时，`厂内生产间接人工` 列显示 ¥0/0，而 202603 期间正常。

**根因**：重跑引擎 Step 3 后问题消失。之前 Step 3 执行时，标准表 `standard_mfg_cost`（表10）的数据状态可能不一致导致 weighted_average 规则29 匹配到 0 条记录。

**修复**：
- 重置引擎 → 重跑 Step 1~4
- Step 3 重新生成中间表，lab_prod_indirect = ¥125,073.46（131/131 条）
- Step 4 更新汇总表，cost_summary_v2 = ¥125,073.46（131/459 条）

**排查过程**：
- 数据层面：202604 表10 有 53 条间接部门数据，过滤器匹配 8 条，总额 ¥125,073.52
- 引擎层面：skipped_allocation=0（规则29 确实执行），列映射、include_in_calc 均正常
- 结论：重跑 Step 3 即可修复，属临时性状态不一致

## V0.110 (2026-06-02)

### 功能：厂内生产间接人工 (lab_prod_indirect) — 规则29修正

**问题**：规则29「厂内间接人工薪金」配置有误
- 部门仅 KZ080201（生产办公室），缺失3个间接部门
- 科目过滤使用 eq '5101'（4位精确匹配，无法命中8位科目）

**修复**：
1. 部门范围：按 department_center_mapping 表 production_detail='生产中心-间接'，取4个部门
   - KZ080201 生产办公室 / KZ080202 生产部 / KZ080203 生产计划 / KZ080307 生产技术
2. 科目规则：op='in' 匹配25个薪金科目全集（与规则28完全一致）
3. 分摊方式：weighted_average，基底 col_93 → lab_prod_hours

**验证数据**：
- 厂内间接人工合计：¥125,073.46（131个项目）
- 厂内直接人工：¥1,945,885.46（对比）
- 间接/直接占比：6.4%
- 汇总表人工合计：¥187,873,443.11（+¥125K）

### 其他
- 批量重导入12张标准表（60,507行，全部 PASSED）
- 补入 materials 缺失项：KWM258116N（售后改造）
- KWM258116N 在领退料表中有1条记录但未录入项目信息表，已补入

## V0.109 (2026-06-02)

### 功能：厂内生产直接人工 (lab_prod_direct) — 规则28修正

**问题**：规则28「厂内直接人工薪金」配置有误
- 部门仅 KZ080202（间接的生产部），不是直接生产车间
- 科目过滤使用 科目编号 eq '5101'（4位精确匹配，无法命中8位科目）

**修复**：
1. 部门范围：按 department_center_mapping 表 production_detail='生产中心-直接'，取11个车间
   - KZ080301-KZ080312（CNC/塑焊/总装1-2/调试/预装/封板/金属焊接/总装电装/总装组装/总装管路）
2. 科目策略：沿用「薪金全集对照」模式（25个薪金科目作为基准，执行时自适应命中）
3. filters_json 格式：与规则21/22一致，部门用 op='in'，科目用 op='in'

**验证结果**：
- 总金额：¥1,945,885.46（期望 1,945,885.47，差 1 分）✅
- 分摊项目：131 个，总工时 57,626.78h
- 费率：¥33.77/h
- 11 个车间中 8 个有薪金数据（3 个本期为 0）
- 汇总表人工总计：¥11,182,817

### 已记录路径
- 信息维护表路径：C:UsersPCDesktop成本分析系统数据模板信息维护表
  - 部门中心对应表 (department_center_mapping) ✓
  - 科目大类对应表 (account_category_mapping) ✓

### 涉及文件
- DB relationship_rules：规则28 filters_json / name 更新
- config.js：版本 V0.108→V0.109

## V0.108 (2026-06-02)

### BugFix：规则21/22 weighted_average 引擎路由修复

**问题**：规则 21（机械人工）和 22（电气人工）在引擎 Step 3 报「无法解析 custom_sql 中的表名」被跳过，机械/电气人工全为 0

**三重根因修复**：

1. **executor.js 检查顺序 Bug**
   - custom_sql 检查（line 271）在 weighted_average 检查（line 290）之前
   - 规则 21/22 的 custom_sql 字段存 JSON 元数据（规则设计说明），非 SQL
   - 引擎误判为 UNPIVOT 模式进入 executeCustomSqlRule → 表名解析失败
   - **修复**：swap 两段检查顺序，weighted_average 优先于 custom_sql

2. **allocation_basis_map.json 缺少列名 key**
   - 规则 allocation_basis='lab_rd_mech_hours' 但 BASIS_MAP key 是 col_85
   - **修复**：追加反向映射（lab_rd_mech_hours → 同值），支持两种 key 格式

3. **source_column 列名不匹配**
   - 规则 source_column='本期借方发生额' 但实际导入数据列名是「本期发生」
   - **修复**：更新 rules 21/22 的 source_column 为「本期发生」

**验证结果**：
- 机械人工：¥812,426.94（期望 812,426.91，差 3 分）✅
- 电气人工：¥883,721.36（期望 883,721.40，差 4 分）✅
- 机械工时：74 项目 22,404h；电气工时：71 项目 3,740h
- Step 3 行数：rd=124（含双中心工时），mfg=131，sales=362
- Step 4 汇总：459 项目，人工总计 ¥10,036,162
- 0 个中文项目，KWF17030L 正确归入售后中心 ✅

### 涉及文件
- engine/executor.js：swap weighted_average/custom_sql 检查顺序
- data/allocation_basis_map.json：追加列名反向映射
- relationship_rules：规则 21/22 source_column 修正
- config.js：版本 V0.107→V0.108

## V0.107 (2026-06-02)

### 电气人工：中文编码过滤 + 总金额不变重算分摊率

**修复内容**：

1. **项目编码列检测升级**（`engine/project-code-cleaner.js`）
   - `detectProjectCodeColumn` 新增正则 `/^项目\d+$/` 匹配 `项目1`/`项目2`/`项目3` 模式

2. **中文编码过滤 + 分摊率修正**
   - 引擎 Step 3 过滤 `北京b20`(8h)、`淮北翌光`(8h)、`在公司`(0h)
   - IRD：81→78行，3756→3740h，-16h
   - **核心修正**：总金额不变（¥883,721.40），分母缩小后重算分摊率
   - 新公式：`lab_rd_elec_labor = ROUND(hours × 883721.40 / 3740, 2)`
   - 尾差 ¥0.02 补入最高项目 KWF25073L
   - CV2 202604：78行 ¥883,721.40 ✅

3. **规则 21/22 引擎路由问题分析**
   - 根因：`custom_sql` 字段存 JSON 元数据（非SQL），引擎误判跳过
   - **待办**：导入 `standard_mfg_cost` 后清空 `custom_sql`，改走 `weighted_average` 标准流程

### BugFix：导出跨期混排（202603残留 + API缺year_month过滤）

**问题**：导出电气工时3782h/¥893,603 → 实际 3740h/¥883,721（+42h/+¥9,882）
**根因**：
1. 202603残留79行数据（V0.106误写）
2. 导出API仅 `WHERE period_type='本期'`，无 `year_month` 过滤 → 两期混排

**修复**：
- 202603残留79行清零 ✅
- `/api/workspace/export` + `/api/workspace/export/xlsx` 新增 `AND v2.year_month = @ym` ✅
- 重启验证：导出529行（522项目），不再混排 ✅

### BugFix：汇总表跨期重复项目（工作区/明细/统计均缺year_month过滤）

**问题**：汇总表（财务工作区）显示 KWF17030L 重复——202603/0/0 + 202604/3h/0
**根因**：`/api/workspace` / `/api/detail/:code` / `/api/stats` / `/api/center-stats` 四个 API 均只按 `period_type` 过滤，缺少 `year_month` 限制，导致跨期同名项目混排（workbench 汇总/明细）、重复累加（stats 统计）。
**修复**：
- `/api/workspace`：新增 `year_month` 自动检测（取最新）+ `WHERE year_month = @ym` ✅
- `/api/detail/:code`：同上 ✅
- `/api/stats`：同上 ✅
- `/api/center-stats`：同上 ✅
- 重启验证：KWF17030L 仅 1 行（3h/0），529 项目无重复 ✅

### 引擎标准表分类调整：安装调试人工 → 制造费用

- **问题**：表9「辅助明细账安装调试人工表」属于制造费用范畴，之前错误归类在「人工费用」模块
- **修复**：`standard_tables` 表 `module` 字段 `人工费用` → `制造费用`，`table_order` 9 → 11 ✅
- 制造费用模块现有两张表：10-制造费用表、09-辅助明细账安装调试人工表

### 标准表路径记录

- 标准表 Excel 文件统一存放路径：`C:\Users\PC\Desktop\成本分析系统\数据模板\标准表\标准表\`
- 当前目录含 12 张标准表（01-12），其中 10 张 .xlsx 数据文件

---

## V0.106 (2026-06-02)

### 中文项目编码自动过滤 + Excel首行说明自动跳过 + 机械工时规则连通

**核心改动**：

1. **项目编码清洗 — 中文字符自动过滤**（`engine/project-code-cleaner.js`）
   - Step 7 新增中文检测：未匹配的编码若含中文字符（如"杂项处理"、"淮北翌光"）→ 标记 `filtered: true`
   - `cleanImportRows` 对 `filtered` 行从 `jsonData` 中 splice 移除，不写入 `standard_import_rows`
   - 报告新增 `filtered_count` / `filtered_details` 字段
   - executor.js 两处 `normalizeProjectCode` 调用点：`norm.filtered` 行静默跳过，不计入 errors

2. **Excel 导入 — 首行说明行自动检测与跳过**（`server.js`）
   - `sheet_to_json` 前读取前两行原始数据
   - 判定条件：首行 ≤2 非空列 + 总字符 >100（长文本说明）+ 第二行 ≥3 非空列（正常表头）
   - 命中则跳过首行，用第二行做表头，数据行号 +1

3. **机械工时规则连通**（DB fix）
   - 规则 19 `source_column`：`__EMPTY_5` → `工时（含加班）`
   - 规则 19 `group_by` + `filters_json`：`__EMPTY_2` → `项目线号`
   - 根因：首行说明修复后导入列名变化，但 `relationship_rules` 仍用旧 `__EMPTY` 键

**导入效果**（表7-机械工时，3480行）：
- `filtered_count`: 625 行（"杂项处理"/"杂项" 自动过滤）
- `unmatched_count`: 0（不再阻塞引擎）
- 实际导入: 2855 行
- Step 3: `lab_rd_mech_hours = 22,404.1h`，覆盖 134 个项目

**修改文件**：`engine/project-code-cleaner.js`、`engine/executor.js`、`server.js`、`config.js`

## V0.105 (2026-06-02)

### include_in_calc 引擎过滤 — 校验规则勾选列生效

**背景**：引擎 executor.js 完全不读取 `standard_column_rules.include_in_calc` 字段，导致校验规则编辑器中取消勾选的列仍被 Step 3 处理，浪费计算资源。

**修改文件**：`engine/executor.js`

**核心改动**：
- Step 3 加载阶段新增 `include_in_calc` 列过滤配置（行 172-186）
  - 从 `standard_tables` 读取 `source_table_id → table_name` 映射
  - 从 `standard_column_rules` 读取 `include_in_calc=1` 的所有列
  - 构建 `includedCols` Set + `configuredTables` Set
- 规则循环中插入过滤检查（行 222-235）：
  - custom_sql 规则跳过过滤（SQL 自行管理列访问）
  - 未配置表（无 standard_column_rules 记录）全部放行
  - 已配置表中，仅 `include_in_calc=true` 的列通过
  - 被跳过的规则计入 `summary.skipped_not_included`
- **安全机制**：`standard_outsourcing_cost` 等尚未在列规则中配置的表不受影响

**影响范围**：
- 77 条启用规则中：69 通过 | 4 未配置表放行 | 1 跳过（机械工时 `__EMPTY_5`）**→ V0.105 fix 已修复** | 3 条 custom_sql

**⚠️ V0.105 紧急修复 — include_in_calc __EMPTY 列名误杀**：
- **根因**：`standard_column_rules` 存显示名（`工时（含加班）`），规则 19 用原始键（`__EMPTY_5`），不匹配 → 规则 19 被误拦
- **修复**：读取 import 表 headers，按列顺序建立 `raw_key → display_name` 映射，扩展 `includedCols` Set
- **结果**：规则 19 不再被跳过，机械工时 22,404h 正常流入 `intermediate_rd.lab_rd_mech_hours`
- 5 张工时表的勾选列与引擎执行完全对齐

**数据修复**：
- materials 表补入 6 个缺失编码：KHB25X07N/X09N/X12N（佛山项目）、KWF17030L/F20025L（面板）、KWM258113N（售后改造）

**缓存失效**：
- `engine/project-code-cleaner.js` 已有 `clearMaterialsCache()` 导出
- `server.js` 三个 CRUD API（DELETE/POST/PUT `/api/projects`）成功响应后自动调用清除缓存
- 解决新增/修改/删除项目后需手动重启服务引擎才能识别的问题

### UI 体验修复（2026-06-02）

**1. 财务工作区排序 → 服务端全量排序**
- **文件**：`templates/workspace.html` + `server.js`
- `loadData()` 传递 `sort_field` + `sort_dir` 到 API，服务端动态 `ORDER BY`
- 移除前端仅对当前页排序的逻辑（`sortRowsData` / `handleSortClick` 改为 `loadData(1)` 重新请求）
- API 新增排序参数白名单校验，默认 `cost_total DESC`

**2. 分页条数切换修复**
- **文件**：`templates/workspace.html`
- 新增 `currentLimit` 变量替代硬编码 `limit: 50`
- `changeLimit()` 更新 `currentLimit` 后重载数据
- 下拉框 `selected` 动态绑定当前值

**3. 中间表工时列显示**
- **文件**：`server.js` + `templates/intermediate.html`
- 4 个工时列添加 `type: 'hours'` 元数据：lab_prod_hours / lab_as_hours / lab_rd_mech_hours / lab_rd_elec_hours
- 渲染逻辑按类型区分：`type: 'hours'` 显示 `Xh`，其余显示 `¥X`

**4. 中间表搜索 + 排序**
- **文件**：`templates/intermediate.html`
- 页面顶部添加搜索框（实时过滤项目编码）
- 表头可点击排序（支持 3 态：升序→降序→取消）
- 搜索 + 排序可组合使用

**⚠️ 已知**：机械工时 `lab_rd_mech_hours` 有 81 行数据但全是 0h（引擎无对应关系表规则），后续需补充

### V0.105 fix — 机械工时规则连通（2026-06-02）

**背景**：表7「07-机械工时表」有 3,409 条数据、26,989h 总工时，但中间表 `lab_rd_mech_hours` = 0h。表面看是缺规则，实际**规则 19「机械工时」早已存在且配置正确**，被 V0.105 新增的 `include_in_calc` 列过滤误杀。

**根因分析**：
- 表 7 Excel 列名是 `__EMPTY` / `__EMPTY_5`（原始键）
- `standard_column_rules.column_name` = `工时（含加班）`（用户可读显示名）
- V0.105 `include_in_calc` 检查：`includedCols.has('standard_mech_labor|__EMPTY_5')` → **false**
- 实际 `includedCols` 存的是 `standard_mech_labor|工时（含加班）` → 名字不匹配

**修复**（`engine/executor.js`）：
- 新增 header→column_rules 按列序映射逻辑（行 187-217）
- 读取各表最新 import 的 headers JSON
- 按列索引位置对齐 `standard_column_rules`（ORDER BY id = 列序）
- 将 include_in_calc=true 的 `__EMPTY` 原始键补入 `includedCols`

**结果**：
- 规则 19 不再被跳过 ✅
- 机械工时 **22,404h** 正常流入 `intermediate_rd.lab_rd_mech_hours`
- 电气工时 3,756h 不变（未被影响）
- **⚠️ 待处理**：4,558h 无法匹配（"杂项处理" 4,070h + "杂项" 475h），引擎 Step 3 正常阻断

## V0.104 (2026-06-02)

### 项目编码清洗管道 V2.0 — 七步降级匹配

**背景**：工时数据排查发现 558h+ 因编码清洗失败被静默丢弃，导致成本分摊失真。

**七步清洗管道**（engine/project-code-cleaner.js 重写）：
- Step 0: 空值跳过（null/空/-/—/无）
- Step 1: 精确匹配 material_code
- Step 2: 别名匹配 alias_codes
- Step 3: RD- 前缀剥离（RD45-KWF24X38-APBOM → KWF24X38）
- Step 4: "-" 一刀切后缀剥离（KWF24074R-EBOM → KWF24074R）
- Step 5: 4-6 位数字提取匹配（17030-刻蚀剥离一体机 → 17030）
- Step 6: 6 位中间数字 LIKE 匹配（KWM258129N → 258129）
- Step 7: 不匹配 → ERROR（不静默丢弃，用户决定）

**引擎阻断机制**（executor.js + server.js）：
- 执行阶段收集 _codeCleaning.errors + details（含 rule_id、method）
- has_unmatched=true 时返回 HTTP 409 BLOCKED，禁止推进 Step 4
- custom_sql 规则（面板/光伏工时表）同步收集清洗错误

**数据修复**：
- materials 表清除 4 条错误别名（KWM258101N/110N/120N/130N 的子项目别名）
- 清洗报告增加 method_stats（各匹配方式命中率分布）

**代码质量**：
- cleanImportRows: 新增 methodStats 统计
- executor executeSingleRule: code_cleaning 返回 details 数组
- executor executeStep3: 汇聚 custom_sql + simple 两类规则的清洗详情

## V0.103 (2026-06-01)

### 人工成本管线打通 + 工时列分离

**问题1：6条人工金额规则 rule_type 为空**
- 规则 #21/22/28/29/30/34 的 allocation_method 为 None，引擎跳过不执行
- 修复：allocation_method 设为 weighted_average，过滤条件修正为实际部门编号+科目编号='5101'

**问题2：中文列名 curl 传输损坏**
- curl PUT API 时中文列名（部门编号→??????）编码损坏，导致过滤器不匹配
- 修复：Node.js 直连 DB 写入（避免 HTTP 层中文编码问题）

**问题3：工时列混入 lab_subtotal**
- computeSubtotals 和 computeIntermediateSubtotals 对 lab 组全列求和
- 4 个 _hours 列（工时/小时）被当作金额加进 subtotal
- 修复：两处各增加 !col.endsWith('_hours') 过滤，仅金额列参与 subtotal

**问题4：机械工时始终为 0**
- 表7（standard_mech_labor）Excel 首行为合并单元格备注，导入器把备注当列名
- 实际列头存为数据，row_data key 变为 __EMPTY_2 / __EMPTY_5
- Rule #19 的 group_by='项目编号' 永远匹配不到 → 机械工时为 0
- 同时 Rule #21（机械人工 weighted_average, basis=col_85→lab_rd_mech_hours）也因工时为 0 被跳过
- 修复：group_by → __EMPTY_2, source_column → __EMPTY_5, filters 同步更新

**最终验证结果（202604）**：
| 维度 | 金额 |
|------|------|
| 材料成本 | ¥38,255,996 |
| 人工成本 | ¥9,193,044（纯金额，不含工时） |
| 制造成本 | ¥2,348,713（仅包装+运输） |
| **合计** | **¥49,797,753**（504 项目） |

| 工时 | 小时 |
|------|------|
| 生产工时 | 57,333 h |
| 售后工时 | 52,251 h |
| 机械工时 | 22,404 h（新恢复） |
| 电气工时 | 3,698 h |
| **合计** | **135,686 h** |

**已知小尾巴**：
- 生产间接人工 = 0（KZ080201 无 5101 数据）
- 其他部门间接人工 ¥5.48M 范围偏大（含研发/行政等非生产非售后的 5101 科目）
- 工时统计偏差待明天逐项核对

**修改文件**：engine/executor.js（computeSubtotals + computeIntermediateSubtotals）、relationship_rules 表（7 条规则）、config.js（db.options 新增 SSL 设置）

## V0.102 (2026-06-01)

### Step 4 汇总表明细列写入

**问题**：Step 4 只写入 6 个大汇总列（material/labor/oh_grand_total, internal/sale/cost_total），
不写入 73 个明细列（17 mat_* + 18 lab_* + 38 oh_*），导致成本分析页面无法查看明细构成。

**修复**：engine/executor.js executeStep4_GenerateSummary
- 新增从 COLUMN_GROUPS（intermediate_column_groups.json）自动提取所有明细列名
- 每个项目写入时，同时从三张中间表收集各中心的明细列值
- UPDATE 和 INSERT 均包含全部明细列 + subtotal + 汇总列
- 研发中心无源数据 → mat_rd_issue / mat_rd_return 为 0（预期行为，等财务确认补数据）

**验证结果（202604）**：
- 材料 17 列：9/17 有数据 ✅，8 列为零（研发+部分退料/部门领料中间表为零）
- 材料大汇总：¥38,900,302
- 材料小计：¥38,441,302
- 人工明细列也正常写入（lab_prod_hours: 57,310, lab_as_hours: 52,165）
- 执行时间：4.7 秒 / 499 项目


## V0.101 (2026-06-01)

### 材料成本计算修复 — 四大问题

**Issue 1 — 退料被重复计入领料**
- Rule #3（生产工单领料）缺少领/退料过滤，导致 271,632 元退料被计入领料
- 修复：filters_json 新增 {"column":"领/退料","op":"eq","value":"领料出库单"}

**Issue 2 — 客服补料混入生产补料**
- Rule #5（生产补料）使用 contains '补料工单'，子串匹配了客服补料工单
- 修复：改为 eq '补料工单' 精确匹配，剔除 66,023 元客服补料

**Issue 3 — 非工单料件未归集**
- 4,322 行非工单料件 + 559 行空白领料类型共 1,145,292 元完全丢失
- 新增 3 条规则（#77/#78/#79）：
  - intermediate_mfg.mat_dept_issue（生产部/PMC/空/运营中心→生产中心）
  - intermediate_sales.mat_as_dept_issue（客服部→售后中心，列已存在）
  - intermediate_rd.mat_rd_dept_issue（研发部→研发中心，新增列）
- 新增列：intermediate_mfg.mat_dept_issue、intermediate_rd.mat_rd_dept_issue

**Issue 4 — RD- 项目编码未清洗**
- 69 行 RD- 前缀项目编码（如 RD45-KWF24X38-APBOM）导入时未清洗
- 修复：project-code-cleaner.js normalizeProjectCode 新增 RD\d{1,3}- 前缀剥离
- 7 个提取码（KWF24X38 等）全部验证存在于 materials 表，0 行缺失

### 规则变更
- #3: 新增领/退料过滤
- #5: contains→eq 精确匹配
- #77: 非工单料件领料-生产中心（新）
- #78: 非工单料件领料-售后中心（新）
- #79: 非工单料件领料-研发中心（新）

## V0.100 (2026-06-01)

### 售后工时表归集打通

- 面板工时表（表04，4,111行）+ 光伏工时表（表05，1,327行）→ intermediate_sales.lab_as_hours
- executor.js 新增 fallback 列对发现：面板 __EMPTY_x 列、光伏 设备档案/总工时
- 逗号分隔多项目平均分摊（hours/codes.length）
- Rule #33 启用 + Rule #76 创建，74条全部零报错
- intermediate_sales: 123→371行（+248行），lab_as_hours = 52,164.63h

## V0.99 (2026-06-01)

### Bug修复：Excel 列名前后空格导致导入校验失败

- **根因**：财务 Excel 的「分摊金额」列名实际为 ` 分摊金额 `（前后有空格）
  而数据库 Schema 中为 `分摊金额`（无空格），列匹配失败导致所有行该列判为空
- **修复1**：列名匹配 `headers.find()` 增加 `.trim()` 处理两端空格
  - `h.toLowerCase()` → `h.trim().toLowerCase()`
  - `col.column_name.toLowerCase()` → `col.column_name.trim().toLowerCase()`
- **修复2**：`|| ''` → `?? ''` —— 防止数值 0 被当作 falsy 误判为空

## V0.98 (2026-06-01)

### 表11&12重构：迁入「其他导入」+ Schema按Excel重建

- **数据库操作**：
  - `standard_outsourcing_cost`（11-外协费用表）module: 制造费用 → 其他导入
  - `standard_line_alloc`（12-制费线号归集表）module: 直接导入 → 其他导入
  - 删除旧 Schema 列定义，按 Excel 实际列重建（两表各 5 列）
- **表11 Schema**：性质 | 中心 | 研发细分 | 项目线号 | 分摊金额
- **表12 Schema**：性质 | 中心 | 细分 | 项目线号 | 分摊金额
- **前端**：引擎导入页「其他导入」tab 移除 disabled 状态，恢复可点击
  - modules 计数字典加入「其他导入」、count-other 显示勾子

## V0.97 (2026-06-01)

### 新功能：中间表导出

- **API**： — 支持四种导出模式
  - ：全部三中心（生产/售后/研发）所有列
  - ：仅材料成本列（mat_*）
  - ：仅人工成本列（lab_*）
  - ：仅制造费用列（oh_*）
- **前端**：中间表页面右上角新增 4 个导出按钮（全部导出/材料成本/人工成本/制造费用）
- **格式**：XLSX，列名自动映射中文标签，首行冻结

## V0.96 (2026-06-01)

### Bug 修复：放行按钮后端三部曲

**问题链**：前端 CLEANED 表放行按钮点不动 → 后端拒绝 → 逐步排查出三层不匹配
1. **Bug 1**：CLEANED 分支未加入放行按钮逻辑 → import.html CLEANED/READY 分支增加 `table_cfg_status` 检测，FAILED/WARNING 时显示按钮
2. **Bug 2**：后端 API 查询了 `standard_import_data`（状态=CLEANED），但应查 `standard_tables`（状态=FAILED/WARNING） → 统一查询 `standard_tables`
3. **Bug 3**：UPDATE 也写了 `standard_import_data`，但前端读的是 `standard_tables.status`（`table_cfg_status`） → UPDATE 目标改为 `standard_tables`，去掉 `period` 过滤（主表无此字段）

### Bug 修复：引擎 Step 3 重新执行按钮灰色

- `canExecute` 原仅允许 `RELATED` 状态，当前为 `INTERMED`（之前跑过）导致按钮不可点
- 扩展条件：`s === 'RELATED' || s === 'INTERMED'`

### 引擎 Step 3-4 全链路测试 ✅

- **Step 3（中间表）**：materials 过滤生效，从 519 → 415 行（过滤 104 非注册项目）
- **Step 4（汇总表）**：289 行，12 汇总列有真实金额数据
- 76 明细列均为 0（符合预期：等 Phase 3 标准表列映射）
- 项目编码格式全部为 KWF/KWP 标准格式 ✅

### Phase 3 财务确认清单

- **HTML 报告**：6 章（数据流概况/P0缺失表/P1工时/P1制费37项/P2 12表清单/汇总）
- **Excel 可填写版**：5 个 Sheet，颜色区分优先级，制费37项下拉验证（✓/✗/?），讨论记录区
- **引擎数据现状面板 HTML**：引擎管线/KPI/缺口对账簿/标准表状态/缺口量化/讨论议程，核心数字 ¥21.87亿

### 待办
- 放行按钮优化：WARNING 表不应显示放行按钮（仅 FAILED 需要）
- 测试完成后关闭 `config.js` → `testMode.bypass_validation = false`
- Phase 3 执行：等财务确认后补标准表列映射 → 填充 70 明细列

**修改文件**：
- `server.js`：bypass API 修复（查/写 `standard_tables` 而非 `standard_import_data`）
- `templates/engine/import.html`：CLEANED 分支增加放行按钮；`table_cfg_status` fallback 逻辑
- `templates/engine/index.html`：Step 3 `canExecute` 扩展 `INTERMED` 状态

---

## V0.95 (2026-06-01)

### 新功能 1: 全链路「仅处理项目信息表中已有项目」强化

**原则**: 项目信息表中没有的项目不进行成本管理，等有关部门补充建立后再考虑

**实现层级**:
1. **Step 1（导入）**: V0.94 已实现 — `cleanImportRows()` 清洗时 unmatched 编码不入 `_project_code`
2. **Step 3（中间表）**: `executeSingleRule`/`executeCustomSqlRule` unmatched 编码 → skip
3. **Step 4（汇总表）**: `executeStep4_GenerateSummary` 写入前二次过滤 `matCache.byCode`
4. **显示层**: `/api/intermediate` + `/api/stats` + `/api/center-stats` 全部添加 `INNER JOIN materials` 确保只显示已有项目

### 新功能 2: 导入校验「放行」按钮（测试用）

**用途**: 测试阶段对非严重校验错误予以放行，提高测试效率
**控制开关**: `config.js` → `testMode.bypass_validation`（当前: true，测试完改为 false）
**实现**:
- `POST /api/engine/tables/:tableName/bypass-validation`: 将 FAILED/WARNING 状态表标记为 PASSED
- `GET /api/engine/config`: 前端获取测试模式配置
- 导入页面: FAILED 和 WARNING 卡片显示「⏩ 放行」按钮（仅测试模式开启时）
- 放行前弹出确认提示，说明仅用于测试阶段

### 新增: 导入校验结果展示编码清洗报告

导入模态框校验结果区域新增「项目编码清洗报告」模块，展示：
- 清洗条数 / 一致条数 / 空值跳过 / 无法匹配（含前 10 条详情）
- 提醒用户补充缺失的项目信息

**修改文件**:
- `config.js`: +6 行（testMode 配置）
- `engine/executor.js`: +15 行（Step 4 materials 过滤）
- `server.js`: +80 行（bypass API + config API + 所有查询加 materials JOIN）
- `templates/engine/import.html`: +70 行（放行按钮 + cleanup 报告 + bypassTable() + loadConfig()）

---
## V0.94 (2026-06-01)

### 架构重构：项目编码清洗从 Step 3 迁移到 Step 1（导入即清洗）

**核心变更**：将项目编码清洗从引擎 Step 3（中间表生成）前移到 Step 1（标准表导入），
实现"数据进管道第一步就洗干净"的架构目标。

**重大问题修复**：
- 🐛 **V0.93 Bug**：`executeSingleRule` 中 `groups[gk].total += val` 使用了原始编码 `gk`
  而非清洗后的 `cleanCode`，导致 `KWF23336R-AEBOM` 和 `KWF23336R` 无法合并到同一组
  → 修复为 `groups[cleanCode].total += val`

**新增文件**：
- `engine/project-code-cleaner.js`：独立共享模块
  - `loadMaterialsCache(pool)` — 加载 materials 表到 Map 缓存（模块级单例）
  - `normalizeProjectCode(cache, rawCode)` — 5 级降级匹配
  - `cleanImportRows(cache, jsonData)` — 扫描导入数据、自动检测项目编码列、批量清洗
  - `detectProjectCodeColumn(headers)` — 列名模式匹配（优先：项目线号 > 项目编号 > 线号 > 编码）

**修改文件**：
- `server.js`：导入 API `POST /api/engine/import` 中，在 `writeImportRows` 前调用清洗，
  清洗后每行的 `row_data` 中新增 `_project_code` 字段
- `engine/executor.js`：内联清洗代码替换为 `require('./project-code-cleaner')`，
  `executeSingleRule` 和 `executeCustomSqlRule` 优先使用 `_project_code`，fallback 到运行中清洗

**架构变化**：
```
旧: Step1(导入脏数据) → Step2(校验脏数据) → Step3(清洗+关系计算)
新: Step1(导入+清洗) → Step2(校验干净数据) → Step3(纯关系计算)
```

**清洗报告**：
- 导入 API 响应新增 `cleanup` 字段，包含：`project_code_column`（检测到的列名）、
  `cleaned_count`（清洗条数）、`skipped_count`（空值跳过）、`unmatched_count`（无法匹配）、
  `unmatched_details`（前 100 条错误详情）

**待办**：配置页允许用户指定每张表的项目编码列名（当前为列名自动检测）

**修改文件**：
- `engine/project-code-cleaner.js`：新增，~150 行
- `engine/executor.js`：重构，~30 行变更
- `server.js`：+20 行

---
## V0.93 (2026-06-01)

### 新增功能：项目编码自动清洗与校验（引擎 Step 3）

在引擎执行器 (engine/executor.js) 中新增项目编码规范化管道，自动处理导入数据中的非标准项目编码:

**清洗规则（按优先级）**:
1. **空值跳过**: 项目编号为空/null/纯空格/`-`/`--` 的行自动跳过，不参与聚合
2. **后缀剥离**: KWF23336R-AEBOM -> KWF23336R，去除 `-`/`_`/`+`/中文等后缀后匹配
3. **别名匹配**: 先按 material_code 和 alias_codes 精确/模糊匹配
4. **纯数字降级**: 无精确匹配时提取纯数字部分（如 23336），在项目信息表中唯一关联时自动确定
5. **无匹配报错**: 以上均无法匹配时记录错误，提示用户新增项目信息

**技术实现**:
- loadMaterialsCache(): 启动时加载全部项目编码到内存（Map 结构），零延迟查表
- normalizeProjectCode(): 同步清洗函数，5 级降级匹配
- 适用于 executeSingleRule（直接规则）和 executeCustomSqlRule（自定义 SQL/UNPIVOT 规则）
- 清洗结果写入引擎执行日志 engine_execution_log.summary.code_cleaning

**修改文件**:
- engine/executor.js: +120 行（缓存 + 清洗函数 + 3 处调用点）

---
## V0.92 (2026-06-01)

### Bug修复
- **售后中心中间表=0条**: 27条售后规则全部无法匹配数据，三重根因：
  - 列名映射过期：项目线号→项目编号、金额→成本金额、部门→行政单元名称、单据类型→领/退料、成本中心→部门名称、科目大类→科目名称、本期借方发生额→本期发生
  - PUT /api/relationship-rules/:id 路由 null 安全缺陷：!== undefined 不保护 null，改为 != null
  - standard_requisition 实际行数据为空（V0.91 已修复大表写入）
- 修复：批量更新68条规则157处列名映射；PUT路由null-safe修复15处；引擎重置后重跑Step3
- 结果：售后中心0→172条，三中心合计519条（生产250+售后172+研发97）

### 合规修正
- 中间表页面：新增202604期间选项并默认选中；批量更新所有模板版本号至V0.91

### 技术优化
- PUT /api/relationship-rules/:id: !== undefined 改为 != null（15处），修复null值.replace()报错

## V0.91 (2026-06-01)

### Bug修复
- **导入大表失败（INSERT 超限 + >5000行未写入）**: SQL Server 限制单条 INSERT 最多 1000 个 row value expressions，且原代码对 >5000 行的表直接跳过写入
  - 根因：原代码用字符串拼接生成 VALUES (...),(...) 一次性插入，1483 行即触发 exceeds-the-maximum-allowed-number-of-1000-row-values
  - 根因2：if (totalRows <= 5000) 条件下写入，>5000 行（如领退料明细表 36,052 行）完全跳过，导致 standard_import_rows 为空，预览报"暂无数据"
  - 修复：统一使用已有的 writeImportRows() 辅助函数（基于 sql.Table + bulk，每批 500 行），支持任意数量，彻底绕过 1000 行限制
  - 影响：所有表无论大小均可正常导入和预览

## V0.90 (2026-06-01)

### Bug修复
- **查看数据按钮报错**: `previewData()` 取 `data.columns.forEach()` 但后端 `/api/engine/tables/:tableName/preview` 未返回 `columns` 字段，`data.columns` 为 undefined 导致 TypeError
  - 后端补充 `columns` 字段：从首行数据 keys 推导（过滤 `__row` 内部字段）
  - 验证：API 正常返回列名列表，前端弹窗渲染正常

## V0.89 (2026-06-01)

### Bug修复
- **导入页出现重复表**: `standard_import_data` 中 (table_name, period) 无唯一约束，同一表多次导入会产生多条记录，前端渲染重复卡片
  - 导入逻辑增加"同一表+期间已存在则先删除旧记录"的 UPSERT 行为
  - 已清理旧重复数据（`standard_requisition` 202604 期 2 条 → 保留 1 条）

## V0.88 (2026-05-30)

### Bug修复
- **清洗/解锁按钮报错**: `cleanTable()`/`unlockTable()` 的 `fetch()` 未发送 body 和 Content-Type 头，`express.json()` 不解析请求体导致 `req.body` 为 `undefined`，访问 `.period` 抛 TypeError
  - 服务端: 5 处 `req.body.period` 改为 `(req.body && req.body.period) || (req.query && req.query.period) || '202604'` 防御性访问
  - 前端: `cleanTable()`/`unlockTable()` 添加 `headers: {'Content-Type': 'application/json'}` + `body: JSON.stringify({period})`

## V0.87 (2026-05-30)

### Bug修复
- **导入校验结果页崩**: POST `/api/engine/import` 返回的 `summary` 未嵌套在 `validation` 下，前端 `data.validation.summary` 取值报 TypeError
  - 统一 3 条导入相关 API 响应格式为 `{ validation: { summary, error_count, errors } }`
  - 修复路由: POST `/api/engine/import`、GET `/api/engine/imports/:id/errors`、GET `/api/engine/errors/:period/:table`

## V0.86 (2026-05-30)

### Bug修复
- **校验规则编辑器页面崩溃**：`/api/conditional-rules` CRUD 路由全部缺失（404），条件规则标签页加载失败
  - 新增 4 条 CRUD API: GET/POST/PUT/DELETE `/api/conditional-rules`
  - 支持按表过滤、单字段更新、新建/删除条件校验规则

## V0.85 (2026-05-30)

### Bug修复
- **引擎导入页崩溃**： 页面所有 API 路由缺失，导致全页面白屏
  - 新增 11 条导入 API 路由：
    -  — 标准表列表+导入状态
    -  — 列定义
    -  — 条件校验规则
    -  — Excel 上传→解析→校验→入库（multer+xlsx）
    -  — 导入错误详情
    -  — 校验报告
    -  — 清洗确认
    -  — 解锁
    -  — 数据预览
    -  — SSE进度（stub）
    -  — 标注下载（stub）
  - 新增  依赖导入和上传目录自动创建

## V0.84 (2026-05-30)

### Bug修复
- **引擎首页白屏**：缺失 `GET /api/engine/progress` 路由导致页面卡在加载中...
  - 新增完整路由，返回引擎状态、标准表定义（12张，含真实列数）、导入记录、规则统计、中间表/汇总表状态
  - 修复 `standard_tables` 查询引用不存在的 `column_count` 列（改为从 `standard_table_schema` 子查询获取）
  - 修复 `rule_coverage` 超 100% 问题（`Math.min` 封顶）
  - 标准表显示名 客服面板工时表/客服光伏工时表 → 售后面板工时表/售后光伏工时表
  - 版本徽标 V0.77 → V0.84

## V0.83 (2026-05-30)

### 修改
- **三大中心名称统一**："客服中心" → "售后中心"
  - 数据库：`department_center_mapping` 表 `cost_center_type1`/`cost_center_type2` 字段更新（5+4行）
  - 前端：`dept-mappings.html` 归集中心下拉选项
  - 统一三中心：生产中心、研发中心、售后中心

## V0.82 (2026-05-30)

### 新增
- **weighted_average 分摊逻辑**：39 条加权平均规则全部打通（executor.js）
  - 新增 `executeWeightedAverageRule()` 函数：源数据聚合总额 → 按基数比例分配到各项目
  - 4 个分配基数：`col_85`(CH机械工时)、`col_86`(CI电气工时)、`col_93`(CP生产工时)、`col_99`(CS售后工时)
  - 基数列自动映射到中间表实际列名（`data/allocation_basis_map.json`）
  - 零值保护：源总额为 0 或总基数为 0 时跳过并打 warning
- **custom_sql 规则执行**：2 条 UNION 规则已实现（executor.js）
  - 新增 `executeCustomSqlRule()` 函数：支持"多项目列 UNPIVOT + 工时聚合"模式
  - 自动发现 项目N/项目N工时 列对，动态 UNPIVOT 并 GROUP BY
  - 规则 #20 "电气工时UNION" → `intermediate_rd.lab_rd_elec_hours`
  - 规则 #33 "售后工时面板光伏" → `intermediate_sales.lab_as_hours`
- 导航栏「信息维护」下拉菜单（V0.81 延续）→ 10 个模板全部更新

### 验证
- Step 3 引擎执行：73条规则 0错误 0警告 0跳过 ✅
- custom_sql × 2：无源数据时优雅退出（返回 message，不打 error）✅
- weighted_average × 39：无源数据/无基数时正确跳过 ✅
- 直接规则 × 32：正常执行，intermediate_mfg 写入 5 行 ✅

### 文件变更
- `engine/executor.js`：+230行（新增 2 个函数 + 基数映射加载）
- `data/allocation_basis_map.json`：新建（col_* → 列名映射）
- `server.js`：版本注释更新
- `config.js`：version → V0.82

---

## V0.80 (2026-05-30)

### 修复
- **恢复引擎执行路由**：V0.79 清理脚本误删  和 ，已从 V0.78 git 历史恢复
- **Step 2 规则检查改用 DB 查询**：原从  文件读取，改为 
- **executor.js 变量遮蔽 Bug**： 中局部  遮蔽了 mssql 模块的 ，导致 

### 新增
- **Step 3 subtotal 列计算**： 函数在规则执行完成后，根据  动态构建 SUM 表达式，写入 //
- **executor.js 添加 mssql 引用**：新增  以支持参数化查询

### 验证
- Step 3 → intermediate_mfg.mat_subtotal 5行全部非零，与明细列累加匹配 ✓
- Step 4 → cost_summary_v2 值与中间表 subtotal 完全一致 ✓
- 端到端数据流闭环验证通过 ✓

## V0.79 (2026-05-30)

### 重构
- **合并重复的规则编辑器**：删除旧的 `/relation-editor`（JSON文件模式），统一为 `/relationship-rules`（DB表模式）
  - 删除 `templates/relation-editor.html` + `data/relation-rules.json`
  - 删除 6 个旧 API（/api/relation-editor/*）
  - `/relationship-rules` 导航标签从"勾稽规则"更名为"关系编辑"
  - 更新所有 10 个模板的导航栏 + 引擎向导提示链接
- 引擎 Step 2 规则检查从 JSON 文件迁移至 DB 表查询（`relationship_rules WHERE enabled=1`）

### 修复
- 修复清理脚本导致 3 个页面路由（/projects, /rules, /relationship-rules）被误删的问题

### 文件变更
- 删除：`templates/relation-editor.html`、`data/relation-rules.json`
- 修改：`server.js`（-130行，+30行）、`templates/*.html`（10个模板导航栏）

## V0.78 (2026-05-30)

### 新增
- **引擎 Step 3-4 核心管道**：标准表数据 → 规则驱动 → 中间表 → 汇总表，端到端打通
- ：引擎执行模块，支持 Step 3（中间表生成）和 Step 4（汇总表生成）
- ：中文标签→英文字段映射表（77条）
- ：三中心列分组配置，用于动态计算小计
- ：测试数据生成脚本，插入200行标准表数据用于验证管道
- ：数据库重置脚本，清除期间数据并重置引擎状态

### 修复
- 修复 executor.js 列名错误：→、→
- 修复中文标签无法匹配英文字段名的问题（column_label_map）
- 修复 cost_summary_v2 INSERT 缺少  导致 NULL 约束失败
- 修复 cost_summary_v2 INSERT 引用不存在的 / 列

### 已知限制
- 41/73条规则未执行：39条 weighted_average + 2条 custom_sql（待实现）
- 中间表 subtotal 列（mat_subtotal/lab_subtotal/oh_subtotal）暂未计算

# 变更记录

## V0.77 (2026-05-30)

### 规则浏览器页面：73条勾稽关系规则可视化

**新增页面**：`/relationship-rules` — 勾稽关系规则浏览器

**功能**：
- 表格式浏览全部 73 条规则，支持按成本中心筛选（全部/生产/售后/研发）
- 搜索：按规则名称、目标列、源列、备注关键词搜索
- 统计栏：实时显示各中心规则数量
- 点击行 → 弹窗查看完整详情（JSON 格式化展示筛选/排除/SQL）
- 编辑模式：全部字段可编辑（含 JSON 文本区），保存后即时刷新
- 一键启用/禁用（toggle switch），无刷新更新
- ESC 关闭弹窗

**改动文件**：
- 新增：`templates/relationship-rules.html`（~24KB）
- 修改：`server.js`（新增 GET `/relationship-rules` 路由）
- 修改：全部 8 个模板导航栏添加「勾稽规则」入口
- 修改：`config.js` + 全部模板版本号 V0.76→V0.77


## V0.76 (2026-05-30)

### 数据初始化：73条勾稽关系规则入库

**背景**：V0.75 创建了 `relationship_rules` 表，本版将 Excel 中全部 70+ 条勾稽关系规则翻译为结构化 JSON 并批量插入。

**实现**：
- 读取 `20260530-勾稽关系.xlsx`，提取3大成本中心全部逻辑规则
- 编写 Python 脚本 `_gen_rules.py` 将自然语言规则翻译为结构化 JSON（73条）
- 翻译要点：
  - "仓库 成品仓 半成品仓 剔除" -> `exclude_json`
  - "工单名称=生产任务单+研发工单" -> `filters_json: contains_any`
  - "按照CH机械工时加权平均分摊" -> `allocation_method: weighted_average` + `allocation_basis: col_XX`
  - 表8电气工时（3列需 UNION ALL）-> `custom_sql`
  - 表4/5售后工时（多设备拆分）-> `custom_sql` 占位
- 编写 Node.js 脚本 `_insert_rules.js` -> 清空旧数据 -> 批量 INSERT 73条
- 验证：API `GET /api/relationship-rules` 返回 73 条，mfg=29 / sales=22 / rd=22，全部 enabled

**数据分布**：
| 成本中心 | 规则数 | 含 custom_sql | 含 allocation |
|----------|--------|--------------|---------------|
| intermediate_mfg | 29 | 1 | 19 |
| intermediate_sales | 22 | 1 | 13 |
| intermediate_rd | 22 | 0 | 7 |
| **总计** | **73** | **2** | **39** |

**改动文件**：`server.js`（无改动）、`config.js`（版本号同步 V0.67->V0.76）、全部模板（版本号同步）


## V0.75 (2026-05-30)

### 建表：关系表计算规则 + 未来信息表占位
- **新增表 `relationship_rules`**：关系表计算规则存储
  - 字段：name, rule_order, target_center, target_column, source_table_id, source_column, aggregation, filters_json, exclude_json, group_by, allocation_method, allocation_basis, custom_sql, enabled, description
  - 每条规则 = 一条勾稽关系逻辑（筛选→取数→分摊→归集到目标列）
- **新增表 `department_center_mapping`**：部门→成本中心映射（占位，后期实现）
- **新增表 `account_category_mapping`**：科目→大类映射（占位，后期实现）
- **新增 API**：
  - `GET/POST /api/relationship-rules` — 规则CRUD
  - `GET /api/relationship-rules/active` — 获取启用的规则（计算引擎专用）
  - `PUT/DELETE /api/relationship-rules/:id` — 更新/删除规则
  - `GET /api/department-center-mapping` — 部门映射占位
  - `GET /api/account-category-mapping` — 科目映射占位

### 关键通道架构确认（讨论结论）
| 问题 | 决策 |
|------|------|
| 通道架构 | 关系表=规则配置JSON，不存中间数据 |
| 规则表达 | 结构化字段 + custom_sql兜底 |
| 计算顺序 | 前期人工order字段排序 → 后期升级DAG自动分析 |
| 未来表接入 | 方案A：计算时在线JOIN查询 |


## V0.74 (2026-05-30)

### UI优化：校验规则编辑器左栏导航重构

- **条件规则入口上移**：从标准表列表底部移至「系统规则」分组，紧接全局规则下方
- **左栏导航统一**：替换老旧的 `global-list-item` 为统一的 `.nav-item` 组件
- **视觉分组**：系统规则（🛡 全局 + 条件）+ 标准表规则（⊞ 表列表），分组标题带图标
- **激活态色系**：全局→绿色、条件→紫色、标准表→蓝色，一眼区分
- **CSS 清理**：移除冗余的 `global-list-item` 样式，统一 `.nav-item` / `.nav-icon` / `.nav-label` / `.nav-badge`

**改动文件**：`templates/rules.html`

---

## V0.73 (2026-05-30)

### 新功能：条件规则管理 — 接入校验规则编辑器

**背景**：V0.72 条件规则仅能查看，无法修改。用户需要在 `rules.html`（校验规则编辑器）中管理。

**实现**：

**后端（server.js）**：
1. 新增 CRUD 端点：`GET/POST /api/conditional-rules`、`PUT/DELETE /api/conditional-rules/:id`
2. 修复 V0.72 引入的 `pool.get()` bug：统一改用 `getPool()` 获取数据库连接
3. 管理 API 含已禁用的规则（不同于导入页的 GET 仅返回 enabled=1）

**前端（templates/rules.html）**：
1. 左侧面板新增「条件规则」入口，与「全局规则」「标准表规则」并列
2. 右侧面板：按标准表分组展示所有条件规则
3. **交互方式**：
   - 双击字段进入编辑（条件列/条件值/目标列/允许值/级别/描述）
   - 输入框按 Enter 或失焦保存，Esc 取消
   - 级别字段下拉选择（block/warning/info）
   - 开关切换启用/禁用（即时保存）
   - 删除按钮（含确认）
   - 「添加规则」按钮：按当前筛选的默认表创建新规则
4. 支持按标准表筛选
5. 即时保存：每个字段修改独立调用 PUT 接口

**改动文件**：`server.js`、`templates/rules.html`

---

## V0.72 (2026-05-30)

### 新功能：条件校验规则（跨列条件校验）

**需求**：03-其他出库表中"残项领料出库单"只能从"成品仓"或"半成品仓"出库。

**实现**：
1. **新表 `standard_conditional_rules`**：存储跨列条件规则
   - 字段：table_name, condition_column, condition_value, target_column, allowed_values, level, description, enabled
2. **validator.js 新增 2d 步骤**：逐行检查条件列值 → 目标列值是否在允许集合
3. **API**：`GET /api/engine/conditional-rules?table=xxx` 查询条件规则
4. **UI**：导入弹窗中展示当前表的条件规则清单；校验结果中独立高亮条件规则冲突

**已配置规则**：
- standard_outbound：单据名称=残项领料出库单 → 仓库名称 in (成品仓,半成品仓) 【阻断级别】

**改动文件**：
1. DB：新建 `standard_conditional_rules` 表 + 插入第一条规则
2. `engine/validator.js` — 新增条件规则校验步骤（step 2d）
3. `server.js` — 新增 API + 导入时查询并传入 conditionalRules
4. `templates/engine/import.html` — 条件规则展示 + 冲突高亮

---

## V0.71 (2026-05-30)

### 优化：calcColumnsOnly 模式下不再提示"未定义列"

**问题**：导入含多列（含未纳入计算列）的 Excel 时，即使勾选了"只校验计算列"，仍会弹出大量"Excel 中存在未定义列」的提示（info 级别），干扰视线。
- 根因：validator 的"未定义列"检查未受 `calcColumnsOnly` 开关控制
- 修复：`if (!options.calcColumnsOnly)` 包裹未定义列检查循环，calc 模式下直接跳过

**效果**：只校验计算列时，只显示纳入计算列的校验结果，不再提示 Excel 中的额外列

**改动**：`engine/validator.js`

---

## V0.70 (2026-05-30)

### Bug修复：项目名称列被误匹配为项目编码列

**问题**：导入含"项目名称"列的表时，validator 把"项目名称"当成项目编码列做存在性校验，报"项目名称不存在"。
- 根因：匹配规则 `includes('项目')` 同时匹配了"项目名称"（描述性名称，不是编码）
- 修复：加入 `&& !c.column_name.includes('名称')`，排除含"名称"的列

**当前匹配规则**（最终版）：
```
(c.column_name.includes('项目') && !c.column_name.includes('名称')) || c.column_name.includes('编码')
```
匹配：项目编号、项目号、项目1/2/3、编码等
排除：项目名称、品号、品名、材料品号等

**改动**：`engine/validator.js`

---

## V0.69 (2026-05-30)

### Bug修复：入库/出库表"品号"被误校验为项目编码

**问题**：导入 02-入库明细表/03-其他出库表 时报"品号不存在"。
- 根因：V0.68 扩展匹配规则时加入了 `includes('品号')`，但入库/出库/领料表的"品号"是材料编号（如 ZCL001），不是项目编码（如 KWF25001R）
- 修复：从项目号列名匹配规则中移除 `includes('品号')`，只保留 `项目` + `编码`

**验证**：Node 测试脚本验证——品号列不再触发项目存在性校验，项目编号列正常校验 ✅

**改动**：`engine/validator.js`

---

## V0.68 (2026-05-30)

### Bug修复：Validator项目号校验 + 关系表编辑器下拉过滤

**问题1**：导入标准表报"项目号不存在"，但无法判断是数据问题还是校验逻辑bug。
- 根因：validator 项目号列名只匹配 `项目编号` 或 `编码`，漏匹配 `项目号`/`品号` 等列
- 修复：`c.column_name.includes('项目') || c.column_name.includes('编码') || c.column_name.includes('品号')`
- 同时修复：只校验第一个匹配列 → 改为遍历所有匹配列

**问题2**：关系表编辑器"选择标准表"下拉不显示已选值，来源列下拉未过滤。
- 根因1：renderSourceRow 中 `<option>` 缺少 `selected` 属性
- 根因2：server.js 中 `include_in_calc: r.include_in_calc !== false` 当SQL返回数字0时判断错误（0!==false为true）
- 修复1：renderSourceRow 添加 `selected` 属性判断
- 修复2：`include_in_calc: Boolean(r.include_in_calc)`

**改动文件**：
1. `engine/validator.js` - 项目号列名匹配扩展 + 多列遍历
2. `server.js` - include_in_calc 布尔映射修复 + 版本号V0.68
3. `templates/relation-editor.html` - renderSourceRow selected属性

---

## V0.67 (2026-05-30)

### 校验规则与关系表编辑器优化：纳入计算列过滤

**背景**：用户与财务对接后确认，并非每列都参与中间表计算。用户勾选纳入计算的列，校验和关系表只处理这些列，减少系统压力。

**改动**：

1. **engine/schema-manager.js**： 增加 LEFT JOIN standard_column_rules，返回  字段
2. **server.js** ：返回列时带上  字段
3. **engine/validator.js**： 增加  参数
   -  时，只校验  或  的列
   - 必填列始终校验（业务要求，即使不纳入计算也要有数据）
4. **server.js** ：调用 validate 时传入 
5. **templates/relation-editor.html**：增加  函数
   - 在  后执行，过滤来源列下拉
   - 只显示  或已选中的列
   - 已选但未纳入计算的列标灰显示 

**影响范围**：
- 导入校验：只校验纳入计算的列（减少校验工作量）
- 关系表编辑器：来源列下拉只显示纳入计算的列（减少误选）

**待优化**：
- 关系表编辑器中已配置但后取消纳入计算的列：当前标灰提示，未自动清空（用户要求后续分析后再设置初始设置）

## V0.66 (2026-05-30)

### 标准表与导入页签优化
- **标准表12张确认**：第11张「外协费用表」预留占位（table_name=standard_outsourcing_cost，module=制造费用，暂缺模板）
- **「其他导入」页签**：制造费用后新增第4个灰色tab（disabled样式，点击无响应，显示暂未开放占位文案）
- **DB调整**：standard_line_alloc 的 table_order 从11→12；新增 standard_outsourcing_cost 占位记录 + 占位列定义
- **前端改动**（templates/engine/import.html）：
  - CSS：新增  样式
  - HTML：新增第4个tab按钮（灰色+title=暂未开放）
  - JS：点击事件跳过disabled tab；updateModuleCounts加入其他导入计数；renderCards处理其他导入显示

## V0.65 (2026-05-29)

### Bug修复：数据区和中间表区新列未显示
- 问题：V0.64 新增5列后服务未重启，workspace页 localStorage 缓存旧列配置
- **workspace.html**： 增加新列自动合并逻辑（localStorage 旧配置中缺失的列自动设为可见）
- 重启了 Node 服务后中间表页通过动态 API 自动获取到新列

## V0.64 (2026-05-29)

### 汇总表新增5列 + 中间表同步

根据最新汇总表模板（20260529汇总表.xlsx），本期发生区制费明细新增5列：

**研发中心 +4列**（技术服务费，类比差旅费结构）：
- `oh_rd_mech_tech_service_direct` — 机械技术服务费直接归集
- `oh_rd_mech_tech_service` — 机械技术服务费
- `oh_rd_elec_tech_service_direct` — 电气技术服务费直接归集
- `oh_rd_elec_tech_service` — 电气技术服务费

**售后中心 +1列**：
- `oh_as_tech_service` — 售后技术服务

### 变更范围

| 层面 | 文件 | 改动 |
|------|------|------|
| DB | cost_summary_v2 | ALTER TABLE 加5列 |
| DB | intermediate_rd | ALTER TABLE 加4列 |
| DB | intermediate_sales | ALTER TABLE 加1列 |
| 代码 | server.js | SQL SELECT + 中文映射 + INTERMEDIATE_COLUMNS 同步 |
| 代码 | templates/relation-editor.html | CNM 字典新增5个中文名映射 |
| 代码 | create_intermediate_tables.sql | DDL 新增5列，注释修正 8→12项, 10→11项 |
| 代码 | data/column_meta.json | 元数据新增5条 |
| 文档 | 中间表分析报告.md | 研发18→22项, 售后21→22项 |
| 文档 | 成本分析引擎设计方案.md | 同上 |

### 新增列位置
- 研发4列插入在「电气租赁费」之后、「厂内租赁费」之前
- 售后1列插入在「售后劳保」之后、「售后其他」之前

### 待跟进
- 本期累计区87列尚未入库（结构分析已完成，需确认方案后建表）

## V0.63 (2026-05-29)

### 修复：关系编辑器 "Invalid regular expression flags" 语法错误

**根因**：V0.59 生成的 `renderColList()` 压缩版 JS 包含不可见的语法缺陷，
node --check 和浏览器均报 "Invalid regular expression flags"，导致整个 script 块无法执行，页面永远显示"加载中"。

**修复**：将 `renderColList()` 从压缩单行重构为可读多行版本：
- 字符串拼接全部展开为可读格式
- `Array.includes()` → `String.indexOf()`（消除潜在的 parser 歧义）
- HTML 属性统一用单引号包裹，避免与 JS 字符串双引号冲突
- 三元表达式 + 可选链展开为标准 if/else

**根因分析**：V0.59 的 AI 压缩生成工具在字符串拼接、`||` 运算符、`</...>` 标签与 JS 语法交织时产生了仅运行时暴露的结构性缺陷。

## V0.62 (2026-05-29)

### 关系编辑器 全中文名称 + UI 优化

**问题1: 左侧中间表列清单显示英文列名**
- 新增 `CNM`（Column Name Map）字典，73个中间表列名 → 中文名称映射
- `renderColList()` 中列名显示改为 `CNM[cn]||cn`
- 覆盖三大中心：生产40列、售后32列、研发29列

**问题2: 来源配置弹窗下拉选项问题**
- 表下拉：新增 `TNM`（Table Name Map）字典，11张标准表 → 中文名称
  * 显示 `TNM[table_name]||display_name||table_name`，优先中文
- 列下拉：修复 `[object Object]` bug
  * 根因：API 返回列的完整对象，原代码 `c` 直接拼接导致显示 `[object Object]`
  * 修复：`c` → `c.column_name` 获取列名，显示 `CNM[c.column_name]||c.column_name`

**问题3: 输入框太小 + 风格不统一**
- 计算公式 textarea: `height:80px` → `min-height:120px`，字体 Consolas 13px
- 规则描述 textarea: `height:80px` → `min-height:100px`，字体 13px
- 来源行 select/input: 内边距 5px→6px，字号 12px→13px，圆角统一 `var(--radius-sm)`
- `.fg textarea` 全局最小高度 60px→80px


## V0.61 (2026-05-29)

### 关系编辑器 + 校验规则编辑器 运行时错误修复

**Bug 1: 关系编辑器（relation-editor.html）三面板"加载中"**

根因分析：
- `const q` 变量未定义，8处使用 `+q+` 拼接HTML onclick属性均产生 `undefined` 字符串
- `DOMContentLoaded` 事件可能在 script 执行前已触发（时序问题）

修复措施（3项）：
1. JS 顶部添加 `const q='"';`
2. `document.addEventListener("DOMContentLoaded",init)` → 增加 `document.readyState` 检查，若已就绪则直接调用 `init()`
3. `init()` 函数内添加 try/catch 和 console.log 诊断日志

**Bug 2: 校验规则编辑器（rules.html）"加载判定失败: cr.forEach is not a function"**

根因：API `/api/column-rules/:table` 返回 `{success:true, rules:[...]}`，但 JS 将整个响应对象当作数组调用 `.forEach`
- 修复：`cr.forEach(...)` → `(cr.rules||[]).forEach(...)`

## V0.60 (2026-05-28)

### relation-editor.html 页面"加载中"修复（JS 语法错误，第5次复现）

**Bug 现象**：V0.59 重写的关系编辑器页面三个面板全部卡在"加载中"，JS 无法执行。

**根因**：压缩单行 JS 中，双引号字符串内嵌套的双引号 HTML 属性值（如 `class="bi bi-inbox"`、`value=""+t.table_name+""`）导致 JS 解析器字符串边界混乱。
- 原始 5 个语法错误，分布在 Line 12/16/17/30/33
- 逐轮修复：class/placeholder/title → 单引号 HTML 属性；value=""+expr+"" → value='"'+expr+'"'；icon+"'" 字符串边界重构
- 最终 3 轮精细修复（Line 17 的 4 处 value/title 引号 + Line 30 的 title 引号 + Line 33 的 icon 拼接），通过 node --check 验证

**调试方法论**：
- `node --check` 提取 <script> 块做语法检查
- Python 精准字符串替换（避免 Bash heredoc 引号冲突）
- 二分法隔离错误位置

**经验教训**：
- 压缩单行 JS + 内嵌 HTML 双引号 = 定时炸弹，后续 JS 重构时应使用模板字面量（反引号）或单引号字符串

## V0.59 (2026-05-29)

### Track B: 关系编辑器重构（中间表列 → 来源视角）

**核心变更**：关系编辑器从"标准表→中间表"映射翻转为"中间表列→数据来源"视角

#### 前端（relation-editor.html 完全重写）
- **三面板布局**：左侧（中间表列清单+中心Tab切换）、中间（列配置编辑器+来源映射）、右侧（标准表参考）
- **中心Tab切换**：生产(mfg)/售后(sales)/研发(rd) 三个Tab，按材料/人工/制费分组折叠
- **列状态标识**：✓ 已配置 / — 未配置，严重级别徽章（强制/警告/提示）
- **来源映射行**：动态增删行，每行包含来源表+来源列+聚合运算符(SUM/AVG/COUNT/MAX/MIN/DIRECT)+过滤条件
- **列编辑器**：计算公式（textarea）+ 规则描述（textarea）+ 启用开关（toggle）+ 严重级别（select）
- **底部统计栏**：已配置/未配置数量 + 完成率百分比
- **标准表参考面板**：右侧可折叠查看所有标准表及其列清单
- **保存机制**：支持单中心保存和全部保存，变更追踪（dirty indicator）
- **Toast通知**：操作结果提示（自动消失）

#### 新增API路由
- `GET /api/standard-tables`：返回标准表清单及列定义（`{success, data: {tables}}`）
- `GET /api/intermediate-columns/all`：返回三个中间表所有列（`{success, data: {mfg, sales, rd}}`）

#### 修复
- `GET /api/intermediate-rules/:table` 响应格式：`r.recordset` → `{success, rules}`（JS端适配）
- `source_tables` JSON序列化：GET时解析JSON string→array，PUT时array→JSON.stringify()
- CSS `.toggle-slider:before` 补充 `content: ""`（伪元素渲染必需）
- `server.js` PUT路由：`rule.source_tables` 自动判断类型后序列化
- `PUT /api/intermediate-rules/:table`：UPDATE → MERGE（UPSERT），支持新建列规则+更新已有规则

#### JS编写策略
- 因 Bash heredoc + Node.js `-e` 多层引号转义冲突，采用 chunked `appendFileSync` 分片写入
- 用 `String.fromCharCode(39)` 避免 JS onclick 中的单引号转义问题

## V0.58 (2026-05-29)

### 规则编辑器 JS 语法错误修复（第三次复现）

**Bug 修复**：
- **根因定位**：`renderSchema()` 函数中 `▼`（U+25BC）、`≤`（U+2264）、`\d` 三个特殊字符导致 Node.js `--check` 报 `SyntaxError: Invalid or unexpected token`
- **修复方案**：完全重写 `renderSchema` 函数 —— 所有变量名缩短为单字母、`\d` → `[0-9]`、模板数组用 `l`/`c` 键
- 通过 `node --check` 语法验证（Exit Code 0），服务重启后页面正常加载

**调试方法论沉淀**：
- 当 HTML 模板中 JS 完全无法执行时（页面始终显示默认 HTML），用 `node --check` 对整个 `<script>` 块做语法检查
- 增量二分搜索法：从 `function renderSchema(){...}` 体逐步删减定位具体字符位置
- 括号计数验证：`Final: p=1 b=3 br=0` → 花括号不平衡确认问题在此函数

## V0.57 (2026-05-29)

### 规则编辑器加载失败 UX 修复

**Bug 修复**：
- `loadTables()` 错误处理：失败时不再永久显示"加载中..."，改为显示错误信息 + "重试"按钮
- `loadGlobalRules()` 错误处理：同样改为错误信息 + 重试
- `loadTables()` 增加 `resp.ok` 状态检查（原来仅 try-catch，HTTP 错误不触发）
- **修复 `updateSaveButton is not defined`**：函数从表达式赋值改为 `function` 声明（享受 hoisting），移至脚本顶部在所有调用之前定义
- **全局规则增加可编辑说明字段**：描述列从 180px 单行 `<input>` 升级为多行 `<textarea>`（`min-width:250px`，可拖拽调整高度），管理员可自行维护规则解释文案

**数据更新**：
- `project_code_format` 说明改为完整正则拆解（格式结构、字符含义、示例）

**问题复盘**：
- 规则编辑器"未显示内容"的根因：旧进程（V0.55，缺少 fs require）仍在运行，全局规则 API 返回 500 错误
- `updateSaveButton` 原本用 `var _orig = updateSaveButton; updateSaveButton = function(){}` 赋值覆盖，但 `updateSaveButton` 从未被 `function` 关键字声明过，导致 hoisting 不生效、前置调用报错
- `saveRules` 覆盖无此问题：`async function saveRules()` 享受 hoisting

## V0.56 (2026-05-29)

### 全局校验规则 + 导航排序修复 + 一键重启

**全局校验规则（新功能）**：
- `data/global-rules.json`：独立存储跨表全局规则（JSON文件，不进DB）
  - `project_code_format`：项目编码正则格式校验（/^KW[PFMTWSH]\d{5}[LR]?$/i）
  - `project_code_exists`：项目编码在 materials 主数据中存在性校验（外键）
- API：`GET /api/rules/global`（读取）、`PUT /api/rules/global`（保存）
- `rules.html`：左侧新增"🌐 全局规则"入口，右侧全局规则编辑表格
  - 支持 4 种规则类型：regex / foreign_key / range / required
  - 支持增删行、启用/禁用切换

**导航排序修复**：
- `engine/schema-manager.js`：新增 `listTablesWithOrder()` — JOIN `standard_tables` 按 `table_order` 排序
- `/api/rules/tables` 改用新函数，规则编辑器导航按导入表编号（01~12）排序

**一键重启脚本**：
- `restart.cmd`：双击即可杀旧进程→启动服务→打开浏览器
- 解决反复出现的"服务启动卡死"问题（根本原因是 Bash `&` 后台进程不可靠）

**Bug修复**：
- server.js 缺少 `const fs = require('fs')` 导致全局规则 API 静默失败 → 已补

### V0.55 补漏：column_meta.json 修复



### 移除汇总表两列（厂内非研发领料 + 生产部门退料-厂内）

用户确认 cost_summary_v2 中 `mat_non_rd_dept`（厂内非研发领料）和 `mat_prod_dept_return`（生产部门退料-厂内）不再需要。

**数据库变更（DDL）**：
- `cost_summary_v2`：DROP COLUMN `mat_non_rd_dept`, `mat_prod_dept_return`（97→95列）
- `intermediate_mfg`：DROP COLUMN `mat_non_rd_dept`, `mat_prod_dept_return`（42→40列）
- 移除 4 个 DEFAULT((0)) 约束（DF__intermedi__mat_n__, DF__intermedi__mat_p__, DF__cost_summ__mat_n__, DF__cost_summ__mat_p__）
- 数据安全：两列 1,315 行总和均为 0，DROP 无损失

**server.js 变更（6处）**：
- 行 375：INSERT 列清单删除 `mat_non_rd_dept`
- 行 377：INSERT 列清单删除 `mat_prod_dept_return`
- 行 443：mapping 删除 `'非研发部门': r.mat_non_rd_dept`
- 行 445：mapping 删除 `'生产部门退料': r.mat_prod_dept_return`
- 行 896：列定义删除 `{ key: 'mat_non_rd_dept', label: '厂内非研发…' }`
- 行 900：列定义删除 `{ key: 'mat_prod_dept_return', label: '生产部门退料…' }`

**设计文档**：
- 中间表分析报告.md：重编号（18→16项材料明细），生产中心 9→7 材料，31→29 明细项

**受影响的系统**：
- ✅ cost_summary_v2（汇总表）
- ✅ intermediate_mfg（生产中心中间表）
- ✅ 前端列定义 API（从 server.js 动态加载）
- ✅ 管理看板 + 财务工作区 + 中间表页面
- ⚠️ 引擎 Phase 5（中间表→汇总表聚合）需注意 mat_subtotal 只含 7 项

## V0.53 (2026-05-28)
- **标注版 Excel 下载进度条（SSE）**
  - 新增 SSE 端点 `GET /api/engine/imports/:id/annotated-progress`：生成过程中实时推送阶段+百分比
  - 新增下载端点 `GET /api/engine/annotated-download/:cacheId`：内存缓存（5分钟TTL），一次消费后清除
  - 进度阶段：准备(0%) → 查询(5%) → 解析(10%) → 校验(15%) → 生成(30%→80%) → 完成(100%)
  - 原 `/annotated` 路由保留兼容（直接下载，无进度）
- **前端进度 Modal**：点击「📥 下载标注版Excel」→ 弹出进度弹窗
  - 实时更新 progress-bar + 阶段文字 + 等待计时器
  - 连接中断/生成失败时红色提示 + 自动关闭
  - 下载完成后绿色完成 + 自动触发浏览器下载
  - 弹窗 `data-bs-backdrop="static"` 禁止点击遮罩关闭，防止误操作
- 涉及文件：server.js（+55行 SSE + 下载端点 + 内存缓存）、templates/engine/import.html（+40行 Modal HTML + 替换 download 函数）

## V0.52 (2026-05-28)
- **标注版 Excel 行过滤**：仅输出表头 + 有错误的行，跳过全部通过的数据行
  - 顶部新增摘要行：「原表共 X 行数据，其中 Y 行有错误（已过滤 Z 行通过数据）」（蓝字粗体）
  - 实测效果：36,052 行领退料表 → 398 行（1 摘要 + 1 表头 + 396 错误行），文件从 5.5MB → 99KB（减少 98%）
  - 红色/橙色标注、单元格批注、行标记批注全部保留
- 涉及文件：engine/error-report.js（重构标注生成循环，从全量遍历改为 filteredRows 遍历）

## V0.51 (2026-05-28)
- **标注版纠错 Excel 下载**
  - 新增 API ：实时运行验证器，生成带样式标注的 Excel
  - 红色背景(FFDDDD) + 红色粗体标注错误单元格，浅橙背景(FFF3E0)高亮有错误列表头
  - 每个错误单元格附加详细批注：错误级别、消息、期望值、当前值
  - 有错误的行在首列添加行标记批注（「第X行有 N 个错误」）
  - 使用 exceljs 替代 xlsx 写入样式，确保 fill/font 在 Excel 中正确渲染
- **校验结果持久化查看**
  - 新增 API ：从 data_json 重新运行验证器
  - 导入历史卡片新增「查看校验」按钮 → 弹出 Bootstrap Modal 显示摘要 + 错误表格
  - 历史 Modal 内新增「下载标注版Excel」红色按钮 → 一键下载纠错文件
- **import.html 交互优化**
  - 列定义预览面板改为可折叠（点击切换 ▼/▲），避免遮挡校验结果
- **annotated 路由修复**：实时运行 engineValidator.validate() 而非依赖可能为空的 validation_summary
- 涉及文件：server.js（+80行）、engine/error-report.js（重写标注模块）、templates/engine/import.html（+折叠/Modal/按钮）

## V0.50 (2026-05-28)
- **Step C：校验规则编辑器 `/rules`**
  - 新增页面 `templates/rules.html`：左-右双栏布局，左侧标准表列表，右侧列编辑表格
  - 支持行内编辑：数据类型下拉、必填复选框、校验规则输入（含规则模板下拉辅助）
  - 新增 3 个 API：`GET /api/rules/tables`（表清单）、`GET /api/rules/schema/:table`（列定义）、`PUT /api/rules/schema/:table`（批量保存）
  - 自动检测未保存修改（橙色圆点提示 + 离开确认）
  - 页面路由 `/rules`，导航顺序：项目信息 → 校验规则 → 引擎
- **导航栏更新**：全部 9 个模板新增「校验规则」入口（bi-check-circle 图标）
- 涉及文件：server.js（+50行 API + 页面路由）、templates/rules.html（新增 ~350行）、全部模板导航栏更新

## V0.49 (2026-05-28)
- **Step A：materials 表编码标准化（基础设施）**
  - 新增 `fixed_code` (VARCHAR(10)) 列：从项目编码提取5位数字作为固定编码（正则 `(\d{5})`）
  - 新增 `alias_codes` (NVARCHAR(MAX)) 列：存储去重后的别名编码（逗号分隔）
  - 过滤唯一索引：`IX_materials_fixed_code`（仅 NOT NULL 生效）
  - 去重结果：2,454行 → 1,408行（1,338 个唯一固定编码）
  - cost_summary_v2 期初 1,315 条编码 100% 覆盖（直接匹配 1,288 + 别名匹配 27）
  - 清理 83 条非标准编码；596 条记录含别名
- **Step B：项目信息管理页 `/projects`**
  - 新增 6 个 API：列表/搜索/分页、单条查询、新增、更新、筛选选项
  - 新增 `templates/projects.html`（~350行）：Bootstrap 表格 + 搜索栏 + 筛选器 + 分页 + 新增/编辑 Modal
  - Modal 支持编辑 fixed_code、alias_codes、部门、状态、日期等全部字段
- **导航栏更新**：全部 9 个模板新增「项目信息」入口（nav-link-custom + bi-folder 图标）
- 涉及文件：server.js（+220行 API）、templates/projects.html（新增）、全部模板导航栏更新


## V0.48 (2026-05-27)
- **Step 1 做实：导入摘要生成**
  - 执行 Step 1 时查询 standard_import_data + standard_tables 生成详细摘要
  - 摘要含：已定义表数、已导入数、总行数、已校验数、缺失表清单、逐表明细
  - 摘要自动存入 engine_execution_log.summary（JSON）+ execute-step 响应
- **Step 2 做实：校验报告生成**
  - 执行 Step 2 时聚合所有表的 validation_summary，生成校验总报告
  - 报告含：通过/失败统计、阻断/警告/提示计数、逐表详情
- **Progress API 增强**：`GET /api/engine/progress` 新增 `step1_summary` 和 `step2_summary` 字段
  - 从 engine_execution_log 读取最新 COMPLETED 记录的 summary JSON
- **引擎向导前端增强**
  - renderStep1：当 step1_summary 有数据时显示导入摘要表格（表名/模块/行数/状态）
  - renderStep2：当 step2_summary 有数据时显示校验报告表格（表名/状态/行数/阻断/警告）
  - 新增 renderImportSummary() 和 renderValidationReport() 渲染函数
- 涉及文件：server.js（+80行）、templates/engine/index.html（+100行 JS+HTML 模板）、config.js（V0.47→V0.48）

## V0.47 (2026-05-27)
- **Phase 4：引擎执行管线 — 六步状态机可执行化**
  - **新增 API**：`POST /api/engine/execute-step`（引擎执行管线）
    - 接收 `{ period, step }`，按状态机规则推进：IDLE → INGESTED → VALIDATED → RELATED → INTERMED → SUMMARIZED → CLOSED
    - 前置条件检查：Step 1 需有导入数据、Step 2 需全量校验、Step 3 需有规则、Step 4 检查中间表、Step 5 检查汇总表
    - 状态门禁：只能执行 `currentStep+1`，跨步拒绝（返回 400 + 提示）
    - 执行成功写入 engine_execution_log 并调用 updatePeriodStatus
  - **新增 API**：`POST /api/engine/reset`（引擎状态重置）
    - 可回退到任意状态（IDLE/INGESTED/.../CLOSED），记录审计日志
  - **前端交互**：引擎向导页 6 步全部添加「执行」按钮
    - 每步根据当前引擎状态动态启用/禁用按钮（含提示文字）
    - Step 1：`IDLE ∧ 已导入 → 可执行` | Step 2：`INGESTED → 可执行` | Step 3-6 依次类推
    - 执行后自动刷新进度条 → 状态栏 → 详情面板，视觉即时反馈
    - Toast 通知：成功（绿色）/ 错误（红色），3.5s 自动消失 + 滑入滑出动画
  - **SQL 修复**：engine_execution_log INSERT 补齐 `started_at` 字段（NOT NULL 约束）
  - **Logger 修复**：`logger.info()` → `logger.system()`（Logger 类无 .info 方法）
- 涉及文件：server.js（+150行）、templates/engine/index.html（+80行 JS + CSS）、config.js（V0.46→V0.47）

## V0.46 (2026-05-27)
- **重构：引擎向导页面 `/engine` — 六步交互式向导**
  - **完整重写** `templates/engine/index.html`（~450 行），从静态占位页升级为可交互的引擎向导
  - **统一导航栏**：深蓝渐变风格（与其他 7 个页面一致），含「刷新」按钮
  - **期间选择器**：顶部输入框，切换核算期间即时刷新引擎状态
  - **引擎状态栏**：实时显示状态（IDLE→CLOSED 七阶段）+ 进度提示文字
  - **六步进度条**：每步卡片显示图标/名称/状态（已完成/进行中/待执行），已完成步骤带绿色边框+箭头
  - **步骤详情面板**：点击任意 Step 卡片切换详情内容：
    - Step 1「标准表导入」：已定义/已导入/待导入统计 + 跳转按钮
    - Step 2「数据校验清洗」：校验通过/警告/待校验统计
    - Step 3「关系表处理」：规则数 + 70 列覆盖率 + 跳转关系编辑器
    - Step 4「中间表生成」：三大中心数据量 + 跳转中间表
    - Step 5「汇总表生成」：汇总表记录数 + 跳转财务工作区
    - Step 6「关账&报表」：关账状态 + 跳转汇报大屏
  - **标准表清单卡片**：每张表显示导入状态（已校验✅/已导入📥/待导入⏳），点击跳转导入
  - **导入历史表格**：最近 10 条记录，显示表名/状态/行数/时间
- **新增 API**：`GET /api/engine/progress?period=YYYYMM`
  - 综合返回：引擎状态 + 标准表清单 + 导入历史 + 关系规则数/覆盖率 + 中间表数据量 + 汇总表记录数
  - 规则覆盖率计算：基于 INTERMEDIATE_COLUMNS 70 项目标列 vs relation-rules.json 映射
- **更新 import.html**：导航栏统一为深蓝渐变风格 + 添加 Bootstrap Icons CDN + 移除独立面包屑
- 涉及文件：templates/engine/index.html（重写）、templates/engine/import.html（导航更新）、server.js（+118行 API）、config.js（V0.45→V0.46）

## V0.45 (2026-05-27)
- **新增：关系编辑器折叠/展开功能**
  - **右侧目标面板**：
    - 顶部新增「展开」「折叠」全局按钮，一键展开/折叠所有中心
    - 每个中心标题（🏭生产/🏪售后/🔬研发）添加 chevron 图标，点击切换该中心的折叠/展开
    - 折叠时列组平滑收起（CSS max-height + opacity transition）
  - **左侧源表面板**：
    - 点击表名切换字段列表展开/折叠（第二击折叠）
    - 同一时间仅一个表展开，切换自动折叠上一个
    - 添加 chevron 旋转动画指示展开状态（▶→▼）
  - 涉及文件：`templates/relation-editor.html`（CSS +25行, HTML +5行, JS +25行）
  - 验证：6 项 agent-browser 测试全部通过

## V0.44 (2026-05-27)
- **修复：关系编辑器无导航入口（踩坑教训）**
  - **问题**：V0.43 新增 `/relation-editor` 页面后，所有已有页面的导航栏都没有链接入口，用户「总是找不到」
  - **根因**：每次新增页面只创建路由和模板，遗漏导航栏入口同步——同样问题历史上有 `/report`（仅 Ctrl+R 快捷键）、`/logs`（无任何入口）
  - **修复**：
    1. `relation-editor.html`：替换独立 `.top-bar` 为统一 `.navbar` 深蓝渐变导航栏，包含所有页面链接
    2. `index.html` / `workspace.html` / `intermediate.html` / `report.html` / `engine/index.html` / `engine/import.html`：6 个页面导航栏全部添加「📊 关系编辑」入口
  - **固化规范**：创建项目级 skill `new-page-nav-checklist`，强制新增页面时同步更新所有导航栏
  - 涉及文件：7 个模板 HTML + 1 个 skill
- **修复：备份体积失控（1.2G→160K）**
  - **问题**：V0.44 首次备份 1.2G（Compress-Archive `-Path '*'` 打包了 `.git` 142M + `node_modules` 79M），修正排除后仍 389M（根目录 Excel/PDF 静态数据 ~413M）
  - **修复**：备份排除 `.git` / `node_modules` / `backups` / `logs` / `*.xlsx` / `*.pdf` / `数据模板/` / `_temp*`，最终 160K
  - **固化**：MEMORY.md 一、版本与备份 补充排除清单 + 命令模板

## V0.40 (2026-05-27)
- **Hotfix: 中间表工作区切换中心数据不刷新**
  - 根因：`/api/intermediate` 查询手动列名硬编码了 9 列（id, period, material_code, mat/lab/oh_subtotal...），未包含 70 个明细列
  - 修复：`SELECT *` 替代硬编码列名，动态返回所有明细列 + 汇总列
  - 修复前：三个中心切换后所有明细格显示「待导入」
  - 修复后：生产 1315×42列 / 售后 1315×32列 / 研发 1315×29列，明细正常显示
  - 涉及文件：server.js（1行）、config.js(V0.39→V0.40)

## V0.43 (2026-05-27) — Phase 2c 启动
- **Phase 2c：关系表可视化编辑器（基础框架）**
  - **目的**：为六步引擎 Step 3（关系表处理）提供可视化规则配置工具
  - **页面路由**：`/relation-editor`（深色主题，Bootstrap 5）
  - **核心交互**：
    - 三栏布局：标准表来源(左) + 规则编辑区(中) + 目标中间表(右)
    - 底部规则列表，支持新建/编辑/删除
    - 点击左侧来源表 → 字段自动填充，点击右侧目标列 → 快速映射
  - **API 端点**：
    - `GET /api/relation-editor/centers` — 70项目标列元数据（复用 INTERMEDIATE_COLUMNS）
    - `GET /api/relation-editor/sources` — 标准表列定义（从 standard_table_schema 读）
    - `GET/POST /api/relation-editor/rules` — 规则 CRUD，JSON 文件持久化
    - `POST /api/relation-editor/validate` — 规则校验（覆盖率 + 完整性）
    - `GET /api/relation-editor/export` — JSON Schema 导出
  - **规则数据模型**：{name, source_table, source_field, target_center, target_column, rule_type, filters, allocation}
  - **规则类型**：直接映射 / 聚合SUM / 分摊 / 公式
  - **覆盖率视图**：右侧面板实时显示 70 项中已映射百分比
  - **数据持久化**：规则存 `data/relation-rules.json`，通过 API 读写
  - **涉及文件**：templates/relation-editor.html（~520行）、server.js（+120行 API + 页面路由）

## V0.42 (2026-05-27)
- **核心修复：克隆表头列宽对齐 + 水平滚动**
  - **根因**：V0.36 JS 克隆方案中，克隆 `<table>` 与原表独立计算列宽，导致表头与数据列错位
  - **修复方案**：`<colgroup>` + `<col>` 元素 + `table-layout: fixed` — 从 tbody 数据行精确取列宽写入 col，浏览器按 col 锁定所有行（含分组行+列名行）
  - **之前问题**：`table-layout: fixed` 下浏览器按第一行（带 colspan 的分组行）计算列宽，忽略第二行设置的 `style.width`
  - **表头不挡滚动**：`.sticky-clone-wrapper { pointer-events: none }` 让鼠标滚轮穿透到 tableArea
  - **验证**：agent-browser 实测 MFG(35列)/SALES(25列)/RD(22列) 全部零偏差，水平滚动同步正常
  - 涉及文件：templates/intermediate.html（setupStickyHeader 重写 + CSS 调整）、config.js（V0.40→V0.42）

## V0.41 (2026-05-27)
- **V0.40 补丁增强：浏览器缓存 + DOM 清理 + 旧进程排查**
  - 根因复盘：V0.40 `SELECT *` 修复生效，但三项叠加问题导致用户端仍不刷新：
    1. **旧进程**：PID 36236 运行 V0.40 前旧代码，`taskkill /F` 后重启
    2. **浏览器缓存**：Express `sendFile()` 使用 ETag 条件缓存，加 `Cache-Control: no-store, no-cache, must-revalidate` + `Pragma: no-cache` + `Expires: 0`
    3. **DOM 残留**：`switchCenter()` 改为 async，切换前显式 `remove()` sticky-clone 和 main-table
  - agent-browser 实测：6 次完整循环（MFG↔SALES↔RD）全部正确，无 DOM 残留、无 JS 错误
  - 涉及文件：server.js（3行）、templates/intermediate.html（switchCenter 重写）

## V0.39 (2026-05-27)
- **标准表导入重构为三大费用模块架构**
  - 新增 `standard_tables` 元数据表：模块分类（材料/人工/制费）+ 中文名称 + 状态追踪
  - schema-manager 新增函数：`listTablesWithMeta`、`updateTableStatus`、`saveTableMeta`
  - 3 张标准表归入「材料费用」模块：01-领退料明细表、02-入库明细表、03-其他出库表
  - 人工费用、制造费用模块预留，后续 ERP 标准表逐步填充
  - 新增 API：`GET /api/engine/tables`（含模块+状态+导入历史）、`POST /api/engine/tables/:table/clean`（清洗确认）
  - 导入成功自动同步表状态：NOT_IMPORTED → VALIDATED
  - 导入页重构：模块选项卡 + 表卡片网格 + 弹窗式导入（每表独立管理）
  - 状态机：未导入 → 已校验 → 已清洗 → 就绪
  - 涉及文件：config.js(V0.38→V0.39)、server.js、engine/schema-manager.js、engine/init-standard-schemas.js、templates/engine/import.html

## V0.38 (2026-05-27)
- **Phase 2b 启动**：标准表导入校验引擎
  - 新增 `engine/` 模块目录：schema-manager（元数据管理）、importer（Excel解析）、validator（校验引擎）、error-report（纠错Excel生成）
  - 新增 `/engine` 引擎向导页 + `/engine/import` 标准表导入页
  - 数据库建表：`standard_table_schema`（标准表元数据）、`engine_execution_log`（执行日志）、`period_status`（期间状态）
  - 录入3张材料成本标准表列定义（01-领退料39列、02-入库明细7列、03-出库明细2列）
  - 涉及文件：config.js(V0.37→V0.38)、server.js、engine/*、templates/engine/*

## V0.37 (2026-05-27)
- **JS克隆表头水平滚动同步修复**：`.sticky-clone-wrapper` 补充 `left: 0` + `max-width: calc(100% - 1px)`
  - **根因**：仅设 `top: 0` 只锁垂直方向，水平方向仍在 `.table-area` 流中随内容滚走
  - **修复**：`position: sticky; top: 0; left: 0` 同时钉住左上角，克隆表头始终在可视区域
  - 固定列（col-fixed）在 `.clone-scroll-sync` 内仍正常 sticky-left
  - 涉及文件：intermediate.html、config.js（V0.36→V0.37）

## V0.36 (2026-05-27)
- **中间表工作区表头重叠彻底修复**：放弃 CSS thead sticky 方案（Chrome 多行 thead 不可靠）
  - 改用 **JS 克隆方案**：渲染后 clone thead → 置入 `position: sticky; top: 0` 容器
  - 原表头 `visibility: collapse` 保留列宽计算，克隆表头视觉接管
  - 横向滚动通过 `scroll` 事件实时同步 `scrollLeft`
  - 克隆表内固定列（`col-fixed`）在 `overflow: hidden` 容器中仍保持 sticky-left 行为
  - **总结**：CSS 解耦 `thead sticky top` + `th sticky left` 在单行表头可行，多行表头场景改用 JS 克隆
- **CSS 技能更新**：`css-sticky-table-header` Pattern A 标记为不稳定，Pattern B 提升为首选
- 涉及文件：intermediate.html、config.js（V0.35→V0.36）、CHANGELOG.md

## V0.35 (2026-05-27)
- **全站导航统一**：四个页面（管理看板/财务工作区/中间表工作区/汇报大屏）统一使用 `navbar-dark` + `nav-link-custom` 风格
- **财务工作区**（workspace.html）导航补上「中间表工作区」入口
- **中间表工作区**（intermediate.html）导航重构为统一风格
  - 新增 `.disabled-link` CSS 样式，汇报大屏灰色不可点击
  - ~~修复两行表头 sticky 重叠问题（CSS 分层方案）~~ ❌ 失败，Chrome 对 thead 内多 tr 独立 sticky 行为不可靠
  - **根治方案**：thead 整体 `position: sticky; top: 0`，两行按文档流排列；固定列 `sticky left` 独立工作
    - 结论：`top` 和 `left` 是独立方向，thead 管垂直、th 管水平，解耦后无冲突
  - 固定列 z-index：col-fixed(10) < col-fixed-1(9)，group-header 各 +10
- **汇报大屏**（report.html）新增统一顶部导航栏，移除旧「退出」链接
  - 屏幕高度调整：`height: calc(100vh - 40px)` 适配导航栏
- **workspace.html** 版本号补更新 V0.31→V0.34
- **版本号同步**：intermediate.html（V0.34→V0.35）、report.html（V0.34→V0.35）
- 涉及文件：workspace.html、intermediate.html、report.html、config.js、CHANGELOG.md

## V0.34 (2026-05-27)
- **Phase 2a 启动**：建三张中间表 + 数据倒灌 + 中间表工作区页面
- **三张中间表 DDL**：`intermediate_mfg`（42列/31明细项）、`intermediate_sales`（32列/21明细项）、`intermediate_rd`（29列/18明细项）
  - 每表含：period + material_code + 明细列 + 小计列 + 审计字段
  - 唯一约束：UNIQUE(period, material_code)
- **引擎辅助表**：`period_status`（核算期间状态）、`engine_execution_log`（引擎执行日志）
- **数据倒灌**：`backfill_intermediate.js` 将 cost_summary_v2 期初数据小计级灌入中间表
  - intermediate_sales：sale_* 有数据（材料1.27亿/人工1.20亿/制费0.61亿）
  - intermediate_mfg / intermediate_rd：prod_*/rd_* 全0，填0占位
- **中间表工作区页面**：`templates/intermediate.html`
  - 三 Tab 切换（生产中心/售后中心/研发中心）
  - 按材料/人工/制造费用分组展示，分组颜色标识（蓝/绿/橙）
  - NULL/0 值标记"待导入"，有数据列显示金额
  - 期间选择器（期初202603）
- **API 新增**：`/api/intermediate/columns`（列元数据）、`/api/intermediate`（数据查询）
- **文件新增**：create_intermediate_tables.sql、run_create_tables.js、backfill_intermediate.js、templates/intermediate.html
- 版本升级至 V0.34，涉及文件：server.js、config.js、CHANGELOG.md、templates/intermediate.html

## V0.33 (2026-05-26)
- **管理看板左侧导航**：新增可折叠侧栏（200px/40px），含三个功能分区
  - 📊 图表控制：展开/折叠全部图表（从页面顶部的浮动按钮迁入）
  - 📅 数据期间：期初/本期/累计切换（sidebarPeriodSelect 与表格上方 periodSelect 双向同步）
  - ⚡ 快捷操作：搜索聚焦、导出数据入口
- **设计**：sidebar-toggle 箭头支持折叠动画，折叠后仅 40px；主内容区自动适应
- **移除**：旧的浮动 expandAllBtn/collapseAllBtn 和 updateExpandAllBtn() 逻辑
- 新增函数：toggleSidebar()、syncPeriod()、syncPeriodFromTable()
- **中间表架构分析**：`中间表分析报告.md`
  - 分析三大成本中心中间表（生产31项+售后21项+研发18项=70明细项）
  - 确认70项100%覆盖 cost_summary_v2，无数据缺失风险
  - 期初数据仅能填充小计级，明细列待标准表导入后填充
- **成本分析引擎设计方案**：`成本分析引擎设计方案.md`
  - 六步线性引擎：标准表导入→校验→关系表→中间表→汇总表→关账
  - 引擎状态机 IDLE→CLOSED，每步有校验纠错
  - Phase 2 拆分为三线并行：2a 中间表建表+工作区 / 2b 标准表导入校验 / 2c 关系表编辑器
  - 10阶段开发路线图，Phase 1 ✅ 完成
- 版本升级至 V0.33，涉及文件：index.html、config.js、CHANGELOG.md、中间表分析报告.md、成本分析引擎设计方案.md

## V0.32 (2026-05-26)
- **左侧导航一键展开/折叠**：新增展开/折叠所有列组按钮（expandAllGroups/collapseAllGroups），工具栏全选/全不选旁
- **修复汇总列勾选不同步**：refreshCheckboxes() 补全 `_summary` 组的 checkbox 同步逻辑（之前仅处理 columnMeta.groups，遗漏 summaries）
- **管理看板一键折叠图表**：新增 collapseAllCharts() 和折叠按钮，updateExpandAllBtn() 同时管理展开/折叠两个按钮的显隐
- **项目成本列表末列增加右边距**：#mainTable 末列 th/td padding-right: 30px，避免数据紧贴浏览器边缘
- **三大成本中心图表优化**：
  - 人工成本、制造费用柱体补全数据标签（position: 'top'，与材料成本统一）
  - 查询确认：prod_*/rd_* 列当前全为 0（70 明细列待导入），生产/研发中心柱状图为数据空白，非代码 bug
- 版本升级至 V0.32，涉及文件：workspace.html、index.html、config.js、CHANGELOG.md

## V0.31 (2026-05-26)
- **左侧导航优化**：
  - 汇总列改为折叠结构，与明细列格式统一（filter-group-title + arrow + filter-items）
  - 汇总列标题内置 checkbox（全选/全不选），替代独立小按钮，节省空间
  - 明细列和汇总列均支持折叠/展开（点击标题行，箭头动画），导航更清爽
  - toggleGroupCollapse() 新增，toggleSummaryGroup() 改为 refreshCheckboxes（避免重渲染丢失折叠状态）
- **项目编码列字体增大**：td.col-fixed-0 font-size 11px → 13px
- **工作区明细列排序**：th 点击循环切换（asc → desc → 取消），数字列按数值排序，编码/名称按字符串排序，▲/▼ 指示符，纯前端实现
  - 新增 sortField/sortDir/currentRows/currentAllColumns 状态变量
  - 新增 handleSortClick() / sortRowsData() 函数
- **管理看板图表折叠**：
  - 三个图表卡片标题栏右侧 ▲/▼ 折叠按钮，默认展开
  - 折叠后自动 hidden ECharts 容器，展开时 resize 图表
  - 统计卡片下方"展开所有图表"按钮（仅在有折叠时显示）
  - 新增 toggleChart() / expandAllCharts() / updateExpandAllBtn()
- **管理看板明细列表排序**：表头点击排序（数字列），▲/▼ 指示符，与搜索联动
  - 新增 tableSortField/tableSortDir 状态变量
  - 新增 initTableSort() / applySortAndRender() / updateSortIndicators()，替换旧 filterTable()
- 版本升级至 V0.31，涉及文件：workspace.html、index.html、config.js、CHANGELOG.md

## V0.30 (2026-05-26)
- **✅ 表头固定问题终于解决**：撤销 V0.27-V0.29 JS克隆方案，退回纯CSS基线
  - **根因复盘**：之前的失败不是因为CSS sticky不行，而是z-index层级在thead/th/tbody之间未正确配置
  - **正确方案**：
    - `thead { position: sticky; top: 0; z-index: 100; }` — thead整体创建独立堆叠上下文
    - `th.col-fixed-0 { z-index: 101; }` / `th.col-fixed-1 { z-index: 100; }` — 水平固定列z-index仅在thead内部竞争
    - `td.col-fixed-0 { z-index: 10; }` / `td.col-fixed-1 { z-index: 9; }` — tbody固定列z-index远低于thead
  - **关键原理**：thead(z-index:100)和tbody(auto:0)是兄弟元素比较z-index → thead始终在上层；th/td各自的z-index只在各自父元素内部排序，不跨上下文冲突 → 垂直/水平固定完美解耦
  - **教训**：CSS sticky问题先检查堆叠上下文，别急着搞JS方案

## V0.29 (2026-05-26)
- **重写克隆表头方案**：V0.28 的 `position:absolute + JS top` 追赶方案在固定列对齐和水平滚动上仍有问题
  - 根本原因：`absolute` 定位 + `.table-area` 内 `overflow:hidden` 双重嵌套导致 `scrollLeft` 无法正确传播
  - **最终方案（CSS sticky 垂直 + JS scrollLeft 水平）**：
    - `.sticky-header-clone` → `position: sticky; top: 0`（CSS 原生处理垂直固定，零 JS 参与）
    - `.sticky-header-clone` 移除 `overflow: hidden`，让内部 `#stickyHeaderScroll` 单独管理水平裁剪
    - `#stickyHeaderScroll` 保留 `overflow: hidden` + 程序化 `scrollLeft` 同步
    - 克隆层的 th 固定列独立 `sticky-left`，相对 `#stickyHeaderScroll` 定位，与数据行固定列完美对齐
    - 显隐改用 `hidden` 属性，隐藏时零高度不占空间（通过 `[hidden]{display:none}` CSS）
  - **解耦原理**：垂直 sticky（外层 div）和水平 sticky（内层 th）在不同元素上，使用不同滚动容器，Chrome 不再出现层叠冲突

## V0.28 (2026-05-26)
- **修复克隆表头不显示问题**：根本原因是 `.sticky-header-clone` 使用 `position: absolute; top: 0` 放在 `.table-area` 滚动容器内，用户下滑时克隆层被卷出视图
  - 修复：JS `handleStickyScroll` 中动态设置 `clone.style.top = scrollTop + 'px'`，让克隆层始终追赶滚动位置，模拟 sticky 效果
  - 同时保留水平滚动同步（`cloneScroll.scrollLeft = tableArea.scrollLeft`）
  - `scrollTop <= 5` 时隐藏克隆层避免与原始表头重叠

## V0.27 (2026-05-26)
- **JS方案彻底修复表头遮挡**：放弃纯CSS sticky方案（V0.23-V0.24 四轮调试均未根治），改用业界标准 JS clone 方案：
  - 移除 `thead { position: sticky; top: 0 }`，表头不再 CSS sticky
  - 渲染时 JS 克隆 thead 到 `#stickyHeaderClone` 固定层（`position: absolute; top:0; z-index:200`）
  - `.table-area` 监听 scroll 事件：`scrollTop > 0` 时显示克隆层 + 同步 `scrollLeft`
  - 固定列（`sticky; left:0/110px`）仅保留水平方向 sticky，不受影响
  - 窗口 resize 时自动同步克隆层列宽
- **原理**：CSS sticky(top) + sticky(left) 叠加时 Chrome 无法正确处理层叠/定位关系；JS 方案将垂直固定与水平固定解耦，互不干扰

## V0.26 (2026-05-26)
- **修复项目名称分类命名表数据**：materials 表 173 条记录（KWF:73, KWP:72, KWT:13, KWS:8, KWM:7）的 `material_name` 仍存原始设备名而非分类名，批量 UPDATE 为对应前缀分类名
- **SQL CASE 兜底逻辑**：三处 workspace API (`/api/workspace`、`/api/workspace/export`、`/api/workspace/export/xlsx`) 的 `material_name` 字段改用 `CASE WHEN` 前缀逻辑生成分类名（KWP→光伏, KWF→面板, KWT→涂布, KWS→半导体, KWM→售后改造, KT→面板, KHF→佛山项目），非标准前缀 fallback 到 `COALESCE(m.material_name, v2.material_name)`
  - 即使 materials 表未来数据异常，分类名也可从前缀直接推导，双重保险

## V0.25 (2026-05-26)
- **汇总列增加全选/全不选**：左侧导航"汇总列"区域增加全选/全不选按钮（参照明细列），同步调整自定义导出弹窗中的汇总列选择
- **修复项目名称显示分类名**：workspace 查询增加 `LEFT JOIN materials m`，`material_name` 改为 `COALESCE(m.material_name, v2.material_name)`，确保显示 materials 表中的分类名（光伏/面板/涂布/半导体/售后改造/佛山项目）而非原始编码
  - 涉及端点：`/api/workspace`、`/api/workspace/export`、`/api/workspace/export/xlsx`
- 搜索仍基于 `v2.material_name` + `v2.material_code`（保守不改，分类名在 materials 中有 null 的可能）

## V0.24 (2026-05-26)
- **表头遮挡问题回退修复**：V0.23 的 thead 整体 sticky 方案在 Chrome 中因堆叠上下文隔离导致固定列被遮挡，回退到 V0.17 已验证方案：**去掉 thead sticky，每个 th 独立 `position: sticky; top: 0`**，z-index 分层：col-fixed-0(16) > col-fixed-1(15) > 普通 th(10) > td.col-fixed-0(3) > td.col-fixed-1(2)
- **恢复列顺序和显示规则**：
  - 列1「项目编码」：显示 `material_code`（如 KWP24021），等宽字体 Consolas
  - 列2「项目名称」：显示 `material_name`（DB中按前缀规则命名：光伏/面板/涂布/半导体/售后改造/佛山项目），hover 显示「编码 — 名称」tooltip
- 同步恢复 server.js 和 workspace.html 导出弹窗的列标签顺序（项目编码→项目名称）

## V0.23 (2026-05-26)
- **财务工作区 UI 修复**：
  - **修复表头遮挡第一行数据**：`th` 独立 sticky → `thead` 整体 sticky，解决表头悬停时覆盖首行数据的问题
  - **编码列显示项目名称**：第一固定列由显示项目编码（如 KWP24021）改为显示项目名称，hover 时 tooltip 显示编码
  - **字体统一**：移除编码列等宽字体（Consolas），统一使用系统字体，添加 hover 高亮效果
  - 同步更新导出 CSV/XLSX 列标签顺序（项目名称→项目编码），与表格显示一致

## V0.22 (2026-05-26)
- **成本结构图表增强**：
  - 饼图/柱状图标签修正：「厂外」→「售后」，与V2术语统一
  - **新增三大成本中心分析图表**：分组柱状图展示生产中心/研发中心/售后中心各中心的材料/人工/制造费用构成
  - 新增 `GET /api/center-stats` API 端点，返回三个期间的三大中心汇总数据
- **财务工作区多期间支持**：
  - 期间下拉新增「期初」选项（原仅本期/累计），完整覆盖三期
  - `/api/workspace` + 导出 API 统一 `mapPeriod()` 映射函数处理三期参数
  - workspace.html 导出文件名自动标注对应期间
- **项目信息表（materials）全面更新**：
  - 从最新 `维护项目信息20260526.xlsx` 导入 2,104 个有效项目（去重7条）
  - 新增 1,138 个项目 + 更新 966 个项目名称（如 KWF19063N→KWF19063N 内衬清洗机）
  - materials 表新增字段：`department`（责任部门）、`project_status`（结案状态）、`start_date`、`end_date`、`description`、`updated_at`
  - **项目命名规则分析**：KWPxx-APBOM/AEBOM(BOM类) 685个，KWPxx 732个，KWFxx 404个，纯数字35个，其他248个
  - 88.3%的项目名称=项目编号（BOM/标准项目），11.7%有独立名称（工程/自用/研发类）
  - 导入工具：`import_projects.js`（含数据清洗+去重+事务保护）

## V0.21 (2026-05-26)
- **数据库重构 — 全面切换至 V2 结构**：
  - **列重命名**：`external_*` → `sale_*`（4列），语义对齐「售后中心」
  - **旧表清理**：`DROP TABLE cost_summary`，不再保留旧V1数据
  - **期初数据导入**：从最新Excel导入1,316条期初12列数据到 `cost_summary_v2`
  - **列名变更**：`material_cost_total`→`material_grand_total`, `labor_cost_total`→`labor_grand_total`, `overhead_cost_total`→`oh_grand_total`, `internal_cost`→`internal_total`, `external_cost`→`sale_total`
  - **厂内=生产+研发**：厂内成本合计量包含生产中心和研发中心，明细拆分留空待后续导入
  - **厂外=售后**：旧「厂外成本」全部对等「售后成本」
  - **明细列清空**：期初仅保留12个汇总列，70个明细列置NULL（等待标准表数据导入）
- **术语统一 — "物料"→"项目"**：
  - 全局替换：页面标题、搜索框、表头、CSV/XLSX导出列名、弹窗描述
  - `column_meta.json` 同步更新
  - 数据库 `materials` 表结构不变
- **server.js 全面适配**：
  - 表名：`cost_summary` → `cost_summary_v2`
  - `/api/summary`、`/api/stats`、`/api/export`、`/api/detail/:code` 全部更新列引用
  - `/api/detail/:code` 响应结构重写：新增 `prod`/`rd`/`internal`/`sale` 分组，明细项对齐V2新模板70个字段
  - `/api/stats` 移除 year_month 硬编码，查询全部期间
  - `year_month` 参数类型：`sql.Int` → `sql.VarChar(6)`（支持'202603'格式）
- **导入工具**：新增 `import_period_beginning.js`（从Excel导入期初数据到cost_summary_v2）

## V0.20 (2026-05-26)
- **运行监控日志系统**（全新）：
  - **四类日志**：access（请求访问）、error（错误异常）、system（系统运行）、audit（审计操作）
  - **四级日志**：ERROR / WARN / INFO / DEBUG，通过 config.js 控制输出级别
  - **JSON 行格式**：每行一条 JSON，便于 `grep` / `jq` 解析
  - **自动轮转**：按天分文件（`access-2026-05-26.log`），跨午夜自动切新文件
  - **体积管理**：单文件 10MB 上限自动切分，30 天自动过期清理，月度峰值仅 ~2.2MB
  - **内存统计**：请求数、错误数、慢请求数、审计操作数实时计数
  - **审计追踪**：CSV/XLSX 导出操作自动记录（操作类型、期间、行数）
- **日志查看器** `/logs`（新增页面）：
  - 暗色终端风格界面，按类型（全部/访问/错误/系统/审计）切换
  - 按日期筛选 + 关键字搜索 + 条数控制
  - 自动刷新（5秒间隔），可随时开启/停止
  - 顶部摘要栏：运行时间、请求数、错误数、慢请求、内存、日志目录大小
  - 日志条目按级别色标，慢请求(>2s)黄色高亮
- **日志 API**（3个新端点）：
  - `GET /api/logs/files` — 列出所有日志文件及大小
  - `GET /api/logs?type=&date=&search=&limit=` — 查询日志
  - `GET /api/logs/stats` — 实时统计摘要
- **依赖变更**：零新增依赖（自建轻量 logger.js，约 250 行）
- **配置项**：config.js 新增 `log.retention_days`（30）`log.max_file_size_mb`（10）`log.level`（INFO）
- **安全**：logs/ 目录加入 .gitignore，不进版本库

## V0.19 (2026-05-26)
- **导出弹窗分类"全不选"**：材料成本/人工成本/制造费用分组旁增加"全不选"按钮，与"全选"配对
- **管理看板暗色模式列表修复**：tbody 行背景适配暗色主题，奇偶行微交替色，hover 正常高亮
- **统计卡片数字可读性**：`.stat-value` 暗色模式下使用亮白色 `#e6edf3`，物料数量等数字清晰可见
- **ECharts 图表标签字体优化**：饼图/柱状图/弹窗迷你图表标签统一使用系统字体 + 主题适配颜色，暗色/亮色模式自动切换
- **视图保存/恢复功能**（财务工作区）：
  - 💾 保存视图：一键保存当前列可见性、列顺序、列宽度到本地
  - 视图下拉菜单：列表展示已保存视图，支持点击加载和删除
  - 恢复系统默认：一键清除全部自定义设置，回到出厂默认视图

## V0.18 (2026-05-26)
- **统一导航栏**：index.html 和 workspace.html 使用一致的 Bootstrap navbar（品牌名+版本号+三视图导航+主题切换按钮+数据截止日期）
- **明暗主题切换**：
  - 两页面均支持 🌙/☀️ 一键切换，偏好自动保存到 localStorage
  - CSS 变量系统：`data-theme="dark"` / `data-theme="light"`
  - 修复暗色模式：搜索框水印文字 (#6e7681)、表单控件背景、聚焦光晕
- **自定义导出**（财务工作区）：
  - 新增 `/api/workspace/export` 端点，支持按列选择、当前页/全部页、筛选条件
  - 导出弹窗：分组展示材料/人工/制费/汇总列，支持全选/全不选，成本中心色标
  - 列名对齐 `column_meta.json`（最新汇总表模板结构）
- **管理看板导出优化**：btn-group 增加"自定义导出"入口，弹窗支持选择期间
- **暗色模式字体修复**：数值颜色（正数/负数/零）改用 CSS 变量适配明暗主题，修复模态框 `bg-light` 暗色显示
- **版本号同步**：workspace.html 版本号修正为 V0.18，并增加 /info API 动态获取
- **导出弹窗分类全选**：材料成本/人工成本/制造费用分组旁增加"全选"按钮
- **表头分类颜色高亮**：财务工作区表头按料/工/费三类用不同背景色区分（暗色模式亮色系/浅色模式深色系）
- **服务稳定性加固**：
  - 全局 `uncaughtException` / `unhandledRejection` 捕获，防止进程崩溃
  - 连接池心跳检测 + 自动重连（最多3次，5秒冷却）
  - 请求超时保护（30秒自动 504）
  - 优雅关闭（SIGTERM/SIGINT，5秒超时强制退出）
  - 新增 `/api/health` 健康检查 + `/api/reset-pool` 手动重置连接
- **XLSX 导出**：
  - `/api/export/xlsx`（管理看板）和 `/api/workspace/export/xlsx`（财务工作区）两个端点
  - Excel 格式：自动列宽、首行冻结、支持自定义列选择
  - 前端导出改为 fetch Blob 下载 + 进度遮罩
- **搜索防抖**（300ms）：workspace.html 和 index.html 输入即搜，不再需要手动回车
- **键盘快捷键**：
  - `Ctrl+F` → 聚焦搜索框
  - `Ctrl+S` → 打开导出弹窗
  - `Ctrl+K` → 跳转管理看板
  - `Ctrl+R` → 跳转汇报大屏
- **列拖拽排序**（workspace.html）：拖拽表头可自定义列顺序，自动持久化到 localStorage
- **列宽记忆**（workspace.html）：用户手动调整列宽后自动保存，下次访问恢复
- **导出进度提示**：导出大文件时显示半透明遮罩+旋转动画

## V0.17 (2026-05-26)
- **成本中心下拉筛选**：工具栏新增「全部/生产/研发/售后」下拉框
  - 选中某个中心 → 表格只显示归属该中心的明细列 + 汇总列始终显示
  - 左侧筛选面板复选框实时同步，勾选状态与下拉筛选一致
  - 切换回「全部」→ 恢复之前的列显示状态
  - 「全选/全不选/重置列」操作自动将成本中心重置为「全部」
- **固定列遮挡根治**：去掉 `thead` 的 `position: sticky`（Chrome 中会创建独立堆叠上下文，th 的 z-index 无法跨越）
  - 每个 th 独立 `position: sticky; top: 0`，z-index 无隔离
  - z-index: col-fixed-0(16) > col-fixed-1(15) > 普通th(10) > td.col-fixed-0(8) > td.col-fixed-1(7)
  - 全部改用 `background-color` 替代 `background` 简写，防 hover 覆盖
- **消除固定列空白间隙**：col-fixed-0 设 width:110px，col-fixed-1 设 left:110px 精确对齐
- **待办**：中间表建成后为每个成本中心增加独立明细弹窗（钻取到原始凭证级）

## V0.16 (2026-05-26)
- **修复主页面导航栏缺失**：index.html 新增导航栏，支持管理看板/财务工作区/汇报大屏视图切换
- **修复财务工作区表头遮挡（深层修复）**：
  - `border-collapse: collapse` → `separate`（collapse 干扰 sticky 定位）
  - 固定列 z-index 分层：col-fixed-0(14) > col-fixed-1(13) > 普通th(10)，数据列 col-fixed-0(6) > col-fixed-1(5)
  - 固定列背景强制 `!important` 防止透视
- **修复筛选面板复选框同步**：toggleGroup/toggleColumn 中补充 refreshCheckboxes() 调用
- **灰化汇报大屏入口**：index.html 和 workspace.html 中「汇报大屏」链接置灰

## V0.15 (2026-05-26)
- **新汇总表结构 V2**：基于财务确认的 `成本计算表-汇总表-new-001.xlsx` 创建 `cost_summary_v2` 表
  - 70个明细列（材料18 + 人工18 + 制费34），每列标注成本中心（生产中心/研发中心/售后中心）
  - 三层汇总：中心汇总(6列) → 范围汇总(8列) → 总额汇总(4列)
  - 97列总计，支持 period_type 区分本期/累计
- **新增财务工作区 `/workspace`**：
  - 汇总表数据查看，分页查询（50条/页）
  - 列筛选面板：按成本中心分组，支持全选/全不选、分组快捷切换
  - 勾选状态 localStorage 持久化，刷新不丢失
  - 本期发生/本期累计切换、物料搜索、CSV导出
  - 成本中心颜色编码（生产绿/研发蓝/售后橙）
- 列元数据文件 `data/column_meta.json`（JSON格式，导入引擎可直接引用）
- API: `/api/workspace` + `/api/workspace/columns`

## V0.14 (2026-05-25)
- **完整导入36项成本明细字段**：
  - 材料成本明细 12 项（生产工单领料/残项工单领料/部门领料-残项/客服任务单/客服补料工单/售后领料/部门领料-其他/残项工单退料/工单退料/客服退料/部门退料-厂内/部门退料-售后）
  - 人工成本明细 14 项（厂内工时/售后工时/机械工时/电气工时/厂内直接人工/厂内间接人工/机械人工/电气人工/间接人工其他/外协直接归集/外协分摊/售后人工/售后外协直接/售后外协分摊）
  - 制造费用明细 10 项（包装/折旧/动力/福利费/差旅费/修理费/物料消耗/租赁费/办公费/劳保费）
- 修复 V0.13 中弹窗分项数据全部显示 ¥0 的问题
- 202604 新增机械工时/电气工时列（202603 无此拆分，以 0 填充）
- 导入脚本 `import_with_details.py` 替换旧的 `import_correct_periods.py`

## V0.13 (2026-05-25)
- **🔴 修复 V0.12 严重逻辑错误 — 累计值双倍计数**：
  - V0.12 错误逻辑：期初=202603期初（3月初全量）+ 本期=202604期初（4月初全量），累计=两者相加 → 翻倍
  - **正确逻辑**：期初=202603**累计**Section（3月末状态） + 本期=202604**本期**Section（4月变动量），累计=期初+本期
  - 验证：计算累计 vs Excel 202604累计 Section → **差异 ¥0（0.0000%），1316 个物料完全吻合**
- **正确三期数据**：
  - 期初(202603累计): 1,248 物料, ¥21.46 亿
  - 本期(202604本期变动): 1,316 物料, ¥0.52 亿（真实4月增量）
  - 累计(期初+本期): 1,316 物料, ¥21.97 亿
  - 环比: +2.42%（真实变动率）
- 大屏恢复三期对比模式，数据逻辑正确

## V0.12 (2026-05-25)
- **三期测试数据构建**：
  - 202603 Sheet 期初 Section → `period_type='期初'`（1,248 物料，¥21.09 亿）
  - 202604 Sheet 期初 Section → `period_type='本期'`（1,316 物料，¥21.46 亿）
  - `累计 = 期初 + 本期` 自动计算（1,316 物料，¥42.55 亿）
  - 三期总计 3,880 条记录，内+外=total 全部吻合
- **大屏完全恢复三期对比模式**：KPI/饼图/排名/帕累托/Insight 全部使用三期数据
- 保留 V0.11 的兜底保护（zero fallback），即使某期缺失也不会崩溃

## V0.11 (2026-05-25)
- **数据库初始化重置**：
  - 清空全部历史数据（materials + cost_summary 清表）
  - 从 `成本计算表_2026.xlsx--数据板(1).xlsx`（202604 Sheet）仅导入「期初」Section
  - 1,316 个物料，期初总额 ¥21.46 亿（厂内 ¥18.38 亿 + 厂外 ¥3.07 亿，完全吻合）
  - 修复 V0.10 累计期内成本列偏移 Bug（不再导入本期/累计，从源头消除问题）
- **汇报大屏适配单期模式**：
  - 期初数据作为主视图，KPI "累计总成本" 改为 "期初总成本"
  - 本期显示"暂无数据"，环比显示"等待最新一期数据录入"
  - 饼图/排名/帕累托/Insight 全部改用期初数据
  - 图表按期间分组柱状图中本期/累计显示为 0（无数据期间）
- **弹窗表格字体修复**：`.modal-dark .table` 增加 `--bs-table-color: #cfd8dc !important` 覆盖 Bootstrap 内置变量

## V0.10 (2026-05-25)
- **数据库全量刷新**：导入 成本计算表_2026.xlsx--数据板(1).xlsx（202604 Sheet）
  - 物料从 274 → 1316 个（+1042），期初总额 ¥9.69亿 → ¥21.46亿（+121%）
  - 同步导入期初/本期/累计三期数据，共 3,948 条记录
  - 本期新增 ¥0.48亿，累计 ¥18.86亿
- **对比报告**：生成 `comparison_report.html`（三期汇总、成本结构、关键发现）

## V0.09 (2026-05-22)
- **深色主题可读性全面优化**：
  - 全局提亮文字颜色：表格 `#b0bec5→#cfd8dc`，图例 `#78909c→#b0bec5`，坐标轴 `#546e7a→#90a4ae`
  - KPI 副标签/面板标题/洞察文字全面提亮，投影仪下可清晰阅读
- **柱状图数字标签优化**：
  - Top 10 排名图 & 帕累托图：标签精确到 1 位小数（如 `27.7万`），字体加粗、颜色提亮至 `#e0e0e0`
  - 累积占比折线：字体 11→13、颜色 `#ffa726→#ffb74d`、加粗
- **智能金额格式化 `fmtNum`**：
  - <500元：显示"350元"（不再显示"0.04万"）
  - <10万：显示"2.70万"（2位小数）
  - <100万：显示"27.7万"（1位小数）
  - ≥100万：显示"277.4万"
- `fmtWan` 精度：`toFixed(0)→toFixed(1)`，柱状图标签不再丢失小数
- Tab 按钮可见性：未选中 `#78909c→#90a4ae`，选中态背景加深至 35% 透明度

## V0.08 (2026-05-22)
- **汇报大屏交互Bug修复（5合1）**：
  - 修复「点击搜索结果无反应」：`.dd-item` 整行添加 `onclick` 打开单品钻取
  - 修复「勾选对比无反应」：`compareSelected()` 改用持久化 `selectedCodes` Set
  - 修复「换搜索词勾选丢失」：勾选用 `Set` 持久化，`renderSearchResults()` 渲染时自动恢复 checked 状态
  - 修复「退出按钮无效」：页面崩溃修复后退出链接恢复正常
  - 修复「页面崩溃」：`showSingleDetail()` 和 `compareSelected()` 增加 try/catch 保护
  - 搜索下拉新增"清空"按钮一键取消所有勾选

## V0.07 (2026-05-22)
- **Bug 修复**：汇报大屏卡死在"正在加载数据"的问题
  - 根因：所有物料 `order_amount` 均为 0，JS 代码计算最高/最低单位成本时访问空数组导致 TypeError
  - 修复：增加空数组保护，无订单金额数据时跳过单位成本洞察，KPI 卡片显示"--"
  - 新增 `init()` 全局 try/catch，加载失败时显示错误信息和重试按钮，不再卡死

## V0.06 (2026-05-22)
- **汇报大屏交互增强**：
  - 搜索框：支持物料编码/名称模糊搜索，搜索结果可查看详情或勾选对比
  - 单品钻取弹窗：深色主题，含迷你趋势图 + 三期汇总表 + 材料/人工/制造费用 Tab 明细
  - 多选对比：勾选 2~5 个物料，并行加载详情，分组柱状图 + 指标对比表 + 成本结构占比对比 + 单位成本对比
  - Top 10 横条可点击直接钻取物料明细
  - 帕累托分析模式：切换按钮，柱状图叠加累积占比折线（双 Y 轴）
  - 新增"平均单位成本"KPI 卡片（总成本 / 订单金额），底部洞察含最高/最低单位成本物料

## V0.05 (2026-05-22)
- **汇报大屏模式**（新增 `/report` 页面）：
  - 深色主题全屏布局，适配投影仪/电视 16:9
  - 5 个大型 KPI 卡片（累计总成本、本期新增、物料总数、厂内/外占比）
  - Top 10 物料成本排名横条图（渐变色，带数值标签）
  - 成本结构环形图（材料/人工/制造费用占比）
  - 各期成本趋势分组柱状图（期初/本期/累计对比）
  - 底部自动生成关键发现文本洞察
  - 操作看板导航栏新增"汇报大屏"入口按钮

## V0.04 (2026-05-22)
- **CSV 数据导出**：
  - 新增 `GET /api/export` 端点，支持 `period`（期初/本期/累计/all）和 `search` 关键词
  - UTF-8 BOM 编码，Excel 直接打开不乱码
  - 导出当前视图：按当前期数 + 搜索筛选导出
  - 导出全部三期：822 行（274 物料 × 3 期），增加"期间"列区分
  - 单期导出：274 行，不含"期间"列
- 前端新增导出下拉按钮组（导出当前视图 / 全部三期 / 单期）

## V0.03 (2026-05-22)
- **钻取弹窗增强**：
  - 新增 ECharts 迷你柱状图：三期（期初/本期/累计）材料/人工/制造费用对比
  - 材料成本明细：12 项子项 × 三期对比表（含变动列）
  - 人工成本明细：14 项子项 × 三期对比表（厂内工时、外协等）
  - 制造费用明细：10 项子项 × 三期对比表（折旧、动力等）
  - Bootstrap Tab 切换三大成本类别，合计行高亮
- 弹窗关闭自动清理图表实例，避免内存泄漏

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
