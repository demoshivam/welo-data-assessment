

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

// Extract answers from a result array 

function extractChoiceAnswers(result = []) {
  const answers = {};
  for (const item of result) {
    if (item.type === "choices" && item.from_name) {
      answers[item.from_name] = (item.value?.choices ?? []).join(", ");
    }
  }
  return answers;
}

// Stats helpers

function mean(arr) {
  if (!arr.length) return null;
  return arr.reduce((s, v) => s + v, 0) / arr.length;
}

function stddev(arr, meanVal) {
  if (arr.length < 2) return 0;
  const variance = arr.reduce((s, v) => s + (v - meanVal) ** 2, 0) / arr.length;
  return Math.sqrt(variance);
}

// Core report

function buildReport(inputFile, outputFile) {
  const raw = fs.readFileSync(inputFile, "utf-8");
  let tasks = JSON.parse(raw);
  if (!Array.isArray(tasks)) tasks = [tasks];

  const annotators = {};

  let tasksWithGroundTruth = 0;

  for (const task of tasks) {
    const taskId = task.id ?? "";

    // Find ground truth annotation for this task
    const gtAnnotation = (task.annotations ?? []).find(
      (a) => a.completed_by === "ground_truth"
    );
    if (!gtAnnotation) continue;

    tasksWithGroundTruth++;
    const gtAnswers = extractChoiceAnswers(gtAnnotation.result);

    // The questions we compare — only Q1 and Q2 are Yes/No
    const compareFields = ["multiple", "distinct"].filter(
      (f) => gtAnswers[f] !== undefined
    );

    if (!compareFields.length) continue; 

    for (const annotation of task.annotations ?? []) {
      if (annotation.completed_by === "ground_truth") continue;

      const userId  = annotation.completed_by;
      const answers = extractChoiceAnswers(annotation.result);

      if (!annotators[userId]) {
        annotators[userId] = { matched: 0, total: 0, taskDetails: [] };
      }

      // Count per-question matches; a task counts as fully matched only if
      // ALL present ground-truth questions match.
      let taskMatched = 0;
      const questionBreakdown = {};

      for (const field of compareFields) {
        const annotatorAnswer  = answers[field];
        const gtAnswer         = gtAnswers[field];
        const questionMatched  = annotatorAnswer !== undefined && annotatorAnswer === gtAnswer;

        questionBreakdown[field] = {
          ground_truth:      gtAnswer,
          annotator_answer:  annotatorAnswer ?? "(absent)",
          matched:           questionMatched,
        };

        if (questionMatched) taskMatched++;
      }

      // Accuracy denominator: each (annotator × task) contributes one slot
      // per ground-truth question that exists on the task.
      annotators[userId].total   += compareFields.length;
      annotators[userId].matched += taskMatched;

      annotators[userId].taskDetails.push({
        task_id:            taskId,
        questions_compared: compareFields.length,
        questions_matched:  taskMatched,
        breakdown:          questionBreakdown,
      });
    }
  }

  // Compute accuracy per annotator and flag outliers

  const results = Object.entries(annotators).map(([userId, data]) => {
    const accuracy = data.total > 0 ? (data.matched / data.total) * 100 : null;
    return { userId, ...data, accuracy };
  });

  // Sort by accuracy ascending so low performers appear first
  results.sort((a, b) => (a.accuracy ?? 0) - (b.accuracy ?? 0));

  const accuracyValues = results
    .map((r) => r.accuracy)
    .filter((v) => v !== null);

  const cohortMean   = mean(accuracyValues);
  const cohortStddev = stddev(accuracyValues, cohortMean);
  const flagThreshold = cohortMean !== null ? cohortMean - cohortStddev : null;

  for (const r of results) {
    r.flagged =
      flagThreshold !== null && r.accuracy !== null && r.accuracy < flagThreshold;
  }

  const fmt2 = (n) => (n === null ? "N/A" : n.toFixed(2));
  const fmt1 = (n) => (n === null ? "N/A" : n.toFixed(1));

  // CSV output

  const headers = [
    "Annotator User ID",
    "Ground Truth Tasks Seen",
    "Total Questions Compared",
    "Questions Matched",
    "Accuracy (%)",
    "Cohort Mean Accuracy (%)",
    "Flag for Review",
    "Flag Reason",
  ];

  const csvRows = results.map((r) => ({
    "Annotator User ID":          r.userId,
    "Ground Truth Tasks Seen":    r.taskDetails.length,
    "Total Questions Compared":   r.total,
    "Questions Matched":          r.matched,
    "Accuracy (%)":               fmt1(r.accuracy),
    "Cohort Mean Accuracy (%)":   fmt1(cohortMean),
    "Flag for Review":            r.flagged ? "YES" : "NO",
    "Flag Reason":                r.flagged
      ? `Accuracy ${fmt1(r.accuracy)}% is more than 1σ below cohort mean (${fmt1(cohortMean)}%)`
      : "",
  }));

  fs.writeFileSync(outputFile, toCsv(headers, csvRows), "utf-8");
  console.log(`CSV report written to '${outputFile}'`);

  // JSON output

  const jsonFile = outputFile.replace(/\.csv$/i, ".json");

  const jsonOutput = {
    summary: {
      tasks_with_ground_truth:   tasksWithGroundTruth,
      cohort_mean_accuracy_pct:  cohortMean  !== null ? parseFloat(fmt2(cohortMean))  : null,
      cohort_stddev_pct:         cohortStddev !== null ? parseFloat(fmt2(cohortStddev)) : null,
      flag_threshold_pct:        flagThreshold !== null ? parseFloat(fmt2(flagThreshold)) : null,
      flagging_method:           "Annotators scoring more than 1 standard deviation below cohort mean are flagged",
    },
    annotators: results.map((r) => ({
      annotator_user_id:          r.userId,
      ground_truth_tasks_seen:    r.taskDetails.length,
      total_questions_compared:   r.total,
      questions_matched:          r.matched,
      accuracy_pct:               r.accuracy !== null ? parseFloat(fmt2(r.accuracy)) : null,
      flagged_for_review:         r.flagged,
      flag_reason:                r.flagged
        ? `Accuracy ${fmt1(r.accuracy)}% is more than 1σ below cohort mean (${fmt1(cohortMean)}%)`
        : null,
      task_details:               r.taskDetails,
    })),
  };

  fs.writeFileSync(jsonFile, JSON.stringify(jsonOutput, null, 2), "utf-8");
  console.log(`JSON report written to '${jsonFile}'`);
}


const inputFile  = process.argv[2] || "../fe_assessment.json";
const outputFile = process.argv[3] || "output.csv";
buildReport(inputFile, outputFile);
