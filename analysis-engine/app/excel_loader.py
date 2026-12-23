from __future__ import annotations

import json
import re
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
import openpyxl
import pandas as pd
import xlrd

from .config import get_cache_dir, resolve_input_path, safe_float, to_json_safe

SUPPORTED_EXTENSIONS = {".xlsx", ".xlsm", ".xls"}

_MISSING_TOKENS = {
    "",
    "null",
    "none",
    "nan",
    "na",
    "n/a",
    "n.a.",
    "-",
    "--",
    "nil",
    "#n/a",
    "#value!",
    "#ref!",
    "#div/0!",
    "#name?",
    "#num!",
    "missing",
    "undefined",
}

_BOOL_TRUE = {"true", "yes", "y", "t"}
_BOOL_FALSE = {"false", "no", "n", "f"}

_ID_NAME_PATTERN = re.compile(
    r"(^|[_\-\s])(id|uuid|guid|code|sku|key|ref|invoice|order_?no|txn|transaction|serial|email|phone|mobile|zip|postal|isbn|ssn)($|[_\-\s])",
    re.IGNORECASE,
)

_CURRENCY_CLEAN_RE = re.compile(r"[\s,$€£¥₹+]")
_DATE_HINT_RE = re.compile(
    r"^\d{4}[-/]\d{1,2}[-/]\d{1,2}([ T]\d{1,2}:\d{2}(:\d{2})?(\.\d+)?Z?)?$"
    r"|^\d{1,2}[-/]\d{1,2}[-/]\d{2,4}([ T]\d{1,2}:\d{2}(:\d{2})?)?$"
    r"|^\d{1,2}\s+[A-Za-z]{3,9}\s+\d{2,4}$"
    r"|^[A-Za-z]{3,9}\s+\d{1,2},?\s+\d{2,4}$"
    r"|^\d{4}-[Qq][1-4]$"
    r"|^[A-Za-z]{3,9}[- ]\d{4}$"
)
_NUMERIC_NAME_HINT_RE = re.compile(
    r"(revenue|sales|amount|price|cost|profit|loss|total|qty|quantity|count|rate|pct|percent|score|rating|margin|age|salary|income|budget|spend|balance|weight|height|size|duration|days|hours|minutes|units|volume|value|fee|tax|discount|metric|kpi|index|temp|temperature)",
    re.IGNORECASE,
)
_DATE_NAME_HINT_RE = re.compile(
    r"(date|time|timestamp|month|year|day|week|quarter|period|created|updated|dob|born|joined|shipped|ordered)",
    re.IGNORECASE,
)


def _normalize_missing_cell(val: Any) -> Any:
    if val is None:
        return None
    if isinstance(val, float) and (np.isnan(val) or np.isinf(val)):
        return None
    if isinstance(val, str):
        s = val.strip()
        if s.lower() in _MISSING_TOKENS:
            return None
        return s
    return val


def _is_empty_row(row: list[Any]) -> bool:
    for v in row:
        nv = _normalize_missing_cell(v)
        if nv is not None:
            return False
    return True


def _clean_header_name(val: Any, col_idx: int) -> str:
    nv = _normalize_missing_cell(val)
    if nv is None:
        return f"column_{col_idx + 1}"
    name = re.sub(r"\s+", " ", str(nv)).strip()
    if not name or name.lower().startswith("unnamed:"):
        return f"column_{col_idx + 1}"
    return name


def _deduplicate_columns(names: list[str]) -> tuple[list[str], int]:
    """Deduplicate column names cleanly (e.g. Revenue, Revenue_2). Returns (names, dup_count)."""
    seen: dict[str, int] = {}
    out: list[str] = []
    dup_count = 0
    for name in names:
        if name not in seen:
            seen[name] = 1
            out.append(name)
        else:
            seen[name] += 1
            dup_count += 1
            candidate = f"{name}_{seen[name]}"
            while candidate in seen:
                seen[name] += 1
                candidate = f"{name}_{seen[name]}"
            seen[candidate] = 1
            out.append(candidate)
    return out, dup_count


def _parse_numeric_token(val: Any) -> float | None:
    if val is None or isinstance(val, bool):
        return None
    if isinstance(val, (int, float, np.integer, np.floating)):
        f = float(val)
        return None if (np.isnan(f) or np.isinf(f)) else f
    if isinstance(val, (datetime, date, pd.Timestamp)):
        return None
    s = str(val).strip()
    if not s or s.lower() in _MISSING_TOKENS:
        return None
    # Accounting negative parentheses: (1,234.56)
    neg = False
    if s.startswith("(") and s.endswith(")"):
        neg = True
        s = s[1:-1].strip()
    is_pct = False
    if s.endswith("%"):
        is_pct = True
        s = s[:-1].strip()
    s = _CURRENCY_CLEAN_RE.sub("", s)
    if not s:
        return None
    try:
        f = float(s)
        if np.isnan(f) or np.isinf(f):
            return None
        if neg:
            f = -f
        if is_pct:
            f = f / 100.0
        return f
    except ValueError:
        return None


def _is_date_like_scalar(val: Any) -> bool:
    if isinstance(val, (datetime, date, pd.Timestamp)):
        return True
    if isinstance(val, str):
        s = val.strip()
        if not s or len(s) > 40:
            return False
        if _DATE_HINT_RE.match(s):
            return True
    return False


def _validate_file(file_path: str) -> Path:
    path = resolve_input_path(file_path)
    if not path.exists() or not path.is_file():
        raise FileNotFoundError(f"Workbook file not found: {file_path}")
    ext = path.suffix.lower()
    if ext not in SUPPORTED_EXTENSIONS:
        raise ValueError(
            f"Unsupported file extension '{ext}'. Supported formats: .xlsx, .xlsm, .xls"
        )
    return path


def inspect_workbook(file_path: str) -> dict[str, Any]:
    """Fast workbook inspection using openpyxl read_only mode or xlrd."""
    path = _validate_file(file_path)
    ext = path.suffix.lower()
    sheets: list[dict[str, Any]] = []

    if ext in {".xlsx", ".xlsm"}:
        try:
            wb = openpyxl.load_workbook(filename=path, read_only=True, data_only=True)
        except Exception as exc:
            raise ValueError(f"Failed to open Excel workbook: {exc}") from exc
        try:
            for name in wb.sheetnames:
                ws = wb[name]
                max_row = ws.max_row
                max_col = ws.max_column
                is_empty = False
                if max_row is None or max_col is None or max_row == 0 or max_col == 0:
                    # Fallback stream count on read_only sheet when XML dimension metadata is omitted
                    # (common with openpyxl write_only exports and third-party generators)
                    est_rows = 0
                    est_cols = 0
                    has_value = False
                    for r_idx, row in enumerate(ws.iter_rows(values_only=True)):
                        row_len = len(row)
                        if row_len > est_cols:
                            est_cols = row_len
                        if not has_value and any(_normalize_missing_cell(v) is not None for v in row):
                            has_value = True
                        if has_value:
                            est_rows = r_idx + 1
                        if r_idx >= 199999:
                            break
                    max_row = est_rows
                    max_col = est_cols
                    is_empty = not has_value
                else:
                    # Verify sheet truly has at least one non-empty cell in top rows
                    has_value = False
                    for r_idx, row in enumerate(ws.iter_rows(max_row=min(30, max_row), values_only=True)):
                        if any(_normalize_missing_cell(v) is not None for v in row):
                            has_value = True
                            break
                    is_empty = not has_value
                sheets.append(
                    {
                        "name": str(name),
                        "estimated_rows": int(max_row or 0),
                        "estimated_cols": int(max_col or 0),
                        "is_empty": bool(is_empty),
                    }
                )
        finally:
            wb.close()
    elif ext == ".xls":
        try:
            wb = xlrd.open_workbook(filename=str(path), on_demand=True)
        except Exception as exc:
            raise ValueError(f"Failed to open legacy .xls workbook: {exc}") from exc
        try:
            for name in wb.sheet_names():
                sh = wb.sheet_by_name(name)
                nrows = int(sh.nrows)
                ncols = int(sh.ncols)
                is_empty = nrows == 0 or ncols == 0
                if not is_empty:
                    has_value = False
                    for r in range(min(30, nrows)):
                        if any(_normalize_missing_cell(sh.cell_value(r, c)) is not None for c in range(ncols)):
                            has_value = True
                            break
                    is_empty = not has_value
                sheets.append(
                    {
                        "name": str(name),
                        "estimated_rows": nrows,
                        "estimated_cols": ncols,
                        "is_empty": bool(is_empty),
                    }
                )
        finally:
            wb.release_resources()

    return {
        "sheet_count": len(sheets),
        "sheets": sheets,
    }


def _read_raw_rows(path: Path, sheet_name: str, max_rows: int | None = None) -> list[list[Any]]:
    """Read raw sheet rows as a list of lists of Python scalars."""
    ext = path.suffix.lower()
    rows: list[list[Any]] = []

    if ext in {".xlsx", ".xlsm"}:
        wb = openpyxl.load_workbook(filename=path, read_only=True, data_only=True)
        try:
            if sheet_name not in wb.sheetnames:
                raise KeyError(f"Sheet '{sheet_name}' not found. Available: {wb.sheetnames}")
            ws = wb[sheet_name]
            for idx, row in enumerate(ws.iter_rows(values_only=True)):
                rows.append(list(row))
                if max_rows is not None and idx + 1 >= max_rows:
                    break
        finally:
            wb.close()
    elif ext == ".xls":
        wb = xlrd.open_workbook(filename=str(path))
        try:
            if sheet_name not in wb.sheet_names():
                raise KeyError(f"Sheet '{sheet_name}' not found. Available: {wb.sheet_names()}")
            sh = wb.sheet_by_name(sheet_name)
            datemode = wb.datemode
            limit = sh.nrows if max_rows is None else min(sh.nrows, max_rows)
            for r in range(limit):
                r_vals: list[Any] = []
                for c in range(sh.ncols):
                    cell = sh.cell(r, c)
                    if cell.ctype == xlrd.XL_CELL_EMPTY:
                        r_vals.append(None)
                    elif cell.ctype == xlrd.XL_CELL_DATE:
                        try:
                            r_vals.append(xlrd.xldate_as_datetime(cell.value, datemode))
                        except Exception:
                            r_vals.append(cell.value)
                    elif cell.ctype == xlrd.XL_CELL_BOOLEAN:
                        r_vals.append(bool(cell.value))
                    elif cell.ctype == xlrd.XL_CELL_ERROR:
                        r_vals.append(None)
                    else:
                        r_vals.append(cell.value)
                rows.append(r_vals)
        finally:
            wb.release_resources()

    return rows


def detect_header_row(sample_rows: list[list[Any]]) -> int:
    """Detect the 0-indexed header row in a messy Excel sheet (skips title banners & blank rows)."""
    if not sample_rows:
        return 0

    scan_limit = min(len(sample_rows), 25)
    # Determine typical row width across non-empty rows
    widths = [
        sum(1 for v in row if _normalize_missing_cell(v) is not None)
        for row in sample_rows[:scan_limit]
    ]
    non_zero_widths = [w for w in widths if w > 0]
    if not non_zero_widths:
        return 0
    max_width = max(non_zero_widths)
    target_width = max(2, int(np.percentile(non_zero_widths, 75))) if len(non_zero_widths) >= 3 else max_width

    # Pre-scan row features so we can distinguish a header row from a row inside an already-started data block
    row_features: list[dict[str, Any]] = []
    for idx in range(scan_limit):
        row = sample_rows[idx]
        norm_vals = [_normalize_missing_cell(v) for v in row]
        non_empty = [v for v in norm_vals if v is not None]
        n_fill = len(non_empty)
        n_str = sum(
            1
            for v in non_empty
            if isinstance(v, str)
            and _parse_numeric_token(v) is None
            and not _is_date_like_scalar(v)
        )
        n_num = sum(1 for v in non_empty if _parse_numeric_token(v) is not None)
        n_date = sum(1 for v in non_empty if _is_date_like_scalar(v))
        row_features.append(
            {
                "non_empty": non_empty,
                "n_fill": n_fill,
                "n_str": n_str,
                "n_num": n_num,
                "n_date": n_date,
                "str_ratio": (n_str / n_fill) if n_fill else 0.0,
                "num_ratio": (n_num / n_fill) if n_fill else 0.0,
                "date_ratio": (n_date / n_fill) if n_fill else 0.0,
                "is_data_like": bool(
                    n_fill >= max(2, int(0.6 * max_width)) and (n_num + n_date) >= 1
                ),
            }
        )

    best_idx = 0
    best_score = -1e9

    for idx in range(scan_limit):
        feat = row_features[idx]
        non_empty = feat["non_empty"]
        n_fill = feat["n_fill"]

        if n_fill == 0:
            continue

        # Single-cell title banner penalty when wider data exists below
        if n_fill == 1 and max_width >= 2:
            score = -50.0
            if score > best_score:
                best_score = score
                best_idx = idx
            continue

        str_ratio = feat["str_ratio"]
        num_ratio = feat["num_ratio"]
        date_ratio = feat["date_ratio"]

        # Width coverage ratio
        width_ratio = n_fill / max(1, max_width)

        # Uniqueness ratio of header strings
        str_lower = [str(v).strip().lower() for v in non_empty]
        unique_ratio = len(set(str_lower)) / n_fill

        # Header text length check (headers are usually concise, < 45 chars)
        avg_len = float(np.mean([len(str(v)) for v in non_empty]))
        len_bonus = 1.0 if avg_len <= 32 else max(0.0, 1.0 - (avg_len - 32) / 60.0)

        # Pure-text header bonus vs strong penalty for numeric/date values in header candidate
        pure_text_bonus = 24.0 if (n_fill >= 2 and num_ratio == 0.0 and date_ratio == 0.0) else 0.0
        any_data_cell_penalty = 14.0 if (feat["n_num"] > 0 or feat["n_date"] > 0) else 0.0

        # Penalize rows preceded by full-width numeric/date data rows (already inside table body)
        preceding_data_rows = sum(1 for p in range(idx) if row_features[p]["is_data_like"])
        in_data_block_penalty = min(75.0, preceding_data_rows * 35.0)

        # Contrast with next non-empty row(s) (data rows below header tend to have numbers/dates)
        contrast_bonus = 0.0
        for nxt in range(idx + 1, min(idx + 4, scan_limit)):
            nf = row_features[nxt]
            if nf["n_fill"] == 0:
                continue
            nxt_data_ratio = (nf["n_num"] + nf["n_date"]) / nf["n_fill"]
            if n_fill >= 2 and str_ratio >= 0.7 and nxt_data_ratio >= 0.2:
                contrast_bonus = 20.0 * nxt_data_ratio
            if nf["n_fill"] >= max(2, int(0.7 * max_width)):
                contrast_bonus += 6.0
            break

        # Slight preference for earlier plausible header rows
        pos_penalty = idx * 0.4

        score = (
            width_ratio * 32.0
            + (1.0 if n_fill >= target_width else 0.0) * 8.0
            + str_ratio * 28.0
            + pure_text_bonus
            + unique_ratio * 10.0
            + len_bonus * 6.0
            + contrast_bonus
            - any_data_cell_penalty
            - num_ratio * 45.0
            - date_ratio * 28.0
            - in_data_block_penalty
            - pos_penalty
        )

        # Penalize obvious key-value metadata rows like "Report Date | 2025-01-01"
        if n_fill == 2 and max_width >= 4:
            score -= 30.0

        if score > best_score:
            best_score = score
            best_idx = idx

    return best_idx


def _infer_and_coerce_column(col_name: str, series: pd.Series) -> tuple[pd.Series, dict[str, Any]]:
    """Infer semantic type and coerce column cleanly while tracking invalid/mixed values."""
    total_n = len(series)

    # Normalize string missing tokens first
    raw_norm = series.map(_normalize_missing_cell)
    non_null = raw_norm.dropna()
    n_non_null = len(non_null)
    missing_count = int(total_n - n_non_null)
    missing_pct = round((missing_count / total_n) * 100.0, 2) if total_n > 0 else 0.0

    if n_non_null == 0:
        return (
            pd.Series([None] * total_n, index=series.index, dtype="object"),
            {
                "name": col_name,
                "semantic_type": "empty",
                "dtype": "empty",
                "missing_count": missing_count,
                "missing_pct": missing_pct,
                "unique_count": 0,
                "sample_values": [],
                "invalid_count": 0,
            },
        )

    # Sample up to 3000 non-null values for fast inference
    sample = non_null if n_non_null <= 3000 else non_null.iloc[:3000]
    sample_n = len(sample)

    # 1. Check strict boolean
    n_bool_native = sum(1 for v in sample if isinstance(v, (bool, np.bool_)))
    n_bool_str = sum(
        1
        for v in sample
        if isinstance(v, str) and v.strip().lower() in (_BOOL_TRUE | _BOOL_FALSE)
    )
    if (n_bool_native + n_bool_str) / sample_n >= 0.85:
        def _to_bool(v: Any) -> Any:
            if v is None:
                return None
            if isinstance(v, (bool, np.bool_)):
                return bool(v)
            if isinstance(v, str):
                sl = v.strip().lower()
                if sl in _BOOL_TRUE:
                    return True
                if sl in _BOOL_FALSE:
                    return False
            return None

        coerced = raw_norm.map(_to_bool)
        invalid = int(max(0, n_non_null - int(coerced.notna().sum())))
        unique_count = int(coerced.dropna().nunique())
        samples = [to_json_safe(v) for v in coerced.dropna().unique()[:5]]
        return (
            coerced.astype("boolean"),
            {
                "name": col_name,
                "semantic_type": "boolean",
                "dtype": "boolean",
                "missing_count": missing_count,
                "missing_pct": missing_pct,
                "unique_count": unique_count,
                "sample_values": samples,
                "invalid_count": invalid,
            },
        )

    # 2. Check native datetime or date-like strings
    n_dt_native = sum(1 for v in sample if isinstance(v, (datetime, date, pd.Timestamp)))
    n_dt_str = sum(1 for v in sample if isinstance(v, str) and _is_date_like_scalar(v))
    dt_ratio = (n_dt_native + n_dt_str) / sample_n
    if dt_ratio >= 0.75 or (dt_ratio >= 0.6 and _DATE_NAME_HINT_RE.search(col_name)):
        parsed_dt = pd.to_datetime(raw_norm, errors="coerce", format="mixed")
        if int(parsed_dt.notna().sum()) / n_non_null >= 0.65:
            invalid = int(max(0, n_non_null - int(parsed_dt.notna().sum())))
            unique_count = int(parsed_dt.dropna().nunique())
            samples = [to_json_safe(v) for v in parsed_dt.dropna().unique()[:5]]
            return (
                parsed_dt,
                {
                    "name": col_name,
                    "semantic_type": "datetime",
                    "dtype": "datetime64[ns]",
                    "missing_count": missing_count,
                    "missing_pct": missing_pct,
                    "unique_count": unique_count,
                    "sample_values": samples,
                    "invalid_count": invalid,
                },
            )

    # 3. Check numeric (handles currency, commas, %, accounting negatives, mixed invalid text)
    n_num_sample = sum(1 for v in sample if _parse_numeric_token(v) is not None)
    num_ratio = n_num_sample / sample_n
    # Use a 0.7 threshold (or 0.55 if column name strongly suggests numeric) to catch messy mixed columns
    if num_ratio >= 0.70 or (num_ratio >= 0.55 and _NUMERIC_NAME_HINT_RE.search(col_name)):
        coerced_vals = raw_norm.map(_parse_numeric_token)
        coerced_num = pd.to_numeric(coerced_vals, errors="coerce")
        valid_n = int(coerced_num.notna().sum())
        invalid = int(max(0, n_non_null - valid_n))
        valid_series = coerced_num.dropna()
        unique_count = int(valid_series.nunique())
        is_all_int = False
        if len(valid_series) > 0:
            is_all_int = bool(np.all(np.isclose(valid_series.values, np.round(valid_series.values), atol=1e-9)))

        # Decide identifier vs numeric_discrete vs numeric_continuous
        has_id_name = bool(_ID_NAME_PATTERN.search(col_name))
        unique_ratio = unique_count / max(1, len(valid_series))
        if has_id_name and is_all_int and unique_ratio >= 0.8:
            semantic_type = "identifier"
        elif is_all_int and unique_ratio == 1.0 and len(valid_series) >= 20:
            # Check if values look like sequential integers (1,2,3...) or ID codes
            sorted_vals = np.sort(valid_series.values)
            diffs = np.diff(sorted_vals)
            if len(diffs) > 0 and float(np.mean(diffs == 1)) >= 0.9:
                semantic_type = "identifier"
            elif unique_count <= 25:
                semantic_type = "numeric_discrete"
            else:
                semantic_type = "numeric_continuous"
        elif is_all_int and unique_count <= 25:
            semantic_type = "numeric_discrete"
        elif is_all_int and not _NUMERIC_NAME_HINT_RE.search(col_name) and unique_ratio < 0.15:
            semantic_type = "numeric_discrete"
        else:
            semantic_type = "numeric_continuous"

        samples = [to_json_safe(v) for v in valid_series.unique()[:5]]
        dtype_str = "int64" if (is_all_int and invalid == 0 and missing_count == 0) else "float64"
        if is_all_int and invalid == 0 and missing_count == 0:
            try:
                coerced_num = coerced_num.astype("int64")
            except (ValueError, OverflowError):
                dtype_str = "float64"
        return (
            coerced_num,
            {
                "name": col_name,
                "semantic_type": semantic_type,
                "dtype": dtype_str,
                "missing_count": missing_count,
                "missing_pct": missing_pct,
                "unique_count": unique_count,
                "sample_values": samples,
                "invalid_count": invalid,
            },
        )

    # 4. String-based: identifier vs categorical vs text
    str_series = raw_norm.map(lambda v: None if v is None else str(v).strip())
    valid_str = str_series.dropna()
    unique_count = int(valid_str.nunique())
    unique_ratio = unique_count / max(1, len(valid_str))
    avg_len = float(valid_str.map(len).mean()) if len(valid_str) > 0 else 0.0
    max_len = int(valid_str.map(len).max()) if len(valid_str) > 0 else 0
    has_id_name = bool(_ID_NAME_PATTERN.search(col_name))

    if has_id_name and unique_ratio >= 0.65:
        semantic_type = "identifier"
    elif unique_ratio >= 0.95 and len(valid_str) >= 15 and avg_len <= 40 and not valid_str.str.contains(r"\s{1,}\S+\s{1,}").any():
        semantic_type = "identifier"
    elif unique_count <= min(50, max(15, int(len(valid_str) * 0.45))) and avg_len <= 60 and max_len <= 120:
        semantic_type = "categorical"
    elif unique_count <= 20 and avg_len <= 100:
        semantic_type = "categorical"
    else:
        semantic_type = "text"

    samples = [to_json_safe(v) for v in valid_str.unique()[:5]]
    return (
        str_series.astype("object"),
        {
            "name": col_name,
            "semantic_type": semantic_type,
            "dtype": "string",
            "missing_count": missing_count,
            "missing_pct": missing_pct,
            "unique_count": unique_count,
            "sample_values": samples,
            "invalid_count": 0,
        },
    )


def load_sheet_dataframe(
    file_path: str,
    sheet_name: str,
    header_row: int | None = None,
    sample_only: int | None = None,
) -> tuple[pd.DataFrame, dict[str, Any]]:
    """
    Load an Excel sheet cleanly into a pandas DataFrame with semantic typing and quality stats.
    Returns (cleaned_df, info_dict).
    """
    path = _validate_file(file_path)
    max_rows_to_read = None
    if sample_only is not None:
        max_rows_to_read = (header_row if header_row is not None else 25) + sample_only + 5

    raw_rows = _read_raw_rows(path, sheet_name, max_rows=max_rows_to_read)
    if not raw_rows:
        empty_df = pd.DataFrame()
        return empty_df, {
            "sheet_name": sheet_name,
            "detected_header_row": 0,
            "total_rows": 0,
            "total_cols": 0,
            "columns": [],
            "quality_preview": {
                "empty_rows": 0,
                "duplicate_rows": 0,
                "missing_cells": 0,
                "missing_pct": 0.0,
                "warnings": ["Sheet is empty."],
            },
            "duplicate_col_names": 0,
            "unnamed_col_count": 0,
        }

    detected_hdr = detect_header_row(raw_rows) if header_row is None else max(0, min(header_row, len(raw_rows) - 1))
    header_raw = raw_rows[detected_hdr]
    data_rows_raw = raw_rows[detected_hdr + 1 :]

    # Pad width to maximum row width across header and data
    max_cols = len(header_raw)
    if data_rows_raw:
        max_cols = max(max_cols, max(len(r) for r in data_rows_raw))

    # Drop completely trailing empty columns that have neither header nor data
    col_has_any = [False] * max_cols
    for c in range(max_cols):
        hv = header_raw[c] if c < len(header_raw) else None
        if _normalize_missing_cell(hv) is not None:
            col_has_any[c] = True
    for r in data_rows_raw[:500]:
        for c in range(min(len(r), max_cols)):
            if not col_has_any[c] and _normalize_missing_cell(r[c]) is not None:
                col_has_any[c] = True
    # Double check remaining rows for any trailing column not seen yet
    if not all(col_has_any) and len(data_rows_raw) > 500:
        for r in data_rows_raw[500:]:
            for c in range(min(len(r), max_cols)):
                if not col_has_any[c] and _normalize_missing_cell(r[c]) is not None:
                    col_has_any[c] = True

    active_indices = [c for c, has in enumerate(col_has_any) if has]
    if not active_indices:
        active_indices = list(range(len(header_raw)))

    raw_col_names: list[str] = []
    unnamed_count = 0
    for out_idx, c in enumerate(active_indices):
        hv = header_raw[c] if c < len(header_raw) else None
        if _normalize_missing_cell(hv) is None:
            unnamed_count += 1
        raw_col_names.append(_clean_header_name(hv, out_idx))

    col_names, dup_col_count = _deduplicate_columns(raw_col_names)

    # Filter completely empty rows and normalize row width
    empty_rows = 0
    cleaned_rows: list[list[Any]] = []
    for r in data_rows_raw:
        projected = [r[c] if c < len(r) else None for c in active_indices]
        if _is_empty_row(projected):
            empty_rows += 1
            continue
        cleaned_rows.append(projected)

    # Strip trailing empty rows from empty_rows count? Keep actual count of empty rows inside/around data
    raw_df = pd.DataFrame(cleaned_rows, columns=col_names) if cleaned_rows else pd.DataFrame(columns=col_names)

    # Detect duplicate rows before type coercion
    duplicate_rows = 0
    if len(raw_df) > 0:
        norm_for_dup = raw_df.map(lambda v: None if _normalize_missing_cell(v) is None else str(v).strip())
        duplicate_rows = int(norm_for_dup.duplicated().sum())

    # Infer semantic types and coerce each column
    typed_cols: dict[str, pd.Series] = {}
    columns_meta: list[dict[str, Any]] = []
    warnings: list[str] = []

    if detected_hdr > 0:
        warnings.append(f"Auto-detected header at row {detected_hdr + 1} (skipped {detected_hdr} leading row(s)).")
    if unnamed_count > 0:
        warnings.append(f"Detected {unnamed_count} unnamed column(s); assigned generated names.")
    if dup_col_count > 0:
        warnings.append(f"Detected {dup_col_count} duplicate column name(s); renamed for uniqueness.")
    if empty_rows > 0:
        warnings.append(f"Removed {empty_rows} completely empty row(s).")
    if duplicate_rows > 0:
        warnings.append(f"Found {duplicate_rows} exact duplicate row(s).")

    for col in col_names:
        coerced_series, meta = _infer_and_coerce_column(col, raw_df[col])
        typed_cols[col] = coerced_series
        columns_meta.append(meta)
        if meta["invalid_count"] > 0:
            warnings.append(
                f"Column '{col}' has {meta['invalid_count']} mixed/invalid value(s) that could not be parsed as {meta['semantic_type']}."
            )

    clean_df = pd.DataFrame(typed_cols)

    total_rows = int(len(clean_df))
    total_cols = int(len(clean_df.columns))
    total_cells = total_rows * total_cols
    missing_cells = int(sum(c["missing_count"] for c in columns_meta))
    missing_pct = round((missing_cells / total_cells) * 100.0, 2) if total_cells > 0 else 0.0

    info = {
        "sheet_name": sheet_name,
        "detected_header_row": int(detected_hdr),
        "total_rows": total_rows,
        "total_cols": total_cols,
        "columns": columns_meta,
        "quality_preview": {
            "empty_rows": int(empty_rows),
            "duplicate_rows": int(duplicate_rows),
            "missing_cells": int(missing_cells),
            "missing_pct": float(missing_pct),
            "warnings": warnings,
        },
        "duplicate_col_names": int(dup_col_count),
        "unnamed_col_count": int(unnamed_count),
    }
    return clean_df, info


def preview_workbook(
    file_path: str,
    sheet_name: str,
    header_row: int | None = None,
    limit: int = 50,
) -> dict[str, Any]:
    """Return preview metadata and sample rows matching the API contract."""
    safe_limit = max(1, min(int(limit or 50), 500))
    # For accurate total_rows & duplicate_rows on reasonable sheets, load full sheet once
    df, info = load_sheet_dataframe(file_path, sheet_name, header_row=header_row, sample_only=None)
    preview_df = df.head(safe_limit)
    rows_out: list[dict[str, Any]] = []
    for rec in preview_df.to_dict(orient="records"):
        rows_out.append({str(k): to_json_safe(v) for k, v in rec.items()})

    return {
        "sheet_name": info["sheet_name"],
        "detected_header_row": info["detected_header_row"],
        "total_rows": info["total_rows"],
        "total_cols": info["total_cols"],
        "columns": info["columns"],
        "quality_preview": info["quality_preview"],
        "rows": rows_out,
    }


def save_session_cache(session_id: str, df: pd.DataFrame, meta: dict[str, Any]) -> Path:
    """Persist cleaned DataFrame as Parquet and metadata as JSON."""
    cache_dir = get_cache_dir()
    safe_id = re.sub(r"[^a-zA-Z0-9_\-]", "_", session_id)
    parquet_path = cache_dir / f"{safe_id}.parquet"
    meta_path = cache_dir / f"{safe_id}.meta.json"

    # Ensure Arrow compatibility for object columns containing mixed types
    df_to_save = df.copy()
    for col in df_to_save.columns:
        if df_to_save[col].dtype == "object":
            df_to_save[col] = df_to_save[col].map(
                lambda v: None if v is None or (isinstance(v, float) and np.isnan(v)) else str(v)
            )
            df_to_save[col] = df_to_save[col].astype("string")

    df_to_save.to_parquet(parquet_path, engine="pyarrow", index=False)

    meta_payload = to_json_safe(
        {
            **meta,
            "session_id": session_id,
            "parquet_path": str(parquet_path),
            "cached_at": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        }
    )
    meta_path.write_text(json.dumps(meta_payload, ensure_ascii=False), encoding="utf-8")
    return parquet_path


def load_session_cache(session_id: str) -> tuple[pd.DataFrame, dict[str, Any]]:
    """Load cached session Parquet DataFrame and metadata JSON."""
    cache_dir = get_cache_dir()
    safe_id = re.sub(r"[^a-zA-Z0-9_\-]", "_", session_id)
    parquet_path = cache_dir / f"{safe_id}.parquet"
    meta_path = cache_dir / f"{safe_id}.meta.json"

    if not parquet_path.exists() or not meta_path.exists():
        raise FileNotFoundError(f"No cached dataset found for session_id='{session_id}'.")

    df = pd.read_parquet(parquet_path, engine="pyarrow")
    meta = json.loads(meta_path.read_text(encoding="utf-8"))
    return df, meta


def delete_session_cache(session_id: str) -> bool:
    """Delete cached Parquet and metadata JSON for a session."""
    cache_dir = get_cache_dir()
    safe_id = re.sub(r"[^a-zA-Z0-9_\-]", "_", session_id)
    parquet_path = cache_dir / f"{safe_id}.parquet"
    meta_path = cache_dir / f"{safe_id}.meta.json"

    deleted = False
    if parquet_path.exists():
        parquet_path.unlink(missing_ok=True)
        deleted = True
    if meta_path.exists():
        meta_path.unlink(missing_ok=True)
        deleted = True
    return deleted


def get_sheet_dimensions_fast(file_path: str, sheet_name: str) -> tuple[int, int]:
    """Quickly estimate (rows, cols) without full pandas parsing."""
    info = inspect_workbook(file_path)
    for sh in info["sheets"]:
        if sh["name"] == sheet_name:
            return int(sh["estimated_rows"]), int(sh["estimated_cols"])
    raise KeyError(f"Sheet '{sheet_name}' not found in workbook.")


def get_numeric_columns(col_meta_list: list[dict[str, Any]], include_identifiers: bool = False) -> list[str]:
    types = {"numeric_continuous", "numeric_discrete"}
    if include_identifiers:
        types.add("identifier")
    return [c["name"] for c in col_meta_list if c["semantic_type"] in types]


def get_categorical_columns(col_meta_list: list[dict[str, Any]]) -> list[str]:
    return [c["name"] for c in col_meta_list if c["semantic_type"] in {"categorical", "boolean"}]


def get_datetime_columns(col_meta_list: list[dict[str, Any]]) -> list[str]:
    return [c["name"] for c in col_meta_list if c["semantic_type"] == "datetime"]
