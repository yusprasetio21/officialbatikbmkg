/* =========================================================
   ADMIN — Official Batik BMKG
   100% Google Sheet (tanpa Google Drive & tanpa Cloudflare Worker!)
   - Dashboard penjualan, channel, grafik produk & peta sebaran pembeli
   - Ambil foto bukti tajam on-demand via aksi "getBukti" + lightbox zoom
   - Upload foto produk langsung ke tab BuktiBayar + CellImage di ProdukStok
   - Simpan override WEB_APP_URL di browser untuk kemudahan serah terima
   ========================================================= */
(function () {
  "use strict";
  const C = window.CONFIG || {};
  const $ = (id) => document.getElementById(id);
  const rp = (n) => "Rp " + Number(n || 0).toLocaleString("id-ID");

  const TOKEN_KEY = "batik_admin_token";
  const URL_KEY = "batik_webapp_url";
  function getToken() { return localStorage.getItem(TOKEN_KEY) || ""; }
  function setToken(t) { localStorage.setItem(TOKEN_KEY, t); }

  function getWebAppUrl() {
    const override = String(localStorage.getItem(URL_KEY) || "").trim();
    if (override) return override;
    return String(C.WEB_APP_URL || "").trim();
  }

  function cekKonfigurasi() {
    const url = getWebAppUrl();
    if (!url || url.indexOf("GANTI_DENGAN_URL") !== -1) {
      return "URL Web App Apps Script belum diisi. Tempel URL /exec di tab Pengaturan.";
    }
    if (url.indexOf("/exec") === -1) {
      return "URL Web App harus diakhiri /exec (bukan /dev).";
    }
    return "";
  }

  function updateBanner() {
    const m = cekKonfigurasi();
    const b = $("cfgBanner");
    if (!b) return;
    if (m) {
      $("cfgBannerText").innerHTML = "⚠️ " + esc(m);
      b.classList.add("show");
    } else {
      b.classList.remove("show");
    }
  }

  /* ---------- panggil Apps Script ---------- */
  async function api(payload, urlOverride) {
    const url = urlOverride || getWebAppUrl();
    if (!url || url.indexOf("GANTI_DENGAN_URL") !== -1) {
      throw new Error("URL Web App Apps Script belum diisi. Buka tab Pengaturan untuk menempel URL /exec.");
    }
    if (url.indexOf("/exec") === -1) {
      throw new Error("URL Web App harus diakhiri /exec (bukan /dev).");
    }
    let res;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(Object.assign({ secret: C.SECRET, token: getToken() }, payload)),
        redirect: "follow"
      });
    } catch (e) {
      throw new Error("Tidak bisa menghubungi Apps Script (jaringan/CORS). Cek URL /exec dan pastikan Access = Anyone.");
    }
    const teks = await res.text();
    if (res.status === 404) throw new Error("URL Apps Script tidak ditemukan (404).");
    if (res.status === 401 || res.status === 403) throw new Error("Akses Apps Script ditolak. Deploy ulang: Execute as = Me, Access = Anyone.");
    let out;
    try { out = JSON.parse(teks); } catch (e) {
      throw new Error("Respon bukan JSON valid (pastikan Code.gs sudah di-deploy ulang sebagai Web App). " + teks.slice(0, 100));
    }
    if (!out.ok) throw new Error(out.error || "Gagal memproses permintaan.");
    return out;
  }

  let toastTimer = null;
  function toast(msg, type) {
    const t = $("toast");
    t.textContent = msg;
    t.className = "toast show " + (type || "");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (t.className = "toast " + (type || "")), 3800);
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  }

  /* ---------- kompresi gambar (upload foto produk ke Sheet) ---------- */
  const CHUNK_SIZE = 45000;
  const MAX_SHARP_LEN = 175000;
  const MAX_THUMB_LEN = 38000;

  function bacaGambar(file) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onerror = () => reject(new Error("Gagal membaca file."));
      fr.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error("File bukan gambar valid."));
        img.onload = () => resolve(img);
        img.src = fr.result;
      };
      fr.readAsDataURL(file);
    });
  }

  function renderCanvas(img, maxW, quality) {
    let w = img.naturalWidth || img.width;
    let h = img.naturalHeight || img.height;
    if (w > maxW) { h = Math.round((h * maxW) / w); w = maxW; }
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    return c.toDataURL("image/jpeg", quality);
  }

  async function kompresGambar(file) {
    const img = await bacaGambar(file);
    let sharp = "";
    for (const [w, q] of [[900, 0.72], [800, 0.65], [700, 0.56], [600, 0.48], [480, 0.42]]) {
      sharp = renderCanvas(img, w, q);
      if (sharp.length <= MAX_SHARP_LEN) break;
    }
    let thumb = "";
    for (const [w, q] of [[280, 0.65], [240, 0.58], [200, 0.5], [160, 0.45]]) {
      thumb = renderCanvas(img, w, q);
      if (thumb.length <= MAX_THUMB_LEN) break;
    }
    const chunks = [];
    for (let i = 0; i < sharp.length; i += CHUNK_SIZE) chunks.push(sharp.slice(i, i + CHUNK_SIZE));
    return { nama_file: file.name || "produk.jpg", thumb_data: thumb, chunks };
  }

  /* ---------- state ---------- */
  let rows = [];
  let aktif = null;

  const STATUS_ORDER = [
    "Menunggu Pembayaran", "Bukti Terkirim", "Diproses (Packing)", "Dikirim", "Selesai", "Batal"
  ];
  const STATUS_LUNAS = ["Bukti Terkirim", "Diproses (Packing)", "Dikirim", "Selesai"];

  function pillClass(s) {
    if (s === "Batal") return "p-cancel";
    if (s.indexOf("Menunggu") === 0) return "p-wait";
    if (s.indexOf("Bukti") === 0) return "p-paid";
    if (s.indexOf("Packing") >= 0) return "p-pack";
    if (s.indexOf("Dikirim") === 0) return "p-ship";
    return "p-done";
  }

  function parseDetail(str) {
    const out = {};
    String(str || "").split(",").forEach((part) => {
      const p = part.trim().replace(/\(\+\d+\s*bonus\)/gi, "").trim();
      const m = p.match(/^(?:\d+\.\s*)?(.+?)\s+(\d+)\s*(?:pcs)?$/i);
      if (m) {
        const nama = m[1].trim().toUpperCase();
        out[nama] = (out[nama] || 0) + parseInt(m[2], 10);
      }
    });
    return out;
  }

  function tebakKota(alamat) {
    const a = String(alamat || "");
    if (!a || /offline/i.test(a)) return "";
    const m1 = a.match(/(?:kota|kabupaten|kab\.?)\s+([A-Za-zÀ-ÿ .'-]+)/i);
    if (m1) return (a.match(/kota\s+/i) ? "Kota " : "Kab. ") + m1[1].split(",")[0].trim();
    const parts = a.split(",").map((s) => s.trim()).filter(Boolean);
    if (parts.length >= 2) return parts[parts.length - 2];
    return "";
  }

  function lokasiPesanan(r) {
    const lat = parseFloat(r.lat), lon = parseFloat(r.lon);
    const pakaiKoord = !isNaN(lat) && !isNaN(lon) && lat !== 0 && lon !== 0;
    const kota = (r.kota || "").trim() || tebakKota(r.alamat);
    return { lat: pakaiKoord ? lat : null, lon: pakaiKoord ? lon : null, kota };
  }

  function hitungStat(list) {
    const aktifList = list.filter((r) => r.status !== "Batal");
    const perProduk = {};
    let totalPcs = 0, totalBonus = 0, totalSemua = 0, totalLunas = 0;
    const perKota = {};

    aktifList.forEach((r) => {
      const uk = parseDetail(r.detail || r.ukuran);
      let pcs = 0;
      Object.keys(uk).forEach((k) => {
        perProduk[k] = (perProduk[k] || 0) + uk[k];
        pcs += uk[k];
      });
      if (!pcs) pcs = Number(r.pcs) || 0;
      totalPcs += Number(r.pcs) || pcs;
      totalBonus += Number(r.bonus) || 0;
      totalSemua += Number(r.total) || 0;

      if (STATUS_LUNAS.indexOf(r.status) >= 0) totalLunas += Number(r.total) || 0;

      const lk = lokasiPesanan(r);
      const kota = lk.kota;
      if (kota) {
        if (!perKota[kota]) perKota[kota] = { pcs: 0, total: 0, nama: [], lat: null, lon: null };
        perKota[kota].pcs += Number(r.pcs) || pcs;
        perKota[kota].total += Number(r.total) || 0;
        if (perKota[kota].nama.indexOf(r.nama) === -1) perKota[kota].nama.push(r.nama);
        if (lk.lat && lk.lon && !perKota[kota].lat) { perKota[kota].lat = lk.lat; perKota[kota].lon = lk.lon; }
      }
    });

    return { perProduk, perKota, totalPcs, totalBonus, totalSemua, totalLunas, jumlah: aktifList.length };
  }

  function renderDashboard() {
    const st = hitungStat(rows);
    $("stPcs").textContent = st.totalPcs.toLocaleString("id-ID");
    $("stPcsSub").textContent = "pcs terjual" + (st.totalBonus ? " (+" + st.totalBonus + " bonus)" : "");
    $("stPaid").textContent = rp(st.totalLunas);
    $("stPaidSub").textContent = "dari " + st.jumlah + " pesanan aktif";
    $("stUnpaid").textContent = rp(Math.max(0, st.totalSemua - st.totalLunas));
    $("stUnpaidSub").textContent = "menunggu pembayaran";
    $("stAll").textContent = rp(st.totalSemua);
    $("stAllSub").textContent = "termasuk kode unik";

    const keys = Object.keys(st.perProduk).sort((a, b) => st.perProduk[b] - st.perProduk[a]);
    const max = Math.max.apply(null, keys.map((k) => st.perProduk[k]).concat([1]));
    $("sizeChart").innerHTML = keys.length
      ? keys.map((k) => {
          const v = st.perProduk[k];
          return '<div class="hrow"><div class="k" title="' + esc(k) + '">' + esc(k) + '</div>' +
            '<div class="hbar"><i style="width:' + Math.round((v / max) * 100) + '%"></i></div>' +
            '<div class="v">' + v + ' pcs</div></div>';
        }).join("")
      : '<div class="empty">Belum ada penjualan.</div>';

    renderMap(st.perKota);
  }

  /* ---------- peta Leaflet ---------- */
  let map = null, markerLayer = null, geocodeCache = {};
  try { geocodeCache = JSON.parse(localStorage.getItem("batik_geo_cache") || "{}"); } catch (e) {}

  function ensureMap() {
    if (map || typeof L === "undefined") return map;
    map = L.map("map", { scrollWheelZoom: true }).setView([-2.5, 118], 4);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19, attribution: "© OpenStreetMap"
    }).addTo(map);
    markerLayer = L.layerGroup().addTo(map);
    return map;
  }

  async function geocode(q) {
    if (geocodeCache[q] !== undefined) return geocodeCache[q];
    try {
      const res = await fetch("https://nominatim.openstreetmap.org/search?format=json&limit=1&q=" + encodeURIComponent(q), {
        headers: { Accept: "application/json" }
      });
      const out = await res.json();
      const hit = out && out[0] ? { lat: parseFloat(out[0].lat), lon: parseFloat(out[0].lon) } : null;
      geocodeCache[q] = hit;
      try { localStorage.setItem("batik_geo_cache", JSON.stringify(geocodeCache)); } catch (e) {}
      return hit;
    } catch (e) { return null; }
  }

  let mapRunId = 0;
  async function renderMap(perKota) {
    const runId = ++mapRunId;
    if (!ensureMap()) { $("mapHint").textContent = "Peta gagal dimuat."; return; }
    markerLayer.clearLayers();
    const kotas = Object.keys(perKota).filter(Boolean);
    if (!kotas.length) { $("mapHint").textContent = "Belum ada kota tujuan pengiriman untuk dipetakan."; return; }

    let found = 0, fetched = 0;
    for (const kota of kotas) {
      if (runId !== mapRunId) return;
      const data = perKota[kota];
      let geo = (data.lat && data.lon) ? { lat: data.lat, lon: data.lon } : null;
      if (!geo) {
        const cached = geocodeCache[kota + ", Indonesia"] !== undefined;
        geo = await geocode(kota + ", Indonesia");
        if (!cached) {
          fetched++;
          $("mapHint").textContent = "Memetakan " + found + "/" + kotas.length + " kota…";
          await new Promise((r) => setTimeout(r, 1050));
        }
      }
      if (runId !== mapRunId) return;
      if (geo) {
        found++;
        const m = L.circleMarker([geo.lat, geo.lon], {
          radius: 7 + Math.min(18, data.pcs * 0.45),
          color: "#0f4c81", weight: 2, fillColor: "#1d6fb8", fillOpacity: 0.45
        });
        m.bindPopup(
          "<b>" + esc(kota) + "</b><br>" +
          "Total: <b>" + data.pcs + " pcs</b> · " + rp(data.total) + "<br>" +
          "Pembeli: " + esc(data.nama.join(", "))
        );
        m.addTo(markerLayer);
      }
    }
    if (found && markerLayer.getLayers().length) {
      map.fitBounds(L.featureGroup(markerLayer.getLayers()).getBounds().pad(0.25), { maxZoom: 11 });
      $("mapHint").textContent = found + " kota terpetakan" + (fetched ? " (cache tersimpan agar muat cepat berikutnya)." : ".");
    } else {
      $("mapHint").textContent = "Kota belum ditemukan di peta.";
    }
  }

  /* ---------- tabs & tabel ---------- */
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

  function render() {
    const q = $("q").value.toLowerCase();
    const f = $("filter").value;
    const ch = $("filterChannel") ? $("filterChannel").value : "";
    const list = rows.filter((r) => {
      if (f && r.status !== f) return false;
      if (ch && r.channel !== ch) return false;
      if (!q) return true;
      return (r.nama + " " + r.no + " " + r.resi + " " + r.hp + " " + r.alamat + " " + r.kota + " " + r.bank_tf + " " + r.nama_tf).toLowerCase().indexOf(q) >= 0;
    });

    const tb = $("tbody");
    tb.innerHTML = "";
    $("empty").style.display = list.length ? "none" : "block";

    list.forEach((r) => {
      const tr = document.createElement("tr");
      const bonusTxt = r.bonus ? " (+" + r.bonus + " bonus)" : "";
      const buktiBadge = r.ada_bukti
        ? '<span class="pill p-paid">✓ Ada</span>'
        : '<span class="mut">—</span>';
      tr.innerHTML =
        '<td><span class="no">' + esc(r.no) + '</span><div class="mut" style="font-size:11px">' + esc(r.waktu) + '</div><span class="ch-tag">' + esc(r.channel || "Web") + '</span></td>' +
        '<td><b>' + esc(r.nama) + '</b><div class="mut" style="font-size:11px">' + esc(r.hp || r.kota || "-") + '</div></td>' +
        '<td style="max-width:260px">' + esc(r.detail || r.ukuran) + '<div class="mut" style="font-size:11px">' + r.pcs + ' pcs' + bonusTxt + '</div></td>' +
        '<td><b>' + rp(r.total) + '</b>' + (r.bank_tf ? '<div class="mut" style="font-size:11px">' + esc(r.bank_tf) + '</div>' : '') + '</td>' +
        '<td>' + buktiBadge + '</td>' +
        '<td><span class="pill ' + pillClass(r.status) + '">' + esc(r.status) + '</span></td>' +
        '<td>' + (r.resi ? esc(r.resi) + '<div class="mut" style="font-size:11px">' + esc(r.kurir) + '</div>' : '<span class="mut">' + esc(r.metode || "—") + '</span>') + '</td>' +
        '<td><button class="btn btn-ghost btn-sm">Kelola</button></td>';
      tr.querySelector("button").onclick = () => bukaModal(r);
      tb.appendChild(tr);
    });
  }

  /* ---------- lightbox zoom ---------- */
  const lb = $("imgLightbox"), lbImg = $("lightboxImg");
  if (lb) lb.onclick = () => lb.classList.remove("on");
  function bukaLightbox(src) {
    if (!lb || !lbImg || !src) return;
    lbImg.src = src;
    lb.classList.add("on");
  }

  /* ---------- modal detail + ambil foto bukti tajam ---------- */
  async function bukaModal(r) {
    aktif = r;
    $("mTitle").textContent = r.no + " (" + (r.channel || "Web") + ")";
    const lk = lokasiPesanan(r);
    const totalLine = rp(r.total) +
      (r.kode_unik ? " (subtotal " + rp(r.subtotal) + " + unik " + rp(r.kode_unik) + ")" : "");
    $("mKv").innerHTML =
      '<b>Nama</b><span>' + esc(r.nama) + '</span>' +
      '<b>No. HP</b><span>' + (esc(r.hp) || '—') + '</span>' +
      '<b>Alamat</b><span>' + esc(r.alamat) + '</span>' +
      '<b>Kota / Kirim</b><span>' + esc(lk.kota || "—") + (r.metode ? ' · ' + esc(r.metode) : '') + '</span>' +
      (lk.lat ? '<b>Koordinat</b><span><a href="https://www.google.com/maps?q=' + lk.lat + ',' + lk.lon + '" target="_blank" rel="noopener" style="color:#0f4c81;font-weight:600">Buka Google Maps ↗</a></span>' : '') +
      '<b>Produk</b><span>' + esc(r.detail || r.ukuran) + ' (' + r.pcs + ' pcs' + (r.bonus ? ' + ' + r.bonus + ' bonus' : '') + ')</span>' +
      '<b>Total Bayar</b><span><b>' + totalLine + '</b></span>' +
      '<b>Transfer</b><span>' + (esc(r.nama_tf) || '—') + (r.bank_tf ? ' · <b>' + esc(r.bank_tf) + '</b>' : '') + '</span>' +
      '<b>Catatan</b><span>' + (esc(r.catatan) || '—') + '</span>' +
      '<b>Status</b><span><span class="pill ' + pillClass(r.status) + '">' + esc(r.status) + '</span></span>';

    $("mResi").value = r.resi || "";
    $("mKurir").value = r.kurir || "";
    $("mKet").value = r.ket || "";

    const mb = $("mBukti");
    if (r.bukti) {
      mb.innerHTML =
        '<img src="' + esc(r.bukti) + '" alt="Bukti bayar">' +
        '<div class="hint">Klik gambar untuk perbesar</div>';
      mb.querySelector("img").onclick = () => bukaLightbox(r.bukti);
    } else if (r.ada_bukti) {
      mb.innerHTML = '<div class="mut"><span class="spinner"></span> Memuat foto bukti tajam dari Google Sheet…</div>';
    } else {
      mb.innerHTML = '<span class="mut" style="font-size:12.5px">Belum ada foto bukti bayar.</span>';
    }

    $("modal").classList.add("on");

    // Tarik versi tajam dari tab BuktiBayar secara on-demand
    if (!r.bukti && r.ada_bukti) {
      const noAktif = r.no;
      try {
        const out = await api({ aksi: "getBukti", no_pesanan: noAktif, tipe: "bukti" });
        if (!aktif || aktif.no !== noAktif) return;
        if (out.data_url) {
          mb.innerHTML =
            '<img src="' + out.data_url + '" alt="Bukti bayar">' +
            '<div class="row-actions" style="justify-content:center;margin-top:8px">' +
              '<button type="button" class="btn btn-ghost btn-sm" id="btnZoomBukti">🔍 Perbesar</button>' +
              '<a class="btn btn-ghost btn-sm" href="' + out.data_url + '" download="' + esc(out.nama_file || (noAktif + ".jpg")) + '">⬇ Unduh</a>' +
            '</div>';
          mb.querySelector("img").onclick = () => bukaLightbox(out.data_url);
          const bz = $("btnZoomBukti");
          if (bz) bz.onclick = () => bukaLightbox(out.data_url);
        } else {
          mb.innerHTML = '<span class="mut">Data gambar tidak ditemukan di tab BuktiBayar.</span>';
        }
      } catch (e) {
        if (aktif && aktif.no === noAktif) {
          mb.innerHTML = '<span style="color:var(--err);font-size:12.5px">Gagal memuat bukti: ' + esc(e.message || e) + '</span>';
        }
      }
    }
  }
  $("mClose").onclick = () => { $("modal").classList.remove("on"); aktif = null; };
  $("modal").onclick = (e) => { if (e.target.id === "modal") { $("modal").classList.remove("on"); aktif = null; } };

  async function simpanUpdate(status) {
    if (!aktif) return;
    try {
      await api({
        aksi: "update",
        no_pesanan: aktif.no,
        status: status,
        resi: $("mResi").value.trim(),
        kurir: $("mKurir").value.trim(),
        ket: $("mKet").value.trim()
      });
      toast("Status " + aktif.no + " → " + status, "good");
      $("modal").classList.remove("on");
      aktif = null;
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
  $("btnCancel").onclick = () => {
    if (!aktif) return;
    if (!confirm("Batalkan pesanan " + aktif.no + "? Stok produk akan otomatis dikembalikan di Google Sheet.")) return;
    simpanUpdate("Batal");
  };

  /* ---------- PRODUK, STOK & FOTO (100% Google Sheet) ---------- */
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
    const stokTxt = (p.stok === null || p.stok === undefined || p.stok === "")
      ? "Tak terbatas"
      : ("Stok akhir: <b>" + p.stok + "</b> (awal " + (p.stok_awal ?? 0) + ", terjual " + (p.terjual ?? 0) + (p.bonus ? ", bonus " + p.bonus : "") + ")");

    const info = document.createElement("div");
    info.className = "foto-info";
    info.innerHTML =
      '<b>' + esc(p.nama || p.kode) + '</b>' +
      '<small>' + esc(p.kode || "") + ' &middot; <b>' + rp(p.harga) + '</b></small>' +
      '<small>' + stokTxt + ' &middot; Tipe: <b>' + (baju ? "Baju (S–XXL)" : "Kain / lainnya") + '</b></small>';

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
    btnTipe.textContent = baju ? "Jadikan Kain" : "Jadikan Baju";

    btnUp.onclick = () => input.click();
    input.onchange = async () => {
      const f = input.files[0];
      if (!f) return;
      if (f.size > 10 * 1024 * 1024) { toast("Ukuran maksimal 10 MB", "bad"); input.value = ""; return; }
      btnUp.disabled = true; btnUp.innerHTML = '<span class="spinner"></span> Menyimpan…';
      try {
        const imgData = await kompresGambar(f);
        const out = await api({
          aksi: "saveProdukFoto",
          kode: p.kode,
          nama: p.nama,
          harga: p.harga,
          tipe: p.tipe || "kain",
          nama_file: imgData.nama_file,
          thumb_data: imgData.thumb_data,
          chunks: imgData.chunks
        });
        p.gambar = out.gambar || imgData.thumb_data;
        thumb.innerHTML = "";
        const im = document.createElement("img");
        im.src = p.gambar; im.alt = p.nama || p.kode;
        thumb.appendChild(im);
        btnDel.style.display = "";
        toast("Foto " + (p.nama || p.kode) + " tersimpan di Google Sheet ✓", "good");
      } catch (e) {
        toast(e.message || "Gagal simpan foto", "bad");
      } finally {
        btnUp.disabled = false; btnUp.textContent = "Upload Foto";
        input.value = "";
      }
    };

    btnDel.onclick = async () => {
      btnDel.disabled = true;
      try {
        await api({ aksi: "saveProdukFoto", kode: p.kode, hapus_foto: true });
        p.gambar = "";
        thumb.innerHTML = "";
        thumb.textContent = String(p.nama || "P").trim().charAt(0).toUpperCase();
        btnDel.style.display = "none";
        toast("Foto dihapus", "good");
      } catch (e) {
        toast(e.message || "Gagal hapus foto", "bad");
      } finally {
        btnDel.disabled = false;
      }
    };

    btnTipe.onclick = async () => {
      btnTipe.disabled = true;
      const baru = baju ? "kain" : "baju";
      try {
        await api({ aksi: "saveProdukFoto", kode: p.kode, tipe: baru });
        toast((p.nama || p.kode) + " sekarang bertipe " + (baru === "baju" ? "Baju (S–XXL)" : "Kain"), "good");
        reload();
      } catch (e) {
        toast(e.message || "Gagal ubah tipe", "bad");
        btnTipe.disabled = false;
      }
    };

    acts.append(input, btnUp, btnDel, btnTipe);
    item.append(thumb, info, acts);
    box.appendChild(item);
  }

  async function renderFotoProduk() {
    const box = $("fotoList");
    if (!box) return;
    box.innerHTML = '<div class="empty"><span class="spinner"></span> Memuat data dari tab ProdukStok…</div>';
    $("fotoMsg").textContent = "";

    let produk = [];
    try {
      const out = await api({ aksi: "getProduk" });
      produk = out.produk || [];
    } catch (e) {
      $("fotoMsg").textContent = "Gagal memuat dari Google Sheet (" + (e.message || e) + "). Menampilkan fallback config.js.";
      produk = Array.isArray(C.PRODUK) ? C.PRODUK.map((p) => Object.assign({}, p)) : [];
    }

    if (!produk.length) {
      box.innerHTML = '<div class="empty">Belum ada produk.</div>';
      return;
    }

    box.innerHTML = "";
    const bar = document.createElement("div");
    bar.className = "row-actions";
    bar.style.marginBottom = "12px";

    const btnAdd = document.createElement("button");
    btnAdd.type = "button"; btnAdd.className = "btn btn-primary btn-sm";
    btnAdd.textContent = "+ Tambah Produk Baru";
    btnAdd.onclick = async () => {
      const nama = prompt("Nama produk baru (mis. Baju Batik DWP BMKG):");
      if (!nama || !nama.trim()) return;
      const kodeDef = nama.trim().toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-|-$/g, "");
      const kode = (prompt("Kode produk (unik):", kodeDef) || "").trim().toUpperCase();
      if (!kode) return;
      const harga = parseInt(prompt("Harga satuan (angka, mis. 250000):") || "0", 10) || 0;
      const stokRaw = prompt("Stok awal (kosongkan jika tidak dibatasi):", "");
      const isBajuAns = confirm("Apakah produk ini bertipe BAJU (punya pilihan ukuran S/M/L/XL/XXL)?\nKlik OK = Baju, Cancel = Kain/lainnya.");
      try {
        await api({
          aksi: "saveProdukFoto",
          kode, nama: nama.trim(), harga,
          stok_awal: (stokRaw === null || stokRaw.trim() === "") ? "" : (parseInt(stokRaw, 10) || 0),
          tipe: isBajuAns ? "baju" : "kain"
        });
        toast("Produk ditambahkan ke tab ProdukStok: " + nama.trim(), "good");
        renderFotoProduk();
      } catch (e) {
        toast(e.message || "Gagal tambah produk", "bad");
      }
    };
    bar.appendChild(btnAdd);
    box.appendChild(bar);

    produk.forEach((p) => buatFotoItem(p, box, renderFotoProduk));
  }

  /* ---------- navigasi tab ---------- */
  function showView(v) {
    $("viewDash").style.display = v === "dash" ? "" : "none";
    $("viewFoto").style.display = v === "foto" ? "" : "none";
    $("viewSettings").style.display = v === "set" ? "" : "none";
    $("tabDash").classList.toggle("active", v === "dash");
    $("tabFoto").classList.toggle("active", v === "foto");
    $("tabSet").classList.toggle("active", v === "set");
  }
  $("tabDash").onclick = () => { showView("dash"); load(); };
  $("tabFoto").onclick = () => { showView("foto"); renderFotoProduk(); };
  $("tabSet").onclick = () => { showView("set"); muatPengaturan(); };
  $("btnBannerSet").onclick = () => { showView("set"); muatPengaturan(); };

  /* ---------- pengaturan & handover URL ---------- */
  function refreshUrlStatus() {
    const ov = String(localStorage.getItem(URL_KEY) || "").trim();
    const active = getWebAppUrl();
    const isCfgValid = active && active.indexOf("GANTI_DENGAN_URL") === -1;
    $("setWebApp").value = isCfgValid ? active : "";
    $("urlStatus").textContent = ov
      ? "Sedang memakai URL yang disimpan di browser ini."
      : (isCfgValid ? "Sedang memakai URL dari config.js." : "Belum terhubung — tempel URL /exec hasil deploy Apps Script.");
    const snip = $("configSnippet");
    if (isCfgValid) {
      snip.textContent = 'WEB_APP_URL: "' + active + '",';
      snip.style.display = "block";
    } else {
      snip.style.display = "none";
    }
  }

  async function muatPengaturan() {
    refreshUrlStatus();
    if (cekKonfigurasi()) {
      $("setMsg").textContent = "Tempel URL Web App (/exec) di atas lalu klik 'Simpan & Hubungkan'.";
      return;
    }
    try {
      const out = await api({ aksi: "getSettingsAdmin" });
      $("setWa").value = out.wa_admin || "";
      $("setBank").value = out.bank_info || "";
      $("setSheet").value = out.link_sheet || "";
      $("setBonusKode").value = out.bonus_kode || "BATIK BMKG-3M";
      $("setBonusMin").value = out.bonus_min_qty || 10;
      $("setBonusQty").value = out.bonus_qty !== undefined ? out.bonus_qty : 1;
      $("setCatatan").value = out.catatan || "";
      $("setMsg").textContent = "";
      updateOpenSheetBtn(out.link_sheet || "");
    } catch (e) {
      $("setMsg").textContent = "Gagal memuat pengaturan: " + (e.message || e);
    }
  }

  function updateOpenSheetBtn(link) {
    const btn = $("btnOpenSheet");
    if (!btn) return;
    if (link && /^https?:\/\//i.test(link)) {
      btn.href = link;
      btn.style.display = "inline-flex";
    } else {
      btn.style.display = "none";
    }
  }

  $("btnSaveUrl").onclick = async () => {
    const u = $("setWebApp").value.trim();
    if (!u || u.indexOf("/exec") === -1) {
      toast("URL harus diawali https:// dan diakhiri /exec", "bad");
      return;
    }
    $("urlStatus").textContent = "Menguji koneksi ke " + u + " …";
    try {
      await api({ aksi: "getSettingsAdmin" }, u);
      localStorage.setItem(URL_KEY, u);
      refreshUrlStatus();
      updateBanner();
      toast("Terhubung ke Google Sheet ✓", "good");
      await muatPengaturan();
      await load();
    } catch (e) {
      $("urlStatus").textContent = "❌ Gagal terhubung: " + (e.message || e);
      toast("Gagal menghubungkan URL", "bad");
    }
  };

  $("btnResetUrl").onclick = () => {
    localStorage.removeItem(URL_KEY);
    refreshUrlStatus();
    updateBanner();
    toast("Kembali memakai URL dari config.js", "good");
  };

  $("btnTestSet").onclick = async () => {
    const u = $("setWebApp").value.trim() || getWebAppUrl();
    const msg = $("setMsg");
    if (!u || u.indexOf("GANTI_DENGAN_URL") !== -1 || u.indexOf("/exec") === -1) {
      msg.textContent = "❌ URL Web App /exec belum valid.";
      toast("URL belum valid", "bad");
      return;
    }
    msg.textContent = "Menguji koneksi ke Apps Script…";
    try {
      const out = await api({ aksi: "getSettingsAdmin" }, u);
      msg.textContent = "✅ Terhubung! Tab Pengaturan terbaca (WA admin: " + (out.wa_admin || "-") + ").";
      toast("Koneksi Apps Script OK ✅", "good");
      updateOpenSheetBtn(out.link_sheet || "");
    } catch (e) {
      msg.textContent = "❌ " + (e.message || e);
      toast("Koneksi gagal", "bad");
    }
  };

  $("btnSaveSet").onclick = async () => {
    const peng = {
      wa_admin: $("setWa").value.trim().replace(/[^0-9]/g, ""),
      bank_info: $("setBank").value.trim(),
      link_sheet: $("setSheet").value.trim(),
      bonus_kode: $("setBonusKode").value.trim(),
      bonus_min_qty: parseInt($("setBonusMin").value, 10) || 0,
      bonus_qty: parseInt($("setBonusQty").value, 10) || 0,
      catatan: $("setCatatan").value.trim()
    };
    try {
      $("setMsg").textContent = "Menyimpan…";
      await api({ aksi: "saveSettings", pengaturan: peng });
      $("setMsg").textContent = "✓ Tersimpan ke tab Pengaturan.";
      updateOpenSheetBtn(peng.link_sheet);
      toast("Pengaturan tersimpan ✓", "good");
    } catch (e) {
      $("setMsg").textContent = "Gagal simpan: " + (e.message || e);
      toast("Gagal simpan pengaturan", "bad");
    }
  };
  $("btnReloadSet").onclick = muatPengaturan;

  /* ---------- load data ---------- */
  async function load() {
    updateBanner();
    if (cekKonfigurasi()) return;
    try {
      const [listOut, setOut] = await Promise.all([
        api({ aksi: "list" }),
        api({ aksi: "getSettingsAdmin" }).catch(() => ({}))
      ]);
      rows = listOut.pesanan || [];
      if (setOut.link_sheet) updateOpenSheetBtn(setOut.link_sheet);
      renderTabs();
      render();
      renderDashboard();
    } catch (e) {
      toast(e.message || "Gagal memuat data", "bad");
    }
  }

  $("btnRefresh").onclick = () => {
    if ($("viewFoto").style.display !== "none") renderFotoProduk();
    else if ($("viewSettings").style.display !== "none") muatPengaturan();
    else load();
  };
  $("q").oninput = render;
  $("filter").onchange = () => { renderTabs(); render(); };
  if ($("filterChannel")) $("filterChannel").onchange = render;

  /* ---------- lock ---------- */
  function masukAdmin() {
    $("lockView").style.display = "none";
    $("appView").style.display = "block";
    showView("dash");
    updateBanner();
    if (cekKonfigurasi()) {
      showView("set");
      muatPengaturan();
    } else {
      load();
    }
  }

  $("btnUnlock").onclick = () => {
    const t = $("tokenInput").value.trim();
    if (!t) return;
    if (t !== (C.ADMIN_TOKEN || "")) {
      $("lockErr").textContent = "Token admin salah.";
      return;
    }
    $("lockErr").textContent = "";
    setToken(t);
    masukAdmin();
  };
  $("tokenInput").addEventListener("keydown", (e) => { if (e.key === "Enter") $("btnUnlock").click(); });

  /* ---------- init ---------- */
  const tk = getToken();
  if (tk && tk === (C.ADMIN_TOKEN || "")) {
    masukAdmin();
  } else {
    localStorage.removeItem(TOKEN_KEY);
    $("lockView").style.display = "block";
  }
})();
