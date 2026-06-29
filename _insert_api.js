const fs = require('fs');
const path = require('path');

const serverJsPath = path.join(__dirname, 'server.js');

// 读取 server.js
let content = fs.readFileSync(serverJsPath, 'utf8');

// 要插入的新 API 代码
const newAPI = `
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
`;

// 在 "关系表计算规则 CRUD" 注释之前插入
const insertMarker = '// ==================== 关系表计算规则 CRUD ====================';
const insertPos = content.indexOf(insertMarker);

if (insertPos === -1) {
  console.error('找不到插入点！');
  process.exit(1);
}

// 插入新代码
const before = content.substring(0, insertPos);
const after = content.substring(insertPos);
content = before + newAPI + after;

// 写回文件
fs.writeFileSync(serverJsPath, content, 'utf8');

console.log('✅ 已成功插入 GET /api/rule-templates API 到 server.js');
const lineNum = before.split('\n').length + 1;
console.log(`插入位置: 第 ${lineNum} 行`);
