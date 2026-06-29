// Auto-generated from server.js modularization
// Auth APIs

const path = require("path");
const fs = require("fs");
const sql = require("mssql");
const bcrypt = require("bcryptjs");

module.exports = function(app, shared) {
    const { getPool, resetPool, logger, cfg, requireAuth, requireApiAuth, importTasks, engineTasks, annotatedCache, readImportRows, writeImportRows, upload, columnLabelMap, columnLabelReverse, INTERMEDIATE_COLUMNS, INTERMEDIATE_TABLE } = shared;

    app.post('/api/login', async (req, res) => {
        try {
            const {username, password} = req.body;
            if (!username || !password) return res.status(400).json({error: 'missing credentials'});
            const pool = await getPool();
            const r = await pool.request()
                .input('u', sql.NVarChar(50), username)
                .query('SELECT * FROM sys_users WHERE username=@u AND is_active=1');
            const u = r.recordset[0];
            if (!u || !bcrypt.compareSync(password, u.password_hash))
                return res.status(401).json({error: 'bad credentials'});
            await pool.request()
                .input('id', sql.Int, u.id)
                .query('UPDATE sys_users SET last_login=GETDATE() WHERE id=@id');
            req.session.user = {
                id: u.id, username: u.username, display_name: u.display_name,
                role: u.role, session_timeout: u.session_timeout||0, must_change_pwd: u.must_change_pwd
            };
            try {
                await pool.request()
                    .input('user', sql.NVarChar(50), u.username)
                    .input('act', sql.NVarChar(200), 'user_login')
                    .input('ip', sql.NVarChar(50), req.ip||'')
                    .query('INSERT INTO sys_operation_log(username,action,target,ip) VALUES(@user,@act,\'\',@ip)');
            } catch(e) {}
            res.json({success: true, user: {id:u.id,username:u.username,display_name:u.display_name,role:u.role,must_change_pwd:u.must_change_pwd}});
        } catch(e) {
            console.error('Login error:', e); res.status(500).json({error: 'login failed'});
        }
    });
    
    app.get('/api/logout', (req, res) => {
        req.session.destroy(() => { res.redirect('/login'); });
    });
    
    // POST /api/logout - for AJAX calls
    app.post('/api/logout', (req, res) => {
        const un = req.session.user ? req.session.user.username : 'unknown';
        req.session.destroy(async (err) => {
            if (err) return res.status(500).json({error: 'logout failed'});
            try {
                const p = await getPool();
                await p.request()
                    .input('user', sql.NVarChar(50), un)
                    .input('act', sql.NVarChar(200), 'user_logout')
                    .input('ip', sql.NVarChar(50), req.ip||'')
                    .query('INSERT INTO sys_operation_log(username,action,target,ip) VALUES(@user,@act,\'\',@ip)');
            } catch(e) {}
            res.json({success: true});
        });
    });
    
    app.get('/api/session', (req, res) => {
        if (!req.session.user) return res.json({authenticated: false});
        res.json({authenticated: true, user: req.session.user});
    });
    
    app.post('/api/change-password', requireApiAuth, async (req, res) => {
        try {
            const {currentPassword, newPassword} = req.body;
            if (!currentPassword || !newPassword) return res.status(400).json({error: 'missing password'});
            if (newPassword.length < 6) return res.status(400).json({error: 'password too short'});
            const pool = await getPool();
            const r = await pool.request()
                .input('id', sql.Int, req.session.user.id)
                .query('SELECT password_hash FROM sys_users WHERE id=@id');
            if (!r.recordset.length) return res.status(404).json({error: 'user not found'});
            if (!bcrypt.compareSync(currentPassword, r.recordset[0].password_hash))
                return res.status(401).json({error: 'wrong current password'});
            const nh = bcrypt.hashSync(newPassword, 10);
            await pool.request()
                .input('id', sql.Int, req.session.user.id)
                .input('nh', sql.NVarChar(256), nh)
                .input('mc', sql.Bit, 0)
                .query('UPDATE sys_users SET password_hash=@nh,must_change_pwd=@mc WHERE id=@id');
            req.session.user.must_change_pwd = false;
            try {
                await pool.request()
                    .input('user', sql.NVarChar(50), req.session.user.username)
                    .input('act', sql.NVarChar(200), 'change_password')
                    .input('ip', sql.NVarChar(50), req.ip||'')
                    .query('INSERT INTO sys_operation_log(username,action,target,ip) VALUES(@user,@act,\'\',@ip)');
            } catch(e) {}
            res.json({success: true, message: 'password changed'});
        } catch(e) {
            console.error('ChangePwd error:', e); res.status(500).json({error: 'change password failed'});
        }
    });
    
};
