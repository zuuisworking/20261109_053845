const app = require('../../backend/src/app');
const Customer = require('../../backend/src/modules/customers/customerModel');
const GuestVisit = require('../../backend/src/modules/guests/guestModel');
const {
  clearTestDatabase,
  closeTestDatabase,
  connectTestDatabase,
} = require('../helpers/database');
const {
  authenticatedRequest,
  createTestUser,
  loginTestUser,
} = require('../helpers/auth');

beforeAll(async () => {
  await connectTestDatabase();
});

beforeEach(async () => {
  await clearTestDatabase();
});

afterAll(async () => {
  await closeTestDatabase();
});

describe('canonical customer and guest contracts', () => {
  it('returns canonical customer identifiers and source provenance', async () => {
    await createTestUser();
    const session = await loginTestUser(app);

    const created = await authenticatedRequest(app, session)
      .post('/api/v1/customers')
      .send({
        customerId: '520100000201',
        name: 'Pelanggan Kanonik',
        tariff: 'R1',
        power: '1.300',
        powerVa: 1300,
        address: 'Labuhan',
        feeder: 'FEEDER-LABUHAN',
      });

    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({
      id: expect.stringMatching(/^[a-f0-9]{24}$/),
      customerId: '520100000201',
      name: 'Pelanggan Kanonik',
      tariff: 'R1',
      power: '1.300',
      powerVa: 1300,
      address: 'Labuhan',
      feeder: 'FEEDER-LABUHAN',
      source: 'operator',
    });
    expect(created.body.data._id).toBeUndefined();

    const list = await authenticatedRequest(app, session).get('/api/v1/customers?page=1&pageSize=10');
    expect(list.status).toBe(200);
    expect(list.body.meta).toMatchObject({ page: 1, pageSize: 10, total: 1, totalPages: 1 });
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0]).toMatchObject({ id: created.body.data.id, source: 'operator' });
    expect(list.body.data[0]._id).toBeUndefined();

    const detail = await authenticatedRequest(app, session).get(
      `/api/v1/customers/${created.body.data.id}`,
    );
    expect(detail.status).toBe(200);
    expect(detail.body.data.id).toBe(created.body.data.id);
    expect(detail.body.data._id).toBeUndefined();
  });

  it('removes the trailing RT/RW block and house number from customer addresses', async () => {
    await createTestUser();
    const session = await loginTestUser(app);

    const created = await authenticatedRequest(app, session)
      .post('/api/v1/customers')
      .send({
        customerId: '520100000204',
        name: 'Pelanggan Alamat RT RW',
        address: 'JL MANGAAN VIII MABAR NO  RT/RW  /  XII',
      });

    expect(created.status).toBe(201);
    expect(created.body.data.address).toBe('JL MANGAAN VIII MABAR');

    const updated = await authenticatedRequest(app, session)
      .put(`/api/v1/customers/${created.body.data.id}`)
      .send({
        customerId: '520100000204',
        name: 'Pelanggan Alamat RT RW',
        address: 'JL PASAR 1 NO  RT / RW 0 / 0 TERJUN',
      });

    expect(updated.status).toBe(200);
    expect(updated.body.data.address).toBe('JL PASAR 1');
  });

  it('derives and stores the customer jenis from the tariff token suffix', async () => {
    await createTestUser();
    const session = await loginTestUser(app);

    const token = await authenticatedRequest(app, session)
      .post('/api/v1/customers')
      .send({
        customerId: '520100000205',
        name: 'Pelanggan Prabayar',
        tariff: 'R1MT',
      });
    expect(token.status).toBe(201);
    expect(token.body.data.jenis).toBe('Prabayar');

    const regular = await authenticatedRequest(app, session)
      .post('/api/v1/customers')
      .send({
        customerId: '520100000206',
        name: 'Pelanggan Pascabayar',
        tariff: 'R1M',
      });
    expect(regular.status).toBe(201);
    expect(regular.body.data.jenis).toBe('Pascabayar');

    const explicit = await authenticatedRequest(app, session)
      .post('/api/v1/customers')
      .send({
        customerId: '520100000207',
        name: 'Pelanggan Jenis Eksplisit',
        tariff: 'R1MT',
        jenis: 'Pascabayar',
      });
    expect(explicit.status).toBe(201);
    expect(explicit.body.data.jenis).toBe('Pascabayar');

    const filtered = await authenticatedRequest(app, session).get(
      '/api/v1/customers?jenis=pascabayar',
    );
    expect(filtered.status).toBe(200);
    const ids = filtered.body.data.map((item) => item.customerId);
    expect(ids).toContain('520100000206');
    expect(ids).toContain('520100000207');
    expect(ids).not.toContain('520100000205');
    expect(filtered.body.counts).toMatchObject({
      prabayar: 1,
      pascabayar: 2,
    });
  });

  it('treats customer PUT as a validated full replacement without changing provenance', async () => {
    await createTestUser();
    const session = await loginTestUser(app);

    const created = await authenticatedRequest(app, session)
      .post('/api/v1/customers')
      .send({
        customerId: '520100000202',
        name: 'Pelanggan Replacement',
        tariff: 'R1',
        power: '900',
        address: 'Alamat lama',
      });
    expect(created.status).toBe(201);

    const replaced = await authenticatedRequest(app, session)
      .put(`/api/v1/customers/${created.body.data.id}`)
      .send({
        customerId: '520100000202',
        name: 'Pelanggan Replacement Baru',
      });
    expect(replaced.status).toBe(200);
    expect(replaced.body.data).toMatchObject({
      id: created.body.data.id,
      customerId: '520100000202',
      name: 'Pelanggan Replacement Baru',
      tariff: null,
      power: null,
      powerVa: null,
      address: null,
      source: 'operator',
    });
  });

  it('rejects unknown customer fields and invalid pagination or identifiers', async () => {
    await createTestUser();
    const session = await loginTestUser(app);

    const unexpected = await authenticatedRequest(app, session)
      .post('/api/v1/customers')
      .send({
        customerId: '520100000203',
        name: 'Pelanggan Provenance Palsu',
        source: 'operator_import',
      });
    expect(unexpected.status).toBe(422);
    expect(unexpected.body.error.code).toBe('UNEXPECTED_FIELD');

    const invalidPageSize = await authenticatedRequest(app, session).get(
      '/api/v1/customers?pageSize=0',
    );
    expect(invalidPageSize.status).toBe(422);
    expect(invalidPageSize.body.error.code).toBe('VALIDATION_ERROR');

    const invalidId = await authenticatedRequest(app, session)
      .post('/api/v1/customers')
      .send({ customerId: '12345', name: 'ID Pendek' });
    expect(invalidId.status).toBe(422);
    expect(invalidId.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('searches customers by ID prefix, name, and address', async () => {
    await createTestUser();
    const session = await loginTestUser(app);
    await Customer.insertMany([
      {
        customerId: '520100000301',
        name: 'Alam Search',
        address: 'Jalan Naga 1',
        source: 'operator',
      },
      {
        customerId: '520100000402',
        name: 'Budi Search',
        address: 'Jalan Melati 2',
        source: 'operator',
      },
      {
        customerId: '520100000503',
        name: 'Citra Search',
        address: 'Jalan Kopi 3',
        source: 'operator',
      },
    ]);

    const byId = await authenticatedRequest(app, session).get(
      '/api/v1/customers?q=5201000004',
    );
    expect(byId.status).toBe(200);
    expect(byId.body.meta).toMatchObject({ total: 1, totalPages: 1 });
    expect(byId.body.data).toHaveLength(1);
    expect(byId.body.data[0]).toMatchObject({
      customerId: '520100000402',
      name: 'Budi Search',
    });

    const byName = await authenticatedRequest(app, session).get(
      '/api/v1/customers?q=Alam',
    );
    expect(byName.status).toBe(200);
    expect(byName.body.meta).toMatchObject({ total: 1, totalPages: 1 });
    expect(byName.body.data.map((customer) => customer.customerId)).toEqual([
      '520100000301',
    ]);

    const byAddress = await authenticatedRequest(app, session).get(
      '/api/v1/customers?q=Kopi',
    );
    expect(byAddress.status).toBe(200);
    expect(byAddress.body.meta).toMatchObject({ total: 1, totalPages: 1 });
    expect(byAddress.body.data.map((customer) => customer.customerId)).toEqual([
      '520100000503',
    ]);
  });

  it('paginates customers in customer-ID order without overlap', async () => {
    await createTestUser();
    const session = await loginTestUser(app);
    await Customer.insertMany([
      { customerId: '520100000601', name: 'Pelanggan Satu', source: 'operator' },
      { customerId: '520100000602', name: 'Pelanggan Dua', source: 'operator' },
      { customerId: '520100000603', name: 'Pelanggan Tiga', source: 'operator' },
    ]);

    const pages = [];
    for (const page of [1, 2, 3]) {
      const response = await authenticatedRequest(app, session).get(
        `/api/v1/customers?page=${page}&pageSize=1`,
      );
      expect(response.status).toBe(200);
      expect(response.body.meta).toMatchObject({
        page,
        pageSize: 1,
        total: 3,
        totalPages: 3,
      });
      expect(response.body.data).toHaveLength(1);
      pages.push(response.body.data[0].customerId);
    }

    expect(pages).toEqual([
      '520100000601',
      '520100000602',
      '520100000603',
    ]);
    expect(new Set(pages).size).toBe(3);

    const beyondLastPage = await authenticatedRequest(app, session).get(
      '/api/v1/customers?page=4&pageSize=1',
    );
    expect(beyondLastPage.status).toBe(200);
    expect(beyondLastPage.body.data).toEqual([]);
    expect(beyondLastPage.body.meta).toMatchObject({
      page: 4,
      pageSize: 1,
      total: 3,
      totalPages: 3,
    });
  });

  it('allows only superadmin to delete a customer and validates the target', async () => {
    await createTestUser({
      role: 'admin',
      adminId: 'customer-admin',
      username: 'Customer Administrator',
      email: 'customer-admin@example.test',
    });
    const adminSession = await loginTestUser(app, {
      adminId: 'customer-admin',
    });
    const customer = await Customer.create({
      customerId: '520100000701',
      name: 'Pelanggan Akan Dihapus',
      source: 'operator',
    });

    const adminDelete = await authenticatedRequest(app, adminSession).delete(
      `/api/v1/customers/${customer._id.toString()}`,
    );
    expect(adminDelete.status).toBe(403);
    expect(adminDelete.body.error.code).toBe('FORBIDDEN');
    expect(await Customer.exists({ _id: customer._id })).not.toBeNull();

    await createTestUser({
      role: 'superadmin',
      adminId: 'customer-superadmin',
      username: 'Customer Superadministrator',
      email: 'customer-superadmin@example.test',
    });
    const superadminSession = await loginTestUser(app, {
      adminId: 'customer-superadmin',
    });

    const invalidDelete = await authenticatedRequest(app, superadminSession).delete(
      '/api/v1/customers/not-an-object-id',
    );
    expect(invalidDelete.status).toBe(400);
    expect(invalidDelete.body.error.code).toBe('VALIDATION_ERROR');

    const missingDelete = await authenticatedRequest(app, superadminSession).delete(
      '/api/v1/customers/64b000000000000000000001',
    );
    expect(missingDelete.status).toBe(404);
    expect(missingDelete.body.error.code).toBe('RESOURCE_NOT_FOUND');

    const superadminDelete = await authenticatedRequest(
      app,
      superadminSession,
    ).delete(`/api/v1/customers/${customer._id.toString()}`);
    expect(superadminDelete.status).toBe(200);
    expect(superadminDelete.body.data).toMatchObject({
      id: customer._id.toString(),
    });
    expect(await Customer.exists({ _id: customer._id })).toBeNull();
  });

  it('returns canonical guest identifiers and canonical pagination', async () => {
    await createTestUser();
    const session = await loginTestUser(app);

    const guest = await GuestVisit.create({
      syncFingerprint: 'fingerprint-canonical-guest',
      timestamp: new Date('2026-11-27T01:02:03.000Z'),
      timestampRaw: '2026-11-27 01:02:03',
      syncedAt: new Date('2026-11-27T01:03:00.000Z'),
      guestName: 'Tamu Kanonik',
      phone: '08123456789',
      customerId: '520100000204',
      purpose: 'Kunjungan',
      source: 'google_form',
    });

    const list = await authenticatedRequest(app, session).get('/api/v1/guests?page=1&pageSize=10');
    expect(list.status).toBe(200);
    expect(list.body.meta).toMatchObject({ page: 1, pageSize: 10, total: 1, totalPages: 1 });
    expect(list.body.data[0]).toMatchObject({
      id: guest._id.toString(),
      guestName: 'Tamu Kanonik',
      customerId: '520100000204',
      timestamp: '2026-11-27T01:02:03.000Z',
      timestampRaw: '2026-11-27 01:02:03',
      source: 'google_form',
      syncFingerprint: 'fingerprint-canonical-guest',
    });
    expect(list.body.data[0]._id).toBeUndefined();
  });
});
