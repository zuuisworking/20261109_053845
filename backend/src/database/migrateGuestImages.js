const fs = require('fs');
const path = require('path');

process.env.DOTENV_CONFIG_QUIET = process.env.DOTENV_CONFIG_QUIET || 'true';
const { connectDatabase, disconnectDatabase } = require('./connection');
const GuestVisit = require('../modules/guests/guestModel');

const PROJECT_ROOT = path.resolve(__dirname, '../../..');
const BATCH_SIZE = 1000;
const MAX_REPORTED_SAMPLES = 20;

class MigrationFailure extends Error {
  constructor(message, report = null) {
    super(message);
    this.name = 'MigrationFailure';
    this.report = report;
  }
}

function parseCliOptions(argv = process.argv.slice(2)) {
  const options = { apply: false, report: null, help: false };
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
    migration: 'guest-images',
    status: 'pending',
    mode: options.apply ? 'apply' : 'dry-run',
    totalGuests: 0,
    legacyGuests: 0,
    convertedGuests: 0,
    convertedImages: 0,
    clearedGuests: 0,
    database: { connected: false, writesPerformed: false },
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
    'Usage: node backend/src/database/migrateGuestImages.js [options]',
    '',
    'Converts the legacy single guest photo (imageMetadata + sourceImageId) into',
    'the new `images` array so multi-photo guests are supported.',
    '',
    'Options:',
    '  --report <path>  Write the JSON report atomically',
    '  --apply          Update MongoDB (default: dry-run)',
    '  --dry-run        Explicitly select dry-run mode',
  ].join('\n');
}

function toImage(entry) {
  if (!entry || typeof entry !== 'object' || !entry.path) return null;
  return {
    path: String(entry.path),
    filename: entry.filename ? String(entry.filename) : undefined,
    originalName: entry.originalName ? String(entry.originalName) : undefined,
    mimeType: entry.mimeType ? String(entry.mimeType) : undefined,
    size: Number.isFinite(entry.size) ? entry.size : undefined,
    uploadedAt: entry.uploadedAt ? new Date(entry.uploadedAt) : new Date(),
    sourceFileId: entry.sourceFileId ? String(entry.sourceFileId) : undefined,
  };
}

async function migrateGuestImages(options = {}) {
  const normalizedOptions = {
    apply: options.apply === true,
    report: options.report ? path.resolve(process.cwd(), options.report) : null,
    model: options.model || GuestVisit,
    manageConnection: options.manageConnection !== false,
  };
  const report = createReport(normalizedOptions);

  try {
    assertSafeReportPath(normalizedOptions.report);

    if (normalizedOptions.manageConnection) {
      await connectDatabase();
      report.database.connected = true;
    }

    try {
      const model = normalizedOptions.model;
      // Use the native collection so legacy fields absent from the current
      // schema (imageMetadata, sourceImageId) can be read and removed.
      const collection = model.collection;
      report.totalGuests = await collection.countDocuments({});

      const cursor = collection.find({
        $or: [{ imageMetadata: { $exists: true } }, { sourceImageId: { $exists: true } }],
      });

      let batch = [];
      for await (const document of cursor) {
        report.legacyGuests += 1;
        const legacyImage = toImage(document.imageMetadata);
        const sourceFileId = document.sourceImageId
          ? String(document.sourceImageId)
          : null;
        const images = legacyImage
          ? [{ ...legacyImage, sourceFileId: legacyImage.sourceFileId || sourceFileId || undefined }]
          : [];

        if (legacyImage) report.convertedImages += 1;
        else report.clearedGuests += 1;

        report.convertedGuests += 1;
        if (report.samples.length < MAX_REPORTED_SAMPLES) {
          report.samples.push({
            guestId: String(document._id),
            hadLegacyImage: Boolean(legacyImage),
            imageCount: images.length,
          });
        }

        if (normalizedOptions.apply) {
          batch.push({
            updateOne: {
              filter: { _id: document._id },
              update: {
                $set: { images },
                $unset: { imageMetadata: '', sourceImageId: '' },
              },
            },
          });
          if (batch.length >= BATCH_SIZE) {
            report.database.writesPerformed = true;
            await collection.bulkWrite(batch, { ordered: false });
            batch = [];
          }
        }
      }

      if (normalizedOptions.apply && batch.length > 0) {
        report.database.writesPerformed = true;
        await collection.bulkWrite(batch, { ordered: false });
      }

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
    report.errors.push({ type: error.name || 'error', message: error.message || String(error) });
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
      const report = await migrateGuestImages(options);
      writeJsonReport(options.report, report);
      console.log(JSON.stringify(report, null, 2));
    } catch (error) {
      const report =
        error instanceof MigrationFailure && error.report
          ? error.report
          : {
              migration: 'guest-images',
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

module.exports = migrateGuestImages;
module.exports.MigrationFailure = MigrationFailure;
module.exports.createReport = createReport;
module.exports.parseCliOptions = parseCliOptions;
module.exports.writeJsonReport = writeJsonReport;