#!/usr/bin/env python3
"""成本分析系统备份脚本 - 使用 Python 处理中文路径排除"""
import tarfile, os, sys

SRC = os.path.dirname(os.path.abspath(__file__))

# === 排除规则 ===
EXCLUDE_DIRS = {
    ".git", "node_modules", "backups", "logs", "uploads",
    "数据模板", "data", "reports", "__pycache__",
    ".workbuddy", ".playwright-cli"
}
ALWAYS_INCLUDE_DIRS = {"templates", "static", "engine", "ddl", "docs"}
EXCLUDE_EXT = {".xlsx", ".pdf", ".html", ".csv"}
EXCLUDE_PREFIX = ("_", ".tmp_")
EXCLUDE_NAMES = {"server.log", "server.js.bak", "package-lock.json"}

def is_protected(rel_path):
    parts = rel_path.replace("\\", "/").split("/")
    return parts[0] in ALWAYS_INCLUDE_DIRS if len(parts) > 1 else False

def create_backup():
    from datetime import date
    today = date.today().strftime("%Y%m%d")
    fname = f"成本分析系统_backup_{today}.tar.gz"
    DST = os.path.join(SRC, "backups", fname)
    
    if os.path.exists(DST):
        os.remove(DST)
    
    count = total = 0
    with tarfile.open(DST, "w:gz") as tar:
        for root, dirs, files in os.walk(SRC):
            dirs[:] = [d for d in dirs if d not in EXCLUDE_DIRS]
            for f in files:
                fpath = os.path.join(root, f)
                rel = os.path.relpath(fpath, SRC)
                if is_protected(rel):
                    pass
                else:
                    if f in EXCLUDE_NAMES: continue
                    _, ext = os.path.splitext(f)
                    if ext.lower() in EXCLUDE_EXT: continue
                    if f.startswith(EXCLUDE_PREFIX): continue
                    if ".bak" in f: continue
                tar.add(fpath, arcname=rel)
                total += os.path.getsize(fpath)
                count += 1
    
    size = os.path.getsize(DST) / 1024
    print(f"Backup: {fname}")
    print(f"Files: {count}, {total/1024/1024:.1f}MB uncompressed -> {size:.0f}KB")
    return DST

if __name__ == "__main__":
    create_backup()
