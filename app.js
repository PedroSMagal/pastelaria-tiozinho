import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
import { SUPABASE_URL, SUPABASE_ANON_KEY, INTERNAL_EMAIL_DOMAIN } from "./config.js";

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// Cliente secundário sem persistência de sessão para criar novos usuários sem deslogar o Admin
const adminProvisionClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false
  }
});

const state = {
  session: null,
  profile: null,
  activeTab: "inicio",
  adminMarketMode: "low",
  financeSubTab: "resumo", // resumo | caixa | dinheiro | cartao | pix
  staleDays: 7,
  produtos: [],
  fornecedores: [],
  pedidosFornecedor: [],
  necessidades: [],
  locaisCompra: [],
  mensagens: [],
  escalas: [],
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
    fornecedorSearch: ""
  },
  // Carrinho simplificado: { [produtoId]: boolean }
  compraCart: {}
};

const $ = (sel) => document.querySelector(sel);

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
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.textContent = msg;
  container.appendChild(el);
  setTimeout(() => el.remove(), 3800);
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
      actions.style.marginTop = "0.5rem";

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

// ==================== HELPERS DE DOM & DADOS ====================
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

function getSubgrupo(p) {
  return (p.subgrupo && p.subgrupo.trim()) || (p.categoria_nome && p.categoria_nome.trim()) || "Geral";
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

function getAllSubgrupos() {
  const set = new Set(["Geral"]);
  for (const p of state.produtos) {
    if (p.ativo !== false) set.add(getSubgrupo(p));
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b, "pt-BR"));
}

function getFilteredProdutos({ onlyLow = false, forceAlpha = false } = {}) {
  const q = state.filters.search.trim().toLowerCase();
  const sub = state.filters.subgrupo;
  const sort = forceAlpha ? "alfabetica" : state.filters.sort;

  let list = state.produtos.filter((p) => p.ativo !== false);
  if (onlyLow) {
    list = list.filter((p) => isLowStock(p));
  }
  if (q) {
    list = list.filter((p) => (p.nome || "").toLowerCase().includes(q) || getSubgrupo(p).toLowerCase().includes(q));
  }
  if (sub && sub !== "TODOS") {
    list = list.filter((p) => getSubgrupo(p) === sub);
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
  const bar = el("div", { class: "filter-bar" });

  const searchInput = el("input", {
    type: "search",
    placeholder: "🔍 Pesquisar por nome ou subgrupo...",
    value: state.filters.search,
    onInput: (e) => {
      state.filters.search = e.target.value;
      renderMain();
    }
  });

  const subSelect = el("select", {
    onChange: (e) => {
      state.filters.subgrupo = e.target.value;
      renderMain();
    }
  });
  subSelect.append(el("option", { value: "TODOS", text: "Todos os Subgrupos" }));
  for (const s of getAllSubgrupos()) {
    subSelect.append(el("option", { value: s, text: s, selected: state.filters.subgrupo === s }));
  }

  bar.append(searchInput, subSelect);

  if (showSort) {
    if (!state.filters.sort) state.filters.sort = defaultSort;
    const sortSelect = el("select", {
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
    fornecedores,
    pedidosFornecedor,
    necessidades,
    locaisCompra,
    mensagens,
    escalas,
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
    safeSelect("fornecedores", "nome", true),
    safeSelect("pedidos_fornecedor", "criado_em", false),
    safeSelect("necessidades_compra", "atualizado_em", false),
    safeSelect("locais_compra", "frequencia_uso", false),
    safeSelect("mensagens_equipe", "criado_em", false),
    safeSelect("escalas_folga", "data_folga", true),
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
  state.fornecedores = fornecedores;
  state.pedidosFornecedor = pedidosFornecedor;
  state.necessidades = necessidades;
  state.locaisCompra = locaisCompra;
  state.mensagens = mensagens;
  state.escalas = escalas;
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
    .channel("pastelaria-v2-realtime")
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "mensagens_equipe" }, async (payload) => {
      const msg = payload.new;
      const uid = state.profile?.id;
      if (!msg.destinatario_id || msg.destinatario_id === uid) {
        await loadAllData();
        renderNav();
        renderMain();
        triggerDeviceNotification(msg.titulo || "Novo aviso da Pastelaria", msg.conteudo || "");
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
  state.activeTab = "inicio";
  renderNav();
  renderMain();
});

$("#btn-quick-home")?.addEventListener("click", () => {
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

  await loadAllData();
  subscribeRealtime();
  updateNotifyBtn();
  renderNav();
  renderMain();
}

// ==================== NAVEGAÇÃO POR PERFIL ====================
function getTabsForRole() {
  const role = state.profile?.perfil;
  const unread = getUnreadMessagesCount();
  const pendingDeliveries = getPendingDeliveries().length;

  if (role === "funcionario") {
    return [
      { id: "inicio", label: "🏠 Início" },
      { id: "conferir", label: "📋 Conferir Estoque" },
      { id: "produtos", label: "📦 Consultar Produtos" },
      { id: "vales", label: "💸 Vale / Adiantamento" },
      { id: "recebimentos", label: "🚚 Recebimentos", badge: pendingDeliveries || null },
      { id: "mensagens", label: "💬 Mensagens & Folgas", badge: unread || null },
      { id: "historico", label: "🕒 Meu Histórico" }
    ];
  }

  if (role === "comprador") {
    const lowCount = state.produtos.filter((p) => p.ativo !== false && isLowStock(p)).length;
    return [
      { id: "inicio", label: "🏠 Início" },
      { id: "lista_mercado", label: "🛒 Lista de Mercado", badge: lowCount || null },
      { id: "consultar_compra", label: "🔎 Todos os Produtos" },
      { id: "compras_feitas", label: "✅ Compras Feitas" }
    ];
  }

  // Administrador
  const overdueCount = getPendingDeliveries().filter(isOverOneDay).length;
  const lowCount = state.produtos.filter((p) => p.ativo !== false && isLowStock(p)).length;
  return [
    { id: "inicio", label: "🏠 Início", badge: overdueCount || null },
    { id: "compras_mercado", label: "🛒 Compras Mercado", badge: lowCount || null },
    { id: "fornecedores", label: "🏭 Fornecedores", badge: overdueCount || null },
    { id: "funcionarios", label: "👷 Funcionários" },
    { id: "equipe", label: "➕ Cadastrar Equipe" },
    { id: "produtos", label: "📦 Produtos" },
    { id: "financeiro", label: "💰 Financeiro & Caixa" },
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
        onClick: () => {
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

  const role = state.profile?.perfil;
  if (role === "funcionario") {
    if (state.activeTab === "inicio") return renderFuncHub(container);
    if (state.activeTab === "conferir") return renderFuncConferir(container);
    if (state.activeTab === "produtos") return renderFuncProdutos(container);
    if (state.activeTab === "vales") return renderFuncVales(container);
    if (state.activeTab === "recebimentos") return renderRecebimentos(container);
    if (state.activeTab === "mensagens") return renderFuncMensagens(container);
    if (state.activeTab === "historico") return renderFuncHistorico(container);
  }

  if (role === "comprador") {
    if (state.activeTab === "inicio") return renderCompradorHub(container);
    if (state.activeTab === "lista_mercado") return renderCompradorLista(container, { onlyLow: true });
    if (state.activeTab === "consultar_compra") return renderCompradorLista(container, { onlyLow: false });
    if (state.activeTab === "compras_feitas") return renderCompradorHistorico(container);
  }

  // Admin
  if (state.activeTab === "inicio") return renderAdminHub(container);
  if (state.activeTab === "compras_mercado") return renderAdminComprasMercado(container);
  if (state.activeTab === "fornecedores") return renderAdminFornecedores(container);
  if (state.activeTab === "funcionarios") return renderAdminFuncionariosPainel(container);
  if (state.activeTab === "equipe") return renderAdminCadastrarEquipe(container);
  if (state.activeTab === "produtos") return renderAdminProdutos(container);
  if (state.activeTab === "financeiro") return renderAdminFinanceiro(container);
  if (state.activeTab === "cadastros") return renderAdminCadastros(container);

  renderAdminHub(container);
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

  const { error: upErr } = await supabase
    .from("produtos")
    .update({
      quantidade_atual: qtdNum,
      ultima_conferencia_em: nowIso,
      atualizado_em: nowIso
    })
    .eq("id", produto.id);

  if (upErr) {
    showToast(`Erro ao atualizar estoque: ${upErr.message}`, "error");
    return;
  }

  await supabase.from("conferencias").insert({
    produto_id: produto.id,
    usuario_id: state.profile.id,
    quantidade_anterior: anterior,
    quantidade_informada: qtdNum,
    criado_em: nowIso
  });

  await supabase.from("movimentacoes_estoque").insert({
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
      const { error: softErr } = await supabase
        .from("produtos")
        .update({ ativo: false, atualizado_em: new Date().toISOString() })
        .eq("id", produto.id);

      if (softErr) {
        showToast(`Erro ao remover produto: ${softErr.message}`, "error");
        return;
      }
      delete state.compraCart[produto.id];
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

  const meusVales = state.pagamentosFunc.filter(
    (p) => p.usuario_id === state.profile.id && String(p.tipo_pagamento || "").toUpperCase() === "VALE"
  );
  const totalVales = meusVales.reduce((acc, v) => acc + Number(v.valor || 0), 0);

  container.append(
    el("div", { class: "page-header" }, [
      el("div", {}, [
        el("h2", { class: "page-title", text: `Olá, ${getUserDisplayName(state.profile)}!` }),
        el("p", { class: "page-subtitle", text: "Escolha o que você precisa fazer agora" })
      ])
    ])
  );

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
      desc: "Ver saldos e itens com exclamação (!)",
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
      icon: "🕒",
      title: "Meu Histórico",
      desc: "Conferências realizadas por você",
      badge: null,
      tab: "historico"
    }
  ];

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

function renderFuncVales(container) {
  const uid = state.profile.id;
  const meusVales = state.pagamentosFunc.filter(
    (p) => p.usuario_id === uid && String(p.tipo_pagamento || "").toUpperCase() === "VALE"
  );
  const totalVales = meusVales.reduce((acc, v) => acc + Number(v.valor || 0), 0);

  container.append(
    el("div", { class: "page-header" }, [
      el("div", {}, [
        el("h2", { class: "page-title", text: "💸 Vale / Adiantamento" }),
        el("p", { class: "page-subtitle", text: "Registre dinheiro ou itens pegos para abater no pagamento do final do mês" })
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
  const dataInp = el("input", { type: "date", value: new Date().toISOString().slice(0, 10) });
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
      const { error } = await supabase.from("pagamentos_funcionarios").insert({
        usuario_id: uid,
        tipo_pagamento: "VALE",
        forma_pagamento: tipoVale,
        valor,
        data_pagamento: dataInp.value || new Date().toISOString().slice(0, 10),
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
      el("div", { class: "form-group" }, [el("label", { text: "O que pegou?" }), meioSel]),
      el("div", { class: "form-group" }, [el("label", { text: "Valor (R$)" }), valInp]),
      el("div", { class: "form-group" }, [el("label", { text: "Data" }), dataInp])
    ]),
    el("div", { class: "form-group" }, [el("label", { text: "Observação (especifique os itens ou motivo)" }), obsInp]),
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
      histCard.append(
        el("div", { class: "item-row" }, [
          el("div", { class: "item-top" }, [
            el("div", {}, [
              el("strong", { text: formatMoney(v.valor) }),
              el("div", { class: "page-subtitle", text: `${formatDateBR(v.data_pagamento)} • ${v.forma_pagamento || "Dinheiro"}${v.observacao ? ` • ${v.observacao}` : ""}` })
            ]),
            el("span", { class: "badge badge-warning", text: "Abater no mês" })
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
      class: `item-row ${low ? "alert-low" : ""} ${stale ? "alert-stale" : ""}`
    });

    const badges = [
      el("span", { class: "badge badge-info", text: getSubgrupo(p) }),
      el("span", { class: "badge badge-neutral", text: `Atual: ${p.quantidade_atual ?? 0} ${p.unidade || "un"}` })
    ];
    if (low) badges.push(el("span", { class: "badge badge-danger", text: "Estoque Baixo" }));
    if (stale) badges.push(el("span", { class: "badge badge-warning", text: "! Desatualizado" }));

    const qtyInput = el("input", {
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
          el("strong", { text: p.nome }),
          el("div", { class: "page-subtitle", text: `Última conferência: ${formatDateTime(p.ultima_conferencia_em)}` })
        ]),
        el("div", { style: "display:flex; gap:0.35rem; flex-wrap:wrap; align-items:center;" }, badges)
      ]),
      el("div", { style: "display:flex; gap:0.5rem; align-items:center; justify-content:flex-end;" }, [
        el("span", { class: "page-subtitle", text: "Nova qtd:" }),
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
        el("p", { class: "page-subtitle", text: "Itens com (!) estão com conferência desatualizada" })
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
      el("div", { class: `item-row ${low ? "alert-low" : ""} ${stale ? "alert-stale" : ""}` }, [
        el("div", { class: "item-top" }, [
          el("div", { style: "display:flex; align-items:center; gap:0.45rem;" }, [
            stale ? el("span", { class: "excl-mark", title: "Conferência desatualizada", text: "!" }) : null,
            el("strong", { text: p.nome })
          ]),
          el("div", { style: "display:flex; gap:0.35rem; flex-wrap:wrap;" }, [
            el("span", { class: "badge badge-info", text: getSubgrupo(p) }),
            el("span", { class: "badge badge-neutral", text: `Saldo: ${p.quantidade_atual ?? 0} ${p.unidade || "un"}` }),
            low ? el("span", { class: "badge badge-danger", text: "Estoque Baixo" }) : null
          ])
        ])
      ])
    );
  }
}

async function marcarMensagemLida(msgId) {
  await supabase.from("mensagens_equipe").update({ lida: true, lida_em: new Date().toISOString() }).eq("id", msgId);
  await loadAllData();
  renderNav();
  renderMain();
}

function renderFuncMensagens(container) {
  const uid = state.profile.id;
  const minhasMensagens = state.mensagens.filter((m) => !m.destinatario_id || m.destinatario_id === uid);
  const minhasFolgas = state.escalas.filter((f) => f.usuario_id === uid);

  container.append(el("h2", { class: "page-title", style: "margin-bottom:0.85rem;", text: "Mensagens, Avisos e Escala de Folgas" }));

  const folgaCard = el("div", { class: "card" }, [
    el("h3", { class: "card-title", text: "📅 Minhas Folgas Programadas" })
  ]);
  if (!minhasFolgas.length) {
    folgaCard.append(el("p", { class: "page-subtitle", text: "Nenhuma folga registrada no momento." }));
  } else {
    for (const f of minhasFolgas) {
      folgaCard.append(
        el("div", { class: "item-row" }, [
          el("strong", { text: `Folga: ${formatDateBR(f.data_folga)}` }),
          f.observacao ? el("span", { class: "page-subtitle", text: f.observacao }) : null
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
          !m.lida ? el("span", { class: "badge badge-danger", text: "Nova" }) : el("span", { class: "badge badge-neutral", text: "Lida" })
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

function renderFuncHistorico(container) {
  const prodMap = Object.fromEntries(state.produtos.map((p) => [p.id, p]));
  const mine = state.conferencias.filter((c) => c.usuario_id === state.profile.id).slice(0, 50);

  container.append(el("h2", { class: "page-title", style: "margin-bottom:0.85rem;", text: "Meu Histórico de Conferências" }));

  if (!mine.length) {
    container.append(el("div", { class: "card", text: "Você ainda não registrou conferências." }));
    return;
  }

  const card = el("div", { class: "card table-wrap" });
  const rows = mine.map((c) =>
    el("tr", {}, [
      el("td", { text: formatDateTime(c.criado_em) }),
      el("td", { text: prodMap[c.produto_id]?.nome || "Item" }),
      el("td", { text: `${c.quantidade_anterior ?? 0}` }),
      el("td", { html: `<strong>${c.quantidade_informada ?? 0}</strong>` })
    ])
  );

  card.append(
    el("table", {}, [
      el("thead", {}, [
        el("tr", {}, [
          el("th", { text: "Data/Hora" }),
          el("th", { text: "Produto" }),
          el("th", { text: "Anterior" }),
          el("th", { text: "Informada" })
        ])
      ]),
      el("tbody", {}, rows)
    ])
  );
  container.append(card);
}

// ==================== RECEBIMENTO DE ENTREGAS ====================
async function abrirModalRecebimento(pedido) {
  const forn = state.fornecedores.find((f) => f.id === pedido.fornecedor_id);
  openModal(`Confirmar Recebimento — ${forn?.nome || "Fornecedor"}`, (body) => {
    const cobradoInput = createMoneyInput({ value: pedido.valor_total || 0, placeholder: "0,00" });
    const pagoInput = createMoneyInput({ value: pedido.valor_pago || 0, placeholder: "0,00" });
    const obsInput = el("input", { type: "text", placeholder: "Ex: Tudo certo / Faltou 2 caixas" });

    const btnConfirm = el("button", {
      type: "button",
      class: "btn btn-success btn-block",
      text: "✓ Confirmar Entrega e Atualizar Estoque",
      onClick: async () => {
        const { error } = await supabase.rpc("confirmar_recebimento_pedido_v2", {
          p_pedido_id: pedido.id,
          p_valor_cobrado: parseMoneyInput(cobradoInput.value),
          p_valor_pago_agora: parseMoneyInput(pagoInput.value),
          p_observacao: obsInput.value.trim() || null
        });

        if (error) {
          showToast(`Erro ao confirmar recebimento: ${error.message}`, "error");
          return;
        }
        closeModal();
        showToast("Recebimento confirmado e estoque atualizado!", "success");
        await loadAllData();
        renderNav();
        renderMain();
      }
    });

    body.append(
      el("div", { class: "form-group" }, [el("label", { text: "Valor Total Cobrado (R$)" }), cobradoInput]),
      el("div", { class: "form-group" }, [el("label", { text: "Valor Pago Agora (R$)" }), pagoInput]),
      el("div", { class: "form-group" }, [el("label", { text: "Observação da Entrega" }), obsInput]),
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
  const lowItems = state.produtos.filter((p) => p.ativo !== false && isLowStock(p));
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
    )
  ]);

  container.append(grid);
}

function getFilteredLocais() {
  const q = state.filters.localSearch.trim().toLowerCase();
  const sort = state.filters.localSort;
  let list = state.locaisCompra.filter((l) => l.ativo !== false);
  if (q) {
    list = list.filter((l) => (l.nome || "").toLowerCase().includes(q));
  }
  list.sort((a, b) => {
    if (sort === "frequencia") {
      const diff = Number(b.frequencia_uso || 0) - Number(a.frequencia_uso || 0);
      if (diff !== 0) return diff;
    }
    return (a.nome || "").localeCompare(b.nome || "", "pt-BR");
  });
  return list;
}

async function adicionarNovoLocalCompra(nome) {
  const clean = (nome || "").trim();
  if (!clean) {
    showToast("Digite o nome do mercado.", "error");
    return null;
  }
  const { data, error } = await supabase
    .from("locais_compra")
    .insert({ nome: clean, frequencia_uso: 1 })
    .select()
    .maybeSingle();

  if (error) {
    showToast(`Erro ao adicionar mercado: ${error.message}`, "error");
    return null;
  }
  showToast(`Mercado "${clean}" adicionado!`, "success");
  await loadAllData();
  return data;
}

function renderCompradorLista(container, { onlyLow, showAdminSubtabs = false }) {
  container.append(
    el("div", { class: "page-header" }, [
      el("div", {}, [
        el("h2", {
          class: "page-title",
          text: onlyLow ? "🛒 Lista de Mercado" : "🔎 Todos os Produtos"
        }),
        el("p", {
          class: "page-subtitle",
          text: "Marque os itens que você pegou e informe o mercado e o pagamento lá embaixo"
        })
      ]),
      showAdminSubtabs
        ? el("div", { style: "display:flex; gap:0.4rem; flex-wrap:wrap;" }, [
            el("button", {
              type: "button",
              class: `btn btn-sm ${onlyLow ? "btn-primary" : "btn-outline"}`,
              text: "🛒 Lista de Mercado",
              onClick: () => {
                state.adminMarketMode = "low";
                renderMain();
              }
            }),
            el("button", {
              type: "button",
              class: `btn btn-sm ${!onlyLow ? "btn-primary" : "btn-outline"}`,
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

  // Sem filtro de desatualizado — apenas pesquisa e subgrupo, sempre em ordem alfabética
  buildFilterBar(container, { showSort: false });

  const items = getFilteredProdutos({ onlyLow, forceAlpha: true });

  if (!items.length) {
    container.append(el("div", { class: "card", style: "font-size:1.05rem;", text: "Nenhum produto nesta lista." }));
  } else {
    for (const p of items) {
      if (state.compraCart[p.id] === undefined) {
        state.compraCart[p.id] = onlyLow;
      }

      const row = el("label", {
        class: `item-row ${isLowStock(p) ? "alert-low" : ""}`,
        style: "cursor:pointer; user-select:none; padding: 0.9rem 1rem;"
      });

      const chk = el("input", {
        type: "checkbox",
        checked: Boolean(state.compraCart[p.id]),
        style: "width:24px; height:24px; flex-shrink:0; accent-color: var(--primary);",
        onChange: (e) => {
          state.compraCart[p.id] = e.target.checked;
        }
      });

      row.append(
        el("div", { class: "item-top" }, [
          el("div", { style: "display:flex; align-items:center; gap:0.75rem;" }, [
            chk,
            el("div", {}, [
              el("div", { style: "font-size:1.1rem; font-weight:800;", text: p.nome }),
              el("span", { class: "badge badge-info", style: "margin-top:0.2rem;", text: getSubgrupo(p) })
            ])
          ]),
          el("div", {
            style: "background: var(--primary-soft); color: var(--primary); border: 2px solid var(--primary); border-radius: 10px; padding: 0.35rem 0.75rem; font-weight: 900; font-size: 1.05rem; white-space: nowrap;",
            text: `Tem: ${p.quantidade_atual ?? 0} ${p.unidade || "un"}`
          })
        ])
      );

      container.append(row);
    }
  }

  // Bloco final: Mercado + Valor Total + Forma de Pagamento + Parcelamento
  const finCard = el("div", { class: "card", style: "margin-top: 1rem; border: 2px solid var(--primary);" }, [
    el("h3", { class: "card-title", style: "font-size:1.15rem;", text: "💳 Finalizar Compra (Mercado e Pagamento)" })
  ]);

  const localFilterRow = el("div", { class: "filter-bar" }, [
    el("input", {
      type: "search",
      placeholder: "🔍 Pesquisar mercado...",
      value: state.filters.localSearch,
      onInput: (e) => {
        state.filters.localSearch = e.target.value;
        renderMain();
      }
    }),
    el("select", {
      onChange: (e) => {
        state.filters.localSort = e.target.value;
        renderMain();
      }
    }, [
      el("option", { value: "frequencia", text: "Mercados: Mais usados", selected: state.filters.localSort === "frequencia" }),
      el("option", { value: "nome", text: "Mercados: Nome (A–Z)", selected: state.filters.localSort === "nome" })
    ])
  ]);

  const locaisFiltrados = getFilteredLocais();
  const localSelect = el("select", { id: "compra-local-select", style: "font-size:1.05rem;" }, [
    el("option", { value: "", text: "Selecione o mercado..." }),
    ...locaisFiltrados.map((l) =>
      el("option", {
        value: l.id,
        "data-nome": l.nome,
        text: `${l.nome} (${l.frequencia_uso || 0}x)`
      })
    )
  ]);

  const newLocalInput = el("input", { type: "text", placeholder: "Outro mercado (digite o nome)..." });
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
    text: "✓ Confirmar Compra",
    onClick: async () => {
      const selectedItems = state.produtos.filter((p) => p.ativo !== false && Boolean(state.compraCart[p.id]));

      if (!selectedItems.length) {
        showToast("Marque pelo menos um item que você comprou.", "error");
        return;
      }

      const localEl = $("#compra-local-select");
      const localId = localEl?.value || null;
      const localNome = localEl?.selectedOptions?.[0]?.getAttribute("data-nome") || null;
      const valorTotal = parseMoneyInput(totalInput.value);
      const metodoEscolhido = pgtoSelect.value || "PIX";
      const qtdParcelas = Number(parcelasSelect.value || 1);

      const ok = await confirmAction({
        title: "Confirmar Compra",
        message: `Confirmar compra de ${selectedItems.length} item(ns)${localNome ? ` em ${localNome}` : ""} no valor de ${formatMoney(valorTotal)} (${qtdParcelas}x)?`,
        confirmLabel: "Confirmar"
      });
      if (!ok) return;

      const { data: compraCriada, error: cErr } = await supabase
        .from("compras")
        .insert({
          comprador_id: state.profile.id,
          valor_total: valorTotal,
          forma_pagamento: metodoEscolhido,
          parcelas: qtdParcelas,
          observacao: `Pagamento: ${metodoEscolhido} (${qtdParcelas}x)`,
          local_compra_id: localId || null,
          local_compra_nome: localNome,
          criado_em: new Date().toISOString()
        })
        .select()
        .maybeSingle();

      if (cErr) {
        showToast(`Erro ao salvar compra: ${cErr.message}`, "error");
        return;
      }

      if (compraCriada?.id) {
        for (const prod of selectedItems) {
          await supabase.from("itens_compra").insert({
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
          await supabase.from("pagamentos").insert({
            compra_id: compraCriada.id,
            forma_pagamento_id: fpMatch.id,
            valor: valorTotal,
            registrado_por: state.profile.id
          });
        }
      }

      if (localId) {
        const localObj = state.locaisCompra.find((l) => l.id === localId);
        await supabase
          .from("locais_compra")
          .update({ frequencia_uso: Number(localObj?.frequencia_uso || 0) + 1 })
          .eq("id", localId);
      }

      state.compraCart = {};
      showToast("Compra registrada com sucesso!", "success");
      await loadAllData();
      renderNav();
      renderMain();
    }
  });

  finCard.append(
    localFilterRow,
    el("div", { class: "form-group" }, [el("label", { text: "Qual mercado?" }), localSelect]),
    el("div", { class: "form-group", style: "display:flex; gap:0.5rem; align-items:center;" }, [newLocalInput, btnAddLocal]),
    el("div", { class: "grid-3" }, [
      el("div", { class: "form-group" }, [el("label", { text: "Valor Total Pago (R$)" }), totalInput]),
      el("div", { class: "form-group" }, [el("label", { text: "Como Pagou?" }), pgtoSelect]),
      el("div", { class: "form-group" }, [el("label", { text: "Parcelamento" }), parcelasSelect])
    ]),
    btnFinalizar
  );
  container.append(finCard);
}

function renderAdminComprasMercado(container) {
  const mode = state.adminMarketMode || "low";
  renderCompradorLista(container, { onlyLow: mode === "low", showAdminSubtabs: true });

  const userMap = Object.fromEntries(state.usuarios.map((u) => [u.id, u]));
  const histCard = el("div", { class: "card", style: "margin-top:1rem;" }, [
    el("h3", { class: "card-title", text: "🧾 Últimas Compras Realizadas em Mercado" })
  ]);

  if (!state.compras.length) {
    histCard.append(el("p", { class: "page-subtitle", text: "Nenhuma compra registrada ainda." }));
  } else {
    for (const c of state.compras.slice(0, 15)) {
      const compradorNome = getUserDisplayName(userMap[c.comprador_id], "Equipe");
      const parc = Number(c.parcelas || 1);
      histCard.append(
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
  container.append(histCard);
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

// ==================== PERFIL ADMINISTRADOR ====================
function renderAdminHub(container) {
  const ativos = state.produtos.filter((p) => p.ativo !== false);
  const baixos = ativos.filter(isLowStock);
  const desatualizados = ativos.filter(isStale);
  const pendingDeliveries = getPendingDeliveries();
  const overdueDeliveries = pendingDeliveries.filter(isOverOneDay);
  const dividaFornecedores = state.fornecedores
    .filter((f) => f.ativo !== false)
    .reduce((acc, f) => acc + Number(f.saldo_devedor || 0), 0);

  container.append(
    el("div", { class: "page-header" }, [
      el("div", {}, [
        el("h2", { class: "page-title", text: "Painel do Administrador" }),
        el("p", { class: "page-subtitle", text: "Visão geral da Pastelaria do Tiozinho" })
      ]),
      el("div", { style: "display:flex; gap:0.45rem; flex-wrap:wrap;" }, [
        el("button", {
          type: "button",
          class: "btn btn-primary btn-sm",
          text: "🛒 Compra em Mercado",
          onClick: () => {
            state.activeTab = "compras_mercado";
            renderNav();
            renderMain();
          }
        }),
        el("button", {
          type: "button",
          class: "btn btn-success btn-sm",
          text: "💰 Fechamento de Caixa",
          onClick: () => {
            state.activeTab = "financeiro";
            state.financeSubTab = "caixa";
            renderNav();
            renderMain();
          }
        })
      ])
    ])
  );

  if (overdueDeliveries.length > 0) {
    container.append(
      el("div", { class: "card", style: "border-left: 5px solid var(--danger); background: var(--danger-soft);" }, [
        el("strong", { text: `⏰ ${overdueDeliveries.length} pedido(s) a fornecedor há mais de 1 dia sem confirmação de recebimento!` }),
        el("div", { style: "margin-top:0.5rem;" }, [
          el("button", {
            type: "button",
            class: "btn btn-danger btn-sm",
            text: "Ver Pedidos Atrasados",
            onClick: () => {
              state.activeTab = "fornecedores";
              renderNav();
              renderMain();
            }
          })
        ])
      ])
    );
  }

  container.append(
    el("div", { class: "stats-grid" }, [
      el("div", { class: "stat-box" }, [el("div", { class: "stat-label", text: "Produtos Ativos" }), el("div", { class: "stat-value", text: String(ativos.length) })]),
      el("div", { class: "stat-box" }, [el("div", { class: "stat-label", text: "Abaixo do Mínimo" }), el("div", { class: "stat-value", style: "color:var(--danger);", text: String(baixos.length) })]),
      el("div", { class: "stat-box" }, [el("div", { class: "stat-label", text: "Desatualizados (!)" }), el("div", { class: "stat-value", style: "color:var(--warning);", text: String(desatualizados.length) })]),
      el("div", { class: "stat-box" }, [el("div", { class: "stat-label", text: "A Pagar Fornecedores" }), el("div", { class: "stat-value", text: formatMoney(dividaFornecedores) })])
    ])
  );

  const lowCard = el("div", { class: "card" }, [el("h3", { class: "card-title", text: "🚨 Itens Abaixo do Limite Mínimo (Na Lista de Mercado)" })]);
  if (!baixos.length) {
    lowCard.append(el("p", { class: "page-subtitle", text: "Todos os itens estão acima ou no limite mínimo." }));
  } else {
    for (const p of baixos) {
      lowCard.append(
        el("div", { class: "item-row alert-low" }, [
          el("div", { class: "item-top" }, [
            el("strong", { text: p.nome }),
            el("span", { class: "badge badge-danger", text: `Atual: ${p.quantidade_atual} / Mín: ${p.limite_minimo} (${p.unidade || "un"})` })
          ])
        ])
      );
    }
  }
  container.append(lowCard);
}

function formatWhatsAppOrderMessage(fornecedor, itens) {
  const lines = [
    `*PASTELARIA DO TIOZINHO*`,
    `Olá, *${fornecedor.nome}*! Segue nosso pedido de reposição:`,
    ""
  ];
  for (const it of itens) {
    lines.push(`• *${it.nome}*: *${it.qty} ${it.unidade || "un"}*`);
  }
  lines.push("");
  lines.push(fornecedor.mensagem_padrao ? `_${fornecedor.mensagem_padrao}_` : "*Por favor, confirme disponibilidade, valor e previsão de entrega.*");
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
        const { error: upErr } = await supabase
          .from("fornecedores")
          .update({ saldo_devedor: novoSaldo })
          .eq("id", fornecedor.id);

        if (upErr) {
          showToast(`Erro ao atualizar saldo: ${upErr.message}`, "error");
          return;
        }

        const { error: pgErr } = await supabase.from("pagamentos_fornecedores").insert({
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
      el("div", { class: "form-group" }, [el("label", { text: "Valor Pago (R$)" }), valInput]),
      el("div", { class: "form-group" }, [el("label", { text: "Forma de Pagamento" }), metodoSelect]),
      el("div", { class: "form-group" }, [el("label", { text: "Observação" }), obsInput]),
      btnConfirm
    );
  });
}

function renderAdminFornecedores(container) {
  container.append(
    el("div", { class: "page-header" }, [
      el("div", {}, [
        el("h2", { class: "page-title", text: "Fornecedores e Pedidos" }),
        el("p", { class: "page-subtitle", text: "Cadastro de fornecedores, pedidos em negrito no WhatsApp e recebimentos" })
      ])
    ])
  );

  const addCard = el("div", { class: "card" }, [el("h3", { class: "card-title", text: "+ Novo Fornecedor" })]);
  const nomeInput = el("input", { type: "text", placeholder: "Nome do fornecedor" });
  const telInput = el("input", { type: "tel", placeholder: "Ex: 73999999999" });
  const msgInput = el("input", { type: "text", placeholder: "Observação padrão (opcional)" });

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
      const { error } = await supabase.from("fornecedores").insert({
        nome: nomeInput.value.trim(),
        whatsapp: phone || null,
        mensagem_padrao: msgInput.value.trim() || null,
        saldo_devedor: 0,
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

  addCard.append(
    el("div", { class: "grid-3" }, [
      el("div", { class: "form-group" }, [el("label", { text: "Nome" }), nomeInput]),
      el("div", { class: "form-group" }, [el("label", { text: "Telefone / WhatsApp" }), telInput]),
      el("div", { class: "form-group" }, [el("label", { text: "Mensagem / Obs. Padrão" }), msgInput])
    ]),
    btnSaveForn
  );
  container.append(addCard);

  container.append(
    el("div", { class: "filter-bar" }, [
      el("input", {
        type: "search",
        placeholder: "🔍 Pesquisar fornecedor por nome ou telefone...",
        value: state.filters.fornecedorSearch,
        onInput: (e) => {
          state.filters.fornecedorSearch = e.target.value;
          renderMain();
        }
      })
    ])
  );

  const q = state.filters.fornecedorSearch.trim().toLowerCase();
  const list = state.fornecedores.filter(
    (f) => f.ativo !== false && (!q || (f.nome || "").toLowerCase().includes(q) || getFornecedorPhone(f).includes(q))
  );

  for (const f of list) {
    const lowProds = state.produtos.filter(
      (p) => p.ativo !== false && p.fornecedor_id === f.id && isLowStock(p)
    );
    const itemsDraft = lowProds.map((p) => ({
      id: p.id,
      nome: p.nome,
      unidade: p.unidade || "un",
      qty: Math.max(Number(p.limite_minimo || 0) - Number(p.quantidade_atual || 0), 1),
      checked: true
    }));

    const card = el("div", { class: "card" });
    const debtBadge = el("span", {
      class: `badge ${Number(f.saldo_devedor || 0) > 0 ? "badge-danger" : "badge-success"}`,
      text: `Deve: ${formatMoney(f.saldo_devedor || 0)}`
    });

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
            const { error: softErr } = await supabase
              .from("fornecedores")
              .update({ ativo: false })
              .eq("id", f.id);
            if (softErr) {
              showToast(`Erro ao remover fornecedor: ${softErr.message}`, "error");
              return;
            }
            showToast(`Fornecedor "${f.nome}" removido (histórico de pedidos mantido).`, "success");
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
    card.append(
      el("div", { class: "item-top", style: "margin-bottom:0.65rem;" }, [
        el("div", {}, [
          el("strong", { text: f.nome }),
          el("div", { class: "page-subtitle", text: `WhatsApp: ${rawFone ? `+${normalizePhoneBR(rawFone)}` : "Não informado"}` })
        ]),
        el("div", { style: "display:flex; gap:0.4rem; align-items:center; flex-wrap:wrap;" }, [
          debtBadge,
          btnDelete
        ])
      ])
    );

    if (itemsDraft.length) {
      for (const it of itemsDraft) {
        const qInp = el("input", {
          type: "number",
          step: "any",
          min: "0",
          value: it.qty,
          style: "max-width:90px;",
          onInput: (e) => {
            it.qty = Number(e.target.value || 0);
          }
        });
        const chk = el("input", {
          type: "checkbox",
          checked: true,
          style: "width:auto;",
          onChange: (e) => {
            it.checked = e.target.checked;
          }
        });
        card.append(
          el("div", { class: "item-row" }, [
            el("div", { style: "display:flex; justify-content:space-between; align-items:center; gap:0.5rem;" }, [
              el("label", { style: "display:flex; align-items:center; gap:0.45rem; margin:0;" }, [chk, it.nome]),
              el("div", { style: "display:flex; align-items:center; gap:0.35rem;" }, [qInp, el("span", { class: "page-subtitle", text: it.unidade })])
            ])
          ])
        );
      }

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

          const { data: ped } = await supabase
            .from("pedidos_fornecedor")
            .insert({
              fornecedor_id: f.id,
              status: "SOLICITADO",
              data_solicitacao: new Date().toISOString()
            })
            .select()
            .maybeSingle();

          if (ped?.id) {
            for (const x of chosen) {
              await supabase.from("itens_pedido_fornecedor").insert({
                pedido_id: ped.id,
                produto_id: x.id,
                quantidade_solicitada: x.qty
              });
            }
          }

          const phone = normalizePhoneBR(getFornecedorPhone(f));
          const text = encodeURIComponent(formatWhatsAppOrderMessage(f, chosen));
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

      card.append(btnWpp);
    } else {
      card.append(el("p", { class: "page-subtitle", text: "Nenhum produto vinculado a este fornecedor abaixo do mínimo." }));
    }

    container.append(card);
  }

  renderRecebimentos(container);
}

// ==================== ABA ADMIN: FUNCIONÁRIOS (VALES, PAGAMENTOS, MENSAGENS, FOLGAS) ====================
function renderAdminFuncionariosPainel(container) {
  const funcionarios = state.usuarios.filter((u) => u.perfil !== "admin");
  const userMap = Object.fromEntries(state.usuarios.map((u) => [u.id, u]));

  const vales = state.pagamentosFunc.filter((p) => String(p.tipo_pagamento || "").toUpperCase() === "VALE");
  const pagamentosNormais = state.pagamentosFunc.filter((p) => String(p.tipo_pagamento || "").toUpperCase() !== "VALE");
  const totalVales = vales.reduce((acc, v) => acc + Number(v.valor || 0), 0);
  const totalPagos = pagamentosNormais.reduce((acc, p) => acc + Number(p.valor || 0), 0);

  container.append(
    el("div", { class: "page-header" }, [
      el("div", {}, [
        el("h2", { class: "page-title", text: "👷 Funcionários — Vales, Pagamentos e Mensagens" }),
        el("p", { class: "page-subtitle", text: "Acompanhe adiantamentos para desconto no mês, pagamentos, folgas e mensagens enviadas" })
      ])
    ]),
    el("div", { class: "stats-grid" }, [
      el("div", { class: "stat-box" }, [el("div", { class: "stat-label", text: "Vales / Adiantamentos" }), el("div", { class: "stat-value", style: "color:var(--danger);", text: formatMoney(totalVales) })]),
      el("div", { class: "stat-box" }, [el("div", { class: "stat-label", text: "Salários / Diárias Pagos" }), el("div", { class: "stat-value", text: formatMoney(totalPagos) })]),
      el("div", { class: "stat-box" }, [el("div", { class: "stat-label", text: "Mensagens Enviadas" }), el("div", { class: "stat-value", text: String(state.mensagens.length) })])
    ])
  );

  // Resumo por funcionário
  const resumoCard = el("div", { class: "card" }, [
    el("h3", { class: "card-title", text: "📋 Resumo por Funcionário" })
  ]);
  for (const u of (funcionarios.length ? funcionarios : state.usuarios)) {
    const uVales = vales.filter((v) => v.usuario_id === u.id).reduce((a, b) => a + Number(b.valor || 0), 0);
    const uPagos = pagamentosNormais.filter((p) => p.usuario_id === u.id).reduce((a, b) => a + Number(b.valor || 0), 0);

    resumoCard.append(
      el("div", { class: "item-row" }, [
        el("div", { class: "item-top" }, [
          el("div", {}, [
            el("strong", { text: getUserDisplayName(u) }),
            el("div", { class: "page-subtitle", text: `Perfil: ${u.perfil} • WhatsApp: ${u.telefone_wpp || "Não cadastrado"}` })
          ]),
          el("div", { style: "display:flex; gap:0.4rem; flex-wrap:wrap;" }, [
            el("span", { class: "badge badge-danger", text: `Vales a abater: ${formatMoney(uVales)}` }),
            el("span", { class: "badge badge-success", text: `Pago: ${formatMoney(uPagos)}` })
          ])
        ])
      ])
    );
  }
  container.append(resumoCard);

  const gridActions = el("div", { class: "grid-2" });

  // Card Lançar Vale / Pagamento
  const pagCard = el("div", { class: "card" }, [el("h3", { class: "card-title", text: "💸 Lançar Vale ou Pagamento" })]);
  const funcSel = el("select", {}, [
    el("option", { value: "", text: "Selecione o funcionário..." }),
    ...(funcionarios.length ? funcionarios : state.usuarios).map((u) =>
      el("option", { value: u.id, text: `${getUserDisplayName(u)} (${u.perfil})` })
    )
  ]);
  const tipoSel = el("select", {}, [
    el("option", { value: "VALE", text: "Vale / Adiantamento (Abater no mês)" }),
    el("option", { value: "SALARIO", text: "Salário" }),
    el("option", { value: "DIARIA", text: "Diária" }),
    el("option", { value: "BONUS", text: "Bônus" })
  ]);
  const meioSel = el("select", {}, [
    el("option", { value: "Dinheiro", text: "Dinheiro" }),
    el("option", { value: "PIX", text: "PIX" }),
    el("option", { value: "Itens", text: "Itens (Coxinha, Pastel, Suco...)" }),
    el("option", { value: "Cartão", text: "Cartão" })
  ]);
  const valInp = createMoneyInput({ placeholder: "0,00" });
  const dataInp = el("input", { type: "date", value: new Date().toISOString().slice(0, 10) });
  const obsInp = el("input", { type: "text", placeholder: "Observação (ex: 2 coxinhas, 1 pastel e 1 suco)" });

  const btnLancarPag = el("button", {
    type: "button",
    class: "btn btn-success btn-block",
    text: "Registrar Lançamento",
    onClick: async () => {
      const valor = parseMoneyInput(valInp.value);
      if (!funcSel.value || valor <= 0) {
        showToast("Selecione o funcionário e informe um valor válido.", "error");
        return;
      }
      const { error } = await supabase.from("pagamentos_funcionarios").insert({
        usuario_id: funcSel.value,
        tipo_pagamento: tipoSel.value,
        forma_pagamento: meioSel.value,
        valor,
        data_pagamento: dataInp.value || new Date().toISOString().slice(0, 10),
        observacao: obsInp.value.trim() || (meioSel.value === "Itens" ? "Pegou itens" : null),
        status: tipoSel.value === "VALE" ? "ABATER" : "PAGO",
        registrado_por: state.profile.id
      });
      if (error) {
        showToast(`Erro ao registrar: ${error.message}`, "error");
        return;
      }
      valInp.value = "";
      obsInp.value = "";
      showToast("Lançamento registrado!", "success");
      await loadAllData();
      renderMain();
    }
  });

  pagCard.append(
    el("div", { class: "form-group" }, [el("label", { text: "Funcionário" }), funcSel]),
    el("div", { class: "grid-2" }, [
      el("div", { class: "form-group" }, [el("label", { text: "Tipo" }), tipoSel]),
      el("div", { class: "form-group" }, [el("label", { text: "O que pegou / Meio" }), meioSel])
    ]),
    el("div", { class: "grid-2" }, [
      el("div", { class: "form-group" }, [el("label", { text: "Valor (R$)" }), valInp]),
      el("div", { class: "form-group" }, [el("label", { text: "Data" }), dataInp])
    ]),
    el("div", { class: "form-group" }, [el("label", { text: "Observação (especifique os itens ou motivo)" }), obsInp]),
    btnLancarPag
  );

  // Card Mensagem / Folga
  const msgCard = el("div", { class: "card" }, [el("h3", { class: "card-title", text: "💬 Mensagens & Escala de Folgas" })]);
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
      const { error } = await supabase.from("mensagens_equipe").insert({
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
      const txt = encodeURIComponent(`*PASTELARIA DO TIOZINHO*\n*${tituloMsg.value.trim() || "Aviso"}*\n\n${corpoMsg.value.trim()}`);
      window.open(`https://wa.me/${phone}?text=${txt}`, "_blank", "noopener");
    }
  });

  const folgaDate = el("input", { type: "date" });
  const folgaObs = el("input", { type: "text", placeholder: "Obs. da folga (opcional)" });
  const btnFolga = el("button", {
    type: "button",
    class: "btn btn-info btn-sm",
    text: "Salvar Folga",
    onClick: async () => {
      if (!destSel.value || !folgaDate.value) {
        showToast("Escolha o funcionário no seletor acima e a data da folga.", "error");
        return;
      }
      const { error } = await supabase.from("escalas_folga").upsert({
        usuario_id: destSel.value,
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

  msgCard.append(
    el("div", { class: "form-group" }, [el("label", { text: "Funcionário / Destinatário" }), destSel]),
    el("div", { class: "form-group" }, [el("label", { text: "Título da Mensagem" }), tituloMsg]),
    el("div", { class: "form-group" }, [el("label", { text: "Mensagem" }), corpoMsg]),
    el("div", { style: "display:flex; gap:0.5rem; flex-wrap:wrap; margin-bottom:0.75rem;" }, [btnSendApp, btnSendWpp]),
    el("hr", { style: "border:none; border-top:1px solid var(--border); margin:0.65rem 0;" }),
    el("div", { class: "grid-2" }, [
      el("div", { class: "form-group" }, [el("label", { text: "Data da Folga" }), folgaDate]),
      el("div", { class: "form-group" }, [el("label", { text: "Obs. Folga" }), folgaObs])
    ]),
    btnFolga
  );

  gridActions.append(pagCard, msgCard);
  container.append(gridActions);

  // Histórico de Vales e Pagamentos
  const histPagCard = el("div", { class: "card" }, [
    el("h3", { class: "card-title", text: "📜 Histórico de Vales e Pagamentos" })
  ]);
  if (!state.pagamentosFunc.length) {
    histPagCard.append(el("p", { class: "page-subtitle", text: "Nenhum vale ou pagamento registrado ainda." }));
  } else {
    for (const pg of state.pagamentosFunc.slice(0, 30)) {
      const isVale = String(pg.tipo_pagamento || "").toUpperCase() === "VALE";
      const nomeFunc = getUserDisplayName(userMap[pg.usuario_id], "Funcionário");
      histPagCard.append(
        el("div", { class: `item-row ${isVale ? "alert-low" : ""}` }, [
          el("div", { class: "item-top" }, [
            el("div", {}, [
              el("strong", { text: `${nomeFunc} — ${isVale ? "VALE / ADIANTAMENTO" : pg.tipo_pagamento}` }),
              el("div", { class: "page-subtitle", text: `${formatDateBR(pg.data_pagamento)} • ${pg.forma_pagamento || "Dinheiro"}${pg.observacao ? ` • ${pg.observacao}` : ""}` })
            ]),
            el("span", { class: `badge ${isVale ? "badge-danger" : "badge-success"}`, text: formatMoney(pg.valor) })
          ])
        ])
      );
    }
  }
  container.append(histPagCard);

  // Histórico de Mensagens Enviadas
  const histMsgCard = el("div", { class: "card" }, [
    el("h3", { class: "card-title", text: "📨 Mensagens Enviadas" })
  ]);
  if (!state.mensagens.length) {
    histMsgCard.append(el("p", { class: "page-subtitle", text: "Nenhuma mensagem enviada ainda." }));
  } else {
    for (const m of state.mensagens.slice(0, 25)) {
      const destNome = m.destinatario_id ? getUserDisplayName(userMap[m.destinatario_id], "Funcionário") : "Todos (Aviso Geral)";
      histMsgCard.append(
        el("div", { class: "item-row" }, [
          el("div", { class: "item-top" }, [
            el("strong", { text: `${m.titulo} → ${destNome}` }),
            el("span", { class: `badge ${m.lida ? "badge-success" : "badge-warning"}`, text: m.lida ? "Lida" : "Não lida" })
          ]),
          el("p", { class: "page-subtitle", style: "margin-top:0.2rem;", text: `${m.conteudo} (${formatDateTime(m.criado_em)})` })
        ])
      );
    }
  }
  container.append(histMsgCard);
}

// ==================== ABA ADMIN: CADASTRAR EQUIPE ====================
function renderAdminCadastrarEquipe(container) {
  container.append(
    el("div", { class: "page-header" }, [
      el("div", {}, [
        el("h2", { class: "page-title", text: "Cadastrar Membro da Equipe" }),
        el("p", { class: "page-subtitle", text: "Crie logins para funcionários, compradores ou administradores" })
      ])
    ])
  );

  const cadCard = el("div", { class: "card" }, [el("h3", { class: "card-title", text: "+ Novo Usuário" })]);
  const nomeInp = el("input", { type: "text", placeholder: "Nome completo ou apelido" });
  const userInp = el("input", { type: "text", placeholder: "Usuário de login (ex: joao, salao)" });
  const passInp = el("input", { type: "password", placeholder: "Senha do Usuário", autocomplete: "new-password" });
  const roleSel = el("select", {}, [
    el("option", { value: "funcionario", text: "Funcionário" }),
    el("option", { value: "comprador", text: "Comprador" }),
    el("option", { value: "admin", text: "Administrador" })
  ]);
  const wppInp = el("input", { type: "tel", placeholder: "WhatsApp (ex: 73999999999)" });

  const btnCriarUser = el("button", {
    type: "button",
    class: "btn btn-primary",
    text: "Criar Usuário",
    onClick: async () => {
      const loginClean = userInp.value.trim().toLowerCase().replace(/[^a-z0-9._-]/g, "");
      const pass = passInp.value;
      if (!nomeInp.value.trim() || !loginClean || pass.length < 6) {
        showToast("Preencha nome, usuário e senha do usuário (mín. 6 caracteres).", "error");
        return;
      }

      const email = `${loginClean}${INTERNAL_EMAIL_DOMAIN}`;
      const { data: authData, error: authErr } = await adminProvisionClient.auth.signUp({
        email,
        password: pass
      });

      if (authErr || !authData?.user?.id) {
        showToast(`Erro ao criar acesso: ${authErr?.message || "falha no auth"}`, "error");
        return;
      }

      const phone = normalizePhoneBR(wppInp.value);
      const { error: profErr } = await supabase.from("usuarios").insert({
        id: authData.user.id,
        username: loginClean,
        nome_completo: nomeInp.value.trim(),
        perfil: roleSel.value,
        telefone_wpp: phone || null,
        ativo: true
      });

      if (profErr) {
        showToast(`Usuário criado no Auth, mas houve erro no perfil: ${profErr.message}`, "error");
        return;
      }

      nomeInp.value = "";
      userInp.value = "";
      passInp.value = "";
      wppInp.value = "";
      showToast(`Usuário "${loginClean}" cadastrado!`, "success");
      await loadAllData();
      renderMain();
    }
  });

  cadCard.append(
    el("div", { class: "grid-3" }, [
      el("div", { class: "form-group" }, [el("label", { text: "Nome" }), nomeInp]),
      el("div", { class: "form-group" }, [el("label", { text: "Usuário" }), userInp]),
      el("div", { class: "form-group" }, [el("label", { text: "Senha do Usuário" }), passInp]),
      el("div", { class: "form-group" }, [el("label", { text: "Perfil" }), roleSel]),
      el("div", { class: "form-group" }, [el("label", { text: "Telefone WhatsApp" }), wppInp])
    ]),
    btnCriarUser
  );
  container.append(cadCard);
}

// ==================== ABA ADMIN: PRODUTOS (COM EXCLUSÃO) ====================
function renderAdminProdutos(container) {
  container.append(
    el("div", { class: "page-header" }, [
      el("div", {}, [
        el("h2", { class: "page-title", text: "Produtos e Subgrupos" }),
        el("p", { class: "page-subtitle", text: "Cadastre, consulte ou exclua insumos por subgrupo (Limpeza, Recheio, Embalagem etc.)" })
      ])
    ])
  );

  const formCard = el("div", { class: "card" }, [el("h3", { class: "card-title", text: "+ Novo Produto" })]);
  const nomeInp = el("input", { type: "text", placeholder: "Ex: Carne moída, Detergente, Saco Pastel" });
  const subInp = el("input", { type: "text", placeholder: "Ex: Recheio, Limpeza, Embalagem" });
  const unInp = el("input", { type: "text", value: "un", placeholder: "kg, g, L, un, pct" });
  const minInp = el("input", { type: "number", step: "any", min: "0", value: "5" });
  const qtdInp = el("input", { type: "number", step: "any", min: "0", value: "0" });
  const fornSel = el("select", {}, [
    el("option", { value: "", text: "Sem fornecedor específico (Mercado)" }),
    ...state.fornecedores.filter((f) => f.ativo !== false).map((f) => el("option", { value: f.id, text: f.nome }))
  ]);

  const btnSave = el("button", {
    type: "button",
    class: "btn btn-primary",
    text: "Cadastrar Produto",
    onClick: async () => {
      if (!nomeInp.value.trim()) {
        showToast("Informe o nome do produto.", "error");
        return;
      }
      const { error } = await supabase.from("produtos").insert({
        nome: nomeInp.value.trim(),
        subgrupo: subInp.value.trim() || "Geral",
        unidade: unInp.value.trim() || "un",
        limite_minimo: Number(minInp.value || 0),
        quantidade_atual: Number(qtdInp.value || 0),
        fornecedor_id: fornSel.value || null,
        ativo: true
      });
      if (error) {
        showToast(`Erro ao cadastrar produto: ${error.message}`, "error");
        return;
      }
      nomeInp.value = "";
      qtdInp.value = "0";
      showToast("Produto cadastrado!", "success");
      await loadAllData();
      renderMain();
    }
  });

  formCard.append(
    el("div", { class: "grid-3" }, [
      el("div", { class: "form-group" }, [el("label", { text: "Nome do Produto" }), nomeInp]),
      el("div", { class: "form-group" }, [el("label", { text: "Subgrupo" }), subInp]),
      el("div", { class: "form-group" }, [el("label", { text: "Unidade" }), unInp]),
      el("div", { class: "form-group" }, [el("label", { text: "Limite Mínimo" }), minInp]),
      el("div", { class: "form-group" }, [el("label", { text: "Quantidade Inicial" }), qtdInp]),
      el("div", { class: "form-group" }, [el("label", { text: "Fornecedor" }), fornSel])
    ]),
    btnSave
  );
  container.append(formCard);

  buildFilterBar(container, { showSort: true, defaultSort: "alfabetica" });

  const list = getFilteredProdutos();
  if (!list.length) {
    container.append(el("div", { class: "card", text: "Nenhum produto encontrado." }));
    return;
  }

  for (const p of list) {
    const btnDelProd = el("button", {
      type: "button",
      class: "btn btn-danger btn-sm",
      text: "Excluir",
      onClick: () => excluirProduto(p)
    });

    container.append(
      el("div", { class: `item-row ${isLowStock(p) ? "alert-low" : ""} ${isStale(p) ? "alert-stale" : ""}` }, [
        el("div", { class: "item-top" }, [
          el("div", {}, [
            el("strong", { text: p.nome }),
            el("div", { class: "page-subtitle", text: `Saldo: ${p.quantidade_atual ?? 0} ${p.unidade || "un"} • Mínimo: ${p.limite_minimo ?? 0}` })
          ]),
          el("div", { style: "display:flex; gap:0.4rem; align-items:center; flex-wrap:wrap;" }, [
            el("span", { class: "badge badge-info", text: getSubgrupo(p) }),
            btnDelProd
          ])
        ])
      ])
    );
  }
}

// ==================== ABA ADMIN: FINANCEIRO, FECHAMENTO DE CAIXA & CARTÃO ====================
function getAllMoneyMovements() {
  const fornMap = Object.fromEntries(state.fornecedores.map((f) => [f.id, f]));
  const userMap = Object.fromEntries(state.usuarios.map((u) => [u.id, u]));
  const items = [];

  // Entradas do Fechamento de Caixa e Entradas Diretas por Cartão
  for (const fc of state.fechamentosCaixa) {
    const periodoLabel = fc.data_inicio === fc.data_fim
      ? formatDateBR(fc.data_inicio)
      : `${formatDateBR(fc.data_inicio)} até ${formatDateBR(fc.data_fim)}`;

    if (Number(fc.valor_dinheiro || 0) > 0) {
      items.push({
        tipo: "ENTRADA",
        origem: "Entrada Caixa (Dinheiro)",
        descricao: `${periodoLabel}${fc.observacao ? ` • ${fc.observacao}` : ""}`,
        valor: Number(fc.valor_dinheiro),
        metodo: "dinheiro",
        data: fc.criado_em || fc.data_fim
      });
    }
    if (Number(fc.valor_cartao || 0) > 0) {
      items.push({
        tipo: "ENTRADA",
        origem: "Entrada Cartão",
        descricao: `${periodoLabel}${fc.observacao ? ` • ${fc.observacao}` : ""}`,
        valor: Number(fc.valor_cartao),
        metodo: "cartao",
        data: fc.criado_em || fc.data_fim
      });
    }
    if (Number(fc.valor_pix || 0) > 0) {
      items.push({
        tipo: "ENTRADA",
        origem: "Entrada Caixa (PIX)",
        descricao: `${periodoLabel}${fc.observacao ? ` • ${fc.observacao}` : ""}`,
        valor: Number(fc.valor_pix),
        metodo: "pix",
        data: fc.criado_em || fc.data_fim
      });
    }
  }

  // Saídas: Compras em Mercado
  for (const c of state.compras) {
    const metodoStr = getCompraFormaPagamento(c);
    const parc = Number(c.parcelas || 1);
    items.push({
      tipo: "SAIDA",
      origem: `Compra em Mercado (${parc}x)`,
      descricao: `${c.local_compra_nome || "Mercado"} • Por ${getUserDisplayName(userMap[c.comprador_id], "Equipe")}`,
      valor: Number(c.valor_total || 0),
      metodo: classifyMethod(metodoStr),
      data: c.criado_em
    });
  }

  // Saídas: Pagamentos a Fornecedores
  for (const pf of state.pagamentosForn) {
    items.push({
      tipo: "SAIDA",
      origem: "Pagamento a Fornecedor",
      descricao: `${fornMap[pf.fornecedor_id]?.nome || "Fornecedor"}${pf.observacao ? ` • ${pf.observacao}` : ""}`,
      valor: Number(pf.valor || 0),
      metodo: classifyMethod(pf.forma_pagamento),
      data: pf.data_pagamento || pf.criado_em
    });
  }

  // Saídas: Pagamentos e Vales de Funcionários (somente saídas financeiras; consumo de itens não sai do caixa)
  for (const pe of state.pagamentosFunc) {
    const metodo = classifyMethod(pe.forma_pagamento);
    if (metodo === "itens") continue;
    items.push({
      tipo: "SAIDA",
      origem: `Equipe (${pe.tipo_pagamento || "Pagamento"})`,
      descricao: `${getUserDisplayName(userMap[pe.usuario_id], "Funcionário")}${pe.observacao ? ` • ${pe.observacao}` : ""}`,
      valor: Number(pe.valor || 0),
      metodo,
      data: pe.data_pagamento || pe.criado_em
    });
  }

  items.sort((a, b) => new Date(b.data || 0).getTime() - new Date(a.data || 0).getTime());
  return items;
}

async function registrarEntradaCartaoDireta({ valor, dataRef, observacao }) {
  const d = dataRef || new Date().toISOString().slice(0, 10);
  const { error } = await supabase.from("fechamentos_caixa").insert({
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
  const entryCard = el("div", { class: "card" }, [
    el("h3", { class: "card-title", text: "➕ Adicionar Entrada por Cartão" })
  ]);

  const valCartaoInp = createMoneyInput({ placeholder: "1.000,00" });
  const dtCartaoInp = el("input", { type: "date", value: new Date().toISOString().slice(0, 10) });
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

  entryCard.append(
    el("div", { class: "grid-2" }, [
      el("div", { class: "form-group" }, [el("label", { text: "Valor de Entrada (R$)" }), valCartaoInp]),
      el("div", { class: "form-group" }, [el("label", { text: "Data" }), dtCartaoInp])
    ]),
    el("div", { class: "form-group" }, [el("label", { text: "Observação" }), obsCartaoInp]),
    btnAddCartao
  );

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

  const canvasEl = el("canvas", { id: "chart-cartao-financeiro", style: "max-height: 280px;" });
  const chartCard = el("div", { class: "card" }, [
    el("h3", { class: "card-title", text: "📈 Gráfico — Cartão (Entrada, Saída e Saldo)" }),
    canvasEl
  ]);

  container.append(entryCard, infoCards, chartCard);

  if (typeof window.Chart === "function") {
    state.charts.cartaoChart = new window.Chart(canvasEl.getContext("2d"), {
      type: "bar",
      data: {
        labels: ["Entrada", "Saída", "Saldo"],
        datasets: [
          {
            label: "Cartão (R$)",
            data: [entCartao, saiCartao, saldoCartao],
            backgroundColor: ["#16a34a", "#dc2626", "#2563eb"]
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } }
      }
    });
  } else {
    chartCard.append(
      el("p", {
        class: "page-subtitle",
        style: "margin-top:0.5rem;",
        text: `Entrada: ${formatMoney(entCartao)} | Saída: ${formatMoney(saiCartao)} | Saldo: ${formatMoney(saldoCartao)}`
      })
    );
  }

  const cartaoMovs = allMovs.filter((m) => m.metodo === "cartao");
  const movCard = el("div", { class: "card" }, [el("h3", { class: "card-title", text: "Extrato em Cartão" })]);
  if (!cartaoMovs.length) {
    movCard.append(el("p", { class: "page-subtitle", text: "Nenhum lançamento em Cartão até o momento." }));
  } else {
    for (const mv of cartaoMovs) {
      const isIn = mv.tipo === "ENTRADA";
      movCard.append(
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
  container.append(movCard);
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
  const totalDividaForn = state.fornecedores
    .filter((f) => f.ativo !== false)
    .reduce((acc, f) => acc + Number(f.saldo_devedor || 0), 0);

  container.append(
    el("div", { class: "page-header" }, [
      el("div", {}, [
        el("h2", { class: "page-title", text: "💰 Financeiro, Fechamento de Caixa & Fornecedores" }),
        el("p", { class: "page-subtitle", text: "Entradas e saídas em Dinheiro, Cartão e PIX e pagamento de fornecedores" })
      ])
    ])
  );

  // Sub-abas de gerenciamento de dinheiro
  const moneyTabs = [
    { id: "resumo", label: "📊 Resumo Geral" },
    { id: "caixa", label: "🧾 Fechamento de Caixa" },
    { id: "dinheiro", label: `💵 Dinheiro (${formatMoney(saldoDinheiro)})` },
    { id: "cartao", label: `💳 Cartão (${formatMoney(saldoCartao)})` },
    { id: "pix", label: `⚡ PIX (${formatMoney(saldoPix)})` }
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

  // Formulário de Fechamento de Caixa (visível em Resumo e na aba Fechamento de Caixa)
  if (state.financeSubTab === "caixa" || state.financeSubTab === "resumo") {
    const hoje = new Date().toISOString().slice(0, 10);
    const caixaCard = el("div", { class: "card" }, [
      el("h3", { class: "card-title", text: "🧾 Fechamento de Caixa (Por Dia ou Período)" }),
      el("p", { class: "page-subtitle", style: "margin-bottom:0.65rem;", text: "Para um único dia, deixe a Data Inicial e Data Final iguais." })
    ]);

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

        const { error } = await supabase.from("fechamentos_caixa").insert({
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

    caixaCard.append(
      el("div", { class: "grid-2" }, [
        el("div", { class: "form-group" }, [el("label", { text: "Data Inicial" }), dtIni]),
        el("div", { class: "form-group" }, [el("label", { text: "Data Final" }), dtFim])
      ]),
      el("div", { class: "grid-3" }, [
        el("div", { class: "form-group" }, [el("label", { text: "💵 Entrou em Dinheiro (R$)" }), inDinheiro]),
        el("div", { class: "form-group" }, [el("label", { text: "💳 Entrou em Cartão (R$)" }), inCartao]),
        el("div", { class: "form-group" }, [el("label", { text: "⚡ Entrou em PIX (R$)" }), inPix])
      ]),
      el("div", { class: "form-group" }, [el("label", { text: "Observação (opcional)" }), inObs]),
      btnSalvarCaixa
    );
    container.append(caixaCard);
  }

  if (state.financeSubTab === "resumo") {
    container.append(
      el("div", { class: "stats-grid" }, [
        el("div", { class: "stat-box" }, [el("div", { class: "stat-label", text: "Total Entradas (Caixa)" }), el("div", { class: "stat-value", style: "color:var(--success);", text: formatMoney(totalEntradas) })]),
        el("div", { class: "stat-box" }, [el("div", { class: "stat-label", text: "Total Saídas" }), el("div", { class: "stat-value", style: "color:var(--danger);", text: formatMoney(totalSaidas) })]),
        el("div", { class: "stat-box" }, [el("div", { class: "stat-label", text: "Saldo Líquido" }), el("div", { class: "stat-value", text: formatMoney(totalEntradas - totalSaidas) })]),
        el("div", { class: "stat-box" }, [el("div", { class: "stat-label", text: "A Pagar Fornecedores" }), el("div", { class: "stat-value", style: "color:var(--danger);", text: formatMoney(totalDividaForn) })])
      ]),
      el("div", { class: "stats-grid" }, [
        el("div", { class: "stat-box" }, [el("div", { class: "stat-label", text: "💵 Saldo Dinheiro" }), el("div", { class: "stat-value", text: formatMoney(saldoDinheiro) })]),
        el("div", { class: "stat-box" }, [el("div", { class: "stat-label", text: "💳 Saldo Cartão" }), el("div", { class: "stat-value", text: formatMoney(saldoCartao) })]),
        el("div", { class: "stat-box" }, [el("div", { class: "stat-label", text: "⚡ Saldo PIX" }), el("div", { class: "stat-value", text: formatMoney(saldoPix) })])
      ])
    );
  } else if (state.financeSubTab === "caixa") {
    const histCaixaCard = el("div", { class: "card" }, [
      el("h3", { class: "card-title", text: "📅 Fechamentos de Caixa Registrados" })
    ]);
    if (!state.fechamentosCaixa.length) {
      histCaixaCard.append(el("p", { class: "page-subtitle", text: "Nenhum fechamento registrado ainda." }));
    } else {
      for (const fc of state.fechamentosCaixa) {
        const totalDia = Number(fc.valor_dinheiro || 0) + Number(fc.valor_cartao || 0) + Number(fc.valor_pix || 0);
        const periodo = fc.data_inicio === fc.data_fim
          ? formatDateBR(fc.data_inicio)
          : `${formatDateBR(fc.data_inicio)} até ${formatDateBR(fc.data_fim)}`;

        histCaixaCard.append(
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
    container.append(histCaixaCard);
  } else if (state.financeSubTab === "cartao") {
    renderCartaoFinanceView(container, allMovs, entCartao, saiCartao, saldoCartao);
  } else {
    const filteredMovs = allMovs.filter((m) => m.metodo === state.financeSubTab);
    const tabNames = { pix: "PIX", dinheiro: "Dinheiro" };
    const ent = sumBy(state.financeSubTab, "ENTRADA");
    const sai = sumBy(state.financeSubTab, "SAIDA");

    container.append(
      el("div", { class: "stats-grid" }, [
        el("div", { class: "stat-box" }, [el("div", { class: "stat-label", text: `Entradas (${tabNames[state.financeSubTab]})` }), el("div", { class: "stat-value", style: "color:var(--success);", text: formatMoney(ent) })]),
        el("div", { class: "stat-box" }, [el("div", { class: "stat-label", text: `Saídas (${tabNames[state.financeSubTab]})` }), el("div", { class: "stat-value", style: "color:var(--danger);", text: formatMoney(sai) })]),
        el("div", { class: "stat-box" }, [el("div", { class: "stat-label", text: `Saldo (${tabNames[state.financeSubTab]})` }), el("div", { class: "stat-value", text: formatMoney(ent - sai) })])
      ])
    );

    const movCard = el("div", { class: "card" }, [
      el("h3", { class: "card-title", text: `Extrato em ${tabNames[state.financeSubTab]}` })
    ]);

    if (!filteredMovs.length) {
      movCard.append(el("p", { class: "page-subtitle", text: `Nenhum lançamento em ${tabNames[state.financeSubTab]} até o momento.` }));
    } else {
      for (const mv of filteredMovs) {
        const isIn = mv.tipo === "ENTRADA";
        movCard.append(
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
    container.append(movCard);
  }

  // Pagar Fornecedor diretamente na aba Financeiro
  const fornCard = el("div", { class: "card" }, [
    el("h3", { class: "card-title", text: "🏭 Pagar Fornecedor / Saldo Devedor" })
  ]);

  const ativosForn = state.fornecedores.filter((f) => f.ativo !== false);
  if (!ativosForn.length) {
    fornCard.append(el("p", { class: "page-subtitle", text: "Nenhum fornecedor cadastrado." }));
  } else {
    for (const f of ativosForn) {
      const saldo = Number(f.saldo_devedor || 0);
      const rawFone = getFornecedorPhone(f);
      fornCard.append(
        el("div", { class: "item-row" }, [
          el("div", { class: "item-top" }, [
            el("div", {}, [
              el("strong", { text: f.nome }),
              el("div", { class: "page-subtitle", text: `WhatsApp: ${rawFone ? `+${normalizePhoneBR(rawFone)}` : "Não informado"}` })
            ]),
            el("div", { style: "display:flex; gap:0.45rem; align-items:center; flex-wrap:wrap;" }, [
              el("span", {
                class: `badge ${saldo > 0 ? "badge-danger" : "badge-success"}`,
                text: `Deve: ${formatMoney(saldo)}`
              }),
              el("button", {
                type: "button",
                class: "btn btn-success btn-sm",
                text: "Pagar Fornecedor",
                onClick: () => abrirModalPagamentoFornecedor(f)
              })
            ])
          ])
        ])
      );
    }
  }
  container.append(fornCard);
}

function renderAdminCadastros(container) {
  container.append(el("h2", { class: "page-title", style: "margin-bottom:0.85rem;", text: "Configurações e Cadastros" }));

  const diasCard = el("div", { class: "card" }, [el("h3", { class: "card-title", text: "Prazo de Alerta de Conferência Desatualizada (!)" })]);
  const diasInp = el("input", { type: "number", min: "1", max: "90", value: String(state.staleDays), style: "max-width:140px;" });
  const btnDias = el("button", {
    type: "button",
    class: "btn btn-primary btn-sm",
    text: "Aplicar Prazo",
    onClick: () => {
      state.staleDays = Math.max(Number(diasInp.value || 7), 1);
      showToast(`Alerta configurado para ${state.staleDays} dia(s).`, "success");
      renderMain();
    }
  });
  diasCard.append(
    el("div", { style: "display:flex; gap:0.6rem; align-items:center;" }, [
      el("span", { class: "page-subtitle", text: "Marcar como desatualizado após (dias):" }),
      diasInp,
      btnDias
    ])
  );
  container.append(diasCard);
}

// ==================== INICIALIZAÇÃO ====================
async function init() {
  registerSW();
  const { data } = await supabase.auth.getSession();
  if (data?.session) {
    await handleAuthenticated(data.session);
  }
}

init();
