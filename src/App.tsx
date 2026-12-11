/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ShoppingBag } from 'lucide-react';
import type {
  AuthState,
  CameraTarget,
  CartItem,
  LastTransactionData,
  MotorType,
  PendingProof,
  ProductRow,
  ProofPayload,
  PurchasePeriodPreset,
  PurchaseRow,
  ReportData,
  ReportPreset,
  RouteKey,
  ShopProfile,
  ThemeMode,
  ToastMessage,
  TransactionRecord,
  WorkOrder,
  WorkOrderDetailResponse,
} from './types/lbmm';
import { apiClient } from './utils/api';
import {
  addCartItem,
  computeCartSummary,
  computePresetRange,
  computePurchasePresetRange,
  ETALASE_DEFAULT_PENERIMA,
  extractMotorType,
  formatManualWoId,
  formatMotorWithType,
  getUsedWoNumbers,
  isServiceCategory,
  MANUAL_WO_MAX,
  MANUAL_WO_MIN,
  normalizeWoId,
  remapCartServicesForMotorType,
  updateCartItemQty,
  validateReportData,
} from './utils/business';
import { formatCount, labelTgl, normalizeWhatsAppPhone, rp, todayInTimezone, validDay } from './utils/format';
import {
  EMPTY_WO,
  loadAuth,
  loadEtalaseState,
  loadPendingProof,
  loadSessionState,
  newRequestId,
  writeStored,
} from './utils/storage';
import { LbmmLogoFilter } from './components/LiquidPrimitives';
import { LoginScreen } from './components/LoginScreen';
import { AppShell } from './components/AppShell';
import { HomeView } from './components/HomeView';
import { WoCreateView } from './components/WoCreateView';
import { WoListView } from './components/WoListView';
import { KasirView } from './components/KasirView';
import { EtalaseView } from './components/EtalaseView';
import { InventarisView } from './components/InventarisView';
import { LaporanView } from './components/LaporanView';
import { AbsenView } from './components/AbsenView';
import {
  CameraModal,
  ExpenseModal,
  PaymentConfirmModal,
  PaymentEditModal,
  ProductModal,
  PurchaseModal,
  ReceiptModal,
  WorkOrderEditModal,
} from './components/Modals';

interface ParsedHashRoute {
  route: RouteKey;
  woDetailId: string | null;
  woDetailTgl: string | null;
}

const VALID_ROUTES = new Set<RouteKey>([
  'home',
  'wo',
  'daftar-wo',
  'kasir',
  'etalase',
  'inventaris',
  'laporan',
  'absen',
]);

const ROUTE_TITLES: Record<RouteKey, string> = {
  home: 'Ringkasan',
  wo: 'WO Baru',
  'daftar-wo': 'Daftar WO',
  kasir: 'Kasir',
  etalase: 'Etalase',
  inventaris: 'Inventaris',
  laporan: 'Laporan',
  absen: 'Absen KWU',
};

function parseHashRoute(hash: string): ParsedHashRoute {
  const clean = (hash || '#/').replace(/^#\/?/, '');
  const [rawPath, rawQuery] = clean.split('?');
  const parts = (rawPath || '').split('/').filter(Boolean);
  const head = (parts[0] || 'home') as RouteKey;
  const route: RouteKey = VALID_ROUTES.has(head) ? head : 'home';

  if (route === 'daftar-wo' && parts[1]) {
    const params = new URLSearchParams(rawQuery || '');
    return {
      route,
      woDetailId: decodeURIComponent(parts[1]),
      woDetailTgl: params.get('tgl'),
    };
  }
  return { route, woDetailId: null, woDetailTgl: null };
}

function getInitialTheme(): ThemeMode {
  try {
    return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export default function App() {
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const [auth, setAuth] = useState<AuthState | null>(() => loadAuth());
  const [authError, setAuthError] = useState('');
  const [timezone, setTimezone] = useState('Asia/Jakarta');

  const initialSession = useMemo(() => loadSessionState(), []);
  const [cart, setCart] = useState<CartItem[]>(initialSession.CART);
  const [activeWO, setActiveWO] = useState<WorkOrder>(initialSession.activeWO);
  const [checkoutRequest, setCheckoutRequest] = useState<string | null>(
    initialSession.checkoutRequest
  );

  const initialEtalase = useMemo(() => loadEtalaseState(), []);
  const [etalaseCart, setEtalaseCart] = useState<CartItem[]>(initialEtalase.CART);
  const [etalaseBuyerName, setEtalaseBuyerName] = useState<string>(initialEtalase.buyerName);
  const [etalaseCheckoutRequest, setEtalaseCheckoutRequest] = useState<string | null>(
    initialEtalase.checkoutRequest
  );

  const [pendingProof, setPendingProof] = useState<PendingProof | null>(() =>
    loadPendingProof()
  );

  const [parsedRoute, setParsedRoute] = useState<ParsedHashRoute>(() =>
    parseHashRoute(window.location.hash)
  );
  const [menuOpen, setMenuOpen] = useState(false);

  // Data state
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [profile, setProfile] = useState<ShopProfile>({
    nama: 'LBMM FT-IRS ITS',
    alamat: 'Gedung Teknik Mesin FT-IRS ITS, Surabaya',
    hp: '',
  });
  const [homeReport, setHomeReport] = useState<ReportData | null>(null);
  const [fullReport, setFullReport] = useState<ReportData | null>(null);
  const [todayWOList, setTodayWOList] = useState<WorkOrder[]>([]);
  const [woListDate, setWoListDate] = useState<string>(() => todayInTimezone('Asia/Jakarta'));
  const [woListRows, setWoListRows] = useState<WorkOrder[]>([]);
  const [woDetail, setWoDetail] = useState<WorkOrderDetailResponse | null>(null);

  // Report controls
  const [reportPreset, setReportPreset] = useState<ReportPreset>('month');
  const [reportStart, setReportStart] = useState<string>(
    () => computePresetRange('month', todayInTimezone('Asia/Jakarta')).start
  );
  const [reportEnd, setReportEnd] = useState<string>(() => todayInTimezone('Asia/Jakarta'));

  // Inventaris purchase log controls
  const [purchasePreset, setPurchasePreset] = useState<PurchasePeriodPreset>('30d');
  const [purchaseStart, setPurchaseStart] = useState<string>(
    () => computePurchasePresetRange('30d', todayInTimezone('Asia/Jakarta')).start
  );
  const [purchaseEnd, setPurchaseEnd] = useState<string>(() => todayInTimezone('Asia/Jakarta'));
  const [inventoryPurchases, setInventoryPurchases] = useState<PurchaseRow[] | null>(null);

  // Loading states
  const [loadingHome, setLoadingHome] = useState(false);
  const [loadingProducts, setLoadingProducts] = useState(false);
  const [loadingInventoryPurchases, setLoadingInventoryPurchases] = useState(false);
  const [loadingWoList, setLoadingWoList] = useState(false);
  const [loadingWoDetail, setLoadingWoDetail] = useState(false);
  const [loadingReport, setLoadingReport] = useState(false);
  const [checkingOut, setCheckingOut] = useState(false);
  const [retryingProof, setRetryingProof] = useState(false);

  // Kasir & Evidence states
  const [payMethod, setPayMethod] = useState<'Tunai' | 'QRIS'>('Tunai');
  const [paymentProof, setPaymentProof] = useState<ProofPayload | null>(null);
  const [sendEmail, setSendEmail] = useState(false);
  const [sendWa, setSendWa] = useState(false);
  const [emailInput, setEmailInput] = useState('');
  const [waInput, setWaInput] = useState('');

  // Etalase Direct-Sale Evidence states
  const [etalasePayMethod, setEtalasePayMethod] = useState<'Tunai' | 'QRIS'>('Tunai');
  const [etalasePaymentProof, setEtalasePaymentProof] = useState<ProofPayload | null>(null);
  const [etalaseSendEmail, setEtalaseSendEmail] = useState(false);
  const [etalaseSendWa, setEtalaseSendWa] = useState(false);
  const [etalaseEmailInput, setEtalaseEmailInput] = useState('');
  const [etalaseWaInput, setEtalaseWaInput] = useState('');

  const [purchaseReceiptPhoto, setPurchaseReceiptPhoto] = useState<ProofPayload | null>(null);
  const [attendanceRawPhoto, setAttendanceRawPhoto] = useState('');

  // Modals
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraTarget, setCameraTarget] = useState<CameraTarget>('proof');
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<ProductRow | null>(null);
  const [woEditModalOpen, setWoEditModalOpen] = useState(false);
  const [editingWO, setEditingWO] = useState<WorkOrder | null>(null);
  const [paymentEditOpen, setPaymentEditOpen] = useState(false);
  const [paymentEditContext, setPaymentEditContext] = useState<{
    wo: WorkOrder;
    trx: TransactionRecord;
  } | null>(null);
  const [purchaseModalOpen, setPurchaseModalOpen] = useState(false);
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [confirmPayOpen, setConfirmPayOpen] = useState(false);
  const [confirmPayMode, setConfirmPayMode] = useState<'wo' | 'etalase'>('wo');
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [lastTrxData, setLastTrxData] = useState<LastTransactionData | null>(null);
  const etalaseBackingWoRef = useRef<WorkOrder | null>(null);

  // Toast
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const notify = useCallback(
    (message: string, type: 'success' | 'warning' | 'error' = 'success') => {
      const id = Date.now();
      setToast({ id, message, type });
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = window.setTimeout(() => {
        setToast((cur) => (cur?.id === id ? null : cur));
      }, 3600);
    },
    []
  );

  // Keep authRef fresh for apiClient
  const authRef = useRef<AuthState | null>(auth);
  useEffect(() => {
    authRef.current = auth;
  }, [auth]);

  const handleSessionExpired = useCallback((msg: string) => {
    try {
      sessionStorage.removeItem('lbmm_auth');
    } catch {
      // ignore
    }
    setAuth(null);
    setAuthError(msg);
    apiClient.invalidate(true);
  }, []);

  useEffect(() => {
    apiClient.configure({
      getAuth: () => authRef.current,
      onAuthExpired: handleSessionExpired,
      onTimezone: (tz) => setTimezone(tz),
    });
  }, [handleSessionExpired]);

  // Persist session state
  useEffect(() => {
    writeStored('lbmm_state', {
      CART: cart,
      activeWO,
      checkoutRequest,
    });
  }, [cart, activeWO, checkoutRequest]);

  useEffect(() => {
    writeStored('lbmm_etalase_state', {
      CART: etalaseCart,
      buyerName: etalaseBuyerName,
      checkoutRequest: etalaseCheckoutRequest,
    });
  }, [etalaseCart, etalaseBuyerName, etalaseCheckoutRequest]);

  useEffect(() => {
    writeStored('lbmm_pending_proof', pendingProof);
  }, [pendingProof]);

  // Theme Sync
  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next: ThemeMode = prev === 'dark' ? 'light' : 'dark';
      document.documentElement.dataset.theme = next;
      document.documentElement.classList.toggle('dark', next === 'dark');
      try {
        localStorage.setItem('lbmm_theme', next);
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  // Hash Listener
  useEffect(() => {
    const onHashChange = () => {
      setParsedRoute(parseHashRoute(window.location.hash));
      setMenuOpen(false);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const navigate = useCallback((hash: string) => {
    if (window.location.hash === hash) {
      setParsedRoute(parseHashRoute(hash));
    } else {
      window.location.hash = hash;
    }
  }, []);

  // Kasir guard: require an active WO
  useEffect(() => {
    if (auth && parsedRoute.route === 'kasir' && activeWO.idWO === '-') {
      notify('Buat atau pilih WO untuk membuka kasir.', 'warning');
      navigate('#/wo');
    }
  }, [auth, parsedRoute.route, activeWO.idWO, navigate, notify]);

  // Data Loaders
  const loadProducts = useCallback(
    async (fresh = false) => {
      if (!authRef.current) return;
      setLoadingProducts(true);
      try {
        const res = await apiClient.call<ProductRow[] | { data?: ProductRow[] }>(
          'getProduk',
          fresh ? { fresh: true } : {}
        );
        const list = Array.isArray(res) ? res : Array.isArray(res?.data) ? res.data : [];
        setProducts(list);
      } catch (err) {
        const error = err as Error & { code?: string };
        if (error.code !== 'STALE_SESSION') {
          notify(error.message || 'Gagal memuat produk.', 'error');
        }
      } finally {
        setLoadingProducts(false);
      }
    },
    [notify]
  );

  const loadProfile = useCallback(async () => {
    if (!authRef.current) return;
    try {
      const res = await apiClient.call<Partial<ShopProfile>>('getProfil');
      if (res && (res.nama || res.alamat || res.hp)) {
        setProfile((prev) => ({
          nama: res.nama || prev.nama,
          alamat: res.alamat || prev.alamat,
          hp: res.hp || prev.hp,
        }));
      }
    } catch {
      // keep defaults
    }
  }, []);

  const loadHomeData = useCallback(
    async (fresh = false) => {
      if (!authRef.current) return;
      setLoadingHome(true);
      const today = todayInTimezone(timezone);
      try {
        const [repRaw, woRaw] = await Promise.all([
          apiClient.call('getLaporan', fresh ? { fresh: true } : {}, {
            isHomeRoute: true,
          }),
          apiClient.call<WorkOrder[] | { list?: WorkOrder[]; data?: WorkOrder[] }>('getWOList', {
            tgl: today,
            ...(fresh ? { fresh: true } : {}),
          }),
        ]);
        const validRep = validateReportData(repRaw);
        setHomeReport(validRep);
        const woRows = Array.isArray(woRaw)
          ? woRaw
          : Array.isArray(woRaw?.list)
          ? woRaw.list
          : Array.isArray(woRaw?.data)
          ? woRaw.data
          : [];
        setTodayWOList(woRows);
      } catch (err) {
        const error = err as Error & { code?: string };
        if (error.code !== 'STALE_SESSION') {
          notify(error.message || 'Gagal memuat ringkasan.', 'error');
        }
      } finally {
        setLoadingHome(false);
      }
    },
    [notify, timezone]
  );

  const loadWoList = useCallback(
    async (tgl: string, fresh = false) => {
      if (!authRef.current) return;
      setLoadingWoList(true);
      try {
        const res = await apiClient.call<WorkOrder[] | { list?: WorkOrder[]; data?: WorkOrder[] }>('getWOList', {
          tgl,
          ...(fresh ? { fresh: true } : {}),
        });
        const list = Array.isArray(res)
          ? res
          : Array.isArray(res?.list)
          ? res.list
          : Array.isArray(res?.data)
          ? res.data
          : [];
        setWoListRows(list);
      } catch (err) {
        const error = err as Error & { code?: string };
        if (error.code !== 'STALE_SESSION') {
          notify(error.message || 'Gagal memuat daftar WO.', 'error');
        }
      } finally {
        setLoadingWoList(false);
      }
    },
    [notify]
  );

  const loadTodayWOs = useCallback(async () => {
    if (!authRef.current) return;
    const today = todayInTimezone(timezone);
    try {
      const woRaw = await apiClient.call<WorkOrder[] | { list?: WorkOrder[]; data?: WorkOrder[] }>(
        'getWOList',
        { tgl: today }
      );
      const woRows = Array.isArray(woRaw)
        ? woRaw
        : Array.isArray(woRaw?.list)
        ? woRaw.list
        : Array.isArray(woRaw?.data)
        ? woRaw.data
        : [];
      setTodayWOList(woRows);
    } catch {
      // silent background check for used WO numbers
    }
  }, [timezone]);

  const woDetailSeqRef = useRef(0);

  const loadWoDetail = useCallback(
    async (idWO: string, tgl: string) => {
      if (!authRef.current) return;
      const seq = ++woDetailSeqRef.current;
      setWoDetail(null);
      setLoadingWoDetail(true);
      try {
        const res = await apiClient.call<WorkOrderDetailResponse>('getWODetail', {
          idWO,
          tgl,
        });
        if (seq !== woDetailSeqRef.current) return;
        setWoDetail(res);
      } catch (err) {
        if (seq !== woDetailSeqRef.current) return;
        const error = err as Error & { code?: string };
        if (error.code !== 'STALE_SESSION') {
          notify(error.message || 'Gagal memuat detail WO.', 'error');
        }
        setWoDetail(null);
        navigate('#/daftar-wo');
      } finally {
        if (seq === woDetailSeqRef.current) {
          setLoadingWoDetail(false);
        }
      }
    },
    [navigate, notify]
  );

  const loadFullReport = useCallback(
    async (start: string, end: string, fresh = false) => {
      if (!authRef.current) return;
      setLoadingReport(true);
      try {
        const raw = await apiClient.call('getLaporan', {
          start,
          end,
          ...(fresh ? { fresh: true } : {}),
        });
        setFullReport(validateReportData(raw));
      } catch (err) {
        const error = err as Error & { code?: string };
        if (error.code !== 'STALE_SESSION') {
          notify(error.message || 'Gagal memuat laporan.', 'error');
        }
      } finally {
        setLoadingReport(false);
      }
    },
    [notify]
  );

  const loadInventoryPurchases = useCallback(
    async (start: string, end: string, fresh = false) => {
      if (!authRef.current) return;
      setLoadingInventoryPurchases(true);
      try {
        const raw = await apiClient.call('getLaporan', {
          start,
          end,
          ...(fresh ? { fresh: true } : {}),
        });
        const validated = validateReportData(raw);
        setInventoryPurchases(validated.purchases);
      } catch (err) {
        const error = err as Error & { code?: string };
        if (error.code !== 'STALE_SESSION') {
          notify(error.message || 'Gagal memuat catatan pembelian.', 'error');
        }
      } finally {
        setLoadingInventoryPurchases(false);
      }
    },
    [notify]
  );

  // Initial load on auth
  useEffect(() => {
    if (!auth) return;
    loadProfile();
    loadProducts();
  }, [auth, loadProfile, loadProducts]);

  const productsCountRef = useRef(products.length);
  productsCountRef.current = products.length;
  const fullReportRef = useRef(fullReport);
  fullReportRef.current = fullReport;

  // Route-triggered data loading
  useEffect(() => {
    if (!auth) return;
    const { route, woDetailId, woDetailTgl } = parsedRoute;

    if (route === 'home') {
      loadHomeData();
    } else if (route === 'wo') {
      loadTodayWOs();
    } else if (route === 'daftar-wo') {
      if (woDetailId) {
        const targetTgl = validDay(woDetailTgl) ? woDetailTgl! : woListDate;
        loadWoDetail(woDetailId, targetTgl);
      } else {
        setWoDetail(null);
        loadWoList(woListDate);
      }
    } else if (route === 'kasir' || route === 'etalase') {
      if (!productsCountRef.current) loadProducts();
    } else if (route === 'inventaris') {
      loadProducts();
      loadInventoryPurchases(purchaseStart, purchaseEnd);
      if (!fullReportRef.current) {
        const { start, end } = computePresetRange('month', todayInTimezone(timezone));
        loadFullReport(start, end);
      }
    } else if (route === 'laporan') {
      if (!productsCountRef.current) loadProducts();
      loadFullReport(reportStart, reportEnd);
    }
  }, [
    auth,
    parsedRoute,
    woListDate,
    purchaseStart,
    purchaseEnd,
    reportStart,
    reportEnd,
    timezone,
    loadHomeData,
    loadTodayWOs,
    loadWoDetail,
    loadWoList,
    loadProducts,
    loadInventoryPurchases,
    loadFullReport,
  ]);

  // Auth Actions
  const handleLogin = async (password: string) => {
    const res = await apiClient.call<{
      token: string;
      expiresAt?: number;
      ttlSeconds?: number;
    }>('login', { password });

    const expiresAt =
      res.expiresAt || Date.now() + (Number(res.ttlSeconds || 28800) * 1000);
    const nextAuth: AuthState = { token: res.token, expiresAt };
    writeStored('lbmm_auth', nextAuth);
    setAuthError('');
    setAuth(nextAuth);
  };

  const handleLogout = async () => {
    try {
      await apiClient.call('logout');
    } catch {
      // best effort
    }
    try {
      sessionStorage.removeItem('lbmm_auth');
    } catch {
      // ignore
    }
    setAuth(null);
    apiClient.invalidate(true);
  };

  // Cart & Checkout
  const handleAddProduct = (prod: ProductRow) => {
    const { nextCart, error } = addCartItem(cart, prod);
    if (error) {
      notify(error, 'warning');
      return;
    }
    setCart(nextCart);
    setCheckoutRequest(null);
  };

  const handleUpdateCartQty = (idx: number, delta: number) => {
    const { nextCart, error } = updateCartItemQty(cart, idx, delta, products);
    if (error) {
      notify(error, 'warning');
      return;
    }
    setCart(nextCart);
    setCheckoutRequest(null);
  };

  const handleRemoveCartItem = (idx: number) => {
    setCart((prev) => prev.filter((_, i) => i !== idx));
    setCheckoutRequest(null);
  };

  const handleClearCart = () => {
    setCart([]);
    setCheckoutRequest(null);
  };

  const handleSetActiveMotorType = (nextType: MotorType) => {
    setActiveWO((prev) => ({
      ...prev,
      tipeMotor: nextType,
      motor: formatMotorWithType(prev.motor, nextType),
    }));
    const { nextCart, swappedCount, unmatchedCount } = remapCartServicesForMotorType(
      cart,
      products,
      nextType
    );
    if (swappedCount > 0) {
      setCart(nextCart);
      setCheckoutRequest(null);
    }
    if (unmatchedCount > 0) {
      notify(
        `Jenis motor diubah ke ${nextType}. Periksa item jasa di keranjang.`,
        'warning'
      );
    } else if (swappedCount > 0) {
      notify(`Harga jasa disesuaikan ke ${nextType}.`, 'success');
    }
  };

  const initiateCheckout = () => {
    if (activeWO.idWO === '-') {
      notify('Pilih WO terlebih dahulu.', 'warning');
      navigate('#/wo');
      return;
    }
    if (!cart.length) {
      notify('Tambahkan item servis atau produk terlebih dahulu.', 'warning');
      return;
    }
    if (payMethod === 'QRIS' && !paymentProof) {
      notify('Pembayaran QRIS membutuhkan foto bukti pembayaran.', 'warning');
      return;
    }
    if (sendEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailInput.trim())) {
      notify('Masukkan alamat email pelanggan yang valid.', 'warning');
      return;
    }
    if (sendWa && waInput.trim() && !normalizeWhatsAppPhone(waInput)) {
      notify('Nomor WhatsApp tidak valid.', 'warning');
      return;
    }
    setConfirmPayMode('wo');
    setConfirmPayOpen(true);
  };

  // Etalase Direct-Sale Cart & Checkout
  const handleAddEtalaseProduct = (prod: ProductRow) => {
    if (isServiceCategory(prod[5])) {
      notify('Pembelian etalase hanya untuk oli dan barang fisik.', 'warning');
      return;
    }
    const { nextCart, error } = addCartItem(etalaseCart, prod);
    if (error) {
      notify(error, 'warning');
      return;
    }
    setEtalaseCart(nextCart);
    setEtalaseCheckoutRequest(null);
  };

  const handleUpdateEtalaseCartQty = (idx: number, delta: number) => {
    const { nextCart, error } = updateCartItemQty(etalaseCart, idx, delta, products);
    if (error) {
      notify(error, 'warning');
      return;
    }
    setEtalaseCart(nextCart);
    setEtalaseCheckoutRequest(null);
  };

  const handleRemoveEtalaseCartItem = (idx: number) => {
    setEtalaseCart((prev) => prev.filter((_, i) => i !== idx));
    setEtalaseCheckoutRequest(null);
  };

  const handleClearEtalaseCart = () => {
    setEtalaseCart([]);
    setEtalaseCheckoutRequest(null);
    etalaseBackingWoRef.current = null;
  };

  const initiateEtalaseCheckout = () => {
    if (!etalaseCart.length) {
      notify('Tambahkan oli atau barang etalase terlebih dahulu.', 'warning');
      return;
    }
    if (etalasePayMethod === 'QRIS' && !etalasePaymentProof) {
      notify('Pembayaran QRIS membutuhkan foto bukti pembayaran.', 'warning');
      return;
    }
    if (etalaseSendEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(etalaseEmailInput.trim())) {
      notify('Masukkan alamat email pembeli yang valid.', 'warning');
      return;
    }
    if (etalaseSendWa && etalaseWaInput.trim() && !normalizeWhatsAppPhone(etalaseWaInput)) {
      notify('Nomor WhatsApp tidak valid.', 'warning');
      return;
    }
    setConfirmPayMode('etalase');
    setConfirmPayOpen(true);
  };

  const executeCheckout = async () => {
    if (checkingOut) return;
    const reqId = checkoutRequest || newRequestId();
    if (!checkoutRequest) setCheckoutRequest(reqId);

    const targetWO: WorkOrder = {
      ...activeWO,
      idWO: normalizeWoId(activeWO.idWO),
      tgl: validDay(activeWO.tgl) ? activeWO.tgl : todayInTimezone(timezone),
    };
    const targetCart = [...cart];
    const summary = computeCartSummary(targetCart);
    setCheckingOut(true);
    try {
      const res = await apiClient.call<{
        idTrans?: string;
        idWO?: string;
        tanggal?: string;
        total?: number;
        items?: CartItem[];
        metode?: string;
        proofUrl?: string;
        wo?: Partial<WorkOrder>;
      }>('prosesTransaksi', {
        cart: targetCart,
        total: summary.total,
        metode: payMethod,
        email: sendEmail ? emailInput.trim() : '',
        woInfo: targetWO,
        idWO: targetWO.idWO,
        requestId: reqId,
      });

      const serverWoRaw = String(res.idWO || res.wo?.idWO || '').trim();
      const serverWoId = serverWoRaw ? normalizeWoId(serverWoRaw) : '';
      const serverOverrodeWo =
        Boolean(serverWoId) && serverWoId !== targetWO.idWO;

      const idTrans = res.idTrans || targetWO.idWO;
      let uploadedProofUrl = res.proofUrl || '';
      const proofSnapshot = paymentProof;

      if (proofSnapshot && !uploadedProofUrl) {
        try {
          const uploadRes = await apiClient.call<{ proofUrl?: string; url?: string }>('uploadBukti', {
            idTrans,
            image: proofSnapshot.image,
            filename: proofSnapshot.filename,
          });
          uploadedProofUrl = uploadRes?.proofUrl || uploadRes?.url || '';
          if (!uploadedProofUrl) throw new Error('Foto belum tersimpan.');
          setPendingProof(null);
        } catch {
          setPendingProof({
            idTrans,
            image: proofSnapshot.image,
            filename: proofSnapshot.filename,
          });
          notify('Transaksi tercatat, namun foto gagal diunggah. Anda bisa kirim ulang.', 'warning');
        }
      }

      const resolvedTotal = res.total ?? summary.total;
      const trxSnapshot: LastTransactionData = {
        items: res.items || targetCart,
        total: resolvedTotal,
        wo: { ...targetWO, idWO: serverOverrodeWo ? serverWoId : targetWO.idWO },
        metode: res.metode || payMethod,
        idTrans,
        proofUrl: uploadedProofUrl,
        tanggal: res.tanggal || new Date().toLocaleString('id-ID'),
        waPhone: sendWa ? waInput.trim() : '',
      };

      const completedWoId = trxSnapshot.wo.idWO;
      const markPaid = (rows: WorkOrder[]) =>
        rows.map((row) =>
          normalizeWoId(row.idWO) === completedWoId && (!row.tgl || row.tgl === targetWO.tgl)
            ? { ...row, status: 'Selesai', total: resolvedTotal }
            : row
        );
      setTodayWOList(markPaid);
      setWoListRows(markPaid);

      setLastTrxData(trxSnapshot);
      setConfirmPayOpen(false);
      setReceiptOpen(true);

      // Reset cashier for next customer
      setCart([]);
      setCheckoutRequest(null);
      setActiveWO({ ...EMPTY_WO });
      setPayMethod('Tunai');
      setPaymentProof(null);
      setSendEmail(false);
      setSendWa(false);
      setEmailInput('');
      setWaInput('');

      apiClient.invalidate(true);
      loadProducts(true);
      if (serverOverrodeWo) {
        notify(
          `Server mencatat pembayaran ke ${serverWoId}, bukan ${targetWO.idWO}. Periksa skrip prosesTransaksi.`,
          'warning'
        );
      } else {
        notify(`Pembayaran ${completedWoId} berhasil dicatat.`, 'success');
      }
    } catch (err) {
      const error = err as Error & { code?: string };
      if (error.code === 'PRICE_CHANGED') {
        notify('Harga produk berubah di database. Harga keranjang diperbarui.', 'warning');
        try {
          const freshRes = await apiClient.call<ProductRow[] | { data?: ProductRow[] }>('getProduk', { fresh: true });
          const freshList = Array.isArray(freshRes)
            ? freshRes
            : Array.isArray(freshRes?.data)
            ? freshRes.data
            : [];
          setProducts(freshList);
          setCart((prev) =>
            prev.map((item) => {
              const found = freshList.find((p) => String(p[0]) === String(item.id));
              if (!found) return item;
              const nextPrice = Number(found[3]) || 0;
              return { ...item, harga: nextPrice, subtotal: nextPrice * item.qty };
            })
          );
          setCheckoutRequest(null);
        } catch {
          // ignore
        }
      } else if (error.code !== 'STALE_SESSION') {
        notify(error.message || 'Transaksi belum dapat diproses.', 'error');
      }
    } finally {
      setCheckingOut(false);
    }
  };

  const currentServerToday = homeReport?.today || todayInTimezone(timezone);
  const homeDateLabel = labelTgl(currentServerToday) || currentServerToday;

  const ensureEtalaseBackingWO = async (cleanBuyer: string, reqId: string): Promise<WorkOrder> => {
    const cached = etalaseBackingWoRef.current;
    if (cached && cached.idWO && cached.idWO !== '-' && cached.tgl === currentServerToday) {
      return { ...cached, nama: cleanBuyer };
    }

    const etalaseCode = `ETALASE-${Date.now().toString(36).toUpperCase()}`;
    const baseObj = {
      idWO: etalaseCode,
      nama: cleanBuyer,
      nopol: 'ETALASE',
      motor: 'Pembelian Etalase',
      tipeMotor: 'Matic/Bebek' as const,
      keluhan: 'Pembelian etalase (tanpa WO)',
      penerima: ETALASE_DEFAULT_PENERIMA,
    };

    try {
      const woRes = await apiClient.call<{
        idWO?: string;
        tgl?: string;
        wo?: Partial<WorkOrder>;
      }>('simpanWO', {
        obj: baseObj,
        idWO: etalaseCode,
        requestId: `wo-${reqId}`,
      });
      const resolvedWo: WorkOrder = {
        ...baseObj,
        ...(woRes.wo || {}),
        idWO: woRes.idWO || woRes.wo?.idWO || etalaseCode,
        tgl: woRes.tgl || woRes.wo?.tgl || currentServerToday,
        nama: cleanBuyer,
      };
      etalaseBackingWoRef.current = resolvedWo;
      return resolvedWo;
    } catch (woErr) {
      const err = woErr as Error & { code?: string };
      const msg = String(err.message || '');
      if (
        err.code === 'STALE_SESSION' ||
        err.code === 'AUTH_REQUIRED' ||
        msg.includes('Koneksi') ||
        msg.includes('Server belum dapat dihubungi')
      ) {
        throw woErr;
      }

      // Fallback when GAS simpanWO strictly enforces manual WO numbers 1-50
      let rows = todayWOList;
      try {
        const listRaw = await apiClient.call<WorkOrder[] | { list?: WorkOrder[]; data?: WorkOrder[] }>(
          'getWOList',
          { tgl: currentServerToday, fresh: true }
        );
        rows = Array.isArray(listRaw)
          ? listRaw
          : Array.isArray(listRaw?.list)
          ? listRaw.list
          : Array.isArray(listRaw?.data)
          ? listRaw.data
          : todayWOList;
      } catch {
        // use cached todayWOList
      }

      const used = getUsedWoNumbers(rows);
      let freeNum: number | null = null;
      for (let n = MANUAL_WO_MAX; n >= MANUAL_WO_MIN; n--) {
        if (!used.has(n)) {
          freeNum = n;
          break;
        }
      }
      if (freeNum === null) {
        throw new Error('Slot transaksi harian penuh. Gunakan Kasir WO yang tersedia.');
      }

      const fallbackId = formatManualWoId(freeNum);
      const fallbackObj = {
        ...baseObj,
        idWO: fallbackId,
        nomor: freeNum,
      };
      const fbRes = await apiClient.call<{
        idWO?: string;
        tgl?: string;
        wo?: Partial<WorkOrder>;
      }>('simpanWO', {
        obj: fallbackObj,
        idWO: fallbackId,
        nomorWO: freeNum,
        requestId: `wo-fb-${reqId}`,
      });
      const resolvedWo: WorkOrder = {
        ...fallbackObj,
        ...(fbRes.wo || {}),
        idWO: fbRes.idWO || fbRes.wo?.idWO || fallbackId,
        tgl: fbRes.tgl || fbRes.wo?.tgl || currentServerToday,
        nama: cleanBuyer,
      };
      etalaseBackingWoRef.current = resolvedWo;
      return resolvedWo;
    }
  };

  const executeEtalaseCheckout = async () => {
    if (checkingOut) return;
    const reqId = etalaseCheckoutRequest || newRequestId();
    if (!etalaseCheckoutRequest) setEtalaseCheckoutRequest(reqId);

    const cleanBuyer = etalaseBuyerName.trim() || 'Pelanggan Etalase';
    const summary = computeCartSummary(etalaseCart);
    setCheckingOut(true);
    try {
      const directWoInfo = await ensureEtalaseBackingWO(cleanBuyer, reqId);

      const res = await apiClient.call<{
        idTrans?: string;
        tanggal?: string;
        total?: number;
        items?: CartItem[];
        metode?: string;
        proofUrl?: string;
      }>('prosesTransaksi', {
        cart: etalaseCart,
        total: summary.total,
        metode: etalasePayMethod,
        email: etalaseSendEmail ? etalaseEmailInput.trim() : '',
        woInfo: directWoInfo,
        directSale: true,
        requestId: reqId,
      });

      const idTrans = res.idTrans || `ETL-${Date.now().toString().slice(-6)}`;
      let uploadedProofUrl = res.proofUrl || '';
      const proofSnapshot = etalasePaymentProof;

      if (proofSnapshot && !uploadedProofUrl) {
        try {
          const uploadRes = await apiClient.call<{ proofUrl?: string; url?: string }>('uploadBukti', {
            idTrans,
            image: proofSnapshot.image,
            filename: proofSnapshot.filename,
          });
          uploadedProofUrl = uploadRes?.proofUrl || uploadRes?.url || '';
          if (!uploadedProofUrl) throw new Error('Foto belum tersimpan.');
          setPendingProof(null);
        } catch {
          setPendingProof({
            idTrans,
            image: proofSnapshot.image,
            filename: proofSnapshot.filename,
          });
          notify('Transaksi tercatat, namun foto gagal diunggah. Anda bisa kirim ulang.', 'warning');
        }
      }

      const trxSnapshot: LastTransactionData = {
        items: res.items || [...etalaseCart],
        total: res.total ?? summary.total,
        wo: directWoInfo,
        metode: res.metode || etalasePayMethod,
        idTrans,
        proofUrl: uploadedProofUrl,
        tanggal: res.tanggal || new Date().toLocaleString('id-ID'),
        waPhone: etalaseSendWa ? etalaseWaInput.trim() : '',
        isDirectSale: true,
      };

      setLastTrxData(trxSnapshot);
      setConfirmPayOpen(false);
      setReceiptOpen(true);

      // Reset Etalase cart for next direct buyer
      etalaseBackingWoRef.current = null;
      setEtalaseCart([]);
      setEtalaseBuyerName('');
      setEtalaseCheckoutRequest(null);
      setEtalasePayMethod('Tunai');
      setEtalasePaymentProof(null);
      setEtalaseSendEmail(false);
      setEtalaseSendWa(false);
      setEtalaseEmailInput('');
      setEtalaseWaInput('');

      apiClient.invalidate(true);
      loadProducts(true);
      notify('Pembelian etalase berhasil dicatat.', 'success');
    } catch (err) {
      const error = err as Error & { code?: string };
      if (error.code === 'PRICE_CHANGED') {
        notify('Harga produk berubah di database. Harga keranjang diperbarui.', 'warning');
        try {
          const freshRes = await apiClient.call<ProductRow[] | { data?: ProductRow[] }>('getProduk', { fresh: true });
          const freshList = Array.isArray(freshRes)
            ? freshRes
            : Array.isArray(freshRes?.data)
            ? freshRes.data
            : [];
          setProducts(freshList);
          setEtalaseCart((prev) =>
            prev.map((item) => {
              const found = freshList.find((p) => String(p[0]) === String(item.id));
              if (!found) return item;
              const nextPrice = Number(found[3]) || 0;
              return { ...item, harga: nextPrice, subtotal: nextPrice * item.qty };
            })
          );
          setEtalaseCheckoutRequest(null);
        } catch {
          // ignore
        }
      } else if (error.code !== 'STALE_SESSION') {
        if (String(error.message || '').toLowerCase().includes('wo tidak ditemukan')) {
          etalaseBackingWoRef.current = null;
        }
        notify(error.message || 'Transaksi belum dapat diproses.', 'error');
      }
    } finally {
      setCheckingOut(false);
    }
  };

  const handleRetryProof = async () => {
    if (!pendingProof || retryingProof) return;
    setRetryingProof(true);
    try {
      const uploadRes = await apiClient.call<{ proofUrl?: string; url?: string }>('uploadBukti', {
        idTrans: pendingProof.idTrans,
        image: pendingProof.image,
        filename: pendingProof.filename,
      });
      if (!uploadRes?.proofUrl && !uploadRes?.url) {
        throw new Error('Foto belum tersimpan.');
      }
      setPendingProof(null);
      notify('Foto bukti pembayaran berhasil dikirim ulang.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal mengirim ulang foto.', 'error');
    } finally {
      setRetryingProof(false);
    }
  };

  const handleCameraCaptured = (dataUrl: string) => {
    if (cameraTarget === 'proof') {
      setPaymentProof({ image: dataUrl, filename: 'bukti.jpg' });
    } else if (cameraTarget === 'etalaseProof') {
      setEtalasePaymentProof({ image: dataUrl, filename: 'bukti.jpg' });
    } else if (cameraTarget === 'purchase') {
      setPurchaseReceiptPhoto({ image: dataUrl, filename: 'nota-pembelian.jpg' });
    } else if (cameraTarget === 'attendance') {
      setAttendanceRawPhoto(dataUrl);
    }
  };

  const cartSummary = useMemo(() => computeCartSummary(cart), [cart]);
  const etalaseCartSummary = useMemo(() => computeCartSummary(etalaseCart), [etalaseCart]);

  return (
    <>
      <LbmmLogoFilter />

      {!auth ? (
        <LoginScreen
          theme={theme}
          onToggleTheme={toggleTheme}
          onLogin={handleLogin}
          initialError={authError}
        />
      ) : (
        <AppShell
          route={parsedRoute.route}
          pageTitle={ROUTE_TITLES[parsedRoute.route]}
          homeDateLabel={homeDateLabel}
          theme={theme}
          onToggleTheme={toggleTheme}
          onLogout={handleLogout}
          menuOpen={menuOpen}
          onSetMenuOpen={setMenuOpen}
          pendingProof={pendingProof}
          onRetryProof={handleRetryProof}
          retryingProof={retryingProof}
          mobileCartSlot={
            parsedRoute.route === 'kasir' || parsedRoute.route === 'etalase' ? (
              <div className="lg:hidden fixed bottom-0 left-0 right-0 z-20 px-3 pb-[max(8px,env(safe-area-inset-bottom))] pointer-events-none">
                <div className="pointer-events-auto max-w-md mx-auto glass-chrome rounded-[22px] h-[58px] px-3.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-9 h-9 rounded-xl bg-[var(--accent-soft)] text-[var(--primary)] flex items-center justify-center shrink-0">
                      <ShoppingBag className="w-4 h-4" />
                    </span>
                    <div className="min-w-0 leading-tight">
                      <div className="text-[11px] font-semibold text-[var(--muted)] tabular-nums">
                        {formatCount(
                          parsedRoute.route === 'etalase'
                            ? etalaseCartSummary.totalQty
                            : cartSummary.totalQty
                        )}{' '}
                        item
                      </div>
                      <div className="text-sm font-extrabold tabular-nums truncate">
                        {rp(
                          parsedRoute.route === 'etalase'
                            ? etalaseCartSummary.total
                            : cartSummary.total
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        document
                          .getElementById(
                            parsedRoute.route === 'etalase'
                              ? 'etalase-cart-panel'
                              : 'kasir-cart-panel'
                          )
                          ?.scrollIntoView({ behavior: 'smooth' })
                      }
                      className="ios-btn ios-btn-secondary min-h-[38px] px-3 text-xs"
                    >
                      {parsedRoute.route === 'etalase' ? 'Keranjang' : 'Pesanan'}
                    </button>
                    <button
                      type="button"
                      disabled={
                        checkingOut ||
                        !(parsedRoute.route === 'etalase' ? etalaseCart.length : cart.length)
                      }
                      onClick={
                        parsedRoute.route === 'etalase'
                          ? initiateEtalaseCheckout
                          : initiateCheckout
                      }
                      className="ios-btn ios-btn-primary min-h-[38px] px-3.5 text-xs"
                    >
                      Bayar
                    </button>
                  </div>
                </div>
              </div>
            ) : undefined
          }
        >
          {parsedRoute.route === 'home' && (
            <HomeView
              report={homeReport}
              products={products}
              todayWOList={todayWOList}
              loading={loadingHome}
              onRefresh={() => {
                apiClient.invalidate(true);
                loadHomeData(true);
                loadProducts(true);
              }}
              onSelectWOForDetail={(wo) =>
                navigate(`#/daftar-wo/${encodeURIComponent(wo.idWO)}?tgl=${wo.tgl}`)
              }
            />
          )}

          {parsedRoute.route === 'wo' && (
            <WoCreateView
              todayWOList={todayWOList}
              onNotify={notify}
              onCreated={(createdWo) => {
                const normalizedCreated: WorkOrder = {
                  ...createdWo,
                  idWO: normalizeWoId(createdWo.idWO),
                  tgl: validDay(createdWo.tgl) ? createdWo.tgl : currentServerToday,
                };
                setActiveWO(normalizedCreated);
                setTodayWOList((prev) => [
                  normalizedCreated,
                  ...prev.filter((w) => normalizeWoId(w.idWO) !== normalizedCreated.idWO),
                ]);
                if (woListDate === normalizedCreated.tgl) {
                  setWoListRows((prev) => [
                    normalizedCreated,
                    ...prev.filter((w) => normalizeWoId(w.idWO) !== normalizedCreated.idWO),
                  ]);
                }
                setCart([]);
                setCheckoutRequest(null);
                setConfirmPayOpen(false);
                setPayMethod('Tunai');
                setPaymentProof(null);
                setSendEmail(false);
                setSendWa(false);
                setEmailInput('');
                setWaInput('');
                apiClient.invalidate(true);
                navigate('#/kasir');
              }}
            />
          )}

          {parsedRoute.route === 'daftar-wo' && (
            <WoListView
              date={woListDate}
              today={currentServerToday}
              rows={woListRows}
              loading={loadingWoList}
              detail={woDetail}
              detailLoading={loadingWoDetail}
              onChangeDate={(nextDate) => setWoListDate(nextDate)}
              onRefreshList={() => loadWoList(woListDate, true)}
              onOpenDetail={(idWO, tgl) =>
                navigate(`#/daftar-wo/${encodeURIComponent(idWO)}?tgl=${tgl}`)
              }
              onBackToList={() => {
                setWoDetail(null);
                navigate('#/daftar-wo');
              }}
              onOpenCashierWithWO={(wo) => {
                const normalizedWo: WorkOrder = {
                  ...wo,
                  idWO: normalizeWoId(wo.idWO),
                  tgl: validDay(wo.tgl) ? wo.tgl : woListDate || currentServerToday,
                };
                setActiveWO(normalizedWo);
                setCart([]);
                setCheckoutRequest(null);
                setConfirmPayOpen(false);
                setPayMethod('Tunai');
                setPaymentProof(null);
                setSendEmail(false);
                setSendWa(false);
                setEmailInput('');
                setWaInput('');
                navigate('#/kasir');
              }}
              onEditWO={(wo) => {
                setEditingWO({
                  ...wo,
                  idWO: normalizeWoId(wo.idWO),
                  tgl: validDay(wo.tgl) ? wo.tgl : woListDate || currentServerToday,
                });
                setWoEditModalOpen(true);
              }}
              onEditPayment={(wo, trx) => {
                setPaymentEditContext({
                  wo: {
                    ...wo,
                    idWO: normalizeWoId(wo.idWO),
                    tgl: validDay(wo.tgl) ? wo.tgl : woListDate || currentServerToday,
                  },
                  trx,
                });
                setPaymentEditOpen(true);
              }}
              onViewReceipt={(trx) => {
                setLastTrxData(trx);
                setReceiptOpen(true);
              }}
            />
          )}

          {parsedRoute.route === 'kasir' && activeWO.idWO !== '-' && (
            <KasirView
              activeWO={activeWO}
              products={products}
              cart={cart}
              payMethod={payMethod}
              paymentProof={paymentProof}
              loadingProducts={loadingProducts}
              checkingOut={checkingOut}
              sendEmail={sendEmail}
              sendWa={sendWa}
              emailInput={emailInput}
              waInput={waInput}
              onSetPayMethod={setPayMethod}
              onAddProduct={handleAddProduct}
              onUpdateCartQty={handleUpdateCartQty}
              onRemoveCartItem={handleRemoveCartItem}
              onClearCart={handleClearCart}
              onSetPaymentProof={setPaymentProof}
              onOpenCamera={() => {
                setCameraTarget('proof');
                setCameraOpen(true);
              }}
              onRefreshProducts={() => loadProducts(true)}
              onSetSendEmail={setSendEmail}
              onSetSendWa={setSendWa}
              onSetEmailInput={setEmailInput}
              onSetWaInput={setWaInput}
              onSetActiveMotorType={handleSetActiveMotorType}
              onEditActiveWO={() => {
                setEditingWO({
                  ...activeWO,
                  idWO: normalizeWoId(activeWO.idWO),
                  tgl: validDay(activeWO.tgl) ? activeWO.tgl : currentServerToday,
                });
                setWoEditModalOpen(true);
              }}
              onCheckout={initiateCheckout}
              onNotify={notify}
            />
          )}

          {parsedRoute.route === 'etalase' && (
            <EtalaseView
              products={products}
              cart={etalaseCart}
              buyerName={etalaseBuyerName}
              payMethod={etalasePayMethod}
              paymentProof={etalasePaymentProof}
              loadingProducts={loadingProducts}
              checkingOut={checkingOut}
              sendEmail={etalaseSendEmail}
              sendWa={etalaseSendWa}
              emailInput={etalaseEmailInput}
              waInput={etalaseWaInput}
              onChangeBuyerName={setEtalaseBuyerName}
              onSetPayMethod={setEtalasePayMethod}
              onAddProduct={handleAddEtalaseProduct}
              onUpdateCartQty={handleUpdateEtalaseCartQty}
              onRemoveCartItem={handleRemoveEtalaseCartItem}
              onClearCart={handleClearEtalaseCart}
              onSetPaymentProof={setEtalasePaymentProof}
              onOpenCamera={() => {
                setCameraTarget('etalaseProof');
                setCameraOpen(true);
              }}
              onRefreshProducts={() => loadProducts(true)}
              onSetSendEmail={setEtalaseSendEmail}
              onSetSendWa={setEtalaseSendWa}
              onSetEmailInput={setEtalaseEmailInput}
              onSetWaInput={setEtalaseWaInput}
              onCheckout={initiateEtalaseCheckout}
              onNotify={notify}
            />
          )}

          {parsedRoute.route === 'inventaris' && (
            <InventarisView
              products={products}
              topProducts={fullReport?.topProducts || homeReport?.topProducts || []}
              purchases={inventoryPurchases ?? fullReport?.purchases ?? []}
              loading={loadingProducts}
              loadingPurchases={loadingInventoryPurchases}
              purchasePreset={purchasePreset}
              purchaseStart={purchaseStart}
              purchaseEnd={purchaseEnd}
              serverToday={currentServerToday}
              onRefresh={() => loadProducts(true)}
              onSelectPurchasePreset={(p) => {
                setPurchasePreset(p);
                if (p !== 'custom') {
                  const next = computePurchasePresetRange(p, currentServerToday);
                  setPurchaseStart(next.start);
                  setPurchaseEnd(next.end);
                }
              }}
              onChangePurchaseRange={(start, end) => {
                setPurchasePreset('custom');
                setPurchaseStart(start);
                setPurchaseEnd(end);
              }}
              onRefreshPurchases={() => loadInventoryPurchases(purchaseStart, purchaseEnd, true)}
              onAddProduct={() => {
                setEditingProduct(null);
                setProductModalOpen(true);
              }}
              onEditProduct={(row) => {
                setEditingProduct(row);
                setProductModalOpen(true);
              }}
              onOpenPurchase={() => setPurchaseModalOpen(true)}
            />
          )}

          {parsedRoute.route === 'laporan' && (
            <LaporanView
              report={fullReport}
              products={products}
              loading={loadingReport}
              preset={reportPreset}
              customStart={reportStart}
              customEnd={reportEnd}
              onSelectPreset={(p) => {
                setReportPreset(p);
                if (p !== 'custom') {
                  const next = computePresetRange(p, currentServerToday);
                  setReportStart(next.start);
                  setReportEnd(next.end);
                }
              }}
              onChangeCustomRange={(start, end) => {
                setReportStart(start);
                setReportEnd(end);
              }}
              onRefresh={() => loadFullReport(reportStart, reportEnd, true)}
              onOpenExpense={() => setExpenseModalOpen(true)}
              onOpenWODetail={(wo) =>
                navigate(`#/daftar-wo/${encodeURIComponent(wo.idWO)}?tgl=${wo.tgl}`)
              }
            />
          )}

          {parsedRoute.route === 'absen' && (
            <AbsenView
              rawPhoto={attendanceRawPhoto}
              onSetRawPhoto={setAttendanceRawPhoto}
              onOpenCamera={() => {
                setCameraTarget('attendance');
                setCameraOpen(true);
              }}
              onNotify={notify}
            />
          )}
        </AppShell>
      )}

      {/* Modals */}
      <CameraModal
        open={cameraOpen}
        target={cameraTarget}
        onClose={() => setCameraOpen(false)}
        onCaptured={handleCameraCaptured}
        onNotify={notify}
      />

      <ProductModal
        open={productModalOpen}
        products={products}
        editingProduct={editingProduct}
        onClose={() => setProductModalOpen(false)}
        onSaved={() => loadProducts(true)}
        onNotify={notify}
      />

      <WorkOrderEditModal
        open={woEditModalOpen}
        workOrder={editingWO}
        onClose={() => setWoEditModalOpen(false)}
        onSaved={(updatedWo) => {
          const normalizedUpdated: WorkOrder = {
            ...updatedWo,
            idWO: normalizeWoId(updatedWo.idWO),
            tgl: validDay(updatedWo.tgl) ? updatedWo.tgl : woListDate || currentServerToday,
          };
          const patchList = (rows: WorkOrder[]) =>
            rows.map((row) =>
              normalizeWoId(row.idWO) === normalizedUpdated.idWO &&
              (!row.tgl || row.tgl === normalizedUpdated.tgl)
                ? { ...row, ...normalizedUpdated }
                : row
            );
          setTodayWOList(patchList);
          setWoListRows(patchList);
          setWoDetail((prev) =>
            prev &&
            normalizeWoId(prev.wo.idWO) === normalizedUpdated.idWO &&
            (!prev.wo.tgl || prev.wo.tgl === normalizedUpdated.tgl)
              ? { ...prev, wo: { ...prev.wo, ...normalizedUpdated } }
              : prev
          );
          if (
            normalizeWoId(activeWO.idWO) === normalizedUpdated.idWO &&
            (!activeWO.tgl || activeWO.tgl === normalizedUpdated.tgl)
          ) {
            const prevType = extractMotorType(activeWO);
            const nextType = extractMotorType(normalizedUpdated);
            setActiveWO((prev) => ({ ...prev, ...normalizedUpdated }));
            if (nextType && prevType && nextType !== prevType && cart.length > 0) {
              const { nextCart, swappedCount } = remapCartServicesForMotorType(
                cart,
                products,
                nextType
              );
              if (swappedCount > 0) {
                setCart(nextCart);
                setCheckoutRequest(null);
              }
            }
          }
          setLastTrxData((prev) =>
            prev &&
            normalizeWoId(prev.wo.idWO) === normalizedUpdated.idWO &&
            (!prev.wo.tgl || prev.wo.tgl === normalizedUpdated.tgl)
              ? { ...prev, wo: { ...prev.wo, ...normalizedUpdated } }
              : prev
          );
          apiClient.invalidate(true);
          if (parsedRoute.route === 'daftar-wo') {
            if (parsedRoute.woDetailId) {
              loadWoDetail(normalizedUpdated.idWO, normalizedUpdated.tgl);
            } else {
              loadWoList(woListDate, true);
            }
          }
        }}
        onNotify={notify}
      />

      <PaymentEditModal
        open={paymentEditOpen}
        workOrder={paymentEditContext?.wo || null}
        transaction={paymentEditContext?.trx || null}
        onClose={() => setPaymentEditOpen(false)}
        onSaved={(updatedTrx) => {
          const targetWo = paymentEditContext?.wo;
          setWoDetail((prev) =>
            prev && prev.transaksi?.idTrans === updatedTrx.idTrans
              ? { ...prev, transaksi: { ...prev.transaksi, ...updatedTrx } }
              : prev
          );
          if (targetWo) {
            const patchMethod = (rows: WorkOrder[]) =>
              rows.map((row) =>
                normalizeWoId(row.idWO) === normalizeWoId(targetWo.idWO) &&
                (!row.tgl || row.tgl === targetWo.tgl)
                  ? { ...row, metode: updatedTrx.metode }
                  : row
              );
            setWoListRows(patchMethod);
            setTodayWOList(patchMethod);
          }
          setLastTrxData((prev) =>
            prev && prev.idTrans === updatedTrx.idTrans
              ? {
                  ...prev,
                  metode: updatedTrx.metode,
                  proofUrl: updatedTrx.proofUrl ?? prev.proofUrl,
                }
              : prev
          );
          apiClient.invalidate(true);
          if (targetWo && parsedRoute.route === 'daftar-wo' && parsedRoute.woDetailId) {
            loadWoDetail(targetWo.idWO, targetWo.tgl);
          }
          if (fullReportRef.current) {
            loadFullReport(reportStart, reportEnd, true);
          }
        }}
        onNotify={notify}
      />

      <PurchaseModal
        open={purchaseModalOpen}
        products={products}
        receiptPhoto={purchaseReceiptPhoto}
        onSetReceiptPhoto={setPurchaseReceiptPhoto}
        onOpenCamera={() => {
          setCameraTarget('purchase');
          setCameraOpen(true);
        }}
        onClose={() => {
          setPurchaseModalOpen(false);
          setPurchaseReceiptPhoto(null);
        }}
        onSaved={() => {
          loadProducts(true);
          loadInventoryPurchases(purchaseStart, purchaseEnd, true);
          if (parsedRoute.route === 'laporan' || fullReportRef.current) {
            loadFullReport(reportStart, reportEnd, true);
          }
        }}
        onNotify={notify}
      />

      <ExpenseModal
        open={expenseModalOpen}
        onClose={() => setExpenseModalOpen(false)}
        onSaved={() => loadFullReport(reportStart, reportEnd, true)}
        onNotify={notify}
      />

      <PaymentConfirmModal
        open={confirmPayOpen}
        customer={
          confirmPayMode === 'etalase'
            ? etalaseBuyerName.trim() || 'Pelanggan Etalase'
            : activeWO.nama
        }
        woId={confirmPayMode === 'etalase' ? 'NON-WO' : activeWO.idWO}
        isDirectSale={confirmPayMode === 'etalase'}
        total={confirmPayMode === 'etalase' ? etalaseCartSummary.total : cartSummary.total}
        method={confirmPayMode === 'etalase' ? etalasePayMethod : payMethod}
        hasProof={Boolean(confirmPayMode === 'etalase' ? etalasePaymentProof : paymentProof)}
        processing={checkingOut}
        onClose={() => setConfirmPayOpen(false)}
        onConfirm={confirmPayMode === 'etalase' ? executeEtalaseCheckout : executeCheckout}
      />

      <ReceiptModal
        open={receiptOpen}
        data={lastTrxData}
        profile={profile}
        defaultWaPhone={lastTrxData?.waPhone || ''}
        onClose={() => setReceiptOpen(false)}
        onNotify={notify}
      />

      {/* iOS Liquid Glass Floating Toast Pill */}
      {toast && (
        <div
          id="toast"
          role="status"
          aria-live="polite"
          className={`fixed left-1/2 -translate-x-1/2 bottom-20 lg:bottom-6 z-[60] max-w-[92vw] sm:max-w-md px-4 py-2.5 rounded-full glass-chrome text-xs md:text-sm font-semibold shadow-[var(--shadow-md)] flex items-center gap-2 ${
            toast.type === 'error'
              ? 'text-[var(--danger)] border-[var(--accent-border)]'
              : toast.type === 'warning'
              ? 'text-[var(--warning)] border-[var(--warning-bright)]/40'
              : 'text-[var(--text)]'
          }`}
        >
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              toast.type === 'error'
                ? 'bg-[var(--primary)]'
                : toast.type === 'warning'
                ? 'bg-[var(--warning-bright)]'
                : 'bg-[var(--success-bright)]'
            }`}
          />
          <span>{toast.message}</span>
        </div>
      )}
    </>
  );
}
