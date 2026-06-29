#!/usr/bin/env node
/**
 * 成本分析系统 - 可视化启动器
 * 端口：9600
 * 功能：监控主服务(9530)、显示状态、局域网访问、日志查看
 */

const express = require('express');
const { exec, spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

const app = express();
app.use(express.json());

// 配置
// 动态检测 Node.js 可执行路径（兼容不同用户/不同版本）
function detectNodePath() {
    // 1. 优先用当前进程的 node 路径
    if (process.execPath && fs.existsSync(process.execPath)) {
        return process.execPath;
    }
    // 2. WorkBuddy 托管路径
    const homeDir = os.homedir();
    const nodeDir = path.join(homeDir, '.workbuddy', 'binaries', 'node', 'versions');
    if (fs.existsSync(nodeDir)) {
        const versions = fs.readdirSync(nodeDir).filter(d => /^\d+\.\d+\.\d+$/.test(d)).sort();
        if (versions.length > 0) {
            const latest = versions[versions.length - 1];
            const nodeExe = path.join(nodeDir, latest, 'node.exe');
            if (fs.existsSync(nodeExe)) return nodeExe;
        }
    }
    // 3. 系统 PATH 中的 node
    return 'node';
}

const CONFIG = {
    launcherPort: 9600,
    mainPort: 9530,
    nodePath: detectNodePath(),
    serverJs: path.join(__dirname, 'server.js'),
    logFile: path.join(__dirname, 'logs', 'server.log'),
    errorLogFile: path.join(__dirname, 'logs', 'error.log'),
};

console.log(`[Launcher] Node.js 路径: ${CONFIG.nodePath}`);

// ==================== 工具函数 ====================

/** 获取局域网IP地址 */
function getLanIP() {
    const interfaces = os.networkInterfaces();
    for (const name of Object.keys(interfaces)) {
        for (const iface of interfaces[name]) {
            if (iface.family === 'IPv4' && !iface.internal) {
                return iface.address;
            }
        }
    }
    return '127.0.0.1';
}

/** 检查端口是否被占用 */
function checkPort(port) {
    return new Promise((resolve) => {
        exec(`netstat -ano | findstr ":${port}"`, (err, stdout) => {
            if (err || !stdout) { resolve(false); return; }
            const lines = stdout.split('\n').filter(l => l.includes('LISTENING'));
            resolve(lines.length > 0);
        });
    });
}

/** 杀掉占用端口的进程 */
function killPort(port) {
    return new Promise((resolve) => {
        exec(`powershell -Command "Get-NetTCPConnection -LocalPort ${port} -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess | ForEach-Object { Stop-Process -Id $_ -Force }"`, { timeout: 15000 }, (err, stdout, stderr) => {
            if (err) {
                // 备用方案：taskkill
                exec(`for /f "tokens=5" %a in ('netstat -ano ^| findstr ":${port}.*LISTENING"') do taskkill /F /PID %a 2>nul`, { timeout: 10000 }, () => resolve(true));
            } else {
                resolve(true);
            }
        });
    });
}

/** 读取日志尾部 */
function readLogTail(filePath, maxLines = 200) {
    try {
        if (!fs.existsSync(filePath)) return [];
        const content = fs.readFileSync(filePath, 'utf8');
        const lines = content.split('\n').filter(l => l.trim());
        const tail = lines.slice(-maxLines);
        return tail.map(line => {
            try {
                return JSON.parse(line);
            } catch {
                return { time: '', level: 'LOG', msg: line.slice(0, 500) };
            }
        });
    } catch (err) {
        return [{ time: '', level: 'ERROR', msg: '读取日志失败: ' + err.message }];
    }
}

/** 启动主服务（后台完全脱离启动器） */
function startMainServer() {
    return new Promise((resolve) => {
        // 直接用 spawn detached，服务进程完全独立于启动器
        const child = spawn(CONFIG.nodePath, ['server.js'], {
            cwd: __dirname,
            detached: true,
            stdio: 'ignore',
        });
        child.unref();
        // 记录 PID 便于后续停止
        if (child.pid) {
            fs.writeFileSync(path.join(__dirname, 'launcher_main_pid.txt'), String(child.pid));
        }
        resolve(true);
    });
}

/** 停止主服务 */
async function stopMainServer() {
    await killPort(CONFIG.mainPort);
    return true;
}

// ==================== API 路由 ====================

/** 首页 */
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'templates', 'launcher.html'));
});

/** 获取启动器信息 */
app.get('/api/launcher-info', (req, res) => {
    const lanIP = getLanIP();
    res.json({
        launcherPort: CONFIG.launcherPort,
        mainPort: CONFIG.mainPort,
        lanIP: lanIP,
        mainAppURL: `http://localhost:${CONFIG.mainPort}`,
        lanAppURL: `http://${lanIP}:${CONFIG.mainPort}`,
        launcherURL: `http://${lanIP}:${CONFIG.launcherPort}`,
    });
});

/** 获取主服务状态 */
app.get('/api/status', async (req, res) => {
    const isRunning = await checkPort(CONFIG.mainPort);
    
    let pid = null;
    if (isRunning) {
        try {
            const out = await new Promise((resolve) => {
                exec(`powershell -Command "Get-NetTCPConnection -LocalPort ${CONFIG.mainPort} -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -First 1"`, (e, o) => resolve(o));
            });
            const m = out && out.match(/(\d+)/);
            if (m) pid = parseInt(m[1]);
        } catch {}
    }
    
    res.json({
        running: isRunning,
        pid: pid,
        port: CONFIG.mainPort,
        uptime: null,
    });
});

/** 启动主服务 */
app.post('/api/start', async (req, res) => {
    const isRunning = await checkPort(CONFIG.mainPort);
    if (isRunning) {
        return res.json({ success: false, message: '服务已在运行' });
    }
    
    await startMainServer();
    
    // 等待启动（最多30秒）
    for (let i = 0; i < 30; i++) {
        await new Promise(r => setTimeout(r, 1000));
        if (await checkPort(CONFIG.mainPort)) {
            return res.json({ success: true, message: '服务启动成功' });
        }
    }
    
    res.json({ success: false, message: '服务启动超时，请查看日志' });
});

/** 停止主服务 */
app.post('/api/stop', async (req, res) => {
    const isRunning = await checkPort(CONFIG.mainPort);
    if (!isRunning) {
        return res.json({ success: false, message: '服务未运行' });
    }
    
    await stopMainServer();
    
    // 等待停止
    for (let i = 0; i < 10; i++) {
        await new Promise(r => setTimeout(r, 1000));
        if (!await checkPort(CONFIG.mainPort)) {
            return res.json({ success: true, message: '服务已停止' });
        }
    }
    
    res.json({ success: false, message: '服务停止超时' });
});

/** 重启主服务 */
app.post('/api/restart', async (req, res) => {
    await stopMainServer();
    await new Promise(r => setTimeout(r, 2000));
    await startMainServer();
    
    // 等待启动
    for (let i = 0; i < 30; i++) {
        await new Promise(r => setTimeout(r, 1000));
        if (await checkPort(CONFIG.mainPort)) {
            return res.json({ success: true, message: '服务重启成功' });
        }
    }
    
    res.json({ success: false, message: '服务重启超时' });
});

/** 获取日志 */
app.get('/api/logs', (req, res) => {
    const lines = parseInt(req.query.lines) || 100;
    const type = req.query.type || 'server';
    const filePath = type === 'error' ? CONFIG.errorLogFile : CONFIG.logFile;
    const logs = readLogTail(filePath, lines);
    res.json({ logs, type, filePath });
});

/** 健康检查 */
app.get('/api/health', (req, res) => {
    res.json({ ok: true, service: 'launcher', pid: process.pid });
});

/** 关闭启动器（后台运行模式下唯一退出方式）*/
app.post('/api/shutdown', (req, res) => {
    res.json({ success: true, message: '启动器正在关闭' });
    // 先停主服务，再自杀
    exec(`powershell -Command "Get-NetTCPConnection -LocalPort ${CONFIG.mainPort} -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess | ForEach-Object { Stop-Process -Id $_ -Force }"`, () => {
        // 最可靠的退出方式：让系统杀自己（后台模式下 process.exit 可能不生效）
        exec(`taskkill /F /PID ${process.pid} >nul 2>&1`);
    });
});

// ==================== 启动 ====================

const PORT = CONFIG.launcherPort;
app.listen(PORT, '0.0.0.0', () => {
    const lanIP = getLanIP();
    console.log('============================================');
    console.log('   成本分析系统 - 可视化启动器');
    console.log('============================================');
    console.log('');
    console.log(`   启动器地址: http://localhost:${PORT}`);
    console.log(`   局域网地址: http://${lanIP}:${PORT}`);
    console.log('');
    console.log('   正在打开浏览器...');
    console.log('============================================');
    
    // 自动打开浏览器（延迟1秒确保服务就绪）
    setTimeout(() => {
        const url = `http://localhost:${PORT}`;
        const platform = process.platform;
        try {
            if (platform === 'win32') {
                exec(`start "" "${url}"`);
            } else if (platform === 'darwin') {
                exec(`open "${url}"`);
            } else {
                exec(`xdg-open "${url}"`);
            }
            console.log('[Launcher] 浏览器已打开: ' + url);
        } catch (e) {
            console.log('[Launcher] 无法自动打开浏览器，请手动访问: ' + url);
        }
    }, 1500);
});
