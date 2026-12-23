from __future__ import annotations

import math
import os
import tempfile
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
from dotenv import load_dotenv

SERVICE_DIR = Path(__file__).resolve().parent.parent
PROJECT_ROOT = SERVICE_DIR.parent

# Load root .env (../.env relative to analysis-engine/)
ROOT_ENV_PATH = PROJECT_ROOT / ".env"
if ROOT_ENV_PATH.exists():
    load_dotenv(dotenv_path=ROOT_ENV_PATH, override=False)

PYTHON_HOST: str = os.getenv("PYTHON_HOST", "127.0.0.1")
PYTHON_PORT: int = int(os.getenv("PYTHON_PORT", "8000"))

_raw_temp_dir = os.getenv("TEMP_DIR", "./temp")
_temp_path = Path(_raw_temp_dir)
if not _temp_path.is_absolute():
    _temp_path = (PROJECT_ROOT / _temp_path).resolve()

TEMP_DIR: Path = _temp_path.resolve()
CACHE_DIR: Path = TEMP_DIR / "cache"
CACHE_DIR.mkdir(parents=True, exist_ok=True)

_raw_upload_dir = os.getenv("UPLOAD_DIR", "./uploads")
_upload_path = Path(_raw_upload_dir)
if not _upload_path.is_absolute():
    _upload_path = (PROJECT_ROOT / _upload_path).resolve()

UPLOAD_DIR: Path = _upload_path.resolve()
INTERNAL_API_SECRET: str = os.getenv("INTERNAL_API_SECRET", "").strip()


def get_cache_dir() -> Path:
    """Return cache directory, ensuring it exists."""
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    return CACHE_DIR


def _is_within_dir(target: Path, base: Path) -> bool:
    """Case-safe confinement check ensuring resolved target stays inside resolved base."""
    try:
        target_norm = Path(os.path.normcase(str(target.resolve())))
        base_norm = Path(os.path.normcase(str(base.resolve())))
        return target_norm.is_relative_to(base_norm)
    except (ValueError, OSError):
        return False


def get_allowed_input_dirs() -> list[Path]:
    """Return allowed root directories for input file paths."""
    allowed = [UPLOAD_DIR.resolve(), TEMP_DIR.resolve()]
    if os.getenv("PYTEST_CURRENT_TEST") or os.getenv("KINGSIQ_ALLOW_TEMP_PATHS") == "1":
        allowed.append(Path(tempfile.gettempdir()).resolve())
    return allowed


def resolve_input_path(file_path: str) -> Path:
    """Resolve and strictly confine an input Excel file path to allowed storage directories."""
    if not isinstance(file_path, str) or not file_path.strip() or "\x00" in file_path:
        raise ValueError("Input file path is outside allowed storage directories.")

    raw = Path(file_path)
    if raw.is_absolute():
        resolved = raw.resolve()
    else:
        proj_candidate = (PROJECT_ROOT / raw).resolve()
        upload_candidate = (UPLOAD_DIR / raw).resolve()
        if proj_candidate.exists():
            resolved = proj_candidate
        elif upload_candidate.exists():
            resolved = upload_candidate
        else:
            resolved = proj_candidate

    if not any(_is_within_dir(resolved, base) for base in get_allowed_input_dirs()):
        raise ValueError("Input file path is outside allowed storage directories.")
    return resolved


def to_json_safe(value: Any) -> Any:
    """Recursively convert numpy/pandas/NaN/Inf/datetime objects to JSON-safe Python values."""
    if value is None:
        return None
    if isinstance(value, dict):
        return {str(k): to_json_safe(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [to_json_safe(v) for v in value]
    if isinstance(value, np.ndarray):
        return [to_json_safe(v) for v in value.tolist()]
    if isinstance(value, (bool, np.bool_)):
        return bool(value)
    if isinstance(value, (np.integer,)):
        return int(value)
    if isinstance(value, (int,)):
        return value
    if isinstance(value, (float, np.floating)):
        f = float(value)
        if math.isnan(f) or math.isinf(f):
            return None
        return f
    if isinstance(value, (pd.Timestamp,)):
        if pd.isna(value):
            return None
        return value.isoformat()
    if hasattr(value, "isoformat") and callable(value.isoformat):
        try:
            return value.isoformat()
        except Exception:
            return str(value)
    # Catch pd.NA, np.nan, float('nan') stored in object types
    try:
        if pd.isna(value):
            return None
    except (TypeError, ValueError):
        pass
    return value


def safe_float(value: Any, decimals: int | None = 4) -> float | None:
    """Convert a scalar to a finite float or None."""
    if value is None:
        return None
    try:
        if pd.isna(value):
            return None
        f = float(value)
        if math.isnan(f) or math.isinf(f):
            return None
        if decimals is not None:
            return round(f, decimals)
        return f
    except (TypeError, ValueError):
        return None
