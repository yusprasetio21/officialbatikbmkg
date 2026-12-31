/* =========================================================
   CODE.GS — Backend Google Apps Script untuk Beli Batik BMKG
   Tempel seluruh isi file ini di: Sheet → Extensions → Apps Script
   Deploy → New deployment → Web app (Execute as: Me, Who has access: Anyone)

   Aksi:
   1) "pesanan" -> buat baris baru di sheet Pesanan
   2) "bukti"   -> simpan link bukti bayar + status "Bukti Terkirim"
   3) "track"   -> lacak 1 pesanan (publik)
   4) "list"    -> ambil semua pesanan (admin)
   5) "update"  -> ubah status / no. resi / kurir (admin)
   6) "getSettings"  -> ambil pengaturan publik (WA admin, link sheet, dll)
   7) "saveSettings" -> simpan pengaturan (admin) ke sheet Pengaturan
   ========================================================= */

var SECRET = "ganti-token-rahasia";             // secret bawaan (dipakai halaman pemesan)
var ADMIN_TOKEN = "admin-batik-123";            // token admin
var SHEET_PESANAN = "Pesanan";
var SHEET_UKURAN = "DetailUkuran";
var SHEET_PENGATURAN = "Pengaturan";
var SHEET_PRODUK = "Produk";

/* Header tabel Pesanan (urutan kolom — JANGAN diacak setelah ada data) */
var HEADERS_PESANAN = [
  "No. Pesanan", "Waktu", "Nama Pemesan", "No. HP", "Alamat Pengiriman",
  "Detail Pesanan", "Total Pcs", "Harga Satuan", "Total Bayar",
  "Catatan", "Status", "Link Bukti Bayar", "No. Resi", "Kurir", "Keterangan",
  "Latitude", "Longitude", "Kota"
];

/* Header tabel DetailUkuran */
var HEADERS_UKURAN = ["No. Pesanan", "Produk", "Jumlah", "Subtotal"];

/* Header tabel Produk (foto produk untuk katalog) */
var HEADERS_PRODUK = ["Kode", "Nama", "Harga", "Stok", "Gambar", "Tipe"];

/* Peta kolom Pesanan (1-based) */
var COL = {
  NO: 1, WAKTU: 2, NAMA: 3, HP: 4, ALAMAT: 5, UKURAN: 6, PCS: 7,
  HARGA: 8, TOTAL: 9, CATATAN: 10, STATUS: 11, BUKTI: 12, RESI: 13, KURIR: 14, KET: 15,
  LAT: 16, LON: 17, KOTA: 18
};

/* ---------- Pengaturan (tersimpan di sheet "Pengaturan") ---------- */
/* Fungsinya supaya admin bisa ganti nomor WA / link sheet dari halaman admin,
   tanpa edit file config.js. Nilai disimpan sebagai pasangan key|value per baris. */
function defaultSettings_() {
  return {
    wa_admin: "",
    wa_kosong: "6281234567890",
    harga_satuan: 150000,
    link_sheet: "",
    catatan: ""
  };
}

function bacaPengaturan_() {
  var out = defaultSettings_();
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(SHEET_PENGATURAN);
  if (!sh) return out;
  var last = sh.getLastRow();
  if (last < 2) return out;
  var vals = sh.getRange(2, 1, last - 1, 2).getValues();
  for (var i = 0; i < vals.length; i++) {
    var k = String(vals[i][0] || "").trim();
    if (k) out[k] = vals[i][1];
  }
  return out;
}

function tulisPengaturan_(data) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(SHEET_PENGATURAN);
  if (!sh) {
    sh = ss.insertSheet(SHEET_PENGATURAN);
    sh.appendRow(["Kunci", "Nilai"]);
    sh.getRange(1, 1, 1, 2).setFontWeight("bold").setBackground("#1f2733").setFontColor("#ffffff");
    sh.setFrozenRows(1);
  }
  var out = bacaPengaturan_();
  var keys = Object.keys(out);
  for (var i = 0; i < keys.length; i++) {
    var k = keys[i];
    if (data[k] !== undefined && data[k] !== null) out[k] = String(data[k]);
  }
  // tulis ulang semua baris
  var last = sh.getLastRow();
  if (last > 1) sh.getRange(2, 1, last - 1, 2).clearContent();
  var rows = [];
  Object.keys(out).forEach(function (k) { rows.push([k, out[k]]); });
  if (rows.length) sh.getRange(2, 1, rows.length, 2).setValues(rows);
  return out;
}

function doGet(e) {
  return json_({ ok: true, app: "Official Batik BMKG", pesan: "Backend aktif." });
}

function doPost(e) {
  try {
    var data = JSON.parse(e.postData.contents);
    var aksi = String(data.aksi || "pesanan");

    /* list & update & saveSettings butuh ADMIN_TOKEN; pesanan & bukti & track & getSettings butuh SECRET */
    if (aksi === "list" || aksi === "update" || aksi === "saveSettings" || aksi === "saveProdukFoto") {
      if (data.token !== ADMIN_TOKEN && data.secret !== SECRET) {
        return json_({ ok: false, error: "Token admin salah." });
      }
    } else if (data.secret !== SECRET) {
      return json_({ ok: false, error: "Secret salah." });
    }

    if (aksi === "pesanan") return aksiPesanan_(data);
    if (aksi === "bukti") return aksiBukti_(data);
    if (aksi === "track") return aksiTrack_(data);
    if (aksi === "list") return aksiList_();
    if (aksi === "update") return aksiUpdate_(data);
    if (aksi === "getSettings") return aksiGetSettings_();
    if (aksi === "saveSettings") return aksiSaveSettings_(data);
    if (aksi === "getProduk") return aksiGetProduk_();
    if (aksi === "saveProdukFoto") return aksiSaveProdukFoto_(data);
    return json_({ ok: false, error: "Aksi tidak dikenal: " + aksi });
  } catch (err) {
    return json_({ ok: false, error: String(err.message || err) });
  }
}

/* ---------- Aksi 8: ambil foto produk (publik) ---------- */
/* Mengembalikan {kode: url_gambar} untuk semua produk yang punya gambar. */
function aksiGetProduk_() {
  var sh = getSheet_(SHEET_PRODUK, HEADERS_PRODUK);
  var last = sh.getLastRow();
  if (last < 2) return json_({ ok: true, produk: [] });
  var data = sh.getRange(2, 1, last - 1, HEADERS_PRODUK.length).getValues();
  var out = [];
  for (var i = 0; i < data.length; i++) {
    var kode = String(data[i][0] || "").trim();
    if (!kode) continue;
    out.push({
      kode: kode,
      nama: String(data[i][1] || ""),
      harga: Number(data[i][2]) || 0,
      stok: Number(data[i][3]) || 0,
      gambar: String(data[i][4] || ""),
      tipe: String(data[i][5] || "kain")
    });
  }
  return json_({ ok: true, produk: out });
}

/* ---------- Aksi 9: simpan / update foto produk (admin) ---------- */
function aksiSaveProdukFoto_(data) {
  var kode = String(data.kode || "").trim();
  var nama = String(data.nama || "").trim();
  var harga = Number(data.harga || 0);
  var stok = Number(data.stok || 0);
  var gambar = String(data.gambar || "").trim();
  var tipe = String(data.tipe || "kain").trim().toLowerCase();
  if (tipe !== "baju") tipe = "kain";
  if (!kode) return json_({ ok: false, error: "Kode produk kosong." });

  var sh = getSheet_(SHEET_PRODUK, HEADERS_PRODUK);
  var last = sh.getLastRow();
  var r = 0;
  if (last >= 2) {
    var kol = sh.getRange(2, 1, last - 1, 1).getValues();
    for (var i = 0; i < kol.length; i++) {
      if (String(kol[i][0] || "").trim().toLowerCase() === kode.toLowerCase()) { r = i + 2; break; }
    }
  }
  if (r) {
    sh.getRange(r, 2).setValue(nama);
    sh.getRange(r, 3).setValue(harga);
    sh.getRange(r, 4).setValue(stok);
    sh.getRange(r, 5).setValue(gambar);
    sh.getRange(r, 6).setValue(tipe);
  } else {
    sh.appendRow([kode, nama, harga, stok, gambar, tipe]);
    formatBaris_(sh, sh.getLastRow());
  }
  return json_({ ok: true, kode: kode, gambar: gambar, tipe: tipe });
}
/* ---------- Aksi 6: ambil pengaturan (publik, tanpa secret sensitif) ---------- */
function aksiGetSettings_() {
  var s = bacaPengaturan_();
  return json_({
    ok: true,
    wa_admin: String(s.wa_admin || ""),
    wa_kosong: String(s.wa_kosong || ""),
    link_sheet: String(s.link_sheet || ""),
    harga_satuan: Number(s.harga_satuan) || 0,
    catatan: String(s.catatan || "")
  });
}

/* ---------- Aksi 7: simpan pengaturan (admin) ---------- */
function aksiSaveSettings_(data) {
  var s = tulisPengaturan_(data.pengaturan || {});
  return json_({ ok: true, pengaturan: s });
}

/* ---------- Aksi 1: buat pesanan ---------- */
/* Item dari frontend: [{ kode, nama, harga, unit, qty }, ...]
   Total dihitung per item (harga x qty), bukan satu harga satuan. */
function aksiPesanan_(data) {
  var nama = String(data.nama || "").trim();
  var hp = String(data.hp || "").trim().replace(/[^0-9+]/g, "");
  var alamat = String(data.alamat || "").trim();
  var items = data.items || [];
  var hargaSatuanLama = Number(data.harga_satuan || 0); // fallback data lama

  if (nama.length < 2) return json_({ ok: false, error: "Nama pemesan wajib diisi." });
  if (hp.length < 8) return json_({ ok: false, error: "No. HP tidak valid." });
  if (alamat.length < 8) return json_({ ok: false, error: "Alamat pengiriman terlalu pendek." });
  if (!items.length) return json_({ ok: false, error: "Minimal 1 produk." });

  var totalPcs = 0;
  var total = 0;
  var ringkasArr = [];
  var detail = [];

  for (var i = 0; i < items.length; i++) {
    var it = items[i];
    var q = parseInt(it.qty, 10) || 0;
    if (q <= 0) continue;
    var namaIt = String(it.nama || it.kode || "").trim();
    var kodeIt = String(it.kode || "").trim();
    var hargaIt = Number(it.harga || 0) || hargaSatuanLama;
    var unitIt = String(it.unit || "pcs");
    var sub = hargaIt * q;

    totalPcs += q;
    total += sub;
    var ukuranIt = String(it.ukuran || "").trim().toUpperCase();
    detail.push({ kode: kodeIt, nama: namaIt, unit: unitIt, ukuran: ukuranIt, qty: q, harga: hargaIt, subtotal: sub });
    ringkasArr.push(namaIt + (ukuranIt ? " " + ukuranIt : "") + " " + q + " " + unitIt);
  }

  if (totalPcs <= 0) return json_({ ok: false, error: "Jumlah pcs minimal 1." });

  var sh = getSheet_(SHEET_PESANAN, HEADERS_PESANAN);
  var last = sh.getLastRow();
  var nomor = genNomor_(sh, last);
  var ringkas = ringkasArr.join(", ");

  sh.appendRow([
    nomor, new Date(), nama, hp, alamat, ringkas, totalPcs,
    hargaSatuanLama, total, String(data.catatan || ""),
    "Menunggu Pembayaran", "", "", "", "",
    String(data.lat || ""), String(data.lon || ""), String(data.kota || "")
  ]);
  formatBaris_(sh, last + 1);

  // Sheet DetailUkuran kolom lama [No. Pesanan, Ukuran, Jumlah, Subtotal]
  // sekarang diisi PRODUK: [No. Pesanan, Kode Produk, Jumlah, Subtotal]
  var shU = getSheet_(SHEET_UKURAN, HEADERS_UKURAN);
  for (var j = 0; j < detail.length; j++) {
    var d = detail[j];
    var kodeDetail = (d.kode || d.nama) + (d.ukuran ? " " + d.ukuran : "");
    shU.appendRow([nomor, kodeDetail, d.qty, d.subtotal]);
    formatBaris_(shU, shU.getLastRow());
  }

  return json_({ ok: true, no_pesanan: nomor, total: total, total_pcs: totalPcs });
}

/* ---------- Aksi 2: bukti bayar ---------- */
function aksiBukti_(data) {
  var nomor = String(data.no_pesanan || "").trim();
  var url = String(data.bukti_url || "").trim();
  if (!nomor) return json_({ ok: false, error: "No. pesanan kosong." });
  if (!url) return json_({ ok: false, error: "Link bukti kosong." });

  var sh = getSheet_(SHEET_PESANAN, HEADERS_PESANAN);
  var r = cariBaris_(sh, nomor);
  if (!r) return json_({ ok: false, error: "No. pesanan tidak ditemukan: " + nomor });

  sh.getRange(r, COL.BUKTI).setValue(url);
  sh.getRange(r, COL.STATUS).setValue("Bukti Terkirim");
  return json_({ ok: true, no_pesanan: nomor });
}

/* ---------- Aksi 2b: lacak 1 pesanan (publik, tanpa data sensitif HP) ---------- */
function aksiTrack_(data) {
  var nomor = String(data.no_pesanan || "").trim().toUpperCase();
  if (!nomor) return json_({ ok: false, error: "Nomor pesanan kosong." });

  var sh = getSheet_(SHEET_PESANAN, HEADERS_PESANAN);
  var r = cariBaris_(sh, nomor);
  if (!r) return json_({ ok: true, pesanan: null });

  var d = sh.getRange(r, 1, 1, HEADERS_PESANAN.length).getValues()[0];
  return json_({
    ok: true,
    pesanan: {
      no: String(d[COL.NO - 1]),
      nama: String(d[COL.NAMA - 1]),
      ukuran: String(d[COL.UKURAN - 1]),
      pcs: Number(d[COL.PCS - 1]) || 0,
      total: Number(d[COL.TOTAL - 1]) || 0,
      alamat: String(d[COL.ALAMAT - 1]),
      status: String(d[COL.STATUS - 1] || "Menunggu Pembayaran"),
      resi: String(d[COL.RESI - 1] || ""),
      kurir: String(d[COL.KURIR - 1] || ""),
      bukti: String(d[COL.BUKTI - 1] || ""),
      lat: String(d[COL.LAT - 1] || ""),
      lon: String(d[COL.LON - 1] || ""),
      kota: String(d[COL.KOTA - 1] || "")
    }
  });
}

/* ---------- Aksi 3: list semua pesanan (admin) ---------- */
function aksiList_() {
  var sh = getSheet_(SHEET_PESANAN, HEADERS_PESANAN);
  var last = sh.getLastRow();
  if (last < 2) return json_({ ok: true, pesanan: [] });
  var data = sh.getRange(2, 1, last - 1, HEADERS_PESANAN.length).getValues();
  var out = [];
  for (var i = 0; i < data.length; i++) {
    var d = data[i];
    if (!String(d[0] || "").trim()) continue;
    out.push({
      no: String(d[COL.NO - 1]),
      waktu: fmtWaktu_(d[COL.WAKTU - 1]),
      nama: String(d[COL.NAMA - 1]),
      hp: String(d[COL.HP - 1]),
      alamat: String(d[COL.ALAMAT - 1]),
      ukuran: String(d[COL.UKURAN - 1]),
      pcs: Number(d[COL.PCS - 1]) || 0,
      harga: Number(d[COL.HARGA - 1]) || 0,
      total: Number(d[COL.TOTAL - 1]) || 0,
      catatan: String(d[COL.CATATAN - 1] || ""),
      status: String(d[COL.STATUS - 1] || "Menunggu Pembayaran"),
      bukti: String(d[COL.BUKTI - 1] || ""),
      resi: String(d[COL.RESI - 1] || ""),
      kurir: String(d[COL.KURIR - 1] || ""),
      ket: String(d[COL.KET - 1] || ""),
      lat: String(d[COL.LAT - 1] || ""),
      lon: String(d[COL.LON - 1] || ""),
      kota: String(d[COL.KOTA - 1] || ""),
      waktuRaw: fmtIso_(d[COL.WAKTU - 1])
    });
  }
  out.reverse(); // terbaru di atas
  return json_({ ok: true, pesanan: out });
}

/* ---------- Aksi 4: update status / resi (admin) ---------- */
function aksiUpdate_(data) {
  var nomor = String(data.no_pesanan || "").trim();
  if (!nomor) return json_({ ok: false, error: "No. pesanan kosong." });
  var sh = getSheet_(SHEET_PESANAN, HEADERS_PESANAN);
  var r = cariBaris_(sh, nomor);
  if (!r) return json_({ ok: false, error: "No. pesanan tidak ditemukan: " + nomor });

  if (data.status !== undefined && data.status !== null && data.status !== "") {
    sh.getRange(r, COL.STATUS).setValue(String(data.status));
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

/* ---------- Helper ---------- */
function getSheet_(nama, header) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(nama);
  if (!sh) {
    sh = ss.insertSheet(nama);
    sh.appendRow(header);
    sh.getRange(1, 1, 1, header.length)
      .setFontWeight("bold").setBackground("#1f2733").setFontColor("#ffffff");
    sh.setFrozenRows(1);
  }
  return sh;
}

function cariBaris_(sh, nomor) {
  var last = sh.getLastRow();
  if (last < 2) return 0;
  var target = String(nomor).trim().toUpperCase();
  var vals = sh.getRange(2, 1, last - 1, 1).getValues();
  for (var i = 0; i < vals.length; i++) {
    if (String(vals[i][0]).trim().toUpperCase() === target) return i + 2;
  }
  return 0;
}

function genNomor_(sh, last) {
  var prefix = "BB-" + Utilities.formatDate(new Date(), "Asia/Jakarta", "yyyyMMdd") + "-";
  var max = 0;
  if (last >= 2) {
    var vals = sh.getRange(2, 1, last - 1, 1).getValues();
    for (var i = 0; i < vals.length; i++) {
      var v = String(vals[i][0] || "");
      if (v.indexOf(prefix) === 0) {
        var n = parseInt(v.slice(prefix.length), 10);
        if (n > max) max = n;
      }
    }
  }
  return prefix + ("000" + (max + 1)).slice(-4);
}

function formatBaris_(sh, row) {
  sh.getRange(row, 1, 1, sh.getMaxColumns()).setVerticalAlignment("middle");
  sh.setRowHeight(row, 28);
}

function fmtWaktu_(v) {
  if (!v) return "";
  if (v instanceof Date) {
    return Utilities.formatDate(v, "Asia/Jakarta", "dd/MM/yyyy HH:mm");
  }
  return String(v);
}

function fmtIso_(v) {
  if (!v) return "";
  if (v instanceof Date) {
    return Utilities.formatDate(v, "Asia/Jakarta", "yyyy-MM-dd");
  }
  return String(v);
}

function json_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
