/* =========================================================
   KONFIGURASI BELI BATIK BMKG
   → Isi 2 baris di bawah ini dengan milikmu (lihat README.md)
   ========================================================= */
window.CONFIG = {
  // URL Web App hasil deploy Google Apps Script (diakhiri /exec)
  WEB_APP_URL: "https://script.google.com/macros/s/GANTI_DENGAN_URL_ANDA/exec",

  // Token rahasia — HARUS sama dengan yang ditulis di Code.gs (var SECRET)
  SECRET: "ganti-token-rahasia",

  // Token halaman admin (admin.html) — boleh beda dari SECRET
  ADMIN_TOKEN: "admin-batik-123",

  // Rupiah (Rp)
  HARGA_SATUAN: 150000,

  // Data produk (dipakai untuk tampilan di kartu produk)
  NAMA_PRODUK: "Batik BMKG",
  DESKRIPSI_PRODUK: "Kain batik printing premium, nyaman dipakai harian & seragam.",

  // Batas minimal total pcs per pesanan (set 1 = tanpa batas minimal)
  MIN_PCS: 1,

  // Pilihan ukuran (boleh ditambah/dikurangi)
  UKURAN: ["S", "M", "L", "XL", "XXL", "XXXL"],

  // URL Cloudflare Worker untuk upload foto bukti bayar (lihat README.md bagian "Bukti bayar")
  UPLOAD_URL: "",

  // Prefix nama file upload (dipakai worker untuk validasi folder)
  UPLOAD_RESEP: "batikbmkg",

  // Nomor WhatsApp admin (format 628xxxxxxxxxx, tanpa + dan tanpa spasi)
  // Kosongkan "" untuk mematikan tombol notifikasi WA
  WA_ADMIN: "6281234567890",

  NAMA_APP: "Beli Batik BMKG"
};
