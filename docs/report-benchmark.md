# Report extraction benchmark

The benchmark runs against eight synthetic PDF cases using the same extraction code as the app. Five of the cases are raster variations generated from bundled fixtures. This small set measures behavior on those examples.

From the repository root, run:

```sh
backend/.venv/bin/python scripts/benchmark-reports.py
```

Rows match by case-insensitive test name. Values, units, printed ranges and page numbers are scored independently by exact match. An unmatched row counts as incorrect for all fields. Unexpected and duplicate rows are counted separately.

| Fixture | Rows matched | Exact values | Exact units | Exact ranges | Source pages | Extra rows |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Native CBC | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 0 |
| Native lipid table | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 0 |
| Image-only CBC | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 0 |
| Compressed CBC at 110 DPI | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 0 |
| Faded CBC at 150 DPI | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 0 |
| CBC rotated 90° | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 0 |
| CBC rotated 90° with correction | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 0 |
| Scanned lipid table | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 0 |

The layout fallback recovered all three rows of the scanned lipid table, including the blank HDL range. The sideways CBC previously yielded zero rows without manual rotation. Automatic rotation now recovers all three measurements. The default retries other orientations when no rows are detected, subject to a shared retry window. Manual rotation remains available. Check the original PDF, especially when a scan looks tilted or has missing rows.

These observations describe the bundled synthetic cases. They do not establish accuracy on patient reports.
