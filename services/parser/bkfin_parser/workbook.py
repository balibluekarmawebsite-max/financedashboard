"""Dual-format workbook I/O.

The real monthly drop mixes legacy binary ``.xls`` (BIFF/OLE2) and modern
``.xlsx`` files, sometimes within the same month, and sheet names carry stray
spaces and the house misspelling ``CONSILIDATION``. Every reader in the parser
goes through :func:`load_rows`, so format and sheet-name tolerance live here and
the rest of the pipeline stays format-agnostic.

``.xls`` is read with ``xlrd`` (>=2.0, which is .xls-only); ``.xlsx`` with
``openpyxl``. Both return a plain ``list[list]`` of cell values.
"""
from __future__ import annotations

import os


def _norm(s) -> str:
    """Lowercase, keep only alphanumerics — for tolerant sheet-name matching."""
    return "".join(ch for ch in str(s).lower() if ch.isalnum())


def sheet_names(path: str) -> list[str]:
    ext = os.path.splitext(path)[1].lower()
    if ext == ".xls":
        import xlrd
        wb = xlrd.open_workbook(path, on_demand=True)
        try:
            return list(wb.sheet_names())
        finally:
            wb.release_resources()
    import openpyxl
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    try:
        return list(wb.sheetnames)
    finally:
        wb.close()


def resolve_sheet(path: str, wanted: str) -> str | None:
    """Best actual sheet name for ``wanted``: exact → normalized-equal → contains."""
    names = sheet_names(path)
    if wanted in names:
        return wanted
    nw = _norm(wanted)
    for n in names:
        if _norm(n) == nw:
            return n
    for n in names:
        nn = _norm(n)
        if nw and (nw in nn or nn in nw):
            return n
    return None


def find_consolidation_sheet(path: str) -> str | None:
    """The IDR consolidation sheet, tolerating CONSILIDATION/CONSOLIDATION spelling.

    Must contain 'idr' so the USD twin ('CONSOLIDATION (USD)') is never picked.
    """
    for n in sheet_names(path):
        nn = _norm(n)
        if "idr" in nn and nn.startswith("cons"):
            return n
    return None


def load_rows(path: str, sheet: str) -> list[list]:
    """Rows of cell values for ``sheet`` (tolerant name match). ``[]`` if absent."""
    actual = resolve_sheet(path, sheet)
    if actual is None:
        return []
    ext = os.path.splitext(path)[1].lower()
    if ext == ".xls":
        import xlrd
        wb = xlrd.open_workbook(path)
        try:
            sh = wb.sheet_by_name(actual)
            return [[sh.cell_value(r, c) for c in range(sh.ncols)]
                    for r in range(sh.nrows)]
        finally:
            wb.release_resources()
    import openpyxl
    wb = openpyxl.load_workbook(path, data_only=True, read_only=True)
    try:
        ws = wb[actual]
        return [[c.value for c in row] for row in ws.iter_rows()]
    finally:
        wb.close()
