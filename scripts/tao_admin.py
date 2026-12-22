#!/usr/bin/env python3
# Tao tai khoan admin cho DATAHUB.
# Mat khau duoc bam mot chieu bang scrypt (Node.js crypto.scryptSync ben server dung
# cung tham so mac dinh: N=16384, r=8, p=1, khoa 64 byte, muoi ngau nhien 16 byte hex).
# Dinh dang luu trong DB: "<muoi_hex>:<hash_hex>" — khop voi server/auth.ts.
# Bam mot chieu: khong ai dich nguoc ra mat khau goc duoc.
#
# Cach dung:
#   1. Cai thu vien:  pip install "psycopg[binary]"
#   2. Chay:          python scripts/tao_admin.py
#   Script doc DATABASE_URL tu file .env o thu muc goc du an (hoac bien moi truong).

import getpass
import hashlib
import os
import secrets
import sys
from pathlib import Path


def doc_env() -> dict:
    env = {}
    goc = Path(__file__).resolve().parent.parent
    tep = goc / ".env"
    if tep.exists():
        for dong in tep.read_text(encoding="utf-8").splitlines():
            dong = dong.strip()
            if not dong or dong.startswith("#") or "=" not in dong:
                continue
            khoa, gia_tri = dong.split("=", 1)
            env[khoa.strip()] = gia_tri.strip().strip('"').strip("'")
    env.update({k: v for k, v in os.environ.items() if k in env or k == "DATABASE_URL"})
    return env


def bam_mat_khau(mat_khau: str) -> str:
    muoi = secrets.token_hex(16)  # 16 byte ngau nhien, dang hex (giong server)
    khoa = hashlib.scrypt(
        mat_khau.encode("utf-8"),
        salt=muoi.encode("utf-8"),  # server truyen muoi dang chuoi hex
        n=16384,
        r=8,
        p=1,
        dklen=64,
        maxmem=64 * 1024 * 1024,
    )
    return f"{muoi}:{khoa.hex()}"


def main() -> int:
    env = doc_env()
    url = env.get("DATABASE_URL", "").strip()
    if not url:
        print("Thieu DATABASE_URL. Hay tao file .env tu .env.example truoc.")
        return 1

    try:
        import psycopg
    except ImportError:
        print('Chua co thu vien psycopg. Chay: pip install "psycopg[binary]"')
        return 1

    print("=== Tao tai khoan admin DATAHUB ===")
    ho_ten = input("Ho va ten admin: ").strip()
    email = input("Email dang nhap: ").strip().lower()
    if not ho_ten or "@" not in email:
        print("Ho ten va email hop le la bat buoc.")
        return 1

    mat_khau = getpass.getpass("Mat khau (khong hien khi go): ")
    if len(mat_khau) < 8:
        print("Mat khau phai tu 8 ky tu tro len.")
        return 1
    nhap_lai = getpass.getpass("Nhap lai mat khau: ")
    if mat_khau != nhap_lai:
        print("Hai lan nhap mat khau khong khop.")
        return 1

    hash_luu = bam_mat_khau(mat_khau)

    print("Dang ket noi PostgreSQL...", flush=True)
    try:
        ket_noi = psycopg.connect(url, connect_timeout=10)
    except Exception as loi:
        print(f"Khong ket noi duoc PostgreSQL: {loi}")
        print("Kiem tra: PostgreSQL da chay chua, database 'datahub' da tao chua, mat khau trong DATABASE_URL dung chua.")
        return 1
    with ket_noi:
        with ket_noi.cursor() as con_tro:
            con_tro.execute("SELECT id FROM users WHERE lower(email) = %s", (email,))
            da_co = con_tro.fetchone()
            if da_co:
                # Chay lai script = dat lai mat khau admin (khong tao trung).
                con_tro.execute(
                    """UPDATE users SET full_name = %s, password_hash = %s,
                       role = 'admin', is_active = 1 WHERE id = %s RETURNING id""",
                    (ho_ten, hash_luu, da_co[0]),
                )
            else:
                con_tro.execute(
                    """INSERT INTO users (full_name, email, password_hash, role, student_code, avatar_url, is_active)
                       VALUES (%s, %s, %s, 'admin', '', '', 1) RETURNING id""",
                    (ho_ten, email, hash_luu),
                )
            admin_id = con_tro.fetchone()[0]
        ket_noi.commit()

    print(f"Da tao admin id={admin_id}, email={email}. Mat khau chi luu dang bam mot chieu.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
