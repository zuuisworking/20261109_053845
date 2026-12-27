const mongoose = require('mongoose');
const {
  isSafeRelativePath,
} = require('../../shared/storage/imageStorage');
const { GUEST_OFFICER_NAME_MAX_LENGTH } = require('../../shared/constants/domainLimits');

const MAX_GUEST_IMAGE_BYTES = 2 * 1024 * 1024;

const guestVisitSchema = new mongoose.Schema(
  {
    syncFingerprint: {
      type: String,
      required: true,
      unique: true,
    },
    timestamp: {
      type: Date,
      default: null,
    },
    timestampRaw: {
      type: String,
      default: null,
      trim: true,
    },
    sourceRecordId: {
      type: String,
      default: null,
      trim: true,
    },
    syncedAt: {
      type: Date,
      default: null,
    },
    guestName: {
      type: String,
      required: [true, 'Nama tamu wajib diisi'],
      trim: true,
    },
    officerName: {
      type: String,
      default: null,
      trim: true,
      maxlength: GUEST_OFFICER_NAME_MAX_LENGTH,
    },
    phone: {
      type: String,
      required: [true, 'Nomor HP wajib diisi'],
      trim: true,
    },
    customerId: {
      type: String,
      default: null,
      trim: true,
    },
    purpose: {
      type: String,
      required: [true, 'Keperluan wajib diisi'],
      trim: true,
    },
    source: {
      type: String,
      enum: ['google_form', 'manual'],
      default: 'google_form',
    },
    imageStatus: {
      type: String,
      enum: ['none', 'available', 'failed'],
      default: 'none',
    },
    imageErrorCode: {
      type: String,
      default: null,
      trim: true,
      maxlength: 100,
    },
    // Dokumentasi foto per tamu. Google Form dapat melampirkan lebih dari satu
    // file, sehingga disimpan sebagai array. `sourceFileId` adalah id file Drive
    // privat dari Apps Script; ia hanya untuk re-sinkronisasi (melewati foto yang
    // sudah tersimpan) dan TIDAK pernah diekspos ke browser (serializeGuest
    // tidak menyertakannya).
    images: {
      type: [
        {
          path: {
            type: String,
            trim: true,
            maxlength: 512,
            validate: {
              validator(value) {
                return (
                  value === undefined ||
                  value === null ||
                  value === '' ||
                  (isSafeRelativePath(value) && value.startsWith('guests/'))
                );
              },
              message: 'Path foto tamu harus berupa path relatif yang aman.',
            },
          },
          filename: {
            type: String,
            trim: true,
            maxlength: 255,
          },
          originalName: {
            type: String,
            trim: true,
            maxlength: 255,
          },
          mimeType: {
            type: String,
            enum: ['image/jpeg', 'image/png', 'image/webp'],
          },
          size: {
            type: Number,
            min: 1,
            max: MAX_GUEST_IMAGE_BYTES,
          },
          uploadedAt: {
            type: Date,
          },
          sourceFileId: {
            type: String,
            trim: true,
            maxlength: 512,
          },
        },
      ],
      default: [],
    },
  },
  {
    timestamps: true,
    collection: 'guest_visits',
  }
);

module.exports = mongoose.models.GuestVisit || mongoose.model('GuestVisit', guestVisitSchema);
