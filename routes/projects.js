// Auto-generated from server.js modularization
// Standard Tables + Projects APIs

const path = require("path");
const fs = require("fs");
const sql = require("mssql");
const engineSchema = require("../engine/schema-manager");
const projectCodeCleaner = require("../engine/project-code-cleaner");
const XLSX = require("xlsx");

module.exports = function(app, shared) {
    const { getPool, resetPool, logger, cfg, requireAuth, requireApiAuth, importTasks, engineTasks, annotatedCache, readImportRows, writeImportRows, upload, columnLabelMap, columnLabelReverse, INTERMEDIATE_COLUMNS, INTERMEDIATE_TABLE } = shared;

    app.get('/api/standard-tables', async (req, res) => {
        try {
            const p = await getPool();
            const tables = await engineSchema.listTables(p);
            const result = [];
            for (const t of tables) {
                const rows = await engineSchema.getSchema(p, t.table_name);
                const cols = (rows || []).map(r => ({
                    column_name: r.column_name,
                    column_type: r.column_type || '',
                    is_required: r.is_required === true || r.is_required === 1,
                    include_in_calc: Boolean(r.include_in_calc),
                    display_order: r.display_order || 0,
                    description: r.description || '',
                }));
                result.push({
                    table_name: t.table_name,
                    display_name: t.display_name || t.table_name,
                    module: t.module || '',
                    columns: cols,
                });
            }
            res.json({ success: true, data: { tables: result } });
        } catch (e) {
            logger.error('api:standard-tables', e);
            res.status(500).json({ error: e.message });
        }
    });
    
    app.get('/api/intermediate-columns/all', async (req, res) => {
        try {
            const p = await getPool();
            const tables = ['intermediate_mfg', 'intermediate_sales', 'intermediate_rd'];
            const result = { mfg: [], sales: [], rd: [] };
            const keys = ['mfg', 'sales', 'rd'];
            for (let i = 0; i < tables.length; i++) {
                const r = await p.request()
                    .input('t', sql.NVarChar, tables[i])
                    .query('SELECT COLUMN_NAME AS column_name, DATA_TYPE AS data_type FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = @t ORDER BY ORDINAL_POSITION');
                result[keys[i]] = r.recordset;
            }
            res.json({ success: true, data: result });
        } catch (e) {
            logger.error('api:intermediate-columns/all', e);
            res.status(500).json({ error: e.message });
        }
    });
    // ========== V0.59: 中间表列级关系规则 API ==========
    app.get('/api/intermediate-rules/:table', async (req, res) => {
        try {
            const p = await getPool();
            const r = await p.request()
                .input('t', sql.NVarChar, req.params.table)
                .query('SELECT * FROM intermediate_column_rules WHERE intermediate_table = @t ORDER BY column_name');
            const rules = r.recordset.map(rule => { try { if (rule.source_tables && typeof rule.source_tables === "string") rule.source_tables = JSON.parse(rule.source_tables); } catch(e) {} return rule; });
            res.json({ success: true, rules });
        } catch (e) {
            logger.error('api:intermediate-rules/get', e);
            res.status(500).json({ error: e.message });
        }
    });
    
    app.put('/api/intermediate-rules/:table', async (req, res) => {
        try {
            const p = await getPool();
            const { rules } = req.body;
            if (!rules || !Array.isArray(rules)) {
                return res.status(400).json({ error: '缺少 rules 数组' });
            }
            for (const rule of rules) {
                await p.request()
                    .input('t', sql.NVarChar, req.params.table)
                    .input('c', sql.NVarChar, rule.column_name)
                    .input('src', sql.NVarChar(sql.MAX), typeof rule.source_tables === 'string' ? rule.source_tables : JSON.stringify(rule.source_tables || []))
                    .input('f', sql.NVarChar(sql.MAX), rule.calc_formula || null)
                    .input('desc', sql.NVarChar(sql.MAX), rule.rule_description || null)
                    .input('en', sql.Bit, rule.rule_enabled ? 1 : 0)
                    .input('s', sql.NVarChar, rule.severity || 'warning')
                    .query(`
                        MERGE intermediate_column_rules AS target
                        USING (SELECT @t AS intermediate_table, @c AS column_name) AS source
                        ON target.intermediate_table = source.intermediate_table
                           AND target.column_name = source.column_name
                        WHEN MATCHED THEN UPDATE SET
                            source_tables=@src, calc_formula=@f,
                            rule_description=@desc, rule_enabled=@en,
                            severity=@s, updated_at=GETDATE()
                        WHEN NOT MATCHED THEN INSERT
                            (intermediate_table, column_name, source_tables, calc_formula,
                             rule_description, rule_enabled, severity, created_at, updated_at)
                        VALUES
                            (@t, @c, @src, @f, @desc, @en, @s, GETDATE(), GETDATE())
                        ;
                    `);
            }
            logger.audit('intermediate-rules:save', '保存中间表列规则: ' + req.params.table + ' (' + rules.length + '列)');
            res.json({ success: true, count: rules.length });
        } catch (e) {
            logger.error('api:intermediate-rules/put', e);
            res.status(500).json({ error: e.message });
        }
    });
    
    // ===== 项目信息管理 API =====
    
    // 列表/搜索/分页
    app.get('/api/projects', async (req, res) => {
        try {
            const p = await getPool();
            const page = parseInt(req.query.page) || 1;
            const limit = parseInt(req.query.limit) || 50;
            const offset = (page - 1) * limit;
            const search = req.query.search || '';
            const filterDept = req.query.department || '';
            const filterStatus = req.query.project_status || '';
            const filterPrefix = req.query.prefix || '';
    
            let where = [];
            if (search) {
                const s = search.replace(/'/g, "''");
                where.push("(m.material_code LIKE '%" + s + "%' COLLATE Chinese_PRC_CI_AS OR m.material_name LIKE N'%" + s + "%' COLLATE Chinese_PRC_CI_AS OR m.fixed_code LIKE '%" + s + "%')");
            }
            if (filterDept) where.push("m.department = N'" + filterDept.replace(/'/g, "''") + "'");
            if (filterStatus) where.push("m.project_status = N'" + filterStatus.replace(/'/g, "''") + "'");
            if (filterPrefix) where.push("m.material_code LIKE '" + filterPrefix.replace(/'/g, "''") + "%'");
    
            const whereSQL = where.length > 0 ? 'WHERE ' + where.join(' AND ') : '';
    
            const countResult = await p.request().query('SELECT COUNT(*) AS total FROM materials m ' + whereSQL);
            const total = countResult.recordset[0].total;
    
            const queryText = 'SELECT m.material_code, m.material_name, m.fixed_code, m.department, m.project_status, m.start_date, m.end_date, m.description, m.responsibility_person, m.close_person, m.close_date, m.close_note, m.order_amount, m.updated_at, (SELECT COUNT(*) FROM cost_summary_v2 cs WHERE cs.material_code = m.material_code AND cs.cost_total > 0) AS cost_count FROM materials m ' + whereSQL + ' ORDER BY m.material_code OFFSET ' + offset + ' ROWS FETCH NEXT ' + limit + ' ROWS ONLY';
            const data = await p.request().query(queryText);
    
            res.json({ total, page, limit, data: data.recordset });
        } catch (e) {
            logger.error('api-projects', e);
            res.status(500).json({ error: e.message });
        }
    });
    
    // 获取筛选选项（部门、状态、前缀列表）
    app.get('/api/projects/filters', async (req, res) => {
        try {
            const p = await getPool();
            const depts = await p.request().query('SELECT DISTINCT department FROM materials WHERE department IS NOT NULL ORDER BY department');
            const statuses = await p.request().query('SELECT DISTINCT project_status FROM materials WHERE project_status IS NOT NULL ORDER BY project_status');
            const prefixes = await p.request().query("SELECT DISTINCT CASE WHEN material_code LIKE 'K___%' THEN LEFT(material_code, 3) WHEN material_code LIKE 'K__%' THEN LEFT(material_code, 2) ELSE LEFT(material_code, PATINDEX('%[0-9]%', material_code) - 1) END AS prefix FROM materials WHERE material_code IS NOT NULL ORDER BY prefix");
            res.json({
                departments: depts.recordset.map(r => r.department),
                statuses: statuses.recordset.map(r => r.project_status),
                prefixes: prefixes.recordset.map(r => r.prefix).filter(Boolean)
            });
        } catch (e) {
            res.status(500).json({ error: e.message });
        }
    });
    // ==================== 项目信息 — 模板下载 ====================
    // ==================== 项目信息 — 模板下载 ====================
    app.get('/api/projects/template', async (req, res) => {
        try {
            const XLSX = require('xlsx');
            const wb = XLSX.utils.book_new();
            const header = ['项目编号', '项目名称', '项目描述', '责任部门', '结案状态', '开始日期', '截止日期', '责任人员', '结案人员', '结案日期', '结案说明'];
            const ws = XLSX.utils.aoa_to_sheet([header]);
            // Set column widths
            ws['!cols'] = header.map(h => ({ wch: h === '项目名称' ? 30 : h === '项目描述' || h === '结案说明' ? 25 : 15 }));
            XLSX.utils.book_append_sheet(wb, ws, '项目信息模板');
            const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
            res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
            const fileName = encodeURIComponent('项目信息导入模板.xlsx');
            res.setHeader('Content-Disposition', 'attachment; filename*=UTF-8\'\'' + fileName);
            res.send(buf);
        } catch (e) {
            logger.error('api-project-template', e);
            res.status(500).json({ error: e.message });
        }
    });
    
    // ==================== 项目信息 — 数据导出 ====================
    app.get('/api/projects/export', async (req, res) => {
        try {
            const p = await getPool();
            const XLSX = require('xlsx');
            const data = await p.request().query('SELECT material_code, material_name, description, department, project_status, start_date, end_date, responsibility_person, close_person, close_date, close_note FROM materials ORDER BY material_code');
            const wb = XLSX.utils.book_new();
            const header = ['项目编号', '项目名称', '项目描述', '责任部门', '结案状态', '开始日期', '截止日期', '责任人员', '结案人员', '结案日期', '结案说明'];
            const rows = data.recordset.map(r => [
                r.material_code, r.material_name, r.description || '',
                r.department || '', r.project_status || '',
                r.start_date ? new Date(r.start_date).toISOString().slice(0,10) : '',
                r.end_date ? new Date(r.end_date).toISOString().slice(0,10) : '',
                r.responsibility_person || '', r.close_person || '',
                r.close_date ? new Date(r.close_date).toISOString().slice(0,10) : '',
                r.close_note || ''
            ]);
            const ws = XLSX.utils.aoa_to_sheet([header, ...rows]);
            ws['!cols'] = header.map(h => ({ wch: h === '项目名称' ? 35 : h === '项目描述' || h === '结案说明' ? 25 : 16 }));
            XLSX.utils.book_append_sheet(wb, ws, '项目信息');
            const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
            res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
            const fileName = encodeURIComponent('项目信息导出.xlsx');
            res.setHeader('Content-Disposition', 'attachment; filename*=UTF-8\'\'' + fileName);
            res.send(buf);
        } catch (e) {
            logger.error('api-project-export', e);
            res.status(500).json({ error: e.message });
        }
    });
    
    
    /************************** 项目信息 — 批量导入 **************************/
    
    // V0.159: Background processing with progress tracking
    async function _processProjectImport(taskId, rows) {
        const task = importTasks.get(taskId);
        if (!task) return;
        const p = await getPool();
        let inserted = 0, updated = 0;
        const errors = [];
        for (let i = 0; i < rows.length; i++) {
            const r = rows[i];
            const code = String(r['项目编号'] || r['material_code'] || '').trim();
            if (!code) continue;
            const name = r['项目名称'] || r['material_name'] || '';
            const autoName = !name ? matchProjectNameByPrefix(code) : null;
            const finalName = name || autoName || '';
            const dept = r['责任部门'] || r['department'] || '';
            const status = r['结案状态'] || r['project_status'] || '';
            const desc = r['项目描述'] || r['description'] || '';
            const startDate = r['开始日期'] || r['start_date'] || null;
            const endDate = r['截止日期'] || r['end_date'] || null;
            const respPerson = r['责任人员'] || r['responsibility_person'] || '';
            const closePerson = r['结案人员'] || r['close_person'] || '';
            const closeDate = r['结案日期'] || r['close_date'] || null;
            const closeNote = r['结案说明'] || r['close_note'] || '';
            const fc = projectCodeCleaner.extractFixedCode(code);
            try {
                const existing = await p.request().input('code', sql.VarChar, code)
                    .query('SELECT material_code FROM materials WHERE material_code = @code');
                if (existing.recordset.length > 0) {
                    await p.request().input('code', sql.VarChar, code)
                        .input('name', sql.NVarChar, finalName || null)
                        .input('fixed_code', sql.VarChar, fc || null)
                        .input('dept', sql.NVarChar, dept || null)
                        .input('status', sql.NVarChar, status || null)
                        .input('start_date', startDate ? new Date(startDate) : null)
                        .input('end_date', endDate ? new Date(endDate) : null)
                        .input('desc', sql.NVarChar, desc || null)
                        .input('resp_person', sql.NVarChar, respPerson || null)
                        .input('close_person', sql.NVarChar, closePerson || null)
                        .input('close_date', closeDate ? new Date(closeDate) : null)
                        .input('close_note', sql.NVarChar, closeNote || null)
                        .query("UPDATE materials SET material_name=@name, fixed_code=@fixed_code, department=@dept, project_status=@status, start_date=@start_date, end_date=@end_date, description=@desc, responsibility_person=@resp_person, close_person=@close_person, close_date=@close_date, close_note=@close_note, year_month='" + cfg.defaultPeriod + "', updated_at=GETDATE() WHERE material_code=@code");
                    updated++;
                } else {
                    await p.request().input('code', sql.VarChar, code)
                        .input('name', sql.NVarChar, finalName || null)
                        .input('fixed_code', sql.VarChar, fc || null)
                        .input('dept', sql.NVarChar, dept || null)
                        .input('status', sql.NVarChar, status || null)
                        .input('start_date', startDate ? new Date(startDate) : null)
                        .input('end_date', endDate ? new Date(endDate) : null)
                        .input('desc', sql.NVarChar, desc || null)
                        .input('resp_person', sql.NVarChar, respPerson || null)
                        .input('close_person', sql.NVarChar, closePerson || null)
                        .input('close_date', closeDate ? new Date(closeDate) : null)
                        .input('close_note', sql.NVarChar, closeNote || null)
                        .query("INSERT INTO materials (material_code, material_name, fixed_code, department, project_status, start_date, end_date, description, responsibility_person, close_person, close_date, close_note, year_month, order_amount, updated_at) VALUES (@code, @name, @fixed_code, @dept, @status, @start_date, @end_date, @desc, @resp_person, @close_person, @close_date, @close_note, '" + cfg.defaultPeriod + "', 0, GETDATE())");
                    inserted++;
                }
            } catch (e) { errors.push({ row: i + 1, code, error: e.message }); }
            task.processed = i + 1; task.inserted = inserted; task.updated = updated;
            task.errors = errors.slice(-20);
        }
        task.status = 'done'; task.processed = rows.length;
        task.inserted = inserted; task.updated = updated; task.errors = errors;
        projectCodeCleaner.clearMaterialsCache();
        logger.audit('project-import', 'Import done: new=' + inserted + ', updated=' + updated + ', errors=' + errors.length);
    }
    
    app.post('/api/projects/import', async (req, res) => {
        try {
            const XLSX = require('xlsx');
            const { file_data } = req.body;
            if (!file_data) return res.status(400).json({ error: 'missing file_data' });
            const buf = Buffer.from(file_data, 'base64');
            const wb = XLSX.read(buf, { type: 'buffer' });
            const ws = wb.Sheets[wb.SheetNames[0]];
            const rows = XLSX.utils.sheet_to_json(ws, { defval: '' });
            if (!rows.length) return res.status(400).json({ error: 'Excel empty' });
            const taskId = 'imp_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6);
            importTasks.set(taskId, { taskId, total: rows.length, processed: 0, inserted: 0, updated: 0, skipped: 0, errors: [], status: 'running', createdAt: Date.now() });
            _processProjectImport(taskId, rows).catch(err => {
                const t = importTasks.get(taskId);
                if (t) { t.status = 'error'; t.error = err.message; }
                logger.error('project-import-task', err.message);
            });
            res.json({ success: true, taskId, total: rows.length });
        } catch (e) { logger.error('api-project-import', e); res.status(400).json({ success: false, error: e.message }); }
    });
    
    
    // ==================== 项目命名规则管理 API (V0.158) ====================
    const PROJECT_NAME_RULES_FILE = path.join(__dirname, '..', 'data', 'project-name-rules.json');
    
    function loadNameRules() {
        try {
            const raw = fs.readFileSync(PROJECT_NAME_RULES_FILE, 'utf-8');
            return JSON.parse(raw);
        } catch (e) {
            return [];
        }
    }
    
    function saveNameRules(rules) {
        fs.writeFileSync(PROJECT_NAME_RULES_FILE, JSON.stringify(rules, null, 2), 'utf-8');
    }
    
    /** 根据编码前缀匹配项目名称（最长前缀匹配，大小写不敏感） */
    function matchProjectNameByPrefix(code) {
        if (!code) return null;
        const rules = loadNameRules().filter(r => r.enabled !== false);
        // 按前缀长度降序排列，优先最长匹配
        rules.sort((a, b) => b.prefix.length - a.prefix.length);
        const upper = code.toUpperCase();
        for (const r of rules) {
            if (upper.startsWith(r.prefix.toUpperCase())) {
                return r.project_name;
            }
        }
        return null;
    }
    
    // 获取所有命名规则
    app.get('/api/project-name-rules', (req, res) => {
        try {
            res.json(loadNameRules());
        } catch (e) {
            res.status(500).json({ error: e.message });
        }
    });
    
    // 新增命名规则
    app.post('/api/project-name-rules', (req, res) => {
        try {
            const { prefix, project_name, description, enabled } = req.body;
            if (!prefix || !project_name) {
                return res.status(400).json({ error: '前缀和项目名称不能为空' });
            }
            const rules = loadNameRules();
            const maxId = rules.reduce((m, r) => Math.max(m, r.id), 0);
            const newRule = {
                id: maxId + 1,
                prefix: prefix.trim().toUpperCase(),
                project_name: project_name.trim(),
                description: description || '',
                enabled: enabled !== false
            };
            rules.push(newRule);
            saveNameRules(rules);
            res.json({ success: true, rule: newRule });
        } catch (e) {
            res.status(500).json({ error: e.message });
        }
    });
    
    // 更新命名规则
    app.put('/api/project-name-rules/:id', (req, res) => {
        try {
            const id = parseInt(req.params.id);
            const rules = loadNameRules();
            const idx = rules.findIndex(r => r.id === id);
            if (idx === -1) return res.status(404).json({ error: '规则不存在' });
            const { prefix, project_name, description, enabled } = req.body;
            if (prefix !== undefined) rules[idx].prefix = prefix.trim().toUpperCase();
            if (project_name !== undefined) rules[idx].project_name = project_name.trim();
            if (description !== undefined) rules[idx].description = description;
            if (enabled !== undefined) rules[idx].enabled = enabled;
            saveNameRules(rules);
            res.json({ success: true, rule: rules[idx] });
        } catch (e) {
            res.status(500).json({ error: e.message });
        }
    });
    
    // 删除命名规则
    app.delete('/api/project-name-rules/:id', (req, res) => {
        try {
            const id = parseInt(req.params.id);
            let rules = loadNameRules();
            const idx = rules.findIndex(r => r.id === id);
            if (idx === -1) return res.status(404).json({ error: '规则不存在' });
            rules.splice(idx, 1);
            saveNameRules(rules);
            res.json({ success: true });
        } catch (e) {
            res.status(500).json({ error: e.message });
        }
    });
    
    
    // 删除项目（测试阶段直接操作，未来需高权限）
    app.delete('/api/projects/:code', async (req, res) => {
        try {
            const p = await getPool();
            const code = req.params.code;
    
            const check = await p.request()
                .input('code', sql.VarChar, code)
                .query('SELECT material_code FROM materials WHERE material_code = @code');
            if (check.recordset.length === 0) {
                return res.status(404).json({ error: '项目不存在: ' + code });
            }
    
            await p.request()
                .input('code', sql.VarChar, code)
                .query('DELETE FROM materials WHERE material_code = @code');
    
            logger.audit('project-delete', '删除项目: ' + code + ' [测试阶段操作]');
            projectCodeCleaner.clearMaterialsCache();
            res.json({ success: true, material_code: code });
        } catch (e) {
            logger.error('api-project-delete', e);
            res.status(500).json({ error: e.message });
        }
    });
    
    // 单条查询
    app.get('/api/projects/:code', async (req, res) => {
        try {
            const p = await getPool();
            const result = await p.request()
                .input('code', sql.VarChar, req.params.code)
                .query('SELECT m.*, (SELECT COUNT(*) FROM cost_summary_v2 cs WHERE cs.material_code = m.material_code AND cs.cost_total > 0) AS cost_count FROM materials m WHERE m.material_code = @code');
            if (result.recordset.length === 0) {
                return res.status(404).json({ error: '项目不存在' });
            }
            res.json(result.recordset[0]);
        } catch (e) {
            logger.error('api-project-get', e);
            res.status(500).json({ error: e.message });
        }
    });
    
    // 新增
    app.post('/api/projects', async (req, res) => {
        try {
            const p = await getPool();
            const { material_code, material_name, fixed_code, department, project_status, start_date, end_date, description, responsibility_person, close_person, close_date, close_note, order_amount } = req.body;
    
            if (!material_code) {
                return res.status(400).json({ error: '项目编码必填' });
            }
    
            const check = await p.request()
                .input('code', sql.VarChar, material_code)
                .query('SELECT material_code FROM materials WHERE material_code = @code');
            if (check.recordset.length > 0) {
                return res.status(409).json({ error: '项目编码已存在: ' + material_code });
            }
    
            // Auto-extract fixed_code if not provided
            const fc = fixed_code || projectCodeCleaner.extractFixedCode(material_code);
    
            await p.request()
                .input('material_code', sql.VarChar, material_code)
                .input('material_name', sql.NVarChar, material_name || null)
                .input('fixed_code', sql.VarChar, fc || null)
                .input('department', sql.NVarChar, department || null)
                .input('project_status', sql.NVarChar, project_status || null)
                .input('start_date', sql.Date, start_date || null)
                .input('end_date', sql.Date, end_date || null)
                .input('description', sql.NVarChar, description || null)
                .input('responsibility_person', sql.NVarChar, responsibility_person || null)
                .input('close_person', sql.NVarChar, close_person || null)
                .input('close_date', sql.Date, close_date || null)
                .input('close_note', sql.NVarChar, close_note || null)
                .input('order_amount', sql.Float, order_amount || 0)
                .query('INSERT INTO materials (material_code, material_name, fixed_code, department, project_status, start_date, end_date, description, responsibility_person, close_person, close_date, close_note, year_month, order_amount, updated_at) VALUES (@material_code, @material_name, @fixed_code, @department, @project_status, @start_date, @end_date, @description, @responsibility_person, @close_person, @close_date, @close_note, \'' + cfg.defaultPeriod + '\', @order_amount, GETDATE())');
    
            logger.audit('project-create', '新增项目: ' + material_code);
            projectCodeCleaner.clearMaterialsCache();
            res.status(201).json({ success: true, material_code });
        } catch (e) {
            logger.error('api-project-create', e);
            res.status(500).json({ error: e.message });
        }
    });
    
    // V0.161: 一键建立缺失项目号（从导入弹窗调用）
    app.post('/api/projects/quick-create', async (req, res) => {
        try {
            const p = await getPool();
            const { project_code, dept_name, project_name } = req.body;
    
            if (!project_code) {
                return res.status(400).json({ error: '项目编码必填' });
            }
    
            // 检查是否已存在
            const check = await p.request()
                .input('code', sql.VarChar, project_code)
                .query('SELECT material_code FROM materials WHERE material_code = @code');
            if (check.recordset.length > 0) {
                return res.status(409).json({ error: '项目编码已存在: ' + project_code, existed: true });
            }
    
            // 提取 fixed_code
            const fc = projectCodeCleaner.extractFixedCode(project_code);
    
            await p.request()
                .input('material_code', sql.VarChar, project_code)
                .input('material_name', sql.NVarChar, project_name || ('自动建立-' + project_code))
                .input('fixed_code', sql.VarChar, fc || null)
                .input('department', sql.NVarChar, dept_name || null)
                .input('project_status', sql.NVarChar, '进行中')
                .query('INSERT INTO materials (material_code, material_name, fixed_code, department, project_status, year_month, updated_at) VALUES (@material_code, @material_name, @fixed_code, @department, @project_status, \'' + cfg.defaultPeriod + '\', GETDATE())');
    
            logger.audit('project-quick-create', '一键建立项目: ' + project_code + ' (部门: ' + (dept_name || '无') + ')');
            projectCodeCleaner.clearMaterialsCache();
            res.status(201).json({ success: true, material_code: project_code, fixed_code: fc });
        } catch (e) {
            logger.error('api-project-quick-create', e);
            res.status(500).json({ error: e.message });
        }
    });
    
    // 更新
    app.put('/api/projects/:code', async (req, res) => {
        try {
            const p = await getPool();
            const { material_name, fixed_code, department, project_status, start_date, end_date, description, responsibility_person, close_person, close_date, close_note, order_amount } = req.body;
    
            const check = await p.request()
                .input('code', sql.VarChar, req.params.code)
                .query('SELECT material_code FROM materials WHERE material_code = @code');
            if (check.recordset.length === 0) {
                return res.status(404).json({ error: '项目不存在: ' + req.params.code });
            }
    
            await p.request()
                .input('code', sql.VarChar, req.params.code)
                .input('material_name', sql.NVarChar, material_name || null)
                .input('fixed_code', sql.VarChar, fixed_code || null)
                .input('department', sql.NVarChar, department || null)
                .input('project_status', sql.NVarChar, project_status || null)
                .input('start_date', sql.Date, start_date || null)
                .input('end_date', sql.Date, end_date || null)
                .input('description', sql.NVarChar, description || null)
                .input('responsibility_person', sql.NVarChar, responsibility_person || null)
                .input('close_person', sql.NVarChar, close_person || null)
                .input('close_date', sql.Date, close_date || null)
                .input('close_note', sql.NVarChar, close_note || null)
                .input('order_amount', sql.Float, order_amount || 0)
                .query('UPDATE materials SET material_name = @material_name, fixed_code = @fixed_code, department = @department, project_status = @project_status, start_date = @start_date, end_date = @end_date, description = @description, responsibility_person = @responsibility_person, close_person = @close_person, close_date = @close_date, close_note = @close_note, order_amount = @order_amount, updated_at = GETDATE() WHERE material_code = @code');
    
            logger.audit('project-update', '更新项目: ' + req.params.code);
            projectCodeCleaner.clearMaterialsCache();
            res.json({ success: true, material_code: req.params.code });
        } catch (e) {
            logger.error('api-project-update', e);
            res.status(500).json({ error: e.message });
        }
    });
};
