import json
import re
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass, field
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import pymupdf


@dataclass
class GoogleDocTabResult:
    """Kết quả chuyển đổi của một tab cụ thể."""
    tab_id: str
    tab_title: str
    folder_name: str
    output_files: List[Path] = field(default_factory=list)
    page_count: int = 0
    error: Optional[str] = None


@dataclass
class GoogleDocConversionResult:
    """Kết quả tổng thể khi chuyển đổi một link Google Docs."""
    success: bool
    doc_id: str = ""
    doc_title: str = ""
    is_single_tab: bool = False
    tab_results: List[GoogleDocTabResult] = field(default_factory=list)
    all_output_files: List[Path] = field(default_factory=list)
    # Danh sách các cặp (file_path_tuyệt_đối, tên_tương_đối_trong_zip)
    relative_archive_files: List[Tuple[Path, str]] = field(default_factory=list)
    total_pages: int = 0
    message: str = ""
    error: Optional[str] = None


def sanitize_folder_name(name: str) -> str:
    """
    Chuẩn hóa tên thư mục / tên file để an toàn trên hệ điều hành Windows.
    Thay thế các ký tự cấm: / \\ : * ? " < > | thành dấu gạch ngang hoặc bỏ qua.
    """
    # Thay thế các dấu gạch và hai chấm
    clean = re.sub(r'[/\\:]', '-', name)
    # Loại bỏ các ký tự đặc biệt khác cấm trong Windows
    clean = re.sub(r'[*?"<>|]', '', clean)
    # Cắt khoảng trắng và dấu chấm thừa ở đầu/cuối
    clean = clean.strip().strip('.')
    # Giới hạn độ dài tên thư mục
    if len(clean) > 80:
        clean = clean[:80].strip()
    return clean or "Tab"


def parse_google_doc_url(url: str) -> Tuple[Optional[str], Optional[str]]:
    """
    Trích xuất doc_id và tab_id (nếu có) từ URL Google Docs.
    Hỗ trợ các định dạng:
    - https://docs.google.com/document/d/<DOC_ID>/edit?tab=<TAB_ID>
    - https://docs.google.com/document/d/<DOC_ID>/edit?usp=sharing
    - https://docs.google.com/document/u/0/d/<DOC_ID>/...
    """
    url = url.strip()
    # Tìm doc_id
    doc_id_match = re.search(r'docs\.google\.com/document/(?:u/\d+/)?d/([a-zA-Z0-9_-]+)', url)
    if not doc_id_match:
        return None, None

    doc_id = doc_id_match.group(1)

    # Tìm tab_id từ query parameter
    tab_id = None
    parsed = urllib.parse.urlparse(url)
    qs = urllib.parse.parse_qs(parsed.query)
    if "tab" in qs and qs["tab"]:
        tab_id = qs["tab"][0].strip()
    else:
        # Dự phòng bằng regex
        tab_match = re.search(r'[?&]tab=([a-zA-Z0-9_.-]+)', url)
        if tab_match:
            tab_id = tab_match.group(1).strip()

    return doc_id, tab_id


def fetch_doc_metadata(doc_id: str) -> Dict[str, any]:
    """
    Truy vấn HTML của tài liệu Google Docs để lấy tiêu đề và danh sách các tab.
    Trả về dict: { 'success': bool, 'title': str, 'tabs': List[dict], 'error': str }
    """
    edit_url = f"https://docs.google.com/document/d/{doc_id}/edit"
    req = urllib.request.Request(
        edit_url,
        headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"}
    )

    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            # Kiểm tra redirect tới trang đăng nhập
            final_url = resp.geturl()
            if "accounts.google.com" in final_url:
                return {
                    "success": False,
                    "title": "",
                    "tabs": [],
                    "error": "Tài liệu Google Docs đang ở chế độ riêng tư. Vui lòng chia sẻ tài liệu ở chế độ 'Bất kỳ ai có đường liên kết đều có thể xem' rồi thử lại."
                }
            html = resp.read().decode("utf-8", errors="ignore")
    except urllib.error.HTTPError as e:
        if e.code in (401, 403):
            return {
                "success": False,
                "title": "",
                "tabs": [],
                "error": "Tài liệu Google Docs đang ở chế độ riêng tư (403/401). Vui lòng cấp quyền xem công khai."
            }
        return {
            "success": False,
            "title": "",
            "tabs": [],
            "error": f"Lỗi truy cập Google Docs (HTTP {e.code}): {e.reason}"
        }
    except Exception as e:
        return {
            "success": False,
            "title": "",
            "tabs": [],
            "error": f"Không thể kết nối đến Google Docs: {str(e)}"
        }

    # 1. Trích xuất tiêu đề tài liệu
    doc_title = "Google Doc"
    m_og = re.search(r'<meta property="og:title" content="([^"]+)">', html)
    if m_og:
        doc_title = m_og.group(1).strip()
    else:
        m_title = re.search(r'<title>(.*?)</title>', html)
        if m_title:
            raw_title = m_title.group(1).strip()
            # Bỏ đuôi - Google Docs / Google Tài liệu
            doc_title = re.sub(r' - Google (?:Docs|Tài liệu)$', '', raw_title).strip()

    # 2. Trích xuất danh sách tabs
    tabs: List[Dict[str, str]] = []

    # Chiến lược 1: Phân tích JSON trong DOCS_modelChunk chứa mkch (tab gốc) và ac (tab con)
    mkch_idx = html.find('"ty":"mkch"')
    if mkch_idx != -1:
        chunk_start = html.rfind('DOCS_modelChunk = ', 0, mkch_idx)
        if chunk_start != -1:
            chunk_start += len('DOCS_modelChunk = ')
            chunk_end = html.find('; DOCS_', chunk_start)
            if chunk_end == -1:
                chunk_end = html.find(';', chunk_start)
            
            chunk_json_str = html[chunk_start:chunk_end].strip()
            try:
                data = json.loads(chunk_json_str)
                chunks = data.get("chunk", [])
                for item in chunks:
                    ty = item.get("ty")
                    d = item.get("d", [])
                    if ty == "mkch":
                        # Tab đầu tiên (mặc định là t.0)
                        title = d[0][1] if d and len(d[0]) > 1 else "Tab 1"
                        tabs.append({"id": "t.0", "title": title})
                    elif ty == "ac":
                        # Các tab bổ sung
                        tab_id = d[0]
                        title = d[1][1] if len(d) > 1 and len(d[1]) > 1 else tab_id
                        tabs.append({"id": tab_id, "title": title})
            except Exception:
                pass

    # Chiến lược 2 (dự phòng): Quét biểu thức chính quy cho các tab ID và title
    if not tabs:
        pattern = r'\["(t\.[a-zA-Z0-9_-]+)",\s*\[\s*\d+\s*,\s*"((?:\\.|[^"\\])*)"'
        raw_tabs = re.findall(pattern, html)
        seen = set()
        for tid, title_escaped in raw_tabs:
            if tid not in seen:
                seen.add(tid)
                try:
                    title = json.loads(f'"{title_escaped}"')
                except Exception:
                    title = title_escaped
                tabs.append({"id": tid, "title": title})

    # Nếu không tìm thấy tab nào (tài liệu Google Docs đơn thông thường không bật Document Tabs)
    if not tabs:
        tabs.append({"id": "t.0", "title": doc_title})

    return {
        "success": True,
        "title": doc_title,
        "tabs": tabs,
        "error": None
    }


def download_tab_pdf(doc_id: str, tab_id: Optional[str] = None) -> bytes:
    """
    Tải trực tiếp nội dung PDF của tab chỉ định từ Google Docs.
    """
    if tab_id and tab_id != "all":
        pdf_url = f"https://docs.google.com/document/d/{doc_id}/export?format=pdf&tab={tab_id}"
    else:
        pdf_url = f"https://docs.google.com/document/d/{doc_id}/export?format=pdf"

    req = urllib.request.Request(
        pdf_url,
        headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"}
    )

    with urllib.request.urlopen(req, timeout=30) as resp:
        content_type = resp.headers.get("Content-Type", "")
        data = resp.read()
        if not data.startswith(b"%PDF"):
            if "text/html" in content_type:
                raise ValueError("Không thể xuất PDF: Tài liệu yêu cầu đăng nhập hoặc không công khai.")
            raise ValueError(f"Dữ liệu tải về không phải định dạng PDF hợp lệ (Content-Type: {content_type}).")
        return data


def _render_pdf_to_images(
    pdf_bytes: bytes,
    target_folder: Path,
    image_prefix: str = "page",
    dpi: int = 150
) -> List[Path]:
    """
    Sử dụng PyMuPDF để render các trang của file PDF thành các file ảnh PNG sắc nét.
    """
    target_folder.mkdir(parents=True, exist_ok=True)
    created_files: List[Path] = []

    pdf_doc = pymupdf.open(stream=pdf_bytes, filetype="pdf")
    try:
        page_count = len(pdf_doc)
        for i in range(page_count):
            page = pdf_doc[i]
            pix = page.get_pixmap(dpi=dpi)
            out_file = target_folder / f"{image_prefix}_{i + 1}.png"
            pix.save(str(out_file))
            created_files.append(out_file)
    finally:
        pdf_doc.close()

    return created_files


def convert_google_doc(
    url: str,
    output_base_dir: Path,
    dpi: int = 150,
    tab_mode: str = "auto",
    selected_tab_id: Optional[str] = None,
    batch_prefix: str = ""
) -> GoogleDocConversionResult:
    """
    Chuyển đổi link Google Docs:
    - Nếu link có tab cụ thể hoặc tab_mode='single': chỉ chuyển tab đó.
    - Nếu link tổng hoặc tab_mode='all': chuyển toàn bộ các tab, mỗi tab vào một thư mục riêng.
    """
    output_base_dir = output_base_dir.resolve()
    output_base_dir.mkdir(parents=True, exist_ok=True)

    # 1. Trích xuất doc_id và tab_id từ URL
    doc_id, url_tab_id = parse_google_doc_url(url)
    if not doc_id:
        return GoogleDocConversionResult(
            success=False,
            error="Đường dẫn không hợp lệ. Vui lòng nhập link Google Docs dạng: https://docs.google.com/document/d/.../edit"
        )

    # 2. Lấy metadata tài liệu và danh sách tabs
    meta = fetch_doc_metadata(doc_id)
    if not meta["success"]:
        return GoogleDocConversionResult(
            success=False,
            doc_id=doc_id,
            error=meta["error"]
        )

    doc_title = meta["title"]
    all_tabs = meta["tabs"]

    # Xác định tab cần chuyển
    # Ưu tiên selected_tab_id nếu có, kế tiếp là url_tab_id
    effective_tab_id = selected_tab_id or url_tab_id

    # Xác định chế độ: single hay all
    is_single_tab = False
    if tab_mode == "single" and effective_tab_id:
        is_single_tab = True
    elif tab_mode == "all":
        is_single_tab = False
    elif tab_mode == "auto":
        is_single_tab = bool(effective_tab_id)

    # Chuẩn hóa tên thư mục gốc cho tài liệu
    safe_doc_name = sanitize_folder_name(doc_title)
    if batch_prefix:
        doc_folder_name = f"{safe_doc_name}_{batch_prefix}"
    else:
        doc_folder_name = safe_doc_name

    doc_dir = output_base_dir / doc_folder_name
    doc_dir.mkdir(parents=True, exist_ok=True)

    tab_results: List[GoogleDocTabResult] = []
    all_files: List[Path] = []
    relative_archive_files: List[Tuple[Path, str]] = []

    # ==========================================
    # TRƯỜNG HỢP 1: CHUYỂN 1 TAB DUY NHẤT
    # ==========================================
    if is_single_tab and effective_tab_id:
        # Tìm tiêu đề của tab này
        tab_info = next((t for t in all_tabs if t["id"] == effective_tab_id), None)
        tab_title = tab_info["title"] if tab_info else f"Tab {effective_tab_id}"
        safe_tab_title = sanitize_folder_name(tab_title)

        tab_dir = doc_dir / safe_tab_title
        tab_dir.mkdir(parents=True, exist_ok=True)

        try:
            pdf_bytes = download_tab_pdf(doc_id, effective_tab_id)
            img_files = _render_pdf_to_images(
                pdf_bytes,
                tab_dir,
                image_prefix=f"{safe_tab_title}_page",
                dpi=dpi
            )

            for f in img_files:
                all_files.append(f)
                # Đường dẫn lưu trữ trong ZIP: Thư mục tab / Tên file
                relative_archive_files.append((f, f"{safe_tab_title}/{f.name}"))

            tab_res = GoogleDocTabResult(
                tab_id=effective_tab_id,
                tab_title=tab_title,
                folder_name=safe_tab_title,
                output_files=img_files,
                page_count=len(img_files)
            )
            tab_results.append(tab_res)

            return GoogleDocConversionResult(
                success=True,
                doc_id=doc_id,
                doc_title=doc_title,
                is_single_tab=True,
                tab_results=tab_results,
                all_output_files=all_files,
                relative_archive_files=relative_archive_files,
                total_pages=len(all_files),
                message=f"Đã chuyển đổi thành công tab '{tab_title}' ({len(all_files)} trang ảnh)."
            )
        except Exception as e:
            return GoogleDocConversionResult(
                success=False,
                doc_id=doc_id,
                doc_title=doc_title,
                is_single_tab=True,
                error=f"Lỗi khi chuyển đổi tab '{tab_title}': {str(e)}"
            )

    # ==========================================
    # TRƯỜNG HỢP 2: CHUYỂN TOÀN BỘ CÁC TAB
    # ==========================================
    # Hàm worker xử lý 1 tab
    def process_single_tab(index: int, tab: Dict[str, str]) -> GoogleDocTabResult:
        tid = tab["id"]
        title = tab["title"]
        safe_title = sanitize_folder_name(title)
        folder_name = f"{index:02d} - {safe_title}"
        target_tab_dir = doc_dir / folder_name
        target_tab_dir.mkdir(parents=True, exist_ok=True)

        try:
            pdf_bytes = download_tab_pdf(doc_id, tid)
            img_files = _render_pdf_to_images(
                pdf_bytes,
                target_tab_dir,
                image_prefix="page",
                dpi=dpi
            )
            return GoogleDocTabResult(
                tab_id=tid,
                tab_title=title,
                folder_name=folder_name,
                output_files=img_files,
                page_count=len(img_files)
            )
        except Exception as err:
            return GoogleDocTabResult(
                tab_id=tid,
                tab_title=title,
                folder_name=folder_name,
                output_files=[],
                page_count=0,
                error=str(err)
            )

    # Sử dụng ThreadPoolExecutor để tải và render song song các tab
    max_workers = min(5, len(all_tabs)) if all_tabs else 1
    with ThreadPoolExecutor(max_workers=max_workers) as executor:
        futures = {
            executor.submit(process_single_tab, idx + 1, tab): (idx, tab)
            for idx, tab in enumerate(all_tabs)
        }

        # Thu thập kết quả theo thứ tự gốc của tabs
        results_map = {}
        for future in as_completed(futures):
            idx, _ = futures[future]
            try:
                results_map[idx] = future.result()
            except Exception as e:
                tab_info = all_tabs[idx]
                results_map[idx] = GoogleDocTabResult(
                    tab_id=tab_info["id"],
                    tab_title=tab_info["title"],
                    folder_name=f"{idx+1:02d} - {sanitize_folder_name(tab_info['title'])}",
                    error=str(e)
                )

    for idx in range(len(all_tabs)):
        res = results_map.get(idx)
        if res:
            tab_results.append(res)
            for f in res.output_files:
                all_files.append(f)
                # Đường dẫn trong ZIP: Tên_Thư_Mục_Tab/page_x.png
                relative_archive_files.append((f, f"{res.folder_name}/{f.name}"))

    total_pages = len(all_files)
    successful_tabs = sum(1 for t in tab_results if not t.error)

    return GoogleDocConversionResult(
        success=successful_tabs > 0,
        doc_id=doc_id,
        doc_title=doc_title,
        is_single_tab=False,
        tab_results=tab_results,
        all_output_files=all_files,
        relative_archive_files=relative_archive_files,
        total_pages=total_pages,
        message=f"Đã chuyển đổi thành công {successful_tabs}/{len(all_tabs)} tabs ({total_pages} trang ảnh vào {successful_tabs} thư mục riêng)."
    )
