// Insert wizard modal HTML into relationship-rules.html
const fs = require('fs');
const path = require('path');

const htmlPath = path.join(__dirname, 'templates', 'relationship-rules.html');

// Read the file
let content = fs.readFileSync(htmlPath, 'utf8');

// Wizard modal HTML to insert after line 220 (after </div><!-- end ruleModal -->)
const wizardModalHTML = `
<!-- ===== 新增规则向导模态框 ===== -->
<div class="modal fade" id="wizardModal" tabindex="-1">
    <div class="modal-dialog modal-xl modal-dialog-scrollable">
        <div class="modal-content">
            <div class="modal-header">
                <h5 class="modal-title">
                    <i class="bi bi-plus-circle"></i> 新增规则向导
                    <span class="wizard-step-indicator" id="wizardStepIndicator">- 步骤 1/4</span>
                </h5>
                <button type="button" class="btn-close" data-bs-dismiss="modal"></button>
            </div>
            <div class="modal-body" id="wizardBody">
                <!-- Step 1: 选择模板 -->
                <div class="wizard-step" id="wizardStep1" style="display:block;">
                    <h6 style="color:var(--blue); margin-bottom:16px;">📋 步骤 1/4：选择规则模板</h6>
                    <p style="color:var(--text-dim); font-size:13px; margin-bottom:20px;">
                        选择一个规则模板作为起点。模板决定了规则的计算模式和配置方式。
                    </p>
                    <div class="template-cards" id="templateCards" style="display:grid; grid-template-columns:repeat(auto-fill, minmax(280px, 1fr)); gap:16px;">
                        <!-- Template cards will be inserted here by JS -->
                    </div>
                </div>
                
                <!-- Step 2: 基本信息 -->
                <div class="wizard-step" id="wizardStep2" style="display:none;">
                    <h6 style="color:var(--blue); margin-bottom:16px;">📝 步骤 2/4：填写基本信息</h6>
                    <div class="mb-3">
                        <label style="color:var(--text-dim); font-size:12px; display:block; margin-bottom:4px;">规则名称 *</label>
                        <input type="text" class="edit-field" id="wizName" placeholder="例如：生产材料成本-直接归集" style="width:100%;">
                    </div>
                    <div class="mb-3">
                        <label style="color:var(--text-dim); font-size:12px; display:block; margin-bottom:4px;">规则描述</label>
                        <textarea class="edit-field code-field" id="wizDescription" placeholder="描述规则的计算逻辑和用途..." style="width:100%; min-height:60px;"></textarea>
                    </div>
                    <div class="mb-3">
                        <label style="color:var(--text-dim); font-size:12px; display:block; margin-bottom:4px;">成本中心 *</label>
                        <select class="edit-select" id="wizCenter" style="width:100%;">
                            <option value="">-- 选择成本中心 --</option>
                            <option value="intermediate_mfg">生产中心</option>
                            <option value="intermediate_sales">售后中心</option>
                            <option value="intermediate_rd">研发中心</option>
                        </select>
                    </div>
                    <div class="mb-3">
                        <label style="color:var(--text-dim); font-size:12px; display:block; margin-bottom:4px;">启用状态</label>
                        <label class="toggle-switch">
                            <input type="checkbox" id="wizEnabled" checked>
                            <span class="toggle-slider"></span>
                        </label>
                        <span style="margin-left:8px; color:var(--text-dim); font-size:12px;">启用后规则将在引擎运行时执行</span>
                    </div>
                </div>
                
                <!-- Step 3: 配置规则 -->
                <div class="wizard-step" id="wizardStep3" style="display:none;">
                    <h6 style="color:var(--blue); margin-bottom:16px;">⚙️ 步骤 3/4：配置规则参数</h6>
                    <div id="wizConfigForm">
                        <!-- Dynamic form will be inserted here by JS based on template type -->
                    </div>
                </div>
                
                <!-- Step 4: 确认保存 -->
                <div class="wizard-step" id="wizardStep4" style="display:none;">
                    <h6 style="color:var(--blue); margin-bottom:16px;">✅ 步骤 4/4：确认并保存</h6>
                    <div class="detail-section">
                        <div class="detail-label">模板类型</div>
                        <div class="detail-value" id="confirmTemplate">-</div>
                    </div>
                    <div class="detail-section">
                        <div class="detail-label">规则名称</div>
                        <div class="detail-value" id="confirmName">-</div>
                    </div>
                    <div class="detail-section">
                        <div class="detail-label">成本中心</div>
                        <div class="detail-value" id="confirmCenter">-</div>
                    </div>
                    <div class="detail-section">
                        <div class="detail-label">规则配置</div>
                        <pre class="detail-value code" id="confirmConfig">-</pre>
                    </div>
                    <div style="margin-top:20px; padding:16px; background:var(--bg-tertiary); border-radius:var(--radius);">
                        <button class="btn-sm btn-primary" onclick="previewRule()" style="margin-right:8px;">
                            <i class="bi bi-play-circle"></i> 试运行（预览影响）
                        </button>
                        <span style="color:var(--text-dim); font-size:12px;">点击"试运行"查看规则会影响多少数据</span>
                    </div>
                    <div id="previewResult" style="margin-top:16px; display:none;">
                        <!-- Preview results will be shown here -->
                    </div>
                </div>
            </div>
            <div class="modal-footer">
                <button class="btn-sm" onclick="cancelWizard()" style="color:var(--text-dim);">取消</button>
                <button class="btn-sm" id="wizardBtnPrev" onclick="wizardPrev()" style="display:none;">← 上一步</button>
                <button class="btn-sm btn-primary" id="wizardBtnNext" onclick="wizardNext()">下一步 →</button>
                <button class="btn-sm btn-success" id="wizardBtnSave" onclick="saveWizard()" style="display:none;">
                    <i class="bi bi-check-circle"></i> 保存规则
                </button>
            </div>
        </div>
    </div>
</div>
`;

// Find the position after </div><!-- end ruleModal --> (after line 220)
const insertAfter = '</div>\n</div>\n</div>\n</div>';
const insertPos = content.indexOf(insertAfter);

if (insertPos === -1) {
    console.error('Could not find insert position!');
    process.exit(1);
}

// Insert the wizard modal HTML
const newContent = content.slice(0, insertPos + insertAfter.length) + wizardModalHTML + content.slice(insertPos + insertAfter.length);

// Write back
fs.writeFileSync(htmlPath, newContent, 'utf8');

console.log('✅ Wizard modal HTML inserted successfully!');
console.log(`Insert position: ${insertPos}`);
console.log(`File size: ${newContent.length} bytes`);
