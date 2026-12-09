"""Unit tests for the parser core (pure functions — no sample file needed).

Run: cd services/parser && python -m unittest discover -s tests
"""
import os
import sys
import unittest
from datetime import date

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from bkfin_parser.grid import coerce_number, slugify, detect_grid, norm_text  # noqa: E402
from bkfin_parser.detect import detect_hotel, detect_period  # noqa: E402


class TestCoerce(unittest.TestCase):
    def test_numbers(self):
        self.assertEqual(coerce_number(1234), 1234.0)
        self.assertEqual(coerce_number(1234.5), 1234.5)
        self.assertEqual(coerce_number("2,241,403"), 2241403.0)
        self.assertEqual(coerce_number("-170,895,171"), -170895171.0)

    def test_percent(self):
        self.assertAlmostEqual(coerce_number("86%"), 0.86)

    def test_blanks_and_errors(self):
        for v in (None, "", "-", "#DIV/0!", "#REF!", "n/a text"):
            self.assertIsNone(coerce_number(v))


class TestSlug(unittest.TestCase):
    def test_slug(self):
        self.assertEqual(slugify("SPA & Wellness"), "spa_and_wellness")
        self.assertEqual(slugify("DEPT.OPERATING PROFIT ( LOSS )"), "dept_operating_profit_loss")
        self.assertEqual(slugify("Average Room Rate"), "average_room_rate")


class TestDetectGrid(unittest.TestCase):
    def test_consolidation_like(self):
        # mimic the consolidation header: description at M (col 13)
        header = [None] * 26
        header[1] = "ACTUAL"      # B
        header[3] = "BUDGET"      # D
        header[5] = "VARIANCE"    # F
        header[7] = "LAST MONTH"  # H
        header[9] = "LAST YEAR"   # J
        header[12] = "DESCRIPTION"  # M
        header[13] = "YTD ACTUAL"   # N
        header[15] = "YTD BUDGET"   # P
        rows = [[None] * 26, header, [None] * 26]
        g = detect_grid(rows)
        self.assertIsNotNone(g)
        self.assertEqual(g.desc_col, 13)
        self.assertEqual(g.cols["actual"], 2)
        self.assertEqual(g.cols["budget"], 4)
        self.assertEqual(g.cols["ytd_actual"], 14)


class TestDetect(unittest.TestCase):
    def test_hotel(self):
        self.assertEqual(detect_hotel(["BLUE KARMA DIJIWA - SEMINYAK"]), "BKDS")
        self.assertEqual(detect_hotel(["something ubud villa"]), "BKDU")
        self.assertEqual(detect_hotel([], "09. BKV - PNL.xlsx"), "BKV")

    def test_period(self):
        self.assertEqual(detect_period(["Accounting Period: SEPTEMBER 2026"]), date(2026, 9, 1))
        self.assertEqual(detect_period(["2026-09 close"]), date(2026, 9, 1))

    def test_period_cell_beats_lying_filename(self):
        # Real case: a copied workbook named for the wrong month, plus a forecast
        # sheet naming a future month. The "Accounting Period" cell must win.
        texts = ["Accounting Period: MAY 2025", "Forecast: JUNE 2025 JULY 2025"]
        fname = "05. BKDS - PNL on April 2025 - Copy.xls"
        self.assertEqual(detect_period(texts, fname), date(2025, 5, 1))

    def test_period_future_forecast_ignored(self):
        texts = ["Accounting Period: NOVEMBER 2026", "3 month forecast FEBRUARY 2027"]
        self.assertEqual(detect_period(texts, "11. BKDU Nov 2026.xlsx"), date(2026, 11, 1))

    def test_hotel_villas_aliases(self):
        self.assertEqual(detect_hotel([], "07. BKDV - PNL on July 2026.xls"), "BKV")
        self.assertEqual(detect_hotel([], "BK VILLAGE/11 - PNL.xlsx"), "BKV")


if __name__ == "__main__":
    unittest.main()
