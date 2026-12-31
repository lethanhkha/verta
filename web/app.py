from contextlib import asynccontextmanager
import os
import shutil
import uuid
import zipfile
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple, Union

from fastapi import Depends, FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from slowapi.util import get_remote_address
from sqlalchemy.ext.asyncio import AsyncSession

from backend.auth import (
    bearer_backend,
    cookie_backend,
    current_optional_user,
    fastapi_users,
)
from backend.config import CORS_ORIGIN_REGEX, DATABASE_URL, REDIS_URL
from backend.db import Base, async_session_maker, engine, get_async_session
from backend.models import User
from backend.quota import (
    check_and_log_cloud_quota,
    get_usage_summary,
    list_plans_out,
    seed_default_plans,
    sync_admin_users,
)
from backend.schemas import (
    AdminOverviewOut,
    AdminPlanConfigUpdate,
    AdminUserItemOut,
    AdminUserListOut,
    AdminUserPlanUpdate,
    HistoryListOut,
    PlanOut,
    PresetCreate,
    PresetOut,
    PresetUpdate,
    UsageOut,
    UserCreate,
    UserRead,
    UserUpdate,
)
from backend import admin as admin_service
from backend import presets_history
from converters import registry, ConversionResult
from converters import audio_engine
from converters import audio_converters
from converters import video_converters
from converters import data_converters
from converters import font_converters
from converters import archive_converters
from converters import ebook_converters
from converters import document_converters
from converters import google_docs as gdoc_converter
from converters import pdf_ocr
from converters import pdf_splitter
from converters import pdf_tools
from converters import pdf_unlocker

BASE_DIR = Path(__file__).resolve().parent.parent
UPLOADS_DIR = BASE_DIR / "uploads"
OUTPUT_DIR = BASE_DIR / "output"
STATIC_DIR = Path(__file__).resolve().parent / "static"
TEMPLATES_DIR = Path(__file__).resolve().parent / "templates"
WEB_DIST_DIR = BASE_DIR / "apps" / "web" / "dist"

# Đảm bảo các thư mục cần thiết tồn tại
UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
STATIC_DIR.mkdir(parents=True, exist_ok=True)
TEMPLATES_DIR.mkdir(parents=True, exist_ok=True)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Khởi tạo schema SQLite cho môi trường local/test và seed gói mặc định."""
    if DATABASE_URL.startswith("sqlite"):
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
    async with async_session_maker() as session:
        await seed_default_plans(session)
        await sync_admin_users(session)
    yield


limiter = Limiter(
    key_func=get_remote_address,
    storage_uri=REDIS_URL if REDIS_URL else "memory://",
    default_limits=[],
)

APP_VERSION = "0.6.0"

app = FastAPI(
    title="Verta — File Converter Tool",
    description="Công cụ chuyển đổi file đa năng Hybrid Local-First",
    lifespan=lifespan,
)
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

app.add_middleware(
    CORSMiddleware,
    allow_origin_regex=CORS_ORIGIN_REGEX,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")
if (WEB_DIST_DIR / "assets").exists():
    app.mount("/assets", StaticFiles(directory=str(WEB_DIST_DIR / "assets")), name="assets")

# Auth routers (Cookie for Web + Bearer JWT for Desktop)
app.include_router(
    fastapi_users.get_auth_router(cookie_backend),
    prefix="/api/auth/cookie",
    tags=["auth"],
)
app.include_router(
    fastapi_users.get_auth_router(bearer_backend),
    prefix="/api/auth/jwt",
    tags=["auth"],
)
app.include_router(
    fastapi_users.get_register_router(UserRead, UserCreate),
    prefix="/api/auth",
    tags=["auth"],
)
app.include_router(
    fastapi_users.get_users_router(UserRead, UserUpdate),
    prefix="/api/users",
    tags=["users"],
)


@app.get("/api/plans", response_model=List[PlanOut], tags=["plans"])
async def list_plans(session: AsyncSession = Depends(get_async_session)):
    """Lấy danh sách gói dịch vụ (Free đang mở, Pro tạm chưa mở thanh toán)."""
    return await list_plans_out(session)


@app.get("/api/me/usage", response_model=UsageOut, tags=["plans"])
@limiter.limit("60/minute")
async def get_my_usage(
    request: Request,
    user: Optional[User] = Depends(current_optional_user),
    session: AsyncSession = Depends(get_async_session),
):
    """Lấy thông tin tài khoản và hạn mức Cloud trong ngày (hỗ trợ cả chế độ Khách)."""
    return await get_usage_summary(session, user, request)

# Lưu trữ cache các file theo batch_id để hỗ trợ tải ZIP
batch_store = {}


@app.get("/")
async def get_index():
    """Trả về giao diện trang chủ (mặc định Obsidian Studio v2 nếu đã build)."""
    if os.getenv("VERTA_NEW_UI", "1") != "0":
        new_index = WEB_DIST_DIR / "index.html"
        if new_index.exists():
            return FileResponse(str(new_index))
    index_path = TEMPLATES_DIR / "index.html"
    if not index_path.exists():
        raise HTTPException(status_code=404, detail="Không tìm thấy index.html")
    return FileResponse(str(index_path))


@app.get("/classic")
async def get_classic_index():
    """Trả về giao diện bản cổ điển."""
    index_path = TEMPLATES_DIR / "index.html"
    if not index_path.exists():
        raise HTTPException(status_code=404, detail="Không tìm thấy index.html")
    return FileResponse(str(index_path))


@app.get("/v2")
async def get_v2_index():
    """Trả về giao diện React Obsidian Studio v2 (nếu đã build)."""
    new_index = WEB_DIST_DIR / "index.html"
    if not new_index.exists():
        raise HTTPException(status_code=404, detail="Chưa build frontend apps/web/dist")
    return FileResponse(str(new_index))


@app.get("/favicon.svg")
async def get_favicon():
    """Trả về favicon SVG Minimal Fold (1A) cho Verta."""
    fav_path = WEB_DIST_DIR / "favicon.svg"
    if not fav_path.exists():
        raise HTTPException(status_code=404, detail="Chưa có favicon.svg")
    return FileResponse(str(fav_path), media_type="image/svg+xml")


@app.get("/api/health")
async def health_check():
    """Endpoint kiểm tra sức khỏe cho Docker healthcheck & CI/CD."""
    return {"status": "ok", "service": "verta", "version": APP_VERSION}


@app.get("/api/converters")
async def list_converters():
    """Lấy danh sách các bộ chuyển đổi khả dụng."""
    return {"converters": registry.list_converters()}


def _process_single_file(
    temp_file_path: Path, mode: str, dpi: int, password: str = ""
) -> ConversionResult:
    """Xử lý đồng bộ 1 file (chạy trong worker thread pool)."""
    file_ext = temp_file_path.suffix.lower()

    if mode == "auto":
        converter = registry.find_by_extension(file_ext)
        if not converter:
            return ConversionResult(
                success=False,
                input_file=temp_file_path.name,
                error=f"Chưa hỗ trợ định dạng '{file_ext}'. Vui lòng kiểm tra lại!"
            )
    else:
        converter = registry.get_converter(mode)
        if not converter:
            return ConversionResult(
                success=False,
                input_file=temp_file_path.name,
                error=f"Không tìm thấy bộ chuyển đổi '{mode}'."
            )

    if converter.converter_id == "pdf_split":
        return converter.convert(temp_file_path, OUTPUT_DIR, split_mode="all")

    if converter.converter_id == "pdf_unlock":
        return converter.convert(temp_file_path, OUTPUT_DIR, password=password)

    return converter.convert(temp_file_path, OUTPUT_DIR, dpi=dpi)


@app.post("/api/convert")
async def convert_files(
    request: Request,
    files: List[UploadFile] = File(...),
    mode: str = Form("auto"),
    dpi: int = Form(150),
    user: Optional[User] = Depends(current_optional_user),
    session: AsyncSession = Depends(get_async_session),
):
    """
    Xử lý chuyển đổi hàng loạt file được upload lên.
    Hỗ trợ auto-detect hoặc chỉ định mode cụ thể.
    """
    if not files:
        raise HTTPException(status_code=400, detail="Không có file nào được tải lên.")

    total_bytes = sum(getattr(f, "size", 0) or 0 for f in files)
    await check_and_log_cloud_quota(
        session,
        user,
        request,
        tool_id=mode or "auto",
        file_count=len(files),
        total_bytes=total_bytes,
    )

    batch_id = uuid.uuid4().hex[:10]
    results = []
    batch_all_output_files = []

    for upload_file in files:
        original_name = upload_file.filename
        safe_suffix = Path(original_name).suffix
        unique_input_name = f"{Path(original_name).stem}_{uuid.uuid4().hex[:6]}{safe_suffix}"
        temp_input_path = UPLOADS_DIR / unique_input_name

        try:
            # Lưu file upload vào thư mục tạm
            with open(temp_input_path, "wb") as buffer:
                shutil.copyfileobj(upload_file.file, buffer)

            # Chạy converter trong thread pool để tránh block event loop
            conv_result: ConversionResult = await run_in_threadpool(
                _process_single_file, temp_input_path, mode, dpi
            )

            # Thu thập thông tin file kết quả
            output_items = []
            if conv_result.success:
                for out_file_str in conv_result.output_files:
                    out_path = Path(out_file_str)
                    batch_all_output_files.append(out_path)
                    is_img = out_path.suffix.lower() in [".png", ".jpg", ".jpeg", ".webp"]
                    file_size = out_path.stat().st_size if out_path.exists() else 0

                    output_items.append({
                        "filename": out_path.name,
                        "size_bytes": file_size,
                        "is_image": is_img,
                        "download_url": f"/api/download/{out_path.name}",
                        "preview_url": f"/api/preview/{out_path.name}" if is_img else None,
                    })

            results.append({
                "original_name": original_name,
                "success": conv_result.success,
                "message": conv_result.message,
                "error": conv_result.error,
                "output_files": output_items,
            })

        except Exception as e:
            results.append({
                "original_name": original_name,
                "success": False,
                "message": "",
                "error": f"Lỗi hệ thống: {str(e)}",
                "output_files": [],
            })
        finally:
            # Dọn dẹp file upload tạm thời
            if temp_input_path.exists():
                try:
                    temp_input_path.unlink()
                except Exception:
                    pass

    # Lưu lại danh sách output files vào batch cache
    batch_store[batch_id] = [(f, f.name) for f in batch_all_output_files]

    success_count = sum(1 for r in results if r["success"])
    return {
        "batch_id": batch_id,
        "total": len(results),
        "success_count": success_count,
        "error_count": len(results) - success_count,
        "has_outputs": len(batch_all_output_files) > 0,
        "results": results,
    }


class GDocInfoRequest(BaseModel):
    url: str


class GDocConvertRequest(BaseModel):
    url: str
    tab_mode: str = "auto"  # 'auto', 'single', 'all'
    tab_id: Optional[str] = None
    dpi: int = 150


@app.post("/api/gdoc/info")
async def get_gdoc_info(req: GDocInfoRequest):
    """Lấy trước thông tin tiêu đề và danh sách các tabs của tài liệu Google Docs."""
    doc_id, detected_tab_id = gdoc_converter.parse_google_doc_url(req.url)
    if not doc_id:
        return {
            "success": False,
            "error": "Đường dẫn không hợp lệ. Vui lòng nhập liên kết Google Docs hợp lệ (chứa docs.google.com/document/d/...)."
        }

    meta = await run_in_threadpool(gdoc_converter.fetch_doc_metadata, doc_id)
    if not meta["success"]:
        return {
            "success": False,
            "error": meta["error"]
        }

    detected_tab_title = None
    if detected_tab_id:
        for t in meta["tabs"]:
            if t["id"] == detected_tab_id:
                detected_tab_title = t["title"]
                break

    return {
        "success": True,
        "doc_id": doc_id,
        "title": meta["title"],
        "tabs": meta["tabs"],
        "tab_count": len(meta["tabs"]),
        "detected_tab_id": detected_tab_id,
        "detected_tab_title": detected_tab_title,
    }


@app.post("/api/convert-gdoc")
async def convert_gdoc(
    request: Request,
    req: GDocConvertRequest,
    user: Optional[User] = Depends(current_optional_user),
    session: AsyncSession = Depends(get_async_session),
):
    """
    Chuyển đổi Google Docs:
    - Nếu có chỉ định tab hoặc tab_mode='single': chỉ chuyển tab đó.
    - Nếu link tổng hoặc tab_mode='all': chuyển toàn bộ các tab vào từng thư mục riêng.
    """
    await check_and_log_cloud_quota(
        session,
        user,
        request,
        tool_id="gdocs",
        file_count=1,
        total_bytes=0,
    )
    batch_id = uuid.uuid4().hex[:10]

    conv_result = await run_in_threadpool(
        gdoc_converter.convert_google_doc,
        url=req.url,
        output_base_dir=OUTPUT_DIR,
        dpi=req.dpi,
        tab_mode=req.tab_mode,
        selected_tab_id=req.tab_id,
        batch_prefix=batch_id
    )

    if not conv_result.success:
        return JSONResponse(
            status_code=400,
            content={
                "success": False,
                "error": conv_result.error or "Chuyển đổi Google Docs thất bại."
            }
        )

    # Lưu lại danh sách file vào batch_store với cấu trúc (path, arcname)
    batch_store[batch_id] = conv_result.relative_archive_files

    # Chuẩn bị dữ liệu trả về cho frontend
    tabs_data = []
    for tr in conv_result.tab_results:
        tab_files = []
        for f in tr.output_files:
            rel_path = str(f.relative_to(OUTPUT_DIR)).replace("\\", "/")
            tab_files.append({
                "filename": f.name,
                "relative_path": rel_path,
                "size_bytes": f.stat().st_size if f.exists() else 0,
                "is_image": True,
                "download_url": f"/api/download/{rel_path}",
                "preview_url": f"/api/preview/{rel_path}",
            })

        tabs_data.append({
            "tab_id": tr.tab_id,
            "tab_title": tr.tab_title,
            "folder_name": tr.folder_name,
            "page_count": tr.page_count,
            "error": tr.error,
            "output_files": tab_files,
        })

    return {
        "success": True,
        "batch_id": batch_id,
        "doc_id": conv_result.doc_id,
        "doc_title": conv_result.doc_title,
        "is_single_tab": conv_result.is_single_tab,
        "total_tabs": len(conv_result.tab_results),
        "total_pages": conv_result.total_pages,
        "message": conv_result.message,
        "tabs": tabs_data,
        "has_outputs": conv_result.total_pages > 0,
    }


class ParseRangesRequest(BaseModel):
    range_text: str
    total_pages: Optional[int] = None


@app.post("/api/pdf/parse-ranges")
async def parse_ranges_endpoint(req: ParseRangesRequest):
    """Phân tích nhanh cú pháp các khoảng trang PDF phục vụ kiểm tra và hiển thị xem trước trực tiếp."""
    try:
        items = pdf_splitter.parse_page_ranges(req.range_text, total_pages=req.total_pages)
        return {
            "success": True,
            "items": [
                {
                    "start": it.start,
                    "end": it.end,
                    "page_count": it.page_count,
                    "label": it.label,
                    "tag": it.tag,
                    "display_text": it.display_text,
                }
                for it in items
            ],
        }
    except Exception as e:
        return {
            "success": False,
            "error": str(e),
        }


@app.post("/api/pdf/info")
async def get_pdf_info_endpoint(file: UploadFile = File(...)):
    """Trích xuất thông tin trang và metadata của file PDF (hỗ trợ file dung lượng lớn tới 1GB)."""
    if not file:
        raise HTTPException(status_code=400, detail="Không có file nào được tải lên.")

    original_filename = file.filename or "document.pdf"
    safe_stem = Path(original_filename).stem
    temp_input_path = UPLOADS_DIR / f"info_{safe_stem}_{uuid.uuid4().hex[:6]}.pdf"

    try:
        with open(temp_input_path, "wb") as buffer:
            shutil.copyfileobj(file.file, buffer, length=1024 * 1024)

        info = await run_in_threadpool(pdf_splitter.get_pdf_info, temp_input_path)
        info["filename"] = original_filename
        return info
    except Exception as e:
        return JSONResponse(status_code=400, content={"success": False, "error": str(e)})
    finally:
        if temp_input_path.exists():
            try:
                temp_input_path.unlink()
            except Exception:
                pass


@app.post("/api/pdf/split")
async def split_pdf_endpoint(
    request: Request,
    file: UploadFile = File(...),
    range_text: str = Form("3-15\n16-29\n30-43"),
    split_mode: str = Form("ranges"),
    fixed_count: int = Form(10),
    user: Optional[User] = Depends(current_optional_user),
    session: AsyncSession = Depends(get_async_session),
):
    """
    Xử lý cắt file PDF thành nhiều phần theo khoảng trang hoặc chế độ đã chọn.
    Tối ưu hóa bộ nhớ cho file dung lượng lớn lên tới 1GB (1024MB).
    """
    if not file:
        raise HTTPException(status_code=400, detail="Không có file PDF nào được tải lên.")

    await check_and_log_cloud_quota(
        session,
        user,
        request,
        tool_id="pdf_split",
        file_count=1,
        total_bytes=getattr(file, "size", 0) or 0,
    )

    original_filename = file.filename or "document.pdf"
    safe_stem = Path(original_filename).stem
    batch_id = uuid.uuid4().hex[:10]
    temp_input_path = UPLOADS_DIR / f"{safe_stem}_{uuid.uuid4().hex[:6]}.pdf"

    try:
        # Lưu file upload vào thư mục tạm bằng streaming chunks (1MB) tránh tràn RAM với file lớn 1GB
        with open(temp_input_path, "wb") as buffer:
            shutil.copyfileobj(file.file, buffer, length=1024 * 1024)

        conv_result: ConversionResult = await run_in_threadpool(
            pdf_splitter.split_pdf,
            input_path=temp_input_path,
            output_dir=OUTPUT_DIR,
            range_text=range_text,
            split_mode=split_mode,
            fixed_count=fixed_count,
            batch_prefix=batch_id,
        )

        if not conv_result.success:
            return JSONResponse(
                status_code=400,
                content={
                    "success": False,
                    "error": conv_result.error or "Cắt PDF thất bại."
                }
            )

        items = conv_result.extra_data.get("items", [])
        batch_folder_name = conv_result.extra_data.get("batch_folder_name", "")

        # Lưu danh sách file vào batch_store để hỗ trợ tải toàn bộ qua ZIP
        batch_store[batch_id] = [
            (OUTPUT_DIR / item["relative_path"], item["filename"])
            for item in items
        ]

        return {
            "success": True,
            "batch_id": batch_id,
            "original_name": original_filename,
            "batch_folder_name": batch_folder_name,
            "total_pages": conv_result.extra_data.get("total_pages", 0),
            "split_count": conv_result.extra_data.get("split_count", len(items)),
            "message": conv_result.message,
            "items": items,
            "has_outputs": len(items) > 0,
        }

    except Exception as e:
        return JSONResponse(
            status_code=500,
            content={
                "success": False,
                "error": f"Lỗi hệ thống khi xử lý PDF: {str(e)}"
            }
        )
    finally:
        if temp_input_path.exists():
            try:
                temp_input_path.unlink()
            except Exception:
                pass


@app.post("/api/pdf/unlock")
async def unlock_pdf_endpoint(
    request: Request,
    files: List[UploadFile] = File(...),
    password: str = Form(""),
    user: Optional[User] = Depends(current_optional_user),
    session: AsyncSession = Depends(get_async_session),
):
    """
    Loại bỏ mật khẩu bảo vệ cho một hoặc nhiều file PDF khi đã biết mật khẩu.
    """
    if not files:
        raise HTTPException(status_code=400, detail="Không có file PDF nào được tải lên.")

    total_bytes = sum(getattr(f, "size", 0) or 0 for f in files)
    await check_and_log_cloud_quota(
        session,
        user,
        request,
        tool_id="pdf_unlock",
        file_count=len(files),
        total_bytes=total_bytes,
    )

    batch_id = uuid.uuid4().hex[:10]
    results = []
    batch_all_output_files = []

    for upload_file in files:
        original_name = upload_file.filename or "document.pdf"
        suffix = Path(original_name).suffix.lower()

        if suffix != ".pdf":
            results.append({
                "original_name": original_name,
                "success": False,
                "message": "",
                "error": f"Định dạng '{suffix or 'không xác định'}' không phải file PDF (.pdf).",
                "was_encrypted": False,
                "page_count": 0,
                "output_file": None,
            })
            continue

        safe_stem = Path(original_name).stem
        temp_input_path = UPLOADS_DIR / f"unlock_{safe_stem}_{uuid.uuid4().hex[:6]}.pdf"

        try:
            with open(temp_input_path, "wb") as buffer:
                shutil.copyfileobj(upload_file.file, buffer, length=1024 * 1024)

            conv_result: ConversionResult = await run_in_threadpool(
                pdf_unlocker.unlock_pdf,
                input_path=temp_input_path,
                output_dir=OUTPUT_DIR,
                password=password,
                original_filename=original_name,
                batch_prefix=batch_id,
            )

            output_file_info = None
            if conv_result.success and conv_result.extra_data:
                rel_path = conv_result.extra_data.get("relative_path", "")
                out_filename = conv_result.extra_data.get("filename", "")
                if rel_path:
                    batch_all_output_files.append((OUTPUT_DIR / rel_path, out_filename))
                output_file_info = {
                    "filename": out_filename,
                    "relative_path": rel_path,
                    "size_bytes": conv_result.extra_data.get("size_bytes", 0),
                    "page_count": conv_result.extra_data.get("page_count", 0),
                    "download_url": conv_result.extra_data.get("download_url", ""),
                }

            results.append({
                "original_name": original_name,
                "success": conv_result.success,
                "message": conv_result.message,
                "error": conv_result.error,
                "was_encrypted": conv_result.extra_data.get("was_encrypted", False) if conv_result.extra_data else False,
                "page_count": conv_result.extra_data.get("page_count", 0) if conv_result.extra_data else 0,
                "output_file": output_file_info,
            })
        except Exception as e:
            results.append({
                "original_name": original_name,
                "success": False,
                "message": "",
                "error": f"Lỗi hệ thống khi xử lý PDF: {str(e)}",
                "was_encrypted": False,
                "page_count": 0,
                "output_file": None,
            })
        finally:
            if temp_input_path.exists():
                try:
                    temp_input_path.unlink()
                except Exception:
                    pass

    batch_store[batch_id] = batch_all_output_files
    success_count = sum(1 for r in results if r["success"])

    return {
        "success": success_count > 0,
        "batch_id": batch_id,
        "total": len(results),
        "success_count": success_count,
        "error_count": len(results) - success_count,
        "has_outputs": len(batch_all_output_files) > 0,
        "results": results,
    }


@app.get("/api/documents/formats")
async def get_document_formats():
    """Trả về ma trận định dạng nguồn -> đích hỗ trợ cho Document Hub."""
    return {"success": True, "matrix": document_converters.DOCUMENT_FORMAT_MATRIX}


@app.post("/api/documents/convert")
async def convert_document_endpoint(
    request: Request,
    file: UploadFile = File(...),
    target_format: str = Form("pdf"),
    dpi: int = Form(150),
    user: Optional[User] = Depends(current_optional_user),
    session: AsyncSession = Depends(get_async_session),
):
    """Chuyển đổi đa định dạng Office, Spreadsheet, Markdown, HTML, TXT."""
    if not file:
        return JSONResponse(status_code=400, content={"success": False, "error": "Chưa có tệp nào."})

    await check_and_log_cloud_quota(
        session,
        user,
        request,
        tool_id="document_convert",
        file_count=1,
        total_bytes=getattr(file, "size", 0) or 0,
    )

    batch_id = uuid.uuid4().hex[:10]
    original_name = file.filename or "document"
    suffix = Path(original_name).suffix.lower() or ".txt"
    temp_path = UPLOADS_DIR / f"doc_{batch_id}{suffix}"
    try:
        with open(temp_path, "wb") as buffer:
            shutil.copyfileobj(file.file, buffer, length=1024 * 1024)

        res: ConversionResult = await run_in_threadpool(
            document_converters.convert_document,
            input_path=temp_path,
            output_dir=OUTPUT_DIR,
            target_format=target_format,
            dpi=dpi,
            original_filename=original_name,
            batch_prefix=batch_id,
        )
        if not res.success:
            return JSONResponse(status_code=400, content={"success": False, "error": res.error})

        items = res.extra_data.get("items") or []
        if items:
            batch_store[batch_id] = [
                (OUTPUT_DIR / item["relative_path"], item["filename"]) for item in items
            ]
        elif res.extra_data.get("relative_path") and res.extra_data.get("filename"):
            batch_store[batch_id] = [
                (OUTPUT_DIR / res.extra_data["relative_path"], res.extra_data["filename"])
            ]

        return {
            "success": True,
            "batch_id": batch_id,
            "message": res.message,
            "has_outputs": bool(items or res.extra_data.get("relative_path")),
            **res.extra_data,
        }
    finally:
        if temp_path.exists():
            try:
                temp_path.unlink()
            except Exception:
                pass


@app.post("/api/pdf/ocr")
async def pdf_ocr_endpoint(
    request: Request,
    file: UploadFile = File(...),
    languages: str = Form("vie+eng"),
    output_format: str = Form("searchable_pdf"),
    dpi: int = Form(200),
    user: Optional[User] = Depends(current_optional_user),
    session: AsyncSession = Depends(get_async_session),
):
    """Nhận dạng văn bản OCR (tiếng Việt + Anh) từ PDF scan."""
    if not file:
        return JSONResponse(status_code=400, content={"success": False, "error": "Chưa có tệp PDF nào."})

    await check_and_log_cloud_quota(
        session,
        user,
        request,
        tool_id="pdf_ocr",
        file_count=1,
        total_bytes=getattr(file, "size", 0) or 0,
    )

    batch_id = uuid.uuid4().hex[:10]
    original_name = file.filename or "scan.pdf"
    temp_path = UPLOADS_DIR / f"ocr_{batch_id}.pdf"
    try:
        with open(temp_path, "wb") as buffer:
            shutil.copyfileobj(file.file, buffer, length=1024 * 1024)

        res: ConversionResult = await run_in_threadpool(
            pdf_ocr.ocr_pdf,
            input_path=temp_path,
            output_dir=OUTPUT_DIR,
            languages=languages,
            output_format=output_format,
            dpi=dpi,
            original_filename=original_name,
            batch_prefix=batch_id,
        )
        if not res.success:
            return JSONResponse(status_code=400, content={"success": False, "error": res.error})
        return {"success": True, "batch_id": batch_id, "message": res.message, **res.extra_data}
    finally:
        if temp_path.exists():
            try:
                temp_path.unlink()
            except Exception:
                pass


@app.post("/api/pdf/compare")
async def pdf_compare_endpoint(
    request: Request,
    file_a: UploadFile = File(...),
    file_b: UploadFile = File(...),
    user: Optional[User] = Depends(current_optional_user),
    session: AsyncSession = Depends(get_async_session),
):
    """So sánh nội dung văn bản giữa 2 tệp PDF và xuất báo cáo HTML."""
    if not file_a or not file_b:
        return JSONResponse(status_code=400, content={"success": False, "error": "Cần chọn đủ 2 tệp PDF để so sánh."})

    total_bytes = (getattr(file_a, "size", 0) or 0) + (getattr(file_b, "size", 0) or 0)
    await check_and_log_cloud_quota(
        session,
        user,
        request,
        tool_id="pdf_compare",
        file_count=2,
        total_bytes=total_bytes,
    )

    batch_id = uuid.uuid4().hex[:10]
    temp_a = UPLOADS_DIR / f"cmp_{batch_id}_a.pdf"
    temp_b = UPLOADS_DIR / f"cmp_{batch_id}_b.pdf"
    try:
        with open(temp_a, "wb") as buffer:
            shutil.copyfileobj(file_a.file, buffer, length=1024 * 1024)
        with open(temp_b, "wb") as buffer:
            shutil.copyfileobj(file_b.file, buffer, length=1024 * 1024)

        res: ConversionResult = await run_in_threadpool(
            pdf_ocr.compare_pdfs,
            path_a=temp_a,
            path_b=temp_b,
            output_dir=OUTPUT_DIR,
            name_a=file_a.filename or "file_a.pdf",
            name_b=file_b.filename or "file_b.pdf",
            batch_prefix=batch_id,
        )
        if not res.success:
            return JSONResponse(status_code=400, content={"success": False, "error": res.error})
        return {"success": True, "batch_id": batch_id, "message": res.message, **res.extra_data}
    finally:
        for p in (temp_a, temp_b):
            if p.exists():
                try:
                    p.unlink()
                except Exception:
                    pass


@app.post("/api/pdf/thumbnails")
async def pdf_thumbnails_endpoint(
    request: Request,
    file: UploadFile = File(...),
    max_pages: int = Form(80),
    user: Optional[User] = Depends(current_optional_user),
    session: AsyncSession = Depends(get_async_session),
):
    """Tạo thumbnail JPEG nhẹ cho từng trang PDF để sắp xếp/xoay trực quan."""
    if not file:
        return JSONResponse(status_code=400, content={"success": False, "error": "Chưa có tệp PDF nào."})

    await check_and_log_cloud_quota(
        session,
        user,
        request,
        tool_id="pdf_thumbnails",
        file_count=1,
        total_bytes=getattr(file, "size", 0) or 0,
    )

    batch_id = uuid.uuid4().hex[:10]
    temp_path = UPLOADS_DIR / f"thumb_{batch_id}.pdf"
    try:
        with open(temp_path, "wb") as buffer:
            shutil.copyfileobj(file.file, buffer, length=1024 * 1024)

        res: ConversionResult = await run_in_threadpool(
            pdf_tools.render_pdf_thumbnails,
            input_path=temp_path,
            output_dir=OUTPUT_DIR,
            batch_prefix=batch_id,
            max_pages=max_pages,
        )
        if not res.success:
            return JSONResponse(status_code=400, content={"success": False, "error": res.error})
        return {"success": True, "batch_id": batch_id, "message": res.message, **res.extra_data}
    finally:
        if temp_path.exists():
            try:
                temp_path.unlink()
            except Exception:
                pass


@app.post("/api/pdf/organize")
async def pdf_organize_endpoint(
    request: Request,
    file: UploadFile = File(...),
    operations_json: str = Form("[]"),
    output_name: str = Form("organized.pdf"),
    user: Optional[User] = Depends(current_optional_user),
    session: AsyncSession = Depends(get_async_session),
):
    """Sắp xếp lại, xoay từng trang và xóa trang PDF theo danh sách thao tác."""
    import json

    if not file:
        return JSONResponse(status_code=400, content={"success": False, "error": "Chưa có tệp PDF nào."})

    try:
        page_specs = json.loads(operations_json)
        if not isinstance(page_specs, list):
            raise ValueError("operations_json phải là mảng JSON.")
    except Exception as e:
        return JSONResponse(status_code=400, content={"success": False, "error": f"Dữ liệu sắp xếp không hợp lệ: {e}"})

    await check_and_log_cloud_quota(
        session,
        user,
        request,
        tool_id="pdf_organize",
        file_count=1,
        total_bytes=getattr(file, "size", 0) or 0,
    )

    batch_id = uuid.uuid4().hex[:10]
    temp_path = UPLOADS_DIR / f"org_{batch_id}.pdf"
    try:
        with open(temp_path, "wb") as buffer:
            shutil.copyfileobj(file.file, buffer, length=1024 * 1024)

        res: ConversionResult = await run_in_threadpool(
            pdf_tools.organize_pdf_pages,
            input_path=temp_path,
            output_dir=OUTPUT_DIR,
            page_specs=page_specs,
            output_name=output_name,
            batch_prefix=batch_id,
        )
        if not res.success:
            return JSONResponse(status_code=400, content={"success": False, "error": res.error})
        return {"success": True, "batch_id": batch_id, "message": res.message, **res.extra_data}
    finally:
        if temp_path.exists():
            try:
                temp_path.unlink()
            except Exception:
                pass


@app.post("/api/pdf/watermark")
async def pdf_watermark_endpoint(
    request: Request,
    file: UploadFile = File(...),
    text: str = Form(""),
    position: str = Form("center"),
    opacity: float = Form(0.25),
    font_size: int = Form(36),
    angle: int = Form(45),
    color_hex: str = Form("#8B5CF6"),
    add_page_numbers: bool = Form(False),
    page_number_position: str = Form("bottom-center"),
    user: Optional[User] = Depends(current_optional_user),
    session: AsyncSession = Depends(get_async_session),
):
    """Chèn watermark tiếng Việt Unicode và/hoặc đánh số trang PDF."""
    if not file:
        return JSONResponse(status_code=400, content={"success": False, "error": "Chưa có tệp PDF nào."})

    await check_and_log_cloud_quota(
        session,
        user,
        request,
        tool_id="pdf_watermark",
        file_count=1,
        total_bytes=getattr(file, "size", 0) or 0,
    )

    batch_id = uuid.uuid4().hex[:10]
    original_name = file.filename or "document.pdf"
    temp_path = UPLOADS_DIR / f"wm_{batch_id}.pdf"
    try:
        with open(temp_path, "wb") as buffer:
            shutil.copyfileobj(file.file, buffer, length=1024 * 1024)

        res: ConversionResult = await run_in_threadpool(
            pdf_tools.watermark_pdf,
            input_path=temp_path,
            output_dir=OUTPUT_DIR,
            text=text,
            position=position,
            opacity=opacity,
            font_size=font_size,
            angle=angle,
            color_hex=color_hex,
            add_page_numbers=add_page_numbers,
            page_number_position=page_number_position,
            original_filename=original_name,
            batch_prefix=batch_id,
        )
        if not res.success:
            return JSONResponse(status_code=400, content={"success": False, "error": res.error})
        return {"success": True, "batch_id": batch_id, "message": res.message, **res.extra_data}
    finally:
        if temp_path.exists():
            try:
                temp_path.unlink()
            except Exception:
                pass


@app.post("/api/pdf/protect")
async def pdf_protect_endpoint(
    request: Request,
    file: UploadFile = File(...),
    user_password: str = Form(...),
    owner_password: str = Form(""),
    allow_print: bool = Form(True),
    allow_copy: bool = Form(False),
    user: Optional[User] = Depends(current_optional_user),
    session: AsyncSession = Depends(get_async_session),
):
    """Khóa mật khẩu bảo vệ tệp PDF bằng mã hóa AES-256."""
    if not file:
        return JSONResponse(status_code=400, content={"success": False, "error": "Chưa có tệp PDF nào."})

    await check_and_log_cloud_quota(
        session,
        user,
        request,
        tool_id="pdf_protect",
        file_count=1,
        total_bytes=getattr(file, "size", 0) or 0,
    )

    batch_id = uuid.uuid4().hex[:10]
    original_name = file.filename or "document.pdf"
    temp_path = UPLOADS_DIR / f"prot_{batch_id}.pdf"
    try:
        with open(temp_path, "wb") as buffer:
            shutil.copyfileobj(file.file, buffer, length=1024 * 1024)

        res: ConversionResult = await run_in_threadpool(
            pdf_tools.protect_pdf,
            input_path=temp_path,
            output_dir=OUTPUT_DIR,
            user_password=user_password,
            owner_password=owner_password,
            allow_print=allow_print,
            allow_copy=allow_copy,
            original_filename=original_name,
            batch_prefix=batch_id,
        )
        if not res.success:
            return JSONResponse(status_code=400, content={"success": False, "error": res.error})
        return {"success": True, "batch_id": batch_id, "message": res.message, **res.extra_data}
    finally:
        if temp_path.exists():
            try:
                temp_path.unlink()
            except Exception:
                pass


@app.post("/api/pdf/merge")
async def merge_pdf_endpoint(
    request: Request,
    files: List[UploadFile] = File(...),
    output_name: str = Form("merged.pdf"),
    user: Optional[User] = Depends(current_optional_user),
    session: AsyncSession = Depends(get_async_session),
):
    """Gộp nhiều file PDF thành một file PDF duy nhất."""
    if not files or len(files) < 2:
        return JSONResponse(status_code=400, content={"success": False, "error": "Cần ít nhất 2 tệp PDF để gộp."})

    total_bytes = sum(getattr(f, "size", 0) or 0 for f in files)
    await check_and_log_cloud_quota(
        session,
        user,
        request,
        tool_id="pdf_merge",
        file_count=len(files),
        total_bytes=total_bytes,
    )

    batch_id = uuid.uuid4().hex[:10]
    temp_paths: List[Path] = []
    try:
        for idx, upload_file in enumerate(files):
            suffix = Path(upload_file.filename or "doc.pdf").suffix.lower() or ".pdf"
            temp_path = UPLOADS_DIR / f"merge_{batch_id}_{idx}{suffix}"
            with open(temp_path, "wb") as buffer:
                shutil.copyfileobj(upload_file.file, buffer, length=1024 * 1024)
            temp_paths.append(temp_path)

        res: ConversionResult = await run_in_threadpool(
            pdf_tools.merge_pdfs,
            input_paths=temp_paths,
            output_dir=OUTPUT_DIR,
            output_name=output_name,
            batch_prefix=batch_id,
        )
        if not res.success:
            return JSONResponse(status_code=400, content={"success": False, "error": res.error})
        return {"success": True, "batch_id": batch_id, "message": res.message, **res.extra_data}
    finally:
        for p in temp_paths:
            if p.exists():
                try:
                    p.unlink()
                except Exception:
                    pass


@app.post("/api/pdf/compress")
async def compress_pdf_endpoint(
    request: Request,
    file: UploadFile = File(...),
    level: str = Form("balanced"),
    user: Optional[User] = Depends(current_optional_user),
    session: AsyncSession = Depends(get_async_session),
):
    """Nén tối ưu dung lượng file PDF."""
    if not file:
        return JSONResponse(status_code=400, content={"success": False, "error": "Chưa có tệp PDF nào."})

    await check_and_log_cloud_quota(
        session,
        user,
        request,
        tool_id="pdf_compress",
        file_count=1,
        total_bytes=getattr(file, "size", 0) or 0,
    )

    batch_id = uuid.uuid4().hex[:10]
    original_name = file.filename or "document.pdf"
    temp_path = UPLOADS_DIR / f"compress_{batch_id}.pdf"
    try:
        with open(temp_path, "wb") as buffer:
            shutil.copyfileobj(file.file, buffer, length=1024 * 1024)

        res: ConversionResult = await run_in_threadpool(
            pdf_tools.compress_pdf,
            input_path=temp_path,
            output_dir=OUTPUT_DIR,
            level=level,
            original_filename=original_name,
            batch_prefix=batch_id,
        )
        if not res.success:
            return JSONResponse(status_code=400, content={"success": False, "error": res.error})
        return {"success": True, "batch_id": batch_id, "message": res.message, **res.extra_data}
    finally:
        if temp_path.exists():
            try:
                temp_path.unlink()
            except Exception:
                pass


@app.post("/api/pdf/to-images")
async def pdf_to_images_endpoint(
    request: Request,
    file: UploadFile = File(...),
    image_format: str = Form("png"),
    dpi: int = Form(150),
    user: Optional[User] = Depends(current_optional_user),
    session: AsyncSession = Depends(get_async_session),
):
    """Chuyển đổi từng trang PDF thành ảnh PNG/JPEG."""
    if not file:
        return JSONResponse(status_code=400, content={"success": False, "error": "Chưa có tệp PDF nào."})

    await check_and_log_cloud_quota(
        session,
        user,
        request,
        tool_id="pdf_to_images",
        file_count=1,
        total_bytes=getattr(file, "size", 0) or 0,
    )

    batch_id = uuid.uuid4().hex[:10]
    original_name = file.filename or "document.pdf"
    temp_path = UPLOADS_DIR / f"pdf2img_{batch_id}.pdf"
    try:
        with open(temp_path, "wb") as buffer:
            shutil.copyfileobj(file.file, buffer, length=1024 * 1024)

        res: ConversionResult = await run_in_threadpool(
            pdf_tools.pdf_to_images,
            input_path=temp_path,
            output_dir=OUTPUT_DIR,
            image_format=image_format,
            dpi=dpi,
            original_filename=original_name,
            batch_prefix=batch_id,
        )
        if not res.success:
            return JSONResponse(status_code=400, content={"success": False, "error": res.error})

        items = res.extra_data.get("items", [])
        batch_store[batch_id] = [
            (OUTPUT_DIR / item["relative_path"], item["filename"]) for item in items
        ]
        return {
            "success": True,
            "batch_id": batch_id,
            "message": res.message,
            "has_outputs": len(items) > 0,
            **res.extra_data,
        }
    finally:
        if temp_path.exists():
            try:
                temp_path.unlink()
            except Exception:
                pass


@app.post("/api/images/to-pdf")
async def images_to_pdf_endpoint(
    request: Request,
    files: List[UploadFile] = File(...),
    output_name: str = Form("images.pdf"),
    user: Optional[User] = Depends(current_optional_user),
    session: AsyncSession = Depends(get_async_session),
):
    """Chuyển đổi nhiều ảnh thành một file PDF."""
    if not files:
        return JSONResponse(status_code=400, content={"success": False, "error": "Chưa có tệp ảnh nào."})

    total_bytes = sum(getattr(f, "size", 0) or 0 for f in files)
    await check_and_log_cloud_quota(
        session,
        user,
        request,
        tool_id="images_to_pdf",
        file_count=len(files),
        total_bytes=total_bytes,
    )

    batch_id = uuid.uuid4().hex[:10]
    temp_paths: List[Path] = []
    try:
        for idx, upload_file in enumerate(files):
            suffix = Path(upload_file.filename or "img.png").suffix.lower() or ".png"
            temp_path = UPLOADS_DIR / f"img2pdf_{batch_id}_{idx}{suffix}"
            with open(temp_path, "wb") as buffer:
                shutil.copyfileobj(upload_file.file, buffer, length=1024 * 1024)
            temp_paths.append(temp_path)

        res: ConversionResult = await run_in_threadpool(
            pdf_tools.images_to_pdf,
            input_paths=temp_paths,
            output_dir=OUTPUT_DIR,
            output_name=output_name,
            batch_prefix=batch_id,
        )
        if not res.success:
            return JSONResponse(status_code=400, content={"success": False, "error": res.error})
        return {"success": True, "batch_id": batch_id, "message": res.message, **res.extra_data}
    finally:
        for p in temp_paths:
            if p.exists():
                try:
                    p.unlink()
                except Exception:
                    pass


@app.get("/api/download/{filepath:path}")
async def download_file(filepath: str):
    """Tải một file kết quả cụ thể (hỗ trợ file nằm trong thư mục con)."""
    target_path = (OUTPUT_DIR / filepath).resolve()
    # Kiểm tra an toàn bảo mật, chống path traversal
    if not str(target_path).startswith(str(OUTPUT_DIR.resolve())):
        raise HTTPException(status_code=403, detail="Yêu cầu không hợp lệ.")
    if not target_path.exists() or not target_path.is_file():
        raise HTTPException(status_code=404, detail="File không tồn tại hoặc đã bị xóa.")
    return FileResponse(str(target_path), filename=target_path.name)


@app.get("/api/preview/{filepath:path}")
async def preview_image(filepath: str):
    """Xem trước trực tiếp file ảnh trên trình duyệt (hỗ trợ file nằm trong thư mục con)."""
    target_path = (OUTPUT_DIR / filepath).resolve()
    # Kiểm tra an toàn bảo mật, chống path traversal
    if not str(target_path).startswith(str(OUTPUT_DIR.resolve())):
        raise HTTPException(status_code=403, detail="Yêu cầu không hợp lệ.")
    if not target_path.exists() or not target_path.is_file():
        raise HTTPException(status_code=404, detail="Ảnh không tồn tại.")
    
    ext = target_path.suffix.lower()
    media_type = "image/png"
    if ext in [".jpg", ".jpeg"]:
        media_type = "image/jpeg"
    elif ext == ".webp":
        media_type = "image/webp"
    elif ext in {".mp3"}:
        media_type = "audio/mpeg"
    elif ext == ".wav":
        media_type = "audio/wav"
    elif ext == ".flac":
        media_type = "audio/flac"
    elif ext == ".aac":
        media_type = "audio/aac"
    elif ext == ".m4a":
        media_type = "audio/mp4"
    elif ext == ".ogg":
        media_type = "audio/ogg"
    elif ext == ".opus":
        media_type = "audio/opus"
    elif ext == ".wma":
        media_type = "audio/x-ms-wma"
    elif ext in {".aiff", ".aif"}:
        media_type = "audio/aiff"
    elif ext == ".amr":
        media_type = "audio/amr"
    elif ext == ".mp4":
        media_type = "video/mp4"
    elif ext == ".webm":
        media_type = "video/webm"
    elif ext == ".mov":
        media_type = "video/quicktime"
    elif ext == ".mkv":
        media_type = "video/x-matroska"
    elif ext == ".gif":
        media_type = "image/gif"
    elif ext == ".srt":
        media_type = "text/plain; charset=utf-8"
    elif ext == ".vtt":
        media_type = "text/vtt; charset=utf-8"
    elif ext == ".json":
        media_type = "application/json; charset=utf-8"
    elif ext in {".yaml", ".yml"}:
        media_type = "text/plain; charset=utf-8"
    elif ext == ".xml":
        media_type = "application/xml; charset=utf-8"
    elif ext == ".toml":
        media_type = "text/plain; charset=utf-8"
    elif ext == ".csv":
        media_type = "text/csv; charset=utf-8"

    return FileResponse(str(target_path), media_type=media_type)


def _audio_temp_suffix(filename: Optional[str], default: str = ".bin") -> str:
    suffix = Path(filename or "").suffix.lower()
    if suffix and re_match_ascii_suffix(suffix):
        return suffix
    return default


def re_match_ascii_suffix(suffix: str) -> bool:
    return bool(suffix) and all(ch.isalnum() or ch == "." for ch in suffix) and len(suffix) <= 10


@app.get("/api/audio/formats")
async def get_audio_formats():
    """Trả về danh sách định dạng âm thanh/video hỗ trợ cho Audio Studio."""
    return {
        "success": True,
        "formats": audio_converters.AUDIO_OUTPUT_FORMATS,
        "audio_extensions": sorted(audio_converters.SUPPORTED_AUDIO_EXTENSIONS),
        "video_extensions": sorted(audio_converters.SUPPORTED_VIDEO_EXTENSIONS),
        "ffmpeg_available": bool(audio_engine.find_ffmpeg()),
    }


@app.post("/api/audio/probe")
async def probe_audio_endpoint(file: UploadFile = File(...)):
    """Đọc thông tin kỹ thuật của tệp âm thanh/video."""
    if not file:
        return JSONResponse(status_code=400, content={"success": False, "error": "Chưa có tệp nào."})

    original_name = file.filename or "audio"
    suffix = _audio_temp_suffix(original_name)
    temp_path = UPLOADS_DIR / f"audio_probe_{uuid.uuid4().hex[:10]}{suffix}"
    try:
        with open(temp_path, "wb") as buffer:
            shutil.copyfileobj(file.file, buffer, length=1024 * 1024)
        info = await run_in_threadpool(audio_engine.probe_media, temp_path)
        info["filename"] = original_name
        return {"success": True, "info": info}
    except Exception as e:
        return JSONResponse(status_code=400, content={"success": False, "error": str(e)})
    finally:
        if temp_path.exists():
            try:
                temp_path.unlink()
            except Exception:
                pass


@app.post("/api/audio/convert")
async def convert_audio_endpoint(
    request: Request,
    files: List[UploadFile] = File(...),
    target_format: str = Form("mp3"),
    bitrate_kbps: Optional[int] = Form(192),
    sample_rate: Optional[int] = Form(None),
    channels: Optional[int] = Form(None),
    normalize_loudness: bool = Form(False),
    strip_metadata: bool = Form(False),
    user: Optional[User] = Depends(current_optional_user),
    session: AsyncSession = Depends(get_async_session),
):
    """Chuyển đổi hàng loạt tệp âm thanh/video sang định dạng âm thanh."""
    if not files:
        return JSONResponse(status_code=400, content={"success": False, "error": "Không có tệp nào được tải lên."})

    total_bytes = sum(getattr(f, "size", 0) or 0 for f in files)
    await check_and_log_cloud_quota(
        session,
        user,
        request,
        tool_id="audio_convert",
        file_count=len(files),
        total_bytes=total_bytes,
    )

    batch_id = uuid.uuid4().hex[:10]
    results = []
    batch_all_output_files = []

    for idx, upload_file in enumerate(files):
        original_name = upload_file.filename or f"audio_{idx}"
        suffix = _audio_temp_suffix(original_name)
        temp_input_path = UPLOADS_DIR / f"audio_conv_{batch_id}_{idx}{suffix}"
        try:
            with open(temp_input_path, "wb") as buffer:
                shutil.copyfileobj(upload_file.file, buffer, length=1024 * 1024)

            conv_result: ConversionResult = await run_in_threadpool(
                audio_converters.convert_audio,
                input_path=temp_input_path,
                output_dir=OUTPUT_DIR,
                target_format=target_format,
                bitrate_kbps=bitrate_kbps,
                sample_rate=sample_rate,
                channels=channels,
                normalize_loudness=normalize_loudness,
                strip_metadata=strip_metadata,
                original_filename=original_name,
                batch_prefix=batch_id,
            )

            item = {
                "original_name": original_name,
                "success": conv_result.success,
                "message": conv_result.message,
                "error": conv_result.error,
            }
            if conv_result.success:
                extra = conv_result.extra_data or {}
                rel_path = extra.get("relative_path", "")
                if rel_path:
                    batch_all_output_files.append(
                        (OUTPUT_DIR / rel_path, extra.get("filename", Path(rel_path).name))
                    )
                item.update({
                    "filename": extra.get("filename", ""),
                    "relative_path": rel_path,
                    "size_bytes": extra.get("size_bytes", 0),
                    "duration": extra.get("duration", 0),
                    "mime_type": extra.get("mime_type", ""),
                    "download_url": extra.get("download_url", ""),
                    "preview_url": extra.get("preview_url", ""),
                })
            results.append(item)
        except Exception as e:
            results.append({
                "original_name": original_name,
                "success": False,
                "message": "",
                "error": f"Lỗi hệ thống: {str(e)}",
            })
        finally:
            if temp_input_path.exists():
                try:
                    temp_input_path.unlink()
                except Exception:
                    pass

    batch_store[batch_id] = batch_all_output_files
    success_count = sum(1 for r in results if r["success"])

    return {
        "success": success_count > 0,
        "batch_id": batch_id,
        "total": len(results),
        "success_count": success_count,
        "error_count": len(results) - success_count,
        "has_outputs": len(batch_all_output_files) > 0,
        "results": results,
    }


@app.post("/api/audio/trim")
async def trim_audio_endpoint(
    request: Request,
    file: UploadFile = File(...),
    start_sec: float = Form(0.0),
    end_sec: float = Form(1.0),
    target_format: Optional[str] = Form(None),
    bitrate_kbps: Optional[int] = Form(192),
    user: Optional[User] = Depends(current_optional_user),
    session: AsyncSession = Depends(get_async_session),
):
    """Cắt một đoạn âm thanh từ tệp tải lên."""
    if not file:
        return JSONResponse(status_code=400, content={"success": False, "error": "Chưa có tệp nào."})

    await check_and_log_cloud_quota(
        session,
        user,
        request,
        tool_id="audio_trim",
        file_count=1,
        total_bytes=getattr(file, "size", 0) or 0,
    )

    batch_id = uuid.uuid4().hex[:10]
    original_name = file.filename or "audio"
    suffix = _audio_temp_suffix(original_name)
    temp_path = UPLOADS_DIR / f"audio_trim_{batch_id}{suffix}"
    try:
        with open(temp_path, "wb") as buffer:
            shutil.copyfileobj(file.file, buffer, length=1024 * 1024)

        res: ConversionResult = await run_in_threadpool(
            audio_converters.trim_audio,
            input_path=temp_path,
            output_dir=OUTPUT_DIR,
            start_sec=start_sec,
            end_sec=end_sec,
            target_format=target_format,
            bitrate_kbps=bitrate_kbps,
            original_filename=original_name,
            batch_prefix=batch_id,
        )
        if not res.success:
            return JSONResponse(status_code=400, content={"success": False, "error": res.error})

        extra = res.extra_data or {}
        rel_path = extra.get("relative_path", "")
        if rel_path:
            batch_store[batch_id] = [(OUTPUT_DIR / rel_path, extra.get("filename", Path(rel_path).name))]

        return {
            "success": True,
            "batch_id": batch_id,
            "filename": extra.get("filename", ""),
            "relative_path": rel_path,
            "download_url": extra.get("download_url", ""),
            "preview_url": extra.get("preview_url", ""),
            "size_bytes": extra.get("size_bytes", 0),
            "duration": extra.get("duration", 0),
        }
    except Exception as e:
        return JSONResponse(status_code=400, content={"success": False, "error": str(e)})
    finally:
        if temp_path.exists():
            try:
                temp_path.unlink()
            except Exception:
                pass


@app.post("/api/audio/merge")
async def merge_audio_endpoint(
    request: Request,
    files: List[UploadFile] = File(...),
    target_format: str = Form("mp3"),
    bitrate_kbps: Optional[int] = Form(192),
    normalize_loudness: bool = Form(False),
    output_name: str = Form("merged_audio"),
    user: Optional[User] = Depends(current_optional_user),
    session: AsyncSession = Depends(get_async_session),
):
    """Ghép nhiều tệp âm thanh thành một tệp duy nhất."""
    if not files or len(files) < 2:
        return JSONResponse(status_code=400, content={"success": False, "error": "Cần ít nhất 2 tệp âm thanh để ghép."})

    total_bytes = sum(getattr(f, "size", 0) or 0 for f in files)
    await check_and_log_cloud_quota(
        session,
        user,
        request,
        tool_id="audio_merge",
        file_count=len(files),
        total_bytes=total_bytes,
    )

    batch_id = uuid.uuid4().hex[:10]
    temp_paths: List[Path] = []
    try:
        for idx, upload_file in enumerate(files):
            suffix = _audio_temp_suffix(upload_file.filename, default=".bin")
            temp_path = UPLOADS_DIR / f"audio_merge_{batch_id}_{idx}{suffix}"
            with open(temp_path, "wb") as buffer:
                shutil.copyfileobj(upload_file.file, buffer, length=1024 * 1024)
            temp_paths.append(temp_path)

        res: ConversionResult = await run_in_threadpool(
            audio_converters.merge_audios,
            input_paths=temp_paths,
            output_dir=OUTPUT_DIR,
            target_format=target_format,
            bitrate_kbps=bitrate_kbps,
            normalize_loudness=normalize_loudness,
            output_name=output_name,
            batch_prefix=batch_id,
        )
        if not res.success:
            return JSONResponse(status_code=400, content={"success": False, "error": res.error})

        extra = res.extra_data or {}
        rel_path = extra.get("relative_path", "")
        if rel_path:
            batch_store[batch_id] = [(OUTPUT_DIR / rel_path, extra.get("filename", Path(rel_path).name))]

        return {
            "success": True,
            "batch_id": batch_id,
            "filename": extra.get("filename", ""),
            "relative_path": rel_path,
            "download_url": extra.get("download_url", ""),
            "preview_url": extra.get("preview_url", ""),
            "size_bytes": extra.get("size_bytes", 0),
            "duration": extra.get("duration", 0),
            "input_count": len(temp_paths),
        }
    except Exception as e:
        return JSONResponse(status_code=400, content={"success": False, "error": str(e)})
    finally:
        for p in temp_paths:
            if p.exists():
                try:
                    p.unlink()
                except Exception:
                    pass


@app.get("/api/video/formats")
async def get_video_formats():
    """Trả về danh sách định dạng video hỗ trợ và trạng thái FFmpeg."""
    return {
        "success": True,
        "formats": video_converters.VIDEO_OUTPUT_FORMATS,
        "video_extensions": sorted(video_converters.SUPPORTED_VIDEO_EXTENSIONS),
        "subtitle_formats": list(video_converters.SUBTITLE_OUTPUT_FORMATS.keys()),
        "ffmpeg_available": bool(audio_engine.find_ffmpeg()),
    }


@app.post("/api/video/probe")
async def video_probe_endpoint(
    request: Request,
    file: UploadFile = File(...),
    user: Optional[User] = Depends(current_optional_user),
    session: AsyncSession = Depends(get_async_session),
):
    """Phân tích thông số video (kích thước, fps, codec, kênh âm thanh, phụ đề)."""
    if not file:
        return JSONResponse(status_code=400, content={"success": False, "error": "Chưa có tệp nào."})

    await check_and_log_cloud_quota(
        session, user, request, tool_id="video_probe", file_count=1, total_bytes=getattr(file, "size", 0) or 0
    )

    batch_id = uuid.uuid4().hex[:10]
    suffix = Path(file.filename or "video.mp4").suffix.lower() or ".mp4"
    temp_path = UPLOADS_DIR / f"video_{batch_id}{suffix}"
    try:
        with open(temp_path, "wb") as buffer:
            shutil.copyfileobj(file.file, buffer, length=1024 * 1024)
        info = await run_in_threadpool(audio_engine.probe_media, temp_path)
        return {"success": True, "info": info}
    except Exception as exc:
        return JSONResponse(status_code=400, content={"success": False, "error": str(exc)})
    finally:
        if temp_path.exists():
            try:
                temp_path.unlink()
            except Exception:
                pass


@app.post("/api/video/convert")
async def video_convert_endpoint(
    request: Request,
    file: UploadFile = File(...),
    target_format: str = Form("mp4"),
    vcodec: str = Form("auto"),
    resolution_height: Optional[int] = Form(None),
    fps: Optional[int] = Form(None),
    crf: Optional[int] = Form(23),
    target_mb: Optional[float] = Form(None),
    mute_audio: bool = Form(False),
    user: Optional[User] = Depends(current_optional_user),
    session: AsyncSession = Depends(get_async_session),
):
    """Chuyển đổi và nén video (CRF hoặc Target MB)."""
    if not file:
        return JSONResponse(status_code=400, content={"success": False, "error": "Chưa có tệp nào."})

    await check_and_log_cloud_quota(
        session, user, request, tool_id="video_convert", file_count=1, total_bytes=getattr(file, "size", 0) or 0
    )

    batch_id = uuid.uuid4().hex[:10]
    original_name = file.filename or "video.mp4"
    suffix = Path(original_name).suffix.lower() or ".mp4"
    temp_path = UPLOADS_DIR / f"video_{batch_id}{suffix}"
    try:
        with open(temp_path, "wb") as buffer:
            shutil.copyfileobj(file.file, buffer, length=1024 * 1024)

        res: ConversionResult = await run_in_threadpool(
            video_converters.convert_video,
            input_path=temp_path,
            output_dir=OUTPUT_DIR,
            target_format=target_format,
            vcodec=vcodec,
            resolution_height=resolution_height,
            fps=fps,
            crf=crf,
            target_mb=target_mb,
            mute_audio=mute_audio,
            original_filename=original_name,
            batch_prefix=batch_id,
        )
        if not res.success:
            return JSONResponse(status_code=400, content={"success": False, "error": res.error})

        extra = res.extra_data or {}
        rel_path = extra.get("relative_path", "")
        if rel_path:
            batch_store[batch_id] = [(OUTPUT_DIR / rel_path, extra.get("filename", Path(rel_path).name))]

        return {"success": True, "batch_id": batch_id, "message": res.message, **extra}
    except Exception as exc:
        return JSONResponse(status_code=400, content={"success": False, "error": str(exc)})
    finally:
        if temp_path.exists():
            try:
                temp_path.unlink()
            except Exception:
                pass


@app.post("/api/video/to-gif")
async def video_to_gif_endpoint(
    request: Request,
    file: UploadFile = File(...),
    output_format: str = Form("gif"),
    fps: int = Form(12),
    width: int = Form(480),
    start_sec: float = Form(0.0),
    end_sec: Optional[float] = Form(None),
    quality: int = Form(75),
    user: Optional[User] = Depends(current_optional_user),
    session: AsyncSession = Depends(get_async_session),
):
    """Chuyển đổi video sang ảnh GIF (palettegen) hoặc Animated WebP."""
    if not file:
        return JSONResponse(status_code=400, content={"success": False, "error": "Chưa có tệp nào."})

    await check_and_log_cloud_quota(
        session, user, request, tool_id="video_to_gif", file_count=1, total_bytes=getattr(file, "size", 0) or 0
    )

    batch_id = uuid.uuid4().hex[:10]
    original_name = file.filename or "video.mp4"
    suffix = Path(original_name).suffix.lower() or ".mp4"
    temp_path = UPLOADS_DIR / f"video_{batch_id}{suffix}"
    try:
        with open(temp_path, "wb") as buffer:
            shutil.copyfileobj(file.file, buffer, length=1024 * 1024)

        res: ConversionResult = await run_in_threadpool(
            video_converters.video_to_gif_or_webp,
            input_path=temp_path,
            output_dir=OUTPUT_DIR,
            output_format=output_format,
            fps=fps,
            width=width,
            start_sec=start_sec,
            end_sec=end_sec,
            quality=quality,
            original_filename=original_name,
            batch_prefix=batch_id,
        )
        if not res.success:
            return JSONResponse(status_code=400, content={"success": False, "error": res.error})

        extra = res.extra_data or {}
        rel_path = extra.get("relative_path", "")
        if rel_path:
            batch_store[batch_id] = [(OUTPUT_DIR / rel_path, extra.get("filename", Path(rel_path).name))]

        return {"success": True, "batch_id": batch_id, "message": res.message, **extra}
    except Exception as exc:
        return JSONResponse(status_code=400, content={"success": False, "error": str(exc)})
    finally:
        if temp_path.exists():
            try:
                temp_path.unlink()
            except Exception:
                pass


@app.post("/api/video/trim")
async def video_trim_endpoint(
    request: Request,
    file: UploadFile = File(...),
    start_sec: float = Form(...),
    end_sec: float = Form(...),
    fast_copy: bool = Form(True),
    target_format: Optional[str] = Form(None),
    user: Optional[User] = Depends(current_optional_user),
    session: AsyncSession = Depends(get_async_session),
):
    """Cắt video theo khoảng thời gian (fast copy hoặc re-encode)."""
    if not file:
        return JSONResponse(status_code=400, content={"success": False, "error": "Chưa có tệp nào."})

    await check_and_log_cloud_quota(
        session, user, request, tool_id="video_trim", file_count=1, total_bytes=getattr(file, "size", 0) or 0
    )

    batch_id = uuid.uuid4().hex[:10]
    original_name = file.filename or "video.mp4"
    suffix = Path(original_name).suffix.lower() or ".mp4"
    temp_path = UPLOADS_DIR / f"video_{batch_id}{suffix}"
    try:
        with open(temp_path, "wb") as buffer:
            shutil.copyfileobj(file.file, buffer, length=1024 * 1024)

        res: ConversionResult = await run_in_threadpool(
            video_converters.trim_video,
            input_path=temp_path,
            output_dir=OUTPUT_DIR,
            start_sec=start_sec,
            end_sec=end_sec,
            fast_copy=fast_copy,
            target_format=target_format,
            original_filename=original_name,
            batch_prefix=batch_id,
        )
        if not res.success:
            return JSONResponse(status_code=400, content={"success": False, "error": res.error})

        extra = res.extra_data or {}
        rel_path = extra.get("relative_path", "")
        if rel_path:
            batch_store[batch_id] = [(OUTPUT_DIR / rel_path, extra.get("filename", Path(rel_path).name))]

        return {"success": True, "batch_id": batch_id, "message": res.message, **extra}
    except Exception as exc:
        return JSONResponse(status_code=400, content={"success": False, "error": str(exc)})
    finally:
        if temp_path.exists():
            try:
                temp_path.unlink()
            except Exception:
                pass


@app.post("/api/video/extract-subtitles")
async def video_extract_subtitles_endpoint(
    request: Request,
    file: UploadFile = File(...),
    sub_index: int = Form(0),
    target_format: str = Form("srt"),
    user: Optional[User] = Depends(current_optional_user),
    session: AsyncSession = Depends(get_async_session),
):
    """Trích xuất phụ đề văn bản (SRT, VTT, ASS) từ video."""
    if not file:
        return JSONResponse(status_code=400, content={"success": False, "error": "Chưa có tệp nào."})

    await check_and_log_cloud_quota(
        session, user, request, tool_id="video_extract_subtitles", file_count=1, total_bytes=getattr(file, "size", 0) or 0
    )

    batch_id = uuid.uuid4().hex[:10]
    original_name = file.filename or "video.mkv"
    suffix = Path(original_name).suffix.lower() or ".mkv"
    temp_path = UPLOADS_DIR / f"video_{batch_id}{suffix}"
    try:
        with open(temp_path, "wb") as buffer:
            shutil.copyfileobj(file.file, buffer, length=1024 * 1024)

        res: ConversionResult = await run_in_threadpool(
            video_converters.extract_subtitle,
            input_path=temp_path,
            output_dir=OUTPUT_DIR,
            sub_index=sub_index,
            target_format=target_format,
            original_filename=original_name,
            batch_prefix=batch_id,
        )
        if not res.success:
            return JSONResponse(status_code=400, content={"success": False, "error": res.error})

        extra = res.extra_data or {}
        rel_path = extra.get("relative_path", "")
        if rel_path:
            batch_store[batch_id] = [(OUTPUT_DIR / rel_path, extra.get("filename", Path(rel_path).name))]

        return {"success": True, "batch_id": batch_id, "message": res.message, **extra}
    except Exception as exc:
        return JSONResponse(status_code=400, content={"success": False, "error": str(exc)})
    finally:
        if temp_path.exists():
            try:
                temp_path.unlink()
            except Exception:
                pass


# ═══════════════════════════════════════════════════════════════════════════
# Data & Font Converters API (v0.6.0)
# ═══════════════════════════════════════════════════════════════════════════

@app.get("/api/data/formats")
async def data_formats_endpoint():
    """Danh sách định dạng dữ liệu hỗ trợ chuyển đổi 2 chiều."""
    return {
        "success": True,
        "formats": list(data_converters.DATA_FORMATS.values()),
    }


@app.post("/api/data/convert")
async def data_convert_endpoint(
    request: Request,
    file: Optional[UploadFile] = File(None),
    text_content: Optional[str] = Form(None),
    source_format: Optional[str] = Form(None),
    target_format: str = Form("json"),
    pretty: bool = Form(True),
    delimiter: str = Form(","),
    flatten_nested: bool = Form(True),
    user: Optional[User] = Depends(current_optional_user),
    session: AsyncSession = Depends(get_async_session),
):
    """Chuyển đổi dữ liệu (file upload hoặc paste text) giữa JSON/YAML/XML/TOML/CSV/XLSX."""
    if file is None and (text_content is None or not text_content.strip()):
        return JSONResponse(
            status_code=400,
            content={"success": False, "error": "Cần tải tệp lên hoặc dán nội dung dữ liệu."},
        )

    total_bytes = (getattr(file, "size", 0) or 0) if file is not None else len((text_content or "").encode("utf-8"))
    await check_and_log_cloud_quota(
        session, user, request, tool_id="data_convert", file_count=1, total_bytes=total_bytes
    )

    batch_id = uuid.uuid4().hex[:10]
    temp_in: Optional[Path] = None
    try:
        target_fmt = data_converters.normalize_data_format(target_format)
        meta = data_converters.DATA_FORMATS[target_fmt]
        out_ext = meta["ext"]
        out_dir = OUTPUT_DIR / f"data_{batch_id}"
        out_dir.mkdir(parents=True, exist_ok=True)

        if file is not None and file.filename:
            original_name = file.filename
            stem = Path(original_name).stem or "data"
            in_suffix = Path(original_name).suffix.lower() or ".txt"
            temp_in = UPLOADS_DIR / f"data_{batch_id}{in_suffix}"
            with open(temp_in, "wb") as buffer:
                shutil.copyfileobj(file.file, buffer, length=1024 * 1024)
            out_filename = f"{stem}{out_ext}"
            out_path = out_dir / out_filename
            info = await run_in_threadpool(
                data_converters.convert_data_file,
                str(temp_in),
                str(out_path),
                target_fmt,
                source_format or None,
                pretty,
                delimiter or ",",
                flatten_nested,
            )
            out_bytes = out_path.read_bytes()
            detected_source = info["source_format"]
        else:
            if not source_format:
                return JSONResponse(
                    status_code=400,
                    content={"success": False, "error": "Cần chọn định dạng nguồn khi dán văn bản."},
                )
            detected_source = data_converters.normalize_data_format(source_format)
            out_bytes, out_ext, _mime = await run_in_threadpool(
                data_converters.convert_data_text,
                text_content or "",
                detected_source,
                target_fmt,
                pretty,
                delimiter or ",",
                flatten_nested,
            )
            out_filename = f"converted_{batch_id}{out_ext}"
            out_path = out_dir / out_filename
            out_path.write_bytes(out_bytes)

        rel_path = f"data_{batch_id}/{out_filename}"
        batch_store[batch_id] = [(out_path, out_filename)]
        preview_text: Optional[str] = None
        if target_fmt != "xlsx" and len(out_bytes) <= 64 * 1024:
            preview_text = out_bytes.decode("utf-8", errors="replace")

        return {
            "success": True,
            "batch_id": batch_id,
            "filename": out_filename,
            "source_format": detected_source,
            "target_format": target_fmt,
            "mime_type": meta["mime"],
            "output_size": len(out_bytes),
            "download_url": f"/api/download/{rel_path}",
            "preview_url": f"/api/preview/{rel_path}" if target_fmt != "xlsx" else None,
            "preview_text": preview_text,
        }
    except Exception as exc:
        return JSONResponse(status_code=400, content={"success": False, "error": str(exc)})
    finally:
        if temp_in is not None and temp_in.exists():
            try:
                temp_in.unlink()
            except Exception:
                pass


@app.get("/api/fonts/formats")
async def font_formats_endpoint():
    """Danh sách định dạng font hỗ trợ chuyển đổi."""
    return {
        "success": True,
        "formats": list(font_converters.FONT_FORMATS.values()),
    }


@app.post("/api/fonts/inspect")
async def font_inspect_endpoint(file: UploadFile = File(...)):
    """Đọc metadata font chữ và kiểm tra hỗ trợ ký tự tiếng Việt."""
    if not file:
        return JSONResponse(status_code=400, content={"success": False, "error": "Chưa có tệp font."})

    batch_id = uuid.uuid4().hex[:10]
    suffix = Path(file.filename or "font.ttf").suffix.lower() or ".ttf"
    temp_in = UPLOADS_DIR / f"font_{batch_id}{suffix}"
    try:
        with open(temp_in, "wb") as buffer:
            shutil.copyfileobj(file.file, buffer, length=1024 * 1024)
        info = await run_in_threadpool(font_converters.inspect_font, str(temp_in))
        return {"success": True, "filename": file.filename or temp_in.name, **info}
    except Exception as exc:
        return JSONResponse(status_code=400, content={"success": False, "error": str(exc)})
    finally:
        if temp_in.exists():
            try:
                temp_in.unlink()
            except Exception:
                pass


@app.post("/api/fonts/convert")
async def font_convert_endpoint(
    request: Request,
    file: UploadFile = File(...),
    target_format: str = Form("woff2"),
    user: Optional[User] = Depends(current_optional_user),
    session: AsyncSession = Depends(get_async_session),
):
    """Chuyển đổi font TTF/OTF/WOFF/WOFF2 và sinh đoạn CSS @font-face."""
    if not file:
        return JSONResponse(status_code=400, content={"success": False, "error": "Chưa có tệp font."})

    await check_and_log_cloud_quota(
        session, user, request, tool_id="font_convert", file_count=1, total_bytes=getattr(file, "size", 0) or 0
    )

    batch_id = uuid.uuid4().hex[:10]
    original_name = file.filename or "font.ttf"
    stem = Path(original_name).stem or "font"
    in_suffix = Path(original_name).suffix.lower() or ".ttf"
    temp_in = UPLOADS_DIR / f"font_{batch_id}{in_suffix}"
    try:
        target_fmt = font_converters.normalize_font_format(target_format)
        meta = font_converters.FONT_FORMATS[target_fmt]
        with open(temp_in, "wb") as buffer:
            shutil.copyfileobj(file.file, buffer, length=1024 * 1024)

        out_dir = OUTPUT_DIR / f"font_{batch_id}"
        out_dir.mkdir(parents=True, exist_ok=True)
        out_filename = f"{stem}{meta['ext']}"
        out_path = out_dir / out_filename

        result = await run_in_threadpool(
            font_converters.convert_font,
            str(temp_in),
            str(out_path),
            target_fmt,
        )
        rel_path = f"font_{batch_id}/{out_filename}"
        batch_store[batch_id] = [(out_path, out_filename)]
        return {
            "success": True,
            "batch_id": batch_id,
            "filename": out_filename,
            "mime_type": meta["mime"],
            "download_url": f"/api/download/{rel_path}",
            **{k: v for k, v in result.items() if k not in {"input_path", "output_path"}},
        }
    except Exception as exc:
        return JSONResponse(status_code=400, content={"success": False, "error": str(exc)})
    finally:
        if temp_in.exists():
            try:
                temp_in.unlink()
            except Exception:
                pass


# ═══════════════════════════════════════════════════════════════════════════
# Archive & E-book/Comic Converters API (v0.6.0)
# ═══════════════════════════════════════════════════════════════════════════

@app.get("/api/archives/formats")
async def archive_formats_endpoint():
    """Danh sách định dạng kho lưu trữ hỗ trợ."""
    return {
        "success": True,
        "formats": list(archive_converters.ARCHIVE_FORMATS.values()),
    }


@app.post("/api/archives/inspect")
async def archive_inspect_endpoint(
    file: UploadFile = File(...),
    password: Optional[str] = Form(None),
):
    """Xem danh sách tệp bên trong kho lưu trữ (có bảo vệ Zip Slip/Zip Bomb)."""
    if not file:
        return JSONResponse(status_code=400, content={"success": False, "error": "Chưa có tệp nén."})

    batch_id = uuid.uuid4().hex[:10]
    original_name = file.filename or "archive.zip"
    temp_in = UPLOADS_DIR / f"arc_{batch_id}_{Path(original_name).name}"
    try:
        with open(temp_in, "wb") as buffer:
            shutil.copyfileobj(file.file, buffer, length=1024 * 1024)
        info = await run_in_threadpool(
            archive_converters.inspect_archive,
            str(temp_in),
            password or None,
        )
        return {"success": True, "filename": original_name, **info}
    except Exception as exc:
        return JSONResponse(status_code=400, content={"success": False, "error": str(exc)})
    finally:
        if temp_in.exists():
            try:
                temp_in.unlink()
            except Exception:
                pass


@app.post("/api/archives/repack")
async def archive_repack_endpoint(
    request: Request,
    file: UploadFile = File(...),
    target_format: str = Form("zip"),
    password: Optional[str] = Form(None),
    output_password: Optional[str] = Form(None),
    user: Optional[User] = Depends(current_optional_user),
    session: AsyncSession = Depends(get_async_session),
):
    """Giải nén an toàn và đóng gói lại sang định dạng đích (ZIP/7Z/TAR.*)."""
    if not file:
        return JSONResponse(status_code=400, content={"success": False, "error": "Chưa có tệp nén."})

    await check_and_log_cloud_quota(
        session, user, request, tool_id="archive_repack", file_count=1, total_bytes=getattr(file, "size", 0) or 0
    )

    batch_id = uuid.uuid4().hex[:10]
    original_name = file.filename or "archive.zip"
    temp_in = UPLOADS_DIR / f"arc_{batch_id}_{Path(original_name).name}"
    try:
        target_fmt = archive_converters.normalize_archive_format(target_format)
        meta = archive_converters.ARCHIVE_FORMATS[target_fmt]
        if not meta.get("can_create", False):
            return JSONResponse(
                status_code=400,
                content={"success": False, "error": f"Không hỗ trợ tạo gói nén định dạng {target_fmt.upper()}."},
            )
        with open(temp_in, "wb") as buffer:
            shutil.copyfileobj(file.file, buffer, length=1024 * 1024)

        stem = Path(original_name).name
        for known_ext in (".tar.gz", ".tar.bz2", ".tar.xz", ".tgz", ".tbz2", ".txz", ".zip", ".7z", ".rar", ".tar"):
            if stem.lower().endswith(known_ext):
                stem = stem[: -len(known_ext)]
                break
        stem = stem or "archive"

        out_dir = OUTPUT_DIR / f"arc_{batch_id}"
        out_dir.mkdir(parents=True, exist_ok=True)
        out_filename = f"{stem}{meta['ext']}"
        out_path = out_dir / out_filename

        result = await run_in_threadpool(
            archive_converters.repack_archive,
            str(temp_in),
            str(out_path),
            target_fmt,
            password or None,
            output_password or None,
        )
        rel_path = f"arc_{batch_id}/{out_filename}"
        batch_store[batch_id] = [(out_path, out_filename)]
        return {
            "success": True,
            "batch_id": batch_id,
            "filename": out_filename,
            "mime_type": meta["mime"],
            "download_url": f"/api/download/{rel_path}",
            **result,
        }
    except Exception as exc:
        return JSONResponse(status_code=400, content={"success": False, "error": str(exc)})
    finally:
        if temp_in.exists():
            try:
                temp_in.unlink()
            except Exception:
                pass


@app.post("/api/archives/create")
async def archive_create_endpoint(
    request: Request,
    files: List[UploadFile] = File(...),
    target_format: str = Form("zip"),
    archive_name: str = Form("verta_bundle"),
    password: Optional[str] = Form(None),
    user: Optional[User] = Depends(current_optional_user),
    session: AsyncSession = Depends(get_async_session),
):
    """Gom nhiều tệp tải lên thành một gói nén (ZIP, 7Z có mật khẩu, TAR.*)."""
    if not files:
        return JSONResponse(status_code=400, content={"success": False, "error": "Chưa có tệp nào."})

    total_bytes = sum((getattr(f, "size", 0) or 0) for f in files)
    await check_and_log_cloud_quota(
        session, user, request, tool_id="archive_create", file_count=len(files), total_bytes=total_bytes
    )

    batch_id = uuid.uuid4().hex[:10]
    temp_dir = UPLOADS_DIR / f"arc_create_{batch_id}"
    temp_dir.mkdir(parents=True, exist_ok=True)
    try:
        target_fmt = archive_converters.normalize_archive_format(target_format)
        meta = archive_converters.ARCHIVE_FORMATS[target_fmt]
        if not meta.get("can_create", False):
            return JSONResponse(
                status_code=400,
                content={"success": False, "error": f"Không hỗ trợ tạo gói nén định dạng {target_fmt.upper()}."},
            )

        input_pairs: List[Tuple[str, str]] = []
        used_names: Dict[str, int] = {}
        for idx, up in enumerate(files):
            raw_name = Path(up.filename or f"file_{idx + 1}").name or f"file_{idx + 1}"
            count = used_names.get(raw_name, 0)
            used_names[raw_name] = count + 1
            arcname = f"{Path(raw_name).stem}_{count}{Path(raw_name).suffix}" if count else raw_name
            disk_path = temp_dir / f"{idx}_{raw_name}"
            with open(disk_path, "wb") as buffer:
                shutil.copyfileobj(up.file, buffer, length=1024 * 1024)
            input_pairs.append((str(disk_path), arcname))

        safe_stem = Path((archive_name or "verta_bundle").strip()).stem or "verta_bundle"
        out_dir = OUTPUT_DIR / f"arc_{batch_id}"
        out_dir.mkdir(parents=True, exist_ok=True)
        out_filename = f"{safe_stem}{meta['ext']}"
        out_path = out_dir / out_filename

        result = await run_in_threadpool(
            archive_converters.create_archive,
            input_pairs,
            str(out_path),
            target_fmt,
            password or None,
        )
        rel_path = f"arc_{batch_id}/{out_filename}"
        batch_store[batch_id] = [(out_path, out_filename)]
        return {
            "success": True,
            "batch_id": batch_id,
            "filename": out_filename,
            "mime_type": meta["mime"],
            "download_url": f"/api/download/{rel_path}",
            **result,
        }
    except Exception as exc:
        return JSONResponse(status_code=400, content={"success": False, "error": str(exc)})
    finally:
        if temp_dir.exists():
            shutil.rmtree(temp_dir, ignore_errors=True)


@app.get("/api/ebooks/formats")
async def ebook_formats_endpoint():
    """Danh sách định dạng E-book & Truyện tranh hỗ trợ."""
    return {
        "success": True,
        "input_formats": list(ebook_converters.EBOOK_INPUT_FORMATS.values()),
        "output_formats": list(ebook_converters.EBOOK_OUTPUT_FORMATS.values()),
    }


@app.post("/api/ebooks/inspect")
async def ebook_inspect_endpoint(file: UploadFile = File(...)):
    """Đọc metadata sách điện tử hoặc truyện tranh (tên, tác giả, số chương/trang)."""
    if not file:
        return JSONResponse(status_code=400, content={"success": False, "error": "Chưa có tệp e-book."})

    batch_id = uuid.uuid4().hex[:10]
    original_name = file.filename or "book.epub"
    suffix = Path(original_name).suffix.lower() or ".epub"
    temp_in = UPLOADS_DIR / f"ebook_{batch_id}{suffix}"
    try:
        with open(temp_in, "wb") as buffer:
            shutil.copyfileobj(file.file, buffer, length=1024 * 1024)
        info = await run_in_threadpool(ebook_converters.inspect_ebook, str(temp_in))
        return {"success": True, "filename": original_name, **info}
    except Exception as exc:
        return JSONResponse(status_code=400, content={"success": False, "error": str(exc)})
    finally:
        if temp_in.exists():
            try:
                temp_in.unlink()
            except Exception:
                pass


@app.post("/api/ebooks/convert")
async def ebook_convert_endpoint(
    request: Request,
    file: UploadFile = File(...),
    target_format: str = Form("pdf"),
    title: Optional[str] = Form(None),
    author: Optional[str] = Form(None),
    user: Optional[User] = Depends(current_optional_user),
    session: AsyncSession = Depends(get_async_session),
):
    """Chuyển đổi E-book & Truyện tranh sang EPUB/PDF/HTML/TXT/DOCX/CBZ."""
    if not file:
        return JSONResponse(status_code=400, content={"success": False, "error": "Chưa có tệp e-book."})

    await check_and_log_cloud_quota(
        session, user, request, tool_id="ebook_convert", file_count=1, total_bytes=getattr(file, "size", 0) or 0
    )

    batch_id = uuid.uuid4().hex[:10]
    original_name = file.filename or "book.epub"
    stem = Path(original_name).stem or "book"
    suffix = Path(original_name).suffix.lower() or ".epub"
    temp_in = UPLOADS_DIR / f"ebook_{batch_id}{suffix}"
    try:
        target_fmt = ebook_converters.normalize_ebook_format(target_format)
        meta = ebook_converters.EBOOK_OUTPUT_FORMATS[target_fmt]
        with open(temp_in, "wb") as buffer:
            shutil.copyfileobj(file.file, buffer, length=1024 * 1024)

        out_dir = OUTPUT_DIR / f"ebook_{batch_id}"
        out_dir.mkdir(parents=True, exist_ok=True)
        out_filename = f"{stem}{meta['ext']}"
        out_path = out_dir / out_filename

        result = await run_in_threadpool(
            ebook_converters.convert_ebook,
            str(temp_in),
            str(out_path),
            target_fmt,
            title.strip() if title and title.strip() else None,
            author.strip() if author and author.strip() else None,
        )
        rel_path = f"ebook_{batch_id}/{out_filename}"
        batch_store[batch_id] = [(out_path, out_filename)]
        return {
            "success": True,
            "batch_id": batch_id,
            "filename": out_filename,
            "mime_type": meta["mime"],
            "download_url": f"/api/download/{rel_path}",
            **result,
        }
    except Exception as exc:
        return JSONResponse(status_code=400, content={"success": False, "error": str(exc)})
    finally:
        if temp_in.exists():
            try:
                temp_in.unlink()
            except Exception:
                pass


# ═══════════════════════════════════════════════════════════════════════════
# User Presets & Conversion History API (v1.0.0)
# ═══════════════════════════════════════════════════════════════════════════

def _require_authenticated_user(user: Optional[User]) -> User:
    if user is None:
        raise HTTPException(status_code=401, detail="Vui lòng đăng nhập để sử dụng tính năng này.")
    return user


@app.get("/api/presets", response_model=List[PresetOut])
async def list_presets_endpoint(
    tool_id: Optional[str] = None,
    user: Optional[User] = Depends(current_optional_user),
    session: AsyncSession = Depends(get_async_session),
):
    """Danh sách preset đã lưu của người dùng hiện tại."""
    auth_user = _require_authenticated_user(user)
    return await presets_history.list_presets(session, auth_user, tool_id=tool_id)


@app.post("/api/presets", response_model=PresetOut, status_code=201)
async def create_preset_endpoint(
    payload: PresetCreate,
    user: Optional[User] = Depends(current_optional_user),
    session: AsyncSession = Depends(get_async_session),
):
    """Tạo preset chuyển đổi mới và đồng bộ Cloud."""
    auth_user = _require_authenticated_user(user)
    return await presets_history.create_preset(session, auth_user, payload)


@app.patch("/api/presets/{preset_id}", response_model=PresetOut)
async def update_preset_endpoint(
    preset_id: uuid.UUID,
    payload: PresetUpdate,
    user: Optional[User] = Depends(current_optional_user),
    session: AsyncSession = Depends(get_async_session),
):
    """Cập nhật tên, cấu hình hoặc trạng thái ghim của preset."""
    auth_user = _require_authenticated_user(user)
    return await presets_history.update_preset(session, auth_user, preset_id, payload)


@app.delete("/api/presets/{preset_id}")
async def delete_preset_endpoint(
    preset_id: uuid.UUID,
    user: Optional[User] = Depends(current_optional_user),
    session: AsyncSession = Depends(get_async_session),
):
    """Xóa preset của người dùng hiện tại."""
    auth_user = _require_authenticated_user(user)
    await presets_history.delete_preset(session, auth_user, preset_id)
    return {"success": True}


@app.get("/api/history", response_model=HistoryListOut)
async def list_history_endpoint(
    tool_id: Optional[str] = None,
    limit: int = 50,
    offset: int = 0,
    user: Optional[User] = Depends(current_optional_user),
    session: AsyncSession = Depends(get_async_session),
):
    """Xem lịch sử chuyển đổi của người dùng hiện tại."""
    auth_user = _require_authenticated_user(user)
    return await presets_history.list_user_history(
        session, auth_user, tool_id=tool_id, limit=limit, offset=offset
    )


@app.delete("/api/history")
async def clear_history_endpoint(
    user: Optional[User] = Depends(current_optional_user),
    session: AsyncSession = Depends(get_async_session),
):
    """Xóa toàn bộ lịch sử chuyển đổi của người dùng hiện tại."""
    auth_user = _require_authenticated_user(user)
    deleted = await presets_history.clear_user_history(session, auth_user)
    return {"success": True, "deleted": deleted}


# ═══════════════════════════════════════════════════════════════════════════
# Admin Dashboard API (v1.0.0)
# ═══════════════════════════════════════════════════════════════════════════

@app.get("/api/admin/overview", response_model=AdminOverviewOut)
async def admin_overview_endpoint(
    _admin: User = Depends(admin_service.require_admin_user),
    session: AsyncSession = Depends(get_async_session),
):
    """Tổng quan hệ thống dành riêng cho quản trị viên."""
    return await admin_service.get_admin_overview(session)


@app.get("/api/admin/users", response_model=AdminUserListOut)
async def admin_list_users_endpoint(
    q: Optional[str] = None,
    plan_tier: Optional[str] = None,
    limit: int = 50,
    offset: int = 0,
    _admin: User = Depends(admin_service.require_admin_user),
    session: AsyncSession = Depends(get_async_session),
):
    """Danh sách người dùng kèm số lượt chuyển đổi và lọc theo gói."""
    return await admin_service.list_admin_users(
        session, q=q, plan_tier=plan_tier, limit=limit, offset=offset
    )


@app.patch("/api/admin/users/{user_id}/plan", response_model=AdminUserItemOut)
async def admin_update_user_plan_endpoint(
    user_id: uuid.UUID,
    payload: AdminUserPlanUpdate,
    _admin: User = Depends(admin_service.require_admin_user),
    session: AsyncSession = Depends(get_async_session),
):
    """Cấp/hạ gói Free, Pro (kèm số ngày hết hạn) hoặc Admin cho người dùng."""
    return await admin_service.update_user_plan(session, user_id, payload)


@app.patch("/api/admin/plans/{plan_code}", response_model=PlanOut)
async def admin_update_plan_config_endpoint(
    plan_code: str,
    payload: AdminPlanConfigUpdate,
    _admin: User = Depends(admin_service.require_admin_user),
    session: AsyncSession = Depends(get_async_session),
):
    """Cập nhật giá và hạn mức gói (hoặc bật/tắt trạng thái mở bán gói Pro)."""
    return await admin_service.update_plan_config(session, plan_code, payload)


@app.get("/api/download-batch-zip/{batch_id}")
async def download_batch_zip(batch_id: str):
    """Đóng gói tất cả file kết quả của batch thành file ZIP để tải về toàn bộ, giữ nguyên cấu trúc thư mục."""
    file_list = batch_store.get(batch_id, [])
    if not file_list:
        raise HTTPException(status_code=404, detail="Không tìm thấy file kết quả cho batch này.")

    zip_filename = f"converted_files_{batch_id}.zip"
    zip_path = OUTPUT_DIR / zip_filename

    # Nén tất cả file vào ZIP (bật allowZip64 cho phép các file lớn vượt quá giới hạn 2GB/4GB)
    with zipfile.ZipFile(str(zip_path), "w", zipfile.ZIP_DEFLATED, allowZip64=True) as zipf:
        for item in file_list:
            if isinstance(item, (tuple, list)):
                file_path, arcname = item
            else:
                file_path = item
                arcname = file_path.name

            file_path = Path(file_path)
            if file_path.exists():
                zipf.write(str(file_path), arcname=arcname)

    return FileResponse(
        str(zip_path),
        media_type="application/zip",
        filename=zip_filename
    )


@app.post("/api/open-output-folder")
async def open_output_folder():
    """Tiện ích mở thư mục output trực tiếp trên File Explorer của Windows."""
    try:
        os.startfile(str(OUTPUT_DIR))
        return {"success": True, "message": "Đã mở thư mục output."}
    except Exception as e:
        return {"success": False, "message": str(e)}
