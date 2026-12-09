import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addCartItem,
  calcPurchaseTotal,
  calcPurchaseUnitCost,
  computeCartSummary,
  computeCategoryBreakdown,
  computeInventoryAnalytics,
  computePresetRange,
  computePurchasePresetRange,
  extractInlineDailyBreakdown,
  extractMotorType,
  extractServiceMotorType,
  extractWoNumber,
  filterPurchases,
  filterWorkOrders,
  formatManualWoId,
  formatMotorWithType,
  formatServiceNameWithMotorType,
  getNextProductId,
  getServiceBaseName,
  getUsedWoNumbers,
  isServiceCategory,
  isServiceMatchingMotorType,
  normalizeProductCategory,
  normalizeWoId,
  PRODUCT_CATEGORIES,
  remapCartServicesForMotorType,
  sortProductsByCategoryOrder,
  summarizePurchases,
  updateCartItemQty,
} from './business';
import type { ProductRow, PurchaseRow, WorkOrder } from '../types/lbmm';

const sampleProducts: ProductRow[] = [
  ['PRD001', 'Oli MPX2 0.8L', 42000, 55000, 2, 'Oli'],
  ['PRD002', 'Busi NGK CPR9EA', 18000, 28000, 0, 'Sparepart'],
  ['PRD003', 'Kampas Rem Depan', 35000, 50000, 14, 'Sparepart'],
  ['JSA001', 'Servis Ringan CVT', 0, 45000, 0, 'Jasa Servis'],
];

test('cart respects stock limits for physical items and allows unlimited Jasa Servis', () => {
  let res = addCartItem([], sampleProducts[0]);
  assert.equal(res.nextCart.length, 1);
  assert.equal(res.nextCart[0].qty, 1);

  res = addCartItem(res.nextCart, sampleProducts[0]);
  assert.equal(res.nextCart[0].qty, 2);
  assert.equal(res.nextCart[0].subtotal, 110000);

  // Exceeds stock of 2
  const blocked = addCartItem(res.nextCart, sampleProducts[0]);
  assert.ok(blocked.error);
  assert.equal(blocked.nextCart[0].qty, 2);

  // Jasa Servis has stock 0 in sheet but can be added freely
  const svc = addCartItem(res.nextCart, sampleProducts[3]);
  assert.equal(svc.error, undefined);
  assert.equal(svc.nextCart.length, 2);

  const summary = computeCartSummary(svc.nextCart);
  assert.equal(summary.total, 155000);
  assert.equal(summary.totalQty, 3);

  // Decrementing removes when qty reaches 0
  const dec = updateCartItemQty(svc.nextCart, 1, -1, sampleProducts);
  assert.equal(dec.nextCart.length, 1);
});

test('purchase total and unit cost sync bidirectionally', () => {
  assert.equal(calcPurchaseTotal('5', '42000'), '210000');
  assert.equal(calcPurchaseUnitCost('4', '100000'), '25000');
  assert.equal(calcPurchaseTotal('0', '42000'), '');
});

test('computePresetRange resolves today, week, month, and last-month ranges', () => {
  assert.deepEqual(computePresetRange('today', '2026-11-17'), {
    start: '2026-11-17',
    end: '2026-11-17',
  });
  assert.deepEqual(computePresetRange('week', '2026-11-17'), {
    start: '2026-11-11',
    end: '2026-11-17',
  });
  assert.deepEqual(computePresetRange('month', '2026-11-17'), {
    start: '2026-11-01',
    end: '2026-11-17',
  });
  assert.deepEqual(computePresetRange('last-month', '2026-11-17'), {
    start: '2026-10-01',
    end: '2026-10-31',
  });
});

test('filterWorkOrders filters by status and normalized search query', () => {
  const wos: WorkOrder[] = [
    {
      idWO: 'WO-001',
      tgl: '2026-11-17',
      nama: 'Budi Santoso',
      nopol: 'L 1234 AB',
      motor: 'Vario 150',
      keluhan: 'Ganti oli',
      penerima: 'Dila',
      status: 'Proses',
    },
    {
      idWO: 'WO-002',
      tgl: '2026-11-17',
      nama: 'Siti Aminah',
      nopol: 'L 5678 CD',
      motor: 'Beat Street',
      keluhan: 'Servis CVT',
      penerima: 'Mamad',
      status: 'Selesai',
    },
  ];
  assert.equal(filterWorkOrders(wos, 'all', '').length, 2);
  assert.equal(filterWorkOrders(wos, 'pending', '').length, 1);
  assert.equal(filterWorkOrders(wos, 'done', '').length, 1);
  assert.equal(filterWorkOrders(wos, 'all', 'l1234ab')[0].idWO, 'WO-001');
});

test('computeInventoryAnalytics aggregates stock health, categories, and valuation', () => {
  const analytics = computeInventoryAnalytics(sampleProducts);
  assert.equal(analytics.totalSku, 4);
  assert.equal(analytics.physicalSku, 3);
  assert.equal(analytics.serviceSku, 1);
  assert.equal(analytics.safeCount, 1);
  assert.equal(analytics.lowCount, 1);
  assert.equal(analytics.emptyCount, 1);
  assert.equal(analytics.totalUnits, 16);
  assert.equal(analytics.totalModalValue, 2 * 42000 + 14 * 35000);
  assert.equal(analytics.totalRetailValue, 2 * 55000 + 14 * 50000);
  assert.equal(analytics.watchlist[0].id, 'PRD002');
});

test('manual WO numbering formats 1-50 and extracts used numbers', () => {
  assert.equal(formatManualWoId(1), 'WO-001');
  assert.equal(formatManualWoId(9), 'WO-009');
  assert.equal(formatManualWoId(50), 'WO-050');
  assert.equal(extractWoNumber('WO-007'), 7);
  assert.equal(extractWoNumber('wo-50'), 50);
  assert.equal(extractWoNumber('12'), 12);
  assert.equal(extractWoNumber('WO-051'), null);
  assert.equal(extractWoNumber('WO-000'), null);

  const used = getUsedWoNumbers([
    {
      idWO: 'WO-001',
      tgl: '2026-11-19',
      nama: 'A',
      nopol: 'L 1 AA',
      motor: 'Beat',
      keluhan: '',
      penerima: 'Dila',
    },
    {
      idWO: 'WO-025',
      tgl: '2026-11-19',
      nama: 'B',
      nopol: 'L 2 BB',
      motor: 'Vario',
      keluhan: '',
      penerima: 'Kira',
    },
  ]);
  assert.deepEqual([...used].sort((a, b) => a - b), [1, 25]);
});

test('category normalization and sequential product ID generation cover all 5 ranges', () => {
  assert.deepEqual([...PRODUCT_CATEGORIES], [
    'Oli',
    'Busi',
    'Jasa Servis',
    'Sparepart',
    'Consumable Servis',
  ]);

  assert.equal(normalizeProductCategory('Consumables servis'), 'Consumable Servis');
  assert.equal(normalizeProductCategory('consumable servis'), 'Consumable Servis');
  assert.equal(normalizeProductCategory('oli'), 'Oli');
  assert.equal(normalizeProductCategory('busi'), 'Busi');
  assert.equal(normalizeProductCategory('jasa servis'), 'Jasa Servis');
  assert.equal(isServiceCategory('Jasa Servis'), true);
  assert.equal(isServiceCategory('Consumable Servis'), false);

  // Empty catalog starts each category at its range minimum
  assert.equal(getNextProductId('Oli', []), 'PRD001');
  assert.equal(getNextProductId('Busi', []), 'PRD025');
  assert.equal(getNextProductId('Sparepart', []), 'PRD050');
  assert.equal(getNextProductId('Jasa Servis', []), 'PRD100');
  assert.equal(getNextProductId('Consumable Servis', []), 'PRD250');
  assert.equal(getNextProductId('Consumables servis', []), 'PRD250');

  // Continues sequentially from highest ID inside each range
  const existing: ProductRow[] = [
    ['PRD001', 'Oli A', 40000, 55000, 5, 'Oli'],
    ['PRD004', 'Oli B', 45000, 60000, 3, 'Oli'],
    ['PRD025', 'Busi A', 18000, 28000, 10, 'Busi'],
    ['PRD052', 'Kampas', 30000, 45000, 8, 'Sparepart'],
    ['JSA001', 'Servis Legacy', 0, 35000, 0, 'Jasa Servis'],
    ['PRD101', 'Servis CVT', 0, 50000, 0, 'Jasa Servis'],
    ['PRD250', 'Carb Cleaner', 20000, 30000, 4, 'Consumables servis'],
    ['PRD251', 'Brake Cleaner', 22000, 32000, 0, 'Consumable Servis'],
  ];

  assert.equal(getNextProductId('Oli', existing), 'PRD005');
  assert.equal(getNextProductId('Busi', existing), 'PRD026');
  assert.equal(getNextProductId('Sparepart', existing), 'PRD053');
  assert.equal(getNextProductId('Jasa Servis', existing), 'PRD102');
  assert.equal(getNextProductId('Consumable Servis', existing), 'PRD252');

  // Ceiling + gap reuse + full range check
  const almostFullOli: ProductRow[] = Array.from({ length: 24 }, (_, idx) => {
    const n = idx + 1;
    return [
      `PRD${String(n).padStart(3, '0')}`,
      `Oli ${n}`,
      40000,
      55000,
      1,
      'Oli',
    ] as ProductRow;
  }).filter((row) => row[0] !== 'PRD010');
  assert.equal(getNextProductId('Oli', almostFullOli), 'PRD010');

  const fullOli: ProductRow[] = Array.from({ length: 24 }, (_, idx) => [
    `PRD${String(idx + 1).padStart(3, '0')}`,
    `Oli ${idx + 1}`,
    40000,
    55000,
    1,
    'Oli',
  ]);
  assert.equal(getNextProductId('Oli', fullOli), null);

  // Jasa Servis runs continuously from PRD100 to PRD249, while Consumable Servis is open-ended PRD250+
  const fiftyServices: ProductRow[] = Array.from({ length: 50 }, (_, idx) => [
    `PRD${String(100 + idx).padStart(3, '0')}`,
    `Servis ${idx + 1}`,
    0,
    35000,
    0,
    'Jasa Servis',
  ]);
  assert.equal(getNextProductId('Jasa Servis', fiftyServices), 'PRD150');
  assert.equal(
    getNextProductId('Jasa Servis', [
      ...fiftyServices,
      ['PRD150', 'Servis 51', 0, 40000, 0, 'Jasa Servis'],
      ['PRD248', 'Servis 149', 0, 45000, 0, 'Jasa Servis'],
    ]),
    'PRD249'
  );
  const fullServices: ProductRow[] = Array.from({ length: 150 }, (_, idx) => [
    `PRD${String(100 + idx).padStart(3, '0')}`,
    `Servis ${idx + 1}`,
    0,
    35000,
    0,
    'Jasa Servis',
  ]);
  assert.equal(getNextProductId('Jasa Servis', fullServices), null);
  assert.equal(
    getNextProductId('Consumable Servis', [
      ...fullServices,
      ['PRD999', 'Carb Cleaner Bulk', 20000, 35000, 3, 'Consumable Servis'],
    ]),
    'PRD1000'
  );

  // Consumable Servis behaves as physical stocked product in analytics & cart
  const analytics = computeInventoryAnalytics(existing);
  const consumableCat = analytics.categories.find((c) => c.name === 'Consumable Servis');
  assert.ok(consumableCat);
  assert.equal(consumableCat.skuCount, 2);
  assert.equal(consumableCat.totalUnits, 4);

  const outOfStockConsumable = addCartItem([], existing[7]);
  assert.ok(outOfStockConsumable.error);
});

test('motor type formatting, Jasa Servis matching, and cart remapping handle Matic/Bebek vs Kopling', () => {
  assert.equal(formatMotorWithType('Vario 150', 'Matic/Bebek'), 'Vario 150 (Matic/Bebek)');
  assert.equal(
    formatMotorWithType('CB150R (Matic/Bebek)', 'Kopling'),
    'CB150R (Kopling)'
  );
  assert.equal(
    extractMotorType({ motor: 'CB150R (Kopling)', tipeMotor: undefined }),
    'Kopling'
  );
  assert.equal(
    extractMotorType({ motor: 'Beat', tipeMotor: 'Matic/Bebek' }),
    'Matic/Bebek'
  );

  assert.equal(
    formatServiceNameWithMotorType('Servis Ringan', 'Kopling'),
    'Servis Ringan (Kopling)'
  );
  assert.equal(
    formatServiceNameWithMotorType('Servis Ringan (Kopling)', 'Matic/Bebek'),
    'Servis Ringan (Matic/Bebek)'
  );
  assert.equal(
    formatServiceNameWithMotorType('Servis Ringan (Kopling)', 'Umum'),
    'Servis Ringan'
  );
  assert.equal(getServiceBaseName('Servis Ringan (Kopling)'), 'Servis Ringan');
  assert.equal(extractServiceMotorType('Servis Ringan (Kopling)'), 'Kopling');
  assert.equal(extractServiceMotorType('Servis Ringan (Matic/Bebek)'), 'Matic/Bebek');
  assert.equal(extractServiceMotorType('Tambal Ban'), 'Umum');

  const catalog: ProductRow[] = [
    ['PRD001', 'Oli MPX2', 42000, 55000, 5, 'Oli'],
    ['PRD100', 'Servis Ringan (Matic/Bebek)', 0, 45000, 0, 'Jasa Servis'],
    ['PRD101', 'Servis Ringan (Kopling)', 0, 60000, 0, 'Jasa Servis'],
    ['PRD102', 'Tambal Ban', 0, 20000, 0, 'Jasa Servis'],
  ];

  // Matic/Bebek sees Matic/Bebek + Umum + physical items, hides Kopling
  assert.equal(isServiceMatchingMotorType(catalog[0], 'Matic/Bebek'), true);
  assert.equal(isServiceMatchingMotorType(catalog[1], 'Matic/Bebek'), true);
  assert.equal(isServiceMatchingMotorType(catalog[2], 'Matic/Bebek'), false);
  assert.equal(isServiceMatchingMotorType(catalog[3], 'Matic/Bebek'), true);

  // Kopling sees Kopling + Umum + physical items, hides Matic/Bebek
  assert.equal(isServiceMatchingMotorType(catalog[1], 'Kopling'), false);
  assert.equal(isServiceMatchingMotorType(catalog[2], 'Kopling'), true);
  assert.equal(isServiceMatchingMotorType(catalog[3], 'Kopling'), true);

  // Remapping cart when switching from Matic/Bebek -> Kopling swaps PRD100 -> PRD101
  const initialCart = [
    { id: 'PRD001', nama: 'Oli MPX2', harga: 55000, qty: 1, subtotal: 55000 },
    { id: 'PRD100', nama: 'Servis Ringan (Matic/Bebek)', harga: 45000, qty: 1, subtotal: 45000 },
    { id: 'PRD102', nama: 'Tambal Ban', harga: 20000, qty: 1, subtotal: 20000 },
  ];
  const remapped = remapCartServicesForMotorType(initialCart, catalog, 'Kopling');
  assert.equal(remapped.swappedCount, 1);
  assert.equal(remapped.unmatchedCount, 0);
  assert.equal(remapped.nextCart[1].id, 'PRD101');
  assert.equal(remapped.nextCart[1].harga, 60000);
  assert.equal(remapped.nextCart[2].id, 'PRD102');
});

test('sortProductsByCategoryOrder and analytics sort Oli -> Busi -> Jasa Servis -> Sparepart -> Consumable Servis', () => {
  const unsorted: ProductRow[] = [
    ['PRD150', 'Carb Cleaner', 20000, 32000, 5, 'Consumables servis'],
    ['PRD051', 'Kampas Rem', 35000, 50000, 8, 'Sparepart'],
    ['PRD100', 'Servis Ringan (Matic/Bebek)', 0, 45000, 0, 'Jasa Servis'],
    ['PRD025', 'Busi NGK', 18000, 28000, 12, 'Busi'],
    ['PRD002', 'Oli SPX2', 50000, 65000, 4, 'Oli'],
    ['PRD001', 'Oli MPX2', 42000, 55000, 10, 'Oli'],
  ];

  const sorted = sortProductsByCategoryOrder(unsorted);
  assert.deepEqual(
    sorted.map((r) => r[0]),
    ['PRD001', 'PRD002', 'PRD025', 'PRD100', 'PRD051', 'PRD150']
  );

  const analytics = computeInventoryAnalytics(unsorted);
  assert.deepEqual(
    analytics.categories.map((c) => c.name),
    ['Oli', 'Busi', 'Jasa Servis', 'Sparepart', 'Consumable Servis']
  );
});

test('direct-sale Etalase helpers exclude Jasa Servis, preserve category order, and classify non-WO IDs', async () => {
  const { getDirectSaleProducts, isDirectSaleWoId, isDirectSaleWorkOrder } = await import('./business');

  assert.equal(isDirectSaleWoId(''), true);
  assert.equal(isDirectSaleWoId('-'), true);
  assert.equal(isDirectSaleWoId('NON-WO'), true);
  assert.equal(isDirectSaleWoId('ETALASE'), true);
  assert.equal(isDirectSaleWoId('ETALASE-ABC123'), true);
  assert.equal(isDirectSaleWoId('ETL-001'), true);
  assert.equal(isDirectSaleWoId('WO-001'), false);

  // Strict extractWoNumber does not misclassify Etalase IDs as manual WO numbers
  assert.equal(extractWoNumber('ETALASE-01'), null);
  assert.equal(extractWoNumber('ETL-005'), null);

  assert.equal(
    isDirectSaleWorkOrder({
      idWO: 'WO-050',
      tgl: '2026-12-07',
      nama: 'Budi',
      nopol: 'ETALASE',
      motor: 'Pembelian Etalase (Matic/Bebek)',
      keluhan: 'Pembelian etalase (tanpa WO)',
      penerima: 'Kira',
    }),
    true
  );
  assert.equal(
    isDirectSaleWorkOrder({
      idWO: 'WO-001',
      tgl: '2026-12-07',
      nama: 'Siti',
      nopol: 'L 1234 AB',
      motor: 'Beat (Matic/Bebek)',
      keluhan: 'Servis rutin',
      penerima: 'Dila',
    }),
    false
  );

  const mixed: ProductRow[] = [
    ['PRD150', 'Carb Cleaner', 20000, 32000, 5, 'Consumable Servis'],
    ['PRD100', 'Servis Ringan (Matic/Bebek)', 0, 45000, 0, 'Jasa Servis'],
    ['PRD051', 'Kampas Rem', 35000, 50000, 8, 'Sparepart'],
    ['PRD025', 'Busi NGK', 18000, 28000, 12, 'Busi'],
    ['PRD001', 'Oli MPX2', 42000, 55000, 10, 'Oli'],
  ];

  const etalaseCatalog = getDirectSaleProducts(mixed);
  assert.deepEqual(
    etalaseCatalog.map((r) => r[0]),
    ['PRD001', 'PRD025', 'PRD051', 'PRD150']
  );
});

test('computeCategoryBreakdown and extractInlineDailyBreakdown calculate Jasa total and Sparepart profit', () => {
  const catalog: ProductRow[] = [
    ['PRD001', 'Oli MPX2', 42000, 55000, 10, 'Oli'],
    ['PRD025', 'Busi NGK', 18000, 28000, 10, 'Busi'],
    ['PRD051', 'Kampas Rem', 35000, 50000, 5, 'Sparepart'],
    ['PRD100', 'Servis Ringan (Matic/Bebek)', 0, 45000, 0, 'Jasa Servis'],
    ['PRD250', 'Carb Cleaner', 20000, 32000, 5, 'Consumable Servis'],
  ];

  const topProducts = [
    { id: 'PRD100', name: 'Servis Ringan (Matic/Bebek)', qty: 3, revenue: 135000, grossProfit: 135000 },
    { id: 'PRD051', name: 'Kampas Rem', category: 'Sparepart', qty: 2, revenue: 100000, grossProfit: 30000 },
    { id: 'PRD001', name: 'Oli MPX2', category: 'Oli', qty: 2, revenue: 110000, grossProfit: 26000 },
    { id: 'PRD250', name: 'Carb Cleaner', category: 'Consumable Servis', qty: 1, revenue: 32000, grossProfit: 12000 },
  ];

  const breakdown = computeCategoryBreakdown(topProducts, catalog);
  assert.equal(breakdown.serviceRevenue, 135000);
  assert.equal(breakdown.serviceQty, 3);
  assert.equal(breakdown.sparepartProfit, 30000);
  assert.equal(breakdown.sparepartQty, 2);
  assert.equal(breakdown.goodsProfit, 68000);

  const singleDayReport = {
    version: 2,
    today: '2026-12-08',
    range: { start: '2026-12-08', end: '2026-12-08' },
    summary: {
      revenue: 377000,
      grossProfit: 203000,
      costOfGoods: 174000,
      transactions: 2,
      itemsSold: 8,
      avgTransaction: 188500,
      purchases: 0,
      purchaseCount: 0,
      operatingExpenses: 0,
      netProfit: 203000,
      cash: 377000,
      qris: 0,
      previousRevenue: 0,
      estimatedCostItems: 0,
    },
    daily: [
      {
        date: '2026-12-08',
        revenue: 377000,
        grossProfit: 203000,
        purchases: 0,
        expenses: 0,
        transactions: 2,
      },
      {
        date: '2026-12-07',
        revenue: 0,
        grossProfit: 0,
        purchases: 0,
        expenses: 0,
        transactions: 0,
      },
    ],
    transactions: [],
    topProducts,
    purchases: [],
    expenses: [],
    stock: { value: 0, retailValue: 0, productCount: 5, low: [] },
    workOrders: { pendingAll: 0, completed: 2, total: 2 },
  };

  const inline = extractInlineDailyBreakdown(singleDayReport, catalog);
  assert.equal(inline['2026-12-08'].serviceRevenue, 135000);
  assert.equal(inline['2026-12-08'].sparepartProfit, 30000);
  assert.equal(inline['2026-12-08'].goodsProfit, 68000);
  assert.equal(inline['2026-12-07'].serviceRevenue, 0);
});

test('normalizeWoId and getUsedWoNumbers preserve non-sequential WO numbers', () => {
  assert.equal(normalizeWoId('4'), 'WO-004');
  assert.equal(normalizeWoId('wo-4'), 'WO-004');
  assert.equal(normalizeWoId('WO 004'), 'WO-004');
  assert.equal(normalizeWoId('WO-002'), 'WO-002');
  assert.equal(normalizeWoId('ETALASE-123'), 'ETALASE-123');
  assert.equal(normalizeWoId('-'), '-');

  const used = getUsedWoNumbers([
    {
      idWO: 'WO-001',
      tgl: '2026-12-08',
      nama: 'A',
      nopol: 'L 1 AA',
      motor: 'Beat',
      keluhan: '',
      penerima: 'Kira',
      status: 'Proses',
    },
    {
      idWO: 'WO-004',
      tgl: '2026-12-08',
      nama: 'D',
      nopol: 'L 4 DD',
      motor: 'Vario',
      keluhan: '',
      penerima: 'Akmal',
      status: 'Selesai',
    },
  ]);

  assert.equal(used.has(1), true);
  assert.equal(used.has(2), false);
  assert.equal(used.has(3), false);
  assert.equal(used.has(4), true);
});

test('purchase log helpers compute ranges, filter rows, and summarize totals', () => {
  assert.deepEqual(computePurchasePresetRange('30d', '2026-12-09'), {
    start: '2026-11-10',
    end: '2026-12-09',
  });
  assert.deepEqual(computePurchasePresetRange('month', '2026-12-09'), {
    start: '2026-12-01',
    end: '2026-12-09',
  });
  assert.deepEqual(computePurchasePresetRange('year', '2026-12-09'), {
    start: '2025-12-09',
    end: '2026-12-09',
  });

  const samplePurchases: PurchaseRow[] = [
    {
      date: '2026-12-08',
      product: 'Oli MPX2 0.8L',
      qty: 6,
      total: 240000,
      supplier: 'Toko Jaya Motor',
      staff: 'Dila',
      method: 'Pakai uang sendiri',
      unitCost: 40000,
      salePrice: 55000,
      productSource: 'Produk katalog',
    },
    {
      date: '2026-12-09',
      product: 'Busi NGK CPR9EA',
      qty: 10,
      total: 180000,
      supplier: 'Astra Part',
      staff: 'Kira',
      method: 'Cash pakai uang kaleng',
      unitCost: 18000,
      salePrice: 28000,
      productSource: 'Produk baru',
    },
  ];

  const byMethod = filterPurchases(samplePurchases, 'Cash pakai uang kaleng', '');
  assert.equal(byMethod.length, 1);
  assert.equal(byMethod[0].product, 'Busi NGK CPR9EA');

  const bySearch = filterPurchases(samplePurchases, 'all', 'jaya');
  assert.equal(bySearch.length, 1);
  assert.equal(bySearch[0].staff, 'Dila');

  const summary = summarizePurchases(samplePurchases);
  assert.deepEqual(summary, {
    count: 2,
    totalSpend: 420000,
    totalQty: 16,
    ownMoneyTotal: 240000,
    canMoneyTotal: 180000,
  });
});
