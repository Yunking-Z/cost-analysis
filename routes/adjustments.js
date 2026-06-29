// Auto-generated from server.js modularization
// Adjustments APIs

const path = require("path");
const fs = require("fs");
const sql = require("mssql");
const columnBuilder = require("../shared/column-builder.js");

module.exports = function(app, shared) {
    const { getPool, resetPool, logger, cfg, requireAuth, requireApiAuth, importTasks, engineTasks, annotatedCache, readImportRows, writeImportRows, upload, columnLabelMap, columnLabelReverse, INTERMEDIATE_COLUMNS, INTERMEDIATE_TABLE } = shared;

    // ==================== V0.197: Cost Adjustment APIs ====================
    
    // GET /api/adjustments/status - check if period is adjustable
    app.get('/api/adjustments/status', requireApiAuth, async (req, res) => {
        try {
            const period = req.query.period || null;
            if (!period) return res.json({ adjustable: false, reason: 'period required' });
            const pool = await getPool();
            const r = await pool.request()
                .input('p', sql.VarChar, period)
                .query("SELECT status, closed_at FROM period_status WHERE period = @p");
            if (r.recordset.length === 0) {
                return res.json({ adjustable: false, reason: 'period not found' });
            }
            const s = r.recordset[0];
            const adjustable = s.status === 'SUMMARIZED' && !s.closed_at;
            res.json({ adjustable, period, status: s.status, closed_at: s.closed_at });
        } catch(e) { console.error('adj status', e); res.status(500).json({error: 'failed'}); }
    });
    
    // GET /api/adjustments/columns - get adjustable columns (with Chinese labels)
    // V0.207: Single source of truth from column-builder
    const _adjCnMap = columnBuilder.buildLabelMap();
    
    app.get('/api/adjustments/columns', requireApiAuth, async (req, res) => {
        try {
            const pool = await getPool();
            const isAdmin = req.session.user.role === 'admin';
            const query = isAdmin
                ? "SELECT id, column_name, label, category, center, is_enabled FROM cost_adjustable_columns ORDER BY category, id"
                : "SELECT id, column_name, label, category, center FROM cost_adjustable_columns WHERE is_enabled = 1 ORDER BY category, id";
            const r = await pool.request().query(query);
            const groups = {};
            for (const col of r.recordset) {
                const cat = col.category;
                if (!groups[cat]) {
                    const clabels = { material: '材料成本', labor: '人工成本', oh: '制造费用' };
                    groups[cat] = { category: cat, label: clabels[cat] || cat, columns: [] };
                }
                col.label_cn = _adjCnMap[col.column_name] || col.column_name;
                groups[cat].columns.push(col);
            }
            res.json({ groups: Object.values(groups), isAdmin });
        } catch(e) { console.error('adj cols', e); res.status(500).json({error: 'failed'}); }
    });
    
    // POST /api/adjustments/columns - admin update adjustable columns
    app.post('/api/adjustments/columns', requireApiAuth, async (req, res) => {
        try {
            if (req.session.user.role !== 'admin') return res.status(403).json({error: 'admin only'});
            const { column_name, is_enabled } = req.body;
            const pool = await getPool();
            await pool.request()
                .input('cn', sql.VarChar, column_name)
                .input('en', sql.Bit, is_enabled ? 1 : 0)
                .query("UPDATE cost_adjustable_columns SET is_enabled = @en, updated_at = GETDATE() WHERE column_name = @cn");
            res.json({ success: true, column_name, is_enabled });
        } catch(e) { console.error('adj cols update', e); res.status(500).json({error: 'failed'}); }
    });
    
    // GET /api/adjustments/search - search projects
    app.get('/api/adjustments/search', requireApiAuth, async (req, res) => {
        try {
            const { period, q, limit } = req.query;
            if (!period) return res.json({ projects: [] });
            const pool = await getPool();
            const lim = Math.min(parseInt(limit) || 20, 100);
            if (q && q.trim()) {
                const r = await pool.request()
                    .input('p', sql.VarChar, period)
                    .input('q', sql.NVarChar, '%' + q.trim() + '%')
                    .query("SELECT TOP " + lim + " id, material_code, material_name FROM cost_summary_v2 WHERE year_month = @p AND (material_code LIKE @q OR material_name LIKE @q) ORDER BY material_code");
                return res.json({ projects: r.recordset });
            }
            const r = await pool.request()
                .input('p', sql.VarChar, period)
                .query("SELECT TOP " + lim + " id, material_code, material_name FROM cost_summary_v2 WHERE year_month = @p ORDER BY material_code");
            res.json({ projects: r.recordset });
        } catch(e) { console.error('adj search', e); res.status(500).json({error: 'failed'}); }
    });
    
    // GET /api/adjustments/project - get project with original vs adjusted
    app.get('/api/adjustments/project', requireApiAuth, async (req, res) => {
        try {
            const { period, material_code } = req.query;
            if (!period || !material_code) return res.status(400).json({error: 'period and material_code required'});
            const pool = await getPool();
    
            const r1 = await pool.request()
                .input('p', sql.VarChar, period)
                .input('mc', sql.VarChar, material_code)
                .query("SELECT * FROM cost_summary_v2 WHERE year_month = @p AND material_code = @mc");
            if (r1.recordset.length === 0) return res.json({ project: null });
    
            const project = r1.recordset[0];
    
            // Get enabled columns
            const rCols = await pool.request().query(
                "SELECT column_name, label, category FROM cost_adjustable_columns WHERE is_enabled = 1 ORDER BY category, id"
            );
            const enabledCols = rCols.recordset;
    
            // Get snapshot
            let original = {};
            const r2 = await pool.request()
                .input('p', sql.VarChar, period)
                .input('pid', sql.Int, project.id)
                .query("SELECT snapshot_data FROM cost_snapshots WHERE period = @p AND project_id = @pid");
            if (r2.recordset.length > 0) {
                original = JSON.parse(r2.recordset[0].snapshot_data);
            } else {
                for (const c of enabledCols) {
                    original[c.column_name] = project[c.column_name] || 0;
                }
            }
    
            // Build current
            const current = {};
            for (const c of enabledCols) {
                current[c.column_name] = project[c.column_name] || 0;
            }
    
            // Add Chinese labels to columns (same as columns API)
            for (const c of enabledCols) {
                c.label_cn = _adjCnMap[c.column_name] || c.column_name;
            }
    
            // Get adjustments history
            const r3 = await pool.request()
                .input('p', sql.VarChar, period)
                .input('pid', sql.Int, project.id)
                .query("SELECT id, column_name, original_value, adjusted_value, delta, reason, adjusted_by, adjusted_at FROM cost_adjustments WHERE period = @p AND project_id = @pid AND is_reverted = 0 ORDER BY adjusted_at DESC");
    
            res.json({
                project: { id: project.id, material_code: project.material_code, material_name: project.material_name },
                columns: enabledCols,
                original,
                current,
                adjustments: r3.recordset
            });
        } catch(e) { console.error('adj project', e); res.status(500).json({error: 'failed'}); }
    });
    
    // POST /api/adjustments - create adjustment
    app.post('/api/adjustments', requireApiAuth, async (req, res) => {
        try {
            const { period, material_code, column_name, adjusted_value, reason } = req.body;
            if (!period || !material_code || !column_name || adjusted_value === undefined) {
                return res.status(400).json({error: 'missing required fields'});
            }
    
            const pool = await getPool();
    
            // Period check
            const ps = await pool.request()
                .input('p', sql.VarChar, period)
                .query("SELECT status, closed_at FROM period_status WHERE period = @p");
            if (ps.recordset.length === 0) return res.status(400).json({error: 'period not found'});
            if (ps.recordset[0].status !== 'SUMMARIZED' || ps.recordset[0].closed_at) {
                return res.status(400).json({error: 'period not adjustable'});
            }
    
            // Get project and current value
            const pr = await pool.request()
                .input('p', sql.VarChar, period)
                .input('mc', sql.VarChar, material_code)
                .query("SELECT id, material_code, " + column_name + " as cv FROM cost_summary_v2 WHERE year_month = @p AND material_code = @mc");
            if (pr.recordset.length === 0) return res.status(400).json({error: 'project not found'});
    
            const project = pr.recordset[0];
            const original_value = project.cv || 0;
            const adjVal = parseFloat(adjusted_value);
            if (isNaN(adjVal)) return res.status(400).json({error: 'invalid adjusted_value'});
    
            // Auto-snapshot on first adjustment
            const snapCheck = await pool.request()
                .input('p', sql.VarChar, period)
                .input('pid', sql.Int, project.id)
                .query("SELECT id FROM cost_snapshots WHERE period = @p AND project_id = @pid");
            if (snapCheck.recordset.length === 0) {
                // Get full project row
                const fullRow = await pool.request()
                    .input('p', sql.VarChar, period)
                    .input('mc', sql.VarChar, material_code)
                    .query("SELECT * FROM cost_summary_v2 WHERE year_month = @p AND material_code = @mc");
                const allCols = await pool.request().query(
                    "SELECT column_name FROM cost_adjustable_columns WHERE is_enabled = 1"
                );
                const snapData = {};
                for (const c of allCols.recordset) {
                    snapData[c.column_name] = fullRow.recordset[0][c.column_name] || 0;
                }
                await pool.request()
                    .input('p', sql.VarChar, period)
                    .input('pid', sql.Int, project.id)
                    .input('mc', sql.VarChar, project.material_code)
                    .input('sd', sql.NVarChar(sql.MAX), JSON.stringify(snapData))
                    .input('by', sql.VarChar, req.session.user.username)
                    .query("INSERT INTO cost_snapshots (period, project_id, material_code, snapshot_data, taken_by) VALUES (@p, @pid, @mc, @sd, @by)");
            }
    
            // Insert adjustment record
            const adjResult = await pool.request()
                .input('p', sql.VarChar, period)
                .input('pid', sql.Int, project.id)
                .input('mc', sql.VarChar, material_code)
                .input('cn', sql.VarChar, column_name)
                .input('ov', sql.Decimal(18,2), original_value)
                .input('av', sql.Decimal(18,2), adjVal)
                .input('r', sql.NVarChar, reason || '')
                .input('by', sql.VarChar, req.session.user.username)
                .query("INSERT INTO cost_adjustments (period, project_id, material_code, column_name, original_value, adjusted_value, reason, adjusted_by) OUTPUT INSERTED.id, INSERTED.delta VALUES (@p, @pid, @mc, @cn, @ov, @av, @r, @by)");
    
            // Update cost_summary_v2
            await pool.request()
                .input('av', sql.Decimal(18,2), adjVal)
                .input('p', sql.VarChar, period)
                .input('mc', sql.VarChar, material_code)
                .query("UPDATE cost_summary_v2 SET " + column_name + " = @av WHERE year_month = @p AND material_code = @mc");
    
            // Recalculate subtotals
            const allCols = await pool.request().query(
                "SELECT column_name, category FROM cost_adjustable_columns WHERE is_enabled = 1"
            );
            const curProj = await pool.request()
                .input('p', sql.VarChar, period)
                .input('mc', sql.VarChar, material_code)
                .query("SELECT * FROM cost_summary_v2 WHERE year_month = @p AND material_code = @mc");
            const cur = curProj.recordset[0];
    
            const sums = { material: 0, labor: 0, oh: 0 };
            for (const c of allCols.recordset) {
                const val = parseFloat(cur[c.column_name]) || 0;
                if (c.category === 'material') sums.material += val;
                else if (c.category === 'labor') sums.labor += val;
                else sums.oh += val;
            }
            const grandTotal = sums.material + sums.labor + sums.oh;
    
            await pool.request()
                .input('mat', sql.Decimal(18,2), sums.material)
                .input('lab', sql.Decimal(18,2), sums.labor)
                .input('oh', sql.Decimal(18,2), sums.oh)
                .input('tot', sql.Decimal(18,2), grandTotal)
                .input('p', sql.VarChar, period)
                .input('mc', sql.VarChar, material_code)
                .query("UPDATE cost_summary_v2 SET mat_subtotal = @mat, lab_subtotal = @lab, oh_subtotal = @oh, cost_total = @tot WHERE year_month = @p AND material_code = @mc");
    
            res.json({
                success: true,
                adjustment_id: adjResult.recordset[0].id,
                delta: adjResult.recordset[0].delta,
                column_name,
                original_value,
                adjusted_value: adjVal,
                subtotals: sums,
                cost_total: grandTotal
            });
        } catch(e) {
            console.error('adj create', e);
            res.status(500).json({error: 'failed: ' + e.message});
        }
    });
    
    // DELETE /api/adjustments/:id - undo adjustment
    app.delete('/api/adjustments/:id', requireApiAuth, async (req, res) => {
        try {
            const adjId = parseInt(req.params.id);
            const pool = await getPool();
    
            const r = await pool.request()
                .input('id', sql.Int, adjId)
                .query("SELECT * FROM cost_adjustments WHERE id = @id AND is_reverted = 0");
            if (r.recordset.length === 0) return res.status(404).json({error: 'not found or already reverted'});
    
            const adj = r.recordset[0];
    
            const ps = await pool.request()
                .input('p', sql.VarChar, adj.period)
                .query("SELECT closed_at FROM period_status WHERE period = @p");
            if (ps.recordset[0].closed_at) return res.status(400).json({error: 'period is closed'});
    
            await pool.request()
                .input('ov', sql.Decimal(18,2), adj.original_value)
                .input('p', sql.VarChar, adj.period)
                .input('mc', sql.VarChar, adj.material_code)
                .query("UPDATE cost_summary_v2 SET " + adj.column_name + " = @ov WHERE year_month = @p AND material_code = @mc");
    
            await pool.request()
                .input('id', sql.Int, adjId)
                .query("UPDATE cost_adjustments SET is_reverted = 1 WHERE id = @id");
    
            res.json({ success: true, restored_value: adj.original_value });
        } catch(e) { console.error('adj delete', e); res.status(500).json({error: 'failed'}); }
    });
    
    // GET /api/adjustments/history - all adjustments for a period
    app.get('/api/adjustments/history', requireApiAuth, async (req, res) => {
        try {
            const { period } = req.query;
            if (!period) return res.json({ adjustments: [], total: 0 });
            const pool = await getPool();
            const r = await pool.request()
                .input('p', sql.VarChar, period)
                .query("SELECT a.*, csv.material_name FROM cost_adjustments a LEFT JOIN cost_summary_v2 csv ON a.project_id = csv.id AND csv.year_month = @p WHERE a.period = @p AND a.is_reverted = 0 ORDER BY a.adjusted_at DESC");
            res.json({ adjustments: r.recordset, total: r.recordset.length });
        } catch(e) { console.error('adj history', e); res.status(500).json({error: 'failed'}); }
    });
    
    // GET /adjustments - show adjustments page
    app.get('/adjustments', requireAuth, (req, res) => {
        res.sendFile(path.join(__dirname, '..', 'templates', 'adjustments.html'));
    });
    
    
    
    
};
