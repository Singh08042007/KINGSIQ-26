from __future__ import annotations

import io
import math
import re
from datetime import date, datetime
from pathlib import Path
from typing import Any

import openpyxl
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
import pandas as pd

from ..config import resolve_input_path, safe_float, to_json_safe
from ..excel_loader import detect_header_row

# ---------------------------------------------------------------------------
# Constants & Canonical Mappings
# ---------------------------------------------------------------------------
CANONICAL_ROLES = ("Batter", "Wicket-Keeper", "All-Rounder", "Bowler")

_ROLE_PATTERNS: list[tuple[str, tuple[str, ...]]] = [
    ("Wicket-Keeper", ("wicket-keeper", "wicketkeeper", "wicket keeper", "wk-bat", "wk bat", "wk", "keeper")),
    ("All-Rounder", ("all-rounder", "allrounder", "all rounder", "ar", "batting all", "bowling all")),
    ("Bowler", ("bowler", "bowl", "pacer", "fast bowler", "spinner", "leg spinner", "off spinner", "seam")),
    ("Batter", ("batter", "batsman", "batsmen", "bat", "opener", "top order", "middle order", "finisher")),
]

_SQUAD_HEADER_ALIASES: dict[str, tuple[str, ...]] = {
    "full_name": (
        "player name", "player", "name", "full name", "cricketer", "athlete", "player_name", "full_name",
    ),
    "role": (
        "role", "category", "player role", "playing role", "primary role", "discipline", "position", "skill",
    ),
    "designation": (
        "designation", "captain", "captaincy", "leadership", "tag", "title", "status role", "c/vc", "role tag",
    ),
    "nationality": (
        "nationality", "country", "origin", "nation", "citizenship", "home country", "indian/overseas", "overseas",
    ),
    "batting_style": (
        "batting style", "batting hand", "bat style", "batting", "bat hand", "batting_style",
    ),
    "bowling_style": (
        "bowling style", "bowl style", "bowling action", "bowling arm", "bowling_style",
    ),
    "bowling_type": (
        "bowling type", "bowl type", "bowler type", "pace/spin", "pace or spin", "bowling_type",
    ),
    "availability_status": (
        "availability", "availability status", "fitness", "injury status", "status", "available", "availability_status",
    ),
    "availability_notes": (
        "availability notes", "injury notes", "notes", "remarks", "fitness notes", "availability_notes",
    ),
}

_STATS_AGG_ALIASES: dict[str, tuple[str, ...]] = {
    "full_name": ("player name", "player", "name", "full name", "player_name", "full_name"),
    "season": ("season", "year", "edition"),
    "format": ("format", "match format", "type"),
    "matches": ("matches", "mat", "m", "games", "mp", "matches played"),
    "innings_batted": ("innings batted", "inns", "inn", "batting innings", "innings_batted", "b_inns"),
    "runs": ("runs", "total runs", "bat runs", "runs scored", "r"),
    "balls_faced": ("balls faced", "balls", "bf", "balls_faced", "b faced"),
    "highest_score": ("highest score", "hs", "high score", "best score", "highest_score"),
    "not_outs": ("not outs", "no", "not_outs", "not out"),
    "fifties": ("fifties", "50s", "50", "half centuries"),
    "hundreds": ("hundreds", "100s", "100", "centuries"),
    "fours": ("fours", "4s", "4", "boundaries"),
    "sixes": ("sixes", "6s", "6", "maximums"),
    "dot_balls_faced": ("dot balls faced", "dots faced", "dot_balls_faced", "bat dots"),
    "batting_avg": ("batting avg", "bat avg", "batting average", "average", "avg", "batting_avg"),
    "strike_rate": ("strike rate", "sr", "bat sr", "batting sr", "batting strike rate", "strike_rate"),
    "pp_runs": ("pp runs", "powerplay runs", "pp_runs"),
    "pp_balls": ("pp balls", "powerplay balls", "pp_balls"),
    "pp_sr": ("pp sr", "powerplay sr", "powerplay strike rate", "pp_sr"),
    "mid_runs": ("mid runs", "middle runs", "middle overs runs", "mid_runs"),
    "mid_balls": ("mid balls", "middle balls", "middle overs balls", "mid_balls"),
    "mid_sr": ("mid sr", "middle sr", "middle overs sr", "mid_sr"),
    "death_runs": ("death runs", "death overs runs", "death_runs"),
    "death_balls": ("death balls", "death overs balls", "death_balls"),
    "death_sr": ("death sr", "death overs sr", "death strike rate", "death_sr"),
    "vs_pace_avg": ("vs pace avg", "pace avg", "avg vs pace", "vs_pace_avg"),
    "vs_pace_sr": ("vs pace sr", "pace sr", "sr vs pace", "vs_pace_sr"),
    "vs_spin_avg": ("vs spin avg", "spin avg", "avg vs spin", "vs_spin_avg"),
    "vs_spin_sr": ("vs spin sr", "spin sr", "sr vs spin", "vs_spin_sr"),
    "innings_bowled": ("innings bowled", "bowl inns", "innings_bowled"),
    "overs_bowled": ("overs bowled", "overs", "ov", "o", "overs_bowled"),
    "runs_conceded": ("runs conceded", "conceded", "bowl runs", "rc", "runs given", "runs_conceded"),
    "wickets": ("wickets", "wkts", "wkt", "w"),
    "bowling_avg": ("bowling avg", "bowl avg", "bowling average", "bowling_avg"),
    "economy_rate": ("economy rate", "economy", "econ", "er", "eco", "economy_rate"),
    "bowling_sr": ("bowling sr", "bowl sr", "bowling strike rate", "bowling_sr"),
    "best_bowling": ("best bowling", "bbi", "bbm", "best", "best_bowling"),
    "dot_balls_bowled": ("dot balls bowled", "dots bowled", "bowl dots", "dot balls", "dots", "dot_balls_bowled"),
    "maidens": ("maidens", "mdns", "maid"),
    "wides": ("wides", "wd", "wds"),
    "no_balls": ("no balls", "noballs", "nb", "no_balls"),
    "pp_econ": ("pp econ", "powerplay econ", "powerplay economy", "pp_econ"),
    "pp_wickets": ("pp wickets", "powerplay wickets", "pp wkts", "pp_wickets"),
    "mid_econ": ("mid econ", "middle econ", "middle economy", "mid_econ"),
    "mid_wickets": ("mid wickets", "middle wickets", "mid wkts", "mid_wickets"),
    "death_econ": ("death econ", "death economy", "death overs econ", "death_econ"),
    "death_wickets": ("death wickets", "death wkts", "death_wickets"),
    "vs_lhb_econ": ("vs lhb econ", "lhb econ", "econ vs lhb", "vs_lhb_econ"),
    "vs_rhb_econ": ("vs rhb econ", "rhb econ", "econ vs rhb", "vs_rhb_econ"),
    "catches": ("catches", "ct", "catch"),
    "stumpings": ("stumpings", "st", "stumping"),
    "run_outs": ("run outs", "ro", "runouts", "run_outs"),
}

_MATCH_LOG_ALIASES: dict[str, tuple[str, ...]] = {
    "full_name": ("player name", "player", "name", "full name", "player_name", "full_name"),
    "match_date": ("match date", "date", "match_date", "played on"),
    "opponent_code": ("opponent", "opponent code", "opp", "vs", "against", "opponent_code"),
    "venue": ("venue", "ground", "stadium", "city"),
    "season": ("season", "year"),
    "format": ("format", "match format"),
    "runs": ("runs", "bat runs", "runs scored", "r"),
    "balls_faced": ("balls faced", "balls", "bf", "balls_faced"),
    "fours": ("fours", "4s", "4"),
    "sixes": ("sixes", "6s", "6"),
    "dismissed": ("dismissed", "out", "is out", "wicket lost"),
    "overs_bowled": ("overs bowled", "overs", "ov", "o", "overs_bowled"),
    "runs_conceded": ("runs conceded", "conceded", "bowl runs", "rc", "runs_conceded"),
    "wickets": ("wickets", "wkts", "wkt", "w"),
    "dot_balls_bowled": ("dot balls bowled", "dots bowled", "dot balls", "dots", "dot_balls_bowled"),
    "catches": ("catches", "ct"),
    "stumpings": ("stumpings", "st"),
}

_HISTORICAL_MATCH_ALIASES: dict[str, tuple[str, ...]] = {
    "match_date": ("match date", "date", "match_date", "played_at"),
    "team_a": ("team a", "team_a", "team 1", "home team", "team1", "pbks/team a"),
    "team_b": ("team b", "team_b", "team 2", "away team", "team2", "opponent"),
    "venue": ("venue", "stadium", "ground", "city"),
    "pitch_type": ("pitch type", "pitch", "surface", "pitch_type"),
    "toss_winner": ("toss winner", "toss_winner", "toss won by"),
    "toss_decision": ("toss decision", "toss_decision", "decision", "elected to"),
    "winner": ("winner", "match winner", "won by team", "result winner", "winning team"),
    "team_a_score": ("team a score", "team_a_score", "score 1", "team 1 score", "score_a"),
    "team_b_score": ("team b score", "team_b_score", "score 2", "team 2 score", "score_b"),
    "margin": ("margin", "win margin", "result"),
    "format": ("format", "match format"),
}

_TEAM_INFO_ALIASES: dict[str, tuple[str, ...]] = {
    "team_name": ("team name", "team", "franchise", "franchise name", "club", "team_name"),
    "team_code": ("team code", "code", "short code", "abbr", "abbreviation", "team_code"),
    "short_name": ("short name", "city", "short_name"),
    "home_venue": ("home venue", "home ground", "stadium", "venue", "home_venue"),
    "season": ("default season", "season", "year"),
    "format": ("format", "match format"),
    "captain": ("captain", "skipper"),
    "head_coach": ("head coach", "coach"),
    "notes": ("notes", "remarks", "description"),
}

_DOC_SHEET_NAMES = {
    "validation notes",
    "instructions",
    "instructions & schema",
    "instructions and schema",
    "readme",
    "guide",
    "schema",
    "notes",
    "help",
}

_TEAM_INFO_SHEET_NAMES = {
    "teaminfo",
    "team info",
    "team_info",
    "team profile",
    "team metadata",
    "franchise info",
}


def _is_placeholder_cell(val: str | None) -> bool:
    if val is None:
        return False
    s = str(val).strip()
    if not s:
        return False
    if s.startswith("<") and s.endswith(">"):
        return True
    low = s.lower()
    if low in ("yyyy-mm-dd", "int >= 0", "float >= 0", "true | false", "bat | bowl"):
        return True
    return False


def _norm_key(text: Any) -> str:
    if text is None:
        return ""
    s = str(text).strip().lower()
    s = re.sub(r"[^a-z0-9/ ]+", " ", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def normalize_player_name(name: str) -> str:
    """Lowercase normalized key stripped of (C)/(VC) markers and extra spaces."""
    cleaned = re.sub(r"\((?:c|vc|wk|captain|vice[- ]?captain)\)", "", name, flags=re.IGNORECASE)
    cleaned = re.sub(r"\s+", " ", cleaned).strip().lower()
    return cleaned


def _strip_markers_from_name(raw_name: str) -> tuple[str, bool, bool]:
    is_c = bool(re.search(r"\(\s*(?:c|captain)\s*\)", raw_name, flags=re.IGNORECASE))
    is_vc = bool(re.search(r"\(\s*(?:vc|vice[- ]?captain)\s*\)", raw_name, flags=re.IGNORECASE))
    cleaned = re.sub(r"\(\s*(?:c|vc|captain|vice[- ]?captain|wk)\s*\)", "", raw_name, flags=re.IGNORECASE)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned, is_c, is_vc


def normalize_role(raw_role: Any) -> tuple[str, str | None]:
    """Normalize role strictly into Batter, Wicket-Keeper, All-Rounder, or Bowler."""
    if raw_role is None or (isinstance(raw_role, float) and math.isnan(raw_role)):
        return "Batter", "Missing role; defaulted to Batter for display — please verify."
    text = str(raw_role).strip()
    if not text:
        return "Batter", "Empty role; defaulted to Batter for display — please verify."
    low = text.lower()
    for canonical, tokens in _ROLE_PATTERNS:
        for tok in tokens:
            if tok == "wk" or tok == "ar" or tok == "bat" or tok == "bowl":
                if re.search(rf"\b{re.escape(tok)}\b", low):
                    return canonical, None
            elif tok in low:
                return canonical, None
    return "Batter", f"Unrecognized role '{text}'; defaulted to Batter — please review mapping."


def _infer_bowling_type(bowling_style: str | None, bowling_type: str | None) -> str | None:
    for candidate in (bowling_type, bowling_style):
        if not candidate:
            continue
        low = candidate.strip().lower()
        if low in ("none", "n/a", "-", "na", "null"):
            return "None"
        if any(k in low for k in ("spin", "orthodox", "legbreak", "leg break", "offbreak", "off break", "chinaman", "wrist", "googly", "slow left")):
            return "Spin"
        if any(k in low for k in ("fast", "pace", "express", "seam", "swing", "left-arm fast", "right-arm fast")):
            if "medium" in low and "fast" not in low:
                return "Medium"
            return "Pace"
        if "medium" in low:
            return "Medium"
    return None


def _detect_is_overseas(nationality: str | None) -> bool:
    if not nationality:
        return False
    low = nationality.strip().lower()
    if low in ("india", "indian", "ind", "domestic"):
        return False
    if low in ("overseas", "foreign", "international"):
        return True
    if low in ("", "unknown", "n/a", "na", "-"):
        return False
    return True


def _normalize_availability(raw: Any) -> str:
    if raw is None:
        return "Available"
    low = str(raw).strip().lower()
    if not low or low in ("available", "fit", "active", "ready", "yes"):
        return "Available"
    if any(k in low for k in ("injur", "rule", "out", "hamstring", "fracture", "surgery")):
        if "unavailable" in low:
            return "Unavailable"
        return "Injured"
    if "doubt" in low or "uncertain" in low or "assess" in low or "niggle" in low:
        return "Doubtful"
    if "unavail" in low or "absent" in low or "rest" in low or "leave" in low:
        return "Unavailable"
    return "Available"


_NULL_PLACEHOLDERS = {
    "none", "null", "nan", "n/a", "na", "n.a.", "#n/a",
    "-", "—", "–", "\u2212", "not available", "tbd", "nil", "unknown",
}

_NUMERIC_NULL_PLACEHOLDERS = _NULL_PLACEHOLDERS | {"dnb", "tdnb"}


def _clean_str(val: Any) -> str | None:
    if val is None:
        return None
    try:
        if pd.isna(val):
            return None
    except (TypeError, ValueError):
        pass
    s = str(val).strip()
    if not s or s.lower() in _NULL_PLACEHOLDERS:
        return None
    return s


def _parse_numeric(val: Any) -> tuple[float | None, bool]:
    """Return (number_or_None, had_invalid_text)."""
    if val is None:
        return None, False
    try:
        if pd.isna(val):
            return None, False
    except (TypeError, ValueError):
        pass
    if isinstance(val, bool):
        return None, True
    if isinstance(val, (int, float)):
        f = float(val)
        if math.isnan(f) or math.isinf(f):
            return None, False
        return f, False
    s = str(val).strip()
    if not s or s.lower() in _NUMERIC_NULL_PLACEHOLDERS:
        return None, False
    s_clean = s.replace(",", "").replace("*", "").replace("%", "").replace("\u2212", "-").strip()
    if not s_clean or s_clean.lower() in _NUMERIC_NULL_PLACEHOLDERS:
        return None, False
    try:
        f = float(s_clean)
        if math.isnan(f) or math.isinf(f):
            return None, False
        return f, False
    except ValueError:
        return None, True


def _parse_bool_dismissed(val: Any) -> bool | None:
    if val is None:
        return None
    if isinstance(val, bool):
        return val
    s = str(val).strip().lower()
    if not s or s in ("none", "null", "nan", "n/a", "-"):
        return None
    if s in ("true", "yes", "y", "1", "out", "dismissed"):
        return True
    if s in ("false", "no", "n", "0", "not out", "notout", "no*"):
        return False
    return None


def _parse_date_str(val: Any) -> str | None:
    if val is None:
        return None
    try:
        if pd.isna(val):
            return None
    except (TypeError, ValueError):
        pass
    if isinstance(val, (datetime, pd.Timestamp)):
        return val.date().isoformat()
    if isinstance(val, date):
        return val.isoformat()
    s = str(val).strip()
    if not s:
        return None
    try:
        parsed = pd.to_datetime(s, dayfirst=False, errors="coerce")
        if pd.isna(parsed):
            parsed = pd.to_datetime(s, dayfirst=True, errors="coerce")
        if not pd.isna(parsed):
            return parsed.date().isoformat()
    except Exception:
        pass
    return None


def _read_excel_raw(file_path: str, sheet_name: str | None = None) -> tuple[str, list[str], list[list[Any]]]:
    path = resolve_input_path(file_path)
    if not path.exists():
        raise FileNotFoundError(f"Excel file not found: {file_path}")
    ext = path.suffix.lower()
    if ext not in (".xlsx", ".xlsm", ".xls"):
        raise ValueError(f"Unsupported Excel extension '{ext}'. Expected .xlsx or .xls.")

    if ext in (".xlsx", ".xlsm"):
        try:
            wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
        except Exception as exc:
            raise ValueError(f"Could not open .xlsx workbook: {exc}") from exc
        try:
            sheets = list(wb.sheetnames)
            if not sheets:
                raise ValueError("Workbook contains no sheets.")
            chosen = sheet_name if sheet_name else sheets[0]
            if chosen not in sheets:
                raise KeyError(f"Sheet '{chosen}' not found. Available sheets: {sheets}")
            ws = wb[chosen]
            rows: list[list[Any]] = []
            for row in ws.iter_rows(values_only=True):
                rows.append(list(row))
            return chosen, sheets, rows
        finally:
            wb.close()
    else:
        import xlrd

        try:
            wb = xlrd.open_workbook(str(path))
        except Exception as exc:
            raise ValueError(f"Could not open .xls workbook: {exc}") from exc
        sheets = list(wb.sheet_names())
        if not sheets:
            raise ValueError("Workbook contains no sheets.")
        chosen = sheet_name if sheet_name else sheets[0]
        if chosen not in sheets:
            raise KeyError(f"Sheet '{chosen}' not found. Available sheets: {sheets}")
        sh = wb.sheet_by_name(chosen)
        rows = []
        for r in range(sh.nrows):
            row_vals: list[Any] = []
            for c in range(sh.ncols):
                cell = sh.cell(r, c)
                if cell.ctype == xlrd.XL_CELL_DATE:
                    try:
                        dt = xlrd.xldate_as_datetime(cell.value, wb.datemode)
                        row_vals.append(dt.date().isoformat())
                    except Exception:
                        row_vals.append(cell.value)
                elif cell.ctype == xlrd.XL_CELL_EMPTY:
                    row_vals.append(None)
                else:
                    row_vals.append(cell.value)
            rows.append(row_vals)
        return chosen, sheets, rows


def _score_cricket_header_row(row: list[Any]) -> int:
    """Count how many cells in `row` match known cricket workbook header aliases."""
    all_alias_sets = (
        _SQUAD_HEADER_ALIASES,
        _STATS_AGG_ALIASES,
        _MATCH_LOG_ALIASES,
        _HISTORICAL_MATCH_ALIASES,
        _TEAM_INFO_ALIASES,
    )
    best = 0
    norm_cells = {_norm_key(c) for c in row if _clean_str(c) is not None}
    if not norm_cells:
        return 0
    for alias_map in all_alias_sets:
        hits = 0
        for alias_list in alias_map.values():
            if any(_norm_key(a) in norm_cells for a in alias_list):
                hits += 1
        if hits > best:
            best = hits
    return best


def _extract_table(rows: list[list[Any]]) -> tuple[int, list[str], list[list[Any]], int]:
    """Return (header_row_idx, headers, data_rows, empty_rows_skipped)."""
    if not rows:
        return 0, [], [], 0
    header_idx = None
    best_score = 0
    for i, r in enumerate(rows[:10]):
        score = _score_cricket_header_row(r)
        if score > best_score:
            best_score = score
            header_idx = i
    if header_idx is None or best_score < 2:
        header_idx = detect_header_row(rows)
    if header_idx >= len(rows):
        header_idx = 0
    raw_headers = rows[header_idx]
    body_rows = rows[header_idx + 1 :]
    max_cols = max(len(raw_headers), max((len(r) for r in body_rows), default=0))

    # Trim leading & trailing completely blank columns (blank header AND no non-empty values in data rows)
    def _col_has_content(col_i: int) -> bool:
        hv = raw_headers[col_i] if col_i < len(raw_headers) else None
        if _clean_str(hv) is not None:
            return True
        for r in body_rows:
            if col_i < len(r) and _clean_str(r[col_i]) is not None:
                return True
        return False

    start_col = 0
    while start_col < max_cols and not _col_has_content(start_col):
        start_col += 1
    end_col = max_cols
    while end_col > start_col and not _col_has_content(end_col - 1):
        end_col -= 1

    headers: list[str] = []
    seen_lower: dict[str, int] = {}
    for i in range(start_col, end_col):
        val = raw_headers[i] if i < len(raw_headers) else None
        h = _clean_str(val) or f"column_{i - start_col + 1}"
        h_key = h.lower()
        if h_key in seen_lower:
            seen_lower[h_key] += 1
            h = f"{h}_{seen_lower[h_key]}"
        else:
            seen_lower[h_key] = 1
        headers.append(h)

    data_rows: list[list[Any]] = []
    empty_skipped = 0
    for r in body_rows:
        sliced = list(r[start_col:end_col])
        if not any(_clean_str(c) is not None for c in sliced):
            empty_skipped += 1
            continue
        padded = sliced + [None] * max(0, len(headers) - len(sliced))
        data_rows.append(padded[: len(headers)])
    return header_idx, headers, data_rows, empty_skipped


def _auto_map_headers(
    headers: list[str],
    aliases: dict[str, tuple[str, ...]],
    explicit_mapping: dict[str, str] | None = None,
) -> dict[str, str]:
    """Return mapping { canonical_field: excel_header }."""
    mapping: dict[str, str] = {}
    header_norm_lookup = {_norm_key(h): h for h in headers}
    used_headers: set[str] = set()

    # Apply explicit overrides first (accept both {canonical: header} and {header: canonical})
    if explicit_mapping:
        for k, v in explicit_mapping.items():
            if not k or not v:
                continue
            if k in aliases and v in headers:
                mapping[k] = v
                used_headers.add(v)
            elif v in aliases and k in headers:
                mapping[v] = k
                used_headers.add(k)

    # Exact alias match pass
    for canonical, alias_list in aliases.items():
        if canonical in mapping:
            continue
        for alias in alias_list:
            an = _norm_key(alias)
            if an in header_norm_lookup and header_norm_lookup[an] not in used_headers:
                mapping[canonical] = header_norm_lookup[an]
                used_headers.add(header_norm_lookup[an])
                break

    # Substring fallback pass for multi-word aliases (>= 4 chars)
    for canonical, alias_list in aliases.items():
        if canonical in mapping:
            continue
        for alias in alias_list:
            an = _norm_key(alias)
            if len(an) < 4:
                continue
            matched = next(
                (h for h in headers if h not in used_headers and an in _norm_key(h)),
                None,
            )
            if matched:
                mapping[canonical] = matched
                used_headers.add(matched)
                break

    return mapping


def _get_cell(row_dict: dict[str, Any], mapping: dict[str, str], field: str) -> Any:
    hdr = mapping.get(field)
    if not hdr:
        return None
    return row_dict.get(hdr)


# ---------------------------------------------------------------------------
# 1. Squad Excel Parser
# ---------------------------------------------------------------------------
def parse_squad_excel(
    file_path: str,
    sheet_name: str | None = None,
    column_mapping: dict[str, str] | None = None,
) -> dict[str, Any]:
    chosen, sheets, raw_rows = _read_excel_raw(file_path, sheet_name)
    header_idx, headers, data_rows, empty_skipped = _extract_table(raw_rows)
    mapping = _auto_map_headers(headers, _SQUAD_HEADER_ALIASES, column_mapping)

    warnings: list[str] = []
    if empty_skipped > 0:
        warnings.append(f"Skipped {empty_skipped} empty row(s).")
    if "full_name" not in mapping:
        warnings.append("Could not auto-detect a Player Name column. Please map it explicitly.")

    players: list[dict[str, Any]] = []
    seen_names: dict[str, int] = {}
    duplicates: list[str] = []
    role_counts: dict[str, int] = {r: 0 for r in CANONICAL_ROLES}

    for idx, row in enumerate(data_rows):
        row_dict = dict(zip(headers, row))
        raw_name = _clean_str(_get_cell(row_dict, mapping, "full_name"))
        if not raw_name:
            warnings.append(f"Row {header_idx + idx + 2}: missing player name — skipped.")
            continue
        if _is_placeholder_cell(raw_name):
            continue

        clean_name, name_is_c, name_is_vc = _strip_markers_from_name(raw_name)
        norm_name = normalize_player_name(clean_name)
        if not norm_name:
            warnings.append(f"Row {header_idx + idx + 2}: invalid player name '{raw_name}' — skipped.")
            continue

        if norm_name in seen_names:
            duplicates.append(clean_name)
            warnings.append(f"Duplicate player name detected: '{clean_name}' (row {header_idx + idx + 2}).")
        else:
            seen_names[norm_name] = idx + 1

        raw_role = _get_cell(row_dict, mapping, "role")
        role, role_warn = normalize_role(raw_role)
        if role_warn:
            warnings.append(f"{clean_name}: {role_warn}")
        role_counts[role] = role_counts.get(role, 0) + 1

        raw_desig = _clean_str(_get_cell(row_dict, mapping, "designation"))
        desig_low = (raw_desig or "").lower()
        is_vice_captain = name_is_vc or ("vice" in desig_low) or bool(re.search(r"\bvc\b", desig_low))
        is_captain = (not is_vice_captain) and (
            name_is_c or ("captain" in desig_low) or bool(re.search(r"\bc\b", desig_low))
        )

        nationality = _clean_str(_get_cell(row_dict, mapping, "nationality"))
        is_overseas = _detect_is_overseas(nationality)
        batting_style = _clean_str(_get_cell(row_dict, mapping, "batting_style"))
        bowling_style = _clean_str(_get_cell(row_dict, mapping, "bowling_style"))
        raw_btype = _clean_str(_get_cell(row_dict, mapping, "bowling_type"))
        bowling_type = _infer_bowling_type(bowling_style, raw_btype)
        availability_status = _normalize_availability(_get_cell(row_dict, mapping, "availability_status"))
        availability_notes = _clean_str(_get_cell(row_dict, mapping, "availability_notes"))

        players.append(
            {
                "full_name": clean_name,
                "normalized_name": norm_name,
                "role": role,
                "designation": raw_desig or ("Captain" if is_captain else ("Vice-Captain" if is_vice_captain else None)),
                "is_captain": is_captain,
                "is_vice_captain": is_vice_captain,
                "nationality": nationality,
                "is_overseas": is_overseas,
                "batting_style": batting_style,
                "bowling_style": bowling_style,
                "bowling_type": bowling_type,
                "availability_status": availability_status,
                "availability_notes": availability_notes,
            }
        )

    return to_json_safe(
        {
            "sheet_name": chosen,
            "sheets": sheets,
            "detected_header_row": header_idx,
            "headers": headers,
            "detected_mapping": mapping,
            "total_rows": len(players),
            "empty_rows_skipped": empty_skipped,
            "role_summary": role_counts,
            "players": players,
            "duplicates": sorted(set(duplicates)),
            "warnings": warnings,
        }
    )


# ---------------------------------------------------------------------------
# 2. Player Stats / Match Logs Excel Parser
# ---------------------------------------------------------------------------
_INT_STAT_FIELDS = {
    "matches", "innings_batted", "runs", "balls_faced", "highest_score", "not_outs",
    "fifties", "hundreds", "fours", "sixes", "dot_balls_faced",
    "pp_runs", "pp_balls", "mid_runs", "mid_balls", "death_runs", "death_balls",
    "innings_bowled", "runs_conceded", "wickets", "dot_balls_bowled", "maidens",
    "wides", "no_balls", "pp_wickets", "mid_wickets", "death_wickets",
    "catches", "stumpings", "run_outs",
}

_FLOAT_STAT_FIELDS = {
    "batting_avg", "strike_rate", "pp_sr", "mid_sr", "death_sr",
    "vs_pace_avg", "vs_pace_sr", "vs_spin_avg", "vs_spin_sr",
    "overs_bowled", "bowling_avg", "economy_rate", "bowling_sr",
    "pp_econ", "mid_econ", "death_econ", "vs_lhb_econ", "vs_rhb_econ",
}

_NON_NEGATIVE_FIELDS = _INT_STAT_FIELDS | _FLOAT_STAT_FIELDS


def _detect_stats_mode(headers: list[str], mapping_log: dict[str, str], mapping_agg: dict[str, str]) -> str:
    norm_headers = {_norm_key(h) for h in headers}
    if any(k in norm_headers for k in ("match date", "match_date", "date", "opponent", "opponent code", "opp", "against")):
        return "match_logs"
    if "match_date" in mapping_log or "opponent_code" in mapping_log:
        return "match_logs"
    return "aggregate"


def parse_stats_excel(
    file_path: str,
    sheet_name: str | None = None,
    column_mapping: dict[str, str] | None = None,
    season: str = "Overall",
    format_type: str = "T20",
    mode: str | None = None,
) -> dict[str, Any]:
    chosen, sheets, raw_rows = _read_excel_raw(file_path, sheet_name)
    header_idx, headers, data_rows, empty_skipped = _extract_table(raw_rows)

    map_agg = _auto_map_headers(headers, _STATS_AGG_ALIASES, column_mapping)
    map_log = _auto_map_headers(headers, _MATCH_LOG_ALIASES, column_mapping)
    resolved_mode = mode if mode in ("aggregate", "match_logs") else _detect_stats_mode(headers, map_log, map_agg)
    mapping = map_log if resolved_mode == "match_logs" else map_agg

    warnings: list[str] = []
    if empty_skipped > 0:
        warnings.append(f"Skipped {empty_skipped} empty row(s).")
    if "full_name" not in mapping:
        warnings.append("Could not auto-detect a Player Name column.")

    records: list[dict[str, Any]] = []
    validation_errors: list[str] = []

    for idx, row in enumerate(data_rows):
        row_num = header_idx + idx + 2
        row_dict = dict(zip(headers, row))
        raw_name = _clean_str(_get_cell(row_dict, mapping, "full_name"))
        if not raw_name:
            warnings.append(f"Row {row_num}: missing player name — skipped.")
            continue
        if _is_placeholder_cell(raw_name):
            continue
        clean_name, _, _ = _strip_markers_from_name(raw_name)
        norm_name = normalize_player_name(clean_name)

        if resolved_mode == "match_logs":
            rec: dict[str, Any] = {
                "full_name": clean_name,
                "normalized_name": norm_name,
                "match_date": _parse_date_str(_get_cell(row_dict, mapping, "match_date")),
                "opponent_code": _clean_str(_get_cell(row_dict, mapping, "opponent_code")),
                "venue": _clean_str(_get_cell(row_dict, mapping, "venue")),
                "season": _clean_str(_get_cell(row_dict, mapping, "season")) or season,
                "format": _clean_str(_get_cell(row_dict, mapping, "format")) or format_type,
                "dismissed": _parse_bool_dismissed(_get_cell(row_dict, mapping, "dismissed")),
            }
            for field in ("runs", "balls_faced", "fours", "sixes", "runs_conceded", "wickets", "dot_balls_bowled", "catches", "stumpings"):
                raw_v = _get_cell(row_dict, mapping, field)
                num, invalid = _parse_numeric(raw_v)
                if invalid:
                    validation_errors.append(f"Row {row_num} ({clean_name}): invalid numeric value '{raw_v}' for {field}.")
                    rec[field] = None
                elif num is not None and num < 0:
                    validation_errors.append(f"Row {row_num} ({clean_name}): negative value {num} rejected for {field}.")
                    rec[field] = None
                else:
                    rec[field] = int(round(num)) if num is not None else None
            ov_raw = _get_cell(row_dict, mapping, "overs_bowled")
            ov, ov_inv = _parse_numeric(ov_raw)
            if ov_inv:
                validation_errors.append(f"Row {row_num} ({clean_name}): invalid overs '{ov_raw}'.")
                rec["overs_bowled"] = None
            elif ov is not None and ov < 0:
                validation_errors.append(f"Row {row_num} ({clean_name}): negative overs {ov} rejected.")
                rec["overs_bowled"] = None
            else:
                rec["overs_bowled"] = round(ov, 1) if ov is not None else None
            # Only set default True for dismissed if batting data exists and dismissed omitted
            if rec["dismissed"] is None and rec.get("runs") is not None:
                rec["dismissed"] = True
            records.append(rec)
        else:
            rec = {
                "full_name": clean_name,
                "normalized_name": norm_name,
                "season": _clean_str(_get_cell(row_dict, mapping, "season")) or season,
                "format": _clean_str(_get_cell(row_dict, mapping, "format")) or format_type,
                "best_bowling": _clean_str(_get_cell(row_dict, mapping, "best_bowling")),
            }
            for field in _INT_STAT_FIELDS:
                if field not in mapping:
                    rec[field] = None
                    continue
                raw_v = _get_cell(row_dict, mapping, field)
                num, invalid = _parse_numeric(raw_v)
                if invalid:
                    validation_errors.append(f"Row {row_num} ({clean_name}): invalid numeric value '{raw_v}' for {field}.")
                    rec[field] = None
                elif num is not None and num < 0:
                    validation_errors.append(f"Row {row_num} ({clean_name}): negative value {num} rejected for {field}.")
                    rec[field] = None
                else:
                    rec[field] = int(round(num)) if num is not None else None
            for field in _FLOAT_STAT_FIELDS:
                if field not in mapping:
                    rec[field] = None
                    continue
                raw_v = _get_cell(row_dict, mapping, field)
                num, invalid = _parse_numeric(raw_v)
                if invalid:
                    validation_errors.append(f"Row {row_num} ({clean_name}): invalid numeric value '{raw_v}' for {field}.")
                    rec[field] = None
                elif num is not None and num < 0:
                    validation_errors.append(f"Row {row_num} ({clean_name}): negative value {num} rejected for {field}.")
                    rec[field] = None
                else:
                    rec[field] = round(num, 2) if num is not None else None
            records.append(rec)

    if validation_errors:
        warnings.extend(validation_errors[:25])

    return to_json_safe(
        {
            "mode": resolved_mode,
            "sheet_name": chosen,
            "sheets": sheets,
            "detected_header_row": header_idx,
            "headers": headers,
            "detected_mapping": mapping,
            "total_rows": len(records),
            "empty_rows_skipped": empty_skipped,
            "season": season,
            "format": format_type,
            "records": records,
            "validation_errors": validation_errors,
            "warnings": warnings,
        }
    )


# ---------------------------------------------------------------------------
# 3. Historical Matches Excel Parser
# ---------------------------------------------------------------------------
def parse_historical_matches_excel(
    file_path: str,
    sheet_name: str | None = None,
) -> dict[str, Any]:
    chosen, sheets, raw_rows = _read_excel_raw(file_path, sheet_name)
    header_idx, headers, data_rows, empty_skipped = _extract_table(raw_rows)
    mapping = _auto_map_headers(headers, _HISTORICAL_MATCH_ALIASES)

    warnings: list[str] = []
    if empty_skipped > 0:
        warnings.append(f"Skipped {empty_skipped} empty row(s).")
    for req in ("team_a", "team_b", "winner"):
        if req not in mapping:
            warnings.append(f"Column '{req}' could not be auto-detected.")

    matches: list[dict[str, Any]] = []
    for idx, row in enumerate(data_rows):
        row_num = header_idx + idx + 2
        row_dict = dict(zip(headers, row))
        team_a = _clean_str(_get_cell(row_dict, mapping, "team_a"))
        team_b = _clean_str(_get_cell(row_dict, mapping, "team_b"))
        if not team_a or not team_b:
            warnings.append(f"Row {row_num}: missing team_a or team_b — skipped.")
            continue
        if _is_placeholder_cell(team_a) or _is_placeholder_cell(team_b):
            continue
        match_date = _parse_date_str(_get_cell(row_dict, mapping, "match_date"))
        score_a_num, _ = _parse_numeric(_get_cell(row_dict, mapping, "team_a_score"))
        score_b_num, _ = _parse_numeric(_get_cell(row_dict, mapping, "team_b_score"))
        toss_dec = _clean_str(_get_cell(row_dict, mapping, "toss_decision"))
        if toss_dec:
            if "bat" in toss_dec.lower():
                toss_dec = "Bat"
            elif "bowl" in toss_dec.lower() or "field" in toss_dec.lower():
                toss_dec = "Bowl"
        matches.append(
            {
                "match_date": match_date,
                "team_a": team_a,
                "team_b": team_b,
                "venue": _clean_str(_get_cell(row_dict, mapping, "venue")),
                "pitch_type": _clean_str(_get_cell(row_dict, mapping, "pitch_type")) or "Balanced",
                "toss_winner": _clean_str(_get_cell(row_dict, mapping, "toss_winner")),
                "toss_decision": toss_dec,
                "winner": _clean_str(_get_cell(row_dict, mapping, "winner")),
                "team_a_score": int(round(score_a_num)) if score_a_num is not None else _clean_str(_get_cell(row_dict, mapping, "team_a_score")),
                "team_b_score": int(round(score_b_num)) if score_b_num is not None else _clean_str(_get_cell(row_dict, mapping, "team_b_score")),
                "margin": _clean_str(_get_cell(row_dict, mapping, "margin")),
                "format": _clean_str(_get_cell(row_dict, mapping, "format")) or "T20",
            }
        )

    # Chronological sort for leak-free ML calibration (missing dates last)
    matches.sort(key=lambda m: (m["match_date"] is None, m["match_date"] or "9999-12-31"))

    return to_json_safe(
        {
            "sheet_name": chosen,
            "sheets": sheets,
            "detected_header_row": header_idx,
            "headers": headers,
            "detected_mapping": mapping,
            "total_rows": len(matches),
            "empty_rows_skipped": empty_skipped,
            "matches": matches,
            "warnings": warnings,
        }
    )


# ---------------------------------------------------------------------------
# 3b. Unified Team Workbook Parser (Squad + Stats + Match Logs + Multi-Sheet)
# ---------------------------------------------------------------------------
def _infer_role_from_stats(stat_rec: dict[str, Any]) -> str:
    stumpings = stat_rec.get("stumpings") or 0
    runs = stat_rec.get("runs") or 0
    wkts = stat_rec.get("wickets") or 0
    overs = stat_rec.get("overs_bowled") or 0
    inns_bowl = stat_rec.get("innings_bowled") or 0
    if stumpings > 0:
        return "Wicket-Keeper"
    has_batting = runs >= 80 or (runs > 0 and (stat_rec.get("batting_avg") or 0) >= 18)
    has_bowling = wkts >= 3 or overs >= 8 or inns_bowl >= 3
    if has_batting and has_bowling:
        return "All-Rounder"
    if has_bowling and not has_batting:
        return "Bowler"
    if wkts > 0 and runs == 0:
        return "Bowler"
    return "Batter"


def _parse_team_info_sheet(headers: list[str], data_rows: list[list[Any]]) -> dict[str, str | None] | None:
    """Parse TeamInfo sheet in either horizontal (row 1 headers / row 2 values) or vertical (Field | Value) layout."""
    if not headers or not data_rows:
        return None
    mapping = _auto_map_headers(headers, _TEAM_INFO_ALIASES, None)
    info: dict[str, str | None] = {}

    if mapping:
        row_dict = dict(zip(headers, data_rows[0]))
        for field in _TEAM_INFO_ALIASES:
            val = _clean_str(_get_cell(row_dict, mapping, field))
            if val and not _is_placeholder_cell(val):
                info[field] = val
    elif len(headers) >= 2:
        # Vertical key-value fallback: Field | Value
        for row in data_rows:
            raw_k = _clean_str(row[0] if len(row) > 0 else None)
            raw_v = _clean_str(row[1] if len(row) > 1 else None)
            if not raw_k or not raw_v or _is_placeholder_cell(raw_v):
                continue
            nk = _norm_key(raw_k)
            for field, alias_list in _TEAM_INFO_ALIASES.items():
                if any(nk == _norm_key(a) for a in alias_list):
                    info[field] = raw_v
                    break

    return info if info else None


def _parse_historical_rows(
    headers: list[str],
    data_rows: list[list[Any]],
    mapping: dict[str, str],
    default_format: str = "T20",
) -> list[dict[str, Any]]:
    matches: list[dict[str, Any]] = []
    for row in data_rows:
        row_dict = dict(zip(headers, row))
        team_a = _clean_str(_get_cell(row_dict, mapping, "team_a"))
        team_b = _clean_str(_get_cell(row_dict, mapping, "team_b"))
        if not team_a or not team_b or _is_placeholder_cell(team_a) or _is_placeholder_cell(team_b):
            continue
        match_date = _parse_date_str(_get_cell(row_dict, mapping, "match_date"))
        score_a_num, _ = _parse_numeric(_get_cell(row_dict, mapping, "team_a_score"))
        score_b_num, _ = _parse_numeric(_get_cell(row_dict, mapping, "team_b_score"))
        toss_dec = _clean_str(_get_cell(row_dict, mapping, "toss_decision"))
        if toss_dec:
            if _is_placeholder_cell(toss_dec):
                toss_dec = None
            elif "bat" in toss_dec.lower():
                toss_dec = "Bat"
            elif "bowl" in toss_dec.lower() or "field" in toss_dec.lower():
                toss_dec = "Bowl"
        winner_val = _clean_str(_get_cell(row_dict, mapping, "winner"))
        if _is_placeholder_cell(winner_val):
            winner_val = None
        toss_winner_val = _clean_str(_get_cell(row_dict, mapping, "toss_winner"))
        if _is_placeholder_cell(toss_winner_val):
            toss_winner_val = None
        venue_val = _clean_str(_get_cell(row_dict, mapping, "venue"))
        if _is_placeholder_cell(venue_val):
            venue_val = None
        pitch_val = _clean_str(_get_cell(row_dict, mapping, "pitch_type"))
        if not pitch_val or _is_placeholder_cell(pitch_val):
            pitch_val = "Balanced"
        margin_val = _clean_str(_get_cell(row_dict, mapping, "margin"))
        if _is_placeholder_cell(margin_val):
            margin_val = None
        fmt_val = _clean_str(_get_cell(row_dict, mapping, "format"))
        if not fmt_val or _is_placeholder_cell(fmt_val):
            fmt_val = default_format
        matches.append(
            {
                "match_date": match_date,
                "team_a": team_a,
                "team_b": team_b,
                "venue": venue_val,
                "pitch_type": pitch_val,
                "toss_winner": toss_winner_val,
                "toss_decision": toss_dec,
                "winner": winner_val,
                "team_a_score": int(round(score_a_num)) if score_a_num is not None else _clean_str(_get_cell(row_dict, mapping, "team_a_score")),
                "team_b_score": int(round(score_b_num)) if score_b_num is not None else _clean_str(_get_cell(row_dict, mapping, "team_b_score")),
                "margin": margin_val,
                "format": fmt_val,
            }
        )
    return matches


def parse_team_workbook(
    file_path: str,
    sheet_name: str | None = None,
    season: str = "Overall",
    format_type: str = "T20",
) -> dict[str, Any]:
    """
    Intelligently parses ANY team Excel workbook (.xlsx/.xls) — single or multi-sheet —
    containing TeamInfo, Squad roster, aggregate PlayerStats, combined squad+stats,
    MatchLogs, and/or HistoricalMatches. Preserves unmapped columns inside `extra_metrics`.
    """
    _, all_sheets, _ = _read_excel_raw(file_path, sheet_name)
    target_sheets = [sheet_name] if (sheet_name and sheet_name in all_sheets) else list(all_sheets)

    team_info: dict[str, str | None] | None = None
    historical_matches: list[dict[str, Any]] = []
    players_by_norm: dict[str, dict[str, Any]] = {}
    stats_by_key: dict[tuple[str, str, str], dict[str, Any]] = {}
    match_logs: list[dict[str, Any]] = []
    sheets_analyzed: list[str] = []
    stat_columns_detected: set[str] = set()
    extra_columns_detected: set[str] = set()
    warnings: list[str] = []

    effective_season = season
    effective_format = format_type

    for sname in target_sheets:
        sname_norm = re.sub(r"\s+", " ", sname.strip().lower())
        if sname_norm in _DOC_SHEET_NAMES:
            continue

        try:
            _, _, raw_rows = _read_excel_raw(file_path, sname)
        except Exception as exc:
            warnings.append(f"Sheet '{sname}': could not be read ({exc}).")
            continue
        if not raw_rows or all(all(c is None or str(c).strip() == "" for c in r) for r in raw_rows):
            continue

        header_idx, headers, data_rows, empty_skipped = _extract_table(raw_rows)
        if not headers or not data_rows:
            continue

        map_squad = _auto_map_headers(headers, _SQUAD_HEADER_ALIASES, None)
        map_agg = _auto_map_headers(headers, _STATS_AGG_ALIASES, None)
        map_log = _auto_map_headers(headers, _MATCH_LOG_ALIASES, None)
        map_hist = _auto_map_headers(headers, _HISTORICAL_MATCH_ALIASES, None)
        map_info = _auto_map_headers(headers, _TEAM_INFO_ALIASES, None)

        name_col = map_squad.get("full_name") or map_agg.get("full_name") or map_log.get("full_name")
        is_hist_sheet = (
            "team_a" in map_hist
            and "team_b" in map_hist
            and (not name_col or any(tok in sname_norm for tok in ("historical", "history", "matches", "h2h")))
        )
        is_team_info_sheet = (
            not is_hist_sheet
            and (
                sname_norm in _TEAM_INFO_SHEET_NAMES
                or (("team_name" in map_info or "team_code" in map_info) and not name_col)
            )
        )

        # Case A: TeamInfo metadata sheet
        if is_team_info_sheet:
            parsed_info = _parse_team_info_sheet(headers, data_rows)
            if parsed_info:
                if team_info is None:
                    team_info = parsed_info
                else:
                    for k, v in parsed_info.items():
                        if v and not team_info.get(k):
                            team_info[k] = v
                if effective_season == "Overall" and parsed_info.get("season"):
                    effective_season = parsed_info["season"] or "Overall"
                if effective_format == "T20" and parsed_info.get("format"):
                    effective_format = parsed_info["format"] or "T20"
                sheets_analyzed.append(sname)
            continue

        # Case B: HistoricalMatches sheet
        if is_hist_sheet:
            parsed_hist = _parse_historical_rows(headers, data_rows, map_hist, default_format=effective_format)
            if parsed_hist:
                historical_matches.extend(parsed_hist)
                sheets_analyzed.append(sname)
            continue

        # Case C: Squad / PlayerStats / Combined / MatchLogs sheet
        if not name_col:
            warnings.append(f"Sheet '{sname}': skipped because no Player Name column was detected.")
            continue

        sheets_analyzed.append(sname)
        if empty_skipped > 0:
            warnings.append(f"Sheet '{sname}': skipped {empty_skipped} empty row(s).")

        is_log_sheet = (
            _detect_stats_mode(headers, map_log, map_agg) == "match_logs"
            and len([k for k in map_log if k not in ("full_name", "season", "format")]) >= 2
        )
        agg_stat_keys = [k for k in map_agg if k in (_INT_STAT_FIELDS | _FLOAT_STAT_FIELDS | {"best_bowling"})]
        has_squad_meta = any(k in map_squad for k in ("role", "designation", "nationality", "batting_style", "bowling_style", "bowling_type", "availability_status"))
        has_agg_stats = (not is_log_sheet) and len(agg_stat_keys) > 0

        # Track mapped columns to capture extra unmapped numeric columns
        mapped_headers: set[str] = set(map_squad.values()) | set(map_agg.values()) | set(map_log.values())
        unmapped_headers = [h for h in headers if h and h not in mapped_headers and not str(h).startswith("Column_")]

        for k in agg_stat_keys:
            stat_columns_detected.add(k)

        for idx, row in enumerate(data_rows):
            row_num = header_idx + idx + 2
            row_dict = dict(zip(headers, row))
            raw_name = _clean_str(row_dict.get(name_col))
            if not raw_name or _is_placeholder_cell(raw_name):
                continue
            clean_name, name_is_c, name_is_vc = _strip_markers_from_name(raw_name)
            norm_name = normalize_player_name(clean_name)
            if not norm_name:
                continue

            # Parse squad fields if present or create stub
            if has_squad_meta or (not is_log_sheet and norm_name not in players_by_norm):
                raw_role = _get_cell(row_dict, map_squad, "role") if "role" in map_squad else None
                role_val, role_warn = normalize_role(raw_role) if raw_role is not None else (None, None)
                if role_warn and has_squad_meta:
                    warnings.append(f"Sheet '{sname}' row {row_num} ({clean_name}): {role_warn}")
                raw_desig = _clean_str(_get_cell(row_dict, map_squad, "designation")) if "designation" in map_squad else None
                desig_low = (raw_desig or "").lower()
                is_vc = name_is_vc or ("vice" in desig_low) or bool(re.search(r"\bvc\b", desig_low))
                is_c = (not is_vc) and (name_is_c or ("captain" in desig_low) or bool(re.search(r"\bc\b", desig_low)))
                nationality = _clean_str(_get_cell(row_dict, map_squad, "nationality")) if "nationality" in map_squad else None
                batting_style = _clean_str(_get_cell(row_dict, map_squad, "batting_style")) if "batting_style" in map_squad else None
                bowling_style = _clean_str(_get_cell(row_dict, map_squad, "bowling_style")) if "bowling_style" in map_squad else None
                raw_btype = _clean_str(_get_cell(row_dict, map_squad, "bowling_type")) if "bowling_type" in map_squad else None
                bowling_type = _infer_bowling_type(bowling_style, raw_btype)
                availability_status = (
                    _normalize_availability(_get_cell(row_dict, map_squad, "availability_status"))
                    if "availability_status" in map_squad
                    else "Available"
                )
                availability_notes = _clean_str(_get_cell(row_dict, map_squad, "availability_notes")) if "availability_notes" in map_squad else None

                existing = players_by_norm.get(norm_name)
                if existing is None:
                    players_by_norm[norm_name] = {
                        "full_name": clean_name,
                        "normalized_name": norm_name,
                        "role": role_val,  # None allowed temporarily; inferred from stats or defaulted below
                        "designation": raw_desig or ("Captain" if is_c else ("Vice-Captain" if is_vc else None)),
                        "is_captain": is_c,
                        "is_vice_captain": is_vc,
                        "nationality": nationality,
                        "is_overseas": _detect_is_overseas(nationality) if nationality else False,
                        "batting_style": batting_style,
                        "bowling_style": bowling_style,
                        "bowling_type": bowling_type,
                        "availability_status": availability_status,
                        "availability_notes": availability_notes,
                    }
                else:
                    if role_val and not existing.get("role"):
                        existing["role"] = role_val
                    if raw_desig and not existing.get("designation"):
                        existing["designation"] = raw_desig
                    if is_c:
                        existing["is_captain"] = True
                    if is_vc:
                        existing["is_vice_captain"] = True
                    if nationality and not existing.get("nationality"):
                        existing["nationality"] = nationality
                        existing["is_overseas"] = _detect_is_overseas(nationality)
                    if batting_style and not existing.get("batting_style"):
                        existing["batting_style"] = batting_style
                    if bowling_style and not existing.get("bowling_style"):
                        existing["bowling_style"] = bowling_style
                    if bowling_type and not existing.get("bowling_type"):
                        existing["bowling_type"] = bowling_type
                    if "availability_status" in map_squad and availability_status != "Available":
                        existing["availability_status"] = availability_status
                    if availability_notes and not existing.get("availability_notes"):
                        existing["availability_notes"] = availability_notes

            # Parse aggregate stats row
            if has_agg_stats:
                rec_season = _clean_str(_get_cell(row_dict, map_agg, "season")) or effective_season
                rec_fmt = _clean_str(_get_cell(row_dict, map_agg, "format")) or effective_format
                skey = (norm_name, rec_season, rec_fmt)
                rec = stats_by_key.get(skey) or {
                    "full_name": clean_name,
                    "normalized_name": norm_name,
                    "season": rec_season,
                    "format": rec_fmt,
                    "best_bowling": None,
                    "extra_metrics": {},
                }
                if "best_bowling" in map_agg:
                    bb = _clean_str(_get_cell(row_dict, map_agg, "best_bowling"))
                    if bb and not _is_placeholder_cell(bb):
                        rec["best_bowling"] = bb

                has_any_stat = bool(rec.get("best_bowling"))
                for field in _INT_STAT_FIELDS:
                    if field not in map_agg:
                        continue
                    num, invalid = _parse_numeric(_get_cell(row_dict, map_agg, field))
                    if not invalid and num is not None and num >= 0:
                        rec[field] = int(round(num))
                        has_any_stat = True
                for field in _FLOAT_STAT_FIELDS:
                    if field not in map_agg:
                        continue
                    num, invalid = _parse_numeric(_get_cell(row_dict, map_agg, field))
                    if not invalid and num is not None and num >= 0:
                        rec[field] = round(num, 2)
                        has_any_stat = True

                # Capture extra unmapped numeric or short descriptive columns so no team data is lost
                extra = rec.get("extra_metrics") or {}
                for uh in unmapped_headers:
                    raw_u = row_dict.get(uh)
                    num_u, inv_u = _parse_numeric(raw_u)
                    if not inv_u and num_u is not None:
                        extra[str(uh).strip()] = round(num_u, 2)
                        extra_columns_detected.add(str(uh).strip())
                        has_any_stat = True
                    elif raw_u is not None and str(uh).strip().lower() not in ("sno", "s.no", "sr no", "id", "#"):
                        txt_u = _clean_str(raw_u)
                        if txt_u and len(txt_u) <= 40 and not _is_placeholder_cell(txt_u):
                            extra[str(uh).strip()] = txt_u
                            extra_columns_detected.add(str(uh).strip())
                rec["extra_metrics"] = extra

                if has_any_stat:
                    stats_by_key[skey] = rec

            # Parse match-log row
            elif is_log_sheet:
                log_rec: dict[str, Any] = {
                    "full_name": clean_name,
                    "normalized_name": norm_name,
                    "match_date": _parse_date_str(_get_cell(row_dict, map_log, "match_date")),
                    "opponent_code": _clean_str(_get_cell(row_dict, map_log, "opponent_code")),
                    "venue": _clean_str(_get_cell(row_dict, map_log, "venue")),
                    "season": _clean_str(_get_cell(row_dict, map_log, "season")) or effective_season,
                    "format": _clean_str(_get_cell(row_dict, map_log, "format")) or effective_format,
                    "dismissed": _parse_bool_dismissed(_get_cell(row_dict, map_log, "dismissed")),
                }
                for field in ("runs", "balls_faced", "fours", "sixes", "runs_conceded", "wickets", "dot_balls_bowled", "catches", "stumpings"):
                    if field in map_log:
                        num, inv = _parse_numeric(_get_cell(row_dict, map_log, field))
                        log_rec[field] = int(round(num)) if (not inv and num is not None and num >= 0) else None
                if "overs_bowled" in map_log:
                    ov, ov_inv = _parse_numeric(_get_cell(row_dict, map_log, "overs_bowled"))
                    log_rec["overs_bowled"] = round(ov, 1) if (not ov_inv and ov is not None and ov >= 0) else None
                if log_rec["dismissed"] is None and log_rec.get("runs") is not None:
                    log_rec["dismissed"] = True
                match_logs.append(log_rec)
                if norm_name not in players_by_norm:
                    players_by_norm[norm_name] = {
                        "full_name": clean_name,
                        "normalized_name": norm_name,
                        "role": None,
                        "designation": None,
                        "is_captain": name_is_c,
                        "is_vice_captain": name_is_vc,
                        "nationality": None,
                        "is_overseas": False,
                        "batting_style": None,
                        "bowling_style": None,
                        "bowling_type": None,
                        "availability_status": "Available",
                        "availability_notes": None,
                    }

    # Finalize player roles (infer from stats when squad sheet didn't specify Role)
    stats_lookup: dict[str, dict[str, Any]] = {}
    for (nn, _, _), rec in stats_by_key.items():
        stats_lookup[nn] = rec

    role_summary: dict[str, int] = {r: 0 for r in CANONICAL_ROLES}
    players_out: list[dict[str, Any]] = []
    for nn, p in players_by_norm.items():
        if not p.get("role"):
            sr = stats_lookup.get(nn)
            p["role"] = _infer_role_from_stats(sr) if sr else "Batter"
        role_summary[p["role"]] = role_summary.get(p["role"], 0) + 1
        players_out.append(p)

    # Sort historical matches chronologically for leak-free ML calibration
    historical_matches.sort(key=lambda m: (m["match_date"] is None, m["match_date"] or "9999-12-31"))

    stats_out = list(stats_by_key.values())
    players_with_stats = len({r["normalized_name"] for r in stats_out} | {l["normalized_name"] for l in match_logs})

    return to_json_safe(
        {
            "sheets_analyzed": sheets_analyzed,
            "sheet_names": all_sheets,
            "team_info": team_info,
            "total_players": len(players_out),
            "players_with_stats": players_with_stats,
            "total_historical_matches": len(historical_matches),
            "stat_columns_detected": sorted(stat_columns_detected),
            "extra_columns_detected": sorted(extra_columns_detected),
            "role_summary": role_summary,
            "players": players_out,
            "stats_records": stats_out,
            "match_logs": match_logs,
            "historical_matches": historical_matches,
            "warnings": warnings[:40],
        }
    )


# ---------------------------------------------------------------------------
# 4. Template Generator (.xlsx) — No fake player stats!
# ---------------------------------------------------------------------------
_TEMPLATES: dict[str, dict[str, Any]] = {
    "squad": {
        "sheet_name": "Squad",
        "headers": [
            "Player Name", "Role", "Designation", "Nationality",
            "Batting Style", "Bowling Style", "Bowling Type", "Availability", "Notes",
        ],
        "format_hint": [
            "<Full Name>",
            "Batter | Wicket-Keeper | All-Rounder | Bowler",
            "Captain | Vice-Captain | (leave blank)",
            "India | Australia | England | ...",
            "Right-hand bat | Left-hand bat",
            "Right-arm fast | Left-arm orthodox | ...",
            "Pace | Spin | Medium | None",
            "Available | Injured | Doubtful | Unavailable",
            "(Optional fitness/tactical notes)",
        ],
        "notes": [
            ("Player Name", "Required. Duplicates are flagged automatically. Markers like (C) or (VC) are also detected."),
            ("Role", "Required. Normalized strictly into: Batter, Wicket-Keeper, All-Rounder, Bowler."),
            ("Designation", "Optional. Captain or Vice-Captain."),
            ("Nationality", "Optional. Non-India values are flagged as overseas for IPL XI validation."),
            ("Bowling Type", "Optional. Pace, Spin, Medium, or None. Inferred from Bowling Style if omitted."),
            ("Availability", "Optional. Defaults to Available."),
            ("Data Integrity", "Leave Row 2 blank or replace it before uploading; no fake player stats are included."),
        ],
    },
    "player_stats": {
        "sheet_name": "PlayerStats",
        "headers": [
            "Player Name", "Season", "Format", "Matches", "Innings Batted",
            "Runs", "Balls Faced", "Highest Score", "Not Outs", "Fifties", "Hundreds",
            "Fours", "Sixes", "Dot Balls Faced", "Batting Avg", "Strike Rate",
            "PP Runs", "PP Balls", "Mid Runs", "Mid Balls", "Death Runs", "Death Balls",
            "Vs Pace Avg", "Vs Pace SR", "Vs Spin Avg", "Vs Spin SR",
            "Innings Bowled", "Overs Bowled", "Runs Conceded", "Wickets",
            "Bowling Avg", "Economy Rate", "Bowling SR", "Dot Balls Bowled",
            "Maidens", "Wides", "No Balls",
            "PP Econ", "PP Wickets", "Mid Econ", "Mid Wickets", "Death Econ", "Death Wickets",
            "Vs LHB Econ", "Vs RHB Econ",
            "Catches", "Stumpings", "Run Outs",
        ],
        "format_hint": [
            "<Exact Player Name>", "2025", "T20", "int >= 0", "int >= 0",
            "int >= 0", "int >= 0", "int >= 0", "int >= 0", "int >= 0", "int >= 0",
            "int >= 0", "int >= 0", "int >= 0", "float >= 0", "float >= 0",
            "int >= 0", "int >= 0", "int >= 0", "int >= 0", "int >= 0", "int >= 0",
            "float >= 0", "float >= 0", "float >= 0", "float >= 0",
            "int >= 0", "float (e.g. 24.3)", "int >= 0", "int >= 0",
            "float >= 0", "float >= 0", "float >= 0", "int >= 0",
            "int >= 0", "int >= 0", "int >= 0",
            "float >= 0", "int >= 0", "float >= 0", "int >= 0", "float >= 0", "int >= 0",
            "float >= 0", "float >= 0",
            "int >= 0", "int >= 0", "int >= 0",
        ],
        "notes": [
            ("Missing Fields", "Leave unavailable metrics blank — KINGSIQ never invents missing values."),
            ("Derived Metrics", "If Avg/SR/Economy are omitted, they are computed strictly from recorded Runs, Balls, Overs, Wickets, and Dismissals."),
            ("Overs Notation", "Cricket overs like 3.4 mean 3 overs and 4 balls (22 legal balls)."),
            ("Negative Values", "Negative numbers are rejected during import validation."),
            ("Data Integrity", "Row 2 shows column format hints only (remove Row 2 before importing real stats)."),
        ],
    },
    "match_logs": {
        "sheet_name": "MatchLogs",
        "headers": [
            "Player Name", "Match Date", "Opponent", "Venue", "Season", "Format",
            "Runs", "Balls Faced", "Fours", "Sixes", "Dismissed",
            "Overs Bowled", "Runs Conceded", "Wickets", "Dot Balls Bowled",
            "Catches", "Stumpings",
        ],
        "format_hint": [
            "<Exact Player Name>", "YYYY-MM-DD", "CSK/MI/RCB/...", "<Stadium>", "2025", "T20",
            "int >= 0", "int >= 0", "int >= 0", "int >= 0", "TRUE | FALSE",
            "float (e.g. 4.0)", "int >= 0", "int >= 0", "int >= 0",
            "int >= 0", "int >= 0",
        ],
        "notes": [
            ("Purpose", "Match-by-match logs power Consistency Score, Economy Consistency, and Recent-Form Trend (>=3 logs recommended)."),
            ("Match Date", "Use ISO format YYYY-MM-DD for accurate chronological form ordering."),
            ("Dismissed", "TRUE if batter was dismissed, FALSE if not out."),
            ("Data Integrity", "Remove Row 2 format hints before uploading real match logs."),
        ],
    },
    "historical_matches": {
        "sheet_name": "HistoricalMatches",
        "headers": [
            "Match Date", "Team A", "Team B", "Venue", "Pitch Type",
            "Toss Winner", "Toss Decision", "Winner", "Team A Score", "Team B Score", "Format",
        ],
        "format_hint": [
            "YYYY-MM-DD", "PBKS", "<Opponent Code>", "<Stadium>",
            "Batting-friendly | Balanced | Pace-friendly | Spin-friendly | Slow",
            "<Team Code>", "Bat | Bowl", "<Winning Team Code>", "int", "int", "T20",
        ],
        "notes": [
            ("ML Calibration", "Uploading >=20 chronological historical matches unlocks Layer-2 ML calibration with strict leak-free time-ordered validation."),
            ("H2H Records", "Only recorded matches between PBKS and an opponent are used for head-to-head rates."),
            ("Data Integrity", "Remove Row 2 format hints before uploading real match history."),
        ],
    },
}


def _generate_master_team_xlsx() -> bytes:
    """
    Generate the all-in-one Master Team Excel Workbook (.xlsx) with 5 empty structured
    data sheets (TeamInfo, Squad, PlayerStats [52 cols], MatchLogs, HistoricalMatches)
    plus an Instructions & Schema guide sheet. ZERO dummy data in Row 2+.
    """
    wb = openpyxl.Workbook()
    header_fill = PatternFill(start_color="B31217", end_color="B31217", fill_type="solid")
    header_font = Font(name="Calibri", size=11, bold=True, color="FFFFFF")
    dark_fill = PatternFill(start_color="1F242D", end_color="1F242D", fill_type="solid")
    thin = Side(border_style="thin", color="D4D4D8")
    border = Border(left=thin, right=thin, top=thin, bottom=thin)

    master_sheets: list[tuple[str, list[str]]] = [
        (
            "TeamInfo",
            [
                "Team Name", "Team Code", "Short Name", "Home Venue",
                "Default Season", "Format", "Captain", "Head Coach", "Notes",
            ],
        ),
        (
            "Squad",
            [
                "Player Name", "Role", "Designation", "Nationality",
                "Batting Style", "Bowling Style", "Bowling Type", "Availability", "Notes",
            ],
        ),
        (
            "PlayerStats",
            [
                "Player Name", "Season", "Format", "Matches", "Innings Batted",
                "Runs", "Balls Faced", "Highest Score", "Not Outs", "Fifties", "Hundreds",
                "Fours", "Sixes", "Dot Balls Faced", "Batting Avg", "Strike Rate",
                "PP Runs", "PP Balls", "PP SR", "Mid Runs", "Mid Balls", "Mid SR",
                "Death Runs", "Death Balls", "Death SR",
                "Vs Pace Avg", "Vs Pace SR", "Vs Spin Avg", "Vs Spin SR",
                "Innings Bowled", "Overs Bowled", "Runs Conceded", "Wickets",
                "Bowling Avg", "Economy Rate", "Bowling SR", "Best Bowling",
                "Dot Balls Bowled", "Maidens", "Wides", "No Balls",
                "PP Econ", "PP Wickets", "Mid Econ", "Mid Wickets",
                "Death Econ", "Death Wickets", "Vs LHB Econ", "Vs RHB Econ",
                "Catches", "Stumpings", "Run Outs",
            ],
        ),
        (
            "MatchLogs",
            [
                "Player Name", "Match Date", "Opponent", "Venue", "Season", "Format",
                "Runs", "Balls Faced", "Fours", "Sixes", "Dismissed",
                "Overs Bowled", "Runs Conceded", "Wickets", "Dot Balls Bowled",
                "Catches", "Stumpings",
            ],
        ),
        (
            "HistoricalMatches",
            [
                "Match Date", "Team A", "Team B", "Venue", "Pitch Type",
                "Toss Winner", "Toss Decision", "Winner",
                "Team A Score", "Team B Score", "Margin", "Format",
            ],
        ),
    ]

    for idx, (sheet_title, headers) in enumerate(master_sheets):
        ws = wb.active if idx == 0 else wb.create_sheet(sheet_title)
        ws.title = sheet_title
        ws.append(headers)
        for col_idx, hdr in enumerate(headers, start=1):
            cell = ws.cell(row=1, column=col_idx)
            cell.fill = header_fill
            cell.font = header_font
            cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
            cell.border = border
            ws.column_dimensions[get_column_letter(col_idx)].width = max(14, min(28, len(hdr) + 6))
        ws.row_dimensions[1].height = 28
        ws.freeze_panes = "A2"

    ws_guide = wb.create_sheet("Instructions & Schema")
    guide_headers = ["Sheet", "Columns / Rules", "Expected Format & Data Integrity"]
    ws_guide.append(guide_headers)
    for col_idx in (1, 2, 3):
        cell = ws_guide.cell(row=1, column=col_idx)
        cell.fill = dark_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="left", vertical="center")
        cell.border = border
    ws_guide.row_dimensions[1].height = 26

    guide_rows = [
        ("Master Workbook", "All-in-One Upload", "Fill all applicable sheets starting at Row 2 (do NOT rename sheets or headers). Upload once in KINGSIQ for your team or any opponent team."),
        ("TeamInfo", "Team Name, Team Code, Short Name, Home Venue, Default Season, Format, Captain, Head Coach, Notes", "Enter 1 row describing the franchise. Default Season (e.g. 2025 or 2026) and Format (T20 | ODI) apply when omitted on other sheets."),
        ("Squad", "Role", "Strictly one of: Batter | Wicket-Keeper | All-Rounder | Bowler. Leave unavailable optional fields blank."),
        ("Squad", "Designation, Nationality, Bowling Type, Availability", "Designation: Captain | Vice-Captain | blank. Non-India nationality is auto-flagged as overseas. Bowling Type: Pace | Spin | Medium | None. Availability: Available | Injured | Doubtful | Unavailable."),
        ("PlayerStats", "52 Advanced Career & Phase Columns", "Exact Player Name matching Squad. All counts >= 0. Overs notation: 3.4 means 3 overs and 4 balls (22 legal balls). Best Bowling format: e.g. 4/21. Extra custom numeric columns are automatically saved in extra_metrics."),
        ("PlayerStats", "Derived Metrics & Missing Data", "If Avg / SR / Economy are omitted, KINGSIQ computes them strictly from Runs, Balls, Overs, Wickets, and Dismissals. Leave unavailable fields blank or N/A — ZERO dummy data."),
        ("MatchLogs", "Match-by-Match Form Data", "Match Date in ISO YYYY-MM-DD. Dismissed: TRUE | FALSE. Powers Consistency Score, Economy Consistency, and Recent-Form Trend (>=3 logs per player recommended)."),
        ("HistoricalMatches", "Past Match Results & H2H", "Match Date YYYY-MM-DD. Pitch Type: Batting-friendly | Balanced | Pace-friendly | Spin-friendly | Slow. Toss Decision: Bat | Bowl. Use team codes (PBKS, CSK, MI, RCB, KKR, SRH, RR, DC, GT, LSG) or full team names. >=20 matches unlocks Layer-2 leak-free ML calibration."),
        ("Data Integrity", "ZERO DUMMY DATA", "Never fabricate stats, prices, dates, or match outcomes. Mark unverified values as blank or N/A. Row 2 on every data sheet is intentionally blank — start entering real records at Row 2."),
    ]
    for r_idx, row_vals in enumerate(guide_rows, start=2):
        ws_guide.append(list(row_vals))
        ws_guide.cell(row=r_idx, column=1).font = Font(name="Calibri", size=10, bold=True)
        ws_guide.cell(row=r_idx, column=2).font = Font(name="Calibri", size=10, bold=True)
        for c_idx in (1, 2, 3):
            cell = ws_guide.cell(row=r_idx, column=c_idx)
            cell.alignment = Alignment(wrap_text=True, vertical="top")
            cell.border = border
        ws_guide.row_dimensions[r_idx].height = 42

    ws_guide.column_dimensions["A"].width = 20
    ws_guide.column_dimensions["B"].width = 36
    ws_guide.column_dimensions["C"].width = 88
    ws_guide.freeze_panes = "A2"

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def generate_template_xlsx(template_type: str) -> bytes:
    key = template_type.strip().lower().replace("-", "_")
    aliases = {
        "master": "master_team",
        "team_master": "master_team",
        "master_workbook": "master_team",
        "all_in_one": "master_team",
        "stats": "player_stats",
        "playerstats": "player_stats",
        "logs": "match_logs",
        "matchlogs": "match_logs",
        "historical": "historical_matches",
        "matches": "historical_matches",
    }
    key = aliases.get(key, key)
    if key == "master_team":
        return _generate_master_team_xlsx()
    if key not in _TEMPLATES:
        raise ValueError(f"Unknown template_type '{template_type}'. Valid: {sorted(['master_team', *_TEMPLATES.keys()])}")

    spec = _TEMPLATES[key]
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = spec["sheet_name"]

    header_fill = PatternFill(start_color="B31217", end_color="B31217", fill_type="solid")
    header_font = Font(name="Calibri", size=11, bold=True, color="FFFFFF")
    hint_fill = PatternFill(start_color="F5F0F0", end_color="F5F0F0", fill_type="solid")
    hint_font = Font(name="Calibri", size=10, italic=True, color="555555")
    thin = Side(border_style="thin", color="DDDDDD")
    border = Border(left=thin, right=thin, top=thin, bottom=thin)

    ws.append(spec["headers"])
    for col_idx, _ in enumerate(spec["headers"], start=1):
        cell = ws.cell(row=1, column=col_idx)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.border = border
    ws.row_dimensions[1].height = 26

    ws.append(spec["format_hint"])
    for col_idx, val in enumerate(spec["format_hint"], start=1):
        cell = ws.cell(row=2, column=col_idx)
        cell.fill = hint_fill
        cell.font = hint_font
        cell.alignment = Alignment(horizontal="left", vertical="center", wrap_text=True)
        cell.border = border
        width = max(14, min(32, max(len(spec["headers"][col_idx - 1]), len(str(val))) + 4))
        ws.column_dimensions[get_column_letter(col_idx)].width = width
    ws.row_dimensions[2].height = 22
    ws.freeze_panes = "A2"

    # Validation Notes Sheet
    ws_notes = wb.create_sheet("Validation Notes")
    ws_notes.append(["Field / Topic", "Validation Rule & Format Note"])
    for c in (1, 2):
        cell = ws_notes.cell(row=1, column=c)
        cell.fill = PatternFill(start_color="1F242D", end_color="1F242D", fill_type="solid")
        cell.font = Font(name="Calibri", size=11, bold=True, color="FFFFFF")
        cell.alignment = Alignment(horizontal="left", vertical="center")
    for field_name, note in spec["notes"]:
        ws_notes.append([field_name, note])
    ws_notes.column_dimensions["A"].width = 24
    ws_notes.column_dimensions["B"].width = 88
    for r in range(2, len(spec["notes"]) + 2):
        ws_notes.cell(row=r, column=1).font = Font(name="Calibri", size=10, bold=True)
        ws_notes.cell(row=r, column=2).alignment = Alignment(wrap_text=True)
        ws_notes.row_dimensions[r].height = 22

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()
