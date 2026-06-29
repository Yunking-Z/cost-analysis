-- ============================================================
-- DDL: sys_users / sys_user_permissions / sys_operation_log
-- Version: V0.192
-- Date: 2026-06-13
-- Description: User management, per-user permission overrides,
--              operation audit log
-- ============================================================

-- 1. User table
IF NOT EXISTS (SELECT * FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME = 'sys_users')
BEGIN
    CREATE TABLE sys_users (
        id              INT IDENTITY(1,1) PRIMARY KEY,
        username        NVARCHAR(50) UNIQUE NOT NULL,
        password_hash   NVARCHAR(256) NOT NULL,
        display_name    NVARCHAR(50),
        role            NVARCHAR(20) DEFAULT 'viewer',
        is_active       BIT DEFAULT 1,
        session_timeout INT DEFAULT 30,          -- minutes, 0 = never timeout
        must_change_pwd BIT DEFAULT 1,
        last_login      DATETIME,
        created_at      DATETIME DEFAULT GETDATE(),
        created_by      NVARCHAR(50)
    );
    PRINT 'Table sys_users created.';
END
ELSE
BEGIN
    PRINT 'Table sys_users already exists, skipping.';
END
GO

-- 2. Per-user permission overrides
IF NOT EXISTS (SELECT * FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME = 'sys_user_permissions')
BEGIN
    CREATE TABLE sys_user_permissions (
        user_id     INT NOT NULL,
        page_route  NVARCHAR(100) NOT NULL,
        access      BIT DEFAULT 1,
        PRIMARY KEY (user_id, page_route),
        FOREIGN KEY (user_id) REFERENCES sys_users(id) ON DELETE CASCADE
    );
    PRINT 'Table sys_user_permissions created.';
END
ELSE
BEGIN
    PRINT 'Table sys_user_permissions already exists, skipping.';
END
GO

-- 3. Operation audit log
IF NOT EXISTS (SELECT * FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME = 'sys_operation_log')
BEGIN
    CREATE TABLE sys_operation_log (
        id          INT IDENTITY(1,1) PRIMARY KEY,
        username    NVARCHAR(50),
        action      NVARCHAR(200),
        target      NVARCHAR(200),
        ip          NVARCHAR(50),
        created_at  DATETIME DEFAULT GETDATE()
    );
    CREATE INDEX idx_oplog_created_at ON sys_operation_log(created_at DESC);
    PRINT 'Table sys_operation_log created.';
END
ELSE
BEGIN
    PRINT 'Table sys_operation_log already exists, skipping.';
END
GO

-- 4. Insert default admin user (password: A12345)
-- bcrypt hash of 'A12345'
IF NOT EXISTS (SELECT 1 FROM sys_users WHERE username = 'admin')
BEGIN
    INSERT INTO sys_users (username, password_hash, display_name, role, is_active, session_timeout, must_change_pwd, created_by)
    VALUES (N'admin', N'$2b$10$KBzwH9EP0xpfYnAiXC75BOQT9sXSoigWCwuxx1pvt.wq.VA/hCHNC', N'系统管理员', N'admin', 1, 0, 0, N'system');
    PRINT 'Default admin user created (password: A12345).';
END
ELSE
BEGIN
    PRINT 'Admin user already exists, skipping.';
END
GO

PRINT 'DDL 02_create_sys_users.sql completed.';
