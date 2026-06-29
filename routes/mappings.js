// Auto-generated from server.js modularization
// Dept Mappings + Account Categories APIs

const path = require("path");
const fs = require("fs");
const sql = require("mssql");
const XLSX = require("xlsx");

module.exports = function(app, shared) {
    const { getPool, resetPool, logger, cfg, requireAuth, requireApiAuth, importTasks, engineTasks, annotatedCache, readImportRows, writeImportRows, upload, columnLabelMap, columnLabelReverse, INTERMEDIATE_COLUMNS, INTERMEDIATE_TABLE } = shared;

    // ==================== 部门中心对应表 API ====================
    
    
    /******************** 部门中心对应表 — 模板/导出/导入 ********************/
    app.get('/api/dept-mappings/template', async (req, res) => {
        try {
            const XLSX = require('xlsx');
            const wb = XLSX.utils.book_new();
            const header = ['行政单元编码', '行政单元名称', '上级行政单元', '所属公司', '行政单元阶层编码', '成本中心类型1', '成本中心类型2', '生产中心细分', '其他出库归集中心', '制费分摊归集', '备注'];
            const ws = XLSX.utils.aoa_to_sheet([header]);
            ws['!cols'] = header.map(function(h) { return { wch: h.length > 7 ? 20 : 15 }; });
            XLSX.utils.book_append_sheet(wb, ws, '部门中心对应表模板');
            const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
            res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
            res.setHeader('Content-Disposition', 'attachment; filename*=UTF-8\'\'' + encodeURIComponent('部门中心对应表模板.xlsx'));
            res.send(buf);
        } catch (e) {
            logger.error('api-dept-mappings-template', e);
            res.status(500).json({ error: e.message });
        }
    });
    
    app.get('/api/dept-mappings/export', async (req, res) => {
        try {
            const p = await getPool();
            const XLSX = require('xlsx');
            const data = await p.request().query('SELECT dept_code, dept_name, parent_dept_name, company, dept_level_path, cost_center_type1, cost_center_type2, production_detail, other_outbound_center, expense_center, remark FROM department_center_mapping ORDER BY id');
            const wb = XLSX.utils.book_new();
            const header = ['行政单元编码', '行政单元名称', '上级行政单元', '所属公司', '行政单元阶层编码', '成本中心类型1', '成本中心类型2', '生产中心细分', '其他出库归集中心', '制费分摊归集', '备注'];
            const rows = data.recordset.map(function(r) {
                return [r.dept_code || '', r.dept_name || '', r.parent_dept_name || '', r.company || '',
                    r.dept_level_path || '', r.cost_center_type1 || '', r.cost_center_type2 || '',
                    r.production_detail || '', r.other_outbound_center || '', r.expense_center || '', r.remark || ''];
            });
            const ws = XLSX.utils.aoa_to_sheet([header].concat(rows));
            ws['!cols'] = header.map(function(h) { return { wch: h.length > 7 ? 20 : 15 }; });
            XLSX.utils.book_append_sheet(wb, ws, '部门中心对应表');
            const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
            res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
            res.setHeader('Content-Disposition', 'attachment; filename*=UTF-8\'\'' + encodeURIComponent('部门中心对应表导出.xlsx'));
            res.send(buf);
        } catch (e) {
            logger.error('api-dept-mappings-export', e);
            res.status(500).json({ error: e.message });
        }
    });
    
    
    // V0.159: Background processing for dept-mappings import
    async function _processDeptImport(taskId, rows) {
        const task = importTasks.get(taskId);
        if (!task) return;
    
        const p = await getPool();
        let inserted = 0, updated = 0;
        const errors = [];
    
        for (let i = 0; i < rows.length; i++) {
            const r = rows[i];
            const code = String(r['行政单元编码'] || r['dept_code'] || '').trim();
            if (!code) continue;
    
            try {
                const existing = await p.request()
                    .input('code', sql.VarChar, code)
                    .query('SELECT id FROM department_center_mapping WHERE dept_code = @code');
    
                const data = {
                    dept_name: r['行政单元名称'] || r['dept_name'] || null,
                    parent_dept_name: r['上级行政单元'] || r['parent_dept_name'] || null,
                    company: r['所属公司'] || r['company'] || null,
                    dept_level_path: r['行政单元阶层编码'] || r['dept_level_path'] || null,
                    cost_center_type1: r['成本中心类型1'] || r['cost_center_type1'] || null,
                    cost_center_type2: r['成本中心类型2'] || r['cost_center_type2'] || null,
                    production_detail: r['生产中心细分'] || r['production_detail'] || null,
                    other_outbound_center: r['其他出库归集中心'] || r['other_outbound_center'] || null,
                    expense_center: r['制费分摊归集'] || r['expense_center'] || null,
                    remark: r['备注'] || r['remark'] || null
                };
    
                if (existing.recordset.length > 0) {
                    var sets = [], req2 = p.request();
                    req2.input('code', sql.VarChar, code);
                    if (data.dept_name != null) { sets.push('dept_name = @dn'); req2.input('dn', sql.NVarChar, data.dept_name); }
                    if (data.parent_dept_name != null) { sets.push('parent_dept_name = @pdn'); req2.input('pdn', sql.NVarChar, data.parent_dept_name); }
                    if (data.company != null) { sets.push('company = @co'); req2.input('co', sql.NVarChar, data.company); }
                    if (data.dept_level_path != null) { sets.push('dept_level_path = @dlp'); req2.input('dlp', sql.NVarChar, data.dept_level_path); }
                    if (data.cost_center_type1 != null) { sets.push('cost_center_type1 = @cct1'); req2.input('cct1', sql.NVarChar, data.cost_center_type1); }
                    if (data.cost_center_type2 != null) { sets.push('cost_center_type2 = @cct2'); req2.input('cct2', sql.NVarChar, data.cost_center_type2); }
                    if (data.production_detail != null) { sets.push('production_detail = @pd'); req2.input('pd', sql.NVarChar, data.production_detail); }
                    if (data.other_outbound_center != null) { sets.push('other_outbound_center = @ooc'); req2.input('ooc', sql.NVarChar, data.other_outbound_center); }
                    if (data.expense_center != null) { sets.push('expense_center = @ec'); req2.input('ec', sql.NVarChar, data.expense_center); }
                    if (data.remark != null) { sets.push('remark = @rm'); req2.input('rm', sql.NVarChar, data.remark); }
                    if (sets.length) {
                        sets.push('updated_at = GETDATE()');
                        await req2.query('UPDATE department_center_mapping SET ' + sets.join(', ') + ' WHERE dept_code = @code');
                    }
                    updated++;
                } else {
                    await p.request()
                        .input('dept_code', sql.VarChar, code)
                        .input('dept_name', sql.NVarChar, data.dept_name)
                        .input('parent_dept_name', sql.NVarChar, data.parent_dept_name)
                        .input('company', sql.NVarChar, data.company)
                        .input('dept_level_path', sql.NVarChar, data.dept_level_path)
                        .input('cost_center_type1', sql.NVarChar, data.cost_center_type1)
                        .input('cost_center_type2', sql.NVarChar, data.cost_center_type2)
                        .input('production_detail', sql.NVarChar, data.production_detail)
                        .input('other_outbound_center', sql.NVarChar, data.other_outbound_center)
                        .input('expense_center', sql.NVarChar, data.expense_center)
                        .input('remark', sql.NVarChar, data.remark)
                        .query('INSERT INTO department_center_mapping (dept_code, dept_name, parent_dept_name, company, dept_level_path, cost_center_type1, cost_center_type2, production_detail, other_outbound_center, expense_center, remark) VALUES (@dept_code, @dept_name, @parent_dept_name, @company, @dept_level_path, @cost_center_type1, @cost_center_type2, @production_detail, @other_outbound_center, @expense_center, @remark)');
                    inserted++;
                }
            } catch (e) {
                errors.push({ row: i + 1, code: code, error: e.message });
            }
    
            task.processed = i + 1;
            task.inserted = inserted;
            task.updated = updated;
            task.errors = errors.slice(-20);
        }
    
        task.status = 'done';
        task.processed = rows.length;
        task.inserted = inserted;
        task.updated = updated;
        task.errors = errors;
        logger.audit('dept-mapping-import', 'Import done: new=' + inserted + ', updated=' + updated + ', errors=' + errors.length);
    }
    
    app.post('/api/dept-mappings/import', async (req, res) => {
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
            importTasks.set(taskId, {
                taskId, total: rows.length, processed: 0,
                inserted: 0, updated: 0, skipped: 0,
                errors: [], status: 'running',
                createdAt: Date.now()
            });
    
            _processDeptImport(taskId, rows).catch(err => {
                const task = importTasks.get(taskId);
                if (task) { task.status = 'error'; task.error = err.message; }
                logger.error('dept-import-task', err.message);
            });
    
            res.json({ success: true, taskId, total: rows.length });
        } catch (e) {
            logger.error('api-dept-mappings-import', e);
            res.status(400).json({ success: false, error: e.message });
        }
    });
    
    // CRUD: List all
    app.get('/api/dept-mappings', async (req, res) => {
        try {
            const p = await getPool();
            var query = 'SELECT * FROM department_center_mapping';
            var search = req.query.search || '';
            var request = p.request();
            if (search) { query += ' WHERE (dept_code LIKE @search OR dept_name LIKE @search)'; request.input('search', '%' + search + '%'); }
            query += ' ORDER BY id';
            const result = await request.query(query);
            res.json(result.recordset);
        } catch (err) {
            logger.system('获取部门映射失败: ' + err.message, 'ERROR');
            res.status(500).json({ error: err.message });
        }
    });
    
    // CRUD: Create new
    app.post('/api/dept-mappings', async (req, res) => {
        try {
            const p = await getPool();
            var r = req.body;
            var result = await p.request()
                .input('dept_code', r.dept_code)
                .input('dept_name', r.dept_name || null)
                .input('parent_dept_name', r.parent_dept_name || null)
                .input('dept_level_path', r.dept_level_path || null)
                .input('other_outbound_center', r.other_outbound_center || null)
                .input('expense_center', r.expense_center || null)
                .input('production_detail', r.production_detail || null)
                .input('remark', r.remark || null)
                .query('INSERT INTO department_center_mapping (dept_code, dept_name, parent_dept_name, dept_level_path, other_outbound_center, expense_center, production_detail, remark) OUTPUT INSERTED.id VALUES (@dept_code, @dept_name, @parent_dept_name, @dept_level_path, @other_outbound_center, @expense_center, @production_detail, @remark)');
            res.json({ id: result.recordset[0].id, message: '创建成功' });
        } catch (err) {
            logger.system('创建部门映射失败: ' + err.message, 'ERROR');
            res.status(500).json({ error: err.message });
        }
    });
    
    // CRUD: Get single
    app.get('/api/dept-mappings/:id', async (req, res) => {
        try {
            const p = await getPool();
            var id = parseInt(req.params.id);
            const result = await p.request().input('id', id).query('SELECT * FROM department_center_mapping WHERE id = @id');
            if (result.recordset.length === 0) return res.status(404).json({ error: '记录不存在' });
            res.json(result.recordset[0]);
        } catch (err) {
            logger.system('获取部门映射详情失败: ' + err.message, 'ERROR');
            res.status(500).json({ error: err.message });
        }
    });
    
    // CRUD: Update
    app.put('/api/dept-mappings/:id', async (req, res) => {
        try {
            const p = await getPool();
            var id = parseInt(req.params.id);
            var r = req.body;
            var request = p.request();
            var sets = [];
            if (r.dept_code != null) { sets.push('dept_code = @dc'); request.input('dc', r.dept_code); }
            if (r.dept_name != null) { sets.push('dept_name = @dn'); request.input('dn', r.dept_name || null); }
            if (r.parent_dept_name != null) { sets.push('parent_dept_name = @pdn'); request.input('pdn', r.parent_dept_name || null); }
            if (r.dept_level_path != null) { sets.push('dept_level_path = @dlp'); request.input('dlp', r.dept_level_path || null); }
            if (r.other_outbound_center != null) { sets.push('other_outbound_center = @oob'); request.input('oob', r.other_outbound_center || null); }
            if (r.expense_center != null) { sets.push('expense_center = @ec'); request.input('ec', r.expense_center || null); }
            if (r.production_detail != null) { sets.push('production_detail = @pd'); request.input('pd', r.production_detail || null); }
            if (r.remark != null) { sets.push('remark = @rm'); request.input('rm', r.remark || null); }
            sets.push('updated_at = GETDATE()');
            var query = 'UPDATE department_center_mapping SET ' + sets.join(', ') + ' WHERE id = @id';
            request.input('id', id);
            await request.query(query);
            res.json({ message: '更新成功' });
        } catch (err) {
            logger.system('更新部门映射失败: ' + err.message, 'ERROR');
            res.status(500).json({ error: err.message });
        }
    });
    
    // CRUD: Delete
    app.delete('/api/dept-mappings/:id', async (req, res) => {
        try {
            const p = await getPool();
            var id = parseInt(req.params.id);
            await p.request().input('id', id).query('DELETE FROM department_center_mapping WHERE id = @id');
            res.json({ message: '删除成功' });
        } catch (err) {
            logger.system('删除部门映射失败: ' + err.message, 'ERROR');
            res.status(500).json({ error: err.message });
        }
    });
    
    // Reimport from Excel template
    app.post('/api/dept-mappings/reimport', async (req, res) => {
        try {
            const excelPath = path.join(__dirname, '..', '数据模板', '信息维护表', '部门中心对应表.xlsx');
            if (!fs.existsSync(excelPath)) {
                return res.status(404).json({ error: '找不到部门中心对应表文件: ' + excelPath });
            }
            const XLSX = require('xlsx');
            const workbook = XLSX.readFile(excelPath, { type: 'file' });
            const sheet = workbook.Sheets[workbook.SheetNames[0]];
            const rows = XLSX.utils.sheet_to_json(sheet, { defval: '', raw: false });
            if (rows.length === 0) {
                return res.status(400).json({ error: 'Excel 无数据行' });
            }
            const p = await getPool();
            let inserted = 0, updated = 0;
            for (const r of rows) {
                const code = String(r['行政单元编码'] || '').trim();
                if (!code) continue;
                const exist = await p.request().input('code', code).query('SELECT id FROM department_center_mapping WHERE dept_code = @code');
                const name = r['行政单元名称'] || '';
                const parent = r['上级行政单元'] || '';
                const company = r['所属公司'] || '';
                const levelPath = r['行政单元阶层编码'] || '';
                const ct1 = r['成本中心类型1'] || '';
                const ct2 = r['成本中心类型2'] || '';
                const pd = r['生产中心细分'] || '';
                const oob = r['其他出库归集中心'] || '';
                const ec = r['制费分摊归集'] || '';
                const remark = r['备注'] || '';
                if (exist.recordset.length > 0) {
                    await p.request()
                        .input('code', code).input('name', name).input('parent', parent).input('company', company)
                        .input('levelPath', levelPath).input('ct1', ct1).input('ct2', ct2)
                        .input('pd', pd).input('oob', oob).input('ec', ec).input('remark', remark)
                        .query('UPDATE department_center_mapping SET dept_name=@name, parent_dept_name=@parent, company=@company, dept_level_path=@levelPath, cost_center_type1=@ct1, cost_center_type2=@ct2, production_detail=@pd, other_outbound_center=@oob, expense_center=@ec, remark=@remark WHERE dept_code=@code');
                    updated++;
                } else {
                    await p.request()
                        .input('code', code).input('name', name).input('parent', parent).input('company', company)
                        .input('levelPath', levelPath).input('ct1', ct1).input('ct2', ct2)
                        .input('pd', pd).input('oob', oob).input('ec', ec).input('remark', remark)
                        .query('INSERT INTO department_center_mapping (dept_code, dept_name, parent_dept_name, company, dept_level_path, cost_center_type1, cost_center_type2, production_detail, other_outbound_center, expense_center, remark) VALUES (@code, @name, @parent, @company, @levelPath, @ct1, @ct2, @pd, @oob, @ec, @remark)');
                    inserted++;
                }
            }
            res.json({ message: '新增 ' + inserted + ' 条，更新 ' + updated + ' 条' });
        } catch (e) {
            logger.error('api-dept-mappings-reimport', e);
            res.status(500).json({ error: e.message });
        }
    });
    
    
    // ==================== 科目大类对应表 API ====================
    
    app.get('/api/account-categories', async (req, res) => {
        try {
            const p = await getPool();
            var query = 'SELECT * FROM account_category_mapping';
            var search = req.query.search || '';
            var type = req.query.type || '';
            var conditions = [];
            var request = p.request();
            if (search) { conditions.push('(account_code LIKE @search OR account_full_name LIKE @search)'); request.input('search', '%' + search + '%'); }
            if (type) { conditions.push('account_type = @type'); request.input('type', type); }
            if (conditions.length > 0) query += ' WHERE ' + conditions.join(' AND ');
            query += " ORDER BY account_type, account_code";
            const result = await request.query(query);
            res.json(result.recordset);
        } catch (err) {
            logger.system('获取科目映射失败: ' + err.message, 'ERROR');
            res.status(500).json({ error: err.message });
        }
    });
    app.post('/api/account-categories', async (req, res) => {
        try {
            const p = await getPool();
            var r = req.body;
            var result = await p.request()
                .input('account_code', r.account_code)
                .input('account_full_name', r.account_full_name || null)
                .input('account_category', r.account_category || null)
                .input('account_type', r.account_type || null)
                .query('INSERT INTO account_category_mapping (account_code, account_full_name, account_category, account_type) OUTPUT INSERTED.id VALUES (@account_code, @account_full_name, @account_category, @account_type)');
            res.json({ id: result.recordset[0].id, message: '创建成功' });
        } catch (err) {
            logger.system('创建科目映射失败: ' + err.message, 'ERROR');
            res.status(500).json({ error: err.message });
        }
    });
    
    app.put('/api/account-categories/:id', async (req, res) => {
        try {
            const p = await getPool();
            var id = parseInt(req.params.id);
            var r = req.body;
            var request = p.request();
            var sets = [];
            if (r.account_code != null) { sets.push('account_code = @ac'); request.input('ac', r.account_code); }
            if (r.account_full_name != null) { sets.push('account_full_name = @afn'); request.input('afn', r.account_full_name || null); }
            if (r.account_category != null) { sets.push('account_category = @acat'); request.input('acat', r.account_category || null); }
            if (r.account_type != null) { sets.push('account_type = @at'); request.input('at', r.account_type || null); }
            sets.push('updated_at = GETDATE()');
            var query = 'UPDATE account_category_mapping SET ' + sets.join(', ') + ' WHERE id = @id';
            request.input('id', id);
            await request.query(query);
            res.json({ message: '更新成功' });
        } catch (err) {
            logger.system('更新科目映射失败: ' + err.message, 'ERROR');
            res.status(500).json({ error: err.message });
        }
    });
    
    app.delete('/api/account-categories/:id', async (req, res) => {
        try {
            const p = await getPool();
            var id = parseInt(req.params.id);
            await p.request().input('id', id).query('DELETE FROM account_category_mapping WHERE id = @id');
            res.json({ message: '删除成功' });
        } catch (err) {
            logger.system('删除科目映射失败: ' + err.message, 'ERROR');
            res.status(500).json({ error: err.message });
        }
    });
    
    // V0.159: Background processing for account-categories import
    async function _processAccountImport(taskId, rows) {
        const task = importTasks.get(taskId);
        if (!task) return;
    
        const p = await getPool();
        let inserted = 0, updated = 0;
        const errors = [];
    
        for (let i = 0; i < rows.length; i++) {
            const r = rows[i];
            const code = String(r['科目编码'] || r['account_code'] || '').trim();
            if (!code) continue;
    
            const fullName = r['科目全称'] || r['account_full_name'] || '';
            const category = r['大类'] || r['account_category'] || '';
            const type = r['科目类型'] || r['account_type'] || '';
    
            try {
                const existing = await p.request()
                    .input('code', sql.VarChar, code)
                    .query('SELECT id FROM account_category_mapping WHERE account_code = @code');
    
                if (existing.recordset.length > 0) {
                    await p.request()
                        .input('code', sql.VarChar, code)
                        .input('full_name', sql.NVarChar, fullName || null)
                        .input('category', sql.NVarChar, category || null)
                        .input('type', sql.NVarChar, type || null)
                        .query('UPDATE account_category_mapping SET account_full_name=@full_name, account_category=@category, account_type=@type, updated_at=GETDATE() WHERE account_code=@code');
                    updated++;
                } else {
                    await p.request()
                        .input('account_code', sql.VarChar, code)
                        .input('account_full_name', sql.NVarChar, fullName || null)
                        .input('account_category', sql.NVarChar, category || null)
                        .input('account_type', sql.NVarChar, type || null)
                        .query('INSERT INTO account_category_mapping (account_code, account_full_name, account_category, account_type) VALUES (@account_code, @account_full_name, @account_category, @account_type)');
                    inserted++;
                }
            } catch (e) {
                errors.push({ row: i + 1, code: code, error: e.message });
            }
    
            task.processed = i + 1;
            task.inserted = inserted;
            task.updated = updated;
            task.errors = errors.slice(-20);
        }
    
        task.status = 'done';
        task.processed = rows.length;
        task.inserted = inserted;
        task.updated = updated;
        task.errors = errors;
        logger.audit('account-category-import', 'Import done: new=' + inserted + ', updated=' + updated + ', errors=' + errors.length);
    }
    
    app.post('/api/account-categories/import', async (req, res) => {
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
            importTasks.set(taskId, {
                taskId, total: rows.length, processed: 0,
                inserted: 0, updated: 0, skipped: 0,
                errors: [], status: 'running',
                createdAt: Date.now()
            });
    
            _processAccountImport(taskId, rows).catch(err => {
                const task = importTasks.get(taskId);
                if (task) { task.status = 'error'; task.error = err.message; }
                logger.error('account-import-task', err.message);
            });
    
            res.json({ success: true, taskId, total: rows.length });
        } catch (e) {
            logger.error('api-account-categories-import', e);
            res.status(400).json({ success: false, error: e.message });
        }
    });
    
    // 重新导入科目大类对应表（清空后从 Excel 解析）
    app.post('/api/account-categories/reimport', async (req, res) => {
        try {
            const excelPath = path.join(__dirname, '..', '数据模板', '信息维护表', '科目大类对应表.xlsx');
            if (!fs.existsSync(excelPath)) {
                return res.status(404).json({ error: '找不到科目大类对应表文件: ' + excelPath });
            }
            const workbook = XLSX.readFile(excelPath, { type: 'file' });
            const sheet = workbook.Sheets[workbook.SheetNames[0]];
            const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: false });
            if (rows.length < 2) {
                return res.status(400).json({ error: 'Excel 无数据行' });
            }
    
            // 类型推导：按科目编码前4位
            function deriveType(code) {
                const prefix4 = code.substring(0, 4);
                const map = {
                    '4105': '生产成本',
                    '5101': '制造费用',
                    '6601': '销售费用',
                    '6602': '管理费用',
                    '6604': '研发费用'
                };
                return map[prefix4] || null;
            }
    
            // 解析每一行：格式 51010701[制造费用-办公费-办公用品]
            const parsed = [];
            const errors = [];
            for (let i = 1; i < rows.length; i++) {
                const row = rows[i];
                const raw科目 = (row[0] || '').trim();
                const raw大类 = (row[1] || '').trim();
                if (!raw科目) continue;
    
                const m = raw科目.match(/^(\d+)\s*\[(.+)\]$/);
                if (!m) {
                    errors.push(`行${i + 1}: 无法解析格式 "${raw科目}"`);
                    continue;
                }
                const code = m[1];
                const fullName = m[2];
                const category = raw大类 || null;
                const atype = deriveType(code);
    
                parsed.push({
                    account_code: code,
                    account_full_name: fullName,
                    account_category: category,
                    account_type: atype
                });
            }
    
            if (parsed.length === 0) {
                return res.status(400).json({ error: '没有解析到任何有效记录', details: errors });
            }
    
            // 清空表并批量插入
            const p = await getPool();
            await p.request().query('TRUNCATE TABLE account_category_mapping');
    
            let inserted = 0;
            for (const item of parsed) {
                await p.request()
                    .input('code', item.account_code)
                    .input('name', item.account_full_name)
                    .input('cat', item.account_category)
                    .input('type', item.account_type)
                    .query(`INSERT INTO account_category_mapping (account_code, account_full_name, account_category, account_type)
                            VALUES (@code, @name, @cat, @type)`);
                inserted++;
            }
    
            // 统计各类数量
            const stats = {};
            for (const item of parsed) {
                const key = item.account_type || '未分类';
                stats[key] = (stats[key] || 0) + 1;
            }
    
            logger.system(`科目大类重新导入完成: ${inserted}条`, 'OK');
            res.json({
                message: `导入完成`,
                count: inserted,
                stats,
                errors: errors.length > 0 ? errors : undefined
            });
        } catch (err) {
            logger.system('重新导入科目映射失败: ' + err.message, 'ERROR');
            res.status(500).json({ error: err.message });
        }
    });
    
    // 项目信息管理页面
    app.get('/projects', requireAuth, (req, res) => {
        res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
        res.set('Pragma', 'no-cache');
        res.set('Expires', '0');
        res.sendFile(path.join(__dirname, '..', 'templates', 'projects.html'));
    });
    
    app.get('/rules', requireAuth, (req, res) => {
        res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
        res.set('Pragma', 'no-cache');
        res.set('Expires', '0');
        res.sendFile(path.join(__dirname, '..', 'templates', 'rules.html'));
    });
    
    // 关系规则编辑器页面
    app.get('/relationship-rules', requireAuth, (req, res) => {
        res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
        res.set('Pragma', 'no-cache');
        res.set('Expires', '0');
        res.sendFile(path.join(__dirname, '..', 'templates', 'relationship-rules.html'));
    });
    
    
    
    // 部门中心对应管理页面
    app.get('/dept-mappings', requireAuth, (req, res) => {
        res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
        res.set('Pragma', 'no-cache');
        res.set('Expires', '0');
        res.sendFile(path.join(__dirname, '..', 'templates', 'dept-mappings.html'));
    });
    
    // 科目大类对应管理页面
    app.get('/account-categories', requireAuth, (req, res) => {
        res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
        res.set('Pragma', 'no-cache');
        res.set('Expires', '0');
        res.sendFile(path.join(__dirname, '..', 'templates', 'account-categories.html'));
    });
    
    
    /**
     * GET /api/engine/progress
     * 引擎首页数据：状态、标准表定义、导入记录、规则统计等
     */
};
