/* =========================================================
   KONFIGURASI OFFICIAL BATIK BMKG
   Isi 2 baris di bawah ini dengan milikmu (lihat README.md)
   ========================================================= */
window.CONFIG = {
  // URL Web App hasil deploy Google Apps Script (diakhiri /exec)
  WEB_APP_URL: "https://script.google.com/macros/s/GANTI_DENGAN_URL_ANDA/exec",

  // Token rahasia - HARUS sama dengan yang ditulis di Code.gs (var SECRET)
  SECRET: "ganti-token-rahasia",

  // Token halaman admin (admin.html) - boleh beda dari SECRET
  ADMIN_TOKEN: "admin-batik-123",

  // ---------- UKURAN BAJU (khusus produk "Baju Batik") ----------
  // Pilihan ukuran yang muncul kalau produk bertipe "baju" (diatur dari admin).
  // Produk kain/jilbab/bisban tidak pakai ukuran.
  UKURAN_BAJU: ["S", "M", "L", "XL", "XXL"],

  // ---------- PRODUK (katalog) ----------
  // Harga & stok mengacu ke Laporan Persediaan Stok Barang Desember 2026.
  // stok: 0 = tidak dibatasi (bebas dipesan), > 0 = dibatasi sejumlah itu.
  // tipe: "kain" (default) | "baju" -> kalau "baju", pembeli pilih ukuran S/M/L/XL/XXL.
  // Boleh tambah/kurangi item; urutan tampil = urutan di sini.
  PRODUK: [
    {
      kode: "BATIK BMKG-3M",
      nama: "Kain Batik DWP BMKG 3 Meter",
      harga: 140000,
      stok: 433,
      unit: "pcs",
      tipe: "kain",
      deskripsi: "Kain batik printing premium 3 meter, nyaman dipakai harian & seragam.",
      gambar: ""
    },
    {
      kode: "BATIK BMKG-XXL",
      nama: "Kain Batik DWP BMKG XXL",
      harga: 160000,
      stok: 20,
      unit: "pcs",
      tipe: "kain",
      deskripsi: "Kain batik DWP BMKG potongan XXL.",
      gambar: ""
    },
    {
      kode: "JILBAB BATIK BMKG",
      nama: "Jilbab Batik DWP BMKG",
      harga: 30000,
      stok: 347,
      unit: "pcs",
      tipe: "kain",
      deskripsi: "Jilbab batik DWP BMKG, motif serasi dengan kain batiknya.",
      gambar: ""
    },
    {
      kode: "BISBAN",
      nama: "Bisban",
      harga: 19000,
      stok: 0,
      unit: "pcs",
      tipe: "kain",
      deskripsi: "Bisban (kain penutup kepala) untuk seragam.",
      gambar: ""
    },
    {
      kode: "BATIK NASIONAL 3M",
      nama: "Kain Batik DWP Nasional",
      harga: 320000,
      stok: 0,
      unit: "pcs",
      tipe: "kain",
      deskripsi: "Kain batik DWP Nasional 3 meter.",
      gambar: ""
    }
  ],

  // Batas minimal total pcs per pesanan (set 1 = tanpa batas minimal)
  MIN_PCS: 1,

  // URL Cloudflare Worker untuk upload foto bukti bayar (lihat README.md bagian "Bukti bayar")
  UPLOAD_URL: "",

  // Prefix nama file upload (dipakai worker untuk validasi folder)
  UPLOAD_RESEP: "batikbmkg",

  // Nomor WhatsApp admin (format 628xxxxxxxxxx, tanpa + dan tanpa spasi)
  // Kosongkan "" untuk mematikan tombol notifikasi WA
  WA_ADMIN: "6281234567890",

  NAMA_APP: "Official Batik BMKG"
};
