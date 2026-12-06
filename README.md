# Pastelaria do Tiozinho — Sistema de Gestão, Estoque e Operação (V2)

Aplicação web mobile-first e PWA instalável desenvolvida para gerenciar o estoque, compras, fornecedores, equipe, escalas, mensagens e controle financeiro da **Pastelaria do Tiozinho**, utilizando **HTML5**, **CSS3**, **JavaScript (ES Modules)**, **Supabase** (Auth, PostgreSQL, RLS e Realtime) e **GitHub Pages**.

---

## 1. Estrutura de Arquivos do Projeto

```text
pastelaria-app/
├── index.html      # Estrutura da interface, tela de login e shell principal
├── styles.css      # Estilos responsivos mobile-first, cards, modais e alertas
├── config.js       # Configuração da URL e chave pública do Supabase + domínio interno
├── app.js          # Lógica da aplicação, fluxos por perfil, modais e Realtime
├── manifest.json   # Configuração PWA (ícones, nome do app e exibição standalone)
├── sw.js           # Service Worker para cache e notificações no dispositivo
├── logo.png        # Logotipo da Pastelaria do Tiozinho
└── README.md       # Documentação do sistema

2. Perfis de Acesso e Usuários Administradores
O sistema utiliza autenticação via Supabase Auth com domínio interno @pastelaria.local. Ao digitar apenas o nome de usuário na tela de login, o sistema completa o endereço automaticamente.
Administradores Padrão (perfil = 'admin')
Usuário de Login	E-mail Interno	Perfil
PedroMagal	pedromagal@pastelaria.local	Administrador
Rose	rose@pastelaria.local	Administrador
As chaves de acesso são gerenciadas diretamente pela administração via Supabase Auth e não são armazenadas neste repositório.
3. Principais Funcionalidades (V2)
Navegação e Experiência Geral
Acesso Rápido ao Início: Clique no logotipo/nome no topo ou no botão Início para retornar imediatamente à tela inicial.
Modais Próprios (Sem Pop-up Nativo do Navegador): Confirmações de atualização de estoque (ex.: "Deseja atualizar a quantidade do item [NOME] para [NOVA QTD]?") e ações críticas usam modal próprio do sistema, sem exibir alertas nativos do domínio.
PWA e Notificações em Tempo Real: Suporte a instalação na tela inicial do celular (manifest.json + sw.js) e notificações via Supabase Realtime para novas mensagens e atualizações de pedidos.
Subgrupos de Produtos: Organização e filtragem por subgrupo (ex.: Recheio, Limpeza, Embalagem, Bebidas) em substituição à separação por setor físico.
Fluxo de Estoque e Compras
Lista Automática (Sem Etapa de Aprovação): Quando um produto fica com quantidade_atual < limite_minimo, ele entra automaticamente na necessidade de compra sem exigir aprovação prévia.
Filtros e Ordenação: Busca por nome/subgrupo, filtro por subgrupo e ordenação por Desatualizados primeiro ou Ordem Alfabética (A–Z). Itens desatualizados recebem destaque visual com exclamação (!).
Compras de Mercado: Permite selecionar itens (da lista automática ou de consulta livre), informar valor por item e total, registrar o Local da Compra (com cadastro rápido e ordenação por frequência de uso ou nome) e atualizar o estoque automaticamente.
Fornecedores, WhatsApp e Saldo Devedor:
Inclusão automática do código do país 55 no telefone/WhatsApp.
Mensagem formatada com *negrito* para o WhatsApp.
Controle de saldo devedor por fornecedor e registro de pagamentos/abates.
Confirmação de recebimento com alerta de cobrança quando um pedido passa de 1 dia (24h) sem atualização.
Equipe, Mensagens, Folgas e Pagamentos
Cadastro de Usuários: Criação de contas pela administração com nome, usuário, chave de acesso, perfil e telefone WhatsApp.
Mensagens e Avisos: Envio de mensagens diretas ou avisos gerais no app (com contador de não lidas e notificação) e atalho para envio via WhatsApp.
Escala de Folgas e Pagamentos: Registro de folgas por data e controle de pagamentos da equipe (diária, salário, vale, bônus).