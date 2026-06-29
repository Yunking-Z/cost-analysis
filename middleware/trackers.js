// Auto-generated from server.js modularization
// Progress tracking Maps & annotated cache

// V0.159: Import Progress Tracking
const importTasks = new Map(); // taskId -> { status, progress, error, result, createdAt }

// V0.160: Engine Execution Progress Tracking
const engineTasks = new Map(); // taskId -> { status, progress, error, result, createdAt }

// Cleanup expired tasks every 10 minutes
const TASK_TTL = 10 * 60 * 1000;
setInterval(() => {
    const now = Date.now();
    [importTasks, engineTasks].forEach(map => {
        for (const [k, v] of map) {
            if (now - v.createdAt > TASK_TTL) map.delete(k);
        }
    });
}, 600000);

module.exports = { importTasks, engineTasks, TASK_TTL };
