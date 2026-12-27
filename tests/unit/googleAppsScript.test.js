const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SCRIPT_PATH = path.resolve(
  __dirname,
  '../../integrations/google-apps-script/guestResponses.gs'
);
const SCRIPT_SOURCE = fs.readFileSync(SCRIPT_PATH, 'utf8');
const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01, 0x02, 0x03,
]);
const LIST_TOKEN = 'test-list-token-with-at-least-thirty-two-characters';
const RELAY_TOKEN = 'test-relay-token-with-at-least-thirty-two-characters';

function createItemResponse(title, response) {
  return {
    getItem() {
      return {
        getTitle() {
          return title;
        },
      };
    },
    getResponse() {
      return response;
    },
  };
}

function createBlob(bytes, name) {
  return {
    getBytes() {
      return bytes;
    },
    getName() {
      return name;
    },
  };
}

function createIterator(values) {
  let index = 0;
  return {
    hasNext() {
      return index < values.length;
    },
    next() {
      const value = values[index];
      index += 1;
      return value;
    },
  };
}

function createDrivePrincipals(emails) {
  return emails.map((email) => ({
    getEmail() {
      return email;
    },
  }));
}

function createHarness({
  responses = [],
  scriptProperties = {},
  effectiveEmail = 'owner@example.test',
  folderOwnerEmail = effectiveEmail,
  folderViewerEmails = [],
  folderEditorEmails = [effectiveEmail],
} = {}) {
  const properties = new Map(Object.entries(scriptProperties));
  const folders = [];
  const files = [];
  let formGetResponsesCalls = 0;
  let createFolderCalls = 0;

  function createFolderRecord({
    id,
    ownerEmail,
    viewerEmails = [],
    editorEmails = [effectiveEmail],
  }) {
    const folder = {
      id,
      name: 'SIGAP - Foto Tamu - Private',
      ownerEmail,
      viewerEmails,
      editorEmails,
      getId() {
        return this.id;
      },
      getName() {
        return this.name;
      },
      getOwner() {
        return {
          getEmail() {
            return folder.ownerEmail;
          },
        };
      },
      getViewers() {
        return createDrivePrincipals(folder.viewerEmails);
      },
      getEditors() {
        return createDrivePrincipals(folder.editorEmails);
      },
      getFilesByName(name) {
        return createIterator(
          files.filter(
            (file) => file.parentId === folder.id && file.name === name
          )
        );
      },
      createFile(blob) {
        const file = {
          id: `file-${String(files.length + 1).padStart(12, '0')}`,
          parentId: folder.id,
          name: blob.getName(),
          ownerEmail: effectiveEmail,
          viewerEmails: [],
          editorEmails: [effectiveEmail],
          getId() {
            return this.id;
          },
          getName() {
            return this.name;
          },
          getOwner() {
            return {
              getEmail() {
                return file.ownerEmail;
              },
            };
          },
          getSize() {
            return blob.getBytes().length;
          },
          getBlob() {
            return blob;
          },
          getParents() {
            return createIterator([folder]);
          },
          getViewers() {
            return createDrivePrincipals(file.viewerEmails);
          },
          getEditors() {
            return createDrivePrincipals(file.editorEmails);
          },
          isTrashed() {
            return false;
          },
        };
        files.push(file);
        return file;
      },
    };
    folders.push(folder);
    return folder;
  }

  createFolderRecord({
    id: 'folder-private-1',
    ownerEmail: folderOwnerEmail,
    viewerEmails: folderViewerEmails,
    editorEmails: folderEditorEmails,
  });

  const form = {
    getResponses() {
      formGetResponsesCalls += 1;
      return responses;
    },
  };

  const context = {
    console,
    FormApp: {
      getActiveForm() {
        return form;
      },
    },
    DriveApp: {
      createFolder() {
        createFolderCalls += 1;
        return createFolderRecord({
          id: `folder-private-${createFolderCalls + 1}`,
          ownerEmail: effectiveEmail,
        });
      },
      getFolderById(id) {
        const folder = folders.find((item) => item.id === id);
        if (!folder) throw new Error('Folder not found');
        return folder;
      },
      getFoldersByName(name) {
        return createIterator(folders.filter((item) => item.name === name));
      },
      getFileById(id) {
        const file = files.find((item) => item.id === id);
        if (!file) throw new Error('File not found');
        return file;
      },
    },
    LockService: {
      getScriptLock() {
        return {
          tryLock() {
            return true;
          },
          releaseLock() {},
        };
      },
    },
    Session: {
      getEffectiveUser() {
        return {
          getEmail() {
            return effectiveEmail;
          },
        };
      },
    },
    PropertiesService: {
      getScriptProperties() {
        return {
          getProperty(key) {
            return properties.get(key) || '';
          },
          setProperty(key, value) {
            properties.set(key, value);
          },
          deleteProperty(key) {
            properties.delete(key);
          },
        };
      },
    },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'SHA_256' },
      base64Encode(bytes) {
        return Buffer.from(bytes).toString('base64');
      },
      computeDigest(_algorithm, bytes) {
        return [...crypto.createHash('sha256').update(Buffer.from(bytes)).digest()];
      },
      newBlob(bytes, mimeType, name) {
        return {
          getBytes() {
            return Buffer.from(bytes);
          },
          getName() {
            return name;
          },
          getContentType() {
            return mimeType;
          },
        };
      },
    },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput(text) {
        return {
          text,
          mimeType: null,
          setMimeType(mimeType) {
            this.mimeType = mimeType;
            return this;
          },
        };
      },
    },
  };

  vm.createContext(context);
  vm.runInContext(SCRIPT_SOURCE, context, { filename: SCRIPT_PATH });

  return {
    context,
    files,
    folders,
    properties,
    getFormGetResponsesCalls() {
      return formGetResponsesCalls;
    },
    getCreateFolderCalls() {
      return createFolderCalls;
    },
  };
}

function parseOutput(output) {
  expect(output.mimeType).toBe('application/json');
  return JSON.parse(output.text);
}

function createResponse({
  responseId = 'response-1',
  imageAnswer = null,
  officerName = 'Petugas ULP',
} = {}) {
  const itemResponses = [
    createItemResponse('Nama Tamu', 'Tamu Test'),
    createItemResponse('Nama Petugas', officerName),
    createItemResponse('No HP', '08123456789'),
    createItemResponse('ID Pelanggan', ''),
    createItemResponse('Keperluan', 'Kunjungan uji'),
  ];
  if (imageAnswer) {
    itemResponses.push(createItemResponse('Foto Dokumentasi', imageAnswer));
  }

  return {
    getId() {
      return responseId;
    },
    getTimestamp() {
      return new Date('2026-12-16T06:00:00.000Z');
    },
    getItemResponses() {
      return itemResponses;
    },
  };
}

function listParameters(overrides = {}) {
  return { token: LIST_TOKEN, ...overrides };
}

describe('canonical Google Apps Script guest source', () => {
  it('rejects an unauthenticated list request before reading the Form or Drive', () => {
    const harness = createHarness({
      responses: [createResponse()],
      scriptProperties: { GOOGLE_FORM_LIST_TOKEN: LIST_TOKEN },
    });

    const result = parseOutput(harness.context.doGet({ parameter: {} }));

    expect(result).toEqual({ error: 'UNAUTHORIZED' });
    expect(harness.getFormGetResponsesCalls()).toBe(0);
    expect(harness.getCreateFolderCalls()).toBe(0);
    expect(harness.files).toHaveLength(0);
  });

  it('rejects a weak list token before reading the Form or creating a Drive folder', () => {
    const harness = createHarness({
      responses: [createResponse()],
      scriptProperties: { GOOGLE_FORM_LIST_TOKEN: 'too-short' },
    });

    const result = parseOutput(
      harness.context.doGet({ parameter: { token: 'too-short' } })
    );

    expect(result).toEqual({ error: 'LIST_AUTH_NOT_CONFIGURED' });
    expect(harness.getFormGetResponsesCalls()).toBe(0);
    expect(harness.getCreateFolderCalls()).toBe(0);
  });

  it('requires independent list and image-relay tokens', () => {
    const harness = createHarness({
      responses: [createResponse()],
      scriptProperties: {
        GOOGLE_FORM_LIST_TOKEN: LIST_TOKEN,
        GOOGLE_FORM_IMAGE_RELAY_TOKEN: LIST_TOKEN,
      },
    });

    expect(
      parseOutput(harness.context.doGet({ parameter: listParameters() }))
    ).toEqual({ error: 'LIST_AUTH_NOT_CONFIGURED' });
    expect(
      parseOutput(
        harness.context.doGet({
          parameter: { action: 'image', fileId: 'file-123456789', token: LIST_TOKEN },
        })
      )
    ).toEqual({ error: 'IMAGE_RELAY_NOT_CONFIGURED' });
    expect(harness.getFormGetResponsesCalls()).toBe(0);
    expect(harness.getCreateFolderCalls()).toBe(0);
  });

  it('returns a top-level JSON array with the canonical guest fields', () => {
    const harness = createHarness({
      responses: [createResponse()],
      scriptProperties: { GOOGLE_FORM_LIST_TOKEN: LIST_TOKEN },
    });

    const rows = parseOutput(
      harness.context.doGet({ parameter: listParameters() })
    );

    expect(Array.isArray(rows)).toBe(true);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      Timestamp: '2026-12-16T06:00:00.000Z',
      'ID Tamu': 'response-1',
      'Nama Tamu': 'Tamu Test',
      'Nama Petugas': 'Petugas ULP',
      'No HP': '08123456789',
      'ID Pelanggan': '',
      Keperluan: 'Kunjungan uji',
      imageStatus: 'none',
      images: [],
      imageErrorCode: '',
    });
  });

  it('copies a Form Blob into a private Drive file without relying on a Blob id', () => {
    const upload = createBlob(PNG_BYTES, 'dokumentasi.png');
    const harness = createHarness({
      responses: [createResponse({ imageAnswer: upload })],
      scriptProperties: { GOOGLE_FORM_LIST_TOKEN: LIST_TOKEN },
    });

    const firstRows = parseOutput(
      harness.context.doGet({ parameter: listParameters() })
    );

    expect(firstRows[0]).toMatchObject({ imageStatus: 'available' });
    expect(firstRows[0].images).toHaveLength(1);
    expect(firstRows[0].images[0]).toMatchObject({
      name: 'dokumentasi.png',
      mimeType: 'image/png',
      size: PNG_BYTES.length,
    });
    expect(firstRows[0].images[0].fileId).toMatch(/^file-\d{12}$/);
    expect(harness.files).toHaveLength(1);
    expect(harness.files[0].name).toMatch(
      /^sigap-guest-response-1-[a-f0-9]{32}\.png$/
    );

    const secondRows = parseOutput(
      harness.context.doGet({ parameter: listParameters() })
    );
    expect(secondRows[0].images[0].fileId).toBe(firstRows[0].images[0].fileId);
    expect(harness.files).toHaveLength(1);
  });

  it('copies every uploaded photo when a response carries multiple files', () => {
    const secondBytes = Buffer.concat([PNG_BYTES, Buffer.from([0x00, 0x01])]);
    const uploads = [
      createBlob(PNG_BYTES, 'satu.png'),
      createBlob(secondBytes, 'dua.png'),
    ];
    const harness = createHarness({
      responses: [createResponse({ imageAnswer: uploads })],
      scriptProperties: { GOOGLE_FORM_LIST_TOKEN: LIST_TOKEN },
    });

    const rows = parseOutput(
      harness.context.doGet({ parameter: listParameters() })
    );

    expect(rows[0]).toMatchObject({ imageStatus: 'available' });
    expect(rows[0].images).toHaveLength(2);
    expect(rows[0].images.map((image) => image.mimeType)).toEqual([
      'image/png',
      'image/png',
    ]);
    expect(rows[0].images[0].fileId).toMatch(/^file-\d{12}$/);
    expect(rows[0].images[1].fileId).toMatch(/^file-\d{12}$/);
    expect(rows[0].images[0].fileId).not.toBe(rows[0].images[1].fileId);
    expect(harness.files).toHaveLength(2);
  });

  it('supports a plausible Form upload shape containing Drive file objects', () => {
    const sourceFile = {
      id: 'source-file-123456789',
      getId() {
        return this.id;
      },
      getName() {
        return 'dokumentasi-form.png';
      },
      getBlob() {
        return createBlob(PNG_BYTES, 'dokumentasi-form.png');
      },
    };
    const harness = createHarness({
      responses: [createResponse({ imageAnswer: [sourceFile] })],
      scriptProperties: { GOOGLE_FORM_LIST_TOKEN: LIST_TOKEN },
    });

    const rows = parseOutput(
      harness.context.doGet({ parameter: listParameters() })
    );

    expect(rows[0]).toMatchObject({ imageStatus: 'available' });
    expect(rows[0].images).toHaveLength(1);
    expect(rows[0].images[0]).toMatchObject({
      name: 'dokumentasi-form.png',
      mimeType: 'image/png',
    });
    expect(harness.files).toHaveLength(1);
  });

  it('accepts a Form file-upload answer that is a Drive file id', () => {
    const sourceFile = {
      id: 'source-file-123456789',
      getId() {
        return this.id;
      },
      getName() {
        return 'dokumentasi.png';
      },
      getBlob() {
        return createBlob(PNG_BYTES, 'dokumentasi.png');
      },
    };
    const response = createResponse({ imageAnswer: [sourceFile.id] });
    const harnessWithResponse = createHarness({
      responses: [response],
      scriptProperties: { GOOGLE_FORM_LIST_TOKEN: LIST_TOKEN },
    });
    harnessWithResponse.files.push(sourceFile);

    const rows = parseOutput(
      harnessWithResponse.context.doGet({ parameter: listParameters() })
    );

    expect(rows[0]).toMatchObject({ imageStatus: 'available' });
    expect(rows[0].images).toHaveLength(1);
    expect(rows[0].images[0]).toMatchObject({
      name: 'dokumentasi.png',
      mimeType: 'image/png',
    });
    expect(harnessWithResponse.files).toHaveLength(2);
  });

  it('rejects an unsupported upload without creating a Drive file', () => {
    const upload = createBlob(Buffer.from('GIF89a-not-supported'), 'photo.gif');
    const harness = createHarness({
      responses: [createResponse({ imageAnswer: upload })],
      scriptProperties: { GOOGLE_FORM_LIST_TOKEN: LIST_TOKEN },
    });

    const rows = parseOutput(
      harness.context.doGet({ parameter: listParameters() })
    );

    expect(rows[0]).toMatchObject({
      imageStatus: 'failed',
      imageErrorCode: 'UNSUPPORTED_IMAGE_TYPE',
      images: [],
    });
    expect(harness.files).toHaveLength(0);
  });

  it('never reuses a same-name Drive folder that the script account does not own', () => {
    const upload = createBlob(PNG_BYTES, 'dokumentasi.png');
    const harness = createHarness({
      responses: [createResponse({ imageAnswer: upload })],
      scriptProperties: { GOOGLE_FORM_LIST_TOKEN: LIST_TOKEN },
      effectiveEmail: 'owner@example.test',
      folderOwnerEmail: 'different-owner@example.test',
    });

    const rows = parseOutput(
      harness.context.doGet({ parameter: listParameters() })
    );

    expect(rows[0]).toMatchObject({ imageStatus: 'available' });
    expect(harness.getCreateFolderCalls()).toBe(1);
    expect(harness.files).toHaveLength(1);
    expect(harness.files[0].parentId).toBe('folder-private-2');
    expect(harness.properties.get('GOOGLE_FORM_IMAGE_FOLDER_ID')).toBe(
      'folder-private-2'
    );
  });

  it('replaces a stored same-name folder that is shared', () => {
    const upload = createBlob(PNG_BYTES, 'dokumentasi.png');
    const harness = createHarness({
      responses: [createResponse({ imageAnswer: upload })],
      scriptProperties: {
        GOOGLE_FORM_LIST_TOKEN: LIST_TOKEN,
        GOOGLE_FORM_IMAGE_FOLDER_ID: 'folder-private-1',
      },
      folderViewerEmails: ['viewer@example.test'],
    });

    const rows = parseOutput(
      harness.context.doGet({ parameter: listParameters() })
    );

    expect(rows[0]).toMatchObject({ imageStatus: 'available' });
    expect(harness.getCreateFolderCalls()).toBe(1);
    expect(harness.files).toHaveLength(1);
    expect(harness.files[0].parentId).toBe('folder-private-2');
    expect(harness.properties.get('GOOGLE_FORM_IMAGE_FOLDER_ID')).toBe(
      'folder-private-2'
    );
  });

  it('keeps a private owned folder and private same-name file reusable', () => {
    const upload = createBlob(PNG_BYTES, 'dokumentasi.png');
    const harness = createHarness({
      responses: [createResponse({ imageAnswer: upload })],
      scriptProperties: {
        GOOGLE_FORM_LIST_TOKEN: LIST_TOKEN,
        GOOGLE_FORM_IMAGE_FOLDER_ID: 'folder-private-1',
      },
    });

    const firstRows = parseOutput(
      harness.context.doGet({ parameter: listParameters() })
    );
    const secondRows = parseOutput(
      harness.context.doGet({ parameter: listParameters() })
    );

    expect(firstRows[0].images[0].fileId).toBe(secondRows[0].images[0].fileId);
    expect(harness.getCreateFolderCalls()).toBe(0);
    expect(harness.files).toHaveLength(1);
    expect(harness.properties.get('GOOGLE_FORM_IMAGE_FOLDER_ID')).toBe(
      'folder-private-1'
    );
  });

  it('does not reuse a shared same-name file and still finds a private match', () => {
    const upload = createBlob(PNG_BYTES, 'dokumentasi.png');
    const harness = createHarness({
      responses: [createResponse({ imageAnswer: upload })],
      scriptProperties: { GOOGLE_FORM_LIST_TOKEN: LIST_TOKEN },
    });

    const firstRows = parseOutput(
      harness.context.doGet({ parameter: listParameters() })
    );
    harness.files[0].viewerEmails = ['viewer@example.test'];

    const secondRows = parseOutput(
      harness.context.doGet({ parameter: listParameters() })
    );
    const thirdRows = parseOutput(
      harness.context.doGet({ parameter: listParameters() })
    );

    expect(secondRows[0].images[0].fileId).not.toBe(firstRows[0].images[0].fileId);
    expect(thirdRows[0].images[0].fileId).toBe(secondRows[0].images[0].fileId);
    expect(harness.files).toHaveLength(2);
  });

  it('does not reuse or relay a same-name file owned by another account', () => {
    const upload = createBlob(PNG_BYTES, 'dokumentasi.png');
    const harness = createHarness({
      responses: [createResponse({ imageAnswer: upload })],
      scriptProperties: {
        GOOGLE_FORM_LIST_TOKEN: LIST_TOKEN,
        GOOGLE_FORM_IMAGE_RELAY_TOKEN: RELAY_TOKEN,
      },
    });
    const firstRows = parseOutput(
      harness.context.doGet({ parameter: listParameters() })
    );
    harness.files[0].ownerEmail = 'different-owner@example.test';

    const secondRows = parseOutput(
      harness.context.doGet({ parameter: listParameters() })
    );
    expect(secondRows[0].images[0].fileId).not.toBe(firstRows[0].images[0].fileId);

    const relay = parseOutput(
      harness.context.doGet({
        parameter: {
          action: 'image',
          fileId: firstRows[0].images[0].fileId,
          token: RELAY_TOKEN,
        },
      })
    );
    expect(relay).toEqual({ error: 'IMAGE_UNAVAILABLE' });
    expect(relay).not.toHaveProperty('base64');
  });

  it('does not relay a shared file or return its bytes', () => {
    const upload = createBlob(PNG_BYTES, 'dokumentasi.png');
    const harness = createHarness({
      responses: [createResponse({ imageAnswer: upload })],
      scriptProperties: {
        GOOGLE_FORM_LIST_TOKEN: LIST_TOKEN,
        GOOGLE_FORM_IMAGE_RELAY_TOKEN: RELAY_TOKEN,
      },
    });
    const rows = parseOutput(
      harness.context.doGet({ parameter: listParameters() })
    );
    harness.files[0].viewerEmails = ['viewer@example.test'];

    const result = parseOutput(
      harness.context.doGet({
        parameter: {
          action: 'image',
          fileId: rows[0].images[0].fileId,
          token: RELAY_TOKEN,
        },
      })
    );

    expect(result).toEqual({ error: 'IMAGE_UNAVAILABLE' });
    expect(result).not.toHaveProperty('base64');
  });

  it('protects the image relay branch with the Script Property token', () => {
    const upload = createBlob(PNG_BYTES, 'dokumentasi.png');
    const harness = createHarness({
      responses: [createResponse({ imageAnswer: upload })],
      scriptProperties: {
        GOOGLE_FORM_LIST_TOKEN: LIST_TOKEN,
        GOOGLE_FORM_IMAGE_RELAY_TOKEN: RELAY_TOKEN,
      },
    });
    const rows = parseOutput(
      harness.context.doGet({ parameter: listParameters() })
    );
    const fileId = rows[0].images[0].fileId;

    const unauthorized = parseOutput(
      harness.context.doGet({
        parameter: { action: 'image', fileId, token: 'wrong-token' },
      })
    );
    expect(unauthorized).toEqual({ error: 'UNAUTHORIZED' });

    const authorized = parseOutput(
      harness.context.doGet({
        parameter: { action: 'image', fileId, token: RELAY_TOKEN },
      })
    );
    expect(authorized).toMatchObject({
      mimeType: 'image/png',
      size: PNG_BYTES.length,
    });
    expect(Buffer.from(authorized.base64, 'base64')).toEqual(PNG_BYTES);
  });
});
