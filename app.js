const ADMIN_PASSWORD = "bra$ov4";
const SUPABASE_URL = "https://pkonooojzkngdyrvgvhp.supabase.co";
const SUPABASE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InBrb25vb29qemtuZ2R5cnZndmhwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTA1MzkxMTUsImV4cCI6MjEwNjExNTExNX0.vHPjzyuPEvmJ24Sx3tH7WRYkNyru559pGt3JgGymBL8";
const STORAGE_BUCKET = "media-covers";
const TABLE_NAME = "vinuri";

const STATUS_OPTIONS = ["STOC", "EPUIZAT"];
const CULOARE_OPTIONS = ["Roșu", "Alb", "Rose", "Spumant", "Desert / Licoros"];
const TIP_ZAHAR_OPTIONS = ["Sec", "Demisec", "Demidulce", "Dulce", "Brut", "Extra Brut"];

const sb = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

let isAdmin = false;
let currentStatusTab = "Toate";
let activeFilters = { culoare: "Toate", tip_zahar: "Toate", an: "Toate", text1: "", text2: "" };
let currentSortKey = "nume_vin";
let currentSortOrder = "asc";
let currentDetailsIndex = null;
let currentViewMode = "table";
let vinuriList = [];

/* --- Utilitare generale --- */

function escapeHtml(value) {
    if (value === null || value === undefined) return "";
    return String(value)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function safeExternalUrl(url) {
    if (!url) return null;
    const trimmed = String(url).trim();
    return /^https?:\/\//i.test(trimmed) ? trimmed : null;
}

function cleanTextOrNull(val) {
    if (val === null || val === undefined) return null;
    const trimmed = String(val).trim();
    return trimmed === "" || trimmed === "-" ? null : trimmed;
}

function cleanYearOrNull(val) {
    const cleaned = cleanTextOrNull(val);
    return cleaned ? cleaned.slice(0, 15) : null;
}

function cleanPriceOrNull(val) {
    const cleaned = cleanTextOrNull(val);
    if (!cleaned) return null;
    const normalized = cleaned.replace(",", ".").replace(/[^0-9.]/g, "");
    if (!normalized) return null;
    const num = parseFloat(normalized);
    if (!Number.isFinite(num) || num < 0) return null;
    return Math.round(num * 100) / 100;
}

function cleanDateOrNull(val) {
    const cleaned = cleanTextOrNull(val);
    if (!cleaned) return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(cleaned)) return cleaned;
    const roMatch = cleaned.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
    if (roMatch) {
        const d = roMatch[1].padStart(2, "0");
        const m = roMatch[2].padStart(2, "0");
        const y = roMatch[3];
        return `${y}-${m}-${d}`;
    }
    return null;
}

function formatDateRo(isoDate) {
    if (!isoDate) return "";
    const parts = String(isoDate).split("-");
    if (parts.length !== 3) return isoDate;
    return `${parts[2]}.${parts[1]}.${parts[0]}`;
}

function formatPriceValue(pret) {
    if (pret === null || pret === undefined || pret === "") return "";
    const num = Number(pret);
    if (!Number.isFinite(num)) return "";
    return Number.isInteger(num) ? `${num} lei` : `${num.toFixed(2).replace(".", ",")} lei`;
}

function formatPriceInfo(pret, dataPret) {
    const p = formatPriceValue(pret);
    const d = formatDateRo(dataPret);
    if (p && d) return `${p} (${d})`;
    if (p) return p;
    if (d) return `Data: ${d}`;
    return "-";
}

function normalizeForMatch(str) {
    return String(str || "")
        .trim()
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "");
}

function matchOption(val, options, fallback) {
    const norm = normalizeForMatch(val);
    if (!norm || norm === "-") return fallback;
    const exact = options.find(opt => normalizeForMatch(opt) === norm);
    if (exact) return exact;
    const partial = options.find(opt => normalizeForMatch(opt).includes(norm) || norm.includes(normalizeForMatch(opt)));
    return partial || fallback;
}

function getUniqueYears() {
    const set = new Set();
    vinuriList.forEach(v => {
        const val = cleanTextOrNull(v.an);
        if (val) set.add(val);
    });
    return Array.from(set).sort((a, b) => (parseInt(b, 10) || 0) - (parseInt(a, 10) || 0) || b.localeCompare(a, "ro"));
}

function generateNextCode() {
    let maxNum = 0;
    vinuriList.forEach(item => {
        if (item.cod && item.cod.startsWith("V26-")) {
            const num = parseInt(item.cod.slice(4), 10);
            if (!isNaN(num) && num > maxNum) maxNum = num;
        }
    });
    return "V26-" + String(maxNum + 1).padStart(3, "0");
}

function buildSelectOptionsHTML(options, selected = "Toate", includeAll = true) {
    let html = includeAll ? `<option value="Toate">Toate</option>` : "";
    options.forEach(opt => {
        const safe = escapeHtml(opt);
        const sel = opt === selected ? " selected" : "";
        html += `<option value="${safe}"${sel}>${safe}</option>`;
    });
    return html;
}

function renderStatusBadge(status, small = false) {
    const sizeCls = small ? "text-[10px] px-2 py-0.5" : "text-xs px-2.5 py-0.5";
    const toneCls = status === "STOC"
        ? "bg-green-900/60 text-green-300 border-green-700"
        : "bg-red-900/60 text-red-300 border-red-700";
    return `<span class="${sizeCls} rounded border font-bold tracking-wide ${toneCls}">${escapeHtml(status || "STOC")}</span>`;
}

function renderColorBadge(culoare, small = false) {
    const sizeCls = small ? "text-[10px] px-2 py-0.5" : "text-xs px-2.5 py-0.5";
    const map = {
        "Roșu": "bg-rose-950/80 text-rose-200 border-rose-800",
        "Alb": "bg-amber-950/60 text-amber-200 border-amber-700",
        "Rose": "bg-pink-950/60 text-pink-200 border-pink-800",
        "Spumant": "bg-yellow-900/40 text-yellow-200 border-yellow-700",
        "Desert / Licoros": "bg-purple-950/70 text-purple-200 border-purple-800"
    };
    const tone = map[culoare] || "bg-gray-800 text-gray-200 border-gray-700";
    return `<span class="${sizeCls} rounded border font-semibold ${tone}">${escapeHtml(culoare || "Roșu")}</span>`;
}

/* --- Operații Supabase --- */

async function loadDatabase() {
    const { data, error } = await sb
        .from(TABLE_NAME)
        .select("*")
        .order("nume_vin", { ascending: true });

    if (error) {
        alert("Eroare la încărcarea datelor din Supabase: " + error.message);
        return false;
    }
    vinuriList = data || [];
    return true;
}

async function persistItem(item) {
    const { data, error } = await sb
        .from(TABLE_NAME)
        .upsert(item, { onConflict: "cod" })
        .select()
        .single();

    if (error) {
        alert("Eroare la salvarea datelor în Supabase:\n" + error.message);
        return { ok: false, error };
    }
    return { ok: true, data: data || item };
}

async function persistBatch(items) {
    const { data, error } = await sb
        .from(TABLE_NAME)
        .upsert(items, { onConflict: "cod" })
        .select();

    if (error) {
        alert("Eroare la importul datelor în Supabase:\n" + error.message);
        return { ok: false, error };
    }
    return { ok: true, data: data || items };
}

async function removeItem(cod) {
    const { error } = await sb
        .from(TABLE_NAME)
        .delete()
        .eq("cod", cod);

    if (error) {
        alert("Eroare la ștergerea din Supabase:\n" + error.message);
        return { ok: false, error };
    }
    return { ok: true };
}

/* --- Taburi Status, Filtre și Sortare --- */

function switchStatusTab(tab) {
    currentStatusTab = tab;
    ["Toate", "STOC", "EPUIZAT"].forEach(t => {
        const btn = document.getElementById(`tab-${t}`);
        if (!btn) return;
        btn.className = t === tab
            ? "px-5 py-2 rounded-lg text-sm font-bold uppercase transition whitespace-nowrap bg-rose-700 text-white shadow-md cursor-pointer"
            : "px-5 py-2 rounded-lg text-sm font-bold uppercase transition whitespace-nowrap bg-[#3a1022]/80 text-rose-200/80 hover:bg-[#4c152d] cursor-pointer";
    });
    renderResults();
}

function buildFiltersUI() {
    const container = document.getElementById("filters-container");
    if (!container) return;
    const aniUnici = getUniqueYears();

    container.innerHTML = `
        <div class="flex flex-col shrink-0 min-w-[140px]">
            <label class="text-[11px] font-bold text-rose-200/80 uppercase tracking-wider mb-1">Culoare</label>
            <select id="filter-culoare" class="w-full px-3 py-1.5 bg-[#19060f] border border-rose-900/70 rounded-lg text-sm text-white focus:outline-none focus:border-rose-500">
                ${buildSelectOptionsHTML(CULOARE_OPTIONS, activeFilters.culoare || "Toate")}
            </select>
        </div>
        <div class="flex flex-col shrink-0 min-w-[130px]">
            <label class="text-[11px] font-bold text-rose-200/80 uppercase tracking-wider mb-1">Tip (zahăr)</label>
            <select id="filter-zahar" class="w-full px-3 py-1.5 bg-[#19060f] border border-rose-900/70 rounded-lg text-sm text-white focus:outline-none focus:border-rose-500">
                ${buildSelectOptionsHTML(TIP_ZAHAR_OPTIONS, activeFilters.tip_zahar || "Toate")}
            </select>
        </div>
        <div class="flex flex-col shrink-0 min-w-[110px]">
            <label class="text-[11px] font-bold text-rose-200/80 uppercase tracking-wider mb-1">An recoltă</label>
            <select id="filter-an" class="w-full px-3 py-1.5 bg-[#19060f] border border-rose-900/70 rounded-lg text-sm text-white focus:outline-none focus:border-rose-500">
                ${buildSelectOptionsHTML(aniUnici, activeFilters.an || "Toate")}
            </select>
        </div>
        <div class="flex flex-col flex-1 min-w-[170px]">
            <label class="text-[11px] font-bold text-rose-200/80 uppercase tracking-wider mb-1">Soi / Țară / Regiune</label>
            <input type="text" id="filter-text1" value="${escapeHtml(activeFilters.text1 || "")}" placeholder="Caută soi sau regiune..." class="w-full px-3 py-1.5 bg-[#19060f] border border-rose-900/70 rounded-lg text-sm text-white placeholder-rose-300/40 focus:outline-none focus:border-rose-500">
        </div>
        <div class="flex flex-col flex-1 min-w-[180px]">
            <label class="text-[11px] font-bold text-rose-200/80 uppercase tracking-wider mb-1">Denumire / Cramă</label>
            <input type="text" id="filter-text2" value="${escapeHtml(activeFilters.text2 || "")}" placeholder="Caută vin sau cramă..." class="w-full px-3 py-1.5 bg-[#19060f] border border-rose-900/70 rounded-lg text-sm text-white placeholder-rose-300/40 focus:outline-none focus:border-rose-500">
        </div>
    `;
}

function handleSearch(event) {
    event.preventDefault();
    activeFilters = {
        culoare: document.getElementById("filter-culoare")?.value || "Toate",
        tip_zahar: document.getElementById("filter-zahar")?.value || "Toate",
        an: document.getElementById("filter-an")?.value || "Toate",
        text1: (document.getElementById("filter-text1")?.value || "").trim().toLowerCase(),
        text2: (document.getElementById("filter-text2")?.value || "").trim().toLowerCase()
    };
    renderResults();
}

function resetCriteria() {
    activeFilters = { culoare: "Toate", tip_zahar: "Toate", an: "Toate", text1: "", text2: "" };
    buildFiltersUI();
    renderResults();
}

function getSortIndicator(key) {
    if (currentSortKey !== key) return '<span class="text-gray-600 ml-1 text-[10px]">▲▼</span>';
    return currentSortOrder === "asc"
        ? '<span class="text-rose-400 ml-1">▲</span>'
        : '<span class="text-rose-400 ml-1">▼</span>';
}

function buildTableHeaderUI() {
    const headerRow = document.getElementById("table-header-row");
    if (!headerRow) return;
    const actionsHtml = isAdmin ? `<th class="p-3 text-center w-28">Acțiuni</th>` : "";

    headerRow.innerHTML = `
        <th class="p-3 sortable" onclick="handleHeaderSort('nume_vin')">Denumire vin ${getSortIndicator("nume_vin")}</th>
        <th class="p-3 sortable" onclick="handleHeaderSort('producator')">Cramă / Producător ${getSortIndicator("producator")}</th>
        <th class="p-3 sortable w-28" onclick="handleHeaderSort('culoare')">Culoare ${getSortIndicator("culoare")}</th>
        <th class="p-3 sortable w-24" onclick="handleHeaderSort('tip_zahar')">Tip ${getSortIndicator("tip_zahar")}</th>
        <th class="p-3 sortable w-20" onclick="handleHeaderSort('an')">An ${getSortIndicator("an")}</th>
        <th class="p-3 sortable w-32" onclick="handleHeaderSort('pret')">Preț ${getSortIndicator("pret")}</th>
        <th class="p-3 sortable w-24 text-center" onclick="handleHeaderSort('status')">Status ${getSortIndicator("status")}</th>
        <th class="p-3 text-center w-24">Detalii</th>
        ${actionsHtml}
    `;
}

function handleHeaderSort(key) {
    if (currentSortKey === key) {
        currentSortOrder = currentSortOrder === "asc" ? "desc" : "asc";
    } else {
        currentSortKey = key;
        currentSortOrder = "asc";
    }
    buildTableHeaderUI();
    renderResults();
}

/* --- Comutator Tabel / Carduri --- */

function getInitialViewMode() {
    try {
        const saved = localStorage.getItem("vinoteca_view_mode");
        if (saved === "table" || saved === "cards") return saved;
    } catch (_) {}
    return window.innerWidth < 640 ? "cards" : "table";
}

function updateViewModeUI() {
    const tableBtn = document.getElementById("view-btn-table");
    const cardsBtn = document.getElementById("view-btn-cards");
    const tableContainer = document.getElementById("table-container");
    const cardsContainer = document.getElementById("cards-container");
    if (!tableBtn || !cardsBtn || !tableContainer || !cardsContainer) return;

    const activeCls = "px-3 py-1 rounded-md text-xs font-bold transition cursor-pointer flex items-center gap-1.5 bg-rose-700 text-white shadow";
    const idleCls = "px-3 py-1 rounded-md text-xs font-bold transition cursor-pointer flex items-center gap-1.5 text-gray-400 hover:text-white";

    if (currentViewMode === "cards") {
        cardsBtn.className = activeCls;
        tableBtn.className = idleCls;
        tableContainer.classList.add("hidden");
        cardsContainer.classList.remove("hidden");
        cardsContainer.classList.add("grid");
    } else {
        tableBtn.className = activeCls;
        cardsBtn.className = idleCls;
        tableContainer.classList.remove("hidden");
        cardsContainer.classList.add("hidden");
        cardsContainer.classList.remove("grid");
    }
}

function setViewMode(mode, persist = true) {
    currentViewMode = mode === "cards" ? "cards" : "table";
    if (persist) {
        try {
            localStorage.setItem("vinoteca_view_mode", currentViewMode);
        } catch (_) {}
    }
    updateViewModeUI();
    renderResults();
}

function renderWineCard(item, originalIndex) {
    const editBtn = isAdmin ? `
        <button type="button" onclick="quickToggleStatus(${originalIndex})" class="px-2.5 py-1 bg-[#3d1225] hover:bg-[#4e1730] text-amber-300 text-xs font-bold rounded-lg transition cursor-pointer" title="Comută STOC / EPUIZAT">
            <i class="fa-solid fa-arrows-rotate"></i>
        </button>
        <button type="button" onclick="openModal('edit', ${originalIndex})" class="px-2.5 py-1 bg-[#3d1225] hover:bg-[#4e1730] text-rose-200 text-xs font-bold rounded-lg transition cursor-pointer" title="Modifică">
            <i class="fa-solid fa-pen-to-square"></i>
        </button>
    ` : "";

    return `
        <article class="bg-[#1d0711]/85 border border-rose-900/60 hover:border-rose-500/70 rounded-2xl p-4 flex flex-col justify-between gap-3 shadow-md transition">
            <div class="flex gap-4 items-start">
                <button type="button" onclick="showDetails(${originalIndex})" class="w-24 h-36 shrink-0 bg-[#14050c] border border-rose-900/60 rounded-xl overflow-hidden flex items-center justify-center relative cursor-pointer group" title="Vezi detalii">
                    <i class="card-img-placeholder fa-regular fa-image text-2xl text-rose-800 group-hover:text-rose-400 transition"></i>
                    <img class="card-img hidden absolute inset-0 w-full h-full object-cover" data-img-url="${escapeHtml(item.url_img || "")}" src="" alt="${escapeHtml(item.nume_vin)}">
                </button>
                <div class="flex-1 min-w-0 space-y-1.5">
                    <button type="button" onclick="showDetails(${originalIndex})" class="text-left text-sm sm:text-base font-bold text-white hover:text-rose-300 transition leading-snug line-clamp-2 cursor-pointer">
                        ${escapeHtml(item.nume_vin || "-")}
                    </button>
                    <p class="text-xs text-rose-100/85 font-medium truncate">${escapeHtml(item.producator || "-")}</p>
                    <div class="flex flex-wrap items-center gap-1.5 pt-0.5">
                        ${renderColorBadge(item.culoare, true)}
                        <span class="text-[10px] bg-[#3a1022] text-rose-100 px-2 py-0.5 rounded font-semibold">${escapeHtml(item.tip_zahar || "Sec")}</span>
                        ${item.an ? `<span class="text-[10px] bg-[#3a1022] text-rose-200 px-2 py-0.5 rounded font-mono">${escapeHtml(item.an)}</span>` : ""}
                        ${renderStatusBadge(item.status, true)}
                    </div>
                    <div class="text-xs text-rose-200/75 space-y-0.5 pt-1">
                        ${item.soi ? `<p class="truncate"><span class="text-rose-300/60">Soi:</span> ${escapeHtml(item.soi)}</p>` : ""}
                        ${item.tara_regiune ? `<p class="truncate"><span class="text-rose-300/60">Origine:</span> ${escapeHtml(item.tara_regiune)}</p>` : ""}
                        ${(item.pret !== null && item.pret !== undefined) || item.data_pret ? `<p class="truncate"><span class="text-rose-300/60">Preț:</span> ${escapeHtml(formatPriceInfo(item.pret, item.data_pret))}</p>` : ""}
                        ${item.asocieri_culinare ? `<p class="truncate"><span class="text-rose-300/60">Asocieri:</span> ${escapeHtml(item.asocieri_culinare)}</p>` : ""}
                    </div>
                </div>
            </div>
            <div class="border-t border-rose-900/50 pt-2.5 flex items-center justify-end gap-1.5">
                <button type="button" onclick="showDetails(${originalIndex})" class="px-3 py-1 bg-rose-800 hover:bg-rose-700 border border-rose-700 text-white text-xs font-bold rounded-lg transition cursor-pointer">
                    <i class="fa-solid fa-eye mr-1"></i> Vezi
                </button>
                ${editBtn}
            </div>
        </article>
    `;
}

function renderResults() {
    const tbody = document.getElementById("data-tbody");
    const cardsContainer = document.getElementById("cards-container");
    if (!tbody || !cardsContainer) return;

    tbody.innerHTML = "";
    cardsContainer.innerHTML = "";

    const filteredList = vinuriList.filter(item => {
        if (currentStatusTab !== "Toate" && item.status !== currentStatusTab) return false;
        if (activeFilters.culoare !== "Toate" && item.culoare !== activeFilters.culoare) return false;
        if (activeFilters.tip_zahar !== "Toate" && item.tip_zahar !== activeFilters.tip_zahar) return false;
        if (activeFilters.an !== "Toate" && item.an !== activeFilters.an) return false;
        if (activeFilters.text1) {
            const hay1 = `${item.soi || ""} ${item.tara_regiune || ""}`.toLowerCase();
            if (!hay1.includes(activeFilters.text1)) return false;
        }
        if (activeFilters.text2) {
            const hay2 = `${item.nume_vin || ""} ${item.producator || ""}`.toLowerCase();
            if (!hay2.includes(activeFilters.text2)) return false;
        }
        return true;
    });

    filteredList.sort((a, b) => {
        if (currentSortKey === "pret") {
            const numA = a.pret !== null && a.pret !== undefined ? Number(a.pret) : -1;
            const numB = b.pret !== null && b.pret !== undefined ? Number(b.pret) : -1;
            return currentSortOrder === "asc" ? numA - numB : numB - numA;
        }
        const valA = a[currentSortKey] ? String(a[currentSortKey]).trim() : "";
        const valB = b[currentSortKey] ? String(b[currentSortKey]).trim() : "";
        return currentSortOrder === "asc"
            ? valA.localeCompare(valB, "ro", { sensitivity: "base" })
            : valB.localeCompare(valA, "ro", { sensitivity: "base" });
    });

    if (filteredList.length === 0) {
        if (currentViewMode === "cards") {
            cardsContainer.innerHTML = `
                <div class="col-span-full text-center py-8 text-sm text-rose-200/75 bg-[#1b0710]/60 rounded-xl border border-rose-900/50">
                    Nu există vinuri care să corespundă criteriilor selectate.
                </div>
            `;
        } else {
            tbody.innerHTML = `
                <tr>
                    <td colspan="9" class="p-6 text-center text-sm text-rose-200/75">
                        Nu există vinuri care să corespundă criteriilor selectate.
                    </td>
                </tr>
            `;
        }
    } else if (currentViewMode === "cards") {
        filteredList.forEach(item => {
            const originalIndex = vinuriList.findIndex(x => x.cod === item.cod);
            const wrapper = document.createElement("div");
            wrapper.innerHTML = renderWineCard(item, originalIndex).trim();
            const cardEl = wrapper.firstElementChild;
            if (!cardEl) return;

            const imgEl = cardEl.querySelector(".card-img");
            const placeholderEl = cardEl.querySelector(".card-img-placeholder");
            const imgUrl = imgEl ? imgEl.getAttribute("data-img-url") : "";
            if (imgEl) applyImageLoader(imgEl, [placeholderEl], imgUrl);

            cardsContainer.appendChild(cardEl);
        });
    } else {
        filteredList.forEach(item => {
            const originalIndex = vinuriList.findIndex(x => x.cod === item.cod);
            const tr = document.createElement("tr");
            tr.className = "hover:bg-[#3a1022]/50 transition border-b border-rose-900/40 align-middle";

            const actionTd = isAdmin ? `
                <td class="p-3 text-center whitespace-nowrap space-x-1">
                    <button type="button" onclick="quickToggleStatus(${originalIndex})" class="p-1.5 text-amber-300 hover:bg-[#4c152d] rounded-lg transition cursor-pointer" title="Comută STOC / EPUIZAT">
                        <i class="fa-solid fa-arrows-rotate"></i>
                    </button>
                    <button type="button" onclick="openModal('edit', ${originalIndex})" class="p-1.5 text-rose-200 hover:bg-[#4c152d] rounded-lg transition cursor-pointer" title="Modifică">
                        <i class="fa-solid fa-pen-to-square"></i>
                    </button>
                </td>
            ` : "";

            tr.innerHTML = `
                <td class="p-3 font-semibold text-white">
                    <button type="button" onclick="showDetails(${originalIndex})" class="text-left hover:text-rose-300 transition cursor-pointer">
                        ${escapeHtml(item.nume_vin || "-")}
                    </button>
                </td>
                <td class="p-3 text-xs text-rose-100/90">${escapeHtml(item.producator || "-")}</td>
                <td class="p-3 text-xs">${renderColorBadge(item.culoare, true)}</td>
                <td class="p-3 text-xs text-rose-100/90">${escapeHtml(item.tip_zahar || "-")}</td>
                <td class="p-3 text-xs text-rose-200/80 font-mono">${escapeHtml(item.an || "-")}</td>
                <td class="p-3 text-xs text-rose-100/90">${escapeHtml(formatPriceInfo(item.pret, item.data_pret))}</td>
                <td class="p-3 text-center">${renderStatusBadge(item.status, true)}</td>
                <td class="p-3 text-center whitespace-nowrap">
                    <button type="button" onclick="showDetails(${originalIndex})" class="px-3 py-1 bg-rose-800 hover:bg-rose-700 border border-rose-700 text-white text-xs font-bold rounded-lg transition cursor-pointer">
                        <i class="fa-solid fa-eye mr-1"></i> Vezi
                    </button>
                </td>
                ${actionTd}
            `;
            tbody.appendChild(tr);
        });
    }

    const label = filteredList.length === 1 ? "vin identificat" : "vinuri identificate";
    document.getElementById("item-count").textContent = `${filteredList.length} ${label}`;
}

/* --- Mod Admin --- */

function toggleAdminMode() {
    if (!isAdmin) {
        document.getElementById("password-modal").classList.remove("hidden");
        document.getElementById("password-input").value = "";
        setTimeout(() => document.getElementById("password-input").focus(), 100);
    } else {
        isAdmin = false;
        setAdminUI(false);
        buildTableHeaderUI();
        renderResults();
    }
}

function closePasswordModal() {
    document.getElementById("password-modal").classList.add("hidden");
    document.getElementById("password-input").value = "";
}

function verifyAdminPassword() {
    const pass = document.getElementById("password-input").value;
    if (pass === ADMIN_PASSWORD) {
        isAdmin = true;
        setAdminUI(true);
        closePasswordModal();
        buildTableHeaderUI();
        renderResults();
    } else {
        alert("Parolă incorectă!");
        document.getElementById("password-input").value = "";
        document.getElementById("password-input").focus();
    }
}

function setAdminUI(enabled) {
    const toggleBtn = document.getElementById("admin-toggle-btn");
    const addBtn = document.getElementById("add-new-btn");
    const badge = document.getElementById("admin-badge");

    if (enabled) {
        toggleBtn.innerHTML = '<i class="fa-solid fa-right-from-bracket mr-1.5"></i> Blocare date';
        toggleBtn.className = "px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-sm font-semibold rounded-xl transition shadow-lg shadow-red-950/30 whitespace-nowrap cursor-pointer";
        addBtn.classList.remove("hidden");
        badge.classList.remove("hidden");
    } else {
        toggleBtn.innerHTML = '<i class="fa-solid fa-lock-open mr-1.5"></i> Actualizare date';
        toggleBtn.className = "px-4 py-2 bg-rose-700 hover:bg-rose-800 text-white text-sm font-semibold rounded-xl transition shadow-lg shadow-rose-950/30 whitespace-nowrap cursor-pointer";
        addBtn.classList.add("hidden");
        badge.classList.add("hidden");
        closeModal();
    }
}

async function quickToggleStatus(index) {
    if (!isAdmin) return;
    const item = vinuriList[index];
    if (!item) return;

    const nextStatus = item.status === "STOC" ? "EPUIZAT" : "STOC";
    const updated = { ...item, status: nextStatus };
    const saved = await persistItem(updated);
    if (!saved.ok) return;

    vinuriList[index] = saved.data;
    renderResults();
}

/* --- Încărcare Inteligentă Imagini (Varianta C) --- */

function setImageStatus(message, tone = "neutral") {
    const el = document.getElementById("image-status-msg");
    if (!el) return;
    el.textContent = message || "";
    el.className = "text-[11px] text-center mt-2 min-h-[16px] " + (
        tone === "error" ? "text-amber-400" :
        tone === "success" ? "text-green-400" :
        "text-gray-400"
    );
}

function applyImageLoader(imgEl, placeholderEls, rawUrl, statusCallback = null) {
    const clean = safeExternalUrl(rawUrl);
    const clearBtn = document.getElementById("image-clear-btn");

    if (!clean) {
        imgEl.onload = null;
        imgEl.onerror = null;
        imgEl.src = "";
        imgEl.classList.add("hidden");
        placeholderEls.forEach(p => p && p.classList.remove("hidden"));
        if (clearBtn && imgEl.id === "image-preview-element") clearBtn.classList.add("hidden");
        if (statusCallback) statusCallback("");
        return;
    }

    if (clearBtn && imgEl.id === "image-preview-element") clearBtn.classList.remove("hidden");
    const isOwnStorage = clean.includes("/storage/v1/object/public/" + STORAGE_BUCKET + "/");
    let triedProxy = false;

    imgEl.referrerPolicy = "no-referrer";

    imgEl.onload = () => {
        imgEl.classList.remove("hidden");
        placeholderEls.forEach(p => p && p.classList.add("hidden"));
        if (statusCallback) statusCallback("");
    };

    imgEl.onerror = () => {
        if (!isOwnStorage && !triedProxy) {
            triedProxy = true;
            imgEl.src = "https://images.weserv.nl/?url=" + encodeURIComponent(clean.replace(/^https?:\/\//i, ""));
            return;
        }
        imgEl.classList.add("hidden");
        placeholderEls.forEach(p => p && p.classList.remove("hidden"));
        if (statusCallback) {
            statusCallback("Linkul nu a putut fi afișat direct. Folosește «Încarcă poză».", "error");
        }
    };

    imgEl.src = clean;
}

function updateImagePreview(url) {
    const img = document.getElementById("image-preview-element");
    const icon = document.getElementById("image-placeholder-icon");
    const text = document.getElementById("image-placeholder-text");
    applyImageLoader(img, [icon, text], url, setImageStatus);
}

function clearImageField() {
    const input = document.getElementById("form-url-img");
    if (input) input.value = "";
    updateImagePreview("");
}

function resizeImageToJpegBlob(file, maxDimension = 900, quality = 0.85) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error("Nu s-a putut citi fișierul selectat."));
        reader.onload = () => {
            const img = new Image();
            img.onerror = () => reject(new Error("Fișierul selectat nu este o imagine validă."));
            img.onload = () => {
                let { width, height } = img;
                if (width > maxDimension || height > maxDimension) {
                    const ratio = Math.min(maxDimension / width, maxDimension / height);
                    width = Math.round(width * ratio);
                    height = Math.round(height * ratio);
                }
                const canvas = document.createElement("canvas");
                canvas.width = width;
                canvas.height = height;
                const ctx = canvas.getContext("2d");
                ctx.drawImage(img, 0, 0, width, height);
                canvas.toBlob(
                    blob => (blob ? resolve(blob) : reject(new Error("Eroare la procesarea imaginii."))),
                    "image/jpeg",
                    quality
                );
            };
            img.src = reader.result;
        };
        reader.readAsDataURL(file);
    });
}

async function handleImageFileUpload(event) {
    const file = event.target.files && event.target.files[0];
    event.target.value = "";
    if (!file) return;

    const uploadBtn = document.getElementById("image-upload-btn");
    uploadBtn.disabled = true;
    uploadBtn.classList.add("opacity-60");
    setImageStatus("Se încarcă eticheta...", "neutral");

    try {
        const blob = await resizeImageToJpegBlob(file);
        const codVal = (document.getElementById("form-cod")?.value || "vin").replace(/[^a-zA-Z0-9_-]/g, "");
        const filePath = `vinuri/${codVal}-${Date.now()}.jpg`;

        const { error: uploadError } = await sb.storage
            .from(STORAGE_BUCKET)
            .upload(filePath, blob, { contentType: "image/jpeg", upsert: true });

        if (uploadError) throw uploadError;

        const { data: urlData } = sb.storage.from(STORAGE_BUCKET).getPublicUrl(filePath);
        const publicUrl = urlData?.publicUrl;
        if (!publicUrl) throw new Error("Nu s-a putut obține linkul imaginii.");

        const urlInput = document.getElementById("form-url-img");
        if (urlInput) urlInput.value = publicUrl;
        updateImagePreview(publicUrl);
        setImageStatus("Etichetă încărcată cu succes!", "success");
    } catch (err) {
        setImageStatus("Eroare la încărcare: " + (err.message || err), "error");
    } finally {
        uploadBtn.disabled = false;
        uploadBtn.classList.remove("opacity-60");
    }
}

/* --- Modal Vezi Detalii --- */

function showDetails(index) {
    const item = vinuriList[index];
    if (!item) return;

    currentDetailsIndex = index;

    document.getElementById("details-modal-title").innerHTML = `
        <i class="fa-solid fa-wine-glass text-rose-400"></i>
        <span>${escapeHtml(item.nume_vin || "Detalii vin")}</span>
    `;

    const img = document.getElementById("details-image-element");
    const placeholder = document.getElementById("details-image-placeholder");
    applyImageLoader(img, [placeholder], item.url_img);

    document.getElementById("details-content").innerHTML = `
        <div class="flex flex-wrap items-center gap-2 mb-2">
            ${renderColorBadge(item.culoare)}
            <span class="text-xs bg-[#3a1022] text-rose-100 px-2.5 py-0.5 rounded font-semibold">${escapeHtml(item.tip_zahar || "Sec")}</span>
            ${item.an ? `<span class="text-xs bg-[#19060f] text-rose-200 px-2.5 py-0.5 rounded border border-rose-900/60 font-mono">${escapeHtml(item.an)}</span>` : ""}
            ${renderStatusBadge(item.status)}
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm bg-[#19060f]/75 p-4 rounded-xl border border-rose-900/60">
            <div><span class="text-[11px] uppercase text-rose-300/70 font-bold block">Cramă / Producător</span><span class="text-white font-semibold">${escapeHtml(item.producator || "-")}</span></div>
            <div><span class="text-[11px] uppercase text-rose-300/70 font-bold block">Soi struguri</span><span class="text-rose-100">${escapeHtml(item.soi || "-")}</span></div>
            <div><span class="text-[11px] uppercase text-rose-300/70 font-bold block">Țară / Regiune</span><span class="text-rose-100">${escapeHtml(item.tara_regiune || "-")}</span></div>
            <div><span class="text-[11px] uppercase text-rose-300/70 font-bold block">Preț la data</span><span class="text-rose-100 font-semibold">${escapeHtml(formatPriceInfo(item.pret, item.data_pret))}</span></div>
            <div class="sm:col-span-2"><span class="text-[11px] uppercase text-rose-300 font-bold block"><i class="fa-solid fa-utensils mr-1"></i> Asocieri culinare</span><span class="text-rose-100">${escapeHtml(item.asocieri_culinare || "-")}</span></div>
            <div class="sm:col-span-2"><span class="text-[11px] uppercase text-rose-300/70 font-bold block">Notă / Observații</span><span class="text-rose-100/90 italic">${escapeHtml(item.observatii || "-")}</span></div>
        </div>
    `;

    const editBtn = document.getElementById("details-edit-btn");
    const statusToggleBtn = document.getElementById("details-status-toggle-btn");
    if (isAdmin) {
        editBtn.classList.remove("hidden");
        statusToggleBtn.classList.remove("hidden");
        statusToggleBtn.innerHTML = item.status === "STOC"
            ? '<i class="fa-solid fa-box-open mr-1.5"></i> Marchează EPUIZAT'
            : '<i class="fa-solid fa-check mr-1.5"></i> Readu în STOC';
    } else {
        editBtn.classList.add("hidden");
        statusToggleBtn.classList.add("hidden");
    }

    document.getElementById("details-modal").classList.remove("hidden");
}

function closeDetailsModal() {
    document.getElementById("details-modal").classList.add("hidden");
    currentDetailsIndex = null;
}

function editFromDetails() {
    const idx = currentDetailsIndex;
    closeDetailsModal();
    if (idx !== null) openModal("edit", idx);
}

async function toggleStatusFromDetails() {
    if (currentDetailsIndex === null) return;
    const idx = currentDetailsIndex;
    await quickToggleStatus(idx);
    showDetails(idx);
}

/* --- Modal Adăugare / Modificare / Import Excel --- */

function generateFormFieldsHTML() {
    const container = document.getElementById("dynamic-form-fields");
    container.innerHTML = `
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div class="flex flex-col">
                <label class="text-[11px] font-bold text-rose-200/80 uppercase tracking-wider mb-1">Denumire vin *</label>
                <input type="text" id="form-nume" required class="w-full px-3 py-1.5 bg-[#19060f] border border-rose-900/70 rounded-lg text-sm text-white focus:outline-none focus:border-rose-500">
            </div>
            <div class="flex flex-col">
                <label class="text-[11px] font-bold text-rose-200/80 uppercase tracking-wider mb-1">Cramă / Producător *</label>
                <input type="text" id="form-producator" required class="w-full px-3 py-1.5 bg-[#19060f] border border-rose-900/70 rounded-lg text-sm text-white focus:outline-none focus:border-rose-500">
            </div>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div class="flex flex-col">
                <label class="text-[11px] font-bold text-rose-200/80 uppercase tracking-wider mb-1">An recoltă</label>
                <input type="text" id="form-an" maxlength="15" placeholder="ex: 2021" class="w-full px-3 py-1.5 bg-[#19060f] border border-rose-900/70 rounded-lg text-sm text-white placeholder-rose-300/40 focus:outline-none focus:border-rose-500">
            </div>
            <div class="flex flex-col">
                <label class="text-[11px] font-bold text-rose-200/80 uppercase tracking-wider mb-1">Status *</label>
                <select id="form-status" class="w-full px-3 py-1.5 bg-[#19060f] border border-rose-900/70 rounded-lg text-sm text-white focus:outline-none focus:border-rose-500">
                    ${buildSelectOptionsHTML(STATUS_OPTIONS, "STOC", false)}
                </select>
            </div>
            <div class="flex flex-col">
                <label class="text-[11px] font-bold text-rose-200/80 uppercase tracking-wider mb-1">Culoare</label>
                <select id="form-culoare" class="w-full px-3 py-1.5 bg-[#19060f] border border-rose-900/70 rounded-lg text-sm text-white focus:outline-none focus:border-rose-500">
                    ${buildSelectOptionsHTML(CULOARE_OPTIONS, "Roșu", false)}
                </select>
            </div>
            <div class="flex flex-col">
                <label class="text-[11px] font-bold text-rose-200/80 uppercase tracking-wider mb-1">Tip (zahăr)</label>
                <select id="form-zahar" class="w-full px-3 py-1.5 bg-[#19060f] border border-rose-900/70 rounded-lg text-sm text-white focus:outline-none focus:border-rose-500">
                    ${buildSelectOptionsHTML(TIP_ZAHAR_OPTIONS, "Sec", false)}
                </select>
            </div>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div class="flex flex-col">
                <label class="text-[11px] font-bold text-rose-200/80 uppercase tracking-wider mb-1">Soi struguri</label>
                <input type="text" id="form-soi" placeholder="ex: Fetească Neagră / Cupaj" class="w-full px-3 py-1.5 bg-[#19060f] border border-rose-900/70 rounded-lg text-sm text-white placeholder-rose-300/40 focus:outline-none focus:border-rose-500">
            </div>
            <div class="flex flex-col">
                <label class="text-[11px] font-bold text-rose-200/80 uppercase tracking-wider mb-1">Țară / Regiune</label>
                <input type="text" id="form-regiune" placeholder="ex: România – Dealu Mare" class="w-full px-3 py-1.5 bg-[#19060f] border border-rose-900/70 rounded-lg text-sm text-white placeholder-rose-300/40 focus:outline-none focus:border-rose-500">
            </div>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div class="flex flex-col">
                <label class="text-[11px] font-bold text-rose-200/80 uppercase tracking-wider mb-1">Preț (lei)</label>
                <input type="number" step="0.01" min="0" id="form-pret" placeholder="ex: 145" class="w-full px-3 py-1.5 bg-[#19060f] border border-rose-900/70 rounded-lg text-sm text-white placeholder-rose-300/40 focus:outline-none focus:border-rose-500">
            </div>
            <div class="flex flex-col">
                <label class="text-[11px] font-bold text-rose-200/80 uppercase tracking-wider mb-1">Data prețului</label>
                <input type="date" id="form-data-pret" class="w-full px-3 py-1.5 bg-[#19060f] border border-rose-900/70 rounded-lg text-sm text-white focus:outline-none focus:border-rose-500">
            </div>
        </div>
        <div class="flex flex-col">
            <label class="text-[11px] font-bold text-rose-300 uppercase tracking-wider mb-1">Asocieri culinare</label>
            <input type="text" id="form-asocieri" placeholder="ex: Carne roșie la grătar, brânzeturi maturate..." class="w-full px-3 py-1.5 bg-[#19060f] border border-rose-900/70 rounded-lg text-sm text-white placeholder-rose-300/40 focus:outline-none focus:border-rose-500">
        </div>
        <div class="flex flex-col">
            <label class="text-[11px] font-bold text-rose-200/80 uppercase tracking-wider mb-1">Notă / Observații</label>
            <textarea id="form-observatii" rows="2" placeholder="Impresii de degustare, proveniență etc." class="w-full px-3 py-1.5 bg-[#19060f] border border-rose-900/70 rounded-lg text-sm text-white placeholder-rose-300/40 focus:outline-none focus:border-rose-500"></textarea>
        </div>
        <div class="flex flex-col">
            <label class="text-[11px] font-bold text-rose-200/80 uppercase tracking-wider mb-1">URL Etichetă</label>
            <input type="url" id="form-url-img" oninput="updateImagePreview(this.value)" placeholder="https://... sau încarcă poză din dreapta" class="w-full px-3 py-1.5 bg-[#19060f] border border-rose-900/70 rounded-lg text-sm text-white placeholder-rose-300/40 focus:outline-none focus:border-rose-500">
        </div>
    `;
}

function openModal(mode, index = null) {
    if (!isAdmin) return;
    generateFormFieldsHTML();

    const modal = document.getElementById("crud-modal");
    const deleteBtn = document.getElementById("form-delete-btn");
    const importZone = document.getElementById("excel-import-zone");
    const titleEl = document.getElementById("crud-modal-title");

    modal.classList.remove("hidden");

    if (mode === "add") {
        titleEl.innerHTML = '<i class="fa-solid fa-wine-bottle text-rose-400"></i> Adăugare vin';
        document.getElementById("form-edit-index").value = "";
        deleteBtn.classList.add("hidden");
        resetFormFields(true);
        document.getElementById("form-cod").value = generateNextCode();
        if (importZone) {
            importZone.classList.remove("hidden");
            document.getElementById("excel-paste-area").value = "";
        }
    } else if (mode === "edit" && index !== null) {
        titleEl.innerHTML = '<i class="fa-solid fa-pen-to-square text-rose-400"></i> Modificare vin';
        document.getElementById("form-edit-index").value = index;
        deleteBtn.classList.remove("hidden");
        if (importZone) importZone.classList.add("hidden");

        const item = vinuriList[index];
        if (item) {
            document.getElementById("form-cod").value = item.cod || "";
            document.getElementById("form-nume").value = item.nume_vin || "";
            document.getElementById("form-producator").value = item.producator || "";
            document.getElementById("form-an").value = item.an || "";
            document.getElementById("form-status").value = item.status || "STOC";
            document.getElementById("form-culoare").value = item.culoare || "Roșu";
            document.getElementById("form-zahar").value = item.tip_zahar || "Sec";
            document.getElementById("form-soi").value = item.soi || "";
            document.getElementById("form-regiune").value = item.tara_regiune || "";
            document.getElementById("form-pret").value = item.pret ?? "";
            document.getElementById("form-data-pret").value = item.data_pret || "";
            document.getElementById("form-asocieri").value = item.asocieri_culinare || "";
            document.getElementById("form-observatii").value = item.observatii || "";
            document.getElementById("form-url-img").value = item.url_img || "";
            updateImagePreview(item.url_img || "");
        }
    }
}

function closeModal() {
    document.getElementById("crud-modal").classList.add("hidden");
    setImageStatus("");
}

async function saveElement(event) {
    event.preventDefault();
    if (!isAdmin) return;

    const idxStr = document.getElementById("form-edit-index").value;
    let cod = (document.getElementById("form-cod").value || "").trim();
    if (!cod && idxStr === "") cod = generateNextCode();

    const nume_vin = document.getElementById("form-nume").value.trim();
    const producator = document.getElementById("form-producator").value.trim();
    if (!nume_vin || !producator) {
        alert("Denumirea vinului și Crama / Producătorul sunt obligatorii!");
        return;
    }

    const rawImg = cleanTextOrNull(document.getElementById("form-url-img").value);
    if (rawImg && !safeExternalUrl(rawImg)) {
        alert("URL Etichetă trebuie să înceapă cu http:// sau https:// (sau să fie lăsat gol).");
        return;
    }

    const item = {
        cod,
        nume_vin,
        producator,
        an: cleanYearOrNull(document.getElementById("form-an").value),
        status: document.getElementById("form-status").value,
        culoare: document.getElementById("form-culoare").value,
        tip_zahar: document.getElementById("form-zahar").value,
        soi: cleanTextOrNull(document.getElementById("form-soi").value),
        tara_regiune: cleanTextOrNull(document.getElementById("form-regiune").value),
        pret: cleanPriceOrNull(document.getElementById("form-pret").value),
        data_pret: cleanDateOrNull(document.getElementById("form-data-pret").value),
        asocieri_culinare: cleanTextOrNull(document.getElementById("form-asocieri").value),
        observatii: cleanTextOrNull(document.getElementById("form-observatii").value),
        url_img: rawImg
    };

    const saveBtn = document.getElementById("form-save-btn");
    saveBtn.disabled = true;
    saveBtn.textContent = "Se salvează...";

    const saved = await persistItem(item);
    saveBtn.disabled = false;
    saveBtn.textContent = "Salvează";

    if (!saved.ok) return;

    if (idxStr === "") {
        vinuriList.push(saved.data);
    } else {
        vinuriList[parseInt(idxStr, 10)] = saved.data;
    }

    buildFiltersUI();
    closeModal();
    renderResults();
}

async function deleteCurrentElement() {
    if (!isAdmin) return;
    const idxStr = document.getElementById("form-edit-index").value;
    if (idxStr === "") return;

    if (!confirm("Sigur doriți să ștergeți definitiv acest vin?")) return;

    const idx = parseInt(idxStr, 10);
    const cod = vinuriList[idx]?.cod;
    if (!cod) return;

    const res = await removeItem(cod);
    if (!res.ok) return;

    vinuriList.splice(idx, 1);
    buildFiltersUI();
    closeModal();
    renderResults();
}

async function processExcelPaste() {
    if (!isAdmin) return;
    const txt = document.getElementById("excel-paste-area").value.trim();
    if (!txt) {
        alert("Caseta este goală! Lipește rândurile copiate din Excel.");
        return;
    }

    let maxNum = 0;
    vinuriList.forEach(v => {
        if (v.cod && v.cod.startsWith("V26-")) {
            const num = parseInt(v.cod.slice(4), 10);
            if (!isNaN(num) && num > maxNum) maxNum = num;
        }
    });

    const items = [];
    let skipped = 0;

    txt.split(/\r?\n/).forEach(line => {
        if (!line.trim()) return;
        const col = line.split("\t");
        const nume_vin = col[0] ? col[0].trim() : "";
        const producator = col[1] ? col[1].trim() : "";
        if (!nume_vin || !producator) {
            skipped++;
            return;
        }
        maxNum++;
        items.push({
            cod: "V26-" + String(maxNum).padStart(3, "0"),
            nume_vin,
            producator,
            an: cleanYearOrNull(col[2]),
            status: matchOption(col[3], STATUS_OPTIONS, "STOC"),
            culoare: matchOption(col[4], CULOARE_OPTIONS, "Roșu"),
            tip_zahar: matchOption(col[5], TIP_ZAHAR_OPTIONS, "Sec"),
            soi: cleanTextOrNull(col[6]),
            tara_regiune: cleanTextOrNull(col[7]),
            pret: cleanPriceOrNull(col[8]),
            data_pret: cleanDateOrNull(col[9]),
            asocieri_culinare: cleanTextOrNull(col[10]),
            observatii: cleanTextOrNull(col[11]),
            url_img: safeExternalUrl(col[12])
        });
    });

    if (!items.length) {
        alert("Nu s-a putut procesa niciun rând valid. Verifică ordinea coloanelor.");
        return;
    }

    const res = await persistBatch(items);
    if (!res.ok) return;

    vinuriList.push(...res.data);
    buildFiltersUI();
    document.getElementById("excel-paste-area").value = "";
    closeModal();
    renderResults();

    const skipMsg = skipped > 0 ? ` (${skipped} rânduri goale/incomplete ignorate)` : "";
    alert(`Succes! S-au salvat ${res.data.length} vinuri${skipMsg}.`);
}

function resetFormFields(clearCod = false) {
    const idx = document.getElementById("form-edit-index").value;
    const oldCod = document.getElementById("form-cod")?.value || "";
    document.getElementById("crud-form").reset();
    document.getElementById("form-edit-index").value = idx;
    if (!clearCod) {
        document.getElementById("form-cod").value = oldCod;
    }
    updateImagePreview("");
    setImageStatus("");
}

async function initApp() {
    setViewMode(getInitialViewMode(), false);
    await loadDatabase();
    buildFiltersUI();
    buildTableHeaderUI();
    switchStatusTab("Toate");
}

document.addEventListener("DOMContentLoaded", initApp);
