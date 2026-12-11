const FORM_URL =
  "https://srikandi.arsip.go.id/pembuatan-naskah-keluar/registrasi-naskah-keluar";
const LOG_LIST_URL =
  "https://srikandi.arsip.go.id/pembuatan-naskah-keluar/log-naskah-keluar";
const MAX_AUTO_RETRY = 2;
const GEMINI_MODEL = "gemini-2.5-flash";

let dirHandle = null;
const fileHandleMap = new Map();
const aiCacheBySignature = new Map();

const state = {
  folderName: "",
  ai: {
    apiKey: "",
    autoExtractOnScan: false
  },
  presets: {
    unitKerja: "Badan Pusat Statistik Kota Padang Panjang",
    jenisNaskah: "Surat Dinas Daerah",
    sifatNaskah: "Biasa",
    klasifikasi: "KS.200",
    verifikator: "Aulia Rahman",
    penandatangan: "Abdul Razi",
    hal: "",
    ringkasan: "",
    filePrefix: "Surat - ",
    nomorMode: "pattern",
    nomorPattern: "B-XXX/13740/KS.200/2026",
    nomorStart: 1,
    autoClickSave: true
  },
  queue: [],
  activeItemId: null,
  isRunning: false,
  logs: [],
  view: {
    filterStatus: "all",
    sortBy: "index_asc",
    searchText: ""
  },
  konsep: {
    items: [],
    activeKey: null,
    isRunning: false
  }
};

const els = {
  runStatusBadge: document.getElementById("runStatusBadge"),
  btnPickFolder: document.getElementById("btnPickFolder"),
  btnRefreshFolder: document.getElementById("btnRefreshFolder"),
  folderInfo: document.getElementById("folderInfo"),
  filePrefix: document.getElementById("filePrefix"),
  nomorMode: document.getElementById("nomorMode"),
  nomorPattern: document.getElementById("nomorPattern"),
  geminiApiKey: document.getElementById("geminiApiKey"),
  btnToggleApiKey: document.getElementById("btnToggleApiKey"),
  btnExtractWithAi: document.getElementById("btnExtractWithAi"),
  autoExtractOnScan: document.getElementById("autoExtractOnScan"),
  presetUnitKerja: document.getElementById("presetUnitKerja"),
  presetJenisNaskah: document.getElementById("presetJenisNaskah"),
  presetSifatNaskah: document.getElementById("presetSifatNaskah"),
  presetKlasifikasi: document.getElementById("presetKlasifikasi"),
  presetVerifikator: document.getElementById("presetVerifikator"),
  presetPenandatangan: document.getElementById("presetPenandatangan"),
  batchHal: document.getElementById("batchHal"),
  batchRingkasan: document.getElementById("batchRingkasan"),
  autoClickSave: document.getElementById("autoClickSave"),
  btnStartLoop: document.getElementById("btnStartLoop"),
  btnPauseLoop: document.getElementById("btnPauseLoop"),
  btnFillCurrent: document.getElementById("btnFillCurrent"),
  btnResetUnfinished: document.getElementById("btnResetUnfinished"),
  btnResetAll: document.getElementById("btnResetAll"),
  btnClearQueue: document.getElementById("btnClearQueue"),
  btnGoForm: document.getElementById("btnGoForm"),
  filterStatus: document.getElementById("filterStatus"),
  sortQueue: document.getElementById("sortQueue"),
  searchQueue: document.getElementById("searchQueue"),
  queueSummary: document.getElementById("queueSummary"),
  queueCount: document.getElementById("queueCount"),
  queueTbody: document.getElementById("queueTbody"),
  statusMsg: document.getElementById("statusMsg"),
  btnGoLogNaskah: document.getElementById("btnGoLogNaskah"),
  btnScanLogBelum: document.getElementById("btnScanLogBelum"),
  btnSendKonsepSelected: document.getElementById("btnSendKonsepSelected"),
  btnSendKonsepAllBelum: document.getElementById("btnSendKonsepAllBelum"),
  btnStopKonsep: document.getElementById("btnStopKonsep"),
  checkAllKonsep: document.getElementById("checkAllKonsep"),
  konsepTbody: document.getElementById("konsepTbody"),
  konsepMsg: document.getElementById("konsepMsg"),
  logCount: document.getElementById("logCount"),
  logTbody: document.getElementById("logTbody"),
  btnExportCsv: document.getElementById("btnExportCsv"),
  btnClearLog: document.getElementById("btnClearLog")
};

function setMessage(text) {
  els.statusMsg.textContent = text;
}

function setKonsepMessage(text) {
  els.konsepMsg.textContent = text;
}

function arrayBufferToBase64(buffer) {
  let binary = "";
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function applyKodeToPatternString(patternStr, kodeKlasifikasi) {
  const kodeClean = String(kodeKlasifikasi || "").trim();
  const year = new Date().getFullYear();
  let formatted = (patternStr || "").trim();

  if (!kodeClean) {
    return formatted || `B-XXX/13740/KS.200/${year}`;
  }

  if (!formatted) {
    return `B-XXX/13740/${kodeClean}/${year}`;
  }

  if (/\/[A-Z]{2,4}(?:\.\d{1,3})?\/\d{4}$/i.test(formatted)) {
    formatted = formatted.replace(
      /\/[A-Z]{2,4}(?:\.\d{1,3})?\/\d{4}$/i,
      `/${kodeClean}/${year}`
    );
  } else if (/KODE/i.test(formatted) || /TAHUN/i.test(formatted)) {
    formatted = formatted
      .replace(/KODE/gi, kodeClean)
      .replace(/TAHUN/gi, String(year));
  }

  return formatted;
}

function syncPatternRealtime(kodeKlasifikasi) {
  const kodeClean = String(kodeKlasifikasi || "").trim();
  if (!kodeClean) return;
  const updatedPattern = applyKodeToPatternString(els.nomorPattern.value, kodeClean);
  if (els.nomorPattern.value !== updatedPattern) {
    els.nomorPattern.value = updatedPattern;
  }
}

function buildNomorSurat(index, kodeNaskah) {
  const kodeClean = String(kodeNaskah || state.presets.klasifikasi || "KS.200").trim();
  let formatted = applyKodeToPatternString(state.presets.nomorPattern, kodeClean);

  if (state.presets.nomorMode === "auto") {
    const start = Math.max(1, Number(state.presets.nomorStart) || 1);
    const numStr = String(start + index).padStart(3, "0");
    formatted = formatted.includes("XXX")
      ? formatted.replace(/XXX/g, numStr)
      : `${formatted} - ${numStr}`;
  }

  return formatted;
}

function extractInstansiFromFileName(fileName, prefix) {
  let clean = fileName.replace(/\.(docx|pdf)$/i, "").trim();
  if (prefix && clean.toLowerCase().startsWith(prefix.toLowerCase())) {
    clean = clean.slice(prefix.length).trim();
  }
  return clean;
}

function syncInputsFromState() {
  els.filePrefix.value = state.presets.filePrefix;
  els.nomorMode.value = state.presets.nomorMode;
  els.nomorPattern.value = state.presets.nomorPattern;
  els.geminiApiKey.value = state.ai?.apiKey || "";
  els.autoExtractOnScan.checked = Boolean(state.ai?.autoExtractOnScan);
  els.presetUnitKerja.value = state.presets.unitKerja;
  els.presetJenisNaskah.value = state.presets.jenisNaskah;
  els.presetSifatNaskah.value = state.presets.sifatNaskah;
  els.presetKlasifikasi.value = state.presets.klasifikasi;
  els.presetVerifikator.value = state.presets.verifikator;
  els.presetPenandatangan.value = state.presets.penandatangan;
  els.batchHal.value = state.presets.hal;
  els.batchRingkasan.value = state.presets.ringkasan;
  els.autoClickSave.checked = Boolean(state.presets.autoClickSave);
  els.filterStatus.value = state.view?.filterStatus || "all";
  els.sortQueue.value = state.view?.sortBy || "index_asc";
  els.searchQueue.value = state.view?.searchText || "";
  els.folderInfo.textContent = state.folderName
    ? `Folder: ${state.folderName}`
    : "Belum ada folder dipilih.";
}

function readStateFromInputs() {
  state.ai = {
    apiKey: els.geminiApiKey.value.trim(),
    autoExtractOnScan: els.autoExtractOnScan.checked
  };
  state.presets = {
    unitKerja: els.presetUnitKerja.value.trim(),
    jenisNaskah: els.presetJenisNaskah.value.trim(),
    sifatNaskah: els.presetSifatNaskah.value.trim(),
    klasifikasi: els.presetKlasifikasi.value.trim(),
    verifikator: els.presetVerifikator.value.trim(),
    penandatangan: els.presetPenandatangan.value.trim(),
    hal: els.batchHal.value,
    ringkasan: els.batchRingkasan.value,
    filePrefix: els.filePrefix.value,
    nomorMode: els.nomorMode.value,
    nomorPattern: els.nomorPattern.value.trim() || "B-XXX/13740/KS.200/2026",
    nomorStart: Math.max(1, Number(state.presets.nomorStart) || 1),
    autoClickSave: els.autoClickSave.checked
  };
  state.view = {
    filterStatus: els.filterStatus.value,
    sortBy: els.sortQueue.value,
    searchText: els.searchQueue.value.trim()
  };
}

async function saveState() {
  await chrome.storage.local.set({
    ddaSrikandiState: {
      folderName: state.folderName,
      ai: state.ai,
      presets: state.presets,
      queue: state.queue,
      activeItemId: state.activeItemId,
      isRunning: state.isRunning,
      logs: state.logs,
      view: state.view,
      konsep: state.konsep
    }
  });
}

async function loadState() {
  const data = await chrome.storage.local.get("ddaSrikandiState");
  if (data?.ddaSrikandiState) {
    Object.assign(state, data.ddaSrikandiState);
    state.ai = {
      apiKey: "",
      autoExtractOnScan: false,
      ...(data.ddaSrikandiState.ai || {})
    };
    state.presets = {
      unitKerja: "Badan Pusat Statistik Kota Padang Panjang",
      jenisNaskah: "Surat Dinas Daerah",
      sifatNaskah: "Biasa",
      klasifikasi: "KS.200",
      verifikator: "Aulia Rahman",
      penandatangan: "Abdul Razi",
      hal: "",
      ringkasan: "",
      filePrefix: "Surat - ",
      nomorMode: "pattern",
      nomorPattern: "B-XXX/13740/KS.200/2026",
      nomorStart: 1,
      autoClickSave: true,
      ...(data.ddaSrikandiState.presets || {})
    };
    state.view = {
      filterStatus: "all",
      sortBy: "index_asc",
      searchText: "",
      ...(data.ddaSrikandiState.view || {})
    };
    state.konsep = {
      items: [],
      activeKey: null,
      isRunning: false,
      ...(data.ddaSrikandiState.konsep || {})
    };
  }
  syncInputsFromState();
  syncPatternRealtime(state.presets.klasifikasi);
  renderAll();
}

async function callGeminiExtractNaskah(apiKey, fileObj) {
  const buffer = await fileObj.arrayBuffer();
  const base64Data = arrayBufferToBase64(buffer);
  const isPdf = fileObj.name.toLowerCase().endsWith(".pdf");
  const mimeType = isPdf
    ? "application/pdf"
    : "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

  const prompt = [
    "Baca naskah dinas ini dan tentukan:",
    "1. kode_klasifikasi: kode klasifikasi arsip BPS yang paling sesuai dengan maksud dan isi surat (contoh: KS.200 untuk penyusunan publikasi, KS.100 untuk analisis data, KS.000 untuk kompilasi data, VS... untuk survei, SS... untuk sensus, atau kode fasilitatif seperti KU/KP/HM/KA/RT/PL/DL/IF/PW/TS).",
    "2. hal: perihal surat secara ringkas dan tepat.",
    "3. isi_ringkas: ringkasan maksud dan isi utama surat dalam 1-2 kalimat singkat.",
    'Kembalikan HANYA JSON valid tanpa markdown dengan kunci: {"kode_klasifikasi":"","hal":"","isi_ringkas":""}.'
  ].join("\n");

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(
    apiKey
  )}`;

  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            { text: prompt },
            {
              inlineData: {
                mimeType,
                data: base64Data
              }
            }
          ]
        }
      ],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: "application/json"
      }
    })
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`HTTP ${response.status}: ${errText.slice(0, 140)}`);
  }

  const json = await response.json();
  const rawText =
    json?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || "";
  const cleanJson = rawText.replace(/^```json\s*|\s*```$/g, "").trim();
  const parsed = JSON.parse(cleanJson);

  return {
    kode_klasifikasi: String(parsed.kode_klasifikasi || "").trim(),
    hal: String(parsed.hal || "").trim(),
    isi_ringkas: String(parsed.isi_ringkas || "").trim()
  };
}

async function extractQueueMetadataWithAi() {
  readStateFromInputs();
  const apiKey = state.ai?.apiKey;
  if (!apiKey) {
    setMessage("Masukkan API Key Gemini terlebih dahulu untuk memakai Ekstrak AI.");
    return;
  }
  if (!state.queue.length) {
    setMessage("Belum ada antrean surat. Pilih folder terlebih dahulu.");
    return;
  }

  let processed = 0;
  for (let i = 0; i < state.queue.length; i++) {
    const item = state.queue[i];
    const handle = fileHandleMap.get(item.id);
    if (!handle) continue;

    setMessage(`AI membaca surat (${i + 1}/${state.queue.length}): ${item.fileName}...`);

    try {
      const perm = await handle.queryPermission({ mode: "read" });
      if (perm !== "granted") {
        await handle.requestPermission({ mode: "read" });
      }
      const fileObj = await handle.getFile();
      const sig = `${fileObj.name}|${fileObj.size}|${fileObj.lastModified}`;

      let extracted = aiCacheBySignature.get(sig);
      if (!extracted) {
        extracted = await callGeminiExtractNaskah(apiKey, fileObj);
        aiCacheBySignature.set(sig, extracted);
      }

      if (extracted.kode_klasifikasi) {
        item.klasifikasi = extracted.kode_klasifikasi;
        item.nomorNaskah = buildNomorSurat(i, extracted.kode_klasifikasi);
      }
      if (extracted.hal) {
        item.hal = extracted.hal;
      }
      if (extracted.isi_ringkas) {
        item.ringkasan = extracted.isi_ringkas;
      }

      item.note = extracted.kode_klasifikasi
        ? `AI: ${extracted.kode_klasifikasi}`
        : item.note;
      processed += 1;
      await saveState();
      renderQueue();
    } catch (err) {
      item.note = `AI gagal: ${err.message}`;
      await saveState();
      renderQueue();
    }
  }

  setMessage(`Selesai ekstrak AI untuk ${processed}/${state.queue.length} surat.`);
}

function getNextPendingItem() {
  if (state.activeItemId) {
    const current = state.queue.find((q) => q.id === state.activeItemId);
    if (current && current.status !== "done") return current;
  }
  const next =
    state.queue.find((q) => q.status === "pending" || q.status === "review") ||
    null;
  state.activeItemId = next ? next.id : null;
  return next;
}

function getFilteredAndSortedQueue() {
  const filterStatus = state.view?.filterStatus || "all";
  const sortBy = state.view?.sortBy || "index_asc";
  const search = (state.view?.searchText || "").toLowerCase();

  const indexed = state.queue.map((item, originalIndex) => ({
    item,
    originalIndex
  }));

  const filtered = indexed.filter(({ item }) => {
    if (filterStatus === "unprocessed" && item.status === "done") return false;
    if (
      filterStatus !== "all" &&
      filterStatus !== "unprocessed" &&
      item.status !== filterStatus
    ) {
      return false;
    }
    if (search) {
      const hay = `${item.instansi} ${item.fileName} ${item.nomorNaskah} ${item.klasifikasi || ""} ${item.hal || ""}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });

  const statusWeight = (st) => {
    if (st === "review") return 0;
    if (st === "pending") return 1;
    return 2;
  };

  filtered.sort((a, b) => {
    switch (sortBy) {
      case "status_priority": {
        const diff = statusWeight(a.item.status) - statusWeight(b.item.status);
        return diff !== 0 ? diff : a.originalIndex - b.originalIndex;
      }
      case "instansi_asc":
        return a.item.instansi.localeCompare(b.item.instansi, "id");
      case "instansi_desc":
        return b.item.instansi.localeCompare(a.item.instansi, "id");
      case "nomor_asc":
        return a.item.nomorNaskah.localeCompare(b.item.nomorNaskah, "id");
      case "index_asc":
      default:
        return a.originalIndex - b.originalIndex;
    }
  });

  return filtered;
}

function renderQueue() {
  els.queueCount.textContent = String(state.queue.length);

  const doneCount = state.queue.filter((q) => q.status === "done").length;
  const reviewCount = state.queue.filter((q) => q.status === "review").length;
  const pendingCount = state.queue.filter((q) => q.status === "pending").length;
  els.queueSummary.textContent = `Tersimpan: ${doneCount} | Cek: ${reviewCount} | Pending: ${pendingCount}`;

  if (!state.queue.length) {
    els.queueTbody.innerHTML =
      '<tr><td colspan="5" style="text-align:center;color:#64748b;">Belum ada antrean.</td></tr>';
    return;
  }

  const rows = getFilteredAndSortedQueue();
  if (!rows.length) {
    els.queueTbody.innerHTML =
      '<tr><td colspan="5" style="text-align:center;color:#64748b;">Tidak ada item sesuai filter/pencarian.</td></tr>';
    return;
  }

  els.queueTbody.innerHTML = rows
    .map(({ item, originalIndex }) => {
      const isCurrent = item.id === state.activeItemId && item.status !== "done";
      const pillClass =
        item.status === "done"
          ? "st-done"
          : item.status === "review"
          ? "st-review"
          : isCurrent
          ? "st-active"
          : "st-pending";
      const labelStatus =
        item.status === "done"
          ? "Tersimpan"
          : item.status === "review"
          ? "Cek"
          : isCurrent
          ? "Aktif"
          : "Pending";

      const execHistoryText = item.runCount
        ? `Riwayat: ${item.runCount}x${item.lastRunAt ? ` (${item.lastRunAt})` : ""}`
        : "";
      const kodeInfo = item.klasifikasi ? `Kode: ${item.klasifikasi}` : "";

      return `
        <tr>
          <td>${originalIndex + 1}</td>
          <td>
            <div>${escapeHtml(item.nomorNaskah)}</div>
            ${kodeInfo ? `<div style="color:#0f766e;font-size:10px;font-weight:600;">${escapeHtml(kodeInfo)}</div>` : ""}
          </td>
          <td>
            <div><strong>${escapeHtml(item.instansi)}</strong></div>
            <div style="color:#64748b;font-size:10.5px;">${escapeHtml(item.fileName)}</div>
            ${item.hal ? `<div style="color:#334155;font-size:10px;">Hal: ${escapeHtml(item.hal)}</div>` : ""}
            ${execHistoryText ? `<div style="color:#0369a1;font-size:10px;">${escapeHtml(execHistoryText)}</div>` : ""}
            ${item.note ? `<div style="color:#b45309;font-size:10px;">${escapeHtml(item.note)}</div>` : ""}
          </td>
          <td><span class="status-pill ${pillClass}">${labelStatus}</span></td>
          <td>
            <div class="btn-group">
              <button type="button" class="sm" data-action="select" data-id="${item.id}">Pilih</button>
              <button type="button" class="sm primary" data-action="rerun" data-id="${item.id}">Ulang</button>
            </div>
          </td>
        </tr>
      `;
    })
    .join("");
}

function renderKonsepTable() {
  const items = state.konsep?.items || [];
  if (!items.length) {
    els.konsepTbody.innerHTML =
      '<tr><td colspan="4" style="text-align:center;color:#64748b;">Belum ada hasil scan Log Naskah Keluar.</td></tr>';
    return;
  }

  els.konsepTbody.innerHTML = items
    .map((it) => {
      const pillClass =
        it.status === "done"
          ? "st-done"
          : it.status === "review"
          ? "st-review"
          : it.key === state.konsep.activeKey
          ? "st-active"
          : "st-pending";
      const stLabel =
        it.status === "done"
          ? "Terkirim"
          : it.status === "review"
          ? "Cek"
          : it.key === state.konsep.activeKey
          ? "Aktif"
          : "BELUM";

      return `
        <tr>
          <td><input type="checkbox" class="konsep-chk" data-key="${escapeHtml(it.key)}" ${it.selected ? "checked" : ""} /></td>
          <td>${escapeHtml(it.nomor)}</td>
          <td>
            <div>${escapeHtml(it.hal)}</div>
            ${it.note ? `<div style="color:#b45309;font-size:10px;">${escapeHtml(it.note)}</div>` : ""}
          </td>
          <td><span class="status-pill ${pillClass}">${stLabel}</span></td>
        </tr>
      `;
    })
    .join("");
}

function renderLogs() {
  els.logCount.textContent = String(state.logs.length);
  if (!state.logs.length) {
    els.logTbody.innerHTML =
      '<tr><td colspan="4" style="text-align:center;color:#64748b;">Belum ada log pendaftaran.</td></tr>';
    return;
  }

  els.logTbody.innerHTML = state.logs
    .map(
      (log) => `
      <tr>
        <td>${escapeHtml(log.timestamp)}</td>
        <td>${escapeHtml(log.nomorNaskah)}</td>
        <td>
          <div><strong>${escapeHtml(log.instansi)}</strong></div>
          <div style="color:#64748b;font-size:10px;">${escapeHtml(log.fileName)}</div>
        </td>
        <td>${escapeHtml(log.status)}</td>
      </tr>
    `
    )
    .join("");
}

function renderBadge() {
  if (state.isRunning || state.konsep.isRunning) {
    els.runStatusBadge.textContent = "Running";
    els.runStatusBadge.style.background = "#dcfce7";
    els.runStatusBadge.style.color = "#15803d";
  } else {
    els.runStatusBadge.textContent = "Idle";
    els.runStatusBadge.style.background = "#e0f2fe";
    els.runStatusBadge.style.color = "#0369a1";
  }
}

function renderAll() {
  renderBadge();
  renderQueue();
  renderKonsepTable();
  renderLogs();
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function scanDirectory() {
  if (!dirHandle) return;
  fileHandleMap.clear();
  const entries = [];

  for await (const [name, handle] of dirHandle.entries()) {
    if (handle.kind === "file" && /\.(docx|pdf)$/i.test(name)) {
      entries.push({ name, handle });
    }
  }

  entries.sort((a, b) => a.name.localeCompare(b.name, "id"));
  syncPatternRealtime(els.presetKlasifikasi.value);
  readStateFromInputs();

  state.queue = entries.map((entry, idx) => {
    const id = `item_${Date.now()}_${idx}_${entry.name}`;
    fileHandleMap.set(id, entry.handle);
    return {
      id,
      fileName: entry.name,
      instansi: extractInstansiFromFileName(entry.name, state.presets.filePrefix),
      klasifikasi: state.presets.klasifikasi,
      nomorNaskah: buildNomorSurat(idx, state.presets.klasifikasi),
      hal: state.presets.hal,
      ringkasan: state.presets.ringkasan,
      status: "pending",
      note: "",
      runCount: 0,
      retryCount: 0,
      lastRunAt: ""
    };
  });

  state.activeItemId = state.queue[0]?.id || null;
  await saveState();
  renderQueue();
  setMessage(`Ditemukan ${state.queue.length} file surat di folder "${state.folderName}".`);

  if (state.ai?.apiKey && state.ai?.autoExtractOnScan) {
    await extractQueueMetadataWithAi();
  }
}

async function getSrikandiTab() {
  const tabs = await chrome.tabs.query({
    url: [
      "https://srikandi.arsip.go.id/*",
      "https://srikandi-v3-bimtek.arsip.go.id/*"
    ]
  });
  return tabs[0] || null;
}

async function ensureFormTabAndFill(item) {
  readStateFromInputs();
  if (!item) {
    state.isRunning = false;
    await saveState();
    renderBadge();
    setMessage("Semua antrean surat telah selesai diproses.");
    return;
  }

  item.runCount = (Number(item.runCount) || 0) + 1;
  item.lastRunAt = new Date().toLocaleTimeString("id-ID", {
    hour: "2-digit",
    minute: "2-digit"
  });
  state.activeItemId = item.id;
  await saveState();
  renderQueue();

  let tab = await getSrikandiTab();
  if (!tab?.id) {
    tab = await chrome.tabs.create({ url: FORM_URL, active: true });
    setMessage("Membuka halaman Form Registrasi Naskah Keluar...");
    return;
  }

  if (!tab.url || !tab.url.includes("/pembuatan-naskah-keluar/registrasi-naskah-keluar")) {
    await chrome.tabs.update(tab.id, { url: FORM_URL, active: true });
    setMessage("Mengarahkan ke Form Registrasi Naskah Keluar...");
    return;
  }

  let filePayload = null;
  const handle = fileHandleMap.get(item.id);
  if (handle) {
    const perm = await handle.queryPermission({ mode: "read" });
    if (perm !== "granted") {
      await handle.requestPermission({ mode: "read" });
    }
    const fileObj = await handle.getFile();
    const buffer = await fileObj.arrayBuffer();
    const isPdf = fileObj.name.toLowerCase().endsWith(".pdf");
    filePayload = {
      name: fileObj.name,
      type: isPdf
        ? "application/pdf"
        : "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      base64: arrayBufferToBase64(buffer)
    };
  }

  const effectivePresets = {
    ...state.presets,
    klasifikasi: item.klasifikasi || state.presets.klasifikasi,
    hal: item.hal || state.presets.hal,
    ringkasan: item.ringkasan || state.presets.ringkasan
  };

  setMessage(
    `Mengisi form (#${item.runCount}x) untuk: ${item.instansi} (${item.nomorNaskah})...`
  );

  try {
    await chrome.tabs.sendMessage(tab.id, {
      type: "FILL_FORM_ITEM",
      payload: {
        item,
        presets: effectivePresets,
        file: filePayload,
        autoClickSave: state.isRunning && state.presets.autoClickSave
      }
    });
  } catch (err) {
    setMessage("Menunggu content script siap di halaman form...");
  }
}

async function recordLogAndAdvance(item, statusLabel, noteText = "") {
  const nowStr = new Date().toLocaleString("id-ID", { hour12: false });
  state.logs.unshift({
    id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    timestamp: nowStr,
    fileName: item.fileName,
    nomorNaskah: item.nomorNaskah,
    instansi: item.instansi,
    hal: item.hal || state.presets.hal,
    ringkasan: item.ringkasan || state.presets.ringkasan,
    status: statusLabel,
    note: noteText
  });

  item.status = statusLabel === "Tersimpan" ? "done" : "review";
  item.note = noteText;

  const nextItem =
    state.queue.find((q) => q.status === "pending" || q.status === "review") ||
    null;
  state.activeItemId = nextItem ? nextItem.id : null;

  if (!nextItem) {
    state.isRunning = false;
  }

  await saveState();
  renderAll();

  if (state.isRunning && nextItem) {
    setMessage(`Tercatat ke log. Menyiapkan surat berikutnya: ${nextItem.instansi}...`);
    chrome.runtime.sendMessage({ type: "NAVIGATE_TO_FORM", url: FORM_URL });
  } else if (!nextItem) {
    setMessage("Selesai! Seluruh surat pada antrean sudah diproses dan masuk log.");
  }
}

async function resetQueueItems(onlyUnfinished) {
  if (!state.queue.length) {
    setMessage("Belum ada item antrean untuk diulang.");
    return;
  }

  state.isRunning = false;
  let resetCount = 0;

  state.queue.forEach((item) => {
    if (onlyUnfinished && item.status === "done") return;
    item.status = "pending";
    item.note = "";
    item.retryCount = 0;
    resetCount += 1;
  });

  const firstReset =
    state.queue.find((q) => q.status === "pending") || state.queue[0] || null;
  state.activeItemId = firstReset ? firstReset.id : null;

  await saveState();
  renderAll();

  setMessage(
    onlyUnfinished
      ? `${resetCount} item belum/cek direset ke Pending. Riwayat log tetap aman.`
      : `Semua ${resetCount} item direset ke Pending untuk diulang. Riwayat log tetap aman.`
  );
}

async function clearQueueSession() {
  state.isRunning = false;
  state.queue = [];
  state.activeItemId = null;
  state.view.filterStatus = "all";
  state.view.sortBy = "index_asc";
  state.view.searchText = "";
  fileHandleMap.clear();

  syncInputsFromState();
  await saveState();
  renderAll();
  setMessage("Sesi antrean dibersihkan. Pilih folder atau Scan Ulang untuk memulai dari awal.");
}

async function scanLogBelumVerif() {
  const tab = await getSrikandiTab();
  if (!tab?.id || !tab.url?.includes("/pembuatan-naskah-keluar/log-naskah-keluar")) {
    if (tab?.id) {
      await chrome.tabs.update(tab.id, { url: LOG_LIST_URL, active: true });
    } else {
      await chrome.tabs.create({ url: LOG_LIST_URL, active: true });
    }
    setKonsepMessage(
      "Membuka Log Naskah Keluar... Tunggu tabel selesai load lalu klik 'Deteksi Verifikator BELUM'."
    );
    return;
  }

  setKonsepMessage("Menunggu tabel Log Naskah Keluar selesai dimuat...");
  const res = await chrome.tabs.sendMessage(tab.id, {
    type: "SCAN_LOG_VERIFIKATOR_BELUM"
  });
  if (res?.ok) {
    state.konsep.items = (res.items || []).map((it) => ({
      ...it,
      selected: true,
      status: "pending",
      note: ""
    }));
    state.konsep.activeKey = state.konsep.items[0]?.key || null;
    await saveState();
    renderKonsepTable();
    setKonsepMessage(
      `Ditemukan ${state.konsep.items.length} naskah berstatus Verifikator BELUM.`
    );
  }
}

async function runLogKonsepStep() {
  if (!state.konsep.isRunning) return;
  const tab = await getSrikandiTab();
  if (!tab?.id) return;

  if (tab.url?.includes("/pembuatan-naskah-keluar/log-naskah-keluar/detail")) {
    const currentItem =
      state.konsep.items.find((x) => x.key === state.konsep.activeKey) ||
      state.konsep.items.find((x) => x.selected && x.status === "pending");

    if (!currentItem) {
      state.konsep.isRunning = false;
      await saveState();
      renderAll();
      return;
    }

    setKonsepMessage(`Menunggu detail selesai load & klik Kirim Konsep: ${currentItem.nomor}...`);
    const res = await chrome.tabs.sendMessage(tab.id, {
      type: "EXECUTE_KIRIM_KONSEP_LOG_DETAIL"
    });

    if (res?.ok) {
      currentItem.status = "done";
      currentItem.note = "Kirim Konsep berhasil";
    } else {
      currentItem.status = "review";
      currentItem.note = res?.error || "Perlu cek di halaman detail";
    }

    const nextItem =
      state.konsep.items.find((x) => x.selected && x.status === "pending") || null;
    state.konsep.activeKey = nextItem ? nextItem.key : null;

    if (!nextItem) {
      state.konsep.isRunning = false;
      await saveState();
      renderAll();
      setKonsepMessage("Selesai memproses seluruh naskah Kirim Konsep terpilih.");
      return;
    }

    await saveState();
    renderAll();
    setKonsepMessage(`Selesai 1 item. Kembali ke Log Naskah Keluar untuk: ${nextItem.nomor}...`);
    await chrome.tabs.update(tab.id, { url: LOG_LIST_URL, active: true });
    return;
  }

  if (!tab.url?.includes("/pembuatan-naskah-keluar/log-naskah-keluar")) {
    await chrome.tabs.update(tab.id, { url: LOG_LIST_URL, active: true });
    return;
  }

  const nextItem =
    state.konsep.items.find(
      (x) => x.key === state.konsep.activeKey && x.selected && x.status === "pending"
    ) || state.konsep.items.find((x) => x.selected && x.status === "pending");

  if (!nextItem) {
    state.konsep.isRunning = false;
    await saveState();
    renderAll();
    setKonsepMessage("Tidak ada item terpilih berstatus BELUM yang perlu dikirim konsep.");
    return;
  }

  state.konsep.activeKey = nextItem.key;
  await saveState();
  renderKonsepTable();
  setKonsepMessage(`Membuka detail (klik Lihat) untuk: ${nextItem.nomor}...`);

  await chrome.tabs.sendMessage(tab.id, {
    type: "CLICK_LIHAT_LOG_ITEM",
    key: nextItem.key
  });
}

async function startKonsepBatch(onlySelected) {
  if (!state.konsep.items.length) {
    setKonsepMessage("Klik 'Deteksi Verifikator BELUM' terlebih dahulu.");
    return;
  }
  state.konsep.items.forEach((it) => {
    if (!onlySelected) {
      it.selected = true;
    }
    if (it.selected && it.status !== "done") {
      it.status = "pending";
      it.note = "";
    }
  });
  const first = state.konsep.items.find((it) => it.selected && it.status === "pending");
  if (!first) {
    setKonsepMessage("Semua item terpilih sudah berstatus Terkirim.");
    return;
  }
  state.konsep.activeKey = first.key;
  state.konsep.isRunning = true;
  await saveState();
  renderAll();
  await runLogKonsepStep();
}

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === "FORM_READY") {
    if (state.isRunning) {
      const current = getNextPendingItem();
      ensureFormTabAndFill(current);
    }
  } else if (message?.type === "LOG_KONSEP_DETAIL_READY") {
    if (state.konsep.isRunning) {
      runLogKonsepStep();
    }
  } else if (message?.type === "LOG_KONSEP_LIST_READY") {
    if (state.konsep.isRunning) {
      setTimeout(() => runLogKonsepStep(), 1000);
    }
  } else if (message?.type === "FORM_FILL_RESULT") {
    const { itemId, ok, warnings, clickedSave } = message.payload || {};
    const target = state.queue.find((q) => q.id === itemId);
    if (!target) return;

    const warnText = warnings?.join(" | ") || "";
    if (warnText) {
      target.note = warnText;
    }

    if (state.isRunning && !ok && (Number(target.retryCount) || 0) < MAX_AUTO_RETRY) {
      target.retryCount = (Number(target.retryCount) || 0) + 1;
      target.status = "pending";
      state.activeItemId = target.id;
      saveState();
      renderQueue();
      setMessage(
        `Gagal/kurang lengkap pada "${target.instansi}" (${warnText}). Ulang ke-${target.retryCount}/${MAX_AUTO_RETRY}...`
      );
      ensureFormTabAndFill(target);
      return;
    }

    if (clickedSave) {
      recordLogAndAdvance(
        target,
        ok ? "Tersimpan" : "Perlu Cek",
        warnText
      );
    } else {
      target.status = ok ? "pending" : "review";
      saveState();
      renderQueue();
      setMessage(
        ok
          ? `Form terisi lengkap untuk "${target.instansi}". Silakan cek & klik Simpan.`
          : `Form terisi sebagian untuk "${target.instansi}": ${warnText}`
      );
    }
  }
});

// Sinkronisasi realtime langsung saat Klasifikasi diubah
const handleKlasifikasiRealtimeChange = async () => {
  const prevKode = state.presets.klasifikasi;
  const kodeBaru = els.presetKlasifikasi.value.trim();

  syncPatternRealtime(kodeBaru);
  readStateFromInputs();

  state.queue.forEach((item, idx) => {
    if (item.status === "pending" && (!item.klasifikasi || item.klasifikasi === prevKode)) {
      item.klasifikasi = kodeBaru;
      item.nomorNaskah = buildNomorSurat(idx, kodeBaru);
    }
  });

  renderQueue();
  await saveState();
};

els.presetKlasifikasi.addEventListener("input", handleKlasifikasiRealtimeChange);
els.presetKlasifikasi.addEventListener("change", handleKlasifikasiRealtimeChange);

els.nomorPattern.addEventListener("input", async () => {
  readStateFromInputs();
  await saveState();
});

els.btnToggleApiKey.addEventListener("click", () => {
  const isPwd = els.geminiApiKey.type === "password";
  els.geminiApiKey.type = isPwd ? "text" : "password";
  els.btnToggleApiKey.textContent = isPwd ? "Sembunyi" : "Lihat";
});

els.geminiApiKey.addEventListener("change", async () => {
  readStateFromInputs();
  await saveState();
});

els.autoExtractOnScan.addEventListener("change", async () => {
  readStateFromInputs();
  await saveState();
});

els.btnExtractWithAi.addEventListener("click", async () => {
  await extractQueueMetadataWithAi();
});

els.btnPickFolder.addEventListener("click", async () => {
  try {
    dirHandle = await window.showDirectoryPicker({ mode: "read" });
    state.folderName = dirHandle.name;
    await scanDirectory();
  } catch (err) {
    if (err?.name !== "AbortError") {
      setMessage(`Gagal membuka folder: ${err.message}`);
    }
  }
});

els.btnRefreshFolder.addEventListener("click", async () => {
  if (!dirHandle) {
    setMessage("Pilih folder terlebih dahulu melalui tombol 'Pilih Folder Output'.");
    return;
  }
  await scanDirectory();
});

els.btnStartLoop.addEventListener("click", async () => {
  readStateFromInputs();
  state.isRunning = true;
  const next = getNextPendingItem();
  await saveState();
  renderBadge();
  await ensureFormTabAndFill(next);
});

els.btnPauseLoop.addEventListener("click", async () => {
  state.isRunning = false;
  await saveState();
  renderBadge();
  setMessage("Mode bulk dijeda (Pause).");
});

els.btnFillCurrent.addEventListener("click", async () => {
  readStateFromInputs();
  const current = getNextPendingItem();
  await saveState();
  await ensureFormTabAndFill(current);
});

els.btnResetUnfinished.addEventListener("click", async () => {
  await resetQueueItems(true);
});

els.btnResetAll.addEventListener("click", async () => {
  await resetQueueItems(false);
});

els.btnClearQueue.addEventListener("click", async () => {
  await clearQueueSession();
});

els.btnGoForm.addEventListener("click", async () => {
  const tab = await getSrikandiTab();
  if (tab?.id) {
    await chrome.tabs.update(tab.id, { url: FORM_URL, active: true });
  } else {
    await chrome.tabs.create({ url: FORM_URL, active: true });
  }
});

els.btnGoLogNaskah.addEventListener("click", async () => {
  const tab = await getSrikandiTab();
  if (tab?.id) {
    await chrome.tabs.update(tab.id, { url: LOG_LIST_URL, active: true });
  } else {
    await chrome.tabs.create({ url: LOG_LIST_URL, active: true });
  }
});

els.btnScanLogBelum.addEventListener("click", async () => {
  await scanLogBelumVerif();
});

els.btnSendKonsepSelected.addEventListener("click", async () => {
  await startKonsepBatch(true);
});

els.btnSendKonsepAllBelum.addEventListener("click", async () => {
  await startKonsepBatch(false);
});

els.btnStopKonsep.addEventListener("click", async () => {
  state.konsep.isRunning = false;
  await saveState();
  renderBadge();
  setKonsepMessage("Proses Kirim Konsep dihentikan.");
});

els.checkAllKonsep.addEventListener("change", async (e) => {
  const checked = Boolean(e.target.checked);
  state.konsep.items.forEach((it) => {
    it.selected = checked;
  });
  await saveState();
  renderKonsepTable();
});

els.konsepTbody.addEventListener("change", async (e) => {
  const chk = e.target.closest("input.konsep-chk");
  if (!chk) return;
  const key = chk.getAttribute("data-key");
  const item = state.konsep.items.find((it) => it.key === key);
  if (item) {
    item.selected = Boolean(chk.checked);
    await saveState();
  }
});

els.filterStatus.addEventListener("change", async () => {
  readStateFromInputs();
  await saveState();
  renderQueue();
});

els.sortQueue.addEventListener("change", async () => {
  readStateFromInputs();
  await saveState();
  renderQueue();
});

els.searchQueue.addEventListener("input", async () => {
  readStateFromInputs();
  await saveState();
  renderQueue();
});

els.queueTbody.addEventListener("click", async (e) => {
  const btn = e.target.closest("button[data-action]");
  if (!btn) return;
  const action = btn.getAttribute("data-action");
  const id = btn.getAttribute("data-id");
  const found = state.queue.find((q) => q.id === id);
  if (!found) return;

  found.status = "pending";
  found.note = "";
  found.retryCount = 0;
  state.activeItemId = found.id;
  await saveState();
  renderQueue();

  if (action === "rerun") {
    await ensureFormTabAndFill(found);
  } else {
    setMessage(`Item aktif dipilih: ${found.instansi}`);
  }
});

els.btnExportCsv.addEventListener("click", () => {
  if (!state.logs.length) {
    setMessage("Belum ada data log untuk di-export.");
    return;
  }
  const headers = [
    "timestamp",
    "nomor_naskah",
    "instansi_tujuan",
    "file_name",
    "hal",
    "isi_ringkas",
    "status",
    "catatan"
  ];
  const rows = state.logs.map((r) =>
    headers
      .map((h) => {
        const key =
          h === "instansi_tujuan"
            ? "instansi"
            : h === "isi_ringkas"
            ? "ringkasan"
            : h === "catatan"
            ? "note"
            : h;
        return `"${String(r[key] || "").replace(/"/g, '""')}"`;
      })
      .join(",")
  );
  const csv = [headers.join(","), ...rows].join("\n");
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `log_registrasi_naskah_keluar_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
});

els.btnClearLog.addEventListener("click", async () => {
  state.logs = [];
  await saveState();
  renderLogs();
  setMessage("Log pendaftaran dihapus.");
});

loadState();