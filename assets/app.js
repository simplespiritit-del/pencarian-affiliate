const SHEET_ID = "11cAhK7eBbhXQv9j7NuJ3kPslas4lgYFeKZGo5oU7gG4";

// Satu entri per halaman pencarian. "name" harus sama persis dengan nama tab spreadsheet.
const SHEETS = {
  hp: {
    name: "datalinkhp",
    gid: "226446358",
    file: "datalinkhp.html",
    title: "Link HP",
    example: "poco x8, samsung a36, infinix",
  },
  asesoris: {
    name: "datalinkasesoris",
    gid: "156334229",
    file: "datalinkasesoris.html",
    title: "Link Asesoris",
    example: "kabel data, charger, tws, holder",
  },
};

// Tempel URL Web App (/exec) dari deployment kode.gs di sini.
const DEFAULT_APPS_SCRIPT_URL =
  "https://script.google.com/macros/s/AKfycbwRzCAdUFcNJ39P9c220SJsx894xRq5dRKCiSnnGenIlL18B_AsjLBOzpn7kIO7tV95zg/exec";
// Kunci lama dipertahankan agar pengaturan API yang tersimpan di browser tetap terpakai.
const CONFIG_KEY = `shopee_affiliate_gas_config_${SHEET_ID}_226446358`;

const PAGE = document.body.dataset.page;
const SHEET = SHEETS[PAGE]; // undefined di halaman dashboard

const $ = (id) => document.getElementById(id);
const cacheKey = (sheet) => `shopee_affiliate_cache_${SHEET_ID}_${sheet.gid}`;
const sheetUrl = (gid) =>
  `https://docs.google.com/spreadsheets/d/${SHEET_ID}/edit?gid=${gid}#gid=${gid}`;

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/* ---------- Konfigurasi & data ---------- */

function getApiConfig() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(CONFIG_KEY) || "{}") || {};
  } catch (_) {}
  return {
    url: String(saved.url || DEFAULT_APPS_SCRIPT_URL || "").trim(),
    token: String(saved.token || "").trim(),
  };
}

function normalizeLink(raw) {
  const link = String(raw || "").trim();
  if (!link || link === "-") return "";
  if (/^https?:\/\//i.test(link)) return link;
  if (/^[a-z0-9.-]+\.[a-z]{2,}/i.test(link)) return "https://" + link;
  return "";
}

function toItem(rowIndex, no, name, link, keterangan) {
  return {
    rowIndex,
    no: String(no),
    name: name || "(Tanpa Nama)",
    link: normalizeLink(link),
    keterangan: String(keterangan || "").trim(),
  };
}

function normalizeApiItems(items) {
  return (items || []).map((it, i) =>
    toItem(
      Number(it.rowIndex),
      it.no || i + 1,
      String(it.name || "").trim(),
      it.link,
      it.keterangan,
    ),
  );
}

// Deployment lama mengabaikan parameter "sheet" dan selalu memakai tab HP,
// jadi respons tanpa nama tab yang cocok harus ditolak.
function assertSheet(json, sheet) {
  if (!json || !json.ok) {
    throw new Error((json && json.error) || "Respons Apps Script tidak valid");
  }
  if (json.sheet !== sheet.name) {
    const err = new Error("Deployment Apps Script masih versi lama.");
    err.oldDeployment = true;
    throw err;
  }
  return json;
}

async function fetchFromAppsScript(sheet) {
  const { url, token } = getApiConfig();
  const query = new URLSearchParams({
    action: "read",
    sheet: sheet.name,
    _t: Date.now(),
  });
  if (token) query.set("token", token);
  const res = await fetch(`${url}?${query}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return normalizeApiItems(assertSheet(await res.json(), sheet).items);
}

// RFC-4180 CSV parser
function parseCSV(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += ch;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

// Cadangan read-only jika Apps Script tidak bisa dipakai (spreadsheet harus publik).
async function fetchViaCSV(sheet) {
  const res = await fetch(
    `https://docs.google.com/spreadsheets/d/${SHEET_ID}/export?format=csv&gid=${sheet.gid}&_t=${Date.now()}`,
    { cache: "no-store" },
  );
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const rows = parseCSV(await res.text());
  const header = (rows[0] || []).map((c) => c.trim().toLowerCase());
  const col = (test, fallback) => {
    const i = header.findIndex(test);
    return i === -1 ? fallback : i;
  };
  const nameIdx = col((h) => h.includes("nama"), 1);
  const linkIdx = col((h) => h.includes("link"), 2);
  const noIdx = col((h) => h.startsWith("no"), 0);
  const ketIdx = col((h) => h.includes("keterangan"), -1);

  const items = [];
  for (let i = 1; i < rows.length; i++) {
    const name = String(rows[i][nameIdx] || "").trim();
    const link = normalizeLink(rows[i][linkIdx]);
    if (!name && !link) continue;
    const no = String(rows[i][noIdx] || "").trim() || items.length + 1;
    items.push(toItem(i + 1, no, name, link, rows[i][ketIdx]));
  }
  return items;
}

function saveCache(sheet, items) {
  try {
    localStorage.setItem(cacheKey(sheet), JSON.stringify({ items }));
  } catch (_) {}
}

// Urutan: Apps Script -> CSV publik -> cache browser.
async function loadSheet(sheet) {
  let apiError = null;
  if (getApiConfig().url) {
    try {
      const items = await fetchFromAppsScript(sheet);
      saveCache(sheet, items);
      return { items, source: "api" };
    } catch (err) {
      apiError = err;
    }
  }
  try {
    const items = await fetchViaCSV(sheet);
    saveCache(sheet, items);
    return { items, source: "csv", apiError };
  } catch (err) {
    let cached = null;
    try {
      cached = JSON.parse(localStorage.getItem(cacheKey(sheet)) || "null");
    } catch (_) {}
    if (cached && Array.isArray(cached.items)) {
      return { items: cached.items, source: "cache", apiError };
    }
    throw apiError || err;
  }
}

const SOURCE_LABEL = {
  api: "API Live",
  csv: "Live (baca saja)",
  cache: "Mode Offline (Cache)",
};

/* ---------- Kerangka halaman ---------- */

function renderShell(title, subtitle, actions) {
  const links = [["index.html", "Dashboard", "dashboard"]].concat(
    Object.entries(SHEETS).map(([key, s]) => [s.file, s.title, key]),
    [["linkaffiliatetxt.html", "Cari dari Narasi", "txt"]],
  );
  $("app").innerHTML = `
    <header class="header">
      <div class="brand">
        <img src="./icons/icon-192.png" alt="" width="42" height="42" />
        <div><h1>${title}</h1><p>${subtitle}</p></div>
      </div>
      <div class="header-actions">
        <button id="installBtn" class="btn-primary" type="button" hidden>Install App</button>
        ${actions}
      </div>
    </header>
    <nav class="nav">
      ${links.map(([href, text, key]) => `<a href="./${href}" class="${key === PAGE ? "active" : ""}">${text}</a>`).join("")}
    </nav>`;
}

/* ---------- Dashboard ---------- */

function initDashboard() {
  renderShell(
    "Dashboard Link Shopee",
    "Ringkasan link affiliate dari Google Spreadsheet",
    `<button id="refreshBtn" class="btn-ghost" type="button">Refresh</button>`,
  );
  $("app").insertAdjacentHTML(
    "beforeend",
    `<main class="dash-grid">
      ${Object.entries(SHEETS)
        .map(
          ([key, s]) => `
        <section class="dash-card">
          <h2>${s.title}</h2>
          <div class="dash-total" id="total-${key}">-</div>
          <div class="dash-meta">
            <span>Ada link: <b id="has-${key}">-</b></span>
            <span>Belum ada: <b id="no-${key}">-</b></span>
          </div>
          <div class="dash-status" id="status-${key}">Memuat...</div>
          <div class="dash-actions">
            <a class="btn-primary" href="./${s.file}">Cari Link</a>
            <a class="btn-ghost" href="${sheetUrl(s.gid)}" target="_blank" rel="noopener noreferrer">Buka Sheet</a>
          </div>
        </section>`,
        )
        .join("")}
    </main>`,
  );

  const load = () =>
    Object.entries(SHEETS).forEach(async ([key, sheet]) => {
      $(`status-${key}`).textContent = "Memuat...";
      try {
        const { items, source } = await loadSheet(sheet);
        const withLink = items.filter((i) => i.link).length;
        $(`total-${key}`).textContent = items.length;
        $(`has-${key}`).textContent = withLink;
        $(`no-${key}`).textContent = items.length - withLink;
        $(`status-${key}`).textContent = SOURCE_LABEL[source];
      } catch (err) {
        $(`status-${key}`).textContent = "Gagal memuat: " + err.message;
      }
    });

  $("refreshBtn").addEventListener("click", load);
  load();
}

/* ---------- Halaman pencarian ---------- */

function initSearchPage(sheet) {
  let allItems = [];
  let filter = "all";
  let canWrite = false; // true hanya setelah Apps Script versi baru menjawab
  let writeBlockReason = "Data masih disinkronkan, coba lagi sebentar.";
  let editing = null;
  let deleting = null;
  let busy = false;
  let toastTimer;

  renderShell(
    `Pencarian ${sheet.title}`,
    `Sinkron dari tab ${sheet.name}`,
    `<button id="addBtn" class="btn-primary" type="button">+ Tambah</button>
     <button id="settingsBtn" class="btn-ghost" type="button">API</button>
     <a class="btn-ghost" href="${sheetUrl(sheet.gid)}" target="_blank" rel="noopener noreferrer">Buka Sheet</a>
     <button id="refreshBtn" class="btn-ghost" type="button">Refresh</button>`,
  );

  $("app").insertAdjacentHTML(
    "beforeend",
    `<div id="banner" class="setup-banner" hidden></div>
    <section class="search-card">
      <div class="search-input-wrap">
        <input id="searchInput" class="search-input" type="search" autocomplete="off" autofocus
          placeholder="Cari nama produk... (contoh: ${sheet.example})" />
        <button id="clearBtn" class="btn-clear" type="button" aria-label="Hapus pencarian">&times;</button>
      </div>
      <div class="toolbar">
        <div class="filter-pills">
          <button class="pill active" type="button" data-filter="all">Semua (<span id="countAll">0</span>)</button>
          <button class="pill" type="button" data-filter="has-link">Ada Link (<span id="countHas">0</span>)</button>
          <button class="pill" type="button" data-filter="no-link">Belum Ada Link (<span id="countNo">0</span>)</button>
        </div>
        <div class="status-meta">
          <span id="resultCount"></span>
          <span class="status-dot"><span id="statusDot" class="dot"></span><span id="statusText">Memuat...</span></span>
        </div>
      </div>
    </section>
    <main class="results-card"><div id="results"><div class="state-box">Mengambil data...</div></div></main>

    <div id="productModal" class="modal-backdrop">
      <form id="productForm" class="modal-card">
        <h2 id="productTitle"></h2>
        <div id="productAlert" class="form-alert" hidden></div>
        <label class="form-group">No (opsional)<input id="fNo" class="form-control" placeholder="Otomatis jika dikosongkan" /></label>
        <label class="form-group">Nama Produk *<input id="fName" class="form-control" required /></label>
        <label class="form-group">Link Affiliate Shopee<input id="fLink" class="form-control" type="url" placeholder="https://s.shopee.co.id/..." /></label>
        <label class="form-group">Keterangan<textarea id="fKet" class="form-control" rows="4"></textarea></label>
        <div class="modal-footer">
          <button class="btn-ghost" type="button" data-close>Batal</button>
          <button id="productSubmit" class="btn-primary" type="submit">Simpan</button>
        </div>
      </form>
    </div>

    <div id="deleteModal" class="modal-backdrop">
      <div class="modal-card">
        <h2>Hapus Produk</h2>
        <div id="deleteAlert" class="form-alert" hidden></div>
        <p>Hapus permanen dari tab <b>${sheet.name}</b>: <b id="deleteName"></b>?</p>
        <div class="modal-footer">
          <button class="btn-ghost" type="button" data-close>Batal</button>
          <button id="confirmDelete" class="btn-danger" type="button">Ya, Hapus</button>
        </div>
      </div>
    </div>

    <div id="settingsModal" class="modal-backdrop">
      <form id="settingsForm" class="modal-card">
        <h2>Koneksi Google Apps Script</h2>
        <div id="settingsAlert" class="form-alert" hidden></div>
        <label class="form-group">URL Web App (/exec)<input id="fUrl" class="form-control" type="url" /></label>
        <label class="form-group">API Token (opsional)<input id="fToken" class="form-control" type="password" /></label>
        <div class="modal-footer">
          <button id="testApi" class="btn-ghost" type="button">Test Koneksi</button>
          <button id="resetApi" class="btn-ghost" type="button">Reset</button>
          <button class="btn-ghost" type="button" data-close>Batal</button>
          <button class="btn-primary" type="submit">Simpan</button>
        </div>
      </form>
    </div>
    <div id="toast" class="toast" role="status"></div>`,
  );

  const search = $("searchInput");

  function showToast(message) {
    $("toast").textContent = message;
    $("toast").classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $("toast").classList.remove("show"), 2200);
  }

  function showAlert(id, message, success) {
    $(id).textContent = message;
    $(id).classList.toggle("success", Boolean(success));
    $(id).hidden = !message;
  }

  const openModal = (id) => $(id).classList.add("open");
  const closeModals = () =>
    document
      .querySelectorAll(".modal-backdrop")
      .forEach((m) => m.classList.remove("open"));

  function setStatus(type, text) {
    $("statusDot").className = "dot " + type;
    $("statusText").textContent = text;
  }

  function highlight(text, tokens) {
    if (!tokens.length) return escapeHtml(text);
    const escaped = tokens.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    return text
      .split(new RegExp(`(${escaped.join("|")})`, "gi"))
      .map((part, i) =>
        i % 2 ? `<mark>${escapeHtml(part)}</mark>` : escapeHtml(part),
      )
      .join("");
  }

  function render() {
    const tokens = search.value
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
    const list = allItems.filter((item) => {
      if (filter === "has-link" && !item.link) return false;
      if (filter === "no-link" && item.link) return false;
      return tokens.every((t) => item.name.toLowerCase().includes(t));
    });
    const withLink = allItems.filter((i) => i.link).length;
    $("countAll").textContent = allItems.length;
    $("countHas").textContent = withLink;
    $("countNo").textContent = allItems.length - withLink;
    $("resultCount").textContent =
      `Menampilkan ${list.length} dari ${allItems.length} produk`;
    $("clearBtn").classList.toggle("visible", search.value.length > 0);

    if (!list.length) {
      $("results").innerHTML =
        `<div class="state-box">${allItems.length ? "Produk tidak ditemukan." : "Belum ada data produk."}</div>`;
      return;
    }

    $("results").innerHTML = list
      .map((item) => {
        const link = escapeHtml(item.link);
        const row = `data-row="${item.rowIndex}"`;
        return `
        <div class="list-item">
          <div class="item-no">${escapeHtml(item.no)}</div>
          <div class="item-info">
            <div class="item-name">${highlight(item.name, tokens)}</div>
            ${link ? `<a class="item-link" href="${link}" target="_blank" rel="noopener noreferrer">${link}</a>` : `<span class="item-link empty">Link Shopee belum tersedia</span>`}
            ${item.keterangan ? `<div class="item-ket" title="${escapeHtml(item.keterangan)}">${escapeHtml(item.keterangan)}</div>` : ""}
          </div>
          <div class="item-actions">
            <button class="btn-copy" type="button" data-copy="link" ${row} ${link ? "" : "disabled"}>${link ? "Copy Link" : "Kosong"}</button>
            <button class="btn-copy-ket" type="button" data-copy="keterangan" ${row} ${item.keterangan ? "" : "disabled"}>${item.keterangan ? "Copy Keterangan" : "Tanpa Ket."}</button>
            ${link ? `<a class="btn-small" href="${link}" target="_blank" rel="noopener noreferrer">Buka</a>` : ""}
            <button class="btn-small" type="button" data-edit ${row}>Edit</button>
            <button class="btn-small btn-delete" type="button" data-delete ${row}>Hapus</button>
          </div>
        </div>`;
      })
      .join("");
  }

  function applyItems(items, source) {
    allItems = items;
    const time = new Date().toLocaleTimeString("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
    });
    setStatus(
      source === "cache" ? "cache" : "online",
      `${SOURCE_LABEL[source]} (${time})`,
    );
    render();
  }

  async function load() {
    $("refreshBtn").disabled = true;
    setStatus("", "Menyinkronkan...");
    canWrite = false;
    writeBlockReason = "Data masih disinkronkan, coba lagi sebentar.";
    try {
      const { items, source, apiError } = await loadSheet(sheet);
      canWrite = source === "api";
      $("banner").hidden = canWrite;
      if (!canWrite) {
        writeBlockReason =
          apiError && apiError.oldDeployment
            ? "Perbarui deployment kode.gs dulu (Terapkan > Kelola deployment > Versi baru)."
            : "Apps Script tidak tersambung: " +
              (apiError ? apiError.message : "URL belum diatur");
        $("banner").textContent = "Mode baca saja. " + writeBlockReason;
      }
      applyItems(items, source);
    } catch (err) {
      setStatus("error", "Gagal memuat");
      writeBlockReason = err.message;
      $("results").innerHTML =
        `<div class="state-box">Gagal mengambil data: ${escapeHtml(err.message)}</div>`;
    } finally {
      $("refreshBtn").disabled = false;
    }
  }

  async function post(payload) {
    const { url, token } = getApiConfig();
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ ...payload, sheet: sheet.name, token }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = assertSheet(await res.json(), sheet);
    const items = normalizeApiItems(json.items);
    saveCache(sheet, items);
    applyItems(items, "api");
    showToast(json.message);
  }

  function openProduct(item) {
    if (!canWrite) return showToast(writeBlockReason);
    editing = item;
    $("productTitle").textContent =
      `${item ? "Edit" : "Tambah"} Produk (${sheet.title})`;
    $("fNo").value = item ? item.no : "";
    $("fName").value = item && item.name !== "(Tanpa Nama)" ? item.name : "";
    $("fLink").value = item ? item.link : "";
    $("fKet").value = item ? item.keterangan : "";
    showAlert("productAlert", "");
    openModal("productModal");
    setTimeout(() => $("fName").focus(), 200);
  }

  // Jalankan aksi tulis sambil mengunci tombol agar tidak terkirim dua kali.
  async function runWrite(button, alertId, payload) {
    if (busy) return;
    busy = true;
    button.disabled = true;
    showAlert(alertId, "");
    try {
      await post(payload);
      closeModals();
    } catch (err) {
      showAlert(alertId, err.message);
    } finally {
      busy = false;
      button.disabled = false;
    }
  }

  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (_) {
      const area = document.createElement("textarea");
      area.value = text;
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand("copy");
      area.remove();
      return ok;
    }
  }

  search.addEventListener("input", render);
  $("clearBtn").addEventListener("click", () => {
    search.value = "";
    render();
    search.focus();
  });
  $("refreshBtn").addEventListener("click", load);
  $("addBtn").addEventListener("click", () => openProduct(null));

  document.querySelectorAll(".pill").forEach((pill) =>
    pill.addEventListener("click", () => {
      filter = pill.dataset.filter;
      document
        .querySelectorAll(".pill")
        .forEach((p) => p.classList.toggle("active", p === pill));
      render();
    }),
  );

  $("results").addEventListener("click", async (e) => {
    const button = e.target.closest("button[data-row]");
    if (!button) return;
    const item = allItems.find(
      (i) => i.rowIndex === Number(button.dataset.row),
    );
    if (!item) return;

    if (button.dataset.copy) {
      if (!(await copy(item[button.dataset.copy])))
        return showToast("Gagal menyalin, silakan salin manual.");
      const label = button.textContent;
      button.classList.add("copied");
      button.textContent = "Tersalin ✓";
      showToast(`"${item.name}" disalin`);
      setTimeout(() => {
        button.classList.remove("copied");
        button.textContent = label;
      }, 1600);
    } else if (button.hasAttribute("data-edit")) {
      openProduct(item);
    } else {
      if (!canWrite) return showToast(writeBlockReason);
      deleting = item;
      $("deleteName").textContent = item.name;
      showAlert("deleteAlert", "");
      openModal("deleteModal");
    }
  });

  $("productForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const data = {
      no: $("fNo").value.trim(),
      name: $("fName").value.trim(),
      link: $("fLink").value.trim(),
      keterangan: $("fKet").value.trim(),
    };
    if (!data.name)
      return showAlert("productAlert", "Nama produk wajib diisi.");
    const target = editing
      ? {
          action: "update",
          rowIndex: editing.rowIndex,
          originalName: editing.name,
        }
      : { action: "create" };
    runWrite($("productSubmit"), "productAlert", { ...target, ...data });
  });

  $("confirmDelete").addEventListener("click", () => {
    runWrite($("confirmDelete"), "deleteAlert", {
      action: "delete",
      rowIndex: deleting.rowIndex,
      originalName: deleting.name,
    });
  });

  $("settingsBtn").addEventListener("click", () => {
    const { url, token } = getApiConfig();
    $("fUrl").value = url;
    $("fToken").value = token;
    showAlert("settingsAlert", "");
    openModal("settingsModal");
  });

  $("testApi").addEventListener("click", async () => {
    const url = $("fUrl").value.trim();
    const token = $("fToken").value.trim();
    showAlert("settingsAlert", "");
    try {
      const query = new URLSearchParams({
        action: "read",
        sheet: sheet.name,
        token,
        _t: Date.now(),
      });
      const res = await fetch(`${url}?${query}`, { cache: "no-store" });
      assertSheet(await res.json(), sheet);
      showAlert(
        "settingsAlert",
        `Koneksi ke tab ${sheet.name} berhasil.`,
        true,
      );
    } catch (err) {
      showAlert("settingsAlert", "Koneksi gagal: " + err.message);
    }
  });

  $("resetApi").addEventListener("click", () => {
    localStorage.removeItem(CONFIG_KEY);
    closeModals();
    load();
  });

  $("settingsForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const url = $("fUrl").value.trim();
    if (url && !/^https:\/\/script\.google\.com\//i.test(url)) {
      return showAlert(
        "settingsAlert",
        "URL harus diawali https://script.google.com/",
      );
    }
    localStorage.setItem(
      CONFIG_KEY,
      JSON.stringify({ url, token: $("fToken").value.trim() }),
    );
    closeModals();
    load();
  });

  document
    .querySelectorAll("[data-close]")
    .forEach((b) => b.addEventListener("click", () => !busy && closeModals()));
  document
    .querySelectorAll(".modal-backdrop")
    .forEach((m) =>
      m.addEventListener(
        "click",
        (e) => e.target === m && !busy && closeModals(),
      ),
    );

  document.addEventListener("keydown", (e) => {
    const modalOpen = document.querySelector(".modal-backdrop.open");
    if (e.key === "Escape") {
      if (modalOpen) {
        if (!busy) closeModals();
      } else if (search.value) {
        search.value = "";
        render();
      }
    } else if (
      e.key === "/" &&
      !modalOpen &&
      !/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)
    ) {
      e.preventDefault();
      search.focus();
    }
  });

  load();
}

/* ---------- Mulai & PWA ---------- */

if (SHEET) initSearchPage(SHEET);
else if (PAGE === "txt") initTextPage();
else initDashboard();

let installPrompt = null;
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  installPrompt = e;
  $("installBtn").hidden = false;
});
$("installBtn").addEventListener("click", async () => {
  if (!installPrompt) return;
  installPrompt.prompt();
  await installPrompt.userChoice;
  installPrompt = null;
  $("installBtn").hidden = true;
});

if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}
