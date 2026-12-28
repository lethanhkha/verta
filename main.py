import os
import sys
import threading
import time
import webbrowser
from pathlib import Path

import uvicorn

# Cổng & host khởi chạy mặc định (đã đổi sang 8088 để tránh xung đột cổng 8000)
HOST = os.environ.get("HOST", "127.0.0.1")
PORT = int(os.environ.get("CONVERTER_PORT", os.environ.get("PORT", 8088)))
NO_BROWSER = os.environ.get("NO_BROWSER", "0").lower() in ("1", "true", "yes")

# Đảm bảo đường dẫn thư mục gốc có trong sys.path
BASE_DIR = Path(__file__).resolve().parent
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))


def open_browser():
    """Mở trình duyệt tự động sau khi server khởi động xong."""
    time.sleep(1.5)
    url = f"http://127.0.0.1:{PORT}"
    print(f"\n[+] Dang mo trinh duyet tai: {url}")
    webbrowser.open(url)


def main():
    print("=" * 60)
    print("   FILE CONVERTER TOOL - Chuyen doi file ca nhan")
    print("   Word & Google Docs to PNG | WebP to PNG | TXT to Word | Split & Unlock PDF")
    print("=" * 60)
    print(f"[*] Server dang khoi chay tai http://{HOST}:{PORT} ...")
    print("[*] Nhan Ctrl + C de dung server bat cu luc nao.\n")

    if not NO_BROWSER:
        # Mở trình duyệt ở luồng riêng (chỉ khi chạy local)
        threading.Thread(target=open_browser, daemon=True).start()

    # Khởi chạy server FastAPI bằng Uvicorn
    uvicorn.run("web.app:app", host=HOST, port=PORT, log_level="info")


if __name__ == "__main__":
    main()
