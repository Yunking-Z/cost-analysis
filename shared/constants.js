// Shared constants: INTERMEDIATE_COLUMNS & INTERMEDIATE_TABLE

const INTERMEDIATE_COLUMNS = {
    mfg: {
        label: '生产中心',
        groups: [
            { id: 'mat', label: '材料成本', columns: [
                { key: 'mat_prod_issue', label: '生产工单领料' },
                { key: 'mat_prod_residual_issue', label: '生产残项工单领料' },
                { key: 'mat_prod_supply_issue', label: '生产补料工单' },
                { key: 'mat_prod_other_residual', label: '其他出库-残项领料单…' },
                { key: 'mat_prod_return', label: '生产工单退料' },
                { key: 'mat_prod_residual_return', label: '生产残项工单退料' },
                { key: 'mat_prod_supply_return', label: '生产补料工单退料' },
                { key: 'mat_mfg_dept_return', label: '厂内部门退料' },
            ]},
            { id: 'lab', label: '人工成本', columns: [
                { key: 'lab_prod_hours', label: '厂内生产工时', type: 'hours' },
                { key: 'lab_prod_direct', label: '厂内生产直接人工' },
                { key: 'lab_prod_indirect', label: '厂内生产间接人工' },
                { key: 'lab_prod_other_indirect', label: '厂内其他部门间接人工' },
                { key: 'lab_prod_outsource_direct', label: '厂内生产外协/直接归集' },
                { key: 'lab_prod_outsource_alloc', label: '厂内生产外协-分摊' },
                { key: 'lab_prod_outsource_pick', label: '厂内生产外协领料' },
                { key: 'lab_prod_outsource_pick_alloc', label: '厂内生产外协领料分摊' },
            ]},
            { id: 'oh', label: '制造费用', columns: [
                { key: 'oh_prod_packaging', label: '包装' },
                { key: 'oh_prod_packaging_alloc', label: '包装-分摊' },
                { key: 'oh_prod_depreciation', label: '折旧' },
                { key: 'oh_prod_power', label: '动力' },
                { key: 'oh_prod_welfare', label: '厂内福利费' },
                { key: 'oh_prod_travel_direct', label: '厂内差旅-直接归集' },
                { key: 'oh_prod_travel_alloc', label: '厂内差旅费分摊' },
                { key: 'oh_prod_repair_direct', label: '厂内修理-直接归集' },
                { key: 'oh_prod_repair', label: '厂内修理费' },
                { key: 'oh_prod_material_consumption', label: '厂内物料消耗（无项目号）' },
                { key: 'oh_prod_rental', label: '厂内租赁费' },
                { key: 'oh_prod_office', label: '厂内办公费' },
                { key: 'oh_prod_labor_protection', label: '厂内劳保费' },
                { key: 'oh_prod_other', label: '厂内-其他' },
                { key: 'oh_prod_transport_direct', label: '运输费直接归集' },
                { key: 'oh_prod_transport_alloc', label: '运输费-分摊' },
            ]},
        ]
    },
    sales: {
        label: '售后中心',
        groups: [
            { id: 'mat', label: '材料成本', columns: [
                { key: 'mat_cs_task', label: '客服任务单' },
                { key: 'mat_cs_supply', label: '客服补料工单' },
                { key: 'mat_as_issue', label: '其他出库-售后领料' },
                { key: 'mat_as_dept_issue', label: '售后部门领料-其他出库…' },
                { key: 'mat_cs_task_return', label: '客服任务单退料' },
                { key: 'mat_cs_supply_return', label: '客服补料工单退料' },
                { key: 'mat_cs_dept_return', label: '客服部门退料-售后' },
                { key: 'mat_mfg_dept_return', label: '厂内部门退料' },
            ]},
            { id: 'lab', label: '人工成本', columns: [
                { key: 'lab_as_hours', label: '售后工时', type: 'hours' },
                { key: 'lab_as_labor', label: '售后人工' },
                { key: 'lab_as_outsource_direct', label: '售后外协-直接归集' },
                { key: 'lab_as_outsource_alloc', label: '售后外协-分摊' },
                { key: 'lab_as_outsource_pick', label: '售后外协领料' },
                { key: 'lab_as_outsource_pick_alloc', label: '售后外协领料分摊' },
            ]},
            { id: 'oh', label: '制造费用', columns: [
                { key: 'oh_as_welfare', label: '售后福利' },
                { key: 'oh_as_travel_direct', label: '售后差旅直接归集' },
                { key: 'oh_as_travel_alloc', label: '售后差旅-分摊' },
                { key: 'oh_as_repair_direct', label: '售后修理费直接归集' },
                { key: 'oh_as_repair_alloc', label: '售后修理费分摊' },
                { key: 'oh_as_rental', label: '售后租赁' },
                { key: 'oh_as_office', label: '售后办公费' },
                { key: 'oh_as_express', label: '售后快递费' },
                { key: 'oh_as_labor_protection', label: '售后劳保' },
                { key: 'oh_as_tech_service', label: '售后技术服务' },
                { key: 'oh_as_other', label: '售后其他' },
            ]},
        ]
    },
    rd: {
        label: '研发中心',
        groups: [
            { id: 'mat', label: '材料成本', columns: [
                { key: 'mat_rd_dept_issue', label: '研发部门领料-其他出库-其他直接到线号' },
                { key: 'mat_rd_return', label: '研发部门-其他直接到线号退料' },
                { key: 'mat_mfg_dept_return', label: '厂内部门退料' },
            ]},
            { id: 'lab', label: '人工成本', columns: [
                { key: 'lab_rd_mech_hours', label: '机械工时', type: 'hours' },
                { key: 'lab_rd_elec_hours', label: '电气工时', type: 'hours' },
                { key: 'lab_rd_mech_labor', label: '机械人工' },
                { key: 'lab_rd_elec_labor', label: '电气人工' },
                { key: 'lab_rd_mech_outsource', label: '研发外协机械' },
                { key: 'lab_rd_mech_outsource_alloc', label: '研发外协机械分摊' },
                { key: 'lab_rd_mech_outsource_pick', label: '研发外协机械领料' },
                { key: 'lab_rd_mech_outsource_pick_alloc', label: '研发外协机械领料分摊' },
                { key: 'lab_rd_elec_outsource', label: '研发外协电气' },
                { key: 'lab_rd_elec_outsource_alloc', label: '研发外协电气分摊' },
                { key: 'lab_rd_elec_outsource_pick', label: '研发外协电气领料' },
                { key: 'lab_rd_elec_outsource_pick_alloc', label: '研发外协电气领料分摊' },
            ]},
            { id: 'oh', label: '制造费用', columns: [
                { key: 'oh_rd_mech_welfare', label: '机械福利费' },
                { key: 'oh_rd_elec_welfare', label: '电气福利费' },
                { key: 'oh_rd_mech_travel_direct', label: '机械差旅费直接归集' },
                { key: 'oh_rd_elec_travel_direct', label: '电气差旅费直接归集' },
                { key: 'oh_rd_mech_travel_alloc', label: '机械差旅费分摊' },
                { key: 'oh_rd_elec_travel_alloc', label: '电气差旅费分摊' },
                { key: 'oh_rd_mech_rental', label: '机械租赁费' },
                { key: 'oh_rd_elec_rental', label: '电气租赁费' },
                { key: 'oh_rd_mech_tech_service_direct', label: '机械技术服务费直接归集' },
                { key: 'oh_rd_mech_tech_service', label: '机械技术服务费' },
                { key: 'oh_rd_elec_tech_service_direct', label: '电气技术服务费直接归集' },
                { key: 'oh_rd_elec_tech_service', label: '电气技术服务费' },
            ]},
        ]
    }
};

const INTERMEDIATE_TABLE = { mfg: 'intermediate_mfg', sales: 'intermediate_sales', rd: 'intermediate_rd' };

module.exports = { INTERMEDIATE_COLUMNS, INTERMEDIATE_TABLE };
