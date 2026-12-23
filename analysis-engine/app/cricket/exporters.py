from __future__ import annotations

import csv
import io
import re
import textwrap
from datetime import datetime, timezone
from typing import Any

import openpyxl
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

_FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")
_NEGATIVE_NUMERIC_RE = re.compile(r"^-\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$")


def _sanitize_excel_cell(val: Any) -> Any:
    """Neutralize Excel/CSV formula injection while preserving real numbers and negative numeric strings."""
    if val is None:
        return ""
    if isinstance(val, bool):
        return val
    if isinstance(val, (int, float)):
        return val
    s = str(val)
    if not s:
        return s
    if _NEGATIVE_NUMERIC_RE.match(s.strip()):
        return s
    if s.startswith(_FORMULA_PREFIXES):
        return f"'{s}"
    return s


def _sanitize_row(row: list[Any] | tuple[Any, ...]) -> list[Any]:
    return [_sanitize_excel_cell(c) for c in row]


def _flatten_summary_pairs(summary: Any, payload: dict[str, Any] | None) -> list[tuple[str, str]]:
    pairs: list[tuple[str, str]] = []
    if isinstance(summary, str) and summary.strip():
        pairs.append(("Summary", summary.strip()))
    elif isinstance(summary, dict):
        for k, v in summary.items():
            if v is not None and not isinstance(v, (dict, list)):
                pairs.append((str(k).replace("_", " ").title(), str(v)))
    if isinstance(payload, dict):
        for k, v in payload.items():
            if len(pairs) >= 12:
                break
            if v is None or isinstance(v, (dict, list)):
                continue
            pairs.append((str(k).replace("_", " ").title(), str(v)))
    return pairs


def _extract_tables(payload: Any) -> list[tuple[str, list[str], list[list[str]]]]:
    """Extract readable tabular sections from arbitrary cricket report payloads."""
    tables: list[tuple[str, list[str], list[list[str]]]] = []
    if not isinstance(payload, dict):
        return tables

    for key, value in payload.items():
        if isinstance(value, list) and value and isinstance(value[0], dict):
            cols: list[str] = []
            for row in value[:120]:
                for k in row.keys():
                    if k not in cols and not isinstance(row[k], (dict, list)):
                        cols.append(k)
            if cols:
                rows: list[list[str]] = []
                for row in value[:120]:
                    rows.append(["" if row.get(c) is None else str(row.get(c)) for c in cols])
                tables.append((str(key).replace("_", " ").title(), cols, rows))
        elif isinstance(value, dict):
            scalar_rows = [
                [str(k).replace("_", " ").title(), "" if v is None else str(v)]
                for k, v in value.items()
                if not isinstance(v, (dict, list))
            ]
            if scalar_rows:
                tables.append((str(key).replace("_", " ").title(), ["Metric", "Value"], scalar_rows))
    return tables


def _extract_insights(payload: Any) -> list[str]:
    out: list[str] = []
    if not isinstance(payload, dict):
        return out
    for key in ("insights", "important_factors", "major_strengths", "potential_weaknesses", "tactical_weaknesses", "observations", "warnings"):
        val = payload.get(key)
        if isinstance(val, list):
            for item in val[:15]:
                if isinstance(item, str) and item.strip():
                    out.append(item.strip())
    ti = payload.get("tactical_intelligence")
    if isinstance(ti, dict) and isinstance(ti.get("observations"), list):
        for item in ti["observations"][:10]:
            if isinstance(item, str) and item.strip():
                out.append(item.strip())
    return out


# ---------------------------------------------------------------------------
# PDF Export (reportlab when installed + pure-Python PDF 1.4 binary fallback)
# ---------------------------------------------------------------------------
def _pdf_escape(text: str) -> str:
    safe = str(text).encode("latin-1", "replace").decode("latin-1")
    return safe.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def _build_pure_python_pdf(
    report_title: str,
    report_type: str,
    summary: Any,
    payload: dict[str, Any] | None,
) -> bytes:
    """Spec-compliant multi-page PDF 1.4 generator with PBKS crimson styling & exact xref."""
    PAGE_W, PAGE_H = 595.28, 841.89  # A4 points
    MARGIN = 36.0
    CONTENT_W = PAGE_W - 2 * MARGIN
    ts = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")

    pages_cmds: list[list[str]] = []
    cur: list[str] = []
    y = PAGE_H - MARGIN

    def _new_page(first: bool = False) -> None:
        nonlocal cur, y
        if not first:
            # Footer on completed page
            cur.append("0.82 0.84 0.87 RG 0.5 w")
            cur.append(f"{MARGIN:.1f} 34 m {PAGE_W - MARGIN:.1f} 34 l S")
            cur.append("BT /F1 7.5 Tf 0.40 0.43 0.48 rg")
            cur.append(f"{MARGIN:.1f} 22 Td ({_pdf_escape('KINGSIQ Cricket Intelligence | Generated ' + ts + ' | Provenance: Recorded & Model-Estimated')}) Tj ET")
            pages_cmds.append(cur)
        cur = []
        if first:
            # PBKS Crimson header bar
            cur.append("0.70 0.07 0.09 rg")
            cur.append(f"0 {PAGE_H - 76:.1f} {PAGE_W:.1f} 76 re f")
            # Subtle gold accent line
            cur.append("0.85 0.65 0.13 rg")
            cur.append(f"0 {PAGE_H - 79:.1f} {PAGE_W:.1f} 3 re f")
            cur.append("BT /F2 9 Tf 1 0.90 0.72 rg")
            cur.append(f"{MARGIN:.1f} {PAGE_H - 26:.1f} Td ({_pdf_escape('KINGSIQ  |  PUNJAB KINGS CRICKET INTELLIGENCE')}) Tj ET")
            cur.append("BT /F2 17 Tf 1 1 1 rg")
            cur.append(f"{MARGIN:.1f} {PAGE_H - 49:.1f} Td ({_pdf_escape(report_title[:72])}) Tj ET")
            cur.append("BT /F1 9 Tf 0.95 0.88 0.88 rg")
            cur.append(f"{MARGIN:.1f} {PAGE_H - 65:.1f} Td ({_pdf_escape('Report Type: ' + report_type.replace('_', ' ').title() + '   |   Generated: ' + ts)}) Tj ET")
            y = PAGE_H - 102
        else:
            cur.append("0.70 0.07 0.09 rg")
            cur.append(f"0 {PAGE_H - 36:.1f} {PAGE_W:.1f} 36 re f")
            cur.append("BT /F2 9 Tf 1 1 1 rg")
            cur.append(f"{MARGIN:.1f} {PAGE_H - 23:.1f} Td ({_pdf_escape('KINGSIQ — ' + report_title[:68])}) Tj ET")
            y = PAGE_H - 58

    def _ensure_space(need: float) -> None:
        if y - need < 48:
            _new_page(first=False)

    def _section_heading(title: str) -> None:
        nonlocal y
        _ensure_space(28)
        cur.append("0.70 0.07 0.09 rg")
        cur.append(f"{MARGIN:.1f} {y - 13:.1f} 3.5 13 re f")
        cur.append("BT /F2 11.5 Tf 0.12 0.14 0.18 rg")
        cur.append(f"{MARGIN + 9:.1f} {y - 11:.1f} Td ({_pdf_escape(title)}) Tj ET")
        y -= 22

    _new_page(first=True)

    # KPI Summary Strip
    pairs = _flatten_summary_pairs(summary, payload)
    if pairs:
        _section_heading("Executive Summary")
        kpi_cards = [p for p in pairs if p[0] != "Summary"][:8]
        prose = [p[1] for p in pairs if p[0] == "Summary"]
        for ptext in prose:
            for line in textwrap.wrap(ptext, width=96):
                _ensure_space(14)
                cur.append("BT /F1 9.5 Tf 0.18 0.21 0.26 rg")
                cur.append(f"{MARGIN:.1f} {y - 10:.1f} Td ({_pdf_escape(line)}) Tj ET")
                y -= 13
            y -= 6

        cols_per_row = 4
        gap = 8.0
        card_w = (CONTENT_W - gap * (cols_per_row - 1)) / cols_per_row
        card_h = 38.0
        for i in range(0, len(kpi_cards), cols_per_row):
            chunk = kpi_cards[i : i + cols_per_row]
            _ensure_space(card_h + 10)
            for j, (k, v) in enumerate(chunk):
                cx = MARGIN + j * (card_w + gap)
                cur.append("0.96 0.97 0.98 rg 0.85 0.87 0.90 RG 0.6 w")
                cur.append(f"{cx:.1f} {y - card_h:.1f} {card_w:.1f} {card_h:.1f} re B")
                cur.append("BT /F1 7.2 Tf 0.38 0.42 0.48 rg")
                cur.append(f"{cx + 7:.1f} {y - 13:.1f} Td ({_pdf_escape(k[:22])}) Tj ET")
                cur.append("BT /F2 10.5 Tf 0.10 0.12 0.16 rg")
                cur.append(f"{cx + 7:.1f} {y - 29:.1f} Td ({_pdf_escape(v[:18])}) Tj ET")
            y -= card_h + 8
        y -= 4

    # Insights & Key Factors
    insights = _extract_insights(payload)
    if insights:
        _section_heading("Key Factors & Tactical Insights")
        for item in insights[:14]:
            wrapped = textwrap.wrap(item, width=94)
            _ensure_space(len(wrapped) * 12 + 4)
            for wi, line in enumerate(wrapped):
                prefix = "- " if wi == 0 else "  "
                cur.append("BT /F1 9 Tf 0.16 0.19 0.24 rg")
                cur.append(f"{MARGIN + 4:.1f} {y - 9:.1f} Td ({_pdf_escape(prefix + line)}) Tj ET")
                y -= 12
            y -= 2
        y -= 6

    # Structured Data Tables
    tables = _extract_tables(payload)
    for title, cols, rows in tables[:6]:
        display_cols = cols[:7]
        col_w = CONTENT_W / max(1, len(display_cols))
        _section_heading(title)
        _ensure_space(34)
        # Header row
        cur.append("0.12 0.15 0.20 rg")
        cur.append(f"{MARGIN:.1f} {y - 18:.1f} {CONTENT_W:.1f} 18 re f")
        for ci, c_name in enumerate(display_cols):
            tx = MARGIN + ci * col_w + 4
            label = str(c_name).replace("_", " ").title()[: max(6, int(col_w / 4.8))]
            cur.append("BT /F2 7.5 Tf 1 1 1 rg")
            cur.append(f"{tx:.1f} {y - 12:.1f} Td ({_pdf_escape(label)}) Tj ET")
        y -= 18

        for ri, row in enumerate(rows[:35]):
            _ensure_space(16)
            if ri % 2 == 1:
                cur.append("0.96 0.97 0.98 rg")
                cur.append(f"{MARGIN:.1f} {y - 15:.1f} {CONTENT_W:.1f} 15 re f")
            cur.append("0.88 0.89 0.92 RG 0.4 w")
            cur.append(f"{MARGIN:.1f} {y - 15:.1f} m {PAGE_W - MARGIN:.1f} {y - 15:.1f} l S")
            for ci in range(len(display_cols)):
                tx = MARGIN + ci * col_w + 4
                val = str(row[ci])[: max(6, int(col_w / 4.3))]
                cur.append("BT /F1 7.2 Tf 0.16 0.18 0.22 rg")
                cur.append(f"{tx:.1f} {y - 11:.1f} Td ({_pdf_escape(val)}) Tj ET")
            y -= 15
        y -= 10

    # Final page footer
    cur.append("0.82 0.84 0.87 RG 0.5 w")
    cur.append(f"{MARGIN:.1f} 34 m {PAGE_W - MARGIN:.1f} 34 l S")
    cur.append("BT /F1 7.5 Tf 0.40 0.43 0.48 rg")
    cur.append(f"{MARGIN:.1f} 22 Td ({_pdf_escape('KINGSIQ Cricket Intelligence | Generated ' + ts + ' | Provenance: Recorded & Model-Estimated')}) Tj ET")
    pages_cmds.append(cur)

    # Assemble PDF 1.4 object graph
    objects: list[bytes] = []

    def _add_obj(data: bytes) -> int:
        objects.append(data)
        return len(objects)

    catalog_id = _add_obj(b"")  # placeholder 1
    pages_id = _add_obj(b"")    # placeholder 2
    font_reg_id = _add_obj(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>")
    font_bold_id = _add_obj(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>")

    page_ids: list[int] = []
    for cmds in pages_cmds:
        stream_bytes = ("\n".join(cmds) + "\n").encode("latin-1", "replace")
        content_id = _add_obj(
            f"<< /Length {len(stream_bytes)} >>\nstream\n".encode("ascii") + stream_bytes + b"endstream"
        )
        page_id = _add_obj(
            f"<< /Type /Page /Parent {pages_id} 0 R /MediaBox [0 0 {PAGE_W:.2f} {PAGE_H:.2f}] "
            f"/Resources << /Font << /F1 {font_reg_id} 0 R /F2 {font_bold_id} 0 R >> >> "
            f"/Contents {content_id} 0 R >>".encode("ascii")
        )
        page_ids.append(page_id)

    kids = " ".join(f"{pid} 0 R" for pid in page_ids)
    objects[catalog_id - 1] = f"<< /Type /Catalog /Pages {pages_id} 0 R >>".encode("ascii")
    objects[pages_id - 1] = f"<< /Type /Pages /Kids [{kids}] /Count {len(page_ids)} >>".encode("ascii")

    buf = io.BytesIO()
    buf.write(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
    offsets: list[int] = [0]
    for obj_num, obj_body in enumerate(objects, start=1):
        offsets.append(buf.tell())
        buf.write(f"{obj_num} 0 obj\n".encode("ascii"))
        buf.write(obj_body)
        buf.write(b"\nendobj\n")

    xref_pos = buf.tell()
    buf.write(f"xref\n0 {len(objects) + 1}\n".encode("ascii"))
    buf.write(b"0000000000 65535 f \n")
    for off in offsets[1:]:
        buf.write(f"{off:010d} 00000 n \n".encode("ascii"))
    buf.write(
        f"trailer\n<< /Size {len(objects) + 1} /Root {catalog_id} 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode("ascii")
    )
    return buf.getvalue()


def export_report_pdf(
    report_title: str,
    report_type: str,
    summary: Any = None,
    payload: dict[str, Any] | None = None,
) -> bytes:
    """Export genuine binary PDF bytes. Uses reportlab when installed, else spec-compliant PDF 1.4 writer."""
    try:
        from reportlab.lib import colors
        from reportlab.lib.pagesizes import A4
        from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
        from reportlab.lib.units import mm
        from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
    except ImportError:
        return _build_pure_python_pdf(report_title, report_type, summary, payload)

    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=14 * mm, rightMargin=14 * mm, topMargin=14 * mm, bottomMargin=16 * mm)
    styles = getSampleStyleSheet()
    crimson = colors.HexColor("#B31217")
    dark = colors.HexColor("#1F242D")
    gold = colors.HexColor("#D9A621")
    ts = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")

    story: list[Any] = []
    banner = Table(
        [
            [Paragraph("<font color='#FDE6B0' size='8'><b>KINGSIQ  |  PUNJAB KINGS CRICKET INTELLIGENCE</b></font>", styles["Normal"])],
            [Paragraph(f"<font color='white' size='16'><b>{report_title}</b></font>", styles["Normal"])],
            [Paragraph(f"<font color='#F5E1E1' size='8'>Report Type: {report_type.replace('_', ' ').title()}  |  Generated: {ts}</font>", styles["Normal"])],
        ],
        colWidths=[doc.width],
    )
    banner.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), crimson),
        ("LINEBELOW", (0, -1), (-1, -1), 3, gold),
        ("LEFTPADDING", (0, 0), (-1, -1), 12),
        ("RIGHTPADDING", (0, 0), (-1, -1), 12),
        ("TOPPADDING", (0, 0), (-1, 0), 10),
        ("BOTTOMPADDING", (0, -1), (-1, -1), 10),
    ]))
    story.append(banner)
    story.append(Spacer(1, 10))

    h_style = ParagraphStyle("SecH", parent=styles["Heading2"], textColor=crimson, fontSize=11, spaceAfter=4)
    pairs = _flatten_summary_pairs(summary, payload)
    if pairs:
        story.append(Paragraph("Executive Summary", h_style))
        s_rows = [[k, v] for k, v in pairs[:12]]
        st = Table(s_rows, colWidths=[doc.width * 0.34, doc.width * 0.66])
        st.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (0, -1), colors.HexColor("#F4F5F7")),
            ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#D8DCE3")),
            ("FONTNAME", (0, 0), (0, -1), "Helvetica-Bold"),
            ("FONTSIZE", (0, 0), (-1, -1), 8.5),
            ("PADDING", (0, 0), (-1, -1), 5),
        ]))
        story.append(st)
        story.append(Spacer(1, 10))

    insights = _extract_insights(payload)
    if insights:
        story.append(Paragraph("Key Factors & Insights", h_style))
        for item in insights[:15]:
            story.append(Paragraph(f"• {item}", ParagraphStyle("Ins", parent=styles["Normal"], fontSize=8.5, spaceAfter=2)))
        story.append(Spacer(1, 8))

    for title, cols, rows in _extract_tables(payload)[:6]:
        display_cols = cols[:7]
        story.append(Paragraph(title, h_style))
        data = [[str(c).replace("_", " ").title() for c in display_cols]] + [r[:7] for r in rows[:40]]
        t = Table(data, colWidths=[doc.width / max(1, len(display_cols))] * len(display_cols), repeatRows=1)
        t.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), dark),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
            ("FONTSIZE", (0, 0), (-1, -1), 7.5),
            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F7F8FA")]),
            ("GRID", (0, 0), (-1, -1), 0.35, colors.HexColor("#D8DCE3")),
            ("PADDING", (0, 0), (-1, -1), 4),
        ]))
        story.append(t)
        story.append(Spacer(1, 8))

    story.append(Paragraph(f"<font color='#6B7280' size='7'>KINGSIQ Cricket Intelligence — Generated {ts} — Provenance: Recorded stats & model estimates clearly distinguished.</font>", styles["Normal"]))
    doc.build(story)
    return buf.getvalue()


# ---------------------------------------------------------------------------
# Formatted Multi-Sheet XLSX Export
# ---------------------------------------------------------------------------
def export_report_xlsx(
    report_title: str,
    report_type: str,
    summary: Any = None,
    payload: dict[str, Any] | None = None,
) -> bytes:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Summary"

    header_fill = PatternFill(start_color="B31217", end_color="B31217", fill_type="solid")
    sub_fill = PatternFill(start_color="1F242D", end_color="1F242D", fill_type="solid")
    alt_fill = PatternFill(start_color="F5F7FA", end_color="F5F7FA", fill_type="solid")
    thin = Side(border_style="thin", color="D5DAE2")
    border = Border(left=thin, right=thin, top=thin, bottom=thin)

    ws.merge_cells("A1:D1")
    ws["A1"] = _sanitize_excel_cell(f"KINGSIQ — {report_title}")
    ws["A1"].fill = header_fill
    ws["A1"].font = Font(name="Calibri", size=14, bold=True, color="FFFFFF")
    ws["A1"].alignment = Alignment(horizontal="left", vertical="center")
    ws.row_dimensions[1].height = 28

    ws.append(_sanitize_row(["Report Type", report_type.replace("_", " ").title(), "Generated (UTC)", datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M")]))
    ws.append([])
    ws.append(["Metric", "Value"])
    for c in (1, 2):
        cell = ws.cell(row=4, column=c)
        cell.fill = sub_fill
        cell.font = Font(name="Calibri", size=10, bold=True, color="FFFFFF")
        cell.border = border

    pairs = _flatten_summary_pairs(summary, payload)
    r_idx = 5
    for k, v in pairs:
        ws.cell(row=r_idx, column=1, value=_sanitize_excel_cell(k)).font = Font(name="Calibri", size=10, bold=True)
        ws.cell(row=r_idx, column=2, value=_sanitize_excel_cell(v))
        for c in (1, 2):
            cell = ws.cell(row=r_idx, column=c)
            cell.border = border
            if r_idx % 2 == 0:
                cell.fill = alt_fill
        r_idx += 1

    insights = _extract_insights(payload)
    if insights:
        r_idx += 1
        ws.cell(row=r_idx, column=1, value="Key Insights & Factors").fill = sub_fill
        ws.cell(row=r_idx, column=1).font = Font(name="Calibri", size=10, bold=True, color="FFFFFF")
        ws.cell(row=r_idx, column=2, value="Detail").fill = sub_fill
        ws.cell(row=r_idx, column=2).font = Font(name="Calibri", size=10, bold=True, color="FFFFFF")
        r_idx += 1
        for i, ins in enumerate(insights, start=1):
            ws.cell(row=r_idx, column=1, value=f"Insight {i}").border = border
            ws.cell(row=r_idx, column=2, value=_sanitize_excel_cell(ins)).border = border
            r_idx += 1

    ws.column_dimensions["A"].width = 28
    ws.column_dimensions["B"].width = 68
    ws.column_dimensions["C"].width = 18
    ws.column_dimensions["D"].width = 24

    # Add detailed data sheets
    used_titles = {"Summary"}
    for title, cols, rows in _extract_tables(payload)[:6]:
        safe_title = "".join(ch for ch in title if ch not in r"[]:*?/\\")[:28].strip() or "Data"
        base = safe_title
        n = 2
        while safe_title in used_titles:
            safe_title = f"{base[:24]}_{n}"
            n += 1
        used_titles.add(safe_title)

        ws_d = wb.create_sheet(safe_title)
        ws_d.append(_sanitize_row([str(c).replace("_", " ").title() for c in cols]))
        for ci in range(1, len(cols) + 1):
            cell = ws_d.cell(row=1, column=ci)
            cell.fill = sub_fill
            cell.font = Font(name="Calibri", size=10, bold=True, color="FFFFFF")
            cell.alignment = Alignment(horizontal="center")
            cell.border = border
        for ri, row in enumerate(rows, start=2):
            ws_d.append(_sanitize_row(row))
            for ci in range(1, len(cols) + 1):
                cell = ws_d.cell(row=ri, column=ci)
                cell.border = border
                if ri % 2 == 1:
                    cell.fill = alt_fill
        for ci, col in enumerate(cols, start=1):
            max_len = max([len(str(col))] + [len(str(r[ci - 1])) for r in rows[:30]])
            ws_d.column_dimensions[get_column_letter(ci)].width = max(12, min(42, max_len + 4))
        ws_d.freeze_panes = "A2"

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


# ---------------------------------------------------------------------------
# Clean RFC-4180 CSV Export
# ---------------------------------------------------------------------------
def export_report_csv(
    report_title: str,
    report_type: str,
    payload: dict[str, Any] | None = None,
) -> bytes:
    buf = io.StringIO()
    writer = csv.writer(buf)
    tables = _extract_tables(payload)
    if tables:
        writer.writerow(["Section", "Column / Metric", "Value"])
        for sec_title, cols, rows in tables:
            writer.writerow(_sanitize_row([f"--- {sec_title} ---", "", ""]))
            writer.writerow(_sanitize_row(cols))
            for row in rows:
                writer.writerow(_sanitize_row(row))
            writer.writerow([])
    else:
        writer.writerow(["Report Title", "Report Type", "Field", "Value"])
        if isinstance(payload, dict):
            for k, v in payload.items():
                writer.writerow(_sanitize_row([report_title, report_type, k, "" if v is None else v]))
    return buf.getvalue().encode("utf-8")
