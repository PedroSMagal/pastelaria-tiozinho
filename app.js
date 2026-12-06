import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { SUPABASE_URL, SUPABASE_ANON_KEY, INTERNAL_EMAIL_DOMAIN } from "./config.js";

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const supabaseAdminCreator = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { persistSession: false, autoRefreshToken: false }
});

const state = {
  user: null,
  profile: null,
  config: { dias_estoque_desatualizado: 7 },
  setores: [],
  categorias: [],
  unidades: [],
  fornecedores: [],
  formasPagamento: [],
  produtos: [],
  currentTab: null,
  activeChart: null
};

const $ = (sel) => document.querySelector(sel);

function showToast(msg, type = "info") {
  const container = $("#toast-container");
  const el = document.createElement("div");
  el.className = `toast toast-${type}`;
  el.textContent = msg;
  container.appendChild(el);
  setTimeout(() => el.remove(), 4000);
}

function openModal(title, htmlContent) {
  $("#modal-title").textContent = title;
  $("#modal-body").innerHTML = htmlContent;
  $("#modal-overlay").classList.remove("hidden");
}

function closeModal() {
  $("#modal-overlay").classList.add("hidden");
  $("#modal-body").innerHTML = "";
}

$("#modal-close").addEventListener("click", closeModal);
$("#modal-overlay").addEventListener("click", (e) => {
  if (e.target.id === "modal-overlay") closeModal();
});

const fmtMoney = (v) => Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const fmtDate = (iso) => iso ? new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "Nunca";

function isStale(ultimaConferencia) {
  if (!ultimaConferencia) return true;
  const diffDays = (Date.now() - new Date(ultimaConferencia).getTime()) / (1000 * 60 * 60 * 24);
  return diffDays >= state.config.dias_estoque_desatualizado;
}

function usernameToEmail(username) {
  const clean = username.trim().toLowerCase().replace(/\s+/g, "");
  return clean.includes("@") ? clean : `${clean}${INTERNAL_EMAIL_DOMAIN}`;
}

$("#login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = $("#btn-login");
  btn.disabled = true;
  btn.textContent = "Entrando...";

  try {
    const email = usernameToEmail($("#login-username").value);
    const password = $("#login-password").value;

    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw new Error("Usuário ou senha/PIN inválidos.");

    await initSession();
  } catch (err) {
    showToast(err.message, "error");
  } finally {
    btn.disabled = false;
    btn.textContent = "Entrar no Sistema";
  }
});

$("#btn-logout").addEventListener("click", async () => {
  await supabase.auth.signOut();
  state.user = null;
  state.profile = null;
  $("#app-shell").classList.add("hidden");
  $("#login-screen").classList.remove("hidden");
});

async function initSession() {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return;

  state.user = session.user;

  const { data: perfil, error } = await supabase
    .from("usuarios")
    .select("*, setores(nome)")
    .eq("id", session.user.id)
    .single();

  if (error || !perfil || !perfil.ativo) {
    await supabase.auth.signOut();
    showToast("Conta inativa ou sem permissão configurada.", "error");
    return;
  }

  state.profile = perfil;
  await loadBaseDictionaries();

  $("#login-screen").classList.add("hidden");
  $("#app-shell").classList.remove("hidden");

  const roleLabels = { admin: "Administrador", comprador: "Comprador", funcionario: "Funcionário" };
  const setorTxt = perfil.setores?.nome ? ` • ${perfil.setores.nome}` : "";
  $("#user-badge").textContent = `${perfil.nome_completo} (${roleLabels[perfil.perfil]}${setorTxt})`;

  buildNavigation();
}

async function loadBaseDictionaries() {
  const [cfg, set, cat, uni, pag] = await Promise.all([
    supabase.from("configuracoes").select("*").eq("id", 1).single(),
    supabase.from("setores").select("*").eq("ativo", true).order("nome"),
    supabase.from("categorias").select("*").order("nome"),
    supabase.from("unidades_medida").select("*").order("sigla"),
    supabase.from("formas_pagamento").select("*").order("nome")
  ]);

  if (cfg.data) state.config = cfg.data;
  state.setores = set.data || [];
  state.categorias = cat.data || [];
  state.unidades = uni.data || [];
  state.formasPagamento = pag.data || [];

  if (state.profile.perfil === "admin") {
    const forn = await supabase.from("fornecedores").select("*").order("nome");
    state.fornecedores = forn.data || [];
  }
}

async function fetchProdutos() {
  const { data, error } = await supabase
    .from("produtos")
    .select("*, categorias(nome), unidades_medida(sigla), setores(nome), fornecedores(nome, whatsapp, mensagem_padrao)")
    .order("nome");
  if (error) showToast("Erro ao carregar produtos.", "error");
  state.produtos = data || [];
  return state.produtos;
}

function buildNavigation() {
  const role = state.profile.perfil;
  let tabs = [];

  if (role === "funcionario") {
    tabs = [
      { id: "conferencia", icon: "📋", label: "Conferir Estoque" },
      { id: "estoque_view", icon: "📦", label: "Consultar Produtos" },
      { id: "minhas_conf", icon: "🕒", label: "Meu Histórico" }
    ];
  } else if (role === "comprador") {
    tabs = [
      { id: "mercado", icon: "🛒", label: "Lista de Mercado" },
      { id: "minhas_compras", icon: "🧾", label: "Compras Feitas" }
    ];
  } else if (role === "admin") {
    tabs = [
      { id: "dashboard", icon: "📊", label: "Início" },
      { id: "necessidades", icon: "⚡", label: "Aprovar Compras" },
      { id: "mercado", icon: "🛒", label: "Mercado" },
      { id: "fornecedores", icon: "🚚", label: "Fornecedores" },
      { id: "conferencia", icon: "📋", label: "Conferência" },
      { id: "produtos", icon: "🥟", label: "Produtos" },
      { id: "financeiro", icon: "💰", label: "Financeiro" },
      { id: "relatorios", icon: "📈", label: "Consumo" },
      { id: "admin_cadastros", icon: "⚙️", label: "Cadastros" }
    ];
  }

  const nav = $("#main-nav");
  nav.innerHTML = tabs
    .map((t) => `<button class="nav-btn" data-tab="${t.id}"><span>${t.icon}</span> ${t.label}</button>`)
    .join("");

  nav.querySelectorAll(".nav-btn").forEach((btn) => {
    btn.addEventListener("click", () => navigateTo(btn.dataset.tab));
  });

  navigateTo(tabs[0].id);
}

async function navigateTo(tabId) {
  state.currentTab = tabId;
  document.querySelectorAll(".nav-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.tab === tabId);
  });

  if (state.activeChart) {
    state.activeChart.destroy();
    state.activeChart = null;
  }

  const main = $("#main-content");
  main.innerHTML = `<p style="text-align:center;padding:2rem;color:var(--text-muted)">Carregando...</p>`;

  const routes = {
    dashboard: renderDashboardAdm,
    conferencia: renderConferencia,
    estoque_view: renderConsultaEstoque,
    minhas_conf: renderMinhasConferencias,
    necessidades: renderAprovacaoCompras,
    mercado: renderComprasMercado,
    minhas_compras: renderMinhasCompras,
    fornecedores: renderFornecedores,
    produtos: renderProdutosAdm,
    financeiro: renderFinanceiro,
    relatorios: renderRelatoriosConsumo,
    admin_cadastros: renderCadastrosGerais
  };

  if (routes[tabId]) await routes[tabId]();
}

async function renderDashboardAdm() {
  await fetchProdutos();
  const ativos = state.produtos.filter((p) => p.ativo);
  const baixos = ativos.filter((p) => Number(p.quantidade_atual) < Number(p.limite_minimo));
  const desatualizados = ativos.filter((p) => isStale(p.ultima_conferencia));

  const inicioMes = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString();

  const [necRes, pedRes, pagRes] = await Promise.all([
    supabase.from("necessidades_compra").select("id, status, fonte").in("status", ["PENDENTE", "APROVADA"]),
    supabase.from("pedidos_fornecedor").select("id").in("status", ["AGUARDANDO_SOLICITACAO", "SOLICITADO", "AGUARDANDO_ENTREGA"]),
    supabase.from("pagamentos").select("valor").gte("data_pagamento", inicioMes)
  ]);

  const pendentesAprovacao = (necRes.data || []).filter((n) => n.status === "PENDENTE").length;
  const mercadoAguardando = (necRes.data || []).filter((n) => n.status === "APROVADA" && n.fonte === "MERCADO").length;
  const pedidosAbertos = (pedRes.data || []).length;
  const totalMes = (pagRes.data || []).reduce((acc, p) => acc + Number(p.valor), 0);

  $("#main-content").innerHTML = `
    <div class="section-header">
      <h2>Painel Administrativo</h2>
    </div>

    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-label">Produtos Ativos</div>
        <div class="kpi-value">${ativos.length}</div>
      </div>
      <div class="kpi-card ${baixos.length ? "danger" : "success"}">
        <div class="kpi-label">Abaixo do Mínimo</div>
        <div class="kpi-value">${baixos.length}</div>
      </div>
      <div class="kpi-card ${desatualizados.length ? "warning" : ""}">
        <div class="kpi-label">Conferência Atrasada</div>
        <div class="kpi-value">${desatualizados.length}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Mercado Aguardando</div>
        <div class="kpi-value">${mercadoAguardando}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Pedidos Fornecedor</div>
        <div class="kpi-value">${pedidosAbertos}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Gasto no Mês</div>
        <div class="kpi-value" style="font-size:1.25rem">${fmtMoney(totalMes)}</div>
      </div>
    </div>

    <h3 style="margin-bottom:0.65rem;font-size:1rem">Acesso Rápido</h3>
    <div class="shortcut-grid">
      <button class="shortcut-btn" data-go="necessidades"><span>⚡</span>Aprovar (${pendentesAprovacao})</button>
      <button class="shortcut-btn" data-go="conferencia"><span>📋</span>Conferência</button>
      <button class="shortcut-btn" data-go="mercado"><span>🛒</span>Mercado</button>
      <button class="shortcut-btn" data-go="fornecedores"><span>🚚</span>Fornecedores</button>
      <button class="shortcut-btn" data-go="financeiro"><span>💰</span>Financeiro</button>
      <button class="shortcut-btn" data-go="produtos"><span>🥟</span>Produtos</button>
      <button class="shortcut-btn" data-go="relatorios"><span>📈</span>Consumo</button>
      <button class="shortcut-btn" data-go="admin_cadastros"><span>👥</span>Usuários/Config</button>
    </div>

    ${baixos.length ? `
      <h3 style="margin-bottom:0.5rem;color:var(--danger)">⚠️ Produtos Abaixo do Mínimo</h3>
      ${baixos.map((p) => `
        <div class="card card-low">
          <div class="card-top">
            <div>
              <div class="card-title">${p.nome}</div>
              <div class="card-meta">${p.setores?.nome} • ${p.categorias?.nome} • Fonte: ${p.fonte}</div>
            </div>
            <span class="badge badge-danger">Atual: ${p.quantidade_atual} / Mín: ${p.limite_minimo} ${p.unidades_medida?.sigla}</span>
          </div>
        </div>
      `).join("")}
    ` : ""}
  `;

  $("#main-content").querySelectorAll(".shortcut-btn").forEach((b) => {
    b.addEventListener("click", () => navigateTo(b.dataset.go));
  });
}

async function renderConferencia() {
  await fetchProdutos();
  const defaultSetor = state.profile.setor_id || (state.setores[0]?.id ?? "");

  $("#main-content").innerHTML = `
    <div class="section-header">
      <h2>Conferência Física de Estoque</h2>
    </div>
    <p style="font-size:0.9rem;color:var(--text-muted);margin-bottom:0.85rem">
      Informe a quantidade exata que existe fisicamente agora. O valor informado <strong>substitui</strong> o estoque anterior.
    </p>
    <div class="filter-bar">
      <select id="conf-setor-filter">
        <option value="TODOS">Todos os Setores</option>
        ${state.setores.map((s) => `<option value="${s.id}" ${s.id === defaultSetor ? "selected" : ""}>Setor: ${s.nome}</option>`).join("")}
      </select>
      <input type="search" id="conf-search" placeholder="Buscar produto..." />
    </div>
    <div id="conf-list"></div>
  `;

  const renderList = () => {
    const setorId = $("#conf-setor-filter").value;
    const term = $("#conf-search").value.toLowerCase();

    const lista = state.produtos.filter((p) => {
      if (!p.ativo) return false;
      if (setorId !== "TODOS" && p.setor_id !== setorId) return false;
      if (term && !p.nome.toLowerCase().includes(term)) return false;
      return true;
    });

    if (!lista.length) {
      $("#conf-list").innerHTML = `<div class="card">Nenhum produto encontrado neste setor.</div>`;
      return;
    }

    $("#conf-list").innerHTML = lista.map((p) => {
      const low = Number(p.quantidade_atual) < Number(p.limite_minimo);
      const stale = isStale(p.ultima_conferencia);
      const cardClass = low ? "card-low" : stale ? "card-stale" : "card-ok";

      return `
        <div class="card ${cardClass}">
          <div class="card-top">
            <div>
              <div class="card-title">${p.nome}</div>
              <div class="card-meta">${p.categorias?.nome} • Setor: ${p.setores?.nome}</div>
              <div class="card-meta">Última conf.: ${fmtDate(p.ultima_conferencia)}</div>
            </div>
            <div style="text-align:right">
              <span class="badge ${low ? "badge-danger" : "badge-neutral"}">
                Sistema: ${p.quantidade_atual} ${p.unidades_medida?.sigla}
              </span>
              ${stale ? `<br><span class="badge badge-warning" style="margin-top:4px">Desatualizado</span>` : ""}
            </div>
          </div>
          <div class="inline-action">
            <input type="number" step="0.01" min="0" placeholder="Qtd física" id="inp-conf-${p.id}" />
            <span style="font-weight:700">${p.unidades_medida?.sigla}</span>
            <button class="btn btn-primary btn-save-conf" data-id="${p.id}" data-nome="${p.nome}" data-sigla="${p.unidades_medida?.sigla}">
              Salvar
            </button>
          </div>
        </div>
      `;
    }).join("");

    document.querySelectorAll(".btn-save-conf").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.dataset.id;
        const valStr = $(`#inp-conf-${id}`).value;
        if (valStr === "" || Number(valStr) < 0) {
          showToast("Digite uma quantidade física válida.", "error");
          return;
        }
        const qtd = Number(valStr);
        if (!confirm(`Confirmar estoque físico de ${qtd} ${btn.dataset.sigla} para "${btn.dataset.nome}"?`)) return;

        btn.disabled = true;
        const { error } = await supabase.rpc("rpc_registrar_conferencia", {
          p_produto_id: id,
          p_quantidade_informada: qtd
        });

        if (error) {
          showToast(error.message, "error");
          btn.disabled = false;
        } else {
          showToast(`Conferência de ${btn.dataset.nome} salva!`, "success");
          await fetchProdutos();
          renderList();
        }
      });
    });
  };

  $("#conf-setor-filter").addEventListener("change", renderList);
  $("#conf-search").addEventListener("input", renderList);
  renderList();
}

async function renderConsultaEstoque() {
  await fetchProdutos();
  const ativos = state.produtos.filter((p) => p.ativo);
  $("#main-content").innerHTML = `
    <div class="section-header"><h2>Estoque Atual</h2></div>
    ${ativos.map((p) => {
      const low = Number(p.quantidade_atual) < Number(p.limite_minimo);
      const stale = isStale(p.ultima_conferencia);
      return `
        <div class="card ${low ? "card-low" : stale ? "card-stale" : ""}">
          <div class="card-top">
            <div>
              <div class="card-title">${p.nome}</div>
              <div class="card-meta">${p.setores?.nome} • ${p.categorias?.nome}</div>
            </div>
            <div style="text-align:right">
              <strong>${p.quantidade_atual} ${p.unidades_medida?.sigla}</strong>
              <div class="card-meta">Mín: ${p.limite_minimo}</div>
              ${low ? `<span class="badge badge-danger">Estoque Baixo</span>` : ""}
              ${stale ? `<span class="badge badge-warning">Desatualizado</span>` : ""}
            </div>
          </div>
        </div>
      `;
    }).join("")}
  `;
}

async function renderMinhasConferencias() {
  const { data } = await supabase
    .from("conferencias")
    .select("*, produtos(nome, unidades_medida(sigla))")
    .eq("usuario_id", state.user.id)
    .order("criado_em", { ascending: false })
    .limit(50);

  $("#main-content").innerHTML = `
    <div class="section-header"><h2>Minhas Conferências Recentes</h2></div>
    ${(data || []).length ? data.map((c) => `
      <div class="card">
        <div class="card-top">
          <div>
            <div class="card-title">${c.produtos?.nome}</div>
            <div class="card-meta">${fmtDate(c.criado_em)}</div>
          </div>
          <div style="text-align:right">
            <span class="badge badge-neutral">Antes: ${c.quantidade_anterior}</span>
            <span class="badge badge-success">Informado: ${c.quantidade_informada} ${c.produtos?.unidades_medida?.sigla}</span>
          </div>
        </div>
      </div>
    `).join("") : `<div class="card">Nenhuma conferência registrada ainda.</div>`}
  `;
}

async function renderAprovacaoCompras() {
  const { data: necessidades } = await supabase
    .from("necessidades_compra")
    .select("*, produtos(nome, quantidade_atual, limite_minimo, categorias(nome), unidades_medida(sigla), fornecedores(nome))")
    .in("status", ["PENDENTE", "ADIADA", "APROVADA"])
    .order("criado_em", { ascending: false });

  const lista = necessidades || [];

  $("#main-content").innerHTML = `
    <div class="section-header">
      <h2>Necessidades de Compra Automáticas</h2>
    </div>
    <p style="font-size:0.9rem;color:var(--text-muted);margin-bottom:1rem">
      Produtos abaixo do mínimo entram aqui automaticamente. Ajuste a quantidade se desejar e aprove para liberar ao Comprador (Mercado) ou Pedidos (Fornecedor).
    </p>
    ${!lista.length ? `<div class="card">Nenhuma necessidade de compra aberta no momento.</div>` : ""}
    ${lista.map((n) => {
      const p = n.produtos;
      const sigla = p?.unidades_medida?.sigla || "";
      const qtdBase = n.quantidade_aprovada ?? n.quantidade_sugerida;
      return `
        <div class="card ${n.status === "PENDENTE" ? "card-low" : ""}">
          <div class="card-top">
            <div>
              <div class="card-title">${p?.nome}</div>
              <div class="card-meta">
                Categoria: ${p?.categorias?.nome} • Fonte: <strong>${n.fonte}</strong>
                ${p?.fornecedores?.nome ? `(${p.fornecedores.nome})` : ""}
              </div>
              <div class="card-meta">Estoque atual: ${p?.quantidade_atual} ${sigla} | Mínimo: ${p?.limite_minimo} ${sigla}</div>
            </div>
            <span class="badge ${n.status === "APROVADA" ? "badge-success" : n.status === "ADIADA" ? "badge-warning" : "badge-danger"}">
              ${n.status}
            </span>
          </div>

          <div class="inline-action" style="flex-wrap:wrap">
            <label style="font-size:0.85rem;font-weight:700">Qtd:</label>
            <input type="number" step="0.01" min="0.1" id="nec-qtd-${n.id}" value="${qtdBase}" />
            <span>${sigla}</span>
            <button class="btn btn-success btn-sm btn-nec-act" data-id="${n.id}" data-act="APROVADA">✓ Aprovar</button>
            <button class="btn btn-gold btn-sm btn-nec-act" data-id="${n.id}" data-act="ADIADA">⏸ Adiar</button>
            <button class="btn btn-light btn-sm btn-nec-act" data-id="${n.id}" data-act="CANCELADA">✕ Não Comprar</button>
          </div>
        </div>
      `;
    }).join("")}
  `;

  document.querySelectorAll(".btn-nec-act").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.dataset.id;
      const status = btn.dataset.act;
      const qtd = Number($(`#nec-qtd-${id}`).value);

      if (status === "APROVADA" && qtd <= 0) {
        showToast("Quantidade deve ser maior que zero.", "error");
        return;
      }

      const updateData = { status, atualizado_em: new Date().toISOString() };
      if (status === "APROVADA") {
        updateData.quantidade_aprovada = qtd;
        updateData.aprovado_por = state.user.id;
      }

      const { error } = await supabase.from("necessidades_compra").update(updateData).eq("id", id);
      if (error) {
        showToast(error.message, "error");
      } else {
        showToast(`Status atualizado para ${status}!`, "success");
        renderAprovacaoCompras();
      }
    });
  });
}

async function renderComprasMercado() {
  const { data: itensAprovados, error } = await supabase
    .from("necessidades_compra")
    .select("*, produtos(id, nome, categorias(nome), unidades_medida(sigla))")
    .eq("fonte", "MERCADO")
    .eq("status", "APROVADA");

  if (error) {
    showToast("Erro ao buscar lista de compras.", "error");
    return;
  }

  const porCategoria = {};
  (itensAprovados || []).forEach((item) => {
    const cat = item.produtos?.categorias?.nome || "Geral";
    if (!porCategoria[cat]) porCategoria[cat] = [];
    porCategoria[cat].push(item);
  });

  $("#main-content").innerHTML = `
    <div class="section-header">
      <h2>🛒 Lista de Compras — Supermercado</h2>
    </div>
    ${!(itensAprovados || []).length ? `
      <div class="card">Nenhum item aprovado para compra no mercado no momento.</div>
    ` : `
      <p style="font-size:0.9rem;color:var(--text-muted);margin-bottom:1rem">
        Marque os itens comprados e informe a quantidade real adquirida. Itens não marcados ou comprados parcialmente permanecem na lista.
      </p>
      ${Object.entries(porCategoria).map(([cat, itens]) => `
        <h3 style="margin:1rem 0 0.5rem;color:var(--accent)">${cat}</h3>
        ${itens.map((n) => {
          const restante = Math.max(0, Number(n.quantidade_aprovada || n.quantidade_sugerida) - Number(n.quantidade_atendida || 0));
          const sigla = n.produtos?.unidades_medida?.sigla || "";
          return `
            <div class="card">
              <div class="card-top">
                <label style="display:flex;align-items:center;gap:0.65rem;cursor:pointer;font-weight:700;font-size:1.05rem">
                  <input type="checkbox" class="chk-mercado" data-nec="${n.id}" data-prod="${n.produtos.id}" style="width:24px;height:24px;min-height:24px" />
                  ${n.produtos.nome}
                </label>
                <span class="badge badge-warning">Solicitado: ${restante} ${sigla}</span>
              </div>
              <div class="inline-action">
                <span style="font-size:0.85rem">Qtd comprada:</span>
                <input type="number" step="0.01" min="0" id="mkt-qtd-${n.id}" value="${restante}" />
                <strong>${sigla}</strong>
              </div>
            </div>
          `;
        }).join("")}
      `).join("")}

      <div class="card" style="margin-top:1.25rem;border:2px solid var(--primary)">
        <h3 style="margin-bottom:0.75rem">Finalizar Compra e Pagamento</h3>
        <div class="form-group">
          <label>Valor Total da Compra (R$)</label>
          <input type="number" step="0.01" min="0.01" id="mkt-valor-total" placeholder="Ex: 450.00" />
        </div>

        <label style="font-size:0.88rem;font-weight:700;display:block;margin-bottom:0.4rem">Formas de Pagamento Utilizadas</label>
        <div id="pagamentos-rows"></div>
        <button type="button" class="btn btn-light btn-sm" id="btn-add-pag" style="margin-bottom:1rem">+ Adicionar outra forma de pagamento</button>

        <button type="button" class="btn btn-success btn-block btn-lg" id="btn-confirmar-compra">
          ✓ Confirmar Compra e Atualizar Estoque
        </button>
      </div>
    `}
  `;

  if (!(itensAprovados || []).length) return;

  const addPagamentoRow = () => {
    const row = document.createElement("div");
    row.className = "inline-action pag-row";
    row.style.marginBottom = "0.5rem";
    row.innerHTML = `
      <select class="pag-forma" style="flex:2">
        ${state.formasPagamento.filter((f) => f.ativo).map((f) => `<option value="${f.id}">${f.nome}</option>`).join("")}
      </select>
      <input type="number" step="0.01" min="0.01" class="pag-valor" placeholder="R$ 0,00" style="flex:1;max-width:none" />
      <button type="button" class="btn btn-danger btn-sm btn-del-pag">✕</button>
    `;
    row.querySelector(".btn-del-pag").addEventListener("click", () => row.remove());
    $("#pagamentos-rows").appendChild(row);
  };

  addPagamentoRow();
  $("#btn-add-pag").addEventListener("click", addPagamentoRow);

  $("#btn-confirmar-compra").addEventListener("click", async () => {
    const itens = [];
    document.querySelectorAll(".chk-mercado:checked").forEach((chk) => {
      const necId = chk.dataset.nec;
      const prodId = chk.dataset.prod;
      const qtd = Number($(`#mkt-qtd-${necId}`).value);
      if (qtd > 0) {
        itens.push({ necessidade_id: necId, produto_id: prodId, quantidade: qtd });
      }
    });

    if (!itens.length) {
      showToast("Marque pelo menos um produto comprado.", "error");
      return;
    }

    const valorTotal = Number($("#mkt-valor-total").value);
    if (valorTotal <= 0) {
      showToast("Informe o valor total da compra.", "error");
      return;
    }

    const pagamentos = [];
    let somaPag = 0;
    document.querySelectorAll(".pag-row").forEach((r) => {
      const formaId = r.querySelector(".pag-forma").value;
      const val = Number(r.querySelector(".pag-valor").value);
      if (val > 0) {
        pagamentos.push({ forma_pagamento_id: formaId, valor: val });
        somaPag += val;
      }
    });

    if (Math.abs(somaPag - valorTotal) > 0.01) {
      showToast(`A soma dos pagamentos (${fmtMoney(somaPag)}) deve ser igual ao total (${fmtMoney(valorTotal)}).`, "error");
      return;
    }

    if (!confirm(`Confirmar compra de ${itens.length} item(ns) no valor total de ${fmtMoney(valorTotal)}?`)) return;

    const btn = $("#btn-confirmar-compra");
    btn.disabled = true;

    const { error: rpcErr } = await supabase.rpc("rpc_finalizar_compra_mercado", {
      p_itens: itens,
      p_pagamentos: pagamentos,
      p_valor_total: valorTotal
    });

    if (rpcErr) {
      showToast(rpcErr.message, "error");
      btn.disabled = false;
    } else {
      showToast("Compra registrada e estoque atualizado com sucesso!", "success");
      renderComprasMercado();
    }
  });
}

async function renderMinhasCompras() {
  const { data } = await supabase
    .from("compras")
    .select("*, itens_compra(quantidade_comprada, produtos(nome, unidades_medida(sigla)))")
    .eq("comprador_id", state.user.id)
    .order("criado_em", { ascending: false })
    .limit(30);

  $("#main-content").innerHTML = `
    <div class="section-header"><h2>Minhas Compras Realizadas</h2></div>
    ${(data || []).length ? data.map((c) => `
      <div class="card">
        <div class="card-top">
          <strong>${fmtDate(c.criado_em)}</strong>
          <span class="badge badge-success">${fmtMoney(c.valor_total)}</span>
        </div>
        <ul style="padding-left:1.2rem;font-size:0.9rem;color:var(--text-muted)">
          ${(c.itens_compra || []).map((i) => `<li>${i.quantidade_comprada} ${i.produtos?.unidades_medida?.sigla} — ${i.produtos?.nome}</li>`).join("")}
        </ul>
      </div>
    `).join("") : `<div class="card">Nenhuma compra registrada ainda.</div>`}
  `;
}

async function renderFornecedores() {
  const [fornRes, necRes, pedRes] = await Promise.all([
    supabase.from("fornecedores").select("*").order("nome"),
    supabase.from("necessidades_compra")
      .select("*, produtos(id, nome, fornecedor_id, unidades_medida(sigla))")
      .eq("fonte", "FORNECEDOR")
      .in("status", ["PENDENTE", "APROVADA"]),
    supabase.from("pedidos_fornecedor")
      .select("*, fornecedores(nome, whatsapp), itens_pedido_fornecedor(*, produtos(nome, unidades_medida(sigla)))")
      .order("criado_em", { ascending: false })
      .limit(30)
  ]);

  state.fornecedores = fornRes.data || [];
  const necessidadesForn = necRes.data || [];
  const pedidos = pedRes.data || [];

  $("#main-content").innerHTML = `
    <div class="section-header">
      <h2>🚚 Fornecedores & Pedidos</h2>
      <button class="btn btn-primary btn-sm" id="btn-novo-forn">+ Novo Fornecedor</button>
    </div>

    <h3 style="margin:1rem 0 0.5rem">1. Gerar Pedido por Fornecedor (WhatsApp)</h3>
    ${state.fornecedores.filter((f) => f.ativo).map((f) => {
      const itensForn = necessidadesForn.filter((n) => n.produtos?.fornecedor_id === f.id);
      return `
        <div class="card">
          <div class="card-top">
            <div>
              <div class="card-title">${f.nome}</div>
              <div class="card-meta">WhatsApp: ${f.whatsapp} • ${f.produtos_fornecidos || ""}</div>
            </div>
            <button class="btn btn-light btn-sm btn-edit-forn" data-id="${f.id}">Editar</button>
          </div>
          ${itensForn.length ? `
            <div style="background:#fffbeb;padding:0.75rem;border-radius:8px;margin-top:0.5rem">
              <strong style="font-size:0.85rem;color:var(--accent)">Itens abaixo do mínimo:</strong>
              ${itensForn.map((n) => {
                const qtd = n.quantidade_aprovada ?? n.quantidade_sugerida;
                const sigla = n.produtos?.unidades_medida?.sigla;
                return `
                  <div class="inline-action">
                    <input type="checkbox" class="chk-forn-${f.id}" data-nec="${n.id}" data-prod="${n.produtos.id}" data-nome="${n.produtos.nome}" data-sigla="${sigla}" checked style="width:20px;height:20px;min-height:20px" />
                    <span style="flex:1">${n.produtos.nome}</span>
                    <input type="number" step="0.01" id="fqtd-${n.id}" value="${qtd}" style="max-width:90px" />
                    <span>${sigla}</span>
                  </div>
                `;
              }).join("")}
              <button class="btn btn-success btn-block btn-gerar-wpp" data-forn="${f.id}" style="margin-top:0.75rem">
                📲 Registrar Pedido e Abrir WhatsApp
              </button>
            </div>
          ` : `<p class="card-meta" style="margin-top:0.4rem">Nenhuma necessidade pendente para este fornecedor.</p>`}
        </div>
      `;
    }).join("")}

    <h3 style="margin:1.5rem 0 0.5rem">2. Acompanhamento e Recebimento de Pedidos</h3>
    ${pedidos.map((ped) => `
      <div class="card ${ped.status !== "RECEBIDO" && ped.status !== "CANCELADO" ? "card-stale" : ""}">
        <div class="card-top">
          <div>
            <div class="card-title">${ped.fornecedores?.nome}</div>
            <div class="card-meta">Criado em: ${fmtDate(ped.criado_em)}</div>
          </div>
          <span class="badge ${ped.status === "RECEBIDO" ? "badge-success" : "badge-warning"}">${ped.status}</span>
        </div>
        <ul style="padding-left:1.2rem;font-size:0.9rem;margin:0.5rem 0">
          ${(ped.itens_pedido_fornecedor || []).map((i) => `
            <li>${i.produtos?.nome}: Solicitado <strong>${i.quantidade_solicitada}</strong> | Recebido <strong>${i.quantidade_recebida}</strong> ${i.produtos?.unidades_medida?.sigla}</li>
          `).join("")}
        </ul>
        ${ped.status !== "RECEBIDO" && ped.status !== "CANCELADO" ? `
          <div class="inline-action" style="flex-wrap:wrap">
            <button class="btn btn-success btn-sm btn-receber-ped" data-ped="${ped.id}">✓ Confirmar Recebimento</button>
            <button class="btn btn-light btn-sm btn-status-ped" data-ped="${ped.id}" data-st="AGUARDANDO_ENTREGA">Marcar Aguardando Entrega</button>
            <button class="btn btn-danger btn-sm btn-status-ped" data-ped="${ped.id}" data-st="CANCELADO">Cancelar</button>
          </div>
        ` : ""}
      </div>
    `).join("")}
  `;

  $("#btn-novo-forn").addEventListener("click", () => openFornecedorModal());
  document.querySelectorAll(".btn-edit-forn").forEach((b) => {
    b.addEventListener("click", () => {
      const f = state.fornecedores.find((x) => x.id === b.dataset.id);
      openFornecedorModal(f);
    });
  });

  document.querySelectorAll(".btn-gerar-wpp").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const fornId = btn.dataset.forn;
      const forn = state.fornecedores.find((f) => f.id === fornId);
      const selecionados = [];

      document.querySelectorAll(`.chk-forn-${fornId}:checked`).forEach((chk) => {
        const necId = chk.dataset.nec;
        const qtd = Number($(`#fqtd-${necId}`).value);
        if (qtd > 0) {
          selecionados.push({
            necessidade_id: necId,
            produto_id: chk.dataset.prod,
            nome: chk.dataset.nome,
            sigla: chk.dataset.sigla,
            quantidade_solicitada: qtd
          });
        }
      });

      if (!selecionados.length) {
        showToast("Selecione pelo menos um produto.", "error");
        return;
      }

      const { data: ped, error } = await supabase
        .from("pedidos_fornecedor")
        .insert({ fornecedor_id: fornId, status: "SOLICITADO", criado_por: state.user.id })
        .select()
        .single();

      if (error) {
        showToast(error.message, "error");
        return;
      }

      await supabase.from("itens_pedido_fornecedor").insert(
        selecionados.map((s) => ({
          pedido_id: ped.id,
          produto_id: s.produto_id,
          necessidade_id: s.necessidade_id,
          quantidade_solicitada: s.quantidade_solicitada
        }))
      );

      for (const s of selecionados) {
        await supabase.from("necessidades_compra")
          .update({ status: "APROVADA", quantidade_aprovada: s.quantidade_solicitada, aprovado_por: state.user.id })
          .eq("id", s.necessidade_id);
      }

      const linhas = selecionados.map((s) => `- ${s.quantidade_solicitada} ${s.sigla} de ${s.nome}`).join("\n");
      const texto = `${forn.mensagem_padrao}\n${linhas}\n\nPoderia confirmar a disponibilidade e a previsão de entrega?`;
      const fone = forn.whatsapp.replace(/\D/g, "");
      window.open(`https://wa.me/${fone}?text=${encodeURIComponent(texto)}`, "_blank");

      showToast("Pedido registrado! Estoque será atualizado ao confirmar o recebimento.", "success");
      renderFornecedores();
    });
  });

  document.querySelectorAll(".btn-status-ped").forEach((b) => {
    b.addEventListener("click", async () => {
      await supabase.from("pedidos_fornecedor").update({ status: b.dataset.st }).eq("id", b.dataset.ped);
      renderFornecedores();
    });
  });

  document.querySelectorAll(".btn-receber-ped").forEach((b) => {
    b.addEventListener("click", () => {
      const ped = pedidos.find((p) => p.id === b.dataset.ped);
      openRecebimentoModal(ped);
    });
  });
}

function openFornecedorModal(f = null) {
  openModal(f ? "Editar Fornecedor" : "Novo Fornecedor", `
    <form id="form-forn">
      <div class="form-group"><label>Nome</label><input id="fn-nome" value="${f?.nome || ""}" required /></div>
      <div class="form-group"><label>WhatsApp (com DDD, ex: 5573999990000)</label><input id="fn-wpp" value="${f?.whatsapp || ""}" required /></div>
      <div class="form-group"><label>Produtos Fornecidos</label><input id="fn-prods" value="${f?.produtos_fornecidos || ""}" /></div>
      <div class="form-group"><label>Mensagem Padrão</label><textarea id="fn-msg" rows="2">${f?.mensagem_padrao || "Olá! Gostaria de fazer um pedido para a Pastelaria do Tiozinho:"}</textarea></div>
      <div class="form-group"><label>Observações</label><textarea id="fn-obs" rows="2">${f?.observacoes || ""}</textarea></div>
      <button type="submit" class="btn btn-primary btn-block">Salvar Fornecedor</button>
    </form>
  `);

  $("#form-forn").addEventListener("submit", async (e) => {
    e.preventDefault();
    const payload = {
      nome: $("#fn-nome").value.trim(),
      whatsapp: $("#fn-wpp").value.trim(),
      produtos_fornecidos: $("#fn-prods").value.trim(),
      mensagem_padrao: $("#fn-msg").value.trim(),
      observacoes: $("#fn-obs").value.trim()
    };
    const res = f
      ? await supabase.from("fornecedores").update(payload).eq("id", f.id)
      : await supabase.from("fornecedores").insert(payload);

    if (res.error) showToast(res.error.message, "error");
    else {
      showToast("Fornecedor salvo!", "success");
      closeModal();
      renderFornecedores();
    }
  });
}

function openRecebimentoModal(ped) {
  openModal(`Receber Pedido — ${ped.fornecedores?.nome}`, `
    <form id="form-rec-ped">
      <p style="font-size:0.85rem;color:var(--text-muted);margin-bottom:0.75rem">
        Informe as quantidades efetivamente entregues (permite recebimento parcial).
      </p>
      ${ped.itens_pedido_fornecedor.map((i) => {
        const falta = Math.max(0, Number(i.quantidade_solicitada) - Number(i.quantidade_recebida));
        return `
          <div class="form-group">
            <label>${i.produtos?.nome} (Falta receber: ${falta} ${i.produtos?.unidades_medida?.sigla})</label>
            <input type="number" step="0.01" min="0" class="rec-qtd" data-item="${i.id}" data-prod="${i.produto_id}" data-nec="${i.necessidade_id || ""}" value="${falta}" />
          </div>
        `;
      }).join("")}
      <div class="form-group">
        <label>Valor Pago neste Recebimento (R$)</label>
        <input type="number" step="0.01" min="0" id="rec-valor" value="0" required />
      </div>
      <div class="form-group">
        <label>Forma de Pagamento</label>
        <select id="rec-forma">
          ${state.formasPagamento.filter((f) => f.ativo).map((f) => `<option value="${f.id}">${f.nome}</option>`).join("")}
        </select>
      </div>
      <button type="submit" class="btn btn-success btn-block">Confirmar Entrada no Estoque</button>
    </form>
  `);

  $("#form-rec-ped").addEventListener("submit", async (e) => {
    e.preventDefault();
    const itens = [];
    document.querySelectorAll(".rec-qtd").forEach((inp) => {
      const q = Number(inp.value);
      if (q > 0) {
        itens.push({
          item_pedido_id: inp.dataset.item,
          produto_id: inp.dataset.prod,
          necessidade_id: inp.dataset.nec,
          quantidade_recebida: q
        });
      }
    });

    const valor = Number($("#rec-valor").value);
    const pagamentos = valor > 0 ? [{ forma_pagamento_id: $("#rec-forma").value, valor }] : [];

    const { error } = await supabase.rpc("rpc_receber_pedido_fornecedor", {
      p_pedido_id: ped.id,
      p_itens: itens,
      p_pagamentos: pagamentos,
      p_valor_total: valor
    });

    if (error) showToast(error.message, "error");
    else {
      showToast("Recebimento confirmado e estoque atualizado!", "success");
      closeModal();
      renderFornecedores();
    }
  });
}

async function renderProdutosAdm() {
  await fetchProdutos();
  $("#main-content").innerHTML = `
    <div class="section-header">
      <h2>🥟 Produtos Cadastrados</h2>
      <button class="btn btn-primary btn-sm" id="btn-novo-prod">+ Novo Produto</button>
    </div>
    ${state.produtos.map((p) => `
      <div class="card ${!p.ativo ? "" : Number(p.quantidade_atual) < Number(p.limite_minimo) ? "card-low" : ""}" style="${!p.ativo ? "opacity:0.6" : ""}">
        <div class="card-top">
          <div>
            <div class="card-title">${p.nome} ${!p.ativo ? "(Inativo)" : ""}</div>
            <div class="card-meta">${p.categorias?.nome} • Setor: ${p.setores?.nome} • Fonte: ${p.fonte}</div>
            <div class="card-meta">Estoque: <strong>${p.quantidade_atual}</strong> / Mín: <strong>${p.limite_minimo}</strong> ${p.unidades_medida?.sigla}</div>
          </div>
          <button class="btn btn-light btn-sm btn-edit-prod" data-id="${p.id}">Editar</button>
        </div>
      </div>
    `).join("")}
  `;

  $("#btn-novo-prod").addEventListener("click", () => openProdutoModal());
  document.querySelectorAll(".btn-edit-prod").forEach((b) => {
    b.addEventListener("click", () => {
      const p = state.produtos.find((x) => x.id === b.dataset.id);
      openProdutoModal(p);
    });
  });
}

function openProdutoModal(p = null) {
  openModal(p ? "Editar Produto" : "Novo Produto", `
    <form id="form-prod">
      <div class="form-group"><label>Nome do Produto</label><input id="pr-nome" value="${p?.nome || ""}" required /></div>
      <div class="form-group">
        <label>Categoria</label>
        <select id="pr-cat">
          ${state.categorias.filter((c) => c.ativo).map((c) => `<option value="${c.id}" ${c.id === p?.categoria_id ? "selected" : ""}>${c.nome}</option>`).join("")}
        </select>
      </div>
      <div class="form-group">
        <label>Setor Responsável pela Conferência</label>
        <select id="pr-setor">
          ${state.setores.map((s) => `<option value="${s.id}" ${s.id === p?.setor_id ? "selected" : ""}>${s.nome}</option>`).join("")}
        </select>
      </div>
      <div class="form-group">
        <label>Fonte de Compra</label>
        <select id="pr-fonte">
          <option value="MERCADO" ${p?.fonte === "MERCADO" ? "selected" : ""}>MERCADO</option>
          <option value="FORNECEDOR" ${p?.fonte === "FORNECEDOR" ? "selected" : ""}>FORNECEDOR</option>
        </select>
      </div>
      <div class="form-group">
        <label>Fornecedor (se aplicável)</label>
        <select id="pr-forn">
          <option value="">-- Nenhum --</option>
          ${state.fornecedores.filter((f) => f.ativo).map((f) => `<option value="${f.id}" ${f.id === p?.fornecedor_id ? "selected" : ""}>${f.nome}</option>`).join("")}
        </select>
      </div>
      <div class="form-group">
        <label>Unidade de Medida</label>
        <select id="pr-uni">
          ${state.unidades.map((u) => `<option value="${u.id}" ${u.id === p?.unidade_id ? "selected" : ""}>${u.sigla} (${u.descricao})</option>`).join("")}
        </select>
      </div>
      <div class="form-group"><label>Limite Mínimo de Estoque</label><input type="number" step="0.01" id="pr-min" value="${p?.limite_minimo ?? 5}" required /></div>
      <div class="form-group"><label>Quantidade Atual</label><input type="number" step="0.01" id="pr-atual" value="${p?.quantidade_atual ?? 0}" required /></div>
      <div class="form-group">
        <label>Status</label>
        <select id="pr-ativo">
          <option value="true" ${p?.ativo !== false ? "selected" : ""}>Ativo</option>
          <option value="false" ${p?.ativo === false ? "selected" : ""}>Inativo</option>
        </select>
      </div>
      <button type="submit" class="btn btn-primary btn-block">Salvar Produto</button>
    </form>
  `);

  $("#form-prod").addEventListener("submit", async (e) => {
    e.preventDefault();
    const payload = {
      nome: $("#pr-nome").value.trim(),
      categoria_id: $("#pr-cat").value,
      setor_id: $("#pr-setor").value,
      fonte: $("#pr-fonte").value,
      fornecedor_id: $("#pr-forn").value || null,
      unidade_id: $("#pr-uni").value,
      limite_minimo: Number($("#pr-min").value),
      quantidade_atual: Number($("#pr-atual").value),
      ativo: $("#pr-ativo").value === "true"
    };

    const res = p
      ? await supabase.from("produtos").update(payload).eq("id", p.id)
      : await supabase.from("produtos").insert(payload);

    if (res.error) showToast(res.error.message, "error");
    else {
      showToast("Produto salvo!", "success");
      closeModal();
      renderProdutosAdm();
    }
  });
}

async function renderFinanceiro() {
  const agora = new Date();
  const inicioDia = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate()).toISOString();
  const inicioSemana = new Date(agora.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const inicioMes = new Date(agora.getFullYear(), agora.getMonth(), 1).toISOString();

  const { data: pags } = await supabase
    .from("pagamentos")
    .select("*, formas_pagamento(nome, tipo), usuarios(nome_completo)")
    .order("data_pagamento", { ascending: false })
    .limit(200);

  const lista = pags || [];
  const totalDia = lista.filter((p) => p.data_pagamento >= inicioDia).reduce((s, p) => s + Number(p.valor), 0);
  const totalSemana = lista.filter((p) => p.data_pagamento >= inicioSemana).reduce((s, p) => s + Number(p.valor), 0);
  const totalMes = lista.filter((p) => p.data_pagamento >= inicioMes).reduce((s, p) => s + Number(p.valor), 0);

  const porForma = {};
  lista.filter((p) => p.data_pagamento >= inicioMes).forEach((p) => {
    const nome = p.formas_pagamento?.nome || "Outro";
    porForma[nome] = (porForma[nome] || 0) + Number(p.valor);
  });

  $("#main-content").innerHTML = `
    <div class="section-header">
      <h2>💰 Controle Financeiro de Compras</h2>
    </div>

    <div class="kpi-grid">
      <div class="kpi-card"><div class="kpi-label">Gasto Hoje</div><div class="kpi-value">${fmtMoney(totalDia)}</div></div>
      <div class="kpi-card"><div class="kpi-label">Últimos 7 Dias</div><div class="kpi-value">${fmtMoney(totalSemana)}</div></div>
      <div class="kpi-card warning"><div class="kpi-label">Total no Mês</div><div class="kpi-value">${fmtMoney(totalMes)}</div></div>
    </div>

    <div class="card">
      <h3 style="margin-bottom:0.75rem;font-size:1rem">Gastos do Mês por Forma de Pagamento / Cartão</h3>
      <div class="chart-box"><canvas id="chart-financeiro"></canvas></div>
    </div>

    <div class="card">
      <h3 style="margin-bottom:0.75rem;font-size:1rem">Histórico de Pagamentos</h3>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Data</th><th>Origem</th><th>Forma/Cartão</th><th>Valor</th></tr></thead>
          <tbody>
            ${lista.slice(0, 40).map((p) => `
              <tr>
                <td>${fmtDate(p.data_pagamento)}</td>
                <td>${p.compra_id ? "Supermercado" : "Fornecedor"}</td>
                <td>${p.formas_pagamento?.nome}</td>
                <td><strong>${fmtMoney(p.valor)}</strong></td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    </div>
  `;

  if (window.Chart && Object.keys(porForma).length) {
    state.activeChart = new Chart($("#chart-financeiro"), {
      type: "doughnut",
      data: {
        labels: Object.keys(porForma),
        datasets: [{
          data: Object.values(porForma),
          backgroundColor: ["#f59e0b", "#ea580c", "#1e293b", "#16a34a", "#2563eb", "#9333ea"]
        }]
      },
      options: { responsive: true, maintainAspectRatio: false }
    });
  }
}

async function renderRelatoriosConsumo() {
  await fetchProdutos();
  const ativos = state.produtos.filter((p) => p.ativo);

  $("#main-content").innerHTML = `
    <div class="section-header"><h2>📈 Histórico e Consumo por Produto</h2></div>
    <div class="form-group">
      <label>Selecione o Produto para ver a evolução do estoque:</label>
      <select id="rel-prod-select">
        ${ativos.map((p) => `<option value="${p.id}">${p.nome} (${p.unidades_medida?.sigla})</option>`).join("")}
      </select>
    </div>
    <div class="card">
      <div class="chart-box"><canvas id="chart-consumo"></canvas></div>
    </div>
    <div id="rel-historico-lista"></div>
  `;

  const loadChart = async (prodId) => {
    const { data } = await supabase
      .from("conferencias")
      .select("*, usuarios(nome_completo)")
      .eq("produto_id", prodId)
      .order("criado_em", { ascending: true })
      .limit(30);

    const regs = data || [];
    if (state.activeChart) state.activeChart.destroy();

    if (window.Chart) {
      state.activeChart = new Chart($("#chart-consumo"), {
        type: "line",
        data: {
          labels: regs.map((r) => new Date(r.criado_em).toLocaleDateString("pt-BR")),
          datasets: [{
            label: "Quantidade Conferida",
            data: regs.map((r) => r.quantidade_informada),
            borderColor: "#ea580c",
            backgroundColor: "rgba(234, 88, 12, 0.15)",
            fill: true,
            tension: 0.25
          }]
        },
        options: { responsive: true, maintainAspectRatio: false }
      });
    }

    $("#rel-historico-lista").innerHTML = regs.slice().reverse().map((r) => `
      <div class="card">
        <div class="card-top">
          <div>
            <strong>${fmtDate(r.criado_em)}</strong>
            <div class="card-meta">Conferido por: ${r.usuarios?.nome_completo}</div>
          </div>
          <span class="badge badge-neutral">${r.quantidade_anterior} → <strong>${r.quantidade_informada}</strong></span>
        </div>
      </div>
    `).join("") || `<div class="card">Sem conferências registradas para este produto.</div>`;
  };

  $("#rel-prod-select").addEventListener("change", (e) => loadChart(e.target.value));
  if (ativos.length) loadChart(ativos[0].id);
}

async function renderCadastrosGerais() {
  const { data: users } = await supabase.from("usuarios").select("*, setores(nome)").order("nome_completo");

  $("#main-content").innerHTML = `
    <div class="section-header"><h2>⚙️ Configurações e Cadastros</h2></div>

    <div class="card">
      <h3>Prazo de Estoque Desatualizado</h3>
      <div class="inline-action">
        <input type="number" min="1" id="cfg-dias" value="${state.config.dias_estoque_desatualizado}" />
        <span>dias sem conferência</span>
        <button class="btn btn-primary btn-sm" id="btn-save-cfg">Salvar</button>
      </div>
    </div>

    <div class="card">
      <div class="card-top">
        <h3>Usuários do Sistema</h3>
        <button class="btn btn-primary btn-sm" id="btn-novo-user">+ Novo Usuário</button>
      </div>
      ${(users || []).map((u) => `
        <div style="display:flex;justify-content:space-between;align-items:center;padding:0.5rem 0;border-bottom:1px solid var(--border)">
          <div>
            <strong>${u.nome_completo}</strong> (@${u.username})
            <div class="card-meta">Perfil: ${u.perfil.toUpperCase()} ${u.setores?.nome ? `• ${u.setores.nome}` : ""}</div>
          </div>
          <button class="btn btn-light btn-sm btn-toggle-user" data-id="${u.id}" data-ativo="${u.ativo}">
            ${u.ativo ? "Ativo" : "Inativo"}
          </button>
        </div>
      `).join("")}
    </div>

    <div class="card">
      <div class="card-top">
        <h3>Formas de Pagamento & Cartões</h3>
        <button class="btn btn-primary btn-sm" id="btn-nova-forma">+ Adicionar</button>
      </div>
      ${state.formasPagamento.map((f) => `
        <div style="display:flex;justify-content:space-between;padding:0.4rem 0;border-bottom:1px solid var(--border)">
          <span><strong>${f.nome}</strong> (${f.tipo})</span>
          <span class="badge ${f.ativo ? "badge-success" : "badge-neutral"}">${f.ativo ? "Ativo" : "Inativo"}</span>
        </div>
      `).join("")}
    </div>

    <div class="card">
      <div class="card-top">
        <h3>Categorias de Produtos</h3>
        <button class="btn btn-primary btn-sm" id="btn-nova-cat">+ Nova Categoria</button>
      </div>
      ${state.categorias.map((c) => `
        <div style="display:flex;justify-content:space-between;padding:0.4rem 0;border-bottom:1px solid var(--border)">
          <span>${c.nome}</span>
          <span class="badge ${c.ativo ? "badge-success" : "badge-neutral"}">${c.ativo ? "Ativa" : "Inativa"}</span>
        </div>
      `).join("")}
    </div>
  `;

  $("#btn-save-cfg").addEventListener("click", async () => {
    const dias = Number($("#cfg-dias").value);
    await supabase.from("configuracoes").update({ dias_estoque_desatualizado: dias }).eq("id", 1);
    state.config.dias_estoque_desatualizado = dias;
    showToast("Prazo atualizado!", "success");
  });

  $("#btn-novo-user").addEventListener("click", () => {
    openModal("Cadastrar Novo Usuário", `
      <form id="form-user">
        <div class="form-group"><label>Nome Completo</label><input id="u-nome" required /></div>
        <div class="form-group"><label>Login / Usuário (sem espaços)</label><input id="u-user" placeholder="ex: carlos" required /></div>
        <div class="form-group"><label>Senha ou PIN (mínimo 6 caracteres)</label><input type="password" minlength="6" id="u-pass" required /></div>
        <div class="form-group">
          <label>Perfil de Acesso</label>
          <select id="u-role">
            <option value="funcionario">Funcionário (Conferência)</option>
            <option value="comprador">Comprador (Mercado)</option>
            <option value="admin">Administrador</option>
          </select>
        </div>
        <div class="form-group">
          <label>Setor Principal (para Funcionários)</label>
          <select id="u-setor">
            <option value="">-- Todos / Nenhum --</option>
            ${state.setores.map((s) => `<option value="${s.id}">${s.nome}</option>`).join("")}
          </select>
        </div>
        <button type="submit" class="btn btn-primary btn-block">Criar Conta</button>
      </form>
    `);

    $("#form-user").addEventListener("submit", async (e) => {
      e.preventDefault();
      const username = $("#u-user").value.trim().toLowerCase();
      const email = usernameToEmail(username);
      const password = $("#u-pass").value;

      const { data: authData, error: authErr } = await supabaseAdminCreator.auth.signUp({ email, password });
      if (authErr || !authData.user) {
        showToast(authErr?.message || "Erro ao criar usuário no Auth.", "error");
        return;
      }

      const { error: dbErr } = await supabase.from("usuarios").insert({
        id: authData.user.id,
        username,
        nome_completo: $("#u-nome").value.trim(),
        perfil: $("#u-role").value,
        setor_id: $("#u-setor").value || null
      });

      if (dbErr) showToast(dbErr.message, "error");
      else {
        showToast("Usuário criado com sucesso!", "success");
        closeModal();
        renderCadastrosGerais();
      }
    });
  });

  document.querySelectorAll(".btn-toggle-user").forEach((b) => {
    b.addEventListener("click", async () => {
      if (b.dataset.id === state.user.id) {
        showToast("Você não pode desativar sua própria conta.", "error");
        return;
      }
      const novoStatus = b.dataset.ativo !== "true";
      await supabase.from("usuarios").update({ ativo: novoStatus }).eq("id", b.dataset.id);
      renderCadastrosGerais();
    });
  });

  $("#btn-nova-forma").addEventListener("click", () => {
    openModal("Novo Cartão / Forma de Pagamento", `
      <form id="form-fp">
        <div class="form-group"><label>Nome (Ex: Cartão Itaú, Alelo Refeição)</label><input id="fp-nome" required /></div>
        <div class="form-group">
          <label>Tipo</label>
          <select id="fp-tipo">
            <option value="CARTAO_CREDITO">Cartão de Crédito</option>
            <option value="CARTAO_DEBITO">Cartão de Débito</option>
            <option value="VALE_REFEICAO">Vale-Refeição / Alimentação</option>
            <option value="PIX">PIX</option>
            <option value="DINHEIRO">Dinheiro</option>
          </select>
        </div>
        <button type="submit" class="btn btn-primary btn-block">Salvar</button>
      </form>
    `);
    $("#form-fp").addEventListener("submit", async (e) => {
      e.preventDefault();
      await supabase.from("formas_pagamento").insert({ nome: $("#fp-nome").value.trim(), tipo: $("#fp-tipo").value });
      await loadBaseDictionaries();
      closeModal();
      renderCadastrosGerais();
    });
  });

  $("#btn-nova-cat").addEventListener("click", () => {
    openModal("Nova Categoria", `
      <form id="form-cat">
        <div class="form-group"><label>Nome da Categoria</label><input id="cat-nome" required /></div>
        <button type="submit" class="btn btn-primary btn-block">Salvar</button>
      </form>
    `);
    $("#form-cat").addEventListener("submit", async (e) => {
      e.preventDefault();
      await supabase.from("categorias").insert({ nome: $("#cat-nome").value.trim() });
      await loadBaseDictionaries();
      closeModal();
      renderCadastrosGerais();
    });
  });
}

initSession();
