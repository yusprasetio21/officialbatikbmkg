/* =========================================================
   ADMIN — Beli Batik BMKG
   - Dashboard: total terjual, uang masuk, penjualan per produk, peta pembeli
   - Kelola pesanan: status → packing → kirim (res.kirim) → selesai
   Memanggil Apps Script (Code.gs): aksi "list" & "update"
   ========================================================= */
(function () {
  "use strict";
  const C = window.CONFIG || {};
  const $ = (id) => document.getElementById(id);
  const rp = (n) => "Rp " + Number(n || 0).toLocaleString("id-ID");

  /* ---------- token admin ---------- */
  const KEY = "batik_admin_token";
  function getToken() { return localStorage.getItem(KEY) || ""; }
  function setToken(t) { localStorage.setItem(KEY, t); }

  /* ---------- cek konfigurasi sebelum request ---------- */
  function cekKonfigurasi() {
    const url = (C.WEB_APP_URL || "").trim();
    if (!url || url.indexOf("GANTI_DENGAN_URL") !== -1) {
      return "config.js belum diisi: WEB_APP_URL masih URL contoh. Deploy Code.gs sebagai Web App lalu tempel URL /exec ke config.js.";
    }
    if (url.indexOf("/exec") === -1) {
      return "WEB_APP_URL harus diakhiri /exec (bukan /dev). Salin URL deploy Web App yang benar ke config.js.";
    }
    return "";
  }

  /* ---------- panggil Apps Script ---------- */
  async function api(payload) {
    const masalah = cekKonfigurasi();
    if (masalah) throw new Error(masalah);
    let res;
    try {
      res = await fetch(C.WEB_APP_URL, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(Object.assign({ secret: C.SECRET, token: getToken() }, payload)),
        redirect: "follow"
      });
    } catch (e) {
      throw new Error("Tidak bisa menghubungi Apps Script (jaringan/CORS). Cek WEB_APP_URL dan pastikan deploy: Access = Anyone.");
    }
    const teks = await res.text();
    if (res.status === 404) throw new Error("URL Apps Script tidak ditemukan (404). Pastikan deploy Web App dan URL di config.js benar.");
    if (res.status === 401 || res.status === 403) throw new Error("Akses Apps Script ditolak. Deploy ulang: Execute as = Me, Access = Anyone.");
    let out;
    try { out = JSON.parse(teks); } catch (e) {
      throw new Error("Respon tidak valid (bukan JSON). Biasanya Code.gs di Apps Script belum di-deploy ulang. " + teks.slice(0, 120));
    }
    if (!out.ok) throw new Error(out.error || "Gagal");
    return out;
  }

  function toast(msg, type) {
    const t = $("toast");
    t.textContent = msg; t.className = "toast show " + (type || "");
    setTimeout(() => (t.className = "toast " + (type || "")), 3600);
  }

  /* ---------- state ---------- */
  let rows = [];
  let aktif = null;

  const STATUS_ORDER = [
    "Menunggu Pembayaran", "Bukti Terkirim", "Diproses (Packing)", "Dikirim", "Selesai"
  ];
  const STATUS_LUNAS = ["Diproses (Packing)", "Dikirim", "Selesai"]; // sudah dibayar
  function pillClass(s) {
    if (s.indexOf("Menunggu") === 0) return "p-wait";
    if (s.indexOf("Bukti") === 0) return "p-paid";
    if (s.indexOf("Packing") >= 0) return "p-pack";
    if (s.indexOf("Dikirim") === 0) return "p-ship";
    return "p-done";
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  }

  /* ---------- parse detail pesanan: "Kain Batik 3 Meter 3 pcs, Bisban 1 pcs" -> {nama: qty} ---------- */
  function parseUkuran(str) {
    const out = {};
    String(str || "").split(",").forEach((part) => {
      const p = part.trim();
      const m = p.match(/^(.+?)\s+(\d+)\s*(?:pcs)?$/i);
      if (m) {
        const nama = m[1].trim().toUpperCase();
        out[nama] = (out[nama] || 0) + parseInt(m[2], 10);
      }
    });
    return out;
  }

  /* ---------- ekstrak kota dari alamat (best-effort, tanpa API) ---------- */
  function tebakKota(alamat) {
    const a = String(alamat || "");
    const m1 = a.match(/(?:kota|kabupaten|kab\.?)\s+([A-Za-zÀ-ÿ .'-]+)/i);
    if (m1) {
      return (a.match(/kota\s+/i) ? "Kota " : "Kab. ") + m1[1].split(",")[0].trim();
    }
    const parts = a.split(",").map((s) => s.trim()).filter(Boolean);
    if (parts.length >= 2) return parts[parts.length - 2];
    return parts[0] || "—";
  }

  /* ---------- lokasi pesanan ---------- */
  function lokasiPesanan(r) {
    const lat = parseFloat(r.lat), lon = parseFloat(r.lon);
    const pakaiKoord = !isNaN(lat) && !isNaN(lon) && lat !== 0 && lon !== 0;
    const kota = (r.kota || "").trim() || tebakKota(r.alamat);
    return { lat: pakaiKoord ? lat : null, lon: pakaiKoord ? lon : null, kota: kota };
  }

  /* ---------- hitung statistik ---------- */
  function hitungStat(list) {
    const perUkuran = {};
    let totalPcs = 0, totalSemua = 0, totalLunas = 0, pcsLunas = 0;
    const perKota = {};

    list.forEach((r) => {
      const uk = parseUkuran(r.ukuran);
      let pcs = 0;
      Object.keys(uk).forEach((k) => {
        perUkuran[k] = (perUkuran[k] || 0) + uk[k];
        pcs += uk[k];
      });
      if (!pcs) pcs = Number(r.pcs) || 0;
      totalPcs += pcs;
      totalSemua += Number(r.total) || 0;

      const lunas = STATUS_LUNAS.indexOf(r.status) >= 0 || r.status === "Bukti Terkirim";
      if (lunas) { totalLunas += Number(r.total) || 0; pcsLunas += pcs; }

      const lk = lokasiPesanan(r);
      const kota = lk.kota || "—";
      if (!perKota[kota]) perKota[kota] = { pcs: 0, total: 0, nama: [], lat: null, lon: null, alamat: [] };
      perKota[kota].pcs += pcs;
      perKota[kota].total += Number(r.total) || 0;
      perKota[kota].nama.push(r.nama);
      perKota[kota].alamat.push(r.alamat);
      if (lk.lat && lk.lon && !perKota[kota].lat) { perKota[kota].lat = lk.lat; perKota[kota].lon = lk.lon; }
    });

    return { perUkuran, perKota, totalPcs, totalSemua, totalLunas, pcsLunas, jumlah: list.length };
  }

  /* ---------- render dashboard ---------- */
  function renderDashboard() {
    const st = hitungStat(rows);

    $("stPcs").textContent = st.totalPcs.toLocaleString("id-ID");
    $("stPaid").textContent = rp(st.totalLunas);
    $("stPaidSub").textContent = "dari " + st.jumlah + " pesanan";
    $("stUnpaid").textContent = rp(st.totalSemua - st.totalLunas);
    $("stUnpaidSub").textContent = "menunggu pembayaran";
    $("stAll").textContent = rp(st.totalSemua);
    $("stAllSub").textContent = "semua pesanan";

    /* chart per produk */
    const keys = Object.keys(st.perUkuran).sort((a, b) => st.perUkuran[b] - st.perUkuran[a]);
    const max = Math.max.apply(null, keys.map((k) => st.perUkuran[k]).concat([1]));
    $("sizeChart").innerHTML = keys.length
      ? keys.map((k) => {
          const v = st.perUkuran[k];
          return '<div class="hrow"><div class="k">' + esc(k) + '</div>' +
            '<div class="hbar"><i style="width:' + Math.round((v / max) * 100) + '%"></i></div>' +
            '<div class="v">' + v + ' pcs</div></div>';
        }).join("")
      : '<div class="empty">Belum ada penjualan.</div>';

    renderMap(st.perKota);
  }

  /* ---------- peta Leaflet (OpenStreetMap) ---------- */
  let map = null, markerLayer = null, geocodeCache = {};
  function ensureMap() {
    if (map || typeof L === "undefined") return map;
    map = L.map("map", { scrollWheelZoom: true }).setView([-2.5, 118], 4);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: "© OpenStreetMap"
    }).addTo(map);
    markerLayer = L.layerGroup().addTo(map);
    return map;
  }

  async function geocode(q) {
    if (geocodeCache[q] !== undefined) return geocodeCache[q];
    try {
      const res = await fetch("https://nominatim.openstreetmap.org/search?format=json&limit=1&q=" + encodeURIComponent(q), {
        headers: { "Accept": "application/json" }
      });
      const out = await res.json();
      const hit = out && out[0] ? { lat: parseFloat(out[0].lat), lon: parseFloat(out[0].lon) } : null;
      geocodeCache[q] = hit;
      return hit;
    } catch (e) { geocodeCache[q] = null; return null; }
  }

  async function renderMap(perKota) {
    if (!ensureMap()) {
      $("mapHint").textContent = "Peta gagal dimuat (periksa koneksi internet).";
      return;
    }
    markerLayer.clearLayers();
    const kotas = Object.keys(perKota).filter((k) => k && k !== "—");
    if (!kotas.length) {
      $("mapHint").textContent = "Belum ada alamat pembeli untuk dipetakan.";
      return;
    }
    $("mapHint").textContent = "Mencari lokasi " + kotas.length + " kota…";

    let found = 0, nomor = 0, dariGps = 0;
    for (const kota of kotas) {
      nomor++;
      const data = perKota[kota];
      // kalau pembeli mengirim koordinat (tombol lokasi / peta), pakai langsung
      let geo = (data.lat && data.lon) ? { lat: data.lat, lon: data.lon } : null;
      const akurat = !!geo;
      if (!geo) geo = await geocode(kota + ", Indonesia");

      if (geo) {
        found++;
        if (akurat) dariGps++;
        const m = L.circleMarker([geo.lat, geo.lon], {
          radius: 8 + Math.min(18, data.pcs * 1.6),
          color: akurat ? "#2f7d5b" : "#1d6fb8", weight: 2,
          fillColor: akurat ? "#2f7d5b" : "#1d6fb8", fillOpacity: .45
        });
        m.bindPopup(
          "<b>" + esc(kota) + "</b><br>" +
          "Total: <b>" + data.pcs + " pcs</b> · " + rp(data.total) + "<br>" +
          "Pembeli: " + esc(data.nama.join(", ")) +
          '<br><span style="color:#7b93a8">' + (akurat ? "lokasi dari pembeli" : "estimasi dari alamat") + '</span>'
        );
        m.addTo(markerLayer);
      }
      // hormati rate limit Nominatim (1 request/detik)
      if (!akurat && nomor < kotas.length) await new Promise((r) => setTimeout(r, 1100));
    }

    if (found) {
      map.fitBounds(L.featureGroup(markerLayer.getLayers()).getBounds().pad(0.3), { maxZoom: 12 });
      $("mapHint").textContent = found + " lokasi terpetakan" + (dariGps ? " · " + dariGps + " dari koordinat pembeli" : " (estimasi dari alamat pengiriman).");
    } else {
      $("mapHint").textContent = "Kota tidak ditemukan di peta — cek format alamat (sertakan nama kota/kabupaten).";
    }
  }

  /* ---------- render tab ---------- */
  function renderTabs() {
    const aktifTab = $("filter").value || "";
    const counts = {};
    rows.forEach((r) => { counts[r.status] = (counts[r.status] || 0) + 1; });
    const wrap = $("tabs");
    wrap.innerHTML = "";
    const all = document.createElement("button");
    all.className = "tab" + (aktifTab === "" ? " on" : "");
    all.textContent = "Semua (" + rows.length + ")";
    all.onclick = () => { $("filter").value = ""; renderTabs(); render(); };
    wrap.appendChild(all);
    STATUS_ORDER.forEach((s) => {
      const b = document.createElement("button");
      b.className = "tab" + (aktifTab === s ? " on" : "");
      b.textContent = s + " (" + (counts[s] || 0) + ")";
      b.onclick = () => { $("filter").value = s; renderTabs(); render(); };
      wrap.appendChild(b);
    });
  }

  /* ---------- render tabel ---------- */
  function render() {
    const q = $("q").value.toLowerCase();
    const f = $("filter").value;
    const list = rows.filter((r) => {
      if (f && r.status !== f) return false;
      if (!q) return true;
      return (r.nama + " " + r.no + " " + r.resi + " " + r.hp + " " + r.alamat).toLowerCase().indexOf(q) >= 0;
    });

    const tb = $("tbody");
    tb.innerHTML = "";
    $("empty").style.display = list.length ? "none" : "block";

    list.forEach((r) => {
      const tr = document.createElement("tr");
      tr.innerHTML =
        '<td><span class="no">' + esc(r.no) + '</span><div class="mut" style="font-size:11px">' + esc(r.waktu) + '</div></td>' +
        '<td><b>' + esc(r.nama) + '</b><div class="mut" style="font-size:11px">' + esc(r.hp) + '</div></td>' +
        '<td>' + esc(r.ukuran) + '<div class="mut" style="font-size:11px">' + r.pcs + ' pcs</div></td>' +
        '<td>' + rp(r.total) + '</td>' +
        '<td><span class="pill ' + pillClass(r.status) + '">' + esc(r.status) + '</span></td>' +
        '<td>' + (r.resi ? esc(r.resi) + '<div class="mut" style="font-size:11px">' + esc(r.kurir) + '</div>' : '<span class="mut">—</span>') + '</td>' +
        '<td><button class="btn btn-ghost btn-sm">Kelola</button></td>';
      tr.querySelector("button").onclick = () => bukaModal(r);
      tb.appendChild(tr);
    });
  }

  /* ---------- modal ---------- */
  function bukaModal(r) {
    aktif = r;
    $("mTitle").textContent = r.no;
    $("mKv").innerHTML =
      '<b>Nama</b><span>' + esc(r.nama) + '</span>' +
      '<b>No. HP</b><span>' + esc(r.hp) + '</span>' +
      '<b>Alamat</b><span>' + esc(r.alamat) + '</span>' +
      '<b>Kota</b><span>' + esc(lokasiPesanan(r).kota || tebakKota(r.alamat)) + '</span>' +
      '<b>Lokasi</b><span>' + (function () {
        const lk = lokasiPesanan(r);
        return lk.lat
          ? '<a href="https://www.google.com/maps?q=' + lk.lat + ',' + lk.lon + '" target="_blank" rel="noopener" style="color:#0f4c81;font-weight:600">Buka di Google Maps ↗</a>'
          : '<span style="color:#5b7183">tidak ada koordinat (pakai tebakan kota)</span>';
      })() + '</span>' +
      '<b>Produk</b><span>' + esc(r.ukuran) + '</span>' +
      '<b>Total</b><span>' + rp(r.total) + ' (' + r.pcs + ' pcs × ' + rp(r.harga) + ')</span>' +
      '<b>Catatan</b><span>' + (esc(r.catatan) || '—') + '</span>' +
      '<b>Status</b><span>' + esc(r.status) + '</span>';
    $("mBukti").innerHTML = r.bukti
      ? '<a href="' + esc(r.bukti) + '" target="_blank" rel="noopener">' +
        '<img src="' + esc(r.bukti) + '" alt="Bukti bayar" style="max-width:100%;max-height:180px;border-radius:8px;border:1px solid var(--line)"></a>' +
        '<div class="mut" style="font-size:11px">Klik gambar untuk buka bukti bayar</div>'
      : '<span class="mut" style="font-size:12px">Belum ada bukti bayar.</span>';
    $("mResi").value = r.resi || "";
    $("mKurir").value = r.kurir || "";
    $("modal").classList.add("on");
  }
  $("mClose").onclick = () => $("modal").classList.remove("on");
  $("modal").onclick = (e) => { if (e.target.id === "modal") $("modal").classList.remove("on"); };

  async function simpanUpdate(status) {
    if (!aktif) return;
    try {
      await api({
        aksi: "update",
        no_pesanan: aktif.no,
        status: status,
        resi: $("mResi").value.trim(),
        kurir: $("mKurir").value.trim()
      });
      toast("Status " + aktif.no + " → " + status, "good");
      $("modal").classList.remove("on");
      await load();
    } catch (e) {
      toast(e.message || "Gagal update", "bad");
    }
  }
  $("btnPack").onclick = () => simpanUpdate("Diproses (Packing)");
  $("btnShip").onclick = () => {
    if (!$("mResi").value.trim()) { toast("Isi no. resi dulu", "bad"); return; }
    simpanUpdate("Dikirim");
  };
  $("btnDone").onclick = () => simpanUpdate("Selesai");

  /* ---------- PRODUK & FOTO ---------- */
  function uploadFotoProduk(file) {
    if (!C.UPLOAD_URL) {
      return Promise.reject(new Error("UPLOAD_URL belum diisi di config.js (lihat README bagian 'Bukti bayar')."));
    }
    const fd = new FormData();
    fd.append("file", file);
    fd.append("prefix", (C.UPLOAD_RESEP || "batikbmkg") + "-produk");
    fd.append("secret", C.SECRET || "");
    return fetch(C.UPLOAD_URL, { method: "POST", body: fd })
      .then((res) => res.json().catch(() => ({})).then((out) => {
        if (!res.ok || !out.url) {
          throw new Error(out.error || "Upload foto gagal (HTTP " + res.status + ")");
        }
        return out.url;
      }));
  }

  function simpanProduk(p, patch) {
    return api({
      aksi: "saveProdukFoto",
      kode: p.kode,
      nama: patch.nama !== undefined ? patch.nama : (p.nama || p.kode),
      harga: patch.harga !== undefined ? Number(patch.harga) || 0 : Number(p.harga) || 0,
      stok: patch.stok !== undefined ? Number(patch.stok) || 0 : Number(p.stok) || 0,
      gambar: patch.gambar !== undefined ? patch.gambar : (p.gambar || ""),
      tipe: patch.tipe !== undefined ? patch.tipe : (p.tipe || "kain")
    });
  }

  function buatFotoItem(p, box, reload) {
    const item = document.createElement("div");
    item.className = "foto-item";

    const thumb = document.createElement("div");
    thumb.className = "foto-thumb";
    if (p.gambar) {
      const im = document.createElement("img");
      im.src = p.gambar; im.alt = p.nama || p.kode;
      thumb.appendChild(im);
    } else {
      thumb.textContent = String(p.nama || "P").trim().charAt(0).toUpperCase();
    }

    const baju = String(p.tipe || "kain").toLowerCase() === "baju";

    const info = document.createElement("div");
    info.className = "foto-info";
    info.innerHTML = '<b>' + esc(p.nama || p.kode) + '</b>' +
      '<small>' + esc(p.kode || "") + ' &middot; ' + rp(p.harga) + '</small>' +
      '<small style="display:block;margin-top:2px">Tipe: <b>' + (baju ? "Baju Batik (ukuran S XXL)" : "Kain / lainnya") + '</b></small>';

    const acts = document.createElement("div");
    acts.className = "foto-acts";

    const input = document.createElement("input");
    input.type = "file"; input.accept = "image/*";

    const btnUp = document.createElement("button");
    btnUp.type = "button"; btnUp.className = "btn btn-primary"; btnUp.textContent = "Upload Foto";

    const btnDel = document.createElement("button");
    btnDel.type = "button"; btnDel.className = "btn btn-ghost"; btnDel.textContent = "Hapus Foto";
    btnDel.style.display = p.gambar ? "" : "none";

    const btnTipe = document.createElement("button");
    btnTipe.type = "button"; btnTipe.className = "btn btn-ghost";
    btnTipe.textContent = baju ? "Jadikan Kain" : "Jadikan Baju Batik";
    btnTipe.title = "Produk 'Baju Batik' memakai pilihan ukuran S/M/L/XL/XXL saat dibeli";

    btnUp.addEventListener("click", () => input.click());
    input.addEventListener("change", async () => {
      const f = input.files[0];
      if (!f) return;
      if (f.size > 5 * 1024 * 1024) { toast("Ukuran foto maksimal 5 MB", "bad"); input.value = ""; return; }
      btnUp.disabled = true; btnUp.innerHTML = '<span class="spinner"></span>Upload.';
      try {
        const url = await uploadFotoProduk(f);
        await simpanProduk(p, { gambar: url });
        p.gambar = url;
        thumb.innerHTML = "";
        const im = document.createElement("img");
        im.src = url; im.alt = p.nama || p.kode;
        thumb.appendChild(im);
        btnDel.style.display = "";
        toast("Foto " + (p.nama || p.kode) + " tersimpan", "good");
      } catch (e) {
        toast(e.message || "Gagal upload", "bad");
      } finally {
        btnUp.disabled = false; btnUp.textContent = "Upload Foto";
        input.value = "";
      }
    });

    btnDel.addEventListener("click", async () => {
      btnDel.disabled = true;
      try {
        await simpanProduk(p, { gambar: "" });
        p.gambar = "";
        thumb.innerHTML = "";
        thumb.textContent = String(p.nama || "P").trim().charAt(0).toUpperCase();
        btnDel.style.display = "none";
        toast("Foto dihapus", "good");
      } catch (e) {
        toast(e.message || "Gagal hapus", "bad");
      } finally {
        btnDel.disabled = false;
      }
    });

    btnTipe.addEventListener("click", async () => {
      btnTipe.disabled = true;
      const baru = baju ? "kain" : "baju";
      try {
        await simpanProduk(p, { tipe: baru });
        p.tipe = baru;
        toast((p.nama || p.kode) + " sekarang: " + (baru === "baju" ? "Baju Batik (ada ukuran)" : "Kain"), "good");
        reload();
      } catch (e) {
        toast(e.message || "Gagal simpan tipe", "bad");
        btnTipe.disabled = false;
      }
    });

    acts.append(input, btnUp, btnDel, btnTipe);
    item.append(thumb, info, acts);
    box.appendChild(item);
  }

  async function renderFotoProduk() {
    const box = $("fotoList");
    if (!box) return;
    box.innerHTML = '<div class="empty">Memuat produk.</div>';
    $("fotoMsg").textContent = "";

    // 1. daftar produk dari config.js
    let produk = Array.isArray(C.PRODUK) ? C.PRODUK.slice() : [];

    // 2. ambil foto (dan data) yang tersimpan dari sheet Produk
    try {
      const out = await api({ aksi: "getProduk" });
      const dariSheet = out.produk || [];
      if (dariSheet.length) {
        // gabung: foto & tipe dari sheet menimpa yang di config
        produk = produk.map((p) => {
          const s = dariSheet.find((x) => String(x.kode).toLowerCase() === String(p.kode).toLowerCase());
          return s ? Object.assign({}, p, { gambar: s.gambar || p.gambar || "", tipe: s.tipe || p.tipe || "kain" }) : p;
        });
        // produk yang hanya ada di sheet (dibuat dari admin)
        dariSheet.forEach((s) => {
          if (!produk.find((p) => String(p.kode).toLowerCase() === String(s.kode).toLowerCase())) {
            produk.push({ kode: s.kode, nama: s.nama, harga: s.harga, stok: s.stok, unit: "pcs",
                          tipe: s.tipe || "kain", deskripsi: "", gambar: s.gambar || "" });
          }
        });
      }
    } catch (e) {
      $("fotoMsg").textContent = "Catatan: gagal memuat foto dari sheet (" + (e.message || e) + ")";
    }

    if (!produk.length) {
      box.innerHTML = '<div class="empty">Belum ada produk di config.js (C.PRODUK).</div>';
      return;
    }

    box.innerHTML = "";

    // tombol tambah produk baru (Baju Batik) di atas daftar
    const bar = document.createElement("div");
    bar.className = "row-actions";
    bar.style.marginBottom = "12px";
    const btnAdd = document.createElement("button");
    btnAdd.type = "button"; btnAdd.className = "btn btn-ghost btn-sm";
    btnAdd.textContent = "+ Tambah Baju Batik";
    btnAdd.onclick = async () => {
      const nama = prompt("Nama produk baju (mis. Baju Batik DWP BMKG):");
      if (!nama || !nama.trim()) return;
      const kode = nama.trim().toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-|-$/g, "");
      const harga = parseInt(prompt("Harga per pcs (angka, mis. 250000):") || "0", 10) || 0;
      try {
        await api({ aksi: "saveProdukFoto", kode: kode, nama: nama.trim(), harga: harga,
                    stok: 0, gambar: "", tipe: "baju" });
        toast("Produk baju ditambahkan: " + nama.trim(), "good");
        renderFotoProduk();
      } catch (e) {
        toast(e.message || "Gagal tambah produk", "bad");
      }
    };
    bar.appendChild(btnAdd);
    box.appendChild(bar);

    produk.forEach((p) => buatFotoItem(p, box, renderFotoProduk));
  }
  /* ---------- PENGATURAN ---------- */
  function showView(v) {
    const dash = $("viewDash"), set = $("viewSettings"), foto = $("viewFoto");
    if (!dash || !set) return;
    dash.style.display = v === "dash" ? "" : "none";
    set.style.display = v === "set" ? "" : "none";
    if (foto) foto.style.display = v === "foto" ? "" : "none";
  }
  const tabDash = $("tabDash"), tabSet = $("tabSet"), tabFoto = $("tabFoto");
  if (tabDash) tabDash.onclick = () => { showView("dash"); load(); };
  if (tabSet) tabSet.onclick = () => { showView("set"); muatPengaturan(); };
  if (tabFoto) tabFoto.onclick = () => { showView("foto"); renderFotoProduk(); };
  async function muatPengaturan() {
    try {
      const out = await api({ aksi: "getSettings" });
      $("setWa").value = out.wa_admin || "";
      $("setSheet").value = out.link_sheet || "";
      $("setHarga").value = out.harga_satuan || "";
      $("setCatatan").value = out.catatan || "";
      $("setMsg").textContent = "";
    } catch (e) {
      $("setMsg").textContent = "Gagal memuat pengaturan: " + (e.message || e);
    }
  }

  if ($("btnSaveSet")) $("btnSaveSet").onclick = async () => {
    const wa = $("setWa").value.trim().replace(/[^0-9]/g, "");
    const peng = {
      wa_admin: wa,
      link_sheet: $("setSheet").value.trim(),
      harga_satuan: parseInt($("setHarga").value, 10) || 0,
      catatan: $("setCatatan").value.trim()
    };
    try {
      $("setMsg").textContent = "Menyimpan…";
      await api({ aksi: "saveSettings", pengaturan: peng });
      $("setMsg").textContent = "✓ Tersimpan ke sheet Pengaturan.";
      toast("Pengaturan tersimpan ✓", "good");
    } catch (e) {
      $("setMsg").textContent = "Gagal simpan: " + (e.message || e);
      toast("Gagal simpan pengaturan", "bad");
    }
  };
  if ($("btnReloadSet")) $("btnReloadSet").onclick = muatPengaturan;

  if ($("btnTestSet")) $("btnTestSet").onclick = async () => {
    const msg = $("setMsg");
    const cek = cekKonfigurasi();
    if (cek) { msg.textContent = "❌ " + cek; toast("Konfigurasi belum siap", "bad"); return; }
    msg.textContent = "Menguji koneksi ke Apps Script…";
    try {
      const out = await api({ aksi: "getSettings" });
      msg.textContent = "✅ Terhubung. Sheet Pengaturan terbaca (WA admin: " + (out.wa_admin || "-") + ").";
      toast("Koneksi Apps Script OK ✅", "good");
    } catch (e) {
      msg.textContent = "❌ " + (e.message || e);
      toast("Koneksi gagal", "bad");
    }
  };

  /* ---------- load data ---------- */
  async function load() {
    try {
      const out = await api({ aksi: "list" });
      rows = out.pesanan || [];
      renderTabs();
      render();
      renderDashboard();
    } catch (e) {
      toast(e.message || "Gagal memuat", "bad");
    }
  }

  $("btnRefresh").onclick = load;
  $("q").oninput = render;
  $("filter").onchange = () => { renderTabs(); render(); };

  /* ---------- lock ---------- */
  function tampilkanPeringatanKonfigurasi() {
    const m = cekKonfigurasi();
    if (!m) return;
    if ($("setMsg")) $("setMsg").textContent = m;
    toast(m, "bad");
  }

  $("btnUnlock").onclick = () => {
    const t = $("tokenInput").value.trim();
    if (!t) return;
    setToken(t);
    if (t !== (C.ADMIN_TOKEN || "")) { $("lockErr").textContent = "Token admin salah."; return; }
    $("lockView").style.display = "none";
    $("appView").style.display = "block";
    load();
    tampilkanPeringatanKonfigurasi();
  };

  /* ---------- init ---------- */
  const tk = getToken();
  if (tk && tk === (C.ADMIN_TOKEN || "")) {
    $("lockView").style.display = "none";
    $("appView").style.display = "block";
    load();
    tampilkanPeringatanKonfigurasi();
  } else {
    $("lockView").style.display = "block";
  }
})();
