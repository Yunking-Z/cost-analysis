// Auto-generated from server.js modularization
// Database connection pool & helpers

const sql = require('mssql');
const path = require('path');
const cfg = require('../config');
const logger = require('../logger');

// ===== 连接池管理 =====

let pool = null;

let poolErrorCount = 0;

let poolLastError = 0;



// ===== 标注版Excel 进度缓存 =====

const annotatedCache = new Map(); // cacheId -> { buffer, filename, ts }

const ANNOTATED_CACHE_TTL = 300000; // 5分钟过期

setInterval(function() {

    var now = Date.now();

    annotatedCache.forEach(function(v, k) {

        if (now - v.ts > ANNOTATED_CACHE_TTL) annotatedCache.delete(k);

    });

}, 120000);

// ----- 导入行数据存取辅助函数 -----

// 从 standard_import_rows 批量读取行数据（不截断）

async function readImportRows(pool, importId) {

    try {

        const r = await pool.request()

            .input("import_id", sql.Int, importId)

            .query("SELECT row_data FROM standard_import_rows WHERE import_id = @import_id ORDER BY row_index");

        return r.recordset.map(row => JSON.parse(row.row_data));

    } catch (e) {

        // fallback: 表不存在则返回空

        return [];

    }

}



// 批量写入行数据到 standard_import_rows（不截断，支持大表）

async function writeImportRows(pool, importId, rows) {

    if (!rows || rows.length === 0) return;

    const BATCH = 500;

    for (let i = 0; i < rows.length; i += BATCH) {

        const batchRows = rows.slice(i, i + BATCH);

        const table = new sql.Table("standard_import_rows");

        table.create = false;

        table.columns.add("import_id", sql.Int, { nullable: false });

        table.columns.add("row_index", sql.Int, { nullable: false });

        table.columns.add("row_data", sql.NVarChar(sql.MAX), { nullable: false });

        for (let j = 0; j < batchRows.length; j++) {

            table.rows.add(importId, i + j, JSON.stringify(batchRows[j]));

        }

        await pool.request().bulk(table);

    }

}



const POOL_RETRY_INTERVAL = 5000; // 5秒后重试

const POOL_MAX_RETRIES = 3;



async function getPool() {

    // 如果连接正常，直接返回

    if (pool) {

        try {

            // 轻量级心跳检测（sql: SELECT 1）

            const test = new sql.Request(pool);

            await test.query('SELECT 1 AS alive');

            return pool;

        } catch (e) {

            logger.warn('pool-heartbeat', '连接池失效，重新建立连接...');

            try { pool.close(); } catch (_) {}

            pool = null;

        }

    }



    // 冷却期：上次失败 < 5s 且未超过最大重试，等待

    const elapsed = Date.now() - poolLastError;

    if (poolErrorCount >= POOL_MAX_RETRIES && elapsed < POOL_RETRY_INTERVAL) {

        throw new Error(`数据库连接失败（已重试${poolErrorCount}次），${Math.ceil((POOL_RETRY_INTERVAL - elapsed) / 1000)}秒后重试`);

    }



    logger.system('正在连接 SQL Server...', 'INFO');

    try {

        pool = await sql.connect({

            server: cfg.db.server,

            user: cfg.db.user,

            password: cfg.db.password,

            database: cfg.db.database,

            options: { trustServerCertificate: true, encrypt: false },

            pool: { max: 10, min: 0, idleTimeoutMillis: 30000 },

            connectionTimeout: 10000,

            requestTimeout: 30000,      // 单次查询30秒超时

            cancelTimeout: 5000,        // 取消超时5秒

        });

        poolErrorCount = 0;

        logger.system('SQL Server 连接成功', 'INFO');

        return pool;

    } catch (err) {

        poolErrorCount++;

        poolLastError = Date.now();

        logger.error('db-connect', err, { retry: `${poolErrorCount}/${POOL_MAX_RETRIES}` });

        try { if (pool) pool.close(); } catch (_) {}

        pool = null;

        throw err;

    }

}



// 重置连接池（外部触发，如手动重启 DB 后）

async function resetPool() {

    try { if (pool) pool.close(); } catch (_) {}

    pool = null;

    poolErrorCount = 0;

    poolLastError = 0;

}




module.exports = { getPool, resetPool, readImportRows, writeImportRows, annotatedCache, ANNOTATED_CACHE_TTL };
