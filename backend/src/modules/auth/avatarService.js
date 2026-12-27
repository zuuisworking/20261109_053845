const fs = require('fs/promises');
const mongoose = require('mongoose');
const config = require('../../config');
const User = require('./userModel');
const { toPublicUser } = require('./authService');
const AppError = require('../../shared/errors/AppError');
const {
  ALLOWED_IMAGE_MIME_TYPES,
  createImageStorage,
  createImageUploadMiddleware,
  detectImageType,
} = require('../../shared/storage/imageStorage');

const avatarImageStorage = createImageStorage({
  rootDirectory: config.uploadDir,
  directoryName: 'avatars',
  maxBytes: config.maxAvatarBytes,
  allowedMimeTypes: ALLOWED_IMAGE_MIME_TYPES,
});

const uploadAvatarFile = createImageUploadMiddleware({
  field: 'avatar',
  label: 'avatar',
  maxBytes: config.maxAvatarBytes,
  allowedMimeTypes: ALLOWED_IMAGE_MIME_TYPES,
});

async function removeStoredAvatar(relativePath) {
  if (!relativePath) return;

  try {
    await avatarImageStorage.remove(relativePath);
  } catch (error) {
    console.error('[Avatar] Failed to remove an old avatar file.');
    if (error?.code) console.error('[Avatar] Storage error code:', error.code);
  }
}

async function storeAvatarForUser(userId, file) {
  const user = await User.findById(userId);
  if (!user) {
    throw new AppError('Pengguna tidak ditemukan.', 404, null, 'RESOURCE_NOT_FOUND');
  }

  const previousAvatarPath = user.avatarMetadata?.path || null;
  let metadata;
  try {
    metadata = await avatarImageStorage.store(file);
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(
      'Gagal menyimpan avatar.',
      500,
      null,
      'IMAGE_STORAGE_ERROR',
    );
  }

  const absolutePath = avatarImageStorage.resolve(metadata.path);
  if (!absolutePath) {
    await removeStoredAvatar(metadata.path);
    throw new AppError(
      'Gagal menyimpan avatar.',
      500,
      null,
      'IMAGE_STORAGE_ERROR',
    );
  }

  try {
    user.avatar = `/api/v1/auth/avatar/${user._id.toString()}`;
    user.avatarMetadata = metadata;
    await user.save();
  } catch (error) {
    await fs.unlink(absolutePath).catch(() => {});
    throw error;
  }

  if (previousAvatarPath && previousAvatarPath !== metadata.path) {
    await removeStoredAvatar(previousAvatarPath);
  }

  return {
    user: toPublicUser(user),
    file: {
      absolutePath,
      filename: metadata.filename,
      mimeType: metadata.mimeType,
      size: metadata.size,
    },
  };
}

async function getAvatarForUser(userId) {
  if (!mongoose.isValidObjectId(userId)) {
    throw new AppError('Avatar tidak ditemukan.', 404, null, 'RESOURCE_NOT_FOUND');
  }

  const user = await User.findById(userId).select('avatar avatarMetadata');
  if (!user || !user.avatarMetadata?.path) {
    throw new AppError('Avatar tidak ditemukan.', 404, null, 'RESOURCE_NOT_FOUND');
  }

  const absolutePath = avatarImageStorage.resolve(user.avatarMetadata.path);
  if (!absolutePath) {
    throw new AppError('Avatar tidak ditemukan.', 404, null, 'RESOURCE_NOT_FOUND');
  }

  try {
    const stats = await fs.stat(absolutePath);
    if (!stats.isFile()) {
      throw new AppError(
        'Avatar tidak ditemukan.',
        404,
        null,
        'RESOURCE_NOT_FOUND',
      );
    }
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }

    throw new AppError('Avatar tidak ditemukan.', 404, null, 'RESOURCE_NOT_FOUND');
  }

  const mimeType = ALLOWED_IMAGE_MIME_TYPES.includes(user.avatarMetadata.mimeType)
    ? user.avatarMetadata.mimeType
    : 'application/octet-stream';

  return {
    absolutePath,
    mimeType,
    size: user.avatarMetadata.size,
  };
}

module.exports = {
  detectImageType,
  getAvatarForUser,
  storeAvatarForUser,
  uploadAvatarFile,
};
