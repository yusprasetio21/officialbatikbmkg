# Official Batik BMKG

Aplikasi pemesanan batik **HTML + vanilla JS** (statis, siap deploy di **Vercel**).
**100% database di Google Sheet** lewat Google Apps Script — **tanpa Google Drive & tanpa Cloudflare Worker!**

- Bukti pembayaran & foto produk dikompres otomatis di browser:
  - Thumbnail rapi menempel langsung di kolom Google Sheet (`CellImage`).
  - Versi tajam (±900–1000 px, hingga ~130 KB JPEG) disimpan terpecah di tab **`BuktiBayar`** (maks 45.000 karakter/sel) dan bisa diperbesar (lightbox) + diunduh di halaman Admin.
- Mudah diserahterimakan ke pemilik/admin baru.

## Struktur File

```
officialbatikbmkg/
├── index.html                        → Halaman pemesan + form tracking + promo bonus otomatis
├── admin.html                        → Halaman admin (Dashboard, Produk & Foto, Pengaturan)
├── config.js                         → Konfigurasi URL Web App, token & fallback 10 produk
├── app.js                            → Logika pemesan, stok real-time, kompresi gambar & bonus
├── admin.js                          → Logika admin, viewer bukti tajam, & pengaturan URL
├── Code.gs                           → Backend Google Apps Script (tempel ke Google Sheet)
├── Database_Official_Batik_BMKG.xlsx → Template Google Sheet siap upload (7 tab + 65 data)
├── vercel.json                       → Konfigurasi Vercel (/admin → admin.html)
└── README.md
```

## 7 Tab Google Sheet (`Database_Official_Batik_BMKG.xlsx`)

1. **`RekapBulanan`** — KPI & laporan otomatis (per Channel, Status, Bank, dan Stok/Omzet 10 produk).
2. **`Pesanan`** — 1 baris per pesanan (24 kolom: `Channel`, `Total Pcs`, `Qty Bonus`, `Subtotal`, `Kode Unik`, `Total Bayar`, `Nama Transfer`, `Bank Transfer`, `Bukti` thumbnail, `Resi`, `Kurir`, `Kota`, dll.).
3. **`TransaksiDetail`** — 1 baris per item produk (dipakai rumus `SUMIFS` otomatis ke `ProdukStok`).
4. **`ProdukStok`** — Katalog 10 produk & stok fisik otomatis (`Stok Awal + Stok Masuk - Terjual - Bonus`).
5. **`Pengaturan`** — WA admin, info rekening/QRIS, link Google Sheet (khusus admin), dan aturan promo bonus (`bonus_kode`, `bonus_min_qty`, `bonus_qty`).
6. **`Panduan`** — Langkah setup & hasil audit data Excel.
7. **`BuktiBayar`** — Penyimpanan gambar terkompresi (thumbnail + chunk base64 max 45.000 char/sel) untuk bukti bayar & foto produk.

## Panduan Setup & Serah Terima

### 1. Upload Google Sheet
1. Upload `Database_Official_Batik_BMKG.xlsx` ke Google Drive pemilik baru.
2. Klik kanan → **Buka dengan → Google Spreadsheet**.
3. **Wajib:** klik **File → Simpan sebagai Google Spreadsheet** (supaya menjadi format Google Sheet asli).

### 2. Deploy Apps Script (`Code.gs`)
1. Di Google Sheet, klik **Ekstensi → Apps Script**.
2. Hapus kode bawaan, lalu tempel seluruh isi file `Code.gs`.
3. Ubah `SECRET` dan `ADMIN_TOKEN` (harus sama dengan `config.js`).
4. Klik **Deploy → New deployment → Web app**:
   - Execute as: **Me**
   - Who has access: **Anyone**
5. Izinkan akses, lalu salin URL Web App yang berakhiran **`/exec`**.

### 3. Hubungkan ke Web Admin & Pembeli
- **Tes cepat di halaman Admin (`/admin`):** login dengan `ADMIN_TOKEN` → buka tab **Pengaturan** → tempel URL `/exec` → klik **Simpan & Hubungkan**.
- **Aktifkan untuk semua pembeli di Vercel:** tempel URL `/exec` yang sama ke baris `WEB_APP_URL` di `config.js`, lalu redeploy ke Vercel:
  ```bash
  npx vercel --prod
  ```

## Fitur Utama
- **Promo Bonus Otomatis:** beli ≥ 10 pcs `BATIK BMKG-3M` otomatis mendapat **+1 pcs GRATIS** (flat per pesanan; bisa diubah dari tab `Pengaturan`).
- **Stok Real-Time:** website membaca `Stok Akhir` langsung dari `ProdukStok`. Jika admin menekan **Batalkan**, status di `TransaksiDetail` ikut menjadi `Batal` sehingga stok otomatis kembali!
- **Peta Sebaran Pembeli:** otomatis memetakan kota pembeli di dashboard Admin (dengan cache `localStorage`).
- **Lightbox Bukti Bayar:** foto bukti tajam dimuat *on-demand* hanya saat admin klik **Kelola**, sehingga dashboard tetap cepat.
