const fs = require('fs');
const path = require('path');

process.env.DOTENV_CONFIG_QUIET = process.env.DOTENV_CONFIG_QUIET || 'true';
const { connectDatabase, disconnectDatabase } = require('./connection');
const Customer = require('../modules/customers/customerModel');
const {
  normalizeCustomerAddress,
} = require('../shared/utils/customerAddress');

const PROJECT_ROOT = path.resolve(__dirname, '../../..');
const BATCH_SIZE = 1000;
const MAX_REPORTED_SAMPLES = 20;

// Kandidat alamat yang perlu dinormalisasi: masih memuat blok RT/RW atau
// menyisakan penanda nomor rumah (`NO` + nomornya) di ujung. `normalizeCustomerAddress`
// yang memutuskan perubahan sebenarnya, jadi query ini cukup menjadi saringan.
const RT_RW_ADDRESS_QUERY = {
  $regex: 'RT\\s*/\\s*RW\\b',
  $options: 'i',
};
const HOUSE_NUMBER_ADDRESS_QUERY = {
  $regex: '\\bNO\\b[\\s.]*[A-Za-z0-9\\-]*$',
  $options: 'i',
};
const ADDRESS_CLEANUP_QUERY = {
  $or: [
    { address: RT_RW_ADDRESS_QUERY },
    { address: HOUSE_NUMBER_ADDRESS_QUERY },
  ],
};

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
    migration: 'customer-addresses',
    status: 'pending',
    mode: options.apply ? 'apply' : 'dry-run',
    totalCustomers: 0,
    matchedAddresses: 0,
    scannedAddresses: 0,
    changedAddresses: 0,
    updatedAddresses: 0,
    limited: false,
    database: {
      connected: false,
      writesPerformed: false,
    },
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
    'Usage: node backend/src/database/migrateCustomerAddresses.js [options]',
    '',
    'Options:',
    '  --limit <count>  Process at most this many matching records (dry-run only)',
    '  --report <path>  Write the JSON report atomically',
    '  --apply          Update customer addresses in MongoDB (default: dry-run)',
    '  --dry-run        Explicitly select dry-run mode',
  ].join('\n');
}

async function migrateCustomerAddresses(options = {}) {
  const normalizedOptions = {
    apply: options.apply === true,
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
        'Penerapan dengan --limit tidak diizinkan; gunakan dry-run untuk rehearsals.',
        report,
      );
    }

    if (normalizedOptions.manageConnection) {
      await connectDatabase();
      report.database.connected = true;
    }

    try {
      const model = normalizedOptions.model;
      report.totalCustomers = await model.countDocuments({});
      report.matchedAddresses = await model.countDocuments(ADDRESS_CLEANUP_QUERY);

      const cursor = model
        .find(ADDRESS_CLEANUP_QUERY, '_id customerId address')
        .lean()
        .cursor();
      let batch = [];

      for await (const customer of cursor) {
        if (
          normalizedOptions.limit !== null &&
          report.scannedAddresses >= normalizedOptions.limit
        ) {
          report.limited = true;
          break;
        }

        report.scannedAddresses += 1;
        const originalAddress = customer.address === null || customer.address === undefined
          ? null
          : String(customer.address);
        const normalizedAddress = normalizeCustomerAddress(originalAddress);
        if (normalizedAddress === originalAddress) continue;

        report.changedAddresses += 1;
        if (report.samples.length < MAX_REPORTED_SAMPLES) {
          report.samples.push({
            customerId: customer.customerId || null,
            before: originalAddress,
            after: normalizedAddress,
          });
        }

        if (normalizedOptions.apply) {
          batch.push({
            updateOne: {
              filter: { _id: customer._id },
              update: { $set: { address: normalizedAddress } },
            },
          });
        }

        if (batch.length >= BATCH_SIZE) {
          report.database.writesPerformed = true;
          const result = await model.bulkWrite(batch, { ordered: false });
          report.updatedAddresses += Number(result.modifiedCount || 0);
          batch = [];
        }
      }

      if (batch.length > 0) {
        report.database.writesPerformed = true;
        const result = await model.bulkWrite(batch, { ordered: false });
        report.updatedAddresses += Number(result.modifiedCount || 0);
      }

      if (normalizedOptions.apply) {
        report.status = 'complete';
      } else {
        report.status = 'dry-run-complete';
      }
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
      const report = await migrateCustomerAddresses(options);
      writeJsonReport(options.report, report);
      console.log(JSON.stringify(report, null, 2));
    } catch (error) {
      const report = error instanceof MigrationFailure && error.report
        ? error.report
        : {
            migration: 'customer-addresses',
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

module.exports = migrateCustomerAddresses;
module.exports.MigrationFailure = MigrationFailure;
module.exports.RT_RW_ADDRESS_QUERY = RT_RW_ADDRESS_QUERY;
module.exports.ADDRESS_CLEANUP_QUERY = ADDRESS_CLEANUP_QUERY;
module.exports.createReport = createReport;
module.exports.parseCliOptions = parseCliOptions;
module.exports.writeJsonReport = writeJsonReport;
