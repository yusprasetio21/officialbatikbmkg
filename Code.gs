/* =========================================================
   CODE.GS — Backend Google Apps Script (Official Batik BMKG)
   100% Google Sheet (tanpa Google Drive & tanpa Cloudflare Worker!)

   Tab yang digunakan:
   - RekapBulanan     : ringkasan otomatis (rumus SUMIFS / COUNTIFS)
   - Pesanan          : 1 baris = 1 pesanan (24 kolom A–X)
   - TransaksiDetail  : 1 baris = 1 item produk (11 kolom A–K)
   - ProdukStok       : katalog & persediaan stok (11 kolom A–K, rumus F–I)
   - Pengaturan       : konfigurasi toko & aturan promo bonus
   - BuktiBayar       : penyimpanan thumbnail + foto terkompresi (chunk max 45rb char/sel)

   Cara deploy:
   1. Upload Database_Official_Batik_BMKG.xlsx ke Google Drive
      → Buka dengan Google Spreadsheet
      → File → Simpan sebagai Google Spreadsheet
   2. Ekstensi → Apps Script → hapus isi bawaan → tempel seluruh file ini
   3. Sesuaikan SECRET dan ADMIN_TOKEN di bawah (samakan dengan config.js)
   4. Deploy → New deployment → Web app
      - Execute as: Me
      - Who has access: Anyone
   5. Salin URL yang berakhiran /exec → tempel ke config.js (WEB_APP_URL)
      dan/atau tab Pengaturan di halaman Admin.
   ========================================================= */

var SECRET = "ganti-token-rahasia";   // harus sama dengan config.js
var ADMIN_TOKEN = "admin-batik-123";  // token admin (admin.html)

var SHEET_PESANAN    = "Pesanan";
var SHEET_DETAIL     = "TransaksiDetail";
var SHEET_PRODUK     = "ProdukStok";
var SHEET_PENGATURAN = "Pengaturan";
var SHEET_BUKTI      = "BuktiBayar";
var SHEET_RIWAYAT    = "RiwayatStok";

var CHUNK_SIZE = 45000;   // aman di bawah batas 50.000 karakter/sel Google Sheets
var MAX_CHUNKS = 4;       // hingga ~180.000 karakter base64 (~130 KB JPEG tajam)

/* Header Pesanan (24 kolom: A–X) */
var HEADERS_PESANAN = [
  "No. Pesanan", "Tanggal", "Channel", "Nama Pemesan", "No. HP",
  "Alamat Pengiriman", "Detail Pesanan", "Total Pcs", "Qty Bonus",
  "Subtotal", "Kode Unik", "Total Bayar", "Nama Transfer", "Bank Transfer",
  "Metode Kirim", "Catatan", "Status", "Link Bukti Bayar", "No. Resi",
  "Kurir", "Keterangan", "Latitude", "Longitude", "Kota"
];

/* Peta kolom Pesanan (1-based) */
var COL = {
  NO: 1, TANGGAL: 2, CHANNEL: 3, NAMA: 4, HP: 5,
  ALAMAT: 6, DETAIL: 7, PCS: 8, BONUS: 9,
  SUBTOTAL: 10, UNIK: 11, TOTAL: 12, NAMA_TF: 13, BANK_TF: 14,
  METODE: 15, CATATAN: 16, STATUS: 17, BUKTI: 18, RESI: 19,
  KURIR: 20, KET: 21, LAT: 22, LON: 23, KOTA: 24
};

/* Header TransaksiDetail (11 kolom: A–K) */
var HEADERS_DETAIL = [
  "No. Pesanan", "Tanggal", "Nama Customer", "Channel",
  "Kode Produk", "Nama Produk", "Qty Terjual", "Qty Bonus",
  "Harga Satuan", "Total Bayar", "Status"
];

/* Header ProdukStok (11 kolom: A–K) */
var HEADERS_PRODUK = [
  "Kode", "Nama Produk", "Harga Satuan", "Stok Awal", "Stok Masuk",
  "Terjual", "Bonus", "Stok Akhir", "Nilai Stok Akhir", "Gambar", "Tipe"
];

/* Header BuktiBayar (9 kolom: A–I) */
var HEADERS_BUKTI = [
  "Ref ID", "Waktu", "Tipe", "Nama File", "Thumb", "Chunk1", "Chunk2", "Chunk3", "Chunk4"
];

/* Header RiwayatStok (6 kolom: A–F) */
var HEADERS_RIWAYAT = [
  "Tanggal", "Kode Produk", "Nama Produk", "Jenis", "Jumlah", "Keterangan"
];

var ADMIN_ACTIONS = {
  list: true,
  update: true,
  saveSettings: true,
  saveProdukFoto: true,
  deleteProduk: true,
  saveBannerFoto: true,
  updateStok: true,
  getRiwayatStok: true,
  getBukti: true,
  addManualOrder: true
};

/* =========================================================
   ENTRY POINTS
   ========================================================= */
function doGet(e) {
  return json_({
    ok: true,
    app: "Official Batik BMKG",
    pesan: "Backend aktif (100% Google Sheet)."
  });
}

function doPost(e) {
  try {
    var data = JSON.parse(e.postData.contents || "{}");
    var aksi = String(data.aksi || "pesanan");

    if (ADMIN_ACTIONS[aksi]) {
      // Hanya token admin yang boleh mengakses aksi admin!
      if (!data.token || String(data.token) !== String(ADMIN_TOKEN)) {
        return json_({ ok: false, error: "Token admin salah atau belum login." });
      }
    } else if (String(data.secret || "") !== String(SECRET)) {
      return json_({ ok: false, error: "Secret tidak cocok dengan Code.gs." });
    }

    if (aksi === "ping")           return json_({ ok: true, pesan: "Terhubung ke Google Sheet!" });
    if (aksi === "pesanan")        return aksiPesanan_(data);
    if (aksi === "bukti")          return aksiBukti_(data);
    if (aksi === "track")          return aksiTrack_(data);
    if (aksi === "getProduk")      return aksiGetProduk_();
    if (aksi === "getBannerFotos") return aksiGetBannerFotos_();
    if (aksi === "getSettings")    return aksiGetSettings_(false);

    // Admin actions
    if (aksi === "list")           return aksiList_();
    if (aksi === "getBukti")       return aksiGetBukti_(data);
    if (aksi === "update")         return aksiUpdate_(data);
    if (aksi === "getSettingsAdmin") return aksiGetSettings_(true);
    if (aksi === "saveSettings")   return aksiSaveSettings_(data);
    if (aksi === "saveProdukFoto") return aksiSaveProdukFoto_(data);
    if (aksi === "deleteProduk")   return aksiDeleteProduk_(data);
    if (aksi === "saveBannerFoto") return aksiSaveBannerFoto_(data);
    if (aksi === "updateStok")     return aksiUpdateStok_(data);
    if (aksi === "getRiwayatStok") return aksiGetRiwayatStok_();
    if (aksi === "addManualOrder") return aksiAddManualOrder_(data);

    return json_({ ok: false, error: "Aksi tidak dikenal: " + aksi });
  } catch (err) {
    return json_({ ok: false, error: String(err.message || err) });
  }
}

/* =========================================================
   PENGATURAN
   ========================================================= */
function defaultSettings_() {
  return {
    wa_admin: "",
    wa_kosong: "6281234567890",
    harga_satuan: 140000,
    link_sheet: "",
    catatan: "",
    bonus_kode: "BATIK BMKG-3M",
    bonus_min_qty: 10,
    bonus_qty: 1,
    bank_info: "",
    slider_json: "",
    bonus_events_json: ""
  };
}

function bacaPengaturan_() {
  var out = defaultSettings_();
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_PENGATURAN);
  if (!sh) return out;
  var last = barisTerakhir_(sh, 1);
  if (last < 2) return out;
  var vals = sh.getRange(2, 1, last - 1, 2).getValues();
  for (var i = 0; i < vals.length; i++) {
    var k = String(vals[i][0] || "").trim();
    if (k) out[k] = vals[i][1];
  }
  return out;
}

function tulisPengaturan_(data) {
  var sh = getSheet_(SHEET_PENGATURAN, ["Kunci", "Nilai", "Keterangan"]);
  var last = barisTerakhir_(sh, 1);
  var existingRows = last >= 2 ? sh.getRange(2, 1, last - 1, 3).getValues() : [];
  var idxMap = {};
  for (var i = 0; i < existingRows.length; i++) {
    var k = String(existingRows[i][0] || "").trim();
    if (k) idxMap[k] = i;
  }

  Object.keys(data).forEach(function (k) {
    if (data[k] === undefined || data[k] === null) return;
    if (idxMap[k] !== undefined) {
      existingRows[idxMap[k]][1] = data[k];
    } else {
      idxMap[k] = existingRows.length;
      existingRows.push([k, data[k], ""]);
    }
  });

  if (existingRows.length) {
    sh.getRange(2, 1, existingRows.length, 3).setValues(existingRows);
  }
  return bacaPengaturan_();
}

function aksiGetSettings_(isAdmin) {
  var s = bacaPengaturan_();
  var out = {
    ok: true,
    wa_admin: String(s.wa_admin || s.wa_kosong || ""),
    harga_satuan: Number(s.harga_satuan) || 140000,
    catatan: String(s.catatan || ""),
    bonus_kode: String(s.bonus_kode || "BATIK BMKG-3M").trim(),
    bonus_min_qty: Number(s.bonus_min_qty) || 10,
    bonus_qty: Number(s.bonus_qty) || 1,
    bank_info: String(s.bank_info || ""),
    slider_json: String(s.slider_json || ""),
    bonus_events_json: String(s.bonus_events_json || "")
  };
  // Hanya admin yang menerima link_sheet (jangan buka URL spreadsheet ke pembeli)
  if (isAdmin) {
    out.link_sheet = String(s.link_sheet || SpreadsheetApp.getActiveSpreadsheet().getUrl() || "");
  }
  return json_(out);
}

function aksiSaveSettings_(data) {
  var s = tulisPengaturan_(data.pengaturan || {});
  return json_({ ok: true, pengaturan: s });
}

/* =========================================================
   PRODUK & STOK (REAL-TIME DARI TAB ProdukStok)
   ========================================================= */
function bacaProdukList_(includeThumb) {
  var sh = getSheet_(SHEET_PRODUK, HEADERS_PRODUK);
  var last = barisTerakhir_(sh, 1);
  if (last < 2) return [];
  var vals = sh.getRange(2, 1, last - 1, HEADERS_PRODUK.length).getValues();
  var displayVals = sh.getRange(2, 10, last - 1, 1).getDisplayValues();
  var thumbMap = includeThumb ? petaThumbByTipe_("produk") : {};

  var out = [];
  for (var i = 0; i < vals.length; i++) {
    var kode = String(vals[i][0] || "").trim();
    if (!kode) continue;

    var rawAwal = vals[i][3];
    var unlimited = (rawAwal === "" || rawAwal === null || rawAwal === undefined);
    var stokAkhir = unlimited ? null : Number(vals[i][7] !== "" ? vals[i][7] : (Number(rawAwal) + Number(vals[i][4] || 0) - Number(vals[i][5] || 0) - Number(vals[i][6] || 0)));
    if (stokAkhir !== null && isNaN(stokAkhir)) stokAkhir = 0;

    // Jika kolom Gambar berupa URL http(s) gunakan langsung; jika CellImage/kosong ambil dari BuktiBayar
    var rawImgStr = String(displayVals[i][0] || "").trim();
    var gambar = "";
    if (/^https?:\/\//i.test(rawImgStr)) {
      gambar = rawImgStr;
    } else if (thumbMap[kode.toUpperCase()]) {
      gambar = thumbMap[kode.toUpperCase()];
    }

    out.push({
      row: i + 2,
      kode: kode,
      nama: String(vals[i][1] || kode),
      harga: Number(vals[i][2]) || 0,
      stok_awal: unlimited ? null : Number(rawAwal) || 0,
      stok_masuk: Number(vals[i][4]) || 0,
      terjual: Number(vals[i][5]) || 0,
      bonus: Number(vals[i][6]) || 0,
      stok: stokAkhir, // null = tidak dibatasi
      gambar: gambar,
      tipe: String(vals[i][10] || "kain").toLowerCase() === "baju" ? "baju" : "kain"
    });
  }
  return out;
}

function aksiGetProduk_() {
  var list = bacaProdukList_(true).map(function (p) {
    return {
      kode: p.kode,
      nama: p.nama,
      harga: p.harga,
      stok: p.stok,
      stok_awal: p.stok_awal,
      stok_masuk: p.stok_masuk,
      terjual: p.terjual,
      bonus: p.bonus,
      gambar: p.gambar,
      tipe: p.tipe
    };
  });
  return json_({ ok: true, produk: list });
}

/* Simpan/ubah produk & upload foto langsung ke Google Sheet (tanpa Drive!) */
function aksiSaveProdukFoto_(data) {
  var kode = String(data.kode || "").trim();
  if (!kode) return json_({ ok: false, error: "Kode produk kosong." });

  var nama = String(data.nama || kode).trim();
  var harga = Number(data.harga);
  var tipe = String(data.tipe || "kain").trim().toLowerCase() === "baju" ? "baju" : "kain";
  var sh = getSheet_(SHEET_PRODUK, HEADERS_PRODUK);
  var last = barisTerakhir_(sh, 1);

  var r = 0;
  if (last >= 2) {
    var kol = sh.getRange(2, 1, last - 1, 1).getValues();
    for (var i = 0; i < kol.length; i++) {
      if (String(kol[i][0] || "").trim().toLowerCase() === kode.toLowerCase()) {
        r = i + 2;
        break;
      }
    }
  }

  if (!r) {
    // Produk baru: sisipkan rumus otomatis di kolom F–I!
    r = last + 1;
    sh.getRange(r, 1).setValue(kode);
    sh.getRange(r, 2).setValue(nama);
    sh.getRange(r, 3).setValue(isNaN(harga) ? 0 : harga);
    var awalBaru = (data.stok_awal === "" || data.stok_awal === null || data.stok_awal === undefined)
      ? "" : (Number(data.stok_awal) || 0);
    sh.getRange(r, 4).setValue(awalBaru);
    sh.getRange(r, 5).setValue(Number(data.stok_masuk) || 0);
    sh.getRange(r, 6).setFormula('=IF(A' + r + '="","",SUMIFS(TransaksiDetail!$G$2:$G$2000,TransaksiDetail!$E$2:$E$2000,A' + r + ',TransaksiDetail!$K$2:$K$2000,"<>Batal"))');
    sh.getRange(r, 7).setFormula('=IF(A' + r + '="","",SUMIFS(TransaksiDetail!$H$2:$H$2000,TransaksiDetail!$E$2:$E$2000,A' + r + ',TransaksiDetail!$K$2:$K$2000,"<>Batal"))');
    sh.getRange(r, 8).setFormula('=IF(OR(A' + r + '="",D' + r + '=""),"",D' + r + '+N(E' + r + ')-N(F' + r + ')-N(G' + r + '))');
    sh.getRange(r, 9).setFormula('=IF(OR(A' + r + '="",H' + r + '=""),"",H' + r + '*N(C' + r + '))');
    sh.getRange(r, 11).setValue(tipe);
    formatBaris_(sh, r);
  } else {
    // Update hanya kolom input manual (jangan timpa rumus F–I!)
    if (data.nama !== undefined) sh.getRange(r, 2).setValue(nama);
    if (data.harga !== undefined && !isNaN(harga)) sh.getRange(r, 3).setValue(harga);
    if (data.stok_awal !== undefined) {
      var sa = (data.stok_awal === "" || data.stok_awal === null) ? "" : (Number(data.stok_awal) || 0);
      sh.getRange(r, 4).setValue(sa);
    }
    if (data.stok_masuk !== undefined && data.stok_masuk !== "") {
      sh.getRange(r, 5).setValue(Number(data.stok_masuk) || 0);
    }
    if (data.tipe !== undefined) sh.getRange(r, 11).setValue(tipe);
  }

  // Upload foto produk ke tab BuktiBayar + CellImage di kolom J
  if (data.hapus_foto) {
    sh.getRange(r, 10).clearContent();
    hapusBukti_(kode, "produk");
    return json_({ ok: true, kode: kode, gambar: "", tipe: tipe });
  }

  if (data.thumb_data || (data.chunks && data.chunks.length)) {
    var thumb = String(data.thumb_data || "");
    simpanBuktiKeSheet_(kode, "produk", String(data.nama_file || "produk.jpg"), thumb, data.chunks || []);
    setCellImageAman_(sh.getRange(r, 10), thumb, "✓ Foto tersimpan");
    sh.setRowHeight(r, 64);
    return json_({ ok: true, kode: kode, gambar: thumb, tipe: tipe });
  }

  if (data.gambar !== undefined && /^https?:\/\//i.test(String(data.gambar || "").trim())) {
    sh.getRange(r, 10).setValue(String(data.gambar).trim());
    return json_({ ok: true, kode: kode, gambar: String(data.gambar).trim(), tipe: tipe });
  }

  return json_({ ok: true, kode: kode, tipe: tipe });
}

/* Hapus produk dari tab ProdukStok (+ hapus fotonya di BuktiBayar) */
function aksiDeleteProduk_(data) {
  var kode = String(data.kode || "").trim();
  if (!kode) return json_({ ok: false, error: "Kode produk kosong." });

  var sh = getSheet_(SHEET_PRODUK, HEADERS_PRODUK);
  var last = barisTerakhir_(sh, 1);
  if (last < 2) return json_({ ok: false, error: "Produk tidak ditemukan." });

  var kol = sh.getRange(2, 1, last - 1, 1).getValues();
  var r = 0;
  for (var i = 0; i < kol.length; i++) {
    if (String(kol[i][0] || "").trim().toLowerCase() === kode.toLowerCase()) {
      r = i + 2;
      break;
    }
  }
  if (!r) return json_({ ok: false, error: "Produk tidak ditemukan: " + kode });

  sh.deleteRow(r);
  hapusBukti_(kode, "produk");
  return json_({ ok: true, kode: kode });
}

/* Ambil semua foto banner (versi tajam) untuk slider halaman utama */
function aksiGetBannerFotos_() {
  var map = {};
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_BUKTI);
  if (!sh) return json_({ ok: true, fotos: map });
  var last = barisTerakhir_(sh, 1);
  if (last < 2) return json_({ ok: true, fotos: map });
  var vals = sh.getRange(2, 1, last - 1, HEADERS_BUKTI.length).getValues();
  for (var i = 0; i < vals.length; i++) {
    var ref = String(vals[i][0] || "").trim().toUpperCase();
    var tp = String(vals[i][2] || "").trim().toLowerCase();
    if (ref && tp === "banner") {
      var full = String(vals[i][5] || "") + String(vals[i][6] || "") + String(vals[i][7] || "") + String(vals[i][8] || "");
      if (!full) full = String(vals[i][4] || "");
      if (full) map[ref] = full;
    }
  }
  return json_({ ok: true, fotos: map });
}

/* Simpan atau hapus foto banner slider di tab BuktiBayar */
function aksiSaveBannerFoto_(data) {
  var refId = String(data.ref_id || "").trim().toUpperCase();
  if (!refId) return json_({ ok: false, error: "ID banner kosong." });
  if (data.hapus_foto) {
    hapusBukti_(refId, "banner");
    return json_({ ok: true, ref_id: refId, data_url: "" });
  }
  var thumb = String(data.thumb_data || "");
  var chunks = Array.isArray(data.chunks) ? data.chunks : [];
  if (!thumb && !chunks.length) return json_({ ok: false, error: "Data foto banner kosong." });
  simpanBuktiKeSheet_(refId, "banner", String(data.nama_file || "banner.jpg"), thumb, chunks);
  var full = chunks.length ? chunks.join("") : thumb;
  return json_({ ok: true, ref_id: refId, data_url: full });
}

/* =========================================================
   STOK & RIWAYAT PENAMBAHAN STOK (TAB RiwayatStok)
   ========================================================= */
function catatRiwayatStok_(tanggalStr, kode, nama, jenis, jumlah, ket) {
  var sh = getSheet_(SHEET_RIWAYAT, HEADERS_RIWAYAT);
  var tglVal = new Date();
  if (tanggalStr && /^\d{4}-\d{2}-\d{2}$/.test(String(tanggalStr))) {
    var parts = String(tanggalStr).split("-");
    tglVal = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  }
  var nr = barisTerakhir_(sh, 1) + 1;
  sh.getRange(nr, 1, 1, HEADERS_RIWAYAT.length).setValues([[
    tglVal,
    String(kode || "").trim(),
    String(nama || kode || "").trim(),
    String(jenis || "Masuk"),
    Number(jumlah) || 0,
    String(ket || "").trim()
  ]]);
  sh.getRange(nr, 1).setNumberFormat("dd-mmm-yy");
  formatBaris_(sh, nr);
}

function aksiGetRiwayatStok_() {
  var stokList = bacaProdukList_(false).map(function (p) {
    return {
      kode: p.kode,
      nama: p.nama,
      harga: p.harga,
      stok_awal: p.stok_awal,
      stok_masuk: p.stok_masuk,
      terjual: p.terjual,
      bonus: p.bonus,
      stok: p.stok,
      tipe: p.tipe
    };
  });

  var riwayat = [];
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_RIWAYAT);
  if (sh) {
    var last = barisTerakhir_(sh, 1);
    if (last >= 2) {
      var vals = sh.getRange(2, 1, last - 1, HEADERS_RIWAYAT.length).getValues();
      for (var i = 0; i < vals.length; i++) {
        var kode = String(vals[i][1] || "").trim();
        if (!kode) continue;
        riwayat.push({
          tanggal: fmtTanggal_(vals[i][0]),
          kode: kode,
          nama: String(vals[i][2] || kode),
          jenis: String(vals[i][3] || "Masuk"),
          jumlah: Number(vals[i][4]) || 0,
          ket: String(vals[i][5] || "")
        });
      }
      riwayat.reverse(); // terbaru di atas
    }
  }
  return json_({ ok: true, stok: stokList, riwayat: riwayat });
}

function aksiUpdateStok_(data) {
  var kode = String(data.kode || "").trim();
  var mode = String(data.mode || "tambah").trim().toLowerCase();
  var jumlah = Number(data.jumlah);
  var ket = String(data.ket || "").trim();
  var tanggal = String(data.tanggal || "").trim();

  if (!kode) return json_({ ok: false, error: "Kode produk kosong." });

  var sh = getSheet_(SHEET_PRODUK, HEADERS_PRODUK);
  var last = barisTerakhir_(sh, 1);
  if (last < 2) return json_({ ok: false, error: "Produk tidak ditemukan." });

  var kol = sh.getRange(2, 1, last - 1, 5).getValues();
  var r = 0, nama = kode, stokAwalLama = "", stokMasukLama = 0;
  for (var i = 0; i < kol.length; i++) {
    if (String(kol[i][0] || "").trim().toLowerCase() === kode.toLowerCase()) {
      r = i + 2;
      nama = String(kol[i][1] || kode);
      stokAwalLama = kol[i][3];
      stokMasukLama = Number(kol[i][4]) || 0;
      break;
    }
  }
  if (!r) return json_({ ok: false, error: "Produk tidak ditemukan: " + kode });

  if (mode === "tambah") {
    if (isNaN(jumlah) || jumlah <= 0) return json_({ ok: false, error: "Jumlah penambahan stok harus lebih dari 0." });
    // Jika produk sebelumnya tak terbatas (Stok Awal kosong), set Stok Awal = 0 agar perhitungan jalan rapi
    if (stokAwalLama === "" || stokAwalLama === null || stokAwalLama === undefined) {
      sh.getRange(r, 4).setValue(0);
    }
    var masukBaru = stokMasukLama + jumlah;
    sh.getRange(r, 5).setValue(masukBaru);
    catatRiwayatStok_(tanggal, kode, nama, "Masuk", jumlah, ket || "Penambahan stok");
    return json_({ ok: true, kode: kode, mode: mode, stok_masuk: masukBaru });
  }

  if (mode === "set_awal") {
    if (isNaN(jumlah) || jumlah < 0) return json_({ ok: false, error: "Stok awal tidak valid." });
    sh.getRange(r, 4).setValue(jumlah);
    catatRiwayatStok_(tanggal, kode, nama, "Koreksi Awal", jumlah, ket || "Koreksi stok awal");
    return json_({ ok: true, kode: kode, mode: mode, stok_awal: jumlah });
  }

  if (mode === "unlimited") {
    sh.getRange(r, 4).clearContent();
    catatRiwayatStok_(tanggal, kode, nama, "Tak Terbatas", 0, ket || "Ubah ke stok tak terbatas");
    return json_({ ok: true, kode: kode, mode: mode });
  }

  return json_({ ok: false, error: "Mode update stok tidak dikenal: " + mode });
}

/* =========================================================
   BUKTI BAYAR & GAMBAR (100% DI DALAM GOOGLE SHEET)
   ========================================================= */
function simpanBuktiKeSheet_(refId, tipe, namaFile, thumb, chunks) {
  var sh = getSheet_(SHEET_BUKTI, HEADERS_BUKTI);
  var refKey = String(refId || "").trim().toUpperCase();
  var tipeKey = String(tipe || "bukti").trim().toLowerCase();

  var c = ["", "", "", ""];
  for (var i = 0; i < MAX_CHUNKS; i++) {
    c[i] = (chunks && chunks[i]) ? String(chunks[i]).slice(0, CHUNK_SIZE + 1000) : "";
  }
  var safeThumb = String(thumb || "").slice(0, 48000);
  var rowVals = [String(refId).trim(), new Date(), tipeKey, namaFile, safeThumb, c[0], c[1], c[2], c[3]];

  var r = cariBuktiBaris_(sh, refKey, tipeKey);
  if (r) {
    sh.getRange(r, 1, 1, HEADERS_BUKTI.length).setValues([rowVals]);
  } else {
    var nr = barisTerakhir_(sh, 1) + 1;
    sh.getRange(nr, 1, 1, HEADERS_BUKTI.length).setValues([rowVals]);
  }
}

function hapusBukti_(refId, tipe) {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_BUKTI);
  if (!sh) return;
  var r = cariBuktiBaris_(sh, String(refId || "").trim().toUpperCase(), String(tipe || "bukti").toLowerCase());
  if (r) sh.deleteRow(r);
}

function cariBuktiBaris_(sh, refUpper, tipeLower) {
  var last = barisTerakhir_(sh, 1);
  if (last < 2) return 0;
  var vals = sh.getRange(2, 1, last - 1, 3).getValues();
  for (var i = 0; i < vals.length; i++) {
    if (String(vals[i][0] || "").trim().toUpperCase() === refUpper &&
        String(vals[i][2] || "bukti").trim().toLowerCase() === tipeLower) {
      return i + 2;
    }
  }
  return 0;
}

function petaAdaBukti_(tipeLower) {
  var map = {};
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_BUKTI);
  if (!sh) return map;
  var last = barisTerakhir_(sh, 1);
  if (last < 2) return map;
  var vals = sh.getRange(2, 1, last - 1, 3).getValues();
  for (var i = 0; i < vals.length; i++) {
    var ref = String(vals[i][0] || "").trim().toUpperCase();
    var tp = String(vals[i][2] || "bukti").trim().toLowerCase();
    if (ref && tp === tipeLower) map[ref] = true;
  }
  return map;
}

function petaThumbByTipe_(tipeLower) {
  var map = {};
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_BUKTI);
  if (!sh) return map;
  var last = barisTerakhir_(sh, 1);
  if (last < 2) return map;
  var vals = sh.getRange(2, 1, last - 1, 5).getValues();
  for (var i = 0; i < vals.length; i++) {
    var ref = String(vals[i][0] || "").trim().toUpperCase();
    var tp = String(vals[i][2] || "bukti").trim().toLowerCase();
    var thumb = String(vals[i][4] || "");
    if (ref && tp === tipeLower && thumb) map[ref] = thumb;
  }
  return map;
}

function setCellImageAman_(range, thumbDataUrl, fallbackText) {
  if (thumbDataUrl && /^data:image\//i.test(thumbDataUrl)) {
    try {
      var img = SpreadsheetApp.newCellImage().setSourceUrl(thumbDataUrl).build();
      range.setValue(img);
      return true;
    } catch (e) {
      // Fallback bila Google menolak data URI tertentu
    }
  }
  range.setValue(fallbackText || "✓ Ada bukti");
  return false;
}

/* =========================================================
   HELPER PERHITUNGAN ITEM, PROMO BONUS & STOK (SHARED)
   ========================================================= */
function hitungItemPesanan_(items, settings, todayStr) {
  var bonusKode = String(settings.bonus_kode || "BATIK BMKG-3M").trim().toUpperCase();
  var bonusMinQty = Number(settings.bonus_min_qty) || 10;
  var bonusQtyRule = Number(settings.bonus_qty) || 1;
  var bonusEvents = parseBonusEvents_(settings.bonus_events_json);

  // Peta produk & harga otoritatif dari sheet ProdukStok
  var produkList = bacaProdukList_(false);
  var produkMap = {};
  for (var p = 0; p < produkList.length; p++) {
    produkMap[produkList[p].kode.toUpperCase()] = produkList[p];
  }

  var totalPcs = 0;
  var totalBonus = 0;
  var subtotal = 0;
  var detail = [];
  var ringkasArr = [];
  var extraBonusRows = [];
  var butuhPerKode = {};

  for (var i = 0; i < items.length; i++) {
    var it = items[i];
    var q = parseInt(it.qty, 10) || 0;
    if (q <= 0) continue;

    var kodeRaw = String(it.kode || "").trim();
    var kodeKey = kodeRaw.toUpperCase();
    var master = produkMap[kodeKey] || null;
    var namaIt = master ? master.nama : String(it.nama || kodeRaw).trim();
    var hargaIt = master ? Number(master.harga) || 0 : (Number(it.harga) || 0);
    var ukuranIt = String(it.ukuran || "").trim().toUpperCase();
    var unitIt = String(it.unit || "pcs");

    // Promo bonus global (mis. beli >= 10 pcs BATIK BMKG-3M -> +1 gratis flat)
    var bonusIt = 0;
    if (bonusQtyRule > 0 && bonusMinQty > 0 && kodeKey === bonusKode && q >= bonusMinQty) {
      bonusIt = bonusQtyRule;
    }

    // Event promo bonus per produk berdasarkan tanggal (Asia/Jakarta)
    var giftTags = [];
    for (var ei = 0; ei < bonusEvents.length; ei++) {
      var ev = bonusEvents[ei];
      if (!ev || ev.aktif === false) continue;
      if (String(ev.kode || "").trim().toUpperCase() !== kodeKey) continue;
      if (ev.mulai && todayStr < String(ev.mulai)) continue;
      if (ev.selesai && todayStr > String(ev.selesai)) continue;
      var evMin = Number(ev.min_qty) || 1;
      var evQty = Number(ev.bonus_qty) || 0;
      if (evQty <= 0 || q < evMin) continue;

      var hKode = String(ev.hadiah_kode || "").trim().toUpperCase();
      var hNama = String(ev.hadiah_nama || "").trim();
      if (!hKode || hKode === kodeKey) {
        bonusIt += evQty;
        if (ev.label) giftTags.push(String(ev.label));
      } else {
        totalBonus += evQty;
        var hMaster = produkMap[hKode] || null;
        var tagNama = hNama || (hMaster ? hMaster.nama : hKode);
        giftTags.push("+" + evQty + " bonus " + tagNama);
        if (hMaster) {
          extraBonusRows.push({
            kode: hMaster.kode,
            nama: hMaster.nama,
            ukuran: "",
            qty: 0,
            bonus: evQty,
            harga: Number(hMaster.harga) || 0,
            subtotal: 0
          });
          butuhPerKode[hKode] = (butuhPerKode[hKode] || 0) + evQty;
        }
      }
    }

    // Akumulasi kebutuhan fisik per kode (aman untuk multi-baris produk sama, mis. Baju S & L)
    if (master) {
      butuhPerKode[kodeKey] = (butuhPerKode[kodeKey] || 0) + q + bonusIt;
    }

    var sub = hargaIt * q;
    totalPcs += q;
    totalBonus += bonusIt;
    subtotal += sub;
    detail.push({
      kode: master ? master.kode : kodeRaw,
      nama: namaIt,
      ukuran: ukuranIt,
      qty: q,
      bonus: bonusIt,
      harga: hargaIt,
      subtotal: sub
    });
    ringkasArr.push(
      namaIt +
      (ukuranIt ? " " + ukuranIt : "") +
      " " + q + " " + unitIt +
      (bonusIt ? " (+" + bonusIt + " bonus)" : "") +
      (giftTags.length ? " [" + giftTags.join(", ") + "]" : "")
    );
  }

  for (var eb = 0; eb < extraBonusRows.length; eb++) {
    detail.push(extraBonusRows[eb]);
  }

  if (totalPcs <= 0) {
    return { ok: false, error: "Jumlah pcs minimal 1." };
  }

  // Validasi kecukupan stok fisik (gabungan multi-baris & hadiah produk)
  var kodeKeys = Object.keys(butuhPerKode);
  for (var k = 0; k < kodeKeys.length; k++) {
    var kk = kodeKeys[k];
    var mProd = produkMap[kk];
    if (mProd && mProd.stok !== null && butuhPerKode[kk] > mProd.stok) {
      return {
        ok: false,
        error: "Stok " + mProd.nama + " tidak cukup. Tersisa " + mProd.stok + " pcs (dibutuhkan " + butuhPerKode[kk] + " pcs termasuk bonus)."
      };
    }
  }

  return {
    ok: true,
    detail: detail,
    ringkasArr: ringkasArr,
    totalPcs: totalPcs,
    totalBonus: totalBonus,
    subtotal: subtotal
  };
}

function tulisDetailPesanan_(nomor, tglObj, nama, channel, detail, status) {
  var shD = getSheet_(SHEET_DETAIL, HEADERS_DETAIL);
  var dr = barisTerakhir_(shD, 1) + 1;
  for (var j = 0; j < detail.length; j++) {
    var d = detail[j];
    var rNow = dr + j;
    shD.getRange(rNow, 1, 1, HEADERS_DETAIL.length).setValues([[
      nomor,
      tglObj,
      nama,
      channel,
      d.kode,
      "", // F rumus Nama Produk
      d.qty,
      d.bonus,
      "", // I rumus Harga Satuan
      "", // J rumus Total Bayar
      status
    ]]);
    shD.getRange(rNow, 6).setFormula('=IF(E' + rNow + '="","",IFERROR(INDEX(ProdukStok!$B$2:$B$200,MATCH(E' + rNow + ',ProdukStok!$A$2:$A$200,0)),"' + escFormula_(d.nama) + '"))');
    shD.getRange(rNow, 9).setFormula('=IF(E' + rNow + '="","",IFERROR(INDEX(ProdukStok!$C$2:$C$200,MATCH(E' + rNow + ',ProdukStok!$A$2:$A$200,0)),' + d.harga + '))');
    shD.getRange(rNow, 10).setFormula('=IF(E' + rNow + '="","",N(G' + rNow + ')*N(I' + rNow + '))');
    formatBaris_(shD, rNow);
  }
}

/* =========================================================
   AKSI 1: BUAT PESANAN (PEMBELI)
   ========================================================= */
function aksiPesanan_(data) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var nama = String(data.nama || "").trim();
    var hp = String(data.hp || "").trim().replace(/[^0-9+]/g, "");
    var alamat = String(data.alamat || "").trim();
    var items = Array.isArray(data.items) ? data.items : [];
    var channel = String(data.channel || "Web").trim() || "Web";

    if (nama.length < 2) return json_({ ok: false, error: "Nama pemesan wajib diisi." });
    if (hp.length < 8) return json_({ ok: false, error: "No. HP tidak valid." });
    if (alamat.length < 8) return json_({ ok: false, error: "Alamat pengiriman terlalu pendek." });
    if (!items.length) return json_({ ok: false, error: "Minimal pilih 1 produk." });

    var settings = bacaPengaturan_();
    var now = new Date();
    var todayStr = Utilities.formatDate(now, "Asia/Jakarta", "yyyy-MM-dd");
    var calc = hitungItemPesanan_(items, settings, todayStr);
    if (!calc.ok) return json_({ ok: false, error: calc.error });

    var sh = getSheet_(SHEET_PESANAN, HEADERS_PESANAN);
    var nr = barisTerakhir_(sh, 1) + 1;
    var nomor = genNomor_(sh, now);
    var kodeUnik = Number(data.kode_unik) || 0;
    var metode = String(data.metode_kirim || (channel === "Web" ? "Kurir" : "Offline")).trim();

    sh.getRange(nr, 1, 1, HEADERS_PESANAN.length).setValues([[
      nomor,
      now,
      channel,
      nama,
      "'" + hp, // jaga angka 0 di depan no HP
      alamat,
      calc.ringkasArr.join(", "),
      calc.totalPcs,
      calc.totalBonus,
      calc.subtotal,
      kodeUnik,
      "", // L diisi rumus di bawah
      String(data.nama_transfer || ""),
      String(data.bank_transfer || ""),
      metode,
      String(data.catatan || ""),
      "Menunggu Pembayaran",
      "",
      "",
      "",
      "",
      String(data.lat || ""),
      String(data.lon || ""),
      String(data.kota || "")
    ]]);
    sh.getRange(nr, COL.TOTAL).setFormula('=IF(A' + nr + '="","",N(J' + nr + ')+N(K' + nr + '))');
    formatBaris_(sh, nr);

    tulisDetailPesanan_(nomor, now, nama, channel, calc.detail, "Menunggu Pembayaran");

    return json_({
      ok: true,
      no_pesanan: nomor,
      subtotal: calc.subtotal,
      kode_unik: kodeUnik,
      total: calc.subtotal + kodeUnik,
      total_pcs: calc.totalPcs,
      total_bonus: calc.totalBonus
    });
  } finally {
    lock.releaseLock();
  }
}

/* =========================================================
   AKSI 1B: INPUT PESANAN MANUAL (ADMIN — WA / OFFLINE / EVENT)
   ========================================================= */
function aksiAddManualOrder_(data) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var ALLOWED_STATUS = {
      "Menunggu Pembayaran": true,
      "Bukti Terkirim": true,
      "Diproses (Packing)": true,
      "Dikirim": true,
      "Selesai": true
    };

    var channel = String(data.channel || "WhatsApp").trim() || "WhatsApp";
    var nama = String(data.nama || "").trim();
    var hp = String(data.hp || "").trim().replace(/[^0-9+]/g, "");
    var alamat = String(data.alamat || "").trim();
    var items = Array.isArray(data.items) ? data.items : [];
    var statusReq = String(data.status || "Bukti Terkirim").trim();
    var status = ALLOWED_STATUS[statusReq] ? statusReq : "Bukti Terkirim";

    if (nama.length < 2) return json_({ ok: false, error: "Nama pemesan wajib diisi." });
    if (!items.length) return json_({ ok: false, error: "Minimal pilih 1 produk." });

    // Tanggal transaksi (opsional backdate YYYY-MM-DD, default sekarang)
    var now = new Date();
    var tglObj = now;
    var tanggalInput = String(data.tanggal || "").trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(tanggalInput)) {
      var tp = tanggalInput.split("-");
      tglObj = new Date(Number(tp[0]), Number(tp[1]) - 1, Number(tp[2]), now.getHours(), now.getMinutes(), now.getSeconds());
    }
    var tglStr = Utilities.formatDate(tglObj, "Asia/Jakarta", "yyyy-MM-dd");

    var settings = bacaPengaturan_();
    var calc = hitungItemPesanan_(items, settings, tglStr);
    if (!calc.ok) return json_({ ok: false, error: calc.error });

    var sh = getSheet_(SHEET_PESANAN, HEADERS_PESANAN);
    var nr = barisTerakhir_(sh, 1) + 1;
    var nomor = genNomor_(sh, tglObj);
    var kodeUnik = Number(data.kode_unik) || 0;
    var metode = String(data.metode_kirim || (channel === "WhatsApp" ? "Kurir" : "Offline")).trim();
    var alamatFinal = alamat || (metode.toLowerCase().indexOf("offline") >= 0 || metode.toLowerCase().indexOf("ambil") >= 0 ? "Ambil di tempat (Offline)" : "Offline");

    sh.getRange(nr, 1, 1, HEADERS_PESANAN.length).setValues([[
      nomor,
      tglObj,
      channel,
      nama,
      hp ? ("'" + hp) : "",
      alamatFinal,
      calc.ringkasArr.join(", "),
      calc.totalPcs,
      calc.totalBonus,
      calc.subtotal,
      kodeUnik,
      "", // L diisi rumus di bawah
      String(data.nama_transfer || "").trim(),
      String(data.bank_transfer || "").trim(),
      metode,
      String(data.catatan || "").trim(),
      status,
      "",
      String(data.resi || "").trim(),
      String(data.kurir || "").trim(),
      String(data.ket || "Input manual admin").trim(),
      "",
      "",
      String(data.kota || "").trim()
    ]]);
    sh.getRange(nr, COL.TOTAL).setFormula('=IF(A' + nr + '="","",N(J' + nr + ')+N(K' + nr + '))');
    formatBaris_(sh, nr);

    // Opsional simpan foto bukti transfer ke BuktiBayar + CellImage di kolom R
    var adaBukti = false;
    var thumb = String(data.thumb_data || "").trim();
    var chunks = Array.isArray(data.chunks) ? data.chunks : [];
    if (thumb || chunks.length) {
      simpanBuktiKeSheet_(nomor, "bukti", String(data.nama_file || "bukti-manual.jpg").trim(), thumb, chunks);
      setCellImageAman_(sh.getRange(nr, COL.BUKTI), thumb, "✓ Bukti di tab BuktiBayar");
      sh.setRowHeight(nr, 64);
      adaBukti = true;
    }

    tulisDetailPesanan_(nomor, tglObj, nama, channel, calc.detail, status);

    return json_({
      ok: true,
      no_pesanan: nomor,
      channel: channel,
      status: status,
      detail: calc.ringkasArr.join(", "),
      subtotal: calc.subtotal,
      kode_unik: kodeUnik,
      total: calc.subtotal + kodeUnik,
      total_pcs: calc.totalPcs,
      total_bonus: calc.totalBonus,
      ada_bukti: adaBukti
    });
  } finally {
    lock.releaseLock();
  }
}

/* =========================================================
   AKSI 2: UPLOAD BUKTI BAYAR (100% KE GOOGLE SHEET)
   ========================================================= */
function aksiBukti_(data) {
  var nomor = String(data.no_pesanan || "").trim();
  if (!nomor) return json_({ ok: false, error: "No. pesanan kosong." });

  var sh = getSheet_(SHEET_PESANAN, HEADERS_PESANAN);
  var r = cariBaris_(sh, nomor);
  if (!r) return json_({ ok: false, error: "No. pesanan tidak ditemukan: " + nomor });

  var thumb = String(data.thumb_data || "").trim();
  var chunks = Array.isArray(data.chunks) ? data.chunks : [];
  var namaFile = String(data.nama_file || "bukti.jpg").trim();
  var buktiUrl = String(data.bukti_url || "").trim();

  if (thumb || chunks.length) {
    simpanBuktiKeSheet_(nomor, "bukti", namaFile, thumb, chunks);
    setCellImageAman_(sh.getRange(r, COL.BUKTI), thumb, "✓ Bukti di tab BuktiBayar");
    sh.setRowHeight(r, 64);
  } else if (buktiUrl) {
    sh.getRange(r, COL.BUKTI).setValue(buktiUrl);
  } else {
    return json_({ ok: false, error: "Data gambar bukti kosong." });
  }

  if (data.nama_transfer) sh.getRange(r, COL.NAMA_TF).setValue(String(data.nama_transfer).trim());
  if (data.bank_transfer) sh.getRange(r, COL.BANK_TF).setValue(String(data.bank_transfer).trim());

  sh.getRange(r, COL.STATUS).setValue("Bukti Terkirim");
  sinkronStatusDetail_(nomor, "Bukti Terkirim");

  return json_({ ok: true, no_pesanan: nomor });
}

/* =========================================================
   AKSI 3: TRACKING PUBLIK (TANPA NO HP & TANPA BASE64)
   ========================================================= */
function aksiTrack_(data) {
  var nomor = String(data.no_pesanan || "").trim().toUpperCase();
  if (!nomor) return json_({ ok: false, error: "Nomor pesanan kosong." });

  var sh = getSheet_(SHEET_PESANAN, HEADERS_PESANAN);
  var r = cariBaris_(sh, nomor);
  if (!r) return json_({ ok: true, pesanan: null });

  var d = sh.getRange(r, 1, 1, HEADERS_PESANAN.length).getValues()[0];
  var adaBuktiMap = petaAdaBukti_("bukti");
  var adaBukti = !!adaBuktiMap[nomor] || (typeof d[COL.BUKTI - 1] === "string" && /^https?:\/\//i.test(d[COL.BUKTI - 1]));

  return json_({
    ok: true,
    pesanan: {
      no: String(d[COL.NO - 1]),
      tanggal: fmtTanggal_(d[COL.TANGGAL - 1]),
      channel: String(d[COL.CHANNEL - 1] || ""),
      nama: String(d[COL.NAMA - 1]),
      detail: String(d[COL.DETAIL - 1]),
      pcs: Number(d[COL.PCS - 1]) || 0,
      bonus: Number(d[COL.BONUS - 1]) || 0,
      subtotal: Number(d[COL.SUBTOTAL - 1]) || 0,
      kode_unik: Number(d[COL.UNIK - 1]) || 0,
      total: Number(d[COL.TOTAL - 1]) || (Number(d[COL.SUBTOTAL - 1]) + Number(d[COL.UNIK - 1] || 0)),
      alamat: String(d[COL.ALAMAT - 1]),
      status: String(d[COL.STATUS - 1] || "Menunggu Pembayaran"),
      resi: String(d[COL.RESI - 1] || ""),
      kurir: String(d[COL.KURIR - 1] || ""),
      ada_bukti: adaBukti,
      bukti_url: (typeof d[COL.BUKTI - 1] === "string" && /^https?:\/\//i.test(d[COL.BUKTI - 1])) ? d[COL.BUKTI - 1] : "",
      kota: String(d[COL.KOTA - 1] || "")
    }
  });
}

/* =========================================================
   AKSI 4: LIST PESANAN (ADMIN — CEPAT, TANPA BASE64)
   ========================================================= */
function aksiList_() {
  var sh = getSheet_(SHEET_PESANAN, HEADERS_PESANAN);
  var last = barisTerakhir_(sh, 1);
  if (last < 2) return json_({ ok: true, pesanan: [] });

  var data = sh.getRange(2, 1, last - 1, HEADERS_PESANAN.length).getValues();
  var adaBuktiMap = petaAdaBukti_("bukti");
  var out = [];

  for (var i = 0; i < data.length; i++) {
    var d = data[i];
    var no = String(d[COL.NO - 1] || "").trim();
    if (!no) continue;

    var rawBukti = d[COL.BUKTI - 1];
    var buktiUrl = (typeof rawBukti === "string" && /^https?:\/\//i.test(rawBukti)) ? rawBukti : "";
    var adaBukti = !!adaBuktiMap[no.toUpperCase()] || !!buktiUrl;

    var subtotal = Number(d[COL.SUBTOTAL - 1]) || 0;
    var unik = Number(d[COL.UNIK - 1]) || 0;
    var total = Number(d[COL.TOTAL - 1]) || (subtotal + unik);

    out.push({
      no: no,
      waktu: fmtTanggal_(d[COL.TANGGAL - 1]),
      channel: String(d[COL.CHANNEL - 1] || "Web"),
      nama: String(d[COL.NAMA - 1] || ""),
      hp: String(d[COL.HP - 1] || ""),
      alamat: String(d[COL.ALAMAT - 1] || ""),
      ukuran: String(d[COL.DETAIL - 1] || ""),
      detail: String(d[COL.DETAIL - 1] || ""),
      pcs: Number(d[COL.PCS - 1]) || 0,
      bonus: Number(d[COL.BONUS - 1]) || 0,
      subtotal: subtotal,
      kode_unik: unik,
      total: total,
      nama_tf: String(d[COL.NAMA_TF - 1] || ""),
      bank_tf: String(d[COL.BANK_TF - 1] || ""),
      metode: String(d[COL.METODE - 1] || ""),
      catatan: String(d[COL.CATATAN - 1] || ""),
      status: String(d[COL.STATUS - 1] || "Menunggu Pembayaran"),
      ada_bukti: adaBukti,
      bukti: buktiUrl,
      resi: String(d[COL.RESI - 1] || ""),
      kurir: String(d[COL.KURIR - 1] || ""),
      ket: String(d[COL.KET - 1] || ""),
      lat: String(d[COL.LAT - 1] || ""),
      lon: String(d[COL.LON - 1] || ""),
      kota: String(d[COL.KOTA - 1] || "")
    });
  }
  out.reverse(); // terbaru di atas
  return json_({ ok: true, pesanan: out });
}

/* =========================================================
   AKSI 5: AMBIL FOTO BUKTI TAJAM 1 PESANAN (ADMIN)
   ========================================================= */
function aksiGetBukti_(data) {
  var ref = String(data.no_pesanan || data.ref_id || "").trim().toUpperCase();
  var tipe = String(data.tipe || "bukti").trim().toLowerCase();
  if (!ref) return json_({ ok: false, error: "Nomor pesanan kosong." });

  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_BUKTI);
  if (!sh) return json_({ ok: true, data_url: "" });

  var r = cariBuktiBaris_(sh, ref, tipe);
  if (!r) return json_({ ok: true, data_url: "" });

  var vals = sh.getRange(r, 1, 1, HEADERS_BUKTI.length).getValues()[0];
  var full = String(vals[5] || "") + String(vals[6] || "") + String(vals[7] || "") + String(vals[8] || "");
  if (!full) full = String(vals[4] || "");

  return json_({
    ok: true,
    no_pesanan: ref,
    nama_file: String(vals[3] || "bukti.jpg"),
    data_url: full
  });
}

/* =========================================================
   AKSI 6: UPDATE STATUS / RESI (ADMIN) + SINKRON TransaksiDetail
   ========================================================= */
function aksiUpdate_(data) {
  var nomor = String(data.no_pesanan || "").trim();
  if (!nomor) return json_({ ok: false, error: "No. pesanan kosong." });

  var sh = getSheet_(SHEET_PESANAN, HEADERS_PESANAN);
  var r = cariBaris_(sh, nomor);
  if (!r) return json_({ ok: false, error: "No. pesanan tidak ditemukan: " + nomor });

  if (data.status) {
    var st = String(data.status).trim();
    sh.getRange(r, COL.STATUS).setValue(st);
    sinkronStatusDetail_(nomor, st);
  }
  if (data.resi !== undefined && data.resi !== null) {
    sh.getRange(r, COL.RESI).setValue(String(data.resi).trim());
  }
  if (data.kurir !== undefined && data.kurir !== null) {
    sh.getRange(r, COL.KURIR).setValue(String(data.kurir).trim());
  }
  if (data.ket !== undefined && data.ket !== null) {
    sh.getRange(r, COL.KET).setValue(String(data.ket));
  }
  return json_({ ok: true, no_pesanan: nomor });
}

function sinkronStatusDetail_(nomor, statusBaru) {
  var shD = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_DETAIL);
  if (!shD) return;
  var last = barisTerakhir_(shD, 1);
  if (last < 2) return;
  var target = String(nomor).trim().toUpperCase();
  var vals = shD.getRange(2, 1, last - 1, 1).getValues();
  for (var i = 0; i < vals.length; i++) {
    if (String(vals[i][0] || "").trim().toUpperCase() === target) {
      shD.getRange(i + 2, 11).setValue(statusBaru);
    }
  }
}

/* =========================================================
   HELPERS
   ========================================================= */
function parseBonusEvents_(raw) {
  if (!raw) return [];
  try {
    var arr = JSON.parse(String(raw));
    return Array.isArray(arr) ? arr : [];
  } catch (e) {
    return [];
  }
}

function getSheet_(nama, header) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(nama);
  if (!sh) {
    sh = ss.insertSheet(nama);
    sh.getRange(1, 1, 1, header.length).setValues([header]);
    sh.getRange(1, 1, 1, header.length)
      .setFontWeight("bold").setBackground("#0f4c81").setFontColor("#ffffff");
    sh.setFrozenRows(1);
  }
  return sh;
}

/* Cari baris terakhir yang BENAR-BENAR berisi di kolom col (kebal terhadap data validation!) */
function barisTerakhir_(sh, col) {
  var max = sh.getMaxRows();
  if (max < 1) return 0;
  var vals = sh.getRange(1, col || 1, max, 1).getValues();
  for (var i = vals.length - 1; i >= 0; i--) {
    if (String(vals[i][0] || "").trim() !== "") return i + 1;
  }
  return 0;
}

function cariBaris_(sh, nomor) {
  var last = barisTerakhir_(sh, 1);
  if (last < 2) return 0;
  var target = String(nomor).trim().toUpperCase();
  var vals = sh.getRange(2, 1, last - 1, 1).getValues();
  for (var i = 0; i < vals.length; i++) {
    if (String(vals[i][0] || "").trim().toUpperCase() === target) return i + 2;
  }
  return 0;
}

function genNomor_(sh, tglObj) {
  var prefix = "BB-" + Utilities.formatDate(tglObj || new Date(), "Asia/Jakarta", "yyyyMMdd") + "-";
  var last = barisTerakhir_(sh, 1);
  var max = 0;
  if (last >= 2) {
    var vals = sh.getRange(2, 1, last - 1, 1).getValues();
    for (var i = 0; i < vals.length; i++) {
      var v = String(vals[i][0] || "").trim();
      if (v.indexOf(prefix) === 0) {
        var n = parseInt(v.slice(prefix.length), 10);
        if (!isNaN(n) && n > max) max = n;
      }
    }
  }
  return prefix + ("000" + (max + 1)).slice(-4);
}

function formatBaris_(sh, row) {
  sh.getRange(row, 1, 1, Math.min(sh.getMaxColumns(), 24)).setVerticalAlignment("middle");
  if (sh.getRowHeight(row) < 24) sh.setRowHeight(row, 24);
}

function escFormula_(s) {
  return String(s || "").replace(/"/g, '""');
}

function fmtTanggal_(v) {
  if (!v) return "";
  if (v instanceof Date) {
    return Utilities.formatDate(v, "Asia/Jakarta", "dd/MM/yyyy");
  }
  return String(v);
}

function json_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
