

const fs = require("fs");

// CSV helpers

function csvCell(value) {
  const str = value == null ? "" : String(value);
  if (str.includes(",") || str.includes('"') || str.includes("\n")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function toCsv(headers, rows) {
  const lines = [headers.map(csvCell).join(",")];
  for (const row of rows) {
    lines.push(headers.map((h) => csvCell(row[h])).join(","));
  }
  return lines.join("\n");
}

// Core analytics

function buildAnalytics(inputFile, outputFile) {
  const raw = fs.readFileSync(inputFile, "utf-8");
  let tasks = JSON.parse(raw);
  if (!Array.isArray(tasks)) tasks = [tasks];

  const annotators = {};

  let projectTotalLeadTime = 0;
  let projectAnnotationCount = 0;

  for (const task of tasks) {
    const taskAgreement = task.agreement ?? null; 
    for (const annotation of task.annotations ?? []) {
      if (annotation.completed_by === "ground_truth") continue;

      const userId   = annotation.completed_by;
      const leadTime = annotation.lead_time ?? null;

      // Accumulate project-wide stats
      if (leadTime !== null) {
        projectTotalLeadTime   += leadTime;
        projectAnnotationCount += 1;
      }

      // Initialise annotator bucket on first encounter
      if (!annotators[userId]) {
        annotators[userId] = { leadTimes: [], agreementScores: [] };
      }

      if (leadTime !== null) {
        annotators[userId].leadTimes.push(leadTime);
      }

      if (taskAgreement !== null) {
        annotators[userId].agreementScores.push(taskAgreement);
      }
    }
  }

  // Project-wide average lead_time
  const projectAvgLeadTime =
    projectAnnotationCount > 0
      ? projectTotalLeadTime / projectAnnotationCount
      : 0;

  // Build output rows, sorted by total annotations descending
  const avg = (arr) =>
    arr.length > 0 ? arr.reduce((s, v) => s + v, 0) / arr.length : null;

  const fmt = (n, decimals = 2) =>
    n === null ? "N/A" : Number(n).toFixed(decimals);

  const diffLabel = (annotatorAvg, projectAvg) => {
    if (annotatorAvg === null) return "N/A";
    const diff = annotatorAvg - projectAvg;
    const pct  = projectAvg > 0 ? (diff / projectAvg) * 100 : 0;
    const sign = diff >= 0 ? "+" : "";
    return `${sign}${fmt(diff)}s (${sign}${fmt(pct, 1)}%)`;
  };

  const rows = Object.entries(annotators)
    .map(([userId, data]) => {
      const annotatorAvgLeadTime = avg(data.leadTimes);
      return {
        userId,
        totalAnnotations:  data.leadTimes.length, 
        annotatorAvgLeadTime,
        agreementAvg:      avg(data.agreementScores),
      };
    })
    .sort((a, b) => b.totalAnnotations - a.totalAnnotations);


  // CSV output
  const headers = [
    "Annotator User ID",
    "Total Annotations Completed",
    "Avg Time Per Annotation (seconds)",
    "Project-Wide Avg Time (seconds)",
    "Time vs Project Avg",
    "Avg Agreement Score (%)",
  ];

  const csvRows = rows.map((r) => ({
    "Annotator User ID":                  r.userId,
    "Total Annotations Completed":        r.totalAnnotations,
    "Avg Time Per Annotation (seconds)":  fmt(r.annotatorAvgLeadTime),
    "Project-Wide Avg Time (seconds)":    fmt(projectAvgLeadTime),
    "Time vs Project Avg":                diffLabel(r.annotatorAvgLeadTime, projectAvgLeadTime),
    "Avg Agreement Score (%)":            fmt(r.agreementAvg, 1),
  }));

  fs.writeFileSync(outputFile, toCsv(headers, csvRows), "utf-8");
  console.log(`CSV report written to '${outputFile}'`);

  // JSON output
  const jsonOutput = {
    project_summary: {
      total_annotations:        projectAnnotationCount,
      project_avg_lead_time_s:  parseFloat(fmt(projectAvgLeadTime)),
    },
    annotators: rows.map((r) => ({
      annotator_user_id:            r.userId,
      total_annotations_completed:  r.totalAnnotations,
      avg_lead_time_s:              r.annotatorAvgLeadTime !== null ? parseFloat(fmt(r.annotatorAvgLeadTime)) : null,
      project_avg_lead_time_s:      parseFloat(fmt(projectAvgLeadTime)),
      lead_time_vs_project_avg: {
        diff_seconds: r.annotatorAvgLeadTime !== null ? parseFloat(fmt(r.annotatorAvgLeadTime - projectAvgLeadTime)) : null,
        diff_percent: r.annotatorAvgLeadTime !== null && projectAvgLeadTime > 0
          ? parseFloat(fmt(((r.annotatorAvgLeadTime - projectAvgLeadTime) / projectAvgLeadTime) * 100))
          : null,
      },
      avg_agreement_score_pct: r.agreementAvg !== null ? parseFloat(fmt(r.agreementAvg, 1)) : null,
    })),
  };

  const jsonFile = outputFile.replace(/\.csv$/i, ".json");
  fs.writeFileSync(jsonFile, JSON.stringify(jsonOutput, null, 2), "utf-8");
  console.log(`JSON report written to '${jsonFile}'`);
}

const inputFile  = process.argv[2] || "../fe_assessment.json";
const outputFile = process.argv[3] || "output.csv";
buildAnalytics(inputFile, outputFile);
