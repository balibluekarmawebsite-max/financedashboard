"""FastAPI parser service.

Run locally:  cd services/parser && uvicorn app:app --reload --port 8800
Deploy:       systemd + uvicorn on 127.0.0.1:8800, reverse-proxied (see docs/DEPLOYMENT_CPANEL.md).

POST /parse  (multipart: pnl_file, bs_file?, hotel?, period?) -> extraction summary + metrics.
Supabase persistence is wired in a later step (needs the project's service-role key);
until then the endpoint returns the parsed payload so the Upload Center can preview it.
"""
from __future__ import annotations

import os
import tempfile

from fastapi import FastAPI, UploadFile, File, Form, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from bkfin_parser.detect import detect_hotel, detect_period
from bkfin_parser.extract import (
    extract_consolidation, extract_balance_sheet, extract_cashflow, metric_to_dict,
)
from bkfin_parser.quality import score
from cli import gather_detect_texts

app = FastAPI(title="Blue Karma P&L Parser", version="0.1.0")
app.add_middleware(
    CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"],
)


@app.get("/health")
def health():
    return {"ok": True, "service": "bkfin-parser", "version": "0.1.0"}


def _save_temp(upload: UploadFile) -> str:
    suffix = os.path.splitext(upload.filename or "")[1] or ".xlsx"
    fd, path = tempfile.mkstemp(suffix=suffix)
    with os.fdopen(fd, "wb") as f:
        f.write(upload.file.read())
    return path


@app.post("/parse")
async def parse(
    pnl_file: UploadFile = File(...),
    bs_file: UploadFile | None = File(None),
    hotel: str | None = Form(None),
    period: str | None = Form(None),
):
    pnl_path = _save_temp(pnl_file)
    bs_path = _save_temp(bs_file) if bs_file else None
    try:
        texts = gather_detect_texts(pnl_path)
        det_hotel = hotel or detect_hotel(texts, pnl_file.filename or "")
        det_period = detect_period(texts, pnl_file.filename or "")

        # validation gate: supplied period must match the detected one
        if period and det_period and period[:7] != str(det_period)[:7]:
            raise HTTPException(
                status_code=422,
                detail={"error": "period_mismatch", "detected": str(det_period), "supplied": period},
            )

        consolidation = extract_consolidation(pnl_path)
        cashflow = extract_cashflow(pnl_path)
        bs = extract_balance_sheet(bs_path) if bs_path else []
        metrics = consolidation + bs + cashflow

        q = score(consolidation)
        return {
            "hotel": det_hotel,
            "period": str(det_period) if det_period else None,
            "source_file": pnl_file.filename,
            "metrics_found": len(metrics),
            "quality": q["quality"],
            "confidence": q["confidence"],
            "warnings": q["warnings"],
            "metrics": [metric_to_dict(m) for m in metrics],
        }
    finally:
        for p in (pnl_path, bs_path):
            if p and os.path.exists(p):
                os.remove(p)
