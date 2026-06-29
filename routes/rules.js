// Auto-generated from server.js modularization
// Validation rules APIs

const path = require("path");
const fs = require("fs");
const sql = require("mssql");
const engineSchema = require("../engine/schema-manager");
const projectCodeCleaner = require("../engine/project-code-cleaner");

module.exports = function(app, shared) {
    const { getPool, resetPool, logger, cfg, requireAuth, requireApiAuth, importTasks, engineTasks, annotatedCache, readImportRows, writeImportRows, upload, columnLabelMap, columnLabelReverse, INTERMEDIATE_COLUMNS, INTERMEDIATE_TABLE } = shared;

    // ============ 校验规则编辑器 API ============
    
    // 获取所有标准表清单（用于左侧列表）
    app.get('/api/rules/tables', async (req, res) => {
        try {
            const p = await getPool();
            const tables = await engineSchema.listTablesWithOrder(p);
            res.json(tables);
        } catch (e) {
            logger.error('api:rules/tables', e);
            res.status(500).json({ error: e.message });
        }
    });
    
    // 获取单张标准表的列定义
    app.get('/api/rules/schema/:table', async (req, res) => {
        try {
            const p = await getPool();
            const schema = await engineSchema.getSchema(p, req.params.table);
            res.json(schema);
        } catch (e) {
            logger.error('api:rules/schema', e);
            res.status(500).json({ error: e.message });
        }
    });
    
    // 批量更新列定义
    app.put('/api/rules/schema/:table', async (req, res) => {
        try {
            const p = await getPool();
            const { columns } = req.body;
            if (!columns || !Array.isArray(columns)) {
                return res.status(400).json({ error: '缺少 columns 数组' });
            }
            const result = await engineSchema.saveSchema(p, req.params.table, columns);
            logger.audit('rules-save', '更新校验规则: ' + req.params.table + ' (' + columns.length + '列)');
            res.json(result);
        } catch (e) {
            logger.error('api:rules/schema-save', e);
            res.status(500).json({ error: e.message });
        }
    });
    
    // ===== 全局校验规则 =====
    const GLOBAL_RULES_FILE = path.join(__dirname, '..', 'data', 'global-rules.json');
    
    function readGlobalRules() {
        try {
            if (fs.existsSync(GLOBAL_RULES_FILE)) {
                const raw = fs.readFileSync(GLOBAL_RULES_FILE, 'utf-8');
                return JSON.parse(raw);
            }
        } catch (e) {
            logger.error('global-rules:read', e);
        }
        return { version: '1.0', updated_at: null, rules: [] };
    }
    
    function writeGlobalRules(data) {
        data.updated_at = new Date().toISOString();
        fs.writeFileSync(GLOBAL_RULES_FILE, JSON.stringify(data, null, 2), 'utf-8');
    }
    
    app.get('/api/rules/global', (req, res) => {
        try {
            const data = readGlobalRules();
            res.json(data);
        } catch (e) {
            logger.error('api:rules/global', e);
            res.status(500).json({ error: e.message });
        }
    });
    
    app.put('/api/rules/global', (req, res) => {
        try {
            const { rules } = req.body;
            if (!Array.isArray(rules)) {
                return res.status(400).json({ error: 'rules 必须是数组' });
            }
            const old = readGlobalRules();
            const data = { version: old.version || '1.0', rules };
            writeGlobalRules(data);
            logger.audit('global-rules:save', '保存全局规则 (' + rules.length + '条)');
            res.json({ success: true, count: rules.length });
        } catch (e) {
            logger.error('api:global-rules-save', e);
            res.status(500).json({ error: e.message });
        }
    });
    
    // ===== 规则验证 API =====
    app.post('/api/rules/validate', (req, res) => {
        try {
            const { rule } = req.body;
            if (!rule || !rule.rule_type) {
                return res.status(400).json({ valid: false, errors: ['缺少规则类型'] });
            }
            const errors = [];
            const warnings = [];
    
            if (!rule.name || !rule.name.trim()) errors.push('规则名称不能为空');
            if (!rule.field_name || !rule.field_name.trim()) errors.push('应用字段不能为空');
    
            switch (rule.rule_type) {
                case 'regex':
                    if (!rule.rule_value || !rule.rule_value.trim()) {
                        errors.push('正则表达式不能为空');
                    } else {
                        try {
                            let p = rule.rule_value.trim(), f = '';
                            let m = p.match(/^\/(.+?)\/([gimsuy]*)$/);
                            if (m) { p = m[1]; f = m[2]; }
                            new RegExp(p, f);
                        } catch (e) { errors.push('正则语法错误: ' + e.message); }
                    }
                    break;
                case 'foreign_key':
                    if (!rule.ref_table) errors.push('需指定参照表(ref_table)');
                    if (!rule.ref_column) errors.push('需指定参照列(ref_column)');
                    if (rule.ref_table) {
                        try {
                            let tables = JSON.parse(require('fs').readFileSync(require('path').join(__dirname,'data','standard_table_schema.json'),'utf-8'));
                            if (!tables.some(t=>t.table_name===rule.ref_table)) warnings.push('参照表未在标准表中找到');
                        } catch(_) { warnings.push('无法验证参照表'); }
                    }
                    break;
                case 'range':
                    if (rule.rule_value) {
                        let parts = rule.rule_value.split(',');
                        let mn = parseFloat(parts[0]), mx = parseFloat(parts[1]);
                        if (isNaN(mn) && isNaN(mx)) errors.push('范围格式应为 最小值,最大值');
                        else if (!isNaN(mn) && !isNaN(mx) && mn > mx) errors.push('最小值不能大于最大值');
                    } else errors.push('范围值不能为空');
                    break;
                case 'required': break;
                default: warnings.push('未知规则类型: ' + rule.rule_type);
            }
    
            res.json({ valid: errors.length === 0, errors, warnings });
        } catch (e) {
            logger.error('api:rules/validate', e);
            res.status(500).json({ valid: false, errors: ['服务器错误: ' + e.message] });
        }
    });
    
    app.post('/api/rules/test-regex', (req, res) => {
        try {
            const { pattern, testValues } = req.body;
            if (!pattern) return res.status(400).json({ error: '正则不能为空' });
            let p = pattern.trim(), f = '';
            let m = p.match(/^\/(.+?)\/([gimsuy]*)$/);
            if (m) { p = m[1]; f = m[2]; }
            let regex;
            try { regex = new RegExp(p, f); } catch (e) {
                return res.json({ valid: false, error: '正则语法错误: ' + e.message, results: [] });
            }
            let vals = testValues || [];
            let results = vals.map(v => ({ value: String(v), matched: regex.test(String(v)) }));
            res.json({ valid: true, compiled: '/' + p + '/' + f, results });
        } catch (e) {
            logger.error('api:test-regex', e);
            res.status(500).json({ error: e.message });
        }
    });
    
    
    // ==================== 清洗规则 API ====================
    
    // 读取清洗规则配置
    app.get('/api/rules/cleaning', (req, res) => {
        try {
            const fs = require('fs');
            const path = require('path');
            const filePath = path.join(__dirname, '..', 'data', 'cleaning-rules.json');
            if (!fs.existsSync(filePath)) {
                return res.json({ version: '1.0', rules: [] });
            }
            const data = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
            res.json(data);
        } catch (e) {
            logger.error('api:cleaning-rules', e);
            res.status(500).json({ error: e.message });
        }
    });
    
    // 保存清洗规则配置
    app.put('/api/rules/cleaning', (req, res) => {
        try {
            const fs = require('fs');
            const path = require('path');
            const filePath = path.join(__dirname, '..', 'data', 'cleaning-rules.json');
            const data = { version: '1.0', updated_at: new Date().toISOString(), rules: req.body.rules || [] };
            fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
            res.json({ success: true, count: data.rules.length });
        } catch (e) {
            logger.error('api:cleaning-rules-save', e);
            res.status(500).json({ error: e.message });
        }
    });
    
    // 获取清洗管道元数据（含当前 materials 缓存统计）
    app.get('/api/rules/cleaning/pipeline', async (req, res) => {
        try {
            const p = await getPool();
            const cache = await projectCodeCleaner.loadMaterialsCache(p);
            const stats = {
                total_materials: cache.byCode.size,
                total_fixed_codes: cache.byFixed.size,
                total_number_index: cache.byNumber.size
            };
            const fs = require('fs');
            const path = require('path');
            const filePath = path.join(__dirname, '..', 'data', 'cleaning-rules.json');
            let config = { version: '1.0', rules: [] };
            if (fs.existsSync(filePath)) {
                config = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
            }
            res.json({ config, stats });
        } catch (e) {
            logger.error('api:cleaning-pipeline', e);
            res.status(500).json({ error: e.message });
        }
    });
    
    // 测试编码清洗管道
    app.post('/api/rules/cleaning/test', async (req, res) => {
        try {
            const { codes } = req.body;
            if (!codes || !Array.isArray(codes) || codes.length === 0) {
                return res.status(400).json({ error: '缺少 codes 数组' });
            }
            const p = await getPool();
            const cache = await projectCodeCleaner.loadMaterialsCache(p);
            const results = codes.map(rawCode => {
                const result = projectCodeCleaner.normalizeProjectCode(cache, rawCode);
                const fixed = projectCodeCleaner.extractFixedCode(rawCode);
                return {
                    input: String(rawCode || '').trim(),
                    output: result.code || null,
                    method: result.method || 'unknown',
                    error: result.error || null,
                    skipped: result.skipped || false,
                    fixed_code: result.fixed_code || fixed || null
                };
            });
            const summary = {
                total: results.length,
                matched: results.filter(r => r.output && !r.error).length,
                skipped: results.filter(r => r.skipped).length,
                unmatched: results.filter(r => r.error && !r.filtered).length,
                filtered: results.filter(r => r.error && r.filtered).length
            };
            res.json({ success: true, summary, results });
        } catch (e) {
            logger.error('api:cleaning-test', e);
            res.status(500).json({ error: e.message });
        }
    });
    
    
    // ========== V0.59: 列级校验规则 API ==========
    app.get('/api/column-rules/:table', async (req, res) => {
        try {
            const p = await getPool();
            const r = await p.request()
                .input('t', sql.NVarChar, req.params.table)
                .query('SELECT * FROM standard_column_rules WHERE table_name = @t ORDER BY column_name');
            res.json({ success: true, rules: r.recordset });
        } catch (e) {
            logger.error('api:column-rules/get', e);
            res.status(500).json({ error: e.message });
        }
    });
    
    app.put('/api/column-rules/:table', async (req, res) => {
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
                    .input('inc', sql.Bit, rule.include_in_calc ? 1 : 0)
                    .input('req', sql.NVarChar(sql.MAX), rule.validation_requirement || null)
                    .input('f', sql.NVarChar(sql.MAX), rule.calc_formula || null)
                    .input('en', sql.Bit, rule.rule_enabled ? 1 : 0)
                    .input('s', sql.NVarChar, rule.severity || 'warning')
                    .query(`
                        UPDATE standard_column_rules
                        SET include_in_calc=@inc, validation_requirement=@req,
                            calc_formula=@f, rule_enabled=@en,
                            severity=@s, updated_at=GETDATE()
                        WHERE table_name=@t AND column_name=@c
                    `);
            }
            logger.audit('column-rules:save', '保存列规则: ' + req.params.table + ' (' + rules.length + '列)');
            res.json({ success: true, count: rules.length });
        } catch (e) {
            logger.error('api:column-rules/put', e);
            res.status(500).json({ error: e.message });
        }
    });
    
    
    // ========== 条件校验规则 CRUD (V0.85 补充) ==========
    app.get('/api/conditional-rules', async (req, res) => {
        try {
            const p = await getPool();
            const tn = req.query.table || '';
            let query = 'SELECT * FROM standard_conditional_rules';
            if (tn) { query += ' WHERE table_name=@tn'; }
            query += ' ORDER BY id';
            const r = await p.request().input('tn', sql.NVarChar(200), tn).query(query);
            res.json(r.recordset);
        } catch (e) {
            logger.error('api:conditional-rules/get', e);
            res.status(500).json({ error: e.message });
        }
    });
    
    app.post('/api/conditional-rules', async (req, res) => {
        try {
            const p = await getPool();
            const { table_name, condition_column, condition_value, target_column, allowed_values, level, description, enabled } = req.body;
            if (!table_name) return res.status(400).json({ error: '缺少 table_name' });
            const r = await p.request()
                .input('tn', sql.NVarChar(200), table_name)
                .input('cc', sql.NVarChar(200), condition_column || '')
                .input('cv', sql.NVarChar(500), condition_value || '')
                .input('tc', sql.NVarChar(200), target_column || '')
                .input('av', sql.NVarChar(sql.MAX), allowed_values || '')
                .input('lv', sql.NVarChar(50), level || 'block')
                .input('desc', sql.NVarChar(sql.MAX), description || '')
                .input('en', sql.Bit, enabled ? 1 : 0)
                .query('INSERT INTO standard_conditional_rules (table_name,condition_column,condition_value,target_column,allowed_values,level,description,enabled) OUTPUT INSERTED.id VALUES (@tn,@cc,@cv,@tc,@av,@lv,@desc,@en)');
            res.json({ success: true, id: r.recordset[0].id });
        } catch (e) {
            logger.error('api:conditional-rules/post', e);
            res.status(500).json({ error: e.message });
        }
    });
    
    app.put('/api/conditional-rules/:id', async (req, res) => {
        try {
            const p = await getPool();
            const id = parseInt(req.params.id);
            if (isNaN(id)) return res.status(400).json({ error: '无效的ID' });
            const updates = req.body;
            if (!updates || Object.keys(updates).length === 0) return res.status(400).json({ error: '无更新字段' });
            const sets = [];
            const req2 = p.request().input('id', sql.Int, id);
            for (const [k, v] of Object.entries(updates)) {
                const safe = k.replace(/[^a-zA-Z_]/g, '');
                const allowed = ['table_name','condition_column','condition_value','target_column','allowed_values','level','description','enabled'];
                if (!allowed.includes(safe)) continue;
                sets.push(safe + '=@' + safe);
                if (safe === 'enabled') req2.input(safe, sql.Bit, v ? 1 : 0);
                else if (safe === 'allowed_values' || safe === 'description') req2.input(safe, sql.NVarChar(sql.MAX), v || '');
                else if (safe === 'condition_value') req2.input(safe, sql.NVarChar(500), v || '');
                else req2.input(safe, sql.NVarChar(200), v || '');
            }
            if (sets.length === 0) return res.status(400).json({ error: '无有效更新字段' });
            await req2.query('UPDATE standard_conditional_rules SET ' + sets.join(',') + ' WHERE id=@id');
            res.json({ success: true });
        } catch (e) {
            logger.error('api:conditional-rules/put', e);
            res.status(500).json({ error: e.message });
        }
    });
    
    app.delete('/api/conditional-rules/:id', async (req, res) => {
        try {
            const p = await getPool();
            const id = parseInt(req.params.id);
            if (isNaN(id)) return res.status(400).json({ error: '无效的ID' });
            await p.request().input('id', sql.Int, id).query('DELETE FROM standard_conditional_rules WHERE id=@id');
            res.json({ success: true });
        } catch (e) {
            logger.error('api:conditional-rules/delete', e);
            res.status(500).json({ error: e.message });
        }
    });
    
    
    // ========== V0.59: 标准表 API ==========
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
    
    // ========== V0.59: 中间表列清单 API ==========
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
};
