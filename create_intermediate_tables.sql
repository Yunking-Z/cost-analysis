-- Auto-generated from shared/constants.js INTERMEDIATE_COLUMNS
-- DO NOT EDIT MANUALLY — run scripts/sync-column-defs.js to regenerate

IF OBJECT_ID('intermediate_mfg', 'U') IS NOT NULL DROP TABLE intermediate_mfg;
CREATE TABLE intermediate_mfg (
    id              INT IDENTITY(1,1) PRIMARY KEY,
    period          VARCHAR(6)  NOT NULL,
    material_code   VARCHAR(50) NOT NULL,

    -- 材料成本 (8项)
    mat_prod_issue                 DECIMAL(18,2) NULL DEFAULT 0,  -- 生产工单领料
    mat_prod_residual_issue        DECIMAL(18,2) NULL DEFAULT 0,  -- 生产残项工单领料
    mat_prod_supply_issue          DECIMAL(18,2) NULL DEFAULT 0,  -- 生产补料工单
    mat_prod_other_residual        DECIMAL(18,2) NULL DEFAULT 0,  -- 其他出库-残项领料单…
    mat_prod_return                DECIMAL(18,2) NULL DEFAULT 0,  -- 生产工单退料
    mat_prod_residual_return       DECIMAL(18,2) NULL DEFAULT 0,  -- 生产残项工单退料
    mat_prod_supply_return         DECIMAL(18,2) NULL DEFAULT 0,  -- 生产补料工单退料
    mat_mfg_dept_return            DECIMAL(18,2) NULL DEFAULT 0,  -- 厂内部门退料
    mat_subtotal                   DECIMAL(18,2) NULL,

    -- 人工成本 (8项)
    lab_prod_hours                 DECIMAL(18,2) NULL DEFAULT 0,  -- 厂内生产工时
    lab_prod_direct                DECIMAL(18,2) NULL DEFAULT 0,  -- 厂内生产直接人工
    lab_prod_indirect              DECIMAL(18,2) NULL DEFAULT 0,  -- 厂内生产间接人工
    lab_prod_other_indirect        DECIMAL(18,2) NULL DEFAULT 0,  -- 厂内其他部门间接人工
    lab_prod_outsource_direct      DECIMAL(18,2) NULL DEFAULT 0,  -- 厂内生产外协/直接归集
    lab_prod_outsource_alloc       DECIMAL(18,2) NULL DEFAULT 0,  -- 厂内生产外协-分摊
    lab_prod_outsource_pick        DECIMAL(18,2) NULL DEFAULT 0,  -- 厂内生产外协领料
    lab_prod_outsource_pick_alloc  DECIMAL(18,2) NULL DEFAULT 0,  -- 厂内生产外协领料分摊
    lab_subtotal                   DECIMAL(18,2) NULL,

    -- 制造费用 (16项)
    oh_prod_packaging              DECIMAL(18,2) NULL DEFAULT 0,  -- 包装
    oh_prod_packaging_alloc        DECIMAL(18,2) NULL DEFAULT 0,  -- 包装-分摊
    oh_prod_depreciation           DECIMAL(18,2) NULL DEFAULT 0,  -- 折旧
    oh_prod_power                  DECIMAL(18,2) NULL DEFAULT 0,  -- 动力
    oh_prod_welfare                DECIMAL(18,2) NULL DEFAULT 0,  -- 厂内福利费
    oh_prod_travel_direct          DECIMAL(18,2) NULL DEFAULT 0,  -- 厂内差旅-直接归集
    oh_prod_travel_alloc           DECIMAL(18,2) NULL DEFAULT 0,  -- 厂内差旅费分摊
    oh_prod_repair_direct          DECIMAL(18,2) NULL DEFAULT 0,  -- 厂内修理-直接归集
    oh_prod_repair                 DECIMAL(18,2) NULL DEFAULT 0,  -- 厂内修理费
    oh_prod_material_consumption   DECIMAL(18,2) NULL DEFAULT 0,  -- 厂内物料消耗（无项目号）
    oh_prod_rental                 DECIMAL(18,2) NULL DEFAULT 0,  -- 厂内租赁费
    oh_prod_office                 DECIMAL(18,2) NULL DEFAULT 0,  -- 厂内办公费
    oh_prod_labor_protection       DECIMAL(18,2) NULL DEFAULT 0,  -- 厂内劳保费
    oh_prod_other                  DECIMAL(18,2) NULL DEFAULT 0,  -- 厂内-其他
    oh_prod_transport_direct       DECIMAL(18,2) NULL DEFAULT 0,  -- 运输费直接归集
    oh_prod_transport_alloc        DECIMAL(18,2) NULL DEFAULT 0,  -- 运输费-分摊
    oh_subtotal                    DECIMAL(18,2) NULL,

    -- ===== 审计字段 =====
    created_at      DATETIME       DEFAULT GETDATE(),
    updated_at      DATETIME       DEFAULT GETDATE(),
    created_by      VARCHAR(50)   NULL,
    source          VARCHAR(20)    DEFAULT 'engine',
    remark          NVARCHAR(500) NULL,

    CONSTRAINT UQ_intermediate_mfg_period_material UNIQUE (period, material_code)
);
CREATE INDEX IX_intermediate_mfg_period ON intermediate_mfg(period);
CREATE INDEX IX_intermediate_mfg_material ON intermediate_mfg(material_code);
GO

IF OBJECT_ID('intermediate_sales', 'U') IS NOT NULL DROP TABLE intermediate_sales;
CREATE TABLE intermediate_sales (
    id              INT IDENTITY(1,1) PRIMARY KEY,
    period          VARCHAR(6)  NOT NULL,
    material_code   VARCHAR(50) NOT NULL,

    -- 材料成本 (8项)
    mat_cs_task                    DECIMAL(18,2) NULL DEFAULT 0,  -- 客服任务单
    mat_cs_supply                  DECIMAL(18,2) NULL DEFAULT 0,  -- 客服补料工单
    mat_as_issue                   DECIMAL(18,2) NULL DEFAULT 0,  -- 其他出库-售后领料
    mat_as_dept_issue              DECIMAL(18,2) NULL DEFAULT 0,  -- 售后部门领料-其他出库…
    mat_cs_task_return             DECIMAL(18,2) NULL DEFAULT 0,  -- 客服任务单退料
    mat_cs_supply_return           DECIMAL(18,2) NULL DEFAULT 0,  -- 客服补料工单退料
    mat_cs_dept_return             DECIMAL(18,2) NULL DEFAULT 0,  -- 客服部门退料-售后
    mat_mfg_dept_return            DECIMAL(18,2) NULL DEFAULT 0,  -- 厂内部门退料
    mat_subtotal                   DECIMAL(18,2) NULL,

    -- 人工成本 (6项)
    lab_as_hours                   DECIMAL(18,2) NULL DEFAULT 0,  -- 售后工时
    lab_as_labor                   DECIMAL(18,2) NULL DEFAULT 0,  -- 售后人工
    lab_as_outsource_direct        DECIMAL(18,2) NULL DEFAULT 0,  -- 售后外协-直接归集
    lab_as_outsource_alloc         DECIMAL(18,2) NULL DEFAULT 0,  -- 售后外协-分摊
    lab_as_outsource_pick          DECIMAL(18,2) NULL DEFAULT 0,  -- 售后外协领料
    lab_as_outsource_pick_alloc    DECIMAL(18,2) NULL DEFAULT 0,  -- 售后外协领料分摊
    lab_subtotal                   DECIMAL(18,2) NULL,

    -- 制造费用 (11项)
    oh_as_welfare                  DECIMAL(18,2) NULL DEFAULT 0,  -- 售后福利
    oh_as_travel_direct            DECIMAL(18,2) NULL DEFAULT 0,  -- 售后差旅直接归集
    oh_as_travel_alloc             DECIMAL(18,2) NULL DEFAULT 0,  -- 售后差旅-分摊
    oh_as_repair_direct            DECIMAL(18,2) NULL DEFAULT 0,  -- 售后修理费直接归集
    oh_as_repair_alloc             DECIMAL(18,2) NULL DEFAULT 0,  -- 售后修理费分摊
    oh_as_rental                   DECIMAL(18,2) NULL DEFAULT 0,  -- 售后租赁
    oh_as_office                   DECIMAL(18,2) NULL DEFAULT 0,  -- 售后办公费
    oh_as_express                  DECIMAL(18,2) NULL DEFAULT 0,  -- 售后快递费
    oh_as_labor_protection         DECIMAL(18,2) NULL DEFAULT 0,  -- 售后劳保
    oh_as_tech_service             DECIMAL(18,2) NULL DEFAULT 0,  -- 售后技术服务
    oh_as_other                    DECIMAL(18,2) NULL DEFAULT 0,  -- 售后其他
    oh_subtotal                    DECIMAL(18,2) NULL,

    -- ===== 审计字段 =====
    created_at      DATETIME       DEFAULT GETDATE(),
    updated_at      DATETIME       DEFAULT GETDATE(),
    created_by      VARCHAR(50)   NULL,
    source          VARCHAR(20)    DEFAULT 'engine',
    remark          NVARCHAR(500) NULL,

    CONSTRAINT UQ_intermediate_sales_period_material UNIQUE (period, material_code)
);
CREATE INDEX IX_intermediate_sales_period ON intermediate_sales(period);
CREATE INDEX IX_intermediate_sales_material ON intermediate_sales(material_code);
GO

IF OBJECT_ID('intermediate_rd', 'U') IS NOT NULL DROP TABLE intermediate_rd;
CREATE TABLE intermediate_rd (
    id              INT IDENTITY(1,1) PRIMARY KEY,
    period          VARCHAR(6)  NOT NULL,
    material_code   VARCHAR(50) NOT NULL,

    -- 材料成本 (3项)
    mat_rd_dept_issue              DECIMAL(18,2) NULL DEFAULT 0,  -- 研发部门领料-其他出库-其他直接到线号
    mat_rd_return                  DECIMAL(18,2) NULL DEFAULT 0,  -- 研发部门-其他直接到线号退料
    mat_mfg_dept_return            DECIMAL(18,2) NULL DEFAULT 0,  -- 厂内部门退料
    mat_subtotal                   DECIMAL(18,2) NULL,

    -- 人工成本 (12项)
    lab_rd_mech_hours              DECIMAL(18,2) NULL DEFAULT 0,  -- 机械工时
    lab_rd_elec_hours              DECIMAL(18,2) NULL DEFAULT 0,  -- 电气工时
    lab_rd_mech_labor              DECIMAL(18,2) NULL DEFAULT 0,  -- 机械人工
    lab_rd_elec_labor              DECIMAL(18,2) NULL DEFAULT 0,  -- 电气人工
    lab_rd_mech_outsource          DECIMAL(18,2) NULL DEFAULT 0,  -- 研发外协机械
    lab_rd_mech_outsource_alloc    DECIMAL(18,2) NULL DEFAULT 0,  -- 研发外协机械分摊
    lab_rd_mech_outsource_pick     DECIMAL(18,2) NULL DEFAULT 0,  -- 研发外协机械领料
    lab_rd_mech_outsource_pick_alloc DECIMAL(18,2) NULL DEFAULT 0,  -- 研发外协机械领料分摊
    lab_rd_elec_outsource          DECIMAL(18,2) NULL DEFAULT 0,  -- 研发外协电气
    lab_rd_elec_outsource_alloc    DECIMAL(18,2) NULL DEFAULT 0,  -- 研发外协电气分摊
    lab_rd_elec_outsource_pick     DECIMAL(18,2) NULL DEFAULT 0,  -- 研发外协电气领料
    lab_rd_elec_outsource_pick_alloc DECIMAL(18,2) NULL DEFAULT 0,  -- 研发外协电气领料分摊
    lab_subtotal                   DECIMAL(18,2) NULL,

    -- 制造费用 (12项)
    oh_rd_mech_welfare             DECIMAL(18,2) NULL DEFAULT 0,  -- 机械福利费
    oh_rd_elec_welfare             DECIMAL(18,2) NULL DEFAULT 0,  -- 电气福利费
    oh_rd_mech_travel_direct       DECIMAL(18,2) NULL DEFAULT 0,  -- 机械差旅费直接归集
    oh_rd_elec_travel_direct       DECIMAL(18,2) NULL DEFAULT 0,  -- 电气差旅费直接归集
    oh_rd_mech_travel_alloc        DECIMAL(18,2) NULL DEFAULT 0,  -- 机械差旅费分摊
    oh_rd_elec_travel_alloc        DECIMAL(18,2) NULL DEFAULT 0,  -- 电气差旅费分摊
    oh_rd_mech_rental              DECIMAL(18,2) NULL DEFAULT 0,  -- 机械租赁费
    oh_rd_elec_rental              DECIMAL(18,2) NULL DEFAULT 0,  -- 电气租赁费
    oh_rd_mech_tech_service_direct DECIMAL(18,2) NULL DEFAULT 0,  -- 机械技术服务费直接归集
    oh_rd_mech_tech_service        DECIMAL(18,2) NULL DEFAULT 0,  -- 机械技术服务费
    oh_rd_elec_tech_service_direct DECIMAL(18,2) NULL DEFAULT 0,  -- 电气技术服务费直接归集
    oh_rd_elec_tech_service        DECIMAL(18,2) NULL DEFAULT 0,  -- 电气技术服务费
    oh_subtotal                    DECIMAL(18,2) NULL,

    -- ===== 审计字段 =====
    created_at      DATETIME       DEFAULT GETDATE(),
    updated_at      DATETIME       DEFAULT GETDATE(),
    created_by      VARCHAR(50)   NULL,
    source          VARCHAR(20)    DEFAULT 'engine',
    remark          NVARCHAR(500) NULL,

    CONSTRAINT UQ_intermediate_rd_period_material UNIQUE (period, material_code)
);
CREATE INDEX IX_intermediate_rd_period ON intermediate_rd(period);
CREATE INDEX IX_intermediate_rd_material ON intermediate_rd(material_code);
GO

