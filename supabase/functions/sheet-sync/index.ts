// @ts-nocheck
// Receives a full snapshot of one dataset (performance, payments or incidents)
// for one week from the Google Sheet (see scripts/google-sheets/sync-to-supabase.gs)
// and makes Supabase match it. Performance rows are upserted per driver, and rows
// from the sheet batch that are no longer in the sheet are deleted. Payments and
// incidents have no unique key per driver, so the week's batch is replaced.
// Authenticated with the SHEET_SYNC_SECRET function secret.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const MAX_ROWS = 10000;
const BATCH_SIZE = 500;
const PAGE_SIZE = 1000;
const SHEET_SOURCE = "google_sheet";
const NUMERIC_FIELDS = [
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
];
// Sheet columns that may be blank; a blank cell is stored as null.
const OPTIONAL_NUMERIC_FIELDS = [
  "trips_offered",
  "trips_accepted",
  "completion_rate",
  "co",
];
const DATASETS = ["riders", "performance", "payments", "incidents"];
const RUN_RETENTION_DAYS = 14;
const PAYMENT_FIELDS = ["weekly_dept", "total_dept", "weekly_payment"];
const INCIDENT_FIELDS = ["incident_category", "detail_account"];
const BATCH_TABLES: Record<string, string> = {
  payments: "payment_records",
  incidents: "incident_records",
};
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const response = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

const chunk = <T>(items: T[], size: number) => {
  const groups: T[][] = [];
  for (let offset = 0; offset < items.length; offset += size) {
    groups.push(items.slice(offset, offset + size));
  }
  return groups;
};

// Payments and incidents rows: only the sheet's own columns are kept.
const parseBatchRow = (
  dataset: string,
  raw: any,
  line: number,
  driver_email: string
) => {
  const row: Record<string, unknown> = {
    driver_email,
    driver_name: String(raw.driver_name ?? "").trim(),
    driver_uuid: null,
    mobile: "",
  };
  if (dataset === "payments") {
    for (const field of PAYMENT_FIELDS) {
      const value = Number(raw[field]);
      if (
        raw[field] === "" ||
        raw[field] === null ||
        raw[field] === undefined ||
        !Number.isFinite(value)
      ) {
        return { error: `Row ${line} has an invalid or missing ${field}.` };
      }
      row[field] = value;
    }
  } else {
    const incidentCategory = String(raw.incident_category ?? "").trim();
    if (!incidentCategory)
      return { error: `Row ${line} has no incident_category.` };
    row.incident_category = incidentCategory;
    row.detail_account = String(raw.detail_account ?? "").trim() || null;
  }
  return { row };
};

const parseRows = (dataset: string, rawRows: unknown) => {
  if (!Array.isArray(rawRows) || rawRows.length === 0) {
    return {
      error:
        "The sheet has no rows. Empty snapshots are rejected so a blank sheet cannot delete a week.",
    };
  }
  if (rawRows.length > MAX_ROWS) {
    return { error: `A sync can contain at most ${MAX_ROWS} rows.` };
  }

  const seen = new Set<string>();
  const rows = [];
  for (const [index, raw] of rawRows.entries()) {
    const line = index + 2; // Row 1 is the header in the sheet.
    const driver_email = String(raw?.driver_email ?? "")
      .trim()
      .toLowerCase();
    if (!EMAIL_PATTERN.test(driver_email)) {
      return { error: `Row ${line} has a missing or invalid driver_email.` };
    }
    if (dataset === "riders") {
      // Duplicate emails are skipped later, not rejected, so the whole tab still syncs.
      rows.push({
        driver_email,
        driver_name: String(raw.driver_name ?? "").trim(),
        driver_uuid:
          String(raw.driver_uuid ?? "")
            .trim()
            .toLowerCase() || null,
        mobile: String(raw.mobile ?? "").trim(),
      });
      continue;
    }
    if (dataset !== "performance") {
      const parsedRow = parseBatchRow(dataset, raw, line, driver_email);
      if (parsedRow.error) return parsedRow;
      rows.push(parsedRow.row);
      continue;
    }
    if (seen.has(driver_email)) {
      return { error: `Row ${line} repeats driver_email ${driver_email}.` };
    }
    seen.add(driver_email);

    const row = {
      driver_email,
      driver_name: String(raw.driver_name ?? "").trim(),
      driver_uuid:
        String(raw.driver_uuid ?? "")
          .trim()
          .toLowerCase() || null,
      mobile: String(raw.mobile ?? "").trim(),
    };
    for (const field of NUMERIC_FIELDS) {
      const value = Number(raw[field]);
      if (
        raw[field] === "" ||
        raw[field] === null ||
        raw[field] === undefined ||
        !Number.isFinite(value)
      ) {
        return { error: `Row ${line} has an invalid or missing ${field}.` };
      }
      if (field === "trips_taken" && !Number.isInteger(value)) {
        return { error: `Row ${line} has a non-integer trips_taken.` };
      }
      row[field] = value;
    }
    for (const field of OPTIONAL_NUMERIC_FIELDS) {
      const cell = raw[field];
      if (cell === "" || cell === null || cell === undefined) {
        row[field] = null;
        continue;
      }
      const value = Number(cell);
      if (!Number.isFinite(value)) {
        return { error: `Row ${line} has an invalid ${field}.` };
      }
      row[field] = value;
    }
    rows.push(row);
  }
  return { rows };
};

// Riders: add emails that are not in the table yet. Existing riders are not
// changed, and a repeated email inside the tab is skipped (its first row wins).
const syncRiders = async (rows, admin) => {
  // Read every rider once instead of filtering with long in(...) lists, which
  // overflow the request URL for UUIDs. The riders table is small.
  const existing = new Set<string>();
  const existingUuids = new Set<string>();
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await admin
      .from("riders")
      .select("driver_email, driver_uuid")
      .order("driver_email")
      .range(from, from + PAGE_SIZE - 1);
    if (error)
      return response(
        { error: `Unable to load riders: ${error.message}` },
        500
      );
    for (const rider of data ?? []) {
      existing.add(String(rider.driver_email).toLowerCase());
      if (rider.driver_uuid)
        existingUuids.add(String(rider.driver_uuid).toLowerCase());
    }
    if (!data || data.length < PAGE_SIZE) break;
  }

  // driver_uuid is unique too, so a UUID already stored under another email must be skipped.

  const seen = new Set<string>();
  const seenUuids = new Set<string>();
  const toAdd = [];
  let skippedExisting = 0;
  let skippedDuplicates = 0;
  for (const row of rows) {
    if (existing.has(row.driver_email) || existingUuids.has(row.driver_uuid)) {
      skippedExisting++;
    } else if (
      seen.has(row.driver_email) ||
      (row.driver_uuid && seenUuids.has(row.driver_uuid))
    ) {
      skippedDuplicates++;
    } else {
      seen.add(row.driver_email);
      if (row.driver_uuid) seenUuids.add(row.driver_uuid);
      toAdd.push(row);
    }
  }

  const unnamed = toAdd
    .filter((row) => !row.driver_name)
    .map((row) => row.driver_email);
  if (unnamed.length > 0) {
    const visible = unnamed.slice(0, 5).join(", ");
    const remaining = unnamed.length - 5;
    return response(
      {
        error: `Add a Driver name for these new emails: ${visible}${
          remaining > 0 ? `, and ${remaining} more` : ""
        }.`,
      },
      422
    );
  }

  for (const group of chunk(toAdd, BATCH_SIZE)) {
    const { error } = await admin.from("riders").upsert(
      group.map(({ driver_email, driver_name, driver_uuid, mobile }) => ({
        driver_email,
        driver_name,
        driver_uuid,
        mobile,
      })),
      { onConflict: "driver_email", ignoreDuplicates: true }
    );
    if (error)
      return response({ error: `Unable to add riders: ${error.message}` }, 500);
  }

  return response({
    message: `Added ${toAdd.length} new riders, skipped ${skippedExisting} already in Riders and ${skippedDuplicates} repeated emails.`,
    upserted: toAdd.length,
    deleted: 0,
    riders_created: toAdd.length,
  });
};

const recordRun = async (admin, entry: Record<string, unknown>) => {
  const { error } = await admin.from("sheet_sync_runs").insert(entry);
  if (error) console.error("Unable to record sync run", error.message);
  const cutoff = new Date(
    Date.now() - RUN_RETENTION_DAYS * 24 * 60 * 60 * 1000
  ).toISOString();
  const { error: pruneError } = await admin
    .from("sheet_sync_runs")
    .delete()
    .lt("created_at", cutoff);
  if (pruneError)
    console.error("Unable to prune sync runs", pruneError.message);
};

const handleSync = async (request: Request, admin) => {
  if (request.method !== "POST")
    return response({ error: "Method not allowed." }, 405);

  const secret = Deno.env.get("SHEET_SYNC_SECRET");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!secret || !supabaseUrl || !serviceRoleKey) {
    return response(
      { error: "Sheet sync environment is not configured." },
      500
    );
  }
  if (request.headers.get("x-sync-secret") !== secret) {
    return response({ error: "Invalid sync secret." }, 401);
  }

  let payload;
  try {
    payload = await request.json();
  } catch {
    return response({ error: "Body must be JSON." }, 400);
  }

  // The script reports a tab that failed before it could be sent (missing columns, no rows).
  if (payload?.action === "log_error") {
    await recordRun(admin, {
      dataset: DATASETS.includes(String(payload.dataset))
        ? String(payload.dataset)
        : "performance",
      file_name: String(payload.file_name ?? "Google Sheet").slice(0, 200),
      upload_date: DATE_PATTERN.test(String(payload.upload_date ?? ""))
        ? payload.upload_date
        : null,
      status: "error",
      message: String(payload.message ?? "Unknown error.").slice(0, 1000),
    });
    return response({ logged: true });
  }

  // The week is named by the sheet's Week column (week_name); the upload date is the fallback. Sync never creates weeks.
  const uploadDate = payload?.upload_date
    ? String(payload.upload_date)
    : new Date().toISOString().slice(0, 10);
  if (!DATE_PATTERN.test(uploadDate)) {
    return response({ error: "upload_date must use YYYY-MM-DD." }, 400);
  }

  // Older scripts send no dataset; they always sync performance.
  const dataset = payload?.dataset ? String(payload.dataset) : "performance";
  if (!DATASETS.includes(dataset)) {
    return response(
      { error: `dataset must be one of: ${DATASETS.join(", ")}.` },
      400
    );
  }

  const parsed = parseRows(dataset, payload?.rows);
  if (parsed.error) return response({ error: parsed.error }, 400);
  const rows = parsed.rows;
  const fileName =
    String(payload?.file_name ?? "Google Sheet").trim() || "Google Sheet";

  // Riders have no week: new emails are added, existing ones are left alone.
  if (dataset === "riders") return syncRiders(rows, admin);

  // 1. Find the week. A week name (the sheet's Week column) wins; without one,
  // fall back to the week whose date range contains the upload date.
  const weekName = String(payload?.week_name ?? "").trim();
  let weekQuery = admin.from("weeks").select("id, week_number");
  weekQuery = weekName
    ? weekQuery.eq("week_number", weekName)
    : weekQuery
        .lte("start_date", uploadDate)
        .gte("end_date", uploadDate);
  const { data: matchingWeeks, error: weekError } = await weekQuery;
  if (weekError)
    return response(
      { error: `Unable to load weeks: ${weekError.message}` },
      500
    );
  if (!matchingWeeks || matchingWeeks.length === 0) {
    return response(
      {
        error: weekName
          ? `No week named "${weekName}". Create the week first.`
          : `No week covers ${uploadDate}. Create the week first.`,
      },
      400
    );
  }
  if (matchingWeeks.length > 1) {
    return response(
      {
        error: `More than one week covers ${uploadDate}. Fix the overlapping weeks first.`,
      },
      409
    );
  }
  const weekId = matchingWeeks[0].id;
  const weekNumber = matchingWeeks[0].week_number;

  // 2. Make sure every driver exists in riders (performance rows reference them).
  const emails = rows.map((row) => row.driver_email);
  const knownEmails = new Set<string>();
  for (const group of chunk(emails, BATCH_SIZE)) {
    const { data, error } = await admin
      .from("riders")
      .select("driver_email")
      .in("driver_email", group);
    if (error)
      return response(
        { error: `Unable to load riders: ${error.message}` },
        500
      );
    for (const rider of data ?? [])
      knownEmails.add(String(rider.driver_email).toLowerCase());
  }
  // Payments and incidents have several rows per driver, so create each missing rider once.
  const newRiders = [];
  const newEmails = new Set<string>();
  for (const row of rows) {
    if (knownEmails.has(row.driver_email) || newEmails.has(row.driver_email))
      continue;
    newEmails.add(row.driver_email);
    newRiders.push(row);
  }
  const unnamed = newRiders
    .filter((row) => !row.driver_name)
    .map((row) => row.driver_email);
  if (unnamed.length > 0) {
    const visible = unnamed.slice(0, 5).join(", ");
    const remaining = unnamed.length - 5;
    return response(
      {
        error: `Add a driver_name for these new driver emails or add them to Riders first: ${visible}${
          remaining > 0 ? `, and ${remaining} more` : ""
        }.`,
      },
      422
    );
  }
  for (const group of chunk(newRiders, BATCH_SIZE)) {
    const { error } = await admin.from("riders").upsert(
      group.map(({ driver_email, driver_name, driver_uuid, mobile }) => ({
        driver_email,
        driver_name,
        driver_uuid,
        mobile,
      })),
      { onConflict: "driver_email", ignoreDuplicates: true }
    );
    if (error)
      return response(
        { error: `Unable to create riders: ${error.message}` },
        500
      );
  }

  // Payments and incidents: no unique key per driver, so the week's batch is
  // replaced. New rows are written first; older rows from this batch are then removed.
  if (dataset !== "performance") {
    const syncedAt = new Date().toISOString();
    const { data: existingBatch, error: batchLookupError } = await admin
      .from("sheet_imports")
      .select("id")
      .eq("week_id", weekId)
      .eq("dataset", dataset)
      .maybeSingle();
    if (batchLookupError)
      return response(
        { error: `Unable to load import: ${batchLookupError.message}` },
        500
      );

    let batchId = existingBatch?.id;
    if (batchId) {
      const { error } = await admin
        .from("sheet_imports")
        .update({
          file_name: fileName,
          row_count: rows.length,
          imported_at: syncedAt,
        })
        .eq("id", batchId);
      if (error)
        return response(
          { error: `Unable to update import: ${error.message}` },
          500
        );
    } else {
      const { data: createdBatch, error } = await admin
        .from("sheet_imports")
        .insert({
          week_id: weekId,
          dataset,
          file_name: fileName,
          row_count: rows.length,
        })
        .select("id")
        .single();
      if (error)
        return response(
          { error: `Unable to create import: ${error.message}` },
          409
        );
      batchId = createdBatch.id;
    }

    const table = BATCH_TABLES[dataset];
    const fields = dataset === "payments" ? PAYMENT_FIELDS : INCIDENT_FIELDS;
    for (const group of chunk(rows, BATCH_SIZE)) {
      const { error } = await admin.from(table).insert(
        group.map((row) => {
          const record: Record<string, unknown> = {
            driver_email: row.driver_email,
            week_id: weekId,
            import_id: batchId,
            synced_at: syncedAt,
          };
          for (const field of fields) record[field] = row[field];
          return record;
        })
      );
      if (error)
        return response(
          { error: `Unable to save ${dataset} rows: ${error.message}` },
          500
        );
    }

    const { error: deleteError, count } = await admin
      .from(table)
      .delete({ count: "exact" })
      .eq("import_id", batchId)
      .lt("synced_at", syncedAt);
    if (deleteError)
      return response(
        { error: `Unable to delete removed rows: ${deleteError.message}` },
        500
      );

    return response({
      week_number: weekNumber,
      import_id: batchId,
      upserted: rows.length,
      riders_created: newRiders.length,
      deleted: count ?? 0,
    });
  }

  // 3. Reuse the week's sheet batch, or create it. Its unique index prevents two.
  const { data: existingImport, error: importLookupError } = await admin
    .from("performance_imports")
    .select("id")
    .eq("week_id", weekId)
    .eq("source", SHEET_SOURCE)
    .maybeSingle();
  if (importLookupError)
    return response(
      { error: `Unable to load import: ${importLookupError.message}` },
      500
    );

  let importId = existingImport?.id;
  if (importId) {
    const { error } = await admin
      .from("performance_imports")
      .update({
        file_name: fileName,
        row_count: rows.length,
        imported_at: new Date().toISOString(),
      })
      .eq("id", importId);
    if (error)
      return response(
        { error: `Unable to update import: ${error.message}` },
        500
      );
  } else {
    const { data: createdImport, error } = await admin
      .from("performance_imports")
      .insert({
        week_id: weekId,
        file_name: fileName,
        row_count: rows.length,
        source: SHEET_SOURCE,
      })
      .select("id")
      .single();
    if (error)
      return response(
        { error: `Unable to create import: ${error.message}` },
        409
      );
    importId = createdImport.id;
  }

  // 4. Upsert the rows. A driver already recorded for this week is updated in place.
  for (const group of chunk(rows, BATCH_SIZE)) {
    const { error } = await admin.from("performance_records").upsert(
      group.map((row) => {
        // driver_name, driver_uuid and mobile belong to riders, not performance_records.
        const record: Record<string, unknown> = {
          driver_email: row.driver_email,
          week_id: weekId,
          import_id: importId,
        };
        for (const field of [...NUMERIC_FIELDS, ...OPTIONAL_NUMERIC_FIELDS])
          record[field] = row[field];
        return record;
      }),
      { onConflict: "week_id,driver_email" }
    );
    if (error)
      return response(
        { error: `Unable to save performance rows: ${error.message}` },
        500
      );
  }

  // 5. Delete sheet-batch records whose driver is no longer in the sheet.
  const sheetEmails = new Set(emails);
  const staleIds: string[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await admin
      .from("performance_records")
      .select("id, driver_email")
      .eq("import_id", importId)
      .order("id")
      .range(from, from + PAGE_SIZE - 1);
    if (error)
      return response(
        { error: `Unable to load stored rows: ${error.message}` },
        500
      );
    for (const record of data ?? []) {
      if (!sheetEmails.has(String(record.driver_email).toLowerCase()))
        staleIds.push(record.id);
    }
    if (!data || data.length < PAGE_SIZE) break;
  }
  for (const group of chunk(staleIds, BATCH_SIZE)) {
    const { error } = await admin
      .from("performance_records")
      .delete()
      .in("id", group);
    if (error)
      return response(
        { error: `Unable to delete removed rows: ${error.message}` },
        500
      );
  }

  return response({
    week_number: weekNumber,
    import_id: importId,
    upserted: rows.length,
    riders_created: newRiders.length,
    deleted: staleIds.length,
  });
};

Deno.serve(async (request) => {
  const secret = Deno.env.get("SHEET_SYNC_SECRET");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!secret || !supabaseUrl || !serviceRoleKey) {
    return response(
      { error: "Sheet sync environment is not configured." },
      500
    );
  }
  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Only authorised requests are logged, so strangers cannot fill the log.
  const authorized = request.headers.get("x-sync-secret") === secret;
  const payload = authorized
    ? await request
        .clone()
        .json()
        .catch(() => null)
    : null;
  const result = await handleSync(request, admin);
  if (!payload || payload.action === "log_error") return result;

  const body = await result
    .clone()
    .json()
    .catch(() => ({}));
  const dataset = DATASETS.includes(String(payload.dataset))
    ? String(payload.dataset)
    : "performance";
  await recordRun(admin, {
    dataset,
    file_name:
      String(payload.file_name ?? "Google Sheet")
        .trim()
        .slice(0, 200) || "Google Sheet",
    upload_date: DATE_PATTERN.test(String(payload.upload_date ?? ""))
      ? payload.upload_date
      : null,
    status: result.status === 200 ? "success" : "error",
    message: String(
      body.error ??
        body.message ??
        `${body.upserted ?? 0} saved, ${body.deleted ?? 0} removed.`
    ).slice(0, 1000),
    rows_received: Array.isArray(payload.rows) ? payload.rows.length : 0,
    rows_saved: body.upserted ?? 0,
    rows_removed: body.deleted ?? 0,
  });
  return result;
});
