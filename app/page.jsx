'use client';
import { useEffect, useRef, useState } from 'react';
import { getDb } from '../lib/firebase';
import {
  collection,
  doc,
  setDoc,
  updateDoc,
  onSnapshot,
  query,
  orderBy,
  writeBatch,
  increment,
} from 'firebase/firestore';

/* ================= Dashboard Keluarga Durian — Admin =================
   Dashboard admin TANPA login — langsung terbuka ke dashboard.
   Data (produk, pesanan, pengaturan) dibaca real-time dari Firestore proyek
   keluarga-durian, SAMA dengan aplikasi jualan Keluarga Durian.
   Tidak ada localStorage untuk data pesanan/produk. */

const STOK_TIPIS = 10; // stok < 10 dianggap menipis

/* ================= Helper ================= */
function hariIni() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}
function fmtTanggal(iso) {
  if (!iso) return '-';
  const p = iso.split('-');
  return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : iso;
}
function rupiah(n) {
  return 'Rp' + Number(n || 0).toLocaleString('id-ID');
}
function sapaan() {
  const h = new Date().getHours();
  if (h < 11) return 'Selamat pagi';
  if (h < 15) return 'Selamat siang';
  if (h < 19) return 'Selamat sore';
  return 'Selamat malam';
}
/* dibuatPada bisa berupa Firestore Timestamp, angka ms, atau string ISO —
   normalisasi jadi {tanggal: 'YYYY-MM-DD', jam: 'HH:MM'} (waktu lokal). */
function waktuOrder(p) {
  if (p.tanggal) {
    return { tanggal: p.tanggal, jam: p.jam || '' };
  }
  const v = p.dibuatPada;
  let d = null;
  if (!v) return { tanggal: '', jam: '' };
  if (typeof v.toDate === 'function') d = v.toDate();
  else if (typeof v === 'number') d = new Date(v);
  else if (typeof v === 'string') d = new Date(v);
  else if (v && typeof v.seconds === 'number') d = new Date(v.seconds * 1000);
  if (!d || Number.isNaN(d.getTime())) return { tanggal: '', jam: '' };
  return {
    tanggal: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
      d.getDate()
    ).padStart(2, '0')}`,
    jam: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(
      2,
      '0'
    )}`,
  };
}
function namaPelanggan(p) {
  if (!p.pelanggan) return '-';
  if (typeof p.pelanggan === 'string') return p.pelanggan;
  return p.pelanggan.nama || '-';
}
function hpPelanggan(p) {
  if (p.pelanggan && typeof p.pelanggan === 'object') return p.pelanggan.hp || p.hp || '';
  return p.hp || '';
}
function alamatPelanggan(p) {
  if (p.pelanggan && typeof p.pelanggan === 'object')
    return p.pelanggan.alamat || p.alamat || '';
  return p.alamat || '';
}
function idItem(it) {
  return it.id || it.produkId || it.produk_id || null;
}
function qtyItem(it) {
  return Number(it.qty || it.jumlah || 1);
}
/* Foto produk: pakai field `foto` dari Firestore apa adanya
   (seed: "/produk/musang-king.webp"). Kalau hanya nama file, lengkapi
   dengan folder /produk/. */
function fotoProduk(pr) {
  const f = (pr.foto || '').trim();
  if (!f) return '';
  if (f.startsWith('/') || f.startsWith('http')) return f;
  return '/produk/' + f;
}

const BADGE_STATUS = {
  Diproses: 'badge-diproses',
  Dikemas: 'badge-dikemas',
  Dikirim: 'badge-dikirim',
  Selesai: 'badge-selesai',
  Dibatalkan: 'badge-batal',
};

/* ================= Ikon SVG kecil ================= */
function Icon({ size = 22, color = 'currentColor', children }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}
const IconHome = (p) => (
  <Icon {...p}>
    <path d="M3 10.5 12 3l9 7.5" />
    <path d="M5 9.5V21h14V9.5" />
  </Icon>
);
const IconList = (p) => (
  <Icon {...p}>
    <path d="M8 6h13M8 12h13M8 18h13" />
    <path d="M3.5 6h.01M3.5 12h.01M3.5 18h.01" />
  </Icon>
);
const IconBox = (p) => (
  <Icon {...p}>
    <path d="M21 8 12 3 3 8v8l9 5 9-5V8z" />
    <path d="M3 8l9 5 9-5M12 13v8" />
  </Icon>
);
const IconGear = (p) => (
  <Icon {...p}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
  </Icon>
);
const IconWallet = (p) => (
  <Icon {...p}>
    <path d="M20 7H4a2 2 0 0 1 0-4h14v4" />
    <path d="M20 7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5" />
    <path d="M16 13h.01" />
  </Icon>
);
const IconClock = (p) => (
  <Icon {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" />
  </Icon>
);
const IconPin = (p) => (
  <Icon {...p}>
    <path d="M12 21s-7-5.5-7-11a7 7 0 0 1 14 0c0 5.5-7 11-7 11z" />
    <circle cx="12" cy="10" r="2.5" />
  </Icon>
);
const IconCheck = (p) => (
  <Icon {...p}>
    <path d="M20 6 9 17l-5-5" />
  </Icon>
);
const IconX = (p) => (
  <Icon {...p}>
    <path d="M18 6 6 18M6 6l12 12" />
  </Icon>
);
const IconPlus = (p) => (
  <Icon {...p}>
    <path d="M12 5v14M5 12h14" />
  </Icon>
);
const IconChart = (p) => (
  <Icon {...p}>
    <path d="M3 3v18h18" />
    <path d="M7 15v3M12 10v8M17 6v12" />
  </Icon>
);
const IconTruck = (p) => (
  <Icon {...p}>
    <path d="M1 8h13v8H1zM14 11h4l3 3v2h-7z" />
    <circle cx="6" cy="18" r="1.8" />
    <circle cx="17" cy="18" r="1.8" />
  </Icon>
);

export default function Dashboard() {
  const [produk, setProduk] = useState([]);
  const [pesanan, setPesanan] = useState([]);
  const [pengaturan, setPengaturan] = useState({
    namaToko: 'Keluarga Durian',
    waPenjual: '6285640066545',
    alamat: 'Purworejo, Jawa Tengah (alamat lengkap menyusul)',
    ongkirSameDay: 25000,
    ongkirReguler: 15000,
  });
  const [ready, setReady] = useState(false);
  const [errFb, setErrFb] = useState('');
  const [tab, setTab] = useState('beranda');
  const [slide, setSlide] = useState(0);
  const [filterTanggal, setFilterTanggal] = useState(hariIni());
  const [filterStatus, setFilterStatus] = useState('Semua');
  const [stokMasuk, setStokMasuk] = useState({});
  const [editHarga, setEditHarga] = useState({});
  const [editStok, setEditStok] = useState({});
  const [fNama, setFNama] = useState('');
  const [fWa, setFWa] = useState('');
  const [fAlamat, setFAlamat] = useState('');
  const [fOngkirSD, setFOngkirSD] = useState('');
  const [fOngkirReg, setFOngkirReg] = useState('');
  const [pesanAtur, setPesanAtur] = useState('');
  const [toast, setToast] = useState('');
  const [installEvt, setInstallEvt] = useState(null);
  const [installTutup, setInstallTutup] = useState(false);
  const [tanyaBatal, setTanyaBatal] = useState(null);
  const toastTimer = useRef(null);
  const formAturSync = useRef(false);

  /* ---------- Muat data dari Firestore (real-time) ---------- */
  useEffect(() => {
    const db = getDb();
    if (!db) {
      setErrFb('Firebase belum tersambung. Periksa koneksi internet lalu buka ulang aplikasi.');
      setReady(true);
      return;
    }
    const unsubProduk = onSnapshot(
      query(collection(db, 'produk'), orderBy('urutan')),
      (snap) => {
        setProduk(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
        setReady(true);
      },
      () => {
        setErrFb('Tidak bisa memuat data produk dari server. Periksa koneksi lalu buka ulang.');
        setReady(true);
      }
    );
    const unsubPesanan = onSnapshot(
      query(collection(db, 'pesanan'), orderBy('dibuatPada', 'desc')),
      (snap) => {
        setPesanan(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      },
      () => {}
    );
    const unsubPengaturan = onSnapshot(
      doc(db, 'pengaturan', 'utama'),
      (snap) => {
        if (snap.exists()) {
          setPengaturan((prev) => ({ ...prev, ...snap.data() }));
        }
      },
      () => {}
    );
    return () => {
      unsubProduk();
      unsubPesanan();
      unsubPengaturan();
    };
  }, []);

  /* ---------- Isi form pengaturan sekali saat data pertama tiba ---------- */
  useEffect(() => {
    if (!formAturSync.current && pengaturan.namaToko) {
      formAturSync.current = true;
      setFNama(pengaturan.namaToko || '');
      setFWa(pengaturan.waPenjual || '');
      setFAlamat(pengaturan.alamat || '');
      setFOngkirSD(String(pengaturan.ongkirSameDay ?? 25000));
      setFOngkirReg(String(pengaturan.ongkirReguler ?? 15000));
    }
  }, [pengaturan]);

  /* ---------- Carousel otomatis ---------- */
  useEffect(() => {
    const t = setInterval(() => setSlide((s) => (s + 1) % 3), 4500);
    return () => clearInterval(t);
  }, []);

  /* ---------- Banner install PWA ---------- */
  useEffect(() => {
    const h = (e) => {
      e.preventDefault();
      setInstallEvt(e);
    };
    window.addEventListener('beforeinstallprompt', h);
    return () => window.removeEventListener('beforeinstallprompt', h);
  }, []);

  function showToast(msg) {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 3000);
  }

  function pasangAplikasi() {
    if (!installEvt) return;
    installEvt.prompt();
    installEvt.userChoice.finally(() => setInstallEvt(null));
  }

  /* ---------- Statistik ---------- */
  const tglHariIni = hariIni();
  const pesananHariIni = pesanan.filter((p) => waktuOrder(p).tanggal === tglHariIni);
  const omzetHariIni = pesananHariIni
    .filter((p) => p.status !== 'Dibatalkan')
    .reduce((s, p) => s + (Number(p.total) || 0), 0);
  const perluDiproses = pesanan.filter((p) => p.status === 'Diproses').length;
  const stokMenipis = produk.filter((m) => Number(m.stok) < STOK_TIPIS);
  const pesananTerbaru = pesanan.slice(0, 5);
  const pesananFilter = pesanan.filter(
    (p) =>
      (filterTanggal ? waktuOrder(p).tanggal === filterTanggal : true) &&
      (filterStatus === 'Semua' ? true : p.status === filterStatus)
  );

  /* ---------- Pesanan: ubah status ---------- */
  async function ubahStatus(order, statusBaru) {
    if (order.status === 'Selesai' || order.status === 'Dibatalkan') return;
    const db = getDb();
    if (!db) {
      alert('Tidak tersambung ke server.');
      return;
    }
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'pesanan', order.id), { status: statusBaru });
      // Batalkan pesanan yang stoknya sudah dipotong saat order dibuat:
      // stok dikembalikan. Hanya untuk item yang produknya masih ada,
      // karena update ke dokumen yang tidak ada akan menggagalkan batch.
      if (statusBaru === 'Dibatalkan') {
        for (const it of order.items || []) {
          const pid = idItem(it);
          if (!pid) continue;
          if (!produk.find((x) => x.id === pid)) continue;
          batch.update(doc(db, 'produk', pid), { stok: increment(qtyItem(it)) });
        }
      }
      await batch.commit();
      setTanyaBatal(null);
      const label =
        statusBaru === 'Selesai'
          ? `Pesanan ${order.nomor} ditandai selesai.`
          : statusBaru === 'Dibatalkan'
            ? `Pesanan ${order.nomor} dibatalkan, stok dikembalikan.`
            : statusBaru === 'Dikemas'
              ? `Pesanan ${order.nomor} masuk tahap pengemasan.`
              : `Pesanan ${order.nomor} sedang dikirim.`;
      showToast(label);
    } catch {
      alert('Gagal mengubah status pesanan. Periksa koneksi lalu coba lagi.');
    }
  }

  /* ---------- Produk: tambah stok ---------- */
  async function tambahStok(id, jml) {
    const n = Number(jml);
    if (!(n > 0)) {
      alert('Isi jumlah stok masuk (lebih dari 0).');
      return;
    }
    const db = getDb();
    if (!db) return;
    try {
      await updateDoc(doc(db, 'produk', id), { stok: increment(n) });
      setStokMasuk((prev) => ({ ...prev, [id]: '' }));
      showToast(`Stok bertambah ${n}.`);
    } catch {
      alert('Gagal menambah stok. Periksa koneksi lalu coba lagi.');
    }
  }

  /* ---------- Produk: ubah harga ---------- */
  async function simpanHarga(id) {
    const n = Number(editHarga[id]);
    if (!(n > 0)) {
      alert('Isi harga baru (lebih dari 0).');
      return;
    }
    const db = getDb();
    if (!db) return;
    try {
      await updateDoc(doc(db, 'produk', id), { harga: n });
      setEditHarga((prev) => ({ ...prev, [id]: '' }));
      showToast(`Harga diubah menjadi ${rupiah(n)}.`);
    } catch {
      alert('Gagal mengubah harga. Periksa koneksi lalu coba lagi.');
    }
  }

  /* ---------- Produk: atur stok (nilai mutlak) ---------- */
  async function simpanStok(id) {
    const n = Number(editStok[id]);
    if (!(n >= 0) || editStok[id] === '' || editStok[id] == null) {
      alert('Isi stok baru (0 atau lebih).');
      return;
    }
    const db = getDb();
    if (!db) return;
    try {
      await updateDoc(doc(db, 'produk', id), { stok: n });
      setEditStok((prev) => ({ ...prev, [id]: '' }));
      showToast(`Stok diubah menjadi ${n}.`);
    } catch {
      alert('Gagal mengubah stok. Periksa koneksi lalu coba lagi.');
    }
  }

  /* ---------- Pengaturan: simpan ---------- */
  async function simpanPengaturan(e) {
    e.preventDefault();
    const nama = fNama.trim();
    const wa = fWa.trim();
    const alamat = fAlamat.trim();
    const ongkirSD = Number(fOngkirSD);
    const ongkirReg = Number(fOngkirReg);
    if (!nama) {
      setPesanAtur('Isi nama toko.');
      return;
    }
    if (!(ongkirSD >= 0) || !(ongkirReg >= 0)) {
      setPesanAtur('Isi ongkir dengan angka 0 atau lebih.');
      return;
    }
    const db = getDb();
    if (!db) {
      setPesanAtur('Tidak tersambung ke server.');
      return;
    }
    try {
      await setDoc(
        doc(db, 'pengaturan', 'utama'),
        {
          namaToko: nama,
          waPenjual: wa,
          alamat,
          ongkirSameDay: ongkirSD,
          ongkirReguler: ongkirReg,
        },
        { merge: true }
      );
      setPesanAtur('Pengaturan berhasil disimpan.');
      showToast('Pengaturan berhasil disimpan.');
    } catch {
      setPesanAtur('Gagal menyimpan pengaturan. Periksa koneksi lalu coba lagi.');
    }
  }

  /* ---------- Kartu pesanan (dipakai di Beranda & tab Pesanan) ---------- */
  function kartuPesanan(p, i) {
    const w = waktuOrder(p);
    const bisaBatal = ['Diproses', 'Dikemas', 'Dikirim'].includes(p.status);
    return (
      <article
        key={p.id}
        className="order-card"
        style={{ animationDelay: `${0.15 + (i % 5) * 0.07}s` }}
      >
        <div className="order-head">
          <div>
            <b className="order-nomor">{p.nomor}</b>
            <div className="order-meta">
              {fmtTanggal(w.tanggal)}
              {w.jam ? ` • ${w.jam}` : ''} • {namaPelanggan(p)}
            </div>
          </div>
          <span className={`badge ${BADGE_STATUS[p.status] || 'badge-diproses'}`}>
            {p.status}
          </span>
        </div>
        <ul className="order-items">
          {(p.items || []).map((it, j) => (
            <li key={j}>
              {it.nama} — {qtyItem(it)} {it.satuan || ''}
              <span>
                {rupiah(
                  it.subtotal != null ? it.subtotal : qtyItem(it) * Number(it.harga || 0)
                )}
              </span>
            </li>
          ))}
        </ul>
        <div className="order-foot">
          <div>
            <div className="order-total">{rupiah(p.total)}</div>
            <div className="order-meta">
              {p.metodePembayaran || '-'}
              {p.metodePengiriman ? ` • ${p.metodePengiriman}` : ''}
              {hpPelanggan(p) ? ` • ${hpPelanggan(p)}` : ''}
            </div>
            {alamatPelanggan(p) ? (
              <div className="order-meta">{alamatPelanggan(p)}</div>
            ) : null}
          </div>
          <div className="order-aksi">
            {p.status === 'Diproses' ? (
              <button
                type="button"
                className="btn-aksi green"
                onClick={() => ubahStatus(p, 'Dikemas')}
              >
                <IconBox size={15} /> Dikemas
              </button>
            ) : null}
            {p.status === 'Dikemas' ? (
              <button
                type="button"
                className="btn-aksi green"
                onClick={() => ubahStatus(p, 'Dikirim')}
              >
                <IconTruck size={15} /> Dikirim
              </button>
            ) : null}
            {p.status === 'Dikirim' ? (
              <button
                type="button"
                className="btn-aksi green"
                onClick={() => ubahStatus(p, 'Selesai')}
              >
                <IconCheck size={15} /> Selesai
              </button>
            ) : null}
            {bisaBatal ? (
              <button
                type="button"
                className="btn-aksi red"
                onClick={() => {
                  if (tanyaBatal === p.nomor) {
                    setTanyaBatal(null);
                    ubahStatus(p, 'Dibatalkan');
                  } else {
                    setTanyaBatal(p.nomor);
                  }
                }}
              >
                <IconX size={15} /> {tanyaBatal === p.nomor ? 'Yakin batalkan?' : 'Batalkan'}
              </button>
            ) : null}
          </div>
        </div>
      </article>
    );
  }

  const SLIDES = [
    {
      tag: 'RINGKASAN HARI INI',
      judul: `Omzet hari ini ${rupiah(omzetHariIni)}`,
      desc: `Dari ${pesananHariIni.length} pesanan hari ini (tidak termasuk yang dibatalkan).`,
    },
    {
      tag: 'PERLU DIPROSES',
      judul: `${perluDiproses} pesanan menunggu`,
      desc: 'Lanjutkan ke Dikemas setelah pesanan disiapkan, lalu Dikirim.',
    },
    {
      tag: 'STOK',
      judul: `${stokMenipis.length} produk stok menipis`,
      desc: 'Tambah stok dari tab Produk sebelum kehabisan.',
    },
  ];

  const menuCepat = [
    { label: 'Pesanan', ikon: <IconList size={24} />, cls: 'qi-green', aksi: () => setTab('pesanan') },
    { label: 'Kelola Produk', ikon: <IconBox size={24} />, cls: 'qi-yellow', aksi: () => setTab('produk') },
    { label: 'Pengaturan', ikon: <IconGear size={24} />, cls: 'qi-purple', aksi: () => setTab('pengaturan') },
  ];

  if (!ready) {
    return (
      <div className="app">
        <div className="empty-state">
          <div className="empty-icon">
            <IconChart size={36} color="#15803D" />
          </div>
          <b>Memuat dashboard...</b>
          Menghubungkan ke server Firebase.
        </div>
      </div>
    );
  }

  return (
    <div className="app">
      {tab === 'beranda' && (
        <div key="beranda" className="tab-fade">
          {/* ===== Header hijau Keluarga Durian ===== */}
          <header className="header">
            <div className="header-top">
              <img src="/icon-192.png" alt="Keluarga Durian" className="header-logo" />
              <div className="header-brand">
                {pengaturan.namaToko || 'Keluarga Durian'}
                <small>DASHBOARD ADMIN • KELUARGA DURIAN</small>
              </div>
            </div>
            <p className="header-greet">{sapaan()}, Admin!</p>
            <h1 className="header-name">Kelola pesanan &amp; stok hari ini</h1>
            <div className="header-loc">
              <IconPin size={15} color="#fff" />
              {pengaturan.alamat || 'Purworejo, Jawa Tengah'}
            </div>
          </header>

          {errFb ? <div className="info-note danger">{errFb}</div> : null}

          {/* ===== Kartu statistik ===== */}
          <div className="stat-grid">
            <div className="stat-card" style={{ animationDelay: '0.1s' }}>
              <span className="stat-icon qi-green">
                <IconWallet size={22} />
              </span>
              <div>
                <div className="stat-label">Omzet Hari Ini</div>
                <div className="stat-value">{rupiah(omzetHariIni)}</div>
              </div>
            </div>
            <div className="stat-card" style={{ animationDelay: '0.16s' }}>
              <span className="stat-icon qi-yellow">
                <IconClock size={22} />
              </span>
              <div>
                <div className="stat-label">Perlu Diproses</div>
                <div className="stat-value">{perluDiproses}</div>
              </div>
            </div>
            <div className="stat-card" style={{ animationDelay: '0.22s' }}>
              <span className="stat-icon qi-green">
                <IconList size={22} />
              </span>
              <div>
                <div className="stat-label">Total Pesanan</div>
                <div className="stat-value">{pesanan.length}</div>
              </div>
            </div>
            <div className="stat-card" style={{ animationDelay: '0.28s' }}>
              <span className="stat-icon qi-yellow">
                <IconBox size={22} />
              </span>
              <div>
                <div className="stat-label">Produk</div>
                <div className="stat-value">{produk.length}</div>
                <div className="stat-sub">{stokMenipis.length} stok menipis</div>
              </div>
            </div>
          </div>

          {/* ===== Banner install PWA ===== */}
          {installEvt && !installTutup && (
            <div className="install-banner">
              <img src="/icon-192.png" alt="Dashboard Keluarga Durian" />
              <p>
                <b>Pasang Dashboard Keluarga Durian</b>
                <br />
                Pantau pesanan lebih cepat dari layar utama.
              </p>
              <button className="btn-install" onClick={pasangAplikasi}>
                Pasang
              </button>
              <button
                className="install-close"
                aria-label="Tutup banner"
                onClick={() => setInstallTutup(true)}
              >
                ✕
              </button>
            </div>
          )}

          {/* ===== Carousel ringkasan ===== */}
          <div className="carousel">
            <div
              className="carousel-track"
              style={{ transform: `translateX(-${slide * 100}%)` }}
            >
              {SLIDES.map((s, i) => (
                <div key={i} className={`carousel-slide slide-${i}`}>
                  <span className="carousel-tag">{s.tag}</span>
                  <h2 className="carousel-title">{s.judul}</h2>
                  <p className="carousel-desc">{s.desc}</p>
                </div>
              ))}
            </div>
            <div className="carousel-dots">
              {SLIDES.map((_, i) => (
                <button
                  key={i}
                  className={`carousel-dot${slide === i ? ' active' : ''}`}
                  aria-label={'Ringkasan ' + (i + 1)}
                  onClick={() => setSlide(i)}
                />
              ))}
            </div>
          </div>

          {/* ===== Menu cepat ===== */}
          <h2 className="section-title" style={{ animationDelay: '0.3s' }}>
            Menu Cepat
          </h2>
          <div className="quick-grid">
            {menuCepat.map((m, i) => (
              <button
                key={m.label}
                className="quick-item"
                style={{ animationDelay: `${i * 70}ms` }}
                onClick={m.aksi}
              >
                <span className={`quick-icon ${m.cls}`}>{m.ikon}</span>
                {m.label}
              </button>
            ))}
          </div>

          {/* ===== Pesanan terbaru ===== */}
          <h2 className="section-title" style={{ animationDelay: '0.42s' }}>
            Pesanan Terbaru
          </h2>
          {pesananTerbaru.length === 0 ? (
            <div className="empty-state">
              <div className="empty-icon">
                <IconList size={36} color="#15803D" />
              </div>
              <b>Belum ada pesanan</b>
              Pesanan baru dari aplikasi jualan akan muncul di sini otomatis.
            </div>
          ) : (
            <div className="order-list">{pesananTerbaru.map((p, i) => kartuPesanan(p, i))}</div>
          )}
          {pesanan.length > 5 ? (
            <div style={{ textAlign: 'center', margin: '14px 18px 0' }}>
              <button type="button" className="btn-aksi ghost" onClick={() => setTab('pesanan')}>
                Lihat semua {pesanan.length} pesanan
              </button>
            </div>
          ) : null}
        </div>
      )}

      {tab === 'pesanan' && (
        <div key="pesanan" className="tab-fade">
          <div className="page-head">
            <h1>Pesanan</h1>
            <p>
              {pesananFilter.length} pesanan
              {filterTanggal ? ` • ${fmtTanggal(filterTanggal)}` : ' • semua tanggal'}
              {filterStatus !== 'Semua' ? ` • ${filterStatus}` : ''}
            </p>
          </div>

          <div className="filter-bar">
            <label>
              Tanggal
              <input
                type="date"
                value={filterTanggal}
                onChange={(e) => setFilterTanggal(e.target.value)}
              />
            </label>
            <button
              type="button"
              className="btn-aksi ghost"
              onClick={() => setFilterTanggal('')}
            >
              Semua tanggal
            </button>
          </div>

          <div className="chip-row chip-row-pad">
            {['Semua', 'Diproses', 'Dikemas', 'Dikirim', 'Selesai', 'Dibatalkan'].map((s) => (
              <button
                key={s}
                type="button"
                className={`chip${filterStatus === s ? ' active' : ''}`}
                onClick={() => setFilterStatus(s)}
              >
                {s}
              </button>
            ))}
          </div>

          {pesananFilter.length === 0 ? (
            <div className="empty-state">
              <div className="empty-icon">
                <IconList size={36} color="#15803D" />
              </div>
              <b>Tidak ada pesanan</b>
              {pesanan.length === 0
                ? 'Belum ada pesanan sama sekali. Pesanan baru dari aplikasi jualan akan muncul di sini otomatis.'
                : 'Tidak ada pesanan yang cocok dengan filter ini. Coba ubah tanggal atau status.'}
            </div>
          ) : (
            <div className="order-list">{pesananFilter.map((p, i) => kartuPesanan(p, i))}</div>
          )}
        </div>
      )}

      {tab === 'produk' && (
        <div key="produk" className="tab-fade">
          <div className="page-head">
            <h1>Produk</h1>
            <p>
              Stok berkurang otomatis saat pesanan dibuat dan kembali saat pesanan dibatalkan.
              Harga dan stok bisa diubah langsung di sini.
            </p>
          </div>

          {produk.length === 0 ? (
            <div className="empty-state">
              <div className="empty-icon">
                <IconBox size={36} color="#15803D" />
              </div>
              <b>Belum ada produk</b>
              Produk dari aplikasi jualan akan muncul di sini.
            </div>
          ) : (
            <div className="stock-list">
              {produk.map((m, i) => {
                const tipis = Number(m.stok) < STOK_TIPIS;
                const foto = fotoProduk(m);
                return (
                  <div
                    key={m.id}
                    className="stock-card"
                    style={{ animationDelay: `${0.15 + i * 0.07}s` }}
                  >
                    {foto ? (
                      <img src={foto} alt={m.nama} className="produk-foto" />
                    ) : (
                      <span className="stock-icon">{(m.nama || '?').charAt(0)}</span>
                    )}
                    <div className="stock-info">
                      <b>{m.nama}</b>
                      <div className="stock-meta">
                        {m.kategori || '-'} • {rupiah(m.harga)}/{m.satuan || 'kg'}
                        {m.rating ? ` • ★ ${m.rating}` : ''}
                        {m.terjual ? ` • Terjual ${Number(m.terjual).toLocaleString('id-ID')}` : ''}
                      </div>
                      <div className={`stock-num${tipis ? ' rendah' : ''}`}>
                        Stok: {Number(m.stok)}
                        {tipis ? ' — Menipis!' : ''}
                      </div>
                      <div className="produk-edit">
                        <label>
                          Harga (Rp)
                          <input
                            type="number"
                            inputMode="numeric"
                            min="1"
                            placeholder={String(m.harga)}
                            value={editHarga[m.id] ?? ''}
                            onChange={(e) =>
                              setEditHarga((prev) => ({ ...prev, [m.id]: e.target.value }))
                            }
                          />
                        </label>
                        <label>
                          Stok
                          <input
                            type="number"
                            inputMode="numeric"
                            min="0"
                            placeholder={String(m.stok)}
                            value={editStok[m.id] ?? ''}
                            onChange={(e) =>
                              setEditStok((prev) => ({ ...prev, [m.id]: e.target.value }))
                            }
                          />
                        </label>
                      </div>
                      <div className="produk-edit">
                        <button
                          type="button"
                          className="btn-aksi green"
                          onClick={() => simpanHarga(m.id)}
                        >
                          <IconCheck size={15} /> Simpan Harga
                        </button>
                        <button
                          type="button"
                          className="btn-aksi green"
                          onClick={() => simpanStok(m.id)}
                        >
                          <IconCheck size={15} /> Simpan Stok
                        </button>
                      </div>
                    </div>
                    <div className="stock-actions">
                      <div className="stock-quick">
                        <button type="button" className="btn-aksi ghost" onClick={() => tambahStok(m.id, 10)}>
                          +10
                        </button>
                        <button type="button" className="btn-aksi ghost" onClick={() => tambahStok(m.id, 50)}>
                          +50
                        </button>
                      </div>
                      <div className="stock-manual">
                        <input
                          type="number"
                          inputMode="numeric"
                          min="1"
                          placeholder="Jumlah"
                          value={stokMasuk[m.id] || ''}
                          onChange={(e) =>
                            setStokMasuk((prev) => ({ ...prev, [m.id]: e.target.value }))
                          }
                        />
                        <button
                          type="button"
                          className="btn-aksi green"
                          onClick={() => tambahStok(m.id, stokMasuk[m.id])}
                        >
                          <IconPlus size={15} /> Simpan
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {tab === 'pengaturan' && (
        <div key="pengaturan" className="tab-fade">
          <div className="page-head">
            <h1>Pengaturan</h1>
            <p>Diubah di sini langsung berlaku di aplikasi jualan juga.</p>
          </div>

          <form className="form-card" onSubmit={simpanPengaturan}>
            <label className="form-label">
              Nama Toko
              <input
                className="form-input"
                type="text"
                value={fNama}
                onChange={(e) => setFNama(e.target.value)}
                placeholder="Keluarga Durian"
              />
            </label>
            <label className="form-label">
              Nomor WA Penjual
              <input
                className="form-input"
                type="tel"
                inputMode="numeric"
                value={fWa}
                onChange={(e) => setFWa(e.target.value)}
                placeholder="6285640066545"
              />
            </label>
            <label className="form-label">
              Alamat Warung
              <textarea
                className="form-input"
                rows={2}
                value={fAlamat}
                onChange={(e) => setFAlamat(e.target.value)}
                placeholder="Purworejo, Jawa Tengah"
              />
            </label>
            <label className="form-label">
              Ongkir Same Day (Rp)
              <input
                className="form-input"
                type="number"
                inputMode="numeric"
                min="0"
                value={fOngkirSD}
                onChange={(e) => setFOngkirSD(e.target.value)}
                placeholder="25000"
              />
            </label>
            <label className="form-label">
              Ongkir Reguler (Rp)
              <input
                className="form-input"
                type="number"
                inputMode="numeric"
                min="0"
                value={fOngkirReg}
                onChange={(e) => setFOngkirReg(e.target.value)}
                placeholder="15000"
              />
            </label>
            {pesanAtur ? <p className="form-pesan">{pesanAtur}</p> : null}
            <button type="submit" className="btn-topup btn-simpan">
              Simpan Pengaturan
            </button>
          </form>

          <div className="info-note">
            <b>Dashboard tanpa login</b>
            Siapa pun yang memegang link dashboard ini bisa melihat pesanan dan
            mengubah status. Jangan sebarkan link sembarangan.
          </div>

          <div className="info-note netral">
            <b>Data tersimpan di server Firebase</b>
            Proyek keluarga-durian — data yang sama dengan aplikasi jualan
            Keluarga Durian. Pesanan dari HP mana pun langsung terlihat di sini.
          </div>
        </div>
      )}

      {/* ===== Bottom navigation ===== */}
      <nav className="bottom-nav">
        <button
          type="button"
          className={`nav-item${tab === 'beranda' ? ' active' : ''}`}
          onClick={() => setTab('beranda')}
        >
          <IconHome size={22} />
          Beranda
        </button>
        <button
          type="button"
          className={`nav-item${tab === 'pesanan' ? ' active' : ''}`}
          onClick={() => setTab('pesanan')}
        >
          <IconList size={22} />
          Pesanan
          {perluDiproses > 0 ? <span className="nav-badge">{perluDiproses}</span> : null}
        </button>
        <button
          type="button"
          className={`nav-item${tab === 'produk' ? ' active' : ''}`}
          onClick={() => setTab('produk')}
        >
          <IconBox size={22} />
          Produk
        </button>
        <button
          type="button"
          className={`nav-item${tab === 'pengaturan' ? ' active' : ''}`}
          onClick={() => setTab('pengaturan')}
        >
          <IconGear size={22} />
          Pengaturan
        </button>
      </nav>

      {toast ? <div className="toast">{toast}</div> : null}
    </div>
  );
}
