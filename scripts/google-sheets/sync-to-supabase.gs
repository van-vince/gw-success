/**
 * Keeps Supabase in step with this spreadsheet.
 *
 * Each data tab is recognised by its headers (tab names do not matter):
 *   Riders       Driver email and Driver UUID
 *   Performance  Driver Email and Trips Taken
 *   Payments     weekly_payment (with Email, weekly_dept, total_dept)
 *   Incidents    incidence category (with Email, detail account)
 * Other tabs are ignored. Keep one tab per dataset.
 *
 * Riders is synced first, so new drivers exist before the other tabs reference them.
 * The other tabs are synced in sheet order. If Riders fails, the others are skipped.
 *
 * Each sync sends every data tab with today's date (in the spreadsheet's time
 * zone). A tab with a Week column (matching the week name in the app, e.g.
 * "Week 52") is linked to that week by name; a tab without one uses the date to
 * find its week. Riders skips emails it already has. Performance rows are updated in place; payments and
 * incidents are replaced for the week. Rows deleted from the sheet are removed.
 * Errors show on the Data feed page of the app.
 *
 * Setup: see the process in the project notes. Script properties needed:
 *   SHEET_SYNC_URL     https://<project-ref>.supabase.co/functions/v1/sheet-sync
 *   SHEET_SYNC_SECRET  the same value as the SHEET_SYNC_SECRET function secret
 */

const TIME_TRIGGER_MINUTES = 15;

const HEADER_ALIASES = {
  driver_email: ["driveremail", "email"],
  driver_name: ["fullname", "drivername", "name"],
  driver_uuid: ["driveruuid", "uuid"],
  mobile: ["driverphone", "mobile"],
  total_earnings: ["totalearnings"],
  earnings_per_hr: ["earningshr", "earningsperhr"],
  cash_collected: ["cashcollected"],
  trips_per_hr: ["tripshr", "tripsperhr"],
  hours_online: ["hoursonline"],
  hours_on_trip: ["hoursontrip"],
  hours_on_job: ["hoursonjob"],
  trips_taken: ["tripstaken"],
  trips_offered: ["tripsoffered"],
  trips_accepted: ["tripsaccepted"],
  acceptance_rate: ["acceptancerate"],
  cancellation_rate: ["cancellationrate"],
  completion_rate: ["completionrate"],
  co: ["co"],
  weekly_dept: ["weeklydept"],
  total_dept: ["totaldept"],
  weekly_payment: ["weeklypayment"],
  incident_category: ["incidencecategory"],
  detail_account: ["detailaccount"],
};
const TEXT_FIELDS = [
  "driver_email",
  "driver_name",
  "driver_uuid",
  "mobile",
  "incident_category",
  "detail_account",
];
const DATASETS = {
  performance: {
    detect: ["driveremail", "tripstaken"],
    required: [
      "driver_email",
      "total_earnings",
      "earnings_per_hr",
      "cash_collected",
      "trips_per_hr",
      "hours_online",
      "hours_on_trip",
      "hours_on_job",
      "trips_taken",
      "acceptance_rate",
      "cancellation_rate",
    ],
    fields: [
      "driver_email",
      "driver_name",
      "driver_uuid",
      "mobile",
      "total_earnings",
      "earnings_per_hr",
      "cash_collected",
      "trips_per_hr",
      "hours_online",
      "hours_on_trip",
      "hours_on_job",
      "trips_taken",
      "trips_offered",
      "trips_accepted",
      "acceptance_rate",
      "cancellation_rate",
      "completion_rate",
      "co",
    ],
  },
  payments: {
    detect: ["weeklypayment"],
    required: ["driver_email", "weekly_dept", "total_dept", "weekly_payment"],
    fields: ["driver_email", "driver_name", "weekly_dept", "total_dept", "weekly_payment"],
  },
  incidents: {
    detect: ["incidencecategory"],
    required: ["driver_email", "incident_category"],
    fields: ["driver_email", "driver_name", "incident_category", "detail_account"],
  },
  riders: {
    detect: ["driveremail", "driveruuid"],
    required: ["driver_email", "driver_name"],
    fields: ["driver_email", "driver_name", "driver_uuid", "mobile"],
  },
};

const normalizeHeader_ = (value) =>
  String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

const parseNumber_ = (value) => {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const normalized = String(value ?? "").replace(/[,$%\s]/g, "");
  if (!normalized) return null;
  const number = Number(normalized);
  return Number.isFinite(number) ? number : null;
};

const headersOf_ = (values) => (values[0] ?? []).map(normalizeHeader_);

const detectDataset_ = (headers) =>
  Object.keys(DATASETS).find((name) => DATASETS[name].detect.every((header) => headers.includes(header))) ?? null;

const readDataset_ = (values, dataset, sheetName) => {
  const config = DATASETS[dataset];
  const headers = headersOf_(values);
  const indexes = {};
  for (const field of config.fields) {
    indexes[field] = headers.findIndex((header) => HEADER_ALIASES[field].includes(header));
  }
  const missing = config.required.filter((field) => indexes[field] < 0);
  if (missing.length) {
    throw new Error(`${sheetName} is missing columns: ${missing.join(", ")}`);
  }

  const rows = [];
  for (const line of values.slice(1)) {
    if (line.every((cell) => String(cell ?? "").trim() === "")) continue;
    const row = {};
    for (const field of config.fields) {
      const index = indexes[field];
      if (index < 0) continue;
      const cell = line[index];
      row[field] = TEXT_FIELDS.includes(field) ? String(cell ?? "").trim() : parseNumber_(cell);
    }
    rows.push(row);
  }
  return rows;
};

const todayInSpreadsheetZone_ = () => {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  return Utilities.formatDate(new Date(), spreadsheet.getSpreadsheetTimeZone(), "yyyy-MM-dd");
};

// The tab's Week column names the week its rows belong to. One tab holds one week.
// Returns null when the tab has no Week column, so the function falls back to the date.
const readWeekName_ = (values, sheetName) => {
  const index = headersOf_(values).indexOf("week");
  if (index < 0) return null;
  const names = new Set();
  for (const line of values.slice(1)) {
    const name = String(line[index] ?? "").trim();
    if (name) names.add(name);
  }
  if (names.size === 0) throw new Error(`${sheetName}: the Week column is empty`);
  if (names.size > 1) {
    throw new Error(`${sheetName}: the Week column has more than one week (${[...names].join(", ")}). Keep one week per tab.`);
  }
  return [...names][0];
};

const postSnapshot_ = (url, secret, dataset, sheetName, uploadDate, weekName, rows) => {
  const response = UrlFetchApp.fetch(url, {
    method: "post",
    contentType: "application/json",
    headers: { "x-sync-secret": secret },
    payload: JSON.stringify({
      dataset,
      upload_date: uploadDate,
      week_name: weekName,
      file_name: `${SpreadsheetApp.getActiveSpreadsheet().getName()} / ${sheetName}`,
      rows,
    }),
    muteHttpExceptions: true,
  });
  const body = JSON.parse(response.getContentText() || "{}");
  if (response.getResponseCode() !== 200) {
    throw new Error(`${sheetName}: ${body.error ?? `HTTP ${response.getResponseCode()}`}`);
  }
  return body;
};

// Tells the function about a tab that failed before it was sent, so it shows on the Data feed page.
const reportError_ = (url, secret, dataset, sheetName, uploadDate, message) => {
  try {
    UrlFetchApp.fetch(url, {
      method: "post",
      contentType: "application/json",
      headers: { "x-sync-secret": secret },
      payload: JSON.stringify({
        action: "log_error",
        dataset,
        upload_date: uploadDate,
        file_name: `${SpreadsheetApp.getActiveSpreadsheet().getName()} / ${sheetName}`,
        message,
      }),
      muteHttpExceptions: true,
    });
  } catch (error) {
    console.log(`Unable to report error: ${error.message}`);
  }
};

/** Sends every recognised data tab to Supabase. Runs on edits, on a timer, and from the menu. */
function syncAllWeeks() {
  const props = PropertiesService.getScriptProperties();
  const url = props.getProperty("SHEET_SYNC_URL");
  const secret = props.getProperty("SHEET_SYNC_SECRET");
  if (!url || !secret) {
    throw new Error("Set SHEET_SYNC_URL and SHEET_SYNC_SECRET in Project Settings > Script properties.");
  }

  const uploadDate = todayInSpreadsheetZone_();
  const tabs = [];
  for (const sheet of SpreadsheetApp.getActiveSpreadsheet().getSheets()) {
    const values = sheet.getDataRange().getValues();
    const dataset = detectDataset_(headersOf_(values));
    if (dataset) tabs.push({ sheet, values, dataset, sheetName: sheet.getName() });
  }

  const summaries = [];
  const errors = [];
  let ridersFailed = false;
  const fail = (dataset, sheetName, message) => {
    errors.push(message);
    reportError_(url, secret, dataset, sheetName, uploadDate, message);
  };

  // Two tabs with the same dataset would overwrite each other's rows.
  const duplicated = Object.keys(DATASETS).filter(
    (dataset) => tabs.filter((tab) => tab.dataset === dataset).length > 1,
  );
  for (const dataset of duplicated) {
    const names = tabs.filter((tab) => tab.dataset === dataset).map((tab) => tab.sheetName).join(", ");
    fail(dataset, names, `${dataset}: more than one tab matches (${names}). Keep one tab per dataset.`);
  }

  // Riders first; the other tabs keep their sheet order.
  const ordered = [
    ...tabs.filter((tab) => tab.dataset === "riders"),
    ...tabs.filter((tab) => tab.dataset !== "riders"),
  ].filter((tab) => !duplicated.includes(tab.dataset));

  for (const { dataset, sheetName, values } of ordered) {
    let rows;
    let weekName;
    try {
      rows = readDataset_(values, dataset, sheetName);
      if (rows.length === 0) throw new Error(`${sheetName}: no rows (blank tabs are not synced)`);
      weekName = dataset === "riders" ? null : readWeekName_(values, sheetName);
    } catch (error) {
      fail(dataset, sheetName, error.message);
      if (dataset === "riders") {
        ridersFailed = true;
        break;
      }
      continue;
    }

    try {
      const result = postSnapshot_(url, secret, dataset, sheetName, uploadDate, weekName, rows);
      summaries.push(
        dataset === "riders"
          ? `${sheetName} (riders): ${result.message}`
          : `${sheetName} (${dataset}): ${result.upserted} rows, ${result.deleted} removed`,
      );
    } catch (error) {
      // The function has already logged this error on the Data feed page.
      errors.push(error.message);
      if (dataset === "riders") {
        ridersFailed = true;
        break;
      }
    }
  }

  if (ridersFailed) errors.push("Riders did not sync, so the other tabs were skipped.");

  const message = [...summaries, ...errors].join("\n") || "No data tabs found.";
  console.log(message);
  if (errors.length) throw new Error(message);
  return message;
}


/** Removes old triggers and installs the edit and timer triggers. Run once. */
function installTriggers() {
  for (const trigger of ScriptApp.getProjectTriggers()) {
    if (trigger.getHandlerFunction() === "syncAllWeeks") ScriptApp.deleteTrigger(trigger);
  }
  ScriptApp.newTrigger("syncAllWeeks")
    .forSpreadsheet(SpreadsheetApp.getActive())
    .onChange()
    .create();
  ScriptApp.newTrigger("syncAllWeeks")
    .timeBased()
    .everyMinutes(TIME_TRIGGER_MINUTES)
    .create();
}

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu("Supabase")
    .addItem("Sync now", "syncAllWeeks")
    .addItem("Install triggers", "installTriggers")
    .addToUi();
}
