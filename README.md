# Welo Data Assessment

End-to-end annotation data pipeline: JSON export → CSV conversion → annotator analytics → quality report.

---

## Structure

```
welo-data-assessment/
├── fe_assessment.json               # Shared input — raw annotation export (used by all parts)
│
├── part1-json-to-csv/
│   ├── script.js                    # Converts annotation JSON to flat CSV
│   └── output.csv                   # Flattened annotation rows
│
├── part2-annotator-analytics/
│   ├── script.js                    # Per-annotator performance metrics
│   ├── output.csv                   # Human-readable analytics table
│   └── output.json                  # Structured analytics report
│
├── part3-quality-report/
│   ├── script.js                    # Ground truth accuracy comparison + outlier flagging
│   ├── output.csv                   # Per-annotator accuracy table
│   └── output.json                  # Structured report with flagged annotators
│
└── README.md
```

---

## Running the scripts

All scripts use Node.js with no external dependencies. `fe_assessment.json` lives at the root and is shared across all parts.

### Part 1 – JSON to CSV
```bash
cd part1-json-to-csv
node script.js                                  # uses ../fe_assessment.json → output.csv
node script.js ../fe_assessment.json output.csv # custom paths
```

### Part 2 – Annotator Analytics
```bash
cd part2-annotator-analytics
node script.js                                  # uses ../fe_assessment.json → output.csv + output.json
node script.js ../fe_assessment.json output.csv
```

### Part 3 – Quality Report
```bash
cd part3-quality-report
node script.js                                  # uses ../fe_assessment.json → output.csv + output.json
node script.js ../fe_assessment.json output.csv
```
