// Auto-generated from server.js modularization
// Relationship rules APIs

const path = require("path");
const fs = require("fs");
const sql = require("mssql");

module.exports = function(app, shared) {
    const { getPool, resetPool, logger, cfg, requireAuth, requireApiAuth, importTasks, engineTasks, annotatedCache, readImportRows, writeImportRows, upload, columnLabelMap, columnLabelReverse, INTERMEDIATE_COLUMNS, INTERMEDIATE_TABLE } = shared;

    // ==================== 规则模板库 API ====================
    // GET - 获取所有规则模板
    app.get('/api/rule-templates', async (req, res) => {
        try {
            const p = await getPool();
            const result = await p.request().query('SELECT * FROM rule_templates ORDER BY id');
            res.json({ success: true, templates: result.recordset });
        } catch (err) {
            logger.system('获取规则模板失败: ' + err.message, 'ERROR');
            res.status(500).json({ success: false, error: err.message });
        }
    });
    // ==================== 关系表计算规则 CRUD ====================
    // GET - 获取所有关系表规则（管理用，含已禁用）
    app.get('/api/relationship-rules', async (req, res) => {
        try {
            const p = await getPool();
            var tableName = req.query.table || '';
            var query = 'SELECT * FROM relationship_rules';
            if (tableName) {
                query += " WHERE target_center = '" + tableName.replace(/'/g, "''") + "'";
            }
            query += ' ORDER BY rule_order, id';
            const result = await p.request().query(query);
            res.json(result.recordset);
        } catch (err) {
            logger.system('获取关系表规则失败: ' + err.message, 'ERROR');
            res.status(500).json({ error: err.message });
        }
    });
    
    // GET - 获取启用的规则（计算引擎用）
    app.get('/api/relationship-rules/active', async (req, res) => {
        try {
            const p = await getPool();
            const result = await p.request().query(
                'SELECT * FROM relationship_rules WHERE enabled = 1 ORDER BY rule_order, id'
            );
            res.json(result.recordset);
        } catch (err) {
            logger.system('获取启用规则失败: ' + err.message, 'ERROR');
            res.status(500).json({ error: err.message });
        }
    });
    
    // POST - 创建规则
    app.post('/api/relationship-rules', async (req, res) => {
        try {
            const p = await getPool();
            var r = req.body;
            var result = await p.request().query(
                "INSERT INTO relationship_rules (name, rule_order, target_center, target_column, source_table_id, source_column, aggregation, filters_json, exclude_json, group_by, allocation_method, allocation_basis, custom_sql, enabled, description, display_name, phase, is_system) OUTPUT INSERTED.id VALUES ('" +
                (r.name || '').replace(/'/g, "''") + "', " +
                (r.rule_order || 0) + ", '" +
                (r.target_center || '').replace(/'/g, "''") + "', '" +
                (r.target_column || '').replace(/'/g, "''") + "', " +
                (r.source_table_id || 1) + ", '" +
                (r.source_column || '').replace(/'/g, "''") + "', '" +
                (r.aggregation || 'SUM').replace(/'/g, "''") + "', '" +
                (r.filters_json || '[]').replace(/'/g, "''") + "', '" +
                (r.exclude_json || '[]').replace(/'/g, "''") + "', '" +
                (r.group_by || '').replace(/'/g, "''") + "', '" +
                (r.allocation_method || '').replace(/'/g, "''") + "', '" +
                (r.allocation_basis || '').replace(/'/g, "''") + "', '" +
                (r.custom_sql || '').replace(/'/g, "''") + "', " +
                (r.enabled !== false ? 1 : 0) + ", '" +
                (r.description || '').replace(/'/g, "''") + "', '" +
                (r.display_name || r.name || '').replace(/'/g, "''") + "', " +
                (r.phase || 'NULL') + ", " + (r.is_system ? 1 : 0) + ")"
            );
            var newId = result.recordset[0].id;
            res.json({ success: true, id: newId, message: '创建成功' });
        } catch (err) {
            logger.system('创建关系表规则失败: ' + err.message, 'ERROR');
            res.status(500).json({ error: err.message });
        }
    });
    
    // PUT - 更新规则
    app.put('/api/relationship-rules/:id', async (req, res) => {
        try {
            const p = await getPool();
            var id = parseInt(req.params.id);
            var r = req.body;
            var sets = [];
            if (r.name != null) sets.push("name = '" + r.name.replace(/'/g, "''") + "'");
            if (r.rule_order != null) sets.push("rule_order = " + r.rule_order);
            if (r.target_center != null) sets.push("target_center = '" + r.target_center.replace(/'/g, "''") + "'");
            if (r.target_column != null) sets.push("target_column = '" + r.target_column.replace(/'/g, "''") + "'");
            if (r.source_table_id != null) sets.push("source_table_id = " + r.source_table_id);
            if (r.source_column != null) sets.push("source_column = '" + r.source_column.replace(/'/g, "''") + "'");
            if (r.aggregation != null) sets.push("aggregation = '" + r.aggregation.replace(/'/g, "''") + "'");
            if (r.filters_json != null) sets.push("filters_json = '" + r.filters_json.replace(/'/g, "''") + "'");
            if (r.exclude_json != null) sets.push("exclude_json = '" + r.exclude_json.replace(/'/g, "''") + "'");
            if (r.group_by != null) sets.push("group_by = '" + r.group_by.replace(/'/g, "''") + "'");
            if (r.allocation_method != null) sets.push("allocation_method = '" + r.allocation_method.replace(/'/g, "''") + "'");
            if (r.allocation_basis != null) sets.push("allocation_basis = '" + r.allocation_basis.replace(/'/g, "''") + "'");
            if (r.custom_sql != null) sets.push("custom_sql = '" + r.custom_sql.replace(/'/g, "''") + "'");
            if (r.enabled != null) sets.push("enabled = " + (r.enabled ? 1 : 0));
            if (r.display_name != null) sets.push("display_name = '" + r.display_name.replace(/'/g, "''") + "'");
            if (r.phase != null) sets.push("phase = " + r.phase);
            if (r.description != null) sets.push("description = '" + r.description.replace(/'/g, "''") + "'");
            sets.push("updated_at = GETDATE()");
    
            var query = "UPDATE relationship_rules SET " + sets.join(', ') + " WHERE id = " + id;
            await p.request().query(query);
            res.json({ message: '更新成功' });
        } catch (err) {
            logger.system('更新关系表规则失败: ' + err.message, 'ERROR');
            res.status(500).json({ error: err.message });
        }
    });
    
    // DELETE - 删除规则（系统规则需要 force=true）
    app.delete('/api/relationship-rules/:id', async (req, res) => {
        try {
            const p = await getPool();
            var id = parseInt(req.params.id);
            // Check if system rule
            var check = await p.request().query("SELECT is_system, name FROM relationship_rules WHERE id = " + id);
            if (check.recordset.length === 0) {
                return res.status(404).json({ error: '规则不存在' });
            }
            var rule = check.recordset[0];
            if (rule.is_system && req.query.force !== 'true') {
                return res.status(403).json({ error: '系统默认规则不可删除，需管理员权限（force=true）', is_system: true });
            }
            await p.request().query("DELETE FROM relationship_rules WHERE id = " + id);
            res.json({ message: '删除成功', name: rule.name });
        } catch (err) {
            logger.system('删除关系表规则失败: ' + err.message, 'ERROR');
            res.status(500).json({ error: err.message });
        }
    });
    
    // 获取标准表列名（用于规则向导下拉选择）
    app.get('/api/standard-table/:id/columns', async (req, res) => {
        try {
            const p = await getPool();
            var tableId = parseInt(req.params.id);
            var calcOnly = req.query.calc_only === '1';
            var tableInfo = await p.request().query("SELECT table_name FROM standard_tables WHERE id = " + tableId);
            if (tableInfo.recordset.length === 0) {
                return res.json({ success: true, columns: [] });
            }
            var tableName = tableInfo.recordset[0].table_name;
    
            var cols;
            if (calcOnly) {
                // 只返回纳入计算的列（带中文名和英文标签）
                cols = await p.request().query(
                    "SELECT DISTINCT sc.column_name, sc.include_in_calc, s.display_order" +
                    " FROM standard_column_rules sc" +
                    " INNER JOIN standard_table_schema s ON s.table_name = sc.table_name AND s.column_name = sc.column_name" +
                    " WHERE sc.table_name = '" + tableName.replace(/'/g, "''") + "'" +
                    " AND sc.include_in_calc = 1" +
                    " ORDER BY s.display_order"
                );
            } else {
                cols = await p.request().query(
                    "SELECT column_name FROM standard_table_schema WHERE table_name='" + tableName.replace(/'/g, "''") +
                    "' GROUP BY column_name ORDER BY MIN(display_order)"
                );
            }
            res.json({
                success: true,
                table_name: tableName,
                calc_only: calcOnly,
                columns: cols.recordset.map(function(c) { return c.column_name; })
            });
        } catch (err) {
            logger.system('获取标准表列名失败: ' + err.message, 'ERROR');
            res.status(500).json({ error: err.message });
        }
    });
    
    // 获取中间表列名（用于规则向导目标列下拉选择）
    app.get('/api/intermediate/:center/columns', async (req, res) => {
        try {
            const p = await getPool();
            var center = req.params.center;
            var validCenters = ['intermediate_rd', 'intermediate_mfg', 'intermediate_sales'];
            if (!validCenters.includes(center)) {
                return res.status(400).json({ error: '无效的成本中心' });
            }
            var cols = await p.request().query(
                "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME='" + center +
                "' AND COLUMN_NAME NOT IN ('id','year_month','project_code','project_name','created_at','updated_at') ORDER BY ORDINAL_POSITION"
            );
            res.json({
                success: true,
                table_name: center,
                columns: cols.recordset.map(function(c) {
                    var en = c.COLUMN_NAME;
                    var cn = columnLabelReverse[en] || '';
                    return { name: en, label: cn };
                })
            });
        } catch (err) {
            logger.system('获取中间表列名失败: ' + err.message, 'ERROR');
            res.status(500).json({ error: err.message });
        }
    });
    
    
    
    
    
};
