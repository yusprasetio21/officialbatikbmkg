/* =========================================================
   OFFICIAL BATIK BMKG — app.js (vanilla JS, tanpa framework)
   100% terhubung ke Google Sheet lewat Apps Script (tanpa Drive / Cloudflare!)
   - Sinkron produk, harga, stok real-time & foto dari tab ProdukStok
   - Promo bonus otomatis (mis. beli >= 10 pcs BATIK BMKG-3M -> +1 gratis)
   - Kompresi foto bukti bayar di browser (thumbnail CellImage + versi tajam chunk)
   ========================================================= */
(function () {
  "use strict";
  const C = window.CONFIG || {};
  const $ = (id) => document.getElementById(id);
  const rp = (n) => "Rp " + Number(n || 0).toLocaleString("id-ID");

  const URL_KEY = "batik_webapp_url";
  function getWebAppUrl() {
    const cfg = String(C.WEB_APP_URL || "").trim();
    if (cfg && cfg.indexOf("GANTI_DENGAN_URL") === -1) return cfg;
    return String(localStorage.getItem(URL_KEY) || "").trim();
  }

  /* ---------- 1. Katalog produk & aturan bonus ---------- */
  const PRODUK = Array.isArray(C.PRODUK) ? C.PRODUK.map((p) => Object.assign({}, p)) : [];
  const BONUS = Object.assign({ kode: "BATIK BMKG-3M", minQty: 10, bonusQty: 1 }, C.BONUS || {});
  const EVENT_KEY = "batik_bonus_events";
  let BONUS_EVENTS = [];
  try {
    const rawEv = localStorage.getItem(EVENT_KEY);
    if (rawEv) {
      const parsedEv = JSON.parse(rawEv);
      if (Array.isArray(parsedEv)) BONUS_EVENTS = parsedEv;
    }
  } catch (e) {}

  const UKURAN_BAJU = Array.isArray(C.UKURAN_BAJU) && C.UKURAN_BAJU.length
    ? C.UKURAN_BAJU
    : ["S", "M", "L", "XL", "XXL"];

  function todayIsoLocal() {
    const d = new Date();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return d.getFullYear() + "-" + m + "-" + day;
  }

  function formatTglShort(iso) {
    if (!iso || String(iso).length < 10) return "";
    const p = String(iso).slice(0, 10).split("-");
    const b = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
    return parseInt(p[2], 10) + " " + (b[parseInt(p[1], 10) - 1] || p[1]);
  }

  function produkByKode(kode) {
    const k = String(kode || "").toUpperCase();
    return PRODUK.find((p) => String(p.kode || "").toUpperCase() === k) || null;
  }
  function isBaju(p) { return !!p && String(p.tipe || "").toLowerCase() === "baju"; }
  function isUnlimited(p) { return !p || p.stok === null || p.stok === undefined || p.stok === ""; }

  function activeEventsForKode(kode) {
    const k = String(kode || "").toUpperCase();
    const today = todayIsoLocal();
    return BONUS_EVENTS.filter((ev) => {
      if (!ev || ev.aktif === false) return false;
      if (String(ev.kode || "").toUpperCase() !== k) return false;
      if (ev.mulai && today < ev.mulai) return false;
      if (ev.selesai && today > ev.selesai) return false;
      return true;
    });
  }

  function hitungPromoItem(kode, qty) {
    const k = String(kode || "").toUpperCase();
    let sameBonus = 0;
    let giftBonus = 0;
    const giftLabels = [];

    if (BONUS.bonusQty && BONUS.minQty && BONUS.kode) {
      if (k === String(BONUS.kode).toUpperCase() && qty >= Number(BONUS.minQty)) {
        sameBonus += Number(BONUS.bonusQty) || 0;
      }
    }

    activeEventsForKode(k).forEach((ev) => {
      const minQ = Number(ev.min_qty) || 1;
      const bQ = Number(ev.bonus_qty) || 0;
      if (bQ <= 0 || qty < minQ) return;
      const hKode = String(ev.hadiah_kode || "").toUpperCase();
      if (!hKode || hKode === k) {
        sameBonus += bQ;
        if (ev.label) giftLabels.push(ev.label);
      } else {
        giftBonus += bQ;
        const hNama = ev.hadiah_nama || hKode;
        giftLabels.push("+" + bQ + " " + hNama);
      }
    });

    return {
      sameBonus,
      giftBonus,
      totalBonus: sameBonus + giftBonus,
      giftText: giftLabels.join(", ")
    };
  }

  function hitungBonusItem(kode, qty) {
    return hitungPromoItem(kode, qty).totalBonus;
  }

  $("judulApp").textContent = C.NAMA_APP || "Official Batik BMKG";
  document.title = C.NAMA_APP || "Official Batik BMKG";

  function renderHargaHero() {
    const el = $("hargaHero");
    if (!el) return;
    const valid = PRODUK.map((p) => Number(p.harga) || 0).filter((h) => h > 0);
    if (!valid.length) { el.textContent = "-"; return; }
    el.textContent = rp(Math.min.apply(null, valid));
    const note = $("hargaHeroNote");
    if (note) note.textContent = "mulai per pcs";
  }

  const thn = document.getElementById("tahun");
  if (thn) thn.textContent = new Date().getFullYear();

  /* ---------- 1b. Grid katalog ---------- */
  function labelStok(p) {
    if (isUnlimited(p)) return { cls: "banyak", txt: "Tersedia", habis: false };
    const s = Number(p.stok) || 0;
    if (s <= 0) return { cls: "habis", txt: "Habis", habis: true };
    if (s <= 20) return { cls: "habis", txt: "Sisa " + s, habis: false };
    return { cls: "ada", txt: "Stok " + s, habis: false };
  }

  function renderKatalog() {
    const grid = $("gridProduk");
    if (!grid) return;
    grid.innerHTML = "";
    PRODUK.forEach((p) => {
      const st = labelStok(p);
      const card = document.createElement("article");
      card.className = "p-card";

      const img = document.createElement("div");
      img.className = "p-img";
      if (p.gambar) {
        const im = document.createElement("img");
        im.src = p.gambar; im.alt = p.nama;
        img.appendChild(im);
      } else {
        img.textContent = (p.nama || "B").trim().charAt(0).toUpperCase();
      }

      const promo = (String(p.kode || "").toUpperCase() === String(BONUS.kode || "").toUpperCase() && BONUS.minQty > 0)
        ? '<div class="p-size">Beli ≥' + BONUS.minQty + ' bonus +' + BONUS.bonusQty + '</div>'
        : "";
      const evChips = activeEventsForKode(p.kode).map((ev) => {
        const range = (ev.mulai && ev.selesai)
          ? (" · " + formatTglShort(ev.mulai) + "–" + formatTglShort(ev.selesai))
          : "";
        return '<div class="p-size" style="background:var(--warn-soft);color:var(--warn)">🎁 ' +
          esc(ev.label || ("Bonus " + (ev.bonus_qty || 1))) + esc(range) + '</div>';
      }).join("");

      const body = document.createElement("div");
      body.className = "p-body";
      body.innerHTML =
        '<div class="p-kode">' + esc(p.kode || "") + '</div>' +
        '<div class="p-nama">' + esc(p.nama || "") + '</div>' +
        (isBaju(p) ? '<div class="p-size">Baju &middot; ukuran ' + esc(UKURAN_BAJU.join(" / ")) + '</div>' : '') +
        promo + evChips +
        '<div class="p-desk">' + esc(p.deskripsi || "") + '</div>' +
        '<div class="p-foot">' +
          '<div class="p-harga">' + rp(p.harga) + ' <small>/ ' + esc(p.unit || "pcs") + '</small></div>' +
          '<div class="p-stok ' + st.cls + '">' + st.txt + '</div>' +
        '</div>';

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn btn-gold p-beli";
      btn.textContent = st.habis ? "Stok Habis" : "Pilih produk";
      btn.disabled = st.habis;
      btn.addEventListener("click", () => {
        tambahProduk(p.kode);
        const tgt = document.getElementById("pesan");
        if (tgt) tgt.scrollIntoView({ behavior: "smooth", block: "start" });
        toast("Ditambahkan: " + p.nama, "good");
      });

      body.appendChild(btn);
      card.append(img, body);
      grid.appendChild(card);
    });
  }

  /* ---------- 1d. Muat katalog, harga, stok & foto dari Google Sheet ---------- */
  async function muatFotoProduk() {
    if (!getWebAppUrl()) return;
    try {
      const out = await kirimKeSheet({ secret: C.SECRET, aksi: "getProduk" });
      const dariSheet = out.produk || [];
      if (!dariSheet.length) return;

      dariSheet.forEach((s) => {
        const idx = PRODUK.findIndex((x) => String(x.kode).toUpperCase() === String(s.kode).toUpperCase());
        if (idx === -1) {
          PRODUK.push({
            kode: s.kode,
            nama: s.nama || s.kode,
            harga: Number(s.harga) || 0,
            stok: (s.stok === null || s.stok === undefined || s.stok === "") ? null : Number(s.stok),
            unit: "pcs",
            tipe: s.tipe || "kain",
            deskripsi: "",
            gambar: s.gambar || ""
          });
        } else {
          const p = PRODUK[idx];
          if (s.nama) p.nama = s.nama;
          if (Number(s.harga) > 0) p.harga = Number(s.harga);
          p.stok = (s.stok === null || s.stok === undefined || s.stok === "") ? null : Number(s.stok);
          if (s.gambar) p.gambar = s.gambar;
          if (s.tipe) p.tipe = s.tipe;
        }
      });

      renderHargaHero();
      renderKatalog();
      renderHeroSlider();
      initCarousel();
      refreshSemuaBaris();
    } catch (e) { /* tetap pakai fallback config.js */ }
  }

  /* ---------- 1e. Full-Card Banner Slider (Foto Full / Pengumuman) ---------- */
  const SLIDER_KEY = "batik_hero_slides";
  const BANNER_FOTO_CACHE_KEY = "batik_banner_fotos";
  let BANNER_FOTOS = {};
  try { BANNER_FOTOS = JSON.parse(localStorage.getItem(BANNER_FOTO_CACHE_KEY) || "{}") || {}; } catch (e) { BANNER_FOTOS = {}; }

  let HERO_SLIDES = (function () {
    try {
      const localRaw = localStorage.getItem(SLIDER_KEY);
      if (localRaw !== null && localRaw !== "") {
        const parsed = JSON.parse(localRaw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {}
    // Jika terhubung ke Google Sheet, tunggu getSettings dulu agar slide default tidak sempat berkedip
    if (getWebAppUrl()) return [];
    return Array.isArray(C.HERO_SLIDES) && C.HERO_SLIDES.length
      ? C.HERO_SLIDES.map((s, i) => Object.assign({ foto_id: "SL-" + (i + 1) }, s))
      : [];
  })();
  let scIdx = 0, scTimer = null, scProg = 0, scPaused = false;
  const SC_DURATION = 5200;

  function activeHeroSlides() {
    return HERO_SLIDES.filter((s) => s && s.aktif !== false);
  }

  function isLightHex(hex) {
    const h = String(hex || "").replace("#", "").trim();
    if (h.length !== 6) return false;
    const r = parseInt(h.slice(0, 2), 16);
    const g = parseInt(h.slice(2, 4), 16);
    const b = parseInt(h.slice(4, 6), 16);
    return (r * 0.299 + g * 0.587 + b * 0.114) > 180;
  }

  function applyFontStyle(el, styleKey) {
    const k = String(styleKey || "bold").toLowerCase();
    if (k === "regular") { el.style.fontWeight = "400"; el.style.fontStyle = "normal"; }
    else if (k === "italic") { el.style.fontWeight = "500"; el.style.fontStyle = "italic"; }
    else if (k === "bold-italic") { el.style.fontWeight = "800"; el.style.fontStyle = "italic"; }
    else { el.style.fontWeight = "800"; el.style.fontStyle = "normal"; }
  }

  function renderHeroSlider() {
    const sec = document.getElementById("produk");
    const track = $("scTrack"), dots = $("scDots"), box = $("heroShowcase");
    if (!track || !dots || !box) return;
    const slides = activeHeroSlides();
    if (!slides.length) {
      if (scTimer) clearInterval(scTimer);
      if (sec) sec.style.display = "none";
      return;
    }
    if (sec) sec.style.display = "";
    if (scIdx >= slides.length) scIdx = 0;

    track.innerHTML = "";
    dots.innerHTML = "";
    const defaultBgs = ["#eaf4f9", "#e7f5ee", "#faf3e3", "#edf2f7"];

    slides.forEach((s, i) => {
      const p = s.kode ? produkByKode(s.kode) : null;
      // HANYA pakai foto yang diupload khusus di menu Banner (TIDAK dicampur foto produk!)
      const fotoId = String(s.foto_id || "").trim().toUpperCase();
      const bannerImg = fotoId ? (BANNER_FOTOS[fotoId] || "") : "";
      const hasPhoto = !!bannerImg;

      const el = document.createElement("article");
      const bgColor = s.bg_color || defaultBgs[i % defaultBgs.length];
      const overlayMode = hasPhoto ? (s.overlay || "dark") : "none";
      const textColor = s.text_color || (hasPhoto && overlayMode === "dark" ? "#ffffff" : "#141918");
      const isLightText = isLightHex(textColor);

      el.className = "sc-slide" + (i === scIdx ? " active" : "") + (isLightText ? " is-light-text" : "");
      el.style.background = bgColor;
      el.style.color = textColor;

      if (hasPhoto) {
        const im = document.createElement("img");
        im.className = "sc-bg-img";
        im.src = bannerImg;
        im.alt = s.title || "Banner DWP BMKG";
        el.appendChild(im);

        const ov = document.createElement("div");
        ov.className = "sc-overlay ov-" + overlayMode;
        el.appendChild(ov);
      }

      const content = document.createElement("div");
      content.className = "sc-content";

      if (s.badge) {
        const eb = document.createElement("div");
        eb.className = "sc-eyebrow";
        eb.textContent = s.badge;
        content.appendChild(eb);
      }

      const titleText = s.title || "";
      if (titleText) {
        const hEl = document.createElement(i === 0 ? "h1" : "h2");
        hEl.textContent = titleText;
        applyFontStyle(hEl, s.font_style || "bold");
        content.appendChild(hEl);
      }

      const descText = s.desc || "";
      if (descText) {
        const pEl = document.createElement("p");
        pEl.textContent = descText;
        if (s.desc_style) applyFontStyle(pEl, s.desc_style);
        content.appendChild(pEl);
      }

      const ctaText = String(s.cta || "").trim();
      if (ctaText) {
        const actions = document.createElement("div");
        actions.className = "sc-actions";
        const btn = document.createElement("button");
        btn.type = "button"; btn.className = "sc-cta";
        btn.textContent = ctaText;
        btn.onclick = () => {
          if (p && (isUnlimited(p) || Number(p.stok) > 0)) {
            tambahProduk(p.kode);
            toast("Ditambahkan: " + p.nama, "good");
            const tgt = document.getElementById("pesan");
            if (tgt) tgt.scrollIntoView({ behavior: "smooth", block: "start" });
          } else {
            const tgt = document.getElementById("katalog");
            if (tgt) tgt.scrollIntoView({ behavior: "smooth", block: "start" });
          }
        };
        actions.appendChild(btn);
        if (p) {
          const link = document.createElement("a");
          link.className = "sc-link"; link.href = "#katalog";
          link.textContent = "Lihat katalog";
          actions.appendChild(link);
        }
        content.appendChild(actions);
      }

      el.appendChild(content);
      track.appendChild(el);

      const tab = document.createElement("button");
      tab.type = "button";
      tab.className = "sc-tab" + (i === scIdx ? " on" : "");
      tab.setAttribute("role", "tab");
      tab.innerHTML = '<span class="t-num">' + String(i + 1).padStart(2, "0") + '</span>' +
        '<span class="t-lbl">' + esc(s.badge || s.title || ("Info " + (i + 1))) + '</span>';
      tab.onclick = () => goSlide(i);
      dots.appendChild(tab);
    });

    const footer = box.querySelector(".sc-footer");
    if (footer) footer.style.display = slides.length > 1 ? "flex" : "none";
    startSlideTimer();
  }

  function goSlide(n) {
    const slides = activeHeroSlides();
    if (!slides.length) return;
    scIdx = (n + slides.length) % slides.length;
    scProg = 0;
    const allS = document.querySelectorAll("#scTrack .sc-slide");
    const allD = document.querySelectorAll("#scDots .sc-tab");
    allS.forEach((el, i) => el.classList.toggle("active", i === scIdx));
    allD.forEach((el, i) => el.classList.toggle("on", i === scIdx));
    const bar = $("scBar"); if (bar) bar.style.width = "0%";
  }

  function startSlideTimer() {
    if (scTimer) clearInterval(scTimer);
    if (activeHeroSlides().length <= 1) {
      const bar = $("scBar"); if (bar) bar.style.width = "100%";
      return;
    }
    const tick = 100;
    scTimer = setInterval(() => {
      if (scPaused) return;
      scProg += tick;
      const bar = $("scBar");
      if (bar) bar.style.width = Math.min(100, (scProg / SC_DURATION) * 100) + "%";
      if (scProg >= SC_DURATION) goSlide(scIdx + 1);
    }, tick);
  }

  function bindHeroSlider() {
    const box = $("heroShowcase");
    if (!box) return;
    const prev = $("scPrev"), next = $("scNext");
    if (prev) prev.onclick = () => goSlide(scIdx - 1);
    if (next) next.onclick = () => goSlide(scIdx + 1);
    box.addEventListener("mouseenter", () => { scPaused = true; });
    box.addEventListener("mouseleave", () => { scPaused = false; });

    let tx = 0;
    box.addEventListener("touchstart", (e) => { tx = e.touches[0].clientX; }, { passive: true });
    box.addEventListener("touchend", (e) => {
      const dx = e.changedTouches[0].clientX - tx;
      if (Math.abs(dx) > 45) goSlide(dx < 0 ? scIdx + 1 : scIdx - 1);
    }, { passive: true });

    // Baca override lokal dari browser (termasuk array kosong [])
    try {
      const localRaw = localStorage.getItem(SLIDER_KEY);
      if (localRaw !== null && localRaw !== "") {
        const parsed = JSON.parse(localRaw);
        if (Array.isArray(parsed)) HERO_SLIDES = parsed;
      }
    } catch (e) {}
  }

  /* ---------- 1c. Navigasi carousel katalog ---------- */
  let carouselBound = false;
  function initCarousel() {
    const grid = $("gridProduk");
    const prev = $("katPrev");
    const next = $("katNext");
    const dots = $("katDots");
    if (!grid) return;

    function step() {
      const card = grid.querySelector(".p-card");
      const w = card ? card.getBoundingClientRect().width + 16 : 250;
      return Math.max(200, w);
    }
    function updateBtns() {
      const maxScroll = grid.scrollWidth - grid.clientWidth - 2;
      if (prev) prev.disabled = grid.scrollLeft <= 2;
      if (next) next.disabled = grid.scrollLeft >= maxScroll;
      renderDots();
    }
    function renderDots() {
      if (!dots) return;
      const n = grid.querySelectorAll(".p-card").length;
      if (!n) { dots.innerHTML = ""; return; }
      const active = Math.round(grid.scrollLeft / step());
      dots.innerHTML = Array.from({ length: n }, (_, i) =>
        '<i class="' + (i === active ? "on" : "") + '"></i>').join("");
    }

    if (!carouselBound) {
      carouselBound = true;
      if (prev) prev.addEventListener("click", () => grid.scrollBy({ left: -step(), behavior: "smooth" }));
      if (next) next.addEventListener("click", () => grid.scrollBy({ left: step(), behavior: "smooth" }));
      if (dots) dots.addEventListener("click", (e) => {
        const idx = [...dots.children].indexOf(e.target);
        if (idx >= 0) grid.scrollTo({ left: idx * step(), behavior: "smooth" });
      });
      let raf = null;
      grid.addEventListener("scroll", () => {
        if (raf) return;
        raf = requestAnimationFrame(() => { raf = null; updateBtns(); });
      });
      window.addEventListener("resize", updateBtns);
    }
    updateBtns();
  }

  /* ---------- 2. Baris produk dinamis ---------- */
  const listEl = $("produkList");
  const emptyEl = $("produkEmpty");

  function setEmpty() {
    if (emptyEl) emptyEl.style.display = listEl.children.length ? "none" : "";
  }

  function isiOpsiSelect(sel) {
    sel.innerHTML = "";
    const o0 = document.createElement("option");
    o0.value = ""; o0.textContent = "-- Pilih produk --";
    sel.appendChild(o0);
    PRODUK.forEach((p) => {
      const o = document.createElement("option");
      o.value = p.kode;
      const stTxt = isUnlimited(p) ? "" : " (stok " + p.stok + ")";
      o.textContent = p.nama + " - " + rp(p.harga) + stTxt;
      if (!isUnlimited(p) && Number(p.stok) <= 0) o.disabled = true;
      sel.appendChild(o);
    });
  }

  function refreshSemuaBaris() {
    listEl.querySelectorAll(".produk-row").forEach((row) => {
      const sel = row.querySelector("select");
      if (!sel) return;
      const cur = sel.value;
      isiOpsiSelect(sel);
      sel.value = PRODUK.some((p) => p.kode === cur) ? cur : "";
      sel.dispatchEvent(new Event("change"));
    });
  }

  function buatBaris(kode, sizeDefault) {
    if (!PRODUK.length) return;
    const row = document.createElement("div");
    row.className = "produk-row";

    const sel = document.createElement("select");
    sel.setAttribute("aria-label", "Pilih produk");
    isiOpsiSelect(sel);
    if (kode) sel.value = kode;

    const qty = document.createElement("input");
    qty.type = "number"; qty.min = "1"; qty.value = "1"; qty.inputMode = "numeric";
    qty.setAttribute("aria-label", "Jumlah");

    const sizeWrap = document.createElement("div");
    sizeWrap.className = "size-wrap";
    const sizeSel = document.createElement("select");
    sizeSel.setAttribute("aria-label", "Ukuran");
    UKURAN_BAJU.forEach((u) => {
      const o = document.createElement("option");
      o.value = u; o.textContent = u;
      sizeSel.appendChild(o);
    });
    if (sizeDefault) sizeSel.value = sizeDefault;
    sizeWrap.appendChild(sizeSel);

    const del = document.createElement("button");
    del.type = "button"; del.className = "btn-del"; del.textContent = "x";
    del.title = "Hapus baris";

    const sub = document.createElement("div");
    sub.className = "sub";
    sub.innerHTML = '<span class="sub-lbl">Subtotal</span><b class="sub-val">Rp 0</b>';

    function refreshSub() {
      const p = produkByKode(sel.value);
      const q = parseInt(qty.value, 10) || 0;
      const satuan = p ? Number(p.harga) || 0 : 0;
      const total = satuan * q;
      const baju = isBaju(p) && sel.value;
      const promoInfo = p ? hitungPromoItem(p.kode, q) : { sameBonus: 0, giftBonus: 0, totalBonus: 0, giftText: "" };
      sizeWrap.style.display = baju ? "" : "none";
      if (!p) {
        sub.querySelector(".sub-lbl").textContent = "Pilih produk dulu";
        sub.querySelector(".sub-val").textContent = "Rp 0";
        return;
      }
      const bonusTxt = promoInfo.giftText
        ? " · 🎁 " + promoInfo.giftText + (promoInfo.sameBonus > 0 ? " + " + promoInfo.sameBonus + " GRATIS" : "")
        : (promoInfo.sameBonus > 0 ? " + " + promoInfo.sameBonus + " GRATIS" : "");
      sub.querySelector(".sub-lbl").textContent =
        q + " " + (p.unit || "pcs") + (baju ? " (" + sizeSel.value + ")" : "") + " x " + rp(satuan) + bonusTxt;
      sub.querySelector(".sub-val").textContent = rp(total);
    }

    del.addEventListener("click", () => { row.remove(); setEmpty(); hitungTotal(); });
    sel.addEventListener("change", () => { refreshSub(); hitungTotal(); });
    qty.addEventListener("input", () => { refreshSub(); hitungTotal(); });
    sizeSel.addEventListener("change", () => { refreshSub(); hitungTotal(); });

    row.append(sel, qty, sizeWrap, del, sub);
    listEl.appendChild(row);
    setEmpty();
    refreshSub();
    hitungTotal();
  }

  function tambahProduk(kode) {
    if (!kode) return;
    const rows = listEl.querySelectorAll(".produk-row");
    for (let i = 0; i < rows.length; i++) {
      const sel = rows[i].querySelector("select");
      if (sel && sel.value === kode) {
        const q = rows[i].querySelector("input[type=number]");
        if (q) { q.value = (parseInt(q.value, 10) || 0) + 1; q.dispatchEvent(new Event("input")); }
        return;
      }
    }
    for (let i = 0; i < rows.length; i++) {
      const sel = rows[i].querySelector("select");
      if (sel && !sel.value) { sel.value = kode; sel.dispatchEvent(new Event("change")); return; }
    }
    buatBaris(kode);
  }

  const addProdukBtn = $("addProduk");
  if (addProdukBtn) addProdukBtn.addEventListener("click", () => buatBaris());

  /* ---------- 3. Hitung total & bonus ---------- */
  function kumpulkanPesanan() {
    const items = [];
    listEl.querySelectorAll(".produk-row").forEach((row) => {
      const sel = row.querySelector("select");
      const kode = sel ? sel.value : "";
      if (!kode) return;
      const qty = parseInt(row.querySelector("input[type=number]").value, 10) || 0;
      if (qty > 0) {
        const p = produkByKode(kode) || {};
        const sizeSel = row.querySelector(".size-wrap select");
        const ukuran = (isBaju(p) && sizeSel) ? sizeSel.value : "";
        const promoInfo = hitungPromoItem(kode, qty);
        items.push({
          kode: kode,
          nama: p.nama || kode,
          harga: Number(p.harga) || 0,
          unit: p.unit || "pcs",
          ukuran: ukuran,
          qty: qty,
          bonus: promoInfo.totalBonus,
          sameBonus: promoInfo.sameBonus,
          giftText: promoInfo.giftText
        });
      }
    });
    return items;
  }

  function hitungTotal() {
    const items = kumpulkanPesanan();
    const totalPcs = items.reduce((a, b) => a + b.qty, 0);
    const totalBonus = items.reduce((a, b) => a + (b.bonus || 0), 0);
    const total = items.reduce((a, b) => a + (Number(b.harga) || 0) * b.qty, 0);

    const elPcs = $("totalPcs");
    if (elPcs) elPcs.textContent = totalPcs + " pcs" + (totalBonus ? " (+" + totalBonus + " bonus)" : "");
    const elTot = $("totalBayar");
    if (elTot) elTot.textContent = rp(total);

    const bi = $("bonusInfo");
    if (bi) {
      if (totalBonus > 0) {
        bi.textContent = "Bonus +" + totalBonus + " pcs gratis (total diterima: " + (totalPcs + totalBonus) + " pcs).";
        bi.style.display = "block";
      } else {
        bi.style.display = "none";
      }
    }

    const sumBox = $("summaryItems");
    if (sumBox) {
      if (!items.length) {
        sumBox.innerHTML = '<div class="sum-empty">Belum ada produk dipilih.</div>';
      } else {
        sumBox.innerHTML = items.map((it) => {
          const uk = it.ukuran ? " · Ukuran " + esc(it.ukuran) : "";
          const bn = it.giftText
            ? " (🎁 " + esc(it.giftText) + ")"
            : (it.bonus ? " (+" + it.bonus + " bonus)" : "");
          return '<div class="sum-item">' +
            '<div><div class="si-name">' + esc(it.nama) + '</div>' +
            '<div class="si-meta">' + it.qty + ' ' + esc(it.unit || "pcs") + uk + bn + ' × ' + rp(it.harga) + '</div></div>' +
            '<div class="si-val">' + rp((Number(it.harga) || 0) * it.qty) + '</div>' +
          '</div>';
        }).join("");
      }
    }
    return { items, totalPcs, totalBonus, total };
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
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

  /* ---------- 5. Kompresi gambar di browser (100% Google Sheet, tanpa Drive!) ---------- */
  const CHUNK_SIZE = 45000;
  const MAX_SHARP_LEN = 175000; // ~130 KB JPEG tajam (muat 4 sel x 45rb char)
  const MAX_THUMB_LEN = 38000;  // aman untuk CellImage & cell Sheet

  function bacaGambar(file) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onerror = () => reject(new Error("Gagal membaca file gambar."));
      fr.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error("File bukan gambar yang valid."));
        img.onload = () => resolve(img);
        img.src = fr.result;
      };
      fr.readAsDataURL(file);
    });
  }

  function renderCanvas(img, maxW, quality) {
    let w = img.naturalWidth || img.width;
    let h = img.naturalHeight || img.height;
    if (w > maxW) {
      h = Math.round((h * maxW) / w);
      w = maxW;
    }
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    return c.toDataURL("image/jpeg", quality);
  }

  function splitChunks(str, size) {
    const out = [];
    for (let i = 0; i < str.length; i += size) out.push(str.slice(i, i + size));
    return out;
  }

  async function kompresGambar(file) {
    const img = await bacaGambar(file);

    // 1. Versi tajam untuk halaman Admin (iterasi ukuran & kualitas agar selalu <= MAX_SHARP_LEN)
    let sharp = "";
    const presetsSharp = [
      [1024, 0.78], [960, 0.72], [900, 0.65], [820, 0.58], [720, 0.52], [640, 0.45], [540, 0.40]
    ];
    for (const [w, q] of presetsSharp) {
      sharp = renderCanvas(img, w, q);
      if (sharp.length <= MAX_SHARP_LEN) break;
    }
    if (sharp.length > MAX_SHARP_LEN) sharp = renderCanvas(img, 460, 0.35);

    // 2. Versi thumbnail untuk CellImage di kolom Google Sheet
    let thumb = "";
    const presetsThumb = [[260, 0.6], [220, 0.52], [180, 0.45], [140, 0.4]];
    for (const [w, q] of presetsThumb) {
      thumb = renderCanvas(img, w, q);
      if (thumb.length <= MAX_THUMB_LEN) break;
    }

    return {
      nama_file: file.name || "bukti.jpg",
      thumb_data: thumb,
      chunks: splitChunks(sharp, CHUNK_SIZE)
    };
  }

  /* ---------- 6. Kirim data ke Google Apps Script ---------- */
  async function kirimKeSheet(payload) {
    const url = getWebAppUrl();
    if (!url) throw new Error("Aplikasi belum terhubung ke Google Sheet (WEB_APP_URL belum diisi di config.js).");
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(payload),
      redirect: "follow"
    });
    const teks = await res.text();
    let out;
    try { out = JSON.parse(teks); } catch (e) { throw new Error("Respon server tidak valid: " + teks.slice(0, 120)); }
    if (!out.ok) throw new Error(out.error || "Gagal menyimpan data");
    return out;
  }

  /* ---------- 7. Lokasi & Submit Pesanan ---------- */
  let nomorPesananAktif = null;
  let lastOrderSnap = null;
  let lastOrderBuktiDone = false;
  const LOKASI = { lat: "", lon: "", kota: "" };

  function setLokasiInfo(html) {
    const el = document.getElementById("locInfo");
    if (el) el.innerHTML = html;
  }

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
      LOKASI.kota = [o.city, o.region].filter(Boolean).join(", ");
      if (pickMap && pickMarker) {
        pickMarker.setLatLng([parseFloat(LOKASI.lat), parseFloat(LOKASI.lon)]);
        pickMap.setView([parseFloat(LOKASI.lat), parseFloat(LOKASI.lon)], 13);
      }
      setLokasiInfo("📍 Terdeteksi: <b>" + esc(LOKASI.kota) + "</b> (perkiraan dari alamat IP)");
      const al = $("alamat");
      if (al && !al.value.trim()) al.value = [o.city, o.region, o.country_name].filter(Boolean).join(", ");
      toast("Lokasi terdeteksi: " + LOKASI.kota, "good");
    } catch (e) {
      setLokasiInfo("Gagal mendeteksi lokasi. Isi alamat manual ya.");
      toast("Gagal mendeteksi lokasi", "bad");
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  function validasiDasar() {
    const nama = $("nama").value.trim();
    const hp = $("hp").value.trim();
    const alamat = $("alamat").value.trim();
    if (nama.length < 2) return "Nama pemesan wajib diisi.";
    if (!/^[0-9+\-\s]{8,18}$/.test(hp)) return "No. HP tidak valid (min 8 angka).";
    if (alamat.length < 8) return "Alamat pengiriman terlalu pendek.";
    const items = kumpulkanPesanan();
    const totalPcs = items.reduce((a, b) => a + b.qty, 0);
    if (!items.length) return "Pilih minimal 1 produk dari katalog (atau tambah baris produk) dengan jumlah > 0.";
    if (totalPcs < (C.MIN_PCS || 1)) return "Minimal pemesanan " + (C.MIN_PCS || 1) + " pcs.";

    // Cek stok lokal hanya saat membuat pesanan baru (bukan saat lanjut upload bukti!)
    if (!nomorPesananAktif) {
      for (const it of items) {
        const p = produkByKode(it.kode);
        if (p && !isUnlimited(p)) {
          const sameB = it.sameBonus !== undefined ? it.sameBonus : (it.bonus || 0);
          const butuh = it.qty + sameB;
          if (butuh > Number(p.stok)) {
            return "Stok " + p.nama + " tersisa " + p.stok + " pcs (dibutuhkan " + butuh + " pcs" + (sameB ? " termasuk bonus " + sameB + " pcs" : "") + ").";
          }
        }
      }
    }
    return "";
  }

  function payloadPesanan() {
    const { items, totalPcs, totalBonus, total } = hitungTotal();
    return {
      secret: C.SECRET,
      aksi: "pesanan",
      channel: "Web",
      nama: $("nama").value.trim(),
      hp: $("hp").value.trim(),
      alamat: $("alamat").value.trim(),
      catatan: $("catatan").value.trim(),
      nama_transfer: ($("namaTransfer") && $("namaTransfer").value.trim()) || "",
      bank_transfer: ($("bankTransfer") && $("bankTransfer").value) || "",
      items,
      total_pcs: totalPcs,
      total_bonus: totalBonus,
      lat: LOKASI.lat,
      lon: LOKASI.lon,
      kota: LOKASI.kota,
      total: total
    };
  }

  function resetFormPesanan() {
    $("form").reset();
    listEl.innerHTML = "";
    setEmpty();
    hitungTotal();
    nomorPesananAktif = null;
    lastOrderSnap = null;
    lastOrderBuktiDone = false;
    LOKASI.lat = ""; LOKASI.lon = ""; LOKASI.kota = "";
    if (pickMarker) pickMarker.remove(); pickMarker = null;
    setLokasiInfo("Klik <b>Lokasi saya</b> untuk deteksi kota otomatis.");
    const lm = document.getElementById("locMap"); if (lm) lm.style.display = "none";
    $("drop").classList.remove("has");
    $("dropText").textContent = "Ketuk / klik untuk memilih foto bukti bayar";
    const oldDropImg = $("drop").querySelector("img");
    if (oldDropImg) oldDropImg.remove();
    $("setelahKirim").textContent = "";
    $("waNotif").style.display = "none";
    $("okMsg").style.display = "none";
    $("btnKirim").textContent = "Kirim Pesanan";
  }

  function tutupOrderModal(resetIfDone) {
    const m = $("orderModal");
    if (m) m.classList.remove("on");
    if (resetIfDone && lastOrderBuktiDone) {
      resetFormPesanan();
    }
  }

  function bukaOrderModal(snap) {
    const m = $("orderModal");
    if (!m) return;
    const adaBukti = !!snap.adaBukti;
    const icon = $("omIcon");
    if (icon) {
      icon.textContent = adaBukti ? "✓" : "!";
      icon.className = "om-icon" + (adaBukti ? "" : " warn");
    }
    $("omTitle").textContent = adaBukti
      ? "Selamat, Pesanan Anda Terkirim!"
      : "Pesanan Berhasil Dicatat!";
    $("omSub").textContent = adaBukti
      ? "Pesanan & foto bukti bayar sudah tersimpan. Lanjut kirim rincian ke WhatsApp Admin agar segera diproses."
      : "Nomor pesanan sudah dibuat. Anda bisa kirim rincian ke WhatsApp Admin atau langsung upload foto bukti bayar.";
    $("omNo").textContent = snap.no || "-";

    const itemLines = (snap.items || []).map((i) => {
      const uk = i.ukuran ? " (" + esc(i.ukuran) + ")" : "";
      const bn = i.giftText
        ? " <span style='color:var(--emerald);font-weight:700'>(🎁 " + esc(i.giftText) + ")</span>"
        : (i.bonus ? " <span style='color:var(--emerald);font-weight:700'>(+" + i.bonus + " bonus gratis)</span>" : "");
      return "<div>• " + esc(i.nama) + uk + " — <b>" + i.qty + " " + esc(i.unit || "pcs") + "</b>" + bn + "</div>";
    }).join("");

    const tfInfo = [snap.namaTransfer, snap.bankTransfer].filter(Boolean).join(" · ");
    const locMapLink = (snap.lat && snap.lon)
      ? ' <a href="https://www.google.com/maps?q=' + encodeURIComponent(snap.lat + "," + snap.lon) + '" target="_blank" rel="noopener" style="color:var(--sky);font-weight:600">Lihat peta ↗</a>'
      : "";

    $("omList").innerHTML =
      "<b>Nama</b><span>" + esc(snap.nama) + " (" + esc(snap.hp) + ")</span>" +
      "<b>Produk</b><span>" + (itemLines || "-") + "</span>" +
      "<b>Total Bayar</b><span class='om-tot'>" + rp(snap.total) + (snap.totalBonus ? " <small style='font-size:11.5px;color:var(--emerald)'>(+" + snap.totalBonus + " bonus)</small>" : "") + "</span>" +
      "<b>Alamat</b><span>" + esc(snap.alamat) + (snap.kota ? " (" + esc(snap.kota) + ")" : "") + locMapLink + "</span>" +
      (tfInfo ? "<b>Transfer</b><span>" + esc(tfInfo) + "</span>" : "") +
      (snap.catatan ? "<b>Catatan</b><span>" + esc(snap.catatan) + "</span>" : "") +
      "<b>Bukti Bayar</b><span>" + (adaBukti ? "<span style='color:var(--emerald);font-weight:700'>✓ Sudah diupload</span>" : "<span style='color:var(--warn);font-weight:700'>Belum diupload</span>") + "</span>";

    const waBtn = $("omWa");
    const invBtn = $("omInvoice");
    if (invBtn) {
      if (snap.no) {
        invBtn.href = "invoice.html?no=" + encodeURIComponent(snap.no);
        invBtn.style.display = "inline-flex";
      } else {
        invBtn.style.display = "none";
      }
    }
    const waUrl = waLinkAdmin(snap.no, snap.total, snap.totalBonus || 0, snap);
    if (waUrl) {
      waBtn.href = waUrl;
      waBtn.style.display = "inline-flex";
      $("omHint").textContent = "Klik tombol hijau di atas untuk membuka WhatsApp dengan format pesan lengkap ke Admin.";
    } else {
      waBtn.style.display = "none";
      $("omHint").textContent = "Nomor WhatsApp Admin belum diatur di menu Admin → Pengaturan.";
    }

    const nextBtn = $("omNext");
    if (adaBukti) {
      nextBtn.textContent = "Selesai & Pesan Lagi";
      nextBtn.onclick = () => tutupOrderModal(true);
    } else {
      nextBtn.textContent = "Upload Bukti Bayar Sekarang";
      nextBtn.onclick = () => {
        tutupOrderModal(false);
        const dropEl = $("drop");
        if (dropEl) dropEl.scrollIntoView({ behavior: "smooth", block: "center" });
      };
    }

    $("omClose").onclick = () => tutupOrderModal(true);
    m.onclick = (ev) => { if (ev.target === m) tutupOrderModal(true); };
    $("omCopy").onclick = async () => {
      const val = snap.no || "";
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(val);
        } else {
          const ta = document.createElement("textarea");
          ta.value = val;
          ta.style.position = "fixed";
          ta.style.opacity = "0";
          document.body.appendChild(ta);
          ta.focus();
          ta.select();
          document.execCommand("copy");
          document.body.removeChild(ta);
        }
        toast("Nomor pesanan disalin: " + val, "good");
      } catch (err) {
        toast("No. pesanan: " + val, "good");
      }
    };

    m.classList.add("on");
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
      btn.innerHTML = '<span class="spinner"></span>' + (nomorPesananAktif ? "Mengompres & mengirim bukti..." : "Mengirim pesanan...");

      if (!nomorPesananAktif) {
        const payload = payloadPesanan();
        const out = await kirimKeSheet(payload);
        nomorPesananAktif = out.no_pesanan;
        lastOrderBuktiDone = false;
        lastOrderSnap = {
          no: out.no_pesanan,
          nama: payload.nama,
          hp: payload.hp,
          alamat: payload.alamat,
          kota: payload.kota,
          lat: payload.lat,
          lon: payload.lon,
          catatan: payload.catatan,
          namaTransfer: payload.nama_transfer,
          bankTransfer: payload.bank_transfer,
          items: payload.items,
          totalPcs: out.total_pcs || payload.total_pcs,
          totalBonus: out.total_bonus || payload.total_bonus || 0,
          total: out.total || payload.total,
          adaBukti: false
        };

        const bTxt = lastOrderSnap.totalBonus ? " (+ bonus " + lastOrderSnap.totalBonus + " pcs GRATIS!)" : "";
        $("setelahKirim").innerHTML =
          "No. Pesanan: <b>" + esc(out.no_pesanan) + "</b> · Total bayar: <b>" + rp(lastOrderSnap.total) + "</b>" + esc(bTxt) +
          "<br>Simpan nomor ini untuk melacak pesanan Anda.";
        const wa = waLinkAdmin(out.no_pesanan, lastOrderSnap.total, lastOrderSnap.totalBonus, lastOrderSnap);
        if (wa) { $("waNotif").href = wa; $("waNotif").style.display = "inline-flex"; }
        toast("Pesanan terkirim! No. " + out.no_pesanan, "good");
        muatFotoProduk(); // segarkan stok di katalog

        if (!bukti) {
          $("okMsg").textContent = "Pesanan " + out.no_pesanan + " berhasil dicatat. Upload foto bukti bayar lalu tekan Kirim Bukti.";
          $("okMsg").style.display = "block";
          bukaOrderModal(lastOrderSnap);
          return;
        }
      }

      if (bukti) {
        const imgData = await kompresGambar(bukti);
        await kirimKeSheet({
          secret: C.SECRET,
          aksi: "bukti",
          no_pesanan: nomorPesananAktif,
          nama_file: imgData.nama_file,
          thumb_data: imgData.thumb_data,
          chunks: imgData.chunks,
          nama_transfer: ($("namaTransfer") && $("namaTransfer").value.trim()) || "",
          bank_transfer: ($("bankTransfer") && $("bankTransfer").value) || ""
        });

        const snapFinal = Object.assign({}, lastOrderSnap || payloadPesanan(), {
          no: nomorPesananAktif,
          namaTransfer: ($("namaTransfer") && $("namaTransfer").value.trim()) || (lastOrderSnap && lastOrderSnap.namaTransfer) || "",
          bankTransfer: ($("bankTransfer") && $("bankTransfer").value) || (lastOrderSnap && lastOrderSnap.bankTransfer) || "",
          adaBukti: true
        });
        lastOrderSnap = snapFinal;
        lastOrderBuktiDone = true;

        const waFinal = waLinkAdmin(snapFinal.no, snapFinal.total, snapFinal.totalBonus || 0, snapFinal);
        if (waFinal) { $("waNotif").href = waFinal; $("waNotif").style.display = "inline-flex"; }
        $("okMsg").textContent = "Selamat! Pesanan " + nomorPesananAktif + " & bukti bayar berhasil terkirim ✓";
        $("okMsg").style.display = "block";
        toast("Pesanan & bukti bayar terkirim ✓", "good");
        bukaOrderModal(snapFinal);
      } else {
        $("errBukti").textContent = "Bukti bayar wajib dipilih.";
        $("errBukti").style.display = "block";
        toast("Pilih foto bukti bayar dulu", "bad");
      }
    } catch (ex) {
      $("errForm").textContent = ex.message || "Terjadi kesalahan.";
      $("errForm").style.display = "block";
      toast(ex.message || "Terjadi kesalahan", "bad");
    } finally {
      btn.disabled = false;
      btn.textContent = (nomorPesananAktif && !lastOrderBuktiDone) ? "Kirim Bukti" : "Kirim Pesanan";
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
  drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.style.borderColor = "#4da6cc"; });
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
    if (f.size > 10 * 1024 * 1024) { toast("Ukuran foto maksimal 10 MB", "bad"); inputBukti.value = ""; return; }
    $("dropText").textContent = "✓ " + f.name + " (siap dikompres otomatis)";
    drop.classList.add("has");
    const img = document.createElement("img");
    img.alt = "Pratinjau bukti bayar";
    img.src = URL.createObjectURL(f);
    drop.appendChild(img);
  }

  /* ---------- 8b. Notifikasi WhatsApp ke admin ---------- */
  function normalisasiWa(raw) {
    let wa = String(raw || "").replace(/[^0-9]/g, "");
    if (!wa) return "";
    if (wa.startsWith("0")) wa = "62" + wa.slice(1);
    return wa;
  }

  function waLinkAdmin(noPesanan, total, bonus, snap) {
    const wa = normalisasiWa(SET.wa_admin || C.WA_ADMIN || "");
    if (!wa) return "";
    const items = (snap && Array.isArray(snap.items)) ? snap.items : kumpulkanPesanan();
    const nama = (snap && snap.nama) || $("nama").value.trim();
    const hp = (snap && snap.hp) || $("hp").value.trim();
    const alamat = (snap && snap.alamat) || $("alamat").value.trim();
    const kota = (snap && snap.kota) || LOKASI.kota || "";
    const lat = (snap && snap.lat) || LOKASI.lat || "";
    const lon = (snap && snap.lon) || LOKASI.lon || "";
    const catatan = (snap && snap.catatan) !== undefined ? snap.catatan : $("catatan").value.trim();
    const namaTf = (snap && snap.namaTransfer) || ($("namaTransfer") && $("namaTransfer").value.trim()) || "";
    const bankTf = (snap && snap.bankTransfer) || ($("bankTransfer") && $("bankTransfer").value) || "";
    const adaBukti = !!(snap && snap.adaBukti);

    const detailLines = items.map((i) => {
      const uk = i.ukuran ? " (Ukuran " + i.ukuran + ")" : "";
      const bn = i.giftText
        ? " (bonus: " + i.giftText + ")"
        : (i.bonus ? " (+" + i.bonus + " bonus gratis)" : "");
      const sub = rp((Number(i.harga) || 0) * (Number(i.qty) || 0));
      return "• " + i.nama + uk + " — " + i.qty + " " + (i.unit || "pcs") + bn + " (" + sub + ")";
    }).join("\n");

    const totalPcs = items.reduce((a, b) => a + (Number(b.qty) || 0), 0);
    const tfStr = [namaTf, bankTf].filter(Boolean).join(" / ");
    const mapUrl = (lat && lon) ? "https://www.google.com/maps?q=" + lat + "," + lon : "";

    const lines = [
      "*PESANAN BARU — " + (C.NAMA_APP || "Official Batik BMKG") + "*",
      "No. Pesanan: *" + noPesanan + "*",
      "",
      "*Data Pemesan*",
      "Nama: " + nama,
      "No. HP/WA: " + hp,
      "Alamat Lengkap: " + alamat + (kota ? " (" + kota + ")" : ""),
      mapUrl ? "Titik Peta: " + mapUrl : null,
      "",
      "*Rincian Produk (" + totalPcs + " pcs" + (bonus ? " +" + bonus + " bonus" : "") + ")*",
      detailLines || "-",
      "",
      "Total Bayar: *" + rp(total) + "*",
      tfStr ? "Transfer: " + tfStr : null,
      "Bukti Bayar: " + (adaBukti ? "Sudah diupload di sistem ✓" : "Belum diupload"),
      catatan ? "Catatan: " + catatan : null,
      "",
      "Kelola pesanan di Admin: " + location.origin + "/admin.html"
    ].filter((l) => l !== null);

    const msg = lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
    return "https://wa.me/" + wa + "?text=" + encodeURIComponent(msg);
  }

  /* ---------- 9. Tracking / cek status ---------- */
  const STEPS = ["Menunggu Pembayaran", "Bukti Terkirim", "Diproses (Packing)", "Dikirim", "Selesai"];
  const LABEL = {
    "Menunggu Pembayaran": "Menunggu pembayaran kamu",
    "Bukti Terkirim": "Bukti bayar diterima, menunggu dicek admin",
    "Diproses (Packing)": "Pesanan sedang dipacking",
    "Dikirim": "Pesanan sudah dikirim",
    "Selesai": "Pesanan selesai",
    "Batal": "Pesanan dibatalkan"
  };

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
      const stepsHtml = p.status === "Batal"
        ? '<div class="tstep" style="color:var(--err);font-weight:700">Pesanan dibatalkan</div>'
        : STEPS.map((s, i) => {
            const cls = i < idx ? "done" : i === idx ? "done cur" : "";
            return '<div class="tstep ' + cls + '"><i></i>' + esc(s) + (i === idx ? ' · ' + esc(LABEL[s] || "") : '') + '</div>';
          }).join("");

      $("trackInfo").innerHTML =
        '<div class="tin">' +
          '<b>No. Pesanan</b><span><b>' + esc(p.no) + '</b></span>' +
          '<b>Tanggal</b><span>' + esc(p.tanggal || "-") + '</span>' +
          '<b>Nama</b><span>' + esc(p.nama) + '</span>' +
          '<b>Produk</b><span>' + esc(p.detail) + ' (' + p.pcs + ' pcs' + (p.bonus ? ' +' + p.bonus + ' bonus' : '') + ')</span>' +
          '<b>Total Bayar</b><span>' + rp(p.total) + '</span>' +
          '<b>Alamat</b><span>' + esc(p.alamat) + '</span>' +
          '<b>Bukti Bayar</b><span>' + (p.ada_bukti ? '<span style="color:var(--ok);font-weight:600">✓ Sudah diterima</span>' : 'Belum diupload') + '</span>' +
          '<b>Status</b><span>' + esc(p.status) + '</span>' +
        '</div>' +
        (p.resi ? '<div class="tresi">No. Resi: <code>' + esc(p.resi) + '</code>' + (p.kurir ? ' · ' + esc(p.kurir) : '') + '</div>' : '') +
        '<div style="margin-top:10px">' + stepsHtml + '</div>' +
        '<div style="margin-top:12px"><a class="btn btn-ghost btn-sm" href="invoice.html?no=' + encodeURIComponent(p.no) + '" target="_blank" rel="noopener" style="display:inline-flex;text-decoration:none">Lihat / Cetak Invoice ↗</a></div>';
      $("trackInfo").style.display = "block";
    } catch (ex) {
      $("trackErr").textContent = ex.message || "Gagal melacak.";
      $("trackErr").style.display = "block";
    } finally {
      btn.disabled = false; btn.textContent = "Lacak";
    }
  });

  /* ---------- 9b. Pengaturan publik (tanpa membuka link Sheet ke pembeli!) ---------- */
  const SET = { wa_admin: C.WA_ADMIN || "", catatan: "", bank_info: "" };

  async function muatPengaturanPublik() {
    if (!getWebAppUrl()) return;
    try {
      const out = await kirimKeSheet({ secret: C.SECRET, aksi: "getSettings" });
      if (out.wa_admin) SET.wa_admin = String(out.wa_admin).replace(/[^0-9]/g, "");
      if (out.catatan) SET.catatan = out.catatan;
      if (out.bank_info) SET.bank_info = out.bank_info;
      if (out.bonus_kode) BONUS.kode = out.bonus_kode;
      if (out.bonus_min_qty) BONUS.minQty = Number(out.bonus_min_qty) || 10;
      if (out.bonus_qty !== undefined) BONUS.bonusQty = Number(out.bonus_qty) || 0;
      if (out.bonus_events_json !== undefined && out.bonus_events_json !== null && out.bonus_events_json !== "") {
        try {
          const parsedEv = JSON.parse(out.bonus_events_json);
          if (Array.isArray(parsedEv)) {
            BONUS_EVENTS = parsedEv;
            try { localStorage.setItem(EVENT_KEY, out.bonus_events_json); } catch (err) {}
          }
        } catch (err) {}
      }
      if (out.slider_json !== undefined && out.slider_json !== null && out.slider_json !== "") {
        try {
          const parsed = JSON.parse(out.slider_json);
          if (Array.isArray(parsed)) {
            HERO_SLIDES = parsed;
            try { localStorage.setItem(SLIDER_KEY, out.slider_json); } catch (err) {}
          }
        } catch (err) {}
      } else if (!localStorage.getItem(SLIDER_KEY) && Array.isArray(C.HERO_SLIDES) && C.HERO_SLIDES.length) {
        // Hanya pakai default config.js jika belum pernah disimpan sama sekali di Sheet
        HERO_SLIDES = C.HERO_SLIDES.map((s, i) => Object.assign({ foto_id: "SL-" + (i + 1) }, s));
      }
    } catch (e) { /* pakai fallback config.js */ }

    const bi = $("bankInfoBox");
    if (bi && SET.bank_info) {
      bi.textContent = "Rekening tujuan: " + SET.bank_info;
      bi.style.display = "block";
    }
    renderKatalog();
    renderHeroSlider();
    initCarousel();
    refreshSemuaBaris();
  }

  async function muatBannerFotosPublik() {
    if (!getWebAppUrl()) return;
    try {
      const out = await kirimKeSheet({ secret: C.SECRET, aksi: "getBannerFotos" });
      if (out && out.fotos) {
        BANNER_FOTOS = Object.assign({}, out.fotos);
        try { localStorage.setItem(BANNER_FOTO_CACHE_KEY, JSON.stringify(BANNER_FOTOS)); } catch (err) {}
        renderHeroSlider();
      }
    } catch (e) { /* abaikan bila backend belum diupdate */ }
  }

  /* ---------- 10. Init ---------- */
  renderHargaHero();
  renderKatalog();
  bindHeroSlider();
  renderHeroSlider();
  initCarousel();
  setEmpty();
  muatPengaturanPublik();
  muatFotoProduk();
  muatBannerFotosPublik();
})();
