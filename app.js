import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
import { SUPABASE_URL, SUPABASE_ANON_KEY, INTERNAL_EMAIL_DOMAIN } from "./config.js";

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true
  }
});

const adminProvisionClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false
  }
});

// ==================== TEMA & SUBGRUPOS FIXOS ====================
const THEME_KEY = "pastelaria_theme_pref";
const ALERT_PREFS_KEY = "pastelaria_alert_prefs_v1";

const FIXED_SUBGRUPOS = [
  "Pastel",
  "Limpeza",
  "Descartáveis",
  "Embalagens e Delivery",
  "Bebidas",
  "Massa",
  "Salgado",
  "Tempero"
];

const SUBGRUPO_EMOJIS = {
  "Pastel": "🥟",
  "Limpeza": "🧹",
  "Descartáveis": "🥤",
  "Embalagens e Delivery": "📦",
  "Bebidas": "🧃",
  "Massa": "🫓",
  "Salgado": "🥐",
  "Tempero": "🥗"
};

function getSubgrupoEmoji(subgrupo) {
  const clean = String(subgrupo || "").trim();
  if (SUBGRUPO_EMOJIS[clean]) return SUBGRUPO_EMOJIS[clean];
  const foundKey = Object.keys(SUBGRUPO_EMOJIS).find(
    (k) => k.toLowerCase() === clean.toLowerCase()
  );
  return foundKey ? SUBGRUPO_EMOJIS[foundKey] : "🥟";
}

function normalizeSubgrupo(raw) {
  const clean = String(raw || "").trim();
  const found = FIXED_SUBGRUPOS.find((s) => s.toLowerCase() === clean.toLowerCase());
  return found || "Pastel";
}

function getResolvedTheme() {
  const saved = localStorage.getItem(THEME_KEY);
  return saved === "dark" ? "dark" : "light";
}

function updateThemeToggleButton(resolvedTheme) {
  const btn = document.querySelector("#btn-theme-toggle");
  if (!btn) return;
  if (resolvedTheme === "dark") {
    btn.textContent = "☀️";
    btn.title = "Mudar para modo claro";
    btn.setAttribute("aria-label", "Mudar para modo claro");
  } else {
    btn.textContent = "🌙";
    btn.title = "Mudar para modo escuro";
    btn.setAttribute("aria-label", "Mudar para modo escuro");
  }
}

function applyTheme(pref = null) {
  const target = pref === "dark" || pref === "light" ? pref : getResolvedTheme();
  localStorage.setItem(THEME_KEY, target);
  document.documentElement.setAttribute("data-theme", target);
  updateThemeToggleButton(target);
}

function getAlertPrefs() {
  try {
    const raw = JSON.parse(localStorage.getItem(ALERT_PREFS_KEY) || "{}");
    return {
      fornecedorDiasAntes: Math.max(0, Number(raw.fornecedorDiasAntes ?? 3)),
      dividaDiasAntes: Math.max(0, Number(raw.dividaDiasAntes ?? 3))
    };
  } catch {
    return { fornecedorDiasAntes: 3, dividaDiasAntes: 3 };
  }
}

function saveAlertPrefs(prefs) {
  localStorage.setItem(
    ALERT_PREFS_KEY,
    JSON.stringify({
      fornecedorDiasAntes: Math.max(0, Number(prefs.fornecedorDiasAntes ?? 3)),
      dividaDiasAntes: Math.max(0, Number(prefs.dividaDiasAntes ?? 3))
    })
  );
}

// ==================== STATE ====================
const state = {
  session: null,
  profile: null,
  activeTab: "inicio",
  adminMarketMode: "low",
  financeSubTab: "resumo",
  staleDays: 7,
  alertPrefs: getAlertPrefs(),
  produtos: [],
  necessidadesCompra: [],
  categorias: [],
  fornecedores: [],
  pedidosFornecedor: [],
  itensPedidoFornecedor: [],
  locaisCompra: [],
  mensagens: [],
  escalas: [],
  faltas: [],
  registrosPonto: [],
  producaoMassa: [],
  dividasAdmin: [],
  pagamentosFunc: [],
  pagamentosForn: [],
  pagamentos: [],
  compras: [],
  conferencias: [],
  formasPagamento: [],
  fechamentosCaixa: [],
  usuarios: [],
  realtimeChannel: null,
  charts: {},
  filters: {
    search: "",
    subgrupo: "TODOS",
    sort: "alfabetica",
    localSearch: "",
    localSort: "frequencia",
    fornecedorSearch: "",
    finDataIni: "",
    finDataFim: ""
  },
  compraCart: {},
  comprasConcluidasIds: {},
  adminOpenPanels: {}
};

const $ = (sel) => document.querySelector(sel);

// ==================== CAMADA SEGURA DE SCHEMA / INSERÇÃO ====================
function extractMissingColumnFromError(err) {
  const msg = String(err?.message || "");
  const m1 = msg.match(/Could not find the '([^']+)' column/i);
  if (m1) return m1[1];
  const m2 = msg.match(/column "([^"]+)" of relation/i);
  if (m2) return m2[1];
  return null;
}

async function safeDbInsert(table, payload, { returnRow = false } = {}) {
  const cleanPayload = { ...payload };
  for (let attempt = 0; attempt < 8; attempt++) {
    let q = supabase.from(table).insert(cleanPayload);
    if (returnRow) q = q.select().maybeSingle();
    const { data, error } = await q;
    if (!error) return { data, error: null };

    const missingCol = extractMissingColumnFromError(error);
    if (missingCol && Object.prototype.hasOwnProperty.call(cleanPayload, missingCol)) {
      delete cleanPayload[missingCol];
      continue;
    }
    return { data: null, error };
  }
  return { data: null, error: { message: `Falha ao inserir em ${table}` } };
}

async function safeDbUpdate(table, payload, matchCol, matchVal) {
  const cleanPayload = { ...payload };
  for (let attempt = 0; attempt < 8; attempt++) {
    const { data, error } = await supabase
      .from(table)
      .update(cleanPayload)
      .eq(matchCol, matchVal)
      .select()
      .maybeSingle();
    if (!error) return { data, error: null };

    const missingCol = extractMissingColumnFromError(error);
    if (missingCol && Object.prototype.hasOwnProperty.call(cleanPayload, missingCol)) {
      delete cleanPayload[missingCol];
      continue;
    }
    return { data: null, error };
  }
  return { data: null, error: { message: `Falha ao atualizar ${table}` } };
}

async function resolveCategoriaIdForSubgrupo(subgrupoNome) {
  const clean = normalizeSubgrupo(subgrupoNome);
  const existing = state.categorias.find(
    (c) => String(c.nome || "").trim().toLowerCase() === clean.toLowerCase()
  );
  if (existing?.id) return existing.id;

  const { data: created } = await safeDbInsert(
    "categorias",
    { nome: clean, ativo: true },
    { returnRow: true }
  );
  if (created?.id) {
    state.categorias.push(created);
    return created.id;
  }

  const fallback = state.categorias[0];
  return fallback?.id || null;
}

// ==================== PWA & NOTIFICAÇÕES ====================
function registerSW() {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }
}

function updateNotifyBtn() {
  const btn = $("#btn-notify-perm");
  if (!btn || !("Notification" in window)) return;
  if (Notification.permission === "default") {
    btn.classList.remove("hidden");
  } else {
    btn.classList.add("hidden");
  }
}

async function requestNotifyPermission() {
  if (!("Notification" in window)) return;
  const perm = await Notification.requestPermission();
  updateNotifyBtn();
  if (perm === "granted") {
    showToast("Notificações ativadas no dispositivo!", "success");
  }
}

function triggerDeviceNotification(title, body) {
  showToast(`${title}: ${body}`, "info");
  if ("Notification" in window && Notification.permission === "granted") {
    if (navigator.serviceWorker?.controller) {
      navigator.serviceWorker.controller.postMessage({ type: "NOTIFY", title, body });
    }
    try {
      new Notification(title, { body, icon: "logo.png", badge: "logo.png" });
    } catch {
      // Fallback silencioso
    }
  }
}

// ==================== TOAST & MODAL CUSTOMIZADO ====================
function showToast(msg, type = "info") {
  const container = $("#toast-container");
  if (!container) return;
  const node = document.createElement("div");
  node.className = `toast ${type}`;
  node.setAttribute("role", "status");
  node.setAttribute("aria-live", "polite");
  node.textContent = msg;
  container.appendChild(node);
  setTimeout(() => node.remove(), 4000);
}

function openModal(title, renderFn) {
  $("#modal-title").textContent = title;
  const body = $("#modal-body");
  body.innerHTML = "";
  renderFn(body);
  $("#modal-overlay").classList.remove("hidden");
}

function closeModal() {
  $("#modal-overlay").classList.add("hidden");
  $("#modal-body").innerHTML = "";
}

function confirmAction({ title = "Confirmar ação", message, confirmLabel = "Confirmar", cancelLabel = "Cancelar", danger = false }) {
  return new Promise((resolve) => {
    openModal(title, (body) => {
      const p = document.createElement("p");
      p.style.fontSize = "0.96rem";
      p.style.lineHeight = "1.5";
      p.textContent = message;

      const actions = document.createElement("div");
      actions.style.display = "flex";
      actions.style.gap = "0.6rem";
      actions.style.justifyContent = "flex-end";
      actions.style.marginTop = "0.65rem";

      const btnCancel = document.createElement("button");
      btnCancel.type = "button";
      btnCancel.className = "btn btn-outline";
      btnCancel.textContent = cancelLabel;
      btnCancel.onclick = () => {
        closeModal();
        resolve(false);
      };

      const btnConfirm = document.createElement("button");
      btnConfirm.type = "button";
      btnConfirm.className = `btn ${danger ? "btn-danger" : "btn-primary"}`;
      btnConfirm.textContent = confirmLabel;
      btnConfirm.onclick = () => {
        closeModal();
        resolve(true);
      };

      actions.append(btnCancel, btnConfirm);
      body.append(p, actions);
    });
  });
}

$("#modal-close")?.addEventListener("click", closeModal);
$("#modal-overlay")?.addEventListener("click", (e) => {
  if (e.target.id === "modal-overlay") closeModal();
});

$("#btn-theme-toggle")?.addEventListener("click", () => {
  const next = getResolvedTheme() === "dark" ? "light" : "dark";
  applyTheme(next);
  showToast(next === "dark" ? "Modo escuro ativado." : "Modo claro ativado.", "info");
});

// ==================== HELPERS DE DOM, IHM E FORMATAÇÃO ====================
let uidCounter = 0;
function nextFieldId(prefix = "fld") {
  uidCounter += 1;
  return `${prefix}-${uidCounter}`;
}

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") node.className = v;
    else if (k === "text") node.textContent = v;
    else if (k === "html") node.innerHTML = v;
    else if (k.startsWith("on") && typeof v === "function") {
      node.addEventListener(k.slice(2).toLowerCase(), v);
    } else if (v !== false && v !== null && v !== undefined) {
      node.setAttribute(k, v);
    }
  }
  for (const c of Array.isArray(children) ? children : [children]) {
    if (c === null || c === undefined) continue;
    node.append(typeof c === "string" || typeof c === "number" ? document.createTextNode(String(c)) : c);
  }
  return node;
}

function formField(labelText, controlEl, { helpText = "", required = false } = {}) {
  const id = controlEl.id || nextFieldId("ihm");
  controlEl.id = id;
  if (required) controlEl.setAttribute("required", "true");

  const label = el("label", { for: id }, [
    labelText,
    required ? el("span", { style: "color:var(--danger); margin-left:2px;", "aria-hidden": "true", text: "*" }) : null
  ]);

  const group = el("div", { class: "form-group" }, [label, controlEl]);
  if (helpText) {
    const helpId = `${id}-help`;
    controlEl.setAttribute("aria-describedby", helpId);
    group.append(el("small", { id: helpId, class: "page-subtitle", style: "display:block; margin-top:0.2rem;", text: helpText }));
  }
  return group;
}

function getUserDisplayName(u, fallback = "Usuário") {
  return u?.nome_completo || u?.username || u?.nome || fallback;
}

function getFornecedorPhone(f) {
  return f?.whatsapp || f?.telefone || "";
}

function normalizePhoneBR(raw) {
  const digits = String(raw || "").replace(/\D/g, "");
  if (!digits) return "";
  return digits.startsWith("55") ? digits : `55${digits}`;
}

function formatMoney(val) {
  return Number(val || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function formatMoneyInputStr(raw) {
  const digits = String(raw || "").replace(/\D/g, "");
  if (!digits) return "";
  const num = Number(digits) / 100;
  return num.toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

function parseMoneyInput(val) {
  if (typeof val === "number") return Number.isFinite(val) ? val : 0;
  const str = String(val || "").trim();
  if (!str) return 0;
  if (str.includes(",")) {
    const clean = str.replace(/\./g, "").replace(",", ".");
    const n = Number(clean);
    return Number.isFinite(n) ? n : 0;
  }
  const n = Number(str);
  return Number.isFinite(n) ? n : 0;
}

function createMoneyInput({ value = "", placeholder = "0,00", style = "", className = "" } = {}) {
  const numericVal = Number(value || 0);
  const initialFormatted = numericVal > 0 ? formatMoneyInputStr(String(Math.round(numericVal * 100))) : "";
  const inp = el("input", {
    type: "text",
    inputMode: "numeric",
    placeholder,
    class: className,
    style,
    value: initialFormatted
  });

  inp.addEventListener("input", (e) => {
    e.target.value = formatMoneyInputStr(e.target.value);
  });

  return inp;
}

function formatDateTime(iso) {
  if (!iso) return "Nunca";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function formatDateBR(dateStr) {
  if (!dateStr) return "—";
  const clean = String(dateStr).slice(0, 10);
  const [y, m, d] = clean.split("-");
  if (!y || !m || !d) return dateStr;
  return `${d}/${m}/${y}`;
}

function getWeekdayNameBR(dateStr) {
  if (!dateStr) return "";
  const clean = String(dateStr).slice(0, 10);
  const d = new Date(`${clean}T12:00:00`);
  if (Number.isNaN(d.getTime())) return "";
  const dias = [
    "Domingo",
    "Segunda-feira",
    "Terça-feira",
    "Quarta-feira",
    "Quinta-feira",
    "Sexta-feira",
    "Sábado"
  ];
  return dias[d.getDay()] || "";
}

function isPastDateStr(dateStr) {
  if (!dateStr) return false;
  const clean = String(dateStr).slice(0, 10);
  const target = new Date(`${clean}T23:59:59`);
  if (Number.isNaN(target.getTime())) return false;
  const now = new Date();
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  const targetDateOnly = new Date(`${clean}T12:00:00`);
  const todayDateOnly = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0, 0);
  return targetDateOnly.getTime() < todayDateOnly.getTime();
}

function getLocalDateStr(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function getPontoDateStr(r) {
  if (!r?.criado_em) return "";
  const d = new Date(r.criado_em);
  if (Number.isNaN(d.getTime())) return String(r.criado_em).slice(0, 10);
  return getLocalDateStr(d);
}

function formatDurationMinutes(mins) {
  const total = Math.max(0, Math.round(Number(mins || 0)));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m}min`;
  return m === 0 ? `${h}h` : `${h}h ${m}min`;
}

function calcularJornadaPorDia(uPontos) {
  const byDay = {};
  for (const r of uPontos) {
    const dStr = getPontoDateStr(r);
    if (!dStr) continue;
    if (!byDay[dStr]) byDay[dStr] = { data: dStr, entrada: null, saida: null };
    const t = new Date(r.criado_em).getTime();
    if (Number.isNaN(t)) continue;
    if (r.tipo === "SAIDA") {
      if (!byDay[dStr].saida || t > byDay[dStr].saida) byDay[dStr].saida = t;
    } else {
      if (!byDay[dStr].entrada || t < byDay[dStr].entrada) byDay[dStr].entrada = t;
    }
  }

  let totalMinutes = 0;
  const dias = Object.values(byDay)
    .sort((a, b) => b.data.localeCompare(a.data))
    .map((item) => {
      let minutos = null;
      if (item.entrada && item.saida && item.saida > item.entrada) {
        minutos = Math.round((item.saida - item.entrada) / 60000);
        totalMinutes += minutos;
      }
      return { ...item, minutos };
    });

  return { totalMinutes, dias };
}

function daysUntilDate(dateStr) {
  if (!dateStr) return null;
  const clean = String(dateStr).slice(0, 10);
  const target = new Date(`${clean}T12:00:00`);
  if (Number.isNaN(target.getTime())) return null;
  const today = new Date();
  today.setHours(12, 0, 0, 0);
  return Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

function computeNextPaymentDate({ recorrencia, diaMes, diaSemana, baseDate = new Date() }) {
  const d = new Date(baseDate);
  d.setHours(12, 0, 0, 0);
  if (recorrencia === "MENSAL_DIA" && diaMes) {
    const targetDay = Math.min(Math.max(Number(diaMes), 1), 28);
    const candidate = new Date(d.getFullYear(), d.getMonth(), targetDay, 12, 0, 0);
    if (candidate < d) {
      candidate.setMonth(candidate.getMonth() + 1);
    }
    return candidate.toISOString().slice(0, 10);
  }
  if (recorrencia === "QUINZENAL") {
    d.setDate(d.getDate() + 14);
    return d.toISOString().slice(0, 10);
  }
  if (recorrencia === "SEMANAL" && diaSemana !== null && diaSemana !== undefined && diaSemana !== "") {
    const targetDow = Number(diaSemana);
    const diff = (targetDow - d.getDay() + 7) % 7;
    d.setDate(d.getDate() + (diff === 0 ? 7 : diff));
    return d.toISOString().slice(0, 10);
  }
  return null;
}

function formatRecorrenciaLabel(obj) {
  const rec = obj?.recorrencia_pagamento || "SOB_DEMANDA";
  const diasSem = ["Domingo", "Segunda-feira", "Terça-feira", "Quarta-feira", "Quinta-feira", "Sexta-feira", "Sábado"];
  if (rec === "MENSAL_DIA") return `Todo dia ${obj.dia_pagamento || 6} do mês`;
  if (rec === "QUINZENAL") return "A cada 2 semanas (Quinzenal)";
  if (rec === "SEMANAL") return `Toda ${diasSem[Number(obj.dia_semana_pagamento ?? 1)]}`;
  if (rec === "DIARIA") return "Por diária trabalhada";
  return "Sob demanda / Sem data fixa";
}

function getSubgrupo(p) {
  const raw = (p.subgrupo && p.subgrupo.trim()) || (p.categoria_nome && p.categoria_nome.trim()) || "Pastel";
  return normalizeSubgrupo(raw);
}

function getProdutoLabelWithEmoji(p) {
  const sub = getSubgrupo(p);
  const emoji = getSubgrupoEmoji(sub);
  return emoji ? `${emoji} ${p.nome}` : p.nome;
}

function isStale(p) {
  const refDate = p.ultima_conferencia_em || p.atualizado_em || p.criado_em;
  if (!refDate) return true;
  const diffDays = (Date.now() - new Date(refDate).getTime()) / (1000 * 60 * 60 * 24);
  return diffDays >= state.staleDays;
}

function isLowStock(p) {
  return Number(p.quantidade_atual || 0) < Number(p.limite_minimo || 0);
}

function isNeedsShoppingList(p) {
  if (p.ativo === false) return false;
  if (p.fornecedor_id) return false;
  if (state.comprasConcluidasIds[p.id]) return false;
  const openNeed = state.necessidadesCompra.find(
    (n) =>
      n.produto_id === p.id &&
      n.status !== "CONCLUIDA" &&
      n.status !== "CANCELADA"
  );
  if (openNeed) return true;
  const hasAnyNeed = state.necessidadesCompra.some((n) => n.produto_id === p.id);
  if (hasAnyNeed) return false;
  return isLowStock(p);
}

function getAllSubgrupos() {
  return [...FIXED_SUBGRUPOS];
}

function getFilteredProdutos({ onlyLow = false, onlyShoppingList = false, forceAlpha = false } = {}) {
  const q = state.filters.search.trim().toLowerCase();
  const sub = state.filters.subgrupo;
  const sort = forceAlpha ? "alfabetica" : state.filters.sort;

  let list = state.produtos.filter((p) => p.ativo !== false);
  if (onlyShoppingList) {
    list = list.filter((p) => isNeedsShoppingList(p));
  } else if (onlyLow) {
    list = list.filter((p) => isLowStock(p));
  }
  if (q) {
    list = list.filter((p) => (p.nome || "").toLowerCase().includes(q) || getSubgrupo(p).toLowerCase().includes(q));
  }
  if (sub && sub !== "TODOS") {
    list = list.filter((p) => getSubgrupo(p) === normalizeSubgrupo(sub));
  }

  list.sort((a, b) => {
    if (sort === "desatualizado") {
      const sa = isStale(a) ? 1 : 0;
      const sb = isStale(b) ? 1 : 0;
      if (sa !== sb) return sb - sa;
    }
    return (a.nome || "").localeCompare(b.nome || "", "pt-BR");
  });

  return list;
}

function getUnreadMessagesCount() {
  const uid = state.profile?.id;
  return state.mensagens.filter((m) => !m.lida && (!m.destinatario_id || m.destinatario_id === uid)).length;
}

function getPendingDeliveries() {
  return state.pedidosFornecedor.filter((p) => p.status !== "RECEBIDO" && p.status !== "CANCELADO");
}

function isOverOneDay(pedido) {
  const ref = pedido.data_solicitacao || pedido.criado_em;
  if (!ref) return false;
  return (Date.now() - new Date(ref).getTime()) >= 24 * 60 * 60 * 1000;
}

function classifyMethod(rawMethod) {
  const m = String(rawMethod || "").toLowerCase();
  if (m.includes("iten")) return "itens";
  if (m.includes("pix")) return "pix";
  if (m.includes("dinheiro") || m.includes("espécie") || m.includes("especie")) return "dinheiro";
  if (m.includes("cart") || m.includes("crédito") || m.includes("credito") || m.includes("débito") || m.includes("debito")) return "cartao";
  return "pix";
}

function getCompraFormaPagamento(c) {
  if (c.forma_pagamento) return c.forma_pagamento;
  const pg = state.pagamentos.find((p) => p.compra_id === c.id);
  if (pg?.forma_pagamento_id) {
    const fp = state.formasPagamento.find((f) => f.id === pg.forma_pagamento_id);
    if (fp?.nome) return fp.nome;
  }
  if (c.observacao && c.observacao.startsWith("Pagamento:")) {
    return c.observacao.replace("Pagamento:", "").trim();
  }
  return "PIX";
}

function buildFilterBar(container, { showSort = true, defaultSort = "desatualizado" } = {}) {
  const bar = el("div", { class: "filter-bar", role: "search" });

  const searchInput = el("input", {
    type: "search",
    "aria-label": "Pesquisar por nome ou subgrupo",
    placeholder: "🔍 Pesquisar por nome ou subgrupo...",
    value: state.filters.search,
    onInput: (e) => {
      state.filters.search = e.target.value;
      renderMain();
    }
  });

  const subSelect = el("select", {
    "aria-label": "Filtrar por subgrupo",
    onChange: (e) => {
      state.filters.subgrupo = e.target.value;
      renderMain();
    }
  });
  subSelect.append(el("option", { value: "TODOS", text: "Todos os Subgrupos" }));
  for (const s of getAllSubgrupos()) {
    const em = getSubgrupoEmoji(s);
    subSelect.append(el("option", { value: s, text: `${em} ${s}`, selected: state.filters.subgrupo === s }));
  }

  bar.append(searchInput, subSelect);

  if (showSort) {
    if (!state.filters.sort) state.filters.sort = defaultSort;
    const sortSelect = el("select", {
      "aria-label": "Ordenação da lista",
      onChange: (e) => {
        state.filters.sort = e.target.value;
        renderMain();
      }
    });
    sortSelect.append(
      el("option", { value: "desatualizado", text: "Ordenar: Desatualizados primeiro", selected: state.filters.sort === "desatualizado" }),
      el("option", { value: "alfabetica", text: "Ordenar: Ordem Alfabética (A–Z)", selected: state.filters.sort === "alfabetica" })
    );
    bar.append(sortSelect);
  }

  container.append(bar);
}

function createAdminAccordion({
  key,
  title,
  subtitle = "",
  badgeText = "",
  badgeClass = "badge-neutral",
  accentColor = "",
  defaultOpen = false,
  headerActions = [],
  onToggle = null,
  children = []
}) {
  const isOpen = Object.prototype.hasOwnProperty.call(state.adminOpenPanels, key)
    ? Boolean(state.adminOpenPanels[key])
    : Boolean(defaultOpen);

  const details = el("details", {
    class: "card admin-accordion",
    style: accentColor ? `border-left: 5px solid ${accentColor};` : null,
    open: isOpen ? "open" : null
  });

  const chevron = el("span", {
    class: "admin-accordion-chevron",
    text: isOpen ? "▼" : "▶"
  });

  const rightControls = el("div", {
    class: "admin-accordion-actions",
    onClick: (e) => e.stopPropagation()
  }, [
    badgeText ? el("span", { class: `badge ${badgeClass}`, text: badgeText }) : null,
    ...headerActions.filter(Boolean)
  ]);

  const summary = el("summary", { class: "admin-accordion-summary" }, [
    el("div", { class: "admin-accordion-title-wrap" }, [
      chevron,
      el("div", {}, [
        el("div", { class: "admin-accordion-title", text: title }),
        subtitle ? el("div", { class: "page-subtitle", text: subtitle }) : null
      ])
    ]),
    rightControls
  ]);

  const body = el("div", { class: "admin-accordion-body" }, children.filter(Boolean));

  details.addEventListener("toggle", () => {
    state.adminOpenPanels[key] = details.open;
    chevron.textContent = details.open ? "▼" : "▶";
    if (typeof onToggle === "function") {
      onToggle(details.open);
    }
  });

  details.append(summary, body);
  return details;
}

// ==================== COMPRESSÃO ULTRA LEVE DE FOTO + GEOLOCALIZAÇÃO + LIMPEZA 3 MESES ====================
function compressImageFile(file, maxWidth = 340, quality = 0.48) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Falha ao ler imagem."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Imagem inválida."));
      img.onload = () => {
        const scale = Math.min(1, maxWidth / (img.width || maxWidth));
        const w = Math.round((img.width || maxWidth) * scale);
        const h = Math.round((img.height || maxWidth) * scale);
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL("image/jpeg", quality);
        resolve(dataUrl);
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function getCurrentPositionPromise() {
  return new Promise((resolve) => {
    if (!("geolocation" in navigator)) {
      resolve({ error: "Geolocalização não suportada neste dispositivo." });
      return;
    }
    if (!window.isSecureContext && location.hostname !== "localhost" && location.hostname !== "127.0.0.1") {
      resolve({ error: "A localização exige acesso via HTTPS." });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolve({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          precisao: pos.coords.accuracy
        }),
      (err) => {
        const msgs = {
          1: "Permissão de localização negada. Ative o GPS e permita o acesso no navegador.",
          2: "Localização indisponível no momento. Verifique o sinal do GPS.",
          3: "Tempo esgotado ao buscar localização GPS."
        };
        resolve({ error: msgs[err?.code] || "Não foi possível obter localização GPS." });
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  });
}

async function limparFotosAntigasMaisDe90Dias() {
  try {
    const limite90Dias = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();
    await supabase
      .from("registros_ponto")
      .update({ foto_base64: null })
      .not("foto_base64", "is", null)
      .lt("criado_em", limite90Dias);
  } catch {
    // Execução silenciosa em segundo plano
  }
}

// ==================== AUDITORIA DE FALTAS POR FALTA DE FOTO ====================
function getDiasSemFotoDoFuncionario(u, diasLookback = 14) {
  if (!u || u.perfil === "admin" || u.ativo === false) return [];
  const hoje = new Date();
  hoje.setHours(12, 0, 0, 0);
  const criadoUser = u.criado_em ? new Date(u.criado_em) : null;
  if (criadoUser) criadoUser.setHours(0, 0, 0, 0);

  const diasFalta = [];
  for (let i = 1; i <= diasLookback; i++) {
    const d = new Date(hoje);
    d.setDate(d.getDate() - i);
    if (criadoUser && d < criadoUser) continue;

    const dateStr = getLocalDateStr(d);

    const temFolga = state.escalas.some(
      (f) => f.usuario_id === u.id && String(f.data_folga || "").slice(0, 10) === dateStr
    );
    if (temFolga) continue;

    const faltaJaLancada = state.faltas.some(
      (fl) => fl.usuario_id === u.id && String(fl.data_falta || "").slice(0, 10) === dateStr
    );
    if (faltaJaLancada) continue;

    const pontosDoDia = state.registrosPonto.filter(
      (r) => r.usuario_id === u.id && getPontoDateStr(r) === dateStr
    );
    const temEntrada = pontosDoDia.some((r) => (r.tipo || "ENTRADA") === "ENTRADA");
    const temSaida = pontosDoDia.some((r) => r.tipo === "SAIDA");

    if (!temEntrada || !temSaida) {
      diasFalta.push({
        data: dateStr,
        temEntrada,
        temSaida,
        motivoAuto: !temEntrada && !temSaida
          ? "Sem foto de entrada e sem foto de saída"
          : !temEntrada
            ? "Sem foto de entrada"
            : "Sem foto de saída"
      });
    }
  }
  return diasFalta;
}

// ==================== CARREGAMENTO DE DADOS ====================
async function safeSelect(table, orderCol = null, ascending = true) {
  try {
    let q = supabase.from(table).select("*");
    if (orderCol) q = q.order(orderCol, { ascending });
    const { data, error } = await q;
    if (error) return [];
    return data || [];
  } catch {
    return [];
  }
}

async function loadAllData() {
  const [
    produtos,
    necessidadesCompra,
    categorias,
    fornecedores,
    pedidosFornecedor,
    itensPedidoFornecedor,
    locaisCompra,
    mensagens,
    escalas,
    faltas,
    registrosPonto,
    producaoMassa,
    dividasAdmin,
    pagamentosFunc,
    pagamentosForn,
    pagamentos,
    compras,
    conferencias,
    formasPagamento,
    fechamentosCaixa,
    usuarios
  ] = await Promise.all([
    safeSelect("produtos", "nome", true),
    safeSelect("necessidades_compra", "criado_em", false),
    safeSelect("categorias", "nome", true),
    safeSelect("fornecedores", "nome", true),
    safeSelect("pedidos_fornecedor", "criado_em", false),
    safeSelect("itens_pedido_fornecedor", "id", true),
    safeSelect("locais_compra", "frequencia_uso", false),
    safeSelect("mensagens_equipe", "criado_em", false),
    safeSelect("escalas_folga", "data_folga", true),
    safeSelect("faltas_funcionarios", "data_falta", false),
    safeSelect("registros_ponto", "criado_em", false),
    safeSelect("producao_massa", "data_producao", false),
    safeSelect("dividas_admin", "data_vencimento", true),
    safeSelect("pagamentos_funcionarios", "data_pagamento", false),
    safeSelect("pagamentos_fornecedores", "data_pagamento", false),
    safeSelect("pagamentos", "data_pagamento", false),
    safeSelect("compras", "criado_em", false),
    safeSelect("conferencias", "criado_em", false),
    safeSelect("formas_pagamento", "nome", true),
    safeSelect("fechamentos_caixa", "data_fim", false),
    safeSelect("usuarios", "nome_completo", true)
  ]);

  state.produtos = produtos;
  state.necessidadesCompra = necessidadesCompra;
  state.categorias = categorias;
  state.fornecedores = fornecedores;
  state.pedidosFornecedor = pedidosFornecedor;
  state.itensPedidoFornecedor = itensPedidoFornecedor;
  state.locaisCompra = locaisCompra;
  state.mensagens = mensagens;
  state.escalas = escalas;
  state.faltas = faltas;
  state.registrosPonto = registrosPonto;
  state.producaoMassa = producaoMassa;
  state.dividasAdmin = dividasAdmin;
  state.pagamentosFunc = pagamentosFunc;
  state.pagamentosForn = pagamentosForn;
  state.pagamentos = pagamentos;
  state.compras = compras;
  state.conferencias = conferencias;
  state.formasPagamento = formasPagamento;
  state.fechamentosCaixa = fechamentosCaixa;
  state.usuarios = usuarios;
}

function subscribeRealtime() {
  if (state.realtimeChannel) {
    supabase.removeChannel(state.realtimeChannel);
  }
  state.realtimeChannel = supabase
    .channel("pastelaria-v4-realtime")
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "mensagens_equipe" }, async (payload) => {
      const msg = payload.new;
      const uid = state.profile?.id;
      if (!msg.destinatario_id || msg.destinatario_id === uid) {
        await loadAllData();
        renderNav();
        renderMain();
        triggerDeviceNotification(msg.titulo || "📢 Novo aviso da Pastelaria", msg.conteudo || "");
      }
    })
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "escalas_folga" }, async (payload) => {
      const folga = payload.new;
      const uid = state.profile?.id;
      if (folga.usuario_id === uid) {
        await loadAllData();
        renderNav();
        renderMain();
        const diaSem = getWeekdayNameBR(folga.data_folga);
        const obsTxt = folga.observacao ? ` (${folga.observacao})` : "";
        triggerDeviceNotification(
          "🗓️ Nova Folga Programada",
          `Sua folga foi marcada para ${formatDateBR(folga.data_folga)}${diaSem ? ` (${diaSem})` : ""}${obsTxt}.`
        );
      }
    })
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "pagamentos_funcionarios" }, async (payload) => {
      const pg = payload.new;
      const uid = state.profile?.id;
      if (pg.usuario_id === uid) {
        await loadAllData();
        renderNav();
        renderMain();
        const isVale = String(pg.tipo_pagamento || "").toUpperCase() === "VALE";
        const isMassa = String(pg.tipo_pagamento || "").toUpperCase() === "MASSA_TERCEIRIZADA";
        const titulo = isVale
          ? "💸 Vale / Adiantamento Registrado"
          : isMassa
            ? "🫓 Pagamento de Massas Registrado"
            : "💰 Pagamento Registrado";
        const corpo = `${formatMoney(pg.valor)}${pg.forma_pagamento ? ` via ${pg.forma_pagamento}` : ""}${pg.observacao ? ` • ${pg.observacao}` : ""}`;
        triggerDeviceNotification(titulo, corpo);
      }
    })
    .on("postgres_changes", { event: "*", schema: "public", table: "pedidos_fornecedor" }, async () => {
      await loadAllData();
      renderNav();
      if (["inicio", "recebimentos", "fornecedores"].includes(state.activeTab)) {
        renderMain();
      }
    })
    .subscribe();
}

// ==================== AUTENTICAÇÃO ====================
$("#login-form")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const rawUser = $("#login-username").value.trim().toLowerCase();
  const password = $("#login-password").value;
  if (!rawUser || !password) return;

  const email = rawUser.includes("@") ? rawUser : `${rawUser}${INTERNAL_EMAIL_DOMAIN}`;
  const btn = $("#btn-login");
  btn.disabled = true;
  btn.textContent = "Entrando...";

  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  btn.disabled = false;
  btn.textContent = "Entrar no Sistema";

  if (error || !data?.session) {
    showToast("Usuário ou senha inválidos.", "error");
    return;
  }

  await handleAuthenticated(data.session);
});

$("#btn-logout")?.addEventListener("click", async () => {
  if (state.realtimeChannel) supabase.removeChannel(state.realtimeChannel);
  await supabase.auth.signOut();
  state.session = null;
  state.profile = null;
  $("#app-shell").classList.add("hidden");
  $("#login-screen").classList.remove("hidden");
});

$("#btn-home-brand")?.addEventListener("click", () => {
  if (state.activeTab !== "inicio") state.adminOpenPanels = {};
  state.activeTab = "inicio";
  renderNav();
  renderMain();
});

$("#btn-quick-home")?.addEventListener("click", () => {
  if (state.activeTab !== "inicio") state.adminOpenPanels = {};
  state.activeTab = "inicio";
  renderNav();
  renderMain();
});

$("#btn-notify-perm")?.addEventListener("click", requestNotifyPermission);

async function handleAuthenticated(session) {
  state.session = session;
  const uid = session.user.id;
  const { data: prof } = await supabase.from("usuarios").select("*").eq("id", uid).maybeSingle();

  state.profile = prof || {
    id: uid,
    username: session.user.email?.split("@")[0] || "usuario",
    nome_completo: session.user.email?.split("@")[0] || "Usuário",
    perfil: "funcionario",
    ativo: true
  };

  if (state.profile.ativo === false) {
    showToast("Seu usuário está desativado. Fale com o administrador.", "error");
    await supabase.auth.signOut();
    return;
  }

  $("#login-screen").classList.add("hidden");
  $("#app-shell").classList.remove("hidden");
  const roleLabel = { admin: "Administrador", comprador: "Comprador", funcionario: "Funcionário" }[state.profile.perfil] || state.profile.perfil;
  $("#user-badge").textContent = `${getUserDisplayName(state.profile)} • ${roleLabel}`;

  state.activeTab = "inicio";
  state.filters.sort = state.profile.perfil === "comprador" ? "alfabetica" : "desatualizado";

  if (state.profile.perfil === "admin") {
    await limparFotosAntigasMaisDe90Dias();
  }

  await loadAllData();
  subscribeRealtime();
  updateNotifyBtn();
  renderNav();
  renderMain();

  if (state.profile.perfil !== "admin") {
    const unreadMsgs = getUnreadMessagesCount();
    if (unreadMsgs > 0) {
      triggerDeviceNotification(
        "📢 Avisos não lidos",
        `Você tem ${unreadMsgs} mensagem(ns) ou aviso(s) pendente(s) na aba Mensagens & Folgas.`
      );
    }
  }
}

// ==================== NAVEGAÇÃO POR PERFIL ====================
function getTabsForRole() {
  const role = state.profile?.perfil;
  const unread = getUnreadMessagesCount();
  const pendingDeliveries = getPendingDeliveries().length;

  if (role === "funcionario") {
    const tabs = [
      { id: "inicio", label: "🏠 Início" },
      { id: "ponto", label: "📸 Ponto (Entrada/Saída)" }
    ];
    if (state.profile?.faz_massa) {
      tabs.push({ id: "massa", label: "🫓 Massas" });
    }
    tabs.push(
      { id: "conferir", label: "📋 Conferir Estoque" },
      { id: "produtos", label: "📦 Consultar Produtos" },
      { id: "vales", label: "💸 Vale / Adiantamento" },
      { id: "recebimentos", label: "🚚 Recebimentos", badge: pendingDeliveries || null },
      { id: "mensagens", label: "💬 Mensagens & Folgas", badge: unread || null },
      { id: "minha_conta", label: "👤 Minha Conta" }
    );
    return tabs;
  }

  if (role === "comprador") {
    const lowCount = state.produtos.filter((p) => isNeedsShoppingList(p)).length;
    return [
      { id: "inicio", label: "🏠 Início" },
      { id: "lista_mercado", label: "🛒 Lista de Mercado", badge: lowCount || null },
      { id: "consultar_compra", label: "🔎 Todos os Produtos" },
      { id: "compras_feitas", label: "✅ Compras Feitas" },
      { id: "minha_conta", label: "👤 Minha Conta" }
    ];
  }

  const overdueCount = getPendingDeliveries().filter(isOverOneDay).length;
  const lowCount = state.produtos.filter((p) => isNeedsShoppingList(p)).length;
  const staleCount = state.produtos.filter((p) => p.ativo !== false && isStale(p)).length;
  return [
    { id: "inicio", label: "🏠 Início", badge: overdueCount || null },
    { id: "compras_mercado", label: "🛒 Compras Mercado", badge: lowCount || null },
    { id: "fornecedores", label: "🏭 Fornecedores", badge: overdueCount || null },
    { id: "funcionarios", label: "👷 Funcionários" },
    { id: "produtos", label: "📦 Produtos" },
    { id: "conferir_admin", label: "📋 Conferir Estoque", badge: staleCount || null },
    { id: "financeiro", label: "💰 Financeiro & Dívidas" },
    { id: "cadastros", label: "⚙️ Config" }
  ];
}

function renderNav() {
  const nav = $("#main-nav");
  nav.innerHTML = "";
  for (const t of getTabsForRole()) {
    const btn = el(
      "button",
      {
        type: "button",
        class: `nav-btn ${state.activeTab === t.id ? "active" : ""}`,
        "aria-current": state.activeTab === t.id ? "page" : null,
        onClick: () => {
          if (state.activeTab !== t.id) {
            state.adminOpenPanels = {};
          }
          state.activeTab = t.id;
          renderNav();
          renderMain();
        }
      },
      [
        t.label,
        t.badge ? el("span", { class: "nav-counter", text: String(t.badge) }) : null
      ]
    );
    nav.append(btn);
  }
}

function renderMain() {
  Object.values(state.charts).forEach((ch) => ch?.destroy?.());
  state.charts = {};

  const container = $("#main-content");
  container.innerHTML = "";

  if (state.activeTab === "minha_conta") {
    return renderMinhaConta(container);
  }

  const role = state.profile?.perfil;
  if (role === "funcionario") {
    if (state.activeTab === "inicio") return renderFuncHub(container);
    if (state.activeTab === "ponto") return renderFuncPontoEntrada(container);
    if (state.activeTab === "massa") return renderFuncProducaoMassa(container);
    if (state.activeTab === "conferir") return renderFuncConferir(container);
    if (state.activeTab === "produtos") return renderFuncProdutos(container);
    if (state.activeTab === "vales") return renderFuncVales(container);
    if (state.activeTab === "recebimentos") return renderRecebimentos(container);
    if (state.activeTab === "mensagens") return renderFuncMensagens(container);
  }

  if (role === "comprador") {
    if (state.activeTab === "inicio") return renderCompradorHub(container);
    if (state.activeTab === "lista_mercado") return renderCompradorLista(container, { onlyShoppingList: true });
    if (state.activeTab === "consultar_compra") return renderCompradorLista(container, { onlyShoppingList: false });
    if (state.activeTab === "compras_feitas") return renderCompradorHistorico(container);
  }

  // Admin
  if (state.activeTab === "inicio") return renderAdminHub(container);
  if (state.activeTab === "compras_mercado") return renderAdminComprasMercado(container);
  if (state.activeTab === "fornecedores") return renderAdminFornecedores(container);
  if (state.activeTab === "funcionarios") return renderAdminFuncionariosPainel(container);
  if (state.activeTab === "produtos") return renderAdminProdutos(container);
  if (state.activeTab === "conferir_admin") return renderFuncConferir(container);
  if (state.activeTab === "financeiro") return renderAdminFinanceiro(container);
  if (state.activeTab === "cadastros") return renderAdminConfig(container);

  renderAdminHub(container);
}

// ==================== FICHA COMPLETA DO FUNCIONÁRIO (ADMIN + TEMPO TRABALHADO) ====================
function abrirModalFichaFuncionario(u) {
  const uPontos = state.registrosPonto.filter((r) => r.usuario_id === u.id);
  const jornada = calcularJornadaPorDia(uPontos);
  const uFaltas = state.faltas.filter((f) => f.usuario_id === u.id);
  const uDiasSemFoto = getDiasSemFotoDoFuncionario(u, 14);
  const uValesAbertos = state.pagamentosFunc.filter(
    (p) => p.usuario_id === u.id && String(p.tipo_pagamento || "").toUpperCase() === "VALE" && p.status !== "ABATIDO"
  );
  const uPagamentos = state.pagamentosFunc.filter((p) => p.usuario_id === u.id);
  const uMassas = state.producaoMassa.filter((m) => m.usuario_id === u.id);
  const uMassasPendentes = uMassas.filter((m) => !m.pago);
  const totalVales = uValesAbertos.reduce((a, b) => a + Number(b.valor || 0), 0);
  const totalMassasPendentes = uMassasPendentes.reduce((a, b) => a + Number(b.valor_total || 0), 0);

  openModal(`📋 Ficha Completa — ${getUserDisplayName(u)}`, (body) => {
    body.append(
      el("div", { class: "stats-grid" }, [
        el("div", { class: "stat-box" }, [
          el("div", { class: "stat-label", text: "Tempo Total Trabalhado" }),
          el("div", { class: "stat-value", style: "color:var(--primary);", text: formatDurationMinutes(jornada.totalMinutes) })
        ]),
        el("div", { class: "stat-box" }, [
          el("div", { class: "stat-label", text: "Salário Base" }),
          el("div", { class: "stat-value", text: formatMoney(u.valor_base_pagamento || 0) })
        ]),
        el("div", { class: "stat-box" }, [
          el("div", { class: "stat-label", text: "Vales a Abater" }),
          el("div", { class: "stat-value", style: "color:var(--danger);", text: formatMoney(totalVales) })
        ]),
        el("div", { class: "stat-box" }, [
          el("div", { class: "stat-label", text: "Faltas Registradas" }),
          el("div", { class: "stat-value", style: "color:var(--danger);", text: String(uFaltas.length) })
        ]),
        u.faz_massa
          ? el("div", { class: "stat-box" }, [
              el("div", { class: "stat-label", text: "Massas a Pagar (À Parte)" }),
              el("div", { class: "stat-value", style: "color:var(--primary);", text: formatMoney(totalMassasPendentes) })
            ])
          : null
      ]),
      el("div", { style: "display:flex; gap:0.5rem; flex-wrap:wrap; margin-bottom:0.75rem;" }, [
        el("button", {
          type: "button",
          class: "btn btn-outline btn-sm",
          text: "✏️ Editar Cadastro",
          onClick: () => abrirModalEditarUsuario(u)
        }),
        el("button", {
          type: "button",
          class: "btn btn-success btn-sm",
          text: "💵 Pagar Salário",
          onClick: () => abrirModalPagarFuncionario(u, uValesAbertos)
        }),
        u.faz_massa
          ? el("button", {
              type: "button",
              class: "btn btn-primary btn-sm",
              text: "🫓 Pagar Massas à Parte",
              onClick: () => abrirModalPagarMassasFuncionario(u, uMassasPendentes)
            })
          : null
      ])
    );

    const boxJornada = el("div", { class: "card" }, [
      el("h4", { class: "card-title", text: `⏱️ Tempo Trabalhado por Dia (Total: ${formatDurationMinutes(jornada.totalMinutes)})` })
    ]);
    if (!jornada.dias.length) {
      boxJornada.append(el("p", { class: "page-subtitle", text: "Sem registros de entrada e saída para calcular tempo trabalhado." }));
    } else {
      for (const jd of jornada.dias.slice(0, 15)) {
        const entTxt = jd.entrada
          ? new Date(jd.entrada).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })
          : "—";
        const saiTxt = jd.saida
          ? new Date(jd.saida).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })
          : "—";
        boxJornada.append(
          el("div", { class: "item-row" }, [
            el("div", { class: "item-top" }, [
              el("div", {}, [
                el("strong", { text: formatDateBR(jd.data) }),
                el("div", { class: "page-subtitle", text: `Entrada: ${entTxt} • Saída: ${saiTxt}` })
              ]),
              el("span", {
                class: `badge ${jd.minutos !== null ? "badge-success" : "badge-warning"}`,
                text: jd.minutos !== null ? formatDurationMinutes(jd.minutos) : "Incompleto"
              })
            ])
          ])
        );
      }
    }
    body.append(boxJornada);

    if (uDiasSemFoto.length) {
      const boxSemFoto = el("div", { class: "card", style: "border-left:4px solid var(--danger);" }, [
        el("h4", { class: "card-title", text: `⚠️ Dias Sem Foto de Ponto (${uDiasSemFoto.length})` })
      ]);
      for (const df of uDiasSemFoto.slice(0, 10)) {
        boxSemFoto.append(
          el("div", { class: "item-row alert-low" }, [
            el("div", { class: "item-top" }, [
              el("div", {}, [
                el("strong", { text: formatDateBR(df.data) }),
                el("div", { class: "page-subtitle", text: df.motivoAuto })
              ]),
              el("button", {
                type: "button",
                class: "btn btn-danger btn-sm",
                text: "Confirmar Falta",
                onClick: async () => {
                  await safeDbInsert("faltas_funcionarios", {
                    usuario_id: u.id,
                    data_falta: df.data,
                    justificada: false,
                    motivo: `Falta automática: ${df.motivoAuto}`,
                    registrado_por: state.profile.id
                  });
                  showToast(`Falta de ${formatDateBR(df.data)} confirmada!`, "success");
                  await loadAllData();
                  abrirModalFichaFuncionario(u);
                }
              })
            ])
          ])
        );
      }
      body.append(boxSemFoto);
    }

    const boxPonto = el("div", { class: "card" }, [
      el("h4", { class: "card-title", text: `📸 Registros de Ponto — Entrada e Saída (${uPontos.length})` })
    ]);
    if (!uPontos.length) {
      boxPonto.append(el("p", { class: "page-subtitle", text: "Nenhuma foto de entrada/saída registrada." }));
    } else {
      for (const r of uPontos.slice(0, 20)) {
        const isSaida = r.tipo === "SAIDA";
        boxPonto.append(
          el("div", { class: "item-row" }, [
            el("div", { class: "item-top" }, [
              el("div", { style: "display:flex; gap:0.65rem; align-items:center;" }, [
                r.foto_base64
                  ? el("img", {
                      src: r.foto_base64,
                      alt: `Ponto ${r.tipo || "ENTRADA"}`,
                      style: "width:48px; height:48px; object-fit:cover; border-radius:8px; border:1px solid var(--border);"
                    })
                  : el("span", {
                      class: "badge badge-neutral",
                      text: "Foto expirada (+90d)"
                    }),
                el("div", {}, [
                  el("strong", { text: `${isSaida ? "🔴 SAÍDA" : "🟢 ENTRADA"} • ${formatDateTime(r.criado_em)}` }),
                  el("div", {
                    class: "page-subtitle",
                    text: `${r.latitude ? `GPS: ${Number(r.latitude).toFixed(5)}, ${Number(r.longitude).toFixed(5)}` : "Sem GPS"}${r.observacao ? ` • ${r.observacao}` : ""}`
                  })
                ])
              ]),
              r.latitude && r.longitude
                ? el("a", {
                    href: `https://www.google.com/maps?q=${r.latitude},${r.longitude}`,
                    target: "_blank",
                    rel: "noopener",
                    class: "btn btn-outline btn-sm",
                    text: "📍 Mapa"
                  })
                : null
            ])
          ])
        );
      }
    }
    body.append(boxPonto);

    if (u.faz_massa || uMassas.length) {
      const boxMassa = el("div", { class: "card" }, [
        el("h4", { class: "card-title", text: `🫓 Produção de Massa Terceirizada (${formatMoney(u.valor_por_massa || 0)}/massa)` })
      ]);
      if (!uMassas.length) {
        boxMassa.append(el("p", { class: "page-subtitle", text: "Nenhuma produção de massa lançada." }));
      } else {
        for (const m of uMassas.slice(0, 15)) {
          boxMassa.append(
            el("div", { class: "item-row" }, [
              el("div", { class: "item-top" }, [
                el("div", {}, [
                  el("strong", { text: `${formatDateBR(m.data_producao)} • ${m.quantidade} massa(s) = ${formatMoney(m.valor_total)}` }),
                  m.observacao ? el("div", { class: "page-subtitle", text: m.observacao }) : null
                ]),
                el("span", {
                  class: `badge ${m.pago ? "badge-success" : "badge-warning"}`,
                  text: m.pago ? "Pago" : "A pagar"
                })
              ])
            ])
          );
        }
      }
      body.append(boxMassa);
    }

    const boxFin = el("div", { class: "card" }, [
      el("h4", { class: "card-title", text: "💸 Vales, Pagamentos e Faltas" })
    ]);
    for (const fl of uFaltas.slice(0, 10)) {
      boxFin.append(
        el("div", { class: "item-row alert-low" }, [
          el("div", { class: "item-top" }, [
            el("strong", { text: `🚫 Falta em ${formatDateBR(fl.data_falta)}${fl.motivo ? ` — ${fl.motivo}` : ""}` }),
            el("span", { class: `badge ${fl.justificada ? "badge-info" : "badge-danger"}`, text: fl.justificada ? "Justificada" : "Falta" })
          ])
        ])
      );
    }
    for (const pg of uPagamentos.slice(0, 15)) {
      const isVale = String(pg.tipo_pagamento || "").toUpperCase() === "VALE";
      boxFin.append(
        el("div", { class: "item-row" }, [
          el("div", { class: "item-top" }, [
            el("div", {}, [
              el("strong", { text: `${isVale ? "💸 Vale" : `💵 ${pg.tipo_pagamento}`} • ${formatMoney(pg.valor)}` }),
              el("div", { class: "page-subtitle", text: `${formatDateBR(pg.data_pagamento)}${pg.observacao ? ` • ${pg.observacao}` : ""}` })
            ]),
            isVale
              ? el("span", { class: `badge ${pg.status === "ABATIDO" ? "badge-neutral" : "badge-warning"}`, text: pg.status === "ABATIDO" ? "Abatido" : "A abater" })
              : el("span", { class: "badge badge-success", text: "Pago" })
          ])
        ])
      );
    }
    if (!uFaltas.length && !uPagamentos.length) {
      boxFin.append(el("p", { class: "page-subtitle", text: "Nenhum registro de falta, vale ou pagamento." }));
    }
    body.append(boxFin);
  });
}

// ==================== EDITAR USUÁRIO (LÁPIS DO ADMIN — INCLUI MASSA TERCEIRIZADA) ====================
function abrirModalEditarUsuario(u) {
  openModal(`✏️ Editar Usuário — ${getUserDisplayName(u)}`, (body) => {
    const nomeInp = el("input", { type: "text", value: u.nome_completo || "" });
    const userInp = el("input", { type: "text", value: u.username || "" });
    const roleSel = el("select", {}, [
      el("option", { value: "funcionario", text: "Funcionário", selected: u.perfil === "funcionario" }),
      el("option", { value: "comprador", text: "Comprador", selected: u.perfil === "comprador" }),
      el("option", { value: "admin", text: "Administrador", selected: u.perfil === "admin" })
    ]);
    const wppInp = el("input", { type: "tel", value: u.telefone_wpp || "", placeholder: "Ex: 73999999999" });
    const ativoSel = el("select", {}, [
      el("option", { value: "true", text: "Ativo", selected: u.ativo !== false }),
      el("option", { value: "false", text: "Inativo (Bloqueado)", selected: u.ativo === false })
    ]);
    const formaSalSel = el("select", {}, [
      el("option", { value: "SALARIO_MINIMO", text: "Salário Mínimo", selected: u.forma_pagamento_salario === "SALARIO_MINIMO" }),
      el("option", { value: "QUINZENAL", text: "Quinzenal", selected: u.forma_pagamento_salario === "QUINZENAL" }),
      el("option", { value: "DIARIA", text: "Diária", selected: u.forma_pagamento_salario === "DIARIA" }),
      el("option", { value: "MENSAL_FIXO", text: "Mensal Fixo", selected: u.forma_pagamento_salario === "MENSAL_FIXO" })
    ]);
    const valBaseInp = createMoneyInput({ value: u.valor_base_pagamento || 0, placeholder: "0,00" });
    const recFields = buildRecorrenciaFields(`edit-user-${u.id}`, u, { allowDiaria: true });

    const fazMassaChkId = nextFieldId("edit-faz-massa");
    const fazMassaChk = el("input", {
      id: fazMassaChkId,
      type: "checkbox",
      checked: Boolean(u.faz_massa),
      style: "width:20px; height:20px; accent-color: var(--primary);"
    });
    const valorMassaInp = createMoneyInput({ value: u.valor_por_massa || 25, placeholder: "25,00" });
    const valorMassaWrap = formField("Valor pago por massa feita (R$)", valorMassaInp, {
      helpText: "Pago à parte, sem necessidade de ponto para essa produção"
    });
    valorMassaWrap.classList.toggle("hidden", !fazMassaChk.checked);
    fazMassaChk.addEventListener("change", () => {
      valorMassaWrap.classList.toggle("hidden", !fazMassaChk.checked);
    });

    const massaBox = el("div", { class: "item-row", style: "margin-bottom:0.75rem;" }, [
      el("label", {
        for: fazMassaChkId,
        style: "display:flex; align-items:center; gap:0.55rem; margin:0; cursor:pointer; font-weight:700;"
      }, [
        fazMassaChk,
        "🫓 Faz massa terceirizada? (ganha por quantidade de massa feita, à parte do salário)"
      ]),
      valorMassaWrap
    ]);

    const btnSalvar = el("button", {
      type: "button",
      class: "btn btn-success btn-block",
      text: "✓ Salvar Alterações",
      onClick: async () => {
        const novoNome = nomeInp.value.trim();
        const novoLogin = userInp.value.trim().toLowerCase().replace(/[^a-z0-9._-]/g, "");
        if (!novoNome || !novoLogin) {
          showToast("Informe o nome e o login.", "error");
          return;
        }

        if (u.id === state.profile.id && novoLogin !== state.profile.username) {
          const { error: authErr } = await supabase.auth.updateUser({
            email: `${novoLogin}${INTERNAL_EMAIL_DOMAIN}`
          });
          if (authErr) {
            showToast(`Erro ao atualizar login no Auth: ${authErr.message}`, "error");
            return;
          }
        }

        const recData = recFields.getValues();
        const isAtivo = ativoSel.value === "true";
        const fazMassa = fazMassaChk.checked;
        const valorPorMassa = fazMassa ? parseMoneyInput(valorMassaInp.value) : 0;

        const { error } = await safeDbUpdate(
          "usuarios",
          {
            nome_completo: novoNome,
            username: novoLogin,
            perfil: roleSel.value,
            telefone_wpp: normalizePhoneBR(wppInp.value) || null,
            forma_pagamento_salario: formaSalSel.value,
            valor_base_pagamento: parseMoneyInput(valBaseInp.value),
            faz_massa: fazMassa,
            valor_por_massa: valorPorMassa,
            ...recData,
            ativo: isAtivo
          },
          "id",
          u.id
        );

        if (error) {
          showToast(`Erro ao salvar usuário: ${error.message}`, "error");
          return;
        }

        if (u.id === state.profile.id) {
          state.profile.nome_completo = novoNome;
          state.profile.username = novoLogin;
          state.profile.perfil = roleSel.value;
          state.profile.faz_massa = fazMassa;
          state.profile.valor_por_massa = valorPorMassa;
          const roleLabel = { admin: "Administrador", comprador: "Comprador", funcionario: "Funcionário" }[roleSel.value] || roleSel.value;
          $("#user-badge").textContent = `${novoNome} • ${roleLabel}`;
        }

        closeModal();
        showToast("Informações do usuário atualizadas!", "success");
        await loadAllData();
        renderNav();
        renderMain();
      }
    });

    body.append(
      el("div", { class: "grid-2" }, [
        formField("Nome completo", nomeInp, { required: true }),
        formField("Login de acesso", userInp, { required: true })
      ]),
      el("div", { class: "grid-3" }, [
        formField("Perfil", roleSel),
        formField("WhatsApp", wppInp),
        formField("Status", ativoSel)
      ]),
      el("div", { class: "grid-2" }, [
        formField("Forma de Pagamento (Salário)", formaSalSel),
        formField("Valor Base Salário (R$)", valBaseInp)
      ]),
      massaBox,
      recFields.wrapper,
      btnSalvar
    );
  });
}

// ==================== MINHA CONTA (SOMENTE ADMIN PODE ALTERAR DADOS DO USUÁRIO) ====================
function renderMinhaConta(container) {
  const prof = state.profile;
  const isAdmin = prof?.perfil === "admin";

  container.append(
    el("div", { class: "page-header" }, [
      el("div", {}, [
        el("h2", { class: "page-title", text: "👤 Minha Conta" }),
        el("p", {
          class: "page-subtitle",
          text: isAdmin
            ? "Gerencie seus dados de acesso"
            : "Apenas o administrador pode alterar suas informações cadastrais"
        })
      ])
    ])
  );

  const infoCard = el("div", { class: "card" }, [
    el("h3", { class: "card-title", text: "📋 Informações da Conta" }),
    el("div", { class: "item-row" }, [
      el("div", {}, [el("strong", { text: "Nome: " }), el("span", { text: getUserDisplayName(prof) })]),
      el("div", {}, [el("strong", { text: "Usuário de login: " }), el("span", { text: prof.username || "—" })]),
      el("div", {}, [el("strong", { text: "Perfil: " }), el("span", { text: prof.perfil || "—" })]),
      prof.faz_massa
        ? el("div", {}, [
            el("strong", { text: "Função extra: " }),
            el("span", { text: `🫓 Produção de Massa (${formatMoney(prof.valor_por_massa || 0)} por massa)` })
          ])
        : null,
      prof.telefone_wpp
        ? el("div", {}, [el("strong", { text: "WhatsApp: " }), el("span", { text: prof.telefone_wpp })])
        : null
    ])
  ]);
  container.append(infoCard);

  if (!isAdmin) {
    container.append(
      el("div", { class: "card", style: "border-left: 4px solid var(--warning);" }, [
        el("p", {
          class: "page-subtitle",
          text: "🔒 Alterações de nome, usuário, senha ou telefone são feitas exclusivamente pelo administrador."
        })
      ])
    );
    return;
  }

  const dadosCard = el("div", { class: "card" }, [
    el("h3", { class: "card-title", text: "✏️ Alterar Nome e Login (Admin)" })
  ]);
  const nomeInp = el("input", { type: "text", value: prof.nome_completo || "" });
  const loginInp = el("input", { type: "text", value: prof.username || "" });
  const wppInp = el("input", { type: "tel", value: prof.telefone_wpp || "", placeholder: "Ex: 73999999999" });

  const btnSalvarDados = el("button", {
    type: "button",
    class: "btn btn-primary btn-block",
    text: "Salvar Nome e Login",
    onClick: async () => {
      const novoNome = nomeInp.value.trim();
      const novoLogin = loginInp.value.trim().toLowerCase().replace(/[^a-z0-9._-]/g, "");
      if (!novoNome || !novoLogin) {
        showToast("Preencha o nome e o login.", "error");
        return;
      }

      if (novoLogin !== prof.username) {
        const novoEmail = `${novoLogin}${INTERNAL_EMAIL_DOMAIN}`;
        const { error: authErr } = await supabase.auth.updateUser({ email: novoEmail });
        if (authErr) {
          showToast(`Erro ao atualizar login no Auth: ${authErr.message}`, "error");
          return;
        }
      }

      const { error: upErr } = await safeDbUpdate(
        "usuarios",
        {
          nome_completo: novoNome,
          username: novoLogin,
          telefone_wpp: normalizePhoneBR(wppInp.value) || null
        },
        "id",
        prof.id
      );

      if (upErr) {
        showToast(`Erro ao atualizar perfil: ${upErr.message}`, "error");
        return;
      }

      state.profile.nome_completo = novoNome;
      state.profile.username = novoLogin;
      state.profile.telefone_wpp = normalizePhoneBR(wppInp.value) || null;
      $("#user-badge").textContent = `${novoNome} • Administrador`;
      showToast("Dados da conta atualizados!", "success");
      await loadAllData();
      renderMain();
    }
  });

  dadosCard.append(
    el("div", { class: "grid-3" }, [
      formField("Nome completo", nomeInp, { required: true }),
      formField("Login de acesso", loginInp, { required: true, helpText: "Somente letras minúsculas e números" }),
      formField("WhatsApp", wppInp)
    ]),
    btnSalvarDados
  );
  container.append(dadosCard);

  const passCard = el("div", { class: "card" }, [
    el("h3", { class: "card-title", text: "🔒 Alterar Senha (Admin)" })
  ]);
  const novaSenhaInp = el("input", { type: "password", placeholder: "Nova senha (mín. 6 caracteres)", autocomplete: "new-password" });
  const confSenhaInp = el("input", { type: "password", placeholder: "Repita a nova senha", autocomplete: "new-password" });

  const btnSalvarSenha = el("button", {
    type: "button",
    class: "btn btn-success btn-block",
    text: "Atualizar Senha",
    onClick: async () => {
      const s1 = novaSenhaInp.value;
      const s2 = confSenhaInp.value;
      if (s1.length < 6) {
        showToast("A senha deve ter pelo menos 6 caracteres.", "error");
        return;
      }
      if (s1 !== s2) {
        showToast("As senhas não conferem.", "error");
        return;
      }
      const { error } = await supabase.auth.updateUser({ password: s1 });
      if (error) {
        showToast(`Erro ao trocar senha: ${error.message}`, "error");
        return;
      }
      novaSenhaInp.value = "";
      confSenhaInp.value = "";
      showToast("Senha alterada com sucesso!", "success");
    }
  });

  passCard.append(
    el("div", { class: "grid-2" }, [
      formField("Nova senha", novaSenhaInp, { required: true }),
      formField("Confirmar nova senha", confSenhaInp, { required: true })
    ]),
    btnSalvarSenha
  );
  container.append(passCard);
}

// ==================== MODAL RÁPIDO PARA ADICIONAR DÍVIDA ====================
function abrirModalAdicionarDivida() {
  openModal("📌 Adicionar Dívida", (body) => {
    const descInp = el("input", { type: "text", placeholder: "Ex: Aluguel, Energia, IPVA, Empréstimo" });
    const dtVencInp = el("input", { type: "date", value: getLocalDateStr() });
    const recSel = el("select", {}, [
      el("option", { value: "UNICA", text: "Única (Não se repete)" }),
      el("option", { value: "SEMANAL", text: "Semanal" }),
      el("option", { value: "QUINZENAL", text: "Quinzenal" }),
      el("option", { value: "MENSAL", text: "Mensal" }),
      el("option", { value: "ANUAL", text: "Anual" })
    ]);
    const valInp = createMoneyInput({ placeholder: "0,00" });

    const btnSalvar = el("button", {
      type: "button",
      class: "btn btn-primary btn-block",
      text: "✓ Salvar Dívida",
      onClick: async () => {
        const titulo = descInp.value.trim();
        const valorTotal = parseMoneyInput(valInp.value);
        if (!titulo || valorTotal <= 0) {
          showToast("Informe a descrição e o valor da dívida.", "error");
          return;
        }

        const { error } = await safeDbInsert("dividas_admin", {
          titulo,
          valor_total: valorTotal,
          valor_pago: 0,
          data_vencimento: dtVencInp.value || getLocalDateStr(),
          recorrencia: recSel.value,
          status: "NAO_PAGO",
          criado_por: state.profile.id
        });

        if (error) {
          showToast(`Erro ao salvar dívida: ${error.message}`, "error");
          return;
        }

        closeModal();
        showToast("Dívida adicionada!", "success");
        await loadAllData();
        renderNav();
        renderMain();
      }
    });

    body.append(
      formField("Descrição", descInp, { required: true }),
      el("div", { class: "grid-3" }, [
        formField("Data de Pagamento", dtVencInp, { required: true }),
        formField("Frequência", recSel),
        formField("Valor (R$)", valInp, { required: true })
      ]),
      btnSalvar
    );
  });
}

// ==================== EDITAR ITEM / PRODUTO ====================
function abrirModalEditarProduto(p) {
  openModal(`✏️ Editar Item — ${p.nome}`, (body) => {
    const nomeInp = el("input", { type: "text", value: p.nome || "" });
    const subSel = el("select", {}, [
      ...FIXED_SUBGRUPOS.map((s) =>
        el("option", {
          value: s,
          text: `${getSubgrupoEmoji(s)} ${s}`,
          selected: getSubgrupo(p) === s
        })
      )
    ]);
    const unInp = el("input", { type: "text", value: p.unidade || "un" });
    const minInp = el("input", { type: "number", step: "any", min: "0", value: p.limite_minimo ?? 0 });
    const qtdInp = el("input", { type: "number", step: "any", min: "0", value: p.quantidade_atual ?? 0 });

    const temFornInit = Boolean(p.fornecedor_id) || Number(p.preco_padrao || 0) > 0;
    const temFornChkId = nextFieldId("edit-tem-forn");
    const temFornChk = el("input", {
      id: temFornChkId,
      type: "checkbox",
      checked: temFornInit,
      style: "width:20px; height:20px; accent-color: var(--primary);"
    });

    const fornSel = el("select", {}, [
      el("option", { value: "", text: "Selecione o fornecedor..." }),
      ...state.fornecedores
        .filter((f) => f.ativo !== false)
        .map((f) => el("option", { value: f.id, text: f.nome, selected: p.fornecedor_id === f.id }))
    ]);
    const tipoPrecoSel = el("select", {}, [
      el("option", { value: "FIXO", text: "Preço Fixo por Unidade/Litro", selected: (p.tipo_precificacao || "FIXO") === "FIXO" }),
      el("option", { value: "VARIAVEL", text: "Valor Variável (ex: Por peso)", selected: p.tipo_precificacao === "VARIAVEL" })
    ]);
    const precoPadraoInp = createMoneyInput({ value: p.preco_padrao || 0, placeholder: "0,00" });

    const fornWrap = el("div", { class: "grid-3" }, [
      formField("Fornecedor", fornSel),
      formField("Tipo de Preço", tipoPrecoSel),
      formField("Preço Padrão (R$)", precoPadraoInp)
    ]);

    const syncForn = () => {
      const active = temFornChk.checked;
      fornSel.disabled = !active;
      tipoPrecoSel.disabled = !active;
      precoPadraoInp.disabled = !active;
      fornWrap.style.opacity = active ? "1" : "0.55";
      if (!active) {
        fornSel.value = "";
        precoPadraoInp.value = "";
      }
    };
    temFornChk.addEventListener("change", syncForn);
    syncForn();

    const btnSalvar = el("button", {
      type: "button",
      class: "btn btn-success btn-block",
      text: "✓ Salvar Alterações do Item",
      onClick: async () => {
        const novoNome = nomeInp.value.trim();
        if (!novoNome) {
          showToast("Informe o nome do item.", "error");
          return;
        }
        const subgrupoFinal = normalizeSubgrupo(subSel.value);
        const catId = await resolveCategoriaIdForSubgrupo(subgrupoFinal);
        const hasForn = temFornChk.checked;
        const nowIso = new Date().toISOString();

        const { error } = await safeDbUpdate(
          "produtos",
          {
            nome: novoNome,
            emoji: getSubgrupoEmoji(subgrupoFinal),
            subgrupo: subgrupoFinal,
            categoria_nome: subgrupoFinal,
            ...(catId ? { categoria_id: catId } : {}),
            unidade: unInp.value.trim() || "un",
            limite_minimo: Number(minInp.value || 0),
            quantidade_atual: Number(qtdInp.value || 0),
            fornecedor_id: hasForn && fornSel.value ? fornSel.value : null,
            tipo_precificacao: hasForn ? tipoPrecoSel.value : "VARIAVEL",
            preco_padrao: hasForn ? parseMoneyInput(precoPadraoInp.value) : 0,
            atualizado_em: nowIso
          },
          "id",
          p.id
        );

        if (error) {
          showToast(`Erro ao atualizar item: ${error.message}`, "error");
          return;
        }

        delete state.comprasConcluidasIds[p.id];
        closeModal();
        showToast("Item atualizado com sucesso!", "success");
        await loadAllData();
        renderMain();
      }
    });

    body.append(
      el("div", { class: "grid-2" }, [
        formField("Nome do Item", nomeInp, { required: true }),
        formField("Subgrupo", subSel, { required: true })
      ]),
      el("div", { class: "grid-3" }, [
        formField("Unidade", unInp),
        formField("Limite Mínimo", minInp),
        formField("Quantidade Atual", qtdInp)
      ]),
      el("div", { class: "item-row", style: "margin-bottom:0.75rem; padding:0.65rem 0.8rem;" }, [
        el("label", {
          for: temFornChkId,
          style: "display:flex; align-items:center; gap:0.55rem; margin:0; cursor:pointer; font-weight:700;"
        }, [temFornChk, "Possui fornecedor / preço padrão?"])
      ]),
      fornWrap,
      btnSalvar
    );
  });
}

// ==================== AÇÕES DE ESTOQUE, CONFERÊNCIA & EXCLUSÃO ====================
async function salvarConferenciaProduto(produto, novaQtd) {
  const qtdNum = Number(novaQtd);
  if (Number.isNaN(qtdNum) || qtdNum < 0) {
    showToast("Informe uma quantidade válida (0 ou maior).", "error");
    return;
  }

  const ok = await confirmAction({
    title: "Confirmar Atualização de Estoque",
    message: `Deseja atualizar a quantidade do item ${produto.nome} para ${qtdNum} ${produto.unidade || "un"}?`,
    confirmLabel: "Atualizar",
    cancelLabel: "Cancelar"
  });
  if (!ok) return;

  const anterior = Number(produto.quantidade_atual || 0);
  const nowIso = new Date().toISOString();

  const { error: upErr } = await safeDbUpdate(
    "produtos",
    {
      quantidade_atual: qtdNum,
      ultima_conferencia_em: nowIso,
      atualizado_em: nowIso
    },
    "id",
    produto.id
  );

  if (upErr) {
    showToast(`Erro ao atualizar estoque: ${upErr.message}`, "error");
    return;
  }

  if (qtdNum >= Number(produto.limite_minimo || 0)) {
    delete state.comprasConcluidasIds[produto.id];
  }

  await safeDbInsert("conferencias", {
    produto_id: produto.id,
    usuario_id: state.profile.id,
    quantidade_anterior: anterior,
    quantidade_informada: qtdNum,
    criado_em: nowIso
  });

  await safeDbInsert("movimentacoes_estoque", {
    produto_id: produto.id,
    usuario_id: state.profile.id,
    tipo: "CONFERENCIA",
    quantidade_anterior: anterior,
    quantidade_movimentada: qtdNum - anterior,
    quantidade_nova: qtdNum,
    observacao: `Conferência de ${anterior} para ${qtdNum}`,
    criado_em: nowIso
  });

  showToast(`Estoque de "${produto.nome}" atualizado para ${qtdNum}!`, "success");
  await loadAllData();
  renderNav();
  renderMain();
}

async function excluirProduto(produto) {
  const ok = await confirmAction({
    title: "Excluir Produto",
    message: `Deseja realmente excluir o produto "${produto.nome}"?`,
    confirmLabel: "Excluir",
    cancelLabel: "Cancelar",
    danger: true
  });
  if (!ok) return;

  const { error } = await supabase.from("produtos").delete().eq("id", produto.id);

  if (error) {
    if (error.code === "23503") {
      const { error: softErr } = await safeDbUpdate("produtos", { ativo: false }, "id", produto.id);
      if (softErr) {
        showToast(`Erro ao remover produto: ${softErr.message}`, "error");
        return;
      }
      delete state.compraCart[produto.id];
      delete state.comprasConcluidasIds[produto.id];
      showToast(`Produto "${produto.nome}" removido da lista ativa (histórico preservado).`, "success");
      await loadAllData();
      renderNav();
      renderMain();
      return;
    }

    showToast(`Erro ao excluir produto: ${error.message}`, "error");
    return;
  }

  delete state.compraCart[produto.id];
  delete state.comprasConcluidasIds[produto.id];
  showToast(`Produto "${produto.nome}" excluído!`, "success");
  await loadAllData();
  renderNav();
  renderMain();
}

// ==================== PERFIL FUNCIONÁRIO ====================
function renderFuncHub(container) {
  const ativos = state.produtos.filter((p) => p.ativo !== false);
  const desatualizados = ativos.filter(isStale).length;
  const baixos = ativos.filter(isLowStock).length;
  const unread = getUnreadMessagesCount();
  const pending = getPendingDeliveries();
  const overdue = pending.filter(isOverOneDay).length;

  const hojeStr = getLocalDateStr();
  const pontosHoje = state.registrosPonto.filter(
    (r) => r.usuario_id === state.profile.id && getPontoDateStr(r) === hojeStr
  );
  const bateuEntradaHoje = pontosHoje.some((r) => (r.tipo || "ENTRADA") === "ENTRADA");
  const bateuSaidaHoje = pontosHoje.some((r) => r.tipo === "SAIDA");

  const meusVales = state.pagamentosFunc.filter(
    (p) => p.usuario_id === state.profile.id && String(p.tipo_pagamento || "").toUpperCase() === "VALE" && p.status !== "ABATIDO"
  );
  const totalVales = meusVales.reduce((acc, v) => acc + Number(v.valor || 0), 0);

  const minhasMassasPendentes = state.producaoMassa.filter(
    (m) => m.usuario_id === state.profile.id && !m.pago
  );
  const totalMassas = minhasMassasPendentes.reduce((acc, m) => acc + Number(m.valor_total || 0), 0);

  container.append(
    el("div", { class: "page-header" }, [
      el("div", {}, [
        el("h2", { class: "page-title", text: `Olá, ${getUserDisplayName(state.profile)}!` }),
        el("p", { class: "page-subtitle", text: "Escolha o que você precisa fazer agora" })
      ])
    ])
  );

  if (!bateuEntradaHoje || !bateuSaidaHoje) {
    const avisoTxt = !bateuEntradaHoje
      ? "📸 Você ainda não tirou a foto de ENTRADA hoje (quem não tira foto leva falta)."
      : "📸 Entrada registrada! Lembre-se de tirar a foto de SAÍDA ao encerrar o expediente.";

    container.append(
      el("div", { class: "card", style: "border-left: 5px solid var(--primary); background: var(--primary-soft);" }, [
        el("strong", { text: avisoTxt }),
        el("div", { style: "margin-top:0.45rem;" }, [
          el("button", {
            type: "button",
            class: "btn btn-primary btn-sm",
            text: !bateuEntradaHoje ? "Registrar Foto de Entrada" : "Registrar Foto de Saída",
            onClick: () => {
              state.activeTab = "ponto";
              renderNav();
              renderMain();
            }
          })
        ])
      ])
    );
  }

  if (overdue > 0) {
    container.append(
      el("div", { class: "card", style: "border-left: 5px solid var(--danger); background: var(--danger-soft);" }, [
        el("strong", { text: `⏰ Atenção: ${overdue} entrega(s) pendente(s) há mais de 1 dia!` }),
        el("p", { class: "page-subtitle", style: "margin-top:0.25rem;", text: "Atualize o status do recebimento na aba Recebimentos." })
      ])
    );
  }

  const tiles = [
    {
      icon: "📸",
      title: "Ponto (Entrada e Saída)",
      desc: "1 foto no início do expediente e 1 foto no final",
      badge: bateuEntradaHoje && bateuSaidaHoje ? "Completo hoje" : bateuEntradaHoje ? "Falta Saída" : "Pendente",
      tab: "ponto"
    }
  ];

  if (state.profile?.faz_massa) {
    tiles.push({
      icon: "🫓",
      title: "Massas",
      desc: `Registrar quantidade de massas feitas (${formatMoney(state.profile.valor_por_massa || 0)}/massa)`,
      badge: totalMassas > 0 ? formatMoney(totalMassas) : null,
      tab: "massa"
    });
  }

  tiles.push(
    {
      icon: "📋",
      title: "Conferir Estoque",
      desc: "Contar itens por subgrupo e atualizar quantidades",
      badge: desatualizados ? `${desatualizados} desat.` : null,
      tab: "conferir"
    },
    {
      icon: "💸",
      title: "Vale / Adiantamento",
      desc: "Registrar dinheiro ou itens pegos para descontar no mês",
      badge: totalVales > 0 ? formatMoney(totalVales) : null,
      tab: "vales"
    },
    {
      icon: "📦",
      title: "Consultar Produtos",
      desc: "Ver saldos e produtos com estoque baixo",
      badge: baixos ? `${baixos} baixo` : null,
      tab: "produtos"
    },
    {
      icon: "🚚",
      title: "Recebimentos",
      desc: "Confirmar chegada de pedidos de fornecedores",
      badge: pending.length ? `${pending.length} pend.` : null,
      tab: "recebimentos"
    },
    {
      icon: "💬",
      title: "Mensagens & Folgas",
      desc: "Recados do admin, avisos e sua escala de folga",
      badge: unread ? `${unread} nova(s)` : null,
      tab: "mensagens"
    },
    {
      icon: "👤",
      title: "Minha Conta",
      desc: "Consultar os dados da sua conta",
      badge: null,
      tab: "minha_conta"
    }
  );

  const grid = el("div", { class: "hub-grid" });
  for (const t of tiles) {
    grid.append(
      el(
        "button",
        {
          type: "button",
          class: "hub-tile",
          onClick: () => {
            state.activeTab = t.tab;
            renderNav();
            renderMain();
          }
        },
        [
          t.badge ? el("span", { class: "hub-tile-badge", text: t.badge }) : null,
          el("span", { class: "hub-tile-icon", text: t.icon }),
          el("span", { class: "hub-tile-title", text: t.title }),
          el("span", { class: "hub-tile-desc", text: t.desc })
        ]
      )
    );
  }
  container.append(grid);
}

// ==================== PRODUÇÃO DE MASSA TERCEIRIZADA (FUNCIONÁRIO) ====================
function renderFuncProducaoMassa(container) {
  const uid = state.profile.id;
  const valorPorMassa = Number(state.profile.valor_por_massa || 0);
  const minhasMassas = state.producaoMassa.filter((m) => m.usuario_id === uid);
  const pendentes = minhasMassas.filter((m) => !m.pago);
  const totalReceber = pendentes.reduce((acc, m) => acc + Number(m.valor_total || 0), 0);

  container.append(
    el("div", { class: "page-header" }, [
      el("div", {}, [
        el("h2", { class: "page-title", text: "🫓 Produção de Massa (Terceirizada)" }),
        el("p", {
          class: "page-subtitle",
          text: `Valor combinado: ${formatMoney(valorPorMassa)} por massa • Pago à parte do salário e sem precisar bater ponto`
        })
      ])
    ])
  );

  const card = el("div", { class: "card" }, [
    el("h3", { class: "card-title", text: "+ Registrar Massas Feitas" })
  ]);

  const dtInp = el("input", { type: "date", value: getLocalDateStr() });
  const qtdInp = el("input", { type: "number", step: "1", min: "1", value: "2" });
  const obsInp = el("input", { type: "text", placeholder: "Observação opcional (ex: Massa da manhã)" });

  const previewTotal = el("div", {
    class: "badge badge-info",
    style: "font-size:0.95rem; margin-bottom:0.65rem;",
    text: `Valor desta produção: ${formatMoney(2 * valorPorMassa)}`
  });

  qtdInp.addEventListener("input", () => {
    const q = Math.max(Number(qtdInp.value || 0), 0);
    previewTotal.textContent = `Valor desta produção: ${formatMoney(q * valorPorMassa)}`;
  });

  const btnSalvar = el("button", {
    type: "button",
    class: "btn btn-success btn-block",
    text: "✓ Registrar Produção de Massa",
    onClick: async () => {
      const qtd = Number(qtdInp.value || 0);
      if (qtd <= 0) {
        showToast("Informe a quantidade de massas feitas.", "error");
        return;
      }
      const total = qtd * valorPorMassa;
      const { error } = await safeDbInsert("producao_massa", {
        usuario_id: uid,
        data_producao: dtInp.value || getLocalDateStr(),
        quantidade: qtd,
        valor_unitario: valorPorMassa,
        valor_total: total,
        pago: false,
        observacao: obsInp.value.trim() || null,
        registrado_por: uid
      });

      if (error) {
        showToast(`Erro ao registrar produção: ${error.message}`, "error");
        return;
      }

      obsInp.value = "";
      showToast(`${qtd} massa(s) registrada(s) (${formatMoney(total)})!`, "success");
      await loadAllData();
      renderMain();
    }
  });

  card.append(
    el("div", { class: "grid-2" }, [
      formField("Data", dtInp, { required: true }),
      formField("Quantidade de Massas Feitas", qtdInp, { required: true })
    ]),
    previewTotal,
    formField("Observação (opcional)", obsInp),
    btnSalvar
  );
  container.append(card);

  const histCard = el("div", { class: "card" }, [
    el("div", { class: "item-top", style: "margin-bottom:0.65rem;" }, [
      el("h3", { class: "card-title", style: "margin:0;", text: "Minhas Produções de Massa" }),
      el("span", { class: "badge badge-success", text: `A receber: ${formatMoney(totalReceber)}` })
    ])
  ]);

  if (!minhasMassas.length) {
    histCard.append(el("p", { class: "page-subtitle", text: "Nenhuma produção de massa registrada ainda." }));
  } else {
    for (const m of minhasMassas) {
      histCard.append(
        el("div", { class: "item-row" }, [
          el("div", { class: "item-top" }, [
            el("div", {}, [
              el("strong", { text: `${formatDateBR(m.data_producao)} • ${m.quantidade} massa(s)` }),
              el("div", { class: "page-subtitle", text: `${formatMoney(m.valor_total)}${m.observacao ? ` • ${m.observacao}` : ""}` })
            ]),
            el("span", {
              class: `badge ${m.pago ? "badge-neutral" : "badge-warning"}`,
              text: m.pago ? "Pago" : "A receber"
            })
          ])
        ])
      );
    }
  }
  container.append(histCard);
}

// ==================== REGISTRO DE PONTO: 1 FOTO ENTRADA + 1 FOTO SAÍDA ====================
function renderFuncPontoEntrada(container) {
  const uid = state.profile.id;
  const hojeStr = getLocalDateStr();
  const meusPontos = state.registrosPonto.filter((r) => r.usuario_id === uid);
  const pontosHoje = meusPontos.filter((r) => getPontoDateStr(r) === hojeStr);

  const registroEntradaHoje = pontosHoje.find((r) => (r.tipo || "ENTRADA") === "ENTRADA");
  const registroSaidaHoje = pontosHoje.find((r) => r.tipo === "SAIDA");

  let compressedDataUrl = "";
  let geoCoords = null;

  container.append(
    el("div", { class: "page-header" }, [
      el("div", {}, [
        el("h2", { class: "page-title", text: "📸 Ponto Diário (Entrada e Saída)" }),
        el("p", {
          class: "page-subtitle",
          text: "Envie 1 foto no início do expediente e 1 foto no final. Quem não tirar foto será considerado falta."
        })
      ])
    ])
  );

  container.append(
    el("div", { class: "stats-grid" }, [
      el("div", { class: "stat-box" }, [
        el("div", { class: "stat-label", text: "1. Foto de Entrada (Hoje)" }),
        el("div", {
          class: "stat-value",
          style: `font-size:1.1rem; color:${registroEntradaHoje ? "var(--success)" : "var(--danger)"};`,
          text: registroEntradaHoje ? `✓ ${formatDateTime(registroEntradaHoje.criado_em)}` : "Pendente"
        })
      ]),
      el("div", { class: "stat-box" }, [
        el("div", { class: "stat-label", text: "2. Foto de Saída (Hoje)" }),
        el("div", {
          class: "stat-value",
          style: `font-size:1.1rem; color:${registroSaidaHoje ? "var(--success)" : "var(--warning)"};`,
          text: registroSaidaHoje ? `✓ ${formatDateTime(registroSaidaHoje.criado_em)}` : "Pendente"
        })
      ])
    ])
  );

  if (registroEntradaHoje && registroSaidaHoje) {
    container.append(
      el("div", { class: "card", style: "border-left: 5px solid var(--success);" }, [
        el("strong", { text: "✅ Ponto de hoje concluído! Você já enviou a foto de entrada e a foto de saída." })
      ])
    );
  } else {
    const tipoAtual = !registroEntradaHoje ? "ENTRADA" : "SAIDA";
    const tituloPasso = tipoAtual === "ENTRADA"
      ? "🟢 Registrar 1ª Foto: Início do Expediente (Entrada)"
      : "🔴 Registrar 2ª Foto: Final do Expediente (Saída)";

    const card = el("div", { class: "card" }, [
      el("h3", { class: "card-title", text: tituloPasso })
    ]);

    const fileInput = el("input", {
      type: "file",
      accept: "image/*",
      capture: "user"
    });

    const previewImg = el("img", {
      alt: "Prévia da foto de ponto",
      class: "hidden",
      style: "max-width: 210px; border-radius: 10px; border: 1px solid var(--border); margin-top: 0.5rem;"
    });

    const statusGeo = el("div", {
      class: "page-subtitle",
      style: "margin-top:0.4rem;",
      text: "📍 A localização será capturada automaticamente ao tirar a foto."
    });

    const obsInp = el("input", { type: "text", placeholder: "Observação opcional" });

    fileInput.addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        compressedDataUrl = await compressImageFile(file, 340, 0.48);
        previewImg.src = compressedDataUrl;
        previewImg.classList.remove("hidden");

        statusGeo.textContent = "📍 Obtendo localização GPS...";
        const geoRes = await getCurrentPositionPromise();
        if (geoRes && !geoRes.error && typeof geoRes.latitude === "number") {
          geoCoords = geoRes;
          statusGeo.textContent = `📍 Localização capturada (${geoCoords.latitude.toFixed(5)}, ${geoCoords.longitude.toFixed(5)} • ±${Math.round(geoCoords.precisao || 0)}m)`;
        } else {
          geoCoords = null;
          statusGeo.textContent = `⚠️ ${geoRes?.error || "Não foi possível obter GPS exato (verifique permissão de localização)."}`;
        }
      } catch (err) {
        showToast(err.message || "Erro ao processar foto.", "error");
      }
    });

    const btnEnviarPonto = el("button", {
      type: "button",
      class: `btn ${tipoAtual === "ENTRADA" ? "btn-success" : "btn-primary"} btn-block btn-lg`,
      text: tipoAtual === "ENTRADA" ? "✓ Confirmar Foto de Entrada" : "✓ Confirmar Foto de Saída",
      onClick: async () => {
        if (!compressedDataUrl) {
          showToast("Tire uma foto sua no local antes de confirmar.", "error");
          return;
        }

        if (!geoCoords) {
          const geoRetry = await getCurrentPositionPromise();
          if (geoRetry && !geoRetry.error && typeof geoRetry.latitude === "number") {
            geoCoords = geoRetry;
          } else if (geoRetry?.error) {
            showToast(geoRetry.error, "warning");
          }
        }

        const nowIso = new Date().toISOString();
        const { error } = await safeDbInsert("registros_ponto", {
          usuario_id: uid,
          tipo: tipoAtual,
          foto_base64: compressedDataUrl,
          latitude: geoCoords?.latitude ?? null,
          longitude: geoCoords?.longitude ?? null,
          precisao_metros: geoCoords?.precisao ?? null,
          observacao: obsInp.value.trim() || null,
          criado_em: nowIso
        });

        if (error) {
          showToast(`Erro ao registrar ponto: ${error.message}`, "error");
          return;
        }

        compressedDataUrl = "";
        previewImg.classList.add("hidden");
        fileInput.value = "";
        obsInp.value = "";
        showToast(`${tipoAtual === "ENTRADA" ? "Entrada" : "Saída"} registrada às ${formatDateTime(nowIso)}!`, "success");
        await loadAllData();
        renderMain();
      }
    });

    card.append(
      formField("Foto no local (câmera)", fileInput, {
        required: true,
        helpText: "A foto é compactada ao máximo e apagada automaticamente após 3 meses (mantendo os horários)."
      }),
      previewImg,
      statusGeo,
      formField("Observação (opcional)", obsInp),
      btnEnviarPonto
    );
    container.append(card);
  }

  const histCard = el("div", { class: "card" }, [
    el("h3", { class: "card-title", text: "🕒 Meus Últimos Registros de Entrada e Saída" })
  ]);
  if (!meusPontos.length) {
    histCard.append(el("p", { class: "page-subtitle", text: "Nenhum registro de ponto ainda." }));
  } else {
    for (const r of meusPontos.slice(0, 20)) {
      const isSaida = r.tipo === "SAIDA";
      histCard.append(
        el("div", { class: "item-row" }, [
          el("div", { class: "item-top" }, [
            el("div", { style: "display:flex; gap:0.65rem; align-items:center;" }, [
              r.foto_base64
                ? el("img", {
                    src: r.foto_base64,
                    alt: `Foto de ${isSaida ? "saída" : "entrada"}`,
                    style: "width:48px; height:48px; object-fit:cover; border-radius:8px;"
                  })
                : null,
              el("div", {}, [
                el("strong", { text: `${isSaida ? "🔴 Saída" : "🟢 Entrada"}: ${formatDateTime(r.criado_em)}` }),
                el("div", {
                  class: "page-subtitle",
                  text: r.latitude && r.longitude
                    ? `GPS: ${Number(r.latitude).toFixed(5)}, ${Number(r.longitude).toFixed(5)}${r.observacao ? ` • ${r.observacao}` : ""}`
                    : `Localização não informada${r.observacao ? ` • ${r.observacao}` : ""}`
                })
              ])
            ]),
            el("span", { class: `badge ${isSaida ? "badge-info" : "badge-success"}`, text: isSaida ? "Saída" : "Entrada" })
          ])
        ])
      );
    }
  }
  container.append(histCard);
}

function renderFuncVales(container) {
  const uid = state.profile.id;
  const meusVales = state.pagamentosFunc.filter(
    (p) => p.usuario_id === uid && String(p.tipo_pagamento || "").toUpperCase() === "VALE"
  );
  const valesEmAberto = meusVales.filter((v) => v.status !== "ABATIDO");
  const totalVales = valesEmAberto.reduce((acc, v) => acc + Number(v.valor || 0), 0);

  container.append(
    el("div", { class: "page-header" }, [
      el("div", {}, [
        el("h2", { class: "page-title", text: "💸 Vale / Adiantamento" }),
        el("p", { class: "page-subtitle", text: "Registre dinheiro ou itens pegos para descontar no pagamento do final do mês" })
      ])
    ])
  );

  const formCard = el("div", { class: "card" }, [
    el("h3", { class: "card-title", text: "Registrar Vale / Adiantamento" })
  ]);

  const meioSel = el("select", {}, [
    el("option", { value: "Dinheiro", text: "Dinheiro" }),
    el("option", { value: "PIX", text: "PIX" }),
    el("option", { value: "Itens", text: "Itens (Coxinha, Pastel, Suco...)" })
  ]);
  const valInp = createMoneyInput({ placeholder: "0,00" });
  const dataInp = el("input", { type: "date", value: getLocalDateStr() });
  const obsInp = el("input", { type: "text", placeholder: "Observação (ex: 2 coxinhas, 1 pastel e 1 suco)" });

  const btnRegistrar = el("button", {
    type: "button",
    class: "btn btn-primary btn-block",
    text: "Registrar Vale / Adiantamento",
    onClick: async () => {
      const valor = parseMoneyInput(valInp.value);
      const tipoVale = meioSel.value;
      if (valor <= 0) {
        showToast("Informe um valor maior que zero.", "error");
        return;
      }

      const ok = await confirmAction({
        title: "Confirmar Vale",
        message: `Confirmar registro de ${formatMoney(valor)} (${tipoVale}) para abater no final do mês?`,
        confirmLabel: "Confirmar"
      });
      if (!ok) return;

      const obsPadrao = tipoVale === "Itens" ? "Pegou itens" : "Adiantamento registrado pelo funcionário";
      const { error } = await safeDbInsert("pagamentos_funcionarios", {
        usuario_id: uid,
        tipo_pagamento: "VALE",
        forma_pagamento: tipoVale,
        valor,
        data_pagamento: dataInp.value || getLocalDateStr(),
        observacao: obsInp.value.trim() || obsPadrao,
        status: "ABATER",
        registrado_por: uid
      });

      if (error) {
        showToast(`Erro ao registrar vale: ${error.message}`, "error");
        return;
      }

      valInp.value = "";
      obsInp.value = "";
      meioSel.value = "Dinheiro";
      showToast("Vale registrado com sucesso!", "success");
      await loadAllData();
      renderMain();
    }
  });

  formCard.append(
    el("div", { class: "grid-3" }, [
      formField("O que pegou?", meioSel, { required: true }),
      formField("Valor (R$)", valInp, { required: true }),
      formField("Data", dataInp, { required: true })
    ]),
    formField("Observação (especifique os itens ou motivo)", obsInp),
    btnRegistrar
  );
  container.append(formCard);

  const histCard = el("div", { class: "card" }, [
    el("div", { class: "item-top", style: "margin-bottom:0.65rem;" }, [
      el("h3", { class: "card-title", style: "margin:0;", text: "Meus Vales Registrados" }),
      el("span", { class: "badge badge-danger", text: `Total a abater: ${formatMoney(totalVales)}` })
    ])
  ]);

  if (!meusVales.length) {
    histCard.append(el("p", { class: "page-subtitle", text: "Nenhum vale registrado." }));
  } else {
    for (const v of meusVales) {
      const abatido = v.status === "ABATIDO";
      histCard.append(
        el("div", { class: "item-row" }, [
          el("div", { class: "item-top" }, [
            el("div", {}, [
              el("strong", { text: formatMoney(v.valor) }),
              el("div", { class: "page-subtitle", text: `${formatDateBR(v.data_pagamento)} • ${v.forma_pagamento || "Dinheiro"}${v.observacao ? ` • ${v.observacao}` : ""}` })
            ]),
            el("span", {
              class: `badge ${abatido ? "badge-neutral" : "badge-warning"}`,
              text: abatido ? "Já abatido" : "Abater no mês"
            })
          ])
        ])
      );
    }
  }
  container.append(histCard);
}

function renderFuncConferir(container) {
  container.append(
    el("div", { class: "page-header" }, [
      el("div", {}, [
        el("h2", { class: "page-title", text: "Conferir Estoque" }),
        el("p", { class: "page-subtitle", text: "Organizado por subgrupo • Itens desatualizados aparecem no topo" })
      ])
    ])
  );

  buildFilterBar(container, { showSort: true, defaultSort: "desatualizado" });

  const list = getFilteredProdutos();
  if (!list.length) {
    container.append(el("div", { class: "card", text: "Nenhum produto encontrado com esses filtros." }));
    return;
  }

  for (const p of list) {
    const stale = isStale(p);
    const low = isLowStock(p);

    const row = el("div", {
      class: `item-row ${low ? "alert-low" : ""}`
    });

    const badges = [
      el("span", { class: "badge badge-info", text: `${getSubgrupoEmoji(getSubgrupo(p))} ${getSubgrupo(p)}` }),
      el("span", { class: "badge badge-neutral", text: `Atual: ${p.quantidade_atual ?? 0} ${p.unidade || "un"}` })
    ];
    if (low) badges.push(el("span", { class: "badge badge-danger", text: "Estoque Baixo" }));
    if (stale) badges.push(el("span", { class: "badge badge-warning", text: "Desatualizado" }));

    const qtyId = nextFieldId("qtd-conf");
    const qtyInput = el("input", {
      id: qtyId,
      type: "number",
      step: "any",
      min: "0",
      value: p.quantidade_atual ?? 0,
      style: "max-width: 120px;"
    });

    const saveBtn = el("button", {
      type: "button",
      class: "btn btn-primary btn-sm",
      text: "Salvar",
      onClick: () => salvarConferenciaProduto(p, qtyInput.value)
    });

    row.append(
      el("div", { class: "item-top" }, [
        el("div", {}, [
          el("strong", { text: getProdutoLabelWithEmoji(p) }),
          el("div", { class: "page-subtitle", text: `Última conferência: ${formatDateTime(p.ultima_conferencia_em)}` })
        ]),
        el("div", { style: "display:flex; gap:0.35rem; flex-wrap:wrap; align-items:center;" }, badges)
      ]),
      el("div", { style: "display:flex; gap:0.5rem; align-items:center; justify-content:flex-end;" }, [
        el("label", { for: qtyId, class: "page-subtitle", style: "margin:0;", text: "Nova qtd:" }),
        qtyInput,
        saveBtn
      ])
    );

    container.append(row);
  }
}

function renderFuncProdutos(container) {
  container.append(
    el("div", { class: "page-header" }, [
      el("div", {}, [
        el("h2", { class: "page-title", text: "Consultar Produtos" }),
        el("p", { class: "page-subtitle", text: "Consulte os saldos atuais e status de conferência" })
      ])
    ])
  );

  buildFilterBar(container, { showSort: true, defaultSort: "desatualizado" });

  const list = getFilteredProdutos();
  if (!list.length) {
    container.append(el("div", { class: "card", text: "Nenhum produto encontrado." }));
    return;
  }

  for (const p of list) {
    const stale = isStale(p);
    const low = isLowStock(p);

    container.append(
      el("div", { class: `item-row ${low ? "alert-low" : ""}` }, [
        el("div", { class: "item-top" }, [
          el("strong", { text: getProdutoLabelWithEmoji(p) }),
          el("div", { style: "display:flex; gap:0.35rem; flex-wrap:wrap;" }, [
            el("span", { class: "badge badge-info", text: `${getSubgrupoEmoji(getSubgrupo(p))} ${getSubgrupo(p)}` }),
            el("span", { class: "badge badge-neutral", text: `Saldo: ${p.quantidade_atual ?? 0} ${p.unidade || "un"}` }),
            low ? el("span", { class: "badge badge-danger", text: "Estoque Baixo" }) : null,
            stale ? el("span", { class: "badge badge-warning", text: "Desatualizado" }) : null
          ])
        ])
      ])
    );
  }
}

async function marcarMensagemLida(msgId) {
  await safeDbUpdate("mensagens_equipe", { lida: true, lida_em: new Date().toISOString() }, "id", msgId);
  await loadAllData();
  renderNav();
  renderMain();
}

function renderFuncMensagens(container) {
  const uid = state.profile.id;
  const minhasMensagens = state.mensagens
    .filter((m) => !m.destinatario_id || m.destinatario_id === uid)
    .sort((a, b) => {
      const aUnread = a.lida ? 1 : 0;
      const bUnread = b.lida ? 1 : 0;
      if (aUnread !== bUnread) return aUnread - bUnread;
      return new Date(b.criado_em || 0).getTime() - new Date(a.criado_em || 0).getTime();
    });

  const minhasFolgas = state.escalas
    .filter((f) => f.usuario_id === uid)
    .sort((a, b) => String(a.data_folga || "").localeCompare(String(b.data_folga || "")));

  container.append(el("h2", { class: "page-title", style: "margin-bottom:0.85rem;", text: "Mensagens, Avisos e Escala de Folgas" }));

  const folgaCard = el("div", { class: "card" }, [
    el("h3", { class: "card-title", text: "📅 Minhas Folgas Programadas" })
  ]);
  if (!minhasFolgas.length) {
    folgaCard.append(el("p", { class: "page-subtitle", text: "Nenhuma folga registrada no momento." }));
  } else {
    for (const f of minhasFolgas) {
      const diaSemana = getWeekdayNameBR(f.data_folga);
      const passada = isPastDateStr(f.data_folga);
      folgaCard.append(
        el("div", {
          class: "item-row",
          style: passada ? "opacity: 0.65;" : ""
        }, [
          el("div", { class: "item-top" }, [
            el("div", {}, [
              el("strong", {
                style: passada ? "text-decoration: line-through;" : "",
                text: `Folga: ${formatDateBR(f.data_folga)}${diaSemana ? ` (${diaSemana})` : ""}`
              }),
              f.observacao
                ? el("div", {
                    class: "page-subtitle",
                    style: passada ? "text-decoration: line-through;" : "",
                    text: f.observacao
                  })
                : null
            ]),
            passada
              ? el("span", { class: "badge badge-neutral", text: "Já passou" })
              : diaSemana
                ? el("span", { class: "badge badge-info", text: diaSemana })
                : null
          ])
        ])
      );
    }
  }
  container.append(folgaCard);

  const msgCard = el("div", { class: "card" }, [
    el("h3", { class: "card-title", text: "💬 Mensagens e Avisos do Administrador" })
  ]);

  if (!minhasMensagens.length) {
    msgCard.append(el("p", { class: "page-subtitle", text: "Nenhuma mensagem recebida ainda." }));
  } else {
    for (const m of minhasMensagens) {
      const isDirect = Boolean(m.destinatario_id);
      const row = el("div", {
        class: "item-row",
        style: !m.lida ? "border-left: 5px solid var(--primary); background: var(--primary-soft);" : ""
      });

      const top = el("div", { class: "item-top" }, [
        el("div", {}, [
          el("strong", { text: m.titulo }),
          el("div", { class: "page-subtitle", text: formatDateTime(m.criado_em) })
        ]),
        el("div", { style: "display:flex; gap:0.35rem; align-items:center;" }, [
          el("span", {
            class: `badge ${isDirect ? "badge-info" : "badge-warning"}`,
            text: isDirect ? "Direta para você" : "Aviso Geral"
          }),
          !m.lida ? el("span", { class: "badge badge-danger", text: "Não lida" }) : el("span", { class: "badge badge-neutral", text: "Lida" })
        ])
      ]);

      const body = el("p", { style: "font-size:0.9rem;", text: m.conteudo });
      row.append(top, body);

      if (!m.lida) {
        row.append(
          el("button", {
            type: "button",
            class: "btn btn-outline btn-sm",
            style: "align-self:flex-start;",
            text: "Marcar como lida",
            onClick: () => marcarMensagemLida(m.id)
          })
        );
      }
      msgCard.append(row);
    }
  }

  container.append(msgCard);
}

// ==================== RECEBIMENTO DE ENTREGAS ====================
async function abrirModalRecebimento(pedido) {
  const forn = state.fornecedores.find((f) => f.id === pedido.fornecedor_id);
  const itensPed = state.itensPedidoFornecedor.filter((ip) => ip.pedido_id === pedido.id);

  openModal(`Confirmar Recebimento — ${forn?.nome || "Fornecedor"}`, (body) => {
    const cobradoInput = createMoneyInput({ value: pedido.valor_total || 0, placeholder: "0,00" });
    const pagoInput = createMoneyInput({ value: pedido.valor_pago || 0, placeholder: "0,00" });
    const obsInput = el("input", { type: "text", value: pedido.observacao || "", placeholder: "Ex: Tudo certo / Faltou 2 caixas" });

    if (itensPed.length) {
      const resumoItens = el("div", { class: "card", style: "background:var(--primary-soft); margin-bottom:0.75rem;" }, [
        el("strong", { text: "Itens deste pedido:" }),
        ...itensPed.map((ip) => {
          const prod = state.produtos.find((p) => p.id === ip.produto_id);
          return el("div", {
            class: "page-subtitle",
            text: `• ${prod ? getProdutoLabelWithEmoji(prod) : "Produto"}: ${ip.quantidade_solicitada} ${prod?.unidade || "un"}`
          });
        })
      ]);
      body.append(resumoItens);
    }

    const btnConfirm = el("button", {
      type: "button",
      class: "btn btn-success btn-block",
      text: "✓ Confirmar Entrega e Atualizar Estoque",
      onClick: async () => {
        const valorCobrado = parseMoneyInput(cobradoInput.value);
        const valorPagoAgora = parseMoneyInput(pagoInput.value);
        const obsTxt = obsInput.value.trim() || null;

        let rpcWorked = false;
        const { error: rpcErr } = await supabase.rpc("confirmar_recebimento_pedido_v2", {
          p_pedido_id: pedido.id,
          p_valor_cobrado: valorCobrado,
          p_valor_pago_agora: valorPagoAgora,
          p_observacao: obsTxt
        });

        if (!rpcErr) {
          rpcWorked = true;
        }

        if (!rpcWorked) {
          const nowIso = new Date().toISOString();
          const { error: upPedErr } = await safeDbUpdate(
            "pedidos_fornecedor",
            {
              status: "RECEBIDO",
              valor_total: valorCobrado,
              valor_pago: valorPagoAgora,
              observacao: obsTxt,
              data_recebimento: nowIso
            },
            "id",
            pedido.id
          );

          if (upPedErr) {
            showToast(`Erro ao confirmar recebimento: ${upPedErr.message}`, "error");
            return;
          }

          // Atualiza estoque dos itens do pedido
          for (const ip of itensPed) {
            const prod = state.produtos.find((p) => p.id === ip.produto_id);
            if (!prod) continue;
            const anterior = Number(prod.quantidade_atual || 0);
            const qtdAdd = Number(ip.quantidade_solicitada || 0);
            const novaQtd = anterior + qtdAdd;

            await safeDbUpdate(
              "produtos",
              {
                quantidade_atual: novaQtd,
                ultima_conferencia_em: nowIso,
                atualizado_em: nowIso
              },
              "id",
              prod.id
            );

            await safeDbInsert("movimentacoes_estoque", {
              produto_id: prod.id,
              usuario_id: state.profile.id,
              tipo: "ENTRADA_FORNECEDOR",
              quantidade_anterior: anterior,
              quantidade_movimentada: qtdAdd,
              quantidade_nova: novaQtd,
              observacao: `Recebimento pedido ${forn?.nome || ""}`,
              criado_em: nowIso
            });
          }

          // Ajusta saldo devedor do fornecedor com a diferença entre valor já lançado no pedido e o valor final cobrado menos pago agora
          if (forn) {
            const valorJaLancado = Number(pedido.valor_total || 0);
            const diferencaCobrada = valorCobrado - valorJaLancado;
            const novoSaldoForn = Math.max(
              Number(forn.saldo_devedor || 0) + diferencaCobrada - valorPagoAgora,
              0
            );
            await safeDbUpdate(
              "fornecedores",
              { saldo_devedor: novoSaldoForn },
              "id",
              forn.id
            );

            if (valorPagoAgora > 0) {
              await safeDbInsert("pagamentos_fornecedores", {
                fornecedor_id: forn.id,
                valor: valorPagoAgora,
                forma_pagamento: "PIX",
                observacao: `Pago no recebimento do pedido${obsTxt ? ` • ${obsTxt}` : ""}`
              });
            }
          }
        }

        closeModal();
        showToast("Recebimento confirmado, saldo e estoque atualizados!", "success");
        await loadAllData();
        renderNav();
        renderMain();
      }
    });

    body.append(
      formField("Valor Total Cobrado (R$)", cobradoInput, { helpText: "Ajuste aqui caso o pedido tenha itens por peso variável" }),
      formField("Valor Pago Agora na Entrega (R$)", pagoInput),
      formField("Observação da Entrega", obsInput),
      btnConfirm
    );
  });
}

function renderRecebimentos(container) {
  const pending = getPendingDeliveries();
  const fornMap = Object.fromEntries(state.fornecedores.map((f) => [f.id, f]));

  container.append(
    el("div", { class: "page-header" }, [
      el("div", {}, [
        el("h2", { class: "page-title", text: "Recebimento de Entregas" }),
        el("p", { class: "page-subtitle", text: "Pedidos com mais de 1 dia exigem atualização de recebimento" })
      ])
    ])
  );

  if (!pending.length) {
    container.append(el("div", { class: "card", text: "Não há entregas pendentes no momento." }));
    return;
  }

  for (const ped of pending) {
    const overdue = isOverOneDay(ped);
    const forn = fornMap[ped.fornecedor_id];

    container.append(
      el("div", { class: `item-row ${overdue ? "alert-low" : ""}` }, [
        el("div", { class: "item-top" }, [
          el("div", {}, [
            el("strong", { text: forn?.nome || "Fornecedor" }),
            el("div", { class: "page-subtitle", text: `Solicitado em: ${formatDateTime(ped.data_solicitacao || ped.criado_em)}` })
          ]),
          el("div", { style: "display:flex; gap:0.35rem; align-items:center;" }, [
            overdue ? el("span", { class: "badge badge-danger", text: "⏰ +1 DIA — Atualizar recebimento!" }) : null,
            el("span", { class: "badge badge-warning", text: ped.status || "SOLICITADO" })
          ])
        ]),
        el("div", { style: "display:flex; justify-content:flex-end;" }, [
          el("button", {
            type: "button",
            class: "btn btn-success btn-sm",
            text: "✓ Confirmar Recebimento",
            onClick: () => abrirModalRecebimento(ped)
          })
        ])
      ])
    );
  }
}

// ==================== COMPRADOR & COMPRAS EM MERCADO ====================
function renderCompradorHub(container) {
  const lowItems = state.produtos.filter((p) => isNeedsShoppingList(p));
  container.append(
    el("div", { class: "page-header" }, [
      el("div", {}, [
        el("h2", { class: "page-title", text: `Olá, ${getUserDisplayName(state.profile)}!` }),
        el("p", { class: "page-subtitle", text: "Toque em Lista de Mercado para ver o que está faltando" })
      ])
    ])
  );

  const grid = el("div", { class: "hub-grid" }, [
    el(
      "button",
      {
        type: "button",
        class: "hub-tile",
        onClick: () => {
          state.activeTab = "lista_mercado";
          renderNav();
          renderMain();
        }
      },
      [
        lowItems.length ? el("span", { class: "hub-tile-badge", text: `${lowItems.length} itens` }) : null,
        el("span", { class: "hub-tile-icon", text: "🛒" }),
        el("span", { class: "hub-tile-title", text: "Lista de Mercado" }),
        el("span", { class: "hub-tile-desc", text: "Itens que precisam comprar agora" })
      ]
    ),
    el(
      "button",
      {
        type: "button",
        class: "hub-tile",
        onClick: () => {
          state.activeTab = "consultar_compra";
          renderNav();
          renderMain();
        }
      },
      [
        el("span", { class: "hub-tile-icon", text: "🔎" }),
        el("span", { class: "hub-tile-title", text: "Todos os Produtos" }),
        el("span", { class: "hub-tile-desc", text: "Ver todos os produtos da pastelaria" })
      ]
    ),
    el(
      "button",
      {
        type: "button",
        class: "hub-tile",
        onClick: () => {
          state.activeTab = "compras_feitas";
          renderNav();
          renderMain();
        }
      },
      [
        el("span", { class: "hub-tile-icon", text: "✅" }),
        el("span", { class: "hub-tile-title", text: "Compras Feitas" }),
        el("span", { class: "hub-tile-desc", text: "Ver compras já registradas" })
      ]
    ),
    el(
      "button",
      {
        type: "button",
        class: "hub-tile",
        onClick: () => {
          state.activeTab = "minha_conta";
          renderNav();
          renderMain();
        }
      },
      [
        el("span", { class: "hub-tile-icon", text: "👤" }),
        el("span", { class: "hub-tile-title", text: "Minha Conta" }),
        el("span", { class: "hub-tile-desc", text: "Consultar dados da sua conta" })
      ]
    )
  ]);

  container.append(grid);
}

function getFilteredLocais() {
  let list = state.locaisCompra.filter((l) => l.ativo !== false);
  list.sort((a, b) => (a.nome || "").localeCompare(b.nome || "", "pt-BR"));
  return list;
}

async function adicionarNovoLocalCompra(nome) {
  const clean = (nome || "").trim();
  if (!clean) {
    showToast("Digite o nome do mercado.", "error");
    return null;
  }
  const { data, error } = await safeDbInsert("locais_compra", { nome: clean, frequencia_uso: 1 }, { returnRow: true });
  if (error) {
    showToast(`Erro ao adicionar mercado: ${error.message}`, "error");
    return null;
  }
  showToast(`Mercado "${clean}" adicionado!`, "success");
  await loadAllData();
  return data;
}

function renderCompradorLista(container, { onlyLow = false, onlyShoppingList = false, showAdminSubtabs = false }) {
  const useShoppingFilter = onlyShoppingList || onlyLow;

  container.append(
    el("div", { class: "page-header" }, [
      el("div", {}, [
        el("h2", {
          class: "page-title",
          text: useShoppingFilter ? "🛒 Lista de Mercado" : "🔎 Todos os Produtos"
        }),
        el("p", {
          class: "page-subtitle",
          text: "Marque os itens conforme colocar no carrinho. Itens marcados vão para baixo na ordem em que foram pegos."
        })
      ]),
      showAdminSubtabs
        ? el("div", { style: "display:flex; gap:0.4rem; flex-wrap:wrap;" }, [
            el("button", {
              type: "button",
              class: `btn btn-sm ${useShoppingFilter ? "btn-primary" : "btn-outline"}`,
              text: "🛒 Lista de Mercado",
              onClick: () => {
                state.adminMarketMode = "low";
                renderMain();
              }
            }),
            el("button", {
              type: "button",
              class: `btn btn-sm ${!useShoppingFilter ? "btn-primary" : "btn-outline"}`,
              text: "🔎 Todos os Produtos",
              onClick: () => {
                state.adminMarketMode = "all";
                renderMain();
              }
            })
          ])
        : null
    ])
  );

  buildFilterBar(container, { showSort: false });

  const baseItems = getFilteredProdutos({ onlyShoppingList: useShoppingFilter, forceAlpha: true });

  const naoNoCarrinho = baseItems
    .filter((p) => !state.compraCart[p.id])
    .sort((a, b) => (a.nome || "").localeCompare(b.nome || "", "pt-BR"));

  const noCarrinho = baseItems
    .filter((p) => Boolean(state.compraCart[p.id]))
    .sort((a, b) => Number(state.compraCart[a.id]) - Number(state.compraCart[b.id]));

  const buildItemCard = (p, inCart) => {
    const chkId = nextFieldId("cart-item");
    const row = el("label", {
      for: chkId,
      class: `item-row ${isLowStock(p) && !inCart ? "alert-low" : ""}`,
      style: `cursor:pointer; user-select:none; padding: 0.9rem 1rem; ${inCart ? "opacity: 0.85; border-left: 4px solid var(--success);" : ""}`
    });

    const chk = el("input", {
      id: chkId,
      type: "checkbox",
      checked: inCart,
      style: "width:24px; height:24px; flex-shrink:0; accent-color: var(--success);",
      onChange: (e) => {
        if (e.target.checked) {
          state.compraCart[p.id] = Date.now() + Math.random();
        } else {
          delete state.compraCart[p.id];
        }
        renderMain();
      }
    });

    row.append(
      el("div", { class: "item-top" }, [
        el("div", { style: "display:flex; align-items:center; gap:0.75rem;" }, [
          chk,
          el("div", {}, [
            el("div", {
              style: `font-size:1.1rem; font-weight:800; ${inCart ? "text-decoration: line-through;" : ""}`,
              text: getProdutoLabelWithEmoji(p)
            }),
            el("div", { style: "display:flex; gap:0.35rem; align-items:center; margin-top:0.2rem; flex-wrap:wrap;" }, [
              el("span", { class: "badge badge-info", text: `${getSubgrupoEmoji(getSubgrupo(p))} ${getSubgrupo(p)}` }),
              inCart ? el("span", { class: "badge badge-success", text: "✓ No carrinho" }) : null
            ])
          ])
        ]),
        el("div", {
          style: "background: var(--primary-soft); color: var(--primary); border: 2px solid var(--primary); border-radius: 10px; padding: 0.35rem 0.75rem; font-weight: 900; font-size: 1.05rem; white-space: nowrap;",
          text: `Tem: ${p.quantidade_atual ?? 0} ${p.unidade || "un"}`
        })
      ])
    );

    return row;
  };

  if (!baseItems.length) {
    container.append(el("div", { class: "card", style: "font-size:1.05rem;", text: "Nenhum produto nesta lista." }));
  } else {
    if (naoNoCarrinho.length) {
      container.append(el("div", { class: "cart-divider", text: `Para Pegar (${naoNoCarrinho.length})` }));
      for (const p of naoNoCarrinho) {
        container.append(buildItemCard(p, false));
      }
    }

    if (noCarrinho.length) {
      container.append(el("div", { class: "cart-divider", text: `No Carrinho (${noCarrinho.length} — ordem de colocação)` }));
      for (const p of noCarrinho) {
        container.append(buildItemCard(p, true));
      }
    }
  }

  const finCard = el("div", { class: "card", style: "margin-top: 1rem; border: 2px solid var(--primary);" }, [
    el("h3", { class: "card-title", style: "font-size:1.15rem;", text: "💳 Finalizar Compra (Mercado e Pagamento)" })
  ]);

  const locaisFiltrados = getFilteredLocais();
  const localSelect = el("select", { id: "compra-local-select", style: "font-size:1.05rem;" }, [
    el("option", { value: "", text: "Selecione o mercado..." }),
    ...locaisFiltrados.map((l) =>
      el("option", {
        value: l.id,
        "data-nome": l.nome,
        text: l.nome
      })
    )
  ]);

  const newLocalInput = el("input", { type: "text", "aria-label": "Nome do novo mercado", placeholder: "Outro mercado (digite o nome)..." });
  const btnAddLocal = el("button", {
    type: "button",
    class: "btn btn-outline btn-sm",
    text: "+ Novo Mercado",
    onClick: async () => {
      const created = await adicionarNovoLocalCompra(newLocalInput.value);
      if (created) {
        newLocalInput.value = "";
        renderMain();
      }
    }
  });

  const totalInput = createMoneyInput({
    placeholder: "0,00",
    style: "font-size:1.1rem; font-weight:700;"
  });

  const pgtoSelect = el("select", { style: "font-size:1.05rem;" }, [
    el("option", { value: "PIX", text: "PIX" }),
    el("option", { value: "Cartão", text: "Cartão" }),
    el("option", { value: "Dinheiro", text: "Dinheiro" }),
    ...state.formasPagamento.map((fp) => el("option", { value: fp.nome, text: fp.nome }))
  ]);

  const parcelasSelect = el("select", { style: "font-size:1.05rem;" }, [
    el("option", { value: "1", text: "1x (À vista)" }),
    ...Array.from({ length: 11 }, (_, i) => {
      const n = i + 2;
      return el("option", { value: String(n), text: `${n}x` });
    })
  ]);

  const btnFinalizar = el("button", {
    type: "button",
    class: "btn btn-success btn-block btn-lg",
    style: "font-size:1.1rem;",
    text: "✓ Finalizar Compra e Limpar Carrinho",
    onClick: async () => {
      const selectedItems = state.produtos
        .filter((p) => p.ativo !== false && Boolean(state.compraCart[p.id]))
        .sort((a, b) => Number(state.compraCart[a.id]) - Number(state.compraCart[b.id]));

      if (!selectedItems.length) {
        showToast("Marque pelo menos um item no carrinho antes de finalizar.", "error");
        return;
      }

      const valorTotal = parseMoneyInput(totalInput.value);
      if (valorTotal <= 0) {
        showToast("O valor da compra deve ser maior que 0.", "error");
        return;
      }

      const localEl = $("#compra-local-select");
      const localId = localEl?.value || null;
      const localNome = localEl?.selectedOptions?.[0]?.getAttribute("data-nome") || null;
      const metodoEscolhido = pgtoSelect.value || "PIX";
      const qtdParcelas = Number(parcelasSelect.value || 1);

      const ok = await confirmAction({
        title: "Confirmar Compra",
        message: `Confirmar compra de ${selectedItems.length} item(ns)${localNome ? ` em ${localNome}` : ""} no valor de ${formatMoney(valorTotal)} (${qtdParcelas}x)?`,
        confirmLabel: "Confirmar"
      });
      if (!ok) return;

      const { data: compraCriada, error: cErr } = await safeDbInsert(
        "compras",
        {
          comprador_id: state.profile.id,
          valor_total: valorTotal,
          forma_pagamento: metodoEscolhido,
          parcelas: qtdParcelas,
          observacao: `Pagamento: ${metodoEscolhido} (${qtdParcelas}x)`,
          local_compra_id: localId || null,
          local_compra_nome: localNome,
          criado_em: new Date().toISOString()
        },
        { returnRow: true }
      );

      if (cErr) {
        showToast(`Erro ao salvar compra: ${cErr.message}`, "error");
        return;
      }

      if (compraCriada?.id) {
        for (const prod of selectedItems) {
          await safeDbInsert("itens_compra", {
            compra_id: compraCriada.id,
            produto_id: prod.id,
            quantidade_comprada: 1,
            valor_unitario: 0,
            subtotal: 0
          });
        }

        const fpMatch = state.formasPagamento.find(
          (f) => (f.nome || "").toLowerCase() === metodoEscolhido.toLowerCase()
        ) || state.formasPagamento.find(
          (f) => classifyMethod(f.nome) === classifyMethod(metodoEscolhido)
        );

        if (fpMatch?.id && valorTotal > 0) {
          await safeDbInsert("pagamentos", {
            compra_id: compraCriada.id,
            forma_pagamento_id: fpMatch.id,
            valor: valorTotal,
            registrado_por: state.profile.id
          });
        }
      }

      for (const prod of selectedItems) {
        state.comprasConcluidasIds[prod.id] = true;
        delete state.compraCart[prod.id];

        await supabase
          .from("necessidades_compra")
          .update({
            status: "CONCLUIDA",
            atualizado_em: new Date().toISOString()
          })
          .eq("produto_id", prod.id)
          .in("status", ["PENDENTE", "APROVADA", "ADIADA"]);
      }

      if (localId) {
        const localObj = state.locaisCompra.find((l) => l.id === localId);
        await safeDbUpdate(
          "locais_compra",
          { frequencia_uso: Number(localObj?.frequencia_uso || 0) + 1 },
          "id",
          localId
        );
      }

      state.compraCart = {};
      showToast("Compra registrada com sucesso!", "success");
      await loadAllData();
      renderNav();
      renderMain();
    }
  });

  finCard.append(
    formField("Qual mercado?", localSelect),
    el("div", { class: "form-group", style: "display:flex; gap:0.5rem; align-items:center;" }, [newLocalInput, btnAddLocal]),
    el("div", { class: "grid-3" }, [
      formField("Valor Total Pago (R$)", totalInput, { required: true }),
      formField("Como Pagou?", pgtoSelect),
      formField("Parcelamento", parcelasSelect)
    ]),
    btnFinalizar
  );
  container.append(finCard);
}

function renderAdminComprasMercado(container) {
  const mode = state.adminMarketMode || "low";
  const lowCount = state.produtos.filter((p) => isNeedsShoppingList(p)).length;
  const cartCount = Object.keys(state.compraCart).length;

  container.append(
    el("div", { class: "page-header" }, [
      el("div", {}, [
        el("h2", { class: "page-title", text: "🛒 Compras em Mercado" }),
        el("p", { class: "page-subtitle", text: "Clique em uma seção abaixo para abrir a lista de compras ou o histórico" })
      ]),
      el("div", { style: "display:flex; gap:0.4rem; flex-wrap:wrap;" }, [
        el("button", {
          type: "button",
          class: `btn btn-sm ${mode === "low" ? "btn-primary" : "btn-outline"}`,
          text: `🛒 Lista de Mercado (${lowCount})`,
          onClick: () => {
            state.adminMarketMode = "low";
            state.adminOpenPanels["adm-mercado-lista"] = true;
            renderMain();
          }
        }),
        el("button", {
          type: "button",
          class: `btn btn-sm ${mode !== "low" ? "btn-primary" : "btn-outline"}`,
          text: "🔎 Todos os Produtos",
          onClick: () => {
            state.adminMarketMode = "all";
            state.adminOpenPanels["adm-mercado-lista"] = true;
            renderMain();
          }
        })
      ])
    ])
  );

  const listaBody = el("div", {});
  renderCompradorLista(listaBody, { onlyShoppingList: mode === "low", showAdminSubtabs: false });
  const firstHeader = listaBody.querySelector(".page-header");
  if (firstHeader) firstHeader.remove();

  container.append(
    createAdminAccordion({
      key: "adm-mercado-lista",
      title: mode === "low" ? "🛒 Lista de Mercado & Finalizar Compra" : "🔎 Todos os Produtos & Finalizar Compra",
      subtitle: "Marque os itens pegos e registre o pagamento no final",
      badgeText: cartCount > 0 ? `${cartCount} no carrinho` : `${lowCount} em falta`,
      badgeClass: cartCount > 0 ? "badge-success" : lowCount > 0 ? "badge-danger" : "badge-neutral",
      children: [listaBody]
    })
  );

  const userMap = Object.fromEntries(state.usuarios.map((u) => [u.id, u]));
  const histItems = [];
  if (!state.compras.length) {
    histItems.push(el("p", { class: "page-subtitle", text: "Nenhuma compra registrada ainda." }));
  } else {
    for (const c of state.compras.slice(0, 15)) {
      const compradorNome = getUserDisplayName(userMap[c.comprador_id], "Equipe");
      const parc = Number(c.parcelas || 1);
      histItems.push(
        el("div", { class: "item-row" }, [
          el("div", { class: "item-top" }, [
            el("div", {}, [
              el("strong", { text: `${formatMoney(c.valor_total)} (${parc}x) • ${c.local_compra_nome || "Mercado não informado"}` }),
              el("div", { class: "page-subtitle", text: `${formatDateTime(c.criado_em)} • Por: ${compradorNome}` })
            ]),
            el("span", { class: "badge badge-success", text: `${getCompraFormaPagamento(c)} • ${parc}x` })
          ])
        ])
      );
    }
  }

  container.append(
    createAdminAccordion({
      key: "adm-mercado-historico",
      title: "🧾 Últimas Compras Realizadas em Mercado",
      subtitle: "Histórico recente de compras feitas pela equipe",
      badgeText: `${state.compras.length} registro(s)`,
      badgeClass: "badge-info",
      children: histItems
    })
  );
}

function renderCompradorHistorico(container) {
  const minhas = state.compras.filter((c) => c.comprador_id === state.profile.id);
  container.append(el("h2", { class: "page-title", style: "margin-bottom:0.85rem;", text: "Compras Feitas" }));

  if (!minhas.length) {
    container.append(el("div", { class: "card", text: "Nenhuma compra registrada ainda." }));
    return;
  }

  for (const c of minhas) {
    const parc = Number(c.parcelas || 1);
    container.append(
      el("div", { class: "item-row" }, [
        el("div", { class: "item-top" }, [
          el("div", {}, [
            el("strong", { text: `${formatMoney(c.valor_total)} (${parc}x)` }),
            el("div", { class: "page-subtitle", text: `${formatDateTime(c.criado_em)} • Mercado: ${c.local_compra_nome || "Não informado"}` })
          ]),
          el("span", { class: "badge badge-success", text: `${getCompraFormaPagamento(c)} • ${parc}x` })
        ])
      ])
    );
  }
}

// ==================== PERFIL ADMINISTRADOR — INÍCIO CRÍTICO ====================
function renderAdminHub(container) {
  const { fornecedorDiasAntes, dividaDiasAntes } = state.alertPrefs;
  const ativos = state.produtos.filter((p) => p.ativo !== false);
  const baixos = ativos.filter(isLowStock);
  const desatualizados = ativos.filter(isStale);
  const pendingDeliveries = getPendingDeliveries();
  const overdueDeliveries = pendingDeliveries.filter(isOverOneDay);

  const fornecedoresComSaldo = state.fornecedores.filter((f) => f.ativo !== false && Number(f.saldo_devedor || 0) > 0);
  const dividaFornecedores = fornecedoresComSaldo.reduce((acc, f) => acc + Number(f.saldo_devedor || 0), 0);

  const fornecedoresPertoPrazo = state.fornecedores.filter((f) => {
    if (f.ativo === false || !f.proxima_data_pagamento) return false;
    if (Number(f.saldo_devedor || 0) <= 0) return false;
    const dias = daysUntilDate(f.proxima_data_pagamento);
    return dias !== null && dias <= fornecedorDiasAntes;
  });

  const funcionariosPertoPrazo = state.usuarios.filter((u) => {
    if (u.ativo === false || u.perfil === "admin" || !u.proxima_data_pagamento) return false;
    const dias = daysUntilDate(u.proxima_data_pagamento);
    return dias !== null && dias <= 3;
  });

  const dividasCriticas = state.dividasAdmin.filter((d) => {
    if (d.status === "PAGO") return false;
    const dias = daysUntilDate(d.data_vencimento);
    return dias !== null && dias <= dividaDiasAntes;
  });

  container.append(
    el("div", { class: "page-header" }, [
      el("div", {}, [
        el("h2", { class: "page-title", text: "Painel Crítico do Administrador" }),
        el("p", {
          class: "page-subtitle",
          text: `Clique em cada seção para expandir • Alertas: fornecedores (${fornecedorDiasAntes}d) e dívidas (${dividaDiasAntes}d)`
        })
      ]),
      el("div", { style: "display:flex; gap:0.45rem; flex-wrap:wrap;" }, [
        el("button", {
          type: "button",
          class: "btn btn-danger btn-sm",
          text: "+ Adicionar Dívida",
          onClick: () => abrirModalAdicionarDivida()
        }),
        el("button", {
          type: "button",
          class: "btn btn-primary btn-sm",
          text: "🛒 Compra em Mercado",
          onClick: () => {
            state.adminOpenPanels = {};
            state.activeTab = "compras_mercado";
            renderNav();
            renderMain();
          }
        }),
        el("button", {
          type: "button",
          class: "btn btn-outline btn-sm",
          text: "📋 Conferir Estoque",
          onClick: () => {
            state.adminOpenPanels = {};
            state.activeTab = "conferir_admin";
            renderNav();
            renderMain();
          }
        }),
        el("button", {
          type: "button",
          class: "btn btn-success btn-sm",
          text: "💰 Financeiro & Dívidas",
          onClick: () => {
            state.adminOpenPanels = {};
            state.activeTab = "financeiro";
            renderNav();
            renderMain();
          }
        }),
        el("button", {
          type: "button",
          class: "btn btn-outline btn-sm",
          text: "👤 Minha Conta",
          onClick: () => {
            state.adminOpenPanels = {};
            state.activeTab = "minha_conta";
            renderNav();
            renderMain();
          }
        })
      ])
    ]),
    el("div", { class: "stats-grid" }, [
      el("div", { class: "stat-box" }, [el("div", { class: "stat-label", text: "Produtos Faltando" }), el("div", { class: "stat-value", style: "color:var(--danger);", text: String(baixos.length) })]),
      el("div", { class: "stat-box" }, [el("div", { class: "stat-label", text: `Fornecedores ≤ ${fornecedorDiasAntes}d` }), el("div", { class: "stat-value", style: "color:var(--warning);", text: String(fornecedoresPertoPrazo.length) })]),
      el("div", { class: "stat-box" }, [el("div", { class: "stat-label", text: `Dívidas ≤ ${dividaDiasAntes}d` }), el("div", { class: "stat-value", style: "color:var(--danger);", text: String(dividasCriticas.length) })]),
      el("div", { class: "stat-box" }, [el("div", { class: "stat-label", text: "Total a Pagar Fornecedores" }), el("div", { class: "stat-value", text: formatMoney(dividaFornecedores) })])
    ])
  );

  const fornChildren = [];
  if (!fornecedoresPertoPrazo.length) {
    fornChildren.push(el("p", { class: "page-subtitle", text: `Nenhum fornecedor com saldo devedor e vencimento nos próximos ${fornecedorDiasAntes} dia(s).` }));
  } else {
    for (const f of fornecedoresPertoPrazo) {
      const dias = daysUntilDate(f.proxima_data_pagamento);
      const prazoTxt = dias < 0 ? `Atrasado há ${Math.abs(dias)} dia(s)` : dias === 0 ? "Vence HOJE" : `Faltam ${dias} dia(s)`;
      fornChildren.push(
        el("div", { class: "item-row alert-low" }, [
          el("div", { class: "item-top" }, [
            el("div", {}, [
              el("strong", { text: `${f.nome} — ${prazoTxt}` }),
              el("div", { class: "page-subtitle", text: `Data: ${formatDateBR(f.proxima_data_pagamento)} • ${formatRecorrenciaLabel(f)}` })
            ]),
            el("div", { style: "display:flex; gap:0.4rem; align-items:center;" }, [
              el("span", { class: "badge badge-danger", text: `Deve: ${formatMoney(f.saldo_devedor || 0)}` }),
              el("button", {
                type: "button",
                class: "btn btn-success btn-sm",
                text: "Pagar",
                onClick: () => abrirModalPagamentoFornecedor(f)
              })
            ])
          ])
        ])
      );
    }
  }

  container.append(
    createAdminAccordion({
      key: "adm-hub-fornecedores",
      title: `🏭 Fornecedores Perto do Prazo (${fornecedorDiasAntes} dia(s) ou menos)`,
      subtitle: "Vencimentos próximos ou em atraso (apenas com saldo devedor > R$ 0,00)",
      badgeText: `${fornecedoresPertoPrazo.length} alerta(s)`,
      badgeClass: fornecedoresPertoPrazo.length ? "badge-danger" : "badge-success",
      accentColor: fornecedoresPertoPrazo.length ? "var(--danger)" : "",
      children: fornChildren
    })
  );

  const lowChildren = [];
  if (!baixos.length) {
    lowChildren.push(el("p", { class: "page-subtitle", text: "Todos os produtos estão acima ou no limite mínimo." }));
  } else {
    for (const p of baixos) {
      lowChildren.push(
        el("div", { class: "item-row alert-low" }, [
          el("div", { class: "item-top" }, [
            el("strong", { text: getProdutoLabelWithEmoji(p) }),
            el("span", { class: "badge badge-danger", text: `Atual: ${p.quantidade_atual} / Mín: ${p.limite_minimo} (${p.unidade || "un"})` })
          ])
        ])
      );
    }
  }

  container.append(
    createAdminAccordion({
      key: "adm-hub-produtos-baixos",
      title: "🚨 Produtos Faltando (Abaixo do Limite Mínimo)",
      subtitle: "Itens que precisam de reposição",
      badgeText: `${baixos.length} item(ns)`,
      badgeClass: baixos.length ? "badge-danger" : "badge-success",
      children: lowChildren
    })
  );

  const critChildren = [];
  for (const d of dividasCriticas) {
    const dias = daysUntilDate(d.data_vencimento);
    const restante = Math.max(Number(d.valor_total || 0) - Number(d.valor_pago || 0), 0);
    critChildren.push(
      el("div", { class: "item-row alert-low" }, [
        el("div", { class: "item-top" }, [
          el("strong", { text: `📌 Dívida: ${d.titulo} (${dias < 0 ? "Vencida" : dias === 0 ? "Vence hoje" : `Faltam ${dias}d`})` }),
          el("span", { class: "badge badge-danger", text: `Resta: ${formatMoney(restante)}` })
        ])
      ])
    );
  }

  for (const u of funcionariosPertoPrazo) {
    const dias = daysUntilDate(u.proxima_data_pagamento);
    critChildren.push(
      el("div", { class: "item-row" }, [
        el("div", { class: "item-top" }, [
          el("strong", { text: `👷 Pagamento de ${getUserDisplayName(u)} (${dias <= 0 ? "Hoje / Atrasado" : `Faltam ${dias}d`})` }),
          el("span", { class: "badge badge-warning", text: formatDateBR(u.proxima_data_pagamento) })
        ])
      ])
    );
  }

  if (overdueDeliveries.length > 0) {
    critChildren.push(
      el("div", { class: "item-row alert-low" }, [
        el("div", { class: "item-top" }, [
          el("strong", { text: `🚚 ${overdueDeliveries.length} entrega(s) de fornecedor há mais de 1 dia sem confirmação` }),
          el("button", {
            type: "button",
            class: "btn btn-danger btn-sm",
            text: "Ver Entregas",
            onClick: () => {
              state.activeTab = "fornecedores";
              state.adminOpenPanels["adm-forn-recebimentos"] = true;
              renderNav();
              renderMain();
            }
          })
        ])
      ])
    );
  }

  if (desatualizados.length > 0) {
    critChildren.push(
      el("div", { class: "item-row" }, [
        el("div", { class: "item-top" }, [
          el("strong", { text: `📋 ${desatualizados.length} produto(s) com conferência desatualizada (> ${state.staleDays} dias)` }),
          el("button", {
            type: "button",
            class: "btn btn-warning btn-sm",
            text: "Conferir estoque",
            onClick: () => {
              state.activeTab = "conferir_admin";
              renderNav();
              renderMain();
            }
          })
        ])
      ])
    );
  }

  const totalOutrosAlertas = critChildren.length;
  if (!totalOutrosAlertas) {
    critChildren.push(el("p", { class: "page-subtitle", text: "Nenhum outro alerta crítico no momento." }));
  }

  container.append(
    createAdminAccordion({
      key: "adm-hub-outros-alertas",
      title: "⚠️ Outros Alertas Críticos",
      subtitle: "Dívidas vencendo, salários próximos, entregas atrasadas e estoque desatualizado",
      badgeText: `${totalOutrosAlertas} alerta(s)`,
      badgeClass: totalOutrosAlertas ? "badge-warning" : "badge-success",
      children: critChildren
    })
  );
}

// ==================== FORNECEDORES (PEDIDOS APENAS VIA WHATSAPP) ====================
function formatWhatsAppOrderMessage(fornecedor, itens, observacaoCustom = "") {
  const lines = [
    "Olá, nós da *Pastelaria do Tiozinho* queremos:",
    ""
  ];
  for (const it of itens) {
    const nomeLimpo = String(it.nomeRaw || it.nome || "").trim();
    lines.push(`- ${nomeLimpo} - ${it.qty} ${it.unidade || "un"}`);
  }
  const obsFinal = (observacaoCustom || fornecedor.mensagem_padrao || "").trim();
  if (obsFinal) {
    lines.push("");
    lines.push(`*Observação:* ${obsFinal}`);
  }
  return lines.join("\n");
}

function abrirModalPagamentoFornecedor(fornecedor) {
  openModal(`Pagar / Abater — ${fornecedor.nome}`, (body) => {
    const valInput = createMoneyInput({
      value: fornecedor.saldo_devedor || 0,
      placeholder: "0,00"
    });
    const metodoSelect = el("select", {}, [
      el("option", { value: "PIX", text: "PIX" }),
      el("option", { value: "Cartão", text: "Cartão" }),
      el("option", { value: "Dinheiro", text: "Dinheiro" })
    ]);
    const obsInput = el("input", { type: "text", placeholder: "Ex: Pix parcial / Acerto semanal" });

    const btnConfirm = el("button", {
      type: "button",
      class: "btn btn-success btn-block",
      text: "Confirmar Pagamento",
      onClick: async () => {
        const pago = parseMoneyInput(valInput.value);
        if (pago <= 0) {
          showToast("Informe um valor maior que zero.", "error");
          return;
        }
        const novoSaldo = Math.max(Number(fornecedor.saldo_devedor || 0) - pago, 0);
        const proxData = computeNextPaymentDate({
          recorrencia: fornecedor.recorrencia_pagamento,
          diaMes: fornecedor.dia_pagamento,
          diaSemana: fornecedor.dia_semana_pagamento
        });

        const { error: upErr } = await safeDbUpdate(
          "fornecedores",
          {
            saldo_devedor: novoSaldo,
            ...(proxData ? { proxima_data_pagamento: proxData } : {})
          },
          "id",
          fornecedor.id
        );

        if (upErr) {
          showToast(`Erro ao atualizar saldo: ${upErr.message}`, "error");
          return;
        }

        const { error: pgErr } = await safeDbInsert("pagamentos_fornecedores", {
          fornecedor_id: fornecedor.id,
          valor: pago,
          forma_pagamento: metodoSelect.value,
          observacao: obsInput.value.trim() || null
        });

        if (pgErr) {
          showToast(`Erro ao registrar pagamento: ${pgErr.message}`, "error");
          return;
        }

        closeModal();
        showToast("Pagamento a fornecedor registrado!", "success");
        await loadAllData();
        renderMain();
      }
    });

    body.append(
      formField("Valor Pago (R$)", valInput, { required: true }),
      formField("Forma de Pagamento", metodoSelect),
      formField("Observação", obsInput),
      btnConfirm
    );
  });
}

function buildRecorrenciaFields(prefix, initial = {}, { allowDiaria = false } = {}) {
  const recSel = el("select", {}, [
    el("option", { value: "SOB_DEMANDA", text: "Sob demanda / Sem data fixa", selected: (initial.recorrencia_pagamento || "SOB_DEMANDA") === "SOB_DEMANDA" }),
    el("option", { value: "MENSAL_DIA", text: "Todo dia X do mês", selected: initial.recorrencia_pagamento === "MENSAL_DIA" }),
    el("option", { value: "QUINZENAL", text: "A cada 2 semanas (Quinzenal)", selected: initial.recorrencia_pagamento === "QUINZENAL" }),
    el("option", { value: "SEMANAL", text: "Toda semana", selected: initial.recorrencia_pagamento === "SEMANAL" }),
    allowDiaria ? el("option", { value: "DIARIA", text: "Por diária", selected: initial.recorrencia_pagamento === "DIARIA" }) : null
  ]);

  const diaMesInp = el("input", {
    type: "number",
    min: "1",
    max: "28",
    value: String(initial.dia_pagamento || 6)
  });

  const diaSemSel = el("select", {}, [
    el("option", { value: "1", text: "Segunda-feira", selected: String(initial.dia_semana_pagamento ?? 1) === "1" }),
    el("option", { value: "2", text: "Terça-feira", selected: String(initial.dia_semana_pagamento) === "2" }),
    el("option", { value: "3", text: "Quarta-feira", selected: String(initial.dia_semana_pagamento) === "3" }),
    el("option", { value: "4", text: "Quinta-feira", selected: String(initial.dia_semana_pagamento) === "4" }),
    el("option", { value: "5", text: "Sexta-feira", selected: String(initial.dia_semana_pagamento) === "5" }),
    el("option", { value: "6", text: "Sábado", selected: String(initial.dia_semana_pagamento) === "6" }),
    el("option", { value: "0", text: "Domingo", selected: String(initial.dia_semana_pagamento) === "0" })
  ]);

  const proxDataInp = el("input", {
    type: "date",
    value: initial.proxima_data_pagamento || ""
  });

  const wrapDiaMes = formField("Dia do mês (1 a 28)", diaMesInp);
  const wrapDiaSem = formField("Dia da semana", diaSemSel);

  const syncVisibility = (updateDate = false) => {
    const v = recSel.value;
    wrapDiaMes.classList.toggle("hidden", v !== "MENSAL_DIA");
    wrapDiaSem.classList.toggle("hidden", v !== "SEMANAL");
    if (updateDate || !proxDataInp.value) {
      const autoNext = computeNextPaymentDate({
        recorrencia: v,
        diaMes: diaMesInp.value,
        diaSemana: diaSemSel.value
      });
      if (autoNext) proxDataInp.value = autoNext;
    }
  };

  recSel.addEventListener("change", () => syncVisibility(true));
  diaMesInp.addEventListener("input", () => syncVisibility(true));
  diaSemSel.addEventListener("change", () => syncVisibility(true));
  syncVisibility(false);

  const wrapper = el("div", { class: "grid-3" }, [
    formField("Frequência de Pagamento", recSel),
    wrapDiaMes,
    wrapDiaSem,
    formField("Próxima Data de Pagamento", proxDataInp)
  ]);

  return {
    wrapper,
    getValues: () => ({
      recorrencia_pagamento: recSel.value,
      dia_pagamento: recSel.value === "MENSAL_DIA" ? Number(diaMesInp.value || 6) : null,
      dia_semana_pagamento: recSel.value === "SEMANAL" ? Number(diaSemSel.value || 1) : null,
      proxima_data_pagamento: proxDataInp.value || null
    })
  };
}

function renderAdminFornecedores(container) {
  const { fornecedorDiasAntes } = state.alertPrefs;

  container.append(
    el("div", { class: "page-header" }, [
      el("div", {}, [
        el("h2", { class: "page-title", text: "Fornecedores e Pedidos via WhatsApp" }),
        el("p", { class: "page-subtitle", text: `Compras e pedidos são registrados pelo WhatsApp • Alerta: ${fornecedorDiasAntes} dia(s) antes` })
      ])
    ])
  );

  const nomeInput = el("input", { type: "text", placeholder: "Nome do fornecedor" });
  const telInput = el("input", { type: "tel", placeholder: "Ex: 73999999999" });
  const msgInput = el("input", { type: "text", placeholder: "Observação padrão (opcional)" });
  const recFields = buildRecorrenciaFields("forn-new", {}, { allowDiaria: false });

  const btnSaveForn = el("button", {
    type: "button",
    class: "btn btn-primary",
    text: "Salvar Fornecedor",
    onClick: async () => {
      if (!nomeInput.value.trim()) {
        showToast("Informe o nome do fornecedor.", "error");
        return;
      }
      const phone = normalizePhoneBR(telInput.value);
      const recData = recFields.getValues();
      const { error } = await safeDbInsert("fornecedores", {
        nome: nomeInput.value.trim(),
        whatsapp: phone || null,
        mensagem_padrao: msgInput.value.trim() || null,
        saldo_devedor: 0,
        ...recData,
        ativo: true
      });
      if (error) {
        showToast(`Erro ao cadastrar fornecedor: ${error.message}`, "error");
        return;
      }
      nomeInput.value = "";
      telInput.value = "";
      msgInput.value = "";
      showToast("Fornecedor cadastrado!", "success");
      await loadAllData();
      renderMain();
    }
  });

  container.append(
    createAdminAccordion({
      key: "adm-forn-novo",
      title: "+ Novo Fornecedor",
      subtitle: "Cadastrar fornecedor, WhatsApp e frequência de pagamento",
      children: [
        el("div", { class: "grid-3" }, [
          formField("Nome do fornecedor", nomeInput, { required: true }),
          formField("Telefone / WhatsApp", telInput),
          formField("Mensagem / Obs. Padrão", msgInput)
        ]),
        recFields.wrapper,
        btnSaveForn
      ]
    })
  );

  const q = state.filters.fornecedorSearch.trim().toLowerCase();
  const list = state.fornecedores.filter(
    (f) => f.ativo !== false && (!q || (f.nome || "").toLowerCase().includes(q) || getFornecedorPhone(f).includes(q))
  );

  const fornecedoresChildren = [
    el("div", { class: "filter-bar" }, [
      el("input", {
        type: "search",
        "aria-label": "Pesquisar fornecedor",
        placeholder: "🔍 Pesquisar fornecedor por nome ou telefone...",
        value: state.filters.fornecedorSearch,
        onInput: (e) => {
          state.filters.fornecedorSearch = e.target.value;
          renderMain();
        }
      })
    ])
  ];

  if (!list.length) {
    fornecedoresChildren.push(el("p", { class: "page-subtitle", text: "Nenhum fornecedor encontrado." }));
  }

  for (const f of list) {
    const prodsForn = state.produtos.filter((p) => p.ativo !== false && p.fornecedor_id === f.id);
    const lowProds = prodsForn.filter(isLowStock);
    const itemsDraft = (lowProds.length ? lowProds : prodsForn).map((p) => ({
      id: p.id,
      nomeRaw: p.nome,
      nome: getProdutoLabelWithEmoji(p),
      unidade: p.unidade || "un",
      tipoPrecificacao: p.tipo_precificacao || "FIXO",
      valorUnit: Number(p.preco_padrao || 0),
      qty: lowProds.length ? Math.max(Number(p.limite_minimo || 0) - Number(p.quantidade_atual || 0), 1) : 1,
      checked: lowProds.length > 0
    }));

    const diasProx = daysUntilDate(f.proxima_data_pagamento);
    const temSaldo = Number(f.saldo_devedor || 0) > 0;
    const pertoPrazo = temSaldo && diasProx !== null && diasProx <= fornecedorDiasAntes;

    const btnPagar = temSaldo
      ? el("button", {
          type: "button",
          class: "btn btn-success btn-sm",
          text: "Pagar",
          onClick: () => abrirModalPagamentoFornecedor(f)
        })
      : null;

    const btnDelete = el("button", {
      type: "button",
      class: "btn btn-danger btn-sm",
      text: "Excluir",
      onClick: async () => {
        const ok = await confirmAction({
          title: "Excluir Fornecedor",
          message: `Deseja realmente excluir o fornecedor ${f.nome}?`,
          confirmLabel: "Excluir",
          danger: true
        });
        if (!ok) return;
        const { error } = await supabase.from("fornecedores").delete().eq("id", f.id);
        if (error) {
          if (error.code === "23503") {
            const { error: softErr } = await safeDbUpdate("fornecedores", { ativo: false }, "id", f.id);
            if (softErr) {
              showToast(`Erro ao remover fornecedor: ${softErr.message}`, "error");
              return;
            }
            showToast(`Fornecedor "${f.nome}" removido (histórico mantido).`, "success");
            await loadAllData();
            renderMain();
            return;
          }
          showToast(`Erro ao excluir: ${error.message}`, "error");
          return;
        }
        showToast("Fornecedor excluído.", "success");
        await loadAllData();
        renderMain();
      }
    });

    const rawFone = getFornecedorPhone(f);
    const fornBodyItems = [];

    if (itemsDraft.length) {
      for (const it of itemsDraft) {
        const qInp = el("input", {
          type: "number",
          step: "any",
          min: "0",
          "aria-label": `Quantidade de ${it.nome}`,
          value: it.qty,
          style: "max-width:90px;",
          onInput: (e) => {
            it.qty = Number(e.target.value || 0);
          }
        });
        const chk = el("input", {
          type: "checkbox",
          checked: it.checked,
          style: "width:auto;",
          onChange: (e) => {
            it.checked = e.target.checked;
          }
        });
        const infoPreco = it.tipoPrecificacao === "FIXO" && it.valorUnit > 0
          ? ` (${formatMoney(it.valorUnit)}/${it.unidade})`
          : " (Valor por peso/variável)";

        fornBodyItems.push(
          el("div", { class: "item-row" }, [
            el("div", { style: "display:flex; justify-content:space-between; align-items:center; gap:0.5rem;" }, [
              el("label", { style: "display:flex; align-items:center; gap:0.45rem; margin:0;" }, [chk, `${it.nome}${infoPreco}`]),
              el("div", { style: "display:flex; align-items:center; gap:0.35rem;" }, [qInp, el("span", { class: "page-subtitle", text: it.unidade })])
            ])
          ])
        );
      }

      const obsPedidoInp = el("input", {
        type: "text",
        value: f.mensagem_padrao || "",
        placeholder: "Observação para este pedido no WhatsApp (opcional)"
      });

      const btnWpp = el("button", {
        type: "button",
        class: "btn btn-success btn-block",
        text: "📲 Registrar Pedido e Enviar WhatsApp Formatado",
        onClick: async () => {
          const chosen = itemsDraft.filter((x) => x.checked && x.qty > 0);
          if (!chosen.length) {
            showToast("Selecione ao menos um item com quantidade.", "error");
            return;
          }

          const valorEstimadoFixo = chosen.reduce(
            (acc, x) => acc + (x.tipoPrecificacao === "FIXO" ? x.qty * x.valorUnit : 0),
            0
          );
          const obsTxt = obsPedidoInp.value.trim() || null;

          const { data: ped, error: pedErr } = await safeDbInsert(
            "pedidos_fornecedor",
            {
              fornecedor_id: f.id,
              status: "SOLICITADO",
              valor_total: valorEstimadoFixo,
              observacao: obsTxt,
              data_solicitacao: new Date().toISOString()
            },
            { returnRow: true }
          );

          if (pedErr) {
            showToast(`Erro ao registrar pedido: ${pedErr.message}`, "error");
            return;
          }

          if (ped?.id) {
            for (const x of chosen) {
              await safeDbInsert("itens_pedido_fornecedor", {
                pedido_id: ped.id,
                produto_id: x.id,
                quantidade_solicitada: x.qty,
                valor_unitario: x.valorUnit,
                subtotal: x.tipoPrecificacao === "FIXO" ? x.qty * x.valorUnit : 0
              });
            }
          }

          // Atualiza imediatamente o valor devido ao fornecedor com o total conhecido do pedido
          if (valorEstimadoFixo > 0) {
            const novoSaldo = Number(f.saldo_devedor || 0) + valorEstimadoFixo;
            await safeDbUpdate(
              "fornecedores",
              { saldo_devedor: novoSaldo },
              "id",
              f.id
            );
          }

          const phone = normalizePhoneBR(getFornecedorPhone(f));
          const text = encodeURIComponent(formatWhatsAppOrderMessage(f, chosen, obsTxt || ""));
          if (phone) {
            window.open(`https://wa.me/${phone}?text=${text}`, "_blank", "noopener");
          } else {
            showToast("Pedido registrado, mas o fornecedor não tem WhatsApp cadastrado.", "warning");
          }

          await loadAllData();
          renderNav();
          renderMain();
        }
      });

      fornBodyItems.push(formField("Observação do pedido (WhatsApp)", obsPedidoInp), btnWpp);
    } else {
      fornBodyItems.push(el("p", { class: "page-subtitle", text: "Nenhum produto vinculado a este fornecedor ainda." }));
    }

    fornecedoresChildren.push(
      createAdminAccordion({
        key: `adm-forn-item-${f.id}`,
        title: f.nome,
        subtitle: `WhatsApp: ${rawFone ? `+${normalizePhoneBR(rawFone)}` : "Não informado"} • ${formatRecorrenciaLabel(f)}${f.proxima_data_pagamento ? ` (Próx: ${formatDateBR(f.proxima_data_pagamento)})` : ""}`,
        badgeText: `Deve: ${formatMoney(f.saldo_devedor || 0)}`,
        badgeClass: temSaldo ? "badge-danger" : "badge-success",
        accentColor: pertoPrazo ? "var(--warning)" : "",
        headerActions: [
          pertoPrazo ? el("span", { class: "badge badge-warning", text: diasProx <= 0 ? "Prazo hoje/atrasado!" : `Vence em ${diasProx}d` }) : null,
          btnPagar,
          btnDelete
        ],
        children: fornBodyItems
      })
    );
  }

  container.append(
    createAdminAccordion({
      key: "adm-forn-lista",
      title: "🏭 Fornecedores Cadastrados & Pedidos WhatsApp",
      subtitle: "Clique para ver fornecedores e montar pedidos pelo WhatsApp",
      badgeText: `${list.length} fornecedor(es)`,
      badgeClass: "badge-info",
      children: fornecedoresChildren
    })
  );

  const pendingDeliveries = getPendingDeliveries();
  const recebimentosBody = el("div", {});
  renderRecebimentos(recebimentosBody);
  const recHeader = recebimentosBody.querySelector(".page-header");
  if (recHeader) recHeader.remove();

  container.append(
    createAdminAccordion({
      key: "adm-forn-recebimentos",
      title: "🚚 Recebimento de Entregas",
      subtitle: "Pedidos pendentes aguardando confirmação de entrega",
      badgeText: `${pendingDeliveries.length} pendente(s)`,
      badgeClass: pendingDeliveries.length ? "badge-warning" : "badge-success",
      children: [recebimentosBody]
    })
  );

  // Histórico de Pedidos aos Fornecedores (com edição de valor para peso variável)
  const fornMapAll = Object.fromEntries(state.fornecedores.map((f) => [f.id, f]));
  const pedidosOrdenados = [...state.pedidosFornecedor].sort(
    (a, b) => new Date(b.data_solicitacao || b.criado_em || 0).getTime() - new Date(a.data_solicitacao || a.criado_em || 0).getTime()
  );

  const histPedidosItems = [];
  if (!pedidosOrdenados.length) {
    histPedidosItems.push(el("p", { class: "page-subtitle", text: "Nenhum pedido feito para fornecedores ainda." }));
  } else {
    for (const ped of pedidosOrdenados) {
      const fornObj = fornMapAll[ped.fornecedor_id];
      const itensDoPedido = state.itensPedidoFornecedor.filter((ip) => ip.pedido_id === ped.id);
      const temPesoVariavel = itensDoPedido.some((ip) => {
        const pr = state.produtos.find((p) => p.id === ip.produto_id);
        return pr?.tipo_precificacao === "VARIAVEL" || Number(ip.valor_unitario || 0) === 0;
      });
      const resumoItensTxt = itensDoPedido.length
        ? itensDoPedido
            .map((ip) => {
              const pr = state.produtos.find((p) => p.id === ip.produto_id);
              return `${pr?.nome || "Item"} (${ip.quantidade_solicitada} ${pr?.unidade || "un"})`;
            })
            .join(", ")
        : "Itens não detalhados";

      const isRecebido = ped.status === "RECEBIDO";
      const valorAtualPed = Number(ped.valor_total || 0);

      const btnEditarPedido = el("button", {
        type: "button",
        class: "btn btn-outline btn-sm",
        text: "✏️ Editar Valor / Pedido",
        onClick: () => abrirModalEditarPedidoFornecedor(ped, fornObj, itensDoPedido)
      });

      histPedidosItems.push(
        el("div", { class: `item-row ${temPesoVariavel && valorAtualPed === 0 ? "alert-low" : ""}` }, [
          el("div", { class: "item-top" }, [
            el("div", {}, [
              el("strong", { text: `${fornObj?.nome || "Fornecedor"} • ${formatDateTime(ped.data_solicitacao || ped.criado_em)}` }),
              el("div", { class: "page-subtitle", text: `Itens: ${resumoItensTxt}` }),
              el("div", {
                class: "page-subtitle",
                text: `Valor Total: ${formatMoney(valorAtualPed)}${ped.observacao ? ` • Obs: ${ped.observacao}` : ""}`
              })
            ]),
            el("div", { style: "display:flex; gap:0.35rem; align-items:center; flex-wrap:wrap;" }, [
              temPesoVariavel && valorAtualPed === 0
                ? el("span", { class: "badge badge-warning", text: "Peso variável — informar valor" })
                : null,
              el("span", {
                class: `badge ${isRecebido ? "badge-success" : "badge-warning"}`,
                text: ped.status || "SOLICITADO"
              }),
              btnEditarPedido
            ])
          ])
        ])
      );
    }
  }

  container.append(
    createAdminAccordion({
      key: "adm-forn-historico",
      title: "📜 Histórico de Pedidos aos Fornecedores",
      subtitle: "Consulte todos os pedidos feitos e edite o valor (especialmente pedidos por peso variável)",
      badgeText: `${pedidosOrdenados.length} pedido(s)`,
      badgeClass: "badge-info",
      children: histPedidosItems
    })
  );
}

function abrirModalEditarPedidoFornecedor(pedido, fornObj, itensDoPedido) {
  openModal(`✏️ Editar Pedido — ${fornObj?.nome || "Fornecedor"}`, (body) => {
    const valorAnterior = Number(pedido.valor_total || 0);
    const valTotalInp = createMoneyInput({ value: valorAnterior, placeholder: "0,00" });
    const statusSel = el("select", {}, [
      el("option", { value: "SOLICITADO", text: "Solicitado (Aguardando entrega)", selected: (pedido.status || "SOLICITADO") === "SOLICITADO" }),
      el("option", { value: "RECEBIDO", text: "Recebido", selected: pedido.status === "RECEBIDO" }),
      el("option", { value: "CANCELADO", text: "Cancelado", selected: pedido.status === "CANCELADO" })
    ]);
    const obsInp = el("input", { type: "text", value: pedido.observacao || "", placeholder: "Observação do pedido / peso final" });

    const itemInputs = itensDoPedido.map((ip) => {
      const pr = state.produtos.find((p) => p.id === ip.produto_id);
      const qInp = el("input", {
        type: "number",
        step: "any",
        min: "0",
        value: ip.quantidade_solicitada ?? 0,
        style: "max-width:100px;"
      });
      const subInp = createMoneyInput({
        value: ip.subtotal || 0,
        placeholder: "0,00",
        style: "max-width:120px;"
      });
      return { ip, pr, qInp, subInp };
    });

    if (itemInputs.length) {
      const boxItens = el("div", { class: "card", style: "margin-bottom:0.75rem;" }, [
        el("strong", { text: "Itens do Pedido (ajuste peso/quantidade ou valor por item):" })
      ]);

      const recalcSum = () => {
        const somaItens = itemInputs.reduce((acc, x) => acc + parseMoneyInput(x.subInp.value), 0);
        if (somaItens > 0) {
          valTotalInp.value = formatMoneyInputStr(String(Math.round(somaItens * 100)));
        }
      };

      for (const x of itemInputs) {
        x.subInp.addEventListener("input", recalcSum);
        boxItens.append(
          el("div", { class: "item-row" }, [
            el("div", { class: "item-top" }, [
              el("strong", { text: `${x.pr?.nome || "Item"} (${x.pr?.unidade || "un"})` }),
              el("div", { style: "display:flex; gap:0.4rem; align-items:center;" }, [
                el("span", { class: "page-subtitle", text: "Qtd:" }),
                x.qInp,
                el("span", { class: "page-subtitle", text: "Valor R$:" }),
                x.subInp
              ])
            ])
          ])
        );
      }
      body.append(boxItens);
    }

    const btnSalvarPed = el("button", {
      type: "button",
      class: "btn btn-success btn-block",
      text: "✓ Salvar Pedido e Atualizar Saldo do Fornecedor",
      onClick: async () => {
        const novoValor = parseMoneyInput(valTotalInp.value);
        const novoStatus = statusSel.value;
        const obsTxt = obsInp.value.trim() || null;

        const { error: upPedErr } = await safeDbUpdate(
          "pedidos_fornecedor",
          {
            valor_total: novoValor,
            status: novoStatus,
            observacao: obsTxt
          },
          "id",
          pedido.id
        );

        if (upPedErr) {
          showToast(`Erro ao atualizar pedido: ${upPedErr.message}`, "error");
          return;
        }

        for (const x of itemInputs) {
          const novaQtd = Number(x.qInp.value || 0);
          const novoSub = parseMoneyInput(x.subInp.value);
          const novoUnit = novaQtd > 0 && novoSub > 0 ? novoSub / novaQtd : Number(x.ip.valor_unitario || 0);
          await safeDbUpdate(
            "itens_pedido_fornecedor",
            {
              quantidade_solicitada: novaQtd,
              valor_unitario: novoUnit,
              subtotal: novoSub
            },
            "id",
            x.ip.id
          );
        }

        // Atualiza saldo_devedor do fornecedor refletindo a diferença de valor (ou estorno se cancelado)
        if (fornObj) {
          const eraCancelado = pedido.status === "CANCELADO";
          const agoraCancelado = novoStatus === "CANCELADO";
          let deltaSaldo = 0;

          if (!eraCancelado && agoraCancelado) {
            deltaSaldo = -valorAnterior;
          } else if (eraCancelado && !agoraCancelado) {
            deltaSaldo = novoValor;
          } else if (!agoraCancelado) {
            deltaSaldo = novoValor - valorAnterior;
          }

          if (deltaSaldo !== 0) {
            const saldoAtualizado = Math.max(Number(fornObj.saldo_devedor || 0) + deltaSaldo, 0);
            await safeDbUpdate(
              "fornecedores",
              { saldo_devedor: saldoAtualizado },
              "id",
              fornObj.id
            );
          }
        }

        closeModal();
        showToast("Pedido atualizado e saldo do fornecedor recalculado!", "success");
        await loadAllData();
        renderNav();
        renderMain();
      }
    });

    body.append(
      el("div", { class: "grid-2" }, [
        formField("Valor Total do Pedido (R$)", valTotalInp, { required: true }),
        formField("Status do Pedido", statusSel)
      ]),
      formField("Observação", obsInp),
      btnSalvarPed
    );
  });
}

// ==================== PAGAR MASSAS TERCEIRIZADAS À PARTE (ADMIN) ====================
function abrirModalPagarMassasFuncionario(u, massasPendentes) {
  const totalPendente = massasPendentes.reduce((acc, m) => acc + Number(m.valor_total || 0), 0);
  const qtdTotal = massasPendentes.reduce((acc, m) => acc + Number(m.quantidade || 0), 0);

  openModal(`🫓 Pagar Massas à Parte — ${getUserDisplayName(u)}`, (body) => {
    const valInp = createMoneyInput({ value: totalPendente, placeholder: "0,00" });
    const meioSel = el("select", {}, [
      el("option", { value: "PIX", text: "PIX" }),
      el("option", { value: "Dinheiro", text: "Dinheiro" }),
      el("option", { value: "Cartão", text: "Cartão" })
    ]);
    const obsInp = el("input", {
      type: "text",
      value: `Pagamento de ${qtdTotal} massa(s) terceirizada(s)`
    });

    const btnPagar = el("button", {
      type: "button",
      class: "btn btn-success btn-block",
      text: "✓ Confirmar Pagamento das Massas",
      onClick: async () => {
        const pago = parseMoneyInput(valInp.value);
        if (pago <= 0) {
          showToast("Informe um valor maior que zero.", "error");
          return;
        }

        const hojeStr = getLocalDateStr();
        const { error } = await safeDbInsert("pagamentos_funcionarios", {
          usuario_id: u.id,
          tipo_pagamento: "MASSA_TERCEIRIZADA",
          forma_pagamento: meioSel.value,
          valor: pago,
          data_pagamento: hojeStr,
          observacao: obsInp.value.trim() || `Massas terceirizadas (${qtdTotal} un)`,
          status: "PAGO",
          registrado_por: state.profile.id
        });

        if (error) {
          showToast(`Erro ao registrar pagamento: ${error.message}`, "error");
          return;
        }

        for (const m of massasPendentes) {
          await safeDbUpdate(
            "producao_massa",
            { pago: true, data_pagamento: hojeStr },
            "id",
            m.id
          );
        }

        closeModal();
        showToast("Pagamento das massas registrado!", "success");
        await loadAllData();
        renderMain();
      }
    });

    body.append(
      el("div", { class: "card", style: "background:var(--primary-soft);" }, [
        el("strong", { text: `Total acumulado: ${qtdTotal} massa(s) = ${formatMoney(totalPendente)}` }),
        el("div", { class: "page-subtitle", text: "Este pagamento é registrado separado do salário." })
      ]),
      formField("Valor a Pagar (R$)", valInp, { required: true }),
      formField("Forma de Pagamento", meioSel),
      formField("Observação", obsInp),
      btnPagar
    );
  });
}

// ==================== ABA ADMIN: FUNCIONÁRIOS ====================
function abrirModalPagarFuncionario(u, valesEmAberto) {
  const totalVales = valesEmAberto.reduce((a, b) => a + Number(b.valor || 0), 0);
  const baseDefault = Number(u.valor_base_pagamento || 0);

  openModal(`Pagar Salário — ${getUserDisplayName(u)}`, (body) => {
    const brutoInp = createMoneyInput({ value: baseDefault, placeholder: "0,00" });
    const abaterInp = createMoneyInput({ value: totalVales, placeholder: "0,00" });
    const pagoEfetivoInp = createMoneyInput({
      value: Math.max(baseDefault - totalVales, 0),
      placeholder: "0,00"
    });
    const meioSel = el("select", {}, [
      el("option", { value: "PIX", text: "PIX" }),
      el("option", { value: "Dinheiro", text: "Dinheiro" }),
      el("option", { value: "Cartão", text: "Cartão" })
    ]);
    const obsInp = el("input", { type: "text", placeholder: "Observação do pagamento (opcional)" });

    const resumoBox = el("div", {
      class: "card",
      style: "background: var(--primary-soft); border: 1px solid var(--primary); margin-bottom: 0.75rem;"
    });

    const updateResumo = () => {
      const bruto = parseMoneyInput(brutoInp.value);
      const abater = parseMoneyInput(abaterInp.value);
      const liquidoDeveria = Math.max(bruto - abater, 0);
      const pagoAgora = parseMoneyInput(pagoEfetivoInp.value);
      const faltaPagar = Math.max(liquidoDeveria - pagoAgora, 0);

      resumoBox.innerHTML = "";
      resumoBox.append(
        el("div", { style: "display:flex; justify-content:space-between; margin-bottom:0.25rem;" }, [
          el("span", { text: "1. Deveria pagar (Bruto):" }),
          el("strong", { text: formatMoney(bruto) })
        ]),
        el("div", { style: "display:flex; justify-content:space-between; margin-bottom:0.25rem; color:var(--danger);" }, [
          el("span", { text: "2. Total a abater (Vales):" }),
          el("strong", { text: `- ${formatMoney(abater)}` })
        ]),
        el("div", { style: "display:flex; justify-content:space-between; margin-bottom:0.25rem; font-size:1.05rem;" }, [
          el("span", { text: "3. Deverá pagar (Líquido):" }),
          el("strong", { text: formatMoney(liquidoDeveria) })
        ]),
        el("div", { style: "display:flex; justify-content:space-between; margin-bottom:0.25rem; color:var(--success);" }, [
          el("span", { text: "4. Quanto pagou agora:" }),
          el("strong", { text: formatMoney(pagoAgora) })
        ]),
        el("div", { style: "display:flex; justify-content:space-between; border-top:1px solid var(--border); padding-top:0.35rem;" }, [
          el("span", { text: "Restante a pagar:" }),
          el("strong", {
            style: `color:${faltaPagar > 0 ? "var(--danger)" : "var(--success)"};`,
            text: faltaPagar > 0 ? formatMoney(faltaPagar) : "Quitado (R$ 0,00)"
          })
        ])
      );
    };

    brutoInp.addEventListener("input", () => {
      const b = parseMoneyInput(brutoInp.value);
      const a = parseMoneyInput(abaterInp.value);
      const liq = Math.max(b - a, 0);
      pagoEfetivoInp.value = liq > 0 ? formatMoneyInputStr(String(Math.round(liq * 100))) : "";
      updateResumo();
    });
    abaterInp.addEventListener("input", updateResumo);
    pagoEfetivoInp.addEventListener("input", updateResumo);
    updateResumo();

    const btnConfirmarPgto = el("button", {
      type: "button",
      class: "btn btn-success btn-block",
      text: "✓ Confirmar Pagamento e Zerar Vales Abatidos",
      onClick: async () => {
        const bruto = parseMoneyInput(brutoInp.value);
        const abater = parseMoneyInput(abaterInp.value);
        const liquidoDeveria = Math.max(bruto - abater, 0);
        const pagoAgora = parseMoneyInput(pagoEfetivoInp.value);
        const faltaPagar = Math.max(liquidoDeveria - pagoAgora, 0);

        if (bruto <= 0 && pagoAgora <= 0) {
          showToast("Informe o valor do pagamento.", "error");
          return;
        }

        const { error } = await safeDbInsert("pagamentos_funcionarios", {
          usuario_id: u.id,
          tipo_pagamento: u.forma_pagamento_salario || "SALARIO",
          forma_pagamento: meioSel.value,
          valor: pagoAgora,
          valor_bruto: bruto,
          valor_abatido: abater,
          valor_liquido_devido: liquidoDeveria,
          saldo_restante: faltaPagar,
          data_pagamento: getLocalDateStr(),
          observacao: obsInp.value.trim() || `Bruto: ${formatMoney(bruto)} | Abatido: ${formatMoney(abater)} | Restante: ${formatMoney(faltaPagar)}`,
          status: faltaPagar > 0 ? "PARCIAL" : "PAGO",
          registrado_por: state.profile.id
        });

        if (error) {
          showToast(`Erro ao registrar pagamento: ${error.message}`, "error");
          return;
        }

        for (const v of valesEmAberto) {
          await safeDbUpdate("pagamentos_funcionarios", { status: "ABATIDO" }, "id", v.id);
        }

        const proxData = computeNextPaymentDate({
          recorrencia: u.recorrencia_pagamento,
          diaMes: u.dia_pagamento,
          diaSemana: u.dia_semana_pagamento
        });
        if (proxData) {
          await safeDbUpdate("usuarios", { proxima_data_pagamento: proxData }, "id", u.id);
        }

        closeModal();
        showToast("Pagamento registrado e total a abater zerado!", "success");
        await loadAllData();
        renderMain();
      }
    });

    body.append(
      resumoBox,
      el("div", { class: "grid-3" }, [
        formField("Deveria pagar (Bruto R$)", brutoInp, { required: true }),
        formField("Abater vales (R$)", abaterInp),
        formField("Quanto pagou agora (R$)", pagoEfetivoInp, { required: true })
      ]),
      formField("Forma de pagamento", meioSel),
      formField("Observação", obsInp),
      btnConfirmarPgto
    );
  });
}

function renderAdminFuncionariosPainel(container) {
  const funcionarios = state.usuarios.filter((u) => u.perfil !== "admin");
  const listaEquipe = funcionarios.length ? funcionarios : state.usuarios;
  const userMap = Object.fromEntries(state.usuarios.map((u) => [u.id, u]));

  const valesAbertos = state.pagamentosFunc.filter(
    (p) => String(p.tipo_pagamento || "").toUpperCase() === "VALE" && p.status !== "ABATIDO"
  );
  const totalVales = valesAbertos.reduce((acc, v) => acc + Number(v.valor || 0), 0);
  const massasPendentesAll = state.producaoMassa.filter((m) => !m.pago);
  const totalMassasPendentes = massasPendentesAll.reduce((acc, m) => acc + Number(m.valor_total || 0), 0);

  container.append(
    el("div", { class: "page-header" }, [
      el("div", {}, [
        el("h2", { class: "page-title", text: "👷 Funcionários — Ponto, Faltas, Salário, Vales e Massa" }),
        el("p", { class: "page-subtitle", text: "Clique em cada seção abaixo para abrir as informações ou ações" })
      ])
    ])
  );

  // 1. Resumo
  const resumoChildren = [];
  for (const u of listaEquipe) {
    const uValesList = valesAbertos.filter((v) => v.usuario_id === u.id);
    const uVales = uValesList.reduce((a, b) => a + Number(b.valor || 0), 0);
    const uFaltas = state.faltas.filter((f) => f.usuario_id === u.id).length;
    const uDiasSemFoto = getDiasSemFotoDoFuncionario(u, 14).length;
    const uMassasPend = massasPendentesAll.filter((m) => m.usuario_id === u.id);
    const uTotalMassa = uMassasPend.reduce((a, b) => a + Number(b.valor_total || 0), 0);
    const jornada = calcularJornadaPorDia(state.registrosPonto.filter((r) => r.usuario_id === u.id));

    const btnFicha = el("button", {
      type: "button",
      class: "btn btn-primary btn-sm",
      text: "📋 Ficha / Fotos",
      onClick: () => abrirModalFichaFuncionario(u)
    });

    const btnEditUser = el("button", {
      type: "button",
      class: "btn btn-outline btn-sm",
      title: `Editar ${getUserDisplayName(u)}`,
      "aria-label": `Editar ${getUserDisplayName(u)}`,
      text: "✏️",
      onClick: () => abrirModalEditarUsuario(u)
    });

    resumoChildren.push(
      el("div", { class: "item-row" }, [
        el("div", { class: "item-top" }, [
          el("div", {}, [
            el("strong", { text: getUserDisplayName(u) }),
            el("div", {
              class: "page-subtitle",
              text: `Tempo: ${formatDurationMinutes(jornada.totalMinutes)} • Salário: ${formatMoney(u.valor_base_pagamento || 0)} • ${formatRecorrenciaLabel(u)}${u.faz_massa ? ` • 🫓 Massa: ${formatMoney(u.valor_por_massa || 0)}/un` : ""}`
            })
          ]),
          el("div", { style: "display:flex; gap:0.4rem; flex-wrap:wrap; align-items:center;" }, [
            u.faz_massa ? el("span", { class: "badge badge-info", text: `Massa: ${formatMoney(uTotalMassa)}` }) : null,
            el("span", { class: "badge badge-danger", text: `Vales: ${formatMoney(uVales)}` }),
            el("span", { class: "badge badge-neutral", text: `Faltas: ${uFaltas}` }),
            uDiasSemFoto > 0 ? el("span", { class: "badge badge-warning", text: `Sem foto: ${uDiasSemFoto}d` }) : null,
            btnFicha,
            el("button", {
              type: "button",
              class: "btn btn-success btn-sm",
              text: "💵 Pagar Salário",
              onClick: () => abrirModalPagarFuncionario(u, uValesList)
            }),
            u.faz_massa
              ? el("button", {
                  type: "button",
                  class: "btn btn-outline btn-sm",
                  text: "🫓 Pagar Massa",
                  onClick: () => abrirModalPagarMassasFuncionario(u, uMassasPend)
                })
              : null,
            btnEditUser
          ])
        ])
      ])
    );
  }

  container.append(
    createAdminAccordion({
      key: "adm-func-resumo",
      title: "📋 Resumo",
      subtitle: "Jornada, vales, faltas, ficha com fotos e pagamento de salário por funcionário",
      children: resumoChildren
    })
  );

  // 2. Produção de Massa Terceirizada (se houver masseiros)
  const masseiros = listaEquipe.filter((u) => u.faz_massa);
  if (masseiros.length) {
    const mFuncSel = el("select", {}, [
      ...masseiros.map((u) =>
        el("option", {
          value: u.id,
          "data-valor": u.valor_por_massa || 0,
          text: `${getUserDisplayName(u)} (${formatMoney(u.valor_por_massa || 0)}/massa)`
        })
      )
    ]);
    const mDataInp = el("input", { type: "date", value: getLocalDateStr() });
    const mQtdInp = el("input", { type: "number", step: "1", min: "1", value: "2" });
    const mObsInp = el("input", { type: "text", placeholder: "Observação (opcional)" });

    const btnLancarMassaAdmin = el("button", {
      type: "button",
      class: "btn btn-primary btn-block",
      text: "✓ Lançar Produção de Massa",
      onClick: async () => {
        const uid = mFuncSel.value;
        const opt = mFuncSel.selectedOptions?.[0];
        const vUnit = Number(opt?.getAttribute("data-valor") || 0);
        const qtd = Number(mQtdInp.value || 0);
        if (!uid || qtd <= 0) {
          showToast("Selecione o funcionário e a quantidade de massas.", "error");
          return;
        }
        const { error } = await safeDbInsert("producao_massa", {
          usuario_id: uid,
          data_producao: mDataInp.value || getLocalDateStr(),
          quantidade: qtd,
          valor_unitario: vUnit,
          valor_total: qtd * vUnit,
          pago: false,
          observacao: mObsInp.value.trim() || null,
          registrado_por: state.profile.id
        });
        if (error) {
          showToast(`Erro ao lançar massa: ${error.message}`, "error");
          return;
        }
        mObsInp.value = "";
        showToast("Produção de massa lançada!", "success");
        await loadAllData();
        renderMain();
      }
    });

    container.append(
      createAdminAccordion({
        key: "adm-func-massa",
        title: "🫓 Produção de Massa Terceirizada",
        subtitle: "Lançar quantidade de massas feitas (pago à parte do salário)",
        children: [
          el("div", { class: "grid-3" }, [
            formField("Funcionário (Massa)", mFuncSel),
            formField("Data", mDataInp),
            formField("Quantidade de Massas", mQtdInp)
          ]),
          formField("Observação", mObsInp),
          btnLancarMassaAdmin
        ]
      })
    );
  }

  // 3. Lançar Vale
  const valeFuncSel = el("select", {}, [
    el("option", { value: "", text: "Selecione o funcionário..." }),
    ...listaEquipe.map((u) => el("option", { value: u.id, text: getUserDisplayName(u) }))
  ]);
  const meioSel = el("select", {}, [
    el("option", { value: "Dinheiro", text: "Dinheiro" }),
    el("option", { value: "PIX", text: "PIX" }),
    el("option", { value: "Itens", text: "Itens (Coxinha, Pastel, Suco...)" }),
    el("option", { value: "Cartão", text: "Cartão" })
  ]);
  const valInp = createMoneyInput({ placeholder: "0,00" });
  const dataInp = el("input", { type: "date", value: getLocalDateStr() });
  const obsInp = el("input", { type: "text", placeholder: "Observação (ex: 2 coxinhas, 1 pastel e 1 suco)" });

  const btnLancarVale = el("button", {
    type: "button",
    class: "btn btn-primary btn-block",
    text: "Registrar Vale / Adiantamento",
    onClick: async () => {
      const valor = parseMoneyInput(valInp.value);
      if (!valeFuncSel.value || valor <= 0) {
        showToast("Selecione o funcionário e informe um valor válido.", "error");
        return;
      }
      const { error } = await safeDbInsert("pagamentos_funcionarios", {
        usuario_id: valeFuncSel.value,
        tipo_pagamento: "VALE",
        forma_pagamento: meioSel.value,
        valor,
        data_pagamento: dataInp.value || getLocalDateStr(),
        observacao: obsInp.value.trim() || (meioSel.value === "Itens" ? "Pegou itens" : null),
        status: "ABATER",
        registrado_por: state.profile.id
      });
      if (error) {
        showToast(`Erro ao registrar vale: ${error.message}`, "error");
        return;
      }
      valInp.value = "";
      obsInp.value = "";
      showToast("Vale registrado!", "success");
      await loadAllData();
      renderMain();
    }
  });

  container.append(
    createAdminAccordion({
      key: "adm-func-vale",
      title: "💸 Lançar Vale",
      subtitle: "Registrar adiantamento em dinheiro, PIX, cartão ou itens consumidos",
      children: [
        formField("Funcionário", valeFuncSel, { required: true }),
        el("div", { class: "grid-3" }, [
          formField("O que pegou?", meioSel),
          formField("Valor do Vale (R$)", valInp),
          formField("Data do Vale", dataInp)
        ]),
        formField("Observação do Vale", obsInp),
        btnLancarVale
      ]
    })
  );

  // 4. Registrar Falta
  const faltaFuncSel = el("select", {}, [
    el("option", { value: "", text: "Selecione o funcionário..." }),
    ...listaEquipe.map((u) => el("option", { value: u.id, text: getUserDisplayName(u) }))
  ]);
  const faltaDataInp = el("input", { type: "date", value: getLocalDateStr() });
  const faltaJustSel = el("select", {}, [
    el("option", { value: "false", text: "Falta Não Justificada" }),
    el("option", { value: "true", text: "Falta Justificada (Atestado/Acordo)" })
  ]);
  const faltaMotivoInp = el("input", { type: "text", placeholder: "Motivo da falta (opcional)" });

  const btnRegistrarFalta = el("button", {
    type: "button",
    class: "btn btn-danger btn-block",
    text: "🚫 Registrar Falta do Funcionário",
    onClick: async () => {
      if (!faltaFuncSel.value) {
        showToast("Selecione o funcionário antes de registrar a falta.", "error");
        return;
      }
      const { error } = await safeDbInsert("faltas_funcionarios", {
        usuario_id: faltaFuncSel.value,
        data_falta: faltaDataInp.value || getLocalDateStr(),
        justificada: faltaJustSel.value === "true",
        motivo: faltaMotivoInp.value.trim() || null,
        registrado_por: state.profile.id
      });
      if (error) {
        showToast(`Erro ao registrar falta: ${error.message}`, "error");
        return;
      }
      faltaMotivoInp.value = "";
      showToast("Falta registrada!", "success");
      await loadAllData();
      renderMain();
    }
  });

  container.append(
    createAdminAccordion({
      key: "adm-func-falta",
      title: "🚫 Registrar Falta",
      subtitle: "Lançar falta justificada ou não justificada",
      children: [
        formField("Funcionário", faltaFuncSel, { required: true }),
        el("div", { class: "grid-2" }, [
          formField("Data da Falta", faltaDataInp),
          formField("Tipo de Falta", faltaJustSel)
        ]),
        formField("Motivo / Observação da Falta", faltaMotivoInp),
        btnRegistrarFalta
      ]
    })
  );

  // 5. Mensagem
  const destSel = el("select", {}, [
    el("option", { value: "", text: "📢 Aviso Geral (Todos)" }),
    ...state.usuarios.map((u) => el("option", { value: u.id, text: `👤 ${getUserDisplayName(u)} (${u.perfil})` }))
  ]);
  const tituloMsg = el("input", { type: "text", placeholder: "Título (ex: Escala, Aviso)" });
  const corpoMsg = el("textarea", { rows: "2", placeholder: "Escreva a mensagem..." });

  const btnSendApp = el("button", {
    type: "button",
    class: "btn btn-primary btn-sm",
    text: "Enviar no App",
    onClick: async () => {
      if (!tituloMsg.value.trim() || !corpoMsg.value.trim()) {
        showToast("Preencha título e mensagem.", "error");
        return;
      }
      const { error } = await safeDbInsert("mensagens_equipe", {
        remetente_id: state.profile.id,
        destinatario_id: destSel.value || null,
        tipo: destSel.value ? "MENSAGEM" : "AVISO",
        titulo: tituloMsg.value.trim(),
        conteudo: corpoMsg.value.trim()
      });
      if (error) {
        showToast(`Erro ao enviar mensagem: ${error.message}`, "error");
        return;
      }
      tituloMsg.value = "";
      corpoMsg.value = "";
      showToast("Mensagem enviada!", "success");
      await loadAllData();
      renderMain();
    }
  });

  const btnSendWpp = el("button", {
    type: "button",
    class: "btn btn-success btn-sm",
    text: "📲 WhatsApp",
    onClick: () => {
      const target = state.usuarios.find((u) => u.id === destSel.value);
      const phone = normalizePhoneBR(target?.telefone_wpp);
      if (!phone) {
        showToast("Selecione um funcionário com telefone WhatsApp cadastrado.", "warning");
        return;
      }
      const nomeFunc = getUserDisplayName(target, "Funcionário");
      const tituloTxt = tituloMsg.value.trim() || "Aviso";
      const infoTxt = corpoMsg.value.trim();
      const msgFormatada = [
        `Olá, ${nomeFunc} esta mensagem é sobre ${tituloTxt}`,
        "",
        `- ${infoTxt}`,
        "",
        "Agradeço a atenção, até mais!"
      ].join("\n");
      const txt = encodeURIComponent(msgFormatada);
      window.open(`https://wa.me/${phone}?text=${txt}`, "_blank", "noopener");
    }
  });

  container.append(
    createAdminAccordion({
      key: "adm-func-mensagem",
      title: "💬 Mensagem",
      subtitle: "Enviar aviso geral ou mensagem individual pelo App ou WhatsApp",
      children: [
        formField("Destinatário", destSel),
        formField("Título da Mensagem", tituloMsg),
        formField("Mensagem", corpoMsg),
        el("div", { style: "display:flex; gap:0.5rem; flex-wrap:wrap;" }, [btnSendApp, btnSendWpp])
      ]
    })
  );

  // 6. Escala de Folgas
  const folgaFuncSel = el("select", {}, [
    el("option", { value: "", text: "Selecione o funcionário..." }),
    ...listaEquipe.map((u) => el("option", { value: u.id, text: `${getUserDisplayName(u)} (${u.perfil})` }))
  ]);
  const folgaDate = el("input", { type: "date" });
  const folgaObs = el("input", { type: "text", placeholder: "Obs. da folga (opcional)" });
  const btnFolga = el("button", {
    type: "button",
    class: "btn btn-info btn-block",
    text: "✓ Salvar Folga",
    onClick: async () => {
      if (!folgaFuncSel.value || !folgaDate.value) {
        showToast("Escolha o funcionário e a data da folga.", "error");
        return;
      }
      const { error } = await safeDbInsert("escalas_folga", {
        usuario_id: folgaFuncSel.value,
        data_folga: folgaDate.value,
        observacao: folgaObs.value.trim() || null,
        criado_por: state.profile.id
      });
      if (error) {
        showToast(`Erro ao salvar folga: ${error.message}`, "error");
        return;
      }
      folgaObs.value = "";
      showToast("Folga registrada!", "success");
      await loadAllData();
      renderMain();
    }
  });

  const proximasFolgasItems = state.escalas.slice(0, 8).map((esc) => {
    const diaSem = getWeekdayNameBR(esc.data_folga);
    const passada = isPastDateStr(esc.data_folga);
    return el("div", { class: "item-row", style: passada ? "opacity:0.65;" : "" }, [
      el("div", { class: "item-top" }, [
        el("strong", {
          style: passada ? "text-decoration: line-through;" : "",
          text: `${getUserDisplayName(userMap[esc.usuario_id], "Funcionário")} — ${formatDateBR(esc.data_folga)}${diaSem ? ` (${diaSem})` : ""}`
        }),
        esc.observacao ? el("span", { class: "badge badge-info", text: esc.observacao }) : null
      ])
    ]);
  });

  container.append(
    createAdminAccordion({
      key: "adm-func-folgas",
      title: "📅 Escala de Folgas",
      subtitle: "Agendar folgas e visualizar próximas folgas cadastradas",
      children: [
        formField("Funcionário", folgaFuncSel, { required: true }),
        el("div", { class: "grid-2" }, [
          formField("Data da Folga", folgaDate, { required: true }),
          formField("Obs. Folga", folgaObs)
        ]),
        btnFolga,
        proximasFolgasItems.length
          ? el("div", { style: "margin-top:0.85rem;" }, [
              el("div", { class: "page-subtitle", style: "font-weight:700; margin-bottom:0.4rem;", text: "Folgas Registradas:" }),
              ...proximasFolgasItems
            ])
          : null
      ]
    })
  );

  // 7. Últimos Registros de Ponto
  const pontoChildren = [];
  if (!state.registrosPonto.length) {
    pontoChildren.push(el("p", { class: "page-subtitle", text: "Nenhum registro de ponto enviado ainda." }));
  } else {
    for (const r of state.registrosPonto.slice(0, 20)) {
      const nomeFunc = getUserDisplayName(userMap[r.usuario_id], "Funcionário");
      const isSaida = r.tipo === "SAIDA";
      const mapsLink = r.latitude && r.longitude
        ? el("a", {
            href: `https://www.google.com/maps?q=${r.latitude},${r.longitude}`,
            target: "_blank",
            rel: "noopener",
            class: "btn btn-outline btn-sm",
            text: "📍 Ver Mapa"
          })
        : null;

      pontoChildren.push(
        el("div", { class: "item-row" }, [
          el("div", { class: "item-top" }, [
            el("div", { style: "display:flex; gap:0.75rem; align-items:center;" }, [
              r.foto_base64
                ? el("img", {
                    src: r.foto_base64,
                    alt: `Foto de ponto de ${nomeFunc}`,
                    style: "width:54px; height:54px; object-fit:cover; border-radius:8px; border:1px solid var(--border);"
                  })
                : el("span", { class: "badge badge-neutral", text: "Foto expirada (+90d)" }),
              el("div", {}, [
                el("strong", { text: `${nomeFunc} • ${isSaida ? "🔴 SAÍDA" : "🟢 ENTRADA"} — ${formatDateTime(r.criado_em)}` }),
                el("div", {
                  class: "page-subtitle",
                  text: `${r.latitude ? `GPS: ${Number(r.latitude).toFixed(5)}, ${Number(r.longitude).toFixed(5)}` : "Sem GPS"}${r.observacao ? ` • ${r.observacao}` : ""}`
                })
              ])
            ]),
            mapsLink
          ])
        ])
      );
    }
  }

  container.append(
    createAdminAccordion({
      key: "adm-func-ponto",
      title: "📸 Últimos Registros de Ponto",
      subtitle: "Entradas e saídas com foto e localização GPS",
      children: pontoChildren
    })
  );
}

// ==================== ABA ADMIN: PRODUTOS (SUBGRUPOS FIXOS + EDITAR ITEM + CATEGORIA_ID) ====================
function renderAdminProdutos(container) {
  container.append(
    el("div", { class: "page-header" }, [
      el("div", {}, [
        el("h2", { class: "page-title", text: "Produtos e Subgrupos" }),
        el("p", { class: "page-subtitle", text: "Clique em cada seção abaixo para cadastrar ou consultar produtos" })
      ]),
      el("button", {
        type: "button",
        class: "btn btn-primary btn-sm",
        text: "📋 Conferir Estoque",
        onClick: () => {
          state.activeTab = "conferir_admin";
          renderNav();
          renderMain();
        }
      })
    ])
  );

  const nomeInp = el("input", { type: "text", placeholder: "Ex: Pastel de Carne, Detergente, Copo 300ml" });

  const subSel = el("select", {}, [
    ...FIXED_SUBGRUPOS.map((s) => el("option", { value: s, text: `${getSubgrupoEmoji(s)} ${s}` }))
  ]);

  const unInp = el("input", { type: "text", value: "un", placeholder: "un, kg, L, pct" });
  const minInp = el("input", { type: "number", step: "any", min: "0", value: "5" });
  const qtdInp = el("input", { type: "number", step: "any", min: "0", value: "0" });

  const temFornecedorChkId = nextFieldId("tem-fornecedor");
  const temFornecedorChk = el("input", {
    id: temFornecedorChkId,
    type: "checkbox",
    style: "width:20px; height:20px; accent-color: var(--primary);"
  });

  const tipoPrecoSel = el("select", { disabled: true, "aria-disabled": "true" }, [
    el("option", { value: "FIXO", text: "Preço Fixo por Unidade/Litro" }),
    el("option", { value: "VARIAVEL", text: "Valor Variável (ex: Por peso na entrega)" })
  ]);
  const precoPadraoInp = createMoneyInput({ value: 0, placeholder: "0,00" });
  precoPadraoInp.disabled = true;
  precoPadraoInp.setAttribute("aria-disabled", "true");

  const fornSel = el("select", { disabled: true, "aria-disabled": "true" }, [
    el("option", { value: "", text: "Selecione o fornecedor..." }),
    ...state.fornecedores.filter((f) => f.ativo !== false).map((f) => el("option", { value: f.id, text: f.nome }))
  ]);

  const fornFieldsRow = el("div", { class: "grid-3" }, [
    formField("Fornecedor", fornSel),
    formField("Tipo de Preço", tipoPrecoSel),
    formField("Preço Padrão (R$)", precoPadraoInp)
  ]);

  const syncFornecedorControls = () => {
    const active = temFornecedorChk.checked;
    fornSel.disabled = !active;
    tipoPrecoSel.disabled = !active;
    precoPadraoInp.disabled = !active;

    fornSel.setAttribute("aria-disabled", String(!active));
    tipoPrecoSel.setAttribute("aria-disabled", String(!active));
    precoPadraoInp.setAttribute("aria-disabled", String(!active));

    fornFieldsRow.style.opacity = active ? "1" : "0.55";
    if (!active) {
      fornSel.value = "";
      precoPadraoInp.value = "";
    }
  };

  temFornecedorChk.addEventListener("change", syncFornecedorControls);
  syncFornecedorControls();

  const temFornToggleBox = el(
    "div",
    {
      class: "item-row",
      style: "margin-bottom:0.85rem; padding:0.65rem 0.8rem;"
    },
    [
      el("label", {
        for: temFornecedorChkId,
        style: "display:flex; align-items:center; gap:0.55rem; margin:0; cursor:pointer; font-weight:700;"
      }, [
        temFornecedorChk,
        "Possui fornecedor? (ativa seleção de fornecedor, tipo de preço e preço padrão)"
      ])
    ]
  );

  const btnSave = el("button", {
    type: "button",
    class: "btn btn-primary",
    text: "Cadastrar Produto",
    onClick: async () => {
      if (!nomeInp.value.trim()) {
        showToast("Informe o nome do produto.", "error");
        nomeInp.focus();
        return;
      }

      const subgrupoFinal = normalizeSubgrupo(subSel.value);
      const categoriaId = await resolveCategoriaIdForSubgrupo(subgrupoFinal);
      const emojiAuto = getSubgrupoEmoji(subgrupoFinal);
      const hasForn = temFornecedorChk.checked;

      const { error } = await safeDbInsert("produtos", {
        nome: nomeInp.value.trim(),
        emoji: emojiAuto,
        subgrupo: subgrupoFinal,
        categoria_nome: subgrupoFinal,
        ...(categoriaId ? { categoria_id: categoriaId } : {}),
        unidade: unInp.value.trim() || "un",
        limite_minimo: Number(minInp.value || 0),
        quantidade_atual: Number(qtdInp.value || 0),
        tipo_precificacao: hasForn ? tipoPrecoSel.value : "VARIAVEL",
        preco_padrao: hasForn ? parseMoneyInput(precoPadraoInp.value) : 0,
        fornecedor_id: hasForn && fornSel.value ? fornSel.value : null,
        ativo: true
      });

      if (error) {
        showToast(`Erro ao cadastrar produto: ${error.message}`, "error");
        return;
      }

      nomeInp.value = "";
      qtdInp.value = "0";
      precoPadraoInp.value = "";
      temFornecedorChk.checked = false;
      syncFornecedorControls();
      showToast("Produto cadastrado!", "success");
      await loadAllData();
      renderMain();
    }
  });

  container.append(
    createAdminAccordion({
      key: "adm-prod-novo",
      title: "+ Novo Produto",
      subtitle: "Cadastrar item no estoque com subgrupo e fornecedor opcional",
      children: [
        el("div", { class: "grid-2" }, [
          formField("Nome do Produto", nomeInp, { required: true }),
          formField("Subgrupo", subSel, { required: true })
        ]),
        el("div", { class: "grid-3" }, [
          formField("Unidade", unInp, { helpText: "un, kg, L, pct..." }),
          formField("Limite Mínimo", minInp),
          formField("Quantidade Inicial", qtdInp)
        ]),
        temFornToggleBox,
        fornFieldsRow,
        btnSave
      ]
    })
  );

  const prodListWrap = el("div", {});
  buildFilterBar(prodListWrap, { showSort: true, defaultSort: "alfabetica" });

  const isProdutoCompradoSemAtualizar = (p) => {
    if (!isLowStock(p)) return false;
    if (state.comprasConcluidasIds[p.id]) return true;
    const lastNeed = state.necessidadesCompra.find((n) => n.produto_id === p.id);
    if (lastNeed && lastNeed.status === "CONCLUIDA") return true;
    const pedAberto = state.pedidosFornecedor.some(
      (ped) =>
        ped.status !== "RECEBIDO" &&
        ped.status !== "CANCELADO" &&
        state.itensPedidoFornecedor.some((ip) => ip.pedido_id === ped.id && ip.produto_id === p.id)
    );
    return pedAberto;
  };

  const list = getFilteredProdutos().sort((a, b) => {
    const aComprado = isProdutoCompradoSemAtualizar(a);
    const bComprado = isProdutoCompradoSemAtualizar(b);
    const aBaixoNaoComprado = isLowStock(a) && !aComprado;
    const bBaixoNaoComprado = isLowStock(b) && !bComprado;

    const rankA = aBaixoNaoComprado ? 0 : aComprado ? 1 : 2;
    const rankB = bBaixoNaoComprado ? 0 : bComprado ? 1 : 2;
    if (rankA !== rankB) return rankA - rankB;
    return 0;
  });

  if (!list.length) {
    prodListWrap.append(el("p", { class: "page-subtitle", text: "Nenhum produto encontrado." }));
  } else {
    for (const p of list) {
      const sub = getSubgrupo(p);
      const compradoSemAtualizar = isProdutoCompradoSemAtualizar(p);
      const baixoNaoComprado = isLowStock(p) && !compradoSemAtualizar;

      const btnEditProd = el("button", {
        type: "button",
        class: "btn btn-outline btn-sm",
        title: `Editar ${p.nome}`,
        text: "✏️ Editar",
        onClick: () => abrirModalEditarProduto(p)
      });
      const btnDelProd = el("button", {
        type: "button",
        class: "btn btn-danger btn-sm",
        text: "Excluir",
        onClick: () => excluirProduto(p)
      });

      prodListWrap.append(
        el("div", { class: `item-row ${baixoNaoComprado ? "alert-low" : ""}` }, [
          el("div", { class: "item-top" }, [
            el("div", {}, [
              el("strong", { text: getProdutoLabelWithEmoji(p) }),
              el("div", {
                class: "page-subtitle",
                text: `Saldo: ${p.quantidade_atual ?? 0} ${p.unidade || "un"} • Mínimo: ${p.limite_minimo ?? 0}${Number(p.preco_padrao || 0) > 0 ? ` • Preço: ${formatMoney(p.preco_padrao)}` : ""}`
              })
            ]),
            el("div", { style: "display:flex; gap:0.4rem; align-items:center; flex-wrap:wrap;" }, [
              compradoSemAtualizar ? el("span", { class: "badge badge-warning", text: "Comprado" }) : null,
              baixoNaoComprado ? el("span", { class: "badge badge-danger", text: "Abaixo do mínimo" }) : null,
              el("span", { class: "badge badge-info", text: `${getSubgrupoEmoji(sub)} ${sub}` }),
              btnEditProd,
              btnDelProd
            ])
          ])
        ])
      );
    }
  }

  container.append(
    createAdminAccordion({
      key: "adm-prod-lista",
      title: "📦 Produtos Cadastrados",
      subtitle: "Filtrar, editar saldos/limites ou excluir produtos",
      badgeText: `${list.length} item(ns)`,
      badgeClass: "badge-info",
      children: [prodListWrap]
    })
  );
}

// ==================== ABA ADMIN: FINANCEIRO, GRÁFICOS, PERÍODO & DÍVIDAS ====================
function isDateInFilterRange(dateIso) {
  const ini = state.filters.finDataIni;
  const fim = state.filters.finDataFim;
  if (!ini && !fim) return true;
  if (!dateIso) return false;
  const dStr = String(dateIso).slice(0, 10);
  if (ini && dStr < ini) return false;
  if (fim && dStr > fim) return false;
  return true;
}

function getAllMoneyMovements() {
  const fornMap = Object.fromEntries(state.fornecedores.map((f) => [f.id, f]));
  const userMap = Object.fromEntries(state.usuarios.map((u) => [u.id, u]));
  const items = [];

  for (const fc of state.fechamentosCaixa) {
    const refDate = fc.data_fim || fc.data_inicio || fc.criado_em;
    if (!isDateInFilterRange(refDate)) continue;

    const periodoLabel = fc.data_inicio === fc.data_fim
      ? formatDateBR(fc.data_inicio)
      : `${formatDateBR(fc.data_inicio)} até ${formatDateBR(fc.data_fim)}`;

    if (Number(fc.valor_dinheiro || 0) > 0) {
      items.push({
        tipo: "ENTRADA",
        categoriaSaida: null,
        origem: "Entrada Caixa (Dinheiro)",
        descricao: `${periodoLabel}${fc.observacao ? ` • ${fc.observacao}` : ""}`,
        valor: Number(fc.valor_dinheiro),
        metodo: "dinheiro",
        data: refDate
      });
    }
    if (Number(fc.valor_cartao || 0) > 0) {
      items.push({
        tipo: "ENTRADA",
        categoriaSaida: null,
        origem: "Entrada Cartão",
        descricao: `${periodoLabel}${fc.observacao ? ` • ${fc.observacao}` : ""}`,
        valor: Number(fc.valor_cartao),
        metodo: "cartao",
        data: refDate
      });
    }
    if (Number(fc.valor_pix || 0) > 0) {
      items.push({
        tipo: "ENTRADA",
        categoriaSaida: null,
        origem: "Entrada Caixa (PIX)",
        descricao: `${periodoLabel}${fc.observacao ? ` • ${fc.observacao}` : ""}`,
        valor: Number(fc.valor_pix),
        metodo: "pix",
        data: refDate
      });
    }
  }

  for (const c of state.compras) {
    if (!isDateInFilterRange(c.criado_em)) continue;
    const metodoStr = getCompraFormaPagamento(c);
    const parc = Number(c.parcelas || 1);
    items.push({
      tipo: "SAIDA",
      categoriaSaida: "MERCADO",
      origem: `Compra em Mercado (${parc}x)`,
      descricao: `${c.local_compra_nome || "Mercado"} • Por ${getUserDisplayName(userMap[c.comprador_id], "Equipe")}`,
      valor: Number(c.valor_total || 0),
      metodo: classifyMethod(metodoStr),
      data: c.criado_em
    });
  }

  for (const pf of state.pagamentosForn) {
    const refDate = pf.data_pagamento || pf.criado_em;
    if (!isDateInFilterRange(refDate)) continue;
    items.push({
      tipo: "SAIDA",
      categoriaSaida: "FORNECEDORES",
      origem: "Pagamento a Fornecedor",
      descricao: `${fornMap[pf.fornecedor_id]?.nome || "Fornecedor"}${pf.observacao ? ` • ${pf.observacao}` : ""}`,
      valor: Number(pf.valor || 0),
      metodo: classifyMethod(pf.forma_pagamento),
      data: refDate
    });
  }

  for (const pe of state.pagamentosFunc) {
    const refDate = pe.data_pagamento || pe.criado_em;
    if (!isDateInFilterRange(refDate)) continue;
    const metodo = classifyMethod(pe.forma_pagamento);
    if (metodo === "itens") continue;
    items.push({
      tipo: "SAIDA",
      categoriaSaida: "FUNCIONARIOS",
      origem: `Equipe (${pe.tipo_pagamento || "Pagamento"})`,
      descricao: `${getUserDisplayName(userMap[pe.usuario_id], "Funcionário")}${pe.observacao ? ` • ${pe.observacao}` : ""}`,
      valor: Number(pe.valor || 0),
      metodo,
      data: refDate
    });
  }

  items.sort((a, b) => new Date(b.data || 0).getTime() - new Date(a.data || 0).getTime());
  return items;
}

async function registrarEntradaCartaoDireta({ valor, dataRef, observacao }) {
  const d = dataRef || getLocalDateStr();
  const { error } = await safeDbInsert("fechamentos_caixa", {
    data_inicio: d,
    data_fim: d,
    valor_dinheiro: 0,
    valor_cartao: valor,
    valor_pix: 0,
    observacao: observacao?.trim() || "Entrada direta por cartão",
    registrado_por: state.profile.id
  });
  if (error) {
    showToast(`Erro ao registrar entrada por cartão: ${error.message}`, "error");
    return false;
  }
  showToast("Entrada por cartão registrada!", "success");
  await loadAllData();
  return true;
}

function renderCartaoFinanceView(container, allMovs, entCartao, saiCartao, saldoCartao) {
  const valCartaoInp = createMoneyInput({ placeholder: "1.000,00" });
  const dtCartaoInp = el("input", { type: "date", value: getLocalDateStr() });
  const obsCartaoInp = el("input", { type: "text", placeholder: "Observação (ex: Vendas na maquininha)" });

  const btnAddCartao = el("button", {
    type: "button",
    class: "btn btn-success btn-block",
    text: "✓ Lançar Entrada no Cartão",
    onClick: async () => {
      const valor = parseMoneyInput(valCartaoInp.value);
      if (valor <= 0) {
        showToast("Informe um valor maior que zero.", "error");
        return;
      }
      const ok = await registrarEntradaCartaoDireta({
        valor,
        dataRef: dtCartaoInp.value,
        observacao: obsCartaoInp.value
      });
      if (ok) {
        valCartaoInp.value = "";
        obsCartaoInp.value = "";
        renderMain();
      }
    }
  });

  const infoCards = el("div", { class: "stats-grid" }, [
    el("div", { class: "stat-box" }, [
      el("div", { class: "stat-label", text: "Entrada (Cartão)" }),
      el("div", { class: "stat-value", style: "color:var(--success);", text: formatMoney(entCartao) })
    ]),
    el("div", { class: "stat-box" }, [
      el("div", { class: "stat-label", text: "Saída (Cartão)" }),
      el("div", { class: "stat-value", style: "color:var(--danger);", text: formatMoney(saiCartao) })
    ]),
    el("div", { class: "stat-box" }, [
      el("div", { class: "stat-label", text: "Saldo (Entrada − Saída)" }),
      el("div", {
        class: "stat-value",
        style: `color:${saldoCartao >= 0 ? "var(--success)" : "var(--danger)"};`,
        text: formatMoney(saldoCartao)
      })
    ])
  ]);

  const canvasEl = el("canvas", { id: "chart-cartao-pizza", style: "max-height: 290px;" });

  const renderCartaoChart = () => {
    if (typeof window.Chart !== "function") return;
    state.charts.cartaoChart?.destroy?.();
    state.charts.cartaoChart = new window.Chart(canvasEl.getContext("2d"), {
      type: "pie",
      data: {
        labels: ["Entrada no Cartão", "Saída no Cartão", "Saldo Disponível"],
        datasets: [
          {
            data: [Math.max(entCartao, 0), Math.max(saiCartao, 0), Math.max(saldoCartao, 0)],
            backgroundColor: ["#16a34a", "#dc2626", "#2563eb"]
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false
      }
    });
  };

  const cartaoMovs = allMovs.filter((m) => m.metodo === "cartao");
  const movItems = [];
  if (!cartaoMovs.length) {
    movItems.push(el("p", { class: "page-subtitle", text: "Nenhum lançamento em Cartão no período selecionado." }));
  } else {
    for (const mv of cartaoMovs) {
      const isIn = mv.tipo === "ENTRADA";
      movItems.push(
        el("div", { class: "item-row" }, [
          el("div", { class: "item-top" }, [
            el("div", {}, [
              el("strong", { text: mv.origem }),
              el("div", { class: "page-subtitle", text: `${mv.descricao} • ${formatDateTime(mv.data)}` })
            ]),
            el("span", {
              class: `badge ${isIn ? "badge-success" : "badge-danger"}`,
              text: `${isIn ? "+" : "-"} ${formatMoney(mv.valor)}`
            })
          ])
        ])
      );
    }
  }

  container.append(
    infoCards,
    createAdminAccordion({
      key: "adm-fin-cartao-add",
      title: "➕ Adicionar Entrada por Cartão",
      subtitle: "Registrar vendas diretas recebidas na maquininha",
      children: [
        el("div", { class: "grid-2" }, [
          formField("Valor de Entrada (R$)", valCartaoInp, { required: true }),
          formField("Data", dtCartaoInp)
        ]),
        formField("Observação", obsCartaoInp),
        btnAddCartao
      ]
    }),
    createAdminAccordion({
      key: "adm-fin-cartao-chart",
      title: "🥧 Gráfico em Pizza — Cartão (Entrada, Saída e Saldo)",
      subtitle: "Visualização proporcional das movimentações no cartão",
      onToggle: (open) => {
        if (open) renderCartaoChart();
      },
      children: [canvasEl]
    }),
    createAdminAccordion({
      key: "adm-fin-cartao-extrato",
      title: "💳 Extrato em Cartão",
      subtitle: "Entradas e saídas filtradas pelo período",
      badgeText: `${cartaoMovs.length} lançamento(s)`,
      badgeClass: "badge-info",
      children: movItems
    })
  );

  if (state.adminOpenPanels["adm-fin-cartao-chart"]) {
    renderCartaoChart();
  }
}

function renderAdminDividasSection(container) {
  const { dividaDiasAntes } = state.alertPrefs;

  const titInp = el("input", { type: "text", placeholder: "Ex: IPVA Moto, IPTU Loja, 13º Funcionário, Fatura Cartão" });
  const valTotInp = createMoneyInput({ placeholder: "0,00" });
  const valPagoInp = createMoneyInput({ value: 0, placeholder: "0,00" });
  const dtVencInp = el("input", { type: "date", value: getLocalDateStr() });
  const recSel = el("select", {}, [
    el("option", { value: "UNICA", text: "Única (Não se repete)" }),
    el("option", { value: "SEMANAL", text: "Semanal" }),
    el("option", { value: "QUINZENAL", text: "Quinzenal" }),
    el("option", { value: "MENSAL", text: "Mensal" }),
    el("option", { value: "ANUAL", text: "Anual" })
  ]);
  const statusSel = el("select", {}, [
    el("option", { value: "NAO_PAGO", text: "Não Pago" }),
    el("option", { value: "PARCIAL", text: "Pagamento Parcial" }),
    el("option", { value: "PAGO", text: "Pago" })
  ]);
  const obsInp = el("input", { type: "text", placeholder: "Observação (opcional)" });

  const btnSalvarDivida = el("button", {
    type: "button",
    class: "btn btn-primary btn-block",
    text: "+ Salvar Dívida / Obrigação",
    onClick: async () => {
      const titulo = titInp.value.trim();
      const valorTotal = parseMoneyInput(valTotInp.value);
      const valorPago = parseMoneyInput(valPagoInp.value);
      if (!titulo || valorTotal <= 0) {
        showToast("Informe o título e o valor total da dívida.", "error");
        return;
      }

      let st = statusSel.value;
      if (valorPago >= valorTotal) st = "PAGO";
      else if (valorPago > 0 && st === "NAO_PAGO") st = "PARCIAL";

      const { error } = await safeDbInsert("dividas_admin", {
        titulo,
        valor_total: valorTotal,
        valor_pago: valorPago,
        data_vencimento: dtVencInp.value || getLocalDateStr(),
        recorrencia: recSel.value,
        status: st,
        observacao: obsInp.value.trim() || null,
        criado_por: state.profile.id
      });

      if (error) {
        showToast(`Erro ao salvar dívida: ${error.message}`, "error");
        return;
      }

      titInp.value = "";
      valTotInp.value = "";
      valPagoInp.value = "";
      obsInp.value = "";
      showToast("Dívida cadastrada!", "success");
      await loadAllData();
      renderMain();
    }
  });

  container.append(
    createAdminAccordion({
      key: "adm-fin-divida-nova",
      title: "📌 Cadastrar Dívida / Obrigação",
      subtitle: `Alerta configurado para ${dividaDiasAntes} dia(s) antes do vencimento`,
      children: [
        el("div", { class: "grid-3" }, [
          formField("Descrição da Dívida", titInp, { required: true }),
          formField("Valor Total (R$)", valTotInp, { required: true }),
          formField("Já Pago (R$)", valPagoInp)
        ]),
        el("div", { class: "grid-3" }, [
          formField("Data de Pagamento", dtVencInp, { required: true }),
          formField("Frequência", recSel),
          formField("Status", statusSel)
        ]),
        formField("Observação", obsInp),
        btnSalvarDivida
      ]
    })
  );

  const listItems = [];
  if (!state.dividasAdmin.length) {
    listItems.push(el("p", { class: "page-subtitle", text: "Nenhuma dívida cadastrada ainda." }));
  } else {
    for (const d of state.dividasAdmin) {
      const tot = Number(d.valor_total || 0);
      const pago = Number(d.valor_pago || 0);
      const restante = Math.max(tot - pago, 0);
      const dias = daysUntilDate(d.data_vencimento);
      const alertaPrazo = d.status !== "PAGO" && dias !== null && dias <= dividaDiasAntes;
      const badgeClass = d.status === "PAGO" ? "badge-success" : d.status === "PARCIAL" ? "badge-warning" : "badge-danger";
      const statusLabel = d.status === "PAGO" ? "Pago" : d.status === "PARCIAL" ? "Pagamento Parcial" : "Não Pago";

      const btnAbaterDiv = el("button", {
        type: "button",
        class: "btn btn-success btn-sm",
        text: "Registrar Pagamento",
        onClick: () => {
          openModal(`Pagar Dívida — ${d.titulo}`, (body) => {
            const pInp = createMoneyInput({ value: restante, placeholder: "0,00" });
            const btnOk = el("button", {
              type: "button",
              class: "btn btn-success btn-block",
              text: "Confirmar",
              onClick: async () => {
                const add = parseMoneyInput(pInp.value);
                if (add <= 0) return;
                const novoPago = pago + add;
                const novoStatus = novoPago >= tot ? "PAGO" : "PARCIAL";
                await safeDbUpdate(
                  "dividas_admin",
                  { valor_pago: novoPago, status: novoStatus },
                  "id",
                  d.id
                );

                if (novoStatus === "PAGO" && d.recorrencia && d.recorrencia !== "UNICA") {
                  const base = new Date(`${String(d.data_vencimento).slice(0, 10)}T12:00:00`);
                  if (d.recorrencia === "MENSAL") base.setMonth(base.getMonth() + 1);
                  else if (d.recorrencia === "QUINZENAL") base.setDate(base.getDate() + 14);
                  else if (d.recorrencia === "SEMANAL") base.setDate(base.getDate() + 7);
                  else if (d.recorrencia === "ANUAL") base.setFullYear(base.getFullYear() + 1);

                  await safeDbInsert("dividas_admin", {
                    titulo: d.titulo,
                    valor_total: tot,
                    valor_pago: 0,
                    data_vencimento: getLocalDateStr(base),
                    recorrencia: d.recorrencia,
                    status: "NAO_PAGO",
                    observacao: d.observacao,
                    criado_por: state.profile.id
                  });
                }

                closeModal();
                showToast("Pagamento da dívida atualizado!", "success");
                await loadAllData();
                renderMain();
              }
            });
            body.append(formField(`Valor a pagar (Restante: ${formatMoney(restante)})`, pInp, { required: true }), btnOk);
          });
        }
      });

      const btnDelDiv = el("button", {
        type: "button",
        class: "btn btn-danger btn-sm",
        text: "Excluir",
        onClick: async () => {
          await supabase.from("dividas_admin").delete().eq("id", d.id);
          await loadAllData();
          renderMain();
        }
      });

      const statusDetalheTxt = d.status === "PARCIAL"
        ? `Status: Pagamento Parcial (Pago: ${formatMoney(pago)} • Resta: ${formatMoney(restante)})`
        : `Status: ${statusLabel}${d.status !== "PAGO" ? ` • Resta: ${formatMoney(restante)}` : ""}`;

      listItems.push(
        el("div", { class: `item-row ${d.status !== "PAGO" ? "alert-low" : ""}` }, [
          el("div", { class: "item-top" }, [
            el("div", {}, [
              el("strong", { text: `${d.titulo} • Valor Total: ${formatMoney(tot)} • ${statusDetalheTxt}` }),
              el("div", {
                class: "page-subtitle",
                text: `Vencimento: ${formatDateBR(d.data_vencimento)} • Frequência: ${d.recorrencia}`
              })
            ]),
            el("div", { style: "display:flex; gap:0.35rem; align-items:center; flex-wrap:wrap;" }, [
              alertaPrazo ? el("span", { class: "badge badge-warning", text: dias <= 0 ? "Vence hoje/atrasado!" : `Vence em ${dias}d` }) : null,
              el("span", {
                class: `badge ${badgeClass}`,
                text: d.status === "PARCIAL" ? `Parcial • Pago: ${formatMoney(pago)}` : statusLabel
              }),
              d.status !== "PAGO" ? btnAbaterDiv : null,
              btnDelDiv
            ])
          ])
        ])
      );
    }
  }

  const emAbertoCount = state.dividasAdmin.filter((d) => d.status !== "PAGO").length;
  container.append(
    createAdminAccordion({
      key: "adm-fin-dividas-lista",
      title: "📋 Dívidas e Obrigações Cadastradas",
      subtitle: "Gerenciar pagamentos parciais, quitações e recorrências",
      badgeText: `${emAbertoCount} em aberto`,
      badgeClass: emAbertoCount ? "badge-danger" : "badge-success",
      children: listItems
    })
  );
}

function renderAdminFinanceiro(container) {
  const allMovs = getAllMoneyMovements();

  const sumBy = (metodo, tipo) =>
    allMovs.filter((m) => m.metodo === metodo && m.tipo === tipo).reduce((acc, m) => acc + m.valor, 0);

  const entCartao = sumBy("cartao", "ENTRADA");
  const saiCartao = sumBy("cartao", "SAIDA");
  const saldoCartao = entCartao - saiCartao;

  const entPix = sumBy("pix", "ENTRADA");
  const saiPix = sumBy("pix", "SAIDA");
  const saldoPix = entPix - saiPix;

  const entDinheiro = sumBy("dinheiro", "ENTRADA");
  const saiDinheiro = sumBy("dinheiro", "SAIDA");
  const saldoDinheiro = entDinheiro - saiDinheiro;

  const totalEntradas = entCartao + entPix + entDinheiro;
  const totalSaidas = saiCartao + saiPix + saiDinheiro;

  const saidaFuncionarios = allMovs
    .filter((m) => m.tipo === "SAIDA" && m.categoriaSaida === "FUNCIONARIOS")
    .reduce((acc, m) => acc + m.valor, 0);
  const saidaFornecedores = allMovs
    .filter((m) => m.tipo === "SAIDA" && m.categoriaSaida === "FORNECEDORES")
    .reduce((acc, m) => acc + m.valor, 0);
  const saidaMercado = allMovs
    .filter((m) => m.tipo === "SAIDA" && m.categoriaSaida === "MERCADO")
    .reduce((acc, m) => acc + m.valor, 0);

  const totalDividaForn = state.fornecedores
    .filter((f) => f.ativo !== false)
    .reduce((acc, f) => acc + Number(f.saldo_devedor || 0), 0);

  const totalDividasGeraisAbertas = state.dividasAdmin
    .filter((d) => d.status !== "PAGO")
    .reduce((acc, d) => acc + Math.max(Number(d.valor_total || 0) - Number(d.valor_pago || 0), 0), 0);

  container.append(
    el("div", { class: "page-header" }, [
      el("div", {}, [
        el("h2", { class: "page-title", text: "💰 Financeiro, Caixa, Gráficos & Dívidas" }),
        el("p", { class: "page-subtitle", text: "Clique nas seções abaixo para abrir filtros, gráficos, lançamentos e extratos" })
      ])
    ])
  );

  const fIniInp = el("input", {
    type: "date",
    value: state.filters.finDataIni,
    onChange: (e) => {
      state.filters.finDataIni = e.target.value;
      renderMain();
    }
  });
  const fFimInp = el("input", {
    type: "date",
    value: state.filters.finDataFim,
    onChange: (e) => {
      state.filters.finDataFim = e.target.value;
      renderMain();
    }
  });
  const btnHoje = el("button", {
    type: "button",
    class: "btn btn-outline btn-sm",
    text: "Hoje",
    onClick: () => {
      const h = getLocalDateStr();
      state.filters.finDataIni = h;
      state.filters.finDataFim = h;
      renderMain();
    }
  });
  const btnMesAtual = el("button", {
    type: "button",
    class: "btn btn-outline btn-sm",
    text: "Este Mês",
    onClick: () => {
      const now = new Date();
      const ini = getLocalDateStr(new Date(now.getFullYear(), now.getMonth(), 1));
      const fim = getLocalDateStr(new Date(now.getFullYear(), now.getMonth() + 1, 0));
      state.filters.finDataIni = ini;
      state.filters.finDataFim = fim;
      renderMain();
    }
  });
  const btnLimparPeriodo = el("button", {
    type: "button",
    class: "btn btn-outline btn-sm",
    text: "Todo o Período",
    onClick: () => {
      state.filters.finDataIni = "";
      state.filters.finDataFim = "";
      renderMain();
    }
  });

  const periodoBadge = state.filters.finDataIni || state.filters.finDataFim
    ? `${state.filters.finDataIni ? formatDateBR(state.filters.finDataIni) : "..."} até ${state.filters.finDataFim ? formatDateBR(state.filters.finDataFim) : "..."}`
    : "Todo o Período";

  container.append(
    createAdminAccordion({
      key: "adm-fin-periodo",
      title: "📅 Filtrar por Data ou Período Específico",
      subtitle: "Selecione datas personalizadas ou atalhos rápidos",
      badgeText: periodoBadge,
      badgeClass: "badge-info",
      children: [
        el("div", { class: "grid-2" }, [
          formField("Data Inicial", fIniInp),
          formField("Data Final", fFimInp)
        ]),
        el("div", { style: "display:flex; gap:0.45rem; flex-wrap:wrap;" }, [btnHoje, btnMesAtual, btnLimparPeriodo])
      ]
    })
  );

  const moneyTabs = [
    { id: "resumo", label: "📊 Resumo & Gráficos" },
    { id: "caixa", label: "🧾 Fechamento de Caixa" },
    { id: "dinheiro", label: `💵 Dinheiro (${formatMoney(saldoDinheiro)})` },
    { id: "cartao", label: `💳 Cartão (${formatMoney(saldoCartao)})` },
    { id: "pix", label: `⚡ PIX (${formatMoney(saldoPix)})` },
    { id: "dividas", label: `📌 Dívidas (${formatMoney(totalDividasGeraisAbertas)})` }
  ];

  const subNav = el("div", { style: "display:flex; gap:0.45rem; flex-wrap:wrap; margin-bottom:1rem;" });
  for (const mt of moneyTabs) {
    subNav.append(
      el("button", {
        type: "button",
        class: `btn btn-sm ${state.financeSubTab === mt.id ? "btn-primary" : "btn-outline"}`,
        text: mt.label,
        onClick: () => {
          state.financeSubTab = mt.id;
          renderMain();
        }
      })
    );
  }
  container.append(subNav);

  if (state.financeSubTab === "caixa") {
    const hoje = getLocalDateStr();
    const dtIni = el("input", { type: "date", value: hoje });
    const dtFim = el("input", { type: "date", value: hoje });
    const inDinheiro = createMoneyInput({ placeholder: "0,00" });
    const inCartao = createMoneyInput({ placeholder: "0,00" });
    const inPix = createMoneyInput({ placeholder: "0,00" });
    const inObs = el("input", { type: "text", placeholder: "Observação (ex: Movimento sexta-feira)" });

    const btnSalvarCaixa = el("button", {
      type: "button",
      class: "btn btn-success btn-block",
      text: "✓ Registrar Fechamento de Caixa",
      onClick: async () => {
        const vDin = parseMoneyInput(inDinheiro.value);
        const vCar = parseMoneyInput(inCartao.value);
        const vPix = parseMoneyInput(inPix.value);

        if (vDin + vCar + vPix <= 0) {
          showToast("Informe pelo menos um valor maior que zero (Dinheiro, Cartão ou PIX).", "error");
          return;
        }

        const { error } = await safeDbInsert("fechamentos_caixa", {
          data_inicio: dtIni.value || hoje,
          data_fim: dtFim.value || dtIni.value || hoje,
          valor_dinheiro: vDin,
          valor_cartao: vCar,
          valor_pix: vPix,
          observacao: inObs.value.trim() || null,
          registrado_por: state.profile.id
        });

        if (error) {
          showToast(`Erro ao salvar fechamento: ${error.message}`, "error");
          return;
        }

        inDinheiro.value = "";
        inCartao.value = "";
        inPix.value = "";
        inObs.value = "";
        showToast("Fechamento de caixa registrado!", "success");
        await loadAllData();
        renderMain();
      }
    });

    const canvasCaixa = el("canvas", { id: "chart-caixa-meios", style: "max-height:260px;" });
    const renderCaixaChart = () => {
      if (typeof window.Chart !== "function") return;
      state.charts.caixaMeios?.destroy?.();
      state.charts.caixaMeios = new window.Chart(canvasCaixa.getContext("2d"), {
        type: "bar",
        data: {
          labels: ["Dinheiro", "Cartão", "PIX"],
          datasets: [
            {
              label: "Entradas (R$)",
              data: [entDinheiro, entCartao, entPix],
              backgroundColor: ["#16a34a", "#2563eb", "#f59e0b"]
            }
          ]
        },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } }
      });
    };

    const fcFiltrados = state.fechamentosCaixa.filter((fc) => isDateInFilterRange(fc.data_fim || fc.data_inicio));
    const histItems = [];
    if (!fcFiltrados.length) {
      histItems.push(el("p", { class: "page-subtitle", text: "Nenhum fechamento no período." }));
    } else {
      for (const fc of fcFiltrados) {
        const totalDia = Number(fc.valor_dinheiro || 0) + Number(fc.valor_cartao || 0) + Number(fc.valor_pix || 0);
        const periodo = fc.data_inicio === fc.data_fim
          ? formatDateBR(fc.data_inicio)
          : `${formatDateBR(fc.data_inicio)} até ${formatDateBR(fc.data_fim)}`;

        histItems.push(
          el("div", { class: "item-row" }, [
            el("div", { class: "item-top" }, [
              el("div", {}, [
                el("strong", { text: `Período: ${periodo}` }),
                el("div", {
                  class: "page-subtitle",
                  text: `Dinheiro: ${formatMoney(fc.valor_dinheiro)} • Cartão: ${formatMoney(fc.valor_cartao)} • PIX: ${formatMoney(fc.valor_pix)}${fc.observacao ? ` • ${fc.observacao}` : ""}`
                })
              ]),
              el("span", { class: "badge badge-success", text: `Total: ${formatMoney(totalDia)}` })
            ])
          ])
        );
      }
    }

    container.append(
      createAdminAccordion({
        key: "adm-fin-caixa-novo",
        title: "🧾 Registrar Fechamento de Caixa (Por Dia ou Período)",
        subtitle: "Para um único dia, deixe a Data Inicial e Data Final iguais",
        children: [
          el("div", { class: "grid-2" }, [
            formField("Data Inicial", dtIni),
            formField("Data Final", dtFim)
          ]),
          el("div", { class: "grid-3" }, [
            formField("💵 Entrou em Dinheiro (R$)", inDinheiro),
            formField("💳 Entrou em Cartão (R$)", inCartao),
            formField("⚡ Entrou em PIX (R$)", inPix)
          ]),
          formField("Observação (opcional)", inObs),
          btnSalvarCaixa
        ]
      }),
      createAdminAccordion({
        key: "adm-fin-caixa-chart",
        title: "📊 Gráfico — Entradas por Meio de Pagamento",
        subtitle: "Comparativo visual entre Dinheiro, Cartão e PIX",
        onToggle: (open) => {
          if (open) renderCaixaChart();
        },
        children: [canvasCaixa]
      }),
      createAdminAccordion({
        key: "adm-fin-caixa-hist",
        title: "📅 Fechamentos de Caixa Registrados",
        subtitle: "Histórico de fechamentos no período selecionado",
        badgeText: `${fcFiltrados.length} registro(s)`,
        badgeClass: "badge-success",
        children: histItems
      })
    );

    if (state.adminOpenPanels["adm-fin-caixa-chart"]) {
      renderCaixaChart();
    }
  } else if (state.financeSubTab === "resumo") {
    container.append(
      el("div", { class: "stats-grid" }, [
        el("div", { class: "stat-box" }, [el("div", { class: "stat-label", text: "Quanto Entrou" }), el("div", { class: "stat-value", style: "color:var(--success);", text: formatMoney(totalEntradas) })]),
        el("div", { class: "stat-box" }, [el("div", { class: "stat-label", text: "Total de Saídas" }), el("div", { class: "stat-value", style: "color:var(--danger);", text: formatMoney(totalSaidas) })]),
        el("div", { class: "stat-box" }, [el("div", { class: "stat-label", text: "Saldo em Dinheiro" }), el("div", { class: "stat-value", text: formatMoney(saldoDinheiro) })]),
        el("div", { class: "stat-box" }, [el("div", { class: "stat-label", text: "Saldo em Cartão" }), el("div", { class: "stat-value", text: formatMoney(saldoCartao) })]),
        el("div", { class: "stat-box" }, [el("div", { class: "stat-label", text: "Saldo em PIX" }), el("div", { class: "stat-value", text: formatMoney(saldoPix) })]),
        el("div", { class: "stat-box" }, [el("div", { class: "stat-label", text: "Dívidas em Aberto" }), el("div", { class: "stat-value", style: "color:var(--danger);", text: formatMoney(totalDividasGeraisAbertas + totalDividaForn) })])
      ])
    );

    const canvasFluxo = el("canvas", { id: "chart-resumo-fluxo", style: "max-height:260px;" });
    const canvasSaidas = el("canvas", { id: "chart-resumo-saidas", style: "max-height:260px;" });

    const renderResumoCharts = () => {
      if (typeof window.Chart !== "function") return;
      state.charts.resumoFluxo?.destroy?.();
      state.charts.resumoFluxo = new window.Chart(canvasFluxo.getContext("2d"), {
        type: "bar",
        data: {
          labels: ["Entradas", "Saídas", "Saldo Líquido"],
          datasets: [
            {
              label: "Valor (R$)",
              data: [totalEntradas, totalSaidas, totalEntradas - totalSaidas],
              backgroundColor: ["#16a34a", "#dc2626", "#2563eb"]
            }
          ]
        },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } }
      });

      state.charts.resumoSaidas?.destroy?.();
      state.charts.resumoSaidas = new window.Chart(canvasSaidas.getContext("2d"), {
        type: "doughnut",
        data: {
          labels: ["Compras em Mercado", "Fornecedores", "Equipe / Salários"],
          datasets: [
            {
              data: [saidaMercado, saidaFornecedores, saidaFuncionarios],
              backgroundColor: ["#2563eb", "#f59e0b", "#dc2626"]
            }
          ]
        },
        options: { responsive: true, maintainAspectRatio: false }
      });
    };

    container.append(
      createAdminAccordion({
        key: "adm-fin-resumo-fluxo",
        title: "📊 Gráfico — Entradas vs. Saídas",
        subtitle: "Comparativo de entradas, saídas e saldo líquido no período",
        onToggle: (open) => {
          if (open) renderResumoCharts();
        },
        children: [canvasFluxo]
      }),
      createAdminAccordion({
        key: "adm-fin-resumo-saidas",
        title: "🥧 Gráfico — Onde Foi o Dinheiro (Saídas)",
        subtitle: "Distribuição das saídas entre mercado, fornecedores e equipe",
        onToggle: (open) => {
          if (open) renderResumoCharts();
        },
        children: [canvasSaidas]
      })
    );

    if (state.adminOpenPanels["adm-fin-resumo-fluxo"] || state.adminOpenPanels["adm-fin-resumo-saidas"]) {
      renderResumoCharts();
    }

    const movItems = [];
    if (!allMovs.length) {
      movItems.push(el("p", { class: "page-subtitle", text: "Nenhuma movimentação financeira registrada no período." }));
    } else {
      for (const mv of allMovs.slice(0, 30)) {
        const isIn = mv.tipo === "ENTRADA";
        movItems.push(
          el("div", { class: "item-row" }, [
            el("div", { class: "item-top" }, [
              el("div", {}, [
                el("strong", { text: mv.origem }),
                el("div", { class: "page-subtitle", text: `${mv.descricao} • ${formatDateTime(mv.data)} • Via ${mv.metodo.toUpperCase()}` })
              ]),
              el("span", {
                class: `badge ${isIn ? "badge-success" : "badge-danger"}`,
                text: `${isIn ? "+" : "-"} ${formatMoney(mv.valor)}`
              })
            ])
          ])
        );
      }
    }

    container.append(
      createAdminAccordion({
        key: "adm-fin-resumo-extrato",
        title: "🧾 Últimas Movimentações (Entradas e Saídas)",
        subtitle: "Lançamentos financeiros recentes no período selecionado",
        badgeText: `${allMovs.length} registro(s)`,
        badgeClass: "badge-info",
        children: movItems
      })
    );
  } else if (state.financeSubTab === "cartao") {
    renderCartaoFinanceView(container, allMovs, entCartao, saiCartao, saldoCartao);
  } else if (state.financeSubTab === "dinheiro" || state.financeSubTab === "pix") {
    const isPix = state.financeSubTab === "pix";
    const ent = isPix ? entPix : entDinheiro;
    const sai = isPix ? saiPix : saiDinheiro;
    const sld = isPix ? saldoPix : saldoDinheiro;
    const filtered = allMovs.filter((m) => m.metodo === (isPix ? "pix" : "dinheiro"));

    const statsCard = el("div", { class: "stats-grid" }, [
      el("div", { class: "stat-box" }, [el("div", { class: "stat-label", text: `Entrada (${isPix ? "PIX" : "Dinheiro"})` }), el("div", { class: "stat-value", style: "color:var(--success);", text: formatMoney(ent) })]),
      el("div", { class: "stat-box" }, [el("div", { class: "stat-label", text: `Saída (${isPix ? "PIX" : "Dinheiro"})` }), el("div", { class: "stat-value", style: "color:var(--danger);", text: formatMoney(sai) })]),
      el("div", { class: "stat-box" }, [el("div", { class: "stat-label", text: "Saldo" }), el("div", { class: "stat-value", style: `color:${sld >= 0 ? "var(--success)" : "var(--danger)"};`, text: formatMoney(sld) })])
    ]);

    const movItems = [];
    if (!filtered.length) {
      movItems.push(el("p", { class: "page-subtitle", text: `Nenhum lançamento em ${isPix ? "PIX" : "Dinheiro"} no período.` }));
    } else {
      for (const mv of filtered) {
        const isIn = mv.tipo === "ENTRADA";
        movItems.push(
          el("div", { class: "item-row" }, [
            el("div", { class: "item-top" }, [
              el("div", {}, [
                el("strong", { text: mv.origem }),
                el("div", { class: "page-subtitle", text: `${mv.descricao} • ${formatDateTime(mv.data)}` })
              ]),
              el("span", {
                class: `badge ${isIn ? "badge-success" : "badge-danger"}`,
                text: `${isIn ? "+" : "-"} ${formatMoney(mv.valor)}`
              })
            ])
          ])
        );
      }
    }

    container.append(
      statsCard,
      createAdminAccordion({
        key: `adm-fin-extrato-${state.financeSubTab}`,
        title: `📋 Extrato em ${isPix ? "PIX" : "Dinheiro"}`,
        subtitle: "Entradas e saídas filtradas pelo período",
        badgeText: `${filtered.length} lançamento(s)`,
        badgeClass: "badge-info",
        children: movItems
      })
    );
  } else if (state.financeSubTab === "dividas") {
    renderAdminDividasSection(container);
  }
}

// ==================== ABA ADMIN: CONFIGURAÇÕES & CADASTROS ====================
function renderAdminConfig(container) {
  container.append(
    el("div", { class: "page-header" }, [
      el("div", {}, [
        el("h2", { class: "page-title", text: "⚙️ Configurações e Cadastros" }),
        el("p", { class: "page-subtitle", text: "Clique em cada seção para configurar alertas, usuários, formas de pagamento ou conferência" })
      ])
    ])
  );

  // 1. Prazos de Alerta
  const fornDiasInp = el("input", { type: "number", min: "0", max: "60", value: String(state.alertPrefs.fornecedorDiasAntes) });
  const divDiasInp = el("input", { type: "number", min: "0", max: "60", value: String(state.alertPrefs.dividaDiasAntes) });

  const btnSaveAlerts = el("button", {
    type: "button",
    class: "btn btn-primary btn-block",
    text: "✓ Salvar Prazos de Alerta",
    onClick: () => {
      saveAlertPrefs({
        fornecedorDiasAntes: Number(fornDiasInp.value ?? 3),
        dividaDiasAntes: Number(divDiasInp.value ?? 3)
      });
      state.alertPrefs = getAlertPrefs();
      showToast("Prazos de alerta atualizados!", "success");
      renderMain();
    }
  });

  container.append(
    createAdminAccordion({
      key: "adm-cfg-alertas",
      title: "⏰ Prazos de Alerta (Fornecedores e Dívidas)",
      subtitle: "Defina quantos dias antes do vencimento o sistema deve avisar no Início",
      badgeText: `Forn: ${state.alertPrefs.fornecedorDiasAntes}d • Dív: ${state.alertPrefs.dividaDiasAntes}d`,
      badgeClass: "badge-info",
      children: [
        el("div", { class: "grid-2" }, [
          formField("Avisar Fornecedores (dias antes)", fornDiasInp),
          formField("Avisar Dívidas (dias antes)", divDiasInp)
        ]),
        btnSaveAlerts
      ]
    })
  );

  // 2. Criar Novo Usuário
  const uNome = el("input", { type: "text", placeholder: "Nome completo" });
  const uLogin = el("input", { type: "text", placeholder: "ex: joao ou comprador1" });
  const uSenha = el("input", { type: "password", placeholder: "Senha inicial (mín. 6 caracteres)" });
  const uWpp = el("input", { type: "tel", placeholder: "Ex: 73999999999" });
  const uRole = el("select", {}, [
    el("option", { value: "funcionario", text: "Funcionário" }),
    el("option", { value: "comprador", text: "Comprador" }),
    el("option", { value: "admin", text: "Administrador" })
  ]);
  const uFormaSal = el("select", {}, [
    el("option", { value: "SALARIO_MINIMO", text: "Salário Mínimo" }),
    el("option", { value: "QUINZENAL", text: "Quinzenal" }),
    el("option", { value: "DIARIA", text: "Diária" }),
    el("option", { value: "MENSAL_FIXO", text: "Mensal Fixo" })
  ]);
  const uValBase = createMoneyInput({ placeholder: "0,00" });
  const uRecFields = buildRecorrenciaFields("new-user", {}, { allowDiaria: true });

  const uFazMassaId = nextFieldId("new-faz-massa");
  const uFazMassaChk = el("input", {
    id: uFazMassaId,
    type: "checkbox",
    style: "width:20px; height:20px; accent-color: var(--primary);"
  });
  const uValorMassaInp = createMoneyInput({ value: 25, placeholder: "25,00" });
  const uValorMassaWrap = formField("Valor por massa feita (R$)", uValorMassaInp, {
    helpText: "Pago à parte, sem necessidade de ponto para a massa"
  });
  uValorMassaWrap.classList.add("hidden");
  uFazMassaChk.addEventListener("change", () => {
    uValorMassaWrap.classList.toggle("hidden", !uFazMassaChk.checked);
  });

  const btnCreateUser = el("button", {
    type: "button",
    class: "btn btn-success btn-block",
    text: "+ Criar Usuário",
    onClick: async () => {
      const loginClean = uLogin.value.trim().toLowerCase().replace(/[^a-z0-9._-]/g, "");
      const nomeClean = uNome.value.trim();
      const senhaClean = uSenha.value;
      if (!nomeClean || !loginClean || senhaClean.length < 6) {
        showToast("Preencha nome, login e senha (mínimo 6 caracteres).", "error");
        return;
      }

      const email = `${loginClean}${INTERNAL_EMAIL_DOMAIN}`;
      const { data: signData, error: signErr } = await adminProvisionClient.auth.signUp({
        email,
        password: senhaClean
      });

      if (signErr || !signData?.user?.id) {
        showToast(`Erro ao criar conta de acesso: ${signErr?.message || "tente novamente"}`, "error");
        return;
      }

      const recData = uRecFields.getValues();
      const fazMassa = uFazMassaChk.checked;
      const valorMassa = fazMassa ? parseMoneyInput(uValorMassaInp.value) : 0;

      const { error: profErr } = await safeDbInsert("usuarios", {
        id: signData.user.id,
        username: loginClean,
        nome_completo: nomeClean,
        perfil: uRole.value,
        telefone_wpp: normalizePhoneBR(uWpp.value) || null,
        forma_pagamento_salario: uFormaSal.value,
        valor_base_pagamento: parseMoneyInput(uValBase.value),
        faz_massa: fazMassa,
        valor_por_massa: valorMassa,
        ...recData,
        ativo: true
      });

      if (profErr) {
        showToast(`Conta criada, mas houve erro ao salvar perfil: ${profErr.message}`, "error");
        return;
      }

      uNome.value = "";
      uLogin.value = "";
      uSenha.value = "";
      uWpp.value = "";
      uValBase.value = "";
      uFazMassaChk.checked = false;
      uValorMassaWrap.classList.add("hidden");
      showToast(`Usuário "${nomeClean}" (${loginClean}) criado com sucesso!`, "success");
      await loadAllData();
      renderMain();
    }
  });

  container.append(
    createAdminAccordion({
      key: "adm-cfg-novo-usuario",
      title: "👤 Cadastrar Novo Usuário (Funcionário / Comprador / Admin)",
      subtitle: "Criar acesso com login, senha, salário, massa terceirizada e recorrência",
      children: [
        el("div", { class: "grid-2" }, [
          formField("Nome completo", uNome, { required: true }),
          formField("Login de acesso", uLogin, { required: true, helpText: "Ex: carlos -> entra com carlos e senha" })
        ]),
        el("div", { class: "grid-3" }, [
          formField("Senha inicial", uSenha, { required: true }),
          formField("Perfil", uRole),
          formField("WhatsApp", uWpp)
        ]),
        el("div", { class: "grid-2" }, [
          formField("Forma de pagamento (Salário)", uFormaSal),
          formField("Valor base salário (R$)", uValBase)
        ]),
        el("div", { class: "item-row", style: "margin-bottom:0.75rem;" }, [
          el("label", {
            for: uFazMassaId,
            style: "display:flex; align-items:center; gap:0.55rem; margin:0; cursor:pointer; font-weight:700;"
          }, [uFazMassaChk, "🫓 Faz massa terceirizada? (pago à parte por massa)"]),
          uValorMassaWrap
        ]),
        uRecFields.wrapper,
        btnCreateUser
      ]
    })
  );

  // 3. Usuários Cadastrados
  const usersItems = state.usuarios.map((u) => {
    const isAtivo = u.ativo !== false;
    return el("div", { class: "item-row" }, [
      el("div", { class: "item-top" }, [
        el("div", {}, [
          el("strong", { text: `${getUserDisplayName(u)} (${u.username || "sem login"})` }),
          el("div", {
            class: "page-subtitle",
            text: `Perfil: ${u.perfil} • ${formatRecorrenciaLabel(u)}${u.faz_massa ? ` • 🫓 Massa (${formatMoney(u.valor_por_massa || 0)}/un)` : ""}${u.telefone_wpp ? ` • WPP: ${u.telefone_wpp}` : ""}`
          })
        ]),
        el("div", { style: "display:flex; gap:0.4rem; align-items:center; flex-wrap:wrap;" }, [
          el("span", { class: `badge ${isAtivo ? "badge-success" : "badge-danger"}`, text: isAtivo ? "Ativo" : "Inativo" }),
          el("button", {
            type: "button",
            class: "btn btn-outline btn-sm",
            text: "✏️ Editar",
            onClick: () => abrirModalEditarUsuario(u)
          }),
          u.id !== state.profile.id
            ? el("button", {
                type: "button",
                class: `btn btn-sm ${isAtivo ? "btn-danger" : "btn-success"}`,
                text: isAtivo ? "Desativar" : "Ativar",
                onClick: async () => {
                  await safeDbUpdate("usuarios", { ativo: !isAtivo }, "id", u.id);
                  showToast(isAtivo ? "Usuário desativado." : "Usuário ativado.", "success");
                  await loadAllData();
                  renderMain();
                }
              })
            : null
        ])
      ])
    ]);
  });

  container.append(
    createAdminAccordion({
      key: "adm-cfg-usuarios-lista",
      title: "👥 Usuários Cadastrados",
      subtitle: "Editar dados, ativar ou desativar contas da equipe",
      badgeText: `${state.usuarios.length} usuário(s)`,
      badgeClass: "badge-info",
      children: usersItems
    })
  );

  // 4. Formas de Pagamento
  const fpNome = el("input", { type: "text", placeholder: "Ex: PIX, Dinheiro, Cartão Crédito, Cartão Débito" });
  const btnFp = el("button", {
    type: "button",
    class: "btn btn-primary",
    text: "Adicionar Forma",
    onClick: async () => {
      if (!fpNome.value.trim()) return;
      const { error } = await safeDbInsert("formas_pagamento", { nome: fpNome.value.trim(), ativo: true });
      if (error) {
        showToast(`Erro ao adicionar forma: ${error.message}`, "error");
        return;
      }
      fpNome.value = "";
      showToast("Forma de pagamento adicionada!", "success");
      await loadAllData();
      renderMain();
    }
  });

  const fpList = state.formasPagamento.map((f) =>
    el("div", { class: "item-row" }, [
      el("div", { class: "item-top" }, [
        el("strong", { text: f.nome }),
        el("button", {
          type: "button",
          class: "btn btn-danger btn-sm",
          text: "Excluir",
          onClick: async () => {
            await supabase.from("formas_pagamento").delete().eq("id", f.id);
            await loadAllData();
            renderMain();
          }
        })
      ])
    ])
  );

  container.append(
    createAdminAccordion({
      key: "adm-cfg-formas-pgto",
      title: "💳 Formas de Pagamento",
      subtitle: "Cadastrar ou remover formas de pagamento disponíveis",
      badgeText: `${state.formasPagamento.length} forma(s)`,
      badgeClass: "badge-neutral",
      children: [
        el("div", { class: "grid-2", style: "align-items:end;" }, [
          formField("Nome da Forma de Pagamento", fpNome),
          el("div", { class: "form-group" }, [btnFp])
        ]),
        ...fpList
      ]
    })
  );

  // 5. Dias para Considerar Conferência Desatualizada
  const staleInp = el("input", { type: "number", min: "1", max: "90", value: state.staleDays });
  const btnStale = el("button", {
    type: "button",
    class: "btn btn-primary",
    text: "Salvar Regra",
    onClick: () => {
      state.staleDays = Math.max(1, Number(staleInp.value || 7));
      showToast(`Regra atualizada para ${state.staleDays} dias.`, "success");
      renderMain();
    }
  });

  container.append(
    createAdminAccordion({
      key: "adm-cfg-desatualizacao",
      title: "⏳ Dias para Considerar Conferência Desatualizada",
      subtitle: "Define após quantos dias sem conferência o item é marcado como desatualizado",
      badgeText: `${state.staleDays} dia(s)`,
      badgeClass: "badge-warning",
      children: [
        el("div", { class: "grid-2", style: "align-items:end;" }, [
          formField("Dias sem conferência", staleInp),
          el("div", { class: "form-group" }, [btnStale])
        ])
      ]
    })
  );
}

// ==================== BOOT ====================
async function init() {
  applyTheme();
  registerSW();
  const { data: { session } } = await supabase.auth.getSession();
  if (session) {
    await handleAuthenticated(session);
  } else {
    $("#login-screen").classList.remove("hidden");
    $("#app-shell").classList.add("hidden");
  }
}

init();
