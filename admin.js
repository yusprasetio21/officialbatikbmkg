/* =========================================================
   ADMIN — Official Batik BMKG
   - Sidebar layout profesional + font tabular-nums
   - Pagination Daftar Pesanan (10 / 25 / 50 / Semua)
   - Embed Google Sheet langsung di dalam panel admin (Mode Rapi / Edit)
   - 100% Google Sheet (bukti bayar tajam via getBukti + lightbox zoom)
   ========================================================= */
(function () {
  "use strict";
  const C = window.CONFIG || {};
  const $ = (id) => document.getElementById(id);
  const rp = (n) => "Rp " + Number(n || 0).toLocaleString("id-ID");

  const TOKEN_KEY = "batik_admin_token";
  const URL_KEY = "batik_webapp_url";
  const SHEET_KEY = "batik_sheet_link";

  function getToken() { return localStorage.getItem(TOKEN_KEY) || ""; }
  function setToken(t) { localStorage.setItem(TOKEN_KEY, t); }

  function isValidWebAppUrl(u) {
    const s = String(u || "").trim();
    return !!s && s.indexOf("GANTI_DENGAN_URL") === -1 && s.indexOf("/exec") !== -1;
  }

  function getWebAppUrl() {
    const cfg = String(C.WEB_APP_URL || "").trim();
    const override = String(localStorage.getItem(URL_KEY) || "").trim();
    // Jika config.js sudah diisi URL resmi, pakai itu agar semua browser konsisten
    if (isValidWebAppUrl(cfg)) return cfg;
    if (override) return override;
    return cfg;
  }

  function getSheetUrl() {
    return String(localStorage.getItem(SHEET_KEY) || "").trim();
  }
  function setSheetUrl(u) {
    const clean = String(u || "").trim();
    if (clean) localStorage.setItem(SHEET_KEY, clean);
    else localStorage.removeItem(SHEET_KEY);
  }

  function cekKonfigurasi() {
    const url = getWebAppUrl();
    if (!url || url.indexOf("GANTI_DENGAN_URL") !== -1) {
      return "URL Web App Apps Script belum diisi. Tempel URL /exec di menu Pengaturan & Koneksi.";
    }
    if (url.indexOf("/exec") === -1) {
      return "URL Web App harus diakhiri /exec (bukan /dev).";
    }
    return "";
  }

  function setConnStatus(ok, text) {
    const pill = $("connPill");
    if (!pill) return;
    pill.className = "status-dot " + (ok ? "ok" : "warn");
    const lbl = pill.querySelector(".st-label");
    if (lbl) lbl.textContent = text || (ok ? "Terhubung" : "Belum terhubung");
  }

  function updateBanner() {
    const m = cekKonfigurasi();
    const b = $("cfgBanner");
    if (!b) return;
    if (m) {
      $("cfgBannerText").innerHTML = "⚠️ " + esc(m);
      b.classList.add("show");
      setConnStatus(false, "Belum terhubung");
    } else {
      b.classList.remove("show");
    }
  }

  /* ---------- panggil Apps Script ---------- */
  async function api(payload, urlOverride) {
    const url = urlOverride || getWebAppUrl();
    if (!url || url.indexOf("GANTI_DENGAN_URL") !== -1) {
      throw new Error("URL Web App Apps Script belum diisi. Buka menu Pengaturan & Koneksi.");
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
    if (!out.ok) {
      const msg = String(out.error || "Gagal memproses permintaan.");
      if (msg.indexOf("Aksi tidak dikenal") !== -1) {
        throw new Error(msg + " — Code.gs di Google Apps Script belum versi terbaru. Salin ulang isi Code.gs terbaru lalu Deploy → Manage deployments → Edit → New version → Deploy.");
      }
      throw new Error(msg);
    }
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
  let curPage = 1;
  let perPage = 10;
  let sheetMode = "preview"; // "preview" | "edit"
  let activeView = "dash";
  let activeProdFilter = ""; // filter drill-down dari grafik Penjualan per Produk
  let activeBonusOnly = false; // filter hanya pesanan yang mendapat bonus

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

  function parseBonusPerProduk(str) {
    const out = {};
    String(str || "").split(",").forEach((part) => {
      const m = part.trim().match(/^(?:\d+\.\s*)?(.+?)\s+(\d+)\s*(?:pcs)?\s*\(\+(\d+)\s*bonus\)/i);
      if (m) {
        const nama = m[1].trim().toUpperCase();
        out[nama] = (out[nama] || 0) + parseInt(m[3], 10);
      }
    });
    return out;
  }

  function hitungStat(list) {
    const aktifList = list.filter((r) => r.status !== "Batal");
    const perProduk = {};
    const bonusPerProduk = {};
    let totalPcs = 0, totalBonus = 0, bonusOrders = 0, totalSemua = 0, totalLunas = 0;
    const perKota = {};

    aktifList.forEach((r) => {
      const uk = parseDetail(r.detail || r.ukuran);
      const bk = parseBonusPerProduk(r.detail || r.ukuran);
      let pcs = 0;
      Object.keys(uk).forEach((k) => {
        perProduk[k] = (perProduk[k] || 0) + uk[k];
        pcs += uk[k];
      });
      Object.keys(bk).forEach((k) => {
        bonusPerProduk[k] = (bonusPerProduk[k] || 0) + bk[k];
      });
      if (!pcs) pcs = Number(r.pcs) || 0;
      const bQty = Number(r.bonus) || 0;
      totalPcs += Number(r.pcs) || pcs;
      totalBonus += bQty;
      if (bQty > 0) bonusOrders++;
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

    return { perProduk, bonusPerProduk, perKota, totalPcs, totalBonus, bonusOrders, totalSemua, totalLunas, jumlah: aktifList.length };
  }

  function renderDashboard() {
    const st = hitungStat(rows);
    $("stPcs").textContent = st.totalPcs.toLocaleString("id-ID");
    $("stPcsSub").textContent = "keluar fisik: " + (st.totalPcs + st.totalBonus).toLocaleString("id-ID") + " pcs";
    if ($("stBonus")) $("stBonus").textContent = st.totalBonus.toLocaleString("id-ID");
    if ($("stBonusSub")) $("stBonusSub").textContent = st.bonusOrders
      ? (st.bonusOrders + " pesanan · klik lihat")
      : "belum ada bonus";
    if ($("cardBonus")) $("cardBonus").classList.toggle("active", activeBonusOnly);
    $("stPaid").textContent = rp(st.totalLunas);
    $("stPaidSub").textContent = "dari " + st.jumlah + " pesanan aktif";
    $("stUnpaid").textContent = rp(Math.max(0, st.totalSemua - st.totalLunas));
    $("stUnpaidSub").textContent = "menunggu pembayaran";
    $("stAll").textContent = rp(st.totalSemua);
    $("stAllSub").textContent = "termasuk kode unik";
    if ($("navCountOrders")) $("navCountOrders").textContent = rows.length;

    const keys = Object.keys(st.perProduk).sort((a, b) => st.perProduk[b] - st.perProduk[a]);
    const max = Math.max.apply(null, keys.map((k) => st.perProduk[k]).concat([1]));
    const chartBox = $("sizeChart");
    if (!keys.length) {
      chartBox.innerHTML = '<div class="empty">Belum ada penjualan.</div>';
    } else {
      chartBox.innerHTML = "";
      keys.forEach((k) => {
        const v = st.perProduk[k];
        const b = st.bonusPerProduk[k] || 0;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "hrow" + (activeProdFilter === k ? " active" : "");
        btn.dataset.prod = k;
        btn.title = "Klik untuk melihat daftar pembeli " + k;
        btn.innerHTML =
          '<div class="k">' + esc(k) + (b > 0 ? '<span class="bns-tag">+' + b + ' bonus</span>' : '') + '</div>' +
          '<div class="hbar"><i style="width:' + Math.round((v / max) * 100) + '%"></i></div>' +
          '<div class="v">' + v.toLocaleString("id-ID") + ' pcs</div>' +
          '<div class="arr">›</div>';
        btn.onclick = () => {
          activeProdFilter = (activeProdFilter === k) ? "" : k;
          activeBonusOnly = false;
          if ($("cardBonus")) $("cardBonus").classList.remove("active");
          curPage = 1;
          renderChartActive();
          placeOrdersCard();
          renderTabs();
          render();
          if (activeProdFilter && $("ordersCard")) {
            $("ordersCard").scrollIntoView({ behavior: "smooth", block: "start" });
          }
        };
        chartBox.appendChild(btn);
      });
    }

    renderMap(st.perKota);
  }

  function numOr0(v) { return (v === null || v === undefined || v === "") ? 0 : v; }

  function renderChartActive() {
    document.querySelectorAll("#sizeChart .hrow").forEach((el) => {
      const k = (el.dataset.prod || "").trim();
      el.classList.toggle("active", !!activeProdFilter && k === activeProdFilter);
    });
  }

  function orderHasProduct(r, prodKey) {
    if (!prodKey) return true;
    const uk = parseDetail(r.detail || r.ukuran);
    if (uk[prodKey] !== undefined) return true;
    return String(r.detail || r.ukuran || "").toUpperCase().indexOf(prodKey) >= 0;
  }

  function qtyProductInOrder(r, prodKey) {
    const uk = parseDetail(r.detail || r.ukuran);
    return uk[prodKey] || 0;
  }

  function renderProdFilterBar(list) {
    const bar = $("prodFilterBar");
    const txt = $("prodFilterText");
    if (!bar || !txt) return;
    if (!activeProdFilter && !activeBonusOnly) {
      bar.classList.remove("show");
      return;
    }
    const aktifMatch = list.filter((r) => r.status !== "Batal");
    if (activeBonusOnly) {
      const totalBonus = aktifMatch.reduce((s, r) => s + (Number(r.bonus) || 0), 0);
      const totalVal = aktifMatch.reduce((s, r) => s + (Number(r.total) || 0), 0);
      txt.innerHTML =
        'Menampilkan pesanan <b>yang mendapat Bonus</b> — ' +
        '<b>' + list.length + '</b> transaksi · total <b>+' + totalBonus.toLocaleString("id-ID") + ' pcs bonus</b> · ' +
        'nilai transaksi <b>' + rp(totalVal) + '</b>';
      bar.classList.add("show");
      return;
    }
    const totalQty = aktifMatch.reduce((s, r) => s + qtyProductInOrder(r, activeProdFilter), 0);
    const totalVal = aktifMatch.reduce((s, r) => s + (Number(r.total) || 0), 0);
    txt.innerHTML =
      'Menampilkan pembeli produk <b>' + esc(activeProdFilter) + '</b> — ' +
      '<b>' + list.length + '</b> transaksi · <b>' + totalQty.toLocaleString("id-ID") + ' pcs</b> produk ini · ' +
      'total transaksi <b>' + rp(totalVal) + '</b>';
    bar.classList.add("show");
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
          color: "#0e8c54", weight: 2, fillColor: "#2eb377", fillOpacity: 0.38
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
      $("mapHint").textContent = found + " kota terpetakan" + (fetched ? " (cache tersimpan)." : ".");
    } else {
      $("mapHint").textContent = "Kota belum ditemukan di peta.";
    }
  }

  /* ---------- tabs, filter & pagination ---------- */
  function renderTabs() {
    const aktifTab = $("filter").value || "";
    const counts = {};
    rows.forEach((r) => { counts[r.status] = (counts[r.status] || 0) + 1; });
    const wrap = $("tabs");
    wrap.innerHTML = "";
    const all = document.createElement("button");
    all.type = "button";
    all.className = "tab" + (aktifTab === "" ? " on" : "");
    all.textContent = "Semua (" + rows.length + ")";
    all.onclick = () => { $("filter").value = ""; curPage = 1; renderTabs(); render(); };
    wrap.appendChild(all);
    STATUS_ORDER.forEach((s) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "tab" + (aktifTab === s ? " on" : "");
      b.textContent = s + " (" + (counts[s] || 0) + ")";
      b.onclick = () => { $("filter").value = s; curPage = 1; renderTabs(); render(); };
      wrap.appendChild(b);
    });
  }

  function filteredRows() {
    const q = $("q").value.trim().toLowerCase();
    const f = $("filter").value;
    const ch = $("filterChannel") ? $("filterChannel").value : "";
    return rows.filter((r) => {
      if (activeBonusOnly && !(Number(r.bonus) > 0)) return false;
      if (activeProdFilter && !orderHasProduct(r, activeProdFilter)) return false;
      if (f && r.status !== f) return false;
      if (ch && r.channel !== ch) return false;
      if (!q) return true;
      return (r.nama + " " + r.no + " " + r.resi + " " + r.hp + " " + r.alamat + " " + r.kota + " " + r.bank_tf + " " + r.nama_tf + " " + r.detail).toLowerCase().indexOf(q) >= 0;
    });
  }

  function renderPager(total) {
    const info = $("pagerInfo");
    const box = $("pagerPages");
    if (!info || !box) return;

    if (total === 0) {
      info.textContent = "Menampilkan 0–0 dari 0 pesanan";
      box.innerHTML = "";
      return;
    }

    if (perPage === 0) {
      info.textContent = "Menampilkan 1–" + total + " dari " + total + " pesanan";
      box.innerHTML = "";
      return;
    }

    const totalPages = Math.max(1, Math.ceil(total / perPage));
    if (curPage > totalPages) curPage = totalPages;
    const start = (curPage - 1) * perPage + 1;
    const end = Math.min(total, curPage * perPage);
    info.textContent = "Menampilkan " + start + "–" + end + " dari " + total + " pesanan";

    box.innerHTML = "";
    const addBtn = (label, page, disabled, active, title) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "pg-btn" + (active ? " on" : "");
      b.textContent = label;
      b.disabled = !!disabled;
      if (title) b.title = title;
      b.onclick = () => { curPage = page; render(); };
      box.appendChild(b);
    };

    addBtn("«", 1, curPage <= 1, false, "Halaman pertama");
    addBtn("‹", curPage - 1, curPage <= 1, false, "Sebelumnya");

    // Smart page range with ellipsis
    const pages = new Set([1, totalPages, curPage - 1, curPage, curPage + 1]);
    const sorted = Array.from(pages).filter((p) => p >= 1 && p <= totalPages).sort((a, b) => a - b);
    let prev = 0;
    sorted.forEach((p) => {
      if (prev && p - prev > 1) {
        const dot = document.createElement("span");
        dot.className = "pg-dots";
        dot.textContent = "…";
        box.appendChild(dot);
      }
      addBtn(String(p), p, false, p === curPage);
      prev = p;
    });

    addBtn("›", curPage + 1, curPage >= totalPages, false, "Berikutnya");
    addBtn("»", totalPages, curPage >= totalPages, false, "Halaman terakhir");
  }

  function render() {
    const list = filteredRows();
    renderProdFilterBar(list);
    if ($("ordersMeta")) $("ordersMeta").textContent = list.length + " transaksi";

    const tb = $("tbody");
    tb.innerHTML = "";
    $("empty").style.display = list.length ? "none" : "block";

    const total = list.length;
    if (perPage > 0) {
      const maxP = Math.max(1, Math.ceil(total / perPage));
      if (curPage > maxP) curPage = maxP;
    } else {
      curPage = 1;
    }

    const slice = perPage > 0
      ? list.slice((curPage - 1) * perPage, curPage * perPage)
      : list;

    slice.forEach((r) => {
      const tr = document.createElement("tr");
      const bonusTxt = r.bonus ? ' <span class="bns-tag">+' + r.bonus + ' bonus</span>' : "";
      const buktiBadge = r.ada_bukti
        ? '<span class="pill-badge ok">Ada</span>'
        : '<span class="mut">—</span>';
      tr.innerHTML =
        '<td><div class="no">' + esc(r.no) + '</div><div class="mut num" style="font-size:11.5px">' + esc(r.waktu) + '</div><span class="ch-tag">' + esc(r.channel || "Web") + '</span></td>' +
        '<td><div style="font-weight:600">' + esc(r.nama) + '</div><div class="mut num" style="font-size:11.5px">' + esc(r.hp || r.kota || "-") + '</div></td>' +
        '<td style="max-width:270px"><div>' + esc(r.detail || r.ukuran) + '</div><div class="mut num" style="font-size:11.5px">' + r.pcs + ' pcs' + bonusTxt + '</div></td>' +
        '<td><div class="money">' + rp(r.total) + '</div>' + (r.bank_tf ? '<div class="mut" style="font-size:11.5px">' + esc(r.bank_tf) + '</div>' : '') + '</td>' +
        '<td>' + buktiBadge + '</td>' +
        '<td><span class="pill ' + pillClass(r.status) + '">' + esc(r.status) + '</span></td>' +
        '<td>' + (r.resi ? '<div class="mono" style="font-size:12px">' + esc(r.resi) + '</div><div class="mut" style="font-size:11.5px">' + esc(r.kurir) + '</div>' : '<span class="mut">' + esc(r.metode || "—") + '</span>') + '</td>' +
        '<td><button class="btn btn-ghost btn-sm" type="button">Kelola</button></td>';
      tr.querySelector("button").onclick = () => bukaModal(r);
      tb.appendChild(tr);
    });

    renderPager(total);
  }

  /* ---------- embed Google Sheet ---------- */
  function extractSheetId(url) {
    const m = String(url || "").match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
    return m ? m[1] : "";
  }

  function buildEmbedUrl(rawUrl, mode) {
    const id = extractSheetId(rawUrl);
    if (!id) return "";
    if (mode === "edit") return "https://docs.google.com/spreadsheets/d/" + id + "/edit?rm=minimal";
    return "https://docs.google.com/spreadsheets/d/" + id + "/preview?widget=true&headers=false";
  }

  function renderSheetEmbed(forceReload) {
    const raw = getSheetUrl();
    const frame = $("sheetFrame");
    const empty = $("sheetEmpty");
    const ext = $("btnSheetExt");
    if (!frame || !empty) return;

    $("btnSheetPreview").className = "btn btn-sm " + (sheetMode === "preview" ? "btn-primary" : "btn-ghost");
    $("btnSheetEdit").className = "btn btn-sm " + (sheetMode === "edit" ? "btn-primary" : "btn-ghost");

    const embedUrl = buildEmbedUrl(raw, sheetMode);
    if (!embedUrl) {
      frame.style.display = "none";
      frame.src = "about:blank";
      empty.style.display = "grid";
      if (ext) ext.style.display = "none";
      return;
    }

    empty.style.display = "none";
    frame.style.display = "block";
    if (ext) { ext.href = raw; ext.style.display = "inline-flex"; }
    if (forceReload || frame.getAttribute("data-src") !== embedUrl) {
      frame.setAttribute("data-src", embedUrl);
      frame.src = embedUrl;
    }
  }

  $("btnSheetPreview").onclick = () => { sheetMode = "preview"; renderSheetEmbed(true); };
  $("btnSheetEdit").onclick = () => { sheetMode = "edit"; renderSheetEmbed(true); };
  $("btnSheetReload").onclick = () => renderSheetEmbed(true);
  $("btnGoSetFromSheet").onclick = () => { showView("set"); muatPengaturan(); };

  /* ---------- lightbox zoom ---------- */
  const lb = $("imgLightbox"), lbImg = $("lightboxImg");
  if (lb) lb.onclick = () => lb.classList.remove("on");
  function bukaLightbox(src) {
    if (!lb || !lbImg || !src) return;
    lbImg.src = src;
    lb.classList.add("on");
  }

  /* ---------- modal detail + bukti tajam ---------- */
  async function bukaModal(r) {
    aktif = r;
    $("mTitle").textContent = r.no + " · " + (r.channel || "Web");
    const lk = lokasiPesanan(r);
    const totalLine = rp(r.total) +
      (r.kode_unik ? " (subtotal " + rp(r.subtotal) + " + unik " + rp(r.kode_unik) + ")" : "");
    $("mKv").innerHTML =
      '<b>Nama</b><span>' + esc(r.nama) + '</span>' +
      '<b>No. HP</b><span class="mono">' + (esc(r.hp) || '—') + '</span>' +
      '<b>Alamat</b><span>' + esc(r.alamat) + '</span>' +
      '<b>Kota / Kirim</b><span>' + esc(lk.kota || "—") + (r.metode ? ' · ' + esc(r.metode) : '') + '</span>' +
      (lk.lat ? '<b>Koordinat</b><span><a href="https://www.google.com/maps?q=' + lk.lat + ',' + lk.lon + '" target="_blank" rel="noopener" style="color:#1a5f7d;font-weight:600">Buka Google Maps ↗</a></span>' : '') +
      '<b>Produk</b><span>' + esc(r.detail || r.ukuran) + ' (' + r.pcs + ' pcs' + (r.bonus ? ' + ' + r.bonus + ' bonus' : '') + ')</span>' +
      '<b>Total Bayar</b><span class="money">' + totalLine + '</span>' +
      '<b>Transfer</b><span>' + (esc(r.nama_tf) || '—') + (r.bank_tf ? ' · <b>' + esc(r.bank_tf) + '</b>' : '') + '</span>' +
      '<b>Catatan</b><span>' + (esc(r.catatan) || '—') + '</span>' +
      '<b>Status</b><span><span class="pill ' + pillClass(r.status) + '">' + esc(r.status) + '</span></span>';

    $("mResi").value = r.resi || "";
    $("mKurir").value = r.kurir || "";
    $("mKet").value = r.ket || "";
    if ($("btnModalInvoice")) {
      saveAdminInvMeta(r);
      $("btnModalInvoice").href = buildInvoiceUrl(r.no);
    }
    syncModalBuyerWa();

    const mb = $("mBukti");
    if (r.bukti) {
      mb.innerHTML = '<img src="' + esc(r.bukti) + '" alt="Bukti bayar"><div class="hint">Klik gambar untuk perbesar</div>';
      mb.querySelector("img").onclick = () => bukaLightbox(r.bukti);
    } else if (r.ada_bukti) {
      mb.innerHTML = '<div class="mut"><span class="spinner"></span> Memuat foto bukti tajam dari Google Sheet…</div>';
    } else {
      mb.innerHTML = '<span class="mut" style="font-size:12.5px">Belum ada foto bukti bayar.</span>';
    }

    $("modal").classList.add("on");

    if (!r.bukti && r.ada_bukti) {
      const noAktif = r.no;
      try {
        const out = await api({ aksi: "getBukti", no_pesanan: noAktif, tipe: "bukti" });
        if (!aktif || aktif.no !== noAktif) return;
        if (out.data_url) {
          mb.innerHTML =
            '<img src="' + out.data_url + '" alt="Bukti bayar">' +
            '<div class="row-actions" style="justify-content:center;margin-top:8px">' +
              '<button type="button" class="btn btn-ghost btn-sm" id="btnZoomBukti">Perbesar</button>' +
              '<a class="btn btn-ghost btn-sm" href="' + out.data_url + '" download="' + esc(out.nama_file || (noAktif + ".jpg")) + '">Unduh</a>' +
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
  if ($("mResi")) $("mResi").addEventListener("input", syncModalBuyerWa);
  if ($("mKurir")) $("mKurir").addEventListener("input", syncModalBuyerWa);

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

  /* ---------- PRODUK, STOK & FOTO (CARD GRID ELEGAN) ---------- */
  function buatFotoItem(p, grid, reload) {
    const card = document.createElement("article");
    card.className = "prd-card";

    const baju = String(p.tipe || "kain").toLowerCase() === "baju";
    const isUnlim = p.stok === null || p.stok === undefined || p.stok === "";
    const stokNum = isUnlim ? null : Number(p.stok) || 0;
    const stokClass = isUnlim ? "st-unlim" : (stokNum <= 20 ? "st-low" : "st-ok");
    const stokLabel = isUnlim ? "Tak terbatas" : (stokNum <= 0 ? "Stok Habis" : (stokNum <= 20 ? "Sisa " + stokNum : "Stok " + stokNum));

    const media = document.createElement("div");
    media.className = "prd-media";
    if (p.gambar) {
      const im = document.createElement("img");
      im.src = p.gambar; im.alt = p.nama || p.kode; im.loading = "lazy";
      media.appendChild(im);
    } else {
      const ini = document.createElement("div");
      ini.className = "prd-initial";
      ini.textContent = String(p.nama || "P").trim().charAt(0).toUpperCase();
      media.appendChild(ini);
    }

    const badges = document.createElement("div");
    badges.className = "prd-badges";
    badges.innerHTML =
      '<span class="prd-badge ' + (baju ? "type-baju" : "type-kain") + '">' + (baju ? "Baju S–XXL" : "Kain / Lainnya") + '</span>' +
      '<span class="prd-badge ' + stokClass + '">' + stokLabel + '</span>';
    media.appendChild(badges);

    const body = document.createElement("div");
    body.className = "prd-body";
    const evsForProd = bonusEventsState.filter((ev) => ev && ev.aktif !== false && String(ev.kode || "").toUpperCase() === String(p.kode || "").toUpperCase());
    const evHtml = evsForProd.map((ev) => {
      const stEv = statusEventPromo(ev);
      if (stEv.cls === "end") return "";
      return '<div class="prd-ev-chip">🎁 ' + esc(ev.label || formatHadiahEvent(ev)) + ' · ' + esc(formatRangeSingkat(ev.mulai, ev.selesai)) + '</div>';
    }).join("");
    body.innerHTML =
      '<div class="prd-kode">' + esc(p.kode || "") + '</div>' +
      '<div class="prd-nama">' + esc(p.nama || p.kode) + '</div>' +
      '<div class="prd-harga">' + rp(p.harga) + ' <small>/ pcs</small></div>' +
      '<div class="prd-metrics">' +
        '<div><div class="m-lbl">Awal</div><div class="m-val">' + (isUnlim ? "—" : numOr0(p.stok_awal)) + '</div></div>' +
        '<div><div class="m-lbl">Terjual</div><div class="m-val">' + numOr0(p.terjual) + '</div></div>' +
        '<div><div class="m-lbl">Bonus</div><div class="m-val">' + numOr0(p.bonus) + '</div></div>' +
      '</div>' + evHtml;

    const foot = document.createElement("div");
    foot.className = "prd-foot";

    const input = document.createElement("input");
    input.type = "file"; input.accept = "image/*";

    const btnUp = document.createElement("button");
    btnUp.type = "button"; btnUp.className = "btn btn-primary btn-sm btn-up"; btnUp.textContent = p.gambar ? "Ganti Foto" : "Upload Foto";

    const btnEditInfo = document.createElement("button");
    btnEditInfo.type = "button"; btnEditInfo.className = "btn btn-ghost btn-sm";
    btnEditInfo.textContent = "Edit Label";
    btnEditInfo.title = "Edit nama, harga, atau tipe produk";
    btnEditInfo.onclick = () => bukaProdModal(p);

    const btnDel = document.createElement("button");
    btnDel.type = "button"; btnDel.className = "btn btn-err btn-sm"; btnDel.textContent = "Hapus";
    btnDel.title = "Hapus foto produk";
    btnDel.style.display = p.gambar ? "" : "none";

    btnUp.onclick = () => input.click();
    input.onchange = async () => {
      const f = input.files[0];
      if (!f) return;
      if (f.size > 10 * 1024 * 1024) { toast("Ukuran maksimal 10 MB", "bad"); input.value = ""; return; }
      btnUp.disabled = true; btnUp.innerHTML = '<span class="spinner"></span> Simpan…';
      try {
        const imgData = await kompresGambar(f);
        const out = await api({
          aksi: "saveProdukFoto",
          kode: p.kode, nama: p.nama, harga: p.harga, tipe: p.tipe || "kain",
          nama_file: imgData.nama_file, thumb_data: imgData.thumb_data, chunks: imgData.chunks
        });
        p.gambar = out.gambar || imgData.thumb_data;
        const oldIni = media.querySelector(".prd-initial"); if (oldIni) oldIni.remove();
        let im = media.querySelector("img");
        if (!im) { im = document.createElement("img"); im.alt = p.nama || p.kode; media.insertBefore(im, badges); }
        im.src = p.gambar;
        btnUp.textContent = "Ganti Foto";
        btnDel.style.display = "";
        toast("Foto " + (p.nama || p.kode) + " tersimpan di Google Sheet ✓", "good");
      } catch (e) {
        toast(e.message || "Gagal simpan foto", "bad");
        btnUp.textContent = p.gambar ? "Ganti Foto" : "Upload Foto";
      } finally {
        btnUp.disabled = false;
        input.value = "";
      }
    };

    btnDel.onclick = async () => {
      btnDel.disabled = true;
      try {
        await api({ aksi: "saveProdukFoto", kode: p.kode, hapus_foto: true });
        p.gambar = "";
        const im = media.querySelector("img"); if (im) im.remove();
        const ini = document.createElement("div");
        ini.className = "prd-initial";
        ini.textContent = String(p.nama || "P").trim().charAt(0).toUpperCase();
        media.insertBefore(ini, badges);
        btnUp.textContent = "Upload Foto";
        btnDel.style.display = "none";
        toast("Foto dihapus", "good");
      } catch (e) {
        toast(e.message || "Gagal hapus foto", "bad");
      } finally {
        btnDel.disabled = false;
      }
    };

    const btnEditStok = document.createElement("button");
    btnEditStok.type = "button"; btnEditStok.className = "btn btn-warn btn-sm";
    btnEditStok.textContent = "Edit Stok";
    btnEditStok.title = "Tambah stok masuk atau koreksi stok awal";
    btnEditStok.onclick = () => bukaStokModal(p.kode);

    const btnPromo = document.createElement("button");
    btnPromo.type = "button"; btnPromo.className = "btn btn-ghost btn-sm";
    btnPromo.textContent = "Promo";
    btnPromo.title = "Atur event promo bonus berjangka untuk produk ini";
    btnPromo.onclick = () => bukaEventModal(null, p.kode);

    const btnDelProd = document.createElement("button");
    btnDelProd.type = "button"; btnDelProd.className = "btn btn-err btn-sm";
    btnDelProd.textContent = "Hapus Produk";
    btnDelProd.title = "Hapus produk ini dari tab ProdukStok";
    btnDelProd.onclick = async () => {
      if (!confirm("Hapus produk \"" + (p.nama || p.kode) + "\" (" + p.kode + ") dari Google Sheet?")) return;
      btnDelProd.disabled = true;
      try {
        await api({ aksi: "deleteProduk", kode: p.kode });
        toast("Produk " + (p.nama || p.kode) + " dihapus", "good");
        reload();
      } catch (e) {
        toast(e.message || "Gagal hapus produk", "bad");
        btnDelProd.disabled = false;
      }
    };

    foot.append(input, btnUp, btnEditInfo, btnEditStok, btnPromo, btnDel, btnDelProd);
    card.append(media, body, foot);
    grid.appendChild(card);
  }

  async function renderFotoProduk() {
    const box = $("fotoList");
    if (!box) return;
    box.innerHTML = '<div class="empty"><span class="spinner"></span> Memuat data dari tab ProdukStok…</div>';
    $("fotoMsg").textContent = "";

    let produk = [];
    try {
      const [prodOut, setOut] = await Promise.all([
        api({ aksi: "getProduk" }),
        api({ aksi: "getSettingsAdmin" }).catch(() => ({}))
      ]);
      produk = prodOut.produk || [];
      stokCache = produk.slice();
      if (setOut && setOut.bonus_events_json !== undefined && setOut.bonus_events_json !== "") {
        try {
          const parsedEv = JSON.parse(setOut.bonus_events_json);
          if (Array.isArray(parsedEv)) {
            bonusEventsState = parsedEv;
            localStorage.setItem(EVENT_KEY, setOut.bonus_events_json);
          }
        } catch (err) {}
      }
      setConnStatus(true, "Terhubung");
    } catch (e) {
      $("fotoMsg").textContent = "Gagal memuat dari Google Sheet (" + (e.message || e) + "). Menampilkan fallback config.js.";
      produk = Array.isArray(C.PRODUK) ? C.PRODUK.map((p) => Object.assign({}, p)) : [];
    }
    renderEventList();

    if (!produk.length) {
      box.innerHTML = '<div class="empty">Belum ada produk.</div>';
      return;
    }

    box.innerHTML = "";
    const bar = document.createElement("div");
    bar.className = "prd-toolbar";
    const meta = document.createElement("div");
    meta.className = "mut num";
    meta.innerHTML = "<b>" + produk.length + "</b> produk terdaftar di tab <b>ProdukStok</b>";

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
    bar.append(meta, btnAdd);
    box.appendChild(bar);

    const grid = document.createElement("div");
    grid.className = "foto-grid";
    produk.forEach((p) => buatFotoItem(p, grid, renderFotoProduk));
    box.appendChild(grid);
  }

  /* ---------- BANNER & PRODUK HITS (SIMPEL + UPLOAD FOTO) ---------- */
  const SLIDER_KEY = "batik_hero_slides";
  const BANNER_FOTO_CACHE_KEY = "batik_banner_fotos";
  let slidesState = [];
  let bannerFotos = {};

  try { bannerFotos = JSON.parse(localStorage.getItem(BANNER_FOTO_CACHE_KEY) || "{}") || {}; } catch (e) { bannerFotos = {}; }

  function saveBannerFotoCache() {
    try { localStorage.setItem(BANNER_FOTO_CACHE_KEY, JSON.stringify(bannerFotos)); } catch (e) {}
  }

  async function kompresBanner(file) {
    const img = await bacaGambar(file);
    let sharp = "";
    for (const [w, q] of [[1200, 0.72], [1080, 0.66], [960, 0.6], [840, 0.54], [720, 0.48], [620, 0.42]]) {
      sharp = renderCanvas(img, w, q);
      if (sharp.length <= MAX_SHARP_LEN) break;
    }
    let thumb = "";
    for (const [w, q] of [[320, 0.6], [260, 0.52], [200, 0.45]]) {
      thumb = renderCanvas(img, w, q);
      if (thumb.length <= MAX_THUMB_LEN) break;
    }
    const chunks = [];
    for (let i = 0; i < sharp.length; i += CHUNK_SIZE) chunks.push(sharp.slice(i, i + CHUNK_SIZE));
    return { nama_file: file.name || "banner.jpg", thumb_data: thumb, chunks, data_url: sharp };
  }

  function ensureSlideId(s, idx) {
    if (!s.foto_id) s.foto_id = "SL-" + (idx + 1) + "-" + Math.random().toString(36).slice(2, 6).toUpperCase();
    return s.foto_id;
  }

  function defaultSlides() {
    const base = (Array.isArray(C.HERO_SLIDES) && C.HERO_SLIDES.length)
      ? C.HERO_SLIDES.map((s, i) => Object.assign({
          aktif: true,
          foto_id: "SL-" + (i + 1),
          font_style: "bold",
          text_color: "#141918",
          bg_color: ["#eaf4f9", "#e7f5ee", "#faf3e3", "#edf2f7"][i % 4],
          overlay: "dark"
        }, s))
      : [];
    return base;
  }

  function loadLocalSlides() {
    try {
      const raw = localStorage.getItem(SLIDER_KEY);
      if (raw !== null && raw !== "") {
        const arr = JSON.parse(raw);
        // Penting: array kosong [] tetap dihormati (jangan balik ke default!)
        if (Array.isArray(arr)) return arr;
      }
    } catch (e) {}
    return defaultSlides();
  }

  async function persistSlidesNow(statusMsg) {
    const jsonStr = JSON.stringify(slidesState);
    localStorage.setItem(SLIDER_KEY, jsonStr);
    if (cekKonfigurasi()) return;
    await api({ aksi: "saveSettings", pengaturan: { slider_json: jsonStr } });
    if (statusMsg && $("slideMsg")) $("slideMsg").textContent = statusMsg;
  }

  function applySlideFont(el, styleKey) {
    const k = String(styleKey || "bold").toLowerCase();
    if (k === "regular") { el.style.fontWeight = "400"; el.style.fontStyle = "normal"; }
    else if (k === "italic") { el.style.fontWeight = "500"; el.style.fontStyle = "italic"; }
    else if (k === "bold-italic") { el.style.fontWeight = "800"; el.style.fontStyle = "italic"; }
    else { el.style.fontWeight = "800"; el.style.fontStyle = "normal"; }
  }

  function renderSlidesEditor() {
    const box = $("slidesList");
    if (!box) return;
    box.innerHTML = "";
    const prodList = Array.isArray(C.PRODUK) ? C.PRODUK : [];

    if (!slidesState.length) {
      box.innerHTML = '<div class="empty">Belum ada banner (halaman utama tidak menampilkan banner).<br>Klik <b>+ Tambah Slide</b> untuk membuat banner foto atau pengumuman.</div>';
      return;
    }

    const defaultBgs = ["#eaf4f9", "#e7f5ee", "#faf3e3", "#edf2f7"];
    const textSwatches = ["#141918", "#ffffff", "#1a5f7d", "#0e8c54", "#9f6a10", "#b91c1c"];
    const bgSwatches = ["#eaf4f9", "#e7f5ee", "#faf3e3", "#fdeeee", "#1c2624"];

    slidesState.forEach((s, idx) => {
      const fotoId = ensureSlideId(s, idx).toUpperCase();
      const fotoSrc = bannerFotos[fotoId] || "";
      const hasPhoto = !!fotoSrc;
      if (!s.font_style) s.font_style = "bold";
      if (!s.overlay) s.overlay = "dark";
      if (!s.bg_color) s.bg_color = defaultBgs[idx % defaultBgs.length];
      if (!s.text_color) s.text_color = hasPhoto && s.overlay === "dark" ? "#ffffff" : "#141918";

      const item = document.createElement("div");
      item.className = "sl-item";

      // KIRI: LIVE PREVIEW FULL-CARD + upload/hapus foto banner
      const media = document.createElement("div");
      media.className = "sl-media";

      const thumb = document.createElement("div");
      thumb.className = "sl-thumb";
      thumb.style.background = s.bg_color;
      thumb.style.color = s.text_color;

      const pvBg = document.createElement("img");
      pvBg.className = "sl-bg";
      const pvOv = document.createElement("div");
      pvOv.className = "sl-ov ov-" + (hasPhoto ? s.overlay : "none");
      const pvTxt = document.createElement("div");
      pvTxt.className = "sl-pv-txt";
      const pvBadge = document.createElement("div");
      pvBadge.className = "sl-pv-badge";
      const pvTitle = document.createElement("div");
      pvTitle.className = "sl-pv-title";
      const pvDesc = document.createElement("div");
      pvDesc.className = "sl-pv-desc";
      pvTxt.append(pvBadge, pvTitle, pvDesc);

      if (hasPhoto) {
        pvBg.src = fotoSrc;
        pvBg.alt = s.title || ("Slide " + (idx + 1));
        thumb.append(pvBg, pvOv, pvTxt);
      } else {
        thumb.append(pvTxt);
      }

      function refreshPreview() {
        thumb.style.background = s.bg_color || "#eaf4f9";
        thumb.style.color = s.text_color || "#141918";
        pvOv.className = "sl-ov ov-" + (hasPhoto ? (s.overlay || "dark") : "none");
        pvBadge.textContent = s.badge || "";
        pvBadge.style.display = s.badge ? "inline-block" : "none";
        pvTitle.textContent = s.title || (hasPhoto ? "Judul di atas foto" : "Judul Pengumuman");
        applySlideFont(pvTitle, s.font_style);
        pvDesc.textContent = s.desc || (hasPhoto ? "" : "Tanpa gambar — mode pengumuman");
      }
      refreshPreview();

      const fileInp = document.createElement("input");
      fileInp.type = "file"; fileInp.accept = "image/*";

      const mActs = document.createElement("div");
      mActs.className = "sl-media-acts";

      const btnUp = document.createElement("button");
      btnUp.type = "button"; btnUp.className = "btn btn-primary btn-sm";
      btnUp.textContent = fotoSrc ? "Ganti Foto" : "Upload Foto";
      btnUp.onclick = () => fileInp.click();

      const btnRmImg = document.createElement("button");
      btnRmImg.type = "button"; btnRmImg.className = "btn btn-err btn-sm";
      btnRmImg.textContent = "Hapus Foto";
      btnRmImg.style.display = fotoSrc ? "" : "none";

      fileInp.onchange = async () => {
        const f = fileInp.files[0];
        if (!f) return;
        if (f.size > 10 * 1024 * 1024) { toast("Ukuran maksimal 10 MB", "bad"); fileInp.value = ""; return; }
        btnUp.disabled = true; btnUp.innerHTML = '<span class="spinner"></span>';
        try {
          const imgData = await kompresBanner(f);
          // saat upload foto pertama kali, default teks putih + overlay gelap agar langsung kontras
          if (!s.text_color || s.text_color === "#141918") {
            s.text_color = "#ffffff";
            s.overlay = "dark";
          }
          if (!cekKonfigurasi()) {
            const out = await api({
              aksi: "saveBannerFoto",
              ref_id: fotoId,
              nama_file: imgData.nama_file,
              thumb_data: imgData.thumb_data,
              chunks: imgData.chunks
            });
            bannerFotos[fotoId] = out.data_url || imgData.data_url;
            await persistSlidesNow("✓ Foto banner & pengaturan tersimpan di Google Sheet.");
            toast("Foto banner tersimpan di Google Sheet ✓", "good");
          } else {
            bannerFotos[fotoId] = imgData.data_url;
            localStorage.setItem(SLIDER_KEY, JSON.stringify(slidesState));
            toast("Foto banner tersimpan lokal", "good");
          }
          saveBannerFotoCache();
          renderSlidesEditor();
        } catch (e) {
          toast(e.message || "Gagal upload foto banner", "bad");
        } finally {
          btnUp.disabled = false;
          fileInp.value = "";
        }
      };

      btnRmImg.onclick = async () => {
        btnRmImg.disabled = true;
        try {
          if (!cekKonfigurasi()) {
            await api({ aksi: "saveBannerFoto", ref_id: fotoId, hapus_foto: true });
          }
          delete bannerFotos[fotoId];
          saveBannerFotoCache();
          if (s.text_color === "#ffffff" && s.bg_color !== "#1c2624") s.text_color = "#141918";
          await persistSlidesNow("✓ Foto banner dihapus (sekarang mode pengumuman).");
          renderSlidesEditor();
          toast("Foto banner dihapus", "good");
        } catch (e) {
          toast(e.message || "Gagal hapus foto", "bad");
          btnRmImg.disabled = false;
        }
      };

      mActs.append(btnUp, btnRmImg);
      const modeHint = document.createElement("div");
      modeHint.className = "hint";
      modeHint.style.marginTop = "0";
      modeHint.textContent = hasPhoto
        ? "Mode: Foto full card (tulisan tampil di atas gambar)."
        : "Mode: Pengumuman tanpa gambar (latar warna).";
      media.append(thumb, fileInp, mActs, modeHint);

      // KANAN: form ringkas + font & warna
      const form = document.createElement("div");
      form.className = "sl-form";

      const head = document.createElement("div");
      head.className = "sl-head";
      head.innerHTML = '<div class="sl-title-tag">Slide ' + (idx + 1) + ' ' +
        (s.aktif !== false ? '<span class="pill-badge ok">Aktif</span>' : '<span class="pill-badge off">Off</span>') +
        '</div>';

      const tools = document.createElement("div");
      tools.className = "row-actions";
      tools.style.marginTop = "0";

      const bUp = document.createElement("button");
      bUp.type = "button"; bUp.className = "btn btn-ghost btn-sm"; bUp.textContent = "↑";
      bUp.disabled = idx === 0;
      bUp.onclick = async () => {
        const t = slidesState[idx - 1]; slidesState[idx - 1] = slidesState[idx]; slidesState[idx] = t;
        renderSlidesEditor();
        await persistSlidesNow("✓ Urutan slide diperbarui.").catch(() => {});
      };

      const bDn = document.createElement("button");
      bDn.type = "button"; bDn.className = "btn btn-ghost btn-sm"; bDn.textContent = "↓";
      bDn.disabled = idx === slidesState.length - 1;
      bDn.onclick = async () => {
        const t = slidesState[idx + 1]; slidesState[idx + 1] = slidesState[idx]; slidesState[idx] = t;
        renderSlidesEditor();
        await persistSlidesNow("✓ Urutan slide diperbarui.").catch(() => {});
      };

      const bTog = document.createElement("button");
      bTog.type = "button"; bTog.className = "btn btn-ghost btn-sm";
      bTog.textContent = s.aktif !== false ? "Nonaktifkan" : "Aktifkan";
      bTog.onclick = async () => {
        s.aktif = (s.aktif === false);
        renderSlidesEditor();
        await persistSlidesNow("✓ Status slide diperbarui.").catch(() => {});
      };

      const bDel = document.createElement("button");
      bDel.type = "button"; bDel.className = "btn btn-err btn-sm"; bDel.textContent = "Hapus Slide";
      bDel.onclick = async () => {
        if (!confirm("Hapus Slide " + (idx + 1) + " secara permanen?")) return;
        bDel.disabled = true;
        bDel.textContent = "Menghapus…";
        try {
          // 1. Hapus foto banner jika ada di Sheet
          if (!cekKonfigurasi() && bannerFotos[fotoId]) {
            await api({ aksi: "saveBannerFoto", ref_id: fotoId, hapus_foto: true }).catch(() => {});
          }
          delete bannerFotos[fotoId];
          saveBannerFotoCache();

          // 2. Hapus dari array & LANGSUNG simpan ke localStorage + Google Sheet!
          slidesState.splice(idx, 1);
          await persistSlidesNow("✓ Slide berhasil dihapus dari Google Sheet (tidak akan muncul lagi saat refresh).");
          renderSlidesEditor();
          toast("Slide dihapus permanen ✓", "good");
        } catch (e) {
          toast(e.message || "Gagal menghapus slide dari Google Sheet", "bad");
          bDel.disabled = false;
          bDel.textContent = "Hapus Slide";
        }
      };

      tools.append(bUp, bDn, bTog, bDel);
      head.appendChild(tools);

      const row1 = document.createElement("div");
      row1.className = "sl-row";
      const inpBadge = document.createElement("input");
      inpBadge.type = "text"; inpBadge.value = s.badge || ""; inpBadge.placeholder = "Label (mis. Pengumuman / Promo)";
      inpBadge.oninput = () => { s.badge = inpBadge.value; refreshPreview(); };
      const inpTitle = document.createElement("input");
      inpTitle.type = "text"; inpTitle.value = s.title || ""; inpTitle.placeholder = "Judul banner / pengumuman";
      inpTitle.oninput = () => { s.title = inpTitle.value; refreshPreview(); };
      row1.append(inpBadge, inpTitle);

      const row2 = document.createElement("div");
      row2.className = "sl-row";
      const sel = document.createElement("select");
      const o0 = document.createElement("option");
      o0.value = ""; o0.textContent = "Tanpa produk (Pengumuman umum)";
      sel.appendChild(o0);
      prodList.forEach((p) => {
        const o = document.createElement("option");
        o.value = p.kode; o.textContent = p.nama;
        sel.appendChild(o);
      });
      sel.value = s.kode || "";
      sel.onchange = () => { s.kode = sel.value; };

      const inpCta = document.createElement("input");
      inpCta.type = "text"; inpCta.value = s.cta || ""; inpCta.placeholder = "Teks tombol (kosongkan jika tanpa tombol)";
      inpCta.oninput = () => { s.cta = inpCta.value; };
      row2.append(sel, inpCta);

      const inpDesc = document.createElement("input");
      inpDesc.type = "text"; inpDesc.value = s.desc || "";
      inpDesc.placeholder = "Deskripsi singkat (mis. Persediaan kain batik habis, tersedia kembali tgl 15 Jan)";
      inpDesc.oninput = () => { s.desc = inpDesc.value; refreshPreview(); };

      // Baris gaya font, warna teks, warna latar & overlay foto
      const styleRow = document.createElement("div");
      styleRow.className = "sl-style-row";

      // Font style select
      const fWrap = document.createElement("div");
      fWrap.innerHTML = '<span class="sl-mini-lbl">Gaya Font Judul</span>';
      const fSel = document.createElement("select");
      [["bold", "Bold (Tebal)"], ["regular", "Regular (Normal)"], ["italic", "Italic (Miring)"], ["bold-italic", "Bold Italic"]].forEach(([v, l]) => {
        const o = document.createElement("option"); o.value = v; o.textContent = l; fSel.appendChild(o);
      });
      fSel.value = s.font_style || "bold";
      fSel.onchange = () => { s.font_style = fSel.value; refreshPreview(); };
      fWrap.appendChild(fSel);

      // Text color picker + swatches
      const tcWrap = document.createElement("div");
      tcWrap.innerHTML = '<span class="sl-mini-lbl">Warna Teks</span>';
      const tcBox = document.createElement("div");
      tcBox.className = "sl-color-wrap";
      const tcInp = document.createElement("input");
      tcInp.type = "color"; tcInp.value = /^#[0-9a-fA-F]{6}$/.test(s.text_color) ? s.text_color : "#141918";
      const tcSw = document.createElement("div");
      tcSw.className = "sl-swatches";
      textSwatches.forEach((col) => {
        const b = document.createElement("button");
        b.type = "button"; b.className = "sl-sw"; b.style.background = col; b.title = col;
        b.onclick = () => { s.text_color = col; tcInp.value = col; refreshPreview(); };
        tcSw.appendChild(b);
      });
      tcInp.oninput = () => { s.text_color = tcInp.value; refreshPreview(); };
      tcBox.append(tcInp, tcSw);
      tcWrap.appendChild(tcBox);

      // Background color picker + swatches (for no-photo announcement slides)
      const bgWrap = document.createElement("div");
      bgWrap.innerHTML = '<span class="sl-mini-lbl">Warna Latar</span>';
      const bgBox = document.createElement("div");
      bgBox.className = "sl-color-wrap";
      const bgInp = document.createElement("input");
      bgInp.type = "color"; bgInp.value = /^#[0-9a-fA-F]{6}$/.test(s.bg_color) ? s.bg_color : "#eaf4f9";
      const bgSw = document.createElement("div");
      bgSw.className = "sl-swatches";
      bgSwatches.forEach((col) => {
        const b = document.createElement("button");
        b.type = "button"; b.className = "sl-sw"; b.style.background = col; b.title = col;
        b.onclick = () => {
          s.bg_color = col; bgInp.value = col;
          if (!hasPhoto && col === "#1c2624") { s.text_color = "#ffffff"; tcInp.value = "#ffffff"; }
          else if (!hasPhoto && s.text_color === "#ffffff") { s.text_color = "#141918"; tcInp.value = "#141918"; }
          refreshPreview();
        };
        bgSw.appendChild(b);
      });
      bgInp.oninput = () => { s.bg_color = bgInp.value; refreshPreview(); };
      bgBox.append(bgInp, bgSw);
      bgWrap.appendChild(bgBox);

      // Overlay select (when photo is used)
      const ovWrap = document.createElement("div");
      ovWrap.innerHTML = '<span class="sl-mini-lbl">Overlay Foto</span>';
      const ovSel = document.createElement("select");
      [["dark", "Gelap (teks terang)"], ["light", "Terang (teks gelap)"], ["none", "Tanpa overlay"]].forEach(([v, l]) => {
        const o = document.createElement("option"); o.value = v; o.textContent = l; ovSel.appendChild(o);
      });
      ovSel.value = s.overlay || "dark";
      ovSel.onchange = () => {
        s.overlay = ovSel.value;
        if (s.overlay === "dark") { s.text_color = "#ffffff"; tcInp.value = "#ffffff"; }
        else if (s.overlay === "light") { s.text_color = "#141918"; tcInp.value = "#141918"; }
        refreshPreview();
      };
      ovWrap.appendChild(ovSel);

      styleRow.append(fWrap, tcWrap, bgWrap, ovWrap);

      form.append(head, row1, row2, inpDesc, styleRow);
      item.append(media, form);
      box.appendChild(item);
    });
  }

  async function muatBannerEditor() {
    $("slideMsg").textContent = "Memuat slider…";
    slidesState = loadLocalSlides();
    renderSlidesEditor();
    if (!cekKonfigurasi()) {
      try {
        const [setOut, fotoOut] = await Promise.all([
          api({ aksi: "getSettingsAdmin" }),
          api({ aksi: "getBannerFotos" }).catch(() => ({ fotos: {} }))
        ]);
        if (setOut.slider_json !== undefined && setOut.slider_json !== null && setOut.slider_json !== "") {
          const parsed = JSON.parse(setOut.slider_json);
          // Penting: hormati [] (semua slide dihapus!)
          if (Array.isArray(parsed)) {
            slidesState = parsed;
            localStorage.setItem(SLIDER_KEY, setOut.slider_json);
          }
        }
        if (fotoOut && fotoOut.fotos) {
          bannerFotos = Object.assign({}, fotoOut.fotos);
          saveBannerFotoCache();
        }
        $("slideMsg").textContent = "Upload foto banner langsung tampil full card dengan teks di atasnya. Tanpa foto = mode Pengumuman. Klik 'Simpan Slider' setelah mengedit teks/font/warna.";
      } catch (e) {
        $("slideMsg").textContent = "Menampilkan data lokal (" + (e.message || e) + ").";
      }
      renderSlidesEditor();
    } else {
      $("slideMsg").textContent = "Mode lokal — hubungkan URL /exec di Pengaturan agar tampil untuk semua pembeli.";
    }
  }

  if ($("btnAddSlide")) $("btnAddSlide").onclick = () => {
    slidesState.push({
      foto_id: "SL-" + Date.now().toString(36).toUpperCase(),
      badge: "Pengumuman",
      title: "",
      desc: "",
      kode: "",
      cta: "",
      font_style: "bold",
      text_color: "#141918",
      bg_color: "#eaf4f9",
      overlay: "dark",
      aktif: true
    });
    renderSlidesEditor();
  };

  if ($("btnSaveSlides")) $("btnSaveSlides").onclick = async () => {
    const jsonStr = JSON.stringify(slidesState);
    localStorage.setItem(SLIDER_KEY, jsonStr);
    if (cekKonfigurasi()) {
      $("slideMsg").textContent = "✓ Tersimpan lokal (hubungkan Google Sheet agar tampil online).";
      toast("Slider tersimpan lokal ✓", "good");
      return;
    }
    try {
      $("slideMsg").textContent = "Menyimpan…";
      await api({ aksi: "saveSettings", pengaturan: { slider_json: jsonStr } });
      $("slideMsg").textContent = "✓ Tersimpan ke Google Sheet.";
      toast("Slider berhasil disimpan ✓", "good");
    } catch (e) {
      $("slideMsg").textContent = "Gagal simpan: " + (e.message || e);
      toast("Gagal simpan slider", "bad");
    }
  };

  /* ---------- navigasi sidebar ---------- */
  const VIEW_META = {
    dash:   { title: "Dashboard", sub: "Ringkasan penjualan, peta pembeli & stok produk" },
    orders: { title: "Daftar Pesanan", sub: "Kelola semua pesanan masuk, bukti bayar, resi & invoice" },
    foto:   { title: "Produk, Stok & Foto", sub: "Kelola katalog produk, stok fisik & upload foto ke Sheet" },
    banner: { title: "Banner & Produk Hits", sub: "Atur slider utama di halaman pemesan" },
    invoice:{ title: "Invoice & Cetak Nota", sub: "Cari pesanan & cetak atau kirim invoice resmi berlogo DWP BMKG" },
    sheet:  { title: "Data Google Sheet",   sub: "Tampilan spreadsheet langsung di dalam panel admin" },
    set:    { title: "Pengaturan & Koneksi", sub: "Hubungkan URL Web App Apps Script & aturan promo toko" }
  };

  function placeOrdersCard() {
    const card = $("ordersCard");
    const slot = $("dashDrillSlot");
    const viewOrders = $("viewOrders");
    const clearBtn = $("btnClearProdFilter");
    if (!card || !slot || !viewOrders) return;

    if (activeView === "orders") {
      if (card.parentElement !== viewOrders) viewOrders.appendChild(card);
      slot.style.display = "none";
      if (clearBtn) clearBtn.textContent = "✕ Tampilkan semua";
    } else if (activeView === "dash" && (activeProdFilter || activeBonusOnly)) {
      if (card.parentElement !== slot) slot.appendChild(card);
      slot.style.display = "";
      if (clearBtn) clearBtn.textContent = "✕ Tutup daftar";
    } else {
      slot.style.display = "none";
      if (card.parentElement !== viewOrders) viewOrders.appendChild(card);
      if (clearBtn) clearBtn.textContent = "✕ Tampilkan semua";
    }
  }

  function closeMobileDrawer() {
    if ($("sidebar")) $("sidebar").classList.remove("open");
    if ($("sbBackdrop")) $("sbBackdrop").classList.remove("on");
  }

  function showView(v) {
    activeView = v;
    $("viewDash").style.display = v === "dash" ? "" : "none";
    if ($("viewOrders")) $("viewOrders").style.display = v === "orders" ? "" : "none";
    $("viewFoto").style.display = v === "foto" ? "" : "none";
    if ($("viewBanner")) $("viewBanner").style.display = v === "banner" ? "" : "none";
    if ($("viewInvoice")) $("viewInvoice").style.display = v === "invoice" ? "" : "none";
    $("viewSheet").style.display = v === "sheet" ? "" : "none";
    $("viewSettings").style.display = v === "set" ? "" : "none";

    $("tabDash").classList.toggle("active", v === "dash");
    if ($("tabOrders")) $("tabOrders").classList.toggle("active", v === "orders");
    $("tabFoto").classList.toggle("active", v === "foto");
    if ($("tabBanner")) $("tabBanner").classList.toggle("active", v === "banner");
    if ($("tabInvoice")) $("tabInvoice").classList.toggle("active", v === "invoice");
    $("tabSheet").classList.toggle("active", v === "sheet");
    $("tabSet").classList.toggle("active", v === "set");

    const meta = VIEW_META[v] || VIEW_META.dash;
    $("pageTitle").textContent = meta.title;
    $("pageSub").textContent = meta.sub;
    closeMobileDrawer();
    placeOrdersCard();

    if (v === "dash" && map) setTimeout(() => map.invalidateSize(), 120);
  }

  const SB_COLLAPSE_KEY = "batik_sb_collapsed";
  if (localStorage.getItem(SB_COLLAPSE_KEY) === "1" && $("appView")) {
    $("appView").classList.add("collapsed");
  }

  if ($("btnMenu")) $("btnMenu").onclick = () => {
    if (window.innerWidth <= 940) {
      if ($("sidebar")) $("sidebar").classList.toggle("open");
      if ($("sbBackdrop")) $("sbBackdrop").classList.toggle("on");
    } else if ($("appView")) {
      const collapsed = $("appView").classList.toggle("collapsed");
      localStorage.setItem(SB_COLLAPSE_KEY, collapsed ? "1" : "0");
      if (map) setTimeout(() => map.invalidateSize(), 240);
    }
  };
  if ($("sbBackdrop")) $("sbBackdrop").onclick = closeMobileDrawer;

  /* ---------- Fullscreen halaman & tabel pesanan ---------- */
  if ($("btnFullscreen")) $("btnFullscreen").onclick = () => {
    const docEl = document.documentElement;
    if (!document.fullscreenElement && !document.webkitFullscreenElement) {
      const req = docEl.requestFullscreen || docEl.webkitRequestFullscreen;
      if (req) {
        const res = req.call(docEl);
        if (res && res.catch) res.catch(() => {});
      }
    } else {
      const ex = document.exitFullscreen || document.webkitExitFullscreen;
      if (ex) {
        const res = ex.call(document);
        if (res && res.catch) res.catch(() => {});
      }
    }
  };
  document.addEventListener("fullscreenchange", () => {
    if ($("btnFullscreen")) $("btnFullscreen").classList.toggle("active", !!document.fullscreenElement);
    if (map) setTimeout(() => map.invalidateSize(), 200);
  });

  function toggleTableFull(force) {
    const card = $("ordersCard"), btn = $("btnTableFull");
    if (!card || !btn) return;
    const on = typeof force === "boolean" ? force : !card.classList.contains("is-full");
    card.classList.toggle("is-full", on);
    document.body.classList.toggle("table-full-open", on);
    btn.textContent = on ? "✕ Tutup layar penuh" : "⛶ Layar penuh";
  }
  if ($("btnTableFull")) $("btnTableFull").onclick = () => toggleTableFull();
  document.addEventListener("keydown", (e) => {
    const oc = $("ordersCard");
    if (e.key === "Escape" && oc && oc.classList.contains("is-full")) toggleTableFull(false);
  });

  $("tabDash").onclick = () => {
    activeProdFilter = "";
    activeBonusOnly = false;
    if ($("cardBonus")) $("cardBonus").classList.remove("active");
    showView("dash");
    renderChartActive();
    load();
  };
  if ($("tabOrders")) $("tabOrders").onclick = () => {
    activeProdFilter = "";
    activeBonusOnly = false;
    if ($("cardBonus")) $("cardBonus").classList.remove("active");
    curPage = 1;
    showView("orders");
    renderChartActive();
    renderTabs();
    render();
  };
  $("tabFoto").onclick = () => { showView("foto"); renderFotoProduk(); };
  if ($("tabBanner")) $("tabBanner").onclick = () => { showView("banner"); muatBannerEditor(); };
  if ($("tabInvoice")) $("tabInvoice").onclick = () => { showView("invoice"); renderInvoiceList(); };
  $("tabSheet").onclick = () => { showView("sheet"); renderSheetEmbed(false); };
  $("tabSet").onclick = () => { showView("set"); muatPengaturan(); };
  $("btnBannerSet").onclick = () => { showView("set"); muatPengaturan(); };

  /* ---------- pengaturan & handover URL ---------- */
  function refreshUrlStatus() {
    const cfg = String(C.WEB_APP_URL || "").trim();
    const cfgValid = isValidWebAppUrl(cfg);
    const ov = String(localStorage.getItem(URL_KEY) || "").trim();
    const active = getWebAppUrl();
    const isActiveValid = isValidWebAppUrl(active);
    $("setWebApp").value = isActiveValid ? active : "";

    const st = $("urlStatus");
    if (cfgValid) {
      st.style.color = "var(--emerald)";
      st.textContent = "✅ Aktif global dari config.js — otomatis sama di semua browser, HP & pembeli.";
    } else if (isValidWebAppUrl(ov)) {
      st.style.color = "var(--warn)";
      st.textContent = "⚠️ Baru tersimpan di browser ini saja (belum di config.js). Browser lain & HP akan terlihat kosong sampai baris di bawah dipasang di config.js.";
    } else {
      st.style.color = "var(--mut)";
      st.textContent = "Belum terhubung — tempel URL /exec hasil deploy Apps Script.";
    }

    const wrap = $("configSnippetWrap");
    const snip = $("configSnippet");
    if (isActiveValid && wrap && snip) {
      snip.textContent = 'WEB_APP_URL: "' + active + '",';
      wrap.style.display = "flex";
    } else if (wrap) {
      wrap.style.display = "none";
    }
  }

  if ($("btnCopyConfig")) $("btnCopyConfig").onclick = async () => {
    const txt = ($("configSnippet") && $("configSnippet").textContent) || "";
    if (!txt) return;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(txt);
      } else {
        const ta = document.createElement("textarea");
        ta.value = txt; ta.style.position = "fixed"; ta.style.opacity = "0";
        document.body.appendChild(ta); ta.focus(); ta.select();
        document.execCommand("copy"); document.body.removeChild(ta);
      }
      toast("Baris config.js disalin ✓", "good");
    } catch (e) {
      toast("Gagal menyalin, salin manual dari kotak hitam.", "bad");
    }
  };

  async function muatPengaturan() {
    refreshUrlStatus();
    if (cekKonfigurasi()) {
      $("setSheet").value = getSheetUrl();
      $("setMsg").textContent = "Tempel URL Web App (/exec) di atas lalu klik 'Simpan & Hubungkan'.";
      return;
    }
    try {
      const out = await api({ aksi: "getSettingsAdmin" });
      setConnStatus(true, "Terhubung");
      $("setWa").value = out.wa_admin || "";
      $("setBank").value = out.bank_info || "";
      $("setSheet").value = out.link_sheet || getSheetUrl();
      if (out.link_sheet) setSheetUrl(out.link_sheet);
      $("setBonusKode").value = out.bonus_kode || "BATIK BMKG-3M";
      $("setBonusMin").value = out.bonus_min_qty || 10;
      $("setBonusQty").value = out.bonus_qty !== undefined ? out.bonus_qty : 1;
      $("setCatatan").value = out.catatan || "";
      $("setMsg").textContent = "";
    } catch (e) {
      setConnStatus(false, "Gagal terhubung");
      $("setMsg").textContent = "Gagal memuat pengaturan: " + (e.message || e);
    }
  }

  $("btnSaveUrl").onclick = async () => {
    const u = $("setWebApp").value.trim();
    if (!u || u.indexOf("/exec") === -1) {
      toast("URL harus diawali https:// dan diakhiri /exec", "bad");
      return;
    }
    $("urlStatus").textContent = "Menguji koneksi…";
    try {
      await api({ aksi: "getSettingsAdmin" }, u);
      localStorage.setItem(URL_KEY, u);
      refreshUrlStatus();
      updateBanner();
      setConnStatus(true, "Terhubung");
      toast("Terhubung ke Google Sheet ✓", "good");
      await muatPengaturan();
      await load();
    } catch (e) {
      setConnStatus(false, "Gagal terhubung");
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
      setConnStatus(true, "Terhubung");
      if (out.link_sheet) setSheetUrl(out.link_sheet);
      msg.textContent = "✅ Terhubung! Tab Pengaturan terbaca (WA admin: " + (out.wa_admin || "-") + ").";
      toast("Koneksi Apps Script OK ✅", "good");
    } catch (e) {
      setConnStatus(false, "Gagal terhubung");
      msg.textContent = "❌ " + (e.message || e);
      toast("Koneksi gagal", "bad");
    }
  };

  $("btnSaveSet").onclick = async () => {
    const sheetLink = $("setSheet").value.trim();
    if (sheetLink) setSheetUrl(sheetLink);
    const peng = {
      wa_admin: $("setWa").value.trim().replace(/[^0-9]/g, ""),
      bank_info: $("setBank").value.trim(),
      link_sheet: sheetLink,
      bonus_kode: $("setBonusKode").value.trim(),
      bonus_min_qty: parseInt($("setBonusMin").value, 10) || 0,
      bonus_qty: parseInt($("setBonusQty").value, 10) || 0,
      catatan: $("setCatatan").value.trim()
    };
    try {
      $("setMsg").textContent = "Menyimpan…";
      await api({ aksi: "saveSettings", pengaturan: peng });
      $("setMsg").textContent = "✓ Tersimpan ke tab Pengaturan.";
      toast("Pengaturan tersimpan ✓", "good");
    } catch (e) {
      $("setMsg").textContent = "Gagal simpan: " + (e.message || e);
      toast("Gagal simpan pengaturan", "bad");
    }
  };
  $("btnReloadSet").onclick = muatPengaturan;

  /* ---------- EVENT PROMO & BONUS PER PRODUK ---------- */
  const EVENT_KEY = "batik_bonus_events";
  let bonusEventsState = [];
  let editingEventId = null;
  try {
    const rawEv = localStorage.getItem(EVENT_KEY);
    if (rawEv) {
      const arrEv = JSON.parse(rawEv);
      if (Array.isArray(arrEv)) bonusEventsState = arrEv;
    }
  } catch (e) {}

  function todayIsoLocal() {
    const d = new Date();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return d.getFullYear() + "-" + m + "-" + day;
  }

  function formatTglSingkat(iso) {
    if (!iso || String(iso).length < 10) return "";
    const parts = String(iso).slice(0, 10).split("-");
    const bulan = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
    const bi = parseInt(parts[1], 10) - 1;
    return parseInt(parts[2], 10) + " " + (bulan[bi] || parts[1]) + " " + parts[0];
  }

  function formatRangeSingkat(mulai, selesai) {
    if (mulai && selesai) return formatTglSingkat(mulai) + " – " + formatTglSingkat(selesai);
    if (mulai) return "Mulai " + formatTglSingkat(mulai);
    if (selesai) return "s.d. " + formatTglSingkat(selesai);
    return "Tanpa batas tanggal";
  }

  function statusEventPromo(ev) {
    if (!ev || ev.aktif === false) return { cls: "off", txt: "Nonaktif" };
    const t = todayIsoLocal();
    if (ev.mulai && t < ev.mulai) return { cls: "soon", txt: "Terjadwal" };
    if (ev.selesai && t > ev.selesai) return { cls: "end", txt: "Berakhir" };
    return { cls: "live", txt: "Aktif Hari Ini" };
  }

  function formatHadiahEvent(ev) {
    const qty = Number(ev.bonus_qty) || 1;
    if (ev.hadiah_nama) return "Bonus " + qty + " " + ev.hadiah_nama;
    if (ev.hadiah_kode && ev.hadiah_kode !== ev.kode) return "Bonus " + qty + " " + ev.hadiah_kode;
    return "Bonus +" + qty + " pcs";
  }

  function daftarProdukEvent() {
    return stokCache.length ? stokCache : (Array.isArray(C.PRODUK) ? C.PRODUK : []);
  }

  function namaProdukByKode(kode) {
    const list = daftarProdukEvent();
    const k = String(kode || "").toUpperCase();
    const found = list.find((x) => String(x.kode || "").toUpperCase() === k);
    return found ? (found.nama || found.kode) : kode;
  }

  async function persistEventsNow(msgOk) {
    const jsonStr = JSON.stringify(bonusEventsState);
    localStorage.setItem(EVENT_KEY, jsonStr);
    if (cekKonfigurasi()) {
      if ($("eventMsg")) $("eventMsg").textContent = "Tersimpan lokal (hubungkan Google Sheet agar aktif untuk semua pembeli).";
      return;
    }
    await api({ aksi: "saveSettings", pengaturan: { bonus_events_json: jsonStr } });
    if ($("eventMsg")) $("eventMsg").textContent = msgOk || "✓ Event promo tersimpan di Google Sheet.";
  }

  function renderEventList() {
    const box = $("eventList");
    if (!box) return;
    box.innerHTML = "";
    if (!bonusEventsState.length) {
      box.innerHTML = '<div class="mut" style="padding:12px;background:#f7faf8;border-radius:14px;text-align:center">Belum ada event promo berjangka. Klik <b>+ Tambah Event Promo</b> atau tombol <b>Promo</b> di kartu produk.</div>';
      return;
    }

    bonusEventsState.forEach((ev, idx) => {
      const st = statusEventPromo(ev);
      const item = document.createElement("div");
      item.className = "ev-item";

      const left = document.createElement("div");
      left.className = "ev-left";
      left.innerHTML =
        '<div class="ev-title"><span>' + esc(namaProdukByKode(ev.kode)) + '</span><span class="ev-st ' + st.cls + '">' + st.txt + '</span></div>' +
        '<div class="ev-meta">' +
          '🎁 <b>' + esc(ev.label || formatHadiahEvent(ev)) + '</b> · Min. beli <b>' + (Number(ev.min_qty) || 1) + ' pcs</b> · Periode: <b>' + esc(formatRangeSingkat(ev.mulai, ev.selesai)) + '</b>' +
        '</div>';

      const acts = document.createElement("div");
      acts.className = "ev-acts";

      const bTog = document.createElement("button");
      bTog.type = "button"; bTog.className = "btn btn-ghost btn-sm";
      bTog.textContent = ev.aktif !== false ? "Matikan" : "Aktifkan";
      bTog.onclick = async () => {
        ev.aktif = (ev.aktif === false);
        renderEventList();
        try {
          await persistEventsNow("✓ Status event promo diperbarui.");
          renderFotoProduk();
        } catch (e) { toast(e.message || "Gagal update event", "bad"); }
      };

      const bEdit = document.createElement("button");
      bEdit.type = "button"; bEdit.className = "btn btn-ghost btn-sm";
      bEdit.textContent = "Edit";
      bEdit.onclick = () => bukaEventModal(ev.id, ev.kode);

      const bDel = document.createElement("button");
      bDel.type = "button"; bDel.className = "btn btn-err btn-sm";
      bDel.textContent = "Hapus";
      bDel.onclick = async () => {
        if (!confirm("Hapus event promo ini secara permanen?")) return;
        bonusEventsState.splice(idx, 1);
        renderEventList();
        try {
          await persistEventsNow("✓ Event promo dihapus dari Google Sheet.");
          toast("Event promo dihapus ✓", "good");
          renderFotoProduk();
        } catch (e) { toast(e.message || "Gagal hapus event", "bad"); }
      };

      acts.append(bTog, bEdit, bDel);
      item.append(left, acts);
      box.appendChild(item);
    });
  }

  function isiOpsiEventModal(kodeDefault) {
    const list = daftarProdukEvent();
    const selProd = $("evProduk");
    const selHad = $("evHadiahMode");
    if (selProd) {
      selProd.innerHTML = "";
      list.forEach((p) => {
        const o = document.createElement("option");
        o.value = p.kode; o.textContent = p.nama + " (" + p.kode + ")";
        selProd.appendChild(o);
      });
      if (kodeDefault && list.some((p) => p.kode === kodeDefault)) selProd.value = kodeDefault;
    }
    if (selHad) {
      selHad.innerHTML = "";
      const oSame = document.createElement("option");
      oSame.value = "__SAME__"; oSame.textContent = "Sama dengan produk utama";
      selHad.appendChild(oSame);
      list.forEach((p) => {
        const o = document.createElement("option");
        o.value = p.kode; o.textContent = "Produk: " + p.nama;
        selHad.appendChild(o);
      });
      const oCustom = document.createElement("option");
      oCustom.value = "__CUSTOM__"; oCustom.textContent = "Hadiah lain (tulis manual)";
      selHad.appendChild(oCustom);
    }
  }

  function syncHadiahCustomUI() {
    const selHad = $("evHadiahMode");
    const wrap = $("evHadiahCustomWrap");
    if (selHad && wrap) wrap.style.display = selHad.value === "__CUSTOM__" ? "block" : "none";
  }

  function bukaEventModal(eventId, kodeDefault) {
    const m = $("eventModal");
    if (!m) return;
    isiOpsiEventModal(kodeDefault);
    editingEventId = eventId || null;
    const ev = eventId ? bonusEventsState.find((x) => x.id === eventId) : null;
    $("evModalTitle").textContent = ev ? "Edit Event Promo Bonus" : "Tambah Event Promo Bonus";

    if (ev) {
      if (ev.kode) $("evProduk").value = ev.kode;
      $("evMulai").value = ev.mulai || "";
      $("evSelesai").value = ev.selesai || "";
      $("evMinQty").value = Number(ev.min_qty) || 1;
      $("evBonusQty").value = Number(ev.bonus_qty) || 1;
      if (ev.hadiah_kode && ev.hadiah_kode !== ev.kode) {
        $("evHadiahMode").value = ev.hadiah_kode;
        $("evHadiahCustom").value = "";
      } else if (ev.hadiah_nama && (!ev.hadiah_kode || ev.hadiah_kode === "__CUSTOM__")) {
        $("evHadiahMode").value = "__CUSTOM__";
        $("evHadiahCustom").value = ev.hadiah_nama;
      } else {
        $("evHadiahMode").value = "__SAME__";
        $("evHadiahCustom").value = "";
      }
      $("evLabel").value = ev.label || "";
      $("evAktif").checked = ev.aktif !== false;
    } else {
      if (kodeDefault) $("evProduk").value = kodeDefault;
      $("evMulai").value = todayIsoLocal();
      $("evSelesai").value = "";
      $("evMinQty").value = "1";
      $("evBonusQty").value = "1";
      $("evHadiahMode").value = "PIN DWP";
      if ($("evHadiahMode").value !== "PIN DWP") $("evHadiahMode").value = "__SAME__";
      $("evHadiahCustom").value = "";
      $("evLabel").value = "";
      $("evAktif").checked = true;
    }
    syncHadiahCustomUI();
    m.classList.add("on");
  }

  if ($("btnAddEvent")) $("btnAddEvent").onclick = () => bukaEventModal(null, "");
  if ($("evClose")) $("evClose").onclick = () => $("eventModal").classList.remove("on");
  if ($("evCancel")) $("evCancel").onclick = () => $("eventModal").classList.remove("on");
  if ($("eventModal")) $("eventModal").onclick = (e) => { if (e.target.id === "eventModal") $("eventModal").classList.remove("on"); };
  if ($("evHadiahMode")) $("evHadiahMode").onchange = syncHadiahCustomUI;

  if ($("evSave")) $("evSave").onclick = async () => {
    const kode = $("evProduk").value;
    const mulai = $("evMulai").value;
    const selesai = $("evSelesai").value;
    const minQty = Math.max(1, parseInt($("evMinQty").value, 10) || 1);
    const bonusQty = Math.max(1, parseInt($("evBonusQty").value, 10) || 1);
    const mode = $("evHadiahMode").value;
    const customNama = $("evHadiahCustom").value.trim();
    const aktif = !!$("evAktif").checked;

    if (!kode) { toast("Pilih produk utama dulu", "bad"); return; }
    if (mulai && selesai && mulai > selesai) { toast("Tanggal mulai tidak boleh lewat tanggal selesai", "bad"); return; }
    if (mode === "__CUSTOM__" && !customNama) { toast("Isi nama hadiah manual", "bad"); return; }

    let hadiahKode = "";
    let hadiahNama = "";
    if (mode === "__SAME__") {
      hadiahKode = kode;
      hadiahNama = "";
    } else if (mode === "__CUSTOM__") {
      hadiahKode = "__CUSTOM__";
      hadiahNama = customNama;
    } else {
      hadiahKode = mode;
      hadiahNama = namaProdukByKode(mode);
    }

    let label = $("evLabel").value.trim();
    if (!label) {
      label = hadiahNama
        ? ("Bonus " + bonusQty + " " + hadiahNama)
        : ("Bonus +" + bonusQty + " pcs gratis");
    }

    const obj = {
      id: editingEventId || ("EV-" + Date.now().toString(36).toUpperCase()),
      aktif,
      kode,
      mulai,
      selesai,
      min_qty: minQty,
      bonus_qty: bonusQty,
      hadiah_kode: hadiahKode,
      hadiah_nama: hadiahNama,
      label
    };

    const btn = $("evSave");
    btn.disabled = true; btn.textContent = "Menyimpan…";
    try {
      if (editingEventId) {
        const idx = bonusEventsState.findIndex((x) => x.id === editingEventId);
        if (idx >= 0) bonusEventsState[idx] = obj;
        else bonusEventsState.push(obj);
      } else {
        bonusEventsState.push(obj);
      }
      await persistEventsNow("✓ Event promo tersimpan di Google Sheet.");
      $("eventModal").classList.remove("on");
      toast("Event promo tersimpan ✓", "good");
      renderEventList();
      renderFotoProduk();
    } catch (e) {
      toast(e.message || "Gagal simpan event promo", "bad");
    } finally {
      btn.disabled = false; btn.textContent = "Simpan Event";
    }
  };

  /* ---------- MODAL EDIT INFO PRODUK (NAMA, HARGA, TIPE) ---------- */
  function bukaProdModal(p) {
    if (!$("prodModal")) return;
    $("pmKode").value = p.kode || "";
    $("pmNama").value = p.nama || p.kode || "";
    $("pmHarga").value = Number(p.harga) || 0;
    $("pmTipe").value = String(p.tipe || "kain").toLowerCase() === "baju" ? "baju" : "kain";
    $("prodModal").classList.add("on");
    setTimeout(() => $("pmNama").focus(), 60);
  }
  if ($("pmClose")) $("pmClose").onclick = () => $("prodModal").classList.remove("on");
  if ($("pmCancel")) $("pmCancel").onclick = () => $("prodModal").classList.remove("on");
  if ($("prodModal")) $("prodModal").onclick = (e) => { if (e.target.id === "prodModal") $("prodModal").classList.remove("on"); };

  if ($("pmSave")) $("pmSave").onclick = async () => {
    const kode = $("pmKode").value.trim();
    const nama = $("pmNama").value.trim();
    const harga = parseInt($("pmHarga").value, 10);
    const tipe = $("pmTipe").value === "baju" ? "baju" : "kain";
    if (!kode) return;
    if (!nama) { toast("Nama produk wajib diisi", "bad"); return; }
    if (isNaN(harga) || harga < 0) { toast("Harga tidak valid", "bad"); return; }

    const btn = $("pmSave");
    btn.disabled = true; btn.textContent = "Menyimpan…";
    try {
      await api({ aksi: "saveProdukFoto", kode, nama, harga, tipe });
      $("prodModal").classList.remove("on");
      toast("Info produk \"" + nama + "\" diperbarui ✓", "good");
      await renderFotoProduk();
      muatStokDanRiwayat();
    } catch (e) {
      toast(e.message || "Gagal simpan info produk", "bad");
    } finally {
      btn.disabled = false; btn.textContent = "Simpan Perubahan";
    }
  };

  /* ---------- STOK DASHBOARD, RIWAYAT & MODAL EDIT STOK ---------- */
  let stokCache = [];
  let riwayatStokCache = [];

  function todayIso() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, "0");
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
  }

  function renderStokDashboard() {
    const tb = $("stokDashBody");
    const rl = $("stokRiwayatList");
    if (tb) {
      if (!stokCache.length) {
        tb.innerHTML = '<tr><td colspan="4" class="mut" style="text-align:center;padding:18px">Belum ada data stok.</td></tr>';
      } else {
        tb.innerHTML = stokCache.map((p) => {
          const isUnlim = p.stok === null || p.stok === undefined || p.stok === "";
          const keluar = (Number(p.terjual) || 0) + (Number(p.bonus) || 0);
          const masuk = Number(p.stok_masuk) || 0;
          const sisaBadge = isUnlim
            ? '<span class="pill-badge" style="background:var(--brand-soft);color:var(--brand-d)">Tak terbatas</span>'
            : (Number(p.stok) <= 0
                ? '<span class="pill-badge off">Habis</span>'
                : (Number(p.stok) <= 20
                    ? '<span class="pill-badge" style="background:var(--warn-soft);color:var(--warn)">' + p.stok + ' pcs</span>'
                    : '<span class="pill-badge ok">' + p.stok + ' pcs</span>'));
          return '<tr>' +
            '<td><div style="font-weight:600;color:var(--ink)">' + esc(p.nama || p.kode) + '</div>' +
            '<div class="mut mono" style="font-size:10.5px">' + esc(p.kode) + (isUnlim ? '' : ' · awal ' + numOr0(p.stok_awal)) + '</div></td>' +
            '<td style="text-align:center">' + (masuk > 0 ? '<b style="color:var(--emerald)">+' + masuk + '</b>' : '<span class="mut">0</span>') + '</td>' +
            '<td style="text-align:center">' + keluar + (p.bonus ? '<div class="mut" style="font-size:10px">bns ' + p.bonus + '</div>' : '') + '</td>' +
            '<td style="text-align:right">' + sisaBadge + '</td>' +
          '</tr>';
        }).join("");
      }
    }

    if (rl) {
      if (!riwayatStokCache.length) {
        rl.innerHTML = '<div class="mut" style="text-align:center;padding:22px;background:#f6f8f6;border-radius:14px">Belum ada riwayat penambahan stok.<br>Klik <b>+ Tambah Stok</b> untuk mencatat stok masuk baru.</div>';
      } else {
        rl.innerHTML = riwayatStokCache.slice(0, 30).map((it) => {
          const j = String(it.jenis || "Masuk").toLowerCase();
          const cls = j.indexOf("masuk") >= 0 ? "masuk" : (j.indexOf("terbatas") >= 0 ? "unlim" : "koreksi");
          const qtyTxt = cls === "masuk" ? ("+" + it.jumlah + " pcs") : (cls === "unlim" ? "Tak terbatas" : ("Awal = " + it.jumlah));
          return '<div class="riw-item">' +
            '<div class="riw-left">' +
              '<div class="riw-title">' + esc(it.nama || it.kode) + '</div>' +
              '<div class="riw-meta">' + esc(it.tanggal || "-") + (it.ket ? ' · ' + esc(it.ket) : '') + '</div>' +
            '</div>' +
            '<span class="riw-qty ' + cls + '">' + qtyTxt + '</span>' +
          '</div>';
        }).join("");
      }
    }
  }

  async function muatStokDanRiwayat() {
    if (cekKonfigurasi()) return;
    try {
      const out = await api({ aksi: "getRiwayatStok" });
      stokCache = out.stok || [];
      riwayatStokCache = out.riwayat || [];
      renderStokDashboard();
    } catch (e) {
      if ($("stokDashBody")) {
        $("stokDashBody").innerHTML = '<tr><td colspan="4" class="mut" style="text-align:center;padding:16px">Update <b>Code.gs</b> ke versi terbaru untuk menampilkan riwayat stok.</td></tr>';
      }
      if ($("stokRiwayatList")) {
        $("stokRiwayatList").innerHTML = '<div class="mut" style="text-align:center;padding:16px;font-size:12px">' + esc(e.message || e) + '</div>';
      }
    }
  }

  function updateSkInfo() {
    const sel = $("skProduk"), mode = $("skMode"), info = $("skInfo"), qtyRow = $("skQtyRow");
    if (!sel || !mode) return;
    const isUnlimMode = mode.value === "unlimited";
    if (qtyRow) qtyRow.style.display = isUnlimMode ? "none" : "grid";
    const p = stokCache.find((x) => x.kode === sel.value);
    if (!p || !info) return;
    const unlim = p.stok === null || p.stok === undefined || p.stok === "";
    info.innerHTML = unlim
      ? "Saat ini: <b>Stok tak terbatas</b> (terjual " + (p.terjual || 0) + " pcs)."
      : "Saat ini: Awal <b>" + numOr0(p.stok_awal) + "</b> · Masuk <b>" + (p.stok_masuk || 0) + "</b> · Terjual <b>" + (p.terjual || 0) + "</b>" + (p.bonus ? " · Bonus <b>" + p.bonus + "</b>" : "") + " → Sisa <b>" + p.stok + " pcs</b>.";
  }

  function bukaStokModal(kodeDefault) {
    const sel = $("skProduk");
    if (!sel) return;
    const list = stokCache.length ? stokCache : (Array.isArray(C.PRODUK) ? C.PRODUK : []);
    sel.innerHTML = "";
    list.forEach((p) => {
      const o = document.createElement("option");
      o.value = p.kode; o.textContent = p.nama + " (" + p.kode + ")";
      sel.appendChild(o);
    });
    if (kodeDefault && list.some((p) => p.kode === kodeDefault)) sel.value = kodeDefault;
    $("skMode").value = "tambah";
    $("skJumlah").value = "";
    $("skTanggal").value = todayIso();
    $("skKet").value = "";
    updateSkInfo();
    $("stokModal").classList.add("on");
  }

  if ($("btnQuickAddStok")) $("btnQuickAddStok").onclick = () => bukaStokModal("");
  if ($("skClose")) $("skClose").onclick = () => $("stokModal").classList.remove("on");
  if ($("skCancel")) $("skCancel").onclick = () => $("stokModal").classList.remove("on");
  if ($("stokModal")) $("stokModal").onclick = (e) => { if (e.target.id === "stokModal") $("stokModal").classList.remove("on"); };
  if ($("skProduk")) $("skProduk").onchange = updateSkInfo;
  if ($("skMode")) $("skMode").onchange = updateSkInfo;

  if ($("skSave")) $("skSave").onclick = async () => {
    const kode = $("skProduk").value;
    const mode = $("skMode").value;
    const jumlah = parseInt($("skJumlah").value, 10);
    const tanggal = $("skTanggal").value || todayIso();
    const ket = $("skKet").value.trim();

    if (!kode) { toast("Pilih produk dulu", "bad"); return; }
    if (mode === "tambah" && (isNaN(jumlah) || jumlah <= 0)) { toast("Isi jumlah penambahan > 0", "bad"); return; }
    if (mode === "set_awal" && (isNaN(jumlah) || jumlah < 0)) { toast("Isi stok awal yang valid", "bad"); return; }

    const btn = $("skSave");
    btn.disabled = true; btn.textContent = "Menyimpan…";
    try {
      await api({ aksi: "updateStok", kode, mode, jumlah: isNaN(jumlah) ? 0 : jumlah, tanggal, ket });
      $("stokModal").classList.remove("on");
      toast(mode === "tambah" ? "Stok +" + jumlah + " pcs ditambahkan ✓" : "Stok diperbarui ✓", "good");
      await muatStokDanRiwayat();
      if (activeView === "foto") await renderFotoProduk();
    } catch (e) {
      toast(e.message || "Gagal menyimpan stok", "bad");
    } finally {
      btn.disabled = false; btn.textContent = "Simpan Stok";
    }
  };

  /* ---------- load data & notifikasi ala iOS ---------- */
  const settingsCache = {
    bonus_kode: (C.BONUS && C.BONUS.kode) || "BATIK BMKG-3M",
    bonus_min_qty: Number(C.BONUS && C.BONUS.minQty) || 10,
    bonus_qty: Number(C.BONUS && C.BONUS.bonusQty) || 1
  };

  /* ---------- PESANAN MANUAL (ADMIN: WA / OFFLINE / EVENT) ---------- */
  let mmBuktiFile = null;
  let mmLastSaved = null;
  const UKURAN_BAJU_LIST = Array.isArray(C.UKURAN_BAJU) && C.UKURAN_BAJU.length
    ? C.UKURAN_BAJU : ["S", "M", "L", "XL", "XXL"];

  function daftarProdukManual() {
    const fallback = Array.isArray(C.PRODUK) ? C.PRODUK : [];
    const base = stokCache.length ? stokCache : fallback;
    return base.map((p) => {
      const fb = fallback.find((x) => String(x.kode || "").toUpperCase() === String(p.kode || "").toUpperCase());
      const tipe = String(p.tipe || (fb && fb.tipe) || "kain").toLowerCase() === "baju" ? "baju" : "kain";
      return {
        kode: p.kode,
        nama: p.nama || p.kode,
        harga: Number(p.harga) || 0,
        stok: (p.stok === null || p.stok === undefined || p.stok === "") ? null : Number(p.stok),
        tipe
      };
    });
  }

  function buildProdOptionsHtml(list, selectedKode) {
    return list.map((p) => {
      const stokInfo = p.stok === null ? "" : (p.stok <= 0 ? " · HABIS" : " · sisa " + p.stok);
      const sel = selectedKode && p.kode === selectedKode ? " selected" : "";
      return '<option value="' + esc(p.kode) + '"' + sel + '>' +
        esc(p.nama) + ' (' + rp(p.harga) + stokInfo + ')</option>';
    }).join("");
  }

  function syncManualRowSize(rowEl) {
    const prodSel = rowEl.querySelector(".mm-prod");
    const list = daftarProdukManual();
    const p = list.find((x) => x.kode === (prodSel ? prodSel.value : ""));
    const isBaju = p && p.tipe === "baju";
    rowEl.classList.toggle("no-size", !isBaju);
  }

  function syncManualDeleteBtns() {
    const rowsEl = document.querySelectorAll("#mmItems .mm-row");
    rowsEl.forEach((el) => {
      const b = el.querySelector(".mm-del");
      if (b) b.disabled = rowsEl.length <= 1;
    });
  }

  function addManualItemRow(kodeDefault, qtyDefault, sizeDefault) {
    const box = $("mmItems");
    if (!box) return;
    const list = daftarProdukManual();
    if (!list.length) return;
    const picked = (kodeDefault && list.some((p) => p.kode === kodeDefault)) ? kodeDefault : list[0].kode;

    const row = document.createElement("div");
    row.className = "mm-row no-size";

    const selProd = document.createElement("select");
    selProd.className = "mm-prod";
    selProd.innerHTML = buildProdOptionsHtml(list, picked);

    const selSize = document.createElement("select");
    selSize.className = "mm-size";
    selSize.setAttribute("aria-label", "Ukuran");
    selSize.innerHTML = UKURAN_BAJU_LIST.map((sz) =>
      '<option value="' + esc(sz) + '"' + (sz === (sizeDefault || "L") ? " selected" : "") + '>' + esc(sz) + '</option>'
    ).join("");

    const inpQty = document.createElement("input");
    inpQty.className = "mm-qty num";
    inpQty.type = "number";
    inpQty.min = "1";
    inpQty.value = String(qtyDefault || 1);
    inpQty.placeholder = "Qty";
    inpQty.setAttribute("aria-label", "Jumlah");

    const btnDel = document.createElement("button");
    btnDel.type = "button";
    btnDel.className = "mm-del";
    btnDel.title = "Hapus baris";
    btnDel.textContent = "×";

    selProd.onchange = () => { syncManualRowSize(row); updateManualSummary(); };
    selSize.onchange = updateManualSummary;
    inpQty.oninput = updateManualSummary;
    btnDel.onclick = () => {
      if (box.querySelectorAll(".mm-row").length <= 1) return;
      row.remove();
      syncManualDeleteBtns();
      updateManualSummary();
    };

    row.append(selProd, selSize, inpQty, btnDel);
    box.appendChild(row);
    syncManualRowSize(row);
    syncManualDeleteBtns();
    updateManualSummary();
  }

  function kumpulItemManual() {
    const items = [];
    document.querySelectorAll("#mmItems .mm-row").forEach((row) => {
      const kode = (row.querySelector(".mm-prod") || {}).value || "";
      const qty = parseInt((row.querySelector(".mm-qty") || {}).value, 10) || 0;
      const isBaju = !row.classList.contains("no-size");
      const ukuran = isBaju ? ((row.querySelector(".mm-size") || {}).value || "L") : "";
      if (kode && qty > 0) items.push({ kode, qty, ukuran });
    });
    return items;
  }

  function updateManualSummary() {
    const list = daftarProdukManual();
    const map = {};
    list.forEach((p) => { map[String(p.kode).toUpperCase()] = p; });
    const items = kumpulItemManual();
    const tglStr = ($("mmTanggal") && $("mmTanggal").value) || todayIso();

    const bKode = String(settingsCache.bonus_kode || "").trim().toUpperCase();
    const bMin = Number(settingsCache.bonus_min_qty) || 0;
    const bQtyRule = Number(settingsCache.bonus_qty) || 0;

    let totalPcs = 0, subtotal = 0, totalBonus = 0;
    const bonusTags = [];
    const butuhPerKode = {};

    items.forEach((it) => {
      const kk = String(it.kode).toUpperCase();
      const master = map[kk];
      if (!master) return;
      totalPcs += it.qty;
      subtotal += master.harga * it.qty;

      let bIt = 0;
      if (bQtyRule > 0 && bMin > 0 && kk === bKode && it.qty >= bMin) {
        bIt += bQtyRule;
        bonusTags.push("+" + bQtyRule + " " + master.nama);
      }

      bonusEventsState.forEach((ev) => {
        if (!ev || ev.aktif === false) return;
        if (String(ev.kode || "").trim().toUpperCase() !== kk) return;
        if (ev.mulai && tglStr < String(ev.mulai)) return;
        if (ev.selesai && tglStr > String(ev.selesai)) return;
        const evMin = Number(ev.min_qty) || 1;
        const evQty = Number(ev.bonus_qty) || 0;
        if (evQty <= 0 || it.qty < evMin) return;

        const hKode = String(ev.hadiah_kode || "").trim().toUpperCase();
        if (!hKode || hKode === kk) {
          bIt += evQty;
          bonusTags.push(ev.label || ("+" + evQty + " bonus"));
        } else {
          totalBonus += evQty;
          const hMaster = map[hKode];
          bonusTags.push("+" + evQty + " " + (ev.hadiah_nama || (hMaster ? hMaster.nama : hKode)));
          if (hMaster) butuhPerKode[hKode] = (butuhPerKode[hKode] || 0) + evQty;
        }
      });

      totalBonus += bIt;
      butuhPerKode[kk] = (butuhPerKode[kk] || 0) + it.qty + bIt;
    });

    const unik = Math.max(0, parseInt(($("mmKodeUnik") && $("mmKodeUnik").value) || "0", 10) || 0);
    if ($("mmSumPcs")) $("mmSumPcs").textContent = String(totalPcs);
    if ($("mmSumSub")) $("mmSumSub").textContent = rp(subtotal);

    const bRow = $("mmSumBonusRow");
    if (bRow) {
      bRow.style.display = totalBonus > 0 ? "flex" : "none";
      if ($("mmSumBonusLbl")) {
        $("mmSumBonusLbl").textContent = "Promo Bonus" + (bonusTags.length ? " (" + bonusTags.slice(0, 2).join(", ") + ")" : "");
      }
      if ($("mmSumBonusVal")) $("mmSumBonusVal").textContent = "+" + totalBonus + " pcs gratis";
    }

    const uRow = $("mmSumUnikRow");
    if (uRow) {
      uRow.style.display = unik > 0 ? "flex" : "none";
      if ($("mmSumUnikVal")) $("mmSumUnikVal").textContent = rp(unik);
    }

    if ($("mmSumTotal")) $("mmSumTotal").textContent = rp(subtotal + unik);

    const warnings = [];
    Object.keys(butuhPerKode).forEach((kk) => {
      const m = map[kk];
      if (m && m.stok !== null && butuhPerKode[kk] > m.stok) {
        warnings.push("Stok " + m.nama + " sisa " + m.stok + " pcs (butuh " + butuhPerKode[kk] + " pcs termasuk bonus).");
      }
    });
    const wEl = $("mmSumWarn");
    if (wEl) {
      wEl.textContent = warnings.join(" ");
      wEl.classList.toggle("show", warnings.length > 0);
    }
  }

  function clearManualBukti() {
    mmBuktiFile = null;
    if ($("mmBukti")) $("mmBukti").value = "";
    if ($("mmBuktiPrev")) $("mmBuktiPrev").classList.remove("show");
    if ($("mmBuktiImg")) $("mmBuktiImg").src = "";
    if ($("mmBuktiName")) $("mmBuktiName").textContent = "";
  }

  function resetManualForm(keepChannelStatus) {
    if ($("mmFormWrap")) $("mmFormWrap").style.display = "";
    if ($("mmSuccessWrap")) $("mmSuccessWrap").style.display = "none";
    if (!keepChannelStatus) {
      if ($("mmChannel")) $("mmChannel").value = "WhatsApp";
      if ($("mmStatus")) $("mmStatus").value = "Bukti Terkirim";
    }
    if ($("mmNama")) $("mmNama").value = "";
    if ($("mmHp")) $("mmHp").value = "";
    if ($("mmTanggal")) $("mmTanggal").value = todayIso();
    if ($("mmBank")) $("mmBank").value = "";
    if ($("mmNamaTf")) $("mmNamaTf").value = "";
    if ($("mmAlamat")) $("mmAlamat").value = "";
    if ($("mmKota")) $("mmKota").value = "";
    if ($("mmMetode")) $("mmMetode").value = ($("mmChannel") && $("mmChannel").value === "WhatsApp") ? "Kurir" : "Offline";
    if ($("mmKodeUnik")) $("mmKodeUnik").value = "0";
    if ($("mmResi")) $("mmResi").value = "";
    if ($("mmKurir")) $("mmKurir").value = "";
    if ($("mmCatatan")) $("mmCatatan").value = "";
    if ($("mmOptDetails")) $("mmOptDetails").open = false;
    clearManualBukti();
    const err = $("mmErr");
    if (err) { err.style.display = "none"; err.textContent = ""; }
    if ($("mmItems")) {
      $("mmItems").innerHTML = "";
      addManualItemRow("", 1, "L");
    }
    updateManualSummary();
  }

  function bukaManualModal() {
    if (!$("manualModal")) return;
    closeMobileDrawer();
    resetManualForm(false);
    $("manualModal").classList.add("on");
    setTimeout(() => { if ($("mmNama")) $("mmNama").focus(); }, 60);
  }

  function tutupManualModal() {
    if ($("manualModal")) $("manualModal").classList.remove("on");
  }

  function normalisasiWaBuyer(raw) {
    let wa = String(raw || "").replace(/[^0-9]/g, "");
    if (!wa) return "";
    if (wa.startsWith("0")) wa = "62" + wa.slice(1);
    else if (wa.startsWith("8")) wa = "62" + wa;
    if (wa.length < 9) return "";
    return wa;
  }

  function buildBuyerWaUrl(order) {
    if (!order || !order.no) return "";
    const wa = normalisasiWaBuyer(order.hp);
    if (!wa) return "";
    const invUrl = buildInvoiceUrl(order.no);
    const lines = [
      "Halo " + (order.nama || "Pelanggan") + ", terima kasih sudah memesan di Toko Souvenir DWP BMKG 🙏",
      "",
      "No. Pesanan: *" + order.no + "*"
    ];
    if (order.channel) lines.push("Channel: " + order.channel);
    const detailTxt = order.detail || order.ukuran || "";
    if (detailTxt) {
      lines.push("Pesanan: " + detailTxt + (order.bonus ? " (Total bonus: +" + order.bonus + " pcs)" : ""));
    }
    lines.push("Total Bayar: *" + rp(order.total) + "*");
    if (order.status) lines.push("Status: *" + order.status + "*");
    if (order.resi) {
      lines.push("Resi: *" + order.resi + "*" + (order.kurir ? " (" + order.kurir + ")" : ""));
    }
    lines.push("", "Lihat & cetak invoice resmi (PDF):", invUrl);
    return "https://wa.me/" + wa + "?text=" + encodeURIComponent(lines.join("\n"));
  }

  function syncModalBuyerWa() {
    const btn = $("btnModalWa");
    if (!btn) return;
    if (!aktif) { btn.style.display = "none"; return; }
    const url = buildBuyerWaUrl({
      no: aktif.no,
      nama: aktif.nama,
      hp: aktif.hp,
      channel: aktif.channel,
      detail: aktif.detail || aktif.ukuran,
      bonus: Number(aktif.bonus) || 0,
      total: aktif.total,
      status: aktif.status,
      resi: ($("mResi") ? $("mResi").value.trim() : "") || aktif.resi || "",
      kurir: ($("mKurir") ? $("mKurir").value.trim() : "") || aktif.kurir || ""
    });
    if (url) {
      btn.href = url;
      btn.style.display = "inline-flex";
    } else {
      btn.style.display = "none";
    }
  }

  function buildInvoiceUrl(no) {
    const cleanNo = String(no || "").trim().toUpperCase();
    try {
      return new URL("invoice.html?no=" + encodeURIComponent(cleanNo), window.location.href).href;
    } catch (e) {
      return window.location.origin + "/invoice.html?no=" + encodeURIComponent(cleanNo);
    }
  }

  function saveAdminInvMeta(r) {
    if (!r || !r.no) return;
    try {
      sessionStorage.setItem("batik_inv_meta_" + String(r.no).trim().toUpperCase(), JSON.stringify({
        hp: r.hp || "",
        bank_tf: r.bank_tf || "",
        nama_tf: r.nama_tf || "",
        metode: r.metode || "",
        catatan: r.catatan || ""
      }));
    } catch (e) {}
  }

  let selectedInvNo = "";
  function invStampClass(status) {
    const s = String(status || "");
    if (s === "Batal") return { cls: "cancel", txt: "DIBATALKAN" };
    if (s.indexOf("Menunggu") === 0) return { cls: "wait", txt: "MENUNGGU PEMBAYARAN" };
    if (s === "Selesai") return { cls: "paid", txt: "LUNAS · SELESAI" };
    if (s === "Dikirim") return { cls: "ship", txt: "LUNAS · DIKIRIM" };
    if (s.indexOf("Packing") >= 0) return { cls: "ship", txt: "LUNAS · DIPROSES" };
    return { cls: "paid", txt: "LUNAS" };
  }

  function filteredInvoiceRows() {
    const q = (($("invSearch") && $("invSearch").value) || "").trim().toLowerCase();
    const st = ($("invFilterStatus") && $("invFilterStatus").value) || "";
    const ch = ($("invFilterChannel") && $("invFilterChannel").value) || "";
    return rows.filter((r) => {
      if (st === "lunas" && STATUS_LUNAS.indexOf(r.status) < 0) return false;
      else if (st && st !== "lunas" && r.status !== st) return false;
      if (ch && r.channel !== ch) return false;
      if (!q) return true;
      return (r.no + " " + r.nama + " " + r.hp + " " + r.kota + " " + r.channel + " " + r.detail).toLowerCase().indexOf(q) >= 0;
    });
  }

  function renderInvoicePreview(r) {
    const body = $("invPreviewBody");
    const acts = $("invPvActs");
    const hint = $("invPvHint");
    if (!body) return;
    if (!r) {
      if (acts) acts.style.display = "none";
      if (hint) hint.textContent = "Pilih pesanan di sebelah kiri untuk melihat & mencetak invoice berlogo DWP BMKG";
      body.innerHTML = '<div class="empty" style="padding:44px 20px;background:#f7f9f8;border-radius:16px">Belum ada pesanan yang dipilih.</div>';
      return;
    }

    selectedInvNo = r.no;
    saveAdminInvMeta(r);
    const invUrl = buildInvoiceUrl(r.no);
    const st = invStampClass(r.status);
    if (acts) acts.style.display = "flex";
    if (hint) hint.textContent = "INV/" + r.no + " · Siap cetak A4/PDF atau kirim link ke pembeli";
    if ($("btnInvOpenPrint")) $("btnInvOpenPrint").href = invUrl;

    const waBtn = $("btnInvWa");
    if (waBtn) {
      const waUrl = buildBuyerWaUrl(r);
      if (waUrl) {
        waBtn.href = waUrl;
        waBtn.style.display = "inline-flex";
      } else {
        waBtn.style.display = "none";
      }
    }

    body.innerHTML =
      '<div class="inv-pv-paper">' +
        '<div class="inv-pv-head">' +
          '<div class="inv-pv-brand">' +
            '<img src="assets/logo.png" alt="Logo DWP BMKG">' +
            '<div><h3>Toko Souvenir DWP BMKG</h3><div class="mut">Dharma Wanita Persatuan BMKG</div></div>' +
          '</div>' +
          '<div class="inv-pv-meta">' +
            '<div class="inv-pv-title">INVOICE</div>' +
            '<div class="mono" style="font-size:11.5px;font-weight:700;color:var(--brand-d)">INV/' + esc(r.no) + '</div>' +
            '<div class="mut" style="font-size:11px">' + esc(r.waktu || "-") + '</div>' +
            '<span class="inv-stamp ' + st.cls + '">' + st.txt + '</span>' +
          '</div>' +
        '</div>' +
        '<div class="inv-pv-grid">' +
          '<div class="inv-pv-box">' +
            '<div class="lbl">Ditagihkan Kepada</div>' +
            '<div style="font-weight:700;font-size:13.5px;color:var(--ink)">' + esc(r.nama) + '</div>' +
            '<div class="mut">' + esc(r.alamat || r.kota || "-") + '</div>' +
            (r.hp ? '<div class="mut num">' + esc(r.hp) + '</div>' : '') +
          '</div>' +
          '<div class="inv-pv-box">' +
            '<div class="lbl">Info Transaksi</div>' +
            '<div>Channel: <b>' + esc(r.channel || "Web") + '</b></div>' +
            '<div>Status: <b>' + esc(r.status || "-") + '</b></div>' +
            (r.bank_tf ? '<div>Bayar: <b>' + esc(r.bank_tf) + '</b></div>' : '') +
            (r.resi ? '<div>Resi: <b class="mono">' + esc(r.resi) + '</b>' + (r.kurir ? ' (' + esc(r.kurir) + ')' : '') + '</div>' : '') +
          '</div>' +
        '</div>' +
        '<table style="margin-top:8px">' +
          '<thead><tr><th>Produk</th><th style="text-align:center;width:76px">Qty</th><th style="text-align:right;width:100px">Bonus</th></tr></thead>' +
          '<tbody><tr>' +
            '<td><b>' + esc(r.detail || r.ukuran || "-") + '</b></td>' +
            '<td style="text-align:center" class="num"><b>' + (r.pcs || 0) + ' pcs</b></td>' +
            '<td style="text-align:right" class="num">' + (r.bonus ? '<span class="bns-tag">+' + r.bonus + ' pcs</span>' : '—') + '</td>' +
          '</tr></tbody>' +
        '</table>' +
        (r.kode_unik ? '<div style="text-align:right;font-size:12px;color:var(--mut);margin-top:8px" class="num">Subtotal: ' + rp(r.subtotal) + ' · Kode Unik: ' + rp(r.kode_unik) + '</div>' : '') +
        '<div class="inv-pv-tot"><span>Total Bayar</span><span class="num">' + rp(r.total) + '</span></div>' +
      '</div>';
  }

  function renderInvoiceList() {
    const box = $("invList");
    if (!box) return;
    const list = filteredInvoiceRows();
    if ($("invCount")) $("invCount").textContent = list.length + " pesanan";
    if (!list.length) {
      box.innerHTML = '<div class="mut" style="text-align:center;padding:24px">Tidak ada pesanan yang cocok.</div>';
      renderInvoicePreview(null);
      return;
    }
    let activeRow = list.find((x) => x.no === selectedInvNo) || list[0];
    box.innerHTML = "";
    list.forEach((r) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "inv-row" + (activeRow && r.no === activeRow.no ? " active" : "");
      btn.innerHTML =
        '<div style="min-width:0">' +
          '<div class="ir-no">' + esc(r.no) + '</div>' +
          '<div class="ir-nama">' + esc(r.nama) + '</div>' +
          '<div class="ir-sub">' + esc(r.channel || "Web") + ' · ' + esc(r.status) + '</div>' +
        '</div>' +
        '<div class="ir-tot">' + rp(r.total) + '</div>';
      btn.onclick = () => {
        selectedInvNo = r.no;
        box.querySelectorAll(".inv-row").forEach((el) => el.classList.remove("active"));
        btn.classList.add("active");
        renderInvoicePreview(r);
      };
      box.appendChild(btn);
    });
    renderInvoicePreview(activeRow);
  }

  if ($("invSearch")) $("invSearch").oninput = renderInvoiceList;
  if ($("invFilterStatus")) $("invFilterStatus").onchange = renderInvoiceList;
  if ($("invFilterChannel")) $("invFilterChannel").onchange = renderInvoiceList;
  if ($("btnInvCopyLink")) $("btnInvCopyLink").onclick = async () => {
    if (!selectedInvNo) return;
    const url = buildInvoiceUrl(selectedInvNo);
    try {
      await navigator.clipboard.writeText(url);
      toast("Link invoice disalin ✓", "good");
    } catch (e) {
      toast("Link: " + url, "");
    }
  };

  function buildManualWaUrl(hpRaw, out, nama) {
    return buildBuyerWaUrl({
      no: out.no_pesanan,
      nama: nama,
      hp: hpRaw,
      channel: out.channel,
      detail: out.detail,
      bonus: out.total_bonus || 0,
      total: out.total,
      status: out.status
    });
  }

  async function simpanManualOrder() {
    const err = $("mmErr");
    const showErr = (m) => {
      if (err) { err.textContent = m; err.style.display = "block"; }
      toast(m, "bad");
    };
    if (err) { err.style.display = "none"; err.textContent = ""; }

    const channel = ($("mmChannel") && $("mmChannel").value) || "WhatsApp";
    const status = ($("mmStatus") && $("mmStatus").value) || "Bukti Terkirim";
    const nama = ($("mmNama") && $("mmNama").value.trim()) || "";
    const items = kumpulItemManual();

    if (nama.length < 2) { showErr("Nama pemesan wajib diisi."); if ($("mmNama")) $("mmNama").focus(); return; }
    if (!items.length) { showErr("Pilih minimal 1 produk dengan jumlah minimal 1."); return; }

    const btn = $("mmSave");
    btn.disabled = true; btn.textContent = "Menyimpan…";
    try {
      const payload = {
        aksi: "addManualOrder",
        channel,
        status,
        nama,
        items,
        hp: ($("mmHp") && $("mmHp").value.trim()) || "",
        tanggal: ($("mmTanggal") && $("mmTanggal").value) || todayIso(),
        bank_transfer: ($("mmBank") && $("mmBank").value.trim()) || "",
        nama_transfer: ($("mmNamaTf") && $("mmNamaTf").value.trim()) || "",
        alamat: ($("mmAlamat") && $("mmAlamat").value.trim()) || "",
        kota: ($("mmKota") && $("mmKota").value.trim()) || "",
        metode_kirim: ($("mmMetode") && $("mmMetode").value) || (channel === "WhatsApp" ? "Kurir" : "Offline"),
        kode_unik: Math.max(0, parseInt(($("mmKodeUnik") && $("mmKodeUnik").value) || "0", 10) || 0),
        resi: ($("mmResi") && $("mmResi").value.trim()) || "",
        kurir: ($("mmKurir") && $("mmKurir").value.trim()) || "",
        catatan: ($("mmCatatan") && $("mmCatatan").value.trim()) || ""
      };

      if (mmBuktiFile) {
        btn.textContent = "Mengompres bukti…";
        const imgData = await kompresGambar(mmBuktiFile);
        payload.nama_file = imgData.nama_file;
        payload.thumb_data = imgData.thumb_data;
        payload.chunks = imgData.chunks;
        btn.textContent = "Menyimpan…";
      }

      const out = await api(payload);
      mmLastSaved = out;

      // Tandai sudah dilihat agar admin tidak dapat pop-up notif untuk pesanan yg baru diinput sendiri
      try {
        const seen = loadSeenMap() || {};
        seen[out.no_pesanan] = { status: out.status, ada_bukti: !!out.ada_bukti };
        saveSeenMap(seen);
      } catch (e) {}

      // Tampilkan konfirmasi sukses
      $("mmOkNo").textContent = out.no_pesanan;
      $("mmOkMeta").innerHTML =
        esc(out.channel) + " · <b>" + esc(out.status) + "</b> · " + rp(out.total) +
        (out.total_bonus ? ' <span class="bns-tag">+' + out.total_bonus + ' bonus</span>' : "");

      const waUrl = buildManualWaUrl(payload.hp, out, nama);
      saveAdminInvMeta({
        no: out.no_pesanan,
        hp: payload.hp,
        bank_tf: payload.bank_transfer,
        nama_tf: payload.nama_transfer,
        metode: payload.metode_kirim,
        catatan: payload.catatan
      });
      if ($("mmInvoiceBtn")) $("mmInvoiceBtn").href = buildInvoiceUrl(out.no_pesanan);
      const waBtn = $("mmWaLink");
      if (waBtn) {
        if (waUrl) { waBtn.href = waUrl; waBtn.style.display = "inline-flex"; }
        else { waBtn.style.display = "none"; }
      }

      $("mmFormWrap").style.display = "none";
      $("mmSuccessWrap").style.display = "block";
      toast("Pesanan manual " + out.no_pesanan + " tersimpan ✓", "good");

      await load();
    } catch (e) {
      showErr(e.message || "Gagal menyimpan pesanan manual.");
    } finally {
      btn.disabled = false; btn.textContent = "Simpan Pesanan";
    }
  }

  if ($("btnAddManual")) $("btnAddManual").onclick = bukaManualModal;
  if ($("mmClose")) $("mmClose").onclick = tutupManualModal;
  if ($("mmCancel")) $("mmCancel").onclick = tutupManualModal;
  if ($("mmDone")) $("mmDone").onclick = tutupManualModal;
  if ($("manualModal")) $("manualModal").onclick = (e) => { if (e.target.id === "manualModal") tutupManualModal(); };
  if ($("mmAddRow")) $("mmAddRow").onclick = () => addManualItemRow("", 1, "L");
  if ($("mmChannel")) $("mmChannel").onchange = () => {
    if ($("mmMetode")) $("mmMetode").value = $("mmChannel").value === "WhatsApp" ? "Kurir" : "Offline";
  };
  if ($("mmTanggal")) $("mmTanggal").onchange = updateManualSummary;
  if ($("mmKodeUnik")) $("mmKodeUnik").oninput = updateManualSummary;
  if ($("mmSave")) $("mmSave").onclick = simpanManualOrder;
  if ($("mmAddAnother")) $("mmAddAnother").onclick = () => {
    resetManualForm(true);
    setTimeout(() => { if ($("mmNama")) $("mmNama").focus(); }, 60);
  };
  if ($("mmCopyNo")) $("mmCopyNo").onclick = async () => {
    const no = (mmLastSaved && mmLastSaved.no_pesanan) || ($("mmOkNo") && $("mmOkNo").textContent) || "";
    if (!no) return;
    try {
      await navigator.clipboard.writeText(no);
      toast("No. pesanan disalin: " + no, "good");
    } catch (e) {
      toast("No. pesanan: " + no, "");
    }
  };
  if ($("mmBukti")) $("mmBukti").onchange = (e) => {
    const f = e.target.files && e.target.files[0];
    if (!f) { clearManualBukti(); return; }
    mmBuktiFile = f;
    if ($("mmBuktiName")) $("mmBuktiName").textContent = f.name;
    const fr = new FileReader();
    fr.onload = () => {
      if ($("mmBuktiImg")) $("mmBuktiImg").src = fr.result;
      if ($("mmBuktiPrev")) $("mmBuktiPrev").classList.add("show");
    };
    fr.readAsDataURL(f);
  };
  if ($("mmBuktiClear")) $("mmBuktiClear").onclick = clearManualBukti;

  const POLL_MS_VISIBLE = 20000;
  const POLL_MS_HIDDEN = 40000;
  const BASE_TITLE = document.title;
  let pollTimer = null;
  let isPolling = false;
  let notifQueue = [];
  let currentNotifOrder = null;
  let initialPopupShown = false;

  function seenStoreKey() {
    return "batik_seen_orders_" + btoa(unescape(encodeURIComponent(getWebAppUrl().slice(-24)))).replace(/=+$/, "");
  }

  function loadSeenMap() {
    try {
      const raw = localStorage.getItem(seenStoreKey());
      if (raw) return JSON.parse(raw);
    } catch (e) {}
    return null;
  }

  function saveSeenMap(map) {
    try { localStorage.setItem(seenStoreKey(), JSON.stringify(map)); } catch (e) {}
  }

  function buildSeenMap(list) {
    const map = {};
    list.forEach((r) => {
      if (r && r.no) map[r.no] = { status: r.status || "", ada_bukti: !!r.ada_bukti };
    });
    return map;
  }

  function pendingOrdersList() {
    // Prioritaskan "Bukti Terkirim" di atas agar admin segera cek foto bukti
    return rows
      .filter((r) => r.status === "Bukti Terkirim" || r.status === "Menunggu Pembayaran")
      .sort((a, b) => {
        const pa = a.status === "Bukti Terkirim" ? 0 : 1;
        const pb = b.status === "Bukti Terkirim" ? 0 : 1;
        return pa - pb;
      });
  }

  function updateNotifBell() {
    const badge = $("notifBadge");
    const n = pendingOrdersList().length;
    if (badge) {
      badge.textContent = n > 99 ? "99+" : String(n);
      badge.classList.toggle("on", n > 0);
    }
    document.title = n > 0 ? "(" + n + ") " + BASE_TITLE : BASE_TITLE;
  }

  function playNotifSound() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      const now = ctx.currentTime;
      // Nada lembut 3-ketuk mirip notifikasi modern
      [[784, 0, 0.16], [1046.5, 0.11, 0.22], [1318.5, 0.22, 0.28]].forEach(([freq, offset, dur]) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, now + offset);
        gain.gain.setValueAtTime(0.075, now + offset);
        gain.gain.exponentialRampToValueAtTime(0.001, now + offset + dur);
        osc.connect(gain); gain.connect(ctx.destination);
        osc.start(now + offset);
        osc.stop(now + offset + dur + 0.02);
      });
    } catch (e) {}
  }

  function updateOsNotifBtn() {
    const btn = $("nopEnableOs");
    if (!btn) return;
    if (typeof window.Notification !== "undefined" && Notification.permission === "default") {
      btn.style.display = "";
    } else {
      btn.style.display = "none";
    }
  }

  function fireOsNotification(order, headingLabel) {
    try {
      if (typeof window.Notification === "undefined" || Notification.permission !== "granted") return;
      const body = order.nama + " · " + (order.detail || order.ukuran) + " (" + rp(order.total) + ")" +
        (order.ada_bukti ? " — Foto bukti siap dicek!" : "");
      const n = new Notification(headingLabel || "Pesanan Baru — Batik BMKG", {
        body: body,
        icon: "assets/logo.png",
        tag: "batik-order-" + order.no,
        requireInteraction: true
      });
      n.onclick = () => {
        try { window.focus(); } catch (e) {}
        const latest = rows.find((r) => r.no === order.no) || order;
        bukaModal(latest);
        n.close();
      };
    } catch (e) {}
  }

  function showNewOrderPopup(order, headingLabel) {
    const pop = $("newOrderPopup");
    if (!pop || !order) return;
    currentNotifOrder = order;
    const lk = lokasiPesanan(order);
    const buktiTag = order.ada_bukti
      ? '<span class="pill-badge ok">Foto bukti siap dicek</span>'
      : '<span class="pill-badge off">Belum upload bukti</span>';
    const bnsTag = order.bonus ? ' <span class="bns-tag">+' + order.bonus + ' bonus</span>' : "";
    $("nopHeading").textContent = headingLabel || "Pesanan Baru Masuk!";
    const qLen = notifQueue.length;
    $("nopCount").textContent = order.waktu ? String(order.waktu).slice(-8) : "baru saja";
    const qt = $("nopQueueTxt");
    if (qt) {
      qt.textContent = qLen > 1 ? ("1 dari " + qLen + " pesanan menunggu") : ("Channel: " + (order.channel || "Web"));
    }
    $("nopBody").innerHTML =
      '<b>No. Order</b><span class="mono" style="font-weight:700">' + esc(order.no) + '</span>' +
      '<b>Pemesan</b><span><b>' + esc(order.nama) + '</b>' + (order.hp ? ' · <span class="num">' + esc(order.hp) + '</span>' : '') + '</span>' +
      '<b>Produk</b><span>' + esc(order.detail || order.ukuran) + ' (' + order.pcs + ' pcs' + bnsTag + ')</span>' +
      '<b>Total</b><span class="np-tot">' + rp(order.total) + (order.bank_tf ? ' <small style="color:rgba(255,255,255,.6);font-weight:500">· ' + esc(order.bank_tf) + '</small>' : '') + '</span>' +
      '<b>Lokasi</b><span>' + esc(lk.kota || order.alamat || "-") + '</span>' +
      '<b>Bukti</b><span>' + buktiTag + '</span>';

    const btnNext = $("nopNext");
    if (btnNext) btnNext.style.display = qLen > 1 ? "" : "none";
    updateOsNotifBtn();

    // Trigger ulang animasi drop ala iOS setiap ganti kartu
    pop.classList.remove("show-anim");
    pop.classList.add("on");
    void pop.offsetWidth;
    pop.classList.add("show-anim");
  }

  function detectNewOrders(newList, isInitialLoad) {
    const prev = loadSeenMap();
    const curMap = buildSeenMap(newList);
    saveSeenMap(curMap);

    const fresh = [];
    if (prev) {
      newList.forEach((r) => {
        if (!r || !r.no) return;
        const old = prev[r.no];
        if (!old && (r.status === "Menunggu Pembayaran" || r.status === "Bukti Terkirim")) {
          fresh.push({ order: r, label: r.ada_bukti ? "Pesanan + Bukti Baru!" : "Pesanan Baru Masuk!" });
        } else if (old && !old.ada_bukti && r.ada_bukti) {
          fresh.push({ order: r, label: "Bukti Bayar Baru Masuk!" });
        }
      });
    }

    if (fresh.length) {
      fresh.forEach((item) => {
        if (!notifQueue.some((q) => q.order.no === item.order.no && q.label === item.label)) {
          notifQueue.push(item);
        }
      });
      playNotifSound();
      fireOsNotification(fresh[0].order, fresh[0].label);
      showNewOrderPopup(notifQueue[0].order, notifQueue[0].label);
      return;
    }

    // Saat admin BARU buka halaman & sudah ada pesanan menunggu (jangan cuma badge doang!)
    if (isInitialLoad && !initialPopupShown) {
      const pend = newList
        .filter((r) => r.status === "Bukti Terkirim" || r.status === "Menunggu Pembayaran")
        .sort((a, b) => (a.status === "Bukti Terkirim" ? 0 : 1) - (b.status === "Bukti Terkirim" ? 0 : 1));
      if (pend.length) {
        initialPopupShown = true;
        notifQueue = pend.map((r) => ({
          order: r,
          label: r.status === "Bukti Terkirim" ? "Perlu Cek Bukti Bayar" : "Pesanan Menunggu Pembayaran"
        }));
        showNewOrderPopup(notifQueue[0].order, notifQueue[0].label);
      }
    }
  }

  function dismissNotifCurrent() {
    if (notifQueue.length) notifQueue.shift();
    if (notifQueue.length) {
      showNewOrderPopup(notifQueue[0].order, notifQueue[0].label);
    } else {
      const pop = $("newOrderPopup");
      if (pop) { pop.classList.remove("on"); pop.classList.remove("show-anim"); }
      currentNotifOrder = null;
    }
  }

  if ($("nopEnableOs")) $("nopEnableOs").onclick = async () => {
    try {
      if (typeof window.Notification === "undefined") {
        toast("Browser ini tidak mendukung notifikasi layar.", "bad");
        return;
      }
      const res = await Notification.requestPermission();
      updateOsNotifBtn();
      if (res === "granted") {
        toast("Notifikasi layar aktif! Pesanan baru tetap muncul saat beda tab.", "good");
      } else {
        toast("Izin notifikasi layar ditolak.", "bad");
      }
    } catch (e) {}
  };

  if ($("nopClose")) $("nopClose").onclick = () => {
    notifQueue = [];
    currentNotifOrder = null;
    const pop = $("newOrderPopup");
    if (pop) { pop.classList.remove("on"); pop.classList.remove("show-anim"); }
  };
  if ($("nopDismiss")) $("nopDismiss").onclick = dismissNotifCurrent;
  if ($("nopNext")) $("nopNext").onclick = dismissNotifCurrent;
  if ($("nopProcess")) $("nopProcess").onclick = () => {
    const target = currentNotifOrder;
    dismissNotifCurrent();
    if (target) {
      const latest = rows.find((r) => r.no === target.no) || target;
      bukaModal(latest);
    }
  };
  if ($("btnNotif")) $("btnNotif").onclick = () => {
    const pend = pendingOrdersList();
    if (!pend.length) {
      toast("Semua pesanan sudah diproses ✓", "good");
      return;
    }
    notifQueue = pend.map((r) => ({
      order: r,
      label: r.status === "Bukti Terkirim" ? "Perlu Cek Bukti Bayar" : "Menunggu Pembayaran"
    }));
    showNewOrderPopup(notifQueue[0].order, notifQueue[0].label);
  };

  // Swipe ke atas untuk tutup banner ala iOS di layar HP
  (function bindSwipeDismiss() {
    const pop = $("newOrderPopup");
    if (!pop) return;
    let sy = 0;
    pop.addEventListener("touchstart", (e) => { if (e.touches && e.touches[0]) sy = e.touches[0].clientY; }, { passive: true });
    pop.addEventListener("touchend", (e) => {
      if (e.changedTouches && e.changedTouches[0] && (sy - e.changedTouches[0].clientY) > 42) {
        dismissNotifCurrent();
      }
    }, { passive: true });
  })();

  function stopPolling() {
    if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
  }

  function scheduleNextPoll() {
    stopPolling();
    if (!getToken() || cekKonfigurasi()) return;
    pollTimer = setTimeout(pollOrdersSilent, document.hidden ? POLL_MS_HIDDEN : POLL_MS_VISIBLE);
  }

  async function pollOrdersSilent() {
    if (isPolling || cekKonfigurasi() || !getToken()) { scheduleNextPoll(); return; }
    isPolling = true;
    try {
      const out = await api({ aksi: "list" });
      const newList = out.pesanan || [];
      detectNewOrders(newList, false);
      rows = newList;
      setConnStatus(true, "Terhubung");
      updateNotifBell();
      if (activeView === "dash") {
        renderTabs();
        render();
        renderDashboard();
        placeOrdersCard();
      } else if (activeView === "orders") {
        renderTabs();
        render();
      } else if (activeView === "invoice") {
        renderInvoiceList();
      }
    } catch (e) {
      // diam saja saat polling background gagal sementara
    } finally {
      isPolling = false;
      scheduleNextPoll();
    }
  }

  function startPolling() {
    scheduleNextPoll();
  }
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && getToken() && !cekKonfigurasi()) {
      stopPolling();
      pollOrdersSilent();
    }
  });

  async function load() {
    updateBanner();
    if (cekKonfigurasi()) return;
    try {
      const [listOut, setOut] = await Promise.all([
        api({ aksi: "list" }),
        api({ aksi: "getSettingsAdmin" }).catch(() => ({}))
      ]);
      const newList = listOut.pesanan || [];
      detectNewOrders(newList, true);
      rows = newList;
      if (setOut.link_sheet) setSheetUrl(setOut.link_sheet);
      if (setOut.bonus_kode) settingsCache.bonus_kode = String(setOut.bonus_kode).trim();
      if (setOut.bonus_min_qty !== undefined && setOut.bonus_min_qty !== "") settingsCache.bonus_min_qty = Number(setOut.bonus_min_qty) || 0;
      if (setOut.bonus_qty !== undefined && setOut.bonus_qty !== "") settingsCache.bonus_qty = Number(setOut.bonus_qty) || 0;
      if (setOut.bonus_events_json) {
        try {
          const arrEv = JSON.parse(String(setOut.bonus_events_json));
          if (Array.isArray(arrEv)) {
            bonusEventsState = arrEv;
            localStorage.setItem(EVENT_KEY, JSON.stringify(arrEv));
          }
        } catch (e) {}
      }
      setConnStatus(true, "Terhubung");
      updateNotifBell();
      renderTabs();
      render();
      renderDashboard();
      if (activeView === "invoice") renderInvoiceList();
      muatStokDanRiwayat();
    } catch (e) {
      setConnStatus(false, "Gagal terhubung");
      toast(e.message || "Gagal memuat data", "bad");
    }
  }

  $("btnRefresh").onclick = () => {
    if (activeView === "foto") renderFotoProduk();
    else if (activeView === "banner") muatBannerEditor();
    else if (activeView === "invoice") load();
    else if (activeView === "sheet") renderSheetEmbed(true);
    else if (activeView === "set") muatPengaturan();
    else load();
  };

  if ($("btnClearProdFilter")) $("btnClearProdFilter").onclick = () => {
    activeProdFilter = "";
    activeBonusOnly = false;
    if ($("cardBonus")) $("cardBonus").classList.remove("active");
    curPage = 1;
    renderChartActive();
    placeOrdersCard();
    render();
  };
  if ($("cardBonus")) $("cardBonus").onclick = () => {
    activeBonusOnly = !activeBonusOnly;
    if (activeBonusOnly) activeProdFilter = "";
    $("cardBonus").classList.toggle("active", activeBonusOnly);
    curPage = 1;
    renderChartActive();
    placeOrdersCard();
    renderTabs();
    render();
    if (activeBonusOnly && $("ordersCard")) {
      $("ordersCard").scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };
  $("q").oninput = () => { curPage = 1; render(); };
  $("filter").onchange = () => { curPage = 1; renderTabs(); render(); };
  if ($("filterChannel")) $("filterChannel").onchange = () => { curPage = 1; render(); };
  if ($("perPage")) $("perPage").onchange = () => {
    perPage = parseInt($("perPage").value, 10);
    if (isNaN(perPage)) perPage = 10;
    curPage = 1;
    render();
  };

  /* ---------- login & logout ---------- */
  function masukAdmin() {
    $("lockView").style.display = "none";
    $("appView").classList.add("on");
    updateBanner();
    if (cekKonfigurasi()) {
      showView("set");
      muatPengaturan();
    } else {
      showView("dash");
      load();
      startPolling();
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

  $("btnLogout").onclick = () => {
    stopPolling();
    notifQueue = [];
    currentNotifOrder = null;
    initialPopupShown = false;
    document.title = BASE_TITLE;
    const pop = $("newOrderPopup");
    if (pop) { pop.classList.remove("on"); pop.classList.remove("show-anim"); }
    localStorage.removeItem(TOKEN_KEY);
    // Otomatis arahkan kembali ke halaman pemesanan
    window.location.href = "index.html#pesan";
  };

  /* ---------- init ---------- */
  const tk = getToken();
  if (tk && tk === (C.ADMIN_TOKEN || "")) {
    masukAdmin();
  } else {
    localStorage.removeItem(TOKEN_KEY);
    $("lockView").style.display = "grid";
  }
})();
