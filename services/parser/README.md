# Parser service (Phase 1 — blocked on sample P&L)

Python service that turns a monthly P&L workbook into stored metrics.

**Planned stack:** FastAPI + openpyxl + pandas, run under uvicorn as a systemd
service on the dedicated server (see `docs/DEPLOYMENT_CPANEL.md` §3).

**Responsibilities**
1. Accept an uploaded `.xls`/`.xlsx`, auto-detect hotel / period / format.
2. Validation gate — reject if a user-supplied month/year disagrees with the file.
3. Extract every catalog metric by cell map; record `source_sheet` + `source_cell`.
4. Quality score /100 = coverage × internal consistency × format cleanliness.
5. Versioning — re-upload for the same hotel+period creates `v{n+1}`.
6. Write results to Supabase with the service-role key (server-side only).

**Not started yet.** The cell maps and the metric catalog are derived from the real
sample P&L the owner will provide — building before that would hard-code the wrong layout.
