

const fs = require("fs");

// Helpers

/**
 * Parse "Category: [item1, item2, ...]" into { category, selections }.
 * Falls back gracefully if the format is unexpected.
 */
function parseSelections(selectionsStr = "") {
  const match = selectionsStr.trim().match(/^(.+?):\s*\[(.+)\]$/);
  if (match) {
    return { category: match[1].trim(), selections: match[2].trim() };
  }
  return { category: "", selections: selectionsStr.trim() };
}

/**
 * Convert the result array into a flat object keyed by from_name.
 */
function extractAnswers(result = []) {
  const answers = {};
  for (const item of result) {
    const name = item.from_name;
    if (!name) continue;
    const value = item.value || {};
    if (Array.isArray(value.choices)) {
      answers[name] = value.choices.join(", ");
    } else if (Array.isArray(value.text)) {
      answers[name] = value.text.join(" ");
    }
  }
  return answers;
}

/**
 * Escape a CSV cell value: wrap in quotes if it contains commas, quotes, or newlines.
 */
function csvCell(value) {
  const str = value == null ? "" : String(value);
  if (str.includes(",") || str.includes('"') || str.includes("\n")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Convert an array of row objects to a CSV string using the given column headers.
 */
function toCsv(headers, rows) {
  const lines = [headers.map(csvCell).join(",")];
  for (const row of rows) {
    lines.push(headers.map((h) => csvCell(row[h])).join(","));
  }
  return lines.join("\n");
}


// Core conversion


function convert(inputFile, outputFile) {
  const raw = fs.readFileSync(inputFile, "utf-8");
  let tasks = JSON.parse(raw);

  if (!Array.isArray(tasks)) tasks = [tasks];

  const headers = [
    "Task ID",
    "Category",
    "Selections",
    "Annotator User ID",
    "Q1: Does the list have more than one option?",
    "Q2: Are the selections distinct?",
    "Q3: Which selections are not distinct?",  
    "Q4: Why are they not distinct?",          
  ];

  const rows = [];

  for (const task of tasks) {
    const taskId = task.id ?? "";
    const selectionsStr = task.data?.selections ?? "";
    const { category, selections } = parseSelections(selectionsStr);

    for (const annotation of task.annotations ?? []) {
      // Exclude ground-truth 
      if (annotation.completed_by === "ground_truth") continue;

      const answers = extractAnswers(annotation.result);

      rows.push({
        "Task ID":                                  taskId,
        "Category":                                 category,
        "Selections":                               selections,
        "Annotator User ID":                        annotation.completed_by ?? "",
        "Q1: Does the list have more than one option?": answers.multiple ?? "",
        "Q2: Are the selections distinct?":             answers.distinct ?? "",
        "Q3: Which selections are not distinct?":   answers.not_distinct ?? "",
        "Q4: Why are they not distinct?":           answers.not_distinct_reason ?? "",
      });
    }
  }

  const csvContent = toCsv(headers, rows);
  fs.writeFileSync(outputFile, csvContent, "utf-8");
  console.log(`Conversion complete: ${rows.length} annotation rows written to '${outputFile}'`);
}


const inputFile  = process.argv[2] || "../fe_assessment.json";
const outputFile = process.argv[3] || "output.csv";
convert(inputFile, outputFile);

// Bonus – Webhook Adaptation
//
// If I had to make this run automatically instead of using a static file,
// I’d wrap the conversion logic inside an API endpoint (for example using Express).
//
// Whenever a new batch is sent via webhook (POST request), I’d directly use the
// incoming JSON payload instead of reading from a file, and pass it to the same
// processing function.
//
// For storage, instead of overwriting the CSV every time, I’d append new rows to
// an existing file (and only write headers once if the file doesn’t exist).
//
// This way, every webhook call would automatically process and store new
// annotations without any manual steps.
