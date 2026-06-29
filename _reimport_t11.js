var fs = require('fs');
var http = require('http');
var path = require('path');

var filePath = 'C:/Users/PC/Desktop/成本分析系统/数据模板/标准表/标准表/11-外协费用表.xlsx';
var fileContent = fs.readFileSync(filePath);
var boundary = '----Reimport' + Date.now();

var body = Buffer.concat([
  Buffer.from('--' + boundary + '\r\nContent-Disposition: form-data; name="table_name"\r\n\r\nstandard_outsourcing_cost\r\n'),
  Buffer.from('--' + boundary + '\r\nContent-Disposition: form-data; name="period"\r\n\r\n202604\r\n'),
  Buffer.from('--' + boundary + '\r\nContent-Disposition: form-data; name="file"; filename="11-外协费用表.xlsx"\r\nContent-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet\r\n\r\n'),
  fileContent,
  Buffer.from('\r\n--' + boundary + '--\r\n')
]);

var req = http.request({
  hostname: 'localhost', port: 9530,
  path: '/api/engine/import', method: 'POST',
  headers: { 'Content-Type': 'multipart/form-data; boundary=' + boundary, 'Content-Length': body.length }
}, function(res) {
  var data = '';
  res.on('data', function(d) { data += d; });
  res.on('end', function() {
    try {
      var json = JSON.parse(data);
      console.log('Status:', json.success ? 'OK' : 'FAIL');
      console.log('Row count:', json.row_count);
      console.log('Errors:', json.errors ? json.errors.length : 0);
      console.log('Cleanup report:', JSON.stringify(json.column_cleanup || json.cleanup, null, 2));
    } catch(e) {
      console.log('Response:', data.substring(0, 500));
    }
  });
});
req.on('error', function(e) { console.log('Error:', e.message); });
req.write(body);
req.end();
