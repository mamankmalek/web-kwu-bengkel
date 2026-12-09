import type {
  CartItem,
  InventoryStatusFilter,
  MotorType,
  ProductRow,
  PurchasePeriodPreset,
  PurchaseRow,
  ReportCategoryBreakdown,
  ReportData,
  ReportPreset,
  TopProductRow,
  WorkOrder,
  WoFilterStatus,
} from '../types/lbmm';
import { addDays, validDay } from './format';

export const PRODUCT_CATEGORIES = [
  'Oli',
  'Busi',
  'Jasa Servis',
  'Sparepart',
  'Consumable Servis',
] as const;

export type ProductCategory = (typeof PRODUCT_CATEGORIES)[number];

export const PHYSICAL_PRODUCT_CATEGORIES: readonly ProductCategory[] = [
  'Oli',
  'Busi',
  'Sparepart',
  'Consumable Servis',
];

export interface ProductIdRange {
  min: number;
  max: number | null;
}

export const PRODUCT_ID_RANGES: Record<ProductCategory, ProductIdRange[]> = {
  Oli: [{ min: 1, max: 24 }],
  Busi: [{ min: 25, max: 49 }],
  Sparepart: [{ min: 50, max: 99 }],
  'Jasa Servis': [{ min: 100, max: 249 }],
  'Consumable Servis': [{ min: 250, max: null }],
};

export const WORKSHOP_PENERIMA_LIST = ['Dila', 'Kira', 'Mamad', 'Febri', 'Akmal'] as const;
export const ETALASE_DEFAULT_PENERIMA = 'Kira';

export function normalizeProductCategory(raw: unknown): string {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return 'Lainnya';
  const lower = trimmed.toLowerCase().replace(/\s+/g, ' ');
  if (lower === 'oli') return 'Oli';
  if (lower === 'busi') return 'Busi';
  if (lower === 'sparepart' || lower === 'spare part' || lower === 'spareparts') {
    return 'Sparepart';
  }
  if (lower === 'jasa servis' || lower === 'jasa') return 'Jasa Servis';
  if (lower === 'consumable servis' || lower === 'consumables servis') {
    return 'Consumable Servis';
  }
  return trimmed;
}

export function isServiceCategory(raw: unknown): boolean {
  return normalizeProductCategory(raw) === 'Jasa Servis';
}

export function isDirectSaleWoId(idWO: unknown): boolean {
  const clean = String(idWO ?? '').trim().toUpperCase();
  return (
    !clean ||
    clean === '-' ||
    clean === 'NON-WO' ||
    clean === 'ETALASE' ||
    clean.startsWith('ETL-') ||
    clean.startsWith('ETALASE-')
  );
}

export function isDirectSaleWorkOrder(
  wo: Partial<WorkOrder> | null | undefined
): boolean {
  if (!wo) return false;
  if (isDirectSaleWoId(wo.idWO)) return true;
  const nopol = String(wo.nopol ?? '').trim().toUpperCase();
  const motor = String(wo.motor ?? '').trim().toLowerCase();
  const keluhan = String(wo.keluhan ?? '').trim().toLowerCase();
  const penerima = String(wo.penerima ?? '').trim().toLowerCase();
  return (
    nopol === 'ETALASE' ||
    motor.startsWith('pembelian etalase') ||
    keluhan.startsWith('pembelian etalase') ||
    penerima === 'etalase'
  );
}

export function getDirectSaleProducts(products: ProductRow[]): ProductRow[] {
  return sortProductsByCategoryOrder(products.filter((p) => !isServiceCategory(p[5])));
}

export function getCategorySortIndex(raw: unknown): number {
  const normalized = normalizeProductCategory(raw) as ProductCategory;
  const idx = PRODUCT_CATEGORIES.indexOf(normalized);
  return idx === -1 ? PRODUCT_CATEGORIES.length : idx;
}

export function sortProductsByCategoryOrder(products: ProductRow[]): ProductRow[] {
  return [...products].sort((a, b) => {
    const catDiff = getCategorySortIndex(a[5]) - getCategorySortIndex(b[5]);
    if (catDiff !== 0) return catDiff;
    const catNameDiff = normalizeProductCategory(a[5]).localeCompare(
      normalizeProductCategory(b[5]),
      'id-ID'
    );
    if (catNameDiff !== 0) return catNameDiff;

    const idA = extractProductIdNumber(a[0]);
    const idB = extractProductIdNumber(b[0]);
    if (idA !== null && idB !== null && idA !== idB) return idA - idB;
    if (idA !== null && idB === null) return -1;
    if (idA === null && idB !== null) return 1;
    return String(a[0] || '').localeCompare(String(b[0] || ''), 'id-ID');
  });
}

export function formatProductId(num: number): string {
  return `PRD${String(Math.max(1, Math.trunc(num))).padStart(3, '0')}`;
}

export function extractProductIdNumber(id: unknown): number | null {
  const match = String(id ?? '')
    .trim()
    .toUpperCase()
    .match(/^PRD0*(\d+)$/);
  if (!match) return null;
  const num = Number.parseInt(match[1], 10);
  return Number.isInteger(num) && num > 0 ? num : null;
}

export function getProductIdRanges(category: unknown): ProductIdRange[] {
  const normalized = normalizeProductCategory(category) as ProductCategory;
  return PRODUCT_ID_RANGES[normalized] ?? [];
}

export function getProductIdRange(category: unknown): ProductIdRange | null {
  const ranges = getProductIdRanges(category);
  return ranges[0] ?? null;
}

export function formatProductIdRangesLabel(category: unknown): string {
  return getProductIdRanges(category)
    .map((r) =>
      r.max === null
        ? `${formatProductId(r.min)} ke atas`
        : `${formatProductId(r.min)}–${formatProductId(r.max)}`
    )
    .join(', ');
}

export function getNextProductId(category: unknown, products: ProductRow[]): string | null {
  const ranges = getProductIdRanges(category);
  if (!ranges.length) return null;

  const usedNumbers = new Set<number>();
  for (const row of products) {
    const num = extractProductIdNumber(row[0]);
    if (num !== null) usedNumbers.add(num);
  }

  for (const range of ranges) {
    let maxUsed = range.min - 1;
    for (const num of usedNumbers) {
      if (num >= range.min && (range.max === null || num <= range.max) && num > maxUsed) {
        maxUsed = num;
      }
    }
    if (range.max === null || maxUsed + 1 <= range.max) {
      return formatProductId(maxUsed + 1);
    }
  }

  for (const range of ranges) {
    if (range.max === null) continue;
    for (let candidate = range.min; candidate <= range.max; candidate++) {
      if (!usedNumbers.has(candidate)) {
        return formatProductId(candidate);
      }
    }
  }

  return null;
}

export const MOTOR_TYPES: readonly MotorType[] = ['Matic/Bebek', 'Kopling'];

export function normalizeMotorType(raw: unknown): MotorType | null {
  const clean = String(raw ?? '')
    .trim()
    .toLowerCase();
  if (!clean) return null;
  if (/\bkopling\b/.test(clean) || /\bsport\b/.test(clean)) return 'Kopling';
  if (/\bmatic\b/.test(clean) || /\bbebek\b/.test(clean)) return 'Matic/Bebek';
  return null;
}

export function extractMotorType(
  source: Pick<WorkOrder, 'motor' | 'tipeMotor'> | string | null | undefined
): MotorType | null {
  if (!source) return null;
  if (typeof source === 'string') return normalizeMotorType(source);
  return normalizeMotorType(source.tipeMotor) || normalizeMotorType(source.motor);
}

export function stripMotorTypeTag(raw: unknown): string {
  return String(raw ?? '')
    .replace(/\s*\((?:matic\/bebek|matic|bebek|kopling)\)\s*$/i, '')
    .trim();
}

export function formatMotorWithType(motor: string, tipeMotor: MotorType): string {
  const base = stripMotorTypeTag(motor);
  if (!base) return `(${tipeMotor})`;
  return `${base} (${tipeMotor})`;
}

export function extractServiceMotorType(productName: unknown): MotorType | 'Umum' {
  return normalizeMotorType(productName) || 'Umum';
}

export function getServiceBaseName(productName: unknown): string {
  return stripMotorTypeTag(productName);
}

export function formatServiceNameWithMotorType(
  name: string,
  motorType: MotorType | 'Umum'
): string {
  const base = stripMotorTypeTag(name);
  if (!base) return '';
  if (motorType === 'Umum') return base;
  return `${base} (${motorType})`;
}

export function isServiceMatchingMotorType(
  product: ProductRow,
  motorType: MotorType | null
): boolean {
  if (!isServiceCategory(product[5]) || !motorType) return true;
  const svcType = extractServiceMotorType(product[1]);
  return svcType === 'Umum' || svcType === motorType;
}

export function remapCartServicesForMotorType(
  cart: CartItem[],
  products: ProductRow[],
  nextMotorType: MotorType
): { nextCart: CartItem[]; swappedCount: number; unmatchedCount: number } {
  let swappedCount = 0;
  let unmatchedCount = 0;

  const nextCart = cart.map((item) => {
    const currentProd = products.find((p) => String(p[0]) === String(item.id));
    const isSvc = currentProd
      ? isServiceCategory(currentProd[5])
      : extractServiceMotorType(item.nama) !== 'Umum';
    if (!isSvc) return item;

    const currentSvcType = extractServiceMotorType(item.nama);
    if (currentSvcType === 'Umum' || currentSvcType === nextMotorType) return item;

    const baseName = getServiceBaseName(item.nama).toLowerCase();
    const counterpart = products.find(
      (p) =>
        isServiceCategory(p[5]) &&
        extractServiceMotorType(p[1]) === nextMotorType &&
        getServiceBaseName(p[1]).toLowerCase() === baseName
    );
    if (!counterpart) {
      unmatchedCount++;
      return item;
    }

    const nextPrice = Number(counterpart[3]) || 0;
    swappedCount++;
    return {
      ...item,
      id: String(counterpart[0]),
      nama: String(counterpart[1]),
      harga: nextPrice,
      subtotal: nextPrice * item.qty,
    };
  });

  return { nextCart, swappedCount, unmatchedCount };
}

export function addCartItem(
  cart: CartItem[],
  product: ProductRow
): { nextCart: CartItem[]; error?: string } {
  const [id, nama, , rawPrice, rawStock, category] = product;
  const price = Number(rawPrice) || 0;
  const stock = Number(rawStock) || 0;
  const existing = cart.find((item) => String(item.id) === String(id));

  if (!isServiceCategory(category) && (existing?.qty || 0) >= stock) {
    return { nextCart: cart, error: 'Jumlah melebihi stok yang tersedia.' };
  }

  if (existing) {
    const nextCart = cart.map((item) =>
      String(item.id) === String(id)
        ? { ...item, qty: item.qty + 1, subtotal: (item.qty + 1) * item.harga }
        : item
    );
    return { nextCart };
  }

  return {
    nextCart: [
      ...cart,
      { id: String(id), nama: String(nama), harga: price, qty: 1, subtotal: price },
    ],
  };
}

export function updateCartItemQty(
  cart: CartItem[],
  index: number,
  delta: number,
  products: ProductRow[]
): { nextCart: CartItem[]; error?: string } {
  const target = cart[index];
  if (!target) return { nextCart: cart };

  if (delta > 0) {
    const prod = products.find((row) => String(row[0]) === String(target.id));
    if (!prod) return { nextCart: cart };
    return addCartItem(cart, prod);
  }

  const nextQty = target.qty + delta;
  if (nextQty <= 0) {
    return { nextCart: cart.filter((_, i) => i !== index) };
  }

  return {
    nextCart: cart.map((item, i) =>
      i === index ? { ...item, qty: nextQty, subtotal: nextQty * item.harga } : item
    ),
  };
}

export function computeCartSummary(cart: CartItem[]): { total: number; totalQty: number } {
  return cart.reduce(
    (acc, item) => ({
      total: acc.total + Number(item.subtotal || 0),
      totalQty: acc.totalQty + Number(item.qty || 0),
    }),
    { total: 0, totalQty: 0 }
  );
}

export function calcPurchaseTotal(qtyValue: string, costValue: string): string {
  const qty = Number(qtyValue);
  const cost = Number(costValue);
  if (costValue !== '' && qty > 0 && Number.isFinite(cost) && cost >= 0) {
    return String(Math.round(qty * cost));
  }
  return '';
}

export function calcPurchaseUnitCost(qtyValue: string, totalValue: string): string {
  const qty = Number(qtyValue);
  const total = Number(totalValue);
  if (totalValue !== '' && qty > 0 && Number.isFinite(total) && total >= 0) {
    return String(total / qty);
  }
  return '';
}

export function computePresetRange(
  preset: Exclude<ReportPreset, 'custom'>,
  serverToday: string
): { start: string; end: string } {
  let end = serverToday;
  let start = end.slice(0, 7) + '-01';

  if (preset === 'today') {
    start = end;
  } else if (preset === 'week') {
    start = addDays(end, -6);
  } else if (preset === 'last-month') {
    end = addDays(end.slice(0, 7) + '-01', -1);
    start = end.slice(0, 7) + '-01';
  }
  return { start, end };
}

export function computePurchasePresetRange(
  preset: Exclude<PurchasePeriodPreset, 'custom'>,
  serverToday: string
): { start: string; end: string } {
  const end = serverToday;
  if (preset === 'month') {
    return { start: end.slice(0, 7) + '-01', end };
  }
  if (preset === '90d') {
    return { start: addDays(end, -89), end };
  }
  if (preset === 'year') {
    return { start: addDays(end, -365), end };
  }
  return { start: addDays(end, -29), end };
}

export function filterPurchases(
  rows: PurchaseRow[],
  methodFilter: string,
  query: string
): PurchaseRow[] {
  const term = String(query || '').trim().toLowerCase();
  return rows.filter((row) => {
    if (methodFilter !== 'all' && String(row.method || '') !== methodFilter) {
      return false;
    }
    if (!term) return true;
    return [row.product, row.supplier, row.staff, row.method, row.productSource, row.date]
      .some((v) => String(v || '').toLowerCase().includes(term));
  });
}

export function summarizePurchases(rows: PurchaseRow[]): {
  count: number;
  totalSpend: number;
  totalQty: number;
  ownMoneyTotal: number;
  canMoneyTotal: number;
} {
  return rows.reduce(
    (acc, row) => {
      const total = Number(row.total) || 0;
      const qty = Number(row.qty) || 0;
      acc.count += 1;
      acc.totalSpend += total;
      acc.totalQty += qty;
      if (row.method === 'Pakai uang sendiri') acc.ownMoneyTotal += total;
      else if (row.method === 'Cash pakai uang kaleng') acc.canMoneyTotal += total;
      return acc;
    },
    {
      count: 0,
      totalSpend: 0,
      totalQty: 0,
      ownMoneyTotal: 0,
      canMoneyTotal: 0,
    }
  );
}

export function filterWorkOrders(
  rows: WorkOrder[],
  filter: WoFilterStatus,
  query: string
): WorkOrder[] {
  const normalize = (v: unknown) =>
    String(v ?? '')
      .toLocaleLowerCase('id-ID')
      .replace(/\s+/g, '');
  const term = normalize(query);

  return rows.filter((w) => {
    const matchesStatus =
      filter === 'all' ||
      (filter === 'done' ? w.status === 'Selesai' : w.status !== 'Selesai');
    if (!matchesStatus) return false;
    if (!term) return true;
    return [w.idWO, w.nama, w.nopol, w.motor, w.keluhan, w.penerima].some((v) =>
      normalize(v).includes(term)
    );
  });
}

export function getProductStatus(product: ProductRow): Exclude<InventoryStatusFilter, 'all'> {
  const stock = Number(product[4]) || 0;
  if (isServiceCategory(product[5])) return 'service';
  if (stock <= 0) return 'empty';
  if (stock <= 5) return 'low';
  return 'safe';
}

export interface InventoryAnalytics {
  totalSku: number;
  physicalSku: number;
  serviceSku: number;
  safeCount: number;
  lowCount: number;
  emptyCount: number;
  totalUnits: number;
  totalModalValue: number;
  totalRetailValue: number;
  potentialMargin: number;
  categories: {
    name: string;
    skuCount: number;
    totalUnits: number;
    modalValue: number;
    retailValue: number;
    lowOrEmpty: number;
  }[];
  watchlist: {
    id: string;
    name: string;
    category: string;
    stock: number;
    status: Exclude<InventoryStatusFilter, 'all'>;
    modal: number;
    jual: number;
  }[];
}

export function computeInventoryAnalytics(products: ProductRow[]): InventoryAnalytics {
  let safeCount = 0;
  let lowCount = 0;
  let emptyCount = 0;
  let serviceSku = 0;
  let totalUnits = 0;
  let totalModalValue = 0;
  let totalRetailValue = 0;

  const categoryMap = new Map<
    string,
    {
      name: string;
      skuCount: number;
      totalUnits: number;
      modalValue: number;
      retailValue: number;
      lowOrEmpty: number;
    }
  >();

  const watchlist: InventoryAnalytics['watchlist'] = [];

  for (const row of products) {
    const id = String(row[0] || '');
    const name = String(row[1] || '');
    const modal = Number(row[2]) || 0;
    const jual = Number(row[3]) || 0;
    const stock = Number(row[4]) || 0;
    const category = normalizeProductCategory(row[5]);
    const status = getProductStatus(row);

    if (status === 'service') serviceSku++;
    else if (status === 'empty') emptyCount++;
    else if (status === 'low') lowCount++;
    else safeCount++;

    if (status !== 'service') {
      totalUnits += Math.max(0, stock);
      totalModalValue += Math.max(0, stock) * modal;
      totalRetailValue += Math.max(0, stock) * jual;
      watchlist.push({ id, name, category, stock, status, modal, jual });
    }

    const catEntry = categoryMap.get(category) || {
      name: category,
      skuCount: 0,
      totalUnits: 0,
      modalValue: 0,
      retailValue: 0,
      lowOrEmpty: 0,
    };
    catEntry.skuCount++;
    if (status !== 'service') {
      catEntry.totalUnits += Math.max(0, stock);
      catEntry.modalValue += Math.max(0, stock) * modal;
      catEntry.retailValue += Math.max(0, stock) * jual;
      if (status === 'low' || status === 'empty') catEntry.lowOrEmpty++;
    }
    categoryMap.set(category, catEntry);
  }

  watchlist.sort((a, b) => a.stock - b.stock || a.name.localeCompare(b.name, 'id-ID'));

  return {
    totalSku: products.length,
    physicalSku: products.length - serviceSku,
    serviceSku,
    safeCount,
    lowCount,
    emptyCount,
    totalUnits,
    totalModalValue,
    totalRetailValue,
    potentialMargin: Math.max(0, totalRetailValue - totalModalValue),
    categories: [...categoryMap.values()].sort(
      (a, b) =>
        getCategorySortIndex(a.name) - getCategorySortIndex(b.name) ||
        b.skuCount - a.skuCount ||
        a.name.localeCompare(b.name, 'id-ID')
    ),
    watchlist,
  };
}

export function validateReportData(data: unknown): ReportData {
  const d = data as ReportData | null;
  const requiredNumbers = [
    'revenue',
    'grossProfit',
    'costOfGoods',
    'transactions',
    'itemsSold',
    'avgTransaction',
    'purchases',
    'purchaseCount',
    'operatingExpenses',
    'netProfit',
    'cash',
    'qris',
    'previousRevenue',
    'estimatedCostItems',
  ] as const;

  if (
    !d ||
    d.version !== 2 ||
    !validDay(d.today) ||
    !d.summary ||
    !d.range ||
    !validDay(d.range.start) ||
    !validDay(d.range.end) ||
    requiredNumbers.some((key) => !Number.isFinite(Number(d.summary[key]))) ||
    !Array.isArray(d.daily) ||
    !Array.isArray(d.transactions) ||
    !Array.isArray(d.topProducts) ||
    !Array.isArray(d.purchases) ||
    !Array.isArray(d.expenses) ||
    !d.stock ||
    !Array.isArray(d.stock.low) ||
    !d.workOrders
  ) {
    throw new Error('Laporan lengkap belum tersedia.');
  }
  return d;
}

export const MANUAL_WO_MIN = 1;
export const MANUAL_WO_MAX = 50;

export function formatManualWoId(num: number): string {
  const safe = Math.min(MANUAL_WO_MAX, Math.max(MANUAL_WO_MIN, Math.trunc(num)));
  return `WO-${String(safe).padStart(3, '0')}`;
}

export function extractWoNumber(idWO: string): number | null {
  const match = String(idWO || '')
    .trim()
    .match(/^(?:WO[-\s]*)?0*(\d+)$/i);
  if (!match) return null;
  const num = Number.parseInt(match[1], 10);
  if (!Number.isInteger(num) || num < MANUAL_WO_MIN || num > MANUAL_WO_MAX) {
    return null;
  }
  return num;
}

export function normalizeWoId(idWO: unknown): string {
  const clean = String(idWO ?? '').trim();
  if (!clean || clean === '-') return clean || '-';
  const num = extractWoNumber(clean);
  if (num !== null) return formatManualWoId(num);
  return clean.toUpperCase();
}

export function getUsedWoNumbers(rows: WorkOrder[]): Set<number> {
  const used = new Set<number>();
  for (const row of rows) {
    const num = extractWoNumber(row.idWO);
    if (num !== null) used.add(num);
  }
  return used;
}

export function emptyCategoryBreakdown(): ReportCategoryBreakdown {
  return {
    serviceRevenue: 0,
    serviceQty: 0,
    sparepartProfit: 0,
    sparepartRevenue: 0,
    sparepartQty: 0,
    goodsProfit: 0,
    goodsRevenue: 0,
    goodsQty: 0,
  };
}

export function resolveReportItemCategory(
  id: unknown,
  name: unknown,
  explicitCategory: unknown,
  productById: Map<string, ProductRow>
): string {
  const explicit = String(explicitCategory ?? '').trim();
  if (explicit && explicit !== '-') return normalizeProductCategory(explicit);

  const cleanId = String(id ?? '').trim();
  const matched = productById.get(cleanId);
  if (matched && matched[5]) return normalizeProductCategory(matched[5]);

  if (/^JSA/i.test(cleanId)) return 'Jasa Servis';
  const num = extractProductIdNumber(cleanId);
  if (num !== null) {
    if (num >= 1 && num <= 24) return 'Oli';
    if (num >= 25 && num <= 49) return 'Busi';
    if (num >= 50 && num <= 99) return 'Sparepart';
    if (num >= 100 && num <= 249) return 'Jasa Servis';
    if (num >= 250) return 'Consumable Servis';
  }

  const cleanName = String(name ?? '').trim();
  if (/\b(?:servis|service|jasa|tune\s*up)\b/i.test(cleanName)) {
    return 'Jasa Servis';
  }
  return 'Lainnya';
}

export function computeCategoryBreakdown(
  topProducts: TopProductRow[],
  products: ProductRow[]
): ReportCategoryBreakdown {
  const result = emptyCategoryBreakdown();
  const productById = new Map<string, ProductRow>();
  for (const p of products) {
    productById.set(String(p[0] || '').trim(), p);
  }

  for (const row of topProducts) {
    const qty = Number(row.qty) || 0;
    const revenue = Number(row.revenue) || 0;
    const matched = productById.get(String(row.id || '').trim());
    const fallbackModal = matched ? Number(matched[2]) || 0 : 0;
    const grossProfit = Number.isFinite(Number(row.grossProfit))
      ? Number(row.grossProfit)
      : revenue - fallbackModal * qty;
    const cat = resolveReportItemCategory(row.id, row.name, row.category, productById);

    if (isServiceCategory(cat)) {
      result.serviceRevenue += revenue;
      result.serviceQty += qty;
    } else {
      result.goodsRevenue += revenue;
      result.goodsProfit += grossProfit;
      result.goodsQty += qty;
      if (cat === 'Sparepart') {
        result.sparepartRevenue += revenue;
        result.sparepartProfit += grossProfit;
        result.sparepartQty += qty;
      }
    }
  }

  return result;
}

export function extractInlineDailyBreakdown(
  report: ReportData,
  products: ProductRow[]
): Record<string, ReportCategoryBreakdown> {
  const map: Record<string, ReportCategoryBreakdown> = {};
  const productById = new Map<string, ProductRow>();
  for (const p of products) {
    productById.set(String(p[0] || '').trim(), p);
  }

  // 1. Direct fields if backend provides per-day breakdown
  for (const d of report.daily) {
    if (Number.isFinite(d.serviceRevenue) && Number.isFinite(d.sparepartProfit)) {
      map[d.date] = {
        serviceRevenue: Number(d.serviceRevenue) || 0,
        serviceQty: Number(d.serviceQty) || 0,
        sparepartProfit: Number(d.sparepartProfit) || 0,
        sparepartRevenue: 0,
        sparepartQty: 0,
        goodsProfit: Number.isFinite(d.goodsProfit)
          ? Number(d.goodsProfit) || 0
          : Number(d.sparepartProfit) || 0,
        goodsRevenue: 0,
        goodsQty: 0,
      };
    } else if ((Number(d.transactions) || 0) === 0 && (Number(d.revenue) || 0) === 0) {
      map[d.date] = emptyCategoryBreakdown();
    }
  }

  // 2. If transactions include line items, aggregate per date directly
  const txWithItems = report.transactions.filter(
    (t) => Array.isArray(t.items) && t.items.length > 0
  );
  if (txWithItems.length > 0 && txWithItems.length === report.transactions.length) {
    for (const d of report.daily) {
      if (!map[d.date]) map[d.date] = emptyCategoryBreakdown();
    }
    for (const trx of txWithItems) {
      const bucket = map[trx.date] || emptyCategoryBreakdown();
      for (const item of trx.items || []) {
        const qty = Number(item.qty) || 0;
        const revenue = Number.isFinite(Number(item.subtotal))
          ? Number(item.subtotal)
          : Number.isFinite(Number(item.revenue))
          ? Number(item.revenue)
          : (Number(item.harga) || 0) * qty;
        const matched = productById.get(String(item.id || '').trim());
        const unitCost = Number.isFinite(Number(item.modal))
          ? Number(item.modal)
          : matched
          ? Number(matched[2]) || 0
          : 0;
        const grossProfit = Number.isFinite(Number(item.grossProfit))
          ? Number(item.grossProfit)
          : revenue - unitCost * qty;
        const cat = resolveReportItemCategory(
          item.id,
          item.nama || item.name,
          item.category || item.kategori,
          productById
        );

        if (isServiceCategory(cat)) {
          bucket.serviceRevenue += revenue;
          bucket.serviceQty += qty;
        } else {
          bucket.goodsRevenue += revenue;
          bucket.goodsProfit += grossProfit;
          bucket.goodsQty += qty;
          if (cat === 'Sparepart') {
            bucket.sparepartRevenue += revenue;
            bucket.sparepartProfit += grossProfit;
            bucket.sparepartQty += qty;
          }
        }
      }
      map[trx.date] = bucket;
    }
    return map;
  }

  // 3. Single active day optimization: overall topProducts equals that single day
  const activeDays = report.daily.filter(
    (d) => (Number(d.transactions) || 0) > 0 || (Number(d.revenue) || 0) > 0
  );
  if (activeDays.length === 1 && !map[activeDays[0].date]) {
    map[activeDays[0].date] = computeCategoryBreakdown(report.topProducts, products);
  }

  return map;
}


