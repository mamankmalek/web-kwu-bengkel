import React, { useMemo, useState } from 'react';
import {
  Edit3,
  ExternalLink,
  History,
  LayoutGrid,
  List,
  Package,
  Plus,
  RefreshCw,
  Search,
  ShoppingCart,
} from 'lucide-react';
import type {
  InventoryStatusFilter,
  ProductRow,
  PurchasePeriodPreset,
  PurchaseRow,
  TopProductRow,
  ViewMode,
} from '../types/lbmm';
import {
  filterPurchases,
  getProductStatus,
  normalizeProductCategory,
  sortProductsByCategoryOrder,
  summarizePurchases,
} from '../utils/business';
import {
  addDays,
  dateLabel,
  formatCount,
  rp,
  safeExternalHttpsUrl,
  validDay,
} from '../utils/format';
import { InventoryCharts } from './InventoryCharts';
import { ProductMedia, StatusChip } from './LiquidPrimitives';

type InventoryTab = 'catalog' | 'purchases';

const PURCHASE_PRESETS: { key: PurchasePeriodPreset; label: string }[] = [
  { key: '30d', label: '30 hari' },
  { key: 'month', label: 'Bulan ini' },
  { key: '90d', label: '90 hari' },
  { key: 'year', label: '1 tahun' },
  { key: 'custom', label: 'Pilih tanggal' },
];

export function InventarisView({
  products,
  topProducts = [],
  purchases = [],
  loading,
  loadingPurchases = false,
  purchasePreset = '30d',
  purchaseStart,
  purchaseEnd,
  serverToday,
  onRefresh,
  onSelectPurchasePreset,
  onChangePurchaseRange,
  onRefreshPurchases,
  onAddProduct,
  onEditProduct,
  onOpenPurchase,
}: {
  products: ProductRow[];
  topProducts?: TopProductRow[];
  purchases?: PurchaseRow[];
  loading: boolean;
  loadingPurchases?: boolean;
  purchasePreset?: PurchasePeriodPreset;
  purchaseStart: string;
  purchaseEnd: string;
  serverToday: string;
  onRefresh: () => void;
  onSelectPurchasePreset: (preset: PurchasePeriodPreset) => void;
  onChangePurchaseRange: (start: string, end: string) => void;
  onRefreshPurchases: () => void;
  onAddProduct: () => void;
  onEditProduct: (product: ProductRow) => void;
  onOpenPurchase: () => void;
}) {
  const [activeTab, setActiveTab] = useState<InventoryTab>('catalog');

  // Catalog state
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<InventoryStatusFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    try {
      return localStorage.getItem('lbmm_product_view_inventory') === 'grid' ? 'grid' : 'list';
    } catch {
      return 'list';
    }
  });
  const [limit, setLimit] = useState(60);

  // Purchase log state
  const [purchaseSearch, setPurchaseSearch] = useState('');
  const [purchaseMethodFilter, setPurchaseMethodFilter] = useState<string>('all');
  const [purchaseLimit, setPurchaseLimit] = useState(50);

  const changeViewMode = (mode: ViewMode) => {
    setViewMode(mode);
    try {
      localStorage.setItem('lbmm_product_view_inventory', mode);
    } catch {
      // ignore
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const matched = products.filter((row) => {
      if (statusFilter !== 'all' && getProductStatus(row) !== statusFilter) return false;
      if (categoryFilter !== 'all' && normalizeProductCategory(row[5]) !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      return `${row[0]} ${row[1]} ${normalizeProductCategory(row[5])}`.toLowerCase().includes(q);
    });
    return sortProductsByCategoryOrder(matched);
  }, [products, search, statusFilter, categoryFilter]);

  const visible = filtered.slice(0, limit);

  const filteredPurchases = useMemo(
    () => filterPurchases(purchases, purchaseMethodFilter, purchaseSearch),
    [purchases, purchaseMethodFilter, purchaseSearch]
  );

  const visiblePurchases = filteredPurchases.slice(0, purchaseLimit);
  const purchaseSummary = useMemo(
    () => summarizePurchases(filteredPurchases),
    [filteredPurchases]
  );

  const minAllowedStart = useMemo(() => addDays(serverToday, -365), [serverToday]);

  return (
    <div id="view-inventaris" className="ios-enter space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[1.45rem] md:text-[1.75rem] font-extrabold tracking-tight m-0">
          Inventaris
        </h1>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            id="btn-catat-pembelian"
            onClick={onOpenPurchase}
            className="ios-btn ios-btn-secondary whitespace-nowrap shrink-0"
          >
            <ShoppingCart className="w-4 h-4" />
            <span>Catat pembelian</span>
          </button>
          <button
            type="button"
            id="btn-tambah-produk"
            onClick={onAddProduct}
            className="ios-btn ios-btn-primary whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Tambah produk</span>
          </button>
        </div>
      </div>

      {/* Mode Switcher: Katalog Produk vs Catatan Pembelian */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="ios-segmented grid-cols-2 w-full sm:w-[340px]"
          role="group"
          aria-label="Bagian inventaris"
        >
          <span
            className="ios-segmented-thumb"
            style={{
              width: 'calc((100% - 8px) / 2)',
              transform: `translateX(${activeTab === 'purchases' ? 100 : 0}%)`,
            }}
            aria-hidden="true"
          />
          <button
            type="button"
            id="inv-tab-catalog"
            aria-pressed={activeTab === 'catalog'}
            onClick={() => setActiveTab('catalog')}
            className="whitespace-nowrap shrink-0"
          >
            <Package className="w-4 h-4" />
            <span>Katalog ({formatCount(products.length)})</span>
          </button>
          <button
            type="button"
            id="inv-tab-purchases"
            aria-pressed={activeTab === 'purchases'}
            onClick={() => setActiveTab('purchases')}
            className="whitespace-nowrap shrink-0"
          >
            <History className="w-4 h-4" />
            <span>Catatan pembelian ({formatCount(purchases.length)})</span>
          </button>
        </div>
      </div>

      {activeTab === 'catalog' ? (
        <>
          {/* Interactive Inventory Visualizations */}
          <InventoryCharts
            products={products}
            topProducts={topProducts}
            activeStatusFilter={statusFilter}
            onSelectStatusFilter={(s) => {
              setStatusFilter(s);
              setLimit(60);
            }}
            activeCategory={categoryFilter}
            onSelectCategory={(c) => {
              setCategoryFilter(c);
              setLimit(60);
            }}
          />

          {/* Search & Controls */}
          <section className="glass-panel p-3.5 md:p-4 flex flex-wrap items-center justify-between gap-2.5">
            <div className="relative flex-1 min-w-[210px]">
              <Search className="w-4 h-4 text-[var(--muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="inventory-search"
                type="search"
                placeholder="Cari produk..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setLimit(60);
                }}
                className="ios-input ios-input-icon"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(statusFilter !== 'all' || categoryFilter !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    setStatusFilter('all');
                    setCategoryFilter('all');
                  }}
                  className="ios-btn ios-btn-secondary min-h-[40px] text-xs text-[var(--primary)]"
                >
                  Reset filter ({formatCount(filtered.length)})
                </button>
              )}

              <span className="text-xs font-semibold text-[var(--muted)] tabular-nums px-1">
                {formatCount(filtered.length)} item
              </span>

              <button
                type="button"
                onClick={onRefresh}
                disabled={loading}
                aria-label="Muat ulang inventaris"
                className="ios-icon-btn"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              </button>

              <div className="ios-segmented grid-cols-2 w-[92px]" role="group" aria-label="Tampilan inventaris">
                <span
                  className="ios-segmented-thumb"
                  style={{
                    width: 'calc((100% - 8px) / 2)',
                    transform: `translateX(${viewMode === 'list' ? 100 : 0}%)`,
                  }}
                  aria-hidden="true"
                />
                <button
                  type="button"
                  aria-pressed={viewMode === 'grid'}
                  aria-label="Tampilan grid"
                  onClick={() => changeViewMode('grid')}
                >
                  <LayoutGrid className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  aria-pressed={viewMode === 'list'}
                  aria-label="Tampilan daftar"
                  onClick={() => changeViewMode('list')}
                >
                  <List className="w-4 h-4" />
                </button>
              </div>
            </div>
          </section>

          {/* Inventory Catalog */}
          {visible.length > 0 ? (
            <div
              className={
                viewMode === 'grid'
                  ? 'grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3.5'
                  : 'space-y-2.5'
              }
            >
              {visible.map((row) => {
                const [id, nama, modal, jual, stok, rawKategori, gambar] = row;
                const kategori = normalizeProductCategory(rawKategori);
                const status = getProductStatus(row);
                const chipStatus =
                  status === 'empty'
                    ? 'danger'
                    : status === 'low'
                    ? 'warning'
                    : status === 'service'
                    ? 'neutral'
                    : 'success';
                const chipLabel =
                  status === 'service'
                    ? 'Jasa Servis'
                    : status === 'empty'
                    ? 'Habis (0)'
                    : status === 'low'
                    ? `Menipis (${formatCount(stok)})`
                    : `Stok ${formatCount(stok)}`;

                return viewMode === 'grid' ? (
                  <article
                    key={id}
                    className="glass-card glass-card-interactive p-4 flex flex-col justify-between gap-3"
                  >
                    <div className="flex items-start gap-3">
                      <ProductMedia src={gambar} category={kategori} className="w-16 h-16 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="font-mono-code text-[11px] font-semibold text-[var(--muted)]">
                            {id}
                          </span>
                          <StatusChip status={chipStatus} label={chipLabel} />
                        </div>
                        <h3 className="text-[0.92rem] font-bold m-0 mt-1 line-clamp-2">{nama}</h3>
                        <div className="text-xs text-[var(--muted)] mt-0.5">{kategori}</div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-[var(--border)]">
                      <div className="text-xs tabular-nums">
                        <div className="text-[var(--muted)]">Modal {rp(modal)}</div>
                        <div className="font-extrabold text-sm text-[var(--text)]">Jual {rp(jual)}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onEditProduct(row)}
                        className="ios-btn ios-btn-secondary min-h-[36px] text-xs px-3"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Edit</span>
                      </button>
                    </div>
                  </article>
                ) : (
                  <article
                    key={id}
                    className="glass-card glass-card-interactive p-3.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <ProductMedia src={gambar} category={kategori} className="w-12 h-12 shrink-0" />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono-code text-[11px] font-semibold text-[var(--muted)]">
                            {id}
                          </span>
                          <h3 className="text-[0.94rem] font-bold m-0 truncate">{nama}</h3>
                        </div>
                        <div className="text-xs text-[var(--muted)] mt-0.5 flex flex-wrap items-center gap-2">
                          <span>{kategori}</span>
                          <span>·</span>
                          <span className="tabular-nums">Modal {rp(modal)}</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0 ml-auto">
                      <div className="text-right tabular-nums">
                        <div className="text-sm font-extrabold">{rp(jual)}</div>
                        <StatusChip status={chipStatus} label={chipLabel} />
                      </div>
                      <button
                        type="button"
                        onClick={() => onEditProduct(row)}
                        aria-label={`Edit ${nama}`}
                        className="ios-icon-btn w-9 h-9 min-w-[36px] min-h-[36px]"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="glass-panel p-10 text-center text-sm text-[var(--muted)] flex flex-col items-center">
              <Package className="w-9 h-9 mb-2.5 opacity-45" />
              <p className="m-0 font-medium">
                {loading ? 'Memuat...' : 'Tidak ada produk.'}
              </p>
            </div>
          )}

          {filtered.length > limit && (
            <div className="flex justify-center pt-1">
              <button
                type="button"
                onClick={() => setLimit((prev) => prev + 60)}
                className="ios-btn ios-btn-secondary"
              >
                Muat lainnya ({formatCount(filtered.length - limit)})
              </button>
            </div>
          )}
        </>
      ) : (
        <div id="inv-purchase-section" className="space-y-4">
          {/* Period & Filter Controls */}
          <section className="glass-panel p-3.5 md:p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                {PURCHASE_PRESETS.map((p) => {
                  const active = purchasePreset === p.key;
                  return (
                    <button
                      key={p.key}
                      type="button"
                      onClick={() => {
                        setPurchaseLimit(50);
                        onSelectPurchasePreset(p.key);
                      }}
                      className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-[var(--primary)] text-white border-transparent shadow-sm'
                          : 'bg-[var(--surface-recessed)] text-[var(--muted)] border-transparent hover:text-[var(--text)]'
                      }`}
                    >
                      {p.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {purchasePreset === 'custom' && (
                  <>
                    <input
                      type="date"
                      aria-label="Dari tanggal pembelian"
                      min={minAllowedStart}
                      max={serverToday}
                      value={purchaseStart}
                      onChange={(e) => {
                        const nextStart = e.target.value;
                        if (!validDay(nextStart)) return;
                        setPurchaseLimit(50);
                        onChangePurchaseRange(
                          nextStart,
                          nextStart > purchaseEnd ? nextStart : purchaseEnd
                        );
                      }}
                      className="ios-input min-h-[40px] w-[148px]"
                    />
                    <span className="text-xs text-[var(--muted)]">s/d</span>
                    <input
                      type="date"
                      aria-label="Sampai tanggal pembelian"
                      min={minAllowedStart}
                      max={serverToday}
                      value={purchaseEnd}
                      onChange={(e) => {
                        const nextEnd = e.target.value;
                        if (!validDay(nextEnd)) return;
                        setPurchaseLimit(50);
                        onChangePurchaseRange(
                          nextEnd < purchaseStart ? nextEnd : purchaseStart,
                          nextEnd
                        );
                      }}
                      className="ios-input min-h-[40px] w-[148px]"
                    />
                  </>
                )}
                <button
                  type="button"
                  id="btn-refresh-purchases"
                  onClick={onRefreshPurchases}
                  disabled={loadingPurchases}
                  className="ios-btn ios-btn-secondary min-h-[40px] text-xs whitespace-nowrap shrink-0"
                >
                  <RefreshCw className={`w-4 h-4 ${loadingPurchases ? 'animate-spin' : ''}`} />
                  <span>{loadingPurchases ? 'Memuat...' : 'Muat ulang'}</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-2.5 border-t border-[var(--border)]">
              <div className="relative flex-1 min-w-[210px]">
                <Search className="w-4 h-4 text-[var(--muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="purchase-search"
                  type="search"
                  placeholder="Cari produk, supplier, atau pembeli..."
                  value={purchaseSearch}
                  onChange={(e) => {
                    setPurchaseSearch(e.target.value);
                    setPurchaseLimit(50);
                  }}
                  className="ios-input ios-input-icon"
                />
              </div>

              <select
                id="purchase-method-filter"
                aria-label="Filter sumber dana pembelian"
                value={purchaseMethodFilter}
                onChange={(e) => {
                  setPurchaseMethodFilter(e.target.value);
                  setPurchaseLimit(50);
                }}
                className="ios-select w-full sm:w-[230px]"
              >
                <option value="all">Semua sumber dana</option>
                <option value="Pakai uang sendiri">Pakai uang sendiri</option>
                <option value="Cash pakai uang kaleng">Cash pakai uang kaleng</option>
              </select>
            </div>
          </section>

          {/* 3-Metric Summary Strip */}
          <section className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <article className="glass-panel p-4">
              <div className="text-xs font-semibold text-[var(--muted)]">Total pembelian stok</div>
              <div className="text-xl font-extrabold tabular-nums mt-1 text-[var(--primary)]">
                {rp(purchaseSummary.totalSpend)}
              </div>
              <div className="text-[11px] text-[var(--muted)] mt-1 tabular-nums">
                Uang sendiri {rp(purchaseSummary.ownMoneyTotal)} · Uang kaleng {rp(purchaseSummary.canMoneyTotal)}
              </div>
            </article>
            <article className="glass-panel p-4">
              <div className="text-xs font-semibold text-[var(--muted)]">Jumlah catatan</div>
              <div className="text-xl font-extrabold tabular-nums mt-1">
                {formatCount(purchaseSummary.count)} transaksi
              </div>
              <div className="text-[11px] text-[var(--muted)] mt-1 tabular-nums">
                {dateLabel(purchaseStart, true)} – {dateLabel(purchaseEnd, true)}
              </div>
            </article>
            <article className="glass-panel p-4">
              <div className="text-xs font-semibold text-[var(--muted)]">Total unit masuk</div>
              <div className="text-xl font-extrabold tabular-nums mt-1 text-[var(--success)]">
                {formatCount(purchaseSummary.totalQty)} unit
              </div>
              <div className="text-[11px] text-[var(--muted)] mt-1">
                Restok katalog & produk baru
              </div>
            </article>
          </section>

          {/* Purchase History Table */}
          <section className="glass-panel p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h2 className="text-[1rem] font-bold m-0">Riwayat pembelian stok</h2>
              <span className="text-xs text-[var(--muted)] tabular-nums">
                {formatCount(filteredPurchases.length)} catatan
              </span>
            </div>

            {loadingPurchases && purchases.length === 0 ? (
              <div className="py-10 text-center text-sm text-[var(--muted)]">
                Memuat catatan pembelian...
              </div>
            ) : visiblePurchases.length > 0 ? (
              <>
                <div className="glass-table-wrap">
                  <table id="purchase-history-table" className="glass-table responsive-table">
                    <thead>
                      <tr>
                        <th>Tanggal</th>
                        <th>Produk &amp; Supplier</th>
                        <th className="text-right">Qty</th>
                        <th className="text-right">Modal / Unit</th>
                        <th className="text-right">Total Beli</th>
                        <th>Pembeli &amp; Sumber Dana</th>
                        <th>Nota</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visiblePurchases.map((p, idx) => {
                        const url = safeExternalHttpsUrl(p.receiptUrl);
                        return (
                          <tr key={`${p.date}-${p.product}-${idx}`}>
                            <td data-label="Tanggal" className="text-xs font-medium tabular-nums whitespace-nowrap">
                              {dateLabel(p.date, true)}
                            </td>
                            <td data-label="Produk">
                              <div className="font-semibold text-[var(--text)]">{p.product}</div>
                              <div className="text-[11px] text-[var(--muted)]">
                                {[
                                  p.supplier && p.supplier !== '-' ? p.supplier : null,
                                  p.productSource || null,
                                ]
                                  .filter(Boolean)
                                  .join(' · ') || '—'}
                              </div>
                            </td>
                            <td data-label="Qty" className="text-right tabular-nums font-semibold">
                              {formatCount(p.qty)}
                            </td>
                            <td data-label="Modal / Unit" className="text-right tabular-nums">
                              <div className="font-semibold">{rp(p.unitCost)}</div>
                              {p.salePrice != null && (
                                <div className="text-[11px] text-[var(--muted)]">
                                  Jual {rp(p.salePrice)}
                                </div>
                              )}
                            </td>
                            <td data-label="Total Beli" className="text-right tabular-nums font-extrabold text-[var(--text)]">
                              {rp(p.total)}
                            </td>
                            <td data-label="Pembeli & Sumber Dana">
                              <div className="font-semibold text-xs">{p.staff || '-'}</div>
                              <div className="text-[11px] text-[var(--muted)]">{p.method || '-'}</div>
                            </td>
                            <td data-label="Nota">
                              {url ? (
                                <a
                                  href={url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--primary)] hover:underline whitespace-nowrap"
                                >
                                  <span>Lihat</span>
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              ) : (
                                <span className="text-xs text-[var(--muted)]">—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {filteredPurchases.length > purchaseLimit && (
                  <div className="flex justify-center pt-4">
                    <button
                      type="button"
                      onClick={() => setPurchaseLimit((prev) => prev + 50)}
                      className="ios-btn ios-btn-secondary"
                    >
                      Muat lainnya ({formatCount(filteredPurchases.length - purchaseLimit)})
                    </button>
                  </div>
                )}
              </>
            ) : (
              <div className="py-10 text-center text-sm text-[var(--muted)] flex flex-col items-center gap-3">
                <ShoppingCart className="w-9 h-9 opacity-40" />
                <p className="m-0 font-medium">
                  {purchases.length === 0
                    ? 'Belum ada catatan pembelian pada periode ini.'
                    : 'Tidak ada catatan pembelian yang cocok dengan pencarian.'}
                </p>
                {purchases.length === 0 ? (
                  <button
                    type="button"
                    onClick={onOpenPurchase}
                    className="ios-btn ios-btn-primary text-xs"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Catat pembelian</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setPurchaseSearch('');
                      setPurchaseMethodFilter('all');
                    }}
                    className="ios-btn ios-btn-secondary text-xs"
                  >
                    Reset filter
                  </button>
                )}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
