/**
 * 成本分析系统 - 轻量日志模块
 * 四级日志：ERROR / WARN / INFO / DEBUG
 * 四类日志：access / error / system / audit
 * JSON 行格式，按天轮转，单文件 10MB 上限自动切分，30 天过期清理
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const LOG_DIR = path.join(__dirname, 'logs');
const LEVELS = { ERROR: 0, WARN: 1, INFO: 2, DEBUG: 3 };
const TYPES = ['access', 'error', 'system', 'audit'];
const MAX_FILE_SIZE = 10 * 1024 * 1024;  // 10MB
const RETENTION_DAYS = 30;               // 30天保留
const FLUSH_INTERVAL = 5000;             // 5秒刷新缓冲

// 全局日志级别，可通过 config 覆盖
let currentLevel = LEVELS.INFO;

// 本地时间格式（北京时间），替代 new Date().toISOString() 的 UTC 问题
function localTime(d) {
    const date = d || new Date();
    const pad = n => String(n).padStart(2, '0');
    return date.getFullYear() + '-' + pad(date.getMonth()+1) + '-' + pad(date.getDate())
         + 'T' + pad(date.getHours()) + ':' + pad(date.getMinutes()) + ':' + pad(date.getSeconds())
         + '.' + String(date.getMilliseconds()).padStart(3, '0');
}

class Logger {
    constructor() {
        this.streams = {};   // { 'access': WriteStream }
        this.currentDate = this._today();
        this.seqIndex = {};  // { 'access': 1 } — 当天文件序号
        this._ensureDir();
        this._cleanup();
        this.stats = this._initStats();
        // 定期刷新和日期切换检查
        this._timer = setInterval(() => this._checkRotate(), FLUSH_INTERVAL);
        this._timer.unref();
    }

    // ---- 公开 API ----

    setLevel(level) {
        if (LEVELS[level] !== undefined) currentLevel = LEVELS[level];
    }

    access(req, res, durationMs) {
        const entry = {
            time: localTime(),
            level: 'INFO',
            type: 'access',
            method: req.method,
            url: req.originalUrl || req.url,
            status: res.statusCode,
            duration_ms: durationMs,
            ip: req.ip || req.socket?.remoteAddress || '-',
            ua: (req.headers['user-agent'] || '-').slice(0, 120)
        };
        this._write('access', entry);
        this.stats.requests++;
        if (res.statusCode >= 400) this.stats.errors_today++;
        if (durationMs > 2000) this.stats.slow_requests++;
    }

    system(msg, level = 'INFO', extra = {}) {
        if (LEVELS[level] > currentLevel) return;
        const entry = { time: localTime(), level, type: 'system', message: msg, ...extra };
        this._write('system', entry);
        if (level === 'ERROR') this.stats.system_errors++;
    }

    error(source, err, reqMeta = {}) {
        const entry = {
            time: localTime(),
            level: 'ERROR',
            type: 'error',
            source,              // e.g. 'db', 'api:/summary', 'uncaught'
            message: err.message || String(err),
            stack: err.stack ? err.stack.split('\n').slice(0, 5).map(s => s.trim()) : undefined
        };
        if (reqMeta.url) entry.url = reqMeta.url;
        if (reqMeta.method) entry.method = reqMeta.method;
        this._write('error', entry);
        this.stats.errors_today++;
    }

    warn(source, msg, extra = {}) {
        if (LEVELS.WARN > currentLevel) return;
        const entry = { time: localTime(), level: 'WARN', type: 'error', source, message: msg, ...extra };
        this._write('error', entry);
    }

    debug(source, msg, extra = {}) {
        if (LEVELS.DEBUG > currentLevel) return;
        const entry = { time: localTime(), level: 'DEBUG', type: 'system', source, message: msg, ...extra };
        this._write('system', entry);
    }

    audit(action, detail = {}) {
        const entry = { time: localTime(), level: 'INFO', type: 'audit', action, ...detail };
        this._write('audit', entry);
        this.stats.audit_actions++;
    }

    getStats() {
        return {
            ...this.stats,
            uptime_sec: Math.floor(process.uptime()),
            mem_mb: Math.round(process.memoryUsage().rss / 1024 / 1024),
            log_dir_size_mb: this._dirSize()
        };
    }

    getDailyStats(dateStr) {
        const date = dateStr || this._today();
        const result = { date, access: 0, error: 0, slow: 0 };
        for (const type of TYPES) {
            const fp = this._filePath(type, date);
            if (!fs.existsSync(fp)) continue;
            try {
                const content = fs.readFileSync(fp, 'utf8');
                const lines = content.trim().split('\n').filter(Boolean);
                if (type === 'access') {
                    result.access += lines.length;
                    for (const line of lines) {
                        try {
                            const e = JSON.parse(line);
                            if (e.status >= 400) result.error++;
                            if (e.duration_ms > 2000) result.slow++;
                        } catch (_) {}
                    }
                }
            } catch (_) {}
        }
        return result;
    }

    query(type, date, search, limit = 200, level = '') {
        const dateStr = date || this._today();
        const results = [];
        if (type === 'all') {
            for (const t of TYPES) this._queryFile(t, dateStr, search, results);
        } else {
            this._queryFile(type, dateStr, search, results);
        }
        // level 过滤（ERROR/WARN/INFO/DEBUG）
        if (level && LEVELS[level] !== undefined) {
            const filtered = results.filter(r => r.level === level);
            results.length = 0;
            results.push(...filtered);
        }
        // 按时间倒序
        results.sort((a, b) => b.time?.localeCompare(a.time) || 0);
        return results.slice(0, limit);
    }

    listFiles() {
        const files = [];
        if (!fs.existsSync(LOG_DIR)) return files;
        const items = fs.readdirSync(LOG_DIR);
        for (const name of items) {
            const fp = path.join(LOG_DIR, name);
            const stat = fs.statSync(fp);
            files.push({ name, size: stat.size, size_kb: Math.round(stat.size / 1024 * 10) / 10, mtime: stat.mtime.toISOString() });
        }
        return files.sort((a, b) => b.mtime.localeCompare(a.mtime));
    }

    shutdown() {
        clearInterval(this._timer);
        for (const key of Object.keys(this.streams)) {
            try { this.streams[key].end(); } catch (_) {}
        }
    }

    // ---- 内部方法 ----

    _write(type, entry) {
        const today = this._today();
        if (today !== this.currentDate) {
            this._rotateAll();
            this.currentDate = today;
        }
        this._ensureStream(type);
        const line = JSON.stringify(entry) + '\n';
        const stream = this.streams[type];
        if (stream) {
            stream.write(line);
            // 检查大小
            this._trackSize(type, line.length);
        }
    }

    _trackSize(type, bytes) {
        const key = '_size_' + type;
        this[key] = (this[key] || 0) + bytes;
        if (this[key] > MAX_FILE_SIZE) {
            this._rotateStream(type);
            this[key] = 0;
        }
    }

    _ensureStream(type) {
        if (this.streams[type]) return;
        const fp = this._filePath(type, this.currentDate);
        this.streams[type] = fs.createWriteStream(fp, { flags: 'a' });
        this.streams[type].on('error', (e) => {
            console.error(`[Logger] 写入 ${type}.log 失败:`, e.message);
        });
    }

    _rotateAll() {
        for (const type of TYPES) {
            this._rotateStream(type);
        }
        this.seqIndex = {};
    }

    _rotateStream(type) {
        if (this.streams[type]) {
            try { this.streams[type].end(); } catch (_) {}
            delete this.streams[type];
        }
    }

    _filePath(type, dateStr) {
        const idx = this.seqIndex[type] || 0;
        if (idx === 0) return path.join(LOG_DIR, `${type}-${dateStr}.log`);
        return path.join(LOG_DIR, `${type}-${dateStr}_${idx + 1}.log`);
    }

    _queryFile(type, dateStr, search, results) {
        // 尝试所有可能的分片文件
        for (let idx = 0; idx < 20; idx++) {
            const name = idx === 0 ? `${type}-${dateStr}.log` : `${type}-${dateStr}_${idx}.log`;
            const fp = path.join(LOG_DIR, name);
            if (!fs.existsSync(fp)) break;
            try {
                const content = fs.readFileSync(fp, 'utf8');
                const lines = content.trim().split('\n').filter(Boolean);
                for (const line of lines) {
                    if (search && !line.toLowerCase().includes(search.toLowerCase())) continue;
                    try { results.push(JSON.parse(line)); } catch (_) {}
                }
            } catch (_) {}
        }
    }

    _today() {
        const d = new Date();
        return d.getFullYear() + '-' +
            String(d.getMonth() + 1).padStart(2, '0') + '-' +
            String(d.getDate()).padStart(2, '0');
    }

    _ensureDir() {
        if (!fs.existsSync(LOG_DIR)) {
            fs.mkdirSync(LOG_DIR, { recursive: true });
        }
    }

    _initStats() {
        return {
            requests: 0,
            errors_today: 0,
            slow_requests: 0,
            system_errors: 0,
            audit_actions: 0,
            start_time: localTime()
        };
    }

    _cleanup() {
        const cutoff = new Date();
        cutoff.setDate(cutoff.getDate() - RETENTION_DAYS);
        const cutoffStr = cutoff.toISOString().slice(0, 10);
        if (!fs.existsSync(LOG_DIR)) return;
        const items = fs.readdirSync(LOG_DIR);
        let cleaned = 0;
        for (const name of items) {
            // 文件名格式: type-YYYY-MM-DD.log 或 type-YYYY-MM-DD_N.log
            const match = name.match(/^(\w+)-(\d{4}-\d{2}-\d{2})/);
            if (!match) continue;
            if (match[2] < cutoffStr) {
                try {
                    fs.unlinkSync(path.join(LOG_DIR, name));
                    cleaned++;
                } catch (_) {}
            }
        }
        if (cleaned > 0) {
            console.log(`[Logger] 清理 ${cleaned} 个过期日志文件（早于 ${cutoffStr}）`);
        }
    }

    _dirSize() {
        try {
            if (!fs.existsSync(LOG_DIR)) return 0;
            let total = 0;
            const items = fs.readdirSync(LOG_DIR);
            for (const name of items) {
                total += fs.statSync(path.join(LOG_DIR, name)).size;
            }
            return Math.round(total / 1024 / 1024 * 10) / 10; // MB
        } catch (_) { return 0; }
    }

    _checkRotate() {
        const today = this._today();
        if (today !== this.currentDate) {
            this._rotateAll();
            this.currentDate = today;
            this._cleanup();
        }
    }
}

// 单例
const logger = new Logger();

module.exports = logger;
