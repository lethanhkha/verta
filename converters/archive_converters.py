"""Chuyển đổi, kiểm tra và giải nén an toàn các định dạng kho lưu trữ.

Hỗ trợ: ZIP, 7Z, RAR (đọc/giải nén/đóng gói lại), TAR, TAR.GZ (.tgz),
TAR.BZ2 và TAR.XZ.
"""

from __future__ import annotations

import shutil
import stat
import subprocess
import tarfile
import zipfile
from pathlib import Path, PureWindowsPath
from typing import Iterable

import py7zr


ARCHIVE_FORMATS: dict[str, dict[str, object]] = {
    "zip": {
        "id": "zip",
        "label": "ZIP",
        "ext": ".zip",
        "mime": "application/zip",
        "can_create": True,
    },
    "7z": {
        "id": "7z",
        "label": "7-Zip (7Z)",
        "ext": ".7z",
        "mime": "application/x-7z-compressed",
        "can_create": True,
    },
    "rar": {
        "id": "rar",
        "label": "RAR",
        "ext": ".rar",
        "mime": "application/vnd.rar",
        "can_create": False,
    },
    "tar": {
        "id": "tar",
        "label": "TAR",
        "ext": ".tar",
        "mime": "application/x-tar",
        "can_create": True,
    },
    "tar.gz": {
        "id": "tar.gz",
        "label": "TAR.GZ (Gzip)",
        "ext": ".tar.gz",
        "mime": "application/gzip",
        "can_create": True,
    },
    "tar.bz2": {
        "id": "tar.bz2",
        "label": "TAR.BZ2 (Bzip2)",
        "ext": ".tar.bz2",
        "mime": "application/x-bzip2",
        "can_create": True,
    },
    "tar.xz": {
        "id": "tar.xz",
        "label": "TAR.XZ (XZ)",
        "ext": ".tar.xz",
        "mime": "application/x-xz",
        "can_create": True,
    },
}

# Giới hạn chống Zip Bomb
MAX_EXTRACT_FILES = 2000
MAX_EXTRACT_BYTES = 500 * 1024 * 1024  # 500 MB

_ARCHIVE_ALIASES: dict[str, str] = {
    "tgz": "tar.gz",
    "gz": "tar.gz",
    "targz": "tar.gz",
    "tar-gz": "tar.gz",
    "tbz": "tar.bz2",
    "tbz2": "tar.bz2",
    "bz2": "tar.bz2",
    "bzip2": "tar.bz2",
    "tarbz2": "tar.bz2",
    "txz": "tar.xz",
    "xz": "tar.xz",
    "tarxz": "tar.xz",
    "7zip": "7z",
    "7-zip": "7z",
    "sevenzip": "7z",
    "application/zip": "zip",
    "application/x-zip-compressed": "zip",
    "application/x-zip": "zip",
    "application/x-7z-compressed": "7z",
    "application/vnd.rar": "rar",
    "application/x-rar": "rar",
    "application/x-rar-compressed": "rar",
    "application/x-tar": "tar",
    "application/gzip": "tar.gz",
    "application/x-gzip": "tar.gz",
    "application/x-bzip2": "tar.bz2",
    "application/x-xz": "tar.xz",
}

_TAR_MODES = {
    "tar": "w",
    "tar.gz": "w:gz",
    "tar.bz2": "w:bz2",
    "tar.xz": "w:xz",
}


# ---------------------------------------------------------------------------
# Chuẩn hóa / nhận diện định dạng
# ---------------------------------------------------------------------------


def normalize_archive_format(fmt: str) -> str:
    """Chuẩn hóa định dạng kho lưu trữ (id, phần mở rộng hoặc MIME type)."""
    if not isinstance(fmt, str) or not fmt.strip():
        raise ValueError("Định dạng kho lưu trữ không được để trống.")
    raw = fmt.strip().lower()
    if raw in ARCHIVE_FORMATS:
        return raw
    bare = raw.lstrip(".")
    if bare in ARCHIVE_FORMATS:
        return bare
    # ".tar.gz" -> bare = "tar.gz"; ".tgz" -> "tgz"
    if bare in _ARCHIVE_ALIASES:
        return _ARCHIVE_ALIASES[bare]
    if raw in _ARCHIVE_ALIASES:
        return _ARCHIVE_ALIASES[raw]
    supported = ", ".join(ARCHIVE_FORMATS.keys())
    raise ValueError(
        f"Định dạng kho lưu trữ không được hỗ trợ: {fmt!r}. "
        f"Các định dạng hợp lệ: {supported}."
    )


def detect_archive_format(path: str | Path) -> str:
    """Nhận diện định dạng kho lưu trữ theo phần mở rộng, sau đó theo magic bytes."""
    p = Path(path)
    name = p.name.lower()

    for ext, fmt in (
        (".tar.gz", "tar.gz"),
        (".tar.bz2", "tar.bz2"),
        (".tar.xz", "tar.xz"),
        (".tgz", "tar.gz"),
        (".tbz2", "tar.bz2"),
        (".txz", "tar.xz"),
    ):
        if name.endswith(ext):
            return fmt

    suffix = p.suffix.lower().lstrip(".")
    if suffix in ARCHIVE_FORMATS:
        return suffix
    if suffix in _ARCHIVE_ALIASES:
        return _ARCHIVE_ALIASES[suffix]

    # Thử nhận diện bằng nội dung tệp
    if p.is_file():
        try:
            with p.open("rb") as fh:
                head = fh.read(512)
        except OSError:
            head = b""
        if head.startswith((b"PK\x03\x04", b"PK\x05\x06", b"PK\x07\x08")):
            return "zip"
        if head.startswith(b"7z\xbc\xaf'\x1c"):
            return "7z"
        if head.startswith(b"Rar!\x1a\x07\x00") or head.startswith(b"Rar!\x1a\x07\x01\x00"):
            return "rar"
        if head.startswith(b"\x1f\x8b"):
            return "tar.gz"
        if head.startswith(b"BZh"):
            return "tar.bz2"
        if head.startswith(b"\xfd7zXZ\x00"):
            return "tar.xz"
        if len(head) >= 262 and head[257:262] == b"ustar":
            return "tar"

    raise ValueError(
        f"Không thể nhận diện định dạng kho lưu trữ cho tệp: {p.name or p}"
    )


# ---------------------------------------------------------------------------
# RAR tool configuration
# ---------------------------------------------------------------------------


def _configure_rarfile():
    """Cấu hình rarfile dùng bsdtar / 7z / unrar tìm thấy trên PATH."""
    import rarfile

    tool_names = {
        "UNRAR_TOOL": ("unrar",),
        "BSDTAR_TOOL": ("bsdtar",),
        "SEVENZIP_TOOL": ("7z", "7za"),
        "SEVENZIP2_TOOL": ("7zz", "7za", "7z"),
        "UNAR_TOOL": ("unar",),
    }
    found_any = False
    for attr, names in tool_names.items():
        for tool in names:
            resolved = shutil.which(tool)
            if resolved:
                setattr(rarfile, attr, resolved)
                found_any = True
                break

    # Trên Windows, bsdtar thường đi kèm dưới tên "tar.exe".
    if not shutil.which("bsdtar"):
        tar_path = shutil.which("tar")
        if tar_path:
            try:
                probe = subprocess.run(
                    [tar_path, "--version"],
                    capture_output=True,
                    text=True,
                    timeout=5,
                    check=False,
                )
                if "bsdtar" in ((probe.stdout or "") + (probe.stderr or "")).lower():
                    rarfile.BSDTAR_TOOL = tar_path
                    found_any = True
            except (OSError, subprocess.SubprocessError):
                pass

    if not found_any:
        raise ValueError(
            "Không tìm thấy công cụ giải nén RAR (unrar, 7z hoặc bsdtar) trên PATH. "
            "Vui lòng cài đặt 7-Zip, WinRAR hoặc bsdtar rồi thử lại."
        )

    try:
        rarfile.tool_setup(force=True)
    except Exception as exc:  # rarfile.RarCannotExec và lỗi công cụ
        raise ValueError(
            "Không tìm thấy công cụ giải nén RAR khả dụng (unrar, 7z hoặc bsdtar). "
            "Vui lòng cài đặt và thêm công cụ vào PATH rồi thử lại."
        ) from exc
    return rarfile


# ---------------------------------------------------------------------------
# Kiểm tra đường dẫn & giới hạn giải nén
# ---------------------------------------------------------------------------


def _bomb_files_message() -> str:
    return (
        "Kho lưu trữ có quá nhiều tệp, vượt quá giới hạn an toàn "
        f"({MAX_EXTRACT_FILES} tệp). Đã hủy giải nén để tránh Zip Bomb."
    )


def _bomb_bytes_message() -> str:
    limit_mb = MAX_EXTRACT_BYTES // (1024 * 1024)
    return (
        "Kho lưu trữ có dung lượng giải nén quá lớn, vượt quá giới hạn an toàn "
        f"({limit_mb} MB). Đã hủy giải nén để tránh Zip Bomb."
    )


def _enforce_limits(file_count: int, total_size: int) -> None:
    if file_count > MAX_EXTRACT_FILES:
        raise ValueError(_bomb_files_message())
    if total_size > MAX_EXTRACT_BYTES:
        raise ValueError(_bomb_bytes_message())


def _split_member_name(name: str) -> list[str]:
    if not isinstance(name, str) or not name or "\x00" in name:
        raise ValueError("Kho lưu trữ chứa tên thành phần không hợp lệ (rỗng).")
    unified = name.replace("\\", "/")
    if unified.startswith("/"):
        raise ValueError(
            f"Kho lưu trữ chứa đường dẫn tuyệt đối không an toàn: {name!r}."
        )
    if PureWindowsPath(name).drive:
        raise ValueError(
            f"Kho lưu trữ chứa đường dẫn ổ đĩa không an toàn: {name!r}."
        )
    raw_parts = unified.split("/")
    if any(part == ".." for part in raw_parts):
        raise ValueError(
            f"Kho lưu trữ chứa đường dẫn thoát ra ngoài thư mục đích (..): {name!r}."
        )
    parts = [part for part in raw_parts if part not in ("", ".")]
    if any(":" in part for part in parts):
        raise ValueError(
            f"Kho lưu trữ chứa tên thành phần không hợp lệ: {name!r}."
        )
    return parts


def _validate_arcname(arcname: str) -> str:
    parts = _split_member_name(arcname)
    if not parts:
        raise ValueError(f"Tên lưu trữ không hợp lệ: {arcname!r}.")
    return "/".join(parts)


def _validate_member_path(target_root: Path, name: str) -> Path | None:
    """Trả về đường dẫn đích an toàn (đã resolve) hoặc None với thư mục gốc."""
    parts = _split_member_name(name)
    if not parts:
        return None
    root = target_root.resolve()
    dest = (root.joinpath(*parts)).resolve()
    if dest != root and root not in dest.parents:
        raise ValueError(
            f"Kho lưu trữ chứa đường dẫn không an toàn (Zip Slip): {name!r}."
        )
    return dest


def _reject_link(name: str) -> None:
    raise ValueError(
        "Kho lưu trữ chứa liên kết tượng trưng/cứng (symlink/hardlink) không an toàn: "
        f"{name!r}."
    )


# ---------------------------------------------------------------------------
# Giải nén từng định dạng
# ---------------------------------------------------------------------------


def _extract_zip(archive_path: Path, target_root: Path, password: str | None) -> list[Path]:
    try:
        zf = zipfile.ZipFile(archive_path)
    except (zipfile.BadZipFile, OSError) as exc:
        raise ValueError(f"Không thể mở kho lưu trữ ZIP: {exc}") from exc

    pwd = password.encode("utf-8") if password else None
    with zf:
        infos = zf.infolist()
        files: list[tuple[zipfile.ZipInfo, Path]] = []
        declared_total = 0

        for info in infos:
            mode = info.external_attr >> 16
            if stat.S_ISLNK(mode):
                _reject_link(info.filename)
            dest = _validate_member_path(target_root, info.filename)
            if info.is_dir():
                if dest is not None:
                    dest.mkdir(parents=True, exist_ok=True)
                continue
            if dest is None:
                continue
            files.append((info, dest))
            declared_total += max(int(info.file_size or 0), 0)

        _enforce_limits(len(files), declared_total)

        extracted: list[Path] = []
        written_total = 0
        try:
            for info, dest in files:
                dest.parent.mkdir(parents=True, exist_ok=True)
                with zf.open(info, pwd=pwd) as src, open(dest, "wb") as dst:
                    while True:
                        chunk = src.read(1024 * 1024)
                        if not chunk:
                            break
                        written_total += len(chunk)
                        if written_total > MAX_EXTRACT_BYTES:
                            raise ValueError(_bomb_bytes_message())
                        dst.write(chunk)
                extracted.append(dest)
        except ValueError:
            raise
        except RuntimeError as exc:
            raise ValueError(
                "Không thể giải nén ZIP: mật khẩu không đúng hoặc kiểu mã hóa không được hỗ trợ."
            ) from exc
        except (zipfile.BadZipFile, OSError, EOFError) as exc:
            raise ValueError(f"Không thể giải nén kho lưu trữ ZIP: {exc}") from exc
        return extracted


def _extract_tar(archive_path: Path, target_root: Path) -> list[Path]:
    try:
        tf = tarfile.open(archive_path, mode="r:*")
    except (tarfile.TarError, OSError) as exc:
        raise ValueError(f"Không thể mở kho lưu trữ TAR: {exc}") from exc

    with tf:
        try:
            members = tf.getmembers()
        except (tarfile.TarError, OSError, EOFError) as exc:
            raise ValueError(f"Không thể đọc kho lưu trữ TAR: {exc}") from exc

        files: list[tuple[tarfile.TarInfo, Path]] = []
        declared_total = 0
        for member in members:
            if member.issym() or member.islnk():
                _reject_link(member.name)
            dest = _validate_member_path(target_root, member.name)
            if member.isdir():
                if dest is not None:
                    dest.mkdir(parents=True, exist_ok=True)
                continue
            if not member.isfile():
                raise ValueError(
                    f"Kho lưu trữ TAR chứa thành phần không được hỗ trợ: {member.name!r}."
                )
            if dest is None:
                continue
            files.append((member, dest))
            declared_total += max(int(member.size or 0), 0)

        _enforce_limits(len(files), declared_total)

        extracted: list[Path] = []
        written_total = 0
        try:
            for member, dest in files:
                dest.parent.mkdir(parents=True, exist_ok=True)
                src = tf.extractfile(member)
                if src is None:
                    continue
                with src, open(dest, "wb") as dst:
                    while True:
                        chunk = src.read(1024 * 1024)
                        if not chunk:
                            break
                        written_total += len(chunk)
                        if written_total > MAX_EXTRACT_BYTES:
                            raise ValueError(_bomb_bytes_message())
                        dst.write(chunk)
                extracted.append(dest)
        except (tarfile.TarError, OSError, EOFError) as exc:
            raise ValueError(f"Không thể giải nén kho lưu trữ TAR: {exc}") from exc
        return extracted


def _extract_7z(archive_path: Path, target_root: Path, password: str | None) -> list[Path]:
    pwd = password if password else None
    try:
        with py7zr.SevenZipFile(
            archive_path,
            mode="r",
            password=pwd,
            max_extract_size=MAX_EXTRACT_BYTES,
        ) as zf:
            infos = zf.list()
            files: list[tuple[object, Path]] = []
            declared_total = 0
            for info in infos:
                if getattr(info, "is_symlink", False):
                    _reject_link(info.filename)
                dest = _validate_member_path(target_root, info.filename)
                if getattr(info, "is_directory", False):
                    if dest is not None:
                        dest.mkdir(parents=True, exist_ok=True)
                    continue
                if not getattr(info, "is_file", True):
                    raise ValueError(
                        f"Kho lưu trữ 7Z chứa thành phần không được hỗ trợ: {info.filename!r}."
                    )
                if dest is None:
                    continue
                files.append((info, dest))
                declared_total += max(int(getattr(info, "uncompressed", 0) or 0), 0)

            _enforce_limits(len(files), declared_total)
            zf.extractall(path=target_root, enable_symlink=False)

            extracted: list[Path] = []
            written_total = 0
            for _info, dest in files:
                if dest.is_symlink():
                    _reject_link(str(dest))
                if dest.is_file():
                    size = dest.stat().st_size
                    written_total += size
                    if written_total > MAX_EXTRACT_BYTES:
                        raise ValueError(_bomb_bytes_message())
                    extracted.append(dest)
            if len(extracted) > MAX_EXTRACT_FILES:
                raise ValueError(_bomb_files_message())
            return extracted
    except ValueError:
        raise
    except py7zr.exceptions.PasswordRequired as exc:
        raise ValueError(
            "Kho lưu trữ 7Z được bảo vệ bằng mật khẩu. Vui lòng cung cấp mật khẩu đúng."
        ) from exc
    except py7zr.exceptions.DecompressionBombError as exc:
        raise ValueError(_bomb_bytes_message()) from exc
    except py7zr.exceptions.Bad7zFile as exc:
        raise ValueError(f"Tệp 7Z không hợp lệ hoặc bị hỏng: {exc}") from exc
    except Exception as exc:
        raise ValueError(
            f"Không thể giải nén kho lưu trữ 7Z (sai mật khẩu hoặc tệp hỏng): {exc}"
        ) from exc


def _extract_rar(archive_path: Path, target_root: Path, password: str | None) -> list[Path]:
    rarfile = _configure_rarfile()
    pwd = password if password else None
    try:
        with rarfile.RarFile(str(archive_path)) as rf:
            infos = rf.infolist()
            files: list[tuple[object, Path]] = []
            declared_total = 0
            for info in infos:
                if info.is_symlink():
                    _reject_link(info.filename)
                dest = _validate_member_path(target_root, info.filename)
                if info.is_dir():
                    if dest is not None:
                        dest.mkdir(parents=True, exist_ok=True)
                    continue
                if dest is None:
                    continue
                files.append((info, dest))
                declared_total += max(int(info.file_size or 0), 0)

            _enforce_limits(len(files), declared_total)

            extracted: list[Path] = []
            written_total = 0
            for info, dest in files:
                dest.parent.mkdir(parents=True, exist_ok=True)
                with rf.open(info, pwd=pwd) as src, open(dest, "wb") as dst:
                    while True:
                        chunk = src.read(1024 * 1024)
                        if not chunk:
                            break
                        written_total += len(chunk)
                        if written_total > MAX_EXTRACT_BYTES:
                            raise ValueError(_bomb_bytes_message())
                        dst.write(chunk)
                extracted.append(dest)
            return extracted
    except ValueError:
        raise
    except rarfile.RarCannotExec as exc:
        raise ValueError(
            "Không tìm thấy công cụ giải nén RAR khả dụng (unrar, 7z hoặc bsdtar). "
            "Vui lòng cài đặt công cụ và thêm vào PATH."
        ) from exc
    except rarfile.PasswordRequired as exc:
        raise ValueError(
            "Kho lưu trữ RAR được bảo vệ bằng mật khẩu. Vui lòng cung cấp mật khẩu đúng."
        ) from exc
    except rarfile.Error as exc:
        raise ValueError(
            f"Không thể giải nén kho lưu trữ RAR (sai mật khẩu hoặc công cụ không hỗ trợ): {exc}"
        ) from exc


def safe_extract_archive(
    archive_path: str | Path,
    target_dir: str | Path,
    password: str | None = None,
) -> list[Path]:
    """Giải nén an toàn (chống Zip Slip và Zip Bomb).

    Trả về danh sách đường dẫn các tệp đã giải nén.
    """
    src = Path(archive_path)
    if not src.is_file():
        raise ValueError(f"Không tìm thấy tệp kho lưu trữ: {src}")
    fmt = detect_archive_format(src)
    target_root = Path(target_dir)
    target_root.mkdir(parents=True, exist_ok=True)
    target_root = target_root.resolve()

    if fmt == "zip":
        return _extract_zip(src, target_root, password)
    if fmt == "7z":
        return _extract_7z(src, target_root, password)
    if fmt == "rar":
        return _extract_rar(src, target_root, password)
    return _extract_tar(src, target_root)


# ---------------------------------------------------------------------------
# Liệt kê nội dung
# ---------------------------------------------------------------------------


def _list_entries(archive_path: Path, fmt: str, password: str | None) -> list[tuple[str, int, bool]]:
    entries: list[tuple[str, int, bool]] = []

    if fmt == "zip":
        try:
            with zipfile.ZipFile(archive_path) as zf:
                for info in zf.infolist():
                    entries.append((info.filename, int(info.file_size or 0), info.is_dir()))
        except (zipfile.BadZipFile, OSError) as exc:
            raise ValueError(f"Không thể đọc kho lưu trữ ZIP: {exc}") from exc
        return entries

    if fmt == "tar" or fmt.startswith("tar."):
        try:
            with tarfile.open(archive_path, mode="r:*") as tf:
                for member in tf.getmembers():
                    entries.append(
                        (member.name, int(member.size or 0) if member.isfile() else 0, member.isdir())
                    )
        except (tarfile.TarError, OSError, EOFError) as exc:
            raise ValueError(f"Không thể đọc kho lưu trữ TAR: {exc}") from exc
        return entries

    if fmt == "7z":
        try:
            with py7zr.SevenZipFile(archive_path, mode="r", password=password or None) as zf:
                for info in zf.list():
                    is_dir = bool(getattr(info, "is_directory", False))
                    entries.append(
                        (info.filename, 0 if is_dir else int(getattr(info, "uncompressed", 0) or 0), is_dir)
                    )
        except py7zr.exceptions.PasswordRequired as exc:
            raise ValueError(
                "Kho lưu trữ 7Z được bảo vệ bằng mật khẩu. Vui lòng cung cấp mật khẩu đúng."
            ) from exc
        except Exception as exc:
            raise ValueError(f"Không thể đọc kho lưu trữ 7Z: {exc}") from exc
        return entries

    if fmt == "rar":
        rarfile = _configure_rarfile()
        try:
            with rarfile.RarFile(str(archive_path)) as rf:
                for info in rf.infolist():
                    entries.append(
                        (
                            info.filename,
                            0 if info.is_dir() else int(info.file_size or 0),
                            info.is_dir(),
                        )
                    )
        except rarfile.PasswordRequired as exc:
            raise ValueError(
                "Kho lưu trữ RAR được bảo vệ bằng mật khẩu. Vui lòng cung cấp mật khẩu đúng."
            ) from exc
        except rarfile.Error as exc:
            raise ValueError(f"Không thể đọc kho lưu trữ RAR: {exc}") from exc
        return entries

    raise ValueError(f"Định dạng kho lưu trữ không được hỗ trợ: {fmt}")


def inspect_archive(archive_path: str, password: str | None = None) -> dict:
    """Xem thông tin kho lưu trữ (tối đa 500 thành phần đầu tiên)."""
    src = Path(archive_path)
    if not src.is_file():
        raise ValueError(f"Không tìm thấy tệp kho lưu trữ: {src}")
    fmt = detect_archive_format(src)
    raw_entries = _list_entries(src, fmt, password)
    file_entries = [e for e in raw_entries if not e[2]]
    total_size = sum(e[1] for e in file_entries)
    entries = [
        {"name": name, "size": size, "is_dir": is_dir}
        for name, size, is_dir in raw_entries[:500]
    ]
    return {
        "format": fmt,
        "file_count": len(file_entries),
        "total_size": total_size,
        "entries": entries,
    }


# ---------------------------------------------------------------------------
# Tạo / đóng gói lại kho lưu trữ
# ---------------------------------------------------------------------------


def _flatten_input_files(input_files: Iterable[tuple[str, str]]) -> list[tuple[Path, str]]:
    flat: list[tuple[Path, str]] = []
    for disk_path, arcname in input_files:
        src = Path(disk_path)
        if not src.exists():
            raise ValueError(f"Không tìm thấy tệp nguồn để đóng gói: {src}")
        base_arc = _validate_arcname(arcname)
        if src.is_dir():
            children = sorted(p for p in src.rglob("*") if p.is_file())
            for child in children:
                rel = child.relative_to(src).as_posix()
                flat.append((child, _validate_arcname(f"{base_arc}/{rel}")))
        elif src.is_file():
            flat.append((src, base_arc))
        else:
            raise ValueError(f"Đường dẫn nguồn không hợp lệ: {src}")
    return flat


def create_archive(
    input_files: list[tuple[str, str]],
    output_path: str,
    target_format: str,
    password: str | None = None,
) -> dict:
    """Tạo kho lưu trữ mới từ danh sách (đường dẫn trên đĩa, tên lưu trữ)."""
    fmt = normalize_archive_format(target_format)
    meta = ARCHIVE_FORMATS[fmt]
    if not meta["can_create"]:
        raise ValueError(
            "Không hỗ trợ tạo mới định dạng RAR. "
            "Vui lòng chọn ZIP, 7Z hoặc TAR/TAR.GZ/TAR.BZ2/TAR.XZ."
        )

    flat = _flatten_input_files(input_files)
    out = Path(output_path)
    out.parent.mkdir(parents=True, exist_ok=True)

    try:
        if fmt == "zip":
            with zipfile.ZipFile(out, "w", compression=zipfile.ZIP_DEFLATED) as zf:
                for src, arc in flat:
                    zf.write(src, arcname=arc)
        elif fmt == "7z":
            pwd = password if password else None
            with py7zr.SevenZipFile(out, mode="w", password=pwd) as zf:
                for src, arc in flat:
                    zf.writeall(str(src), arcname=arc)
        else:
            mode = _TAR_MODES[fmt]
            with tarfile.open(out, mode=mode) as tf:
                for src, arc in flat:
                    tf.add(str(src), arcname=arc, recursive=False)
    except ValueError:
        out.unlink(missing_ok=True)
        raise
    except Exception as exc:
        out.unlink(missing_ok=True)
        raise ValueError(f"Không thể tạo kho lưu trữ {fmt.upper()}: {exc}") from exc

    return {
        "target_format": fmt,
        "file_count": len(flat),
        "output_size": out.stat().st_size,
        "ext": meta["ext"],
        "mime": meta["mime"],
    }


def repack_archive(
    input_path: str,
    output_path: str,
    target_format: str,
    password: str | None = None,
    output_password: str | None = None,
) -> dict:
    """Giải nén an toàn rồi đóng gói lại sang định dạng khác."""
    import tempfile

    src = Path(input_path)
    if not src.is_file():
        raise ValueError(f"Không tìm thấy tệp kho lưu trữ: {src}")
    source_fmt = detect_archive_format(src)
    target_fmt = normalize_archive_format(target_format)
    if not ARCHIVE_FORMATS[target_fmt]["can_create"]:
        raise ValueError(
            "Không hỗ trợ tạo mới định dạng RAR. "
            "Vui lòng chọn ZIP, 7Z hoặc TAR/TAR.GZ/TAR.BZ2/TAR.XZ."
        )

    with tempfile.TemporaryDirectory(prefix="verta_repack_") as tmp:
        tmp_dir = Path(tmp)
        extracted = safe_extract_archive(src, tmp_dir, password=password)
        root = tmp_dir.resolve()
        inputs: list[tuple[str, str]] = []
        for file_path in extracted:
            try:
                arc = file_path.relative_to(root).as_posix()
            except ValueError:
                arc = file_path.name
            inputs.append((str(file_path), arc))

        result = create_archive(
            inputs,
            output_path,
            target_fmt,
            password=output_password,
        )

    target_meta = ARCHIVE_FORMATS[target_fmt]
    return {
        "source_format": source_fmt,
        "target_format": target_fmt,
        "file_count": result["file_count"],
        "output_size": result["output_size"],
        "ext": target_meta["ext"],
        "mime": target_meta["mime"],
    }
