import React, { useEffect, useRef, useState } from 'react';
import {
  Banknote,
  Camera,
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  MessageCircle,
  Pencil,
  Printer,
  QrCode,
  RefreshCw,
  Share2,
  Upload,
} from 'lucide-react';
import type {
  CameraTarget,
  LastTransactionData,
  MotorType,
  ProductRow,
  ProofPayload,
  ShopProfile,
  TransactionRecord,
  WorkOrder,
} from '../types/lbmm';
import { apiClient } from '../utils/api';
import {
  MOTOR_TYPES,
  PHYSICAL_PRODUCT_CATEGORIES,
  PRODUCT_CATEGORIES,
  WORKSHOP_PENERIMA_LIST,
  calcPurchaseTotal,
  calcPurchaseUnitCost,
  extractMotorType,
  extractServiceMotorType,
  formatMotorWithType,
  formatProductIdRangesLabel,
  formatServiceNameWithMotorType,
  getNextProductId,
  getServiceBaseName,
  isDirectSaleWoId,
  isServiceCategory,
  normalizeProductCategory,
  normalizeWoId,
  stripMotorTypeTag,
} from '../utils/business';
import {
  formatCount,
  getProductPhoto,
  labelTgl,
  normalizeWhatsAppPhone,
  rp,
  safeExternalHttpsUrl,
  todayInTimezone,
} from '../utils/format';
import { compressImage, readEvidenceFile } from '../utils/image';
import {
  prepareReceiptExport,
  PreparedReceipt,
  RECEIPT_EXPORT_LOGO_DATA_URL,
  triggerFileDownload,
} from '../utils/receiptExport';
import { clearFormRequest, getOrCreateFormRequest, newRequestId } from '../utils/storage';
import { IosModal, StatusChip } from './LiquidPrimitives';

const PURCHASE_STAFF = ['Dila', 'Kira', 'Mamad', 'Febri', 'Akmal', 'Radhit', 'Vanza', 'Meuthia', 'Kevin', 'Jawahir'];
const EXPENSE_CATEGORIES = ['Operasional', 'Listrik & air', 'Transportasi', 'Peralatan', 'Lainnya'];

/* ---------------- 1. Camera Modal ---------------- */
export function CameraModal({
  open,
  target,
  onClose,
  onCaptured,
  onNotify,
}: {
  open: boolean;
  target: CameraTarget;
  onClose: () => void;
  onCaptured: (dataUrl: string) => void;
  onNotify: (msg: string, type?: 'success' | 'warning' | 'error') => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>(
    target === 'attendance' ? 'user' : 'environment'
  );
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    setFacingMode(target === 'attendance' ? 'user' : 'environment');
  }, [target, open]);

  useEffect(() => {
    if (!open) {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      return;
    }

    let cancelled = false;
    setErrorMsg('');

    const startStream = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setErrorMsg('Kamera langsung tidak tersedia di browser ini. Gunakan Pilih foto.');
        return;
      }
      try {
        if (streamRef.current) {
          streamRef.current.getTracks().forEach((t) => t.stop());
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
      } catch {
        setErrorMsg('Kamera belum mendapat izin. Gunakan tombol Pilih foto di bawah.');
      }
    };

    startStream();

    return () => {
      cancelled = true;
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, [open, facingMode]);

  const handleCapture = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) {
      onNotify('Kamera belum siap.', 'warning');
      return;
    }
    try {
      const dataUrl = compressImage(video, video.videoWidth, video.videoHeight);
      onCaptured(dataUrl);
      onClose();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal mengambil gambar.', 'error');
    }
  };

  const handleFileFallback = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await readEvidenceFile(file);
      onCaptured(dataUrl);
      onClose();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal membaca file.', 'warning');
    }
  };

  return (
    <IosModal open={open} onClose={onClose} title="Kamera">
      <div className="space-y-4">
        <div className="relative rounded-2xl overflow-hidden bg-black aspect-[4/3] flex items-center justify-center">
          <video
            ref={videoRef}
            playsInline
            muted
            className="w-full h-full object-cover"
          />
          {errorMsg && (
            <div className="absolute inset-0 p-4 bg-black/75 text-white text-xs text-center flex items-center justify-center">
              {errorMsg}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() =>
              setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))
            }
            className="ios-btn ios-btn-secondary text-xs"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Putar kamera</span>
          </button>

          <label className="ios-btn ios-btn-secondary text-xs cursor-pointer">
            <Upload className="w-4 h-4" />
            <span>Pilih foto</span>
            <input
              type="file"
              accept="image/*"
              onChange={handleFileFallback}
              className="hidden"
            />
          </label>

          <button
            type="button"
            onClick={handleCapture}
            className="ios-btn ios-btn-primary text-xs"
          >
            <Camera className="w-4 h-4" />
            <span>Ambil foto</span>
          </button>
        </div>
      </div>
    </IosModal>
  );
}

/* ---------------- 2. Product Modal (Add / Edit) ---------------- */
export function ProductModal({
  open,
  products,
  editingProduct,
  onClose,
  onSaved,
  onNotify,
}: {
  open: boolean;
  products: ProductRow[];
  editingProduct: ProductRow | null;
  onClose: () => void;
  onSaved: () => void;
  onNotify: (msg: string, type?: 'success' | 'warning' | 'error') => void;
}) {
  const isEdit = Boolean(editingProduct);
  const [id, setId] = useState('');
  const [nama, setNama] = useState('');
  const [modalPrice, setModalPrice] = useState('');
  const [jualPrice, setJualPrice] = useState('');
  const [stok, setStok] = useState('');
  const [kategori, setKategori] = useState<string>('Oli');
  const [serviceMotorType, setServiceMotorType] = useState<MotorType | 'Umum'>('Umum');
  const [gambar, setGambar] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editingProduct) {
      const normalizedCat = normalizeProductCategory(editingProduct[5] || 'Sparepart');
      const rawName = String(editingProduct[1] || '');
      setId(String(editingProduct[0] || ''));
      setKategori(normalizedCat);
      if (isServiceCategory(normalizedCat)) {
        setNama(getServiceBaseName(rawName));
        setServiceMotorType(extractServiceMotorType(rawName));
      } else {
        setNama(rawName);
        setServiceMotorType('Umum');
      }
      setModalPrice(String(editingProduct[2] ?? ''));
      setJualPrice(String(editingProduct[3] ?? ''));
      setStok(String(editingProduct[4] ?? '0'));
      setGambar(String(editingProduct[6] || ''));
    } else {
      setId('');
      setNama('');
      setModalPrice('');
      setJualPrice('');
      setStok('0');
      setKategori('Oli');
      setServiceMotorType('Umum');
      setGambar('');
    }
  }, [open, editingProduct]);

  const effectiveId = isEdit ? id.trim() : getNextProductId(kategori, products) || '';
  const idRangeLabel = formatProductIdRangesLabel(kategori);
  const isService = isServiceCategory(kategori);
  const isRangeFull = !isEdit && !effectiveId;
  const hasUnknownCategory =
    Boolean(kategori) && !(PRODUCT_CATEGORIES as readonly string[]).includes(kategori);
  const resolvedNamePreview = isService
    ? formatServiceNameWithMotorType(nama, serviceMotorType)
    : nama.trim();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveId) {
      onNotify('Slot ID untuk kategori ini sudah penuh.', 'warning');
      return;
    }
    const cleanNama = nama.trim();
    const finalNama = isService
      ? formatServiceNameWithMotorType(cleanNama, serviceMotorType)
      : cleanNama;
    const numModal = Number(modalPrice || 0);
    const numJual = Number(jualPrice || 0);
    const numStok = isService ? 0 : Number(stok || 0);
    if (!finalNama) {
      onNotify('Masukkan nama produk atau layanan.', 'warning');
      return;
    }
    if (
      !Number.isFinite(numModal) ||
      numModal < 0 ||
      !Number.isFinite(numJual) ||
      numJual < 0 ||
      !Number.isFinite(numStok) ||
      numStok < 0
    ) {
      onNotify('Harga dan stok harus berupa angka valid (minimal 0).', 'warning');
      return;
    }
    const cleanImg = gambar.trim();
    if (cleanImg && !getProductPhoto(cleanImg)) {
      onNotify('Tautan gambar harus berupa URL HTTPS yang valid.', 'warning');
      return;
    }
    setSaving(true);
    try {
      await apiClient.call(isEdit ? 'updateProduk' : 'tambahProduk', {
        obj: {
          id: effectiveId,
          nama: finalNama,
          modal: numModal,
          jual: numJual,
          stok: numStok,
          kategori,
          gambar: cleanImg,
        },
      });
      onNotify(
        isEdit ? 'Produk diperbarui.' : `Produk ${effectiveId} ditambahkan.`,
        'success'
      );
      onSaved();
      onClose();
    } catch (err) {
      const error = err as Error & { code?: string };
      if (error.code !== 'STALE_SESSION') {
        onNotify(error.message || 'Gagal menyimpan produk.', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <IosModal
      open={open}
      onClose={onClose}
      title={isEdit ? 'Edit produk' : 'Tambah produk'}
    >
      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="prod-id" className="text-xs font-semibold text-[var(--muted)]">
              {isEdit ? 'ID Produk' : 'ID Produk (otomatis)'}
            </label>
            {idRangeLabel && (
              <span className="font-mono-code text-[11px] font-semibold text-[var(--muted)]">
                {idRangeLabel}
              </span>
            )}
          </div>
          <input
            id="prod-id"
            className={`ios-input font-mono-code font-bold ${
              isRangeFull ? 'border-[var(--danger)] text-[var(--danger)]' : ''
            }`}
            value={effectiveId || 'Slot ID penuh'}
            readOnly
          />
          {isRangeFull && (
            <p className="text-[11px] font-medium text-[var(--danger)] m-0" role="alert">
              Slot ID untuk kategori {kategori} sudah penuh.
            </p>
          )}
        </div>

        <div className="space-y-1">
          <label htmlFor="prod-nama" className="text-xs font-semibold text-[var(--muted)]">
            Nama produk / layanan
          </label>
          <input
            id="prod-nama"
            className="ios-input"
            value={nama}
            onChange={(e) => setNama(e.target.value)}
            required
          />
          {isService && serviceMotorType !== 'Umum' && resolvedNamePreview && (
            <p className="text-[11px] text-[var(--muted)] m-0">
              Tersimpan sebagai <strong className="text-[var(--text)]">{resolvedNamePreview}</strong>
            </p>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label htmlFor="prod-kategori" className="text-xs font-semibold text-[var(--muted)]">
              Kategori
            </label>
            <select
              id="prod-kategori"
              className="ios-select"
              value={kategori}
              onChange={(e) => setKategori(e.target.value)}
            >
              {PRODUCT_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
              {hasUnknownCategory && (
                <option key={kategori} value={kategori}>
                  {kategori}
                </option>
              )}
            </select>
          </div>

          {isService ? (
            <div className="space-y-1">
              <label htmlFor="prod-service-motor" className="text-xs font-semibold text-[var(--muted)]">
                Jenis motor jasa
              </label>
              <select
                id="prod-service-motor"
                className="ios-select"
                value={serviceMotorType}
                onChange={(e) => setServiceMotorType(e.target.value as MotorType | 'Umum')}
              >
                <option value="Umum">Semua motor (Umum)</option>
                {MOTOR_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {type}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="space-y-1">
              <label htmlFor="prod-stok" className="text-xs font-semibold text-[var(--muted)]">
                Stok
              </label>
              <input
                id="prod-stok"
                type="number"
                min="0"
                className="ios-input tabular-nums"
                value={stok}
                onChange={(e) => setStok(e.target.value)}
              />
            </div>
          )}

          <div className="space-y-1">
            <label htmlFor="prod-modal" className="text-xs font-semibold text-[var(--muted)]">
              Harga modal
            </label>
            <input
              id="prod-modal"
              type="number"
              min="0"
              className="ios-input tabular-nums"
              value={modalPrice}
              onChange={(e) => setModalPrice(e.target.value)}
              required
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="prod-jual" className="text-xs font-semibold text-[var(--muted)]">
              Harga jual
            </label>
            <input
              id="prod-jual"
              type="number"
              min="0"
              className="ios-input tabular-nums"
              value={jualPrice}
              onChange={(e) => setJualPrice(e.target.value)}
              required
            />
          </div>
        </div>

        <div className="space-y-1">
          <label htmlFor="prod-gambar" className="text-xs font-semibold text-[var(--muted)]">
            URL gambar (opsional)
          </label>
          <input
            id="prod-gambar"
            type="url"
            className="ios-input"
            placeholder="https://drive.google.com/..."
            value={gambar}
            onChange={(e) => setGambar(e.target.value)}
          />
        </div>

        <div className="pt-2 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="ios-btn ios-btn-secondary">
            Batal
          </button>
          <button
            type="submit"
            id="prod-submit"
            disabled={saving || isRangeFull}
            className="ios-btn ios-btn-primary"
          >
            {saving ? 'Menyimpan...' : 'Simpan'}
          </button>
        </div>
      </form>
    </IosModal>
  );
}

/* ---------------- 3. Purchase Modal (Catat Pembelian) ---------------- */
export function PurchaseModal({
  open,
  products,
  receiptPhoto,
  onSetReceiptPhoto,
  onOpenCamera,
  onClose,
  onSaved,
  onNotify,
}: {
  open: boolean;
  products: ProductRow[];
  receiptPhoto: ProofPayload | null;
  onSetReceiptPhoto: (proof: ProofPayload | null) => void;
  onOpenCamera: () => void;
  onClose: () => void;
  onSaved: () => void;
  onNotify: (msg: string, type?: 'success' | 'warning' | 'error') => void;
}) {
  const physicalProducts = products.filter((p) => !isServiceCategory(p[5]));
  const today = todayInTimezone();
  const [productId, setProductId] = useState('@new');
  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState<string>('Oli');
  const [salePrice, setSalePrice] = useState('');
  const [date, setDate] = useState(today);
  const [qty, setQty] = useState('1');
  const [unitCost, setUnitCost] = useState('');
  const [total, setTotal] = useState('');
  const [staff, setStaff] = useState(PURCHASE_STAFF[0]);
  const [supplier, setSupplier] = useState('');
  const [method, setMethod] = useState('Pakai uang sendiri');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const nextNewProductId =
    productId === '@new' ? getNextProductId(newCategory, products) : null;

  const syncSelectedProduct = (nextId: string) => {
    setProductId(nextId);
    const matched = physicalProducts.find((p) => String(p[0]) === nextId);
    if (matched) {
      const nextCost = String(Number(matched[2]) || '');
      setUnitCost(nextCost);
      setSalePrice(String(Number(matched[3]) || ''));
      setNewCategory(normalizeProductCategory(matched[5] || 'Sparepart'));
      setTotal(calcPurchaseTotal(qty, nextCost));
    } else {
      setNewCategory('Oli');
      setSalePrice('');
      setUnitCost('');
      setTotal('');
    }
  };

  useEffect(() => {
    if (open) {
      const defaultId = physicalProducts[0]?.[0] || '@new';
      setDate(todayInTimezone());
      setNewName('');
      setQty('1');
      setSupplier('');
      setNote('');
      syncSelectedProduct(defaultId);
    }
  }, [open]);

  const handleQtyChange = (val: string) => {
    setQty(val);
    if (unitCost) setTotal(calcPurchaseTotal(val, unitCost));
  };

  const handleUnitCostChange = (val: string) => {
    setUnitCost(val);
    setTotal(calcPurchaseTotal(qty, val));
  };

  const handleTotalChange = (val: string) => {
    setTotal(val);
    setUnitCost(calcPurchaseUnitCost(qty, val));
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const image = await readEvidenceFile(file);
      onSetReceiptPhoto({ image, filename: 'nota-pembelian.jpg' });
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal membaca foto.', 'warning');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const numQty = Number(qty);
    const numTotal = Number(total);
    const numUnitCost = Number(unitCost);
    const numSalePrice = Number(salePrice);
    const productMode = productId === '@new' ? 'new' : 'existing';
    if (productMode === 'new' && !newName.trim()) {
      onNotify('Masukkan nama produk baru.', 'warning');
      return;
    }
    if (productMode === 'new' && !nextNewProductId) {
      onNotify(`Slot ID untuk kategori ${newCategory} sudah penuh.`, 'warning');
      return;
    }
    if (
      !Number.isFinite(numQty) ||
      numQty <= 0 ||
      !Number.isFinite(numTotal) ||
      numTotal < 0 ||
      salePrice === ''
    ) {
      onNotify('Lengkapi jumlah, harga jual, dan nominal pembelian.', 'warning');
      return;
    }

    const requestId = getOrCreateFormRequest('purchase');
    setSaving(true);
    try {
      await apiClient.call('recordPurchase', {
        purchaseType: 'stock',
        productMode,
        productName: productMode === 'new' ? newName.trim() : '',
        productId: productMode === 'new' ? nextNewProductId : productId,
        category: newCategory,
        qty: numQty,
        unitCost: numUnitCost,
        salePrice: numSalePrice,
        supplier: supplier.trim(),
        note: note.trim(),
        date,
        staff,
        method,
        total: numTotal,
        image: receiptPhoto?.image || '',
        requestId,
      });
      clearFormRequest('purchase');
      onSetReceiptPhoto(null);
      onNotify('Pembelian stok dicatat.', 'success');
      onSaved();
      onClose();
    } catch (err) {
      const error = err as Error & { code?: string };
      if (error.code !== 'STALE_SESSION') {
        onNotify(error.message || 'Gagal mencatat pembelian.', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <IosModal open={open} onClose={onClose} title="Catat pembelian stok">
      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div className="space-y-1">
          <label htmlFor="pur-prod" className="text-xs font-semibold text-[var(--muted)]">
            Produk
          </label>
          <select
            id="pur-prod"
            className="ios-select"
            value={productId}
            onChange={(e) => syncSelectedProduct(e.target.value)}
          >
            <option value="@new">+ Buat produk baru</option>
            {physicalProducts.map((p) => (
              <option key={p[0]} value={p[0]}>
                {p[1]} (stok: {p[4]})
              </option>
            ))}
          </select>
        </div>

        {productId === '@new' && (
          <div className="p-3 rounded-2xl bg-[var(--surface-recessed)]/70 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="sm:col-span-2 flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[var(--muted)]">ID produk otomatis</span>
              <span
                id="pur-new-id"
                className={`font-mono-code font-bold ${
                  nextNewProductId ? 'text-[var(--primary)]' : 'text-[var(--danger)]'
                }`}
              >
                {nextNewProductId || 'Slot ID penuh'}
              </span>
            </div>
            <input
              type="text"
              placeholder="Nama produk baru"
              className="ios-input sm:col-span-2"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              required
            />
            <select
              id="pur-new-cat"
              className="ios-select"
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value)}
            >
              {PHYSICAL_PRODUCT_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
            <input
              type="number"
              min="0"
              placeholder="Harga jual"
              className="ios-input tabular-nums"
              value={salePrice}
              onChange={(e) => setSalePrice(e.target.value)}
              required
            />
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div className="space-y-1">
            <label htmlFor="pur-date" className="text-xs font-semibold text-[var(--muted)]">
              Tanggal pembelian
            </label>
            <input
              id="pur-date"
              type="date"
              max={today}
              className="ios-input"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
            />
          </div>
          {productId !== '@new' && (
            <div className="space-y-1">
              <label htmlFor="pur-sale-price" className="text-xs font-semibold text-[var(--muted)]">
                Harga jual per unit
              </label>
              <input
                id="pur-sale-price"
                type="number"
                min="0"
                className="ios-input tabular-nums"
                value={salePrice}
                onChange={(e) => setSalePrice(e.target.value)}
                required
              />
            </div>
          )}
        </div>

        <div className="grid grid-cols-3 gap-2.5">
          <div className="space-y-1">
            <label htmlFor="pur-qty" className="text-xs font-semibold text-[var(--muted)]">
              Qty
            </label>
            <input
              id="pur-qty"
              type="number"
              min="1"
              className="ios-input tabular-nums"
              value={qty}
              onChange={(e) => handleQtyChange(e.target.value)}
              required
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="pur-unit" className="text-xs font-semibold text-[var(--muted)]">
              Modal/unit
            </label>
            <input
              id="pur-unit"
              type="number"
              min="0"
              className="ios-input tabular-nums"
              value={unitCost}
              onChange={(e) => handleUnitCostChange(e.target.value)}
              required
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="pur-total" className="text-xs font-semibold text-[var(--muted)]">
              Total
            </label>
            <input
              id="pur-total"
              type="number"
              min="0"
              className="ios-input tabular-nums"
              value={total}
              onChange={(e) => handleTotalChange(e.target.value)}
              required
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div className="space-y-1">
            <label htmlFor="pur-staff" className="text-xs font-semibold text-[var(--muted)]">
              Pembeli / Staf
            </label>
            <select
              id="pur-staff"
              className="ios-select"
              value={staff}
              onChange={(e) => setStaff(e.target.value)}
            >
              {PURCHASE_STAFF.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label htmlFor="pur-method" className="text-xs font-semibold text-[var(--muted)]">
              Sumber dana
            </label>
            <select
              id="pur-method"
              className="ios-select"
              value={method}
              onChange={(e) => setMethod(e.target.value)}
            >
              <option value="Pakai uang sendiri">Pakai uang sendiri</option>
              <option value="Cash pakai uang kaleng">Cash pakai uang kaleng</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <input
            type="text"
            placeholder="Toko / Supplier (opsional)"
            className="ios-input"
            value={supplier}
            onChange={(e) => setSupplier(e.target.value)}
          />
          <input
            type="text"
            placeholder="Catatan (opsional)"
            className="ios-input"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs text-[var(--muted)]">
            <span className="font-semibold">Foto nota (opsional)</span>
            {receiptPhoto && (
              <button
                type="button"
                onClick={() => onSetReceiptPhoto(null)}
                className="text-[var(--danger)] font-semibold bg-transparent border-0 p-0"
              >
                Hapus
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onOpenCamera}
              className="ios-btn ios-btn-secondary text-xs"
            >
              <Camera className="w-4 h-4" />
              <span>Kamera</span>
            </button>
            <label className="ios-btn ios-btn-secondary text-xs cursor-pointer">
              <Upload className="w-4 h-4" />
              <span>Pilih foto</span>
              <input
                type="file"
                accept="image/*"
                onChange={handleFileUpload}
                className="hidden"
              />
            </label>
          </div>
          {receiptPhoto && (
            <img
              src={receiptPhoto.image}
              alt="Nota pembelian"
              className="w-full max-h-32 object-cover rounded-xl border border-[var(--glass-border)]"
            />
          )}
        </div>

        <div className="pt-2 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="ios-btn ios-btn-secondary">
            Batal
          </button>
          <button type="submit" disabled={saving} className="ios-btn ios-btn-primary">
            {saving ? 'Menyimpan...' : 'Simpan pembelian'}
          </button>
        </div>
      </form>
    </IosModal>
  );
}

/* ---------------- 4. Expense Modal ---------------- */
export function ExpenseModal({
  open,
  onClose,
  onSaved,
  onNotify,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  onNotify: (msg: string, type?: 'success' | 'warning' | 'error') => void;
}) {
  const today = todayInTimezone();
  const [category, setCategory] = useState(EXPENSE_CATEGORIES[0]);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [date, setDate] = useState(today);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setCategory(EXPENSE_CATEGORIES[0]);
      setAmount('');
      setNote('');
      setDate(todayInTimezone());
    }
  }, [open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const numAmount = Number(amount);
    if (!Number.isFinite(numAmount) || numAmount <= 0 || !date) {
      onNotify('Masukkan tanggal dan nominal pengeluaran yang valid.', 'warning');
      return;
    }

    const requestId = getOrCreateFormRequest('expense');
    setSaving(true);
    try {
      await apiClient.call('recordExpense', {
        requestId,
        category,
        amount: numAmount,
        note: note.trim(),
        date,
      });
      clearFormRequest('expense');
      setAmount('');
      setNote('');
      onNotify('Pengeluaran dicatat.', 'success');
      onSaved();
      onClose();
    } catch (err) {
      const error = err as Error & { code?: string };
      if (error.code !== 'STALE_SESSION') {
        onNotify(error.message || 'Gagal mencatat pengeluaran.', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <IosModal open={open} onClose={onClose} title="Catat pengeluaran">
      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label htmlFor="exp-cat" className="text-xs font-semibold text-[var(--muted)]">
              Kategori
            </label>
            <select
              id="exp-cat"
              className="ios-select"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label htmlFor="exp-date" className="text-xs font-semibold text-[var(--muted)]">
              Tanggal
            </label>
            <input
              id="exp-date"
              type="date"
              max={today}
              className="ios-input"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
            />
          </div>
        </div>

        <div className="space-y-1">
          <label htmlFor="exp-amount" className="text-xs font-semibold text-[var(--muted)]">
            Nominal (Rp)
          </label>
          <input
            id="exp-amount"
            type="number"
            min="1"
            className="ios-input tabular-nums"
            placeholder="50000"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            required
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="exp-note" className="text-xs font-semibold text-[var(--muted)]">
            Keterangan
          </label>
          <input
            id="exp-note"
            type="text"
            className="ios-input"
            placeholder="Catatan (opsional)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>

        <div className="pt-2 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="ios-btn ios-btn-secondary">
            Batal
          </button>
          <button type="submit" disabled={saving} className="ios-btn ios-btn-primary">
            {saving ? 'Menyimpan...' : 'Simpan pengeluaran'}
          </button>
        </div>
      </form>
    </IosModal>
  );
}

/* ---------------- 5. Payment Confirm Modal ---------------- */
export function PaymentConfirmModal({
  open,
  customer,
  woId,
  isDirectSale = false,
  total,
  method,
  hasProof,
  processing,
  onClose,
  onConfirm,
}: {
  open: boolean;
  customer: string;
  woId: string;
  isDirectSale?: boolean;
  total: number;
  method: string;
  hasProof: boolean;
  processing: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const direct = isDirectSale || isDirectSaleWoId(woId);

  return (
    <IosModal open={open} onClose={onClose} title="Konfirmasi pembayaran" maxWidthClass="max-w-[440px]">
      <div className="space-y-4">
        <div className="p-4 rounded-2xl bg-[var(--surface-recessed)]/80 space-y-2 text-sm">
          <div className="flex justify-between">
            <span className="text-[var(--muted)]">{direct ? 'Pembeli' : 'Pelanggan'}</span>
            <strong>{customer || (direct ? 'Pelanggan Etalase' : '-')}</strong>
          </div>
          <div className="flex justify-between">
            <span className="text-[var(--muted)]">{direct ? 'Jenis' : 'WO'}</span>
            <span className={direct ? 'font-semibold' : 'font-mono-code font-bold'}>
              {direct ? 'Pembelian Etalase (Tanpa WO)' : woId}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-[var(--muted)]">Metode</span>
            <strong>{method}</strong>
          </div>
          <div className="flex justify-between">
            <span className="text-[var(--muted)]">Bukti foto</span>
            <span>{hasProof ? 'Terlampir' : 'Tanpa foto'}</span>
          </div>
          <div className="pt-2 border-t border-[var(--border)] flex justify-between items-center">
            <span className="font-semibold">Total bayar</span>
            <strong className="text-lg tabular-nums text-[var(--primary)]">{rp(total)}</strong>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={processing}
            onClick={onClose}
            className="ios-btn ios-btn-secondary w-full"
          >
            Periksa lagi
          </button>
          <button
            type="button"
            disabled={processing}
            onClick={onConfirm}
            className="ios-btn ios-btn-primary w-full"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>{processing ? 'Memproses...' : 'Bayar sekarang'}</span>
          </button>
        </div>
      </div>
    </IosModal>
  );
}

/* ---------------- 6. Receipt Modal (80mm Thermal + PDF/PNG Export) ---------------- */
export function ReceiptModal({
  open,
  data,
  profile,
  defaultWaPhone,
  onClose,
  onNotify,
}: {
  open: boolean;
  data: LastTransactionData | null;
  profile: ShopProfile;
  defaultWaPhone?: string;
  onClose: () => void;
  onNotify: (msg: string, type?: 'success' | 'warning' | 'error') => void;
}) {
  const [prepared, setPrepared] = useState<PreparedReceipt | null>(null);
  const [preparing, setPreparing] = useState(false);

  const directSale = Boolean(data?.isDirectSale || isDirectSaleWoId(data?.wo?.idWO));

  useEffect(() => {
    if (!open || !data) {
      setPrepared(null);
      return;
    }
    let cancelled = false;
    setPreparing(true);
    prepareReceiptExport({
      shop: {
        name: profile.nama || 'LBMM FT-IRS ITS',
        address: profile.alamat || '',
        phone: profile.hp || '',
      },
      id: data.idTrans || data.wo.idWO,
      date: data.tanggal || new Date().toLocaleString('id-ID'),
      wo: data.wo,
      items: data.items,
      total: data.total,
      method: data.metode,
      isDirectSale: directSale,
    })
      .then((res) => {
        if (!cancelled) setPrepared(res);
      })
      .catch(() => {
        // fallback print still works
      })
      .finally(() => {
        if (!cancelled) setPreparing(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, data, profile]);

  if (!data) return null;

  const shareFiles = async (files: { blob: Blob; name: string }[], typeLabel: string) => {
    const fileObjs = files.map((f) => new File([f.blob], f.name, { type: f.blob.type }));
    if (navigator.canShare && navigator.canShare({ files: fileObjs })) {
      try {
        await navigator.share({
          title: `Nota ${data.idTrans}`,
          files: fileObjs,
        });
        return;
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
      }
    }
    triggerFileDownload(files);
    onNotify(`Nota ${typeLabel} diunduh (berbagi langsung tidak didukung browser).`, 'success');
  };

  const waDigits = normalizeWhatsAppPhone(data.waPhone || defaultWaPhone || '');
  const waText = encodeURIComponent(
    directSale
      ? `*${profile.nama || 'LBMM FT-IRS ITS'}*\nNota: ${data.idTrans}\nJenis: Pembelian Etalase\nPembeli: ${data.wo.nama || 'Pelanggan Etalase'}\nTotal: ${rp(data.total)} (${data.metode})\nTerima kasih.`
      : `*${profile.nama || 'LBMM FT-IRS ITS'}*\nNota: ${data.idTrans}\nWO: ${data.wo.idWO}\nPelanggan: ${data.wo.nama} (${data.wo.nopol})\nTotal: ${rp(data.total)} (${data.metode})\nTerima kasih.`
  );
  const waHref = waDigits
    ? `https://wa.me/${waDigits}?text=${waText}`
    : `https://wa.me/?text=${waText}`;

  return (
    <IosModal
      open={open}
      onClose={onClose}
      title="Nota pembayaran"
      maxWidthClass="max-w-[500px]"
      id="receipt-print-portal"
    >
      <div className="space-y-4">
        {/* 80mm Thermal Receipt Preview */}
        <div
          id="struk-area"
          className="mx-auto max-w-[330px] p-4 rounded-2xl bg-white text-[#171717] border border-black/10 shadow-sm text-xs font-mono-code leading-relaxed"
        >
          <div className="text-center space-y-0.5 pb-2 border-b border-dashed border-neutral-400">
            <img
              src={RECEIPT_EXPORT_LOGO_DATA_URL}
              alt="Logo LBMM"
              width={148}
              height={50}
              className="receipt-logo w-[148px] h-auto mx-auto mb-1.5 object-contain"
            />
            <div className="font-bold text-sm">{profile.nama || 'LBMM FT-IRS ITS'}</div>
            {profile.alamat && <div className="text-[11px] text-neutral-600">{profile.alamat}</div>}
            {profile.hp && <div className="text-[11px] text-neutral-600">{profile.hp}</div>}
            <div className="font-bold pt-1">NOTA PEMBAYARAN</div>
            <div className="text-[11px] text-neutral-600">{data.tanggal || '-'}</div>
          </div>

          <div className="py-2 space-y-0.5 border-b border-dashed border-neutral-400 text-[11px]">
            <div className="flex justify-between gap-2">
              <span>Transaksi</span>
              <span className="font-bold text-right">{data.idTrans}</span>
            </div>
            {directSale ? (
              <>
                <div className="flex justify-between gap-2">
                  <span>Jenis</span>
                  <span className="text-right">Pembelian Etalase</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span>Pembeli</span>
                  <span className="text-right">{data.wo.nama || 'Pelanggan Etalase'}</span>
                </div>
              </>
            ) : (
              <>
                <div className="flex justify-between gap-2">
                  <span>WO</span>
                  <span className="text-right">{data.wo.idWO}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span>Nama</span>
                  <span className="text-right">{data.wo.nama}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span>No. Polisi</span>
                  <span className="text-right">{data.wo.nopol}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span>Motor</span>
                  <span className="text-right">{data.wo.motor}</span>
                </div>
              </>
            )}
            <div className="flex justify-between gap-2">
              <span>Metode</span>
              <span className="font-bold text-right">{data.metode}</span>
            </div>
          </div>

          <div className="py-2 space-y-1.5 border-b border-dashed border-neutral-400">
            {data.items.map((item, idx) => (
              <div key={`${item.id}-${idx}`}>
                <div className="font-bold">{item.nama}</div>
                <div className="flex justify-between text-[11px] text-neutral-700">
                  <span>
                    {formatCount(item.qty)} x {rp(item.harga)}
                  </span>
                  <span>{rp(item.subtotal)}</span>
                </div>
              </div>
            ))}
          </div>

          <div className="pt-2 flex justify-between items-center text-sm font-bold">
            <span>TOTAL</span>
            <span>{rp(data.total)}</span>
          </div>
          <div className="text-center text-[11px] text-neutral-600 pt-2">Terima kasih.</div>
        </div>

        {/* Actions */}
        <div className="no-print grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={preparing || !prepared}
            onClick={() => prepared && triggerFileDownload([prepared.pdf])}
            className="ios-btn ios-btn-secondary text-xs"
          >
            <FileText className="w-4 h-4" />
            <span>{preparing ? 'Menyiapkan...' : 'Unduh PDF'}</span>
          </button>
          <button
            type="button"
            disabled={preparing || !prepared}
            onClick={() => prepared && triggerFileDownload(prepared.photos)}
            className="ios-btn ios-btn-secondary text-xs"
          >
            <ImageIcon className="w-4 h-4" />
            <span>Unduh Foto</span>
          </button>
          <button
            type="button"
            disabled={preparing || !prepared}
            onClick={() => prepared && shareFiles([prepared.pdf], 'PDF')}
            className="ios-btn ios-btn-secondary text-xs"
          >
            <Share2 className="w-4 h-4" />
            <span>Bagikan PDF</span>
          </button>
          <button
            type="button"
            disabled={preparing || !prepared}
            onClick={() => prepared && shareFiles(prepared.photos, 'Foto')}
            className="ios-btn ios-btn-secondary text-xs"
          >
            <Download className="w-4 h-4" />
            <span>Bagikan Foto</span>
          </button>
        </div>

        <div className="no-print grid grid-cols-2 gap-2">
          <a
            href={waHref}
            target="_blank"
            rel="noopener noreferrer"
            className="ios-btn ios-btn-secondary text-xs"
          >
            <MessageCircle className="w-4 h-4" />
            <span>WhatsApp</span>
          </a>
          <button
            type="button"
            onClick={() => window.print()}
            className="ios-btn ios-btn-primary text-xs"
          >
            <Printer className="w-4 h-4" />
            <span>Cetak 80mm</span>
          </button>
        </div>
      </div>
    </IosModal>
  );
}

/* ---------------- 7. Work Order Edit Modal (Proses & Selesai) ---------------- */
export function WorkOrderEditModal({
  open,
  workOrder,
  onClose,
  onSaved,
  onNotify,
}: {
  open: boolean;
  workOrder: WorkOrder | null;
  onClose: () => void;
  onSaved: (updated: WorkOrder) => void;
  onNotify: (msg: string, type?: 'success' | 'warning' | 'error') => void;
}) {
  const [nama, setNama] = useState('');
  const [nopol, setNopol] = useState('');
  const [motor, setMotor] = useState('');
  const [tipeMotor, setTipeMotor] = useState<'' | MotorType>('');
  const [penerima, setPenerima] = useState('');
  const [keluhan, setKeluhan] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !workOrder) return;
    setNama(String(workOrder.nama || ''));
    setNopol(String(workOrder.nopol || ''));
    setMotor(stripMotorTypeTag(workOrder.motor || ''));
    setTipeMotor(extractMotorType(workOrder) || 'Matic/Bebek');
    setPenerima(String(workOrder.penerima || ''));
    setKeluhan(String(workOrder.keluhan === '-' ? '' : workOrder.keluhan || ''));
  }, [open, workOrder]);

  if (!workOrder) return null;

  const isDone = workOrder.status === 'Selesai';
  const normalizedIdWO = normalizeWoId(workOrder.idWO);
  const existingPenerimaCustom =
    Boolean(penerima) &&
    !(WORKSHOP_PENERIMA_LIST as readonly string[]).includes(penerima);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;

    const cleanNama = nama.trim();
    const cleanNopol = nopol.trim().toUpperCase();
    const cleanMotor = motor.trim();
    const cleanKeluhan = keluhan.trim();

    if (!cleanNama || !cleanNopol || !cleanMotor || !penerima) {
      onNotify('Lengkapi data pelanggan, nomor polisi, motor, dan penerima.', 'warning');
      return;
    }
    if (!tipeMotor) {
      onNotify('Pilih jenis motor (Matic/Bebek atau Kopling) terlebih dahulu.', 'warning');
      return;
    }

    const formattedMotor = formatMotorWithType(cleanMotor, tipeMotor);
    const updatedPayload: WorkOrder = {
      ...workOrder,
      idWO: normalizedIdWO,
      tgl: workOrder.tgl,
      nama: cleanNama,
      nopol: cleanNopol,
      motor: formattedMotor,
      tipeMotor,
      keluhan: cleanKeluhan,
      penerima,
      status: workOrder.status || 'Proses',
    };

    setSaving(true);
    try {
      const res = await apiClient.call<{
        status?: string;
        wo?: Partial<WorkOrder>;
      }>('updateWO', {
        idWO: normalizedIdWO,
        tgl: workOrder.tgl,
        obj: updatedPayload,
        requestId: newRequestId(),
      });

      const mergedWo: WorkOrder = {
        ...updatedPayload,
        ...(res?.wo || {}),
        idWO: normalizeWoId(res?.wo?.idWO || normalizedIdWO),
        tgl: res?.wo?.tgl || workOrder.tgl,
        status: res?.wo?.status || updatedPayload.status,
      };

      onNotify(`${mergedWo.idWO} berhasil diperbarui.`, 'success');
      onSaved(mergedWo);
      onClose();
    } catch (err) {
      const error = err as Error & { code?: string };
      if (error.code === 'UNKNOWN_ACTION') {
        onNotify(
          'Fitur edit WO belum aktif di Google Apps Script (aksi updateWO belum tersedia).',
          'error'
        );
      } else if (error.code !== 'STALE_SESSION') {
        onNotify(error.message || 'Gagal memperbarui WO.', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <IosModal
      open={open}
      onClose={onClose}
      title={`Edit ${normalizedIdWO}`}
      maxWidthClass="max-w-[560px]"
      id="wo-edit-modal"
    >
      <form id="wo-edit-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--border)]">
          <div className="flex items-center gap-2 text-xs text-[var(--muted)] tabular-nums">
            <span className="font-mono-code font-bold text-[var(--text)]">{normalizedIdWO}</span>
            <span aria-hidden="true">·</span>
            <span>{labelTgl(workOrder.tgl) || workOrder.tgl || '-'}</span>
          </div>
          <StatusChip
            status={isDone ? 'success' : 'warning'}
            label={isDone ? 'Selesai' : 'Proses'}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1">
            <label htmlFor="edit-wo-nama" className="text-xs font-semibold text-[var(--muted)]">
              Nama pelanggan
            </label>
            <input
              id="edit-wo-nama"
              type="text"
              className="ios-input"
              value={nama}
              onChange={(e) => setNama(e.target.value)}
              required
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="edit-wo-nopol" className="text-xs font-semibold text-[var(--muted)]">
              Nomor polisi
            </label>
            <input
              id="edit-wo-nopol"
              type="text"
              className="ios-input font-mono-code uppercase"
              value={nopol}
              onChange={(e) => setNopol(e.target.value)}
              required
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="edit-wo-motor" className="text-xs font-semibold text-[var(--muted)]">
              Model motor
            </label>
            <input
              id="edit-wo-motor"
              type="text"
              className="ios-input"
              value={motor}
              onChange={(e) => setMotor(e.target.value)}
              required
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="edit-wo-tipe-motor" className="text-xs font-semibold text-[var(--muted)]">
              Jenis motor
            </label>
            <select
              id="edit-wo-tipe-motor"
              className="ios-select"
              value={tipeMotor}
              onChange={(e) => setTipeMotor(e.target.value as '' | MotorType)}
              required
            >
              {MOTOR_TYPES.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1 sm:col-span-2">
            <label htmlFor="edit-wo-penerima" className="text-xs font-semibold text-[var(--muted)]">
              Penerima servis
            </label>
            <select
              id="edit-wo-penerima"
              className="ios-select"
              value={penerima}
              onChange={(e) => setPenerima(e.target.value)}
              required
            >
              <option value="">Pilih penerima</option>
              {WORKSHOP_PENERIMA_LIST.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
              {existingPenerimaCustom && (
                <option key={penerima} value={penerima}>
                  {penerima}
                </option>
              )}
            </select>
          </div>
        </div>

        <div className="space-y-1">
          <label htmlFor="edit-wo-keluhan" className="text-xs font-semibold text-[var(--muted)]">
            Keluhan
          </label>
          <textarea
            id="edit-wo-keluhan"
            className="ios-textarea min-h-[96px]"
            placeholder="Catatan keluhan (opsional)"
            value={keluhan}
            onChange={(e) => setKeluhan(e.target.value)}
          />
        </div>

        <div className="pt-2 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="ios-btn ios-btn-secondary whitespace-nowrap shrink-0"
          >
            Batal
          </button>
          <button
            type="submit"
            id="edit-wo-submit"
            disabled={saving}
            className="ios-btn ios-btn-primary whitespace-nowrap shrink-0"
          >
            <Pencil className="w-4 h-4" />
            <span>{saving ? 'Menyimpan...' : 'Simpan perubahan'}</span>
          </button>
        </div>
      </form>
    </IosModal>
  );
}

/* ---------------- 8. Edit Payment Method & Proof Modal ---------------- */
export function PaymentEditModal({
  open,
  workOrder,
  transaction,
  onClose,
  onSaved,
  onNotify,
}: {
  open: boolean;
  workOrder: WorkOrder | null;
  transaction: TransactionRecord | null;
  onClose: () => void;
  onSaved: (updated: TransactionRecord) => void;
  onNotify: (msg: string, type?: 'success' | 'warning' | 'error') => void;
}) {
  const [metode, setMetode] = useState<'Tunai' | 'QRIS'>('QRIS');
  const [proofImage, setProofImage] = useState('');
  const [compressing, setCompressing] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open && transaction) {
      setMetode(transaction.metode === 'QRIS' ? 'QRIS' : 'Tunai');
      setProofImage('');
      setCompressing(false);
    }
  }, [open, transaction]);

  if (!transaction) return null;

  const existingProofUrl = safeExternalHttpsUrl(transaction.proofUrl);
  const normalizedIdWO = workOrder ? normalizeWoId(workOrder.idWO) : '-';

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setCompressing(true);
    try {
      const dataUrl = await readEvidenceFile(file);
      setProofImage(dataUrl);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal membaca foto.', 'warning');
    } finally {
      setCompressing(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || compressing) return;

    if (metode === 'QRIS' && !proofImage && !existingProofUrl) {
      onNotify('Pembayaran QRIS membutuhkan foto bukti pembayaran.', 'warning');
      return;
    }

    setSaving(true);
    try {
      const res = await apiClient.call<{
        status?: string;
        metode?: string;
        proofUrl?: string;
        transaksi?: Partial<TransactionRecord>;
      }>('updateTransaksi', {
        idTrans: transaction.idTrans,
        idWO: normalizedIdWO,
        tgl: workOrder?.tgl || '',
        metode,
        image: proofImage || '',
        filename: 'bukti.jpg',
        requestId: newRequestId(),
      });

      const updatedTrx: TransactionRecord = {
        ...transaction,
        ...(res?.transaksi || {}),
        idTrans: transaction.idTrans,
        metode: res?.metode || res?.transaksi?.metode || metode,
        proofUrl: res?.proofUrl ?? res?.transaksi?.proofUrl ?? transaction.proofUrl ?? '',
      };

      onNotify(
        `Pembayaran ${normalizedIdWO} diperbarui ke ${updatedTrx.metode}.`,
        'success'
      );
      onSaved(updatedTrx);
      onClose();
    } catch (err) {
      const error = err as Error & { code?: string };
      if (error.code === 'UNKNOWN_ACTION') {
        onNotify(
          'Fitur ubah metode bayar belum aktif di Google Apps Script (aksi updateTransaksi belum tersedia).',
          'error'
        );
      } else if (error.code !== 'STALE_SESSION') {
        onNotify(error.message || 'Gagal memperbarui pembayaran.', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <IosModal
      open={open}
      onClose={onClose}
      title={`Ubah pembayaran ${normalizedIdWO}`}
      maxWidthClass="max-w-[480px]"
      id="payment-edit-modal"
    >
      <form id="payment-edit-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="p-3.5 rounded-2xl bg-[var(--surface-recessed)]/75 space-y-1.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[var(--muted)]">ID Transaksi</span>
            <span className="font-mono-code font-bold">{transaction.idTrans}</span>
          </div>
          {workOrder?.nama && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--muted)]">Pelanggan</span>
              <strong>{workOrder.nama}</strong>
            </div>
          )}
          <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[var(--border)]">
            <span className="font-semibold">Total bayar</span>
            <strong className="text-sm tabular-nums text-[var(--primary)]">
              {rp(transaction.total)}
            </strong>
          </div>
        </div>

        <div className="space-y-1.5">
          <span className="block text-xs font-semibold text-[var(--muted)]">
            Metode pembayaran
          </span>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setMetode('Tunai')}
              className={`ios-btn text-xs ${
                metode === 'Tunai' ? 'ios-btn-primary' : 'ios-btn-secondary'
              }`}
            >
              <Banknote className="w-4 h-4" />
              <span>Tunai</span>
            </button>
            <button
              type="button"
              onClick={() => setMetode('QRIS')}
              className={`ios-btn text-xs ${
                metode === 'QRIS' ? 'ios-btn-primary' : 'ios-btn-secondary'
              }`}
            >
              <QrCode className="w-4 h-4" />
              <span>QRIS</span>
            </button>
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-[var(--muted)]">
              Bukti pembayaran {metode === 'QRIS' ? '(wajib untuk QRIS)' : '(opsional)'}
            </span>
            {proofImage && (
              <button
                type="button"
                onClick={() => setProofImage('')}
                className="text-[var(--danger)] font-semibold bg-transparent border-0 p-0"
              >
                Hapus foto baru
              </button>
            )}
          </div>

          {existingProofUrl && !proofImage && (
            <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[var(--surface-recessed)]/60 text-xs">
              <span className="text-[var(--muted)]">Bukti tersimpan</span>
              <a
                href={existingProofUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-[var(--primary)]"
              >
                <span>Lihat foto</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          )}

          <label
            className={`ios-btn ios-btn-secondary w-full text-xs ${
              compressing ? 'opacity-60 pointer-events-none' : 'cursor-pointer'
            }`}
          >
            <Upload className="w-4 h-4" />
            <span>
              {compressing
                ? 'Mengompres foto...'
                : existingProofUrl || proofImage
                ? 'Ganti foto bukti'
                : 'Pilih foto bukti QRIS'}
            </span>
            <input
              id="edit-payment-proof-input"
              type="file"
              accept="image/*"
              disabled={compressing}
              onChange={handleFileUpload}
              className="hidden"
            />
          </label>
          <p className="text-[11px] text-[var(--muted)] m-0">
            Foto ukuran besar otomatis diperkecil saat dipilih.
          </p>

          {proofImage && (
            <div className="relative rounded-2xl overflow-hidden border border-[var(--glass-border)] bg-black/5">
              <img
                src={proofImage}
                alt="Pratinjau bukti pembayaran baru"
                className="w-full max-h-36 object-cover"
              />
              <span className="absolute bottom-2 left-2 status-chip success backdrop-blur-md">
                <CheckCircle2 className="w-3 h-3" /> Foto siap
              </span>
            </div>
          )}
        </div>

        <div className="pt-2 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="ios-btn ios-btn-secondary whitespace-nowrap shrink-0"
          >
            Batal
          </button>
          <button
            type="submit"
            id="edit-payment-submit"
            disabled={saving || compressing}
            className="ios-btn ios-btn-primary whitespace-nowrap shrink-0"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>{saving ? 'Menyimpan...' : 'Simpan pembayaran'}</span>
          </button>
        </div>
      </form>
    </IosModal>
  );
}

