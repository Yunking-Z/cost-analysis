var XLSX = require('xlsx');
var fs = require('fs');
var path = require('path');
var http = require('http');

var BASE = 'C:/Users/PC/Desktop/成本分析系统/数据模板/标准表/标准表';
var PERIOD = '202604';

// 文件 -> 表名映射
var files = [
  { file: '01-领退料-成本组2026.4-525.xlsx', table: 'standard_requisition' },
  { file: '02-入库明细表2026.04.xlsx', table: 'standard_inbound' },
  { file: '03-出库明细表-带批号说明2026.04.xlsx', table: 'standard_outbound' },
  { file: '04-客服26年04月份面板工时.xlsx', table: 'standard_panel_labor' },
  { file: '05-客服26年04月份光伏工时表.xlsx', table: 'standard_pv_labor' },
  { file: '06-生产工时表.xlsx', table: 'standard_mfg_labor' },
  { file: '07-机械工时.xlsx', table: 'standard_mech_labor' },
  { file: '08-电气工时.xlsx', table: 'standard_elec_labor' },
  { file: '09-辅助明细账安装调试人工表.xlsx', table: 'standard_install_labor' },
  { file: '10-制造费用表.xlsx', table: 'standard_mfg_cost' },
  { file: '11-外协费用表.xlsx', table: 'standard_outsourcing_cost' },
  { file: '12-制费线号归集表.xlsx', table: 'standard_line_alloc' }
];

function importFile(fileInfo) {
  return new Promise(function(resolve, reject) {
    var filePath = path.join(BASE, fileInfo.file);
    if (!fs.existsSync(filePath)) {
      console.log(fileInfo.table + ' (' + fileInfo.file + '): FILE NOT FOUND, SKIP');
      resolve({ table: fileInfo.table, status: 'SKIPPED', reason: 'file not found' });
      return;
    }

    var boundary = '----BatchImport' + Date.now();
    var fileContent = fs.readFileSync(filePath);
    var body = Buffer.concat([
      Buffer.from('--' + boundary + '\r\nContent-Disposition: form-data; name="table_name"\r\n\r\n' + fileInfo.table + '\r\n'),
      Buffer.from('--' + boundary + '\r\nContent-Disposition: form-data; name="period"\r\n\r\n' + PERIOD + '\r\n'),
      Buffer.from('--' + boundary + '\r\nContent-Disposition: form-data; name="file"; filename="' + path.basename(filePath) + '"\r\nContent-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet\r\n\r\n'),
      fileContent,
      Buffer.from('\r\n--' + boundary + '--\r\n')
    ]);

    var opts = {
      hostname: 'localhost',
      port: 9530,
      path: '/api/engine/import',
      method: 'POST',
      headers: {
        'Content-Type': 'multipart/form-data; boundary=' + boundary,
        'Content-Length': body.length
      }
    };

    var req = http.request(opts, function(res) {
      var data = '';
      res.on('data', function(d) { data += d; });
      res.on('end', function() {
        try {
          var json = JSON.parse(data);
          console.log(fileInfo.table + ': ' + (json.success ? 'OK' : 'FAIL') + ' rows=' + (json.row_count || '?') + ' errors=' + (json.errors ? json.errors.length : 0));
          if (json.errors && json.errors.length > 0) {
            console.log('  errors:', JSON.stringify(json.errors.slice(0,3)));
          }
          resolve({ table: fileInfo.table, status: json.success ? 'OK' : 'FAIL', result: json });
        } catch(e) {
          console.log(fileInfo.table + ': PARSE ERROR - ' + data.substring(0,200));
          resolve({ table: fileInfo.table, status: 'ERROR', reason: data.substring(0,200) });
        }
      });
    });
    req.on('error', function(e) {
      console.log(fileInfo.table + ': REQUEST ERROR - ' + e.message);
      resolve({ table: fileInfo.table, status: 'ERROR', reason: e.message });
    });
    req.write(body);
    req.end();
  });
}

(async function() {
  console.log('=== 批量导入 ' + files.length + ' 张标准表 ===\n');
  
  for (var i=0; i<files.length; i++) {
    console.log('[' + (i+1) + '/' + files.length + '] Importing ' + files[i].table + '...');
    var result = await importFile(files[i]);
    // 稍微等待一下避免压力
    await new Promise(function(r) { setTimeout(r, 500); });
  }
  
  console.log('\n=== 导入完成 ===');
})();
