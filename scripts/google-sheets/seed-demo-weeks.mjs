#!/usr/bin/env node
// Loads demo performance, payment and incident data for several weeks through the
// sheet-sync function. Riders come from a real riders CSV (an export of the Riders tab),
// so the CSV is read from disk and never copied into the repo.
//
// Usage:
//   SUPABASE_URL=https://<ref>.supabase.co SHEET_SYNC_SECRET=... \
//   node scripts/google-sheets/seed-demo-weeks.mjs /path/to/riders.csv [--weeks "Demo Week 1,Demo Week 2"]
//
// --weeks lists the week names (the week_number values in the app) to load, comma-separated.
// Each upload is linked to its week by name, so any existing week can be loaded, including past weeks.
// Re-running with the same arguments replaces the same weeks with the same numbers.

import { readFileSync } from "node:fs";

const args = process.argv.slice(2);
const csvPath = args.find((arg) => !arg.startsWith("--"));
const option = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : fallback;
};
const weekNames = option("weeks", "Demo Week 1,Demo Week 2,Demo Week 3,Demo Week 4,Demo Week 5")
  .split(",")
  .map((name) => name.trim())
  .filter(Boolean);

const baseUrl = process.env.SUPABASE_URL;
const secret = process.env.SHEET_SYNC_SECRET;
if (!csvPath || !baseUrl || !secret || weekNames.length === 0) {
  console.error('Usage: SUPABASE_URL=... SHEET_SYNC_SECRET=... node seed-demo-weeks.mjs <riders.csv> [--weeks "Demo Week 1,Demo Week 2"]');
  process.exit(1);
}

// Minimal CSV parser that handles quoted fields.
const parseCsv = (text) => {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i += 1;
      row.push(field);
      if (row.some((value) => value.trim() !== "")) rows.push(row);
      row = [];
      field = "";
    } else field += char;
  }
  if (field || row.length) {
    row.push(field);
    if (row.some((value) => value.trim() !== "")) rows.push(row);
  }
  return rows;
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const [header, ...body] = parseCsv(readFileSync(csvPath, "utf8"));
const column = (name) => header.findIndex((value) => value.trim().toLowerCase() === name.toLowerCase());
const indexes = {
  name: column("Driver name"),
  status: column("Status"),
  mobile: column("Mobile"),
  email: column("Driver email"),
  uuid: column("Driver UUID"),
};
if (Object.values(indexes).some((index) => index < 0)) {
  console.error("The CSV must have Driver name, Status, Mobile, Driver email and Driver UUID columns.");
  process.exit(1);
}

const riders = [];
let skipped = 0;
for (const line of body) {
  const email = (line[indexes.email] ?? "").trim().toLowerCase();
  if (!EMAIL_PATTERN.test(email)) {
    skipped += 1;
    continue;
  }
  riders.push({
    driver_email: email,
    driver_name: (line[indexes.name] ?? "").trim(),
    driver_uuid: (line[indexes.uuid] ?? "").trim(),
    mobile: (line[indexes.mobile] ?? "").trim(),
    status: (line[indexes.status] ?? "").trim().toUpperCase(),
  });
}
// Only active riders work in the demo weeks.
const activeRiders = riders.filter((rider) => rider.status === "ACTIVE");
console.log(`Read ${riders.length} riders (${activeRiders.length} ACTIVE, ${skipped} skipped for missing email).`);

// Seeded random so re-running gives the same numbers.
const random = (() => {
  let seed = 20261230;
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
})();
const between = (min, max) => min + random() * (max - min);
const round = (value, places = 2) => Number(value.toFixed(places));

const INCIDENT_CATEGORIES = ["Late arrival", "Vehicle issue", "Customer complaint", "Route deviation", "Accident"];

const shiftDate = (isoDate, days) => {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

// Sent with every upload. The week name decides the week, so this date is only a required field.
const uploadDate = new Date().toISOString().slice(0, 10);

const post = async (dataset, weekName, rows) => {
  const response = await fetch(`${baseUrl}/functions/v1/sheet-sync`, {
    method: "POST",
    headers: { "x-sync-secret": secret, "Content-Type": "application/json" },
    body: JSON.stringify({
      dataset,
      upload_date: uploadDate,
      week_name: weekName,
      file_name: "seed-demo-weeks.mjs",
      rows,
    }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`${dataset} ${weekName}: ${body.error ?? response.statusText}`);
  return body;
};

// Riders first, so every driver exists before the weekly tabs reference them.
const ridersPayload = activeRiders.map(({ status, ...rider }) => rider);
const ridersResult = await post("riders", null, ridersPayload);
console.log(`riders: ${ridersResult.message ?? JSON.stringify(ridersResult)}`);

for (const weekName of weekNames) {
  const performance = [];
  const payments = [];
  const incidents = [];

  for (const rider of activeRiders) {
    // Around one in five riders did no work in a given week.
    if (random() < 0.2) continue;

    const tripsTaken = Math.round(between(20, 140));
    const tripsOffered = Math.round(tripsTaken / between(0.8, 0.95));
    const hoursOnline = round(between(12, 55), 1);
    const totalEarnings = round(tripsTaken * between(18, 32), 2);
    const cashCollected = round(totalEarnings * between(0.3, 0.6), 2);
    const performanceRow = {
      driver_email: rider.driver_email,
      driver_name: rider.driver_name,
      driver_uuid: rider.driver_uuid,
      mobile: rider.mobile,
      total_earnings: totalEarnings,
      earnings_per_hr: round(totalEarnings / hoursOnline, 2),
      cash_collected: cashCollected,
      trips_per_hr: round(tripsTaken / hoursOnline, 2),
      hours_online: hoursOnline,
      hours_on_trip: round(hoursOnline * between(0.4, 0.7), 1),
      hours_on_job: round(hoursOnline * between(0.5, 0.8), 1),
      trips_taken: tripsTaken,
      trips_offered: tripsOffered,
      trips_accepted: Math.round(tripsOffered * between(0.85, 0.98)),
      acceptance_rate: round(between(85, 99), 1),
      cancellation_rate: round(between(1, 9), 1),
      completion_rate: round(between(88, 99), 1),
      co: Math.round(between(0, 6)),
    };
    performance.push(performanceRow);

    const weeklyPayment = round(totalEarnings * between(0.5, 0.8), 2);
    const weeklyDebt = round(between(0, 150), 2);
    payments.push({
      driver_email: rider.driver_email,
      driver_name: rider.driver_name,
      weekly_dept: weeklyDebt,
      total_dept: round(weeklyDebt + between(0, 600), 2),
      weekly_payment: weeklyPayment,
    });

    if (random() < 0.12) {
      incidents.push({
        driver_email: rider.driver_email,
        driver_name: rider.driver_name,
        incident_category: INCIDENT_CATEGORIES[Math.floor(random() * INCIDENT_CATEGORIES.length)],
        detail_account: `Demo incident for ${weekName}`,
      });
    }
  }

  for (const [dataset, rows] of [
    ["performance", performance],
    ["payments", payments],
    ["incidents", incidents],
  ]) {
    if (rows.length === 0) continue;
    const result = await post(dataset, weekName, rows);
    console.log(`${weekName} ${dataset}: ${rows.length} rows (${result.message ?? JSON.stringify(result)})`);
  }
}

console.log(`Done. Loaded ${weekNames.length} weeks: ${weekNames.join(", ")}.`);
