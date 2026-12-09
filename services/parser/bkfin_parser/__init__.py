"""Blue Karma finance P&L parser.

Turns the monthly BKDS/BKDU/BKV workbooks into normalized metrics with provenance.
See docs/PNL_WORKBOOK_ANATOMY.md and docs/PHASE1_INGESTION.md.
"""
__all__ = ["grid", "detect", "extract", "catalog", "quality"]
