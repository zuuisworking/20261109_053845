const fs = require('fs');
const path = require('path');
const ExcelJS = require('exceljs');

process.env.DOTENV_CONFIG_QUIET = process.env.DOTENV_CONFIG_QUIET || 'true';
const { connectDatabase, disconnectDatabase } = require('./connection');
const Customer = require('../modules/customers/customerModel');
const { normalizeCustomerAddress } = require('../shared/utils/customerAddress');
const {
  CUSTOMER_JENIS_PASCABAYAR,
  resolveCustomerJenis,
} = require('../shared/utils/customerJenis');

const PROJECT_ROOT = path.resolve(__dirname, '../../..');
const DEFAULT_SOURCE = path.join(
  PROJECT_ROOT,
  '.temp',
  'sigap',
  'DATA PASKABAYAR.xlsx',
);
const BATCH_SIZE = 1000;
const MAX_REPORTED_SAMPLES = 20;
const MAX_REPORTED_OVERLAPS = 50;
const CUSTOMER_ID_PATTERN = /^\d{12}$/;
const POWER_PATTERN = /^\d+(?:\.\d{3})*$/;
const HEADER_SEARCH_LIMIT = 50;

class MigrationFailure extends Error {
  constructor(message, report = null) {
    super(message);
    this.name = 'MigrationFailure';
    this.report = report;
  }
}

function parseLimit(value) {
  if (value === null || value === undefined || value === '') return null;
  const text = String(value).trim();
  if (!/^\d+$/.test(text)) throw new MigrationFailure(`Invalid --limit value: ${value}`);
  const limit = Number(text);
  if (!Number.isSafeInteger(limit) || limit < 1) {
    throw new MigrationFailure(`Invalid --limit value: ${value}`);
  }
  return limit;
}

function parseCliOptions(argv = process.argv.slice(2)) {
  const options = {
    apply: false,
    source: DEFAULT_SOURCE,
    limit: null,
    report: null,
    help: false,
  };
  let sawApply = false;
  let sawDryRun = false;

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    const readValue = (name) => {
      const value = argv[index + 1];
      if (value === undefined || value.startsWith('--')) {
        throw new MigrationFailure(`${name} requires a value`);
      }
      index += 1;
      return value;
    };

    if (argument === '--apply') {
      sawApply = true;
    } else if (argument === '--dry-run') {
      sawDryRun = true;
    } else if (argument === '--source') {
      options.source = path.resolve(process.cwd(), readValue('--source'));
    } else if (argument.startsWith('--source=')) {
      options.source = path.resolve(process.cwd(), argument.slice('--source='.length));
    } else if (argument === '--limit') {
      options.limit = parseLimit(readValue('--limit'));
    } else if (argument.startsWith('--limit=')) {
      options.limit = parseLimit(argument.slice('--limit='.length));
    } else if (argument === '--report') {
      options.report = path.resolve(process.cwd(), readValue('--report'));
    } else if (argument.startsWith('--report=')) {
      options.report = path.resolve(process.cwd(), argument.slice('--report='.length));
    } else if (argument === '--help' || argument === '-h') {
      options.help = true;
    } else {
      throw new MigrationFailure(`Unknown argument: ${argument}`);
    }
  }

  if (sawApply && sawDryRun) {
    throw new MigrationFailure('--apply and --dry-run cannot be used together');
  }
  options.apply = sawApply;
  return options;
}

function createReport(options = {}) {
  return {
    migration: 'customer-categories',
    status: 'pending',
    mode: options.apply ? 'apply' : 'dry-run',
    source: null,
    postpaid: {
      read: 0,
      valid: 0,
      invalid: 0,
      toInsert: 0,
      duplicatesSkipped: 0,
      inserted: 0,
    },
    jenisBackfill: {
      matched: 0,
      changed: 0,
      updated: 0,
    },
    limited: false,
    database: {
      connected: false,
      writesPerformed: false,
    },
    overlaps: [],
    samples: [],
    errors: [],
    fatal: false,
  };
}

function assertSafeReportPath(reportPath) {
  if (!reportPath) return;
  const resolved = path.resolve(process.cwd(), reportPath);
  const protectedTemp = path.join(PROJECT_ROOT, '.temp');
  const relative = path.relative(protectedTemp, resolved);
  if (relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))) {
    throw new MigrationFailure(`Report path is inside protected .temp directory: ${resolved}`);
  }
}

function writeJsonReport(reportPath, report) {
  if (!reportPath) return;
  assertSafeReportPath(reportPath);
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  const temporaryPath = path.join(
    path.dirname(reportPath),
    `.${path.basename(reportPath)}.${process.pid}.${Date.now()}.tmp`,
  );
  try {
    fs.writeFileSync(temporaryPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    fs.renameSync(temporaryPath, reportPath);
  } finally {
    if (fs.existsSync(temporaryPath)) fs.unlinkSync(temporaryPath);
  }
}

function helpText() {
  return [
    'Usage: node backend/src/database/migrateCustomerCategories.js [options]',
    '',
    'Imports pascabayar customers from the canonical XLSX and backfills the',
    'jenis (Prabayar/Pascabayar) category for existing customers.',
    '',
    'Options:',
    '  --source <path>  Pascabayar XLSX (default: canonical .temp/sigap file)',
    '  --limit <count>  Process at most this many pascabayar rows (dry-run only)',
    '  --report <path>  Write the JSON report atomically',
    '  --apply          Update MongoDB (default: dry-run)',
    '  --dry-run        Explicitly select dry-run mode',
  ].join('\n');
}

function headerText(cell) {
  const value = cell?.value;
  if (value === null || value === undefined) return '';
  if (typeof value === 'object') {
    if (Object.prototype.hasOwnProperty.call(value, 'text')) return String(value.text);
    if (Array.isArray(value.richText)) {
      return value.richText.map((part) => String(part.text || '')).join('');
    }
    if (Object.prototype.hasOwnProperty.call(value, 'result')) return String(value.result);
  }
  return String(value).trim();
}

function cellText(cell) {
  const value = cell?.value;
  if (value === null || value === undefined) return '';
  if (typeof value === 'object') {
    if (Object.prototype.hasOwnProperty.call(value, 'text')) return String(value.text).trim();
    if (Array.isArray(value.richText)) {
      return value.richText.map((part) => String(part.text || '')).join('').trim();
    }
    if (Object.prototype.hasOwnProperty.call(value, 'result')) return String(value.result).trim();
  }
  return String(value).trim();
}

function parseIndonesianPower(powerText) {
  if (typeof powerText !== 'string' || !POWER_PATTERN.test(powerText)) return null;
  const va = Number(powerText.replace(/\./g, ''));
  if (!Number.isSafeInteger(va) || va < 0) return null;
  return va;
}

async function parsePostpaidXlsx(sourcePath) {
  if (!fs.existsSync(sourcePath)) {
    throw new MigrationFailure(`Pascabayar source not found: ${sourcePath}`);
  }
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(sourcePath);
  const worksheet = workbook.worksheets[0];
  if (!worksheet) throw new MigrationFailure('Pascabayar XLSX has no worksheet.');

  let headerRowNumber = null;
  let headerMap = null;
  const searchLimit = Math.min(worksheet.rowCount, HEADER_SEARCH_LIMIT);
  for (let rowNumber = 1; rowNumber <= searchLimit; rowNumber += 1) {
    const row = worksheet.getRow(rowNumber);
    const normalized = new Map();
    row.eachCell({ includeEmpty: false }, (cell, columnNumber) => {
      normalized.set(headerText(cell).toUpperCase().replace(/[^A-Z0-9]+/g, '_'), columnNumber);
    });
    if (normalized.has('IDPEL') && normalized.has('NAMA')) {
      headerRowNumber = rowNumber;
      headerMap = normalized;
      break;
    }
  }
  if (!headerRowNumber || !headerMap) {
    throw new MigrationFailure(
      'Pascabayar XLSX header row containing IDPEL and NAMA was not found.',
    );
  }

  const valueFor = (row, key) => {
    const column = headerMap.get(key);
    return column ? cellText(row.getCell(column)) : '';
  };

  const records = [];
  const invalid = [];
  for (let rowNumber = headerRowNumber + 1; rowNumber <= worksheet.rowCount; rowNumber += 1) {
    const row = worksheet.getRow(rowNumber);
    const customerId = valueFor(row, 'IDPEL');
    const name = valueFor(row, 'NAMA');
    const tariff = valueFor(row, 'TARIF');
    const powerRaw = valueFor(row, 'DAYA');
    const addressRaw = valueFor(row, 'ALAMAT');
    if (!customerId && !name && !tariff && !powerRaw && !addressRaw) continue;

    const rowIssues = [];
    if (!CUSTOMER_ID_PATTERN.test(customerId)) {
      rowIssues.push(`malformed_customer_id:${customerId || '(empty)'}`);
    }
    if (!name) rowIssues.push('missing_customer_name');
    const powerVa = powerRaw ? parseIndonesianPower(powerRaw) : null;
    if (powerRaw && powerVa === null) rowIssues.push(`invalid_power:${powerRaw}`);

    if (rowIssues.length > 0) {
      invalid.push({ rowNumber, customerId, issues: rowIssues });
      continue;
    }

    records.push({
      customerId,
      name,
      tariff: tariff || null,
      powerRaw: powerRaw || null,
      powerVa,
      address: normalizeCustomerAddress(addressRaw),
      jenis: CUSTOMER_JENIS_PASCABAYAR,
      source: 'canonical_pascabayar_xlsx',
      sourceFile: path.basename(sourcePath),
      sourceRow: rowNumber,
    });
  }

  return {
    worksheet: worksheet.name,
    headerRow: headerRowNumber,
    records,
    invalid,
    total: records.length + invalid.length,
  };
}

async function runPascabayarImport(model, parsed, options, report) {
  const seen = new Set();
  const uniqueRecords = [];
  for (const record of parsed.records) {
    if (seen.has(record.customerId)) continue;
    seen.add(record.customerId);
    uniqueRecords.push(record);
  }

  // Determine which customer IDs already exist (overlaps are kept as-is).
  const existingIds = new Set();
  for (let offset = 0; offset < uniqueRecords.length; offset += BATCH_SIZE) {
    const batch = uniqueRecords.slice(offset, offset + BATCH_SIZE).map((r) => r.customerId);
    const found = await model.find({ customerId: { $in: batch } }, 'customerId').lean();
    for (const doc of found) existingIds.add(String(doc.customerId));
  }

  const toInsert = [];
  for (const record of uniqueRecords) {
    if (existingIds.has(record.customerId)) {
      report.postpaid.duplicatesSkipped += 1;
      if (report.overlaps.length < MAX_REPORTED_OVERLAPS) {
        const existing = await model
          .findOne({ customerId: record.customerId }, 'jenis tariff')
          .lean();
        report.overlaps.push({
          customerId: record.customerId,
          existingJenis: existing ? existing.jenis ?? null : null,
          incomingJenis: record.jenis,
          action: 'kept_existing',
        });
      }
      continue;
    }
    toInsert.push(record);
  }

  report.postpaid.valid = uniqueRecords.length;
  report.postpaid.toInsert = toInsert.length;

  const selected =
    options.limit !== null ? toInsert.slice(0, options.limit) : toInsert;
  if (options.limit !== null && toInsert.length > selected.length) {
    report.limited = true;
  }

  for (const record of selected.slice(0, MAX_REPORTED_SAMPLES)) {
    report.samples.push({
      stage: 'pascabayar-insert',
      customerId: record.customerId,
      name: record.name,
      jenis: record.jenis,
      address: record.address,
    });
  }

  if (!options.apply) return;

  let inserted = 0;
  for (let offset = 0; offset < selected.length; offset += BATCH_SIZE) {
    const batch = selected.slice(offset, offset + BATCH_SIZE);
    const operations = batch.map((record) => ({
      updateOne: {
        filter: { customerId: record.customerId },
        update: { $setOnInsert: record },
        upsert: true,
      },
    }));
    report.database.writesPerformed = true;
    const result = await model.bulkWrite(operations, { ordered: false });
    inserted += Number(result.upsertedCount || 0);
  }
  report.postpaid.inserted = inserted;
}

async function runJenisBackfill(model, options, report) {
  const missingQuery = {
    $or: [{ jenis: { $exists: false } }, { jenis: null }],
  };
  report.jenisBackfill.matched = await model.countDocuments(missingQuery);

  const cursor = model
    .find(missingQuery, '_id customerId tariff jenis')
    .lean()
    .cursor();
  let batch = [];

  for await (const customer of cursor) {
    const nextJenis = resolveCustomerJenis(customer.jenis, customer.tariff);
    if (nextJenis === customer.jenis) continue;
    report.jenisBackfill.changed += 1;
    if (options.apply) {
      batch.push({
        updateOne: {
          filter: { _id: customer._id },
          update: { $set: { jenis: nextJenis } },
        },
      });
      if (batch.length >= BATCH_SIZE) {
        report.database.writesPerformed = true;
        const result = await model.bulkWrite(batch, { ordered: false });
        report.jenisBackfill.updated += Number(result.modifiedCount || 0);
        batch = [];
      }
    }
  }

  if (options.apply && batch.length > 0) {
    report.database.writesPerformed = true;
    const result = await model.bulkWrite(batch, { ordered: false });
    report.jenisBackfill.updated += Number(result.modifiedCount || 0);
  }
  if (!options.apply) {
    report.jenisBackfill.updated = 0;
  }
}

async function migrateCustomerCategories(options = {}) {
  const normalizedOptions = {
    apply: options.apply === true,
    source: options.source ? path.resolve(process.cwd(), options.source) : DEFAULT_SOURCE,
    limit: options.limit === undefined ? null : parseLimit(options.limit),
    report: options.report ? path.resolve(process.cwd(), options.report) : null,
    model: options.model || Customer,
    manageConnection: options.manageConnection !== false,
  };
  const report = createReport(normalizedOptions);

  try {
    assertSafeReportPath(normalizedOptions.report);
    if (normalizedOptions.apply && normalizedOptions.limit) {
      throw new MigrationFailure(
        'Penerapan dengan --limit tidak diizinkan; gunakan dry-run untuk rehearsal.',
        report,
      );
    }

    const parsed = await parsePostpaidXlsx(normalizedOptions.source);
    report.source = {
      path: normalizedOptions.source,
      worksheet: parsed.worksheet,
      headerRow: parsed.headerRow,
      total: parsed.total,
    };
    report.postpaid.read = parsed.total;
    report.postpaid.invalid = parsed.invalid.length;

    if (normalizedOptions.manageConnection) {
      await connectDatabase();
      report.database.connected = true;
    }

    try {
      const model = normalizedOptions.model;
      await runPascabayarImport(model, parsed, normalizedOptions, report);
      await runJenisBackfill(model, normalizedOptions, report);
      report.status = normalizedOptions.apply ? 'complete' : 'dry-run-complete';
    } finally {
      if (normalizedOptions.manageConnection) {
        await disconnectDatabase();
        report.database.connected = false;
      }
    }

    return report;
  } catch (error) {
    if (error instanceof MigrationFailure && error.report) {
      if (!error.report.errors.length && error.message) {
        error.report.errors.push({ type: 'migration_failure', message: error.message });
      }
      error.report.fatal = true;
      error.report.status = 'failed';
      throw error;
    }
    report.fatal = true;
    report.status = 'failed';
    report.errors.push({
      type: error.name || 'error',
      message: error.message || String(error),
    });
    throw new MigrationFailure(error.message || String(error), report);
  }
}

if (require.main === module) {
  void (async () => {
    let options;
    try {
      options = parseCliOptions();
      if (options.help) {
        console.log(helpText());
        process.exit(0);
      }
      const report = await migrateCustomerCategories(options);
      writeJsonReport(options.report, report);
      console.log(JSON.stringify(report, null, 2));
    } catch (error) {
      const report =
        error instanceof MigrationFailure && error.report
          ? error.report
          : {
              migration: 'customer-categories',
              status: 'failed',
              mode: options && options.apply ? 'apply' : 'dry-run',
              fatal: true,
              errors: [{ type: error.name || 'error', message: error.message || String(error) }],
            };
      if (options && options.report) {
        try {
          writeJsonReport(options.report, report);
        } catch (reportError) {
          report.errors.push({
            type: 'report_write_failed',
            message: reportError.message || String(reportError),
          });
        }
      }
      console.log(JSON.stringify(report, null, 2));
      process.exitCode = 1;
    }
  })();
}

module.exports = migrateCustomerCategories;
module.exports.MigrationFailure = MigrationFailure;
module.exports.createReport = createReport;
module.exports.parseCliOptions = parseCliOptions;
module.exports.parsePostpaidXlsx = parsePostpaidXlsx;
module.exports.writeJsonReport = writeJsonReport;