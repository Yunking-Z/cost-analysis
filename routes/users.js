// Auto-generated from server.js modularization
// Users + System APIs

const path = require("path");
const fs = require("fs");
const sql = require("mssql");
const bcrypt = require("bcryptjs");

module.exports = function(app, shared) {
    const { getPool, resetPool, logger, cfg, requireAuth, requireApiAuth, importTasks, engineTasks, annotatedCache, readImportRows, writeImportRows, upload, columnLabelMap, columnLabelReverse, INTERMEDIATE_COLUMNS, INTERMEDIATE_TABLE } = shared;

    // ==================== 未来信息表占位 API ====================
    // 部门中心对应表
    app.get('/api/department-center-mapping', async (req, res) => {
        try {
            const p = await getPool();
            const result = await p.request().query('SELECT * FROM department_center_mapping ORDER BY id');
            res.json(result.recordset);
        } catch (err) { res.status(500).json({ error: err.message }); }
    });
    
    // 科目大类对应表
    app.get('/api/account-category-mapping', async (req, res) => {
        try {
            const p = await getPool();
            const result = await p.request().query('SELECT * FROM account_category_mapping ORDER BY id');
            res.json(result.recordset);
        } catch (err) { res.status(500).json({ error: err.message }); }
    });
    
    
    // ---- Start ----
    // ==================== V0.192: User CRUD + System APIs ====================
    app.get('/api/users', requireApiAuth, async (req, res) => {
        try {
            if (req.session.user.role !== 'admin') return res.status(403).json({error: 'forbidden'});
            const pool = await getPool();
            const r = await pool.request().query('SELECT id,username,display_name,role,is_active,session_timeout,must_change_pwd,last_login,created_at,created_by FROM sys_users ORDER BY id');
            const pr = await pool.request().query('SELECT user_id,page_route,access FROM sys_user_permissions');
            const pm = {};
            pr.recordset.forEach(p => { if (!pm[p.user_id]) pm[p.user_id] = {}; pm[p.user_id][p.page_route] = p.access; });
            res.json(r.recordset.map(u => ({
                ...u,
                status: u.is_active ? 'active' : 'inactive',
                permissions: pm[u.id] || {}
            })));
        } catch(e) { console.error('GetUsers', e); res.status(500).json({error: 'failed'}); }
    });
    
    app.post('/api/users', requireApiAuth, async (req, res) => {
        try {
            if (req.session.user.role !== 'admin') return res.status(403).json({error: 'forbidden'});
            const {username, password, displayName, role, sessionTimeout} = req.body;
            if (!username || !password) return res.status(400).json({error: 'missing fields'});
            const pool = await getPool();
            const dup = await pool.request().input('u', sql.NVarChar(50), username).query('SELECT id FROM sys_users WHERE username=@u');
            if (dup.recordset.length > 0) return res.status(409).json({error: 'user exists'});
            const h = bcrypt.hashSync(password, 10);
            await pool.request()
                .input('u', sql.NVarChar(50), username)
                .input('h', sql.NVarChar(256), h)
                .input('d', sql.NVarChar(50), displayName || username)
                .input('r', sql.NVarChar(20), role || 'viewer')
                .input('t', sql.Int, sessionTimeout != null ? sessionTimeout : 30)
                .input('cb', sql.NVarChar(50), req.session.user.username)
                .query('INSERT INTO sys_users(username,password_hash,display_name,role,session_timeout,must_change_pwd,created_by) VALUES(@u,@h,@d,@r,@t,1,@cb)');
            try {
                await pool.request()
                    .input('user', sql.NVarChar(50), req.session.user.username)
                    .input('act', sql.NVarChar(200), 'create_user:'+username)
                    .input('ip', sql.NVarChar(50), req.ip||'')
                    .query('INSERT INTO sys_operation_log(username,action,target,ip) VALUES(@user,@act,\'\',@ip)');
            } catch(e) {}
            res.json({success: true, message: 'user created'});
        } catch(e) { console.error('CreateUser', e); res.status(500).json({error: 'failed'}); }
    });
    
    app.put('/api/users/:id', requireApiAuth, async (req, res) => {
        try {
            if (req.session.user.role !== 'admin') return res.status(403).json({error: 'forbidden'});
            const {displayName, role, sessionTimeout} = req.body;
            const pool = await getPool();
            const sets = [];
            if (displayName != null) sets.push('display_name=@d');
            if (role != null) sets.push('role=@r');
            if (sessionTimeout != null) sets.push('session_timeout=@t');
            if (!sets.length) return res.status(400).json({error: 'no fields'});
            await pool.request()
                .input('id', sql.Int, parseInt(req.params.id))
                .input('d', sql.NVarChar(50), displayName)
                .input('r', sql.NVarChar(20), role)
                .input('t', sql.Int, sessionTimeout)
                .query('UPDATE sys_users SET ' + sets.join(',') + ' WHERE id=@id');
            if (req.body.permissions && typeof req.body.permissions === 'object') {
                const uid = parseInt(req.params.id);
                await pool.request().input('uid', sql.Int, uid).query('DELETE FROM sys_user_permissions WHERE user_id=@uid');
                for (const [rt, ac] of Object.entries(req.body.permissions))
                    await pool.request()
                        .input('uid', sql.Int, uid)
                        .input('rt', sql.NVarChar(100), rt)
                        .input('ac', sql.Bit, ac ? 1 : 0)
                        .query('INSERT INTO sys_user_permissions(user_id,page_route,access) VALUES(@uid,@rt,@ac)');
            }
            try {
                await pool.request()
                    .input('user', sql.NVarChar(50), req.session.user.username)
                    .input('act', sql.NVarChar(200), 'edit_user:id='+req.params.id)
                    .input('ip', sql.NVarChar(50), req.ip||'')
                    .query('INSERT INTO sys_operation_log(username,action,target,ip) VALUES(@user,@act,\'\',@ip)');
            } catch(e) {}
            res.json({success: true, message: 'user updated'});
        } catch(e) { console.error('UpdateUser', e); res.status(500).json({error: 'failed'}); }
    });
    
    app.delete('/api/users/:id', requireApiAuth, async (req, res) => {
        try {
            if (req.session.user.role !== 'admin') return res.status(403).json({error: 'forbidden'});
            const uid = parseInt(req.params.id);
            if (uid === req.session.user.id) return res.status(400).json({error: 'cannot delete self'});
            await (await getPool()).request().input('id', sql.Int, uid).query('DELETE FROM sys_users WHERE id=@id');
            try {
                const p = await getPool();
                await p.request()
                    .input('user', sql.NVarChar(50), req.session.user.username)
                    .input('act', sql.NVarChar(200), 'delete_user:id='+uid)
                    .input('ip', sql.NVarChar(50), req.ip||'')
                    .query('INSERT INTO sys_operation_log(username,action,target,ip) VALUES(@user,@act,\'\',@ip)');
            } catch(e) {}
            res.json({success: true, message: 'user deleted'});
        } catch(e) { console.error('DeleteUser', e); res.status(500).json({error: 'failed'}); }
    });
    
    app.post('/api/users/:id/reset-pwd', requireApiAuth, async (req, res) => {
        try {
            if (req.session.user.role !== 'admin') return res.status(403).json({error: 'forbidden'});
            const uid = parseInt(req.params.id);
            const pool = await getPool();
            const ur = await pool.request().input('id', sql.Int, uid).query('SELECT username FROM sys_users WHERE id=@id');
            if (!ur.recordset.length) return res.status(404).json({error: 'not found'});
            await pool.request()
                .input('id', sql.Int, uid)
                .input('h', sql.NVarChar(256), bcrypt.hashSync('A12345', 10))
                .query('UPDATE sys_users SET password_hash=@h,must_change_pwd=1 WHERE id=@id');
            try {
                await pool.request()
                    .input('user', sql.NVarChar(50), req.session.user.username)
                    .input('act', sql.NVarChar(200), 'reset_pwd:'+ur.recordset[0].username)
                    .input('ip', sql.NVarChar(50), req.ip||'')
                    .query('INSERT INTO sys_operation_log(username,action,target,ip) VALUES(@user,@act,\'\',@ip)');
            } catch(e) {}
            res.json({success: true, message: 'password reset to A12345'});
        } catch(e) { console.error('ResetPwd', e); res.status(500).json({error: 'failed'}); }
    });
    
    app.post('/api/users/:id/toggle', requireApiAuth, async (req, res) => {
        try {
            if (req.session.user.role !== 'admin') return res.status(403).json({error: 'forbidden'});
            const uid = parseInt(req.params.id);
            if (uid === req.session.user.id) return res.status(400).json({error: 'cannot disable self'});
            await (await getPool()).request().input('id', sql.Int, uid)
                .query('UPDATE sys_users SET is_active=CASE WHEN is_active=1 THEN 0 ELSE 1 END WHERE id=@id');
            try {
                const p = await getPool();
                await p.request()
                    .input('user', sql.NVarChar(50), req.session.user.username)
                    .input('act', sql.NVarChar(200), 'toggle_user:id='+uid)
                    .input('ip', sql.NVarChar(50), req.ip||'')
                    .query('INSERT INTO sys_operation_log(username,action,target,ip) VALUES(@user,@act,\'\',@ip)');
            } catch(e) {}
            res.json({success: true, message: 'user toggled'});
        } catch(e) { console.error('Toggle', e); res.status(500).json({error: 'failed'}); }
    });
    
    app.get('/api/system-info', requireApiAuth, async (req, res) => {
        try {
            if (req.session.user.role !== 'admin') return res.status(403).json({error: 'forbidden'});
            const pool = await getPool();
            const up = process.uptime();
            const tables = ['sys_users','sys_operation_log','materials','projects',
                           'intermediate_rd','intermediate_mfg','intermediate_sales',
                           'cost_summary_v2','relationship_rules','period_status'];
            const tc = {};
            for (const t of tables) {
                try {
                    const cr = await pool.request().input('t', sql.NVarChar(100), t)
                        .query('SELECT COUNT(*) as c FROM [' + t + ']');
                    tc[t] = cr.recordset[0].c;
                } catch(e) { tc[t] = -1; }
            }
            res.json({
                version: cfg.app.version, nodeVersion: process.version,
                uptime: Math.floor(up/3600)+'h'+Math.floor((up%3600)/60)+'m',
                dbServer: cfg.db.server, dbDatabase: cfg.db.database,
                tableCounts: tc,
                memoryMB: Math.round(process.memoryUsage().heapUsed/1024/1024)
            });
        } catch(e) { console.error('SysInfo', e); res.status(500).json({error: 'failed'}); }
    });
    
    app.get('/api/operation-logs', requireApiAuth, async (req, res) => {
        try {
            if (req.session.user.role !== 'admin') return res.status(403).json({error: 'forbidden'});
            const pool = await getPool();
            const pg = parseInt(req.query.page) || 1;
            const sz = parseInt(req.query.pageSize) || 50;
            const totR = await pool.request().query('SELECT COUNT(*) as t FROM sys_operation_log');
            const tot = totR.recordset[0].t;
            const r = await pool.request()
                .input('o', sql.Int, (pg-1)*sz)
                .input('s', sql.Int, sz)
                .query('SELECT * FROM sys_operation_log ORDER BY id DESC OFFSET @o ROWS FETCH NEXT @s ROWS ONLY');
            res.json({logs: r.recordset, total: tot, page: pg, pageSize: sz, totalPages: Math.ceil(tot/sz)});
        } catch(e) { console.error('OpLogs', e); res.status(500).json({error: 'failed'}); }
    });
    
    app.get('/settings', requireAuth, (req, res) => {
        if (req.session.user.role !== 'admin') return res.redirect('/');
        res.sendFile(path.join(__dirname, '..', 'templates', 'settings.html'));
    });
    
};
