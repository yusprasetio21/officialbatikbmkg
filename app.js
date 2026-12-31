/* =========================================================
   BELI BATIK BMKG — app.js (vanilla JS, tanpa framework)
   Alur:
   1. User isi nama, ukuran (custom: L 3, XL 2, ...), alamat
   2. Klik "Kirim Pesanan" -> data masuk Google Sheet (status Menunggu Pembayaran)
      -> dapat No. Pesanan + Total Bayar
   3. User upload bukti bayar -> dikirim ke Google Drive (link disimpan di Sheet)
      -> status di Sheet berubah jadi "Bukti Terkirim"
   ========================================================= */
(function () {
  "use strict";
  const C = window.CONFIG || {};
  const $ = (id) => document.getElementById(id);
  const rp = (n) => "Rp " + Number(n || 0).toLocaleString("id-ID");

  /* ---------- 1. Render info produk ---------- */
  $("judulApp").textContent = C.NAMA_APP || "Beli Batik BMKG";
  document.title = C.NAMA_APP || "Beli Batik BMKG";
  $("hargaHero").textContent = rp(C.HARGA_SATUAN);
  $("descHero").textContent = C.DESKRIPSI_PRODUK || "";
  const thn = document.getElementById("tahun");
  if (thn) thn.textContent = new Date().getFullYear();

  /* ---------- 2. Baris ukuran dinamis ---------- */
  const listEl = $("ukuranList");
  function buatBaris(ukuranDefault) {
    const row = document.createElement("div");
    row.className = "ukuran-row";
    const sel = document.createElement("select");
    (C.UKURAN || ["S", "M", "L", "XL", "XXL"]).forEach((u) => {
      const o = document.createElement("option");
      o.value = u; o.textContent = "Ukuran " + u;
      if (u === ukuranDefault) o.selected = true;
      sel.appendChild(o);
    });
    const qty = document.createElement("input");
    qty.type = "number"; qty.min = "1"; qty.value = "1"; qty.inputMode = "numeric";
    qty.setAttribute("aria-label", "Jumlah pcs");
    const del = document.createElement("button");
    del.type = "button"; del.className = "btn-del"; del.textContent = "×";
    del.title = "Hapus baris";
    del.addEventListener("click", () => {
      if (listEl.children.length > 1) row.remove(); else { qty.value = "1"; }
      hitungTotal();
    });
    sel.addEventListener("change", hitungTotal);
    qty.addEventListener("input", hitungTotal);
    row.append(sel, qty, del);
    listEl.appendChild(row);
    hitungTotal();
  }

  $("addUkuran").addEventListener("click", () => buatBaris());

  /* ---------- 3. Hitung total (custom ukuran) ---------- */
  function kumpulkanPesanan() {
    const items = [];
    listEl.querySelectorAll(".ukuran-row").forEach((row) => {
      const ukuran = row.querySelector("select").value;
      const qty = parseInt(row.querySelector("input").value, 10) || 0;
      if (qty > 0) items.push({ ukuran, qty });
    });
    return items;
  }
  function hitungTotal() {
    const items = kumpulkanPesanan();
    const totalPcs = items.reduce((a, b) => a + b.qty, 0);
    $("totalPcs").textContent = totalPcs + " pcs";
    $("totalBayar").textContent = rp(totalPcs * (Number(C.HARGA_SATUAN) || 0));
    return { items, totalPcs, total: totalPcs * (Number(C.HARGA_SATUAN) || 0) };
  }

  /* ---------- 4. Toast ---------- */
  let toastTimer = null;
  function toast(msg, type) {
    const t = $("toast");
    t.textContent = msg;
    t.className = "toast show " + (type || "");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (t.className = "toast " + (type || "")), 4200);
  }

  /* ---------- 5. Upload file ke Cloudflare Worker ---------- */
  async function uploadFile(file) {
    if (!C.UPLOAD_URL) throw new Error("UPLOAD_URL belum diisi di config.js (lihat README.md).");
    const fd = new FormData();
    fd.append("file", file);
    fd.append("prefix", C.UPLOAD_RESEP || "batikbmkg");
    fd.append("secret", C.SECRET || "");
    const res = await fetch(C.UPLOAD_URL, { method: "POST", body: fd });
    const out = await res.json().catch(() => ({}));
    if (!res.ok || !out.url) throw new Error(out.error || "Upload gagal (HTTP " + res.status + ")");
    return out.url;
  }

  /* ---------- 6. Kirim data ke Google Apps Script ---------- */
  // Pakai POST text/plain supaya tidak kena preflight CORS pada Apps Script
  async function kirimKeSheet(payload) {
    const res = await fetch(C.WEB_APP_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(payload),
      redirect: "follow"
    });
    const teks = await res.text();
    let out;
    try { out = JSON.parse(teks); } catch (e) { throw new Error("Respon tidak valid dari server: " + teks.slice(0, 120)); }
    if (!out.ok) throw new Error(out.error || "Gagal menyimpan pesanan");
    return out;
  }

  /* ---------- 7. Submit pesanan ---------- */
  let nomorPesananAktif = null; // disimpan setelah kirim pesanan pertama

  /* ---------- 7a. Lokasi (maps) ---------- */
  const LOKASI = { lat: "", lon: "", kota: "" };

  function setLokasiInfo(html) {
    const el = document.getElementById("locInfo");
    if (el) el.innerHTML = html;
  }

  // tombol "Gunakan lokasi saya" → ip geolocation (gratis, tanpa izin berat)
  async function deteksiLokasi() {
    const btn = document.getElementById("btnLoc");
    const info = document.getElementById("locInfo");
    if (info) info.textContent = "Mendeteksi lokasi…";
    if (btn) btn.disabled = true;
    try {
      const res = await fetch("https://ipapi.co/json/");
      const o = await res.json();
      if (!o || !o.latitude) throw new Error("tidak ditemukan");
      LOKASI.lat = String(o.latitude);
      LOKASI.lon = String(o.longitude);
      LOKASI.kota = [o.city, o.region, o.country_name].filter(Boolean).join(", ");
      if (pickMap && pickMarker) { pickMarker.setLatLng([parseFloat(LOKASI.lat), parseFloat(LOKASI.lon)]); pickMap.setView([parseFloat(LOKASI.lat), parseFloat(LOKASI.lon)], 13); }
      setLokasiInfo("📍 Terdeteksi: <b>" + esc(LOKASI.kota) + "</b> (perkiraan dari alamat IP)");
      // isi otomatis alamat kalau masih kosong / belum diisi manual
      const al = $("alamat");
      if (al && !al.value.trim()) {
        al.value = [o.city, o.region, o.country_name].filter(Boolean).join(", ");
      }
      toast("Lokasi terdeteksi: " + LOKASI.kota, "good");
    } catch (e) {
      setLokasiInfo("Gagal mendeteksi lokasi. Isi alamat manual ya.");
      toast("Gagal mendeteksi lokasi", "bad");
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  /* ---------- 7b. Submit pesanan ---------- */
  function validasiDasar() {
    const nama = $("nama").value.trim();
    const hp = $("hp").value.trim();
    const alamat = $("alamat").value.trim();
    if (nama.length < 2) return "Nama pemesan wajib diisi.";
    if (!/^[0-9+\-\s]{8,18}$/.test(hp)) return "No. HP tidak valid (min 8 angka).";
    if (alamat.length < 8) return "Alamat pengiriman terlalu pendek.";
    const { items, totalPcs } = kumpulkanPesanan();
    if (!items.length) return "Pilih minimal 1 ukuran dengan jumlah > 0.";
    if (totalPcs < (C.MIN_PCS || 1)) return "Minimal pemesanan " + (C.MIN_PCS || 1) + " pcs.";
    return "";
  }

  function payloadPesanan(tambah) {
    const { items, totalPcs, total } = hitungTotal();
    return {
      secret: C.SECRET,
      aksi: "pesanan",
      no_pesanan: tambah ? "" : nomorPesananAktif || "", // kosong = buat baru
      nama: $("nama").value.trim(),
      hp: $("hp").value.trim(),
      alamat: $("alamat").value.trim(),
      catatan: $("catatan").value.trim(),
      items,                 // [{ukuran:"L", qty:3}, ...]
      total_pcs: totalPcs,
      harga_satuan: Number(C.HARGA_SATUAN) || 0,
      // lokasi (dari tombol "Gunakan lokasi saya" / peta)
      lat: LOKASI.lat,
      lon: LOKASI.lon,
      kota: LOKASI.kota,
      total: total
    };
  }

  $("form").addEventListener("submit", async (e) => {
    e.preventDefault();
    $("errForm").style.display = "none";
    $("errBukti").style.display = "none";
    $("okMsg").style.display = "none";

    const err = validasiDasar();
    if (err) { $("errForm").textContent = err; $("errForm").style.display = "block"; toast(err, "bad"); return; }

    const btn = $("btnKirim");
    const bukti = $("bukti").files[0];

    try {
      btn.disabled = true;
      btn.innerHTML = '<span class="spinner"></span>' + (nomorPesananAktif ? "Mengirim bukti..." : "Mengirim pesanan...");

      // 7a. Belum punya nomor pesanan -> kirim pesanan dulu
      if (!nomorPesananAktif) {
        const out = await kirimKeSheet(payloadPesanan(false));
        nomorPesananAktif = out.no_pesanan;
        $("setelahKirim").innerHTML =
          "No. Pesanan: <b>" + out.no_pesanan + "</b> · Total bayar: <b>" + rp(out.total) + "</b>" +
          "<br>Simpan nomor ini. Silakan transfer lalu upload bukti bayar.";
        // tombol notifikasi WhatsApp ke admin
        const wa = waLinkAdmin(out.no_pesanan, out.total);
        if (wa) { $("waNotif").href = wa; $("waNotif").style.display = "inline-flex"; }
        toast("Pesanan tersimpan! No. " + out.no_pesanan, "good");
        if (!bukti) {
          $("okMsg").textContent = "Pesanan berhasil dicatat. Sekarang upload foto bukti bayar, lalu tekan Kirim Lagi.";
          $("okMsg").style.display = "block";
          return;
        }
      }

      // 7b. Ada bukti bayar -> upload ke Drive lalu update sheet
      if (bukti) {
        const urlFb = await uploadFile(bukti);
        await kirimKeSheet({
          secret: C.SECRET,
          aksi: "bukti",
          no_pesanan: nomorPesananAktif,
          bukti_url: urlFb
        });
        $("okMsg").textContent = "Bukti bayar berhasil dikirim untuk pesanan " + nomorPesananAktif + " ✓";
        $("okMsg").style.display = "block";
        toast("Bukti bayar terkirim ✓", "good");
        // reset form untuk pesanan baru
        setTimeout(() => {
          $("form").reset();
          listEl.innerHTML = "";
          buatBaris("L");
          nomorPesananAktif = null;
          LOKASI.lat = ""; LOKASI.lon = ""; LOKASI.kota = "";
          if (pickMarker) pickMarker.remove(); pickMarker = null;
          setLokasiInfo("Klik <b>📍 Lokasi</b> untuk mendeteksi kota kamu otomatis (perkiraan dari IP).");
          const lm = document.getElementById("locMap"); if (lm) lm.style.display = "none";
          $("drop").classList.remove("has");
          $("dropText").textContent = "Ketuk / klik untuk memilih foto bukti bayar";
          $("drop").querySelector("img")?.remove();
          $("setelahKirim").textContent = "";
          $("waNotif").style.display = "none";
        }, 1500);
      } else {
        $("errBukti").textContent = "Bukti bayar wajib dipilih.";
        $("errBukti").style.display = "block";
        toast("Pilih foto bukti bayar dulu", "bad");
      }
    } catch (ex) {
      $("errForm").textContent = ex.message || "Terjadi kesalahan.";
      $("errForm").style.display = "block";
      toast(ex.message || "Terjadi kesalahan", "bad");
      // jika pesanan sudah tersimpan tetapi bukti gagal, biarkan nomor tetap ada
    } finally {
      btn.disabled = false;
      btn.textContent = nomorPesananAktif ? "Kirim Bukti" : "Kirim Pesanan";
    }
  });

  /* ---------- 7c. Tombol lokasi + peta pilih lokasi ---------- */
  const btnLoc = document.getElementById("btnLoc");
  if (btnLoc) btnLoc.addEventListener("click", deteksiLokasi);

  let pickMap = null, pickMarker = null;
  function bukaPeta() {
    const box = document.getElementById("locMap");
    if (!box || typeof L === "undefined") { toast("Peta tidak bisa dimuat", "bad"); return; }
    const tampil = box.style.display === "none" || !box.style.display;
    box.style.display = tampil ? "block" : "none";
    if (!tampil) return;
    if (!pickMap) {
      const start = LOKASI.lat ? [parseFloat(LOKASI.lat), parseFloat(LOKASI.lon)] : [-2.5, 118];
      pickMap = L.map("locMap").setView(start, LOKASI.lat ? 13 : 5);
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(pickMap);
      pickMap.on("click", (ev) => {
        const la = ev.latlng.lat.toFixed(6), lo = ev.latlng.lng.toFixed(6);
        LOKASI.lat = la; LOKASI.lon = lo; LOKASI.kota = "";
        if (pickMarker) pickMarker.setLatLng(ev.latlng); else pickMarker = L.marker(ev.latlng).addTo(pickMap);
        setLokasiInfo("📍 Lokasi dipilih: <b>" + la + ", " + lo + "</b> (klik peta untuk ganti)");
        reverseGeocode(la, lo);
      });
    }
    if (LOKASI.lat) {
      const ll = L.latLng(parseFloat(LOKASI.lat), parseFloat(LOKASI.lon));
      if (pickMarker) pickMarker.setLatLng(ll); else pickMarker = L.marker(ll).addTo(pickMap);
      pickMap.setView(ll, 13);
    }
    setTimeout(() => pickMap.invalidateSize(), 120);
  }

  async function reverseGeocode(la, lo) {
    try {
      const res = await fetch("https://nominatim.openstreetmap.org/reverse?format=json&zoom=10&lat=" + la + "&lon=" + lo);
      const o = await res.json();
      const a = (o && o.address) || {};
      const kota = a.city || a.town || a.county || a.state || "";
      if (kota) {
        LOKASI.kota = [kota, a.state].filter(Boolean).join(", ");
        setLokasiInfo("📍 Terdeteksi: <b>" + esc(LOKASI.kota) + "</b>");
        const al = $("alamat");
        if (al && al.value.trim().length < 4) al.value = [kota, a.state, a.country].filter(Boolean).join(", ");
      }
    } catch (e) { /* diamkan */ }
  }

  const btnPick = document.getElementById("btnPickLoc");
  if (btnPick) btnPick.addEventListener("click", bukaPeta);

  /* ---------- 8. Pilih file bukti ---------- */
  const drop = $("drop"), inputBukti = $("bukti");
  drop.addEventListener("click", () => inputBukti.click());
  drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.style.borderColor = "#f2a33c"; });
  drop.addEventListener("dragleave", () => { drop.style.borderColor = ""; });
  drop.addEventListener("drop", (e) => {
    e.preventDefault(); drop.style.borderColor = "";
    if (e.dataTransfer.files[0]) { inputBukti.files = e.dataTransfer.files; pratinjauBukti(); }
  });
  inputBukti.addEventListener("change", pratinjauBukti);

  function pratinjauBukti() {
    const f = inputBukti.files[0];
    const old = drop.querySelector("img"); if (old) old.remove();
    if (!f) { drop.classList.remove("has"); $("dropText").textContent = "Ketuk / klik untuk memilih foto bukti bayar"; return; }
    if (f.size > 5 * 1024 * 1024) { toast("Ukuran foto maksimal 5 MB", "bad"); inputBukti.value = ""; return; }
    $("dropText").textContent = "✓ " + f.name;
    drop.classList.add("has");
    const img = document.createElement("img");
    img.alt = "Pratinjau bukti bayar";
    img.src = URL.createObjectURL(f);
    drop.appendChild(img);
  }

  /* ---------- 8b. Notifikasi WhatsApp ke admin ---------- */
  function waLinkAdmin(noPesanan, total) {
    const wa = String(SET.wa_admin || C.WA_ADMIN || "").replace(/[^0-9]/g, "");
    if (!wa) return "";
    const { items } = kumpulkanPesanan();
    const detail = items.map((i) => i.ukuran + " " + i.qty + " pcs").join(", ");
    const msg =
      "*PESANAN BARU — " + (C.NAMA_APP || "Beli Batik BMKG") + "*\n" +
      "No. Pesanan: " + noPesanan + "\n" +
      "Nama: " + $("nama").value.trim() + "\n" +
      "HP: " + $("hp").value.trim() + "\n" +
      "Ukuran: " + detail + "\n" +
      "Total Bayar: " + rp(total) + "\n" +
      "Alamat: " + $("alamat").value.trim() +
      ($("catatan").value.trim() ? "\nCatatan: " + $("catatan").value.trim() : "") +
      "\n\nCek di admin: " + location.origin + "/admin.html";
    return "https://wa.me/" + wa + "?text=" + encodeURIComponent(msg);
  }

  /* ---------- 9. Tracking / cek status ---------- */
  const STEPS = ["Menunggu Pembayaran", "Bukti Terkirim", "Diproses (Packing)", "Dikirim", "Selesai"];
  const LABEL = {
    "Menunggu Pembayaran": "Menunggu pembayaran kamu",
    "Bukti Terkirim": "Bukti bayar diterima, menunggu dicek admin",
    "Diproses (Packing)": "Pesanan sedang dipacking",
    "Dikirim": "Pesanan sudah dikirim",
    "Selesai": "Pesanan selesai"
  };

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  }

  $("btnTrack").addEventListener("click", async () => {
    const no = $("trackNo").value.trim();
    $("trackErr").style.display = "none";
    $("trackInfo").style.display = "none";
    if (!no) { $("trackErr").textContent = "Masukkan nomor pesanan."; $("trackErr").style.display = "block"; return; }

    const btn = $("btnTrack");
    btn.disabled = true; btn.textContent = "Mencari...";
    try {
      const out = await kirimKeSheet({ secret: C.SECRET, aksi: "track", no_pesanan: no });
      const p = out.pesanan;
      if (!p) { $("trackErr").textContent = "Nomor pesanan tidak ditemukan."; $("trackErr").style.display = "block"; return; }

      const idx = STEPS.indexOf(p.status);
      const stepsHtml = STEPS.map((s, i) => {
        const cls = i < idx ? "done" : i === idx ? "done cur" : "";
        return '<div class="tstep ' + cls + '"><i></i>' + esc(s) + (i === idx ? ' · ' + esc(LABEL[s] || "") : '') + '</div>';
      }).join("");

      $("trackInfo").innerHTML =
        '<div class="tin">' +
          '<b>No. Pesanan</b><span><b>' + esc(p.no) + '</b></span>' +
          '<b>Nama</b><span>' + esc(p.nama) + '</span>' +
          '<b>Ukuran</b><span>' + esc(p.ukuran) + ' (' + p.pcs + ' pcs)</span>' +
          '<b>Total Bayar</b><span>' + rp(p.total) + '</span>' +
          '<b>Alamat</b><span>' + esc(p.alamat) + '</span>' +
          '<b>Status</b><span>' + esc(p.status) + '</span>' +
        '</div>' +
        (p.resi ? '<div class="tresi">No. Resi: <code>' + esc(p.resi) + '</code>' + (p.kurir ? ' · ' + esc(p.kurir) : '') + '</div>' : '') +
        '<div style="margin-top:10px">' + stepsHtml + '</div>' +
        (p.bukti ? '<div style="margin-top:8px"><a href="' + esc(p.bukti) + '" target="_blank" rel="noopener" style="color:var(--acc)">Lihat bukti bayar</a></div>' : '');
      $("trackInfo").style.display = "block";
    } catch (ex) {
      $("trackErr").textContent = ex.message || "Gagal melacak.";
      $("trackErr").style.display = "block";
    } finally {
      btn.disabled = false; btn.textContent = "Lacak";
    }
  });

  /* ---------- 9b. Pengaturan dari sheet (WA admin, link sheet, harga) ---------- */
  const SET = { wa_admin: C.WA_ADMIN || "", link_sheet: "", harga_satuan: C.HARGA_SATUAN || 0, catatan: "" };
  const SHEET_LINK_KEY = "batik_sheet_link";

  async function muatPengaturanPublik() {
    try {
      const out = await kirimKeSheet({ secret: C.SECRET, aksi: "getSettings" });
      if (out.wa_admin) SET.wa_admin = String(out.wa_admin).replace(/[^0-9]/g, "");
      if (out.link_sheet) SET.link_sheet = out.link_sheet;
      if (out.harga_satuan) { SET.harga_satuan = out.harga_satuan; }
      if (out.catatan) SET.catatan = out.catatan;
    } catch (e) { /* pakai config.js */ }
    renderPengaturanUI();
  }

  function renderPengaturanUI() {
    // harga tampil mengikuti setting bila ada
    if (SET.harga_satuan) {
      C.HARGA_SATUAN = SET.harga_satuan;
      $("hargaHero").textContent = rp(SET.harga_satuan);
      hitungTotal();
    }
    // tombol lihat google sheet
    let wrap = document.getElementById("sheetLinkWrap");
    if (SET.link_sheet) {
      if (!wrap) {
        wrap = document.createElement("div");
        wrap.id = "sheetLinkWrap";
        wrap.style.cssText = "margin-top:14px";
        const stat = document.querySelector("#pesan .form-grid");
        if (stat) stat.parentElement.insertBefore(wrap, stat.parentElement.firstChild);
      }
      wrap.innerHTML = '<a class="btn btn-ghost" href="' + esc(SET.link_sheet) + '" target="_blank" rel="noopener" style="text-decoration:none">📊 Lihat Google Sheet</a>' +
        (SET.catatan ? '<div class="hint">' + esc(SET.catatan) + '</div>' : "");
    }
  }

  /* ---------- 10. Init ---------- */
  buatBaris(C.UKURAN && C.UKURAN.includes("L") ? "L" : (C.UKURAN || ["L"])[0]);
  muatPengaturanPublik();
})();
