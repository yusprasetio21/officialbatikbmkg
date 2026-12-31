/* =========================================================
   KONFIGURASI OFFICIAL BATIK BMKG
   Cukup ganti WEB_APP_URL setelah deploy Code.gs sebagai Web App.
   (Untuk serah terima: admin juga bisa menempel URL /exec langsung
   di halaman Admin → Pengaturan untuk langsung tes di browser.)
   ========================================================= */
window.CONFIG = {
  // URL Web App hasil deploy Google Apps Script (wajib diakhiri /exec)
  WEB_APP_URL: "https://script.google.com/macros/s/AKfycbwuamdGYDD0htrzHLNqBMQLZov5B_OgWITkp0FLZqY3rTYJUKjkNy_KPF529Xq3OCtZ4Q/exec",

  // Token rahasia - HARUS sama dengan var SECRET di Code.gs
  SECRET: "ganti-token-rahasia",

  // Token halaman admin (admin.html) - HARUS sama dengan var ADMIN_TOKEN di Code.gs
  ADMIN_TOKEN: "admin-batik-123",

  // Promo bonus otomatis (akan otomatis mengikuti tab Pengaturan jika terhubung ke Sheet)
  BONUS: {
    kode: "BATIK BMKG-3M",
    minQty: 10,
    bonusQty: 1
  },

  // Slider & Produk Hits di halaman utama (bisa diubah dari Admin -> Banner & Slider)
  HERO_SLIDES: [
    {
      badge: "Paling Diminati",
      title: "Kain Batik DWP BMKG 3M",
      desc: "Motif resmi printing premium yang halus dan nyaman. Menjadi pilihan utama seragam DWP seluruh Indonesia.",
      kode: "BATIK BMKG-3M",
      cta: "Pesan Sekarang",
      aktif: true
    },
    {
      badge: "Promo Khusus",
      title: "Beli 10 pcs Gratis +1 pcs",
      desc: "Khusus Kain Batik DWP BMKG 3M. Bonus otomatis ditambahkan di formulir tanpa perlu kode promo.",
      kode: "BATIK BMKG-3M",
      cta: "Ambil Promo",
      aktif: true
    },
    {
      badge: "Serasi & Elegan",
      title: "Jilbab Batik DWP BMKG",
      desc: "Paduan warna lembut serasi dengan kain batik resmi untuk tampilan rapi, anggun, dan profesional.",
      kode: "JILBAB BATIK BMKG",
      cta: "Pilih Jilbab",
      aktif: true
    },
    {
      badge: "Koleksi Nasional",
      title: "Kain Batik DWP Nasional 3M",
      desc: "Pilihan eksklusif untuk acara resmi kedinasan, peringatan HUT DWP, dan kegiatan seremonial.",
      kode: "BATIK NASIONAL 3M",
      cta: "Lihat Produk",
      aktif: true
    }
  ],

  // Pilihan ukuran untuk produk bertipe "baju"
  UKURAN_BAJU: ["S", "M", "L", "XL", "XXL"],

  // Fallback katalog 10 produk (sinkron dengan Database_Official_Batik_BMKG.xlsx).
  // Saat Sheet sudah terhubung, harga, stok real-time, tipe & foto diambil langsung dari tab ProdukStok.
  PRODUK: [
    {
      kode: "BATIK BMKG-3M",
      nama: "Kain Batik DWP BMKG 3 Meter",
      harga: 140000,
      stok: 60,
      unit: "pcs",
      tipe: "kain",
      deskripsi: "Kain batik printing premium 3 meter. Beli ≥ 10 pcs gratis bonus 1 pcs!",
      gambar: ""
    },
    {
      kode: "BATIK BMKG-XXL",
      nama: "Kain Batik DWP BMKG 3.5M / XXL",
      harga: 160000,
      stok: 19,
      unit: "pcs",
      tipe: "kain",
      deskripsi: "Kain batik DWP BMKG ukuran besar 3.5 meter / XXL.",
      gambar: ""
    },
    {
      kode: "JILBAB BATIK BMKG",
      nama: "Jilbab Batik DWP BMKG",
      harga: 30000,
      stok: 51,
      unit: "pcs",
      tipe: "kain",
      deskripsi: "Jilbab batik DWP BMKG, motif serasi dengan kain batiknya.",
      gambar: ""
    },
    {
      kode: "BATIK DWP PUSAT-2.5M",
      nama: "Kain Batik DWP Pusat 2.5M",
      harga: 270000,
      stok: null,
      unit: "pcs",
      tipe: "kain",
      deskripsi: "Kain batik DWP Pusat potongan 2.5 meter.",
      gambar: ""
    },
    {
      kode: "BATIK NASIONAL 3M",
      nama: "Kain Batik DWP Nasional 3M",
      harga: 320000,
      stok: null,
      unit: "pcs",
      tipe: "kain",
      deskripsi: "Kain batik DWP Nasional 3 meter.",
      gambar: ""
    },
    {
      kode: "JILBAB BATIK 110X110",
      nama: "Jilbab Batik DWP Pusat 110x110",
      harga: 100000,
      stok: null,
      unit: "pcs",
      tipe: "kain",
      deskripsi: "Jilbab batik DWP Pusat ukuran 110x110 cm.",
      gambar: ""
    },
    {
      kode: "JILBAB BATIK 125X125",
      nama: "Jilbab Batik DWP Pusat 125x125",
      harga: 115000,
      stok: null,
      unit: "pcs",
      tipe: "kain",
      deskripsi: "Jilbab batik DWP Pusat ukuran 125x125 cm.",
      gambar: ""
    },
    {
      kode: "BISBAN",
      nama: "Bisban",
      harga: 19000,
      stok: null,
      unit: "pcs",
      tipe: "kain",
      deskripsi: "Bisban untuk perlengkapan seragam.",
      gambar: ""
    },
    {
      kode: "PIN DWP",
      nama: "Pin DWP",
      harga: 19000,
      stok: null,
      unit: "pcs",
      tipe: "kain",
      deskripsi: "Pin resmi DWP.",
      gambar: ""
    },
    {
      kode: "KAIN SALEM 3M",
      nama: "Kain Salem 3M",
      harga: 260000,
      stok: null,
      unit: "pcs",
      tipe: "kain",
      deskripsi: "Kain salem ukuran 3 meter.",
      gambar: ""
    }
  ],

  MIN_PCS: 1,

  // Nomor WhatsApp admin (format 628xxxxxxxxxx, tanpa + dan spasi)
  WA_ADMIN: "6281234567890",

  NAMA_APP: "Official Batik BMKG"
};
