# Official Batik BMKG

Aplikasi pemesanan batik **HTML + vanilla JS** (tanpa framework, tanpa build tool).
Data langsung masuk ke **Google Sheet** lewat Google Apps Script; bukti bayar masuk Google Drive.
Ada halaman **admin** untuk proses packing + input no. resi, dan **tracking** untuk pemesan.

## Struktur folder

```
officialbatikbmkg/
├── index.html      → halaman pemesan (+ form "Cek Status Pesanan")
├── admin.html      → halaman admin (kelola status, input resi)
├── config.js       → pengaturan (URL, token, daftar produk + harga + stok)
├── app.js          → logika pemesan (hitung total, kirim, upload bukti, tracking)
├── admin.js        → logika admin
├── Code.gs         → backend Google Apps Script (tempel di Sheet)
├── worker.js       → Cloudflare Worker untuk upload foto bukti bayar ke Google Drive
├── vercel.json     → konfigurasi deploy Vercel (statis, /admin → admin.html)
└── README.md
```

## Fitur

- Form pemesanan: nama, no. HP, alamat pengiriman lengkap, catatan
- **Katalog produk**: 5 produk (kain batik 3M, batik XXL, jilbab, bisban, batik nasional 3M) — harga & stok per produk
- **Pilih produk & jumlah**: tambah beberapa produk dalam 1 pesanan (bebas berapa baris)
| No. Pesanan | Waktu | Nama Pemesan | No. HP | Alamat | Detail Pesanan | Total Pcs | Harga Satuan | Total Bayar | Catatan | Status | Link Bukti Bayar | No. Resi | Kurir | Keterangan |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
- Setelah **Kirim Pesanan** → dapat **No. Pesanan** (`BB-20261230-0001`)
- **Upload bukti bayar** → tercatat di Sheet, status `Bukti Terkirim`
- **Cek Status Pesanan** (tracking publik) — input No. Pesanan → lihat status + no. resi
- **Admin** (`/admin`): daftar pesanan, filter status, tombol
  `Tandai Dipacking` → `Tandai Dikirim` (wajib isi no. resi + kurir) → `Tandai Selesai`
- Sheet **rapi**: 1 baris per pesanan (18 kolom) + sheet `DetailUkuran` (rincian produk)

## Sheet `Produk` (foto produk)

Foto produk tidak disimpan di sheet sebagai file, melainkan link Google Drive (hasil upload lewat Cloudflare Worker `worker.js`).

| Kolom | Isi |
|---|---|
| Kode | Kode produk, mis. `BATIK BMKG-3M` |
| Nama | Nama produk |
| Harga | Harga satuan (angka) |
| Stok | Stok tersedia (0 = tidak dibatasi) |
| Gambar | URL foto produk di Google Drive |
| Tipe | `kain` (tanpa ukuran) atau `baju` (ukuran S/M/L/XL/XXL) |

Aksi Apps Script terkait:

- `getProduk` — publik, mengembalikan daftar produk beserta URL gambar (dipakai `app.js` saat halaman dibuka).
- `saveProdukFoto` — butuh `token` admin, upsert baris produk (Kode, Nama, Harga, Stok, Gambar) ke sheet `Produk`.

Di admin: tab **Produk & Foto** menampilkan semua produk dari `PRODUK` + data sheet, tombol **Upload foto** mengirim file ke Worker (field `file`, `prefix: batikbmkg-produk`, `secret`), lalu URL-nya disimpan lewat `saveProdukFoto`. Tombol **Hapus** mengosongkan kolom Gambar.

## Form produk & jumlah (default kosong)

Awalnya daftar produk di form **kosong** (`#produkEmpty` menampilkan petunjuk). Pembeli memilih dari kartu katalog lewat tombol **Pilih produk** → baris produk otomatis ditambahkan ke form (qty = 1). Kalau produk sudah ada di daftar, klik lagi akan menambah qty-nya. Tombol **+ Tambah produk lain** membuat baris kosong baru.

## Ukuran baju (S/M/L/XL/XXL)

Produk yang bertipe **baju** (field `tipe: "baju"`) otomatis punya pilihan ukuran `S / M / L / XL / XXL` di baris form. Daftar ukuran ada di `config.js` → `UKURAN_BAJU`.

Produk kain / jilbab / bisban tidak memakai ukuran (`tipe: "kain"`).

Di admin → tab **Produk & Foto**:

- Tombol **Jadikan Baju Batik / Jadikan Kain** untuk mengganti tipe produk (disimpan di kolom `Tipe` sheet `Produk`).
- Tombol **+ Tambah Baju Batik** untuk membuat produk baju baru (kode dibuat dari nama, tipe `baju`, harga dari input). Setelah ditambah, upload fotonya lewat tombol Upload Foto.

Saat dipesan, ukuran ikut tercatat: ringkasan di sheet `Pesanan` jadi `Kain Batik ... L 2 pcs`, dan sheet `DetailUkuran` menyimpan `KODE UKURAN`.

## Katalog produk (carousel)

Katalog di halaman pemesan berupa carousel: geser ke kiri/kanan dengan swipe, tombol **‹ ›** (`#katPrev` / `#katNext`), atau dots (`#katDots`). CSS memakai `scroll-snap` pada `.grid-produk`.

Form **Produk & jumlah pesanan** memakai baris dinamis `.produk-row` (select produk + qty + tombol hapus + subtotal), tombol **+ Tambah produk lain** (`#addProduk`) untuk menambah baris.

## Katalog produk

Daftar produk ada di `config.js` (bukan di Sheet) â€” sesuaikan harga/stok di sana:

| Kode | Nama | Harga | Stok | Unit |
|---|---|---|---|---|
| BATIK BMKG-3M | Kain Batik DWP BMKG 3 Meter | Rp 140.000 | 433 | pcs |
| BATIK BMKG-XXL | Kain Batik DWP BMKG XXL | Rp 160.000 | 20 | pcs |
| JILBAB BATIK BMKG | Jilbab Batik DWP BMKG | Rp 30.000 | 347 | pcs |
| BISBAN | Bisban | Rp 19.000 | 0 | pcs |
| BATIK NASIONAL 3M | Kain Batik DWP Nasional | Rp 320.000 | 0 | pcs |

> `stok: 0` = tidak dibatasi (bebas dipesan). Isi angka bila mau menampilkan batas stok.
> `gambar: ""` = kosong, kartu memakai huruf awal nama. Isi URL gambar untuk foto produk.
## Alur status

```
Menunggu Pembayaran → Bukti Terkirim → Diproses (Packing) → Dikirim (ada resi) → Selesai
   (pemesan kirim      (pemesan upload      (admin)              (admin)            (admin)
    pesanan)            bukti bayar)
```

## Langkah setup

### 1. Google Sheet + Apps Script

1. Buat spreadsheet baru, mis. `Pesanan Batik BMKG`
2. **Extensions → Apps Script** → hapus default → tempel seluruh isi `Code.gs`
3. Ganti dua baris ini:
   - `var SECRET = "ganti-token-rahasia";` → token rahasia buatan sendiri
   - `var ADMIN_TOKEN = "admin-batik-123";` → token admin (untuk admin.html)
4. **Deploy → New deployment → Web app**
   - Execute as: **Me** → Who has access: **Anyone**
5. Copy URL yang berakhiran `/exec`

### 2. Isi `config.js`

```js
WEB_APP_URL: "https://script.google.com/macros/s/…/exec",
SECRET: "token-yang-sama-dengan-Code.gs",
ADMIN_TOKEN: "admin-batik-123",
HARGA_SATUAN: 150000,
UPLOAD_URL: "https://nama-worker.workers.dev",
```

### 3. (Opsional, upload bukti bayar) Cloudflare Worker

1. Google Cloud Console → enable **Google Drive API** → buat **Service Account** → unduh JSON key
2. Buat folder Drive → Share ke `client_email` service account sebagai Editor
3. `wrangler deploy worker.js` → set secret:
   ```bash
   wrangler secret put GOOGLE_PRIVATE_KEY
   wrangler secret put DRIVE_FOLDER_ID
   wrangler secret put GOOGLE_CLIENT_EMAIL
   wrangler secret put UPLOAD_SECRET
   ```
4. Copy URL worker ke `UPLOAD_URL`

> Tanpa worker, pesanan tetap masuk Sheet; hanya upload bukti yang menampilkan error.

### 4. Deploy ke Vercel

Folder ini **statis** (HTML/JS), jadi cukup drag-and-drop ke Vercel:

```bash
cd officialbatikbmkg
npx vercel        # pertama kali: login + pilih scope
npx vercel --prod # deploy production
```

Atau lewat dashboard Vercel → Add New → Project → upload folder ini.

Setelah deploy:
- Halaman pemesan: `https://nama-proyek.vercel.app/`
- Halaman admin: `https://nama-proyek.vercel.app/admin` (login token admin)

## Kolom sheet "Pesanan"

| No. Pesanan | Waktu | Nama Pemesan | No. HP | Alamat | Detail Pesanan | Total Pcs | Harga Satuan | Total Bayar | Catatan | Status | Link Bukti Bayar | No. Resi | Kurir | Keterangan |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|

Sheet `DetailUkuran`: `No. Pesanan`, `Produk` (kode), `Jumlah`, `Subtotal` (rekap penjualan per produk).

## Catatan keamanan

- `SECRET` & `ADMIN_TOKEN` ada di `config.js` (terlihat di browser). Cukup untuk
  pencegah spam ringan, **bukan** keamanan penuh. Admin memakai token sendiri.
- Tracking publik hanya menampilkan: no. pesanan, nama, produk, total, alamat,
  status, resi, kurir, link bukti — **tanpa** no. HP.
