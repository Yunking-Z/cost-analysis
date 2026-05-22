"""
成本分析系统 - Flask 入口
端口 9528，连接 SQL Server CostAnalysisDB
"""
from flask import Flask, render_template, jsonify, request
import pymssql
import config

app = Flask(__name__)


def get_db():
    """获取数据库连接"""
    return pymssql.connect(
        server=config.DB_CONFIG['server'],
        user=config.DB_CONFIG['user'],
        password=config.DB_CONFIG['password'],
        database=config.DB_CONFIG['database'],
        autocommit=True,
    )


# ---- 页面路由 ----

@app.route('/')
def index():
    """核心报表：项目成本列表"""
    return render_template('index.html', app_config=config.APP_CONFIG)


@app.route('/info')
def app_info():
    """供导航主页发现"""
    return jsonify({
        'name': config.APP_CONFIG['app_name'],
        'version': config.APP_CONFIG['version'],
        'port': config.APP_CONFIG['port'],
        'description': '多维成本分析看板，支持项目维度期初/本期/累计成本查询与钻取',
    })


# ---- API 路由 ----

@app.route('/api/summary')
def api_summary():
    """获取项目成本汇总列表"""
    year_month = request.args.get('year_month', '202604', type=int)
    period = request.args.get('period', '累计')

    conn = get_db()
    cur = conn.cursor()
    cur.execute("""
        SELECT m.material_code, m.material_name, m.order_amount,
               cs.material_cost_total, cs.labor_cost_total, cs.overhead_cost_total,
               cs.internal_cost, cs.external_cost, cs.total_cost
        FROM cost_summary cs
        JOIN materials m ON cs.material_code = m.material_code
        WHERE cs.year_month = %s AND cs.period_type = %s
        ORDER BY cs.total_cost DESC
    """, (year_month, period))
    rows = cur.fetchall()
    conn.close()

    result = []
    for r in rows:
        result.append({
            'code': r[0], 'name': r[1], 'order_amount': float(r[2] or 0),
            'material_cost': float(r[3] or 0), 'labor_cost': float(r[4] or 0),
            'overhead_cost': float(r[5] or 0), 'internal_cost': float(r[6] or 0),
            'external_cost': float(r[7] or 0), 'total_cost': float(r[8] or 0),
        })
    return jsonify(result)


@app.route('/api/detail/<material_code>')
def api_detail(material_code):
    """获取单个物料的三期成本明细"""
    conn = get_db()
    cur = conn.cursor()

    # Material info
    cur.execute("SELECT material_code, material_name, order_amount FROM materials WHERE material_code=%s", (material_code,))
    mat = cur.fetchone()
    if not mat:
        conn.close()
        return jsonify({'error': 'Material not found'}), 404

    # Three periods data
    cur.execute("""
        SELECT period_type, mat_subtotal, lab_subtotal, oh_subtotal,
               material_cost_total, labor_cost_total, overhead_cost_total,
               internal_cost, external_cost, total_cost,
               mat_production_order, mat_residual_order, mat_dept_residual_receipt,
               mat_service_task, mat_service_supplement, mat_after_sales_receipt,
               mat_dept_other_direct, mat_residual_return, mat_order_return,
               mat_service_return, mat_dept_return_internal, mat_dept_return_after,
               lab_internal_hours, lab_after_hours, lab_mechanical_hours, lab_electrical_hours,
               lab_direct_internal, lab_indirect_production, lab_mechanical, lab_electrical,
               lab_indirect_other, lab_outsource_direct, lab_outsource_allocated,
               lab_after_service, lab_after_outsource_direct, lab_after_outsource_allocated,
               oh_packaging, oh_depreciation, oh_energy, oh_welfare, oh_travel, oh_repair,
               oh_consumables, oh_rental, oh_office, oh_labor_insurance
        FROM cost_summary
        WHERE material_code = %s
        ORDER BY CASE period_type WHEN '期初' THEN 1 WHEN '本期' THEN 2 WHEN '累计' THEN 3 END
    """, (material_code,))
    periods = cur.fetchall()
    conn.close()

    result = {
        'code': mat[0], 'name': mat[1], 'order_amount': float(mat[2] or 0),
        'periods': {}
    }

    for p in periods:
        result['periods'][p[0]] = {
            'mat_subtotal': float(p[1] or 0), 'lab_subtotal': float(p[2] or 0),
            'oh_subtotal': float(p[3] or 0), 'material_cost': float(p[4] or 0),
            'labor_cost': float(p[5] or 0), 'overhead_cost': float(p[6] or 0),
            'internal_cost': float(p[7] or 0), 'external_cost': float(p[8] or 0),
            'total_cost': float(p[9] or 0),
            'mat_details': {
                '生产工单领料': float(p[10] or 0), '残项工单领料': float(p[11] or 0),
                '部门领料-残项': float(p[12] or 0), '客服任务单': float(p[13] or 0),
                '客服补料工单': float(p[14] or 0), '售后领料': float(p[15] or 0),
                '部门领料-其他': float(p[16] or 0), '残项工单退料': float(p[17] or 0),
                '工单退料': float(p[18] or 0), '客服退料': float(p[19] or 0),
                '部门退料-厂内': float(p[20] or 0), '部门退料-售后': float(p[21] or 0),
            },
            'lab_details': {
                '厂内工时': float(p[22] or 0), '售后工时': float(p[23] or 0),
                '机械工时': float(p[24] or 0), '电气工时': float(p[25] or 0),
                '厂内直接人工': float(p[26] or 0), '厂内间接人工': float(p[27] or 0),
                '机械人工': float(p[28] or 0), '电气人工': float(p[29] or 0),
                '间接人工其他': float(p[30] or 0), '外协直接归集': float(p[31] or 0),
                '外协分摊': float(p[32] or 0), '售后人工': float(p[33] or 0),
                '售后外协直接': float(p[34] or 0), '售后外协分摊': float(p[35] or 0),
            },
            'oh_details': {
                '包装': float(p[36] or 0), '折旧': float(p[37] or 0),
                '动力': float(p[38] or 0), '福利费': float(p[39] or 0),
                '差旅费': float(p[40] or 0), '修理费': float(p[41] or 0),
                '物料消耗': float(p[42] or 0), '租赁费': float(p[43] or 0),
                '办公费': float(p[44] or 0), '劳保费': float(p[45] or 0),
            },
        }

    return jsonify(result)


@app.route('/api/stats')
def api_stats():
    """全局统计"""
    conn = get_db()
    cur = conn.cursor()
    cur.execute("""
        SELECT period_type, SUM(material_cost_total), SUM(labor_cost_total),
               SUM(overhead_cost_total), SUM(internal_cost), SUM(external_cost),
               SUM(total_cost), COUNT(*)
        FROM cost_summary WHERE year_month = 202604
        GROUP BY period_type ORDER BY period_type
    """)
    rows = cur.fetchall()
    conn.close()

    result = {}
    for r in rows:
        result[r[0]] = {
            'material': float(r[1] or 0), 'labor': float(r[2] or 0),
            'overhead': float(r[3] or 0), 'internal': float(r[4] or 0),
            'external': float(r[5] or 0), 'total': float(r[6] or 0),
            'count': r[7],
        }
    return jsonify(result)


if __name__ == '__main__':
    print(f"成本分析系统 {config.APP_CONFIG['version']} 启动中...")
    print(f"数据库: {config.DB_CONFIG['server']}/{config.DB_CONFIG['database']}")
    print(f"访问: http://localhost:{config.APP_CONFIG['port']}")
    app.run(
        host=config.APP_CONFIG['host'],
        port=config.APP_CONFIG['port'],
        debug=config.APP_CONFIG['debug'],
    )
