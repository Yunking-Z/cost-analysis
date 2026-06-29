// Progress tracking APIs (import & engine execution)
const { importTasks, engineTasks } = require('../middleware/trackers');

module.exports = function(app) {
    // V0.159: Import Progress Tracking
    app.get('/api/import/progress/:taskId', (req, res) => {
        const task = importTasks.get(req.params.taskId);
        if (!task) return res.status(404).json({ error: '任务不存在或已过期' });
        res.json({
            taskId: req.params.taskId,
            status: task.status,
            progress: task.progress,
            result: task.result,
            error: task.error
        });
    });

    // V0.160: Engine Execution Progress Tracking
    app.get('/api/engine/progress/:taskId', (req, res) => {
        const task = engineTasks.get(req.params.taskId);
        if (!task) return res.status(404).json({ error: '任务不存在或已过期' });
        res.json({
            taskId: req.params.taskId,
            status: task.status,
            progress: task.progress,
            result: task.result,
            error: task.error
        });
    });
};
