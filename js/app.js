// ============================================================================
// OLIFINANÇAS 🫒 - LÓGICA PRINCIPAL (INTERFACE CLARA, MINIMALISTA E BRUNO-FIRST)
// ============================================================================

const STORAGE_KEY = "olifinancas_state_v1";

const OLIVE_QUOTES = [
  "🫒 Dica: Digite a descrição abaixo e a categoria é reconhecida automaticamente.",
  "🫒 Pagamento de fatura no extrato da conta corrente é ignorado para não duplicar gastos.",
  "🫒 Quem acompanha o Previsto vs. Realizado fecha o mês com tranquilidade.",
  "🐕 Contas da casa e do Chicó organizadas com divisão justa.",
  "🫒 Importe seu OFX ou CSV na aba Importar para conciliar vários itens de uma vez."
];

window.App = {
  state: null,
  currentTab: "dashboard",
  dashboardEntryMode: "IMPORT",
  activeUserFilter: "bruno", // Prioriza Bruno por padrão
  loggedUser: "bruno",
  quickTxType: "EXPENSE",
  projectionGroupMode: "ACCOUNT",
  budgetGroupMode: "MACRO",
  installmentGroupMode: "CATEGORY",
  installmentScopeFilter: "ACTIVE_MONTH",
  financingTableExpanded: false,
  financingTableScope: "NEXT_12",
  updatingFinancingId: null,
  expandedTreeKeys: {},
  expandedTreeDescIds: {},
  treeSearchQuery: {},
  showAllTreeFullText: false,
  expandedArchiveKeys: {},
  quoteIndex: 0,
  txFilter: {
    search: "",
    accountId: "ALL",
    categoryId: "ALL",
    ownership: "ALL"
  },
  stagedImports: [],
  stagedImportMeta: null,
  importTargetAccountId: "cc_bruno",
  importCompetenceMode: "SMART_INVOICE",
  statementsPanelMonth: null,
  statementsHistoryScope: "ACTIVE_MONTH",
  statementsPanelCollapsed: false,
  statementsBatchesExpanded: false,
  billsStatusFilter: "ALL",
  editingMonthlyBillKey: null,
  annualCategoryChartMode: "line",
  selectedAnnualCategoryIds: [],
  editingStatementBatchId: null,
  deletingStatementBatchId: null,
  selectedTxIds: [],
  lastClickedTxId: null,
  lastClickedStagedIdx: null,
  activeCategoryPickerTarget: null,
  categoryPickerQuery: "",
  categoryPickerSelectedIndex: 0,
  importCategoriesSelection: new Set(),
  showSimulationColumn: false,
  simulationAddInstallments: false,
  undoStack: [],
  lastSavedSnapshot: null,
  charts: {},

  _initialSyncReady: false,

  async init() {
    this.loadState();
    this.bindGlobalEvents();
    this.renderAll();
    this.rotateQuotes();
    try {
      await this.initSupabase();
    } finally {
      this._initialSyncReady = true;
    }
    await this.checkSharedOrLaunchedFiles();
  },

  rotateQuotes() {
    const el = document.getElementById("oli-humorous-banner-text");
    if (!el) return;
    setInterval(() => {
      this.quoteIndex = (this.quoteIndex + 1) % OLIVE_QUOTES.length;
      el.textContent = OLIVE_QUOTES[this.quoteIndex];
    }, 12000);
  },

  nextQuote() {
    const el = document.getElementById("oli-humorous-banner-text");
    if (!el) return;
    this.quoteIndex = (this.quoteIndex + 1) % OLIVE_QUOTES.length;
    el.textContent = OLIVE_QUOTES[this.quoteIndex];
  },

  upgradeStateToLatest(stateObj) {
    if (!stateObj) return false;
    let changed = false;
    if (stateObj.version !== "2.0.0-clean") {
      const cleanSeed = JSON.parse(JSON.stringify(window.INITIAL_SEED_DATA));
      Object.keys(stateObj).forEach(k => delete stateObj[k]);
      Object.assign(stateObj, cleanSeed);
      changed = true;
    }

    // Patch incremental 2: corrige estornos de cartão importados antes da atualização
    if ((stateObj.schemaPatch || 0) < 2 && Array.isArray(stateObj.transactions)) {
      const cardIds = new Set(
        (stateObj.accounts || []).filter(a => a.type === "CREDIT_CARD").map(a => a.id)
      );
      stateObj.transactions.forEach(tx => {
        if (!tx || !cardIds.has(tx.accountId)) return;
        const amt = Number(tx.amount);
        if (amt > 0 && window.StatementParser && window.StatementParser.isLikelyRefundDescription(tx.description)) {
          tx.amount = -Math.abs(amt);
          tx.isInvoiceCredit = true;
          changed = true;
        }
      });
      stateObj.schemaPatch = 2;
      changed = true;
    }

    // Patch incremental 3: reverte compras de assinatura com "desconto Nubank" no nome
    // que foram confundidas com estorno pelo patch 2 (ex: "Assinatura HBO Max desconto Nubank")
    if ((stateObj.schemaPatch || 0) < 3 && Array.isArray(stateObj.transactions)) {
      stateObj.transactions.forEach(tx => {
        if (!tx) return;
        const desc = (tx.description || "").toUpperCase();
        if (Number(tx.amount) < 0 && desc.includes("DESCONTO NUBANK") && !desc.includes("ESTORNO")) {
          tx.amount = Math.abs(Number(tx.amount));
          tx.isInvoiceCredit = false;
          changed = true;
        }
      });
      stateObj.schemaPatch = 3;
      changed = true;
    }

    // Patch incremental 4: unifica todas as assinaturas na categoria macro "Assinaturas"
    if ((stateObj.schemaPatch || 0) < 4) {
      if (Array.isArray(stateObj.categories)) {
        const catAss = stateObj.categories.find(c => c.id === "cat_assinaturas");
        if (catAss) {
          catAss.name = "Assinaturas";
          changed = true;
        }
      }
      if (Array.isArray(stateObj.subcategories)) {
        const subNet = stateObj.subcategories.find(s => s.id === "sub_internet");
        if (subNet && Array.isArray(subNet.keywords)) {
          subNet.keywords = subNet.keywords.filter(k => k.toUpperCase() !== "NET" && k.toUpperCase() !== "CLARO");
          ["CLARO NET", "NET VIRTUA"].forEach(k => {
            if (!subNet.keywords.includes(k)) subNet.keywords.push(k);
          });
          changed = true;
        }
        const subAmz = stateObj.subcategories.find(s => s.id === "sub_amazon_prime");
        if (subAmz) {
          subAmz.categoryId = "cat_assinaturas";
          if (!Array.isArray(subAmz.keywords)) subAmz.keywords = [];
          ["AMAZONPRIMEBR", "AMAZON AD FREE"].forEach(k => {
            if (!subAmz.keywords.includes(k)) subAmz.keywords.push(k);
          });
          changed = true;
        }
        if (!stateObj.subcategories.some(s => s.id === "sub_globoplay")) {
          stateObj.subcategories.push({
            id: "sub_globoplay",
            categoryId: "cat_assinaturas",
            name: "Globoplay",
            defaultOwnership: "COLLECTIVE",
            defaultAccountId: null,
            defaultMeta: 0.00,
            isFixed: true,
            keywords: ["GLOBOPLAY", "GOOGLE GLOBOPLAY"]
          });
          changed = true;
        }
        if (!stateObj.subcategories.some(s => s.id === "sub_outras_assinaturas")) {
          stateObj.subcategories.push({
            id: "sub_outras_assinaturas",
            categoryId: "cat_assinaturas",
            name: "Outras Assinaturas (Serasa, iCloud, Disney...)",
            defaultOwnership: "COLLECTIVE",
            defaultAccountId: null,
            defaultMeta: 0.00,
            isFixed: true,
            keywords: ["SERASA", "ICLOUD", "APPLE.COM/BILL", "DISNEY", "PARAMOUNT", "MELI+", "ASSINATURA"]
          });
          changed = true;
        }
      }
      if (Array.isArray(stateObj.transactions)) {
        stateObj.transactions.forEach(tx => {
          if (!tx || !tx.description) return;
          const desc = tx.description.toUpperCase();
          if (desc.includes("NETFLIX") && tx.subcategoryId !== "sub_netflix") {
            tx.subcategoryId = "sub_netflix";
            changed = true;
          } else if (desc.includes("GLOBOPLAY") && tx.subcategoryId !== "sub_globoplay") {
            tx.subcategoryId = "sub_globoplay";
            changed = true;
          } else if ((desc.includes("AMAZONPRIMEBR") || desc.includes("AMAZON AD FREE")) && tx.subcategoryId !== "sub_amazon_prime") {
            tx.subcategoryId = "sub_amazon_prime";
            changed = true;
          } else if (desc.includes("SERASA") && tx.subcategoryId !== "sub_outras_assinaturas") {
            tx.subcategoryId = "sub_outras_assinaturas";
            changed = true;
          }
        });
      }
      stateObj.schemaPatch = 4;
      changed = true;
    }

    // Patch incremental 5: adiciona subcategoria dedicada para transferências entre contas próprias
    if ((stateObj.schemaPatch || 0) < 5 && Array.isArray(stateObj.subcategories)) {
      if (!stateObj.subcategories.some(s => s.id === "sub_transf_propria")) {
        stateObj.subcategories.push({
          id: "sub_transf_propria",
          categoryId: "cat_transferencia",
          name: "Transferência entre Contas Próprias",
          defaultOwnership: "INDIVIDUAL_BRUNO",
          defaultAccountId: "cc_bruno",
          defaultMeta: 0.00,
          isFixed: false,
          keywords: ["MESMA TITULARIDADE", "ENTRE CONTAS", "TRANSFERENCIA PROPRIA", "PIX PROPRIO", "RESGATE", "APLICACAO", "DINHEIRO GUARDADO", "CAIXINHA"]
        });
        changed = true;
      }
      const subFatura = stateObj.subcategories.find(s => s.id === "sub_pag_fatura");
      if (subFatura && Array.isArray(subFatura.keywords)) {
        subFatura.keywords = subFatura.keywords.filter(k => k !== "ITAU UNIBANCO SA" && k !== "NU PAGAMENTOS");
      }
      stateObj.schemaPatch = 5;
      changed = true;
    }

    // Patch incremental 6: corrige Pix com data DD/MM detectada erroneamente como parcela,
    // separa transferências próprias "BRUNO CAIO DE OLIVEIRA" de "sub_caio" e extrai De/Para e Origem/Destino
    if ((stateObj.schemaPatch || 0) < 6 && Array.isArray(stateObj.transactions)) {
      const accMap = new Map((stateObj.accounts || []).map(a => [a.id, a]));
      stateObj.transactions.forEach(tx => {
        if (!tx) return;
        const acc = accMap.get(tx.accountId) || null;
        const desc = (tx.description || "").toUpperCase();
        const isChecking = acc && acc.type === "CHECKING";

        // 1. Remove falsas parcelas de datas DD/MM em Pix ou conta corrente
        if ((isChecking || desc.includes("PIX")) && Number(tx.installmentTotal) > 1 && !desc.includes("PARC")) {
          tx.installmentCurrent = 1;
          tx.installmentTotal = 1;
          if (tx.subcategoryId === "sub_parceladas") {
            tx.subcategoryId = tx.type === "INCOME" ? "sub_rt_rendimentos" : "sub_outros";
          }
          changed = true;
        }

        // 2. Corrige Pix entre contas próprias de "BRUNO CAIO DE OLIVEIRA" que caíram em Caio
        if (isChecking && (desc.includes("BRUNO CAIO") || desc.includes("MESMA TITULARIDADE")) && (desc.includes("PIX") || desc.includes("TRANSF"))) {
          tx.type = "TRANSFER";
          tx.subcategoryId = "sub_transf_propria";
          tx.projectionId = null;
          changed = true;
        }

        // 3. Extrai De quem/Para quem foi e Origem/Destino quando for Pix ou Transferência
        if (window.StatementParser && window.StatementParser.extractTransferPixDetails) {
          const info = window.StatementParser.extractTransferPixDetails(tx.description, tx.type, acc);
          if (info.isPixOrTransfer) {
            if (!tx.counterparty && info.counterparty) {
              tx.counterparty = info.counterparty;
              changed = true;
            }
            if (!tx.originLabel && info.originLabel) {
              tx.originLabel = info.originLabel;
              changed = true;
            }
            if (!tx.destinationLabel && info.destinationLabel) {
              tx.destinationLabel = info.destinationLabel;
              changed = true;
            }
          }
        }
      });
      stateObj.schemaPatch = 6;
      changed = true;
    }

    // Patch incremental 7: cria o registro de importações de extratos (statementImports)
    // a partir de transações já importadas e detecta se estão parciais ou completas
    if (!Array.isArray(stateObj.statementImports)) {
      stateObj.statementImports = [];
      changed = true;
    }
    if ((stateObj.schemaPatch || 0) < 7) {
      if (stateObj.statementImports.length === 0 && Array.isArray(stateObj.transactions)) {
        const accMap = new Map((stateObj.accounts || []).map(a => [a.id, a]));
        const groups = new Map();
        stateObj.transactions.forEach(tx => {
          if (!tx || !tx.importHash || !tx.accountId || !tx.competenceMonth) return;
          const key = `${tx.accountId}__${tx.competenceMonth}`;
          if (!groups.has(key)) groups.set(key, []);
          groups.get(key).push(tx);
        });

        groups.forEach((txs, key) => {
          const [accountId, competenceMonth] = key.split("__");
          const acc = accMap.get(accountId) || null;
          const sortedDates = txs
            .map(t => t.transactionDate)
            .filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d))
            .sort();
          const periodStart = sortedDates[0] || `${competenceMonth}-01`;
          const periodEnd = sortedDates[sortedDates.length - 1] || periodStart;
          const cutoffDate = periodEnd;
          const parser = window.StatementParser;
          const expected = parser && parser.getAccountExpectedPeriod
            ? parser.getAccountExpectedPeriod(acc, competenceMonth)
            : { periodStart: `${competenceMonth}-01`, periodEnd: `${competenceMonth}-28`, closeDate: `${competenceMonth}-28` };
          const status = parser && parser.inferStatementImportStatus
            ? parser.inferStatementImportStatus(acc, competenceMonth, cutoffDate)
            : "PARTIAL";
          const batchId = `imp_backfill_${accountId}_${competenceMonth}`;
          const txIds = [];
          let totalAmount = 0;

          txs.forEach(tx => {
            tx.importBatchId = batchId;
            txIds.push(tx.id);
            totalAmount += Number(tx.amount) || 0;
          });

          stateObj.statementImports.push({
            id: batchId,
            accountId,
            competenceMonth,
            fileName: "Extrato importado anteriormente",
            importedAt: new Date().toISOString(),
            status,
            periodStart,
            periodEnd,
            cutoffDate,
            expectedCloseDate: expected.closeDate,
            txCount: txIds.length,
            totalAmount: Number(totalAmount.toFixed(2)),
            txIds,
            notes: status === "PARTIAL" ? "Importado antes do fechamento do mês/ciclo" : ""
          });
        });
      }
      stateObj.schemaPatch = 7;
      changed = true;
    }

    // Patch incremental 8: registra Conta Corrente Itaú (para financiamento imobiliário),
    // subcategoria "Financiamento Imobiliário" e tabela oficial SAC de 420 parcelas (DDC Contrato 10307559107)
    if (!Array.isArray(stateObj.housingFinancings)) {
      stateObj.housingFinancings = [];
      changed = true;
    }
    if ((stateObj.schemaPatch || 0) < 8) {
      if (!Array.isArray(stateObj.accounts)) stateObj.accounts = [];
      const normName = (s) => (window.StatementParser ? window.StatementParser.normalizeText(s) : String(s || "").toUpperCase());
      let itauChecking = stateObj.accounts.find(
        a => a && a.type === "CHECKING" && normName(a.name).includes("ITAU")
      );
      if (!itauChecking) {
        itauChecking = {
          id: "cc_bruno_itau",
          name: "Conta Corrente Itaú",
          type: "CHECKING",
          ownerId: "bruno",
          closingDay: null,
          dueDay: null,
          monthlyTarget: 0,
          color: "#f97316"
        };
        stateObj.accounts.push(itauChecking);
        changed = true;
      }

      if (Array.isArray(stateObj.subcategories)) {
        const hasFinSub = stateObj.subcategories.some(
          s => s && (s.id === "sub_financiamento_imob" || normName(s.name).includes("FINANCIAMENTO IMOB"))
        );
        if (!hasFinSub) {
          const casaCat = (stateObj.categories || []).find(c => c.id === "cat_casa") ||
            (stateObj.categories || []).find(c => c.type === "EXPENSE");
          if (casaCat) {
            stateObj.subcategories.push({
              id: "sub_financiamento_imob",
              categoryId: casaCat.id,
              name: "Financiamento Imobiliário",
              defaultOwnership: "COLLECTIVE",
              defaultAccountId: itauChecking.id,
              defaultMeta: 5297.87,
              isFixed: true,
              keywords: ["FINANCIAMENTO", "FINANC IMOB", "HABITACIONAL", "CREDITO IMOBILIARIO", "PRESTACAO IMOVEL", "SFH", "10307559107"]
            });
            changed = true;
          }
        }
      }

      if (stateObj.housingFinancings.length === 0 && window.DEFAULT_HOUSING_FINANCING) {
        const finCopy = JSON.parse(JSON.stringify(window.DEFAULT_HOUSING_FINANCING));
        finCopy.accountId = itauChecking.id;
        stateObj.housingFinancings.push(finCopy);
        changed = true;
      }

      stateObj.schemaPatch = 8;
      changed = true;
    }

    // Patch incremental 9: adiciona subcategoria oficial "Sem Categoria" para orfãos
    // e garante que créditos/inflow em conta corrente (como Itaú) sejam classificados como TRANSFER/INCOME e nunca EXPENSE
    if ((stateObj.schemaPatch || 0) < 9) {
      if (Array.isArray(stateObj.subcategories)) {
        if (!stateObj.subcategories.some(s => s.id === "sub_sem_categoria")) {
          const finCat = (stateObj.categories || []).find(c => c.id === "cat_financeiro") || (stateObj.categories || [])[0] || { id: "cat_financeiro" };
          stateObj.subcategories.push({
            id: "sub_sem_categoria",
            categoryId: finCat.id,
            name: "Sem Categoria",
            defaultOwnership: "COLLECTIVE",
            defaultAccountId: null,
            defaultMeta: 0.00,
            isFixed: false,
            keywords: []
          });
          changed = true;
        }
      }

      // Corrige lançamentos de crédito no Itaú que haviam sido categorizados como EXPENSE
      if (Array.isArray(stateObj.transactions)) {
        stateObj.transactions.forEach(tx => {
          if (!tx) return;
          const desc = (tx.description || "").toUpperCase();
          if (tx.accountId === "cc_bruno_1794345904021" || desc.includes("PIX TRANSF")) {
            if (desc.includes("PIX TRANSF") && tx.type === "EXPENSE" && tx.amount > 0) {
              tx.type = "TRANSFER";
              tx.subcategoryId = "sub_transf_propria";
              tx.projectionId = null;
              changed = true;
            }
          }
        });
      }

      stateObj.schemaPatch = 9;
      changed = true;
    }

    // Patch incremental 10: separa Taxas/Tarifas Bancárias de Anuidades de Cartão
    // e isola a categoria macro "Outros (Triagem)" para facilitar triagem
    if ((stateObj.schemaPatch || 0) < 10) {
      if (!Array.isArray(stateObj.categories)) stateObj.categories = [];
      if (!Array.isArray(stateObj.subcategories)) stateObj.subcategories = [];

      // 1. Garante existência da categoria macro "Taxas & Tarifas Bancárias"
      let catTaxas = stateObj.categories.find(c => c.id === "cat_taxas_bancarias");
      if (!catTaxas) {
        catTaxas = {
          id: "cat_taxas_bancarias",
          name: "Taxas & Tarifas Bancárias",
          type: "EXPENSE",
          icon: "receipt",
          color: "#f97316",
          sortOrder: 9
        };
        stateObj.categories.push(catTaxas);
        changed = true;
      }

      // 2. Renomeia cat_financeiro para "Anuidades & Parcelados"
      const catFin = stateObj.categories.find(c => c.id === "cat_financeiro");
      if (catFin) {
        catFin.name = "Anuidades & Parcelados";
        catFin.sortOrder = 10;
        changed = true;
      }

      // 3. Garante categoria macro isolada "Outros (Triagem)"
      let catOutros = stateObj.categories.find(c => c.id === "cat_outros");
      if (!catOutros) {
        catOutros = {
          id: "cat_outros",
          name: "Outros (Triagem)",
          type: "EXPENSE",
          icon: "help-circle",
          color: "#a8a29e",
          sortOrder: 11
        };
        stateObj.categories.push(catOutros);
        changed = true;
      }

      // 4. Cria subcategoria dedicada "Tarifas & Taxas Bancárias"
      let subTarifas = stateObj.subcategories.find(s => s.id === "sub_tarifas_bancarias");
      if (!subTarifas) {
        subTarifas = {
          id: "sub_tarifas_bancarias",
          categoryId: "cat_taxas_bancarias",
          name: "Tarifas & Taxas Bancárias",
          defaultOwnership: "INDIVIDUAL_BRUNO",
          defaultAccountId: null,
          defaultMeta: 0.00,
          isFixed: true,
          keywords: ["TARIFA PACOTE", "TARIFA DE SERVICO", "TARIFA EXTRATO", "PACOTE DE SERVICOS", "TAXA MANUTENCAO", "TAXA CONTA", "TARIFA MENSALIDADE", "IOF", "TARIFA"]
        };
        stateObj.subcategories.push(subTarifas);
        changed = true;
      }

      // 5. Ajusta sub_anuidade para focar em cartões
      const subAnuidade = stateObj.subcategories.find(s => s.id === "sub_anuidade");
      if (subAnuidade) {
        subAnuidade.name = "Anuidade de Cartão";
        subAnuidade.categoryId = "cat_financeiro";
        subAnuidade.keywords = ["ANUIDADE", "ANUIDADE DIFERENCIADA", "PARCELA ANUIDADE"];
        changed = true;
      }

      // 6. Move sub_outros e sub_sem_categoria para a categoria isolada cat_outros
      const subOutros = stateObj.subcategories.find(s => s.id === "sub_outros");
      if (subOutros) {
        subOutros.name = "Outros / Diversos (Triar)";
        subOutros.categoryId = "cat_outros";
        changed = true;
      }
      const subSemCat = stateObj.subcategories.find(s => s.id === "sub_sem_categoria");
      if (subSemCat) {
        subSemCat.categoryId = "cat_outros";
        changed = true;
      }

      // 7. Migra lançamentos que são taxas/tarifas bancárias de sub_anuidade para sub_tarifas_bancarias
      if (Array.isArray(stateObj.transactions)) {
        stateObj.transactions.forEach(tx => {
          if (!tx) return;
          const desc = (tx.description || "").toUpperCase();
          if (tx.subcategoryId === "sub_anuidade") {
            if (desc.includes("TARIFA") || desc.includes("PACOTE") || desc.includes("SERVIC") || desc.includes("EXTRATO") || desc.includes("IOF")) {
              tx.subcategoryId = "sub_tarifas_bancarias";
              changed = true;
            }
          }
        });
      }

      stateObj.schemaPatch = 10;
      changed = true;
    }

    // Patch incremental 11: separa pagamentos de faturas e transferências entre contas próprias
    // e remove regra que desconsiderava transferências dos saldos das contas correntes
    if ((stateObj.schemaPatch || 0) < 11) {
      if (!Array.isArray(stateObj.categories)) stateObj.categories = [];
      if (!Array.isArray(stateObj.subcategories)) stateObj.subcategories = [];

      // 1. Atualiza cat_transferencia para ser exclusivamente "Transferência entre Contas Próprias"
      let catTransf = stateObj.categories.find(c => c.id === "cat_transferencia");
      if (catTransf) {
        catTransf.name = "Transferência entre Contas Próprias";
        catTransf.type = "TRANSFER";
        catTransf.icon = "arrow-left-right";
        catTransf.color = "#0284c7";
        changed = true;
      } else {
        stateObj.categories.push({
          id: "cat_transferencia",
          name: "Transferência entre Contas Próprias",
          type: "TRANSFER",
          icon: "arrow-left-right",
          color: "#0284c7",
          sortOrder: 13
        });
        changed = true;
      }

      // 2. Garante existência da categoria macro "Pagamento de Fatura"
      let catFatura = stateObj.categories.find(c => c.id === "cat_pagamento_fatura");
      if (!catFatura) {
        catFatura = {
          id: "cat_pagamento_fatura",
          name: "Pagamento de Fatura",
          type: "EXPENSE",
          icon: "credit-card",
          color: "#6366f1",
          sortOrder: 14
        };
        stateObj.categories.push(catFatura);
        changed = true;
      }

      // 3. Atualiza sub_pag_fatura para pertencer a cat_pagamento_fatura
      const subFatura = stateObj.subcategories.find(s => s.id === "sub_pag_fatura");
      if (subFatura) {
        subFatura.name = "Pagamento de Fatura Cartão";
        subFatura.categoryId = "cat_pagamento_fatura";
        changed = true;
      }

      // 4. Garante sub_transf_propria sob cat_transferencia
      const subTransf = stateObj.subcategories.find(s => s.id === "sub_transf_propria");
      if (subTransf) {
        subTransf.name = "Transferência entre Contas Próprias";
        subTransf.categoryId = "cat_transferencia";
        changed = true;
      }

      // 5. Atualiza transações existentes de sub_pag_fatura para EXPENSE
      if (Array.isArray(stateObj.transactions)) {
        stateObj.transactions.forEach(tx => {
          if (!tx) return;
          if (tx.subcategoryId === "sub_pag_fatura") {
            tx.type = "EXPENSE";
            changed = true;
          }
        });
      }

      stateObj.schemaPatch = 11;
      changed = true;
    }

    // Patch incremental 12: suaviza o tom visual da categoria macro de Transferência entre Contas Próprias
    if ((stateObj.schemaPatch || 0) < 12) {
      if (Array.isArray(stateObj.categories)) {
        const catTransf = stateObj.categories.find(c => c.id === "cat_transferencia");
        if (catTransf) {
          catTransf.color = "#94a3b8";
          changed = true;
        }
      }
      stateObj.schemaPatch = 12;
      changed = true;
    }

    // Patch incremental 13: ajusta status da parcela 1 para 'Pulada' e registra operação de Pula Parcela
    if ((stateObj.schemaPatch || 0) < 13) {
      if (Array.isArray(stateObj.housingFinancings)) {
        stateObj.housingFinancings.forEach(fin => {
          if (!Array.isArray(fin.operations)) fin.operations = [];
          if (!fin.operations.some(op => op.type === "PULA_PARCELA" && Number(op.installment) === 1)) {
            fin.operations.push({
              type: "PULA_PARCELA",
              installment: 1,
              dueDateBR: "09/10/2026",
              dueDate: "2026-10-09",
              amount: 5397.11,
              description: "Parcela 1 pulada através do recurso Pula Parcela do Itaú e incorporada ao saldo devedor."
            });
          }
          if (Array.isArray(fin.schedule)) {
            const p1 = fin.schedule.find(r => Number(r.installment) === 1);
            if (p1 && p1.status !== "Pulada") {
              p1.status = "Pulada";
            }
          }
        });
        changed = true;
      }
      if (Array.isArray(stateObj.transactions)) {
        const p1TxIdx = stateObj.transactions.findIndex(t => t.importHash === "fin_10307559107_p1");
        if (p1TxIdx >= 0) {
          stateObj.transactions.splice(p1TxIdx, 1);
          changed = true;
        }
      }
      stateObj.schemaPatch = 13;
      changed = true;
    }

    // Patch incremental 14: trata "Pagamento de Fatura" como TRANSFER (liquidação de fatura)
    // para não duplicar despesas nos gráficos/metas, mantendo abatimento no saldo da conta corrente,
    // e remove lançamentos "Pagamento recebido" negativos de dentro dos cartões de crédito
    if ((stateObj.schemaPatch || 0) < 14) {
      if (Array.isArray(stateObj.categories)) {
        const catFatura = stateObj.categories.find(c => c.id === "cat_pagamento_fatura");
        if (catFatura) {
          catFatura.type = "TRANSFER";
          changed = true;
        }
      }

      if (Array.isArray(stateObj.subcategories)) {
        const subFatura = stateObj.subcategories.find(s => s.id === "sub_pag_fatura");
        if (subFatura) {
          subFatura.categoryId = "cat_pagamento_fatura";
          const reqKws = ["PAGAMENTO DE FATURA", "PAGTO FATURA", "FATURA CARTAO", "NU PAGAMENTOS S/A", "DEBITO AUTOMATICO FATURA"];
          if (!Array.isArray(subFatura.keywords)) subFatura.keywords = [];
          reqKws.forEach(kw => {
            if (!subFatura.keywords.includes(kw)) subFatura.keywords.push(kw);
          });
          changed = true;
        }
      }

      if (Array.isArray(stateObj.transactions)) {
        const accMap = new Map((stateObj.accounts || []).map(a => [a.id, a]));
        const beforeLen = stateObj.transactions.length;
        stateObj.transactions = stateObj.transactions.filter(tx => {
          if (!tx) return false;
          const acc = accMap.get(tx.accountId);
          const isCard = acc && acc.type === "CREDIT_CARD";
          const desc = (tx.description || "").trim();
          if (isCard && (tx.subcategoryId === "sub_pag_fatura" || /^PAGAMENTO\s+(RECEBIDO|EFETUADO|DE\s+FATURA)/i.test(desc))) {
            return false;
          }
          return true;
        });
        if (stateObj.transactions.length !== beforeLen) {
          changed = true;
        }

        stateObj.transactions.forEach(tx => {
          if (!tx) return;
          const acc = accMap.get(tx.accountId);
          const isCard = acc && acc.type === "CREDIT_CARD";
          const desc = (tx.description || "").trim();
          if (
            !isCard &&
            (tx.subcategoryId === "sub_pag_fatura" ||
              /NU\s+PAGAMENTOS\s+S\/?A|PAGAMENTO\s+DE\s+FATURA|PAGTO\s+FATURA|FATURA\s+CARTAO|DEBITO\s+AUTOMATICO\s+FATURA/i.test(desc))
          ) {
            tx.subcategoryId = "sub_pag_fatura";
            tx.type = "TRANSFER";
            tx.projectionId = null;
            tx.amount = Math.abs(Number(tx.amount) || 0);
            changed = true;
          }
        });
      }

      stateObj.schemaPatch = 14;
      changed = true;
    }

    // Patch incremental 15: move "Anuidade de Cartão" (sub_anuidade) para "Taxas & Tarifas Bancárias" (cat_taxas_bancarias)
    // e renomeia a categoria macro "Anuidades & Parcelados" (cat_financeiro) para "Parcelados"
    if ((stateObj.schemaPatch || 0) < 15) {
      if (Array.isArray(stateObj.categories)) {
        const catFin = stateObj.categories.find(c => c.id === "cat_financeiro");
        if (catFin) {
          catFin.name = "Parcelados";
          changed = true;
        }
      }

      if (Array.isArray(stateObj.subcategories)) {
        const subAnuidade = stateObj.subcategories.find(s => s.id === "sub_anuidade");
        if (subAnuidade) {
          subAnuidade.categoryId = "cat_taxas_bancarias";
          changed = true;
        }
      }

      stateObj.schemaPatch = 15;
      changed = true;
    }

    // Patch incremental 16: grava direção contábil exata (transferDirection: IN/OUT) em todas as transferências
    // a partir do código do extrato bancário (ex: dígito de sinal do OFX BB) e inicializa saldos de conciliação
    if ((stateObj.schemaPatch || 0) < 16) {
      const accMap = new Map((stateObj.accounts || []).map(a => [a.id, a]));
      if (!stateObj.settings) stateObj.settings = {};
      if (!stateObj.settings.accountMonthBalances) {
        stateObj.settings.accountMonthBalances = {};
      }

      if (Array.isArray(stateObj.transactions)) {
        stateObj.transactions.forEach(tx => {
          if (!tx) return;
          const acc = accMap.get(tx.accountId);
          const isCard = Boolean(acc && acc.type === "CREDIT_CARD");
          const hash = String(tx.importHash || "");
          const desc = String(tx.description || "").toLowerCase();

          if (tx.type === "TRANSFER" || tx.subcategoryId === "sub_pag_fatura" || tx.subcategoryId === "sub_transf_propria") {
            tx.type = "TRANSFER";
            tx.projectionId = null;
            tx.amount = Math.abs(Number(tx.amount) || 0);

            if (tx.transferDirection !== "IN" && tx.transferDirection !== "OUT") {
              const bbMatch = hash.match(/^ofx_cc_[^_]+_\d{8}([01])\d+$/);
              const canonMatch = hash.match(/_(C|D)_/);
              if (bbMatch) {
                tx.transferDirection = bbMatch[1] === "0" ? "IN" : "OUT";
              } else if (canonMatch) {
                tx.transferDirection = canonMatch[1] === "C" ? "IN" : "OUT";
              } else if (tx.subcategoryId === "sub_pag_fatura") {
                tx.transferDirection = isCard ? "IN" : "OUT";
              } else if (tx.accountId === "cc_bruno_1794345904021" && desc.includes("pix transf")) {
                tx.transferDirection = "IN";
              } else if (desc.includes("recebid") || desc.includes("crédito") || desc.includes("credito") || desc.includes("resgate")) {
                tx.transferDirection = "IN";
              } else {
                tx.transferDirection = "OUT";
              }
            }
            changed = true;
          }
        });
      }

      stateObj.schemaPatch = 16;
      changed = true;
    }

    // Patch incremental 17: remove duplicidades cruzadas CSV vs OFX na mesma conta/competência preservando categorias e notas editadas
    if ((stateObj.schemaPatch || 0) < 17) {
      if (Array.isArray(stateObj.transactions)) {
        const norm = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/\s+/g, " ").trim();
        const fallbackSubs = new Set(["sub_outros", "sub_parceladas"]);
        const ofxTxs = stateObj.transactions.filter(t => t && String(t.importHash || "").startsWith("ofx_"));
        const csvTxs = stateObj.transactions.filter(t => t && String(t.importHash || "").startsWith("csv_"));
        const usedOfxIds = new Set();
        const removeCsvIds = new Set();

        csvTxs.forEach(c => {
          const cMs = c.transactionDate ? new Date(c.transactionDate + "T12:00:00").getTime() : NaN;
          const match = ofxTxs.find(o => {
            if (usedOfxIds.has(o.id)) return false;
            if (o.accountId !== c.accountId || o.competenceMonth !== c.competenceMonth) return false;
            if ((Number(o.amount) < 0) !== (Number(c.amount) < 0)) return false;
            if (Math.abs(Math.abs(Number(o.amount) || 0) - Math.abs(Number(c.amount) || 0)) >= 0.01) return false;
            if (norm(o.description) !== norm(c.description)) return false;
            if (!isNaN(cMs) && o.transactionDate) {
              const oMs = new Date(o.transactionDate + "T12:00:00").getTime();
              if (!isNaN(oMs) && Math.abs(oMs - cMs) > 4 * 86400000) return false;
            }
            return true;
          });
          if (match) {
            usedOfxIds.add(match.id);
            if (c.subcategoryId && !fallbackSubs.has(c.subcategoryId) && fallbackSubs.has(match.subcategoryId)) {
              match.subcategoryId = c.subcategoryId;
              match.ownership = c.ownership || match.ownership;
            }
            if (c.notes && !match.notes) match.notes = c.notes;
            removeCsvIds.add(c.id);
          }
        });

        if (removeCsvIds.size > 0) {
          stateObj.transactions = stateObj.transactions.filter(t => !removeCsvIds.has(t.id));
          if (Array.isArray(stateObj.statementImports)) {
            stateObj.statementImports.forEach(b => {
              if (Array.isArray(b.txIds)) {
                b.txIds = b.txIds.filter(id => !removeCsvIds.has(id));
                b.txCount = b.txIds.length;
              }
            });
          }
        }
      }
      stateObj.schemaPatch = 17;
      changed = true;
    }

    // Patch incremental 18: higieniza memória de estabelecimentos poluída por chutes automáticos,
    // corrige palavras-chave com prefixo Pix/data e repara lançamentos de fatura (ex: NU PAGAMENTOS S.A. - INST) e despesas caídas em Receita
    if ((stateObj.schemaPatch || 0) < 18) {
      const parser = window.StatementParser;
      const catMap = new Map((stateObj.categories || []).map(c => [c.id, c]));
      const subMap = new Map((stateObj.subcategories || []).map(s => [s.id, s]));
      const accMap = new Map((stateObj.accounts || []).map(a => [a.id, a]));

      // 1. Enriquece e limpa palavras-chave das subcategorias
      (stateObj.subcategories || []).forEach(sub => {
        if (!sub) return;
        if (!Array.isArray(sub.keywords)) sub.keywords = [];

        // Limpa palavras-chave que haviam sido salvas com cabeçalho "PIX - ENVIADO - DD/MM HH:MM ..."
        if (parser && parser.extractCleanTargetText) {
          sub.keywords = Array.from(new Set(
            sub.keywords
              .map(kw => {
                const raw = String(kw || "").trim();
                if (/^PIX\s*(?:OPEN\s+FINANCE\s+)?-?\s*(?:ENVIADO|RECEBIDO|ENVIO)/i.test(raw)) {
                  const cleaned = parser.extractCleanTargetText(raw);
                  return (cleaned || raw).toUpperCase();
                }
                return raw;
              })
              .filter(Boolean)
          ));
        }

        if (sub.id === "sub_pag_fatura") {
          ["NU PAGAMENTOS", "ITAU UNIBANCO HOLDING", "ITAUCARD", "OUROCARD"].forEach(k => {
            if (!sub.keywords.includes(k)) sub.keywords.push(k);
          });
        } else if (sub.id === "sub_delivery") {
          ["99FOOD", "99 FOOD"].forEach(k => {
            if (!sub.keywords.includes(k)) sub.keywords.push(k);
          });
        } else if (sub.id === "sub_feira_sup") {
          if (!sub.keywords.includes("HORTIFRU")) sub.keywords.push("HORTIFRU");
        } else if (sub.id === "sub_parceladas") {
          // Remove "PARCELA" das keywords duras para não sombrear regras específicas (o fallback de parcelas já cuida disso)
          sub.keywords = sub.keywords.filter(k => String(k || "").trim().toUpperCase() !== "PARCELA");
        }
      });

      // 2. Higieniza merchantMemory (remove categorias de receita/fallback e chaves corrompidas como UBER *TRIP -> sub_aluguel)
      if (stateObj.merchantMemory && typeof stateObj.merchantMemory === "object") {
        const forbiddenMemSubs = new Set(["sub_outros", "sub_sem_categoria", "sub_parceladas", "sub_pag_fatura", "sub_transf_propria"]);
        const cleanedMemory = {};
        Object.entries(stateObj.merchantMemory).forEach(([rawKey, val]) => {
          if (!val || !val.subcategoryId || forbiddenMemSubs.has(val.subcategoryId)) return;
          const sub = subMap.get(val.subcategoryId);
          if (!sub) return;
          const cat = catMap.get(sub.categoryId);
          if (sub.categoryId === "cat_receitas" || (cat && (cat.type === "INCOME" || cat.type === "TRANSFER"))) return;

          const normKey = parser && parser.normalizeMerchantKey ? parser.normalizeMerchantKey(rawKey) : rawKey;
          if (!normKey) return;
          // Corrige colisão histórica conhecida UBER -> Aluguel
          if (/\bUBER\b/.test(normKey) && val.subcategoryId === "sub_aluguel") return;

          cleanedMemory[normKey] = val;
        });
        stateObj.merchantMemory = cleanedMemory;
      }

      // 3. Repara transações existentes afetadas pelas falhas de pontuação/direção/fallback
      if (Array.isArray(stateObj.transactions) && parser && parser.autoClassify) {
        const untriagedSet = new Set(["sub_outros", "sub_sem_categoria"]);
        stateObj.transactions.forEach(tx => {
          if (!tx) return;
          const acc = accMap.get(tx.accountId);
          const isCard = Boolean(acc && acc.type === "CREDIT_CARD");
          const curSub = subMap.get(tx.subcategoryId);
          const curCat = curSub ? catMap.get(curSub.categoryId) : null;

          // Caso A: Pagamento de fatura em conta corrente que caiu em Outros/Despesa (ex: "Pix - Enviado - ... NU PAGAMENTOS S.A. - INST")
          if (!isCard && tx.type === "EXPENSE" && parser.isInvoicePaymentDescription && parser.isInvoicePaymentDescription(tx.description, false, -1)) {
            tx.type = "TRANSFER";
            tx.subcategoryId = "sub_pag_fatura";
            tx.transferDirection = "OUT";
            tx.ownership = "COLLECTIVE";
            tx.projectionId = null;
            tx.amount = Math.abs(Number(tx.amount) || 0);
            if (parser.extractTransferPixDetails) {
              const info = parser.extractTransferPixDetails(tx.description, "TRANSFER", acc);
              if (info.counterparty && !tx.counterparty) tx.counterparty = info.counterparty;
              if (info.originLabel) tx.originLabel = info.originLabel;
              if (info.destinationLabel) tx.destinationLabel = info.destinationLabel;
            }
            return;
          }

          // Caso B: Despesa (saída) que havia caído erroneamente em subcategoria de RECEITA (ex: "RT " casando em "ROBERTO" ou "AXO ARTE")
          const isExpenseInIncomeSub = tx.type === "EXPENSE" && (
            !curSub || curSub.categoryId === "cat_receitas" || (curCat && curCat.type === "INCOME")
          );

          // Caso C: Lançamento ainda parado em "Outros / Sem Categoria" que agora casa com regra de alta confiança
          const isUntriaged = tx.type === "EXPENSE" && untriagedSet.has(tx.subcategoryId);

          if (isExpenseInIncomeSub || isUntriaged) {
            const signedAmt = isCard
              ? (Number(tx.amount) < 0 ? Math.abs(Number(tx.amount)) : -Math.abs(Number(tx.amount)))
              : -Math.abs(Number(tx.amount));
            const res = parser.autoClassify(
              tx.description,
              signedAmt,
              isCard,
              stateObj.subcategories,
              stateObj.projections || [],
              tx.competenceMonth,
              (acc && acc.ownerId) || tx.paidByUserId || "bruno",
              stateObj
            );
            if (!res) return;

            if (res.type === "TRANSFER") {
              tx.type = "TRANSFER";
              tx.subcategoryId = res.subcategoryId;
              tx.transferDirection = "OUT";
              tx.ownership = res.ownership;
              tx.projectionId = null;
              tx.amount = Math.abs(Number(tx.amount) || 0);
            } else if (isExpenseInIncomeSub || (isUntriaged && res.confidence === "HIGH" && !untriagedSet.has(res.subcategoryId) && res.subcategoryId !== "sub_parceladas")) {
              tx.subcategoryId = res.subcategoryId;
              tx.ownership = res.ownership || tx.ownership;
              tx.projectionId = res.projectionId || null;
            }
          }
        });
      }

      stateObj.schemaPatch = 18;
      changed = true;
    }

    // Patch incremental 19: substitui palavras-chave genéricas de fábrica em contas fixas (ex: "TIM" que casou em "Hoptimo",
    // "AMIL" que casou em "Pastel da Família", "AGUA", "LUZ", "GAS") exclusivamente pelos fornecedores reais das contas da casa
    if ((stateObj.schemaPatch || 0) < 19) {
      const exactProviderKeywords = {
        sub_luz: ["LIGHT SERVICOS DE ELETRIC", "CONTA LUZ - LIGHT", "LIGHT S.A", "LIGHT SA"],
        sub_gas: ["CEG-CIA DISTRIBUIDORA", "CONTA GAS - CEG", "* CEG *"],
        sub_condominio: ["AGUAS DO RIO", "CONDOMINIO"],
        sub_internet: ["VIVO FIXO", "VIVO FIBRA"],
        sub_celular: ["TELEFONICA BRAS", "VIVO MOVEL"],
        sub_plano_saude: ["BRADESCO SAUDE"],
        sub_seguro_carro: ["TOKIO MARINE"]
      };

      (stateObj.subcategories || []).forEach(sub => {
        if (!sub || !exactProviderKeywords[sub.id]) return;
        sub.keywords = [...exactProviderKeywords[sub.id]];
      });

      // Remove memórias contaminadas por falso-positivo de substring ("Hoptimo"->Celular, "Pastel da Familia"->Plano de Saúde, "Amazon"->Caio)
      if (stateObj.merchantMemory && typeof stateObj.merchantMemory === "object") {
        Object.keys(stateObj.merchantMemory).forEach(k => {
          const entry = stateObj.merchantMemory[k];
          if (!entry) return;
          const ku = k.toUpperCase();
          if (
            (ku.includes("HOPTIMO") && entry.subcategoryId === "sub_celular") ||
            (ku.includes("PASTEL DA FAMILIA") && entry.subcategoryId === "sub_plano_saude") ||
            (ku.includes("TRADE TRUST") && entry.subcategoryId === "sub_celular") ||
            (ku.includes("AMAZON") && entry.subcategoryId === "sub_caio") ||
            (ku.includes("BRUNO CAIO") && entry.subcategoryId === "sub_caio")
          ) {
            delete stateObj.merchantMemory[k];
          }
        });
      }

      // Libera os lançamentos vítimas desses falsos-positivos de fábrica ("Hoptimo" em Celular e "Pastel da Familia M" em Plano de Saúde)
      if (Array.isArray(stateObj.transactions)) {
        stateObj.transactions.forEach(tx => {
          if (!tx) return;
          const descUp = String(tx.description || "").toUpperCase();
          if (
            (descUp.includes("HOPTIMO") && tx.subcategoryId === "sub_celular") ||
            (descUp.includes("PASTEL DA FAMILIA") && tx.subcategoryId === "sub_plano_saude")
          ) {
            tx.subcategoryId = (stateObj.merchantMemory && stateObj.merchantMemory["HOPTIMO"] && descUp.includes("HOPTIMO"))
              ? stateObj.merchantMemory["HOPTIMO"].subcategoryId
              : "sub_outros";
            tx.projectionId = null;
          }
        });
      }

      stateObj.schemaPatch = 19;
      changed = true;
    }

    // Patch incremental 20: sincroniza automaticamente parcelas pagas do Financiamento Imobiliário com extratos já importados
    if ((stateObj.schemaPatch || 0) < 20) {
      this.syncFinancingScheduleWithTransactions(stateObj);
      stateObj.schemaPatch = 20;
      changed = true;
    }

    // Patch incremental 21: separa a macro-categoria "Moradia & Contas Fixas" em duas categorias independentes:
    // "Moradia" (Aluguel, Financiamento Imobiliário, IPTU, Faxina, Manutenção Casa, etc.) e
    // "Contas Fixas" (Luz/Energia, Gás, Água/Condomínio, Internet Casa, Celular, Vigias/Segurança)
    if ((stateObj.schemaPatch || 0) < 21) {
      if (!Array.isArray(stateObj.categories)) stateObj.categories = [];

      const catMoradia = stateObj.categories.find(c => c && c.id === "cat_moradia");
      if (catMoradia) {
        catMoradia.name = "Moradia";
        catMoradia.sortOrder = 1;
      }

      let catContasFixas = stateObj.categories.find(c => c && c.id === "cat_contas_fixas");
      if (!catContasFixas) {
        stateObj.categories.forEach(c => {
          if (c && c.id !== "cat_moradia" && typeof c.sortOrder === "number" && c.sortOrder >= 2) {
            c.sortOrder = Math.round(c.sortOrder) + 1;
          }
        });
        catContasFixas = {
          id: "cat_contas_fixas",
          icon: "file-text",
          name: "Contas Fixas",
          type: "EXPENSE",
          color: "#0284c7",
          sortOrder: 2
        };
        const moradiaIdx = stateObj.categories.findIndex(c => c && c.id === "cat_moradia");
        if (moradiaIdx >= 0) {
          stateObj.categories.splice(moradiaIdx + 1, 0, catContasFixas);
        } else {
          stateObj.categories.unshift(catContasFixas);
        }
      } else {
        catContasFixas.name = "Contas Fixas";
        catContasFixas.type = "EXPENSE";
        if (!catContasFixas.color) catContasFixas.color = "#0284c7";
      }

      const fixedBillSubIds = new Set([
        "sub_condominio",
        "sub_luz",
        "sub_gas",
        "sub_internet",
        "sub_celular",
        "sub_vigias"
      ]);

      (stateObj.subcategories || []).forEach(sub => {
        if (!sub) return;
        if (fixedBillSubIds.has(sub.id)) {
          sub.categoryId = "cat_contas_fixas";
          sub.isFixed = true;
        }
      });

      if (stateObj.settings && typeof stateObj.settings === "object") {
        const activeCatsByMonth = stateObj.settings.activeCategoryIdsByMonth;
        const activeSubsByMonth = stateObj.settings.activeSubcategoryIdsByMonth || {};
        if (activeCatsByMonth && typeof activeCatsByMonth === "object") {
          Object.keys(activeCatsByMonth).forEach(ym => {
            const arr = activeCatsByMonth[ym];
            if (!Array.isArray(arr)) return;
            const subArr = Array.isArray(activeSubsByMonth[ym]) ? activeSubsByMonth[ym] : [];
            const hasFixedSub = subArr.some(sid => fixedBillSubIds.has(sid));
            if ((arr.includes("cat_moradia") || hasFixedSub) && !arr.includes("cat_contas_fixas")) {
              arr.push("cat_contas_fixas");
            }
          });
        }

        const simByMonth = stateObj.settings.simulationValuesByMonth;
        if (simByMonth && typeof simByMonth === "object") {
          Object.keys(simByMonth).forEach(ym => {
            const simMap = simByMonth[ym];
            if (!simMap || typeof simMap !== "object") return;
            if (simMap["macro__cat_moradia"] !== undefined && simMap["macro__cat_contas_fixas"] === undefined) {
              const oldMacroSim = Number(simMap["macro__cat_moradia"]) || 0;
              if (oldMacroSim > 0) {
                const fixedProjsSum = (stateObj.projections || [])
                  .filter(p => p && p.monthYear === ym && fixedBillSubIds.has(p.subcategoryId))
                  .reduce((s, p) => s + (Number(p.plannedAmount) || 0), 0);
                const fixedShare = Math.min(oldMacroSim, Number(fixedProjsSum.toFixed(2)));
                simMap["macro__cat_contas_fixas"] = fixedShare;
                simMap["macro__cat_moradia"] = Number(Math.max(0, oldMacroSim - fixedShare).toFixed(2));
              } else {
                simMap["macro__cat_contas_fixas"] = 0;
              }
            }
          });
        }
      }

      stateObj.schemaPatch = 21;
      changed = true;
    }

    // Mantém a tabela SAC sempre sincronizada com os lançamentos de extrato em qualquer carregamento
    if (this.syncFinancingScheduleWithTransactions(stateObj)) {
      changed = true;
    }

    return changed;
  },

  loadState() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        this.state = JSON.parse(saved);
        if (
          (!this.state.transactions || this.state.transactions.length === 0) &&
          window.INITIAL_SEED_DATA &&
          Array.isArray(window.INITIAL_SEED_DATA.transactions) &&
          window.INITIAL_SEED_DATA.transactions.length > 0
        ) {
          console.warn("Estado local vazio detectado. Restaurando a partir do backup estruturado...");
          this.state = JSON.parse(JSON.stringify(window.INITIAL_SEED_DATA));
          this.saveState(false, false);
        } else if (this.upgradeStateToLatest(this.state)) {
          this.saveState(false, false);
        }
      } else {
        this.state = JSON.parse(JSON.stringify(window.INITIAL_SEED_DATA));
        this.saveState(false, false);
      }
    } catch (e) {
      console.error("Erro ao carregar estado local, usando seed inicial:", e);
      this.state = JSON.parse(JSON.stringify(window.INITIAL_SEED_DATA));
    }
    this.showSimulationColumn = Boolean(this.state && this.state.settings && this.state.settings.showSimulationColumn);
    this.simulationAddInstallments = Boolean(this.state && this.state.settings && this.state.settings.simulationAddInstallments);
    this.lastSavedSnapshot = JSON.stringify({
      state: this.state,
      stagedImports: this.stagedImports
    });
  },

  pushUndoSnapshot() {
    if (!this.lastSavedSnapshot) return;
    const top = this.undoStack[this.undoStack.length - 1];
    if (top !== this.lastSavedSnapshot) {
      this.undoStack.push(this.lastSavedSnapshot);
      if (this.undoStack.length > 30) {
        this.undoStack.shift();
      }
    }
  },

  saveState(syncCloud = true, recordUndo = true) {
    this._renderVersion = (this._renderVersion || 0) + 1;
    const currentSnapshot = JSON.stringify({
      state: this.state,
      stagedImports: this.stagedImports
    });
    if (recordUndo && syncCloud && this.lastSavedSnapshot && this.lastSavedSnapshot !== currentSnapshot) {
      this.pushUndoSnapshot();
    }
    this.lastSavedSnapshot = currentSnapshot;

    localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
    if (syncCloud && window.SupabaseSync && window.SupabaseSync.isConfigured()) {
      const cfg = window.SupabaseSync.getConfig();
      if (cfg.autoSync) {
        window.SupabaseSync.pushState(this.state, this.loggedUser).catch(err => {
          console.warn("Sync automático pendente:", err.message);
        });
      }
    }
  },

  undoLastAction() {
    if (!this.undoStack || this.undoStack.length === 0) {
      this.showToast("Não há ações anteriores para desfazer.", "info");
      return;
    }
    const prevSnapshotStr = this.undoStack.pop();
    try {
      const parsed = JSON.parse(prevSnapshotStr);
      if (parsed && parsed.state) {
        this.state = parsed.state;
        this.stagedImports = Array.isArray(parsed.stagedImports) ? parsed.stagedImports : [];
        this.selectedTxIds = [];
        this.saveState(true, false);
        this.renderAll();
        this.showToast("↩️ Última ação desfeita (Ctrl+Z)!", "success");
      }
    } catch (err) {
      console.error("Erro ao desfazer ação:", err);
    }
  },

  updateUndoAndBulkUI() {
    // Limpa IDs selecionados que não existem mais
    const validIds = new Set((this.state.transactions || []).map(t => t.id));
    this.selectedTxIds = (this.selectedTxIds || []).filter(id => validIds.has(id));
    const selCount = this.selectedTxIds.length;

    const undoBtn = document.getElementById("undo-top-btn");
    if (undoBtn) {
      undoBtn.classList.toggle("hidden", this.undoStack.length === 0);
      undoBtn.classList.toggle("inline-flex", this.undoStack.length > 0);
    }

    const histBulkBtn = document.getElementById("history-bulk-delete-btn");
    const histBulkLabel = document.getElementById("history-bulk-delete-label");
    const histBulkRecat = document.getElementById("history-bulk-recategorize");
    const histBulkRecatBtn = document.getElementById("history-bulk-recategorize-btn");
    if (histBulkBtn) {
      histBulkBtn.classList.toggle("hidden", selCount === 0);
      histBulkBtn.classList.toggle("inline-flex", selCount > 0);
      if (histBulkLabel) {
        histBulkLabel.textContent = `Excluir (${selCount})`;
      }
    }
    if (histBulkRecat) {
      histBulkRecat.classList.toggle("hidden", selCount === 0);
      histBulkRecat.classList.toggle("inline-block", selCount > 0);
      if (selCount > 0) {
        histBulkRecat.innerHTML = `<option value="">🏷️ Recategorizar (${selCount}) p/...</option>` + this.buildSubcategorySelectOptionsHTML("", false);
      }
    }
    if (histBulkRecatBtn) {
      histBulkRecatBtn.classList.toggle("hidden", selCount === 0);
      histBulkRecatBtn.classList.toggle("inline-flex", selCount > 0);
      const lbl = document.getElementById("history-bulk-recategorize-label");
      if (lbl) lbl.textContent = `🏷️ Recategorizar (${selCount})...`;
    }

    const floatBar = document.getElementById("floating-bulk-bar");
    const floatCount = document.getElementById("floating-bulk-count");
    const floatRecat = document.getElementById("floating-bulk-recategorize");
    const floatRecatBtn = document.getElementById("floating-bulk-recategorize-btn");
    if (floatBar) {
      floatBar.classList.toggle("hidden", selCount === 0);
      floatBar.classList.toggle("flex", selCount > 0);
      if (floatCount) {
        floatCount.textContent = `${selCount} ${selCount === 1 ? "item selecionado" : "itens selecionados"}`;
      }
      if (floatRecat && selCount > 0) {
        floatRecat.innerHTML = `<option value="">🏷️ Recategorizar p/...</option>` + this.buildSubcategorySelectOptionsHTML("", false);
      }
      if (floatRecatBtn) {
        floatRecatBtn.classList.toggle("hidden", selCount === 0);
        floatRecatBtn.classList.toggle("inline-flex", selCount > 0);
      }

      const sameOriginBtn = document.getElementById("floating-bulk-same-origin-btn");
      const sameOriginLabel = document.getElementById("floating-bulk-same-origin-label");
      if (sameOriginBtn) {
        const extraMatchingIds = selCount > 0 ? this.getExtraSameOriginTxIdsForSelection() : [];
        const hasExtra = extraMatchingIds.length > 0;
        sameOriginBtn.classList.toggle("hidden", !hasExtra);
        sameOriginBtn.classList.toggle("inline-flex", hasExtra);
        if (sameOriginLabel && hasExtra) {
          sameOriginLabel.textContent = `+ Mesma origem (${extraMatchingIds.length})`;
        }
      }
    }
  },

  escapeHTML(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  },

  buildPixFlowBadgesHTML(txId, txObj, stagedIdx = null) {
    if (!txObj) return "";
    const normDesc = (txObj.description || "").toUpperCase();
    const isPixOrTransfer =
      txObj.type === "TRANSFER" ||
      Boolean(txObj.counterparty || txObj.originLabel || txObj.destinationLabel) ||
      /\b(PIX|TED|DOC|TRANSF|TRANSFERENCIA|RESGATE|APLICACAO)\b/i.test(normDesc);
    if (!isPixOrTransfer) return "";

    const clickCall = stagedIdx !== null
      ? `App.openTxNoteModal(null, ${stagedIdx})`
      : `App.openTxNoteModal('${txId}', null)`;

    const cp = (txObj.counterparty || "").trim();
    const orig = (txObj.originLabel || "").trim();
    const dest = (txObj.destinationLabel || "").trim();
    const dirPrefix = txObj.type === "INCOME" ? "De:" : txObj.type === "EXPENSE" ? "Para:" : "De/Para:";

    const parts = [];
    if (cp) {
      parts.push(`
        <button
          type="button"
          onclick="${clickCall}"
          class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-50 hover:bg-sky-100 text-sky-900 border border-sky-200 text-[10px] font-bold transition cursor-pointer max-w-full"
          title="Clique para editar quem enviou/recebeu e as contas de origem/destino"
        >
          <span class="shrink-0">👤</span>
          <span class="truncate max-w-[180px] sm:max-w-[240px]">${dirPrefix} ${this.escapeHTML(cp)}</span>
        </button>
      `);
    }
    if (orig || dest) {
      const flowText = orig && dest
        ? `${orig} → ${dest}`
        : orig
        ? `Origem: ${orig}`
        : `Destino: ${dest}`;
      parts.push(`
        <button
          type="button"
          onclick="${clickCall}"
          class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-stone-100 hover:bg-stone-200 text-stone-700 border border-stone-200 text-[10px] font-semibold transition cursor-pointer max-w-full"
          title="Contas de origem e destino detectadas (clique para editar)"
        >
          <span class="shrink-0">🏦</span>
          <span class="truncate max-w-[180px] sm:max-w-[240px]">${this.escapeHTML(flowText)}</span>
        </button>
      `);
    }
    if (parts.length === 0) {
      parts.push(`
        <button
          type="button"
          onclick="${clickCall}"
          class="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-sky-50 hover:bg-sky-100 text-sky-700 border border-sky-200 text-[10px] font-bold transition cursor-pointer"
          title="Informar de quem/para quem foi este Pix ou transferência"
        >
          + De/Para
        </button>
      `);
    }
    return parts.join("");
  },

  buildTxNoteBadgeHTML(txId, notes, stagedIdx = null) {
    const clean = (notes || "").trim();
    const clickCall = stagedIdx !== null
      ? `App.openTxNoteModal(null, ${stagedIdx})`
      : `App.openTxNoteModal('${txId}', null)`;

    if (clean) {
      return `
        <button
          type="button"
          onclick="${clickCall}"
          class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100/90 hover:bg-amber-200 text-amber-950 border border-amber-300/70 text-[11px] font-bold transition cursor-pointer shrink-0"
          title="Clique para editar a identificação deste lançamento"
        >
          <span>📝</span>
          <span class="truncate max-w-[180px]">${this.escapeHTML(clean)}</span>
        </button>
      `;
    }
    return `
      <button
        type="button"
        onclick="${clickCall}"
        class="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-stone-100 hover:bg-amber-50 text-stone-500 hover:text-amber-800 border border-stone-200/80 text-[10px] font-bold transition cursor-pointer shrink-0"
        title="Adicionar descrição para facilitar a identificação (parceladas propagam automaticamente)"
      >
        + Desc.
      </button>
    `;
  },

  buildSubcategorySelectOptionsHTML(selectedSubId = "", includeOwnershipSuffix = true) {
    return (this.state.categories || [])
      .map(cat => {
        const subs = (this.state.subcategories || []).filter(s => s.categoryId === cat.id);
        if (subs.length === 0) return "";
        return (
          `<optgroup label="${cat.name}">` +
          subs
            .map(s => {
              const label = includeOwnershipSuffix ? this.formatSubOptionLabel(s) : s.name;
              return `<option value="${s.id}" ${s.id === selectedSubId ? "selected" : ""}>${label}</option>`;
            })
            .join("") +
          `</optgroup>`
        );
      })
      .join("");
  },

  resetToSpreadsheetSeed() {
    if (!confirm("Deseja zerar o banco de dados (lançamentos, metas e cartões) para começar do zero?")) {
      return;
    }
    this.state = JSON.parse(JSON.stringify(window.INITIAL_SEED_DATA));
    this.stagedImports = [];
    this.importTargetAccountId = "cc_bruno";
    this.saveState(true);
    this.renderAll();
    this.showToast("🫒 Banco de dados zerado! Pronto para cadastrar do zero.", "success");
  },

  async initSupabase() {
    if (!window.SupabaseSync) return;
    const connected = window.SupabaseSync.initClient((remoteState, updatedBy) => {
      this.upgradeStateToLatest(remoteState);
      this.state = remoteState;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
      this.renderAll();
      this.showToast(`🫒 Atualizado em tempo real (${updatedBy || "nuvem"})`, "info");
    });
    this.updateCloudBadge(connected);

    if (connected) {
      try {
        const remoteState = await window.SupabaseSync.pullState();
        if (remoteState && remoteState.transactions) {
          const upgraded = this.upgradeStateToLatest(remoteState);
          this.state = remoteState;
          localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
          if (upgraded) {
            await window.SupabaseSync.pushState(this.state, this.loggedUser);
          }
          this.renderAll();
        } else {
          await window.SupabaseSync.pushState(this.state, this.loggedUser);
        }
      } catch (err) {
        console.warn("Aviso ao verificar estado inicial no Supabase:", err.message);
      }
    }
  },

  updateCloudBadge(connected) {
    const badge = document.getElementById("cloud-status-badge");
    if (!badge) return;
    if (connected) {
      badge.className = "inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-lime-100 text-lime-800 border border-lime-300/70 cursor-pointer";
      badge.innerHTML = `<span class="w-1.5 h-1.5 rounded-full bg-lime-600"></span> Online`;
    } else {
      badge.className = "inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800 border border-amber-300/70 cursor-pointer";
      badge.innerHTML = `<span class="w-1.5 h-1.5 rounded-full bg-amber-500"></span> Local`;
    }
  },

  formatBRL(value) {
    const num = Number(value) || 0;
    return num.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  },

  formatDateBR(isoDate) {
    if (!isoDate) return "-";
    const parts = isoDate.split("-");
    if (parts.length !== 3) return isoDate;
    return `${parts[2]}/${parts[1]}`;
  },

  getMonthLabel(monthYear) {
    if (!monthYear) return "";
    const [y, m] = monthYear.split("-");
    const months = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
    return `${months[parseInt(m, 10) - 1] || m} ${y}`;
  },

  getShortMonthOffsetLabel(monthYear, delta) {
    if (!monthYear) return "";
    const [y, m] = monthYear.split("-").map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    const shortMonths = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
    const sm = shortMonths[d.getMonth()] || "";
    const sy = d.getFullYear();
    return sy !== y ? `${sm}/${String(sy).slice(-2)}` : sm;
  },

  changeMonth(delta, options = {}) {
    if (options && options.fromButton && this._suppressMonthClickUntil && Date.now() < this._suppressMonthClickUntil) {
      return;
    }
    const [y, m] = this.state.settings.activeMonth.split("-").map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    const newY = d.getFullYear();
    const newM = String(d.getMonth() + 1).padStart(2, "0");
    const targetMonth = `${newY}-${newM}`;

    this.state.settings.activeMonth = targetMonth;
    this.ensureMonthProjections(targetMonth);
    this.saveState(false);
    this.renderAll();

    const track = document.getElementById("month-selector-track");
    if (track) {
      track.style.transition = "";
      track.style.transform = "";
      track.style.opacity = "";
      track.classList.remove("oli-month-slide-next", "oli-month-slide-prev");
      void track.offsetWidth;
      track.classList.add(delta >= 0 ? "oli-month-slide-next" : "oli-month-slide-prev");
      clearTimeout(this._monthAnimTimer);
      this._monthAnimTimer = setTimeout(() => {
        track.classList.remove("oli-month-slide-next", "oli-month-slide-prev");
      }, 220);
    }
  },

  ensureMonthProjections(monthYear) {
    const existing = this.state.projections.filter(p => p.monthYear === monthYear);
    if (existing.length > 0) return;

    const baseProjs = this.state.projections.filter(p => p.monthYear === "2026-11");
    for (const bp of baseProjs) {
      this.state.projections.push({
        id: "proj_" + monthYear.replace("-", "") + "_" + Math.random().toString(36).substring(2, 7),
        monthYear: monthYear,
        subcategoryId: bp.subcategoryId,
        title: bp.title,
        plannedAmount: bp.plannedAmount,
        accountId: bp.accountId,
        ownership: bp.ownership,
        isFixed: bp.isFixed,
        dueDay: bp.dueDay
      });
    }
  },

  getSubcategory(subId) {
    const found = this.state.subcategories.find(s => s.id === subId);
    if (found) return found;
    const defaultSemCat = this.state.subcategories.find(s => s.id === "sub_sem_categoria");
    if (defaultSemCat) return defaultSemCat;
    return { id: subId || "sub_sem_categoria", name: "Sem Categoria", categoryId: "cat_outros" };
  },

  getCategory(catId) {
    return this.state.categories.find(c => c.id === catId) || { id: catId, name: "Outros", color: "#4d7c0f", icon: "folder" };
  },

  getProjectionType(proj) {
    if (!proj || !proj.subcategoryId) return "EXPENSE";
    const sub = this.getSubcategory(proj.subcategoryId);
    if (!sub) return "EXPENSE";
    const cat = this.getCategory(sub.categoryId);
    return (cat && cat.type) ? cat.type : "EXPENSE";
  },

  isInternalOrInvoiceTransfer(tx) {
    if (!tx) return false;
    if (tx.type === "TRANSFER") return true;
    if (tx.subcategoryId === "sub_pag_fatura" || tx.subcategoryId === "sub_transf_propria") return true;
    const sub = this.getSubcategory(tx.subcategoryId);
    const cat = sub ? this.getCategory(sub.categoryId) : null;
    return Boolean(cat && (cat.type === "TRANSFER" || cat.id === "cat_transferencia" || cat.id === "cat_pagamento_fatura"));
  },

  inferTxFlowDirection(tx) {
    if (!tx) return "OUT";
    if (tx.transferDirection === "IN" || tx.transferDirection === "OUT") {
      return tx.transferDirection;
    }
    const acc = this.getAccount(tx.accountId);
    if (acc && acc.type === "CREDIT_CARD") {
      return (Number(tx.amount) < 0 || tx.isInvoiceCredit) ? "IN" : "OUT";
    }
    if (tx.type === "INCOME") return "IN";
    if (tx.type === "EXPENSE") return "OUT";
    return this.getTransferDirection(tx);
  },

  getTransferDirection(tx) {
    if (!tx) return "OUT";
    if (tx.transferDirection === "IN" || tx.transferDirection === "OUT") {
      return tx.transferDirection;
    }
    const hash = String(tx.importHash || "");
    const bbMatch = hash.match(/^ofx_cc_[^_]+_\d{8}([01])\d+$/);
    if (bbMatch) {
      return bbMatch[1] === "0" ? "IN" : "OUT";
    }
    const canonMatch = hash.match(/_(C|D)_/);
    if (canonMatch) {
      return canonMatch[1] === "C" ? "IN" : "OUT";
    }
    if (tx.subcategoryId === "sub_pag_fatura") {
      const acc = this.getAccount(tx.accountId);
      return (acc && acc.type === "CREDIT_CARD") ? "IN" : "OUT";
    }
    const desc = (tx.description || "").toLowerCase();
    const orig = (tx.originLabel || "").toLowerCase();
    const dest = (tx.destinationLabel || "").toLowerCase();

    if (desc.includes("recebid") || desc.includes("crédito") || desc.includes("credito") || desc.includes("resgate")) {
      return "IN";
    }
    if (desc.includes("enviad") || desc.includes("débito") || desc.includes("debito") || desc.includes("pagto") || desc.includes("pagamento")) {
      return "OUT";
    }
    if (tx.accountId === "cc_bruno_1794345904021" && desc.includes("pix transf")) {
      return "IN";
    }
    if (dest && !orig.includes(dest)) {
      return "OUT";
    }
    return "OUT";
  },

  computeCheckingMonthFlow(accId, monthYear) {
    const txs = (this.state.transactions || []).filter(t => t.accountId === accId && t.competenceMonth === monthYear);
    let income = 0;
    let expense = 0;
    let transferIn = 0;
    let transferOut = 0;
    txs.forEach(t => {
      const amt = Math.abs(Number(t.amount) || 0);
      if (this.isInternalOrInvoiceTransfer(t)) {
        if (this.getTransferDirection(t) === "IN") transferIn += amt;
        else transferOut += amt;
      } else if (t.type === "INCOME") {
        income += amt;
      } else {
        expense += amt;
      }
    });
    const totalIn = Number((income + transferIn).toFixed(2));
    const totalOut = Number((expense + transferOut).toFixed(2));
    const netFlow = Number((totalIn - totalOut).toFixed(2));
    return { income, expense, transferIn, transferOut, totalIn, totalOut, netFlow, txCount: txs.length };
  },

  getCheckingAccountBalanceInfo(accId, monthYear) {
    const manualAll = (this.state.settings && this.state.settings.accountMonthBalances) || {};
    const monthsSet = new Set([monthYear]);
    (this.state.transactions || []).forEach(t => {
      if (t.accountId === accId && t.competenceMonth) monthsSet.add(t.competenceMonth);
    });
    (this.state.statementImports || []).forEach(b => {
      if (b.accountId === accId && b.competenceMonth) monthsSet.add(b.competenceMonth);
    });
    Object.keys(manualAll).forEach(k => {
      if (k.startsWith(`${accId}__`)) monthsSet.add(k.split("__")[1]);
    });

    const sortedMonths = Array.from(monthsSet).filter(m => /^\d{4}-\d{2}$/.test(m)).sort();
    const resolved = new Map();

    // Passada 1: coleta fluxos, saldos manuais e LEDGERBAL oficiais do OFX por mês
    sortedMonths.forEach(m => {
      const flow = this.computeCheckingMonthFlow(accId, m);
      const manual = manualAll[`${accId}__${m}`] || {};
      const batches = (this.state.statementImports || [])
        .filter(b => b.accountId === accId && b.competenceMonth === m && typeof b.ledgerBalance === "number" && !isNaN(b.ledgerBalance))
        .sort((a, b) => String(a.balanceDate || a.cutoffDate || a.importedAt || "").localeCompare(String(b.balanceDate || b.cutoffDate || b.importedAt || "")));
      const latestLedgerBatch = batches.length > 0 ? batches[batches.length - 1] : null;
      resolved.set(m, {
        month: m,
        flow,
        manualOpening: typeof manual.openingBalance === "number" && !isNaN(manual.openingBalance) ? manual.openingBalance : null,
        manualClosing: typeof manual.closingBalance === "number" && !isNaN(manual.closingBalance) ? manual.closingBalance : null,
        ofxClosing: latestLedgerBatch ? Number(latestLedgerBatch.ledgerBalance) : null,
        ofxBalanceDate: latestLedgerBatch ? (latestLedgerBatch.balanceDate || latestLedgerBatch.cutoffDate || null) : null,
        openingBalance: null,
        closingBalance: null,
        hasBalance: false,
        source: null
      });
    });

    // Passada 2: encadeia saldos para frente e deriva saldo inicial do primeiro mês com LEDGERBAL/manualClosing
    let prevClosing = null;
    for (let i = 0; i < sortedMonths.length; i++) {
      const m = sortedMonths[i];
      const info = resolved.get(m);
      const net = info.flow.netFlow;

      if (info.manualOpening !== null) {
        info.openingBalance = Number(info.manualOpening.toFixed(2));
        info.closingBalance = info.manualClosing !== null
          ? Number(info.manualClosing.toFixed(2))
          : Number((info.openingBalance + net).toFixed(2));
        info.hasBalance = true;
        info.source = "MANUAL";
      } else if (prevClosing !== null) {
        info.openingBalance = Number(prevClosing.toFixed(2));
        info.closingBalance = info.manualClosing !== null
          ? Number(info.manualClosing.toFixed(2))
          : Number((info.openingBalance + net).toFixed(2));
        info.hasBalance = true;
        info.source = info.ofxClosing !== null ? "OFX_CHAIN" : "CHAIN";
      } else if (info.manualClosing !== null) {
        info.closingBalance = Number(info.manualClosing.toFixed(2));
        info.openingBalance = Number((info.closingBalance - net).toFixed(2));
        info.hasBalance = true;
        info.source = "MANUAL";
      } else if (info.ofxClosing !== null) {
        // Verifica se todas as transações do mês são <= ofxBalanceDate (ou se não há data posterior)
        const monthTxs = (this.state.transactions || []).filter(t => t.accountId === accId && t.competenceMonth === m);
        let postCutoffFlow = 0;
        if (info.ofxBalanceDate) {
          monthTxs.forEach(t => {
            if (t.transactionDate && t.transactionDate > info.ofxBalanceDate) {
              const amt = Math.abs(Number(t.amount) || 0);
              const isIn = this.isInternalOrInvoiceTransfer(t) ? this.getTransferDirection(t) === "IN" : t.type === "INCOME";
              postCutoffFlow += isIn ? amt : -amt;
            }
          });
        }
        info.closingBalance = Number((info.ofxClosing + postCutoffFlow).toFixed(2));
        info.openingBalance = Number((info.closingBalance - net).toFixed(2));
        info.hasBalance = true;
        info.source = "OFX";
      }

      if (info.hasBalance) {
        prevClosing = info.closingBalance;
      }
    }

    // Passada 3: propaga para trás caso meses anteriores ao primeiro marco existam
    let nextOpening = null;
    for (let i = sortedMonths.length - 1; i >= 0; i--) {
      const info = resolved.get(sortedMonths[i]);
      if (info.hasBalance) {
        nextOpening = info.openingBalance;
      } else if (nextOpening !== null) {
        info.closingBalance = Number(nextOpening.toFixed(2));
        info.openingBalance = Number((info.closingBalance - info.flow.netFlow).toFixed(2));
        info.hasBalance = true;
        info.source = "BACK_CHAIN";
        nextOpening = info.openingBalance;
      }
    }

    return resolved.get(monthYear) || {
      month: monthYear,
      flow: this.computeCheckingMonthFlow(accId, monthYear),
      openingBalance: null,
      closingBalance: null,
      hasBalance: false,
      ofxClosing: null,
      ofxBalanceDate: null,
      source: null
    };
  },

  promptCheckingBalanceAdjustment(accId, monthYear = null) {
    const targetMonth = monthYear || this.state.settings.activeMonth;
    const acc = this.getAccount(accId);
    const info = this.getCheckingAccountBalanceInfo(accId, targetMonth);
    const currentClosing = info.hasBalance ? info.closingBalance.toFixed(2) : "";
    const msg =
      `Conciliação de Saldo — ${acc.name} (${this.getMonthLabel(targetMonth)}):\n\n` +
      `• Entradas do extrato (+): ${this.formatBRL(info.flow.totalIn)}\n` +
      `• Saídas do extrato (-): ${this.formatBRL(info.flow.totalOut)}\n` +
      `• Movimentação líquida do mês: ${info.flow.netFlow >= 0 ? "+" : ""}${this.formatBRL(info.flow.netFlow)}\n` +
      (info.hasBalance ? `• Saldo anterior calculado: ${this.formatBRL(info.openingBalance)}\n` : "") +
      `\nInforme o SALDO FINAL da conta no extrato deste mês (ex: 272,13 ou -2,21), ou deixe em branco para usar apenas o cálculo automático do OFX/encadeamento:`;

    const raw = prompt(msg, currentClosing);
    if (raw === null) return;

    if (!this.state.settings) this.state.settings = {};
    if (!this.state.settings.accountMonthBalances) this.state.settings.accountMonthBalances = {};
    const key = `${accId}__${targetMonth}`;
    const cleaned = raw.replace(/\s+/g, "").replace(",", ".");

    if (!cleaned) {
      delete this.state.settings.accountMonthBalances[key];
      this.saveState(true);
      this.renderAll();
      this.showToast(`⚖️ Saldo manual de "${acc.name}" removido (usando encadeamento automático do extrato).`, "info");
      return;
    }

    const val = parseFloat(cleaned);
    if (isNaN(val)) {
      this.showToast("Valor inválido. Use números como 272,13 ou -2,21.", "error");
      return;
    }

    const derivedOpening = Number((val - info.flow.netFlow).toFixed(2));
    this.state.settings.accountMonthBalances[key] = {
      openingBalance: derivedOpening,
      closingBalance: Number(val.toFixed(2))
    };
    this.saveState(true);
    this.renderAll();
    this.showToast(`⚖️ Saldo final de "${acc.name}" conciliado em ${this.formatBRL(val)}!`, "success");
  },

  getAccount(accId) {
    return this.state.accounts.find(a => a.id === accId) || { id: accId, name: "Conta", type: "CHECKING", color: "#4d7c0f" };
  },

  getUser(userId) {
    return this.state.users.find(u => u.id === userId) || { id: userId, name: userId };
  },

  getOwnershipBadge(ownership) {
    if (ownership === "COLLECTIVE") {
      return `<span class="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-lime-100 text-lime-800">Coletivo</span>`;
    }
    if (ownership === "INDIVIDUAL_BRUNO") {
      return `<span class="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-stone-100 text-stone-700">Bruno</span>`;
    }
    if (ownership === "INDIVIDUAL_NUBIA") {
      return `<span class="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-700">Núbia</span>`;
    }
    return "";
  },

  getNextOwnership(current) {
    if (current === "COLLECTIVE") return "INDIVIDUAL_BRUNO";
    if (current === "INDIVIDUAL_BRUNO") return "INDIVIDUAL_NUBIA";
    return "COLLECTIVE";
  },

  getOwnershipLabel(ownership) {
    if (ownership === "INDIVIDUAL_BRUNO") return "Bruno";
    if (ownership === "INDIVIDUAL_NUBIA") return "Núbia";
    return "Coletivo";
  },

  // ==========================================================================
  // CÁLCULO DE INDICADORES (COM FOCO NO USUÁRIO SELECIONADO OU CASAL)
  // ==========================================================================
  calculateMonthSummary(monthYear, userFilter = "bruno") {
    const monthTxs = this.state.transactions.filter(t => t.competenceMonth === monthYear);
    const monthProjs = this.state.projections.filter(p => p.monthYear === monthYear);

    const filterTxByUser = (tx) => {
      if (userFilter === "ALL") return true;
      if (userFilter === "bruno") {
        return tx.paidByUserId === "bruno" || tx.ownership === "INDIVIDUAL_BRUNO";
      }
      if (userFilter === "nubia") {
        return tx.paidByUserId === "nubia" || tx.ownership === "INDIVIDUAL_NUBIA";
      }
      return true;
    };

    const filterProjByUser = (proj) => {
      if (userFilter === "ALL") return true;
      const acc = this.getAccount(proj.accountId);
      if (userFilter === "bruno") {
        return acc.ownerId === "bruno" || proj.ownership === "INDIVIDUAL_BRUNO";
      }
      if (userFilter === "nubia") {
        return acc.ownerId === "nubia" || proj.ownership === "INDIVIDUAL_NUBIA";
      }
      return true;
    };

    const filteredTxs = monthTxs.filter(filterTxByUser);
    const filteredProjs = monthProjs.filter(filterProjByUser);

    const incomeBruno = monthTxs
      .filter(t => t.type === "INCOME" && !this.isInternalOrInvoiceTransfer(t) && t.paidByUserId === "bruno")
      .reduce((acc, t) => acc + Number(t.amount), 0);

    const incomeNubia = monthTxs
      .filter(t => t.type === "INCOME" && !this.isInternalOrInvoiceTransfer(t) && t.paidByUserId === "nubia")
      .reduce((acc, t) => acc + Number(t.amount), 0);

    const totalIncome = userFilter === "bruno"
      ? incomeBruno
      : userFilter === "nubia"
      ? incomeNubia
      : incomeBruno + incomeNubia;

    const expenseTxs = filteredTxs.filter(t => t.type === "EXPENSE" && !this.isInternalOrInvoiceTransfer(t));
    const totalActualExpenses = expenseTxs.reduce((acc, t) => acc + Number(t.amount), 0);

    const byAccount = this.state.accounts
      .filter(acc => {
        if (userFilter === "bruno") return acc.ownerId === "bruno";
        if (userFilter === "nubia") return acc.ownerId === "nubia";
        return true;
      })
      .map(acc => {
        const accTxs = monthTxs.filter(t => t.type === "EXPENSE" && !this.isInternalOrInvoiceTransfer(t) && t.accountId === acc.id);
        const accProjs = monthProjs.filter(p => p.accountId === acc.id);
        const actual = accTxs.reduce((s, t) => s + Number(t.amount), 0);
        const plannedSum = accProjs
          .filter(p => this.getProjectionType(p) === "EXPENSE")
          .reduce((s, p) => s + Number(p.plannedAmount), 0);
        let planned = plannedSum;
        let isArbitrated = false;
        if (acc.type === "CREDIT_CARD") {
          const metaInfo = this.getCardMetaInfo(monthYear, acc.id);
          planned = metaInfo.effectiveMeta;
          isArbitrated = metaInfo.isArbitrated;
        }
        return {
          account: acc,
          actual,
          planned,
          plannedSum,
          isArbitrated,
          txCount: accTxs.length
        };
      });

    const totalPlannedExpenses = byAccount
      .filter(item => item.account.type !== "INVESTMENT")
      .reduce((s, item) => s + Number(item.planned), 0);

    const collectiveActual = expenseTxs
      .filter(t => t.ownership === "COLLECTIVE")
      .reduce((acc, t) => acc + Number(t.amount), 0);

    const collectivePlanned = filteredProjs
      .filter(p => p.ownership === "COLLECTIVE" && this.getProjectionType(p) === "EXPENSE")
      .reduce((acc, p) => acc + Number(p.plannedAmount), 0);

    const individualBrunoActual = monthTxs
      .filter(t => t.type === "EXPENSE" && !this.isInternalOrInvoiceTransfer(t) && t.ownership === "INDIVIDUAL_BRUNO")
      .reduce((acc, t) => acc + Number(t.amount), 0);

    const individualNubiaActual = monthTxs
      .filter(t => t.type === "EXPENSE" && !this.isInternalOrInvoiceTransfer(t) && t.ownership === "INDIVIDUAL_NUBIA")
      .reduce((acc, t) => acc + Number(t.amount), 0);

    const individualTotalActual = userFilter === "bruno"
      ? individualBrunoActual
      : userFilter === "nubia"
      ? individualNubiaActual
      : individualBrunoActual + individualNubiaActual;

    const individualTotalPlanned = filteredProjs
      .filter(p => p.ownership !== "COLLECTIVE" && this.getProjectionType(p) === "EXPENSE")
      .reduce((acc, p) => acc + Number(p.plannedAmount), 0);

    const allCollectiveTxs = monthTxs.filter(t => t.type === "EXPENSE" && !this.isInternalOrInvoiceTransfer(t) && t.ownership === "COLLECTIVE");
    const totalHouseholdCollective = allCollectiveTxs.reduce((acc, t) => acc + Number(t.amount), 0);
    const paidByBrunoCollective = allCollectiveTxs
      .filter(t => t.paidByUserId === "bruno")
      .reduce((acc, t) => acc + Number(t.amount), 0);
    const paidByNubiaCollective = allCollectiveTxs
      .filter(t => t.paidByUserId === "nubia")
      .reduce((acc, t) => acc + Number(t.amount), 0);

    const combinedIncome = (incomeBruno + incomeNubia) || 1;
    const brunoShareRatio = this.state.settings.splitMode === "PROPORTIONAL"
      ? incomeBruno / combinedIncome
      : 0.5;
    const nubiaShareRatio = 1 - brunoShareRatio;

    const brunoFairShare = totalHouseholdCollective * brunoShareRatio;
    const nubiaFairShare = totalHouseholdCollective * nubiaShareRatio;
    const brunoNetCredit = paidByBrunoCollective - brunoFairShare;

    return {
      totalIncome,
      incomeBruno,
      incomeNubia,
      totalActualExpenses,
      totalPlannedExpenses,
      actualBalance: totalIncome - totalActualExpenses,
      projectedBalance: totalIncome - totalPlannedExpenses,
      collectiveActual,
      collectivePlanned,
      individualTotalActual,
      individualTotalPlanned,
      individualBrunoActual,
      individualNubiaActual,
      filteredTxs,
      coupleSplit: {
        totalHouseholdCollective,
        paidByBrunoCollective,
        paidByNubiaCollective,
        brunoShareRatio,
        nubiaShareRatio,
        brunoFairShare,
        nubiaFairShare,
        brunoNetCredit
      },
      byAccount
    };
  },

  // ==========================================================================
  // RENDERIZAÇÃO PRINCIPAL & TROCA DE ABAS OTIMIZADA (60FPS)
  // ==========================================================================
  refreshLucideIcons(rootEl = null) {
    if (!window.lucide || typeof window.lucide.createIcons !== "function") return;
    const scope = rootEl || document;
    if (!scope.querySelector || !scope.querySelector("[data-lucide]:not(svg)")) return;
    try {
      window.lucide.createIcons({ root: scope });
    } catch (_) {
      window.lucide.createIcons();
    }
    scope.querySelectorAll("svg[data-lucide]").forEach(svg => {
      svg.removeAttribute("data-lucide");
    });
  },

  refreshIcons(rootEl = null) {
    this.refreshLucideIcons(rootEl);
  },

  updateNavigationAndHeaderUI(monthYear) {
    const monthLabelEl = document.getElementById("active-month-label");
    if (monthLabelEl) monthLabelEl.textContent = this.getMonthLabel(monthYear);

    const prevShortEl = document.getElementById("prev-month-short");
    if (prevShortEl) prevShortEl.textContent = this.getShortMonthOffsetLabel(monthYear, -1);

    const nextShortEl = document.getElementById("next-month-short");
    if (nextShortEl) nextShortEl.textContent = this.getShortMonthOffsetLabel(monthYear, 1);

    // Botões de filtro de usuário no topo (Bruno, Núbia, Ambos)
    document.querySelectorAll("[data-user-filter]").forEach(btn => {
      const val = btn.getAttribute("data-user-filter");
      if (val === this.activeUserFilter) {
        btn.className = "px-3 py-1 rounded-full text-xs font-bold bg-lime-700 text-white shadow-xs transition";
      } else {
        btn.className = "px-3 py-1 rounded-full text-xs font-medium text-stone-600 hover:text-stone-900 transition";
      }
    });

    // Abas Desktop e Mobile
    document.querySelectorAll("[data-tab-target]").forEach(btn => {
      const target = btn.getAttribute("data-tab-target");
      const isActive = target === this.currentTab;
      if (btn.classList.contains("mobile-nav-btn")) {
        btn.className = `mobile-nav-btn flex flex-col items-center justify-center py-2.5 px-1 text-[11px] font-bold transition ${
          isActive ? "text-lime-700" : "text-stone-400 hover:text-stone-700"
        }`;
      } else {
        btn.className = `flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold transition ${
          isActive
            ? "bg-lime-700/10 text-lime-800"
            : "text-stone-500 hover:bg-stone-200/60 hover:text-stone-900"
        }`;
      }
    });

    document.querySelectorAll(".tab-section").forEach(sec => {
      sec.classList.toggle("hidden", sec.id !== `tab-${this.currentTab}`);
    });

    this.updateUndoAndBulkUI();
    this.refreshLucideIcons(document.querySelector("header"));
  },

  renderTabContent(tabName, monthYear = null) {
    const targetMonth = monthYear || this.state.settings.activeMonth;
    this.ensureMonthProjections(targetMonth);

    this._batchRenderingTab = true;
    try {
      switch (tabName) {
        case "dashboard": {
          const summary = this.calculateMonthSummary(targetMonth, this.activeUserFilter);
          this.populateQuickFormSelects();
          this.renderDashboard(summary, targetMonth);
          this.renderTransactionsTab(targetMonth);
          this.renderImportTab(targetMonth);
          this.renderStatementsPanel(targetMonth);
          break;
        }
        case "projections": {
          const summary = this.calculateMonthSummary(targetMonth, this.activeUserFilter);
          this.renderProjectionsTab(summary, targetMonth);
          break;
        }
        case "installments": {
          this.renderInstallmentsTab(targetMonth);
          break;
        }
        case "diagnostics": {
          this.renderDiagnosticsTab(targetMonth);
          break;
        }
        case "cards": {
          this.renderCardsTab(targetMonth);
          break;
        }
        case "categories": {
          this.renderCategoriesTab();
          break;
        }
        case "cloud": {
          this.renderCloudTab();
          break;
        }
        default: {
          const summary = this.calculateMonthSummary(targetMonth, this.activeUserFilter);
          this.populateQuickFormSelects();
          this.renderDashboard(summary, targetMonth);
          this.renderTransactionsTab(targetMonth);
          this.renderImportTab(targetMonth);
          this.renderStatementsPanel(targetMonth);
          break;
        }
      }
    } finally {
      this._batchRenderingTab = false;
    }

    const activeSec = document.getElementById(`tab-${tabName}`);
    if (activeSec) {
      this.refreshLucideIcons(activeSec);
    }

    if (!this._renderedTabState) this._renderedTabState = {};
    this._renderedTabState[tabName] = `${this._renderVersion || 0}__${targetMonth}__${this.activeUserFilter}`;
  },

  renderAll() {
    this._renderVersion = (this._renderVersion || 0) + 1;
    const monthYear = this.state.settings.activeMonth;
    this.syncFinancingScheduleWithTransactions(this.state);
    this.ensureMonthProjections(monthYear);

    if (!this._staticIconsInitialized) {
      this._staticIconsInitialized = true;
      this.refreshLucideIcons(document);
    }

    this.updateNavigationAndHeaderUI(monthYear);
    this.renderTabContent(this.currentTab, monthYear);
  },

  getOrderedTabs() {
    return ["dashboard", "projections", "installments", "diagnostics", "cards", "categories"];
  },

  switchTab(tabName, explicitDir = null, options = {}) {
    if (tabName === "transactions" || tabName === "import") {
      tabName = "dashboard";
    }
    const prevTab = this.currentTab;
    if (prevTab === tabName) {
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    const fullOrder = [...this.getOrderedTabs(), "cloud"];
    const prevIdx = fullOrder.indexOf(prevTab);
    const nextIdx = fullOrder.indexOf(tabName);
    const slideDir = explicitDir || ((prevIdx !== -1 && nextIdx !== -1 && nextIdx < prevIdx) ? "prev" : "next");

    const prevSec = document.getElementById(`tab-${prevTab}`);
    if (prevSec) {
      prevSec.style.transition = "";
      prevSec.style.transform = "";
      prevSec.style.opacity = "";
      prevSec.style.willChange = "";
    }

    this.currentTab = tabName;
    const monthYear = this.state.settings.activeMonth;
    this.updateNavigationAndHeaderUI(monthYear);

    const expectedKey = `${this._renderVersion || 0}__${monthYear}__${this.activeUserFilter}`;
    if (!this._renderedTabState || this._renderedTabState[tabName] !== expectedKey) {
      this.renderTabContent(tabName, monthYear);
    } else {
      const activeSecCheck = document.getElementById(`tab-${tabName}`);
      if (activeSecCheck) this.refreshLucideIcons(activeSecCheck);
      if ((tabName === "dashboard" || tabName === "diagnostics") && this.charts) {
        window.requestAnimationFrame(() => {
          Object.values(this.charts).forEach(ch => {
            if (ch && typeof ch.resize === "function") {
              try { ch.resize(); } catch (_) {}
            }
          });
        });
      }
    }

    const activeSec = document.getElementById(`tab-${tabName}`);
    if (activeSec) {
      activeSec.style.transition = "";
      activeSec.style.transform = "";
      activeSec.style.opacity = "";
      activeSec.classList.remove("oli-tab-slide-next", "oli-tab-slide-prev");
      void activeSec.offsetWidth;
      const animClass = slideDir === "prev" ? "oli-tab-slide-prev" : "oli-tab-slide-next";
      activeSec.classList.add(animClass);
      clearTimeout(this._tabAnimTimer);
      this._tabAnimTimer = setTimeout(() => {
        activeSec.classList.remove("oli-tab-slide-next", "oli-tab-slide-prev");
        activeSec.style.willChange = "";
      }, 240);
    }

    if (window.scrollY > 0) {
      window.scrollTo({ top: 0, behavior: options && options.fromSwipe ? "auto" : "smooth" });
    }
  },

  switchToAdjacentTab(delta, options = {}) {
    const tabs = this.getOrderedTabs();
    if (this.currentTab === "cloud") {
      if (delta < 0) {
        this.switchTab(tabs[tabs.length - 1], "prev", options);
        return true;
      }
      return false;
    }
    const idx = tabs.indexOf(this.currentTab);
    if (idx === -1) return false;
    const targetIdx = idx + delta;
    if (targetIdx < 0 || targetIdx >= tabs.length) return false;
    this.switchTab(tabs[targetIdx], delta > 0 ? "next" : "prev", options);
    return true;
  },

  setDashboardEntryMode(mode = "IMPORT") {
    this.dashboardEntryMode = mode === "QUICK" ? "QUICK" : "IMPORT";
    const isQuick = this.dashboardEntryMode === "QUICK";
    const importPanel = document.getElementById("entry-panel-import");
    const quickPanel = document.getElementById("entry-panel-quick");
    const quickTypes = document.getElementById("entry-tab-quick-types");
    const btnImport = document.getElementById("entry-tab-btn-import");
    const btnQuick = document.getElementById("entry-tab-btn-quick");

    if (importPanel) importPanel.classList.toggle("hidden", isQuick);
    if (quickPanel) quickPanel.classList.toggle("hidden", !isQuick);
    if (quickTypes) quickTypes.classList.toggle("hidden", !isQuick);

    if (btnImport) {
      btnImport.className = `px-3 py-1.5 rounded-lg transition flex items-center gap-1.5 ${
        !isQuick
          ? "font-extrabold bg-white text-stone-900 shadow-2xs"
          : "font-semibold text-stone-500 hover:text-stone-900"
      }`;
    }
    if (btnQuick) {
      btnQuick.className = `px-3 py-1.5 rounded-lg transition flex items-center gap-1.5 ${
        isQuick
          ? "font-extrabold bg-white text-stone-900 shadow-2xs"
          : "font-semibold text-stone-500 hover:text-stone-900"
      }`;
    }
  },

  setUserFilter(filter) {
    this.activeUserFilter = filter;
    if (filter === "bruno" || filter === "nubia") {
      this.loggedUser = filter;
    }
    const allowed = this.getAccountsForActiveUser();
    if (this.txFilter.accountId !== "ALL" && !allowed.some(a => a.id === this.txFilter.accountId)) {
      this.txFilter.accountId = "ALL";
    }
    if (!allowed.some(a => a.id === this.importTargetAccountId) && allowed[0]) {
      this.importTargetAccountId = allowed[0].id;
    }
    this.renderAll();
  },

  getAccountsForActiveUser(userOverride = null) {
    const targetUser = userOverride || this.activeUserFilter;
    return (this.state.accounts || []).filter(a => {
      if (a.type === "INVESTMENT") return false;
      if (targetUser === "bruno") return a.ownerId === "bruno";
      if (targetUser === "nubia") return a.ownerId === "nubia";
      return true;
    });
  },

  setSplitMode(mode) {
    this.state.settings.splitMode = mode;
    this.saveState(true);
    this.renderAll();
  },

  // ==========================================================================
  // RESOLUÇÃO AUTOMÁTICA DE DIVISÃO (CASAL VS. INDIVIDUAL POR CATEGORIA)
  // ==========================================================================
  resolveDefaultOwnership(subcategoryId, userId = null) {
    const sub = this.getSubcategory(subcategoryId);
    const rule = (sub && sub.defaultOwnership) || "COLLECTIVE";
    if (rule === "COLLECTIVE") return "COLLECTIVE";
    if (rule === "INDIVIDUAL_BRUNO") return "INDIVIDUAL_BRUNO";
    if (rule === "INDIVIDUAL_NUBIA") return "INDIVIDUAL_NUBIA";
    const activeUser = userId || (this.activeUserFilter === "nubia" ? "nubia" : this.loggedUser || "bruno");
    return activeUser === "nubia" ? "INDIVIDUAL_NUBIA" : "INDIVIDUAL_BRUNO";
  },

  formatSubOptionLabel(sub) {
    const own = (sub && sub.defaultOwnership) || "COLLECTIVE";
    const label = this.getOwnershipLabel(own);
    return `${sub.name} (${label})`;
  },

  flashAutoOwnershipTag(tagElementId) {
    const el = document.getElementById(tagElementId);
    if (!el) return;
    el.textContent = "• padrão";
    clearTimeout(el._timer);
    el._timer = setTimeout(() => {
      el.textContent = "";
    }, 2200);
  },

  // ==========================================================================
  // FORMULÁRIO DE LANÇAMENTO RÁPIDO NA HOME
  // ==========================================================================
  populateQuickFormSelects() {
    const accSelect = document.getElementById("quick-tx-account");
    if (accSelect) {
      const prevVal = accSelect.value;
      const userAccounts = this.getAccountsForActiveUser();
      accSelect.innerHTML = userAccounts
        .map(a => `<option value="${a.id}">${a.name}${this.activeUserFilter === "ALL" ? ` (${this.getUser(a.ownerId).name})` : ""}</option>`)
        .join("");

      if (prevVal && userAccounts.some(a => a.id === prevVal)) {
        accSelect.value = prevVal;
      } else {
        const defaultChecking = userAccounts.find(a => a.type === "CHECKING") || userAccounts[0];
        if (defaultChecking) accSelect.value = defaultChecking.id;
      }
    }

    const subSelect = document.getElementById("quick-tx-subcategory");
    if (subSelect) {
      const currentSub = subSelect.value || "sub_flanelinhas";
      subSelect.innerHTML = this.state.categories
        .map(cat => {
          const subs = this.state.subcategories.filter(s => s.categoryId === cat.id);
          return `<optgroup label="${cat.name}">` +
            subs.map(s => `<option value="${s.id}">${this.formatSubOptionLabel(s)}</option>`).join("") +
            `</optgroup>`;
        })
        .join("");
      subSelect.value = currentSub;
    }
  },

  onQuickSubcategoryChange(subId) {
    const accSelect = document.getElementById("quick-tx-account");
    const ownSelect = document.getElementById("quick-tx-ownership");
    const acc = accSelect ? this.getAccount(accSelect.value) : null;
    const ownerId = (acc && acc.ownerId) || (this.activeUserFilter === "nubia" ? "nubia" : "bruno");
    const sub = this.getSubcategory(subId);
    const cat = this.getCategory(sub.categoryId);

    if (cat && cat.type === "TRANSFER" && this.quickTxType !== "TRANSFER") {
      this.setQuickType("TRANSFER", false);
    } else if (cat && cat.type === "INCOME" && this.quickTxType !== "INCOME") {
      this.setQuickType("INCOME", false);
    }

    if (ownSelect) {
      ownSelect.value = this.resolveDefaultOwnership(subId, ownerId);
      this.flashAutoOwnershipTag("quick-ownership-auto-tag");
    }
  },

  onQuickAccountChange(accId) {
    const subSelect = document.getElementById("quick-tx-subcategory");
    const ownSelect = document.getElementById("quick-tx-ownership");
    const acc = this.getAccount(accId);
    if (subSelect && ownSelect && acc) {
      ownSelect.value = this.resolveDefaultOwnership(subSelect.value, acc.ownerId);
    }
    this.populateQuickTargetAccounts();
  },

  populateQuickTargetAccounts() {
    const wrap = document.getElementById("quick-counterparty-wrap");
    const labelEl = document.getElementById("quick-counterparty-label");
    const targetWrap = document.getElementById("quick-target-account-wrap");
    const transferHint = document.getElementById("quick-transfer-hint");
    const targetSelect = document.getElementById("quick-tx-target-account");
    const originSelect = document.getElementById("quick-tx-account");
    const descInput = document.getElementById("quick-tx-desc");

    const descText = (descInput && descInput.value || "").toUpperCase();
    const isTransfer = this.quickTxType === "TRANSFER";
    const isPixOrTransferDesc = /\b(PIX|TRANSF|TRANSFERENCIA|TED|DOC)\b/i.test(descText);

    if (wrap) {
      wrap.classList.toggle("hidden", !isTransfer && !isPixOrTransferDesc);
    }
    if (labelEl) {
      labelEl.textContent = isTransfer
        ? "👤 De quem / Para quem foi? (Transferência)"
        : this.quickTxType === "INCOME"
        ? "👤 De quem veio? (Remetente do Pix)"
        : "👤 Para quem foi? (Beneficiário do Pix)";
    }
    if (transferHint) {
      transferHint.classList.toggle("hidden", !isTransfer);
    }

    if (!targetWrap || !targetSelect) return;
    targetWrap.classList.toggle("hidden", !isTransfer);
    if (!isTransfer) return;

    const originId = originSelect ? originSelect.value : null;
    const accounts = this.getAccountsForActiveUser();
    const candidates = accounts.filter(a => a.id !== originId);
    const list = candidates.length > 0 ? candidates : accounts;
    const prevTarget = targetSelect.value;

    targetSelect.innerHTML = `<option value="">-- Outra conta própria --</option>` +
      list.map(a => `<option value="${a.id}">${a.name}</option>`).join("");
    if (prevTarget && list.some(a => a.id === prevTarget)) {
      targetSelect.value = prevTarget;
    } else if (list.length > 0) {
      const checking = list.find(a => a.type === "CHECKING") || list[0];
      targetSelect.value = checking.id;
    }
  },

  applyQuickPixPreset() {
    const descInput = document.getElementById("quick-tx-desc");
    const accSelect = document.getElementById("quick-tx-account");
    const cpInput = document.getElementById("quick-tx-counterparty");
    const userAccounts = this.getAccountsForActiveUser();
    const checking = userAccounts.find(a => a.type === "CHECKING") || userAccounts[0];
    if (accSelect && checking) accSelect.value = checking.id;
    if (descInput) descInput.value = "Pix ";
    this.populateQuickTargetAccounts();
    setTimeout(() => {
      if (cpInput) cpInput.focus();
    }, 40);
  },

  setQuickType(type, autoSelectSub = true) {
    this.quickTxType = type;
    const btnExp = document.getElementById("quick-type-expense");
    const btnInc = document.getElementById("quick-type-income");
    const btnTrf = document.getElementById("quick-type-transfer");

    if (btnExp) {
      btnExp.className = type === "EXPENSE"
        ? "px-2.5 py-1 rounded-md font-bold bg-white text-stone-900 shadow-2xs transition"
        : "px-2.5 py-1 rounded-md font-medium text-stone-500 hover:text-stone-800 transition";
    }
    if (btnInc) {
      btnInc.className = type === "INCOME"
        ? "px-2.5 py-1 rounded-md font-bold bg-lime-700 text-white shadow-2xs transition"
        : "px-2.5 py-1 rounded-md font-medium text-stone-500 hover:text-stone-800 transition";
    }
    if (btnTrf) {
      btnTrf.className = type === "TRANSFER"
        ? "px-2.5 py-1 rounded-md font-bold bg-sky-700 text-white shadow-2xs transition"
        : "px-2.5 py-1 rounded-md font-medium text-stone-500 hover:text-stone-800 transition";
    }

    this.populateQuickTargetAccounts();

    if (autoSelectSub) {
      const subSelect = document.getElementById("quick-tx-subcategory");
      const descInput = document.getElementById("quick-tx-desc");
      if (type === "INCOME" && subSelect) {
        subSelect.value = this.loggedUser === "nubia" ? "sub_salario_unisuam" : "sub_salario_aoro";
        this.onQuickSubcategoryChange(subSelect.value);
      } else if (type === "TRANSFER" && subSelect) {
        subSelect.value = "sub_transf_propria";
        this.onQuickSubcategoryChange(subSelect.value);
        if (descInput && !descInput.value.trim()) {
          descInput.value = "Transferência entre contas";
        }
      }
    }
  },

  onQuickDescInput(text) {
    this.populateQuickTargetAccounts();
    const hint = document.getElementById("quick-auto-cat-hint");
    if (!text || text.trim().length < 2 || !window.StatementParser) {
      if (hint) hint.textContent = "";
      return;
    }
    const matchedSub = window.StatementParser.detectSubcategory(text, this.state);
    if (matchedSub) {
      const subSelect = document.getElementById("quick-tx-subcategory");
      if (subSelect) subSelect.value = matchedSub.id;
      this.onQuickSubcategoryChange(matchedSub.id);
      const own = (matchedSub && matchedSub.defaultOwnership) || "COLLECTIVE";
      if (hint) hint.textContent = `• ${matchedSub.name} (${this.getOwnershipLabel(own)})`;
    } else if (hint) {
      hint.textContent = "";
    }
  },

  applyQuickPreset(descPlaceholder, subId, preferredAccountId = null) {
    const descInput = document.getElementById("quick-tx-desc");
    const subSelect = document.getElementById("quick-tx-subcategory");
    const accSelect = document.getElementById("quick-tx-account");
    const amountInput = document.getElementById("quick-tx-amount");

    if (preferredAccountId && accSelect && Array.from(accSelect.options).some(o => o.value === preferredAccountId)) {
      accSelect.value = preferredAccountId;
    }
    if (descInput) descInput.value = descPlaceholder;
    if (subSelect) subSelect.value = subId;
    this.onQuickSubcategoryChange(subId);
    if (amountInput) amountInput.focus();
  },

  handleQuickTransaction(e) {
    e.preventDefault();
    const amountInput = document.getElementById("quick-tx-amount");
    const descInput = document.getElementById("quick-tx-desc");
    const accSelect = document.getElementById("quick-tx-account");
    const subSelect = document.getElementById("quick-tx-subcategory");
    const ownSelect = document.getElementById("quick-tx-ownership");
    const hint = document.getElementById("quick-auto-cat-hint");

    const amount = parseFloat(amountInput.value);
    const description = descInput.value.trim();
    const accountId = accSelect.value;
    const subcategoryId = subSelect.value;
    const ownership = ownSelect.value;

    if (!description || isNaN(amount) || amount <= 0) {
      this.showToast("Informe o valor e a descrição.", "error");
      return;
    }

    const monthYear = this.state.settings.activeMonth;
    const todayISO = `${monthYear}-${String(new Date().getDate()).padStart(2, "0")}`;
    const acc = this.getAccount(accountId);
    const paidByUserId = acc.ownerId || this.loggedUser || "bruno";
    const sub = this.getSubcategory(subcategoryId);
    const cat = this.getCategory(sub.categoryId);
    const effectiveType = (cat && cat.type === "TRANSFER") ? "TRANSFER" : this.quickTxType;

    let finalDescription = description;
    let targetAccountId = null;
    const counterpartyEl = document.getElementById("quick-tx-counterparty");
    const counterparty = (counterpartyEl && counterpartyEl.value || "").trim();
    let originLabel = "";
    let destinationLabel = "";

    if (effectiveType === "TRANSFER") {
      const targetEl = document.getElementById("quick-tx-target-account");
      targetAccountId = (targetEl && targetEl.value) || null;
      originLabel = acc.name;
      if (targetAccountId) {
        const targetAcc = this.getAccount(targetAccountId);
        destinationLabel = targetAcc.name;
        if (!finalDescription.includes("→") && !finalDescription.includes(targetAcc.name)) {
          finalDescription = `${finalDescription} → ${targetAcc.name}`;
        }
      }
    } else if (/\b(PIX|TRANSF|TRANSFERENCIA|TED|DOC)\b/i.test(description) || counterparty) {
      if (effectiveType === "INCOME") {
        originLabel = counterparty ? `Pix de ${counterparty}` : "";
        destinationLabel = acc.name;
      } else {
        originLabel = acc.name;
        destinationLabel = counterparty ? `Pix p/ ${counterparty}` : "";
      }
    }

    // Procura meta correspondente no mês para conciliar automaticamente
    const monthProjs = this.state.projections.filter(p => p.monthYear === monthYear);
    const matchingProj = effectiveType === "TRANSFER"
      ? null
      : (monthProjs.find(p => p.subcategoryId === subcategoryId && (!p.accountId || p.accountId === accountId))
        || monthProjs.find(p => p.subcategoryId === subcategoryId));

    this.state.transactions.push({
      id: "tx_" + Date.now(),
      transactionDate: todayISO,
      competenceMonth: monthYear,
      description: finalDescription,
      counterparty,
      originLabel,
      destinationLabel,
      amount,
      type: effectiveType,
      accountId,
      targetAccountId,
      paidByUserId,
      ownership,
      subcategoryId,
      projectionId: matchingProj ? matchingProj.id : null,
      installmentCurrent: 1,
      installmentTotal: 1
    });

    amountInput.value = "";
    descInput.value = "";
    if (counterpartyEl) counterpartyEl.value = "";
    this.populateQuickTargetAccounts();
    if (hint) hint.textContent = "";

    this.saveState(true);
    this.renderAll();
    this.showToast(
      effectiveType === "TRANSFER"
        ? `⇄ Transferência ${this.formatBRL(amount)} registrada (excluída de gastos)!`
        : `🫒 ${this.formatBRL(amount)} (${finalDescription}) registrado!`,
      effectiveType === "TRANSFER" ? "info" : "success"
    );
  },

  // ==========================================================================
  // ABA 1: HOME MINIMALISTA (BRUNO-FIRST)
  // ==========================================================================
  renderDashboard(summary, monthYear) {
    const userLabel = this.activeUserFilter === "bruno"
      ? "Bruno"
      : this.activeUserFilter === "nubia"
      ? "Núbia"
      : "Bruno & Núbia";

    const greetingEl = document.getElementById("home-greeting-title");
    if (greetingEl) {
      greetingEl.textContent = this.activeUserFilter === "ALL"
        ? "Visão do Casal 🫒"
        : `Olá, ${userLabel} 🫒`;
    }

    const accTitleEl = document.getElementById("home-accounts-title");
    if (accTitleEl) {
      accTitleEl.textContent = this.activeUserFilter === "ALL"
        ? "Cartões & Contas da Família"
        : `Cartões & Contas (${userLabel})`;
    }

    const recentTitleEl = document.getElementById("home-recent-tx-title");
    if (recentTitleEl) {
      recentTitleEl.textContent = this.activeUserFilter === "ALL"
        ? "Últimos Lançamentos do Mês"
        : `Últimos Lançamentos (${userLabel})`;
    }

    // Topo da Home enxuto e limpo
    const kpiContainer = document.getElementById("dashboard-kpis");
    if (kpiContainer) {
      kpiContainer.innerHTML = "";
    }

    // Indicador de Contas & Faturas do Mês (Pagas vs. Pendentes)
    this.renderHomeMonthlyBillsPanel(monthYear);

    // Gráfico de linhas da evolução de despesas por extrato apurada até a importação (visível na Home)
    if (this.currentTab === "dashboard") {
      this.renderStatementExpensesPaceChart("home", monthYear);
    }
  },

  // ==========================================================================
  // GRÁFICO DE LINHAS: EVOLUÇÃO NO MÊS DE DESPESAS POR EXTRATO ATÉ A IMPORTAÇÃO
  // ==========================================================================
  getDistinctStatementLineStyle(acc, fallbackIdx = 0) {
    const norm = window.StatementParser
      ? window.StatementParser.normalizeText(acc?.name || "")
      : String(acc?.name || "").toUpperCase();
    const isCard = acc && acc.type === "CREDIT_CARD";

    if (isCard) {
      if (norm.includes("NUBANK")) return { color: "#7e22ce", dash: [] };
      if (norm.includes("ITAU")) return { color: "#ea580c", dash: [] };
      if (norm.includes("BB") || norm.includes("BRASIL")) return { color: "#b45309", dash: [] };
      if (norm.includes("NUBIA")) return { color: "#be123c", dash: [] };
      const cardPalette = ["#7e22ce", "#ea580c", "#0f766e", "#be123c", "#1d4ed8"];
      return { color: cardPalette[fallbackIdx % cardPalette.length], dash: [] };
    }

    if (norm.includes("NUBIA")) return { color: "#e11d48", dash: [] };
    if (norm.includes("BB") || norm.includes("BRASIL")) return { color: "#ca8a04", dash: [] };
    if (norm.includes("ITAU")) return { color: "#0284c7", dash: [] };
    if (norm.includes("NUBANK")) return { color: "#a855f7", dash: [5, 4] };

    const ccPalette = ["#4d7c0f", "#0284c7", "#ca8a04", "#e11d48", "#0d9488", "#6366f1"];
    return { color: ccPalette[fallbackIdx % ccPalette.length], dash: [] };
  },

  listISODatesBetween(startISO, endISO) {
    if (!startISO || !endISO || startISO > endISO) return [];
    const dates = [];
    const cur = new Date(startISO + "T12:00:00");
    const end = new Date(endISO + "T12:00:00");
    let guard = 0;
    while (cur <= end && guard < 65) {
      const y = cur.getFullYear();
      const m = String(cur.getMonth() + 1).padStart(2, "0");
      const d = String(cur.getDate()).padStart(2, "0");
      dates.push(`${y}-${m}-${d}`);
      cur.setDate(cur.getDate() + 1);
      guard++;
    }
    return dates;
  },

  buildStatementExpenseSeries(monthYear) {
    const activeMonth = monthYear || this.state.settings.activeMonth || "2026-11";
    const accounts = this.getAccountsForActiveUser();
    const parser = window.StatementParser;

    const [ymY, ymM] = activeMonth.split("-").map(Number);
    const defaultDaysInMonth = new Date(ymY || 2026, ymM || 11, 0).getDate();
    let maxCycleLength = defaultDaysInMonth;

    const rawSeries = accounts.map((acc, idx) => {
      const expected = parser && parser.getAccountExpectedPeriod
        ? parser.getAccountExpectedPeriod(acc, activeMonth)
        : {
            periodStart: `${activeMonth}-01`,
            periodEnd: `${activeMonth}-${String(defaultDaysInMonth).padStart(2, "0")}`,
            closeDate: `${activeMonth}-${String(defaultDaysInMonth).padStart(2, "0")}`
          };

      const batches = (this.state.statementImports || []).filter(
        b => b && b.accountId === acc.id && b.competenceMonth === activeMonth
      );

      const allAccMonthTxs = (this.state.transactions || []).filter(
        t => t && t.accountId === acc.id && t.competenceMonth === activeMonth
      );

      const expenseTxs = allAccMonthTxs.filter(
        t => t.type === "EXPENSE" && !this.isInternalOrInvoiceTransfer(t)
      );

      const validAllDates = allAccMonthTxs
        .map(t => t.transactionDate)
        .filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d))
        .sort();
      const maxTxDateISO = validAllDates.length > 0 ? validAllDates[validAllDates.length - 1] : "";
      const minTxDateISO = validAllDates.length > 0 ? validAllDates[0] : "";

      const batchStarts = batches.map(b => b.periodStart).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
      let cycleStartISO = expected.periodStart;
      if (acc.type === "CREDIT_CARD") {
        // Cartões como Nubank iniciam compras 1 dia antes do dia nominal de fechamento (ex: 08/MM p/ fechamento dia 09)
        const earliestBatchOrTx = [batchStarts[0], minTxDateISO].filter(Boolean).sort()[0];
        if (earliestBatchOrTx && earliestBatchOrTx < cycleStartISO) {
          const diffDays = Math.round((new Date(cycleStartISO + "T12:00:00") - new Date(earliestBatchOrTx + "T12:00:00")) / 86400000);
          if (diffDays <= 3) {
            cycleStartISO = earliestBatchOrTx;
          }
        }
      }
      const cycleEndISO = expected.closeDate || expected.periodEnd;
      const cycleDates = this.listISODatesBetween(cycleStartISO, cycleEndISO);
      if (cycleDates.length > maxCycleLength) {
        maxCycleLength = cycleDates.length;
      }

      let status = "PENDING";
      let effectiveCutoffISO = "";
      let importedDateISO = "";

      if (batches.length > 0) {
        const anyComplete = batches.some(b => b.status === "COMPLETE");
        status = anyComplete ? "COMPLETE" : "PARTIAL";

        const importedDates = batches
          .map(b => String(b.importedAt || "").slice(0, 10))
          .filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d))
          .sort();
        importedDateISO = importedDates.length > 0 ? importedDates[importedDates.length - 1] : "";

        const batchPeriodEnds = batches
          .map(b => b.periodEnd)
          .filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d))
          .sort();
        const latestPeriodEndISO = batchPeriodEnds.length > 0 ? batchPeriodEnds[batchPeriodEnds.length - 1] : "";

        const batchCutoffs = batches
          .map(b => b.cutoffDate)
          .filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d))
          .sort();
        const latestCutoffISO = batchCutoffs.length > 0 ? batchCutoffs[batchCutoffs.length - 1] : "";

        if (anyComplete) {
          effectiveCutoffISO = [cycleEndISO, latestCutoffISO, maxTxDateISO].filter(Boolean).sort().slice(-1)[0] || cycleEndISO;
          if (effectiveCutoffISO > cycleEndISO) effectiveCutoffISO = cycleEndISO;
        } else {
          // Em extratos parciais, limita pela data real de importação caso o cabeçalho OFX traga data futura do ciclo
          let cappedCutoff = latestCutoffISO;
          if (importedDateISO && cappedCutoff && cappedCutoff > importedDateISO) {
            cappedCutoff = importedDateISO;
          }
          const candidates = [cappedCutoff, latestPeriodEndISO, maxTxDateISO].filter(Boolean);
          const bounded = importedDateISO
            ? candidates.filter(d => d <= importedDateISO || d === maxTxDateISO)
            : candidates;
          effectiveCutoffISO = (bounded.length > 0 ? bounded : candidates).sort().slice(-1)[0] || cycleStartISO;
          if (effectiveCutoffISO > cycleEndISO) effectiveCutoffISO = cycleEndISO;
        }
      } else if (expenseTxs.length > 0) {
        status = "MANUAL";
        effectiveCutoffISO = maxTxDateISO && maxTxDateISO <= cycleEndISO ? maxTxDateISO : (maxTxDateISO ? cycleEndISO : cycleStartISO);
      }

      const hasData = batches.length > 0 || expenseTxs.length > 0;
      const totalExpense = Number(expenseTxs.reduce((s, t) => s + (Number(t.amount) || 0), 0).toFixed(2));
      const style = this.getDistinctStatementLineStyle(acc, idx);

      return {
        acc,
        style,
        status,
        hasData,
        cycleStartISO,
        cycleEndISO,
        cycleDates,
        effectiveCutoffISO,
        importedDateISO,
        expenseTxs,
        totalExpense
      };
    });

    const labels = Array.from({ length: maxCycleLength }, (_, i) => `Dia ${i + 1}`);

    const series = rawSeries.map(item => {
      if (!item.hasData || item.cycleDates.length === 0) {
        return { ...item, points: [], dailyAmounts: [], pointRadii: [], cutoffIdx: -1 };
      }

      const dailyBuckets = new Array(item.cycleDates.length).fill(0);
      const dateToIdx = new Map();
      item.cycleDates.forEach((d, i) => dateToIdx.set(d, i));

      let cutoffIdx = item.cycleDates.findIndex(d => d >= item.effectiveCutoffISO);
      if (cutoffIdx === -1) {
        cutoffIdx = item.cycleDates.length - 1;
      } else if (item.cycleDates[cutoffIdx] > item.effectiveCutoffISO && cutoffIdx > 0) {
        cutoffIdx = cutoffIdx - 1;
      }

      item.expenseTxs.forEach(tx => {
        const amt = Number(tx.amount) || 0;
        const d = tx.transactionDate;
        let targetIdx = 0;
        if (d && dateToIdx.has(d)) {
          targetIdx = Math.min(dateToIdx.get(d), cutoffIdx);
        } else if (d && d < item.cycleStartISO) {
          targetIdx = 0;
        } else {
          targetIdx = cutoffIdx;
        }
        dailyBuckets[targetIdx] += amt;
      });

      const points = new Array(maxCycleLength).fill(null);
      const dailyAmounts = new Array(maxCycleLength).fill(0);
      const pointRadii = new Array(maxCycleLength).fill(0);

      let running = 0;
      for (let i = 0; i <= cutoffIdx && i < item.cycleDates.length; i++) {
        const dayVal = dailyBuckets[i] || 0;
        running += dayVal;
        points[i] = Number(running.toFixed(2));
        dailyAmounts[i] = Number(dayVal.toFixed(2));
        if (i === cutoffIdx) {
          pointRadii[i] = 5;
        } else if (Math.abs(dayVal) >= 0.01) {
          pointRadii[i] = 2;
        }
      }

      return {
        ...item,
        points,
        dailyAmounts,
        pointRadii,
        cutoffIdx,
        cutoffDisplayISO: item.cycleDates[cutoffIdx] || item.effectiveCutoffISO
      };
    });

    return { labels, maxCycleLength, series, activeMonth };
  },

  renderStatementExpensesPaceChart(prefix, monthYear) {
    if (!window.Chart) return;
    const canvas = document.getElementById(`${prefix}-chart-statement-pace`);
    if (!canvas) return;

    const data = this.buildStatementExpenseSeries(monthYear);
    const monthBadge = document.getElementById(`${prefix}-statement-pace-month-badge`);
    const totalBadge = document.getElementById(`${prefix}-statement-pace-total-badge`);
    const badgesEl = document.getElementById(`${prefix}-statement-pace-badges`);

    if (monthBadge) {
      monthBadge.textContent = this.getMonthLabel(data.activeMonth);
    }

    const activeSeries = data.series.filter(s => s.hasData);
    const totalApurado = activeSeries.reduce((s, item) => s + item.totalExpense, 0);

    if (totalBadge) {
      totalBadge.textContent = `Total apurado: ${this.formatBRL(totalApurado)}`;
    }

    if (badgesEl) {
      badgesEl.innerHTML = data.series
        .map(item => {
          const isCard = item.acc.type === "CREDIT_CARD";
          const icon = isCard ? "💳" : "🏦";
          if (!item.hasData) {
            return `
              <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-stone-100 text-stone-400 border border-stone-200/80 font-semibold">
                <span class="w-2 h-2 rounded-full opacity-40" style="background:${item.style.color}"></span>
                <span>${icon} ${this.escapeHTML(item.acc.name)}: sem extrato</span>
              </span>
            `;
          }
          const cutBR = item.cutoffDisplayISO ? item.cutoffDisplayISO.slice(8, 10) + "/" + item.cutoffDisplayISO.slice(5, 7) : "";
          const impBR = item.importedDateISO ? item.importedDateISO.slice(8, 10) + "/" + item.importedDateISO.slice(5, 7) : "";
          const statusText = item.status === "COMPLETE"
            ? `Fechado (${cutBR})`
            : item.status === "PARTIAL"
            ? `até ${cutBR}${impBR && impBR !== cutBR ? ` • imp. ${impBR}` : ""}`
            : `lanç. até ${cutBR}`;
          return `
            <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white text-stone-800 border border-stone-200 shadow-2xs font-bold">
              <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${item.style.color}"></span>
              <span>${icon} ${this.escapeHTML(item.acc.name)}</span>
              <span class="text-stone-400 font-semibold">(${statusText})</span>
              <span class="text-stone-900 font-extrabold tabular-nums">${this.formatBRL(item.totalExpense)}</span>
            </span>
          `;
        })
        .join("");
    }

    const chartKey = `statementPace_${prefix}`;
    if (this.charts[chartKey]) {
      this.charts[chartKey].destroy();
    }

    const datasets = activeSeries.map(item => {
      const cutBR = item.cutoffDisplayISO ? item.cutoffDisplayISO.slice(8, 10) + "/" + item.cutoffDisplayISO.slice(5, 7) : "";
      const shortStatus = item.status === "COMPLETE" ? "Fechado" : `até ${cutBR}`;
      return {
        label: `${item.acc.name} (${shortStatus})`,
        data: item.points,
        borderColor: item.style.color,
        backgroundColor: item.style.color + "18",
        borderDash: item.style.dash || [],
        borderWidth: item.acc.type === "CREDIT_CARD" ? 2.8 : 2.3,
        tension: 0.25,
        fill: false,
        spanGaps: false,
        pointRadius: item.pointRadii,
        pointHoverRadius: 6,
        pointBackgroundColor: item.style.color,
        pointBorderColor: "#ffffff",
        pointBorderWidth: 1.5,
        _oliMeta: item
      };
    });

    // Caso nenhum extrato tenha sido importado ainda no mês selecionado, exibe linha guia zerada
    if (datasets.length === 0) {
      datasets.push({
        label: "Nenhum extrato apurado neste mês",
        data: new Array(data.maxCycleLength).fill(0),
        borderColor: "#d6d3d1",
        borderDash: [4, 4],
        borderWidth: 1.5,
        pointRadius: 0,
        fill: false
      });
    }

    this.charts[chartKey] = new Chart(canvas, {
      type: "line",
      data: {
        labels: data.labels,
        datasets
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: {
          mode: "index",
          intersect: false
        },
        plugins: {
          legend: {
            display: activeSeries.length > 0,
            position: "bottom",
            labels: {
              usePointStyle: true,
              boxWidth: 8,
              padding: 12,
              color: "#44403c",
              font: { family: "Plus Jakarta Sans", size: 11, weight: "700" }
            }
          },
          tooltip: {
            backgroundColor: "rgba(28, 25, 23, 0.94)",
            padding: 10,
            cornerRadius: 10,
            titleFont: { family: "Plus Jakarta Sans", size: 12, weight: "800" },
            bodyFont: { family: "Plus Jakarta Sans", size: 11, weight: "600" },
            callbacks: {
              label: (ctx) => {
                if (ctx.parsed.y === null || ctx.parsed.y === undefined) return null;
                const meta = ctx.dataset._oliMeta;
                if (!meta) return ` ${ctx.dataset.label}: ${this.formatBRL(ctx.parsed.y)}`;
                const idx = ctx.dataIndex;
                const dateISO = meta.cycleDates[idx] || "";
                const dateBR = dateISO ? `${dateISO.slice(8, 10)}/${dateISO.slice(5, 7)}` : "";
                const dayDelta = meta.dailyAmounts[idx] || 0;
                const deltaStr = Math.abs(dayDelta) >= 0.01 ? ` (${dayDelta > 0 ? "+" : ""}${this.formatBRL(dayDelta)} no dia)` : "";
                const cutTag = idx === meta.cutoffIdx ? " • 📍 Corte da importação" : "";
                return ` ${meta.acc.name} [${dateBR}]: ${this.formatBRL(ctx.parsed.y)}${deltaStr}${cutTag}`;
              }
            }
          }
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: {
              color: "#78716c",
              maxTicksLimit: 10,
              font: { family: "Plus Jakarta Sans", size: 10, weight: "600" }
            }
          },
          y: {
            beginAtZero: true,
            grid: { color: "#f1f4ec" },
            ticks: {
              color: "#78716c",
              font: { family: "Plus Jakarta Sans", size: 10, weight: "600" },
              callback: (val) => {
                const n = Number(val) || 0;
                if (Math.abs(n) >= 1000) {
                  return "R$ " + (n / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "k";
                }
                return "R$ " + n.toLocaleString("pt-BR", { maximumFractionDigits: 0 });
              }
            }
          }
        }
      }
    });
  },

  // ==========================================================================
  // INDICADOR NA HOME: CONTAS DO MÊS & FATURAS DE CARTÃO (PAGAS VS. PENDENTES)
  // ==========================================================================
  getDefaultTrackedBillSubIds(monthYear) {
    const core = [
      "sub_financiamento_imob",
      "sub_plano_saude",
      "sub_luz",
      "sub_internet",
      "sub_celular",
      "sub_gas",
      "sub_condominio"
    ];
    const conditional = ["sub_aluguel", "sub_iptu", "sub_creche", "sub_analise", "sub_fisioterapia"];
    const set = new Set();

    (this.state.subcategories || []).forEach(sub => {
      if (core.includes(sub.id)) set.add(sub.id);
    });

    conditional.forEach(subId => {
      const sub = (this.state.subcategories || []).find(s => s.id === subId);
      if (!sub) return;
      const hasProj = (this.state.projections || []).some(p => p.monthYear === monthYear && p.subcategoryId === subId && Number(p.plannedAmount) > 0);
      const hasTx = (this.state.transactions || []).some(t => t.competenceMonth === monthYear && t.subcategoryId === subId && t.type === "EXPENSE");
      if (hasProj || hasTx) set.add(subId);
    });

    return Array.from(set);
  },

  getEffectiveTrackedBillSubIds(monthYear) {
    const custom = this.state.settings && Array.isArray(this.state.settings.trackedBillSubIds)
      ? this.state.settings.trackedBillSubIds
      : null;
    if (custom && custom.length > 0) {
      const validIds = new Set((this.state.subcategories || []).map(s => s.id));
      return custom.filter(id => validIds.has(id));
    }
    return this.getDefaultTrackedBillSubIds(monthYear);
  },

  doesInvoicePaymentMatchCard(tx, card, allCards) {
    if (!tx || !card) return false;
    if (allCards.length === 1) return true;
    const norm = window.StatementParser
      ? (s) => window.StatementParser.normalizeText(s || "")
      : (s) => String(s || "").toUpperCase();
    const cardNorm = norm(card.name);
    const descNorm = norm(`${tx.description || ""} ${tx.counterparty || ""} ${tx.destinationLabel || ""}`);

    if (cardNorm.includes("NUBANK")) return /NUBANK|NU\s+PAGAMENTOS|NU\s+FINANCEIRA/.test(descNorm);
    if (cardNorm.includes("ITAU")) return /ITAU|UNICLASS|PERSONNALITE/.test(descNorm);
    if (cardNorm.includes("BB") || cardNorm.includes("BRASIL")) return /BANCO DO BRASIL|\bBB\b|OUROCARD/.test(descNorm);
    if (cardNorm.includes("SANTANDER")) return /SANTANDER/.test(descNorm);
    if (cardNorm.includes("BRADESCO")) return /BRADESCO/.test(descNorm);
    if (cardNorm.includes("INTER")) return /\bINTER\b/.test(descNorm);
    if (cardNorm.includes("C6")) return /\bC6\b/.test(descNorm);
    if (cardNorm.includes("XP")) return /\bXP\b/.test(descNorm);

    const words = cardNorm.split(/\s+/).filter(w => w.length >= 3 && w !== "CARTAO" && w !== "CREDITO");
    return words.some(w => descNorm.includes(w));
  },

  isTransactionFromImportedStatement(tx) {
    if (!tx) return false;
    if (tx.importBatchId) return true;
    const h = String(tx.importHash || "");
    return /^(ofx|csv|pdf)_/i.test(h);
  },

  computeMonthlyBillsStatus(monthYear) {
    const activeMonth = monthYear || this.state.settings.activeMonth || "2026-11";
    const [ymY, ymM] = activeMonth.split("-").map(Number);
    const prevMonth = window.StatementParser && window.StatementParser.shiftYearMonth
      ? window.StatementParser.shiftYearMonth(ymY, ymM, -1)
      : activeMonth;

    const todayISO = new Date().toISOString().slice(0, 10);
    const manualMap = (this.state.settings && this.state.settings.manualBillStatusByMonth && this.state.settings.manualBillStatusByMonth[activeMonth]) || {};
    const manualAmountMap = (this.state.settings && this.state.settings.manualBillAmountByMonth && this.state.settings.manualBillAmountByMonth[activeMonth]) || {};

    const visibleAccounts = this.getAccountsForActiveUser();
    const visibleAccIds = new Set(visibleAccounts.map(a => a.id));
    const allCreditCards = (this.state.accounts || []).filter(a => a.type === "CREDIT_CARD");
    const creditCards = visibleAccounts.filter(a => a.type === "CREDIT_CARD");

    const items = [];

    // 1. FATURAS DE CARTÃO DE CRÉDITO
    creditCards.forEach(card => {
      const key = `card__${card.id}`;
      const cardExpenseTxs = (this.state.transactions || []).filter(
        t => t && t.accountId === card.id && t.competenceMonth === activeMonth && t.type === "EXPENSE" && !this.isInternalOrInvoiceTransfer(t)
      );
      const invoiceActual = Number(cardExpenseTxs.reduce((s, t) => s + (Number(t.amount) || 0), 0).toFixed(2));

      const cardBatches = (this.state.statementImports || []).filter(
        b => b && b.accountId === card.id && b.competenceMonth === activeMonth
      );
      const latestBatch = cardBatches.length > 0 ? cardBatches[cardBatches.length - 1] : null;
      const ofxLedgerAmt = (latestBatch && typeof latestBatch.ledgerBalance === "number" && !isNaN(latestBatch.ledgerBalance))
        ? Math.abs(Number(latestBatch.ledgerBalance))
        : null;
      const effectiveInvoiceAmt = invoiceActual > 0
        ? invoiceActual
        : (ofxLedgerAmt !== null ? ofxLedgerAmt : 0);

      // Pagamento de fatura efetuado em conta corrente no mês OU registro "Pagamento recebido" no próprio cartão com data no mês da fatura
      const ccPaymentTx = (this.state.transactions || []).find(t => {
        if (!t) return false;
        const acc = this.getAccount(t.accountId);
        if (!acc || acc.type === "CREDIT_CARD") return false;
        if (t.subcategoryId !== "sub_pag_fatura" && !this.isInternalOrInvoiceTransfer(t)) return false;
        if (t.subcategoryId !== "sub_pag_fatura") return false;
        if (this.getTransferDirection(t) !== "OUT") return false;
        const inMonth = t.competenceMonth === activeMonth || (t.transactionDate && t.transactionDate.startsWith(activeMonth));
        if (!inMonth) return false;
        return this.doesInvoicePaymentMatchCard(t, card, allCreditCards);
      });

      const cardReceivedPaymentTx = (this.state.transactions || []).find(t => {
        if (!t || t.accountId !== card.id) return false;
        if (t.subcategoryId !== "sub_pag_fatura") return false;
        if (this.getTransferDirection(t) !== "IN") return false;
        return Boolean(t.transactionDate && t.transactionDate.startsWith(activeMonth));
      });

      const stmtPaymentTx = [ccPaymentTx, cardReceivedPaymentTx].find(tx => this.isTransactionFromImportedStatement(tx)) || null;
      const matchedPayTx = stmtPaymentTx || ccPaymentTx || cardReceivedPaymentTx || null;
      const stmtConfirmed = Boolean(stmtPaymentTx);
      const autoPaid = Boolean(matchedPayTx);
      const manualState = manualMap[key] || null; // 'PAID' | 'PENDING' | null
      const effectiveStatus = manualState === "PENDING"
        ? "PENDING"
        : stmtConfirmed
        ? "CONFIRMED"
        : (manualState === "PAID" || autoPaid)
        ? "PAID"
        : "PENDING";
      const isSettled = effectiveStatus === "CONFIRMED" || effectiveStatus === "PAID";

      const rawCustomAmt = manualAmountMap[key];
      const hasCustomAmount = effectiveStatus !== "CONFIRMED" && typeof rawCustomAmt === "number" && !isNaN(rawCustomAmt);

      const paidAmount = matchedPayTx ? Math.abs(Number(matchedPayTx.amount) || 0) : effectiveInvoiceAmt;
      const computedDisplayAmount = isSettled ? (paidAmount > 0 ? paidAmount : effectiveInvoiceAmt) : effectiveInvoiceAmt;
      const displayAmount = hasCustomAmount ? rawCustomAmt : computedDisplayAmount;

      const dueDay = Number(card.dueDay) || 10;
      const dueDateISO = `${activeMonth}-${String(Math.min(28, Math.max(1, dueDay))).padStart(2, "0")}`;
      const isOverdue = effectiveStatus === "PENDING" && displayAmount > 0 && todayISO > dueDateISO;

      let subtitle = "";
      if (effectiveStatus === "CONFIRMED") {
        const dBR = stmtPaymentTx && stmtPaymentTx.transactionDate
          ? `${stmtPaymentTx.transactionDate.slice(8, 10)}/${stmtPaymentTx.transactionDate.slice(5, 7)}`
          : "";
        const payAcc = stmtPaymentTx ? this.getAccount(stmtPaymentTx.accountId) : null;
        subtitle = `Confirmada no extrato${dBR ? ` em ${dBR}` : ""}${payAcc ? ` • ${payAcc.name}` : ""}`;
      } else if (effectiveStatus === "PAID") {
        if (matchedPayTx && matchedPayTx.transactionDate) {
          const dBR = `${matchedPayTx.transactionDate.slice(8, 10)}/${matchedPayTx.transactionDate.slice(5, 7)}`;
          const payAcc = ccPaymentTx ? this.getAccount(ccPaymentTx.accountId) : null;
          subtitle = `Lançada manualmente em ${dBR}${payAcc ? ` • ${payAcc.name}` : ""}`;
        } else {
          subtitle = hasCustomAmount ? `Marcada como paga • Valor editado` : `Marcada como paga manualmente`;
        }
      } else {
        const stmtTag = hasCustomAmount
          ? "Valor informado"
          : cardBatches.some(b => b.status === "COMPLETE")
          ? "Fatura fechada"
          : cardBatches.length > 0
          ? "Fatura parcial"
          : (effectiveInvoiceAmt > 0 ? "Lançamentos no cartão" : "Sem fatura importada");
        subtitle = `Venc. ${dueDateISO.slice(8, 10)}/${dueDateISO.slice(5, 7)} • ${stmtTag}`;
      }

      items.push({
        key,
        kind: "CARD",
        title: `Fatura ${card.name}`,
        color: card.color || "#6366f1",
        dueDateISO,
        dueDay,
        effectiveStatus,
        isConfirmedByStatement: effectiveStatus === "CONFIRMED",
        canEditAmount: effectiveStatus !== "CONFIRMED",
        hasCustomAmount,
        isManual: effectiveStatus !== "CONFIRMED" && Boolean(manualState),
        isOverdue,
        displayAmount,
        isEstimate: effectiveStatus === "PENDING" && !hasCustomAmount && !cardBatches.some(b => b.status === "COMPLETE"),
        subtitle,
        hasZeroActivity: effectiveStatus === "PENDING" && displayAmount <= 0.009 && cardBatches.length === 0 && !hasCustomAmount
      });
    });

    // 2. CONTAS FIXAS / BOLETOS DO MÊS
    const trackedSubIds = this.getEffectiveTrackedBillSubIds(activeMonth);
    trackedSubIds.forEach(subId => {
      const sub = this.getSubcategory(subId);
      if (!sub || sub.id === "sub_outros") return;
      const cat = this.getCategory(sub.categoryId);
      if (cat && cat.type !== "EXPENSE") return;

      // Respeita filtro de usuário individual quando a conta padrão da despesa pertence ao outro titular e não há lançamentos do usuário ativo
      if (this.activeUserFilter !== "ALL" && sub.defaultAccountId && !visibleAccIds.has(sub.defaultAccountId)) {
        const hasActiveUserTx = (this.state.transactions || []).some(
          t => t && t.competenceMonth === activeMonth && t.subcategoryId === subId && visibleAccIds.has(t.accountId)
        );
        if (!hasActiveUserTx) return;
      }

      const key = `sub__${sub.id}`;
      const manualState = manualMap[key] || null;
      const rawCustomAmt = manualAmountMap[key];

      // Tratamento dedicado para Financiamento Imobiliário (integra tabela SAC Itaú)
      if (sub.id === "sub_financiamento_imob") {
        const fin = (this.state.housingFinancings || [])[0] || null;
        const finInfo = fin ? this.getActiveFinancingRow(fin, activeMonth) : { row: null };
        const finRow = finInfo ? finInfo.row : null;

        if (finRow && finRow.status === "Pulada" && !manualState) {
          items.push({
            key,
            kind: "BILL",
            title: sub.name,
            color: (cat && cat.color) || "#84cc16",
            dueDateISO: finRow.dueDate || `${activeMonth}-09`,
            dueDay: 9,
            effectiveStatus: "SKIPPED",
            isConfirmedByStatement: false,
            canEditAmount: false,
            hasCustomAmount: false,
            isManual: false,
            isOverdue: false,
            displayAmount: 0,
            isEstimate: false,
            subtitle: `Parcela ${finRow.installment} pulada no contrato`,
            hasZeroActivity: false
          });
          return;
        }

        const finTxs = (this.state.transactions || []).filter(
          t => t && t.competenceMonth === activeMonth && t.subcategoryId === sub.id && t.type === "EXPENSE" && Number(t.amount) > 0
        );
        const matchedFinTx = fin && finRow ? this.findMatchingFinancingTransaction(fin, finRow, this.state) : null;
        const allFinTxs = matchedFinTx && !finTxs.includes(matchedFinTx) ? [...finTxs, matchedFinTx] : finTxs;
        const stmtFinTxs = allFinTxs.filter(t => this.isTransactionFromImportedStatement(t));
        const stmtConfirmed = stmtFinTxs.length > 0;

        const txSum = finTxs.length > 0
          ? Number(finTxs.reduce((s, t) => s + Number(t.amount), 0).toFixed(2))
          : (matchedFinTx ? Number(Number(matchedFinTx.amount).toFixed(2)) : 0);
        const autoPaid = Boolean((finRow && finRow.status === "Paga") || txSum > 0);
        const effectiveStatus = manualState === "PENDING"
          ? "PENDING"
          : stmtConfirmed
          ? "CONFIRMED"
          : (manualState === "PAID" || autoPaid)
          ? "PAID"
          : "PENDING";
        const isSettled = effectiveStatus === "CONFIRMED" || effectiveStatus === "PAID";
        const hasCustomAmount = effectiveStatus !== "CONFIRMED" && typeof rawCustomAmt === "number" && !isNaN(rawCustomAmt);
        const expectedAmt = finRow ? Number(finRow.total || 0) : (Number(sub.defaultMeta) || 0);
        const computedDisplayAmount = isSettled ? (txSum > 0 ? txSum : expectedAmt) : expectedAmt;
        const displayAmount = hasCustomAmount ? rawCustomAmt : computedDisplayAmount;
        const dueDateISO = (finRow && finRow.dueDate) ? finRow.dueDate : `${activeMonth}-09`;
        const isOverdue = effectiveStatus === "PENDING" && displayAmount > 0 && todayISO > dueDateISO;

        let subtitle = "";
        if (effectiveStatus === "CONFIRMED") {
          const lastTx = stmtFinTxs[stmtFinTxs.length - 1];
          const dBR = lastTx && lastTx.transactionDate
            ? `${lastTx.transactionDate.slice(8, 10)}/${lastTx.transactionDate.slice(5, 7)}`
            : dueDateISO.slice(8, 10) + "/" + dueDateISO.slice(5, 7);
          const payAcc = lastTx ? this.getAccount(lastTx.accountId) : null;
          subtitle = `Confirmada no extrato em ${dBR}${finRow ? ` • Parc. ${finRow.installment}/${fin.totalTermMonths || 420}` : ""}${payAcc ? ` • ${payAcc.name}` : ""}`;
        } else if (effectiveStatus === "PAID") {
          const lastTx = allFinTxs[allFinTxs.length - 1];
          if (lastTx && lastTx.transactionDate) {
            const dBR = `${lastTx.transactionDate.slice(8, 10)}/${lastTx.transactionDate.slice(5, 7)}`;
            subtitle = `Lançada manualmente em ${dBR}${finRow ? ` • Parc. ${finRow.installment}/${fin.totalTermMonths || 420}` : ""}`;
          } else {
            subtitle = `Marcada como paga manualmente${finRow ? ` • Parc. ${finRow.installment}/${fin.totalTermMonths || 420}` : ""}`;
          }
        } else {
          subtitle = `Venc. ${dueDateISO.slice(8, 10)}/${dueDateISO.slice(5, 7)}${finRow ? ` • Parc. ${finRow.installment}/${fin.totalTermMonths || 420}` : ""}${hasCustomAmount ? " • Valor editado" : ""}`;
        }

        items.push({
          key,
          kind: "BILL",
          title: sub.name,
          color: (cat && cat.color) || "#84cc16",
          dueDateISO,
          dueDay: Number(dueDateISO.slice(8, 10)) || 9,
          effectiveStatus,
          isConfirmedByStatement: effectiveStatus === "CONFIRMED",
          canEditAmount: effectiveStatus !== "CONFIRMED",
          hasCustomAmount,
          isManual: effectiveStatus !== "CONFIRMED" && Boolean(manualState),
          isOverdue,
          displayAmount,
          isEstimate: effectiveStatus === "PENDING" && !hasCustomAmount,
          subtitle,
          hasZeroActivity: false
        });
        return;
      }

      // Demais contas do mês (Luz, Internet, Plano de Saúde, Celular, Gás, Condomínio, etc.)
      const defaultAcc = sub.defaultAccountId ? this.getAccount(sub.defaultAccountId) : null;
      const prefersChecking = !defaultAcc || defaultAcc.type !== "CREDIT_CARD";

      const monthProjs = (this.state.projections || []).filter(
        p => p && p.monthYear === activeMonth && p.subcategoryId === sub.id && (this.activeUserFilter === "ALL" || !p.accountId || visibleAccIds.has(p.accountId))
      );
      const projAmt = Number(monthProjs.reduce((s, p) => s + (Number(p.plannedAmount) || 0), 0).toFixed(2));

      const prevTxs = (this.state.transactions || []).filter(t => {
        if (!t || t.competenceMonth !== prevMonth || t.subcategoryId !== sub.id || t.type !== "EXPENSE" || Number(t.amount) <= 0) return false;
        const acc = this.getAccount(t.accountId);
        if (prefersChecking && acc && acc.type === "CREDIT_CARD") return false;
        return true;
      });
      const prevAmt = Number(prevTxs.reduce((s, t) => s + (Number(t.amount) || 0), 0).toFixed(2));
      const expectedAmt = projAmt > 0 ? projAmt : (prevAmt > 0 ? prevAmt : (Number(sub.defaultMeta) || 0));

      const rawPaidTxs = (this.state.transactions || []).filter(t => {
        if (!t || t.competenceMonth !== activeMonth || t.subcategoryId !== sub.id || t.type !== "EXPENSE" || Number(t.amount) <= 0) return false;
        if (this.activeUserFilter !== "ALL" && !visibleAccIds.has(t.accountId)) return false;
        const acc = this.getAccount(t.accountId);
        if (acc && acc.type === "CREDIT_CARD" && prefersChecking) {
          // Evita que uma compra avulsa pequena no cartão marque um boleto alto de conta corrente como pago por engano
          if (expectedAmt >= 100 && Number(t.amount) < expectedAmt * 0.45) return false;
          if (sub.defaultAccountId) return false;
        }
        return true;
      });

      const stmtPaidTxs = rawPaidTxs.filter(t => this.isTransactionFromImportedStatement(t));
      const stmtConfirmed = stmtPaidTxs.length > 0;
      const paidSum = Number(rawPaidTxs.reduce((s, t) => s + (Number(t.amount) || 0), 0).toFixed(2));
      const autoPaid = rawPaidTxs.length > 0 && paidSum > 0;
      const effectiveStatus = manualState === "PENDING"
        ? "PENDING"
        : stmtConfirmed
        ? "CONFIRMED"
        : (manualState === "PAID" || autoPaid)
        ? "PAID"
        : "PENDING";
      const isSettled = effectiveStatus === "CONFIRMED" || effectiveStatus === "PAID";
      const hasCustomAmount = effectiveStatus !== "CONFIRMED" && typeof rawCustomAmt === "number" && !isNaN(rawCustomAmt);
      const computedDisplayAmount = isSettled ? (paidSum > 0 ? paidSum : expectedAmt) : expectedAmt;
      const displayAmount = hasCustomAmount ? rawCustomAmt : computedDisplayAmount;

      // Infere dia habitual de vencimento pelo mês anterior ou pela meta
      const prevDates = prevTxs.map(t => t.transactionDate).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
      const inferredDueDay = (monthProjs[0] && Number(monthProjs[0].dueDay)) ||
        (prevDates.length > 0 ? Number(prevDates[0].slice(8, 10)) : null);
      const dueDateISO = inferredDueDay
        ? `${activeMonth}-${String(Math.min(28, Math.max(1, inferredDueDay))).padStart(2, "0")}`
        : `${activeMonth}-28`;
      const isOverdue = Boolean(inferredDueDay && effectiveStatus === "PENDING" && todayISO > dueDateISO);

      let subtitle = "";
      if (effectiveStatus === "CONFIRMED") {
        const sortedPaidDates = stmtPaidTxs.map(t => t.transactionDate).filter(Boolean).sort();
        const lastDate = sortedPaidDates[sortedPaidDates.length - 1];
        const lastAcc = stmtPaidTxs.length > 0 ? this.getAccount(stmtPaidTxs[stmtPaidTxs.length - 1].accountId) : null;
        const dBR = lastDate ? `${lastDate.slice(8, 10)}/${lastDate.slice(5, 7)}` : "";
        subtitle = `Confirmada no extrato${dBR ? ` em ${dBR}` : ""}${lastAcc ? ` • ${lastAcc.name}` : ""}`;
      } else if (effectiveStatus === "PAID") {
        const sortedPaidDates = rawPaidTxs.map(t => t.transactionDate).filter(Boolean).sort();
        const lastDate = sortedPaidDates[sortedPaidDates.length - 1];
        const lastAcc = rawPaidTxs.length > 0 ? this.getAccount(rawPaidTxs[rawPaidTxs.length - 1].accountId) : null;
        if (lastDate) {
          const dBR = `${lastDate.slice(8, 10)}/${lastDate.slice(5, 7)}`;
          subtitle = `Lançada manualmente em ${dBR}${lastAcc ? ` • ${lastAcc.name}` : ""}`;
        } else {
          subtitle = hasCustomAmount ? `Marcada como paga • Valor informado` : `Marcada como paga manualmente`;
        }
      } else {
        const refHint = hasCustomAmount
          ? "Valor informado"
          : projAmt > 0
          ? "Meta do mês"
          : prevAmt > 0
          ? "Ref. mês anterior"
          : "Valor em aberto";
        subtitle = `${inferredDueDay ? `Dia ~${String(inferredDueDay).padStart(2, "0")} • ` : ""}${refHint}`;
      }

      items.push({
        key,
        kind: "BILL",
        title: sub.name,
        color: (cat && cat.color) || "#65a30d",
        dueDateISO,
        dueDay: inferredDueDay || 28,
        effectiveStatus,
        isConfirmedByStatement: effectiveStatus === "CONFIRMED",
        canEditAmount: effectiveStatus !== "CONFIRMED",
        hasCustomAmount,
        isManual: effectiveStatus !== "CONFIRMED" && Boolean(manualState),
        isOverdue,
        displayAmount,
        isEstimate: effectiveStatus === "PENDING" && !hasCustomAmount,
        subtitle,
        hasZeroActivity: false
      });
    });

    // Ordena: Pendentes com valor > 0 primeiro (por dia de vencimento), pendentes zerados, Pagas manuais, Confirmadas no extrato e Puladas
    const statusRank = (it) => {
      if (it.effectiveStatus === "PENDING" && !it.hasZeroActivity) return 0;
      if (it.effectiveStatus === "PENDING" && it.hasZeroActivity) return 1;
      if (it.effectiveStatus === "PAID") return 2;
      if (it.effectiveStatus === "CONFIRMED") return 3;
      return 4;
    };
    items.sort((a, b) => {
      const rA = statusRank(a);
      const rB = statusRank(b);
      if (rA !== rB) return rA - rB;
      if (a.kind !== b.kind) return a.kind === "CARD" ? -1 : 1;
      return (a.dueDay || 28) - (b.dueDay || 28);
    });

    return items;
  },

  setBillsStatusFilter(filter) {
    this.billsStatusFilter = ["ALL", "PENDING", "PAID", "CONFIRMED"].includes(filter) ? filter : "ALL";
    this.renderHomeMonthlyBillsPanel(this.state.settings.activeMonth);
    this.refreshLucideIcons(document.getElementById("home-monthly-bills-panel"));
  },

  toggleMonthlyBillManualStatus(monthYear, itemKey, currentEffectiveStatus) {
    if (!this.state.settings) this.state.settings = {};
    if (!this.state.settings.manualBillStatusByMonth || typeof this.state.settings.manualBillStatusByMonth !== "object") {
      this.state.settings.manualBillStatusByMonth = {};
    }
    if (!this.state.settings.manualBillStatusByMonth[monthYear]) {
      this.state.settings.manualBillStatusByMonth[monthYear] = {};
    }

    const monthMap = this.state.settings.manualBillStatusByMonth[monthYear];
    if (currentEffectiveStatus === "PENDING") {
      delete monthMap[itemKey];
      const recomputed = this.computeMonthlyBillsStatus(monthYear).find(i => i.key === itemKey);
      if (!recomputed || recomputed.effectiveStatus === "PENDING") {
        monthMap[itemKey] = "PAID";
      }
    } else {
      delete monthMap[itemKey];
      const recomputed = this.computeMonthlyBillsStatus(monthYear).find(i => i.key === itemKey);
      if (recomputed && (recomputed.effectiveStatus === "PAID" || recomputed.effectiveStatus === "CONFIRMED")) {
        monthMap[itemKey] = "PENDING";
      }
    }

    this.syncFinancingScheduleWithTransactions(this.state);
    this.saveState(true);
    this.renderAll();
  },

  parseManualBillCurrencyInput(raw) {
    const s = String(raw == null ? "" : raw).replace(/[R$\s]/gi, "").trim();
    if (!s) return null;
    let normalized = s;
    if (s.includes(",") && s.includes(".")) {
      if (s.lastIndexOf(",") > s.lastIndexOf(".")) {
        normalized = s.replace(/\./g, "").replace(",", ".");
      } else {
        normalized = s.replace(/,/g, "");
      }
    } else if (s.includes(",")) {
      normalized = s.replace(",", ".");
    }
    const num = parseFloat(normalized);
    if (isNaN(num) || num < 0) return NaN;
    return Number(num.toFixed(2));
  },

  startEditMonthlyBillAmount(monthYear, itemKey) {
    this._skipNextBillAmountBlur = false;
    this.editingMonthlyBillKey = `${monthYear}__${itemKey}`;
    this.renderHomeMonthlyBillsPanel(monthYear);
    this.refreshLucideIcons(document.getElementById("home-monthly-bills-panel"));
    const inp = document.getElementById("monthly-bill-amount-input");
    if (inp) {
      inp.focus();
      inp.select();
    }
  },

  handleMonthlyBillAmountKeydown(event, monthYear, itemKey) {
    if (event.key === "Escape") {
      event.preventDefault();
      this._skipNextBillAmountBlur = true;
      this.editingMonthlyBillKey = null;
      this.renderHomeMonthlyBillsPanel(monthYear);
      this.refreshLucideIcons(document.getElementById("home-monthly-bills-panel"));
    } else if (event.key === "Enter") {
      event.preventDefault();
      event.target.blur();
    }
  },

  clearMonthlyBillCustomAmount(monthYear, itemKey) {
    this._skipNextBillAmountBlur = true;
    this.editingMonthlyBillKey = null;
    if (
      this.state.settings &&
      this.state.settings.manualBillAmountByMonth &&
      this.state.settings.manualBillAmountByMonth[monthYear]
    ) {
      delete this.state.settings.manualBillAmountByMonth[monthYear][itemKey];
    }
    this.saveState(true);
    this.renderAll();
  },

  commitMonthlyBillAmountInput(monthYear, itemKey, rawValue) {
    if (this._skipNextBillAmountBlur) {
      this._skipNextBillAmountBlur = false;
      return;
    }
    if (this.editingMonthlyBillKey !== `${monthYear}__${itemKey}`) {
      return;
    }
    this.editingMonthlyBillKey = null;

    const parsed = this.parseManualBillCurrencyInput(rawValue);
    if (typeof parsed === "number" && isNaN(parsed)) {
      this.renderHomeMonthlyBillsPanel(monthYear);
      this.refreshLucideIcons(document.getElementById("home-monthly-bills-panel"));
      this.showToast("Informe um valor numérico válido.", "error");
      return;
    }

    if (!this.state.settings) this.state.settings = {};
    if (!this.state.settings.manualBillAmountByMonth || typeof this.state.settings.manualBillAmountByMonth !== "object") {
      this.state.settings.manualBillAmountByMonth = {};
    }
    if (!this.state.settings.manualBillAmountByMonth[monthYear]) {
      this.state.settings.manualBillAmountByMonth[monthYear] = {};
    }

    if (parsed === null) {
      delete this.state.settings.manualBillAmountByMonth[monthYear][itemKey];
    } else {
      this.state.settings.manualBillAmountByMonth[monthYear][itemKey] = parsed;
    }

    this.saveState(true);
    this.renderAll();
  },

  renderHomeMonthlyBillsPanel(monthYear) {
    const panel = document.getElementById("home-monthly-bills-panel");
    if (!panel) return;

    const activeMonth = monthYear || this.state.settings.activeMonth || "2026-11";
    const allItems = this.computeMonthlyBillsStatus(activeMonth);
    // Cartões zerados sem extrato não inflam a contagem de pendências obrigatórias, mas aparecem na lista
    const actionableItems = allItems.filter(i => i.effectiveStatus !== "SKIPPED" && !i.hasZeroActivity);
    const confirmedItems = allItems.filter(i => i.effectiveStatus === "CONFIRMED");
    const manualPaidItems = allItems.filter(i => i.effectiveStatus === "PAID");
    const paidItems = allItems.filter(i => i.effectiveStatus === "CONFIRMED" || i.effectiveStatus === "PAID");
    const pendingItems = allItems.filter(i => i.effectiveStatus === "PENDING");
    const activePendingItems = pendingItems.filter(i => !i.hasZeroActivity);

    const confirmedTotal = confirmedItems.reduce((s, i) => s + (Number(i.displayAmount) || 0), 0);
    const manualPaidTotal = manualPaidItems.reduce((s, i) => s + (Number(i.displayAmount) || 0), 0);
    const pendingTotal = pendingItems.reduce((s, i) => s + (Number(i.displayAmount) || 0), 0);

    const totalCount = actionableItems.length;
    const paidCount = paidItems.length;
    const confirmedCount = confirmedItems.length;
    const manualPaidCount = manualPaidItems.length;
    const pct = totalCount > 0 ? Math.min(100, Math.round((paidCount / totalCount) * 100)) : 100;
    const confirmedBarPct = totalCount > 0 ? Math.min(100, Math.round((confirmedCount / totalCount) * 100)) : (paidCount === 0 ? 100 : 0);
    const manualBarPct = totalCount > 0 ? Math.max(0, Math.min(100 - confirmedBarPct, pct - confirmedBarPct)) : 0;

    const visibleItems = this.billsStatusFilter === "PENDING"
      ? pendingItems
      : this.billsStatusFilter === "CONFIRMED"
      ? confirmedItems
      : this.billsStatusFilter === "PAID"
      ? paidItems
      : allItems;

    const filterBtnClass = (f) => this.billsStatusFilter === f
      ? "bg-stone-900 text-white font-extrabold shadow-2xs"
      : "bg-white hover:bg-stone-100 text-stone-600 font-semibold border border-stone-200/80";

    const itemsHTML = visibleItems.length === 0
      ? `<div class="col-span-full py-5 text-center text-xs font-semibold text-stone-400">
           ${
             this.billsStatusFilter === "PENDING"
               ? "🎉 Nenhuma conta ou fatura pendente neste mês!"
               : this.billsStatusFilter === "CONFIRMED"
               ? "Nenhuma conta confirmada por extrato importado neste mês ainda."
               : "Nenhuma conta marcada neste filtro."
           }
         </div>`
      : visibleItems
          .map(item => {
            const isConfirmed = item.effectiveStatus === "CONFIRMED";
            const isManualPaid = item.effectiveStatus === "PAID";
            const isSettled = isConfirmed || isManualPaid;
            const isSkipped = item.effectiveStatus === "SKIPPED";
            const isCard = item.kind === "CARD";

            let rowBg = "bg-white border-stone-200/90 hover:border-stone-300";
            let checkBtnClass = "border-2 border-amber-400 bg-amber-50 text-amber-700 hover:bg-emerald-50 hover:border-emerald-500";
            let checkIcon = "⏳";
            let statusBadge = `<span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold ${item.isOverdue ? "bg-rose-100 text-rose-800 border border-rose-200" : item.hasZeroActivity ? "bg-stone-100 text-stone-500" : "bg-amber-100 text-amber-900 border border-amber-200/80"}">${item.isOverdue ? "⚠️ Em aberto" : item.hasZeroActivity ? "Sem fatura" : "Pendente"}</span>`;
            let amountClass = item.isOverdue ? "text-rose-700" : item.hasZeroActivity ? "text-stone-400" : "text-stone-900";

            if (isConfirmed) {
              rowBg = "bg-teal-50/65 border-teal-300/90 hover:border-teal-400";
              checkBtnClass = "bg-teal-700 border-2 border-teal-700 text-white hover:bg-teal-800 shadow-2xs text-[10px] tracking-tighter";
              checkIcon = "✓✓";
              statusBadge = `<span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-teal-700 text-white shadow-2xs" title="Pagamento confirmado por lançamento de extrato importado">✓✓ No extrato</span>`;
              amountClass = "text-teal-900";
            } else if (isManualPaid) {
              rowBg = "bg-lime-50/55 border-lime-200/90 hover:border-lime-300";
              checkBtnClass = "bg-lime-600 border-2 border-lime-600 text-white hover:bg-lime-700";
              checkIcon = "✓";
              statusBadge = `<span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-lime-100 text-lime-900 border border-lime-300" title="Marcada manualmente ou lançada sem extrato importado">✓ Paga (manual)</span>`;
              amountClass = "text-lime-800";
            } else if (isSkipped) {
              rowBg = "bg-stone-50/80 border-stone-200/70 opacity-80";
              checkBtnClass = "bg-stone-200 border-2 border-stone-300 text-stone-600";
              checkIcon = "⏭";
              statusBadge = `<span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-stone-200/80 text-stone-700">Pulada</span>`;
              amountClass = "text-stone-400";
            }

            const amountText = isSkipped
              ? "Isenta"
              : item.displayAmount > 0
              ? `${item.isEstimate && !isCard ? "~" : ""}${this.formatBRL(item.displayAmount)}`
              : (isSettled && !item.hasCustomAmount ? "Paga" : "R$ 0,00");

            const isEditingThis = Boolean(item.canEditAmount) && this.editingMonthlyBillKey === `${activeMonth}__${item.key}`;
            const editInputVal = item.displayAmount > 0
              ? Number(item.displayAmount).toFixed(2).replace(".", ",")
              : "";

            const amountCellHTML = isEditingThis
              ? `<div class="inline-flex items-center gap-1">
                   <input
                     id="monthly-bill-amount-input"
                     type="text"
                     inputmode="decimal"
                     value="${editInputVal}"
                     onkeydown="App.handleMonthlyBillAmountKeydown(event, '${activeMonth}', '${item.key}')"
                     onblur="App.commitMonthlyBillAmountInput('${activeMonth}', '${item.key}', this.value)"
                     class="w-24 px-2 py-0.5 rounded-lg border border-lime-600 bg-white text-right text-xs font-extrabold text-stone-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-lime-500/30"
                     placeholder="0,00"
                   />
                   ${
                     item.hasCustomAmount
                       ? `<button
                            type="button"
                            onmousedown="event.preventDefault(); App.clearMonthlyBillCustomAmount('${activeMonth}', '${item.key}')"
                            class="w-5 h-5 rounded-md bg-stone-100 hover:bg-rose-100 text-stone-500 hover:text-rose-700 inline-flex items-center justify-center cursor-pointer transition"
                            title="Restaurar valor automático"
                          >
                            <i data-lucide="rotate-ccw" class="w-3 h-3"></i>
                          </button>`
                       : ""
                   }
                 </div>`
              : item.canEditAmount
              ? `<button
                   type="button"
                   onclick="App.startEditMonthlyBillAmount('${activeMonth}', '${item.key}')"
                   class="group inline-flex items-center gap-1 px-1.5 py-0.5 -mr-1.5 rounded-lg hover:bg-stone-900/5 transition cursor-pointer"
                   title="Clique para editar o valor desta conta (editável enquanto não confirmada por extrato)"
                 >
                   <span class="text-xs sm:text-sm font-extrabold whitespace-nowrap tabular-nums ${amountClass}">${amountText}</span>
                   <i data-lucide="pencil" class="w-3 h-3 text-stone-400 group-hover:text-stone-700 shrink-0 transition"></i>
                 </button>`
              : `<span class="text-xs sm:text-sm font-extrabold whitespace-nowrap tabular-nums ${amountClass}" title="Valor confirmado pelo extrato bancário">${amountText}</span>`;

            return `
              <div class="rounded-2xl border p-3 flex items-center justify-between gap-2.5 transition ${rowBg}">
                <div class="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    onclick="App.toggleMonthlyBillManualStatus('${activeMonth}', '${item.key}', '${item.effectiveStatus}')"
                    class="w-7 h-7 rounded-full flex items-center justify-center text-xs font-extrabold shrink-0 transition cursor-pointer ${checkBtnClass}"
                    title="Clique para alternar manualmente entre Paga e Pendente"
                  >
                    ${checkIcon}
                  </button>
                  <div class="min-w-0">
                    <div class="flex items-center gap-1.5 flex-wrap">
                      <span class="text-xs font-extrabold text-stone-900 truncate">${isCard ? "💳" : "📄"} ${this.escapeHTML(item.title)}</span>
                      ${item.isManual ? `<span class="text-[9px] px-1.5 py-0.2 rounded bg-stone-200/80 text-stone-600 font-bold" title="Status ajustado manualmente">manual</span>` : ""}
                    </div>
                    <div class="text-[11px] text-stone-500 truncate mt-0.5">${this.escapeHTML(item.subtitle)}</div>
                  </div>
                </div>
                <div class="text-right shrink-0 flex flex-col items-end gap-0.5">
                  ${amountCellHTML}
                  ${statusBadge}
                </div>
              </div>
            `;
          })
          .join("");

    panel.innerHTML = `
      <div class="px-4 sm:px-5 py-4 bg-stone-50/80 border-b border-stone-200/80 space-y-3">
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div>
            <h3 class="font-extrabold text-stone-900 text-sm sm:text-base flex items-center gap-2 flex-wrap">
              <i data-lucide="calendar-check-2" class="w-4 h-4 text-lime-700"></i>
              <span>Contas & Faturas do Mês</span>
              <span class="text-xs font-bold px-2 py-0.5 rounded-full bg-lime-100 text-lime-800">${this.getMonthLabel(activeMonth)}</span>
            </h3>
          </div>

          <div class="flex flex-wrap items-center gap-1.5">
            <span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-teal-700 text-white shadow-2xs text-xs font-extrabold tabular-nums" title="Pagamentos confirmados por extrato importado (.OFX / .CSV / .PDF)">
              ✓✓ ${confirmedCount} no extrato • ${this.formatBRL(confirmedTotal)}
            </span>
            ${
              manualPaidCount > 0
                ? `<span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-lime-100 text-lime-900 border border-lime-300 text-xs font-extrabold tabular-nums" title="Marcadas manualmente ou lançadas sem extrato">
                    ✓ ${manualPaidCount} manual • ${this.formatBRL(manualPaidTotal)}
                  </span>`
                : ""
            }
            <span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl ${activePendingItems.length > 0 ? "bg-amber-100/90 text-amber-950 border border-amber-200" : "bg-stone-100 text-stone-600 border border-stone-200"} text-xs font-extrabold tabular-nums">
              ⏳ ${activePendingItems.length} pendentes • ${this.formatBRL(pendingTotal)}
            </span>
          </div>
        </div>

        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div class="flex-1 flex items-center gap-2.5">
            <div class="flex-1 h-2 rounded-full bg-stone-200/80 overflow-hidden flex">
              <div class="h-full bg-teal-700 transition-all duration-300" style="width:${confirmedBarPct}%" title="Confirmadas no extrato"></div>
              <div class="h-full bg-lime-500 transition-all duration-300" style="width:${manualBarPct}%" title="Pagas manualmente"></div>
            </div>
            <span class="text-[11px] font-extrabold text-stone-600 whitespace-nowrap tabular-nums">${pct}% quitado</span>
          </div>

          <div class="flex flex-wrap items-center justify-between sm:justify-end gap-1.5">
            <div class="inline-flex flex-wrap items-center gap-1">
              <button type="button" onclick="App.setBillsStatusFilter('ALL')" class="px-2.5 py-1 rounded-lg text-[11px] transition cursor-pointer ${filterBtnClass("ALL")}">
                Todas (${allItems.length})
              </button>
              <button type="button" onclick="App.setBillsStatusFilter('PENDING')" class="px-2.5 py-1 rounded-lg text-[11px] transition cursor-pointer ${filterBtnClass("PENDING")}">
                Pendentes (${pendingItems.length})
              </button>
              <button type="button" onclick="App.setBillsStatusFilter('CONFIRMED')" class="px-2.5 py-1 rounded-lg text-[11px] transition cursor-pointer ${filterBtnClass("CONFIRMED")}">
                No Extrato (${confirmedCount})
              </button>
              <button type="button" onclick="App.setBillsStatusFilter('PAID')" class="px-2.5 py-1 rounded-lg text-[11px] transition cursor-pointer ${filterBtnClass("PAID")}">
                Pagas (${paidCount})
              </button>
            </div>
            <button
              type="button"
              onclick="App.openBillsConfigModal()"
              class="px-2.5 py-1 rounded-lg bg-white hover:bg-stone-100 border border-stone-200 text-stone-700 text-[11px] font-bold inline-flex items-center gap-1 transition cursor-pointer"
              title="Escolher quais contas/subcategorias aparecem nesta lista"
            >
              <span>⚙️ Contas</span>
            </button>
          </div>
        </div>
      </div>

      <div class="p-4 sm:p-5 grid grid-cols-1 md:grid-cols-2 gap-2.5">
        ${itemsHTML}
      </div>
    `;
  },

  openBillsConfigModal() {
    const modal = document.getElementById("modal-bills-config");
    const listEl = document.getElementById("modal-bills-config-list");
    if (!modal || !listEl) return;

    const activeMonth = this.state.settings.activeMonth || "2026-11";
    const selectedSet = new Set(this.getEffectiveTrackedBillSubIds(activeMonth));

    const expenseCats = (this.state.categories || [])
      .filter(c => c.type === "EXPENSE")
      .sort((a, b) => (a.sortOrder || 99) - (b.sortOrder || 99));

    listEl.innerHTML = expenseCats
      .map(cat => {
        const subs = (this.state.subcategories || []).filter(s => s.categoryId === cat.id && s.id !== "sub_outros" && s.id !== "sub_sem_categoria");
        if (subs.length === 0) return "";
        const rows = subs
          .map(sub => {
            const checked = selectedSet.has(sub.id) ? "checked" : "";
            return `
              <label class="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-stone-200/80 hover:bg-stone-50 cursor-pointer">
                <span class="flex items-center gap-2 font-semibold text-stone-800">
                  <input type="checkbox" data-bill-sub-checkbox="${sub.id}" ${checked} class="w-4 h-4 rounded text-lime-700 focus:ring-lime-600" />
                  <span>${this.escapeHTML(sub.name)}</span>
                </span>
                ${sub.isFixed ? `<span class="text-[10px] px-2 py-0.5 rounded-full bg-lime-100 text-lime-800 font-bold">Fixa</span>` : ""}
              </label>
            `;
          })
          .join("");
        return `
          <div class="space-y-1.5 pb-2">
            <div class="text-[11px] font-extrabold uppercase tracking-wide text-stone-500 px-1">${this.escapeHTML(cat.name)}</div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5">${rows}</div>
          </div>
        `;
      })
      .join("");

    modal.classList.remove("hidden");
  },

  closeBillsConfigModal() {
    const modal = document.getElementById("modal-bills-config");
    if (modal) modal.classList.add("hidden");
  },

  saveBillsConfigModal() {
    const checkboxes = document.querySelectorAll("[data-bill-sub-checkbox]");
    const chosen = [];
    checkboxes.forEach(cb => {
      if (cb.checked) {
        chosen.push(cb.getAttribute("data-bill-sub-checkbox"));
      }
    });
    if (!this.state.settings) this.state.settings = {};
    this.state.settings.trackedBillSubIds = chosen;
    this.closeBillsConfigModal();
    this.saveState(true);
    this.renderHomeMonthlyBillsPanel(this.state.settings.activeMonth);
    this.refreshLucideIcons(document.getElementById("home-monthly-bills-panel"));
    this.showToast("🫒 Lista de contas do mês atualizada!", "success");
  },

  resetTrackedBillsToDefault() {
    if (this.state.settings) {
      delete this.state.settings.trackedBillSubIds;
    }
    this.closeBillsConfigModal();
    this.saveState(true);
    this.renderHomeMonthlyBillsPanel(this.state.settings.activeMonth);
    this.refreshLucideIcons(document.getElementById("home-monthly-bills-panel"));
    this.showToast("🫒 Contas do mês restauradas para o padrão automático!", "info");
  },

  renderDashboardCharts(monthYear) {
    if (!window.Chart) return;

    const activeMonthYear = monthYear || this.state.settings.activeMonth || "2026-11";
    const [activeYearStr, activeMonthStr] = activeMonthYear.split("-");
    const activeYear = parseInt(activeYearStr, 10) || 2026;
    const activeMonthIdx = (parseInt(activeMonthStr, 10) || 1) - 1;

    // ------------------------------------------------------------------------
    // 1. GRÁFICO DE EVOLUÇÃO ANUAL: RECEITAS VS DESPESAS (Jan a Dez do ano ativo)
    // ------------------------------------------------------------------------
    const ctxEvol = document.getElementById("dashboard-chart-evolution");
    if (ctxEvol) {
      if (this.charts.dashboardEvolution) {
        this.charts.dashboardEvolution.destroy();
      }

      const monthNamesShort = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
      const incomeData = [];
      const expenseData = [];
      let totalAnnualIncome = 0;
      let totalAnnualExpense = 0;

      for (let m = 1; m <= 12; m++) {
        const mKey = `${activeYear}-${String(m).padStart(2, "0")}`;
        const summary = this.calculateMonthSummary(mKey, this.activeUserFilter);
        const inc = Number(summary.totalIncome) || 0;
        const exp = Number(summary.totalActualExpenses) || 0;
        incomeData.push(inc);
        expenseData.push(exp);
        totalAnnualIncome += inc;
        totalAnnualExpense += exp;
      }

      const yearBadge = document.getElementById("dashboard-evolution-year-badge");
      if (yearBadge) {
        yearBadge.textContent = String(activeYear);
      }

      const summaryBadges = document.getElementById("dashboard-evolution-summary-badges");
      if (summaryBadges) {
        const netAnnual = totalAnnualIncome - totalAnnualExpense;
        const netSign = netAnnual >= 0 ? "+" : "";
        const netClass = netAnnual >= 0 ? "text-emerald-700 bg-emerald-50 border-emerald-200" : "text-rose-700 bg-rose-50 border-rose-200";
        summaryBadges.innerHTML = `
          <span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-lime-50 text-lime-800 border border-lime-200 font-bold whitespace-nowrap">
            Receitas: ${this.formatBRL(totalAnnualIncome)}
          </span>
          <span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-rose-50 text-rose-800 border border-rose-200 font-bold whitespace-nowrap">
            Despesas: ${this.formatBRL(totalAnnualExpense)}
          </span>
          <span class="hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-xl border font-bold whitespace-nowrap ${netClass}">
            Saldo: ${netSign}${this.formatBRL(netAnnual)}
          </span>
        `;
      }

      // Estilo das barras com destaque sutil para o mês selecionado
      const incomeColors = incomeData.map((_, i) => (i === activeMonthIdx ? "#4d7c0f" : "#84cc16"));
      const expenseColors = expenseData.map((_, i) => (i === activeMonthIdx ? "#be123c" : "#f43f5e"));

      this.charts.dashboardEvolution = new Chart(ctxEvol, {
        type: "bar",
        data: {
          labels: monthNamesShort,
          datasets: [
            {
              label: "Receitas",
              data: incomeData,
              backgroundColor: incomeColors,
              borderRadius: 6,
              borderWidth: 0,
              barPercentage: 0.8,
              categoryPercentage: 0.7
            },
            {
              label: "Despesas",
              data: expenseData,
              backgroundColor: expenseColors,
              borderRadius: 6,
              borderWidth: 0,
              barPercentage: 0.8,
              categoryPercentage: 0.7
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: false,
          plugins: {
            legend: {
              position: "top",
              align: "end",
              labels: {
                boxWidth: 12,
                boxHeight: 12,
                borderRadius: 3,
                useBorderRadius: true,
                color: "#475569",
                font: { size: 11, weight: "600" }
              }
            },
            tooltip: {
              backgroundColor: "#1c1917",
              titleColor: "#ffffff",
              bodyColor: "#f5f5f4",
              padding: 10,
              cornerRadius: 10,
              callbacks: {
                title: (items) => {
                  if (!items.length) return "";
                  const mIdx = items[0].dataIndex;
                  const mLabel = monthNamesShort[mIdx];
                  const isCurrent = mIdx === activeMonthIdx ? " (Mês Selecionado)" : "";
                  return `${mLabel} ${activeYear}${isCurrent}`;
                },
                label: (context) => {
                  const val = context.raw || 0;
                  return ` ${context.dataset.label}: ${this.formatBRL(val)}`;
                },
                afterBody: (context) => {
                  if (!context || !context.length) return "";
                  const idx = context[0].dataIndex;
                  const inc = incomeData[idx] || 0;
                  const exp = expenseData[idx] || 0;
                  const delta = inc - exp;
                  const sign = delta >= 0 ? "+" : "";
                  return `\n Saldo do Mês: ${sign}${this.formatBRL(delta)}`;
                }
              }
            }
          },
          scales: {
            x: {
              grid: { display: false },
              ticks: {
                color: (ctx) => (ctx.index === activeMonthIdx ? "#15803d" : "#64748b"),
                font: (ctx) => ({
                  size: 11,
                  weight: ctx.index === activeMonthIdx ? "bold" : "normal"
                })
              }
            },
            y: {
              grid: { color: "#f1f5f9" },
              ticks: {
                color: "#64748b",
                font: { size: 10 },
                callback: (val) => {
                  const n = Number(val) || 0;
                  if (Math.abs(n) >= 1000) return `R$ ${(n / 1000).toFixed(0)}k`;
                  return `R$ ${n}`;
                }
              }
            }
          }
        }
      });
    }

    // ------------------------------------------------------------------------
    // 2. GRÁFICO DE PIZZA/DONUT: GASTOS POR CATEGORIA MACRO (Mês ativo)
    // ------------------------------------------------------------------------
    const ctxPie = document.getElementById("dashboard-chart-macro-pie");
    if (ctxPie) {
      if (this.charts.dashboardMacroPie) {
        this.charts.dashboardMacroPie.destroy();
      }

      const pieMonthBadge = document.getElementById("dashboard-pie-month-badge");
      if (pieMonthBadge) {
        pieMonthBadge.textContent = this.getMonthLabel(activeMonthYear);
      }

      // Filtrar lançamentos de despesa do mês conforme filtro de usuário
      const monthTxs = this.state.transactions.filter(t => t.competenceMonth === activeMonthYear);
      const filteredTxs = monthTxs.filter(tx => {
        if (this.activeUserFilter === "ALL") return true;
        if (this.activeUserFilter === "bruno") {
          return tx.paidByUserId === "bruno" || tx.ownership === "INDIVIDUAL_BRUNO";
        }
        if (this.activeUserFilter === "nubia") {
          return tx.paidByUserId === "nubia" || tx.ownership === "INDIVIDUAL_NUBIA";
        }
        return true;
      });
      const expenseTxs = filteredTxs.filter(t => t.type === "EXPENSE" && !this.isInternalOrInvoiceTransfer(t));

      // Agrupar por categoria macro
      const macroMap = new Map();
      let totalMacroExpense = 0;

      expenseTxs.forEach(tx => {
        const amt = Number(tx.amount) || 0;
        if (amt <= 0) return;
        const sub = this.getSubcategory(tx.subcategoryId);
        const cat = this.getCategory(sub.categoryId);
        const catKey = cat.id || "cat_outros";
        if (!macroMap.has(catKey)) {
          macroMap.set(catKey, {
            name: cat.name || "Outros",
            color: cat.color || "#65a30d",
            total: 0
          });
        }
        macroMap.get(catKey).total += amt;
        totalMacroExpense += amt;
      });

      // Atualizar badge de total
      const totalBadge = document.getElementById("dashboard-pie-total-badge");
      if (totalBadge) {
        totalBadge.innerHTML = `Total: <strong class="text-stone-900">${this.formatBRL(totalMacroExpense)}</strong>`;
      }

      // Converter e ordenar decrescente
      const sortedMacros = Array.from(macroMap.values())
        .filter(m => m.total > 0)
        .sort((a, b) => b.total - a.total);

      // Paleta fallback caso cores sejam repetidas
      const palette = [
        "#84cc16", "#eab308", "#10b981", "#ef4444", "#a855f7",
        "#06b6d4", "#f97316", "#3b82f6", "#ec4899", "#64748b"
      ];

      const labels = sortedMacros.length > 0 ? sortedMacros.map(m => m.name.split("&")[0].trim()) : ["Sem Despesas"];
      const data = sortedMacros.length > 0 ? sortedMacros.map(m => Number(m.total.toFixed(2))) : [1];
      const bgColors = sortedMacros.length > 0
        ? sortedMacros.map((m, idx) => m.color || palette[idx % palette.length])
        : ["#e2e8f0"];

      this.charts.dashboardMacroPie = new Chart(ctxPie, {
        type: "doughnut",
        data: {
          labels,
          datasets: [
            {
              data,
              backgroundColor: bgColors,
              borderColor: "#ffffff",
              borderWidth: 2,
              hoverOffset: 6
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: false,
          cutout: "62%",
          plugins: {
            legend: {
              position: "bottom",
              labels: {
                boxWidth: 10,
                boxHeight: 10,
                borderRadius: 2,
                useBorderRadius: true,
                color: "#475569",
                font: { size: 10, weight: "600" },
                padding: 10
              }
            },
            tooltip: {
              enabled: sortedMacros.length > 0,
              backgroundColor: "#1c1917",
              titleColor: "#ffffff",
              bodyColor: "#f5f5f4",
              padding: 10,
              cornerRadius: 10,
              callbacks: {
                label: (context) => {
                  if (sortedMacros.length === 0) return " Nenhuma despesa no mês";
                  const val = context.raw || 0;
                  const pct = totalMacroExpense > 0 ? ((val / totalMacroExpense) * 100).toFixed(1) : 0;
                  return ` ${context.label}: ${this.formatBRL(val)} (${pct}%)`;
                }
              }
            }
          }
        }
      });
    }

    if (!this._batchRenderingTab) {
      this.refreshLucideIcons(document.getElementById("tab-dashboard"));
    }
  },

  // ==========================================================================
  // ABA 4: DIAGNÓSTICO DETALHADO & CASAL (EM PÁGINA PRÓPRIA)
  // ==========================================================================
  renderDiagnosticsTab(monthYear) {
    const isCoupleView = this.activeUserFilter === "ALL";
    const fullSummary = this.calculateMonthSummary(monthYear, isCoupleView ? "ALL" : this.activeUserFilter);
    const activeUserName = isCoupleView ? "Casal" : this.getUser(this.activeUserFilter).name;
    const splitEl = document.getElementById("couple-split-panel");
    if (splitEl) {
      if (!isCoupleView) {
        splitEl.innerHTML = `
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 class="text-sm font-extrabold text-stone-900 flex items-center gap-2">
                <i data-lucide="user" class="w-4 h-4 text-lime-700"></i>
                Visão Individual: ${activeUserName}
              </h3>
            </div>
            <button
              type="button"
              onclick="App.setUserFilter('ALL')"
              class="px-3.5 py-2 rounded-xl bg-lime-700 hover:bg-lime-800 text-white text-xs font-bold whitespace-nowrap transition self-start sm:self-center"
            >
              👥 Ver Dados Conjuntos (Ambos)
            </button>
          </div>
        `;
      } else {
        const cs = fullSummary.coupleSplit;
        const isProp = this.state.settings.splitMode === "PROPORTIONAL";
        const brunoPct = (cs.brunoShareRatio * 100).toFixed(1);
        const nubiaPct = (cs.nubiaShareRatio * 100).toFixed(1);

        let settlementMsg = "";
        if (Math.abs(cs.brunoNetCredit) < 1) {
          settlementMsg = `<span class="text-lime-800 font-bold">🫒 Equilibrado</span>`;
        } else if (cs.brunoNetCredit > 0) {
          settlementMsg = `<strong>Núbia → Bruno:</strong> <strong class="text-lime-800 text-xs sm:text-sm whitespace-nowrap tabular-nums">${this.formatBRL(cs.brunoNetCredit)}</strong>`;
        } else {
          settlementMsg = `<strong>Bruno → Núbia:</strong> <strong class="text-lime-800 text-xs sm:text-sm whitespace-nowrap tabular-nums">${this.formatBRL(Math.abs(cs.brunoNetCredit))}</strong>`;
        }

        splitEl.innerHTML = `
          <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-stone-100">
            <div>
              <h3 class="text-sm font-extrabold text-stone-900 flex items-center gap-2 flex-wrap">
                <i data-lucide="users" class="w-4 h-4 text-lime-700"></i>
                <span>Divisão do Casal • Coletivo:</span>
                <span class="whitespace-nowrap tabular-nums">${this.formatBRL(cs.totalHouseholdCollective)}</span>
              </h3>
            </div>
            <div class="inline-flex bg-stone-100 p-1 rounded-xl self-start">
              <button onclick="App.setSplitMode('PROPORTIONAL')" class="px-3 py-1.5 rounded-lg text-xs font-bold transition ${isProp ? "bg-white text-stone-900 shadow-xs" : "text-stone-500 hover:text-stone-900"}">
                Proporcional à Renda (${brunoPct}% / ${nubiaPct}%)
              </button>
              <button onclick="App.setSplitMode('EQUAL')" class="px-3 py-1.5 rounded-lg text-xs font-bold transition ${!isProp ? "bg-white text-stone-900 shadow-xs" : "text-stone-500 hover:text-stone-900"}">
                Meio a Meio (50% / 50%)
              </button>
            </div>
          </div>

          <div class="grid grid-cols-1 md:grid-cols-3 gap-4 mt-4">
            <div class="bg-[#f9faf7] border border-[#e6ece0] rounded-xl p-4">
              <div class="flex items-center justify-between gap-2">
                <span class="text-xs font-extrabold text-lime-800 uppercase">Bruno (${brunoPct}%)</span>
                <span class="text-xs text-stone-500 whitespace-nowrap tabular-nums">Quota: ${this.formatBRL(cs.brunoFairShare)}</span>
              </div>
              <div class="mt-2 text-base sm:text-lg font-extrabold text-stone-900 whitespace-nowrap tabular-nums">Pagou: ${this.formatBRL(cs.paidByBrunoCollective)}</div>
              <div class="text-xs text-stone-500 mt-1">Individuais Bruno: <span class="whitespace-nowrap tabular-nums font-semibold">${this.formatBRL(fullSummary.individualBrunoActual)}</span></div>
            </div>

            <div class="bg-[#f9faf7] border border-[#e6ece0] rounded-xl p-4">
              <div class="flex items-center justify-between gap-2">
                <span class="text-xs font-extrabold text-rose-700 uppercase">Núbia (${nubiaPct}%)</span>
                <span class="text-xs text-stone-500 whitespace-nowrap tabular-nums">Quota: ${this.formatBRL(cs.nubiaFairShare)}</span>
              </div>
              <div class="mt-2 text-base sm:text-lg font-extrabold text-stone-900 whitespace-nowrap tabular-nums">Pagou: ${this.formatBRL(cs.paidByNubiaCollective)}</div>
              <div class="text-xs text-stone-500 mt-1">Individuais Núbia: <span class="whitespace-nowrap tabular-nums font-semibold">${this.formatBRL(fullSummary.individualNubiaActual)}</span></div>
            </div>

            <div class="bg-lime-50 border border-lime-200 rounded-xl p-4 flex flex-col justify-center">
              <div class="text-xs font-extrabold uppercase text-lime-800 mb-1">🫒 Acerto Sugerido</div>
              <div class="text-xs text-stone-700 leading-relaxed">${settlementMsg}</div>
            </div>
          </div>
        `;
      }
    }

    const diagKpis = document.getElementById("diagnostics-kpis");
    if (diagKpis) {
      if (!isCoupleView) {
        diagKpis.innerHTML = `
          <div class="oli-card rounded-2xl p-4">
            <div class="text-xs font-bold text-stone-500">Entradas (${activeUserName})</div>
            <div class="text-lg sm:text-xl font-extrabold text-stone-900 mt-1 whitespace-nowrap tabular-nums">${this.formatBRL(fullSummary.totalIncome)}</div>
          </div>
          <div class="oli-card rounded-2xl p-4">
            <div class="text-xs font-bold text-stone-500">Saídas Totais (${activeUserName})</div>
            <div class="text-lg sm:text-xl font-extrabold text-stone-900 mt-1 whitespace-nowrap tabular-nums">${this.formatBRL(fullSummary.totalActualExpenses)}</div>
            <div class="text-[11px] text-stone-500 mt-1">Meta de ${activeUserName}: <span class="whitespace-nowrap tabular-nums font-semibold">${this.formatBRL(fullSummary.totalPlannedExpenses)}</span></div>
          </div>
          <div class="oli-card rounded-2xl p-4">
            <div class="text-xs font-bold text-stone-500">Individuais (${activeUserName})</div>
            <div class="text-lg sm:text-xl font-extrabold text-stone-900 mt-1 whitespace-nowrap tabular-nums">${this.formatBRL(fullSummary.individualTotalActual)}</div>
            <div class="text-[11px] text-stone-500 mt-1">Meta individual: <span class="whitespace-nowrap tabular-nums font-semibold">${this.formatBRL(fullSummary.individualTotalPlanned)}</span></div>
          </div>
        `;
      } else {
        diagKpis.innerHTML = `
          <div class="oli-card rounded-2xl p-4">
            <div class="text-xs font-bold text-stone-500">Receita Total da Casa</div>
            <div class="text-lg sm:text-xl font-extrabold text-stone-900 mt-1 whitespace-nowrap tabular-nums">${this.formatBRL(fullSummary.incomeBruno + fullSummary.incomeNubia)}</div>
            <div class="text-[11px] text-stone-500 mt-1 flex flex-wrap gap-x-2"><span>Bruno: <strong class="whitespace-nowrap tabular-nums">${this.formatBRL(fullSummary.incomeBruno)}</strong></span><span>• Núbia: <strong class="whitespace-nowrap tabular-nums">${this.formatBRL(fullSummary.incomeNubia)}</strong></span></div>
          </div>
          <div class="oli-card rounded-2xl p-4">
            <div class="text-xs font-bold text-stone-500">Gastos Coletivos (Realizado / Meta)</div>
            <div class="text-lg sm:text-xl font-extrabold text-stone-900 mt-1 whitespace-nowrap tabular-nums">${this.formatBRL(fullSummary.collectiveActual)}</div>
            <div class="text-[11px] text-stone-500 mt-1">Meta Coletiva: <span class="whitespace-nowrap tabular-nums font-semibold">${this.formatBRL(fullSummary.collectivePlanned)}</span></div>
          </div>
          <div class="oli-card rounded-2xl p-4">
            <div class="text-xs font-bold text-stone-500">Gastos Individuais Somados</div>
            <div class="text-lg sm:text-xl font-extrabold text-stone-900 mt-1 whitespace-nowrap tabular-nums">${this.formatBRL(fullSummary.individualBrunoActual + fullSummary.individualNubiaActual)}</div>
            <div class="text-[11px] text-stone-500 mt-1">Meta Individual: <span class="whitespace-nowrap tabular-nums font-semibold">${this.formatBRL(fullSummary.individualTotalPlanned)}</span></div>
          </div>
        `;
      }
    }

    if (this.currentTab === "diagnostics" || document.getElementById("diag-chart-annual-categories")) {
      this.renderStatementExpensesPaceChart("diag", monthYear);
      this.renderDashboardCharts(monthYear);
      this.renderAnnualCategoriesEvolutionChart(monthYear);
      this.renderDiagnosticsChart(monthYear);
    }
  },

  setAnnualCategoryChartMode(mode) {
    this.annualCategoryChartMode = mode === "stacked" ? "stacked" : "line";
    this.renderAnnualCategoriesEvolutionChart(this.state.settings.activeMonth);
  },

  toggleAnnualCategoryFilter(catId) {
    if (!catId) return;
    if (!Array.isArray(this.selectedAnnualCategoryIds)) {
      this.selectedAnnualCategoryIds = [];
    }
    if (this.selectedAnnualCategoryIds.includes(catId)) {
      this.selectedAnnualCategoryIds = this.selectedAnnualCategoryIds.filter(id => id !== catId);
    } else {
      this.selectedAnnualCategoryIds = [...this.selectedAnnualCategoryIds, catId];
    }
    this.renderAnnualCategoriesEvolutionChart(this.state.settings.activeMonth);
  },

  resetAnnualCategoryFilter() {
    this.selectedAnnualCategoryIds = [];
    this.renderAnnualCategoriesEvolutionChart(this.state.settings.activeMonth);
  },

  renderAnnualCategoriesEvolutionChart(monthYear) {
    if (!window.Chart) return;
    const canvas = document.getElementById("diag-chart-annual-categories");
    if (!canvas) return;

    if (this.charts.annualCategories) {
      this.charts.annualCategories.destroy();
    }

    const activeMonthYear = monthYear || this.state.settings.activeMonth || "2026-11";
    const [activeYearStr, activeMonthStr] = activeMonthYear.split("-");
    const activeYear = parseInt(activeYearStr, 10) || 2026;
    const activeMonthIdx = (parseInt(activeMonthStr, 10) || 1) - 1;
    const monthNamesShort = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
    const yearPrefix = `${activeYear}-`;

    const yearBadge = document.getElementById("diag-annual-cat-year-badge");
    if (yearBadge) {
      yearBadge.textContent = String(activeYear);
    }

    const mode = this.annualCategoryChartMode === "stacked" ? "stacked" : "line";
    const toggleContainer = document.getElementById("diag-annual-cat-mode-toggle");
    if (toggleContainer) {
      toggleContainer.querySelectorAll("button[data-mode]").forEach(btn => {
        const isActive = btn.getAttribute("data-mode") === mode;
        btn.className = `px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
          isActive ? "bg-white text-stone-900 shadow-2xs" : "text-stone-500 hover:text-stone-900"
        }`;
      });
    }

    // Filtra despesas do ano respeitando o filtro de usuário ativo e ignorando transferências internas/pagamentos de fatura
    const userFilter = this.activeUserFilter;
    const yearExpenseTxs = (this.state.transactions || []).filter(tx => {
      if (!tx || typeof tx.competenceMonth !== "string" || !tx.competenceMonth.startsWith(yearPrefix)) return false;
      if (tx.type !== "EXPENSE" || this.isInternalOrInvoiceTransfer(tx)) return false;
      if ((Number(tx.amount) || 0) <= 0) return false;
      if (userFilter === "bruno") {
        return tx.paidByUserId === "bruno" || tx.ownership === "INDIVIDUAL_BRUNO";
      }
      if (userFilter === "nubia") {
        return tx.paidByUserId === "nubia" || tx.ownership === "INDIVIDUAL_NUBIA";
      }
      return true;
    });

    const catMap = new Map();
    const allCategoriesMonthTotals = new Array(12).fill(0);

    yearExpenseTxs.forEach(tx => {
      const mNum = parseInt(tx.competenceMonth.slice(5, 7), 10);
      if (!mNum || mNum < 1 || mNum > 12) return;
      const mIdx = mNum - 1;
      const amt = Number(tx.amount) || 0;

      const sub = this.getSubcategory(tx.subcategoryId);
      let cat = this.getCategory(sub.categoryId);
      if (cat && cat.type === "TRANSFER") return;
      if (cat && cat.type === "INCOME") {
        cat = this.getCategory("cat_outros");
      }
      const catId = (cat && cat.id) || "cat_outros";
      const fullName = (cat && cat.name) || "Outros";
      const shortName = fullName.split("&")[0].split(",")[0].trim();

      if (!catMap.has(catId)) {
        catMap.set(catId, {
          id: catId,
          name: fullName,
          shortName,
          rawColor: (cat && cat.color) || "",
          monthly: new Array(12).fill(0),
          annualTotal: 0
        });
      }
      const entry = catMap.get(catId);
      entry.monthly[mIdx] += amt;
      entry.annualTotal += amt;
      allCategoriesMonthTotals[mIdx] += amt;
    });

    const sortedCats = Array.from(catMap.values())
      .filter(c => c.annualTotal > 0)
      .sort((a, b) => b.annualTotal - a.annualTotal);

    // Garante cores distintas entre todas as categorias visíveis no gráfico
    const fallbackPalette = [
      "#65a30d", "#eab308", "#0d9488", "#ef4444", "#9333ea", "#f97316",
      "#0284c7", "#ec4899", "#4f46e5", "#b45309", "#64748b", "#be123c", "#059669"
    ];
    const usedColors = new Set();
    sortedCats.forEach((cat, idx) => {
      const normalizedRaw = String(cat.rawColor || "").trim().toLowerCase();
      if (normalizedRaw && !usedColors.has(normalizedRaw)) {
        cat.displayColor = cat.rawColor;
        usedColors.add(normalizedRaw);
      } else {
        const nextColor = fallbackPalette.find(c => !usedColors.has(c.toLowerCase())) || fallbackPalette[idx % fallbackPalette.length];
        cat.displayColor = nextColor;
        usedColors.add(nextColor.toLowerCase());
      }
    });

    const validIds = new Set(sortedCats.map(c => c.id));
    if (Array.isArray(this.selectedAnnualCategoryIds) && this.selectedAnnualCategoryIds.length > 0) {
      this.selectedAnnualCategoryIds = this.selectedAnnualCategoryIds.filter(id => validIds.has(id));
    } else {
      this.selectedAnnualCategoryIds = [];
    }

    const selectedSet = new Set(this.selectedAnnualCategoryIds);
    const isFiltering = selectedSet.size > 0;
    const visibleCats = isFiltering ? sortedCats.filter(c => selectedSet.has(c.id)) : sortedCats;

    const visibleMonthTotals = new Array(12).fill(0);
    let visibleAnnualTotal = 0;
    visibleCats.forEach(cat => {
      visibleAnnualTotal += cat.annualTotal;
      for (let i = 0; i < 12; i++) {
        visibleMonthTotals[i] += cat.monthly[i];
      }
    });
    const activeMonthsCount = visibleMonthTotals.filter(v => v > 0.009).length;
    const avgPerActiveMonth = activeMonthsCount > 0 ? visibleAnnualTotal / activeMonthsCount : 0;

    const summaryEl = document.getElementById("diag-annual-cat-summary-badges");
    if (summaryEl) {
      summaryEl.innerHTML = `
        <span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-stone-100 text-stone-800 border border-stone-200/80 font-bold whitespace-nowrap tabular-nums">
          Acumulado ${activeYear}: ${this.formatBRL(visibleAnnualTotal)}
        </span>
        ${
          activeMonthsCount > 0
            ? `<span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-lime-50 text-lime-900 border border-lime-200 font-bold whitespace-nowrap tabular-nums" title="Média mensal considerando os ${activeMonthsCount} meses com despesas registradas em ${activeYear}">
                Média (${activeMonthsCount}m): ${this.formatBRL(avgPerActiveMonth)}
              </span>`
            : ""
        }
      `;
    }

    const pillsEl = document.getElementById("diag-annual-cat-pills");
    if (pillsEl) {
      if (sortedCats.length === 0) {
        pillsEl.innerHTML = `<span class="text-xs text-stone-400 font-semibold">Nenhuma despesa registrada em ${activeYear} para este filtro.</span>`;
      } else {
        const allBtnHTML = `
          <button
            type="button"
            onclick="App.resetAnnualCategoryFilter()"
            class="px-2.5 py-1 rounded-full text-[11px] font-extrabold transition cursor-pointer ${
              !isFiltering
                ? "bg-stone-900 text-white shadow-2xs"
                : "bg-stone-100 hover:bg-stone-200 text-stone-600"
            }"
            title="Mostrar todas as categorias de despesa"
          >
            Todas (${sortedCats.length})
          </button>
        `;
        const catPillsHTML = sortedCats
          .map(cat => {
            const isSelected = !isFiltering || selectedSet.has(cat.id);
            const isExplicit = isFiltering && selectedSet.has(cat.id);
            return `
              <button
                type="button"
                onclick="App.toggleAnnualCategoryFilter('${cat.id}')"
                class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] transition cursor-pointer ${
                  isExplicit
                    ? "bg-stone-900 text-white border-stone-900 font-extrabold shadow-2xs"
                    : isSelected
                    ? "bg-white hover:bg-stone-50 text-stone-800 border-stone-200/90 font-bold"
                    : "bg-stone-50/70 hover:bg-stone-100 text-stone-400 border-stone-200/60 font-semibold opacity-65"
                }"
                title="Clique para filtrar/comparar ${this.escapeHTML(cat.name)} (${this.formatBRL(cat.annualTotal)} em ${activeYear})"
              >
                <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background-color:${cat.displayColor}"></span>
                <span class="truncate max-w-[130px]">${this.escapeHTML(cat.shortName)}</span>
                <span class="${isExplicit ? "text-stone-300" : "text-stone-500"} tabular-nums">${this.formatBRL(cat.annualTotal)}</span>
              </button>
            `;
          })
          .join("");
        pillsEl.innerHTML = allBtnHTML + catPillsHTML;
      }
    }

    const isStacked = mode === "stacked";
    const singleFocus = visibleCats.length === 1;
    const datasets = visibleCats.map(cat => {
      const dataPoints = cat.monthly.map(v => Number(v.toFixed(2)));
      if (isStacked) {
        return {
          label: cat.shortName,
          data: dataPoints,
          backgroundColor: cat.displayColor,
          borderRadius: 3,
          borderWidth: 0,
          barPercentage: 0.76,
          categoryPercentage: 0.78
        };
      }
      return {
        label: cat.shortName,
        data: dataPoints,
        borderColor: cat.displayColor,
        backgroundColor: `${cat.displayColor}20`,
        borderWidth: visibleCats.length <= 3 ? 3 : 2.2,
        pointRadius: (ctx) => (ctx.dataIndex === activeMonthIdx ? 5 : 3),
        pointHoverRadius: 6,
        pointBackgroundColor: cat.displayColor,
        pointBorderColor: "#ffffff",
        pointBorderWidth: 1.5,
        tension: 0.28,
        fill: singleFocus
      };
    });

    this.charts.annualCategories = new Chart(canvas, {
      type: isStacked ? "bar" : "line",
      data: {
        labels: monthNamesShort,
        datasets
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        interaction: {
          mode: "index",
          intersect: false
        },
        plugins: {
          legend: {
            display: false
          },
          tooltip: {
            backgroundColor: "#1c1917",
            titleColor: "#ffffff",
            bodyColor: "#f5f5f4",
            padding: 10,
            cornerRadius: 10,
            itemSort: (a, b) => (Number(b.raw) || 0) - (Number(a.raw) || 0),
            filter: (item) => (Number(item.raw) || 0) > 0 || visibleCats.length === 1,
            callbacks: {
              title: (items) => {
                if (!items.length) return "";
                const mIdx = items[0].dataIndex;
                const isCurrent = mIdx === activeMonthIdx ? " (Mês Selecionado)" : "";
                return `${monthNamesShort[mIdx]} ${activeYear}${isCurrent}`;
              },
              label: (context) => {
                const val = Number(context.raw) || 0;
                const monthDenom = isFiltering
                  ? (visibleMonthTotals[context.dataIndex] || 0)
                  : (allCategoriesMonthTotals[context.dataIndex] || 0);
                const pct = monthDenom > 0 ? ` (${((val / monthDenom) * 100).toFixed(1)}%)` : "";
                return ` ${context.dataset.label}: ${this.formatBRL(val)}${pct}`;
              },
              afterBody: (items) => {
                if (!items || !items.length || visibleCats.length <= 1) return "";
                const mIdx = items[0].dataIndex;
                const sumVisible = visibleMonthTotals[mIdx] || 0;
                const labelPrefix = isFiltering ? "Subtotal filtrado" : "Total do mês";
                return `\n ${labelPrefix}: ${this.formatBRL(sumVisible)}`;
              }
            }
          }
        },
        scales: {
          x: {
            stacked: isStacked,
            grid: { display: false },
            ticks: {
              color: (ctx) => (ctx.index === activeMonthIdx ? "#15803d" : "#64748b"),
              font: (ctx) => ({
                size: 11,
                weight: ctx.index === activeMonthIdx ? "bold" : "normal"
              })
            }
          },
          y: {
            stacked: isStacked,
            beginAtZero: true,
            grid: { color: "#f1f5f9" },
            ticks: {
              color: "#64748b",
              font: { size: 10 },
              callback: (val) => {
                const n = Number(val) || 0;
                if (Math.abs(n) >= 1000) return `R$ ${(n / 1000).toFixed(1).replace(/\.0$/, "")}k`;
                return `R$ ${n}`;
              }
            }
          }
        }
      }
    });
  },

  renderDiagnosticsChart(monthYear) {
    if (!window.Chart) return;

    const userFilter = this.activeUserFilter;
    const summary = this.calculateMonthSummary(monthYear, userFilter);
    const monthTxs = summary.filteredTxs.filter(t => t.type === "EXPENSE");
    const allowedAccIds = new Set(this.getAccountsForActiveUser().map(a => a.id));
    const monthProjs = this.state.projections.filter(p => {
      if (p.monthYear !== monthYear) return false;
      if (userFilter === "ALL") return true;
      return allowedAccIds.has(p.accountId) ||
        (userFilter === "bruno" && p.ownership === "INDIVIDUAL_BRUNO") ||
        (userFilter === "nubia" && p.ownership === "INDIVIDUAL_NUBIA");
    });

    const expenseCategories = this.state.categories.filter(c => c.type === "EXPENSE");
    const labels = [];
    const actualData = [];
    const plannedData = [];

    for (const cat of expenseCategories) {
      const subIds = this.state.subcategories.filter(s => s.categoryId === cat.id).map(s => s.id);
      const catActual = monthTxs
        .filter(t => subIds.includes(t.subcategoryId))
        .reduce((s, t) => s + Number(t.amount), 0);
      const catPlanned = monthProjs
        .filter(p => subIds.includes(p.subcategoryId))
        .reduce((s, p) => s + Number(p.plannedAmount), 0);

      if (catActual > 0 || catPlanned > 0) {
        labels.push(cat.name.split("&")[0].trim());
        actualData.push(Number(catActual.toFixed(2)));
        plannedData.push(Number(catPlanned.toFixed(2)));
      }
    }

    const ctxBar = document.getElementById("chart-previsto-realizado");
    if (ctxBar) {
      if (this.charts.bar) this.charts.bar.destroy();
      this.charts.bar = new Chart(ctxBar, {
        type: "bar",
        data: {
          labels,
          datasets: [
            {
              label: "Previsto (Meta)",
              data: plannedData,
              backgroundColor: "#e2e8d8",
              borderColor: "#94a37e",
              borderWidth: 1,
              borderRadius: 6
            },
            {
              label: "Realizado",
              data: actualData,
              backgroundColor: "#4d7c0f",
              borderColor: "#3f6212",
              borderWidth: 1,
              borderRadius: 6
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: false,
          plugins: {
            legend: { labels: { color: "#334155", font: { size: 11, weight: "600" } } }
          },
          scales: {
            x: { ticks: { color: "#64748b", font: { size: 11 } }, grid: { display: false } },
            y: { ticks: { color: "#64748b", font: { size: 11 } }, grid: { color: "#f1f5f9" } }
          }
        }
      });
    }
    if (!this._batchRenderingTab) {
      this.refreshLucideIcons(document.getElementById("tab-diagnostics"));
    }
  },

  // ==========================================================================
  // ESTRUTURA DE METAS & GASTOS EM ÁRVORE [+]:
  // 1) CONTA CORRENTE (CARTÕES + CONTAS DÉBITO)
  // 2) CARTÕES DE CRÉDITO SEPARADOS POR CARTÃO E CATEGORIA (COM ARQUIVAMENTO AUTOMÁTICO)
  // ==========================================================================
  getCardMetaInfo(monthYear, cardAccountId) {
    const monthProjs = this.state.projections.filter(
      p => p.monthYear === monthYear && p.accountId === cardAccountId
    );
    const categoriesSum = monthProjs.reduce((s, p) => s + Number(p.plannedAmount || 0), 0);
    const customMap = (this.state.settings && this.state.settings.cardCustomMeta) || {};
    const key = `${monthYear}__${cardAccountId}`;
    const customVal = customMap[key];
    const isArbitrated = typeof customVal === "number" && customVal > 0;
    return {
      categoriesSum,
      customVal: isArbitrated ? customVal : null,
      effectiveMeta: isArbitrated ? customVal : categoriesSum,
      isArbitrated
    };
  },

  promptCardCustomMeta(cardAccountId) {
    const monthYear = this.state.settings.activeMonth;
    const acc = this.getAccount(cardAccountId);
    const info = this.getCardMetaInfo(monthYear, cardAccountId);
    const currentInput = info.isArbitrated ? String(info.customVal) : "";
    const msg =
      `Meta da fatura "${acc.name}" (${this.getMonthLabel(monthYear)}):\n\n` +
      `• Soma automática das categorias do cartão: ${this.formatBRL(info.categoriesSum)}\n\n` +
      `Digite um valor se quiser arbitrar um teto manual (ex: 10000), ou deixe em branco / 0 para usar a soma automática das categorias:`;

    const raw = prompt(msg, currentInput);
    if (raw === null) return;

    if (!this.state.settings.cardCustomMeta) {
      this.state.settings.cardCustomMeta = {};
    }
    const key = `${monthYear}__${cardAccountId}`;
    const cleaned = raw.replace(",", ".").trim();
    const val = parseFloat(cleaned);

    if (!cleaned || isNaN(val) || val <= 0) {
      delete this.state.settings.cardCustomMeta[key];
      this.saveState(true);
      this.renderAll();
      this.showToast(`🫒 Meta de "${acc.name}" voltou para a soma automática (${this.formatBRL(info.categoriesSum)})!`, "info");
    } else {
      this.state.settings.cardCustomMeta[key] = val;
      this.saveState(true);
      this.renderAll();
      this.showToast(`🫒 Meta de "${acc.name}" arbitrada em ${this.formatBRL(val)}!`, "success");
    }
  },

  resetCardCustomMeta(cardAccountId) {
    const monthYear = this.state.settings.activeMonth;
    const acc = this.getAccount(cardAccountId);
    if (this.state.settings && this.state.settings.cardCustomMeta) {
      delete this.state.settings.cardCustomMeta[`${monthYear}__${cardAccountId}`];
    }
    this.saveState(true);
    this.renderAll();
    const info = this.getCardMetaInfo(monthYear, cardAccountId);
    this.showToast(`🫒 Meta de "${acc.name}" usando soma automática (${this.formatBRL(info.categoriesSum)})!`, "info");
  },

  toggleTreeRow(treeKey) {
    this.expandedTreeKeys[treeKey] = !this.expandedTreeKeys[treeKey];
    this.renderAll();
  },

  toggleTreeTxDesc(txId) {
    this.expandedTreeDescIds[txId] = !this.expandedTreeDescIds[txId];
    this.renderAll();
  },

  toggleAllTreeFullText() {
    this.showAllTreeFullText = !this.showAllTreeFullText;
    this.renderAll();
  },

  setBudgetGroupMode(mode) {
    this.budgetGroupMode = mode === "SUBCATEGORY" ? "SUBCATEGORY" : "MACRO";
    this.renderAll();
  },

  getBudgetScopeAccountIds(accountId) {
    if (accountId && accountId !== "ALL_ACCOUNTS" && accountId !== "ALL_INCOME") {
      return new Set([accountId]);
    }
    return new Set(this.getAccountsForActiveUser().map(a => a.id));
  },

  resolveTargetAccountForBudgetAction(accountId, subcategoryId = null) {
    if (accountId && accountId !== "ALL_ACCOUNTS" && accountId !== "ALL_INCOME") {
      return this.getAccount(accountId);
    }
    const userAccs = this.getAccountsForActiveUser();
    if (subcategoryId) {
      const sub = this.getSubcategory(subcategoryId);
      const defAcc = userAccs.find(a => a.id === sub.defaultAccountId);
      if (defAcc) return defAcc;
    }
    return userAccs.find(a => a.type === "CHECKING") || userAccs[0] || this.getAccount("cc_bruno");
  },

  expandAllTrees(expand = true, accountPrefix = null) {
    const monthYear = this.state.settings.activeMonth;
    const isMacro = this.budgetGroupMode === "MACRO";
    const targets = accountPrefix
      ? [accountPrefix]
      : ["ALL_ACCOUNTS", ...this.state.accounts.map(a => a.id)];

    targets.forEach(accKey => {
      const scopeIds = this.getBudgetScopeAccountIds(accKey);
      if (isMacro) {
        this.state.categories.forEach(cat => {
          if (cat.type !== "EXPENSE") return;
          const key = `${accKey}__macro__${cat.id}`;
          if (expand) {
            const subIds = new Set(this.state.subcategories.filter(s => s.categoryId === cat.id).map(s => s.id));
            const hasTx = this.state.transactions.some(
              t => t.competenceMonth === monthYear && t.type === "EXPENSE" && scopeIds.has(t.accountId) && subIds.has(t.subcategoryId)
            );
            if (hasTx) this.expandedTreeKeys[key] = true;
          } else {
            delete this.expandedTreeKeys[key];
          }
        });
      } else {
        this.state.subcategories.forEach(sub => {
          const key = `${accKey}__${sub.id}`;
          if (expand) {
            const hasTx = this.state.transactions.some(
              t => t.competenceMonth === monthYear && t.type === "EXPENSE" && scopeIds.has(t.accountId) && t.subcategoryId === sub.id
            );
            if (hasTx) this.expandedTreeKeys[key] = true;
          } else {
            delete this.expandedTreeKeys[key];
          }
        });
      }
    });
    this.renderAll();
  },

  getPreviousMonth(monthYear) {
    if (!monthYear) return "";
    const [y, m] = monthYear.split("-").map(Number);
    const d = new Date(y, m - 2, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  },

  isCategoryExplicitlyActive(monthYear, categoryId, subcategoryId) {
    if (!this.state || !this.state.settings) return false;
    const activeCats = this.state.settings.activeCategoryIdsByMonth && this.state.settings.activeCategoryIdsByMonth[monthYear];
    if (activeCats && activeCats.includes(categoryId)) return true;
    const activeSubs = this.state.settings.activeSubcategoryIdsByMonth && this.state.settings.activeSubcategoryIdsByMonth[monthYear];
    if (activeSubs && activeSubs.includes(subcategoryId)) return true;
    return false;
  },

  importCategoriesFromPreviousMonth() {
    this.openImportCategoriesModal();
  },

  getPreviousMonthCandidates() {
    const currentMonth = this.state.settings.activeMonth;
    const prevMonth = this.getPreviousMonth(currentMonth);

    const prevTxs = (this.state.transactions || []).filter(t => t.competenceMonth === prevMonth);
    const prevProjs = (this.state.projections || []).filter(p => p.monthYear === prevMonth);

    const subIds = new Set();
    const macroIds = new Set();

    prevTxs.forEach(t => {
      if (t.subcategoryId) {
        subIds.add(t.subcategoryId);
        const sub = this.getSubcategory(t.subcategoryId);
        if (sub && sub.categoryId) macroIds.add(sub.categoryId);
      }
    });

    prevProjs.forEach(p => {
      if (p.subcategoryId) {
        subIds.add(p.subcategoryId);
        const sub = this.getSubcategory(p.subcategoryId);
        if (sub && sub.categoryId) macroIds.add(sub.categoryId);
      }
    });

    const prevSavedMacro = (this.state.settings.activeCategoryIdsByMonth && this.state.settings.activeCategoryIdsByMonth[prevMonth]) || [];
    const prevSavedSub = (this.state.settings.activeSubcategoryIdsByMonth && this.state.settings.activeSubcategoryIdsByMonth[prevMonth]) || [];
    prevSavedMacro.forEach(id => macroIds.add(id));
    prevSavedSub.forEach(id => subIds.add(id));

    // Se o mês anterior não tiver nada registrado, oferece todas as cadastradas no sistema
    if (subIds.size === 0) {
      (this.state.subcategories || []).forEach(s => {
        subIds.add(s.id);
        macroIds.add(s.categoryId);
      });
    }

    const groups = [];
    (this.state.categories || []).forEach(cat => {
      if (cat.type === "TRANSFER" || cat.id === "cat_transferencia" || cat.id === "cat_pagamento_fatura") return;
      const childSubs = (this.state.subcategories || []).filter(s => s.categoryId === cat.id && subIds.has(s.id));
      if (childSubs.length === 0) return;

      const subsData = childSubs.map(sub => {
        const txs = prevTxs.filter(t => t.subcategoryId === sub.id);
        const proj = prevProjs.find(p => p.subcategoryId === sub.id);
        const alreadyActive = this.isCategoryExplicitlyActive(currentMonth, cat.id, sub.id) ||
          (this.state.transactions || []).some(t => t.competenceMonth === currentMonth && t.subcategoryId === sub.id) ||
          (this.state.projections || []).some(p => p.monthYear === currentMonth && p.subcategoryId === sub.id);

        return {
          sub,
          txCount: txs.length,
          txTotal: txs.reduce((sum, t) => sum + Number(t.amount || 0), 0),
          prevMeta: proj ? Number(proj.meta || 0) : Number(sub.defaultMeta || 0),
          alreadyActive
        };
      });

      groups.push({
        cat,
        subs: subsData
      });
    });

    return {
      currentMonth,
      prevMonth,
      currentMonthLabel: this.getMonthLabel(currentMonth),
      prevMonthLabel: this.getMonthLabel(prevMonth),
      groups
    };
  },

  openImportCategoriesModal() {
    const data = this.getPreviousMonthCandidates();
    const modal = document.getElementById("modal-import-categories");
    if (!modal) return;

    this.importCategoriesData = data;
    this.importCategoriesSelection = new Set();

    // Por padrão seleciona todas as subcategorias candidatas
    data.groups.forEach(g => {
      g.subs.forEach(item => {
        this.importCategoriesSelection.add(item.sub.id);
      });
    });

    const titleEl = document.getElementById("import-cat-modal-title");
    const subEl = document.getElementById("import-cat-modal-subtitle");
    if (titleEl) {
      titleEl.innerHTML = `<i data-lucide="copy-plus" class="w-4 h-4 text-lime-700 shrink-0"></i><span>Trazer Categorias de ${data.prevMonthLabel}</span>`;
    }
    if (subEl) {
      subEl.textContent = "";
    }

    const filterInput = document.getElementById("import-cat-filter-input");
    if (filterInput) filterInput.value = "";

    this.renderImportCategoriesList("");
    this.updateImportCategoriesModalUI();

    modal.classList.remove("hidden");
    setTimeout(() => {
      if (filterInput) filterInput.focus();
      this.refreshLucideIcons(modal);
    }, 50);
  },

  closeImportCategoriesModal() {
    const modal = document.getElementById("modal-import-categories");
    if (modal) modal.classList.add("hidden");
  },

  renderImportCategoriesList(filterQuery = "") {
    const container = document.getElementById("import-cat-list");
    if (!container || !this.importCategoriesData) return;

    const clean = (filterQuery || "").trim().toLowerCase();
    const groups = this.importCategoriesData.groups;

    let totalVisible = 0;
    const html = groups.map(g => {
      const cat = g.cat;
      const filteredSubs = g.subs.filter(item => {
        if (!clean) return true;
        const subName = (item.sub.name || "").toLowerCase();
        const catName = (cat.name || "").toLowerCase();
        return subName.includes(clean) || catName.includes(clean);
      });

      if (filteredSubs.length === 0) return "";
      totalVisible += filteredSubs.length;

      const allCheckedInGroup = filteredSubs.every(item => this.importCategoriesSelection.has(item.sub.id));

      const subsHTML = filteredSubs.map(item => {
        const sub = item.sub;
        const isChecked = this.importCategoriesSelection.has(sub.id);
        const metaStr = item.prevMeta > 0 ? `Meta ${this.formatBRL(item.prevMeta)}` : "";
        const txStr = item.txCount > 0 ? `${item.txCount} lanç. (${this.formatBRL(Math.abs(item.txTotal))})` : "Sem lançamentos";
        const details = [txStr, metaStr].filter(Boolean).join(" • ");

        return `
          <label class="flex items-center justify-between gap-2.5 p-2 rounded-xl border transition cursor-pointer hover:bg-stone-50/90 ${
            isChecked ? "bg-lime-50/50 border-lime-300" : "bg-white border-stone-200/70"
          }">
            <div class="flex items-center gap-2.5 min-w-0 flex-1">
              <input
                type="checkbox"
                data-import-sub="${sub.id}"
                ${isChecked ? "checked" : ""}
                onchange="App.toggleSingleImportCategory('${sub.id}', this.checked)"
                class="w-4 h-4 rounded border-stone-300 text-lime-700 cursor-pointer shrink-0"
              />
              <div class="min-w-0 flex-1">
                <div class="flex items-center gap-1.5 flex-wrap">
                  <span class="text-xs font-bold text-stone-800 truncate">${this.escapeHTML(sub.name)}</span>
                  ${item.alreadyActive ? `<span class="px-1.5 py-0.2 rounded bg-stone-100 text-stone-500 text-[10px] font-semibold shrink-0">Já ativa no mês</span>` : ""}
                </div>
                <div class="text-[10px] text-stone-400 mt-0.5 truncate">${this.escapeHTML(details)}</div>
              </div>
            </div>
            <div class="shrink-0 flex items-center gap-1">
              ${this.getOwnershipBadge(sub.defaultOwnership)}
            </div>
          </label>
        `;
      }).join("");

      return `
        <div class="rounded-2xl border border-stone-200 bg-white overflow-hidden shadow-2xs">
          <div class="px-3 py-2 bg-stone-50 border-b border-stone-200/80 flex items-center justify-between gap-2">
            <label class="flex items-center gap-2 cursor-pointer min-w-0 flex-1">
              <input
                type="checkbox"
                data-import-macro="${cat.id}"
                ${allCheckedInGroup ? "checked" : ""}
                class="w-3.5 h-3.5 rounded border-stone-300 text-lime-700 cursor-pointer shrink-0"
                onchange="App.toggleMacroGroupImportCategories('${cat.id}', this.checked)"
              />
              <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${cat.color || '#84cc16'}"></span>
              <span class="text-xs font-extrabold text-stone-800 uppercase tracking-wide truncate">${this.escapeHTML(cat.name)}</span>
              <span class="text-[10px] text-stone-400 font-normal">(${cat.type === "INCOME" ? "Receita" : "Despesa"})</span>
            </label>
            <span class="text-[10px] font-bold text-stone-400 shrink-0">${filteredSubs.length} sub</span>
          </div>
          <div class="p-2 space-y-1.5">
            ${subsHTML}
          </div>
        </div>
      `;
    }).join("");

    if (totalVisible === 0) {
      container.innerHTML = `
        <div class="py-8 text-center text-xs text-stone-400 space-y-1">
          <div>Nenhuma categoria encontrada para "<strong>${this.escapeHTML(clean)}</strong>".</div>
        </div>
      `;
    } else {
      container.innerHTML = html;
    }
  },

  filterImportCategoriesModal(query) {
    this.renderImportCategoriesList(query);
  },

  toggleAllImportCategories(selectAll) {
    if (!this.importCategoriesData) return;
    if (selectAll) {
      this.importCategoriesData.groups.forEach(g => {
        g.subs.forEach(item => this.importCategoriesSelection.add(item.sub.id));
      });
    } else {
      this.importCategoriesSelection.clear();
    }
    const filterInput = document.getElementById("import-cat-filter-input");
    this.renderImportCategoriesList(filterInput ? filterInput.value : "");
    this.updateImportCategoriesModalUI();
  },

  toggleMacroGroupImportCategories(catId, select) {
    if (!this.importCategoriesData) return;
    const group = this.importCategoriesData.groups.find(g => g.cat.id === catId);
    if (!group) return;

    group.subs.forEach(item => {
      if (select) this.importCategoriesSelection.add(item.sub.id);
      else this.importCategoriesSelection.delete(item.sub.id);
    });

    const filterInput = document.getElementById("import-cat-filter-input");
    this.renderImportCategoriesList(filterInput ? filterInput.value : "");
    this.updateImportCategoriesModalUI();
  },

  toggleSingleImportCategory(subId, isChecked) {
    if (isChecked) this.importCategoriesSelection.add(subId);
    else this.importCategoriesSelection.delete(subId);

    // Atualiza checkbox mestre da macro
    const sub = this.getSubcategory(subId);
    if (sub && sub.categoryId) {
      const macroCheckbox = document.querySelector(`input[data-import-macro="${sub.categoryId}"]`);
      if (macroCheckbox && this.importCategoriesData) {
        const group = this.importCategoriesData.groups.find(g => g.cat.id === sub.categoryId);
        if (group) {
          const all = group.subs.every(item => this.importCategoriesSelection.has(item.sub.id));
          macroCheckbox.checked = all;
        }
      }
    }

    this.updateImportCategoriesModalUI();
  },

  updateImportCategoriesModalUI() {
    const count = this.importCategoriesSelection.size;
    const countBadge = document.getElementById("import-cat-selected-count");
    if (countBadge) {
      countBadge.textContent = `${count} ${count === 1 ? "selecionada" : "selecionadas"}`;
    }

    const confirmLabel = document.getElementById("import-cat-confirm-label");
    if (confirmLabel) {
      confirmLabel.textContent = `Confirmar e Trazer (${count})`;
    }
  },

  confirmImportCategoriesFromPreviousMonth() {
    const currentMonth = this.state.settings.activeMonth;
    const prevMonth = this.getPreviousMonth(currentMonth);
    const copyMetas = document.getElementById("import-cat-copy-metas")?.checked ?? false;

    const selectedSubIds = Array.from(this.importCategoriesSelection || []);
    if (selectedSubIds.length === 0) {
      this.showToast("Selecione pelo menos uma categoria para trazer.", "warning");
      return;
    }

    if (!this.state.settings.activeCategoryIdsByMonth) {
      this.state.settings.activeCategoryIdsByMonth = {};
    }
    if (!this.state.settings.activeSubcategoryIdsByMonth) {
      this.state.settings.activeSubcategoryIdsByMonth = {};
    }

    const currentMacro = new Set(this.state.settings.activeCategoryIdsByMonth[currentMonth] || []);
    const currentSub = new Set(this.state.settings.activeSubcategoryIdsByMonth[currentMonth] || []);

    const prevProjs = (this.state.projections || []).filter(p => p.monthYear === prevMonth);

    selectedSubIds.forEach(subId => {
      currentSub.add(subId);
      const sub = this.getSubcategory(subId);
      if (sub && sub.categoryId) {
        currentMacro.add(sub.categoryId);
      }

      if (copyMetas) {
        const existingProj = (this.state.projections || []).find(
          p => p.monthYear === currentMonth && p.subcategoryId === subId
        );
        const prevProj = prevProjs.find(p => p.subcategoryId === subId);
        const metaValue = prevProj ? Number(prevProj.meta || 0) : (sub ? Number(sub.defaultMeta || 0) : 0);

        if (existingProj) {
          existingProj.meta = metaValue;
        } else if (metaValue > 0) {
          const defaultAcc = (sub && sub.defaultAccountId) ? sub.defaultAccountId : "cc_bruno";
          this.state.projections.push({
            id: "proj_" + Date.now() + "_" + Math.random().toString(36).substring(2, 6),
            title: sub ? sub.name : "Meta",
            subcategoryId: subId,
            accountId: defaultAcc,
            meta: metaValue,
            monthYear: currentMonth
          });
        }
      }
    });

    this.state.settings.activeCategoryIdsByMonth[currentMonth] = Array.from(currentMacro);
    this.state.settings.activeSubcategoryIdsByMonth[currentMonth] = Array.from(currentSub);

    this.closeImportCategoriesModal();
    this.saveState(true);
    this.renderAll();
    const prevLabel = this.getMonthLabel(prevMonth);
    this.showToast(`✨ ${selectedSubIds.length} subcategoria(s) trazidas de ${prevLabel}!`, "success");
  },

  copyActualToMeta(accountId, targetId, isMacro) {
    const monthYear = this.state.settings.activeMonth;
    let actual = 0;

    if (isMacro) {
      const childSubs = this.state.subcategories.filter(s => s.categoryId === targetId);
      const childSubIds = new Set(childSubs.map(s => s.id));
      const txs = this.state.transactions.filter(
        t => t.competenceMonth === monthYear && childSubIds.has(t.subcategoryId)
      );
      actual = txs.reduce((s, t) => s + Number(t.amount || 0), 0);
      this.setMacroCategoryMeta(accountId, targetId, Math.abs(actual));
    } else {
      const txs = this.state.transactions.filter(
        t => t.competenceMonth === monthYear && t.subcategoryId === targetId
      );
      actual = txs.reduce((s, t) => s + Number(t.amount || 0), 0);
      this.setCategoryMeta(accountId, targetId, Math.abs(actual));
    }
  },

  toggleCategoryItemOwnership(accountId, targetId, isMacro) {
    const monthYear = this.state.settings.activeMonth;
    const scopeIds = this.getBudgetScopeAccountIds(accountId);

    if (isMacro) {
      const cat = this.getCategory(targetId);
      const subs = (this.state.subcategories || []).filter(s => s.categoryId === targetId);
      const subIds = new Set(subs.map(s => s.id));

      const projs = this.state.projections.filter(p => p.monthYear === monthYear && scopeIds.has(p.accountId) && subIds.has(p.subcategoryId));
      const txs = this.state.transactions.filter(t => t.competenceMonth === monthYear && scopeIds.has(t.accountId) && subIds.has(t.subcategoryId));
      const currentOwn = (projs[0] && projs[0].ownership) || (txs[0] && txs[0].ownership) || (subs[0] && subs[0].defaultOwnership) || "COLLECTIVE";
      const nextOwn = this.getNextOwnership(currentOwn);

      projs.forEach(p => { p.ownership = nextOwn; });
      txs.forEach(t => { t.ownership = nextOwn; });
      subs.forEach(s => { s.defaultOwnership = nextOwn; });

      this.saveState(true);
      this.renderAll();
      const label = this.getOwnershipLabel(nextOwn);
      this.showToast(`🫒 Divisão de "${cat ? cat.name : "Categoria"}" alterada para ${label}!`, "info");
    } else {
      const sub = this.getSubcategory(targetId);
      const projs = this.state.projections.filter(p => p.monthYear === monthYear && scopeIds.has(p.accountId) && p.subcategoryId === targetId);
      const txs = this.state.transactions.filter(t => t.competenceMonth === monthYear && scopeIds.has(t.accountId) && t.subcategoryId === targetId);
      const currentOwn = (projs[0] && projs[0].ownership) || (txs[0] && txs[0].ownership) || (sub && sub.defaultOwnership) || "COLLECTIVE";
      const nextOwn = this.getNextOwnership(currentOwn);

      projs.forEach(p => { p.ownership = nextOwn; });
      txs.forEach(t => { t.ownership = nextOwn; });
      if (sub) sub.defaultOwnership = nextOwn;

      this.saveState(true);
      this.renderAll();
      const label = this.getOwnershipLabel(nextOwn);
      this.showToast(`🫒 Divisão de "${sub ? sub.name : "Subcategoria"}" alterada para ${label}!`, "info");
    }
  },

  toggleTransactionOwnership(txId) {
    const tx = this.state.transactions.find(t => t.id === txId);
    if (!tx) return;
    const nextOwn = this.getNextOwnership(tx.ownership || "COLLECTIVE");
    if (tx.installmentTotal > 1) {
      const baseDesc = (tx.description || "").replace(/\s*\(\d+\/\d+\)\s*$/i, "").trim().toLowerCase();
      this.state.transactions.forEach(t => {
        if (t.accountId === tx.accountId && t.installmentTotal === tx.installmentTotal) {
          const tBase = (t.description || "").replace(/\s*\(\d+\/\d+\)\s*$/i, "").trim().toLowerCase();
          if (tBase === baseDesc) {
            t.ownership = nextOwn;
          }
        }
      });
    } else {
      tx.ownership = nextOwn;
    }
    this.saveState(true);
    this.renderAll();
    const label = this.getOwnershipLabel(nextOwn);
    this.showToast(`🫒 Divisão alterada para ${label}!`, "info");
  },

  toggleFinancingOwnership(finId) {
    const fin = (this.state.housingFinancing || []).find(f => f.id === finId);
    if (!fin) return;
    fin.ownership = this.getNextOwnership(fin.ownership || "COLLECTIVE");
    this.saveState(true);
    this.renderAll();
    const label = this.getOwnershipLabel(fin.ownership);
    this.showToast(`🫒 Financiamento alterado para ${label}!`, "info");
  },

  setMacroCategoryMeta(accountId, categoryId, rawValue) {
    const monthYear = this.state.settings.activeMonth;
    const val = Math.max(0, parseFloat(String(rawValue).replace(",", ".")) || 0);
    const cat = this.getCategory(categoryId);
    const childSubs = this.state.subcategories.filter(s => s.categoryId === categoryId);
    if (childSubs.length === 0) return;

    const scopeIds = this.getBudgetScopeAccountIds(accountId);
    const childSubIds = new Set(childSubs.map(s => s.id));
    const existingProjs = this.state.projections.filter(
      p => p.monthYear === monthYear && scopeIds.has(p.accountId) && childSubIds.has(p.subcategoryId)
    );

    if (existingProjs.length > 0) {
      existingProjs[0].plannedAmount = val;
      for (let i = 1; i < existingProjs.length; i++) {
        existingProjs[i].plannedAmount = 0;
      }
    } else if (val > 0) {
      const targetSub = childSubs[0];
      const acc = this.resolveTargetAccountForBudgetAction(accountId, targetSub.id);
      this.state.projections.push({
        id: "proj_" + Date.now() + "_" + Math.random().toString(36).substring(2, 6),
        monthYear,
        subcategoryId: targetSub.id,
        title: cat.name,
        plannedAmount: val,
        accountId: acc.id,
        ownership: this.resolveDefaultOwnership(targetSub.id, acc.ownerId),
        isFixed: false,
        dueDay: acc.dueDay || 10
      });
    }

    if (val === 0) {
      const txCount = this.state.transactions.filter(
        t => t.competenceMonth === monthYear && childSubIds.has(t.subcategoryId)
      ).length;
      if (txCount === 0 && this.state.settings && this.state.settings.activeCategoryIdsByMonth && this.state.settings.activeCategoryIdsByMonth[monthYear]) {
        this.state.settings.activeCategoryIdsByMonth[monthYear] = this.state.settings.activeCategoryIdsByMonth[monthYear].filter(id => id !== categoryId);
      }
    }

    this.saveState(true);
    this.renderAll();
    this.showToast(`🫒 Meta da categoria "${cat.name}" atualizada para ${this.formatBRL(val)}!`, "success");
  },

  filterBlockTree(accountId, query) {
    if (!this.treeSearchQuery) this.treeSearchQuery = {};
    this.treeSearchQuery[accountId] = (query || "").trim();
    const tabEl = document.getElementById("tab-projections");
    if (!tabEl || tabEl.classList.contains("hidden")) {
      this.renderAll();
      return;
    }
    const html = this.buildStructuredBudgetHTML(this.state.settings.activeMonth);
    const container = document.getElementById("structured-budget-container");
    if (container) {
      container.innerHTML = html;
      this.refreshLucideIcons();
      // Restaura o foco e o cursor no campo de busca que o usuário estava digitando
      const inputEl = document.getElementById(`tree-search-${accountId}`);
      if (inputEl) {
        inputEl.focus();
        const len = inputEl.value.length;
        inputEl.setSelectionRange(len, len);
      }
    } else {
      this.renderAll();
    }
  },

  clearBlockTreeSearch(accountId) {
    if (!this.treeSearchQuery) this.treeSearchQuery = {};
    this.treeSearchQuery[accountId] = "";
    this.renderAll();
  },

  buildTreeSearchInputHTML(accountId, placeholder = "Buscar na árvore...") {
    const currentVal = (this.treeSearchQuery && this.treeSearchQuery[accountId]) || "";
    return `
      <div class="relative flex items-center min-w-[130px] sm:min-w-[180px] max-w-full">
        <input
          id="tree-search-${accountId}"
          type="text"
          value="${this.escapeHTML(currentVal)}"
          oninput="App.filterBlockTree('${accountId}', this.value)"
          placeholder="${placeholder}"
          class="w-full bg-white border border-stone-200 hover:border-lime-500 focus:border-lime-600 focus:ring-1 focus:ring-lime-600 rounded-lg pl-7 pr-6 py-1 text-[11px] font-semibold text-stone-700 placeholder-stone-400 focus:outline-none transition shadow-2xs"
          title="Filtrar categorias e lançamentos deste bloco em tempo real"
        />
        <i data-lucide="search" class="w-3.5 h-3.5 text-stone-400 absolute left-2 pointer-events-none"></i>
        ${
          currentVal
            ? `<button
                type="button"
                onclick="App.clearBlockTreeSearch('${accountId}')"
                class="absolute right-1.5 p-0.5 text-stone-400 hover:text-stone-700 rounded transition"
                title="Limpar busca"
              >
                <i data-lucide="x" class="w-3 h-3"></i>
              </button>`
            : ""
        }
      </div>
    `;
  },

  selectAllInMacroTree(accountId, categoryId) {
    const monthYear = this.state.settings.activeMonth;
    const scopeIds = this.getBudgetScopeAccountIds(accountId);
    const cat = this.getCategory(categoryId);
    const txType = (cat && cat.type === "TRANSFER") ? "TRANSFER" : (accountId === "ALL_INCOME" || (cat && cat.type === "INCOME") ? "INCOME" : "EXPENSE");
    const subIds = new Set(this.state.subcategories.filter(s => s.categoryId === categoryId).map(s => s.id));
    const txs = this.state.transactions.filter(
      t => t.competenceMonth === monthYear && t.type === txType && scopeIds.has(t.accountId) && subIds.has(t.subcategoryId)
    );
    if (txs.length === 0) return;
    const ids = txs.map(t => t.id);
    const allSelected = ids.every(id => this.selectedTxIds.includes(id));
    if (allSelected) {
      this.selectedTxIds = this.selectedTxIds.filter(id => !ids.includes(id));
    } else {
      ids.forEach(id => {
        if (!this.selectedTxIds.includes(id)) this.selectedTxIds.push(id);
      });
    }
    this.renderAll();
  },

  groupBudgetItemsByMacro(accountId, activeSubItems) {
    const monthYear = this.state.settings.activeMonth;
    const map = new Map();
    activeSubItems.forEach(item => {
      const cat = this.getCategory(item.sub.categoryId);
      if (!map.has(cat.id)) {
        map.set(cat.id, {
          isMacro: true,
          cat,
          sub: { id: item.sub.id, name: cat.name, categoryId: cat.id },
          treeKey: `${accountId}__macro__${cat.id}`,
          accountId,
          actual: 0,
          meta: 0,
          sim: 0,
          txs: [],
          ownership: item.ownership,
          isTransfer: Boolean(item.isTransfer) || (cat && cat.type === "TRANSFER")
        });
      }
      const g = map.get(cat.id);
      g.actual += item.actual;
      g.meta += item.meta;
      const subSim = item.sim !== undefined ? item.sim : this.getCategorySimulation(monthYear, item.sub.id, item.meta);
      g.sim += subSim;
      g.txs.push(...item.txs);
    });

    const list = Array.from(map.values());
    list.forEach(g => {
      const macroSimOverride = this.getMacroCategorySimulation(monthYear, g.cat.id);
      if (macroSimOverride !== null && macroSimOverride !== undefined) {
        g.sim = macroSimOverride;
      }
      g.txs.sort((a, b) => (b.transactionDate || "").localeCompare(a.transactionDate || ""));
    });
    return list.sort((a, b) => b.actual - a.actual || b.meta - a.meta);
  },

  toggleArchiveDrawer(drawerKey) {
    this.expandedArchiveKeys[drawerKey] = !this.expandedArchiveKeys[drawerKey];
    this.renderAll();
  },

  setCategoryMeta(accountId, subcategoryId, rawValue) {
    const monthYear = this.state.settings.activeMonth;
    const val = Math.max(0, parseFloat(String(rawValue).replace(",", ".")) || 0);
    const sub = this.getSubcategory(subcategoryId);
    const scopeIds = this.getBudgetScopeAccountIds(accountId);

    const existingProjs = this.state.projections.filter(
      p => p.monthYear === monthYear && scopeIds.has(p.accountId) && p.subcategoryId === subcategoryId
    );

    if (existingProjs.length > 0) {
      existingProjs[0].plannedAmount = val;
      for (let i = 1; i < existingProjs.length; i++) {
        existingProjs[i].plannedAmount = 0;
      }
    } else if (val > 0) {
      const acc = this.resolveTargetAccountForBudgetAction(accountId, subcategoryId);
      this.state.projections.push({
        id: "proj_" + Date.now() + "_" + Math.random().toString(36).substring(2, 6),
        monthYear,
        subcategoryId,
        title: sub.name,
        plannedAmount: val,
        accountId: acc.id,
        ownership: this.resolveDefaultOwnership(subcategoryId, acc.ownerId),
        isFixed: Boolean(sub.isFixed),
        dueDay: acc.dueDay || 10
      });
    }

    if (val === 0) {
      const txCount = this.state.transactions.filter(
        t => t.competenceMonth === monthYear && t.subcategoryId === subcategoryId
      ).length;
      if (txCount === 0 && this.state.settings && this.state.settings.activeSubcategoryIdsByMonth && this.state.settings.activeSubcategoryIdsByMonth[monthYear]) {
        this.state.settings.activeSubcategoryIdsByMonth[monthYear] = this.state.settings.activeSubcategoryIdsByMonth[monthYear].filter(id => id !== subcategoryId);
      }
    }

    this.saveState(true);
    this.renderAll();
    if (val === 0) {
      this.showToast(`🫒 Meta de "${sub.name}" zerada (se não houver gastos, será arquivada).`, "info");
    } else {
      this.showToast(`🫒 Meta de "${sub.name}" atualizada para ${this.formatBRL(val)}!`, "success");
    }
  },

  promptActivateArchivedCategory(accountId, subcategoryId) {
    const sub = this.getSubcategory(subcategoryId);
    const acc = this.resolveTargetAccountForBudgetAction(accountId, subcategoryId);
    const scopeLabel = accountId === "ALL_ACCOUNTS" ? "Geral" : acc.name;
    const defaultVal = sub.defaultMeta > 0 ? String(sub.defaultMeta) : "100";
    const raw = prompt(`Definir meta mensal para "${sub.name}" em ${scopeLabel} (R$):`, defaultVal);
    if (raw === null) return;
    const val = parseFloat(raw.replace(",", "."));
    if (isNaN(val) || val <= 0) {
      this.showToast("Informe um valor maior que zero para desarquivar a categoria.", "error");
      return;
    }
    this.setCategoryMeta(accountId, subcategoryId, val);
  },

  getInstallmentsInMonth(monthYear, userFilter = this.activeUserFilter) {
    const allInstTxs = (this.state.transactions || []).filter(tx => {
      if (!tx || tx.type !== "EXPENSE" || this.isInternalOrInvoiceTransfer(tx) || (Number(tx.installmentTotal) || 1) <= 1) return false;
      if (tx.subcategoryId === "sub_financiamento_imob" || (tx.importHash && tx.importHash.startsWith("fin_"))) return false;
      if (userFilter === "bruno") return tx.paidByUserId === "bruno" || tx.ownership === "INDIVIDUAL_BRUNO";
      if (userFilter === "nubia") return tx.paidByUserId === "nubia" || tx.ownership === "INDIVIDUAL_NUBIA";
      return true;
    });

    const monthToInt = (ym) => {
      if (!ym || !/^\d{4}-\d{2}$/.test(ym)) return 2026 * 12 + 11;
      const [y, m] = ym.split("-").map(Number);
      return y * 12 + m;
    };

    const seriesMap = new Map();
    for (const tx of allInstTxs) {
      const total = Number(tx.installmentTotal) || 1;
      const current = Number(tx.installmentCurrent) || 1;
      const baseName = this.getInstallmentBaseName(tx.description);
      const normBase = window.StatementParser
        ? window.StatementParser.normalizeText(baseName)
        : baseName.toUpperCase();
      const startMonthIdx = monthToInt(tx.competenceMonth) - current;
      const amountCents = Math.round(Math.abs(Number(tx.amount)) * 100);
      const key = `${tx.accountId}__${normBase}__${total}__${amountCents}__${startMonthIdx}`;

      if (!seriesMap.has(key)) {
        seriesMap.set(key, {
          key,
          baseName: baseName || tx.description,
          accountId: tx.accountId,
          total,
          startMonthIdx,
          parcelValue: Math.abs(Number(tx.amount)),
          txs: []
        });
      }
      seriesMap.get(key).txs.push(tx);
    }

    const targetIdx = monthToInt(monthYear);
    const subMap = {};
    const macroMap = {};
    const seriesListInMonth = [];
    let total = 0;

    for (const s of seriesMap.values()) {
      const parcelNum = targetIdx - s.startMonthIdx;
      if (parcelNum >= 1 && parcelNum <= s.total) {
        const activeTx = s.txs.find(t => t.competenceMonth === monthYear);
        const displayTx = activeTx || s.txs[s.txs.length - 1];
        const val = activeTx ? Math.abs(Number(activeTx.amount)) : s.parcelValue;
        const subId = displayTx.subcategoryId || "sub_outros";
        const sub = this.getSubcategory(subId);
        const catId = sub ? sub.categoryId : "cat_outros";

        subMap[subId] = (subMap[subId] || 0) + val;
        macroMap[catId] = (macroMap[catId] || 0) + val;
        total += val;

        seriesListInMonth.push({
          series: s,
          parcelNum,
          value: val,
          subId,
          catId
        });
      }
    }

    return { subMap, macroMap, total, count: seriesListInMonth.length, items: seriesListInMonth };
  },

  getCategorySimulation(monthYear, subcategoryId, fallbackMeta = 0) {
    const simMap = (this.state.settings && this.state.settings.simulationValuesByMonth && this.state.settings.simulationValuesByMonth[monthYear]) || {};
    let baseVal = fallbackMeta;
    if (simMap[subcategoryId] !== undefined && simMap[subcategoryId] !== null && simMap[subcategoryId] !== "") {
      baseVal = Number(simMap[subcategoryId]);
    }

    if (this.simulationAddInstallments) {
      const instData = this.getInstallmentsInMonth(monthYear);
      const instVal = Number(instData.subMap[subcategoryId] || 0);
      return baseVal + instVal;
    }

    return baseVal;
  },

  getMacroCategorySimulation(monthYear, categoryId) {
    const simMap = (this.state.settings && this.state.settings.simulationValuesByMonth && this.state.settings.simulationValuesByMonth[monthYear]) || {};
    const key = "macro__" + categoryId;
    if (simMap[key] !== undefined && simMap[key] !== null && simMap[key] !== "") {
      let baseVal = Number(simMap[key]);
      if (this.simulationAddInstallments) {
        const instData = this.getInstallmentsInMonth(monthYear);
        const instVal = Number(instData.macroMap[categoryId] || 0);
        return baseVal + instVal;
      }
      return baseVal;
    }
    return null;
  },

  setCategorySimulation(accountId, subcategoryId, rawValue) {
    const monthYear = this.state.settings.activeMonth;
    let val = Math.max(0, parseFloat(String(rawValue).replace(",", ".")) || 0);
    if (!this.state.settings) this.state.settings = {};
    if (!this.state.settings.simulationValuesByMonth) this.state.settings.simulationValuesByMonth = {};
    if (!this.state.settings.simulationValuesByMonth[monthYear]) this.state.settings.simulationValuesByMonth[monthYear] = {};

    if (this.simulationAddInstallments) {
      const instData = this.getInstallmentsInMonth(monthYear);
      const instVal = Number(instData.subMap[subcategoryId] || 0);
      val = Math.max(0, val - instVal);
    }

    this.state.settings.simulationValuesByMonth[monthYear][subcategoryId] = val;
    this.saveState(true);
    this.renderAll();
    const sub = this.getSubcategory(subcategoryId);
    this.showToast(`🧪 Simulação de "${sub ? sub.name : subcategoryId}" definida para ${this.formatBRL(val)}!`, "info");
  },

  setMacroCategorySimulation(accountId, categoryId, rawValue) {
    const monthYear = this.state.settings.activeMonth;
    let val = Math.max(0, parseFloat(String(rawValue).replace(",", ".")) || 0);
    if (!this.state.settings) this.state.settings = {};
    if (!this.state.settings.simulationValuesByMonth) this.state.settings.simulationValuesByMonth = {};
    if (!this.state.settings.simulationValuesByMonth[monthYear]) this.state.settings.simulationValuesByMonth[monthYear] = {};

    if (this.simulationAddInstallments) {
      const instData = this.getInstallmentsInMonth(monthYear);
      const instVal = Number(instData.macroMap[categoryId] || 0);
      val = Math.max(0, val - instVal);
    }

    this.state.settings.simulationValuesByMonth[monthYear]["macro__" + categoryId] = val;
    this.saveState(true);
    this.renderAll();
    const cat = this.getCategory(categoryId);
    this.showToast(`🧪 Simulação de "${cat ? cat.name : categoryId}" definida para ${this.formatBRL(val)}!`, "info");
  },

  toggleSimulationAddInstallments() {
    this.simulationAddInstallments = !this.simulationAddInstallments;
    if (!this.state.settings) this.state.settings = {};
    this.state.settings.simulationAddInstallments = this.simulationAddInstallments;
    this.saveState(true);
    this.renderAll();
    const instData = this.getInstallmentsInMonth(this.state.settings.activeMonth);
    if (this.simulationAddInstallments) {
      this.showToast(`🧪 Parcelas somadas à simulação de cada categoria (+${this.formatBRL(instData.total)})!`, "success");
    } else {
      this.showToast("🧪 Simulação voltou aos valores base (sem somar parcelas).", "info");
    }
  },

  copyMetaToSimulation(accountId, targetId, isMacro) {
    const monthYear = this.state.settings.activeMonth;
    let metaVal = 0;
    let targetName = "";
    if (isMacro) {
      const childSubs = this.state.subcategories.filter(s => s.categoryId === targetId);
      const childSubIds = new Set(childSubs.map(s => s.id));
      const scopeIds = this.getBudgetScopeAccountIds(accountId);
      metaVal = this.state.projections
        .filter(p => p.monthYear === monthYear && scopeIds.has(p.accountId) && childSubIds.has(p.subcategoryId))
        .reduce((s, p) => s + Number(p.plannedAmount || 0), 0);
      const cat = this.getCategory(targetId);
      targetName = cat ? cat.name : targetId;
      this.setMacroCategorySimulation(accountId, targetId, metaVal);
    } else {
      const scopeIds = this.getBudgetScopeAccountIds(accountId);
      const proj = this.state.projections.find(p => p.monthYear === monthYear && scopeIds.has(p.accountId) && p.subcategoryId === targetId);
      metaVal = proj ? Number(proj.plannedAmount || 0) : 0;
      const sub = this.getSubcategory(targetId);
      targetName = sub ? sub.name : targetId;
      this.setCategorySimulation(accountId, targetId, metaVal);
    }
    this.showToast(`🧪 Simulação de "${targetName}" igualada à Meta (${this.formatBRL(metaVal)})`, "info");
  },

  resetSimulationToMeta() {
    const monthYear = this.state.settings.activeMonth;
    if (this.state.settings && this.state.settings.simulationValuesByMonth && this.state.settings.simulationValuesByMonth[monthYear]) {
      delete this.state.settings.simulationValuesByMonth[monthYear];
    }
    this.saveState(true);
    this.renderAll();
    this.showToast("🔄 Valores de simulação deste mês resetados para os valores da Meta!", "info");
  },

  toggleSimulationColumn() {
    this.showSimulationColumn = !this.showSimulationColumn;
    if (!this.state.settings) this.state.settings = {};
    this.state.settings.showSimulationColumn = this.showSimulationColumn;
    this.saveState(true);
    this.renderAll();
    this.showToast(this.showSimulationColumn ? "🧪 Coluna de simulação ativada!" : "🧪 Coluna de simulação ocultada.", "info");
  },

  updateSimulationButtonUI() {
    const btn = document.getElementById("btn-toggle-simulation");
    if (!btn) return;
    if (this.showSimulationColumn) {
      btn.className = "px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition cursor-pointer shadow-xs bg-violet-600 text-white border-violet-700 hover:bg-violet-700";
      btn.innerHTML = `<i data-lucide="flask-conical" class="w-3.5 h-3.5 text-white"></i><span>Simulação Ativa</span>`;
    } else {
      btn.className = "px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition cursor-pointer shadow-2xs bg-white text-stone-700 border-stone-200 hover:border-violet-400";
      btn.innerHTML = `<i data-lucide="flask-conical" class="w-3.5 h-3.5 text-violet-600"></i><span>Simulação</span>`;
    }
    this.refreshLucideIcons(btn);
  },

  quickLaunchInCategory(accountId, subcategoryId) {
    const sub = this.getSubcategory(subcategoryId);
    const cat = this.getCategory(sub.categoryId);
    const txType = (cat && cat.type === "INCOME") || accountId === "ALL_INCOME" ? "INCOME" : "EXPENSE";
    const targetAcc = this.resolveTargetAccountForBudgetAction(accountId, subcategoryId);
    const targetAccountId = targetAcc.id;
    const accSelect = document.getElementById("quick-tx-account");
    const subSelect = document.getElementById("quick-tx-subcategory");
    const descInput = document.getElementById("quick-tx-desc");
    const amountInput = document.getElementById("quick-tx-amount");

    if (this.currentTab !== "dashboard") {
      this.openTransactionModal({
        type: txType,
        description: sub.name,
        amount: "",
        accountId: targetAccountId,
        subcategoryId,
        ownership: this.resolveDefaultOwnership(subcategoryId, targetAcc.ownerId)
      });
      return;
    }

    this.setDashboardEntryMode("QUICK");
    if (accSelect) accSelect.value = targetAccountId;
    if (subSelect) subSelect.value = subcategoryId;
    this.onQuickSubcategoryChange(subcategoryId);
    if (descInput && !descInput.value) descInput.value = sub.name.split("(")[0].trim();
    window.scrollTo({ top: 0, behavior: "smooth" });
    setTimeout(() => {
      if (amountInput) amountInput.focus();
    }, 250);
  },

  getSpreadsheetCellColor(actual, meta) {
    if (meta <= 0 && actual > 0) {
      return {
        actualClass: "bg-amber-50/90 text-amber-900 border border-amber-200/80",
        metaClass: "bg-stone-50 text-stone-500 border border-stone-200/70"
      };
    }
    if (actual > meta && meta > 0) {
      return {
        actualClass: "bg-rose-50/90 text-rose-800 border border-rose-200/80",
        metaClass: "bg-rose-100/70 text-rose-900 border border-rose-200"
      };
    }
    if (Math.abs(actual - meta) < 0.05 && meta > 0) {
      return {
        actualClass: "bg-amber-50/90 text-amber-900 border border-amber-200/80",
        metaClass: "bg-amber-50/90 text-amber-900 border border-amber-200/80"
      };
    }
    return {
      actualClass: "bg-emerald-50/90 text-emerald-900 border border-emerald-200/80",
      metaClass: "bg-emerald-50/70 text-emerald-800 border border-emerald-200/70"
    };
  },

  buildCategoryTreeRowsHTML(accountId, items, monthYear) {
    const isMetaEditable = accountId === "ALL_INCOME" || accountId === "ALL_ACCOUNTS";
    const colSpanTotal = isMetaEditable ? (this.showSimulationColumn ? 5 : 4) : 3;
    const instData = this.getInstallmentsInMonth(monthYear);

    if (items.length === 0) {
      return `
        <tr>
          <td colspan="${colSpanTotal}" class="py-8 px-4 text-center text-xs text-stone-400 space-y-2">
            <div>Nenhuma categoria com meta ou lançamento ativo neste mês.</div>
            ${
              isMetaEditable
                ? `<div class="pt-1">
                    <button
                      type="button"
                      onclick="App.importCategoriesFromPreviousMonth()"
                      class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-lime-100 hover:bg-lime-200 text-lime-900 font-bold text-xs transition cursor-pointer"
                    >
                      <i data-lucide="copy-plus" class="w-3.5 h-3.5"></i>
                      <span>Trazer categorias do mês anterior</span>
                    </button>
                  </div>`
                : ""
            }
          </td>
        </tr>
      `;
    }

    const isCheckingScope = Boolean(
      accountId &&
      accountId !== "ALL_ACCOUNTS" &&
      accountId !== "ALL_INCOME" &&
      this.getAccount(accountId).type === "CHECKING"
    );

    const blockSearch = ((this.treeSearchQuery && this.treeSearchQuery[accountId]) || "").trim().toLowerCase();

    // Filtra itens com base na busca do bloco
    let filteredItems = items;
    if (blockSearch) {
      filteredItems = items.filter(item => {
        const catObj = item.cat || this.getCategory(item.sub.categoryId);
        const nameMatch = (item.sub.name || "").toLowerCase().includes(blockSearch) ||
          (catObj && catObj.name && catObj.name.toLowerCase().includes(blockSearch));
        if (nameMatch) return true;
        // Verifica se alguma transação filha atende à busca
        return (item.txs || []).some(tx => {
          const desc = (tx.description || "").toLowerCase();
          const notes = (tx.notes || "").toLowerCase();
          const cp = (tx.counterparty || "").toLowerCase();
          const orig = (tx.originLabel || "").toLowerCase();
          const dest = (tx.destinationLabel || "").toLowerCase();
          const amtStr = String(tx.amount || "");
          return desc.includes(blockSearch) || notes.includes(blockSearch) ||
            cp.includes(blockSearch) || orig.includes(blockSearch) ||
            dest.includes(blockSearch) || amtStr.includes(blockSearch);
        });
      });

      if (filteredItems.length === 0) {
        return `
          <tr>
            <td colspan="${colSpanTotal}" class="py-6 px-4 text-center text-xs text-stone-400">
              Nenhuma categoria ou lançamento encontrado para "<strong>${this.escapeHTML(blockSearch)}</strong>" neste bloco.
            </td>
          </tr>
        `;
      }
    }

    return filteredItems
      .map(item => {
        const isMacroRow = Boolean(item.isMacro);
        const catObj = item.cat || this.getCategory(item.sub.categoryId);
        const isTransferCat = Boolean(item.isTransfer) || (catObj && catObj.type === "TRANSFER");
        const isIncomeCat = !isTransferCat && (accountId === "ALL_INCOME" || (catObj && catObj.type === "INCOME"));
        const isMetaEditable = accountId === "ALL_INCOME" || accountId === "ALL_ACCOUNTS";
        const treeKey = item.treeKey || `${accountId}__${item.sub.id}`;
        // Se houver busca ativa no bloco, expande automaticamente as categorias que contêm resultados
        const isExpanded = blockSearch ? true : Boolean(this.expandedTreeKeys[treeKey]);
        const txCount = item.txs.length;
        const baseColors = this.getSpreadsheetCellColor(item.actual, item.meta);

        let colors = baseColors;
        let diff = isIncomeCat ? (item.actual - item.meta) : (item.meta - item.actual);
        let actualFormatted = this.formatBRL(item.actual);

        if (isTransferCat) {
          if (item.actual > 0) {
            colors = {
              actualClass: "bg-slate-100/90 text-slate-600 border border-slate-200/90 font-medium",
              metaClass: "bg-stone-50 text-stone-400 border border-stone-200/60 font-medium"
            };
            actualFormatted = `+${this.formatBRL(item.actual)}`;
            diff = item.actual - item.meta;
          } else if (item.actual < 0) {
            colors = {
              actualClass: "bg-stone-100/90 text-stone-500 border border-stone-200/90 font-medium",
              metaClass: "bg-stone-50 text-stone-400 border border-stone-200/60 font-medium"
            };
            actualFormatted = `-${this.formatBRL(Math.abs(item.actual))}`;
            diff = item.meta - Math.abs(item.actual);
          } else {
            colors = {
              actualClass: "bg-stone-50 text-stone-400 border border-stone-200/50 font-medium",
              metaClass: "bg-stone-50 text-stone-400 border border-stone-200/50 font-medium"
            };
            actualFormatted = this.formatBRL(0);
            diff = item.meta;
          }
        } else if (isIncomeCat) {
          colors = {
            actualClass: item.actual > 0 ? "bg-emerald-50/90 text-emerald-800 border border-emerald-200/80" : "bg-stone-50 text-stone-500 border border-stone-200/70",
            metaClass: "bg-lime-50/70 text-lime-900 border border-lime-200/70"
          };
          actualFormatted = item.actual > 0 ? `+${this.formatBRL(Math.abs(item.actual))}` : this.formatBRL(0);
          diff = item.actual - item.meta;
        } else if (isCheckingScope) {
          colors = {
            actualClass: item.actual > 0 ? "bg-rose-50/90 text-rose-700 border border-rose-200/80" : "bg-stone-50 text-stone-500 border border-stone-200/70",
            metaClass: baseColors.metaClass
          };
          actualFormatted = item.actual > 0 ? `-${this.formatBRL(Math.abs(item.actual))}` : this.formatBRL(0);
          diff = item.meta - item.actual;
        }
        const selectAllCall = isMacroRow
          ? `App.selectAllInMacroTree('${accountId}', '${item.cat.id}')`
          : `App.selectAllInTree('${accountId}', '${item.sub.id}')`;
        const metaChangeCall = isMacroRow
          ? `App.setMacroCategoryMeta('${accountId}', '${item.cat.id}', this.value)`
          : `App.setCategoryMeta('${accountId}', '${item.sub.id}', this.value)`;
        const actualPositive = Math.abs(Number(item.actual || 0));
        const copyActualToMetaCall = isMacroRow
          ? `App.copyActualToMeta('${accountId}', '${item.cat.id}', true)`
          : `App.copyActualToMeta('${accountId}', '${item.sub.id}', false)`;
        const simChangeCall = isMacroRow
          ? `App.setMacroCategorySimulation('${accountId}', '${item.cat.id}', this.value)`
          : `App.setCategorySimulation('${accountId}', '${item.sub.id}', this.value)`;
        const copyMetaToSimCall = isMacroRow
          ? `App.copyMetaToSimulation('${accountId}', '${item.cat.id}', true)`
          : `App.copyMetaToSimulation('${accountId}', '${item.sub.id}', false)`;
        const itemSim = item.sim !== undefined ? item.sim : item.meta;
        const itemInstVal = isMacroRow
          ? Number(instData.macroMap[item.cat.id] || 0)
          : Number(instData.subMap[item.sub.id] || 0);

        const treeChildrenHTML = isExpanded
          ? `
            <tr class="${isTransferCat ? "bg-[#fafaf9] border-b border-stone-200/60" : "bg-[#f8faf5] border-b border-stone-200/70"}">
              <td colspan="${colSpanTotal}" class="px-2.5 sm:px-5 py-3 w-full max-w-0">
                <div class="pl-2.5 sm:pl-4 border-l-2 ${isTransferCat ? "border-stone-300" : "border-lime-600/40"} space-y-1.5 min-w-0 max-w-full">
                  <div class="flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold ${isTransferCat ? "text-stone-400" : "text-stone-500"} pb-1.5 border-b border-stone-200/60">
                    <span>Árvore de Lançamentos • ${item.sub.name} (${txCount})</span>
                    <div class="flex flex-wrap items-center gap-1.5">
                      ${
                        txCount > 0
                          ? `<button
                              type="button"
                              onclick="App.toggleAllTreeFullText()"
                              class="text-stone-600 hover:text-stone-900 bg-white border border-stone-200 hover:border-lime-600 px-2 py-0.5 rounded-lg font-bold transition"
                              title="Alternar entre textos compactos (ocultos) e descrição completa com quebra de linha"
                            >
                              ${this.showAllTreeFullText ? "▾ Compactar textos" : "▸ Mostrar textos"}
                            </button>
                            <button
                              type="button"
                              onclick="${selectAllCall}"
                              class="text-stone-700 hover:text-stone-900 bg-white border border-stone-200 hover:border-lime-600 px-2 py-0.5 rounded-lg font-bold transition"
                              title="Marcar todos desta categoria para recategorizar ou excluir em lote"
                            >
                              ☑ Selecionar todos (${txCount})
                            </button>`
                          : ""
                      }
                      <button
                        type="button"
                        onclick="App.quickLaunchInCategory('${accountId}', '${item.sub.id}')"
                        class="text-lime-800 hover:text-lime-950 bg-lime-100 hover:bg-lime-200/80 px-2.5 py-0.5 rounded-lg font-bold transition"
                      >
                        + Novo lançamento aqui
                      </button>
                    </div>
                  </div>
                  ${
                    txCount === 0
                      ? `<div class="py-2 text-xs text-stone-400 italic">└─ Nenhum lançamento registrado ainda nesta categoria no mês (Meta: ${this.formatBRL(item.meta)}).</div>`
                      : item.txs
                          .filter(tx => {
                            if (!blockSearch) return true;
                            const desc = (tx.description || "").toLowerCase();
                            const notes = (tx.notes || "").toLowerCase();
                            const cp = (tx.counterparty || "").toLowerCase();
                            const orig = (tx.originLabel || "").toLowerCase();
                            const dest = (tx.destinationLabel || "").toLowerCase();
                            const amtStr = String(tx.amount || "");
                            return desc.includes(blockSearch) || notes.includes(blockSearch) ||
                              cp.includes(blockSearch) || orig.includes(blockSearch) ||
                              dest.includes(blockSearch) || amtStr.includes(blockSearch) ||
                              (item.sub.name || "").toLowerCase().includes(blockSearch);
                          })
                          .map((tx, idx, arr) => {
                            if (!this.visibleTreeTxIds) this.visibleTreeTxIds = [];
                            this.visibleTreeTxIds.push(tx.id);
                            const branchChar = idx === arr.length - 1 ? "└─" : "├─";
                            const instTag = tx.installmentTotal > 1
                              ? `<span class="px-1.5 py-0.5 rounded bg-stone-200/80 text-stone-700 text-[10px] font-bold">${tx.installmentCurrent}/${tx.installmentTotal}</span>`
                              : "";
                            const isCredit = Number(tx.amount) < 0 || tx.isInvoiceCredit;
                            const creditTag = isCredit
                              ? `<span class="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold">Estorno / Abate</span>`
                              : "";
                            const isChecked = this.selectedTxIds.includes(tx.id);
                            const isTransferTx = isTransferCat || tx.type === "TRANSFER";
                            const txDir = isTransferTx ? this.getTransferDirection(tx) : null;
                            const isTxInflow = tx.type === "INCOME" || (isTransferTx && txDir === "IN");
                            const isTxOutflow = (isTransferTx && txDir === "OUT") || isCheckingScope || isCredit;
                            const rawDesc = (tx.description || "").trim();
                            const hasLongText = rawDesc.length > 36 || Boolean(tx.notes || tx.counterparty || tx.originLabel || tx.destinationLabel);
                            const isDescExpanded = Boolean(this.showAllTreeFullText || this.expandedTreeDescIds[tx.id]);
                            const txAcc = (accountId === "ALL_ACCOUNTS" || accountId === "ALL_INCOME") ? this.getAccount(tx.accountId) : null;
                            const accBadge = txAcc
                              ? `<span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-stone-100 border border-stone-200 text-stone-700 text-[10px] font-bold"><span class="w-1.5 h-1.5 rounded-full" style="background:${txAcc.color || "#65a30d"}"></span>${this.escapeHTML(txAcc.name.replace(" (Dia 8)", "").replace(" (Dia 19)", ""))}</span>`
                              : "";
                            return `
                              <div class="flex flex-wrap items-start justify-between gap-2 py-1.5 text-xs ${isChecked ? "bg-lime-100/70" : "hover:bg-white/80"} rounded-lg px-2 transition w-full min-w-0">
                                <div class="flex items-start gap-2 min-w-0 flex-1 basis-[230px] max-w-full">
                                  <input
                                    type="checkbox"
                                    ${isChecked ? "checked" : ""}
                                    onclick="App.handleTxCheckboxClick(event, '${tx.id}', 'tree')"
                                    class="w-3.5 h-3.5 mt-0.5 rounded border-stone-300 text-lime-700 cursor-pointer shrink-0"
                                    title="Selecionar para recategorizar ou excluir em lote (Shift + Clique para intervalo)"
                                  />
                                  <span class="font-mono ${isTransferTx ? "text-sky-700" : "text-lime-700"} font-bold select-none shrink-0">${branchChar}</span>
                                  <span class="text-[11px] text-stone-400 font-semibold w-10 shrink-0">${this.formatDateBR(tx.transactionDate)}</span>
                                  <div class="min-w-0 flex-1">
                                    <div class="flex items-center gap-1.5 min-w-0 ${isDescExpanded ? "flex-wrap" : ""}">
                                      <button
                                        type="button"
                                        onclick="App.toggleTreeTxDesc('${tx.id}')"
                                        class="font-semibold ${isTransferTx ? "text-stone-800 hover:text-sky-800" : "text-stone-800 hover:text-lime-800"} text-left cursor-pointer ${isDescExpanded ? "whitespace-normal break-words leading-snug" : "truncate block flex-1 min-w-0"}"
                                        title="${isDescExpanded ? "Clique para ocultar o texto completo" : `${this.escapeHTML(rawDesc)} — Clique para ver completo com quebra de linha`}"
                                      >
                                        ${this.escapeHTML(rawDesc)}
                                      </button>
                                      ${
                                        hasLongText
                                          ? `<button
                                              type="button"
                                              onclick="App.toggleTreeTxDesc('${tx.id}')"
                                              class="px-1.5 py-0.5 rounded bg-stone-100 hover:bg-stone-200 text-stone-500 hover:text-stone-800 text-[10px] font-bold shrink-0 transition"
                                              title="${isDescExpanded ? "Recolher texto longo" : "Mostrar texto completo quebrando linha"}"
                                            >
                                              ${isDescExpanded ? "Ocultar ▴" : "+ texto"}
                                            </button>`
                                          : ""
                                      }
                                    </div>
                                    <div class="flex flex-wrap items-center gap-1 mt-1">
                                      ${accBadge}
                                      ${isTransferTx ? (txDir === "IN" ? `<span class="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold">Entrada / Recebida</span>` : `<span class="px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 text-[10px] font-bold">Saída / Enviada</span>`) : ""}
                                      ${this.buildTxNoteBadgeHTML(tx.id, tx.notes)}
                                      ${isDescExpanded || tx.counterparty ? this.buildPixFlowBadgesHTML(tx.id, tx) : ""}
                                      ${instTag}
                                      ${creditTag}
                                      <button
                                        type="button"
                                        onclick="App.toggleTransactionOwnership('${tx.id}')"
                                        title="Clique para alternar divisão: Coletivo, Bruno ou Núbia"
                                        class="cursor-pointer hover:opacity-80 transition inline-flex items-center"
                                      >
                                        ${this.getOwnershipBadge(tx.ownership)}
                                      </button>
                                    </div>
                                  </div>
                                </div>
                                <div class="flex flex-wrap items-center justify-end gap-1.5 shrink-0 ml-auto max-w-full">
                                  <button
                                    type="button"
                                    onclick="App.openCategoryPicker(event, { txId: '${tx.id}' })"
                                    title="Recategorizar este lançamento (com busca)"
                                    class="inline-flex items-center justify-between gap-1 oli-input rounded-lg px-2 py-0.5 text-[11px] ${isTransferTx ? "text-stone-500 font-medium" : "font-semibold text-stone-700"} bg-white max-w-[145px] sm:max-w-[170px] truncate cursor-pointer hover:border-lime-500 transition group/catbtn text-left"
                                  >
                                    <span class="truncate">${this.escapeHTML((this.getSubcategory(tx.subcategoryId) || {}).name || item.sub.name || "Sem Categoria")}</span>
                                    <i data-lucide="chevron-down" class="w-3 h-3 text-stone-400 group-hover/catbtn:text-stone-600 shrink-0"></i>
                                  </button>
                                  <button
                                    type="button"
                                    onclick="App.learnKeywordFromTransaction('${tx.id}')"
                                    class="px-1.5 py-0.5 rounded-md bg-stone-100 hover:bg-lime-100 text-stone-500 hover:text-lime-800 text-[10px] font-bold transition"
                                    title="Salvar regra automática com o nome deste estabelecimento para os próximos extratos"
                                  >
                                    +Regra
                                  </button>
                                  <span class="text-[11px] sm:text-xs whitespace-nowrap tabular-nums text-right ${isTransferTx ? (txDir === "IN" ? "text-slate-600 font-semibold" : "text-stone-500 font-semibold") : isTxInflow ? "text-emerald-700 font-extrabold" : isTxOutflow ? "text-rose-700 font-extrabold" : "text-stone-900 font-extrabold"}">
                                    ${isTransferTx ? (txDir === "IN" ? `+${this.formatBRL(Math.abs(tx.amount))}` : `-${this.formatBRL(Math.abs(tx.amount))}`) : tx.type === "INCOME" ? `+${this.formatBRL(Math.abs(tx.amount))}` : isCredit ? `-${this.formatBRL(Math.abs(tx.amount))}` : isCheckingScope ? `-${this.formatBRL(Math.abs(tx.amount))}` : this.formatBRL(tx.amount)}
                                  </span>
                                  <button
                                    type="button"
                                    onclick="App.deleteTransaction('${tx.id}')"
                                    class="p-1 text-stone-300 hover:text-rose-600 transition"
                                    title="Excluir lançamento"
                                  >
                                    <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
                                  </button>
                                </div>
                              </div>
                            `;
                          })
                          .join("")
                  }
                </div>
              </td>
            </tr>
          `
          : "";

        return `
          <tr class="border-b border-stone-100 ${isTransferCat ? "bg-stone-50/50 hover:bg-stone-100/60 opacity-80" : "hover:bg-stone-50/90"} transition group">
            <td class="py-2.5 px-2.5 sm:px-4">
              <div class="flex items-start sm:items-center gap-2 min-w-0">
                <button
                  type="button"
                  onclick="App.toggleTreeRow('${treeKey}')"
                  class="w-6 h-6 rounded-lg flex items-center justify-center font-extrabold text-xs border transition shrink-0 ${
                    isExpanded
                      ? (isTransferCat ? "bg-stone-400 text-white border-stone-400" : "bg-lime-700 text-white border-lime-700 shadow-2xs")
                      : (isTransferCat ? "bg-stone-50 text-stone-400 border-stone-200" : "bg-white hover:bg-lime-50 text-stone-700 border-stone-300")
                  }"
                  title="${isExpanded ? "Recolher lançamentos" : "Abrir árvore com cada lançamento"}"
                >
                  ${isExpanded ? "&minus;" : "+"}
                </button>
                <div class="min-w-0 flex-1">
                  <div class="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      onclick="App.toggleTreeRow('${treeKey}')"
                      class="${isTransferCat ? "font-semibold text-stone-500 hover:text-stone-700" : "font-bold text-stone-800 hover:text-lime-800"} text-xs sm:text-sm text-left break-words transition"
                    >
                      ${item.sub.name}
                    </button>
                    ${!item.isMacro ? `
                      <button
                        type="button"
                        onclick="event.stopPropagation(); App.promptRenameSubcategory('${item.sub.id}')"
                        class="p-0.5 rounded text-stone-300 hover:text-stone-700 hover:bg-stone-100 transition"
                        title="Renomear subcategoria ${this.escapeHTML(item.sub.name)}"
                      >
                        <i data-lucide="edit-2" class="w-3 h-3"></i>
                      </button>
                    ` : ""}
                    <button
                      type="button"
                      onclick="App.toggleCategoryItemOwnership('${accountId}', '${item.isMacro ? item.cat.id : item.sub.id}', ${Boolean(item.isMacro)})"
                      title="Clique para alternar divisão: Coletivo, Bruno ou Núbia"
                      class="cursor-pointer hover:opacity-80 transition inline-flex items-center"
                    >
                      ${this.getOwnershipBadge(item.ownership)}
                    </button>
                    ${
                      txCount > 0
                        ? `<span class="text-[10px] font-medium px-1.5 py-0.5 rounded-full ${isTransferCat ? "bg-stone-100/70 text-stone-400" : "bg-stone-100 text-stone-500"}">${txCount} ${txCount === 1 ? "item" : "itens"}</span>`
                        : `<span class="text-[10px] font-medium text-stone-400">0 itens</span>`
                    }
                  </div>
                </div>
              </div>
            </td>

            <!-- Coluna REALIZADO (Estilo Planilha) -->
            <td class="py-2 px-0.5 sm:px-3 text-right ${isMetaEditable ? "w-[78px] sm:w-36" : "w-[90px] sm:w-44"}">
              <div class="inline-block min-w-full px-1 sm:px-2.5 py-1.5 rounded-lg ${isTransferCat ? "font-bold" : "font-extrabold"} text-[10px] sm:text-sm text-right whitespace-nowrap tabular-nums ${colors.actualClass}">
                ${actualFormatted}
              </div>
            </td>

            ${
              isMetaEditable
                ? `
            <!-- Coluna META (Preenchível apenas para receitas totais e despesas totais) -->
            <td class="py-2 px-0.5 sm:px-3 text-right w-[88px] sm:w-36">
              <div class="relative flex items-center justify-end gap-1">
                <button
                  type="button"
                  onclick="${copyActualToMetaCall}"
                  class="opacity-40 hover:opacity-100 p-1 text-stone-400 hover:text-lime-700 hover:bg-lime-100/80 rounded-md transition shrink-0 cursor-pointer"
                  title="Transferir valor Realizado (${this.formatBRL(actualPositive)}) para a Meta"
                >
                  <i data-lucide="arrow-right" class="w-3.5 h-3.5"></i>
                </button>
                <input
                  type="number"
                  step="0.01"
                  value="${Number(item.meta).toFixed(2)}"
                  onchange="${metaChangeCall}"
                  title="Clique para editar a Meta desta categoria (0 para arquivar se não houver gastos)"
                  class="w-full rounded-lg px-1 sm:px-2.5 py-1.5 text-right ${isTransferCat ? "font-bold" : "font-extrabold"} text-[10px] sm:text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-lime-600 transition ${colors.metaClass}"
                />
              </div>
            </td>

            ${
              this.showSimulationColumn
                ? `
            <!-- Coluna SIMULAÇÃO (Cenários Opcionais) -->
            <td class="py-2 px-0.5 sm:px-3 text-right w-[88px] sm:w-36">
              <div class="relative flex items-center justify-end gap-1">
                <button
                  type="button"
                  onclick="${copyMetaToSimCall}"
                  class="opacity-40 hover:opacity-100 p-1 text-violet-400 hover:text-violet-700 hover:bg-violet-100/80 rounded-md transition shrink-0 cursor-pointer"
                  title="Copiar valor da Meta (${this.formatBRL(item.meta)}) para a Simulação"
                >
                  <i data-lucide="copy" class="w-3.5 h-3.5"></i>
                </button>
                <input
                  type="number"
                  step="0.01"
                  value="${Number(itemSim).toFixed(2)}"
                  onchange="${simChangeCall}"
                  title="Clique para editar o valor simulado desta categoria neste mês"
                  class="w-full rounded-lg px-1 sm:px-2.5 py-1.5 text-right font-extrabold text-[10px] sm:text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-violet-600 transition bg-violet-50/70 text-violet-900 border border-violet-200/80"
                />
              </div>
              ${
                itemInstVal > 0
                  ? `<div class="text-[9px] sm:text-[10px] text-violet-700 font-bold mt-0.5 flex items-center justify-end gap-1" title="Parcelas de compras parceladas deste mês: ${this.formatBRL(itemInstVal)} ${this.simulationAddInstallments ? "(já somadas acima)" : "(clique em '+ Somar Parcelas' no topo para somar)"}">
                      <i data-lucide="layers" class="w-2.5 h-2.5 shrink-0 text-violet-500"></i>
                      <span>+${this.formatBRL(itemInstVal)} parc.</span>
                    </div>`
                  : ""
              }
            </td>
            `
                : ""
            }

            <!-- Coluna SALDO / AÇÃO RÁPIDA -->
            <td class="py-2.5 px-1 sm:px-4 text-right w-[86px] sm:w-32">
              <div class="flex items-center justify-end gap-0.5 sm:gap-1 flex-nowrap">
                <span class="text-[10px] sm:text-xs font-bold whitespace-nowrap tabular-nums ${isTransferCat ? "text-stone-500" : (diff >= 0 ? "text-lime-700" : "text-rose-600")}">
                  ${diff >= 0 ? "+" : ""}${this.formatBRL(diff)}
                </span>
                <button
                  type="button"
                  onclick="App.quickLaunchInCategory('${accountId}', '${item.sub.id}')"
                  class="opacity-70 group-hover:opacity-100 p-0.5 rounded-lg hover:bg-lime-100 ${isTransferCat ? "text-stone-400 hover:text-stone-600" : "text-lime-800"} transition shrink-0"
                  title="Adicionar lançamento nesta categoria"
                >
                  <i data-lucide="plus-circle" class="w-3.5 h-3.5 sm:w-4 sm:h-4"></i>
                </button>
              </div>
            </td>
            `
                : `
            <!-- Coluna AÇÃO RÁPIDA (Quando não há Meta/Saldo) -->
            <td class="py-2.5 px-1 sm:px-3 text-right w-10 sm:w-14">
              <button
                type="button"
                onclick="App.quickLaunchInCategory('${accountId}', '${item.sub.id}')"
                class="opacity-70 group-hover:opacity-100 p-1 rounded-lg hover:bg-lime-100 ${isTransferCat ? "text-stone-400 hover:text-stone-600" : "text-lime-800"} transition shrink-0"
                title="Adicionar lançamento nesta categoria"
              >
                <i data-lucide="plus-circle" class="w-3.5 h-3.5 sm:w-4 sm:h-4"></i>
              </button>
            </td>
            `
            }
          </tr>
          ${treeChildrenHTML}
        `;
      })
      .join("");
  },

  buildArchiveDrawerHTML(drawerKey, accountId, archivedSubs) {
    if (!archivedSubs || archivedSubs.length === 0) return "";
    const isOpen = Boolean(this.expandedArchiveKeys[drawerKey]);
    const isMetaEditable = accountId === "ALL_INCOME" || accountId === "ALL_ACCOUNTS";

    return `
      <div class="border-t border-stone-200/70 bg-stone-50/70 px-4 py-2.5">
        <button
          type="button"
          onclick="App.toggleArchiveDrawer('${drawerKey}')"
          class="w-full flex items-center justify-between text-xs text-stone-500 hover:text-stone-800 font-semibold transition"
        >
          <span class="flex items-center gap-2">
            <i data-lucide="archive" class="w-3.5 h-3.5 text-stone-400"></i>
            <span>Arquivadas (${archivedSubs.length})</span>
          </span>
          <span class="font-bold text-lime-700">${isOpen ? "Ocultar [-]" : "Ver arquivadas [+]"}</span>
        </button>
        ${
          isOpen
            ? `
              <div class="mt-3 pt-2.5 border-t border-stone-200/60 flex flex-wrap gap-2">
                ${archivedSubs
                  .map(
                    sub => `
                      <div class="inline-flex items-center gap-1.5 bg-white border border-stone-200 rounded-xl px-2.5 py-1.5 text-xs text-stone-600 shadow-2xs">
                        <span class="font-semibold text-stone-700">${sub.name}</span>
                        <span class="text-[10px] text-stone-400">${isMetaEditable ? "(0,00 / 0,00)" : "(0,00)"}</span>
                        ${
                          isMetaEditable
                            ? `<button
                                type="button"
                                onclick="App.promptActivateArchivedCategory('${accountId}', '${sub.id}')"
                                class="ml-1 px-2 py-0.5 rounded-lg bg-lime-50 hover:bg-lime-100 text-lime-800 font-bold text-[11px] transition"
                                title="Definir uma meta para desarquivar"
                              >
                                + Meta
                              </button>`
                            : ""
                        }
                        <button
                          type="button"
                          onclick="App.quickLaunchInCategory('${accountId}', '${sub.id}')"
                          class="px-1.5 py-0.5 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-700 font-bold text-[11px] transition"
                          title="Fazer um lançamento nesta categoria"
                        >
                          + Lançar
                        </button>
                      </div>
                    `
                  )
                  .join("")}
              </div>
            `
            : ""
        }
      </div>
    `;
  },

  buildStructuredBudgetHTML(monthYear) {
    this.visibleTreeTxIds = [];
    const userFilter = this.activeUserFilter;
    const userLabel = userFilter === "bruno" ? "BRUNO" : userFilter === "nubia" ? "NÚBIA" : "CASAL (BRUNO & NÚBIA)";

    const monthTxs = this.state.transactions.filter(
      t => t.competenceMonth === monthYear && t.type === "EXPENSE" && !this.isInternalOrInvoiceTransfer(t)
    );
    const monthIncomeTxs = this.state.transactions.filter(
      t => t.competenceMonth === monthYear && t.type === "INCOME" && !this.isInternalOrInvoiceTransfer(t)
    );
    const monthTransferTxs = this.state.transactions.filter(
      t => t.competenceMonth === monthYear && this.isInternalOrInvoiceTransfer(t)
    );
    const monthProjs = this.state.projections.filter(p => p.monthYear === monthYear);

    // Filtra contas correntes e cartões do usuário ativo
    const checkingAccounts = this.state.accounts.filter(acc => {
      if (acc.type !== "CHECKING") return false;
      if (userFilter === "bruno") return acc.ownerId === "bruno";
      if (userFilter === "nubia") return acc.ownerId === "nubia";
      return true;
    });

    const creditCards = this.state.accounts.filter(acc => {
      if (acc.type !== "CREDIT_CARD") return false;
      if (userFilter === "bruno") return acc.ownerId === "bruno";
      if (userFilter === "nubia") return acc.ownerId === "nubia";
      return true;
    });

    const primaryCheckingId = checkingAccounts[0] ? checkingAccounts[0].id : "cc_bruno";
    const checkingIds = checkingAccounts.map(a => a.id);
    const allUserAccountIds = [...checkingAccounts, ...creditCards].map(a => a.id);

    // 0. Receitas do Mês (todas as contas do filtro ativo)
    const incomeSubcategories = this.state.subcategories.filter(s => {
      const cat = this.getCategory(s.categoryId);
      return cat && cat.type === "INCOME";
    });
    const transferSubcategories = this.state.subcategories.filter(s => {
      const cat = this.getCategory(s.categoryId);
      return cat && cat.type === "TRANSFER";
    });
    const activeIncomeItems = [];
    const archivedIncomeSubs = [];
    incomeSubcategories.forEach(sub => {
      const subTxs = monthIncomeTxs
        .filter(t => allUserAccountIds.includes(t.accountId) && t.subcategoryId === sub.id)
        .sort((a, b) => (b.transactionDate || "").localeCompare(a.transactionDate || ""));
      const subProjs = monthProjs.filter(p => allUserAccountIds.includes(p.accountId) && p.subcategoryId === sub.id);
      const actual = subTxs.reduce((s, t) => s + Number(t.amount), 0);
      const meta = subProjs.reduce((s, p) => s + Number(p.plannedAmount), 0);
      const isExplicit = this.isCategoryExplicitlyActive(monthYear, sub.categoryId, sub.id);
      if (subTxs.length > 0 || meta > 0 || isExplicit) {
        const ownership = (subProjs[0] && subProjs[0].ownership) || (subTxs[0] && subTxs[0].ownership) || this.resolveDefaultOwnership(sub.id);
        const sim = this.getCategorySimulation(monthYear, sub.id, meta);
        activeIncomeItems.push({
          sub,
          accountId: "ALL_INCOME",
          actual,
          meta,
          sim,
          txs: subTxs,
          ownership
        });
      } else {
        archivedIncomeSubs.push(sub);
      }
    });
    activeIncomeItems.sort((a, b) => b.actual - a.actual || b.meta - a.meta);
    const displayIncomeItems = this.budgetGroupMode === "MACRO"
      ? this.groupBudgetItemsByMacro("ALL_INCOME", activeIncomeItems)
      : activeIncomeItems;
    const totalIncomeActual = displayIncomeItems.reduce((s, i) => s + i.actual, 0);
    const totalIncomeMeta = displayIncomeItems.reduce((s, i) => s + i.meta, 0);
    const totalIncomeSim = displayIncomeItems.reduce((s, i) => s + (i.sim !== undefined ? i.sim : i.meta), 0);
    const totalIncomeDiff = totalIncomeActual - totalIncomeMeta;

    // 1. Totais Gerais por Categoria (somando todas as formas de pagamento)
    const expenseSubcategories = this.state.subcategories.filter(s => {
      const cat = this.getCategory(s.categoryId);
      return cat && cat.type === "EXPENSE";
    });

    const activeConsolidatedItems = [];
    const archivedConsolidatedSubs = [];
    const instSummary = this.getInstallmentsInMonth(monthYear);

    expenseSubcategories.forEach(sub => {
      const subTxs = monthTxs.filter(t => allUserAccountIds.includes(t.accountId) && t.subcategoryId === sub.id)
        .sort((a, b) => (b.transactionDate || "").localeCompare(a.transactionDate || ""));
      const subProjs = monthProjs.filter(p => allUserAccountIds.includes(p.accountId) && p.subcategoryId === sub.id);
      const actual = subTxs.reduce((s, t) => s + Number(t.amount), 0);
      const meta = subProjs.reduce((s, p) => s + Number(p.plannedAmount), 0);
      const isExplicit = this.isCategoryExplicitlyActive(monthYear, sub.categoryId, sub.id);
      const hasInstallment = Boolean(instSummary.subMap[sub.id] && instSummary.subMap[sub.id] > 0);

      if (subTxs.length > 0 || meta > 0 || isExplicit || (this.simulationAddInstallments && hasInstallment)) {
        const ownership = (subProjs[0] && subProjs[0].ownership) || (subTxs[0] && subTxs[0].ownership) || this.resolveDefaultOwnership(sub.id);
        const sim = this.getCategorySimulation(monthYear, sub.id, meta);
        activeConsolidatedItems.push({
          sub,
          accountId: "ALL_ACCOUNTS",
          actual,
          meta,
          sim,
          txs: subTxs,
          ownership
        });
      } else {
        archivedConsolidatedSubs.push(sub);
      }
    });

    activeConsolidatedItems.sort((a, b) => b.actual - a.actual || b.meta - a.meta);
    const displayConsolidatedItems = this.budgetGroupMode === "MACRO"
      ? this.groupBudgetItemsByMacro("ALL_ACCOUNTS", activeConsolidatedItems)
      : activeConsolidatedItems;

    const grandTotalAllActual = displayConsolidatedItems.reduce((s, i) => s + i.actual, 0);
    const grandTotalAllMeta = displayConsolidatedItems.reduce((s, i) => s + i.meta, 0);
    const grandTotalAllSim = displayConsolidatedItems.reduce((s, i) => s + (i.sim !== undefined ? i.sim : i.meta), 0);
    const grandTotalDiff = grandTotalAllMeta - grandTotalAllActual;

    const netActual = totalIncomeActual - grandTotalAllActual;
    const netMeta = totalIncomeMeta - grandTotalAllMeta;
    const netSim = totalIncomeSim - grandTotalAllSim;
    const diffActualVsMeta = netActual - netMeta;
    const diffSimVsMeta = netSim - netMeta;

    // Resumo das Contas Correntes (para o painel resumo antes do detalhamento das contas correntes)
    const checkingSummaryRows = checkingAccounts.map(acc => {
      const accTxs = monthTxs.filter(t => t.accountId === acc.id);
      const accIncomeTxs = monthIncomeTxs.filter(t => t.accountId === acc.id);
      const accTransferTxs = monthTransferTxs.filter(t => t.accountId === acc.id);
      const accProjs = monthProjs.filter(p => p.accountId === acc.id);
      const actual = accTxs.reduce((s, t) => s + Number(t.amount), 0);
      const incomeActual = accIncomeTxs.reduce((s, t) => s + Number(t.amount), 0);

      const accTransferInActual = accTransferTxs.filter(t => this.getTransferDirection(t) === "IN").reduce((s, t) => s + Math.abs(Number(t.amount)), 0);
      const accTransferOutActual = accTransferTxs.filter(t => this.getTransferDirection(t) === "OUT").reduce((s, t) => s + Math.abs(Number(t.amount)), 0);

      const accExpenseProjs = accProjs.filter(p => this.getProjectionType(p) === "EXPENSE");
      const accIncomeProjs = accProjs.filter(p => this.getProjectionType(p) === "INCOME");
      const accTransferProjs = accProjs.filter(p => this.getProjectionType(p) === "TRANSFER");
      const expenseMeta = accExpenseProjs.reduce((s, p) => s + Number(p.plannedAmount), 0);
      const incomeMeta = accIncomeProjs.reduce((s, p) => s + Number(p.plannedAmount), 0);
      const transferMeta = accTransferProjs.reduce((s, p) => s + Number(p.plannedAmount), 0);

      const totalInActual = Number((incomeActual + accTransferInActual).toFixed(2));
      const totalOutActual = Number((actual + accTransferOutActual).toFixed(2));
      const netActual = Number((totalInActual - totalOutActual).toFixed(2));
      const netMeta = incomeMeta - expenseMeta - transferMeta;
      const netDiff = netActual - netMeta;
      const balInfo = this.getCheckingAccountBalanceInfo(acc.id, monthYear);

      return {
        acc,
        actual,
        incomeActual,
        accTransferInActual,
        accTransferOutActual,
        totalInActual,
        totalOutActual,
        expenseMeta,
        incomeMeta,
        transferMeta,
        netActual,
        netMeta,
        netDiff,
        balInfo
      };
    });

    const totalCheckingSummaryNetActual = checkingSummaryRows.reduce((s, r) => s + r.netActual, 0);
    const totalCheckingSummaryNetMeta = checkingSummaryRows.reduce((s, r) => s + r.netMeta, 0);
    const totalCheckingSummaryNetDiff = checkingSummaryRows.reduce((s, r) => s + r.netDiff, 0);
    const anyCheckingHasClosing = checkingSummaryRows.some(r => r.balInfo && r.balInfo.hasBalance);
    const totalCheckingClosingSum = checkingSummaryRows.reduce((s, r) => s + (r.balInfo && r.balInfo.hasBalance ? r.balInfo.closingBalance : r.netActual), 0);

    const checkingSummaryRowsHTML = checkingSummaryRows
      .map(row => {
        const owner = this.getUser(row.acc.ownerId);
        const b = row.balInfo;
        return `
          <tr class="border-b border-stone-200/70 hover:bg-stone-50 transition">
            <td class="py-2.5 px-2.5 sm:px-4">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <a
                  href="#checking-block-${row.acc.id}"
                  class="font-extrabold text-stone-900 hover:text-sky-800 text-xs sm:text-sm uppercase tracking-tight flex flex-wrap items-center gap-1.5"
                >
                  <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${row.acc.color || "#0ea5e9"}"></span>
                  <span class="break-words">${this.escapeHTML(row.acc.name)}</span>
                </a>
                <div class="flex items-center gap-1.5">
                  <span class="text-[10px] px-1.5 py-0.5 rounded bg-stone-100 text-stone-500 font-semibold">${owner.name}</span>
                  <button
                    type="button"
                    onclick="App.promptCheckingBalanceAdjustment('${row.acc.id}', '${monthYear}')"
                    class="px-1.5 py-0.5 rounded bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 text-[10px] font-bold transition cursor-pointer"
                    title="Conciliar saldo oficial do extrato bancário"
                  >
                    ⚖️ Saldo
                  </button>
                </div>
              </div>
              <div class="text-[10px] text-stone-500 mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                ${b && b.hasBalance ? `<span>Saldo Ant.: <strong class="text-stone-700 tabular-nums">${this.formatBRL(b.openingBalance)}</strong></span><span>•</span>` : ""}
                <span class="text-emerald-700 font-semibold tabular-nums">Entradas: +${this.formatBRL(row.totalInActual)}</span>
                <span>•</span>
                <span class="text-rose-700 font-semibold tabular-nums">Saídas: -${this.formatBRL(row.totalOutActual)}</span>
              </div>
            </td>
            <td class="py-2.5 px-2 sm:px-4 text-right w-36 sm:w-44 font-bold text-[10px] sm:text-xs whitespace-nowrap tabular-nums ${row.netActual >= 0 ? "text-lime-700" : "text-rose-600"}">
              ${row.netActual >= 0 ? "+" : ""}${this.formatBRL(row.netActual)}
            </td>
            <td class="py-2.5 px-2 sm:px-4 text-right w-36 sm:w-48 font-extrabold text-[10px] sm:text-sm whitespace-nowrap tabular-nums ${b && b.hasBalance ? (b.closingBalance >= 0 ? "text-sky-900" : "text-rose-600") : "text-stone-400"}">
              ${b && b.hasBalance
                ? `${this.formatBRL(b.closingBalance)} <div class="text-[9px] font-semibold text-emerald-700">✓ Extrato</div>`
                : `<button type="button" onclick="App.promptCheckingBalanceAdjustment('${row.acc.id}', '${monthYear}')" class="text-[10px] font-bold text-sky-700 hover:underline cursor-pointer">Definir saldo</button>`}
            </td>
          </tr>
        `;
      })
      .join("");

    // 2. Blocos de Cartão de Crédito Separados por Cartão (com árvore [+] por categoria)
    const creditCardsBlocksHTML = creditCards
      .map(card => {
        const cardTxs = monthTxs.filter(t => t.accountId === card.id);
        const cardTransferTxs = monthTransferTxs.filter(t => t.accountId === card.id);
        const cardProjs = monthProjs.filter(p => p.accountId === card.id);
        const metaInfo = this.getCardMetaInfo(monthYear, card.id);
        const cardActual = Number(cardTxs.reduce((s, t) => s + Number(t.amount), 0).toFixed(2));
        const cardPriorInvoicePayments = Number(cardTransferTxs.reduce((s, t) => s + Math.abs(Number(t.amount)), 0).toFixed(2));
        const cardBatches = (this.state.statementImports || [])
          .filter(b => b.accountId === card.id && b.competenceMonth === monthYear)
          .sort((a, b) => String(a.importedAt || "").localeCompare(String(b.importedAt || "")));
        const latestCardBatch = cardBatches.length > 0 ? cardBatches[cardBatches.length - 1] : null;
        const ofxCardInvoiceTotal = (latestCardBatch && typeof latestCardBatch.ledgerBalance === "number" && !isNaN(latestCardBatch.ledgerBalance))
          ? Math.abs(Number(latestCardBatch.ledgerBalance))
          : null;
        const isCardReconciled = ofxCardInvoiceTotal !== null && Math.abs(ofxCardInvoiceTotal - cardActual) <= 0.05;

        const activeCardItems = [];
        const archivedCardSubs = [];

        expenseSubcategories.forEach(sub => {
          const subTxs = cardTxs.filter(t => t.subcategoryId === sub.id);
          const subProjs = cardProjs.filter(p => p.subcategoryId === sub.id);
          const actual = subTxs.reduce((s, t) => s + Number(t.amount), 0);
          const meta = subProjs.reduce((s, p) => s + Number(p.plannedAmount), 0);

          if (subTxs.length > 0 || meta > 0) {
            const ownership = (subProjs[0] && subProjs[0].ownership) || (subTxs[0] && subTxs[0].ownership) || this.resolveDefaultOwnership(sub.id, card.ownerId);
            activeCardItems.push({
              sub,
              accountId: card.id,
              actual,
              meta,
              txs: subTxs,
              ownership
            });
          } else if (sub.defaultAccountId === card.id || !checkingIds.includes(sub.defaultAccountId)) {
            archivedCardSubs.push(sub);
          }
        });

        const displayCardItems = this.budgetGroupMode === "MACRO"
          ? this.groupBudgetItemsByMacro(card.id, activeCardItems)
          : activeCardItems;

        const cardDiff = metaInfo.effectiveMeta - cardActual;
        const modeLabel = window.StatementParser
          ? window.StatementParser.getCompetenceModeLabel(card.competenceOffset)
          : "Mês da virada";
        const vCardsCount = Array.isArray(card.virtualCards) ? card.virtualCards.length : 0;

        return `
          <div id="card-block-${card.id}" class="oli-card rounded-3xl overflow-hidden shadow-xs">
            <!-- Cabeçalho do Cartão -->
            <div class="px-5 py-4 bg-stone-50/90 border-b border-stone-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div class="flex items-center gap-3">
                <span class="w-3.5 h-3.5 rounded-full shrink-0" style="background:${card.color}"></span>
                <div>
                  <div class="flex items-center gap-2 flex-wrap">
                    <h3 class="font-extrabold text-stone-900 text-sm sm:text-base uppercase tracking-tight">${card.name}</h3>
                    <span class="text-[11px] px-2 py-0.5 rounded-full bg-stone-200/75 text-stone-700 font-bold">
                      Vira dia ${card.closingDay || 9} • ${modeLabel}
                    </span>
                    ${isCardReconciled ? `<span class="text-[10px] px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200 font-extrabold">✓ Fatura conciliada com OFX</span>` : ""}
                    ${vCardsCount > 0 ? `<span class="text-[11px] px-2 py-0.5 rounded-full bg-lime-100 text-lime-800 font-semibold" title="${(card.virtualCards || []).join(", ")}">${vCardsCount} cartões na conta</span>` : ""}
                  </div>
                </div>
              </div>

              <div class="flex flex-wrap items-center gap-2 self-start sm:self-center">
                ${this.buildTreeSearchInputHTML(card.id, "Filtrar no cartão...")}
                <button
                  type="button"
                  onclick="App.expandAllTrees(true, '${card.id}')"
                  class="px-2.5 py-1 rounded-lg bg-white border border-stone-200 hover:border-lime-600 text-stone-600 text-[11px] font-bold transition"
                >
                  Expandir [+]
                </button>
                <button
                  type="button"
                  onclick="App.expandAllTrees(false, '${card.id}')"
                  class="px-2.5 py-1 rounded-lg bg-white border border-stone-200 hover:border-lime-600 text-stone-600 text-[11px] font-bold transition"
                >
                  Recolher [-]
                </button>
              </div>
            </div>

            <!-- Tabela de Categorias Ativas do Cartão -->
            <div class="w-full overflow-x-hidden">
              <table class="w-full table-fixed text-left border-collapse">
                <thead>
                  <tr class="border-b border-stone-200/80 text-[10px] sm:text-[11px] font-extrabold uppercase text-stone-400 bg-white">
                    <th class="py-2.5 px-2 sm:px-4 w-auto">Categoria do Cartão</th>
                    <th class="py-2.5 px-1 sm:px-3 text-right w-[90px] sm:w-44 whitespace-nowrap">Realizado</th>
                    <th class="py-2.5 px-1 sm:px-3 text-right w-10 sm:w-14 whitespace-nowrap"></th>
                  </tr>
                </thead>
                <tbody>
                  ${this.buildCategoryTreeRowsHTML(card.id, displayCardItems, monthYear)}
                </tbody>
                <tfoot>
                  <tr class="bg-emerald-100/70 border-t-2 border-emerald-300/80 font-extrabold text-stone-900 text-[10px] sm:text-sm">
                    <td class="py-3 px-2 sm:px-4 uppercase tracking-wide break-words">
                      TOTAL DA FATURA — ${card.name.split("(")[0].trim()}
                      ${ofxCardInvoiceTotal !== null && Math.abs(ofxCardInvoiceTotal - cardActual) > 0.004 && Math.abs(ofxCardInvoiceTotal - cardActual) <= 0.05 ? `<span class="block text-[10px] font-semibold text-emerald-900/75 normal-case">OFX: ${this.formatBRL(ofxCardInvoiceTotal)}</span>` : ""}
                    </td>
                    <td class="py-3 px-1 sm:px-3 text-right whitespace-nowrap tabular-nums">${this.formatBRL(cardActual)}</td>
                    <td class="py-3 px-1 sm:px-3 text-right"></td>
                  </tr>
                  ${cardTransferTxs.length > 0 ? `
                    <tr class="bg-stone-50/90 border-t border-stone-200/80 text-[10px] sm:text-xs text-stone-500">
                      <td class="py-2 px-2 sm:px-4">
                        <span class="font-semibold text-stone-600">↳ Pagamento fatura anterior (${cardTransferTxs.length})</span>
                      </td>
                      <td class="py-2 px-1 sm:px-3 text-right font-bold text-sky-700 whitespace-nowrap tabular-nums">+${this.formatBRL(cardPriorInvoicePayments)}</td>
                      <td class="py-2 px-1 sm:px-3 text-right"></td>
                    </tr>
                  ` : ""}
                </tfoot>
              </table>
            </div>

            <!-- Gaveta de Categorias Arquivadas do Cartão -->
            ${this.buildArchiveDrawerHTML(`archive__${card.id}`, card.id, archivedCardSubs)}
          </div>
        `;
      })
      .join("");

    // 3. Blocos de Contas Correntes Separados por Conta e Categoria
    const checkingAccountsBlocksHTML = checkingAccounts
      .map(acc => {
        const accTxs = monthTxs.filter(t => t.accountId === acc.id);
        const accIncomeTxs = monthIncomeTxs.filter(t => t.accountId === acc.id);
        const accTransferTxs = monthTransferTxs.filter(t => t.accountId === acc.id);
        const accProjs = monthProjs.filter(p => p.accountId === acc.id);
        const accActual = accTxs.reduce((s, t) => s + Number(t.amount), 0);
        const accIncomeActual = accIncomeTxs.reduce((s, t) => s + Number(t.amount), 0);
        const accTransferInActual = accTransferTxs.filter(t => this.getTransferDirection(t) === "IN").reduce((s, t) => s + Math.abs(Number(t.amount)), 0);
        const accTransferOutActual = accTransferTxs.filter(t => this.getTransferDirection(t) === "OUT").reduce((s, t) => s + Math.abs(Number(t.amount)), 0);

        const accExpenseProjs = accProjs.filter(p => this.getProjectionType(p) === "EXPENSE");
        const accIncomeProjs = accProjs.filter(p => this.getProjectionType(p) === "INCOME");
        const accTransferProjs = accProjs.filter(p => this.getProjectionType(p) === "TRANSFER");
        const accExpenseMeta = accExpenseProjs.reduce((s, p) => s + Number(p.plannedAmount), 0);
        const accIncomeMeta = accIncomeProjs.reduce((s, p) => s + Number(p.plannedAmount), 0);
        const accTransferMeta = accTransferProjs.reduce((s, p) => s + Number(p.plannedAmount), 0);

        const totalInActual = Number((accIncomeActual + accTransferInActual).toFixed(2));
        const totalOutActual = Number((accActual + accTransferOutActual).toFixed(2));
        const netActual = Number((totalInActual - totalOutActual).toFixed(2));
        const netMeta = accIncomeMeta - accExpenseMeta - accTransferMeta;
        const netDiff = netActual - netMeta;
        const balInfo = this.getCheckingAccountBalanceInfo(acc.id, monthYear);

        const owner = this.getUser(acc.ownerId);

        const activeAccItems = [];
        const archivedAccSubs = [];

        incomeSubcategories.forEach(sub => {
          const subTxs = accIncomeTxs.filter(t => t.subcategoryId === sub.id);
          const subProjs = accProjs.filter(p => p.subcategoryId === sub.id);
          const actual = subTxs.reduce((s, t) => s + Number(t.amount), 0);
          const meta = subProjs.reduce((s, p) => s + Number(p.plannedAmount), 0);
          if (subTxs.length > 0 || meta > 0) {
            const ownership = (subProjs[0] && subProjs[0].ownership) || (subTxs[0] && subTxs[0].ownership) || this.resolveDefaultOwnership(sub.id, acc.ownerId);
            activeAccItems.push({
              sub,
              accountId: acc.id,
              actual,
              meta,
              txs: subTxs,
              ownership
            });
          }
        });

        expenseSubcategories.forEach(sub => {
          const subTxs = accTxs.filter(t => t.subcategoryId === sub.id);
          const subProjs = accProjs.filter(p => p.subcategoryId === sub.id);
          const actual = subTxs.reduce((s, t) => s + Number(t.amount), 0);
          const meta = subProjs.reduce((s, p) => s + Number(p.plannedAmount), 0);

          if (subTxs.length > 0 || meta > 0) {
            const ownership = (subProjs[0] && subProjs[0].ownership) || (subTxs[0] && subTxs[0].ownership) || this.resolveDefaultOwnership(sub.id, acc.ownerId);
            activeAccItems.push({
              sub,
              accountId: acc.id,
              actual,
              meta,
              txs: subTxs,
              ownership
            });
          } else if (sub.defaultAccountId === acc.id || checkingIds.includes(sub.defaultAccountId)) {
            archivedAccSubs.push(sub);
          }
        });

        transferSubcategories.forEach(sub => {
          const subTxs = accTransferTxs.filter(t => t.subcategoryId === sub.id);
          const subProjs = accProjs.filter(p => p.subcategoryId === sub.id);
          const meta = subProjs.reduce((s, p) => s + Number(p.plannedAmount), 0);
          if (subTxs.length > 0 || meta > 0) {
            const ownership = (subProjs[0] && subProjs[0].ownership) || (subTxs[0] && subTxs[0].ownership) || this.resolveDefaultOwnership(sub.id, acc.ownerId);
            const inSum = subTxs.filter(t => this.getTransferDirection(t) === "IN").reduce((s, t) => s + Number(t.amount), 0);
            const outSum = subTxs.filter(t => this.getTransferDirection(t) === "OUT").reduce((s, t) => s + Number(t.amount), 0);
            const netTransfer = inSum - outSum;
            activeAccItems.push({
              sub,
              accountId: acc.id,
              actual: netTransfer,
              meta,
              txs: subTxs,
              ownership,
              isTransfer: true
            });
          } else if (sub.defaultAccountId === acc.id || checkingIds.includes(sub.defaultAccountId)) {
            archivedAccSubs.push(sub);
          }
        });

        const matchedTransferSubIds = new Set(transferSubcategories.map(s => s.id));
        const orphanTransferTxs = accTransferTxs.filter(t => !matchedTransferSubIds.has(t.subcategoryId));
        if (orphanTransferTxs.length > 0) {
          const fallbackSub = transferSubcategories[0] || { id: "sub_transf_propria", categoryId: "cat_transferencia", name: "Transferência entre Contas Próprias" };
          const existingTransferItem = activeAccItems.find(i => i.sub.id === fallbackSub.id);
          const orphanIn = orphanTransferTxs.filter(t => this.getTransferDirection(t) === "IN").reduce((s, t) => s + Number(t.amount), 0);
          const orphanOut = orphanTransferTxs.filter(t => this.getTransferDirection(t) === "OUT").reduce((s, t) => s + Number(t.amount), 0);
          const orphanNet = orphanIn - orphanOut;
          if (existingTransferItem) {
            existingTransferItem.txs.push(...orphanTransferTxs);
            existingTransferItem.actual += orphanNet;
          } else {
            activeAccItems.push({
              sub: fallbackSub,
              accountId: acc.id,
              actual: orphanNet,
              meta: 0,
              txs: orphanTransferTxs,
              ownership: (orphanTransferTxs[0] && orphanTransferTxs[0].ownership) || this.resolveDefaultOwnership(fallbackSub.id, acc.ownerId),
              isTransfer: true
            });
          }
        }

        const displayAccItems = this.budgetGroupMode === "MACRO"
          ? this.groupBudgetItemsByMacro(acc.id, activeAccItems)
          : activeAccItems;

        return `
          <div id="checking-block-${acc.id}" class="oli-card rounded-3xl overflow-hidden shadow-xs">
            <div class="px-5 py-4 bg-stone-50/90 border-b border-stone-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div class="flex items-center gap-3">
                <span class="w-3.5 h-3.5 rounded-full shrink-0" style="background:${acc.color || "#0ea5e9"}"></span>
                <div class="flex items-center gap-2 flex-wrap">
                  <h3 class="font-extrabold text-stone-900 text-sm sm:text-base uppercase tracking-tight">${this.escapeHTML(acc.name)}</h3>
                  <span class="text-[11px] px-2 py-0.5 rounded-full bg-stone-200/75 text-stone-700 font-bold">
                    Conta Corrente • ${owner.name}
                  </span>
                  ${balInfo && balInfo.hasBalance ? `<span class="text-[10px] px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200 font-extrabold">✓ Conciliada c/ extrato</span>` : ""}
                </div>
              </div>

              <div class="flex flex-wrap items-center gap-2 self-start sm:self-center">
                ${this.buildTreeSearchInputHTML(acc.id, "Filtrar na conta...")}
                <button
                  type="button"
                  onclick="App.promptCheckingBalanceAdjustment('${acc.id}', '${monthYear}')"
                  class="px-2.5 py-1 rounded-lg bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-800 text-[11px] font-bold transition cursor-pointer"
                  title="Definir ou revisar o Saldo Inicial / Final do extrato bancário"
                >
                  ⚖️ Saldo Extrato
                </button>
                <button
                  type="button"
                  onclick="App.expandAllTrees(true, '${acc.id}')"
                  class="px-2.5 py-1 rounded-lg bg-white border border-stone-200 hover:border-lime-600 text-stone-600 text-[11px] font-bold transition"
                >
                  Expandir [+]
                </button>
                <button
                  type="button"
                  onclick="App.expandAllTrees(false, '${acc.id}')"
                  class="px-2.5 py-1 rounded-lg bg-white border border-stone-200 hover:border-lime-600 text-stone-600 text-[11px] font-bold transition"
                >
                  Recolher [-]
                </button>
              </div>
            </div>

            <div class="w-full overflow-x-hidden">
              <table class="w-full table-fixed text-left border-collapse">
                <thead>
                  <tr class="border-b border-stone-200/80 text-[10px] sm:text-[11px] font-extrabold uppercase text-stone-400 bg-white">
                    <th class="py-2.5 px-2 sm:px-4 w-auto">Categoria da Conta Corrente</th>
                    <th class="py-2.5 px-1 sm:px-3 text-right w-[90px] sm:w-44 whitespace-nowrap">Realizado</th>
                    <th class="py-2.5 px-1 sm:px-3 text-right w-10 sm:w-14 whitespace-nowrap"></th>
                  </tr>
                </thead>
                <tbody>
                  ${this.buildCategoryTreeRowsHTML(acc.id, displayAccItems, monthYear)}
                </tbody>
                <tfoot>
                  <tr class="bg-stone-50/90 border-t border-stone-200 text-[10px] sm:text-xs text-stone-600">
                    <td class="py-2 px-2 sm:px-4" colspan="2">
                      <div class="flex flex-wrap items-center justify-between gap-2">
                        <div class="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                          ${balInfo && balInfo.hasBalance ? `<span>Saldo Anterior: <strong class="text-stone-800 tabular-nums">${this.formatBRL(balInfo.openingBalance)}</strong></span>` : ""}
                          <span class="text-emerald-700 font-semibold tabular-nums">Entradas (+): +${this.formatBRL(totalInActual)}</span>
                          <span class="text-rose-700 font-semibold tabular-nums">Saídas (-): -${this.formatBRL(totalOutActual)}</span>
                        </div>
                        <span class="font-bold ${netActual >= 0 ? "text-lime-800" : "text-rose-700"} tabular-nums">
                          Movimentação do Mês: ${netActual >= 0 ? "+" : ""}${this.formatBRL(netActual)}
                        </span>
                      </div>
                    </td>
                    <td class="py-2 px-1 sm:px-3"></td>
                  </tr>
                  <tr class="bg-sky-100/70 border-t-2 border-sky-300/80 font-extrabold text-stone-900 text-[10px] sm:text-sm">
                    <td class="py-3 px-2 sm:px-4 uppercase tracking-wide break-words">
                      ${balInfo && balInfo.hasBalance ? `SALDO FINAL NO EXTRATO — ${this.escapeHTML(acc.name)}` : `MOVIMENTAÇÃO LÍQUIDA — ${this.escapeHTML(acc.name)}`}
                    </td>
                    <td class="py-3 px-1 sm:px-3 text-right whitespace-nowrap tabular-nums ${(balInfo && balInfo.hasBalance ? balInfo.closingBalance : netActual) >= 0 ? "text-sky-900" : "text-rose-700"}">
                      ${balInfo && balInfo.hasBalance
                        ? this.formatBRL(balInfo.closingBalance)
                        : `${netActual >= 0 ? "+" : ""}${this.formatBRL(netActual)}`}
                    </td>
                    <td class="py-3 px-1 sm:px-3 text-right"></td>
                  </tr>
                </tfoot>
              </table>
            </div>

            ${this.buildArchiveDrawerHTML(`archive__${acc.id}`, acc.id, archivedAccSubs)}
          </div>
        `;
      })
      .join("");

    // Retorno Completo: Receitas + Despesas Totais + Cartões + Resumo/Detalhamento Contas Correntes
    return `
      <!-- ================================================================ -->
      <!-- RECEITAS DO MÊS                                                  -->
      <!-- ================================================================ -->
      <div class="oli-card rounded-3xl overflow-hidden shadow-xs border-lime-200/90">
        <div class="px-5 py-4 bg-lime-50/70 border-b border-lime-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h3 class="font-extrabold text-stone-900 text-sm sm:text-base uppercase tracking-tight">
            Receitas
          </h3>
          <div class="flex items-center gap-2 self-start sm:self-center">
            ${this.buildTreeSearchInputHTML("ALL_INCOME", "Filtrar receitas...")}
          </div>
        </div>

        <div class="w-full overflow-x-auto">
          <table class="w-full ${this.showSimulationColumn ? "min-w-[460px] sm:min-w-0" : ""} table-fixed text-left border-collapse">
            <thead>
              <tr class="border-b border-stone-200/80 text-[10px] sm:text-[11px] font-extrabold uppercase text-stone-400 bg-white">
                <th class="py-2.5 px-2 sm:px-4 w-auto">Categoria</th>
                <th class="py-2.5 px-1 sm:px-3 text-right w-[78px] sm:w-32 whitespace-nowrap">Realizado</th>
                <th class="py-2.5 px-1 sm:px-3 text-right w-[88px] sm:w-36 whitespace-nowrap">Meta</th>
                ${this.showSimulationColumn ? `<th class="py-2.5 px-1 sm:px-3 text-right w-[88px] sm:w-36 whitespace-nowrap text-violet-800">🧪 Simulação</th>` : ""}
                <th class="py-2.5 px-1.5 sm:px-4 text-right w-[86px] sm:w-32 whitespace-nowrap">Saldo</th>
              </tr>
            </thead>
            <tbody>
              ${this.buildCategoryTreeRowsHTML("ALL_INCOME", displayIncomeItems, monthYear)}
            </tbody>
            <tfoot>
              <tr class="bg-lime-900 text-white font-extrabold text-[10px] sm:text-sm">
                <td class="py-3 px-2 sm:px-4 uppercase tracking-wider break-words">TOTAL RECEITAS</td>
                <td class="py-3 px-1 sm:px-3 text-right text-lime-200 whitespace-nowrap tabular-nums">${this.formatBRL(totalIncomeActual)}</td>
                <td class="py-3 px-1 sm:px-3 text-right text-stone-200 whitespace-nowrap tabular-nums">${this.formatBRL(totalIncomeMeta)}</td>
                ${this.showSimulationColumn ? `<td class="py-3 px-1 sm:px-3 text-right text-violet-200 whitespace-nowrap tabular-nums">${this.formatBRL(totalIncomeSim)}</td>` : ""}
                <td class="py-3 px-1.5 sm:px-4 text-right whitespace-nowrap tabular-nums ${totalIncomeDiff >= 0 ? "text-lime-300" : "text-rose-300"}">
                  ${totalIncomeDiff >= 0 ? "+" : ""}${this.formatBRL(totalIncomeDiff)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        ${this.buildArchiveDrawerHTML("archive__ALL_INCOME", "ALL_INCOME", archivedIncomeSubs)}
      </div>

      <!-- ================================================================ -->
      <!-- DESPESAS TOTAIS (TODAS AS FORMAS DE PAGAMENTO POR CATEGORIA)     -->
      <!-- ================================================================ -->
      <div class="oli-card rounded-3xl overflow-hidden shadow-xs border-stone-300/80">
        <div class="px-5 py-4 bg-stone-100/90 border-b border-stone-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div class="flex items-center gap-2 flex-wrap">
            <h3 class="font-extrabold text-stone-900 text-sm sm:text-base uppercase tracking-tight">
              Despesas Totais
            </h3>
            <button
              type="button"
              onclick="App.importCategoriesFromPreviousMonth()"
              class="px-2.5 py-1 rounded-lg bg-white border border-stone-200 hover:border-lime-600 text-stone-600 hover:text-lime-900 text-[11px] font-bold flex items-center gap-1 transition cursor-pointer shadow-2xs"
              title="Trazer categorias macro do mês anterior com valores zerados"
            >
              <i data-lucide="copy-plus" class="w-3.5 h-3.5 text-lime-700"></i>
              <span>Trazer do Mês Anterior</span>
            </button>
          </div>
          <div class="flex items-center gap-2 self-start sm:self-center">
            ${this.buildTreeSearchInputHTML("ALL_ACCOUNTS", "Filtrar despesas totais...")}
          </div>
        </div>

        <div class="w-full overflow-x-auto">
          <table class="w-full ${this.showSimulationColumn ? "min-w-[460px] sm:min-w-0" : ""} table-fixed text-left border-collapse">
            <thead>
              <tr class="border-b border-stone-200/80 text-[10px] sm:text-[11px] font-extrabold uppercase text-stone-400 bg-white">
                <th class="py-2.5 px-2 sm:px-4 w-auto">Categoria</th>
                <th class="py-2.5 px-1 sm:px-3 text-right w-[78px] sm:w-32 whitespace-nowrap">Realizado</th>
                <th class="py-2.5 px-1 sm:px-3 text-right w-[88px] sm:w-36 whitespace-nowrap">Meta</th>
                ${this.showSimulationColumn ? `<th class="py-2.5 px-1 sm:px-3 text-right w-[88px] sm:w-36 whitespace-nowrap text-violet-800">🧪 Simulação</th>` : ""}
                <th class="py-2.5 px-1.5 sm:px-4 text-right w-[86px] sm:w-32 whitespace-nowrap">Saldo</th>
              </tr>
            </thead>
            <tbody>
              ${this.buildCategoryTreeRowsHTML("ALL_ACCOUNTS", displayConsolidatedItems, monthYear)}
            </tbody>
            <tfoot>
              <tr class="bg-stone-900 text-white font-extrabold text-[10px] sm:text-sm">
                <td class="py-3.5 px-2 sm:px-4 uppercase tracking-wider break-words">TOTAL DESPESAS</td>
                <td class="py-3.5 px-1 sm:px-3 text-right text-amber-300 whitespace-nowrap tabular-nums">${this.formatBRL(grandTotalAllActual)}</td>
                <td class="py-3.5 px-1 sm:px-3 text-right text-stone-200 whitespace-nowrap tabular-nums">${this.formatBRL(grandTotalAllMeta)}</td>
                ${this.showSimulationColumn ? `<td class="py-3.5 px-1 sm:px-3 text-right text-violet-300 whitespace-nowrap tabular-nums">${this.formatBRL(grandTotalAllSim)}</td>` : ""}
                <td class="py-3.5 px-1.5 sm:px-4 text-right whitespace-nowrap tabular-nums ${grandTotalDiff >= 0 ? "text-lime-300" : "text-rose-300"}">
                  ${grandTotalDiff >= 0 ? "+" : ""}${this.formatBRL(grandTotalDiff)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        ${this.buildArchiveDrawerHTML("archive__ALL_ACCOUNTS", "ALL_ACCOUNTS", archivedConsolidatedSubs)}
      </div>

      <!-- ================================================================ -->
      <!-- SALDO GERAL DO MÊS (RECEITAS X DESPESAS TOTAIS)                  -->
      <!-- ================================================================ -->
      <div class="oli-card rounded-3xl p-5 sm:p-6 bg-gradient-to-br from-stone-900 via-stone-850 to-stone-900 text-white shadow-md border border-stone-700/80 space-y-4">
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-stone-700/60 pb-3">
          <div class="flex items-center gap-2.5 flex-wrap">
            <div class="w-8 h-8 rounded-xl bg-lime-500/20 text-lime-400 flex items-center justify-center font-extrabold text-sm border border-lime-500/30">
              <i data-lucide="scale" class="w-4 h-4"></i>
            </div>
            <div>
              <h3 class="text-sm sm:text-base font-extrabold tracking-tight text-white">
                Saldo Geral do Mês
              </h3>
            </div>
          </div>

          <div class="flex items-center gap-2 self-start sm:self-center flex-wrap">
            <button
              type="button"
              onclick="App.toggleSimulationColumn()"
              class="px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer shadow-xs ${this.showSimulationColumn ? "bg-violet-600 hover:bg-violet-700 text-white border border-violet-500" : "bg-stone-800 hover:bg-stone-700 text-stone-200 border border-stone-700"}"
            >
              <i data-lucide="flask-conical" class="w-3.5 h-3.5 ${this.showSimulationColumn ? "text-white" : "text-violet-400"}"></i>
              <span>${this.showSimulationColumn ? "Simulação Ativa" : "Ativar Simulação"}</span>
            </button>

            ${this.showSimulationColumn ? `
              <button
                type="button"
                onclick="App.toggleSimulationAddInstallments()"
                class="px-2.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer shadow-xs ${this.simulationAddInstallments ? "bg-violet-600 hover:bg-violet-700 text-white border border-violet-400" : "bg-stone-800 hover:bg-stone-700 text-stone-200 border border-stone-700"}"
                title="Somar as parcelas de compras parceladas deste mês à simulação de cada categoria"
              >
                <i data-lucide="layers" class="w-3.5 h-3.5 ${this.simulationAddInstallments ? "text-white" : "text-violet-400"}"></i>
                <span>${this.simulationAddInstallments ? "Parcelas Somadas" : "+ Somar Parcelas"}</span>
                <span class="text-[10px] px-1.5 py-0.5 rounded-full ${this.simulationAddInstallments ? "bg-violet-800 text-violet-100" : "bg-stone-700 text-stone-300"} font-extrabold whitespace-nowrap">
                  +${this.formatBRL(instSummary.total)}
                </span>
              </button>

              <button
                type="button"
                onclick="App.resetSimulationToMeta()"
                class="px-2.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1 bg-stone-800 hover:bg-stone-700 text-stone-300 hover:text-white border border-stone-700 transition cursor-pointer"
                title="Resetar todos os valores simulados para as Metas planejadas deste mês"
              >
                <i data-lucide="rotate-ccw" class="w-3.5 h-3.5 text-stone-400"></i>
                <span>Resetar p/ Metas</span>
              </button>
            ` : ""}
          </div>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-3 gap-3 sm:gap-4">
          <!-- Card 1: Saldo Realizado -->
          <div class="rounded-2xl p-4 bg-stone-800/80 border border-stone-700 flex flex-col justify-between space-y-2">
            <div class="flex items-center justify-between text-xs">
              <span class="font-bold text-stone-400 uppercase tracking-wider text-[10px]">Saldo Realizado</span>
              <span class="text-[10px] font-bold px-2 py-0.5 rounded-full ${netActual >= 0 ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30" : "bg-rose-500/20 text-rose-300 border border-rose-500/30"}">
                ${netActual >= 0 ? "Superávit Efetivo" : "Déficit Efetivo"}
              </span>
            </div>
            <div class="text-xl sm:text-2xl font-black tabular-nums tracking-tight ${netActual >= 0 ? "text-emerald-400" : "text-rose-400"}">
              ${netActual >= 0 ? "+" : ""}${this.formatBRL(netActual)}
            </div>
            <div class="text-[11px] text-stone-400 flex items-center justify-between pt-1 border-t border-stone-700/60 font-medium">
              <span>Receitas: <strong class="text-lime-300">${this.formatBRL(totalIncomeActual)}</strong></span>
              <span>Despesas: <strong class="text-amber-300">${this.formatBRL(grandTotalAllActual)}</strong></span>
            </div>
          </div>

          <!-- Card 2: Saldo da Meta (Planejado) -->
          <div class="rounded-2xl p-4 bg-stone-800/80 border border-stone-700 flex flex-col justify-between space-y-2">
            <div class="flex items-center justify-between text-xs">
              <span class="font-bold text-stone-400 uppercase tracking-wider text-[10px]">Saldo da Meta (Planejado)</span>
              <span class="text-[10px] font-bold px-2 py-0.5 rounded-full ${netMeta >= 0 ? "bg-lime-500/20 text-lime-300 border border-lime-500/30" : "bg-amber-500/20 text-amber-300 border border-amber-500/30"}">
                ${netMeta >= 0 ? "Planejado Positivo" : "Planejado Negativo"}
              </span>
            </div>
            <div class="text-xl sm:text-2xl font-black tabular-nums tracking-tight ${netMeta >= 0 ? "text-lime-300" : "text-amber-300"}">
              ${netMeta >= 0 ? "+" : ""}${this.formatBRL(netMeta)}
            </div>
            <div class="text-[11px] text-stone-400 flex items-center justify-between pt-1 border-t border-stone-700/60 font-medium">
              <span>Receitas: <strong class="text-stone-300">${this.formatBRL(totalIncomeMeta)}</strong></span>
              <span>Despesas: <strong class="text-stone-300">${this.formatBRL(grandTotalAllMeta)}</strong></span>
            </div>
          </div>

          <!-- Card 3: Saldo Simulado (Cenários) -->
          <div class="rounded-2xl p-4 ${this.showSimulationColumn ? "bg-violet-950/40 border-violet-700/80" : "bg-stone-800/50 border-stone-700/60"} border flex flex-col justify-between space-y-2 transition">
            <div class="flex items-center justify-between text-xs">
              <span class="font-bold ${this.showSimulationColumn ? "text-violet-300" : "text-stone-400"} uppercase tracking-wider text-[10px] flex items-center gap-1">
                <i data-lucide="flask-conical" class="w-3 h-3 text-violet-400"></i>
                <span>Saldo Simulado (Cenário)</span>
              </span>
              <span class="text-[10px] font-bold px-2 py-0.5 rounded-full ${this.showSimulationColumn ? (netSim >= 0 ? "bg-violet-500/30 text-violet-200 border border-violet-500/40" : "bg-rose-500/25 text-rose-300 border border-rose-500/30") : "bg-stone-700 text-stone-400"}">
                ${this.showSimulationColumn ? (netSim >= 0 ? "Cenário Superávit" : "Cenário Déficit") : "Opcional"}
              </span>
            </div>
            <div class="text-xl sm:text-2xl font-black tabular-nums tracking-tight ${this.showSimulationColumn ? (netSim >= 0 ? "text-violet-300" : "text-rose-400") : "text-stone-500"}">
              ${this.showSimulationColumn ? `${netSim >= 0 ? "+" : ""}${this.formatBRL(netSim)}` : "—"}
            </div>
            <div class="text-[11px] ${this.showSimulationColumn ? "text-violet-300/80" : "text-stone-500"} flex items-center justify-between pt-1 border-t ${this.showSimulationColumn ? "border-violet-800/60" : "border-stone-700/60"} font-medium">
              ${this.showSimulationColumn ? `
                <div class="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 w-full">
                  <span>vs Meta: <strong class="${diffSimVsMeta >= 0 ? "text-emerald-400" : "text-rose-400"}">${diffSimVsMeta >= 0 ? "+" : ""}${this.formatBRL(diffSimVsMeta)}</strong></span>
                  ${this.simulationAddInstallments && instSummary.total > 0 ? `<span>• Parc: <strong class="text-violet-300 font-bold">+${this.formatBRL(instSummary.total)}</strong></span>` : ""}
                  <span>vs Real: <strong class="${(netSim - netActual) >= 0 ? "text-emerald-400" : "text-rose-400"}">${(netSim - netActual) >= 0 ? "+" : ""}${this.formatBRL(netSim - netActual)}</strong></span>
                </div>
              ` : `
                <button type="button" onclick="App.toggleSimulationColumn()" class="text-violet-400 hover:text-violet-300 underline font-bold cursor-pointer">
                  Ativar simulação
                </button>
              `}
            </div>
          </div>
        </div>
      </div>

      <!-- ================================================================ -->
      <!-- DETALHAMENTO POR CARTÃO DE CRÉDITO                               -->
      <!-- ================================================================ -->
      <div class="pt-2 space-y-5">
        <div class="flex items-center justify-between px-1">
          <h3 class="text-sm sm:text-base font-extrabold text-stone-900 uppercase tracking-tight">
            Cartões de Crédito
          </h3>
        </div>

        ${creditCardsBlocksHTML}
      </div>

      <!-- ================================================================ -->
      <!-- RESUMO E DETALHAMENTO POR CONTA CORRENTE                         -->
      <!-- ================================================================ -->
      <div class="pt-2 space-y-5">
        <div class="flex items-center justify-between px-1">
          <h3 class="text-sm sm:text-base font-extrabold text-stone-900 uppercase tracking-tight">
            Contas Correntes
          </h3>
        </div>

        <div class="oli-card rounded-3xl overflow-hidden shadow-xs border-sky-200/90">
          <div class="px-5 py-4 bg-sky-50/70 border-b border-sky-200/80 flex items-center justify-between gap-2">
            <h3 class="font-extrabold text-stone-900 text-sm sm:text-base uppercase tracking-tight">
              Resumo das Contas Correntes
            </h3>
          </div>

          <div class="w-full overflow-x-hidden">
            <table class="w-full table-fixed text-left border-collapse">
              <thead>
                <tr class="border-b border-stone-200/80 text-[10px] sm:text-[11px] font-extrabold uppercase text-stone-400 bg-white">
                  <th class="py-2.5 px-2 sm:px-4 w-auto">Conta Corrente</th>
                  <th class="py-2.5 px-1 sm:px-4 text-right w-36 sm:w-44 whitespace-nowrap">Mov. do Mês</th>
                  <th class="py-2.5 px-1 sm:px-4 text-right w-36 sm:w-48 whitespace-nowrap">Saldo Final (Extrato)</th>
                </tr>
              </thead>
              <tbody>
                ${checkingSummaryRowsHTML}
              </tbody>
              <tfoot>
                <tr class="bg-sky-900 text-white font-extrabold text-[10px] sm:text-sm">
                  <td class="py-3 px-2 sm:px-4 uppercase tracking-wider break-words">TOTAL CONTAS CORRENTES</td>
                  <td class="py-3 px-1 sm:px-4 text-right whitespace-nowrap tabular-nums ${totalCheckingSummaryNetActual >= 0 ? "text-lime-300" : "text-rose-300"}">
                    ${totalCheckingSummaryNetActual >= 0 ? "+" : ""}${this.formatBRL(totalCheckingSummaryNetActual)}
                  </td>
                  <td class="py-3 px-1 sm:px-4 text-right whitespace-nowrap tabular-nums ${totalCheckingClosingSum >= 0 ? "text-sky-200" : "text-rose-300"}">
                    ${anyCheckingHasClosing ? this.formatBRL(totalCheckingClosingSum) : "—"}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>

        ${checkingAccountsBlocksHTML}
      </div>
    `;
  },

  renderProjectionsTab(summary, monthYear) {
    document.querySelectorAll("[data-budget-mode]").forEach(btn => {
      const m = btn.getAttribute("data-budget-mode");
      const active = m === (this.budgetGroupMode || "MACRO");
      btn.className = `px-3 py-1.5 rounded-lg font-bold transition ${
        active ? "bg-white text-stone-900 shadow-2xs" : "text-stone-500 hover:text-stone-900"
      }`;
    });
    const container = document.getElementById("projections-groups-container");
    if (!container) return;
    container.innerHTML = this.buildStructuredBudgetHTML(monthYear);
    this.updateSimulationButtonUI();
    if (!this._batchRenderingTab) {
      this.refreshLucideIcons(container);
    }
  },

  // ==========================================================================
  // ABA 2.2: TELA DE CONTAS PARCELADAS (BARRAS DE PROGRESSO + CATEGORIAS)
  // ==========================================================================
  setInstallmentGroupMode(mode) {
    this.installmentGroupMode = mode || "CATEGORY";
    this.renderInstallmentsTab(this.state.settings.activeMonth);
  },

  getInstallmentBaseName(desc) {
    return (desc || "")
      .replace(/\s*-?\s*(?:PARC(?:ELA)?\s*)?\d{1,2}\s*\/\s*\d{1,2}\s*$/i, "")
      .trim();
  },

  buildInstallmentSeries(monthYear) {
    const userFilter = this.activeUserFilter;
    const allInstTxs = (this.state.transactions || []).filter(tx => {
      if (!tx || tx.type !== "EXPENSE" || this.isInternalOrInvoiceTransfer(tx) || (Number(tx.installmentTotal) || 1) <= 1) return false;
      if (tx.subcategoryId === "sub_financiamento_imob" || (tx.importHash && tx.importHash.startsWith("fin_"))) return false;
      if (userFilter === "bruno") return tx.paidByUserId === "bruno" || tx.ownership === "INDIVIDUAL_BRUNO";
      if (userFilter === "nubia") return tx.paidByUserId === "nubia" || tx.ownership === "INDIVIDUAL_NUBIA";
      return true;
    });

    const monthToInt = (ym) => {
      if (!ym || !/^\d{4}-\d{2}$/.test(ym)) return 2026 * 12 + 11;
      const [y, m] = ym.split("-").map(Number);
      return y * 12 + m;
    };

    const seriesMap = new Map();
    for (const tx of allInstTxs) {
      const total = Number(tx.installmentTotal) || 1;
      const current = Number(tx.installmentCurrent) || 1;
      const baseName = this.getInstallmentBaseName(tx.description);
      const normBase = window.StatementParser
        ? window.StatementParser.normalizeText(baseName)
        : baseName.toUpperCase();
      const startMonthIdx = monthToInt(tx.competenceMonth) - current;
      const amountCents = Math.round(Math.abs(Number(tx.amount)) * 100);
      const key = `${tx.accountId}__${normBase}__${total}__${amountCents}__${startMonthIdx}`;

      if (!seriesMap.has(key)) {
        seriesMap.set(key, {
          key,
          baseName: baseName || tx.description,
          accountId: tx.accountId,
          total,
          parcelValue: Math.abs(Number(tx.amount)),
          txs: []
        });
      }
      seriesMap.get(key).txs.push(tx);
    }

    const shortMonths = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
    const formatShortMY = (ym) => {
      const [y, m] = ym.split("-").map(Number);
      return `${shortMonths[(m || 1) - 1]}/${y}`;
    };

    // Conexão direta com o Painel Principal: verifica quais faturas de cartão do mês ativo já estão pagas (confirmadas no extrato vs. manuais)
    const billsStatus = this.computeMonthlyBillsStatus(monthYear);
    const confirmedCardKeys = new Set(
      billsStatus
        .filter(b => b.kind === "CARD" && b.effectiveStatus === "CONFIRMED")
        .map(b => b.key)
    );
    const paidCardKeys = new Set(
      billsStatus
        .filter(b => b.kind === "CARD" && (b.effectiveStatus === "CONFIRMED" || b.effectiveStatus === "PAID"))
        .map(b => b.key)
    );

    const result = [];
    for (const s of seriesMap.values()) {
      s.txs.sort((a, b) => {
        const cmp = (a.competenceMonth || "").localeCompare(b.competenceMonth || "");
        return cmp !== 0 ? cmp : (Number(a.installmentCurrent) || 1) - (Number(b.installmentCurrent) || 1);
      });

      const activeTx = s.txs.find(t => t.competenceMonth === monthYear) || null;
      const displayTx = activeTx || s.txs[s.txs.length - 1];
      const currentParcel = Math.min(s.total, Math.max(1, Number(displayTx.installmentCurrent) || 1));
      const acc = this.getAccount(displayTx.accountId);
      const isCard = Boolean(acc && acc.type === "CREDIT_CARD");

      // Se a compra tem parcela neste mês: em cartão ela só fica efetivamente Paga quando a fatura do cartão consta Paga/Confirmada no Painel Principal;
      // em conta corrente, ter o lançamento no extrato já confirma o pagamento.
      const isActiveMonthParcelPaid = activeTx
        ? (!isCard || paidCardKeys.has(`card__${acc.id}`))
        : (displayTx.competenceMonth < monthYear ? true : (!isCard || paidCardKeys.has(`card__${acc.id}`)));

      const isActiveMonthParcelConfirmed = activeTx
        ? (isCard ? confirmedCardKeys.has(`card__${acc.id}`) : this.isTransactionFromImportedStatement(activeTx))
        : (displayTx.competenceMonth < monthYear
            ? this.isTransactionFromImportedStatement(displayTx)
            : (isCard ? confirmedCardKeys.has(`card__${acc.id}`) : this.isTransactionFromImportedStatement(displayTx)));

      const effectivePaidCount = activeTx
        ? (isActiveMonthParcelPaid ? currentParcel : Math.max(0, currentParcel - 1))
        : (displayTx.competenceMonth <= monthYear ? currentParcel : Math.max(0, currentParcel - 1));

      const futureAfterCurrent = Math.max(0, s.total - currentParcel);
      const remainingCount = Math.max(0, s.total - effectivePaidCount);
      const remainingValue = remainingCount * s.parcelValue;
      const totalValue = s.total * s.parcelValue;

      const refYM = displayTx.competenceMonth || monthYear;
      const [ry, rm] = refYM.split("-").map(Number);
      const endYM = window.StatementParser
        ? window.StatementParser.shiftYearMonth(ry, rm, futureAfterCurrent)
        : refYM;

      const sub = this.getSubcategory(displayTx.subcategoryId);
      const cat = this.getCategory(sub.categoryId);

      result.push({
        key: s.key,
        baseName: s.baseName,
        displayTx,
        txIds: s.txs.map(t => t.id),
        hasInActiveMonth: Boolean(activeTx),
        currentParcel,
        isActiveMonthParcelPaid,
        isActiveMonthParcelConfirmed,
        paidCount: effectivePaidCount,
        total: s.total,
        remainingCount,
        parcelValue: s.parcelValue,
        remainingValue,
        totalValue,
        endMonthLabel: formatShortMY(endYM),
        sub,
        cat,
        acc
      });
    }

    return result;
  },

  recategorizeInstallmentSeries(txIdsCSV, newSubId) {
    if (!txIdsCSV || !newSubId) return;
    const ids = txIdsCSV.split(",").filter(Boolean);
    const idSet = new Set(ids);

    // Garante inclusão de qualquer parcela correlata adicional
    ids.forEach(id => {
      const baseTx = this.state.transactions.find(t => t.id === id);
      if (baseTx) {
        this.findCorrelatedInstallmentTxs(baseTx).forEach(sib => idSet.add(sib.id));
      }
    });

    const newSub = this.getSubcategory(newSubId);
    let updated = 0;

    this.state.transactions.forEach(tx => {
      if (!idSet.has(tx.id)) return;
      this.applySubcategoryToTx(tx, newSubId);
      updated++;
    });

    if (updated === 0) return;
    this.saveState(true);
    this.renderAll();
    this.showToast(`🏷️ Parcelamento movido para "${newSub.name}" (${updated} parcela(s) atualizada(s))!`, "success");
  },

  handleInstallmentSeriesCheck(event, txIdsCSV) {
    if (!txIdsCSV) return;
    const ids = txIdsCSV.split(",").filter(Boolean);
    const checked = event.target.checked;
    const seriesOrder = this.visibleInstallmentSeries || [];
    const curIdx = seriesOrder.findIndex(entry => entry.txIdsCSV === txIdsCSV);

    if (event.shiftKey && this.lastClickedInstKey && curIdx !== -1) {
      const prevIdx = seriesOrder.findIndex(entry => entry.key === this.lastClickedInstKey);
      if (prevIdx !== -1) {
        const [from, to] = prevIdx < curIdx ? [prevIdx, curIdx] : [curIdx, prevIdx];
        for (let i = from; i <= to; i++) {
          seriesOrder[i].txIds.forEach(id => {
            if (checked && !this.selectedTxIds.includes(id)) {
              this.selectedTxIds.push(id);
            } else if (!checked) {
              this.selectedTxIds = this.selectedTxIds.filter(x => x !== id);
            }
          });
        }
      }
    } else {
      ids.forEach(id => {
        if (checked && !this.selectedTxIds.includes(id)) {
          this.selectedTxIds.push(id);
        } else if (!checked) {
          this.selectedTxIds = this.selectedTxIds.filter(x => x !== id);
        }
      });
    }

    const found = seriesOrder[curIdx];
    this.lastClickedInstKey = found ? found.key : null;
    this.renderAll();
  },

  selectAllInstallmentsInList(txIdsCSV) {
    if (!txIdsCSV) return;
    const ids = txIdsCSV.split(",").filter(Boolean);
    const allSelected = ids.every(id => this.selectedTxIds.includes(id));
    if (allSelected) {
      this.selectedTxIds = this.selectedTxIds.filter(id => !ids.includes(id));
    } else {
      ids.forEach(id => {
        if (!this.selectedTxIds.includes(id)) this.selectedTxIds.push(id);
      });
    }
    this.renderAll();
  },

  buildInstallmentCardHTML(s) {
    const pct = Math.min(100, Math.round((s.paidCount / s.total) * 100));
    const txIdsCSV = s.txIds.join(",");
    const isChecked = s.txIds.length > 0 && s.txIds.every(id => this.selectedTxIds.includes(id));
    const curParcel = s.currentParcel || s.paidCount;

    let barHTML = "";
    if (s.total <= 12) {
      const segments = [];
      for (let i = 1; i <= s.total; i++) {
        const isPaid = i <= s.paidCount;
        const isConfirmedCurrent = isPaid && s.hasInActiveMonth && s.isActiveMonthParcelConfirmed && i === curParcel;
        const isPendingCurrent = !isPaid && s.hasInActiveMonth && !s.isActiveMonthParcelPaid && i === curParcel;
        segments.push(
          `<div class="h-2.5 flex-1 rounded-sm transition ${
            isConfirmedCurrent
              ? "bg-teal-700"
              : isPaid
              ? "bg-lime-600"
              : isPendingCurrent
              ? "bg-amber-400 border border-amber-500"
              : "bg-amber-100 border border-amber-300/80"
          }" title="Parcela ${i}/${s.total} (${isConfirmedCurrent ? "✓✓ Confirmada no extrato" : isPaid ? "✓ Paga" : isPendingCurrent ? "⏳ Fatura deste mês pendente" : "Falta pagar"})"></div>`
        );
      }
      barHTML = `<div class="flex items-center gap-1 w-full">${segments.join("")}</div>`;
    } else {
      barHTML = `
        <div class="w-full h-2.5 rounded-full bg-amber-100 border border-amber-300/70 overflow-hidden">
          <div class="h-full ${s.isActiveMonthParcelConfirmed ? "bg-teal-700" : "bg-lime-600"} rounded-full transition-all" style="width:${pct}%"></div>
        </div>
      `;
    }

    const monthPaidPill = s.hasInActiveMonth
      ? (s.isActiveMonthParcelPaid
          ? (s.isActiveMonthParcelConfirmed
              ? `<span class="px-2 py-0.5 rounded-full bg-teal-700 text-white shadow-2xs text-[10px] font-extrabold" title="Pagamento da fatura confirmado por extrato importado">✓✓ Parc. ${curParcel}/${s.total} no extrato</span>`
              : `<span class="px-2 py-0.5 rounded-full bg-lime-100 text-lime-900 border border-lime-300 text-[10px] font-extrabold" title="Marcada como paga manualmente">✓ Parc. ${curParcel}/${s.total} Paga (manual)</span>`)
          : `<span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-200 text-[10px] font-extrabold">⏳ Parc. ${curParcel}/${s.total} na fatura pendente</span>`)
      : "";

    const statusBadge = s.remainingCount === 0
      ? `<span class="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-extrabold">Quitada! 🎉</span>`
      : (s.hasInActiveMonth && !s.isActiveMonthParcelPaid && curParcel === s.total)
      ? `<span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[10px] font-extrabold">Última parcela (aguardando fatura)</span>`
      : s.remainingCount === 1
      ? `<span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[10px] font-extrabold">Falta 1 parcela</span>`
      : `<span class="px-2 py-0.5 rounded-full bg-stone-100 text-stone-700 text-[10px] font-extrabold">Faltam ${s.remainingCount} parcelas</span>`;

    return `
      <div class="p-4 border-b border-stone-100 last:border-b-0 ${isChecked ? "bg-lime-50/70" : "hover:bg-stone-50/70"} transition space-y-2.5">
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div class="flex items-start gap-2.5 min-w-0">
            <input
              type="checkbox"
              ${isChecked ? "checked" : ""}
              onclick="App.handleInstallmentSeriesCheck(event, '${txIdsCSV}')"
              class="mt-1 w-4 h-4 rounded border-stone-300 text-lime-700 cursor-pointer shrink-0"
              title="Selecionar para recategorizar ou excluir várias parceladas (Shift + Clique para intervalo)"
            />
            <div class="min-w-0">
            <div class="flex items-center gap-2 flex-wrap">
              <span class="font-extrabold text-stone-900 text-sm truncate">${s.baseName}</span>
              ${this.buildTxNoteBadgeHTML(s.displayTx.id, s.displayTx.notes)}
              <span class="px-2 py-0.5 rounded-md bg-stone-100 text-stone-700 text-[11px] font-bold">
                ${curParcel}/${s.total}
              </span>
              ${monthPaidPill}
              ${statusBadge}
              <button
                type="button"
                onclick="App.toggleTransactionOwnership('${s.displayTx.id}')"
                title="Clique para alternar divisão: Coletivo, Bruno ou Núbia"
                class="cursor-pointer hover:opacity-80 transition inline-flex items-center"
              >
                ${this.getOwnershipBadge(s.displayTx.ownership)}
              </button>
            </div>
            <div class="flex items-center gap-2 flex-wrap text-[11px] text-stone-400 mt-1">
              <span class="inline-flex items-center gap-1 font-semibold text-stone-600">
                <span class="w-2 h-2 rounded-full" style="background:${s.acc.color || "#4d7c0f"}"></span>
                ${s.acc.name}
              </span>
              <span>•</span>
              <span>Compra: ${this.formatDateBR(s.displayTx.transactionDate)}</span>
              <span>•</span>
              <span>Quita em <strong class="text-stone-600">${s.endMonthLabel}</strong></span>
              ${!s.hasInActiveMonth ? `<span class="text-amber-700 font-semibold">(Última ref.: ${this.getMonthLabel(s.displayTx.competenceMonth)})</span>` : ""}
            </div>
            </div>
          </div>

          <div class="flex items-center justify-between sm:justify-end gap-3 shrink-0">
            <div class="text-left sm:text-right">
              <div class="text-xs sm:text-sm font-extrabold text-stone-900 whitespace-nowrap tabular-nums">${this.formatBRL(s.parcelValue)}<span class="text-[10px] sm:text-[11px] font-medium text-stone-400">/mês</span></div>
              <div class="text-[11px] font-bold ${s.remainingValue > 0 ? "text-amber-700" : "text-emerald-700"} whitespace-nowrap tabular-nums">
                ${s.remainingValue > 0 ? `Falta pagar: ${this.formatBRL(s.remainingValue)}` : "Quitada neste mês"}
              </div>
            </div>
          </div>
        </div>

        <!-- Barra Visual de Parcelas + Recategorização Rápida -->
        <div class="flex flex-col sm:flex-row sm:items-center gap-3">
          <div class="flex-1 space-y-1">
            ${barHTML}
            <div class="flex items-center justify-between gap-2 text-[10px] text-stone-400 font-semibold">
              <span>${pct}% concluído (${s.paidCount} de ${s.total})</span>
              <span class="whitespace-nowrap tabular-nums">Total: ${this.formatBRL(s.totalValue)}</span>
            </div>
          </div>

          <div class="flex items-center gap-1.5 shrink-0">
            <span class="w-2 h-2 rounded-full shrink-0" style="background:${s.cat.color}"></span>
            <button
              type="button"
              onclick="App.openCategoryPicker(event, { installmentTxIds: '${txIdsCSV}' })"
              title="Recategorizar todas as parcelas desta compra (com busca)"
              class="inline-flex items-center justify-between gap-1.5 oli-input rounded-lg px-2 py-1 text-[11px] font-semibold text-stone-700 bg-white max-w-[185px] cursor-pointer hover:border-lime-500 transition group/catbtn text-left"
            >
              <span class="truncate">${this.escapeHTML((this.getSubcategory(s.displayTx.subcategoryId) || {}).name || "Sem Categoria")}</span>
              <i data-lucide="chevron-down" class="w-3 h-3 text-stone-400 group-hover/catbtn:text-stone-600 shrink-0"></i>
            </button>
            <button
              type="button"
              onclick="App.learnKeywordFromTransaction('${s.displayTx.id}')"
              class="px-2 py-1 rounded-lg bg-stone-100 hover:bg-lime-100 text-stone-600 hover:text-lime-800 text-[10px] font-bold transition"
              title="Salvar regra automática para futuros extratos"
            >
              +Regra
            </button>
          </div>
        </div>
      </div>
    `;
  },

  renderInstallmentsTab(monthYear) {
    const kpisEl = document.getElementById("installments-kpis-container");
    const groupsEl = document.getElementById("installments-groups-container");
    if (!kpisEl || !groupsEl) return;

    // Atualiza estado visual dos botões de agrupamento
    document.querySelectorAll("[data-inst-group]").forEach(btn => {
      const mode = btn.getAttribute("data-inst-group");
      const active = mode === this.installmentGroupMode;
      btn.className = `px-3 py-1.5 rounded-lg font-bold transition ${
        active ? "bg-white text-stone-900 shadow-2xs" : "text-stone-500 hover:text-stone-900"
      }`;
    });

    const scopeEl = document.getElementById("installments-scope-filter");
    if (scopeEl) scopeEl.value = this.installmentScopeFilter || "ACTIVE_MONTH";

    const allSeries = this.buildInstallmentSeries(monthYear);
    let filtered = allSeries;
    if (this.installmentScopeFilter === "ACTIVE_MONTH") {
      filtered = allSeries.filter(s => s.hasInActiveMonth);
    } else if (this.installmentScopeFilter === "FINISHING") {
      filtered = allSeries.filter(s => s.remainingCount <= 1);
    }

    const monthlyParcelSum = filtered.reduce((sum, s) => sum + (s.hasInActiveMonth ? s.parcelValue : 0), 0);
    const totalRemainingSum = filtered.reduce((sum, s) => sum + s.remainingValue, 0);
    const finishingSoonCount = filtered.filter(s => s.remainingCount <= 1).length;

    const financingStats = this.renderHousingFinancingPanel(monthYear);
    const combinedMonthTotal = monthlyParcelSum + financingStats.monthlyAmount;

    kpisEl.innerHTML = `
      <div class="oli-card rounded-2xl p-4">
        <div class="text-xs font-bold text-stone-500">Parcelas em ${this.getMonthLabel(monthYear)}</div>
        <div class="text-lg sm:text-xl font-extrabold text-stone-900 mt-1 whitespace-nowrap tabular-nums">${this.formatBRL(combinedMonthTotal)}</div>
        <div class="text-[11px] text-stone-500 mt-1 flex flex-wrap gap-x-2">
          <span>Cartões (${filtered.length}): <strong class="whitespace-nowrap tabular-nums">${this.formatBRL(monthlyParcelSum)}</strong></span>
          ${financingStats.activeCount > 0 ? `<span>• Imóvel: <strong class="text-orange-700 whitespace-nowrap tabular-nums">${this.formatBRL(financingStats.monthlyAmount)}</strong></span>` : ""}
        </div>
      </div>
      <div class="oli-card rounded-2xl p-4">
        <div class="text-xs font-bold text-stone-500">Falta Pagar (Cartões)</div>
        <div class="text-lg sm:text-xl font-extrabold text-amber-700 mt-1 whitespace-nowrap tabular-nums">${this.formatBRL(totalRemainingSum)}</div>
        ${financingStats.activeCount > 0 ? `<div class="text-[11px] text-stone-500 mt-1">Saldo Financiamento: <strong class="text-stone-700 whitespace-nowrap tabular-nums">${this.formatBRL(financingStats.currentBalance)}</strong></div>` : ""}
      </div>
      <div class="oli-card rounded-2xl p-4">
        <div class="text-xs font-bold text-stone-500">Encerrando</div>
        <div class="text-lg sm:text-xl font-extrabold text-lime-800 mt-1 whitespace-nowrap tabular-nums">${finishingSoonCount} ${finishingSoonCount === 1 ? "compra" : "compras"}</div>
        ${financingStats.activeCount > 0 ? `<div class="text-[11px] text-stone-500 mt-1">Imóvel SAC: <strong class="whitespace-nowrap tabular-nums">${financingStats.currentInstallment}/${financingStats.totalTerm}</strong> (${financingStats.remainingMonths}m)</div>` : ""}
      </div>
    `;

    if (filtered.length === 0) {
      groupsEl.innerHTML = `
        <div class="oli-card rounded-3xl p-10 text-center text-stone-400 text-xs">
          Nenhuma compra parcelada encontrada.
        </div>
      `;
      return;
    }

    if (this.installmentGroupMode === "REMAINING") {
      const sorted = [...filtered].sort((a, b) => a.remainingCount - b.remainingCount || b.parcelValue - a.parcelValue);
      this.visibleInstallmentSeries = sorted.map(s => ({ key: s.key, txIds: s.txIds, txIdsCSV: s.txIds.join(",") }));
      const allSortedIdsCSV = sorted.flatMap(s => s.txIds).join(",");
      groupsEl.innerHTML = `
        <div class="oli-card rounded-3xl overflow-hidden shadow-xs">
          <div class="px-5 py-3.5 bg-stone-50 border-b border-stone-200/80 flex flex-wrap items-center justify-between gap-2">
            <span class="font-extrabold text-stone-800 text-xs uppercase tracking-wider">Parcelas Restantes</span>
            <div class="flex items-center gap-2">
              <button
                type="button"
                onclick="App.selectAllInstallmentsInList('${allSortedIdsCSV}')"
                class="px-2.5 py-1 rounded-lg bg-white border border-stone-200 hover:border-lime-600 text-stone-700 text-[11px] font-bold transition"
              >
                ☑ Selecionar todas (${sorted.length})
              </button>
              <span class="text-xs font-bold text-stone-500">${sorted.length} compra(s)</span>
            </div>
          </div>
          <div>${sorted.map(s => this.buildInstallmentCardHTML(s)).join("")}</div>
        </div>
      `;
      return;
    }

    // Agrupamento por Categoria (Subcategoria ou Categoria Pai) ou por Cartão/Conta
    const groupMap = new Map();
    for (const s of filtered) {
      const gKey = this.installmentGroupMode === "ACCOUNT" ? s.acc.id : s.sub.id;
      const gTitle = this.installmentGroupMode === "ACCOUNT" ? s.acc.name : `${s.cat.name} • ${s.sub.name}`;
      const gColor = this.installmentGroupMode === "ACCOUNT" ? (s.acc.color || "#4d7c0f") : (s.cat.color || "#4d7c0f");

      if (!groupMap.has(gKey)) {
        groupMap.set(gKey, {
          key: gKey,
          title: gTitle,
          color: gColor,
          items: [],
          monthlyTotal: 0,
          remainingTotal: 0
        });
      }
      const g = groupMap.get(gKey);
      g.items.push(s);
      g.monthlyTotal += s.hasInActiveMonth ? s.parcelValue : 0;
      g.remainingTotal += s.remainingValue;
    }

    const groups = Array.from(groupMap.values()).sort((a, b) => b.monthlyTotal - a.monthlyTotal);
    this.visibleInstallmentSeries = [];

    groupsEl.innerHTML = groups
      .map(g => {
        g.items.sort((a, b) => b.remainingCount - a.remainingCount || b.parcelValue - a.parcelValue);
        g.items.forEach(s => {
          this.visibleInstallmentSeries.push({ key: s.key, txIds: s.txIds, txIdsCSV: s.txIds.join(",") });
        });
        const groupTxIdsCSV = g.items.flatMap(s => s.txIds).join(",");
        return `
          <div class="oli-card rounded-3xl overflow-hidden shadow-xs">
            <div class="px-5 py-3.5 bg-stone-50/90 border-b border-stone-200/80 flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2.5 flex-wrap">
                <span class="w-3 h-3 rounded-full shrink-0" style="background:${g.color}"></span>
                <h3 class="font-extrabold text-stone-900 text-xs sm:text-sm uppercase tracking-tight">${g.title}</h3>
                <span class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-stone-200/70 text-stone-600">${g.items.length} ${g.items.length === 1 ? "item" : "itens"}</span>
                <button
                  type="button"
                  onclick="App.selectAllInstallmentsInList('${groupTxIdsCSV}')"
                  class="px-2 py-0.5 rounded-lg bg-white border border-stone-200 hover:border-lime-600 text-stone-600 text-[11px] font-bold transition"
                  title="Marcar ou desmarcar todos deste grupo para recategorizar em lote"
                >
                  ☑ Selecionar grupo
                </button>
              </div>
              <div class="flex items-center gap-3 text-xs">
                <span class="text-stone-500">No mês: <strong class="text-stone-900">${this.formatBRL(g.monthlyTotal)}</strong></span>
                <span class="text-amber-700 font-bold">Restam: ${this.formatBRL(g.remainingTotal)}</span>
              </div>
            </div>
            <div>
              ${g.items.map(s => this.buildInstallmentCardHTML(s)).join("")}
            </div>
          </div>
        `;
      })
      .join("");
    if (!this._batchRenderingTab) {
      this.refreshLucideIcons(document.getElementById("tab-installments"));
    }
  },

  // ==========================================================================
  // CONTROLE DO FINANCIAMENTO IMOBILIÁRIO (TABELA EVOLUTIVA SAC / DDC ITAÚ)
  // ==========================================================================
  getActiveFinancingRow(fin, monthYear) {
    const sched = Array.isArray(fin && fin.schedule) ? fin.schedule : [];
    if (sched.length === 0) return { row: null, idx: -1, nextRow: null };
    let idx = sched.findIndex(r => r.competenceMonth === monthYear);
    if (idx === -1) {
      if (monthYear < sched[0].competenceMonth) {
        idx = 0;
      } else {
        idx = sched.length - 1;
      }
    }
    return {
      row: sched[idx],
      idx,
      nextRow: idx + 1 < sched.length ? sched[idx + 1] : null
    };
  },

  toggleFinancingTable() {
    this.financingTableExpanded = !this.financingTableExpanded;
    this.renderInstallmentsTab(this.state.settings.activeMonth);
  },

  setFinancingTableScope(scope) {
    this.financingTableScope = scope || "NEXT_12";
    this.renderInstallmentsTab(this.state.settings.activeMonth);
  },

  findMatchingFinancingTransaction(fin, row, stateObj = null) {
    const st = stateObj || this.state;
    if (!st || !fin || !row || !Array.isArray(st.transactions)) return null;
    const targetSubId = fin.subcategoryId || "sub_financiamento_imob";
    const parser = window.StatementParser;

    return st.transactions.find(tx => {
      if (!tx || tx.competenceMonth !== row.competenceMonth || tx.type !== "EXPENSE") return false;
      const amt = Number(tx.amount) || 0;
      if (amt <= 0) return false;
      if (tx.importHash === `fin_${fin.contractNumber}_p${row.installment}`) return true;
      if (tx.subcategoryId === targetSubId) {
        if (!fin.accountId || !tx.accountId || tx.accountId === fin.accountId || amt >= Number(row.total || 0) * 0.5) {
          return true;
        }
      }
      if (fin.accountId && tx.accountId === fin.accountId) {
        if (Math.abs(amt - Number(row.total || 0)) <= 150) return true;
        const norm = parser && parser.normalizeForMatch
          ? parser.normalizeForMatch(tx.description)
          : String(tx.description || "").toUpperCase();
        if (/\b(?:CREDITO\s+IMOBILIARIO|FINANC(?:IAMENTO)?\s+IMOB|HABITACIONAL)\b/.test(norm)) {
          return true;
        }
      }
      return false;
    }) || null;
  },

  syncFinancingScheduleWithTransactions(stateObj = null) {
    const st = stateObj || this.state;
    if (!st || !Array.isArray(st.housingFinancings)) return false;
    let changed = false;
    const manualByMonth = (st.settings && st.settings.manualBillStatusByMonth) || {};

    st.housingFinancings.forEach(fin => {
      if (!fin || !Array.isArray(fin.schedule)) return;
      const billKey = `sub__${fin.subcategoryId || "sub_financiamento_imob"}`;

      fin.schedule.forEach(row => {
        if (!row || !row.competenceMonth) return;
        const matchedTx = this.findMatchingFinancingTransaction(fin, row, st);
        const manualState = (manualByMonth[row.competenceMonth] && manualByMonth[row.competenceMonth][billKey]) || null;

        if (row.status === "Pulada" && manualState !== "PAID" && !matchedTx) {
          return;
        }

        if (manualState === "PENDING") {
          if (row.status !== "Projetada" || row._confirmedByStatement) {
            row.status = "Projetada";
            delete row._confirmedByStatement;
            changed = true;
          }
          return;
        }

        if (matchedTx || manualState === "PAID") {
          if (row.status !== "Paga") {
            row.status = "Paga";
            changed = true;
          }
          if (matchedTx) {
            const paidAmt = Number(Number(matchedTx.amount).toFixed(2));
            const isStmtConfirmed = this.isTransactionFromImportedStatement(matchedTx);
            if (
              row.paidAmount !== paidAmt ||
              row.paidDate !== matchedTx.transactionDate ||
              !row._autoPaidByTx ||
              Boolean(row._confirmedByStatement) !== isStmtConfirmed
            ) {
              row.paidAmount = paidAmt;
              row.paidDate = matchedTx.transactionDate || row.dueDate;
              row._autoPaidByTx = true;
              row._confirmedByStatement = isStmtConfirmed;
              changed = true;
            }
          } else if (row._confirmedByStatement) {
            delete row._confirmedByStatement;
            changed = true;
          }
        } else if (row._autoPaidByTx && row.status === "Paga") {
          // Se o lançamento que marcou automaticamente a parcela foi removido, volta para Projetada
          row.status = "Projetada";
          delete row.paidAmount;
          delete row.paidDate;
          delete row._autoPaidByTx;
          delete row._confirmedByStatement;
          changed = true;
        }
      });
    });

    return changed;
  },

  toggleFinancingInstallmentStatus(finId, instNum) {
    const fin = (this.state.housingFinancings || []).find(f => f.id === finId);
    if (!fin || !Array.isArray(fin.schedule)) return;
    const row = fin.schedule.find(r => Number(r.installment) === Number(instNum));
    if (!row) return;
    const matchedTx = this.findMatchingFinancingTransaction(fin, row, this.state);
    const billKey = `sub__${fin.subcategoryId || "sub_financiamento_imob"}`;
    if (!this.state.settings) this.state.settings = {};
    if (!this.state.settings.manualBillStatusByMonth || typeof this.state.settings.manualBillStatusByMonth !== "object") {
      this.state.settings.manualBillStatusByMonth = {};
    }
    if (!this.state.settings.manualBillStatusByMonth[row.competenceMonth]) {
      this.state.settings.manualBillStatusByMonth[row.competenceMonth] = {};
    }
    const monthManual = this.state.settings.manualBillStatusByMonth[row.competenceMonth];

    if (row.status === "Projetada") {
      row.status = "Paga";
      if (matchedTx) delete monthManual[billKey];
      else monthManual[billKey] = "PAID";
    } else if (row.status === "Paga") {
      row.status = "Pulada";
      delete row._autoPaidByTx;
      delete row._confirmedByStatement;
      delete monthManual[billKey];
      if (!Array.isArray(fin.operations)) fin.operations = [];
      if (!fin.operations.some(op => op.type === "PULA_PARCELA" && Number(op.installment) === Number(row.installment))) {
        fin.operations.push({
          type: "PULA_PARCELA",
          installment: row.installment,
          dueDateBR: row.dueDateBR,
          dueDate: row.dueDate,
          amount: row.total,
          description: `Parcela ${row.installment} pulada através do recurso Pula Parcela e incorporada ao saldo.`
        });
      }
    } else {
      row.status = "Projetada";
      delete row._autoPaidByTx;
      delete row._confirmedByStatement;
      if (matchedTx) monthManual[billKey] = "PENDING";
      else delete monthManual[billKey];
      if (Array.isArray(fin.operations)) {
        fin.operations = fin.operations.filter(op => !(op.type === "PULA_PARCELA" && Number(op.installment) === Number(row.installment)));
      }
    }
    this.saveState(true);
    this.renderAll();
    const statusMsg = row.status === "Pulada" ? 'marcada como "Pulada" (recurso Pula Parcela)' : `marcada como "${row.status}"`;
    this.showToast(`🏠 Parcela ${row.installment}/${fin.totalTermMonths} ${statusMsg}!`, "info");
  },

  parseFinancingCSV(text) {
    const lines = (text || "").split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const schedule = [];
    const operations = [];
    const skippedDatesBR = new Set();

    for (const line of lines) {
      const opMatch = line.match(/Opera[cç][aã]o:\s*(Pula\s*parcela|[^\-]+?)\s+Data:\s*(\d{2}\/\d{2}\/\d{4})\s+Valor\s+da\s+Opera[cç][aã]o:\s*([\d\.,]+)/i);
      if (opMatch) {
        const opLabel = opMatch[1].trim();
        const opDateBR = opMatch[2];
        const [opD, opM, opY] = opDateBR.split("/");
        const opVal = window.StatementParser ? window.StatementParser.parseBRLNumber(opMatch[3]) : parseFloat(opMatch[3].replace(".", "").replace(",", "."));
        const isPula = /pula\s*parcela/i.test(opLabel);
        operations.push({
          type: isPula ? "PULA_PARCELA" : "OPERACAO",
          label: isPula ? "Pula Parcela" : opLabel,
          dateBR: opDateBR,
          date: `${opY}-${opM}-${opD}`,
          amount: opVal,
          description: isPula ? `Operação Pula Parcela no valor de R$ ${opMatch[3]} incorporada ao saldo devedor` : `Operação: ${opLabel}`
        });
        if (isPula) skippedDatesBR.add(opDateBR);
        continue;
      }

      // Linhas com pipe: num|dueBR|amort|juros|mip|dfi|tca|status|total|saldo
      const pipeParts = line.split("|");
      if (pipeParts.length >= 8 && /^\d+$/.test(pipeParts[0].trim())) {
        const [numStr, dueBR, amort, juros, mip, dfi, tca, st, total, saldo] = pipeParts.map(s => s.trim());
        const [dd, mm, yyyy] = dueBR.split("/");
        const isSkipped = st === "S" || st === "PULA" || /^Pulada$/i.test(st) || skippedDatesBR.has(dueBR);
        schedule.push({
          installment: Number(numStr),
          dueDate: `${yyyy}-${mm}-${dd}`,
          dueDateBR: dueBR,
          competenceMonth: `${yyyy}-${mm}`,
          amortization: Number(amort) || 0,
          interest: Number(juros) || 0,
          mip: Number(mip) || 0,
          dfi: Number(dfi) || 0,
          tca: Number(tca) || 25,
          status: isSkipped ? "Pulada" : (/^Paga$/i.test(st) || st === "P" ? "Paga" : "Projetada"),
          total: Number(total) || 0,
          balance: Number(saldo) || 0
        });
        continue;
      }

      // Linhas CSV com ponto-e-vírgula ou vírgula
      const parts = line.split(/[;,]/).map(s => s.replace(/"/g, "").trim());
      if (parts.length >= 7 && /^\d+$/.test(parts[0])) {
        const num = Number(parts[0]);
        const dateMatch = parts[1].match(/(\d{2})\/(\d{2})\/(\d{4})/);
        if (!dateMatch) continue;
        const dueBR = parts[1];
        const [_, dd, mm, yyyy] = dateMatch;
        const parseNum = (v) => (window.StatementParser ? window.StatementParser.parseBRLNumber(v) : (parseFloat(String(v || "").replace(".", "").replace(",", ".")) || 0));
        const amort = parseNum(parts[2]);
        const juros = parseNum(parts[3]);
        const statusRaw = parts[parts.length - 3] || parts[7] || "";
        const isSkipped = /^Pulada$/i.test(statusRaw) || skippedDatesBR.has(dueBR);
        const total = parseNum(parts[parts.length - 2]);
        const saldo = parseNum(parts[parts.length - 1]);
        schedule.push({
          installment: num,
          dueDate: `${yyyy}-${mm}-${dd}`,
          dueDateBR: dueBR,
          competenceMonth: `${yyyy}-${mm}`,
          amortization: amort,
          interest: juros,
          mip: 0,
          dfi: 0,
          tca: 25,
          status: isSkipped ? "Pulada" : (/^Paga$/i.test(statusRaw) ? "Paga" : "Projetada"),
          total,
          balance: saldo
        });
      }
    }

    operations.forEach(op => {
      const matchingRow = schedule.find(r => r.dueDateBR === op.dateBR);
      if (matchingRow) {
        op.installment = matchingRow.installment;
        if (op.type === "PULA_PARCELA") matchingRow.status = "Pulada";
      }
    });

    return {
      contractNumber: null,
      totalTermMonths: schedule.length,
      monthlyInterestRate: null,
      annualInterestRate: null,
      annualEffectiveRate: null,
      lastInstallmentValue: schedule.length > 0 ? schedule[schedule.length - 1].total : 0,
      lastDueDate: schedule.length > 0 ? schedule[schedule.length - 1].dueDate : null,
      operations,
      schedule
    };
  },

  launchFinancingInstallmentForMonth(finId, monthYear) {
    const fin = (this.state.housingFinancings || []).find(f => f.id === finId);
    if (!fin) return;
    const { row } = this.getActiveFinancingRow(fin, monthYear);
    if (!row) return;

    const acc = this.getAccount(fin.accountId) || this.state.accounts.find(a => a.type === "CHECKING") || this.state.accounts[0];
    const targetSub = (this.state.subcategories || []).find(s => s.id === (fin.subcategoryId || "sub_financiamento_imob")) ||
      (this.state.subcategories || []).find(s => s.id === "sub_outros") ||
      this.state.subcategories[0];

    const newTx = {
      id: "tx_" + Date.now() + "_" + Math.random().toString(36).substring(2, 6),
      transactionDate: row.dueDate,
      competenceMonth: row.competenceMonth,
      description: `Parcela ${row.installment}/${fin.totalTermMonths} - Financiamento Imobiliário Itaú`,
      notes: `Contrato ${fin.contractNumber} • Amort. ${this.formatBRL(row.amortization)} + Juros ${this.formatBRL(row.interest)} + Seg/TCA ${this.formatBRL(row.mip + row.dfi + row.tca)}`,
      amount: Number(row.total.toFixed(2)),
      type: "EXPENSE",
      accountId: acc ? acc.id : fin.accountId,
      paidByUserId: (acc && acc.ownerId) || fin.ownerId || "bruno",
      ownership: fin.ownership || "COLLECTIVE",
      subcategoryId: targetSub ? targetSub.id : "sub_outros",
      projectionId: null,
      installmentCurrent: row.installment,
      installmentTotal: fin.totalTermMonths,
      importHash: `fin_${fin.contractNumber}_p${row.installment}`
    };

    this.state.transactions.push(newTx);
    row.status = "Paga";
    this.saveState(true);
    this.renderAll();
    this.showToast(`🏠 Parcela ${row.installment}/${fin.totalTermMonths} (${this.formatBRL(row.total)}) lançada na ${acc ? acc.name : "Conta Itaú"}!`, "success");
  },

  openDDCUpload(finId) {
    this.updatingFinancingId = finId;
    const inp = document.getElementById("ddc-pdf-upload-input");
    if (inp) inp.click();
  },

  async handleDDCUpload(fileList, inputEl = null) {
    if (!fileList || fileList.length === 0) return;
    const file = fileList[0];
    const finId = this.updatingFinancingId || (this.state.housingFinancings && this.state.housingFinancings[0]?.id);
    const fin = (this.state.housingFinancings || []).find(f => f.id === finId);
    if (!fin) {
      if (inputEl) inputEl.value = "";
      return;
    }

    try {
      let parsedDDC = null;
      if (file.name.toLowerCase().endsWith(".csv") || file.name.toLowerCase().endsWith(".txt")) {
        const text = await file.text();
        parsedDDC = this.parseFinancingCSV(text);
      } else {
        const buffer = await file.arrayBuffer();
        let password = null;

        while (true) {
          try {
            parsedDDC = await window.StatementParser.parseItauDDCPDF(buffer.slice(0), password);
            break;
          } catch (pdfErr) {
            if (pdfErr && (pdfErr.name === "PasswordException" || /password/i.test(pdfErr.message || ""))) {
              const entered = prompt("Este DDC do Itaú possui senha. Informe a senha para atualizar:", "");
              if (entered === null) {
                if (inputEl) inputEl.value = "";
                return;
              }
              password = entered.trim();
            } else {
              throw pdfErr;
            }
          }
        }
      }

      if (inputEl) inputEl.value = "";
      if (!parsedDDC || !parsedDDC.schedule || parsedDDC.schedule.length === 0) {
        this.showToast("Nenhuma linha de parcela SAC reconhecida neste arquivo.", "error");
        return;
      }

      if (parsedDDC.contractNumber) fin.contractNumber = parsedDDC.contractNumber;
      if (parsedDDC.totalTermMonths) fin.totalTermMonths = parsedDDC.totalTermMonths;
      if (parsedDDC.monthlyInterestRate) fin.monthlyInterestRate = parsedDDC.monthlyInterestRate;
      if (parsedDDC.annualInterestRate) fin.annualInterestRate = parsedDDC.annualInterestRate;
      if (parsedDDC.annualEffectiveRate) fin.annualEffectiveRate = parsedDDC.annualEffectiveRate;
      if (parsedDDC.lastInstallmentValue) fin.lastInstallmentValue = parsedDDC.lastInstallmentValue;
      if (parsedDDC.lastDueDate) fin.lastDueDate = parsedDDC.lastDueDate;
      if (Array.isArray(parsedDDC.operations) && parsedDDC.operations.length > 0) {
        fin.operations = parsedDDC.operations;
      }
      fin.schedule = parsedDDC.schedule;
      fin.issuedAt = new Date().toISOString();

      this.saveState(true);
      this.renderAll();
      this.showToast(`🏠 Tabela do financiamento atualizada via arquivo (${parsedDDC.schedule.length} parcelas)!`, "success");
    } catch (err) {
      if (inputEl) inputEl.value = "";
      console.error("Erro ao ler arquivo do financiamento:", err);
      this.showToast("Não foi possível ler este arquivo do financiamento.", "error");
    }
  },

  renderHousingFinancingPanel(monthYear) {
    const container = document.getElementById("installments-financing-container");
    const emptyStats = { activeCount: 0, monthlyAmount: 0, currentBalance: 0, currentInstallment: 0, totalTerm: 0, remainingMonths: 0 };
    if (!container) return emptyStats;

    const allFins = Array.isArray(this.state.housingFinancings) ? this.state.housingFinancings : [];
    const userFilter = this.activeUserFilter;
    const visibleFins = allFins.filter(fin => {
      if (!fin) return false;
      if (userFilter === "ALL") return true;
      const acc = this.getAccount(fin.accountId);
      const owner = (acc && acc.ownerId) || fin.ownerId || "bruno";
      return owner === userFilter;
    });

    if (visibleFins.length === 0) {
      container.innerHTML = "";
      return emptyStats;
    }

    let monthlySum = 0;
    let totalBalanceSum = 0;
    let totalRemainingMonths = 0;
    let firstCurrentInst = 0;
    let firstTotalTerm = 0;

    container.innerHTML = visibleFins
      .map(fin => {
        const sched = fin.schedule || [];
        const { row, idx, nextRow } = this.getActiveFinancingRow(fin, monthYear);
        if (!row) return "";

        const acc = this.getAccount(fin.accountId);
        const totalTerm = fin.totalTermMonths || sched.length;
        const paidCount = sched.filter(r => r.status === "Paga").length;
        const skippedCount = sched.filter(r => r.status === "Pulada").length;
        const currentInst = row.installment;
        const remainingCount = Math.max(0, totalTerm - currentInst);
        const remainingProjectedSum = sched.slice(idx + 1).reduce((s, r) => s + (r.status === "Pulada" ? 0 : Number(r.total || 0)), 0);
        const progressPct = Math.max(0.5, Math.min(100, Number(((currentInst / totalTerm) * 100).toFixed(1))));
        const nextDelta = nextRow ? nextRow.total - row.total : 0;
        const insuranceAndFees = Number(row.mip || 0) + Number(row.dfi || 0) + Number(row.tca || 0);

        const isCurrentSkipped = row.status === "Pulada";
        if (!isCurrentSkipped) {
          monthlySum += Number(row.total || 0);
        }
        totalBalanceSum += Number(row.balance || 0);
        totalRemainingMonths = Math.max(totalRemainingMonths, remainingCount);
        if (!firstCurrentInst) {
          firstCurrentInst = currentInst;
          firstTotalTerm = totalTerm;
        }

        // Garante sincronização imediata antes de desenhar o painel do financiamento
        this.syncFinancingScheduleWithTransactions(this.state);
        const matchedFinTx = this.findMatchingFinancingTransaction(fin, row, this.state);
        const alreadyLaunched = Boolean(matchedFinTx);
        const isCurrentConfirmedByStmt = row.status === "Paga" && Boolean((matchedFinTx && this.isTransactionFromImportedStatement(matchedFinTx)) || row._confirmedByStatement);
        const effectiveDisplayAmount = (row.status === "Paga" && matchedFinTx && Number(matchedFinTx.amount) > 0)
          ? Number(matchedFinTx.amount)
          : Number(row.total || 0);

        // Prepara linhas da tabela evolutiva conforme filtro
        const yearsList = Array.from(new Set(sched.map(r => r.dueDate.substring(0, 4))));
        const scope = this.financingTableScope || "NEXT_12";
        let tableRows = [];
        if (scope === "ALL") {
          tableRows = sched;
        } else if (/^\d{4}$/.test(scope)) {
          tableRows = sched.filter(r => r.dueDate.startsWith(scope + "-"));
        } else {
          const startIdx = Math.max(0, idx - 1);
          tableRows = sched.slice(startIdx, startIdx + 13);
        }

        const yearOptionsHTML = yearsList
          .map(y => `<option value="${y}" ${scope === y ? "selected" : ""}>Ano ${y}</option>`)
          .join("");

        const tableRowsHTML = tableRows
          .map(r => {
            const isCurrentMonthRow = r.competenceMonth === monthYear;
            const isRowSkipped = r.status === "Pulada";
            const isRowConfirmedByStmt = r.status === "Paga" && Boolean(r._confirmedByStatement);
            const segTca = Number(r.mip || 0) + Number(r.dfi || 0) + Number(r.tca || 0);
            const rowStatusBadge = isRowSkipped
              ? `<span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 font-extrabold">⏭️ Pulada</span>`
              : isRowConfirmedByStmt
              ? `<span class="px-2 py-0.5 rounded-full bg-teal-700 text-white shadow-2xs font-extrabold" title="Pagamento confirmado pelo extrato importado">✓✓ No extrato</span>`
              : r.status === "Paga"
              ? `<span class="px-2 py-0.5 rounded-full bg-lime-100 text-lime-900 border border-lime-300 font-extrabold">✓ Paga</span>`
              : `<span class="px-2 py-0.5 rounded-full bg-stone-100 text-stone-600 font-bold">Projetada</span>`;

            return `
              <tr class="border-b border-stone-100 text-[11px] ${isCurrentMonthRow ? "bg-lime-50/90 font-bold" : isRowSkipped ? "bg-amber-50/40 text-stone-800" : "hover:bg-stone-50/70"}">
                <td class="py-2 px-2.5 whitespace-nowrap">
                  <span class="font-extrabold text-stone-800">${r.installment}/${totalTerm}</span>
                  ${isRowSkipped ? `<span class="text-[9px] px-1.5 py-0.5 rounded bg-amber-200/80 text-amber-900 font-bold ml-1.5">Pula Parcela</span>` : ""}
                </td>
                <td class="py-2 px-2.5 whitespace-nowrap text-stone-600">
                  ${r.dueDateBR}${isCurrentMonthRow ? ` <span class="text-[10px] text-lime-800 font-extrabold">• Mês ativo</span>` : ""}
                </td>
                <td class="py-2 px-2.5 text-right whitespace-nowrap tabular-nums text-stone-700">${this.formatBRL(r.amortization)}</td>
                <td class="py-2 px-2.5 text-right whitespace-nowrap tabular-nums text-stone-700">${this.formatBRL(r.interest)}</td>
                <td class="py-2 px-2.5 text-right whitespace-nowrap tabular-nums text-stone-500" title="MIP ${this.formatBRL(r.mip)} + DFI ${this.formatBRL(r.dfi)} + TCA ${this.formatBRL(r.tca)}">${this.formatBRL(segTca)}</td>
                <td class="py-2 px-2.5 text-right whitespace-nowrap tabular-nums font-extrabold text-stone-900">${this.formatBRL(r.total)}</td>
                <td class="py-2 px-2.5 text-right whitespace-nowrap tabular-nums font-semibold text-orange-800">${this.formatBRL(r.balance)}</td>
                <td class="py-2 px-2.5 text-center whitespace-nowrap">
                  <button
                    type="button"
                    onclick="App.toggleFinancingInstallmentStatus('${fin.id}', ${r.installment})"
                    class="cursor-pointer text-[10px] hover:opacity-80 transition"
                    title="Clique para alternar entre Projetada, Paga e Pulada"
                  >
                    ${rowStatusBadge}
                  </button>
                </td>
              </tr>
            `;
          })
          .join("");

        return `
          <div class="oli-card rounded-3xl overflow-hidden border-orange-200/90 shadow-xs">
            <!-- Cabeçalho do Financiamento Imobiliário -->
            <div class="px-5 py-4 bg-gradient-to-r from-orange-50/90 via-amber-50/60 to-white border-b border-orange-200/80 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <div class="flex flex-wrap items-center gap-2">
                  <span class="px-2.5 py-0.5 rounded-lg bg-orange-600 text-white text-[10px] font-extrabold uppercase tracking-wider">🏠 Imóvel • Itaú SFH</span>
                  <h3 class="font-extrabold text-stone-900 text-sm sm:text-base">
                    Financiamento Imobiliário (${fin.system} • ${fin.contractNumber})
                  </h3>
                  <span class="px-2 py-0.5 rounded-full bg-white border border-orange-200 text-orange-900 text-[10px] font-bold">
                    ${acc ? acc.name : `Ag. ${fin.agency} / Cc. ${fin.accountNumber}`}
                  </span>
                  <button
                    type="button"
                    onclick="App.toggleFinancingOwnership('${fin.id}')"
                    title="Clique para alternar divisão: Coletivo, Bruno ou Núbia"
                    class="cursor-pointer hover:opacity-80 transition inline-flex items-center"
                  >
                    ${this.getOwnershipBadge(fin.ownership || "COLLECTIVE")}
                  </button>
                  ${
                    skippedCount > 0
                      ? `<span class="px-2 py-0.5 rounded-full bg-amber-100 border border-amber-300 text-amber-900 text-[10px] font-extrabold flex items-center gap-1">
                          <i data-lucide="skip-forward" class="w-3 h-3 text-amber-700"></i>
                          <span>${skippedCount} ${skippedCount === 1 ? "pulada" : "puladas"}</span>
                        </span>`
                      : ""
                  }
                </div>
              </div>

              <div class="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onclick="App.openDDCUpload('${fin.id}')"
                  class="px-3 py-1.5 rounded-xl bg-white hover:bg-orange-50 border border-orange-200 text-orange-900 text-xs font-bold transition"
                >
                  📄 Atualizar DDC
                </button>
                <button
                  type="button"
                  onclick="App.toggleFinancingTable()"
                  class="px-3 py-1.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold transition"
                >
                  ${this.financingTableExpanded ? "▾ Ocultar SAC" : `▸ Tabela SAC (${totalTerm})`}
                </button>
              </div>
            </div>

            <!-- Painel do Mês Ativo + Decomposição SAC -->
            <div class="p-4 sm:p-5 space-y-4">
              <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-4 rounded-2xl bg-[#fcfdf9] border border-stone-200/80 p-4">
                <div class="space-y-1">
                  <div class="flex flex-wrap items-center gap-2">
                    <span class="text-xs font-extrabold uppercase text-stone-500">${this.getMonthLabel(monthYear)}:</span>
                    <span class="px-2.5 py-0.5 rounded-full bg-stone-900 text-white text-xs font-extrabold">
                      ${currentInst} / ${totalTerm}
                    </span>
                    <button
                      type="button"
                      onclick="App.toggleFinancingInstallmentStatus('${fin.id}', ${row.installment})"
                      class="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold transition cursor-pointer ${
                        isCurrentSkipped
                          ? "bg-amber-100 text-amber-900 border border-amber-300"
                          : isCurrentConfirmedByStmt
                          ? "bg-teal-700 text-white border border-teal-700 shadow-2xs"
                          : row.status === "Paga"
                          ? "bg-lime-100 text-lime-900 border border-lime-300"
                          : "bg-amber-100 text-amber-900 border border-amber-200"
                      }"
                    >
                      ${isCurrentSkipped ? "⏭️ Pulada" : isCurrentConfirmedByStmt ? "✓✓ No extrato" : row.status === "Paga" ? "✓ Paga (manual)" : "📅 Projetada"}
                    </button>
                    <span class="text-xs text-stone-500 font-semibold">Venc.: <strong class="text-stone-800">${row.dueDateBR}</strong></span>
                  </div>
                  <div class="flex flex-wrap items-baseline gap-2.5 pt-1">
                    <span class="text-xl sm:text-2xl font-extrabold ${isCurrentSkipped ? "text-stone-400 line-through" : "text-stone-900"} whitespace-nowrap tabular-nums">${this.formatBRL(effectiveDisplayAmount)}</span>
                    ${
                      matchedFinTx && Math.abs(effectiveDisplayAmount - Number(row.total || 0)) >= 0.01
                        ? `<span class="text-[11px] font-semibold text-teal-900 bg-teal-50 border border-teal-200 px-2 py-0.5 rounded-full">Extrato Itaú (SAC prev.: ${this.formatBRL(row.total)})</span>`
                        : ""
                    }
                    ${
                      !isCurrentSkipped && nextRow
                        ? `<span class="text-[11px] sm:text-xs font-semibold text-emerald-700">Próx. (${nextRow.dueDateBR.substring(3)}): <span class="whitespace-nowrap tabular-nums">${this.formatBRL(nextRow.total)}</span> (<span class="whitespace-nowrap tabular-nums">${nextDelta <= 0 ? "" : "+"}${this.formatBRL(nextDelta)}</span>)</span>`
                        : ""
                    }
                  </div>
                </div>

                <div class="flex flex-wrap items-center gap-2">
                  ${
                    isCurrentSkipped
                      ? `<span class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs font-bold">
                          <i data-lucide="skip-forward" class="w-3.5 h-3.5 text-amber-700"></i>
                          <span>Pulada</span>
                        </span>`
                      : isCurrentConfirmedByStmt
                      ? `<span class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-teal-50 border border-teal-300 text-teal-900 text-xs font-extrabold">✓✓ Confirmada no extrato</span>`
                      : alreadyLaunched
                      ? `<span class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-lime-50 border border-lime-300 text-lime-900 text-xs font-bold">✓ Lançada manualmente</span>`
                      : `<button
                          type="button"
                          onclick="App.launchFinancingInstallmentForMonth('${fin.id}', '${monthYear}')"
                          class="px-3.5 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-extrabold shadow-2xs transition"
                        >
                          + Lançar na Conta Itaú
                        </button>`
                  }
                </div>
              </div>

              <!-- 4 Cards de Decomposição SAC da Parcela -->
              <div class="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3 text-xs">
                <div class="rounded-xl bg-stone-50 border border-stone-200/80 p-2.5 sm:p-3">
                  <div class="text-[11px] font-bold text-stone-500">Amortização</div>
                  <div class="text-xs sm:text-base font-extrabold text-stone-900 mt-0.5 whitespace-nowrap tabular-nums">${this.formatBRL(row.amortization)}</div>
                </div>
                <div class="rounded-xl bg-stone-50 border border-stone-200/80 p-2.5 sm:p-3">
                  <div class="text-[11px] font-bold text-stone-500">Juros do Mês</div>
                  <div class="text-xs sm:text-base font-extrabold text-stone-900 mt-0.5 whitespace-nowrap tabular-nums">${this.formatBRL(row.interest)}</div>
                </div>
                <div class="rounded-xl bg-stone-50 border border-stone-200/80 p-2.5 sm:p-3">
                  <div class="text-[11px] font-bold text-stone-500">Seguros + TCA</div>
                  <div class="text-xs sm:text-base font-extrabold text-stone-900 mt-0.5 whitespace-nowrap tabular-nums">${this.formatBRL(insuranceAndFees)}</div>
                  <div class="text-[10px] text-stone-400 flex flex-wrap gap-x-1"><span class="whitespace-nowrap tabular-nums">MIP ${this.formatBRL(row.mip)}</span><span>•</span><span class="whitespace-nowrap tabular-nums">DFI ${this.formatBRL(row.dfi)}</span><span>•</span><span class="whitespace-nowrap tabular-nums">TCA ${this.formatBRL(row.tca)}</span></div>
                </div>
                <div class="rounded-xl bg-orange-50/80 border border-orange-200/90 p-2.5 sm:p-3">
                  <div class="text-[11px] font-bold text-orange-900">Saldo Devedor</div>
                  <div class="text-xs sm:text-base font-extrabold text-orange-800 mt-0.5 whitespace-nowrap tabular-nums">${this.formatBRL(row.balance)}</div>
                </div>
              </div>

              <!-- Barra de Evolução Geral -->
              <div class="space-y-1.5">
                <div class="w-full h-2.5 rounded-full bg-amber-100 border border-amber-300/70 overflow-hidden">
                  <div class="h-full bg-gradient-to-r from-orange-500 to-lime-600 rounded-full transition-all" style="width:${progressPct}%"></div>
                </div>
                <div class="flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-500 font-semibold">
                  <span>${progressPct}% do prazo (${currentInst} de ${totalTerm} • ${paidCount} marcada(s) como Paga)</span>
                  <span>Soma restante projetada (${remainingCount}m): <strong class="text-stone-800 whitespace-nowrap tabular-nums">${this.formatBRL(remainingProjectedSum)}</strong></span>
                </div>
              </div>

              ${
                this.financingTableExpanded
                  ? `
                    <div class="rounded-2xl border border-stone-200/90 overflow-hidden mt-2">
                      <div class="px-4 py-2.5 bg-stone-50 border-b border-stone-200/80 flex flex-wrap items-center justify-between gap-2">
                        <span class="text-xs font-extrabold text-stone-800">Evolução das Parcelas (Tabela DDC • SAC)</span>
                        <div class="flex flex-wrap items-center gap-1.5 text-xs">
                          <select
                            onchange="App.setFinancingTableScope(this.value)"
                            class="oli-input rounded-lg px-2.5 py-1 text-xs font-bold bg-white"
                          >
                            <option value="NEXT_12" ${scope === "NEXT_12" ? "selected" : ""}>Janela atual (±12 meses)</option>
                            <option value="ALL" ${scope === "ALL" ? "selected" : ""}>Todas as ${totalTerm} parcelas (2026–2061)</option>
                            ${yearOptionsHTML}
                          </select>
                        </div>
                      </div>
                      <div class="overflow-x-auto max-h-[380px] overflow-y-auto">
                        <table class="w-full text-left border-collapse">
                          <thead class="sticky top-0 bg-white shadow-2xs z-10">
                            <tr class="border-b border-stone-200 text-[10px] font-extrabold uppercase text-stone-400">
                              <th class="py-2 px-2.5">Parcela</th>
                              <th class="py-2 px-2.5">Vencimento</th>
                              <th class="py-2 px-2.5 text-right">Amortização</th>
                              <th class="py-2 px-2.5 text-right">Juros</th>
                              <th class="py-2 px-2.5 text-right">MIP+DFI+TCA</th>
                              <th class="py-2 px-2.5 text-right">Total Parcela</th>
                              <th class="py-2 px-2.5 text-right">Saldo Devedor</th>
                              <th class="py-2 px-2.5 text-center">Situação</th>
                            </tr>
                          </thead>
                          <tbody>
                            ${tableRowsHTML}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  `
                  : ""
              }
            </div>
          </div>
        `;
      })
      .join("");

    return {
      activeCount: visibleFins.length,
      monthlyAmount: monthlySum,
      currentBalance: totalBalanceSum,
      currentInstallment: firstCurrentInst,
      totalTerm: firstTotalTerm,
      remainingMonths: totalRemainingMonths
    };
  },

  updateProjectionAmount(projId, newVal) {
    const proj = this.state.projections.find(p => p.id === projId);
    if (!proj) return;
    proj.plannedAmount = parseFloat(newVal) || 0;
    this.saveState(true);
    this.renderAll();
    this.showToast(`🫒 Meta "${proj.title}" atualizada para ${this.formatBRL(proj.plannedAmount)}`, "success");
  },

  deleteProjection(projId) {
    if (!confirm("Remover este item previsto do mês?")) return;
    this.state.projections = this.state.projections.filter(p => p.id !== projId);
    this.saveState(true);
    this.renderAll();
  },

  openQuickSettleModal(projId) {
    const proj = this.state.projections.find(p => p.id === projId);
    if (!proj) return;
    this.openTransactionModal({
      type: "EXPENSE",
      description: proj.title,
      amount: proj.plannedAmount > 0 ? proj.plannedAmount : "",
      accountId: proj.accountId || "cc_bruno",
      subcategoryId: proj.subcategoryId,
      ownership: proj.ownership,
      projectionId: proj.id
    });
  },

  // ==========================================================================
  // ABA 3: EXTRATO COMPLETO
  // ==========================================================================
  renderTransactionsTab(monthYear) {
    const userAccounts = this.getAccountsForActiveUser();
    const accFilterEl = document.getElementById("tx-filter-account");
    if (accFilterEl) {
      if (this.txFilter.accountId !== "ALL" && !userAccounts.some(a => a.id === this.txFilter.accountId)) {
        this.txFilter.accountId = "ALL";
      }
      accFilterEl.innerHTML = `<option value="ALL">Todas as Contas</option>` +
        userAccounts.map(a => `<option value="${a.id}">${a.name}</option>`).join("");
      accFilterEl.value = this.txFilter.accountId;
    }

    const catFilterEl = document.getElementById("tx-filter-category");
    if (catFilterEl) {
      const prevCat = this.txFilter.categoryId || "ALL";
      catFilterEl.innerHTML = `<option value="ALL">Todas as Categorias</option>` +
        this.state.categories.map(c => `<option value="${c.id}">${c.name}</option>`).join("");
      catFilterEl.value = prevCat;
    }

    const tbody = document.getElementById("transactions-table-body");
    if (!tbody) return;

    let txs = this.state.transactions.filter(t => t.competenceMonth === monthYear);

    if (this.activeUserFilter === "bruno") {
      txs = txs.filter(t => t.paidByUserId === "bruno" || t.ownership === "INDIVIDUAL_BRUNO");
    } else if (this.activeUserFilter === "nubia") {
      txs = txs.filter(t => t.paidByUserId === "nubia" || t.ownership === "INDIVIDUAL_NUBIA");
    }

    if (this.txFilter.accountId !== "ALL") {
      txs = txs.filter(t => t.accountId === this.txFilter.accountId);
    }
    if (this.txFilter.categoryId !== "ALL") {
      txs = txs.filter(t => {
        const sub = this.getSubcategory(t.subcategoryId);
        return sub.categoryId === this.txFilter.categoryId;
      });
    }
    if (this.txFilter.ownership !== "ALL") {
      txs = txs.filter(t => t.ownership === this.txFilter.ownership);
    }
    if (this.txFilter.search) {
      const q = this.txFilter.search.toLowerCase();
      txs = txs.filter(t =>
        (t.description || "").toLowerCase().includes(q) ||
        (t.notes || "").toLowerCase().includes(q) ||
        (t.counterparty || "").toLowerCase().includes(q) ||
        (t.originLabel || "").toLowerCase().includes(q) ||
        (t.destinationLabel || "").toLowerCase().includes(q)
      );
    }

    txs.sort((a, b) => (b.transactionDate || "").localeCompare(a.transactionDate || ""));

    const badgeEl = document.getElementById("history-count-badge");
    if (badgeEl) {
      badgeEl.textContent = `${txs.length} ${txs.length === 1 ? "item" : "itens"}`;
    }

    const selectAllEl = document.getElementById("history-select-all-checkbox");
    this.visibleHistoryTxIds = txs.map(t => t.id);

    if (txs.length === 0) {
      if (selectAllEl) {
        selectAllEl.checked = false;
        selectAllEl.indeterminate = false;
      }
      tbody.innerHTML = `
        <tr>
          <td colspan="8" class="py-10 text-center text-stone-400 text-xs">
            Nenhum lançamento encontrado para os filtros selecionados neste mês.
          </td>
        </tr>
      `;
      return;
    }

    if (selectAllEl) {
      const selectedVisibleCount = txs.filter(t => this.selectedTxIds.includes(t.id)).length;
      selectAllEl.checked = selectedVisibleCount === txs.length && txs.length > 0;
      selectAllEl.indeterminate = selectedVisibleCount > 0 && selectedVisibleCount < txs.length;
    }

    const monthProjs = this.state.projections.filter(p => p.monthYear === monthYear);
    const originGroups = {};
    txs.forEach(t => {
      const key = this.getTransactionOriginKey(t);
      if (!key) return;
      if (!originGroups[key]) originGroups[key] = [];
      originGroups[key].push(t.id);
    });

    tbody.innerHTML = txs
      .map(tx => {
        const sub = this.getSubcategory(tx.subcategoryId);
        const cat = this.getCategory(sub.categoryId);
        const acc = this.getAccount(tx.accountId);
        const user = this.getUser(tx.paidByUserId);
        const linkedProj = monthProjs.find(p => p.id === tx.projectionId);
        const isChecked = this.selectedTxIds.includes(tx.id);
        const isCredit = Number(tx.amount) < 0 || tx.isInvoiceCredit;
        const originKey = this.getTransactionOriginKey(tx);
        const sameOriginIds = originKey ? (originGroups[originKey] || []) : [];
        const allOriginSelected = sameOriginIds.length >= 2 && sameOriginIds.every(id => this.selectedTxIds.includes(id));
        const sameOriginBtnHTML = sameOriginIds.length >= 2
          ? `<button type="button" onclick="App.selectSameOriginTransactions('${tx.id}')" class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[10px] font-bold transition cursor-pointer ${
              allOriginSelected
                ? "bg-lime-700 text-white border-lime-700"
                : "bg-stone-100 hover:bg-lime-100 text-stone-600 hover:text-lime-900 border-stone-200"
            }" title="Selecionar todos os ${sameOriginIds.length} lançamentos da mesma origem">≡ Mesma origem (${sameOriginIds.length})</button>`
          : "";

        const instBadge = tx.installmentTotal > 1
          ? `<span class="ml-1 px-1.5 py-0.5 rounded bg-stone-100 text-stone-600 text-[10px] font-bold">${tx.installmentCurrent}/${tx.installmentTotal}</span>`
          : "";
        const creditBadge = isCredit
          ? `<span class="ml-1 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold">Estorno / Abate</span>`
          : "";
        const transferBadge = tx.type === "TRANSFER"
          ? `<span class="ml-1 px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 text-[10px] font-bold">⇄ Mov. entre contas (Fora dos gastos)</span>`
          : "";

        const txMonthPrefix = tx.transactionDate ? tx.transactionDate.substring(0, 7) : tx.competenceMonth;
        const shiftedBadge = tx.competenceMonth > txMonthPrefix
          ? `<div class="text-[10px] text-amber-700 font-semibold mt-0.5">↳ Vira dia ${acc.closingDay || 9} → Comp. ${this.getMonthLabel(tx.competenceMonth).split(" ")[0]}</div>`
          : "";

        return `
          <tr class="border-b border-stone-100 ${isChecked ? "bg-lime-50/70" : "hover:bg-stone-50/80"} transition text-xs sm:text-sm">
            <td class="py-3 px-2.5 sm:px-3 text-center align-top md:align-middle">
              <input
                type="checkbox"
                ${isChecked ? "checked" : ""}
                onclick="App.handleTxCheckboxClick(event, '${tx.id}')"
                class="w-4 h-4 rounded border-stone-300 text-lime-700 cursor-pointer mt-0.5 md:mt-0"
                title="Selecionar (Shift + Clique para selecionar intervalo)"
              />
            </td>
            <td class="hidden md:table-cell py-3 px-4 whitespace-nowrap text-stone-500 text-xs font-medium">
              <div>${this.formatDateBR(tx.transactionDate)}</div>
              ${shiftedBadge}
            </td>
            <td class="py-3 px-2 sm:px-4 min-w-0">
              <div class="font-bold text-stone-800 flex items-center gap-1.5 flex-wrap break-words">
                <span>${tx.description}</span>
                ${instBadge}
                ${creditBadge}
                ${transferBadge}
                ${this.buildTxNoteBadgeHTML(tx.id, tx.notes)}
                ${this.buildPixFlowBadgesHTML(tx.id, tx)}
                ${sameOriginBtnHTML}
              </div>
              ${linkedProj ? `<div class="text-[11px] text-lime-700 font-medium mt-0.5">Meta: ${linkedProj.title}</div>` : ""}
              <!-- Sub-linha compacta exibida apenas no celular para evitar rolagem horizontal -->
              <div class="md:hidden flex items-center gap-1.5 flex-wrap mt-1.5 text-[11px] text-stone-500">
                <span class="font-semibold text-stone-400">${this.formatDateBR(tx.transactionDate).slice(0, 5)}</span>
                <span>•</span>
                <span class="font-semibold text-stone-600 truncate max-w-[120px]">${this.escapeHTML(acc.name)}</span>
                <button
                  type="button"
                  onclick="App.openCategoryPicker(event, { txId: '${tx.id}' })"
                  class="inline-flex items-center gap-1 oli-input rounded-md px-2 py-0.5 text-[11px] font-semibold text-stone-700 bg-white max-w-[145px] truncate cursor-pointer"
                >
                  <span class="w-1.5 h-1.5 rounded-full shrink-0" style="background:${cat.color}"></span>
                  <span class="truncate">${this.escapeHTML(sub ? sub.name : "Sem Categoria")}</span>
                </button>
                <button
                  type="button"
                  onclick="App.toggleTransactionOwnership('${tx.id}')"
                  class="cursor-pointer inline-flex items-center"
                >
                  ${this.getOwnershipBadge(tx.ownership)}
                </button>
              </div>
            </td>
            <td class="hidden md:table-cell py-3 px-4">
              <div class="inline-flex items-center gap-1.5">
                <span class="w-2 h-2 rounded-full shrink-0" style="background:${cat.color}"></span>
                <button
                  type="button"
                  onclick="App.openCategoryPicker(event, { txId: '${tx.id}' })"
                  title="Clique para recategorizar este lançamento (com busca)"
                  class="inline-flex items-center justify-between gap-1.5 oli-input rounded-lg px-2.5 py-1 text-xs font-semibold text-stone-700 bg-white max-w-[180px] truncate cursor-pointer hover:border-lime-500 transition group/catbtn text-left"
                >
                  <span class="truncate">${this.escapeHTML(sub ? sub.name : "Sem Categoria")}</span>
                  <i data-lucide="chevron-down" class="w-3 h-3 text-stone-400 group-hover/catbtn:text-stone-600 shrink-0"></i>
                </button>
              </div>
            </td>
            <td class="hidden md:table-cell py-3 px-4">
              <span class="text-xs font-semibold text-stone-700">${acc.name}</span>
              <div class="text-[11px] text-stone-400">${user.name}</div>
            </td>
            <td class="hidden md:table-cell py-3 px-4">
              <button
                type="button"
                onclick="App.toggleTransactionOwnership('${tx.id}')"
                title="Clique para alternar divisão: Coletivo, Bruno ou Núbia"
                class="cursor-pointer hover:opacity-80 transition inline-flex items-center"
              >
                ${this.getOwnershipBadge(tx.ownership)}
              </button>
            </td>
            <td class="py-3 px-2.5 sm:px-4 text-right font-extrabold whitespace-nowrap tabular-nums align-top md:align-middle text-xs sm:text-sm ${
              tx.type === "TRANSFER" ? (this.getTransferDirection(tx) === "IN" ? "text-emerald-700" : "text-sky-700") : tx.type === "INCOME" ? "text-lime-700" : isCredit ? "text-emerald-700" : "text-stone-900"
            }">
              <div>${tx.type === "TRANSFER" ? `⇄ ${this.getTransferDirection(tx) === "IN" ? "+" : "-"}${this.formatBRL(Math.abs(tx.amount))}` : tx.type === "INCOME" ? `+${this.formatBRL(tx.amount)}` : isCredit ? `-${this.formatBRL(Math.abs(tx.amount))}` : `-${this.formatBRL(tx.amount)}`}</div>
              <button onclick="App.deleteTransaction('${tx.id}')" class="md:hidden mt-1 p-1 rounded text-stone-300 hover:text-rose-600 transition inline-flex" title="Excluir">
                <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
              </button>
            </td>
            <td class="hidden md:table-cell py-3 px-4 text-right whitespace-nowrap">
              <button onclick="App.deleteTransaction('${tx.id}')" class="p-1.5 rounded-lg text-stone-300 hover:text-rose-600 transition" title="Excluir (Ctrl+Z para desfazer)">
                <i data-lucide="trash-2" class="w-4 h-4"></i>
              </button>
            </td>
          </tr>
        `;
      })
      .join("");
    if (!this._batchRenderingTab) {
      this.refreshLucideIcons(tbody);
    }
  },

  handleTxCheckboxClick(event, txId, scope = "history") {
    const checked = event.target.checked;
    const visibleIds = scope === "tree"
      ? (this.visibleTreeTxIds || [])
      : (this.visibleHistoryTxIds || []);

    if (event.shiftKey && this.lastClickedTxId && visibleIds.includes(this.lastClickedTxId) && visibleIds.includes(txId)) {
      const startIdx = visibleIds.indexOf(this.lastClickedTxId);
      const endIdx = visibleIds.indexOf(txId);
      const [from, to] = startIdx < endIdx ? [startIdx, endIdx] : [endIdx, startIdx];
      const rangeIds = visibleIds.slice(from, to + 1);
      rangeIds.forEach(id => {
        if (checked && !this.selectedTxIds.includes(id)) {
          this.selectedTxIds.push(id);
        } else if (!checked) {
          this.selectedTxIds = this.selectedTxIds.filter(x => x !== id);
        }
      });
    } else {
      if (checked) {
        if (!this.selectedTxIds.includes(txId)) this.selectedTxIds.push(txId);
      } else {
        this.selectedTxIds = this.selectedTxIds.filter(x => x !== txId);
      }
    }

    this.lastClickedTxId = txId;
    this.renderAll();
  },

  selectAllInTree(accountId, subcategoryId) {
    const monthYear = this.state.settings.activeMonth;
    const scopeIds = this.getBudgetScopeAccountIds(accountId);
    const sub = this.getSubcategory(subcategoryId);
    const cat = sub ? this.getCategory(sub.categoryId) : null;
    const txType = (cat && cat.type === "TRANSFER") ? "TRANSFER" : (accountId === "ALL_INCOME" || (cat && cat.type === "INCOME") ? "INCOME" : "EXPENSE");
    const txs = this.state.transactions.filter(
      t => t.competenceMonth === monthYear && t.type === txType && scopeIds.has(t.accountId) && t.subcategoryId === subcategoryId
    );
    if (txs.length === 0) return;
    const ids = txs.map(t => t.id);
    const allSelected = ids.every(id => this.selectedTxIds.includes(id));
    if (allSelected) {
      this.selectedTxIds = this.selectedTxIds.filter(id => !ids.includes(id));
    } else {
      ids.forEach(id => {
        if (!this.selectedTxIds.includes(id)) this.selectedTxIds.push(id);
      });
    }
    this.renderAll();
  },

  recordMerchantMemory(description, subcategoryId, ownership = null) {
    if (!window.StatementParser || !window.StatementParser.normalizeMerchantKey) return;
    const fallbackIds = new Set(["sub_outros", "sub_sem_categoria", "sub_parceladas", "sub_pag_fatura", "sub_transf_propria"]);
    if (!subcategoryId || fallbackIds.has(subcategoryId)) return;
    const sub = this.getSubcategory(subcategoryId);
    const cat = sub ? this.getCategory(sub.categoryId) : null;
    if (!sub || sub.categoryId === "cat_receitas" || (cat && (cat.type === "INCOME" || cat.type === "TRANSFER"))) return;

    const key = window.StatementParser.normalizeMerchantKey(description);
    if (!key) return;
    if (!this.state.merchantMemory) this.state.merchantMemory = {};
    this.state.merchantMemory[key] = {
      subcategoryId,
      ownership: ownership || this.resolveDefaultOwnership(subcategoryId),
      updatedAt: new Date().toISOString()
    };
  },

  applySubcategoryToTx(tx, newSubId) {
    if (!tx || !newSubId) return;
    const acc = this.getAccount(tx.accountId);
    const isCard = Boolean(acc && acc.type === "CREDIT_CARD");
    const sub = this.getSubcategory(newSubId);
    const cat = this.getCategory(sub.categoryId);
    const priorDir = this.inferTxFlowDirection(tx);

    tx.transferDirection = priorDir;
    tx.subcategoryId = newSubId;
    if (cat && (cat.type === "TRANSFER" || cat.type === "INCOME" || cat.type === "EXPENSE")) {
      tx.type = cat.type;
      const absAmt = Math.abs(Number(tx.amount) || 0);
      if (tx.type === "TRANSFER") {
        tx.amount = absAmt;
        tx.isInvoiceCredit = false;
      } else if (isCard && tx.type === "EXPENSE") {
        tx.amount = priorDir === "IN" ? -absAmt : absAmt;
        tx.isInvoiceCredit = priorDir === "IN";
      } else {
        tx.amount = absAmt;
        tx.isInvoiceCredit = false;
      }
    }
    tx.ownership = this.resolveDefaultOwnership(newSubId, acc.ownerId || tx.paidByUserId);
    const monthProjs = this.state.projections.filter(p => p.monthYear === tx.competenceMonth);
    const matchProj = tx.type === "TRANSFER"
      ? null
      : (monthProjs.find(p => p.subcategoryId === newSubId && (!p.accountId || p.accountId === tx.accountId))
        || monthProjs.find(p => p.subcategoryId === newSubId));
    tx.projectionId = matchProj ? matchProj.id : null;
    this.recordMerchantMemory(tx.description, newSubId, tx.ownership);
  },

  findCorrelatedInstallmentTxs(tx) {
    if (!tx || (Number(tx.installmentTotal) || 1) <= 1) return tx ? [tx] : [];
    if (!window.StatementParser || !window.StatementParser.areCorrelatedInstallments) {
      return [tx];
    }
    const matches = (this.state.transactions || []).filter(
      other => other.id === tx.id || window.StatementParser.areCorrelatedInstallments(tx, other)
    );
    return matches.length > 0 ? matches : [tx];
  },

  recategorizeTransaction(txId, newSubId) {
    const tx = this.state.transactions.find(t => t.id === txId);
    if (!tx || !newSubId || tx.subcategoryId === newSubId) return;
    const newSub = this.getSubcategory(newSubId);
    const correlated = this.findCorrelatedInstallmentTxs(tx);

    let extraParcels = 0;
    correlated.forEach(item => {
      this.applySubcategoryToTx(item, newSubId);
      if (item.id !== tx.id) extraParcels++;
    });

    this.saveState(true);
    this.renderAll();
    const extraMsg = extraParcels > 0 ? ` + ${extraParcels} parcela(s) correlata(s) atualizada(s)` : "";
    this.showToast(`🏷️ "${tx.description}" movido para "${newSub.name}"${extraMsg} (Ctrl+Z p/ desfazer).`, "success");
  },

  recategorizeSelectedTransactions(newSubId) {
    if (!newSubId) return;
    const expandedIds = new Set(this.selectedTxIds);
    this.selectedTxIds.forEach(id => {
      const tx = this.state.transactions.find(t => t.id === id);
      if (tx) {
        this.findCorrelatedInstallmentTxs(tx).forEach(sib => expandedIds.add(sib.id));
      }
    });

    const newSub = this.getSubcategory(newSubId);
    let directCount = 0;
    let extraCount = 0;
    const origSet = new Set(this.selectedTxIds);

    this.state.transactions.forEach(tx => {
      if (!expandedIds.has(tx.id)) return;
      this.applySubcategoryToTx(tx, newSubId);
      if (origSet.has(tx.id)) directCount++;
      else extraCount++;
    });

    if (directCount + extraCount === 0) return;
    this.selectedTxIds = [];
    this.lastClickedTxId = null;
    this.saveState(true);
    this.renderAll();
    const extraMsg = extraCount > 0 ? ` (+ ${extraCount} parcela(s) correlata(s) de outros meses)` : "";
    this.showToast(`🏷️ ${directCount} item(ns) recategorizado(s) para "${newSub.name}"${extraMsg}! (Ctrl+Z p/ desfazer)`, "success");
  },

  cleanMerchantDescription(rawDesc) {
    if (!rawDesc) return "";
    let s = String(rawDesc).trim();

    // 1. Remove prefixos Pix / Transferência com datas e horas
    s = s.replace(/^PIX\s*-\s*(?:ENVIADO|RECEBIDO)\s*-\s*\d{2}\/\d{2}(?:\s*\d{2}:\d{2})?\s*/i, "");
    s = s.replace(/^TRANSFER[^\s-]*\s+(?:ENVIADA|RECEBIDA)\s+PELO\s+PIX\s*-\s*/i, "");
    s = s.replace(/^PIX\s+TRANSF(?:\s+RECEBIDO|\s+ENVIADO)?\s*/i, "");
    s = s.replace(/^(?:DOC|TED|PIX)\s+(?:RECEBIDO|ENVIADO)\s*-\s*/i, "");

    // 2. Remove prefixos de adquirentes / maquininhas
    s = s.replace(/^(?:IFD|MP|EC|ZP|PB|PAG|PG|FLY|STONE)\s*\*?\s*/i, "");

    // 3. Remove parcelas e sufixos de pagamento no final
    s = s.replace(/\s*-\s*PARCELA\s*\d+\s*\/\s*\d+/gi, "");
    s = s.replace(/\s*-?\s*\d{1,2}\s*\/\s*\d{1,2}\s*$/g, "");
    s = s.replace(/\s*-\s*(?:NUPAY|PAYPAL|MERCADO PAGO)\s*$/gi, "");

    // 4. Se contiver separadores de dados bancários/CNPJ do Pix Nubank/BB (" - CNPJ/CPF - BANCO...")
    const parts = s.split(/\s+-\s+/);
    if (parts.length > 1) {
      if (/\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/.test(parts[1]) || /\d{3}\.\d{3}\.\d{3}-\d{2}/.test(parts[1]) || /Ag[êe]ncia:/i.test(parts[1]) || /\b(?:BCO|BANCO|IP LTDA|S\.A\.)\b/i.test(parts[1])) {
        s = parts[0];
      }
    }

    // 5. Remove resíduos de CPF/CNPJ soltos
    s = s.replace(/\s*\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b.*$/i, "");
    s = s.replace(/\s*\b\d{3}\.\d{3}\.\d{3}-\d{2}\b.*$/i, "");
    s = s.replace(/\s*Ag[êe]ncia:\s*\d+.*$/i, "");

    return s.trim().toUpperCase();
  },

  learnKeywordFromTransaction(txId) {
    const tx = this.state.transactions.find(t => t.id === txId);
    if (!tx) return;
    const sub = this.getSubcategory(tx.subcategoryId);

    // Depuração automática inteligente do nome do lançamento
    let cleanSuggested = "";
    if (tx.counterparty && tx.counterparty.trim().length >= 3 && !/^\d{2}\/\d{2}/.test(tx.counterparty.trim())) {
      cleanSuggested = tx.counterparty.trim().toUpperCase();
    } else {
      cleanSuggested = this.cleanMerchantDescription(tx.description);
    }

    const kw = prompt(
      `Regra automática para "${sub.name}":\nQual texto do estabelecimento deve classificar futuros extratos automaticamente nessa categoria?`,
      cleanSuggested
    );
    if (!kw || !kw.trim()) return;
    const normKw = kw.trim().toUpperCase();

    if (!sub.keywords) sub.keywords = [];
    if (!sub.keywords.includes(normKw)) {
      sub.keywords.push(normKw);
    }

    // Grava também na memória explícita de estabelecimentos
    this.recordMerchantMemory(tx.description, sub.id, tx.ownership);

    // Verifica se existem outros lançamentos do mês em "Outros", "Sem Categoria" ou "Parceladas" com a mesma palavra-chave
    const fallbackIds = new Set(["sub_outros", "sub_sem_categoria", "sub_parceladas"]);
    const similarTxs = this.state.transactions.filter(t =>
      t.id !== tx.id &&
      t.competenceMonth === tx.competenceMonth &&
      fallbackIds.has(t.subcategoryId) &&
      window.StatementParser &&
      window.StatementParser.normalizeText(t.description).includes(window.StatementParser.normalizeText(normKw))
    );

    let extraMoved = 0;
    if (similarTxs.length > 0 && confirm(`Encontramos mais ${similarTxs.length} lançamento(s) neste mês contendo "${normKw}" em Outros/Parceladas.\nDeseja recategorizá-los para "${sub.name}" agora?`)) {
      similarTxs.forEach(st => {
        this.applySubcategoryToTx(st, sub.id);
        extraMoved++;
      });
    }

    this.saveState(true);
    this.renderAll();
    const extraMsg = extraMoved > 0 ? ` e ${extraMoved} outro(s) item(ns) recategorizado(s)` : "";
    this.showToast(`🧠 Regra "${normKw}" salva em "${sub.name}"${extraMsg}!`, "success");
  },

  getTransactionOriginKey(tx) {
    if (!tx) return "";
    const base = (tx.counterparty && String(tx.counterparty).trim()) ||
      String(tx.description || "")
        .replace(/\s*-\s*Parcela\s*\d+\s*\/\s*\d+/gi, "")
        .replace(/\s+\d{1,2}\s*\/\s*\d{1,2}\s*$/g, "")
        .replace(/\s*-\s*(NuPay|PayPal)\s*$/gi, "")
        .trim();
    const normalized = (window.StatementParser && window.StatementParser.normalizeText
      ? window.StatementParser.normalizeText(base)
      : base.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9\s]/g, " "))
      .replace(/\s+/g, " ")
      .trim();
    return normalized.length >= 2 ? normalized : "";
  },

  getSameOriginTxIdsInActiveScope(originKeysSet) {
    const activeMonth = (this.state && this.state.settings && this.state.settings.activeMonth) || "";
    const visibleScope = (this.visibleHistoryTxIds && this.visibleHistoryTxIds.length > 0)
      ? this.state.transactions.filter(t => this.visibleHistoryTxIds.includes(t.id))
      : this.state.transactions.filter(t => {
          if (t.competenceMonth !== activeMonth) return false;
          if (this.activeUserFilter === "bruno") return t.paidByUserId === "bruno" || t.ownership === "INDIVIDUAL_BRUNO";
          if (this.activeUserFilter === "nubia") return t.paidByUserId === "nubia" || t.ownership === "INDIVIDUAL_NUBIA";
          return true;
        });
    return visibleScope
      .filter(t => originKeysSet.has(this.getTransactionOriginKey(t)))
      .map(t => t.id);
  },

  getExtraSameOriginTxIdsForSelection() {
    if (!this.selectedTxIds || this.selectedTxIds.length === 0) return [];
    const selectedSet = new Set(this.selectedTxIds);
    const originKeys = new Set();
    this.state.transactions.forEach(t => {
      if (selectedSet.has(t.id)) {
        const k = this.getTransactionOriginKey(t);
        if (k) originKeys.add(k);
      }
    });
    if (originKeys.size === 0) return [];
    return this.getSameOriginTxIdsInActiveScope(originKeys).filter(id => !selectedSet.has(id));
  },

  selectSameOriginTransactions(txId) {
    const tx = this.state.transactions.find(t => t.id === txId);
    if (!tx) return;
    const key = this.getTransactionOriginKey(tx);
    if (!key) return;
    const matchingIds = this.getSameOriginTxIdsInActiveScope(new Set([key]));
    if (matchingIds.length === 0) return;

    const allSelected = matchingIds.every(id => this.selectedTxIds.includes(id));
    if (allSelected) {
      const removeSet = new Set(matchingIds);
      this.selectedTxIds = this.selectedTxIds.filter(id => !removeSet.has(id));
    } else {
      matchingIds.forEach(id => {
        if (!this.selectedTxIds.includes(id)) this.selectedTxIds.push(id);
      });
    }
    this.renderAll();
  },

  expandSelectionBySameOrigin() {
    const extraIds = this.getExtraSameOriginTxIdsForSelection();
    if (extraIds.length === 0) return;
    extraIds.forEach(id => {
      if (!this.selectedTxIds.includes(id)) this.selectedTxIds.push(id);
    });
    this.renderAll();
  },

  toggleSelectAllTransactions(checked) {
    const visibleIds = this.visibleHistoryTxIds || [];
    if (checked) {
      visibleIds.forEach(id => {
        if (!this.selectedTxIds.includes(id)) {
          this.selectedTxIds.push(id);
        }
      });
    } else {
      this.selectedTxIds = this.selectedTxIds.filter(id => !visibleIds.includes(id));
    }
    this.renderAll();
  },

  clearTransactionSelection() {
    this.selectedTxIds = [];
    this.lastClickedTxId = null;
    this.renderAll();
  },

  deleteSelectedTransactions() {
    const validIds = this.selectedTxIds.filter(id => this.state.transactions.some(t => t.id === id));
    if (validIds.length === 0) return;

    const delSet = new Set(validIds);
    const count = validIds.length;
    this.state.transactions = this.state.transactions.filter(t => !delSet.has(t.id));
    if (Array.isArray(this.state.statementImports)) {
      this.state.statementImports.forEach(batch => {
        if (Array.isArray(batch.txIds)) {
          batch.txIds = batch.txIds.filter(id => !delSet.has(id));
        }
      });
    }
    this.selectedTxIds = [];
    this.lastClickedTxId = null;
    this.saveState(true);
    this.renderAll();
    this.showToast(`🗑️ ${count} ${count === 1 ? "lançamento excluído" : "lançamentos excluídos"}! (Pressione Ctrl+Z para desfazer)`, "info");
  },

  moveSelectedTransactionsToMonth(targetMonth) {
    if (!targetMonth) return;
    const validSet = new Set(this.selectedTxIds);
    let moved = 0;
    this.state.transactions.forEach(tx => {
      if (validSet.has(tx.id)) {
        tx.competenceMonth = targetMonth;
        moved++;
      }
    });
    if (moved === 0) return;
    this.selectedTxIds = [];
    this.lastClickedTxId = null;
    this.saveState(true);
    this.renderAll();
    this.showToast(`📅 ${moved} item(ns) movido(s) para ${this.getMonthLabel(targetMonth)}! (Ctrl+Z para desfazer)`, "success");
  },

  deleteTransaction(txId) {
    this.state.transactions = this.state.transactions.filter(t => t.id !== txId);
    if (Array.isArray(this.state.statementImports)) {
      this.state.statementImports.forEach(batch => {
        if (Array.isArray(batch.txIds)) {
          batch.txIds = batch.txIds.filter(id => id !== txId);
        }
      });
    }
    this.selectedTxIds = this.selectedTxIds.filter(id => id !== txId);
    this.saveState(true);
    this.renderAll();
    this.showToast("🗑️ Lançamento removido (Ctrl+Z para desfazer).", "info");
  },

  openTxNoteModal(txId = null, stagedIdx = null) {
    const modal = document.getElementById("modal-tx-note");
    const rawDescEl = document.getElementById("note-modal-raw-desc");
    const instHintEl = document.getElementById("note-modal-installment-hint");
    const inputEl = document.getElementById("note-modal-input");
    const cpInput = document.getElementById("note-modal-counterparty");
    const origInput = document.getElementById("note-modal-origin");
    const destInput = document.getElementById("note-modal-destination");
    if (!modal || !inputEl) return;

    let target = null;
    if (stagedIdx !== null && this.stagedImports && this.stagedImports[stagedIdx]) {
      target = this.stagedImports[stagedIdx];
      this.editingNoteTarget = { stagedIdx };
    } else if (txId) {
      target = this.state.transactions.find(t => t.id === txId);
      this.editingNoteTarget = { txId };
    }
    if (!target) return;

    if (rawDescEl) rawDescEl.textContent = target.description || "";
    inputEl.value = target.notes || "";

    // Preenche campos de Pix/Transferência (com extração automática se ainda estiverem vazios)
    let autoPix = null;
    if (window.StatementParser && window.StatementParser.extractTransferPixDetails) {
      const acc = this.getAccount(target.accountId);
      autoPix = window.StatementParser.extractTransferPixDetails(target.description, target.type, acc);
    }
    if (cpInput) cpInput.value = target.counterparty || (autoPix && autoPix.counterparty) || "";
    if (origInput) origInput.value = target.originLabel || (autoPix && autoPix.originLabel) || "";
    if (destInput) destInput.value = target.destinationLabel || (autoPix && autoPix.destinationLabel) || "";

    const totalInst = Number(target.installmentTotal) || 1;
    if (instHintEl) {
      if (totalInst > 1) {
        instHintEl.textContent = `ℹ️ Compra parcelada (${totalInst}x): esta identificação será propagada automaticamente para todas as parcelas anteriores e posteriores!`;
        instHintEl.classList.remove("hidden");
      } else {
        instHintEl.classList.add("hidden");
      }
    }

    modal.classList.remove("hidden");
    setTimeout(() => {
      inputEl.focus();
      inputEl.select();
    }, 50);
  },

  closeTxNoteModal() {
    const modal = document.getElementById("modal-tx-note");
    if (modal) modal.classList.add("hidden");
    this.editingNoteTarget = null;
  },

  applyTxNoteValue(noteValue, pixOverrides = null) {
    const clean = (noteValue || "").trim();
    const targetInfo = this.editingNoteTarget;
    if (!targetInfo) return;

    const cp = pixOverrides ? (pixOverrides.counterparty || "").trim() : undefined;
    const orig = pixOverrides ? (pixOverrides.originLabel || "").trim() : undefined;
    const dest = pixOverrides ? (pixOverrides.destinationLabel || "").trim() : undefined;

    if (targetInfo.stagedIdx !== undefined && targetInfo.stagedIdx !== null) {
      const item = this.stagedImports[targetInfo.stagedIdx];
      if (!item) return;
      item.notes = clean;
      if (cp !== undefined) item.counterparty = cp;
      if (orig !== undefined) item.originLabel = orig;
      if (dest !== undefined) item.destinationLabel = dest;

      if (Number(item.installmentTotal) > 1 && window.StatementParser && window.StatementParser.areCorrelatedInstallments) {
        this.stagedImports.forEach(other => {
          if (other !== item && window.StatementParser.areCorrelatedInstallments(item, other)) {
            other.notes = clean;
          }
        });
      }
      this.closeTxNoteModal();
      this.renderImportTab(this.state.settings.activeMonth);
      this.showToast(clean || cp ? `📝 Detalhes salvos na prévia!` : "Nota removida da prévia.", "success");
      return;
    }

    if (targetInfo.txId) {
      const tx = this.state.transactions.find(t => t.id === targetInfo.txId);
      if (!tx) return;
      if (cp !== undefined) tx.counterparty = cp;
      if (orig !== undefined) tx.originLabel = orig;
      if (dest !== undefined) tx.destinationLabel = dest;

      const correlated = this.findCorrelatedInstallmentTxs(tx);
      let extraParcels = 0;
      correlated.forEach(item => {
        item.notes = clean;
        if (item.id !== tx.id) extraParcels++;
      });

      this.closeTxNoteModal();
      this.saveState(true);
      this.renderAll();

      if (!clean && !cp && !orig && !dest) {
        const msg = extraParcels > 0
          ? `Identificação removida desta e de ${extraParcels} parcela(s) correlata(s) (Ctrl+Z p/ desfazer).`
          : "Identificação removida (Ctrl+Z p/ desfazer).";
        this.showToast(msg, "info");
      } else {
        const extraMsg = extraParcels > 0 ? ` + propagada para ${extraParcels} parcela(s) correlata(s)` : "";
        this.showToast(`📝 Identificação salva${extraMsg}! (Ctrl+Z p/ desfazer)`, "success");
      }
    }
  },

  saveTxNoteFromModal(e) {
    e.preventDefault();
    const inputEl = document.getElementById("note-modal-input");
    const cpEl = document.getElementById("note-modal-counterparty");
    const origEl = document.getElementById("note-modal-origin");
    const destEl = document.getElementById("note-modal-destination");
    this.applyTxNoteValue(inputEl ? inputEl.value : "", {
      counterparty: cpEl ? cpEl.value : "",
      originLabel: origEl ? origEl.value : "",
      destinationLabel: destEl ? destEl.value : ""
    });
  },

  clearTxNote() {
    this.applyTxNoteValue("", { counterparty: "", originLabel: "", destinationLabel: "" });
  },

  populateModalAccountSelect(userId, preferredAccId = null) {
    const accSelect = document.getElementById("tx-modal-account");
    if (!accSelect) return;
    const filterOwner = this.activeUserFilter !== "ALL" ? this.activeUserFilter : userId;
    const accounts = this.getAccountsForActiveUser(filterOwner);
    accSelect.innerHTML = accounts
      .map(a => `<option value="${a.id}">${a.name}</option>`)
      .join("");
    if (preferredAccId && accounts.some(a => a.id === preferredAccId)) {
      accSelect.value = preferredAccId;
    } else if (accounts.length > 0) {
      const def = accounts.find(a => a.type === "CREDIT_CARD") || accounts[0];
      accSelect.value = def.id;
    }
  },

  openTransactionModal(prefill = {}) {
    const modal = document.getElementById("modal-transaction");
    if (!modal) return;

    const monthYear = this.state.settings.activeMonth;
    const todayISO = `${monthYear}-${String(new Date().getDate()).padStart(2, "0")}`;
    const initialUser = prefill.paidByUserId || (this.activeUserFilter !== "ALL" ? this.activeUserFilter : this.loggedUser);

    this.populateModalAccountSelect(initialUser, prefill.accountId || null);

    const subSelect = document.getElementById("tx-modal-subcategory");
    subSelect.innerHTML = this.state.categories
      .map(cat => {
        const subs = this.state.subcategories.filter(s => s.categoryId === cat.id);
        return `<optgroup label="${cat.name}">` +
          subs.map(s => `<option value="${s.id}">${this.formatSubOptionLabel(s)}</option>`).join("") +
          `</optgroup>`;
      })
      .join("");

    const projSelect = document.getElementById("tx-modal-projection");
    const monthProjs = this.state.projections.filter(p => p.monthYear === monthYear);
    projSelect.innerHTML = `<option value="">-- Automático pela subcategoria --</option>` +
      monthProjs.map(p => `<option value="${p.id}">${p.title} (Meta: ${this.formatBRL(p.plannedAmount)})</option>`).join("");

    const initialSub = prefill.subcategoryId || "sub_feira_sup";

    document.getElementById("tx-modal-type").value = prefill.type || "EXPENSE";
    document.getElementById("tx-modal-date").value = prefill.transactionDate || todayISO;
    document.getElementById("tx-modal-desc").value = prefill.description || "";
    document.getElementById("tx-modal-amount").value = prefill.amount !== undefined ? prefill.amount : "";
    document.getElementById("tx-modal-user").value = initialUser;
    subSelect.value = initialSub;
    document.getElementById("tx-modal-ownership").value = prefill.ownership || this.resolveDefaultOwnership(initialSub, initialUser);
    projSelect.value = prefill.projectionId || "";
    document.getElementById("tx-modal-installments").value = "1";

    modal.classList.remove("hidden");
  },

  onModalSubcategoryChange(subId) {
    const userSelect = document.getElementById("tx-modal-user");
    const ownSelect = document.getElementById("tx-modal-ownership");
    const projSelect = document.getElementById("tx-modal-projection");
    const userId = userSelect ? userSelect.value : this.loggedUser;

    if (ownSelect) {
      ownSelect.value = this.resolveDefaultOwnership(subId, userId);
      this.flashAutoOwnershipTag("modal-ownership-auto-tag");
    }

    if (projSelect) {
      const monthProjs = this.state.projections.filter(p => p.monthYear === this.state.settings.activeMonth);
      const matchingProj = monthProjs.find(p => p.subcategoryId === subId);
      projSelect.value = matchingProj ? matchingProj.id : "";
    }
  },

  onModalAccountChange(accId) {
    const acc = this.getAccount(accId);
    const userSelect = document.getElementById("tx-modal-user");
    const subSelect = document.getElementById("tx-modal-subcategory");
    if (acc && acc.ownerId && userSelect) {
      userSelect.value = acc.ownerId;
      if (subSelect) this.onModalSubcategoryChange(subSelect.value);
    }
  },

  onModalUserChange(userId) {
    if (this.activeUserFilter === "ALL") {
      this.populateModalAccountSelect(userId);
    }
    const subSelect = document.getElementById("tx-modal-subcategory");
    const ownSelect = document.getElementById("tx-modal-ownership");
    if (subSelect && ownSelect) {
      ownSelect.value = this.resolveDefaultOwnership(subSelect.value, userId);
      this.flashAutoOwnershipTag("modal-ownership-auto-tag");
    }
  },

  closeTransactionModal() {
    const modal = document.getElementById("modal-transaction");
    if (modal) modal.classList.add("hidden");
  },

  saveTransactionFromModal(e) {
    e.preventDefault();
    const type = document.getElementById("tx-modal-type").value;
    const txDate = document.getElementById("tx-modal-date").value;
    const description = document.getElementById("tx-modal-desc").value.trim();
    const amount = parseFloat(document.getElementById("tx-modal-amount").value);
    const accountId = document.getElementById("tx-modal-account").value;
    const paidByUserId = document.getElementById("tx-modal-user").value;
    const ownership = document.getElementById("tx-modal-ownership").value;
    const subcategoryId = document.getElementById("tx-modal-subcategory").value;
    const projectionId = document.getElementById("tx-modal-projection").value || null;
    const installments = parseInt(document.getElementById("tx-modal-installments").value, 10) || 1;

    if (!description || isNaN(amount) || amount <= 0) {
      this.showToast("Preencha a descrição e um valor válido.", "error");
      return;
    }

    const acc = this.getAccount(accountId);
    const baseMonth = window.StatementParser
      ? window.StatementParser.computeCompetenceMonth(txDate, acc, this.state.settings.activeMonth)
      : this.state.settings.activeMonth;
    const [baseY, baseM] = baseMonth.split("-").map(Number);

    for (let i = 0; i < installments; i++) {
      const targetDate = new Date(baseY, baseM - 1 + i, 1);
      const compMonth = `${targetDate.getFullYear()}-${String(targetDate.getMonth() + 1).padStart(2, "0")}`;

      this.state.transactions.push({
        id: "tx_" + Date.now() + "_" + i,
        transactionDate: txDate,
        competenceMonth: compMonth,
        description: installments > 1 ? `${description} (${i + 1}/${installments})` : description,
        amount: amount,
        type,
        accountId,
        paidByUserId,
        ownership,
        subcategoryId,
        projectionId: i === 0 ? projectionId : null,
        installmentCurrent: i + 1,
        installmentTotal: installments
      });
    }

    this.saveState(true);
    this.closeTransactionModal();
    this.renderAll();
    this.showToast(
      installments > 1
        ? `🫒 Compra parcelada registrada (${installments}x a partir de ${this.getMonthLabel(baseMonth)})!`
        : `🫒 Lançamento salvo na competência ${this.getMonthLabel(baseMonth)}!`,
      "success"
    );
  },

  openProjectionModal() {
    const modal = document.getElementById("modal-projection");
    if (!modal) return;

    const accSelect = document.getElementById("proj-modal-account");
    const userAccounts = this.getAccountsForActiveUser();
    accSelect.innerHTML = userAccounts
      .map(a => `<option value="${a.id}">${a.name}${this.activeUserFilter === "ALL" ? ` (${this.getUser(a.ownerId).name})` : ""}</option>`)
      .join("");

    const subSelect = document.getElementById("proj-modal-subcategory");
    subSelect.innerHTML = this.state.categories
      .filter(c => c.type === "EXPENSE")
      .map(cat => {
        const subs = this.state.subcategories.filter(s => s.categoryId === cat.id);
        return `<optgroup label="${cat.name}">` +
          subs.map(s => `<option value="${s.id}">${this.formatSubOptionLabel(s)}</option>`).join("") +
          `</optgroup>`;
      })
      .join("");

    const acc = this.getAccount(accSelect.value);
    const ownSelect = document.getElementById("proj-modal-ownership");
    if (ownSelect && subSelect.value) {
      ownSelect.value = this.resolveDefaultOwnership(subSelect.value, acc ? acc.ownerId : "bruno");
    }

    document.getElementById("proj-modal-title").value = "";
    document.getElementById("proj-modal-amount").value = "";
    modal.classList.remove("hidden");
  },

  onProjModalSubcategoryChange(subId) {
    const accSelect = document.getElementById("proj-modal-account");
    const acc = accSelect ? this.getAccount(accSelect.value) : null;
    const ownSelect = document.getElementById("proj-modal-ownership");
    if (ownSelect) {
      ownSelect.value = this.resolveDefaultOwnership(subId, acc ? acc.ownerId : "bruno");
    }
  },

  onProjModalAccountChange(accId) {
    const acc = this.getAccount(accId);
    const subSelect = document.getElementById("proj-modal-subcategory");
    const ownSelect = document.getElementById("proj-modal-ownership");
    if (ownSelect && subSelect) {
      ownSelect.value = this.resolveDefaultOwnership(subSelect.value, acc ? acc.ownerId : "bruno");
    }
  },

  closeProjectionModal() {
    const modal = document.getElementById("modal-projection");
    if (modal) modal.classList.add("hidden");
  },

  saveProjectionFromModal(e) {
    e.preventDefault();
    const title = document.getElementById("proj-modal-title").value.trim();
    const plannedAmount = parseFloat(document.getElementById("proj-modal-amount").value) || 0;
    const subcategoryId = document.getElementById("proj-modal-subcategory").value;
    const accountId = document.getElementById("proj-modal-account").value;
    const ownership = document.getElementById("proj-modal-ownership").value;
    const isFixed = document.getElementById("proj-modal-fixed").checked;

    if (!title) {
      this.showToast("Informe o título do gasto previsto / meta.", "error");
      return;
    }

    this.state.projections.push({
      id: "proj_" + Date.now(),
      monthYear: this.state.settings.activeMonth,
      subcategoryId,
      title,
      plannedAmount,
      accountId,
      ownership,
      isFixed,
      dueDay: 10
    });

    this.saveState(true);
    this.closeProjectionModal();
    this.renderAll();
    this.showToast(`🫒 Meta "${title}" adicionada!`, "success");
  },

  // ==========================================================================
  // ABA 5: IMPORTAR EXTRATO (OFX / CSV)
  // ==========================================================================
  recalculateStagedCompetence() {
    if (!this.stagedImports || this.stagedImports.length === 0 || !window.StatementParser) return;
    const defaultAccount = this.getAccount(this.importTargetAccountId);
    const mode = this.importCompetenceMode || "SMART_INVOICE";
    const activeMonth = this.state.settings.activeMonth;

    let forcedMonth = null;
    if (/^\d{4}-\d{2}$/.test(mode)) {
      forcedMonth = mode;
    } else if (mode === "SMART_INVOICE" && defaultAccount && defaultAccount.type === "CREDIT_CARD") {
      forcedMonth = window.StatementParser.inferInvoiceMonthFromDates(
        this.stagedImports.map(i => i.transactionDate),
        defaultAccount,
        activeMonth
      );
    }

    this.stagedImports.forEach(item => {
      const itemAcc = (item.accountId && this.getAccount(item.accountId)) || defaultAccount;
      if (!item.accountId && defaultAccount) {
        item.accountId = defaultAccount.id;
      }
      if (itemAcc) {
        item.paidByUserId = itemAcc.ownerId || "bruno";
      }
      const cycleMonth = window.StatementParser.computeCompetenceMonth(
        item.transactionDate,
        itemAcc || defaultAccount,
        activeMonth
      );
      item.cycleCompetenceMonth = cycleMonth;
      item.competenceMonth = forcedMonth || cycleMonth;
    });
  },

  onImportAccountChange(accId) {
    this.importTargetAccountId = accId;
    this.updateImportCycleRuleHint();
    if (this.stagedImports && this.stagedImports.length > 0 && window.StatementParser) {
      this.recalculateStagedCompetence();
      this.renderImportTab(this.state.settings.activeMonth);
    }
  },

  onImportCompetenceModeChange(mode) {
    this.importCompetenceMode = mode || "SMART_INVOICE";
    if (this.stagedImports && this.stagedImports.length > 0) {
      this.recalculateStagedCompetence();
      this.renderImportTab(this.state.settings.activeMonth);
      this.showToast("Competência dos lançamentos da prévia atualizada.", "info");
    }
  },

  updateImportCycleRuleHint() {
    const hintEl = document.getElementById("import-cycle-rule-hint");
    if (!hintEl || !window.StatementParser) return;
    const acc = this.getAccount(this.importTargetAccountId);
    const activeMonth = (this.state && this.state.settings && this.state.settings.activeMonth) || "2026-11";
    hintEl.innerHTML = `<strong>Regra (${acc.name}):</strong> ${window.StatementParser.describeCardCycleRule(acc, activeMonth)}`;
  },

  renderImportTab(monthYear) {
    const accSelect = document.getElementById("import-account-select");
    if (accSelect) {
      const currentVal = accSelect.value || this.importTargetAccountId;
      const userAccounts = this.getAccountsForActiveUser();
      accSelect.innerHTML = userAccounts
        .map(a => {
          const ownerTag = this.activeUserFilter === "ALL" ? ` [${this.getUser(a.ownerId).name}]` : "";
          if (a.type === "CREDIT_CARD") {
            const modeLabel = window.StatementParser
              ? window.StatementParser.getCompetenceModeLabel(a.competenceOffset)
              : "Mês da virada";
            const vCount = Array.isArray(a.virtualCards) ? a.virtualCards.length : 0;
            const vInfo = vCount > 0 ? ` • ${vCount} cartões na conta` : "";
            return `<option value="${a.id}">${a.name}${ownerTag} (Vira dia ${a.closingDay || 9} • ${modeLabel}${vInfo})</option>`;
          }
          return `<option value="${a.id}">${a.name}${ownerTag}</option>`;
        })
        .join("");
      if (userAccounts.some(a => a.id === currentVal)) {
        accSelect.value = currentVal;
      } else if (userAccounts.length > 0) {
        const preferred = userAccounts.find(a => a.type === "CREDIT_CARD") || userAccounts[0];
        accSelect.value = preferred.id;
      }
      this.importTargetAccountId = accSelect.value;
    }
    this.updateImportCycleRuleHint();

    const stagingArea = document.getElementById("import-staging-area");
    const tbody = document.getElementById("import-staging-tbody");
    const countSpan = document.getElementById("import-selected-count");
    if (!stagingArea || !tbody) return;

    if (this.stagedImports.length === 0) {
      stagingArea.classList.add("hidden");
      return;
    }

    stagingArea.classList.remove("hidden");
    const compSelect = document.getElementById("import-competence-select");
    if (compSelect) {
      compSelect.value = this.importCompetenceMode || "SMART_INVOICE";
    }

    const selectedItems = this.stagedImports.filter(i => i.selected);
    const allStatementItems = this.stagedImports;
    const importTargetAcc = this.getAccount(this.importTargetAccountId);
    const isCheckingImport = importTargetAcc && importTargetAcc.type === "CHECKING";
    if (countSpan) {
      if (isCheckingImport) {
        const calcChecking = (list) => {
          let totalIn = 0;
          let totalOut = 0;
          list.forEach(i => {
            const amt = Math.abs(Number(i.amount) || 0);
            const isIn = i.type === "TRANSFER"
              ? (i.transferDirection ? i.transferDirection === "IN" : this.getTransferDirection(i) === "IN")
              : i.type === "INCOME";
            if (isIn) totalIn += amt;
            else totalOut += amt;
          });
          return { totalIn, totalOut, netFlow: totalIn - totalOut };
        };
        const fullStmt = calcChecking(allStatementItems);
        const ledgerTag = (this.stagedImportMeta && typeof this.stagedImportMeta.ledgerBalance === "number" && !isNaN(this.stagedImportMeta.ledgerBalance))
          ? ` • <span class="text-sky-800 font-bold">Saldo Final OFX: ${this.formatBRL(this.stagedImportMeta.ledgerBalance)}</span>`
          : "";
        countSpan.innerHTML = `${selectedItems.length}/${allStatementItems.length} novos marcados • Extrato: <span class="text-emerald-700">Entradas +${this.formatBRL(fullStmt.totalIn)}</span> • <span class="text-rose-700">Saídas -${this.formatBRL(fullStmt.totalOut)}</span> = <strong class="underline">Mov. Mês: ${fullStmt.netFlow >= 0 ? "+" : ""}${this.formatBRL(fullStmt.netFlow)}</strong>${ledgerTag}`;
      } else {
        const grossPurchases = allStatementItems
          .filter(i => i.type === "EXPENSE" && Number(i.amount) > 0)
          .reduce((s, i) => s + Number(i.amount), 0);
        const creditsTotal = allStatementItems
          .filter(i => i.type === "EXPENSE" && Number(i.amount) < 0)
          .reduce((s, i) => s + Math.abs(Number(i.amount)), 0);
        const priorPayments = allStatementItems
          .filter(i => i.type === "TRANSFER")
          .reduce((s, i) => s + Math.abs(Number(i.amount)), 0);
        const netInvoice = grossPurchases - creditsTotal;
        const priorTag = priorPayments > 0
          ? ` • <span class="text-sky-700">Pag. fatura anterior +${this.formatBRL(priorPayments)} (neutro)</span>`
          : "";
        countSpan.innerHTML = `${selectedItems.length}/${allStatementItems.length} novos marcados • Compras ${this.formatBRL(grossPurchases)}${creditsTotal > 0 ? ` − Estornos <span class="text-emerald-700">${this.formatBRL(creditsTotal)}</span>` : ""} = <strong class="underline">Total da Fatura: ${this.formatBRL(netInvoice)}</strong>${priorTag}`;
      }
    }

    const importSelectAll = document.getElementById("import-select-all-checkbox");
    if (importSelectAll) {
      importSelectAll.checked = selectedItems.length === this.stagedImports.length && this.stagedImports.length > 0;
      importSelectAll.indeterminate = selectedItems.length > 0 && selectedItems.length < this.stagedImports.length;
    }

    const importBulkRecat = document.getElementById("import-bulk-recategorize");
    if (importBulkRecat) {
      importBulkRecat.innerHTML = `<option value="">🏷️ Recategorizar Marcados (${selectedItems.length}) p/...</option>` +
        this.buildSubcategorySelectOptionsHTML("", false);
    }

    this.renderStagedStatementMetaBar();

    const availableMonths = this.getStatementMonthOptions();
    const stagedOriginGroups = {};
    this.stagedImports.forEach((it, i) => {
      if (it.alreadyExists || it.type === "TRANSFER") return;
      const k = this.getTransactionOriginKey(it);
      if (!k) return;
      if (!stagedOriginGroups[k]) stagedOriginGroups[k] = [];
      stagedOriginGroups[k].push(i);
    });

    tbody.innerHTML = this.stagedImports
      .map((item, idx) => {
        const subOptions = this.buildSubcategorySelectOptionsHTML(item.subcategoryId, false);
        const stagedKey = !item.alreadyExists && item.type !== "TRANSFER" ? this.getTransactionOriginKey(item) : "";
        const sameStagedIdxs = stagedKey ? (stagedOriginGroups[stagedKey] || []) : [];
        const allStagedOriginSelected = sameStagedIdxs.length >= 2 && sameStagedIdxs.every(i => this.stagedImports[i]?.selected);
        const sameStagedBtnHTML = sameStagedIdxs.length >= 2
          ? `<button type="button" onclick="App.selectSameOriginStaged(${idx})" class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[10px] font-bold transition cursor-pointer ${
              allStagedOriginSelected
                ? "bg-lime-700 text-white border-lime-700"
                : "bg-stone-100 hover:bg-lime-100 text-stone-600 hover:text-lime-900 border-stone-200"
            }" title="Marcar todos os ${sameStagedIdxs.length} itens da mesma origem">≡ Mesma origem (${sameStagedIdxs.length})</button>`
          : "";

        const compOptions = availableMonths
          .map(m => `<option value="${m}" ${m === item.competenceMonth ? "selected" : ""}>${this.getMonthLabel(m)}</option>`)
          .join("");

        const txMonthPrefix = item.transactionDate ? item.transactionDate.substring(0, 7) : item.competenceMonth;
        const shiftedToNext = item.competenceMonth > txMonthPrefix;
        const isCredit = Number(item.amount) < 0 || item.isInvoiceCredit;
        const isIncome = item.type === "INCOME";
        const isTransfer = item.type === "TRANSFER";
        const transferDir = isTransfer ? (item.transferDirection || this.getTransferDirection(item)) : null;

        const rowClass = item.alreadyExists
          ? "opacity-45 bg-stone-50"
          : isTransfer
          ? "bg-sky-50/35 text-stone-600"
          : isIncome || isCredit
          ? "bg-emerald-50/50 hover:bg-emerald-50/80"
          : "hover:bg-stone-50/80";

        const amountColorClass = isTransfer
          ? (transferDir === "IN" ? "text-emerald-700" : "text-sky-700")
          : isIncome || isCredit
          ? "text-emerald-700"
          : isCheckingImport && item.type === "EXPENSE"
          ? "text-rose-700"
          : "text-stone-900";
        const amountFormatted = isTransfer
          ? `⇄ ${transferDir === "IN" ? "+" : "-"}${this.formatBRL(Math.abs(item.amount))}`
          : isIncome
          ? `+${this.formatBRL(Math.abs(item.amount))}`
          : isCredit
          ? `-${this.formatBRL(Math.abs(item.amount))}`
          : isCheckingImport && item.type === "EXPENSE"
          ? `-${this.formatBRL(Math.abs(item.amount))}`
          : this.formatBRL(item.amount);

        return `
          <tr class="border-b border-stone-100 text-xs ${rowClass}">
            <td class="py-2.5 px-3">
              <input
                type="checkbox"
                ${item.selected ? "checked" : ""}
                onclick="App.handleStagedCheckboxClick(event, ${idx})"
                class="w-4 h-4 rounded border-stone-300 text-lime-700 cursor-pointer"
                title="Selecionar (Shift + Clique para intervalo)"
              />
            </td>
            <td class="py-2.5 px-3 whitespace-nowrap">
              <div class="font-bold text-stone-700">${this.formatDateBR(item.transactionDate)}</div>
              <div class="text-[10px] text-stone-400">${item.transactionDate.substring(0, 4)}</div>
            </td>
            <td class="py-2.5 px-3 whitespace-nowrap">
              <select
                onchange="App.updateStagedItem(${idx}, 'competenceMonth', this.value)"
                class="oli-input rounded-lg px-2 py-1 text-xs font-bold ${shiftedToNext ? "bg-amber-50 border-amber-300 text-amber-900" : "text-stone-800"}"
              >
                ${compOptions}
              </select>
              <div class="text-[10px] mt-0.5 ${shiftedToNext ? "text-amber-700 font-semibold" : "text-lime-700 font-medium"}">
                ${this.importCompetenceMode !== "AUTO_CYCLE" ? "📌 Na fatura do mês" : shiftedToNext ? "↳ Mês seguinte" : "• Próprio mês"}
              </div>
            </td>
            <td class="py-2.5 px-3">
              <div class="font-bold text-stone-800 flex items-center gap-1.5 flex-wrap">
                <span>${item.description}</span>
                ${item.accountId ? `<span class="inline-block px-1.5 py-0.5 rounded text-[10px] font-bold" style="background:${(this.getAccount(item.accountId) || {}).color || "#84cc16"}22; color:${(this.getAccount(item.accountId) || {}).color || "#4d7c0f"}">${this.escapeHTML((this.getAccount(item.accountId) || {}).name || "")}</span>` : ""}
                ${!item.alreadyExists ? this.buildTxNoteBadgeHTML(null, item.notes, idx) : ""}
                ${!item.alreadyExists ? this.buildPixFlowBadgesHTML(null, item, idx) : ""}
                ${sameStagedBtnHTML}
              </div>
              ${item.memoryMatched && !item.alreadyExists ? `<span class="inline-block px-1.5 py-0.5 rounded bg-lime-100 text-lime-800 text-[10px] font-bold mt-0.5 mr-1">🧠 Memória do histórico</span>` : ""}
              ${isIncome && !item.alreadyExists ? `<span class="inline-block px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold mt-0.5 mr-1">↓ Entrada</span>` : ""}
              ${!isIncome && isCheckingImport && item.type === "EXPENSE" && !item.alreadyExists ? `<span class="inline-block px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 text-[10px] font-bold mt-0.5 mr-1">↑ Saída</span>` : ""}
              ${isCredit && !item.isCardInvoicePayment ? `<span class="inline-block px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold mt-0.5">Estorno / Desconto (Abate Fatura)</span>` : ""}
              ${item.alreadyExists ? `<span class="text-[10px] text-amber-600 font-semibold">Já importado (Ignorado)</span>` : ""}
              ${item.type === "TRANSFER" ? `<span class="text-[10px] text-sky-700 font-semibold">${item.subcategoryId === "sub_pag_fatura" ? (item.isCardInvoicePayment ? "💳 Pagamento da fatura anterior no extrato (Neutro • fora das despesas gerais e do total desta fatura)" : "💳 Pagamento de fatura (Compõe o saldo do extrato da Conta Corrente • fora das despesas gerais)") : `⇄ Transferência interna (${transferDir === "IN" ? "Entrada +" : "Saída -"} na conta • fora das análises gerais)`}</span>` : ""}
            </td>
            <td class="py-2.5 px-3">
              <button
                type="button"
                onclick="App.openCategoryPicker(event, { stagedIdx: ${idx} })"
                class="inline-flex items-center justify-between gap-1 oli-input rounded-lg px-2 py-1 text-xs w-44 bg-white text-stone-700 font-semibold cursor-pointer hover:border-lime-500 transition group/catbtn text-left"
                title="Recategorizar item importado (com busca)"
              >
                <span class="truncate">${this.escapeHTML((this.getSubcategory(item.subcategoryId) || {}).name || "Sem Categoria")}</span>
                <i data-lucide="chevron-down" class="w-3 h-3 text-stone-400 group-hover/catbtn:text-stone-600 shrink-0"></i>
              </button>
            </td>
            <td class="py-2.5 px-3">
              <select
                onchange="App.updateStagedItem(${idx}, 'ownership', this.value)"
                class="oli-input rounded-lg px-2 py-1 text-xs"
              >
                <option value="COLLECTIVE" ${item.ownership === "COLLECTIVE" ? "selected" : ""}>Coletivo</option>
                <option value="INDIVIDUAL_BRUNO" ${item.ownership === "INDIVIDUAL_BRUNO" ? "selected" : ""}>Só Bruno</option>
                <option value="INDIVIDUAL_NUBIA" ${item.ownership === "INDIVIDUAL_NUBIA" ? "selected" : ""}>Só Núbia</option>
              </select>
            </td>
            <td class="py-2.5 px-3 text-right font-extrabold whitespace-nowrap ${amountColorClass}">
              ${amountFormatted}
            </td>
          </tr>
        `;
      })
      .join("");
    if (!this._batchRenderingTab) {
      this.refreshLucideIcons(stagingArea);
    }
  },

  renderStagedStatementMetaBar() {
    const bar = document.getElementById("import-staging-statement-meta");
    if (!bar) return;
    if (!this.stagedImportMeta) {
      const targetAcc = this.getAccount(this.importTargetAccountId);
      const dates = (this.stagedImports || []).map(i => i.transactionDate).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
      const months = (this.stagedImports || []).map(i => i.competenceMonth).filter(Boolean);
      const primaryMonth = months[0] || this.state.settings.activeMonth;
      const maxDate = dates[dates.length - 1] || `${primaryMonth}-01`;
      const parser = window.StatementParser;
      this.stagedImportMeta = {
        fileName: "Extrato selecionado",
        accountId: this.importTargetAccountId,
        primaryMonth,
        periodStart: dates[0] || maxDate,
        periodEnd: maxDate,
        cutoffDate: maxDate,
        status: parser && parser.inferStatementImportStatus ? parser.inferStatementImportStatus(targetAcc, primaryMonth, maxDate) : "PARTIAL",
        consolidatePartial: true
      };
    }

    const meta = this.stagedImportMeta;
    const acc = this.getAccount(meta.accountId || this.importTargetAccountId);
    const hasExistingPartial = (this.state.statementImports || []).some(
      b => b.accountId === meta.accountId && b.status === "PARTIAL" &&
        this.stagedImports.some(i => i.competenceMonth === b.competenceMonth)
    );
    const hasExistingInScope = (this.state.transactions || []).some(
      t => t.accountId === meta.accountId && this.stagedImports.some(i => i.competenceMonth === t.competenceMonth)
    );
    const parser = window.StatementParser;
    const cov = parser && parser.evaluateStatementCoverage
      ? parser.evaluateStatementCoverage(acc, meta.primaryMonth || this.state.settings.activeMonth, meta.cutoffDate, meta.status)
      : { pct: meta.status === "COMPLETE" ? 100 : 50 };
    const hasLedger = typeof meta.ledgerBalance === "number" && !isNaN(meta.ledgerBalance);

    bar.innerHTML = `
      <div class="flex flex-wrap items-center gap-2.5">
        <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-lime-200 font-bold text-stone-800">
          <span>📄</span>
          <span class="truncate max-w-[200px]" title="${this.escapeHTML(meta.fileName)}">${this.escapeHTML(meta.fileName)}</span>
        </span>
        ${hasLedger ? `
          <span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 font-extrabold text-xs">
            <span>⚖️ Saldo OFX:</span>
            <span class="tabular-nums">${this.formatBRL(acc && acc.type === "CREDIT_CARD" ? Math.abs(meta.ledgerBalance) : meta.ledgerBalance)}</span>
          </span>
        ` : ""}
        <div class="flex items-center gap-1.5">
          <span class="font-bold text-stone-600">Situação:</span>
          <select
            onchange="App.updateStagedMeta('status', this.value)"
            class="oli-input rounded-lg px-2.5 py-1 text-xs font-bold bg-white"
          >
            <option value="PARTIAL" ${meta.status === "PARTIAL" ? "selected" : ""}>🌗 Parcial (${cov.pct}% do período)</option>
            <option value="COMPLETE" ${meta.status === "COMPLETE" ? "selected" : ""}>✅ Completo / Fechado (100%)</option>
          </select>
        </div>
        <div class="flex items-center gap-1.5">
          <span class="font-bold text-stone-600">Cobertura até:</span>
          <input
            type="date"
            value="${meta.cutoffDate || ""}"
            onchange="App.updateStagedMeta('cutoffDate', this.value)"
            class="oli-input rounded-lg px-2 py-1 text-xs font-semibold bg-white"
          />
        </div>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        ${hasExistingPartial ? `
          <label class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-sky-50 border border-sky-200 text-sky-900 font-bold cursor-pointer">
            <input
              type="checkbox"
              ${meta.consolidatePartial !== false ? "checked" : ""}
              onchange="App.updateStagedMeta('consolidatePartial', this.checked)"
              class="w-3.5 h-3.5 rounded border-sky-400 text-lime-700"
            />
            <span>Consolidar com parcial anterior</span>
          </label>
        ` : ""}
        ${hasExistingInScope ? `
          <label class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 font-bold cursor-pointer" title="Remove duplicidades ou sobras antigas da mesma conta/competência dentro do período deste extrato, preservando categorias e notas que você já editou">
            <input
              type="checkbox"
              ${meta.reconcileExactMirror ? "checked" : ""}
              onchange="App.updateStagedMeta('reconcileExactMirror', this.checked)"
              class="w-3.5 h-3.5 rounded border-emerald-400 text-lime-700"
            />
            <span>Espelho do extrato</span>
          </label>
        ` : ""}
      </div>
    `;
  },

  updateStagedMeta(field, value) {
    if (!this.stagedImportMeta) return;
    this.stagedImportMeta[field] = value;
    this.renderStagedStatementMetaBar();
  },

  stageParsedStatement(parsed, fileName, account, monthYear, explicitRange = {}) {
    const accId = account ? account.id : this.importTargetAccountId;
    const txDates = parsed.map(p => p.transactionDate).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
    const periodStart = txDates[0] || explicitRange.dtStart || `${monthYear}-01`;
    const periodEnd = txDates[txDates.length - 1] || explicitRange.dtEnd || periodStart;
    const explicitCutoff = parsed[0]?.pdfExplicitCutoff || explicitRange.dtEnd || null;
    const cutoffDate = explicitCutoff && explicitCutoff > periodEnd ? explicitCutoff : periodEnd;
    const months = Array.from(new Set(parsed.map(i => i.competenceMonth).filter(Boolean)));
    const primaryMonth = months[months.length - 1] || monthYear;
    const inferredStatus = window.StatementParser.inferStatementImportStatus
      ? window.StatementParser.inferStatementImportStatus(account, primaryMonth, cutoffDate)
      : "PARTIAL";

    const scopePairs = new Set(parsed.map(i => `${i.accountId || accId}__${i.competenceMonth || primaryMonth}`));
    this.pushUndoSnapshot();
    this.stagedImports = parsed;
    this.stagedImportMeta = {
      fileName,
      accountId: accId,
      primaryMonth,
      periodStart: explicitRange.dtStart && explicitRange.dtStart < periodStart ? explicitRange.dtStart : periodStart,
      periodEnd: explicitRange.dtEnd && explicitRange.dtEnd > periodEnd ? explicitRange.dtEnd : periodEnd,
      cutoffDate,
      ledgerBalance: typeof explicitRange.ledgerBalance === "number" ? explicitRange.ledgerBalance : null,
      balanceDate: explicitRange.balanceDate || null,
      ledgerByAccount: explicitRange.ledgerByAccount || {},
      status: inferredStatus,
      consolidatePartial: true,
      reconcileExactMirror: scopePairs.size === 1
    };
    this.lastSavedSnapshot = JSON.stringify({
      state: this.state,
      stagedImports: this.stagedImports
    });
    this.renderImportTab(monthYear);
    this.updateUndoAndBulkUI();
    const detectedMonths = Array.from(new Set(parsed.map(i => this.getMonthLabel(i.competenceMonth))));
    this.showToast(`🫒 ${parsed.length} lançamentos prontos para revisão (${detectedMonths.join(", ")})!`, "success");
  },

  setImportLoading(isLoading, text = "Processando extratos...") {
    const idleEl = document.getElementById("import-drop-zone-idle");
    const loadEl = document.getElementById("import-drop-zone-loading");
    const textEl = document.getElementById("import-drop-zone-loading-text");
    const dropZone = document.getElementById("import-drop-zone");

    if (textEl && text) {
      textEl.textContent = text;
    }

    if (isLoading) {
      if (idleEl) idleEl.classList.add("hidden");
      if (loadEl) loadEl.classList.remove("hidden");
      if (dropZone) {
        dropZone.classList.add("border-lime-600", "bg-lime-50/70");
        dropZone.style.pointerEvents = "none";
      }
    } else {
      if (idleEl) idleEl.classList.remove("hidden");
      if (loadEl) loadEl.classList.add("hidden");
      if (dropZone) {
        dropZone.classList.remove("border-lime-600", "bg-lime-50/70", "bg-lime-100/70", "ring-2", "ring-lime-500/40", "scale-[1.01]");
        dropZone.style.pointerEvents = "";
      }
    }
  },

  handleImportDragEnter(e) {
    e.preventDefault();
    e.stopPropagation();
    const dropZone = document.getElementById("import-drop-zone");
    if (dropZone) {
      dropZone.classList.add("border-lime-600", "bg-lime-100/70", "ring-2", "ring-lime-500/40", "scale-[1.01]");
    }
  },

  handleImportDragOver(e) {
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer) {
      e.dataTransfer.dropEffect = "copy";
    }
    const dropZone = document.getElementById("import-drop-zone");
    if (dropZone && !dropZone.classList.contains("border-lime-600")) {
      dropZone.classList.add("border-lime-600", "bg-lime-100/70", "ring-2", "ring-lime-500/40", "scale-[1.01]");
    }
  },

  handleImportDragLeave(e) {
    e.preventDefault();
    e.stopPropagation();
    const dropZone = document.getElementById("import-drop-zone");
    if (dropZone && !dropZone.contains(e.relatedTarget)) {
      dropZone.classList.remove("border-lime-600", "bg-lime-100/70", "ring-2", "ring-lime-500/40", "scale-[1.01]");
    }
  },

  handleImportDrop(e) {
    e.preventDefault();
    e.stopPropagation();
    const dropZone = document.getElementById("import-drop-zone");
    if (dropZone) {
      dropZone.classList.remove("border-lime-600", "bg-lime-100/70", "ring-2", "ring-lime-500/40", "scale-[1.01]");
    }
    const files = e.dataTransfer ? e.dataTransfer.files : null;
    if (files && files.length > 0) {
      this.handleStatementFileUpload(files);
    }
  },

  resolveAccountForFile(file, fallbackAccountId, contentText = "", pdfInfo = null) {
    const accounts = this.state.accounts || [];
    const defaultAcc = this.getAccount(fallbackAccountId) || accounts[0];
    if (!file) return defaultAcc;

    const rawName = (file.name || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
    const isPdf = (file.name || "").toLowerCase().endsWith(".pdf") || file.type === "application/pdf";
    const text = String(contentText || "");
    const firstLineNorm = (text.split(/\r?\n/)[0] || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toUpperCase()
      .trim();

    // 1. Detecção do TIPO DE EXTRATO (Cartão de Crédito vs. Conta Corrente) pelo conteúdo interno + nome
    let detectedType = (pdfInfo && pdfInfo.detectedType) || null;
    if (!detectedType) {
      if (/<CREDITCARDMSGSRSV1>|<CCSTMTRS>|<CCACCTFROM>/i.test(text)) {
        detectedType = "CREDIT_CARD";
      } else if (/<BANKMSGSRSV1>|<STMTRS>|<BANKACCTFROM>/i.test(text)) {
        detectedType = "CHECKING";
      } else if (/^DATA[,;]VALOR[,;]IDENTIFICADOR[,;]DESCRI/i.test(firstLineNorm)) {
        detectedType = "CHECKING";
      } else if (/^DATE[,;](?:CATEGORY[,;])?TITLE[,;]AMOUNT/i.test(firstLineNorm)) {
        detectedType = "CREDIT_CARD";
      } else if (isPdf && text.trim().length > 0 && window.StatementParser && window.StatementParser.detectPdfDocumentInfo) {
        const inferred = window.StatementParser.detectPdfDocumentInfo(text.split(/\r?\n/).slice(0, 60), text.split(/\r?\n/), file.name);
        detectedType = inferred.detectedType || null;
      }
    }

    if (!detectedType) {
      if (rawName.includes("FATURA") || rawName.includes("CARTAO") || rawName.includes("CREDIT") || rawName.includes("ITAUCARD") || rawName.includes("OUROCARD")) {
        detectedType = "CREDIT_CARD";
      } else if (rawName.includes("EXTRATO") || rawName.includes("CONTA") || rawName.includes("CORRENTE") || /\bCC\b/.test(rawName) || rawName.includes("CHECKING")) {
        detectedType = "CHECKING";
      }
    }

    // 2. Detecção do BANCO (BB, Nubank, Itaú, Inter) pelo conteúdo interno + nome
    let detectedBank = (pdfInfo && pdfInfo.detectedBank) || null;
    if (!detectedBank) {
      if (
        /<(?:BANKID|FID)>\s*0*1\s*(?:<|\r|\n)/i.test(text) ||
        /<(?:ORG|FI)>[^<\r\n]*BANCO\s+DO\s+BRASIL/i.test(text) ||
        /Pix\s*-\s*(?:Enviado|Recebido)\s*-\s*\d{2}\/\d{2}/i.test(text) ||
        /BB\s+Rende\s+F[aá]cil|Tarifa\s+Pacote\s+de\s+Servi/i.test(text)
      ) {
        detectedBank = "BB";
      } else if (
        /<(?:BANKID|FID)>\s*0*260\s*(?:<|\r|\n)/i.test(text) ||
        /<(?:ORG|FI)>[^<\r\n]*(?:NU\s+PAGAMENTOS|NUBANK)/i.test(text) ||
        /Transfer[êe]ncia\s+(?:enviada|recebida)\s+pelo\s+Pix\s+-/i.test(text) ||
        /<FITID>\s*[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(text) ||
        /^DATA[,;]VALOR[,;]IDENTIFICADOR[,;]DESCRI/i.test(firstLineNorm) ||
        /^DATE[,;](?:CATEGORY[,;])?TITLE[,;]AMOUNT/i.test(firstLineNorm)
      ) {
        detectedBank = "NUBANK";
      } else if (
        /<(?:BANKID|FID)>\s*0*341\s*(?:<|\r|\n)/i.test(text) ||
        /<(?:ORG|FI)>[^<\r\n]*ITAU/i.test(text) ||
        /REND\s+PAGO\s+APLIC\s+AUT|SISPAG|ITAU\s+UNIBANCO|ITAUCARD|UNICLASS|PERSONNALITE/i.test(text)
      ) {
        detectedBank = "ITAU";
      } else if (
        /<(?:BANKID|FID)>\s*0*77\s*(?:<|\r|\n)/i.test(text) ||
        /BANCO\s+INTER/i.test(text)
      ) {
        detectedBank = "INTER";
      }
    }

    if (!detectedBank) {
      if (rawName.includes("ITAU")) detectedBank = "ITAU";
      else if (rawName.includes("NUBANK") || rawName.includes("NU_") || rawName.includes("NUPAY")) detectedBank = "NUBANK";
      else if (rawName.includes("BRASIL") || rawName.includes("OUROCARD") || /\bBB\b/.test(rawName)) detectedBank = "BB";
      else if (rawName.includes("INTER")) detectedBank = "INTER";
      else if (isPdf) detectedBank = "ITAU";
    }

    let bankMatches = [];
    if (detectedBank === "ITAU") {
      bankMatches = accounts.filter(a => {
        const aName = (a.name || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
        return aName.includes("ITAU");
      });
    } else if (detectedBank === "NUBANK") {
      bankMatches = accounts.filter(a => {
        const aName = (a.name || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
        return aName.includes("NUBANK");
      });
    } else if (detectedBank === "BB") {
      bankMatches = accounts.filter(a => {
        const aName = (a.name || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
        return aName.includes("BRASIL") || aName.includes("BB") || aName.includes("OUROCARD");
      });
    } else if (detectedBank === "INTER") {
      bankMatches = accounts.filter(a => {
        const aName = (a.name || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
        return aName.includes("INTER");
      });
    }

    const preferredOwner = (this.activeUserFilter === "bruno" || this.activeUserFilter === "nubia")
      ? this.activeUserFilter
      : (defaultAcc && defaultAcc.ownerId) || null;
    const pickPreferred = (list) => {
      if (!list || list.length === 0) return null;
      if (preferredOwner) {
        const owned = list.find(a => a.ownerId === preferredOwner);
        if (owned) return owned;
      }
      return list[0];
    };

    if (bankMatches.length > 0) {
      if (detectedType === "CREDIT_CARD") {
        const card = pickPreferred(bankMatches.filter(a => a.type === "CREDIT_CARD"));
        if (card) return card;
      }
      if (detectedType === "CHECKING") {
        const checking = pickPreferred(bankMatches.filter(a => a.type === "CHECKING"));
        if (checking) return checking;
      }
      if (defaultAcc && bankMatches.some(a => a.id === defaultAcc.id)) {
        return defaultAcc;
      }
      return pickPreferred(bankMatches);
    }

    if (detectedType) {
      if (defaultAcc && defaultAcc.type === detectedType) return defaultAcc;
      const typeMatch = pickPreferred(accounts.filter(a => a.type === detectedType));
      if (typeMatch) return typeMatch;
    }

    return defaultAcc;
  },

  triggerFolderStatementUpload() {
    const folderInput = document.getElementById("import-folder-input");
    if (folderInput) {
      folderInput.click();
    }
  },

  async handleFolderStatementUpload(fileList, inputEl = null) {
    if (!fileList || fileList.length === 0) return;
    const allFiles = Array.from(fileList);
    const validStatementFiles = allFiles.filter(f => {
      const name = (f && f.name || "").toLowerCase();
      return name.endsWith(".ofx") || name.endsWith(".csv") || name.endsWith(".pdf");
    });

    if (validStatementFiles.length === 0) {
      if (inputEl) inputEl.value = "";
      this.showToast("Nenhum arquivo .OFX, .CSV ou .PDF encontrado na pasta selecionada.", "error");
      return;
    }

    await this.handleStatementFileUpload(validStatementFiles, inputEl, { fromFolder: true });
  },

  async checkSharedOrLaunchedFiles() {
    // 1. Suporte a Web Share Target (arquivos enviados pelo menu "Compartilhar" do Android)
    try {
      if ("caches" in window) {
        const cache = await caches.open("olifinancas-shared-files-v1");
        const metaResp = await cache.match("/__shared_meta__");
        if (metaResp) {
          const metaList = await metaResp.json();
          const sharedFiles = [];
          for (const meta of metaList) {
            const fileResp = await cache.match(meta.key);
            if (fileResp) {
              const blob = await fileResp.blob();
              sharedFiles.push(
                new File([blob], meta.name || "extrato.ofx", {
                  type: meta.type || blob.type || "application/octet-stream",
                  lastModified: meta.lastModified || Date.now()
                })
              );
            }
          }
          const keys = await cache.keys();
          await Promise.all(keys.map(k => cache.delete(k)));

          if (window.location.search.includes("shared") || window.location.search.includes("share-target")) {
            window.history.replaceState({}, document.title, window.location.pathname);
          }

          if (sharedFiles.length > 0) {
            this.switchTab("dashboard");
            this.setDashboardEntryMode("IMPORT");
            await this.handleStatementFileUpload(sharedFiles);
          }
        }
      }
    } catch (err) {
      console.warn("Aviso ao verificar arquivos compartilhados:", err);
    }

    // 2. Suporte a File Handling API ("Abrir com OliFinanças")
    try {
      if ("launchQueue" in window && window.launchQueue && typeof window.launchQueue.setConsumer === "function") {
        window.launchQueue.setConsumer(async (launchParams) => {
          if (!launchParams || !Array.isArray(launchParams.files) || launchParams.files.length === 0) return;
          const files = [];
          for (const handle of launchParams.files) {
            if (handle && typeof handle.getFile === "function") {
              files.push(await handle.getFile());
            }
          }
          if (files.length > 0) {
            this.switchTab("dashboard");
            this.setDashboardEntryMode("IMPORT");
            await this.handleStatementFileUpload(files);
          }
        });
      }
    } catch (err) {
      console.warn("Aviso File Handling API:", err);
    }

    // 3. Suporte à ponte nativa do APK Android ("Abrir com OliFinanças" / "Compartilhar")
    await this.consumeAndroidBridgeFiles();
  },

  async consumeAndroidBridgeFiles() {
    try {
      if (!this._initialSyncReady) return;
      if (!window.AndroidBridge || typeof window.AndroidBridge.consumePendingFilesJson !== "function") return;
      const rawJson = window.AndroidBridge.consumePendingFilesJson();
      if (!rawJson) return;
      const items = JSON.parse(rawJson);
      if (!Array.isArray(items) || items.length === 0) return;

      const files = items.map((it, idx) => {
        const cleanB64 = String(it.base64 || "").replace(/\s+/g, "");
        const binStr = atob(cleanB64);
        const len = binStr.length;
        const bytes = new Uint8Array(len);
        for (let i = 0; i < len; i++) {
          bytes[i] = binStr.charCodeAt(i);
        }
        return new File([bytes], it.name || `extrato_${idx + 1}.ofx`, {
          type: it.mime || "application/octet-stream",
          lastModified: Date.now()
        });
      });

      if (files.length > 0) {
        this.switchTab("dashboard");
        this.setDashboardEntryMode("IMPORT");
        await this.handleStatementFileUpload(files);
        setTimeout(() => {
          const stagingEl = document.getElementById("import-staging-area");
          if (stagingEl && !stagingEl.classList.contains("hidden")) {
            stagingEl.scrollIntoView({ behavior: "smooth", block: "start" });
          }
        }, 120);
      }
    } catch (err) {
      console.error("Erro ao receber arquivo nativo do Android:", err);
      this.showToast(`Erro ao ler arquivo recebido: ${err && err.message ? err.message : "formato inválido"}`, "error");
    }
  },

  async extractPdfLinesWithPassword(file) {
    const buffer = await file.arrayBuffer();
    let password = null;
    while (true) {
      try {
        return await window.StatementParser.extractPdfTextLines(buffer.slice(0), password);
      } catch (pdfErr) {
        if (pdfErr && (pdfErr.name === "PasswordException" || /password/i.test(pdfErr.message || ""))) {
          const promptMsg = password === null
            ? `O PDF "${file.name}" do Itaú está protegido por senha (geralmente os primeiros dígitos do CPF). Informe a senha para abrir:`
            : `Senha incorreta para "${file.name}". Tente novamente:`;
          const entered = prompt(promptMsg, "");
          if (entered === null) {
            return null;
          }
          password = entered.trim();
        } else {
          throw pdfErr;
        }
      }
    }
  },

  async parsePdfFile(file, account, monthYear) {
    const extracted = await this.extractPdfLinesWithPassword(file);
    if (!extracted) return null;
    return window.StatementParser.parseItauPdfLines(
      extracted.lines,
      extracted.headerLines,
      account,
      monthYear,
      this.state,
      this.importCompetenceMode
    );
  },

  readTextFile(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => resolve(e.target.result);
      reader.onerror = (e) => reject(e);
      reader.readAsText(file, "UTF-8");
    });
  },

  async handleStatementFileUpload(fileList, inputEl = null, options = {}) {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    const accSelect = document.getElementById("import-account-select");
    const defaultAccId = (accSelect && accSelect.value) || this.importTargetAccountId || "cc_bruno";
    this.importTargetAccountId = defaultAccId;
    const monthYear = this.state.settings.activeMonth;
    const compSelect = document.getElementById("import-competence-select");
    this.importCompetenceMode = (compSelect && compSelect.value) || "SMART_INVOICE";

    this.setImportLoading(true, files.length > 1 ? `Lendo 1 de ${files.length}: ${files[0].name}...` : `Lendo ${files[0].name}...`);

    const allParsedTxs = [];
    const processedFiles = [];
    const detectedAccountsNames = new Set();
    const errors = [];
    let combinedRange = { dtStart: null, dtEnd: null };
    let primaryAccount = this.getAccount(defaultAccId);

    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        this.setImportLoading(true, files.length > 1 ? `Lendo ${i + 1} de ${files.length}: ${file.name}...` : `Processando ${file.name}...`);

        const isPdf = file.name.toLowerCase().endsWith(".pdf") || file.type === "application/pdf";

        try {
          if (isPdf) {
            const extracted = await this.extractPdfLinesWithPassword(file);
            if (!extracted) continue;

            const pdfInfo = window.StatementParser.detectPdfDocumentInfo
              ? window.StatementParser.detectPdfDocumentInfo(extracted.headerLines, extracted.lines, file.name)
              : null;

            if (pdfInfo && pdfInfo.isDDC) {
              errors.push(`${file.name}: documento DDC de financiamento (importe na aba Parcelas)`);
              continue;
            }

            const pdfTextSample = [...(extracted.headerLines || []), ...(extracted.lines || []).slice(0, 80)].join("\n");
            const fileAccount = this.resolveAccountForFile(file, defaultAccId, pdfTextSample, pdfInfo);
            if (i === 0) primaryAccount = fileAccount;
            if (fileAccount && fileAccount.name) detectedAccountsNames.add(fileAccount.name);

            const parsed = window.StatementParser.parseItauPdfLines(
              extracted.lines,
              extracted.headerLines,
              fileAccount,
              monthYear,
              this.state,
              this.importCompetenceMode
            );
            if (!parsed) continue;
            if (parsed.length === 0) {
              errors.push(`${file.name}: nenhum lançamento reconhecido`);
            } else {
              parsed.forEach(tx => {
                if (!tx.accountId) tx.accountId = fileAccount ? fileAccount.id : defaultAccId;
                tx._sourceFile = file.name;
              });
              allParsedTxs.push(...parsed);
              processedFiles.push(file.name);

              const firstItem = parsed[0] || {};
              if (firstItem.pdfPeriodStart && (!combinedRange.dtStart || firstItem.pdfPeriodStart < combinedRange.dtStart)) {
                combinedRange.dtStart = firstItem.pdfPeriodStart;
              }
              if (firstItem.pdfExplicitCutoff && (!combinedRange.dtEnd || firstItem.pdfExplicitCutoff > combinedRange.dtEnd)) {
                combinedRange.dtEnd = firstItem.pdfExplicitCutoff;
              }
              if (typeof firstItem.pdfLedgerBalance === "number" && !isNaN(firstItem.pdfLedgerBalance)) {
                if (!combinedRange.ledgerByAccount) combinedRange.ledgerByAccount = {};
                const targetAccKey = fileAccount ? fileAccount.id : defaultAccId;
                const targetCompMonth = parsed[parsed.length - 1]?.competenceMonth || monthYear;
                combinedRange.ledgerByAccount[`${targetAccKey}__${targetCompMonth}`] = {
                  ledgerBalance: firstItem.pdfLedgerBalance,
                  balanceDate: firstItem.pdfBalanceDate || firstItem.pdfExplicitCutoff || null
                };
                if (files.length === 1 || i === 0) {
                  combinedRange.ledgerBalance = firstItem.pdfLedgerBalance;
                  combinedRange.balanceDate = firstItem.pdfBalanceDate || firstItem.pdfExplicitCutoff || null;
                }
              }
            }
          } else {
            const content = await this.readTextFile(file);
            const fileAccount = this.resolveAccountForFile(file, defaultAccId, content);
            if (i === 0) primaryAccount = fileAccount;
            if (fileAccount && fileAccount.name) detectedAccountsNames.add(fileAccount.name);

            const isOFX = file.name.toLowerCase().endsWith(".ofx") || content.includes("<OFX>") || content.includes("<STMTTRN>");
            const parsed = isOFX
              ? window.StatementParser.parseOFX(content, fileAccount, monthYear, this.state, this.importCompetenceMode)
              : window.StatementParser.parseCSV(content, fileAccount, monthYear, this.state, this.importCompetenceMode);

            if (!parsed || parsed.length === 0) {
              errors.push(`${file.name}: nenhuma transação encontrada`);
            } else {
              parsed.forEach(tx => {
                if (!tx.accountId) tx.accountId = fileAccount ? fileAccount.id : defaultAccId;
                tx._sourceFile = file.name;
              });
              allParsedTxs.push(...parsed);
              processedFiles.push(file.name);

              if (isOFX && window.StatementParser.extractOFXDateRange) {
                const r = window.StatementParser.extractOFXDateRange(content);
                if (r && r.dtStart && (!combinedRange.dtStart || r.dtStart < combinedRange.dtStart)) combinedRange.dtStart = r.dtStart;
                if (r && r.dtEnd && (!combinedRange.dtEnd || r.dtEnd > combinedRange.dtEnd)) combinedRange.dtEnd = r.dtEnd;
                if (r && typeof r.ledgerBalance === "number" && !isNaN(r.ledgerBalance)) {
                  if (!combinedRange.ledgerByAccount) combinedRange.ledgerByAccount = {};
                  const targetAccKey = fileAccount ? fileAccount.id : defaultAccId;
                  const targetCompMonth = parsed[parsed.length - 1]?.competenceMonth || monthYear;
                  combinedRange.ledgerByAccount[`${targetAccKey}__${targetCompMonth}`] = {
                    ledgerBalance: r.ledgerBalance,
                    balanceDate: r.balanceDate || r.dtEnd || null
                  };
                  if (files.length === 1 || i === 0) {
                    combinedRange.ledgerBalance = r.ledgerBalance;
                    combinedRange.balanceDate = r.balanceDate || r.dtEnd || null;
                  }
                }
              }
            }
          }
        } catch (fileErr) {
          console.error(`Erro ao processar arquivo ${file.name}:`, fileErr);
          errors.push(`${file.name}: erro na leitura`);
        }
      }
    } finally {
      this.setImportLoading(false);
      if (inputEl) inputEl.value = "";
    }

    if (allParsedTxs.length === 0) {
      if (errors.length > 0) {
        this.showToast(`Nenhum lançamento importado (${errors.join("; ")}).`, "error");
      }
      return;
    }

    // Atualiza o seletor de conta na interface com a conta principal detectada automaticamente
    if (primaryAccount && primaryAccount.id) {
      this.importTargetAccountId = primaryAccount.id;
      if (accSelect && Array.from(accSelect.options).some(o => o.value === primaryAccount.id)) {
        accSelect.value = primaryAccount.id;
      }
    }

    // Deduplicação inteligente de transações entre arquivos idênticos enviados juntos (preservando ocorrências _2, _3 do mesmo dia dentro do extrato)
    const seenKeys = new Set();
    const deduplicatedTxs = [];
    for (const tx of allParsedTxs) {
      const key = tx.importHash || `${tx.accountId || ""}_${tx.competenceMonth || ""}_${tx.transactionDate}_${Math.round((tx.amount || 0) * 100)}_${(tx.description || "").trim().toUpperCase()}`;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        deduplicatedTxs.push(tx);
      }
    }

    // Se veio da leitura de pasta (fromFolder), verifica se há itens novos ainda não importados
    if (options && options.fromFolder) {
      const newPendingTxs = deduplicatedTxs.filter(t => !t.alreadyExists && !t.isCardInvoicePayment);
      if (newPendingTxs.length === 0) {
        this.showToast(`🫒 Pasta verificada (${processedFiles.length} arquivo(s)): todos os lançamentos já foram importados!`, "info");
        return;
      }
    }

    const detectedAccLabel = detectedAccountsNames.size > 0
      ? ` • Detectado: ${Array.from(detectedAccountsNames).join(", ")}`
      : "";
    const summaryFileName = processedFiles.length === 1
      ? `${processedFiles[0]}${detectedAccLabel}`
      : `${processedFiles.length} extratos (${processedFiles.join(", ")})${detectedAccLabel}`;

    this.stageParsedStatement(deduplicatedTxs, summaryFileName, primaryAccount, monthYear, combinedRange);

    if (errors.length > 0) {
      this.showToast(`Atenção: alguns arquivos apresentaram erros (${errors.join("; ")})`, "warning");
    }
  },

  loadSampleNubankExtract() {
    const accSelect = document.getElementById("import-account-select");
    const firstCard = this.state.accounts.find(a => a.type === "CREDIT_CARD");
    const accId = (accSelect && accSelect.value) || (firstCard && firstCard.id) || "cc_bruno";
    if (accSelect) accSelect.value = accId;
    this.importTargetAccountId = accId;
    const account = this.getAccount(accId);
    const monthYear = this.state.settings.activeMonth;
    const sampleOFX = window.StatementParser.getSampleNubankOFX();
    const compSelect = document.getElementById("import-competence-select");
    this.importCompetenceMode = (compSelect && compSelect.value) || "SMART_INVOICE";

    const parsed = window.StatementParser.parseOFX(sampleOFX, account, monthYear, this.state, this.importCompetenceMode);
    const txDates = parsed.map(p => p.transactionDate).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
    const maxDate = txDates[txDates.length - 1] || `${monthYear}-08`;
    const primaryMonth = parsed[parsed.length - 1]?.competenceMonth || monthYear;

    this.pushUndoSnapshot();
    this.stagedImports = parsed;
    this.stagedImportMeta = {
      fileName: "nubank_exemplo.ofx",
      accountId: accId,
      primaryMonth,
      periodStart: txDates[0] || maxDate,
      periodEnd: maxDate,
      cutoffDate: maxDate,
      status: window.StatementParser.inferStatementImportStatus
        ? window.StatementParser.inferStatementImportStatus(account, primaryMonth, maxDate)
        : "PARTIAL",
      consolidatePartial: true
    };
    this.lastSavedSnapshot = JSON.stringify({
      state: this.state,
      stagedImports: this.stagedImports
    });
    this.renderImportTab(monthYear);
    this.updateUndoAndBulkUI();
    this.showToast("🫒 Extrato exemplo carregado!", "info");
  },

  toggleStagedItem(idx, checked) {
    if (!this.stagedImports[idx]) return;
    this.stagedImports[idx].selected = checked;
    this.renderImportTab(this.state.settings.activeMonth);
  },

  handleStagedCheckboxClick(event, idx) {
    if (!this.stagedImports[idx]) return;
    const checked = event.target.checked;
    if (event.shiftKey && this.lastClickedStagedIdx !== null && this.stagedImports[this.lastClickedStagedIdx]) {
      const [from, to] = this.lastClickedStagedIdx < idx ? [this.lastClickedStagedIdx, idx] : [idx, this.lastClickedStagedIdx];
      for (let i = from; i <= to; i++) {
        if (this.stagedImports[i]) this.stagedImports[i].selected = checked;
      }
    } else {
      this.stagedImports[idx].selected = checked;
    }
    this.lastClickedStagedIdx = idx;
    this.renderImportTab(this.state.settings.activeMonth);
  },

  selectSameOriginStaged(idx) {
    const item = this.stagedImports[idx];
    if (!item) return;
    const key = this.getTransactionOriginKey(item);
    if (!key) return;
    const matchingIdxs = [];
    this.stagedImports.forEach((it, i) => {
      if (!it.alreadyExists && it.type !== "TRANSFER" && this.getTransactionOriginKey(it) === key) {
        matchingIdxs.push(i);
      }
    });
    if (matchingIdxs.length === 0) return;
    const allSelected = matchingIdxs.every(i => this.stagedImports[i].selected);
    matchingIdxs.forEach(i => {
      this.stagedImports[i].selected = !allSelected;
    });
    this.renderImportStagingTable();
  },

  toggleSelectAllStaged(checked) {
    this.stagedImports.forEach(item => {
      item.selected = Boolean(checked);
    });
    this.renderImportTab(this.state.settings.activeMonth);
  },

  recategorizeSelectedStagedImports(newSubId) {
    if (!newSubId) return;
    const selectedItems = this.stagedImports.filter(i => i.selected);
    if (selectedItems.length === 0) {
      this.showToast("Marque pelo menos um item na lista de revisão para recategorizar.", "error");
      return;
    }

    this.pushUndoSnapshot();
    const newSub = this.getSubcategory(newSubId);
    const monthProjs = this.state.projections.filter(p => p.monthYear === this.state.settings.activeMonth);

    selectedItems.forEach(item => {
      const priorDir = item.transferDirection || this.inferTxFlowDirection(item);
      item.transferDirection = priorDir;
      item.subcategoryId = newSubId;
      item._manuallyCategorized = true;
      const itemAcc = this.getAccount(item.accountId);
      const isCard = Boolean(itemAcc && itemAcc.type === "CREDIT_CARD");
      const newCat = this.getCategory(newSub.categoryId);
      if (newCat && (newCat.type === "TRANSFER" || newCat.type === "INCOME" || newCat.type === "EXPENSE")) {
        item.type = newCat.type;
        const absAmt = Math.abs(Number(item.amount) || 0);
        if (item.type === "TRANSFER") {
          item.amount = absAmt;
          item.isInvoiceCredit = false;
        } else if (isCard && item.type === "EXPENSE") {
          item.amount = priorDir === "IN" ? -absAmt : absAmt;
          item.isInvoiceCredit = priorDir === "IN";
        } else {
          item.amount = absAmt;
          item.isInvoiceCredit = false;
        }
      }
      item.ownership = this.resolveDefaultOwnership(newSubId, item.paidByUserId);
      const match = item.type === "TRANSFER"
        ? null
        : (monthProjs.find(p => p.subcategoryId === newSubId && (!p.accountId || p.accountId === item.accountId))
          || monthProjs.find(p => p.subcategoryId === newSubId));
      item.projectionId = match ? match.id : null;
    });

    this.lastSavedSnapshot = JSON.stringify({
      state: this.state,
      stagedImports: this.stagedImports
    });
    this.renderImportTab(this.state.settings.activeMonth);
    this.updateUndoAndBulkUI();
    this.showToast(`🏷️ ${selectedItems.length} item(ns) da prévia movido(s) para "${newSub.name}" (Ctrl+Z p/ desfazer)!`, "success");
  },

  deleteSelectedStagedImports() {
    const selectedCount = this.stagedImports.filter(i => i.selected).length;
    if (selectedCount === 0) {
      this.showToast("Marque pelo menos um item na lista de revisão para excluir.", "error");
      return;
    }
    this.pushUndoSnapshot();
    this.stagedImports = this.stagedImports.filter(i => !i.selected);
    this.lastSavedSnapshot = JSON.stringify({
      state: this.state,
      stagedImports: this.stagedImports
    });
    this.lastClickedStagedIdx = null;
    this.renderImportTab(this.state.settings.activeMonth);
    this.updateUndoAndBulkUI();
    this.showToast(`🗑️ ${selectedCount} item(ns) removido(s) da revisão (Ctrl+Z para desfazer).`, "info");
  },

  cancelStagedImports() {
    if (this.stagedImports.length === 0) return;
    this.pushUndoSnapshot();
    this.stagedImports = [];
    this.stagedImportMeta = null;
    this.lastSavedSnapshot = JSON.stringify({
      state: this.state,
      stagedImports: this.stagedImports
    });
    this.lastClickedStagedIdx = null;
    this.renderImportTab(this.state.settings.activeMonth);
    this.updateUndoAndBulkUI();
    this.showToast("Revisão cancelada (Ctrl+Z para restaurar).", "info");
  },

  updateStagedItem(idx, field, value) {
    const item = this.stagedImports[idx];
    if (!item) return;
    item[field] = value || null;

    if (field === "subcategoryId") {
      item._manuallyCategorized = true;
      const priorDir = item.transferDirection || this.inferTxFlowDirection(item);
      item.transferDirection = priorDir;
      const itemAcc = this.getAccount(item.accountId);
      const isCard = Boolean(itemAcc && itemAcc.type === "CREDIT_CARD");
      const sub = this.getSubcategory(value);
      const cat = this.getCategory(sub.categoryId);
      if (cat && (cat.type === "TRANSFER" || cat.type === "INCOME" || cat.type === "EXPENSE")) {
        item.type = cat.type;
        const absAmt = Math.abs(Number(item.amount) || 0);
        if (item.type === "TRANSFER") {
          item.amount = absAmt;
          item.isInvoiceCredit = false;
        } else if (isCard && item.type === "EXPENSE") {
          item.amount = priorDir === "IN" ? -absAmt : absAmt;
          item.isInvoiceCredit = priorDir === "IN";
        } else {
          item.amount = absAmt;
          item.isInvoiceCredit = false;
        }
      }
      item.ownership = this.resolveDefaultOwnership(value, item.paidByUserId);
      const monthProjs = this.state.projections.filter(p => p.monthYear === this.state.settings.activeMonth);
      const match = item.type === "TRANSFER" ? null : monthProjs.find(p => p.subcategoryId === value);
      item.projectionId = match ? match.id : null;
    }
    this.renderImportTab(this.state.settings.activeMonth);
  },

  confirmStagedImports() {
    if (!Array.isArray(this.stagedImports) || this.stagedImports.length === 0) {
      this.showToast("Nenhum lançamento carregado para importar.", "error");
      return;
    }

    const selected = this.stagedImports.filter(i => i.selected);
    const hasAlreadyImported = this.stagedImports.some(i => i.alreadyExists);
    if (selected.length === 0 && !hasAlreadyImported) {
      this.showToast("Selecione pelo menos uma transação.", "error");
      return;
    }

    if (!Array.isArray(this.state.statementImports)) {
      this.state.statementImports = [];
    }

    const meta = this.stagedImportMeta || {};
    const fileName = meta.fileName || "Extrato importado";
    const metaStatus = meta.status || "PARTIAL";
    const metaCutoff = meta.cutoffDate || meta.periodEnd || "";
    const consolidatePartial = meta.consolidatePartial !== false;
    const reconcileExactMirror = Boolean(meta.reconcileExactMirror);
    const ledgerByAccount = meta.ledgerByAccount || {};
    const nowISO = new Date().toISOString();
    const fallbackIds = new Set(["sub_parceladas", "sub_outros"]);

    // Agrupa os lançamentos selecionados por (accountId, competenceMonth)
    const batchGroups = new Map();
    const ensureGroup = (accountId, competenceMonth) => {
      const groupKey = `${accountId}__${competenceMonth}`;
      if (!batchGroups.has(groupKey)) {
        batchGroups.set(groupKey, {
          batchId: "imp_" + Date.now() + "_" + Math.random().toString(36).substring(2, 6),
          accountId,
          competenceMonth,
          txs: [],
          matchedExistingIds: []
        });
      }
      return batchGroups.get(groupKey);
    };

    // Vincula também os itens que já existiam no banco (ex: vindos de parcial anterior ou CSV) ao lote atual e atualiza hash canônico
    for (const item of this.stagedImports) {
      if (item.alreadyExists && item.matchedExistingId && item.accountId && item.competenceMonth) {
        const grp = ensureGroup(item.accountId, item.competenceMonth);
        const exTx = this.state.transactions.find(t => t.id === item.matchedExistingId);
        if (exTx) {
          if (item.importHash) exTx.importHash = item.importHash;
          if (item.transferDirection && !exTx.transferDirection) exTx.transferDirection = item.transferDirection;
          exTx.importBatchId = grp.batchId;
          grp.matchedExistingIds.push(exTx.id);
        }
      }
    }

    for (const item of selected) {
      const grp = ensureGroup(item.accountId, item.competenceMonth);
      const newTx = {
        id: "tx_" + Date.now() + "_" + Math.random().toString(36).substring(2, 7),
        transactionDate: item.transactionDate,
        competenceMonth: item.competenceMonth,
        description: item.description,
        notes: (item.notes || "").trim(),
        counterparty: (item.counterparty || "").trim(),
        originLabel: (item.originLabel || "").trim(),
        destinationLabel: (item.destinationLabel || "").trim(),
        amount: item.amount,
        isInvoiceCredit: Boolean(item.isInvoiceCredit),
        transferDirection: item.transferDirection || this.inferTxFlowDirection(item),
        type: item.type,
        accountId: item.accountId,
        paidByUserId: item.paidByUserId,
        ownership: item.ownership,
        subcategoryId: item.subcategoryId,
        projectionId: item.projectionId,
        installmentCurrent: item.installmentCurrent,
        installmentTotal: item.installmentTotal,
        importHash: item.importHash,
        importBatchId: grp.batchId
      };
      this.state.transactions.push(newTx);
      grp.txs.push(newTx);

      // Só grava memória explícita quando o usuário recategorizou manualmente o item na revisão (evita cristalizar chutes automáticos)
      if (item._manuallyCategorized) {
        this.recordMerchantMemory(newTx.description, newTx.subcategoryId, newTx.ownership);
      }
      if (Number(newTx.installmentTotal) > 1) {
        this.findCorrelatedInstallmentTxs(newTx).forEach(sib => {
          if (sib.id === newTx.id) return;
          if (!fallbackIds.has(newTx.subcategoryId) && sib.subcategoryId !== newTx.subcategoryId) {
            this.applySubcategoryToTx(sib, newTx.subcategoryId);
          }
          if (newTx.notes && (!sib.notes || !sib.notes.trim())) {
            sib.notes = newTx.notes;
          } else if (!newTx.notes && sib.notes) {
            newTx.notes = sib.notes;
          }
        });
      }
    }

    // Caso o usuário tenha reenviado um arquivo em que tudo já existia (ex: apenas atualizar data de corte, LEDGERBAL ou fechar mês)
    if (batchGroups.size === 0 && hasAlreadyImported) {
      const targetAccId = meta.accountId || this.importTargetAccountId;
      const targetMonths = Array.from(new Set(this.stagedImports.filter(i => i.alreadyExists).map(i => i.competenceMonth).filter(Boolean)));
      targetMonths.forEach(m => {
        ensureGroup(targetAccId, m);
      });
    }

    // Registra ou consolida cada lote de importação no painel
    batchGroups.forEach(grp => {
      const acc = this.getAccount(grp.accountId);
      const parser = window.StatementParser;
      const expected = parser && parser.getAccountExpectedPeriod
        ? parser.getAccountExpectedPeriod(acc, grp.competenceMonth)
        : { periodStart: `${grp.competenceMonth}-01`, periodEnd: `${grp.competenceMonth}-28`, closeDate: `${grp.competenceMonth}-28` };

      const existingPartials = consolidatePartial
        ? this.state.statementImports.filter(b => b.accountId === grp.accountId && b.competenceMonth === grp.competenceMonth && b.status === "PARTIAL")
        : [];

      const inheritedTxIds = [];
      let inheritedStart = "";
      let inheritedEnd = "";
      if (existingPartials.length > 0) {
        const partialIds = new Set(existingPartials.map(b => b.id));
        existingPartials.forEach(pb => {
          if (pb.periodStart && (!inheritedStart || pb.periodStart < inheritedStart)) inheritedStart = pb.periodStart;
          if (pb.periodEnd && (!inheritedEnd || pb.periodEnd > inheritedEnd)) inheritedEnd = pb.periodEnd;
          this.getBatchedTransactions(pb).forEach(tx => {
            tx.importBatchId = grp.batchId;
            if (!inheritedTxIds.includes(tx.id)) inheritedTxIds.push(tx.id);
          });
        });
        this.state.statementImports = this.state.statementImports.filter(b => !partialIds.has(b.id));
      }

      const newTxIds = grp.txs.map(t => t.id);
      const matchedIds = grp.matchedExistingIds || [];

      // Se "Espelho fiel deste extrato no período" estiver ativo, remove lançamentos avulsos/duplicados no intervalo do arquivo
      if (reconcileExactMirror) {
        const keepSet = new Set([...newTxIds, ...matchedIds]);
        const fileDates = this.stagedImports
          .filter(i => i.accountId === grp.accountId && i.competenceMonth === grp.competenceMonth && /^\d{4}-\d{2}-\d{2}$/.test(i.transactionDate))
          .map(i => i.transactionDate)
          .sort();
        const minFileDate = fileDates[0] || meta.periodStart || "";
        const maxFileDate = fileDates[fileDates.length - 1] || meta.periodEnd || "";
        this.state.transactions = this.state.transactions.filter(t => {
          if (t.accountId !== grp.accountId || t.competenceMonth !== grp.competenceMonth) return true;
          if (keepSet.has(t.id)) return true;
          if (minFileDate && maxFileDate && t.transactionDate && (t.transactionDate < minFileDate || t.transactionDate > maxFileDate)) {
            return true;
          }
          return false;
        });
      }

      const liveIdsSet = new Set(this.state.transactions.map(t => t.id));
      const mergedTxIds = Array.from(new Set([...inheritedTxIds, ...matchedIds, ...newTxIds])).filter(id => liveIdsSet.has(id));
      const allBatchTxs = this.state.transactions.filter(t => mergedTxIds.includes(t.id));
      const allDates = allBatchTxs.map(t => t.transactionDate).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();

      const periodStart = [inheritedStart, allDates[0], meta.periodStart].filter(Boolean).sort()[0] || expected.periodStart;
      const periodEnd = [inheritedEnd, allDates[allDates.length - 1], meta.periodEnd].filter(Boolean).sort().slice(-1)[0] || periodStart;
      const cutoffDate = [metaCutoff, periodEnd].filter(Boolean).sort().slice(-1)[0] || periodEnd;
      const totalAmount = acc && acc.type === "CREDIT_CARD"
        ? allBatchTxs.filter(t => t.type === "EXPENSE").reduce((s, t) => s + (Number(t.amount) || 0), 0)
        : allBatchTxs.reduce((s, t) => {
            const amt = Math.abs(Number(t.amount) || 0);
            const isIn = this.isInternalOrInvoiceTransfer(t) ? this.getTransferDirection(t) === "IN" : t.type === "INCOME";
            return s + (isIn ? amt : -amt);
          }, 0);

      // Se a competência de saída for diferente do mês principal analisado, reavalia status para aquela competência específica quando pertinente
      const resolvedStatus = batchGroups.size > 1 && parser && parser.inferStatementImportStatus
        ? (grp.competenceMonth === meta.primaryMonth ? metaStatus : parser.inferStatementImportStatus(acc, grp.competenceMonth, cutoffDate))
        : metaStatus;

      const ledgerEntry = ledgerByAccount[`${grp.accountId}__${grp.competenceMonth}`] ||
        (grp.accountId === meta.accountId && grp.competenceMonth === meta.primaryMonth && typeof meta.ledgerBalance === "number"
          ? { ledgerBalance: meta.ledgerBalance, balanceDate: meta.balanceDate || cutoffDate }
          : null);

      // Se consolidar ou reenviar para a mesma conta/competência com novo LEDGERBAL, atualiza também lotes anteriores completos se mesmo mês
      if (ledgerEntry && typeof ledgerEntry.ledgerBalance === "number") {
        this.state.statementImports.forEach(b => {
          if (b.accountId === grp.accountId && b.competenceMonth === grp.competenceMonth && b.status === "COMPLETE" && newTxIds.length === 0) {
            b.ledgerBalance = ledgerEntry.ledgerBalance;
            b.balanceDate = ledgerEntry.balanceDate;
          }
        });
      }

      this.state.statementImports.push({
        id: grp.batchId,
        accountId: grp.accountId,
        competenceMonth: grp.competenceMonth,
        fileName,
        importedAt: nowISO,
        status: resolvedStatus,
        periodStart,
        periodEnd,
        cutoffDate,
        expectedCloseDate: expected.closeDate,
        ledgerBalance: ledgerEntry ? ledgerEntry.ledgerBalance : null,
        balanceDate: ledgerEntry ? ledgerEntry.balanceDate : null,
        txCount: mergedTxIds.length,
        totalAmount: Number(totalAmount.toFixed(2)),
        txIds: mergedTxIds,
        notes: resolvedStatus === "PARTIAL" ? "Parcial antes do encerramento do mês/ciclo" : ""
      });
    });

    const compMonths = Array.from(batchGroups.values()).map(g => this.getMonthLabel(g.competenceMonth));
    const uniqueCompLabels = Array.from(new Set(compMonths));
    this.stagedImports = [];
    this.stagedImportMeta = null;
    this.saveState(true);
    this.renderAll();
    if (selected.length > 0) {
      this.showToast(`🫒 ${selected.length} lançamentos importados e extrato registrado (${uniqueCompLabels.join(" / ")})!`, "success");
    } else {
      this.showToast(`🫒 Cadastro do extrato atualizado em "${fileName}"!`, "success");
    }
  },

  // ==========================================================================
  // PAINEL DE CONTROLE DE EXTRATOS & IMPORTAÇÕES (PENDENTE / PARCIAL / FECHADO)
  // ==========================================================================
  getStatementMonthOptions() {
    const base = ["2026-09", "2026-10", "2026-11", "2026-12", "2027-01", "2027-02"];
    const set = new Set(base);
    if (this.state && this.state.settings && this.state.settings.activeMonth) {
      set.add(this.state.settings.activeMonth);
    }
    (this.state.statementImports || []).forEach(b => {
      if (b && b.competenceMonth) set.add(b.competenceMonth);
    });
    (this.state.transactions || []).forEach(t => {
      if (t && t.competenceMonth) set.add(t.competenceMonth);
    });
    return Array.from(set).sort();
  },

  getRegisteredAccountsForStatements() {
    return this.getAccountsForActiveUser();
  },

  getBatchedTransactions(batch) {
    if (!batch) return [];
    const idSet = new Set(Array.isArray(batch.txIds) ? batch.txIds : []);
    return (this.state.transactions || []).filter(
      t => t.importBatchId === batch.id || idSet.has(t.id)
    );
  },

  getAccountStatementSummary(account, monthYear) {
    const batches = (this.state.statementImports || []).filter(
      b => b && b.accountId === account.id && b.competenceMonth === monthYear
    );
    const parser = window.StatementParser;
    const expected = parser && parser.getAccountExpectedPeriod
      ? parser.getAccountExpectedPeriod(account, monthYear)
      : { periodStart: `${monthYear}-01`, periodEnd: `${monthYear}-30`, closeDate: `${monthYear}-30` };

    if (batches.length === 0) {
      return {
        status: "PENDING",
        batches: [],
        liveTxCount: 0,
        periodStart: expected.periodStart,
        cutoffDate: "",
        coverage: { expected, totalDays: 30, coveredDays: 0, missingDays: 30, pct: 0 }
      };
    }

    const anyComplete = batches.some(b => b.status === "COMPLETE");
    const effectiveStatus = anyComplete ? "COMPLETE" : "PARTIAL";
    const sortedStarts = batches.map(b => b.periodStart).filter(Boolean).sort();
    const sortedCutoffs = batches.map(b => b.cutoffDate || b.periodEnd).filter(Boolean).sort();
    const periodStart = sortedStarts[0] || expected.periodStart;
    const cutoffDate = sortedCutoffs[sortedCutoffs.length - 1] || expected.closeDate;

    const uniqueTxIds = new Set();
    batches.forEach(b => {
      this.getBatchedTransactions(b).forEach(t => uniqueTxIds.add(t.id));
    });

    const coverage = parser && parser.evaluateStatementCoverage
      ? parser.evaluateStatementCoverage(account, monthYear, cutoffDate, effectiveStatus)
      : { expected, totalDays: 30, coveredDays: effectiveStatus === "COMPLETE" ? 30 : 15, missingDays: effectiveStatus === "COMPLETE" ? 0 : 15, pct: effectiveStatus === "COMPLETE" ? 100 : 50 };

    return {
      status: effectiveStatus,
      batches,
      primaryBatch: batches[batches.length - 1],
      liveTxCount: uniqueTxIds.size,
      periodStart,
      cutoffDate,
      coverage
    };
  },

  setStatementsPanelMonth(monthYear) {
    this.statementsPanelMonth = monthYear || null;
    this.renderStatementsPanel(this.state.settings.activeMonth);
    this.renderDashboard(this.calculateMonthSummary(this.state.settings.activeMonth, this.activeUserFilter), this.state.settings.activeMonth);
  },

  setStatementsHistoryScope(scope) {
    this.statementsHistoryScope = scope === "ALL" ? "ALL" : "ACTIVE_MONTH";
    this.renderStatementsPanel(this.state.settings.activeMonth);
  },

  toggleStatementsPanelCollapse() {
    this.statementsPanelCollapsed = !this.statementsPanelCollapsed;
    this.renderStatementsPanel(this.state.settings.activeMonth);
  },

  toggleStatementsBatchesList() {
    this.statementsBatchesExpanded = !this.statementsBatchesExpanded;
    this.renderStatementsPanel(this.state.settings.activeMonth);
  },

  scrollToStatementsPanel() {
    this.statementsPanelCollapsed = false;
    this.renderStatementsPanel(this.state.settings.activeMonth);
    const el = document.getElementById("statements-control-panel");
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  },

  triggerAccountStatementUpload(accountId, targetMonth = null) {
    const acc = this.getAccount(accountId);
    if (!acc) return;
    if (this.currentTab !== "dashboard") {
      this.switchTab("dashboard");
    }
    this.importTargetAccountId = accountId;

    const accSelect = document.getElementById("import-account-select");
    if (accSelect) {
      const existsInSelect = Array.from(accSelect.options).some(opt => opt.value === accountId);
      if (!existsInSelect) {
        // Se a conta pertence ao outro usuário, altera filtro para "ALL" para não bloquear importação
        this.activeUserFilter = "ALL";
        this.renderAll();
      }
      const updatedSelect = document.getElementById("import-account-select");
      if (updatedSelect) {
        updatedSelect.value = accountId;
      }
    }

    const compSelect = document.getElementById("import-competence-select");
    if (compSelect) {
      const m = targetMonth || this.statementsPanelMonth || this.state.settings.activeMonth;
      this.importCompetenceMode = acc.type === "CREDIT_CARD" ? "SMART_INVOICE" : (m || "SMART_INVOICE");
      if (Array.from(compSelect.options).some(opt => opt.value === this.importCompetenceMode)) {
        compSelect.value = this.importCompetenceMode;
      } else {
        compSelect.value = "SMART_INVOICE";
        this.importCompetenceMode = "SMART_INVOICE";
      }
    }
    this.updateImportCycleRuleHint();

    const fileInput = document.getElementById("import-file-input");
    if (fileInput) {
      fileInput.click();
    } else {
      const card = document.getElementById("import-account-select");
      if (card) card.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  },

  toggleStatementBatchStatus(batchId) {
    const batch = (this.state.statementImports || []).find(b => b.id === batchId);
    if (!batch) return;
    batch.status = batch.status === "COMPLETE" ? "PARTIAL" : "COMPLETE";
    if (batch.status === "COMPLETE") {
      const acc = this.getAccount(batch.accountId);
      const expected = window.StatementParser && window.StatementParser.getAccountExpectedPeriod
        ? window.StatementParser.getAccountExpectedPeriod(acc, batch.competenceMonth)
        : null;
      if (expected && (!batch.cutoffDate || batch.cutoffDate < expected.closeDate)) {
        batch.expectedCloseDate = expected.closeDate;
      }
    }
    this.saveState(true);
    this.renderAll();
    this.showToast(
      batch.status === "COMPLETE"
        ? `✅ Extrato marcado como Completo / Fechado!`
        : `🌗 Extrato reaberto como Parcial.`,
      "success"
    );
  },

  openStatementImportModal(batchId = null, prefillAccountId = null, prefillMonth = null) {
    const modal = document.getElementById("modal-statement-import");
    if (!modal) return;

    const accounts = this.getRegisteredAccountsForStatements();
    const months = this.getStatementMonthOptions();
    const activeMonth = prefillMonth || this.statementsPanelMonth || this.state.settings.activeMonth;
    const batch = batchId ? (this.state.statementImports || []).find(b => b.id === batchId) : null;

    this.editingStatementBatchId = batch ? batch.id : null;

    const titleEl = document.getElementById("stmt-modal-title");
    const accEl = document.getElementById("stmt-modal-account");
    const monthEl = document.getElementById("stmt-modal-month");
    const statusEl = document.getElementById("stmt-modal-status");
    const fileEl = document.getElementById("stmt-modal-filename");
    const startEl = document.getElementById("stmt-modal-start");
    const cutoffEl = document.getElementById("stmt-modal-cutoff");
    const notesEl = document.getElementById("stmt-modal-notes");
    const cascadeWrap = document.getElementById("stmt-modal-cascade-wrap");
    const cascadeLabel = document.getElementById("stmt-modal-cascade-label");
    const cascadeChk = document.getElementById("stmt-modal-cascade-txs");

    if (accEl) {
      accEl.innerHTML = accounts
        .map(a => `<option value="${a.id}">${a.name} (${this.getUser(a.ownerId).name})</option>`)
        .join("");
    }
    if (monthEl) {
      monthEl.innerHTML = months
        .map(m => `<option value="${m}">${this.getMonthLabel(m)}</option>`)
        .join("");
    }

    if (batch) {
      if (titleEl) titleEl.textContent = "Alterar Importação de Extrato";
      if (accEl) accEl.value = batch.accountId;
      if (monthEl) monthEl.value = batch.competenceMonth;
      if (statusEl) statusEl.value = batch.status || "PARTIAL";
      if (fileEl) fileEl.value = batch.fileName || "";
      if (startEl) startEl.value = batch.periodStart || "";
      if (cutoffEl) cutoffEl.value = batch.cutoffDate || batch.periodEnd || "";
      if (notesEl) notesEl.value = batch.notes || "";
      const linkedCount = this.getBatchedTransactions(batch).length;
      if (cascadeWrap) {
        cascadeWrap.classList.toggle("hidden", linkedCount === 0);
        if (cascadeLabel) {
          cascadeLabel.textContent = `Se eu alterar Conta ou Competência, mover também os ${linkedCount} lançamento(s) vinculado(s) a este lote.`;
        }
        if (cascadeChk) cascadeChk.checked = true;
      }
    } else {
      const targetAcc = accounts.find(a => a.id === prefillAccountId) || accounts[0];
      const expected = window.StatementParser && window.StatementParser.getAccountExpectedPeriod
        ? window.StatementParser.getAccountExpectedPeriod(targetAcc, activeMonth)
        : { periodStart: `${activeMonth}-01`, closeDate: `${activeMonth}-28` };
      const todayISO = window.StatementParser ? window.StatementParser.getTodayISO() : "";
      const defStatus = window.StatementParser && window.StatementParser.inferStatementImportStatus
        ? window.StatementParser.inferStatementImportStatus(targetAcc, activeMonth, todayISO)
        : "COMPLETE";

      if (titleEl) titleEl.textContent = "Registrar Extrato Manual / Sem Movimentação";
      if (accEl && targetAcc) accEl.value = targetAcc.id;
      if (monthEl) monthEl.value = activeMonth;
      if (statusEl) statusEl.value = defStatus;
      if (fileEl) fileEl.value = "Extrato verificado / Sem movimentação";
      if (startEl) startEl.value = expected.periodStart;
      if (cutoffEl) cutoffEl.value = defStatus === "COMPLETE" ? expected.closeDate : (todayISO || expected.closeDate);
      if (notesEl) notesEl.value = "";
      if (cascadeWrap) cascadeWrap.classList.add("hidden");
    }

    modal.classList.remove("hidden");
  },

  closeStatementImportModal() {
    const modal = document.getElementById("modal-statement-import");
    if (modal) modal.classList.add("hidden");
    this.editingStatementBatchId = null;
  },

  saveStatementImportModal(event) {
    event.preventDefault();
    if (!Array.isArray(this.state.statementImports)) {
      this.state.statementImports = [];
    }

    const accountId = document.getElementById("stmt-modal-account").value;
    const competenceMonth = document.getElementById("stmt-modal-month").value;
    const status = document.getElementById("stmt-modal-status").value || "PARTIAL";
    const fileName = (document.getElementById("stmt-modal-filename").value || "").trim() || "Extrato cadastrado";
    const periodStart = document.getElementById("stmt-modal-start").value || `${competenceMonth}-01`;
    const cutoffDate = document.getElementById("stmt-modal-cutoff").value || periodStart;
    const notes = (document.getElementById("stmt-modal-notes").value || "").trim();
    const cascadeTxs = Boolean(document.getElementById("stmt-modal-cascade-txs")?.checked);

    const acc = this.getAccount(accountId);
    const expected = window.StatementParser && window.StatementParser.getAccountExpectedPeriod
      ? window.StatementParser.getAccountExpectedPeriod(acc, competenceMonth)
      : { closeDate: `${competenceMonth}-28` };

    if (this.editingStatementBatchId) {
      const batch = this.state.statementImports.find(b => b.id === this.editingStatementBatchId);
      if (!batch) {
        this.closeStatementImportModal();
        return;
      }

      const accChanged = batch.accountId !== accountId;
      const monthChanged = batch.competenceMonth !== competenceMonth;

      if (cascadeTxs && (accChanged || monthChanged)) {
        const linked = this.getBatchedTransactions(batch);
        linked.forEach(tx => {
          if (accChanged) {
            tx.accountId = accountId;
            if (acc && acc.ownerId) {
              tx.paidByUserId = acc.ownerId;
            }
          }
          if (monthChanged) {
            tx.competenceMonth = competenceMonth;
          }
        });
      }

      batch.accountId = accountId;
      batch.competenceMonth = competenceMonth;
      batch.status = status;
      batch.fileName = fileName;
      batch.periodStart = periodStart;
      batch.cutoffDate = cutoffDate;
      batch.periodEnd = cutoffDate;
      batch.expectedCloseDate = expected.closeDate;
      batch.notes = notes;
      batch.txCount = this.getBatchedTransactions(batch).length;
    } else {
      this.state.statementImports.push({
        id: "imp_manual_" + Date.now() + "_" + Math.random().toString(36).substring(2, 6),
        accountId,
        competenceMonth,
        fileName,
        importedAt: new Date().toISOString(),
        status,
        periodStart,
        periodEnd: cutoffDate,
        cutoffDate,
        expectedCloseDate: expected.closeDate,
        txCount: 0,
        totalAmount: 0,
        txIds: [],
        notes
      });
    }

    this.closeStatementImportModal();
    this.saveState(true);
    this.renderAll();
    this.showToast("🫒 Registro de importação de extrato salvo! (Ctrl+Z para desfazer)", "success");
  },

  openDeleteStatementModal(batchId) {
    const batch = (this.state.statementImports || []).find(b => b.id === batchId);
    if (!batch) return;
    const modal = document.getElementById("modal-statement-delete");
    const summaryEl = document.getElementById("stmt-delete-summary");
    const withTxsBtn = document.getElementById("stmt-delete-with-txs-btn");
    const withTxsLabel = document.getElementById("stmt-delete-with-txs-label");
    if (!modal || !summaryEl) return;

    this.deletingStatementBatchId = batchId;
    const acc = this.getAccount(batch.accountId);
    const linked = this.getBatchedTransactions(batch);
    const linkedCount = linked.length;

    summaryEl.innerHTML = `
      <div><strong>Arquivo / Origem:</strong> ${this.escapeHTML(batch.fileName || "Extrato")}</div>
      <div><strong>Conta:</strong> ${this.escapeHTML(acc ? acc.name : batch.accountId)} • <strong>Competência:</strong> ${this.getMonthLabel(batch.competenceMonth)}</div>
      <div><strong>Lançamentos vinculados:</strong> ${linkedCount} lançamento(s)</div>
    `;

    if (withTxsBtn && withTxsLabel) {
      withTxsBtn.classList.toggle("hidden", linkedCount === 0);
      withTxsLabel.textContent = `Excluir importação e os ${linkedCount} lançamento(s) vinculado(s)`;
    }

    modal.classList.remove("hidden");
  },

  closeDeleteStatementModal() {
    const modal = document.getElementById("modal-statement-delete");
    if (modal) modal.classList.add("hidden");
    this.deletingStatementBatchId = null;
  },

  confirmDeleteStatementModal(mode = "WITH_TXS") {
    const batchId = this.deletingStatementBatchId;
    if (!batchId) return;
    const batch = (this.state.statementImports || []).find(b => b.id === batchId);
    if (!batch) {
      this.closeDeleteStatementModal();
      return;
    }

    const linked = this.getBatchedTransactions(batch);
    const linkedIds = new Set(linked.map(t => t.id));
    let deletedTxCount = 0;

    if (mode === "WITH_TXS" && linkedIds.size > 0) {
      this.state.transactions = this.state.transactions.filter(t => !linkedIds.has(t.id));
      this.selectedTxIds = this.selectedTxIds.filter(id => !linkedIds.has(id));
      deletedTxCount = linkedIds.size;
    } else if (linkedIds.size > 0) {
      this.state.transactions.forEach(t => {
        if (linkedIds.has(t.id) && t.importBatchId === batchId) {
          delete t.importBatchId;
        }
      });
    }

    this.state.statementImports = (this.state.statementImports || []).filter(b => b.id !== batchId);
    this.closeDeleteStatementModal();
    this.saveState(true);
    this.renderAll();

    if (deletedTxCount > 0) {
      this.showToast(`🗑️ Importação e ${deletedTxCount} lançamento(s) excluídos (Ctrl+Z para desfazer).`, "info");
    } else {
      this.showToast(`🧹 Registro da importação removido do painel (lançamentos mantidos).`, "info");
    }
  },

  renderStatementsPanel(monthYear) {
    const panel = document.getElementById("statements-control-panel");
    if (!panel) return;

    const targetMonth = this.statementsPanelMonth || monthYear || this.state.settings.activeMonth;
    const monthOptions = this.getStatementMonthOptions();
    const accounts = this.getRegisteredAccountsForStatements();

    const summaries = accounts.map(acc => ({
      account: acc,
      summary: this.getAccountStatementSummary(acc, targetMonth)
    }));

    const monthSelectHTML = monthOptions
      .map(m => `<option value="${m}" ${m === targetMonth ? "selected" : ""}>${this.getMonthLabel(m)}</option>`)
      .join("");

    const iconBtnBase =
      "w-7 h-7 rounded-lg border border-stone-200/80 bg-white hover:bg-stone-100 text-stone-500 hover:text-stone-800 inline-flex items-center justify-center transition cursor-pointer";

    const accountRowsHTML = summaries.length === 0
      ? `<div class="p-4 text-center text-xs text-stone-400">Nenhuma conta cadastrada.</div>`
      : summaries
          .map(({ account, summary }) => {
            const isCard = account.type === "CREDIT_CARD";
            const expected = summary.coverage.expected;
            const rawPct = summary.status === "COMPLETE" ? 100 : summary.status === "PENDING" ? 0 : (Number(summary.coverage.pct) || 0);
            const clampedPct = Math.max(0, Math.min(100, Math.round(rawPct)));

            let progressLabel = "0%";
            let barFillClass = "bg-stone-300";
            let labelColorClass = "text-stone-400";
            let actionsHTML = "";

            if (summary.status === "COMPLETE") {
              const dateBR = this.formatDateBR(summary.cutoffDate || expected.closeDate);
              progressLabel = dateBR && dateBR !== "-" ? `100% · ${dateBR}` : "100%";
              barFillClass = "bg-emerald-600";
              labelColorClass = "text-emerald-700";
              actionsHTML = `
                <button type="button" onclick="App.triggerAccountStatementUpload('${account.id}', '${targetMonth}')" class="${iconBtnBase}" title="Importar arquivo complementar">
                  <i data-lucide="upload" class="w-3.5 h-3.5"></i>
                </button>
                <button type="button" onclick="App.toggleStatementBatchStatus('${summary.primaryBatch.id}')" class="${iconBtnBase} hover:text-amber-700 hover:border-amber-200 hover:bg-amber-50" title="Reabrir como parcial">
                  <i data-lucide="rotate-ccw" class="w-3.5 h-3.5"></i>
                </button>
                <button type="button" onclick="App.openStatementImportModal('${summary.primaryBatch.id}')" class="${iconBtnBase}" title="Editar importação">
                  <i data-lucide="pencil" class="w-3.5 h-3.5"></i>
                </button>
                <button type="button" onclick="App.openDeleteStatementModal('${summary.primaryBatch.id}')" class="${iconBtnBase} hover:text-rose-600 hover:border-rose-200 hover:bg-rose-50" title="Excluir importação">
                  <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
                </button>
              `;
            } else if (summary.status === "PARTIAL") {
              const dateBR = summary.cutoffDate ? this.formatDateBR(summary.cutoffDate) : "";
              progressLabel = dateBR && dateBR !== "-" ? `${clampedPct}% · ${dateBR}` : `${clampedPct}%`;
              barFillClass = "bg-lime-600";
              labelColorClass = "text-stone-500";
              actionsHTML = `
                <button type="button" onclick="App.triggerAccountStatementUpload('${account.id}', '${targetMonth}')" class="${iconBtnBase} text-sky-700 border-sky-200/90 hover:bg-sky-50 hover:text-sky-800" title="Atualizar extrato">
                  <i data-lucide="upload" class="w-3.5 h-3.5"></i>
                </button>
                <button type="button" onclick="App.toggleStatementBatchStatus('${summary.primaryBatch.id}')" class="${iconBtnBase} hover:text-emerald-700 hover:border-emerald-200 hover:bg-emerald-50" title="Marcar como fechado (100%)">
                  <i data-lucide="check" class="w-3.5 h-3.5"></i>
                </button>
                <button type="button" onclick="App.openStatementImportModal('${summary.primaryBatch.id}')" class="${iconBtnBase}" title="Editar importação">
                  <i data-lucide="pencil" class="w-3.5 h-3.5"></i>
                </button>
                <button type="button" onclick="App.openDeleteStatementModal('${summary.primaryBatch.id}')" class="${iconBtnBase} hover:text-rose-600 hover:border-rose-200 hover:bg-rose-50" title="Excluir importação">
                  <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
                </button>
              `;
            } else {
              progressLabel = "0%";
              barFillClass = "bg-stone-300";
              labelColorClass = "text-stone-400";
              actionsHTML = `
                <button type="button" onclick="App.triggerAccountStatementUpload('${account.id}', '${targetMonth}')" class="w-7 h-7 rounded-lg border border-lime-700 bg-lime-700 hover:bg-lime-800 text-white inline-flex items-center justify-center transition cursor-pointer" title="Importar extrato">
                  <i data-lucide="upload" class="w-3.5 h-3.5"></i>
                </button>
                <button type="button" onclick="App.openStatementImportModal(null, '${account.id}', '${targetMonth}')" class="${iconBtnBase}" title="Registrar sem movimentação ou manual">
                  <i data-lucide="minus" class="w-3.5 h-3.5"></i>
                </button>
              `;
            }

            return `
              <div class="px-4 py-2 grid grid-cols-[1fr_auto] sm:grid-cols-[12.5rem_1fr_7.75rem] items-center gap-x-3 gap-y-1 hover:bg-stone-50/60 transition">
                <div class="col-start-1 row-start-1 flex items-center gap-2 min-w-0">
                  <span class="w-2 h-2 rounded-full shrink-0" style="background:${account.color || "#84cc16"}"></span>
                  <i data-lucide="${isCard ? "credit-card" : "landmark"}" class="w-3.5 h-3.5 text-stone-400 shrink-0"></i>
                  <span class="font-bold text-stone-800 text-xs truncate">${this.escapeHTML(account.name)}</span>
                </div>

                <div class="col-span-2 row-start-2 sm:col-span-1 sm:col-start-2 sm:row-start-1 relative pt-3.5 pb-0.5 w-full">
                  <span
                    class="absolute top-0 text-[10px] leading-none font-medium tabular-nums whitespace-nowrap select-none pointer-events-none ${labelColorClass}"
                    style="left:${clampedPct}%; transform:translateX(-${clampedPct}%);"
                  >${progressLabel}</span>
                  <div class="w-full h-1.5 rounded-full bg-stone-100 overflow-hidden">
                    <div class="h-full rounded-full transition-all duration-300 ${barFillClass}" style="width:${clampedPct}%"></div>
                  </div>
                </div>

                <div class="col-start-2 row-start-1 sm:col-start-3 sm:row-start-1 flex items-center justify-end gap-1 shrink-0">
                  ${actionsHTML}
                </div>
              </div>
            `;
          })
          .join("");

    // Histórico de lotes salvos (recolhido por padrão para manter o painel compacto)
    const visibleAccIds = new Set(accounts.map(a => a.id));
    const allBatches = (this.state.statementImports || [])
      .filter(b => b && visibleAccIds.has(b.accountId))
      .sort((a, b) => (b.importedAt || "").localeCompare(a.importedAt || ""));
    const visibleBatches = this.statementsHistoryScope === "ALL"
      ? allBatches
      : allBatches.filter(b => b.competenceMonth === targetMonth);

    const batchesHTML = visibleBatches.length === 0
      ? `<tr><td colspan="5" class="py-4 px-4 text-center text-[11px] text-stone-400">Nenhuma importação registrada ${this.statementsHistoryScope === "ALL" ? "ainda" : `em ${this.getMonthLabel(targetMonth)}`}.</td></tr>`
      : visibleBatches
          .map(b => {
            const acc = this.getAccount(b.accountId);
            const liveTxs = this.getBatchedTransactions(b);
            const parser = window.StatementParser;
            const cov = parser && parser.evaluateStatementCoverage
              ? parser.evaluateStatementCoverage(acc, b.competenceMonth, b.cutoffDate || b.periodEnd, b.status)
              : { pct: b.status === "COMPLETE" ? 100 : 50 };
            const pctText = b.status === "COMPLETE" ? "100%" : `${cov.pct}%`;
            const impDate = b.importedAt ? this.formatDateBR(b.importedAt.substring(0, 10)) : "-";

            return `
              <tr class="border-b border-stone-100 last:border-b-0 hover:bg-stone-50/70 text-[11px]">
                <td class="py-2 px-4">
                  <div class="font-bold text-stone-800">${this.escapeHTML(acc ? acc.name : b.accountId)}</div>
                  <div class="text-[10px] text-stone-400">${this.getMonthLabel(b.competenceMonth)} · ${impDate}</div>
                </td>
                <td class="py-2 px-3">
                  <div class="flex items-center gap-1.5 font-medium text-stone-700 truncate max-w-[220px]" title="${this.escapeHTML(b.fileName)}">
                    <i data-lucide="file-text" class="w-3.5 h-3.5 text-stone-400 shrink-0"></i>
                    <span class="truncate">${this.escapeHTML(b.fileName)}</span>
                  </div>
                </td>
                <td class="py-2 px-3 whitespace-nowrap tabular-nums text-stone-600">
                  <span class="font-bold ${b.status === "COMPLETE" ? "text-emerald-700" : "text-stone-700"}">${pctText}</span>
                  <span class="text-[10px] text-stone-400 ml-1">${this.formatDateBR(b.periodStart)} → ${this.formatDateBR(b.cutoffDate || b.periodEnd)}</span>
                </td>
                <td class="py-2 px-3 text-center font-semibold text-stone-600 whitespace-nowrap tabular-nums">
                  ${liveTxs.length}
                </td>
                <td class="py-2 px-4 text-right whitespace-nowrap">
                  <div class="inline-flex items-center gap-1">
                    <button type="button" onclick="App.openStatementImportModal('${b.id}')" class="${iconBtnBase}" title="Editar registro">
                      <i data-lucide="pencil" class="w-3.5 h-3.5"></i>
                    </button>
                    <button type="button" onclick="App.openDeleteStatementModal('${b.id}')" class="${iconBtnBase} hover:text-rose-600 hover:border-rose-200 hover:bg-rose-50" title="Excluir registro">
                      <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
                    </button>
                  </div>
                </td>
              </tr>
            `;
          })
          .join("");

    panel.innerHTML = `
      <div class="px-4 py-2.5 bg-stone-50/70 border-b border-stone-200/70 flex items-center justify-between gap-2">
        <h3 class="font-extrabold text-stone-900 text-xs sm:text-sm flex items-center gap-2 min-w-0">
          <i data-lucide="folder-check" class="w-4 h-4 text-lime-700 shrink-0"></i>
          <span class="truncate">Controle de Extratos & Importações</span>
        </h3>

        <div class="flex items-center gap-1.5 shrink-0">
          <select
            onchange="App.setStatementsPanelMonth(this.value)"
            class="h-7 oli-input rounded-lg px-2 text-[11px] font-bold bg-white"
            title="Filtrar competência"
          >
            ${monthSelectHTML}
          </select>
          <button
            type="button"
            onclick="App.openStatementImportModal(null, null, '${targetMonth}')"
            class="${iconBtnBase}"
            title="Registrar extrato manual"
          >
            <i data-lucide="plus" class="w-3.5 h-3.5"></i>
          </button>
          <button
            type="button"
            onclick="App.toggleStatementsBatchesList()"
            class="${iconBtnBase} ${this.statementsBatchesExpanded ? "bg-stone-200/80 text-stone-900 border-stone-300" : ""}"
            title="Histórico de arquivos importados (${visibleBatches.length})"
          >
            <i data-lucide="files" class="w-3.5 h-3.5"></i>
          </button>
          <button
            type="button"
            onclick="App.toggleStatementsPanelCollapse()"
            class="${iconBtnBase}"
            title="${this.statementsPanelCollapsed ? "Mostrar painel" : "Recolher painel"}"
          >
            <i data-lucide="${this.statementsPanelCollapsed ? "chevron-down" : "chevron-up"}" class="w-3.5 h-3.5"></i>
          </button>
        </div>
      </div>

      ${this.statementsPanelCollapsed ? "" : `
        <div class="divide-y divide-stone-100">
          ${accountRowsHTML}
        </div>

        ${this.statementsBatchesExpanded ? `
          <div class="border-t border-stone-200/80 bg-stone-50/40">
            <div class="px-4 py-2 border-b border-stone-200/60 flex flex-wrap items-center justify-between gap-2">
              <span class="text-[11px] font-bold text-stone-600">
                Arquivos importados (${visibleBatches.length})
              </span>
              <div class="inline-flex bg-white border border-stone-200 p-0.5 rounded-lg text-[10px]">
                <button
                  type="button"
                  onclick="App.setStatementsHistoryScope('ACTIVE_MONTH')"
                  class="px-2 py-0.5 rounded-md font-bold transition cursor-pointer ${this.statementsHistoryScope !== "ALL" ? "bg-stone-900 text-white" : "text-stone-500 hover:text-stone-900"}"
                >
                  ${this.getMonthLabel(targetMonth)}
                </button>
                <button
                  type="button"
                  onclick="App.setStatementsHistoryScope('ALL')"
                  class="px-2 py-0.5 rounded-md font-bold transition cursor-pointer ${this.statementsHistoryScope === "ALL" ? "bg-stone-900 text-white" : "text-stone-500 hover:text-stone-900"}"
                >
                  Todos (${allBatches.length})
                </button>
              </div>
            </div>
            <div class="overflow-x-auto">
              <table class="w-full text-left border-collapse">
                <thead>
                  <tr class="border-b border-stone-100 text-[10px] font-bold uppercase text-stone-400 bg-white">
                    <th class="py-1.5 px-4">Conta</th>
                    <th class="py-1.5 px-3">Arquivo</th>
                    <th class="py-1.5 px-3">Cobertura</th>
                    <th class="py-1.5 px-3 text-center">Itens</th>
                    <th class="py-1.5 px-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody>
                  ${batchesHTML}
                </tbody>
              </table>
            </div>
          </div>
        ` : ""}
      `}
    `;
    if (!this._batchRenderingTab) {
      this.refreshLucideIcons(panel);
    }
  },

  // ==========================================================================
  // ABA CARTÕES & CONTAS POR USUÁRIO (DATA DE VIRADA + VIRTUAIS NA MESMA CONTA)
  // ==========================================================================
  renderCardsTab(monthYear) {
    const container = document.getElementById("user-cards-sections-container");
    if (!container) return;

    const userIds = this.activeUserFilter === "ALL"
      ? ["bruno", "nubia"]
      : [this.activeUserFilter];
    container.className = `grid grid-cols-1 ${userIds.length > 1 ? "lg:grid-cols-2" : "lg:grid-cols-1"} gap-6 items-start`;
    const users = userIds.map(uid => this.getUser(uid));
    const dayOptions = (selectedDay) => {
      let html = "";
      for (let d = 1; d <= 31; d++) {
        html += `<option value="${d}" ${Number(selectedDay) === d ? "selected" : ""}>Dia ${d}</option>`;
      }
      return html;
    };

    container.innerHTML = users
      .map(user => {
        const userCards = this.state.accounts.filter(
          a => a.type === "CREDIT_CARD" && a.ownerId === user.id
        );
        const userChecking = this.state.accounts.filter(
          a => a.type === "CHECKING" && a.ownerId === user.id
        );

        const cardsHTML = userCards.length === 0
          ? `
            <div class="rounded-2xl border border-dashed border-stone-300 bg-stone-50/70 p-6 text-center text-xs text-stone-400">
              Nenhum cartão cadastrado.
            </div>
          `
          : userCards
              .map(card => {
                const closingDay = Number(card.closingDay) || 9;
                const offset = typeof card.competenceOffset === "number" ? card.competenceOffset : 0;
                const vCards = Array.isArray(card.virtualCards) ? card.virtualCards : ["Cartão Físico"];
                const preview = window.StatementParser
                  ? window.StatementParser.getCyclePreviewForMonth(card, monthYear)
                  : { rangeStr: "-", closeDateStr: "-", modeLabel: "Mês da virada", fullText: "" };

                const vCardTagsHTML = vCards
                  .map(
                    (vcName, idx) => `
                      <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white border border-stone-200 text-[11px] font-bold text-stone-700 shadow-2xs">
                        <i data-lucide="credit-card" class="w-3 h-3 text-lime-700"></i>
                        <span>${vcName}</span>
                        <button
                          type="button"
                          onclick="App.removeVirtualCard('${card.id}', ${idx})"
                          class="text-stone-400 hover:text-rose-600 ml-0.5 font-extrabold"
                          title="Remover este cartão virtual da conta"
                        >
                          &times;
                        </button>
                      </span>
                    `
                  )
                  .join("");

                return `
                  <div class="rounded-2xl border border-stone-200/90 bg-[#fcfdf9] p-4 sm:p-5 space-y-4 shadow-2xs">
                    <!-- Topo da Conta do Cartão -->
                    <div class="flex items-start justify-between gap-3 pb-3 border-b border-stone-200/70">
                      <div class="flex items-center gap-2.5 flex-1 min-w-0">
                        <input
                          type="color"
                          value="${card.color || "#a855f7"}"
                          onchange="App.updateCardSettings('${card.id}', 'color', this.value)"
                          class="w-6 h-6 rounded-lg border-0 cursor-pointer shrink-0 bg-transparent"
                          title="Cor de identificação do cartão"
                        />
                        <div class="flex-1 min-w-0">
                          <input
                            type="text"
                            value="${card.name}"
                            onchange="App.updateCardSettings('${card.id}', 'name', this.value)"
                            class="w-full font-extrabold text-sm text-stone-900 bg-transparent border-b border-transparent hover:border-stone-300 focus:border-lime-600 focus:outline-none py-0.5"
                            title="Clique para editar o nome da conta do cartão"
                          />
                        </div>
                      </div>
                      <button
                        type="button"
                        onclick="App.deleteCardAccount('${card.id}')"
                        class="p-1.5 rounded-lg text-stone-300 hover:text-rose-600 hover:bg-rose-50 transition"
                        title="Excluir esta conta de cartão"
                      >
                        <i data-lucide="trash-2" class="w-4 h-4"></i>
                      </button>
                    </div>

                    <!-- Configuração de Data de Virada e Regra de Competência -->
                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label class="block text-[11px] font-bold text-stone-600 mb-1">Data de Virada (Fechamento)</label>
                        <select
                          onchange="App.updateCardSettings('${card.id}', 'closingDay', this.value)"
                          class="w-full oli-input rounded-xl px-3 py-2 text-xs font-extrabold text-stone-800"
                        >
                          ${dayOptions(closingDay)}
                        </select>
                      </div>

                      <div>
                        <label class="block text-[11px] font-bold text-stone-600 mb-1">Competência da Fatura</label>
                        <select
                          onchange="App.updateCardSettings('${card.id}', 'competenceOffset', this.value)"
                          class="w-full oli-input rounded-xl px-3 py-2 text-xs font-extrabold text-lime-900"
                        >
                          <option value="0" ${offset === 0 ? "selected" : ""}>Mês da virada</option>
                          <option value="-1" ${offset === -1 ? "selected" : ""}>Mês anterior à virada</option>
                          <option value="1" ${offset === 1 ? "selected" : ""}>Mês seguinte à virada</option>
                        </select>
                      </div>
                    </div>

                    <!-- Resumo Compacto do Ciclo -->
                    <div class="rounded-xl bg-lime-50/90 border border-lime-200/80 px-3.5 py-2 text-xs text-lime-950 flex items-center justify-between gap-2">
                      <span class="font-semibold text-lime-900">
                        Ciclo ${this.getMonthLabel(monthYear)}: <strong>${preview.rangeStr}</strong>
                      </span>
                      <button
                        type="button"
                        onclick="App.recalculateCardTransactionsCompetence('${card.id}')"
                        class="shrink-0 px-2.5 py-1 rounded-lg bg-white hover:bg-lime-100 text-lime-800 border border-lime-300 text-[11px] font-bold transition"
                      >
                        ↻ Recalcular
                      </button>
                    </div>

                    <!-- Cartões Virtuais e Físicos pertencentes a esta mesma conta -->
                    <div class="pt-1">
                      <div class="flex items-center justify-between mb-1.5">
                        <span class="text-[11px] font-bold text-stone-600">
                          Cartões Físicos & Virtuais (${vCards.length})
                        </span>
                      </div>

                      <div class="flex flex-wrap items-center gap-1.5 mb-2.5">
                        ${vCardTagsHTML}
                      </div>

                      <div class="flex gap-2">
                        <input
                          id="new-vcard-input-${card.id}"
                          type="text"
                          placeholder="Adicionar cartão virtual na conta (Ex: Virtual iFood, Final 4812...)"
                          onkeydown="if(event.key==='Enter'){event.preventDefault();App.addVirtualCard('${card.id}');}"
                          class="flex-1 oli-input rounded-xl px-3 py-1.5 text-xs"
                        />
                        <button
                          type="button"
                          onclick="App.addVirtualCard('${card.id}')"
                          class="px-3 py-1.5 rounded-xl bg-stone-200/80 hover:bg-stone-300 text-stone-800 text-xs font-bold whitespace-nowrap transition"
                        >
                          + Virtual
                        </button>
                      </div>
                    </div>
                  </div>
                `;
              })
              .join("");

        const checkingBadgesHTML = userChecking
          .map(
            cc => `
              <div class="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-stone-50 border border-stone-200/80 text-xs">
                <div class="flex items-center gap-2 flex-1 min-w-0">
                  <input
                    type="color"
                    value="${cc.color || "#84cc16"}"
                    onchange="App.updateCheckingAccount('${cc.id}', 'color', this.value)"
                    class="w-5 h-5 rounded border-0 bg-transparent cursor-pointer shrink-0"
                    title="Cor da conta corrente"
                  />
                  <div class="min-w-0 flex-1">
                    <input
                      type="text"
                      value="${cc.name}"
                      onchange="App.updateCheckingAccount('${cc.id}', 'name', this.value)"
                      class="w-full font-bold text-stone-800 bg-transparent border-b border-transparent hover:border-stone-300 focus:border-lime-600 focus:outline-none py-0.5"
                      title="Clique para editar o nome desta conta"
                    />
                  </div>
                </div>
                <button
                  type="button"
                  onclick="App.deleteCheckingAccount('${cc.id}')"
                  class="p-1.5 rounded-lg text-stone-300 hover:text-rose-600 hover:bg-rose-50 transition shrink-0"
                  title="Excluir conta corrente"
                >
                  <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
                </button>
              </div>
            `
          )
          .join("");

        return `
          <div class="oli-card rounded-3xl p-5 sm:p-6 space-y-5">
            <!-- Cabeçalho da Seção do Usuário -->
            <div class="flex items-center justify-between pb-3 border-b border-stone-200/80">
              <div class="flex items-center gap-3">
                <div
                  class="w-9 h-9 rounded-2xl flex items-center justify-center text-white font-extrabold text-sm shadow-xs"
                  style="background:${user.avatarColor || "#4d7c0f"}"
                >
                  ${user.name.charAt(0).toUpperCase()}
                </div>
                <h3 class="text-base font-extrabold text-stone-900">
                  ${user.name}
                </h3>
              </div>
            </div>

            <!-- Contas Correntes Independentes do Usuário -->
            <div class="space-y-2">
              <div class="text-[11px] font-extrabold uppercase tracking-wider text-stone-400">
                Contas Correntes (${userChecking.length})
              </div>
              <div class="space-y-2">${checkingBadgesHTML}</div>
              <form
                onsubmit="App.handleNewCheckingAccount(event, '${user.id}')"
                class="flex items-center gap-2 pt-1"
              >
                <input
                  id="new-checking-color-${user.id}"
                  type="color"
                  value="${user.id === "bruno" ? "#0ea5e9" : "#f43f5e"}"
                  class="w-7 h-8 rounded-lg border border-stone-200 bg-white p-0.5 cursor-pointer shrink-0"
                  title="Cor da nova conta corrente"
                />
                <input
                  id="new-checking-name-${user.id}"
                  type="text"
                  required
                  placeholder="Nova conta..."
                  class="flex-1 oli-input rounded-xl px-3 py-2 text-xs font-medium"
                />
                <button
                  type="submit"
                  class="px-3 py-2 rounded-xl bg-stone-800 hover:bg-stone-900 text-white text-xs font-bold whitespace-nowrap transition cursor-pointer"
                >
                  + Conta
                </button>
              </form>
            </div>

            <!-- Lista de Contas de Cartão Cadastradas -->
            <div class="space-y-3">
              <div class="text-[11px] font-extrabold uppercase tracking-wider text-stone-400">
                Cartões de Crédito (${userCards.length})
              </div>
              ${cardsHTML}
            </div>

            <!-- Formulário para Cadastrar Nova Conta de Cartão para este Usuário -->
            <form
              onsubmit="App.handleNewCardAccount(event, '${user.id}')"
              class="rounded-2xl bg-[#f5f8f0] border border-lime-700/20 p-4 space-y-3"
            >
              <div class="flex items-center justify-between">
                <span class="text-xs font-extrabold text-lime-950 flex items-center gap-1.5">
                  <i data-lucide="plus-circle" class="w-4 h-4 text-lime-700"></i>
                  Novo Cartão
                </span>
                <input
                  id="new-card-color-${user.id}"
                  type="color"
                  value="${user.id === "bruno" ? "#6366f1" : "#ec4899"}"
                  class="w-5 h-5 rounded cursor-pointer border-0 bg-transparent"
                  title="Escolher cor do cartão"
                />
              </div>

              <div class="grid grid-cols-1 sm:grid-cols-12 gap-2.5 text-xs">
                <div class="sm:col-span-5">
                  <label class="block text-[11px] font-bold text-stone-600 mb-1">Nome da Conta / Banco</label>
                  <input
                    id="new-card-name-${user.id}"
                    type="text"
                    required
                    placeholder="Ex: Cartão Nubank, Itaú, C6..."
                    class="w-full oli-input rounded-xl px-3 py-2 text-xs font-semibold"
                  />
                </div>

                <div class="sm:col-span-3">
                  <label class="block text-[11px] font-bold text-stone-600 mb-1">Dia da Virada</label>
                  <select
                    id="new-card-closing-${user.id}"
                    class="w-full oli-input rounded-xl px-2.5 py-2 text-xs font-bold"
                  >
                    ${dayOptions(9)}
                  </select>
                </div>

                <div class="sm:col-span-4">
                  <label class="block text-[11px] font-bold text-stone-600 mb-1">Competência</label>
                  <select
                    id="new-card-offset-${user.id}"
                    class="w-full oli-input rounded-xl px-2.5 py-2 text-xs font-bold"
                  >
                    <option value="0">Mês da virada</option>
                    <option value="-1">Mês anterior à virada</option>
                    <option value="1">Mês seguinte à virada</option>
                  </select>
                </div>
              </div>

              <div>
                <label class="block text-[11px] font-bold text-stone-600 mb-1">
                  Cartões vinculados
                </label>
                <input
                  id="new-card-virtuals-${user.id}"
                  type="text"
                  placeholder="Ex: Cartão Físico, Virtual Compras Online, Virtual Recorrente"
                  value="Cartão Físico, Virtual Compras Online"
                  class="w-full oli-input rounded-xl px-3 py-2 text-xs"
                />
              </div>

              <button
                type="submit"
                class="w-full bg-lime-700 hover:bg-lime-800 text-white font-bold py-2.5 px-4 rounded-xl text-xs shadow-xs transition flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <i data-lucide="check" class="w-4 h-4"></i>
                Salvar Conta de Cartão (${user.name})
              </button>
            </form>
          </div>
        `;
      })
      .join("");
    if (!this._batchRenderingTab) {
      this.refreshLucideIcons(container);
    }
  },

  handleNewCheckingAccount(e, ownerId) {
    e.preventDefault();
    const nameEl = document.getElementById(`new-checking-name-${ownerId}`);
    const colorEl = document.getElementById(`new-checking-color-${ownerId}`);
    const name = (nameEl && nameEl.value || "").trim();
    if (!name) return;

    const newAcc = {
      id: `cc_${ownerId}_${Date.now()}`,
      name,
      type: "CHECKING",
      ownerId,
      closingDay: null,
      dueDay: null,
      competenceOffset: 0,
      monthlyTarget: 0,
      color: colorEl ? colorEl.value : "#0ea5e9"
    };

    this.state.accounts.push(newAcc);
    if (nameEl) nameEl.value = "";
    this.saveState(true);
    this.renderAll();
    this.showToast(`🏦 Conta "${name}" cadastrada para ${this.getUser(ownerId).name}!`, "success");
  },

  updateCheckingAccount(accId, field, value) {
    const acc = this.state.accounts.find(a => a.id === accId && a.type === "CHECKING");
    if (!acc) return;
    if (field === "name") {
      const clean = String(value || "").trim();
      if (!clean) {
        this.renderCardsTab(this.state.settings.activeMonth);
        return;
      }
      acc.name = clean;
    } else if (field === "color") {
      acc.color = value || "#84cc16";
    }
    this.saveState(true);
    this.renderAll();
    this.showToast(`Conta "${acc.name}" atualizada!`, "success");
  },

  deleteCheckingAccount(accId) {
    const acc = this.state.accounts.find(a => a.id === accId && a.type === "CHECKING");
    if (!acc) return;
    const sameOwnerChecking = this.state.accounts.filter(a => a.type === "CHECKING" && a.ownerId === acc.ownerId);
    if (sameOwnerChecking.length <= 1) {
      this.showToast(`${this.getUser(acc.ownerId).name} precisa manter pelo menos 1 conta corrente principal.`, "error");
      return;
    }
    const txCount = this.state.transactions.filter(t => t.accountId === accId).length;
    if (txCount > 0 && !confirm(`A conta "${acc.name}" possui ${txCount} lançamento(s). Deseja realmente excluí-la?`)) {
      return;
    }
    this.state.accounts = this.state.accounts.filter(a => a.id !== accId);
    this.saveState(true);
    this.renderAll();
    this.showToast(`Conta "${acc.name}" removida (Ctrl+Z para desfazer).`, "info");
  },

  handleNewCardAccount(e, ownerId) {
    e.preventDefault();
    const nameEl = document.getElementById(`new-card-name-${ownerId}`);
    const closingEl = document.getElementById(`new-card-closing-${ownerId}`);
    const offsetEl = document.getElementById(`new-card-offset-${ownerId}`);
    const virtualsEl = document.getElementById(`new-card-virtuals-${ownerId}`);
    const colorEl = document.getElementById(`new-card-color-${ownerId}`);

    const name = nameEl ? nameEl.value.trim() : "";
    if (!name) {
      this.showToast("Informe o nome da conta do cartão.", "error");
      return;
    }

    const closingDay = Math.min(31, Math.max(1, parseInt(closingEl.value, 10) || 9));
    const competenceOffset = parseInt(offsetEl.value, 10) || 0;
    const dueDay = ((closingDay + 7 - 1) % 28) + 1;
    const virtualCards = (virtualsEl ? virtualsEl.value : "")
      .split(",")
      .map(s => s.trim())
      .filter(Boolean);
    if (virtualCards.length === 0) virtualCards.push("Cartão Físico");

    const newCard = {
      id: `card_${ownerId}_${Date.now()}`,
      name,
      type: "CREDIT_CARD",
      ownerId,
      closingDay,
      dueDay,
      competenceOffset,
      virtualCards,
      monthlyTarget: 0,
      color: colorEl ? colorEl.value : "#6366f1"
    };

    this.state.accounts.push(newCard);
    this.importTargetAccountId = newCard.id;
    if (nameEl) nameEl.value = "";
    this.saveState(true);
    this.renderAll();

    const modeLabel = window.StatementParser
      ? window.StatementParser.getCompetenceModeLabel(competenceOffset)
      : "Mês da virada";
    this.showToast(`🫒 "${name}" cadastrado (Vira dia ${closingDay} • ${modeLabel})!`, "success");
  },

  updateCardSettings(cardId, field, rawValue) {
    const card = this.state.accounts.find(a => a.id === cardId);
    if (!card) return;

    if (field === "closingDay") {
      card.closingDay = Math.min(31, Math.max(1, parseInt(rawValue, 10) || 9));
      card.dueDay = ((card.closingDay + 7 - 1) % 28) + 1;
    } else if (field === "competenceOffset") {
      card.competenceOffset = parseInt(rawValue, 10) || 0;
    } else if (field === "name") {
      const trimmed = String(rawValue || "").trim();
      if (trimmed) card.name = trimmed;
    } else if (field === "color") {
      card.color = rawValue;
    }

    if (Array.isArray(this.stagedImports) && window.StatementParser) {
      this.stagedImports.forEach(item => {
        if (item.accountId === cardId) {
          item.competenceMonth = window.StatementParser.computeCompetenceMonth(
            item.transactionDate,
            card,
            this.state.settings.activeMonth
          );
        }
      });
    }

    this.saveState(true);
    this.renderAll();

    const modeLabel = window.StatementParser
      ? window.StatementParser.getCompetenceModeLabel(card.competenceOffset)
      : "";
    this.showToast(`🫒 ${card.name}: Virada dia ${card.closingDay} (${modeLabel}) salvo!`, "success");
  },

  addVirtualCard(cardId) {
    const card = this.state.accounts.find(a => a.id === cardId);
    const inputEl = document.getElementById(`new-vcard-input-${cardId}`);
    if (!card || !inputEl) return;

    const val = inputEl.value.trim();
    if (!val) {
      this.showToast("Digite o nome ou final do cartão virtual.", "error");
      return;
    }

    if (!Array.isArray(card.virtualCards)) card.virtualCards = ["Cartão Físico"];
    if (!card.virtualCards.includes(val)) {
      card.virtualCards.push(val);
    }
    inputEl.value = "";
    this.saveState(true);
    this.renderAll();
    this.showToast(`🫒 Cartão virtual "${val}" vinculado à conta ${card.name}!`, "success");
  },

  removeVirtualCard(cardId, idx) {
    const card = this.state.accounts.find(a => a.id === cardId);
    if (!card || !Array.isArray(card.virtualCards)) return;
    const removed = card.virtualCards.splice(idx, 1);
    this.saveState(true);
    this.renderAll();
    this.showToast(`Cartão "${removed[0] || ""}" removido da conta ${card.name}.`, "info");
  },

  recalculateCardTransactionsCompetence(cardId) {
    const card = this.state.accounts.find(a => a.id === cardId);
    if (!card || !window.StatementParser) return;

    let updatedCount = 0;
    this.state.transactions.forEach(tx => {
      if (tx.accountId === cardId && (tx.installmentTotal || 1) <= 1) {
        const newComp = window.StatementParser.computeCompetenceMonth(
          tx.transactionDate,
          card,
          tx.competenceMonth
        );
        if (newComp !== tx.competenceMonth) {
          tx.competenceMonth = newComp;
          updatedCount++;
        }
      }
    });

    this.saveState(true);
    this.renderAll();
    const modeLabel = window.StatementParser.getCompetenceModeLabel(card.competenceOffset);
    this.showToast(
      updatedCount > 0
        ? `🫒 ${updatedCount} lançamento(s) de "${card.name}" recalculado(s) para ${modeLabel}!`
        : `🫒 Todos os lançamentos de "${card.name}" já estão alinhados com a regra (${modeLabel}).`,
      "success"
    );
  },

  deleteCardAccount(cardId) {
    const card = this.state.accounts.find(a => a.id === cardId);
    if (!card) return;
    const txCount = this.state.transactions.filter(t => t.accountId === cardId).length;
    const warnMsg = txCount > 0
      ? `A conta "${card.name}" possui ${txCount} lançamento(s). Deseja realmente excluir esta conta de cartão?`
      : `Deseja excluir a conta de cartão "${card.name}"?`;
    if (!confirm(warnMsg)) return;

    this.state.accounts = this.state.accounts.filter(a => a.id !== cardId);
    this.saveState(true);
    this.renderAll();
    this.showToast(`Conta "${card.name}" removida.`, "info");
  },

  // ==========================================================================
  // ABA 6: CATEGORIAS MACRO, SUBCATEGORIAS & REGRAS
  // ==========================================================================
  renderCategoriesTab() {
    const container = document.getElementById("categories-list-container");
    if (!container) return;

    const catSelect = document.getElementById("new-sub-category-id");
    if (catSelect) {
      const prevCat = catSelect.value;
      catSelect.innerHTML = this.state.categories
        .map(c => `<option value="${c.id}">${c.name} (${c.type === "INCOME" ? "Receita" : "Despesa"})</option>`)
        .join("");
      if (prevCat && this.state.categories.some(c => c.id === prevCat)) {
        catSelect.value = prevCat;
      }
    }

    container.innerHTML = this.state.categories
      .map(cat => {
        const subs = this.state.subcategories.filter(s => s.categoryId === cat.id);
        const typeSelectHTML = `
          <select
            onchange="App.updateMacroCategory('${cat.id}', 'type', this.value)"
            class="px-2 py-0.5 rounded-lg text-[10px] font-extrabold uppercase tracking-wide cursor-pointer border transition ${
              cat.type === "INCOME"
                ? "bg-lime-100 text-lime-800 border-lime-300 hover:bg-lime-200"
                : "bg-stone-100 text-stone-700 border-stone-300 hover:bg-stone-200"
            }"
            title="Alterar tipo da categoria (Despesa ou Receita)"
          >
            <option value="EXPENSE" ${cat.type === "EXPENSE" ? "selected" : ""}>Despesa</option>
            <option value="INCOME" ${cat.type === "INCOME" ? "selected" : ""}>Receita</option>
          </select>
        `;

        return `
          <div class="oli-card rounded-2xl p-5">
            <div class="flex items-center justify-between gap-2 mb-3 pb-2.5 border-b border-stone-100">
              <div class="flex items-center gap-2 flex-1 min-w-0">
                <input
                  type="color"
                  value="${cat.color || "#4d7c0f"}"
                  onchange="App.updateMacroCategory('${cat.id}', 'color', this.value)"
                  class="w-5 h-5 rounded border-0 bg-transparent cursor-pointer shrink-0"
                  title="Alterar cor da categoria macro"
                />
                <input
                  type="text"
                  value="${cat.name}"
                  onchange="App.updateMacroCategory('${cat.id}', 'name', this.value)"
                  class="font-extrabold text-stone-900 text-sm bg-transparent border-b border-transparent hover:border-stone-300 focus:border-lime-600 focus:outline-none py-0.5 min-w-0 flex-1"
                  title="Clique para editar o nome da categoria macro"
                />
                ${typeSelectHTML}
              </div>
              <div class="flex items-center gap-1.5 shrink-0">
                <span class="text-[11px] text-stone-400 font-semibold">${subs.length} sub</span>
                <button
                  type="button"
                  onclick="App.prefillNewSubcategory('${cat.id}')"
                  class="px-2 py-1 rounded-lg bg-lime-50 hover:bg-lime-100 text-lime-800 text-[11px] font-bold transition"
                  title="Adicionar subcategoria dentro desta categoria macro"
                >
                  + Sub
                </button>
                <button
                  type="button"
                  onclick="App.deleteMacroCategory('${cat.id}')"
                  class="p-1 rounded-lg text-stone-300 hover:text-rose-600 hover:bg-rose-50 transition"
                  title="Excluir categoria macro (somente se não houver subcategorias)"
                >
                  <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
                </button>
              </div>
            </div>
            <div class="space-y-2">
              ${
                subs.length === 0
                  ? `<div class="text-xs text-stone-400 italic py-3 text-center bg-stone-50/70 rounded-xl border border-dashed border-stone-200">Sem subcategorias.</div>`
                  : subs
                      .map(s => `
                        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-[#f9faf7] border border-[#e6ece0] rounded-xl p-3 text-xs">
                          <div class="min-w-0 flex-1">
                            <div class="font-bold text-stone-800 flex items-center gap-1.5 flex-wrap">
                              <input
                                type="text"
                                value="${this.escapeHTML(s.name)}"
                                onchange="App.renameSubcategory('${s.id}', this.value)"
                                onkeydown="if(event.key==='Enter') this.blur()"
                                class="font-bold text-stone-800 bg-white hover:bg-stone-50 focus:bg-white border border-stone-200 focus:border-lime-600 rounded-lg px-2 py-1 text-xs transition outline-none max-w-[200px]"
                                title="Clique para editar diretamente o nome da subcategoria"
                              />
                              <button
                                type="button"
                                onclick="App.promptRenameSubcategory('${s.id}')"
                                class="px-2 py-1 rounded-lg bg-white border border-stone-200 hover:border-lime-600 text-stone-600 hover:text-lime-800 font-semibold transition inline-flex items-center gap-1"
                                title="Renomear subcategoria"
                              >
                                <i data-lucide="edit-2" class="w-3 h-3"></i>
                                <span>Renomear</span>
                              </button>
                              <button
                                onclick="App.toggleSubcategoryDefaultOwnership('${s.id}')"
                                title="Clique para alternar o padrão: Coletivo, Bruno ou Núbia"
                                class="cursor-pointer hover:opacity-80 transition"
                              >
                                ${this.getOwnershipBadge(s.defaultOwnership)}
                              </button>
                            </div>
                            <div class="text-[11px] text-stone-400 mt-1">
                              Regras: <span class="text-lime-700 font-medium">${(s.keywords || []).join(", ") || "Nenhuma"}</span>
                            </div>
                          </div>
                          <div class="flex items-center gap-1.5 self-end sm:self-center shrink-0">
                            <span class="text-stone-500 mr-1">Meta: <strong class="text-stone-800">${this.formatBRL(s.defaultMeta)}</strong></span>
                            <button onclick="App.toggleSubcategoryDefaultOwnership('${s.id}')" class="px-2 py-1 rounded-lg bg-white border border-stone-200 hover:border-lime-600 text-stone-600 font-semibold transition">
                              Alternar Divisão
                            </button>
                            <button onclick="App.addKeywordPrompt('${s.id}')" class="px-2 py-1 rounded-lg bg-white border border-stone-200 hover:border-lime-600 text-stone-700 font-bold transition">
                              + Regra
                            </button>
                            <button
                              type="button"
                              onclick="App.deleteSubcategory('${s.id}')"
                              class="p-1 rounded-lg text-stone-300 hover:text-rose-600 hover:bg-rose-50 transition"
                              title="Excluir subcategoria (lançamentos órfãos vão para 'Sem Categoria')"
                            >
                              <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
                            </button>
                          </div>
                        </div>
                      `)
                      .join("")
              }
            </div>
          </div>
        `;
      })
      .join("");
    if (!this._batchRenderingTab) {
      this.refreshLucideIcons(container);
    }
  },

  handleNewMacroCategory(e) {
    e.preventDefault();
    const nameInput = document.getElementById("new-cat-name");
    const typeSelect = document.getElementById("new-cat-type");
    const colorInput = document.getElementById("new-cat-color");
    const createDefaultSub = document.getElementById("new-cat-create-default-sub");

    const name = (nameInput && nameInput.value || "").trim();
    if (!name) return;

    const alreadyExists = this.state.categories.some(
      c => c.name.trim().toLowerCase() === name.toLowerCase()
    );
    if (alreadyExists) {
      this.showToast(`Já existe uma categoria macro chamada "${name}".`, "error");
      return;
    }

    const newCatId = "cat_" + Date.now();
    const type = (typeSelect && typeSelect.value) || "EXPENSE";
    const color = (colorInput && colorInput.value) || "#4d7c0f";
    const nextOrder = this.state.categories.reduce((max, c) => Math.max(max, Number(c.sortOrder) || 0), 0) + 1;

    this.state.categories.push({
      id: newCatId,
      name,
      type,
      icon: "folder",
      color,
      sortOrder: nextOrder
    });

    if (createDefaultSub && createDefaultSub.checked) {
      const defaultAcc = this.state.accounts.find(a => a.type === "CREDIT_CARD") || this.state.accounts[0] || { id: "cc_bruno" };
      this.state.subcategories.push({
        id: "sub_" + (Date.now() + 1),
        categoryId: newCatId,
        name,
        defaultOwnership: "COLLECTIVE",
        defaultAccountId: defaultAcc.id,
        defaultMeta: 0,
        isFixed: false,
        keywords: []
      });
    }

    if (nameInput) nameInput.value = "";
    this.saveState(true);
    this.renderAll();

    const subCatSelect = document.getElementById("new-sub-category-id");
    if (subCatSelect) subCatSelect.value = newCatId;

    this.showToast(`📁 Categoria macro "${name}" criada!`, "success");
  },

  updateMacroCategory(catId, field, value) {
    const cat = this.state.categories.find(c => c.id === catId);
    if (!cat) return;
    if (field === "name") {
      const clean = (value || "").trim();
      if (!clean) {
        this.renderCategoriesTab();
        return;
      }
      cat.name = clean;
    } else if (field === "color") {
      cat.color = value || "#4d7c0f";
    } else if (field === "type") {
      const newType = value === "INCOME" ? "INCOME" : "EXPENSE";
      if (cat.type !== newType) {
        cat.type = newType;
        // Atualiza o tipo (INCOME ou EXPENSE) das transações vinculadas às subcategorias desta categoria macro
        const childSubIds = new Set(
          (this.state.subcategories || []).filter(s => s.categoryId === catId).map(s => s.id)
        );
        let updatedTxCount = 0;
        (this.state.transactions || []).forEach(tx => {
          if (childSubIds.has(tx.subcategoryId)) {
            tx.type = newType;
            updatedTxCount++;
          }
        });
        this.saveState(true);
        this.renderAll();
        const typeLabel = newType === "INCOME" ? "Receita" : "Despesa";
        this.showToast(
          updatedTxCount > 0
            ? `Tipo de "${cat.name}" alterado para ${typeLabel} (${updatedTxCount} lançamento(s) atualizados)!`
            : `Tipo de "${cat.name}" alterado para ${typeLabel}!`,
          "success"
        );
        return;
      }
    }
    this.saveState(true);
    this.renderAll();
    this.showToast(`Categoria macro "${cat.name}" atualizada!`, "success");
  },

  deleteMacroCategory(catId) {
    const cat = this.state.categories.find(c => c.id === catId);
    if (!cat) return;
    const childSubs = this.state.subcategories.filter(s => s.categoryId === catId);
    if (childSubs.length > 0) {
      const subIds = new Set(childSubs.map(s => s.id));
      const usedInTxs = this.state.transactions.some(t => subIds.has(t.subcategoryId));
      if (usedInTxs) {
        this.showToast(`Não é possível excluir "${cat.name}" porque existem lançamentos vinculados às suas subcategorias.`, "error");
        return;
      }
      if (!confirm(`"${cat.name}" possui ${childSubs.length} subcategoria(s) sem lançamentos. Deseja excluir a categoria macro e suas subcategorias vazias?`)) {
        return;
      }
      this.state.subcategories = this.state.subcategories.filter(s => s.categoryId !== catId);
    }
    this.state.categories = this.state.categories.filter(c => c.id !== catId);
    this.saveState(true);
    this.renderAll();
    this.showToast(`Categoria macro "${cat.name}" removida (Ctrl+Z para desfazer).`, "info");
  },

  deleteSubcategory(subId) {
    if (subId === "sub_sem_categoria") {
      this.showToast("A subcategoria 'Sem Categoria' é padrão do sistema e não pode ser excluída.", "warning");
      return;
    }
    const sub = this.state.subcategories.find(s => s.id === subId);
    if (!sub) return;

    // Garante que exista a subcategoria oficial 'sub_sem_categoria'
    let orphanSub = this.state.subcategories.find(s => s.id === "sub_sem_categoria");
    if (!orphanSub) {
      const outrosCat = (this.state.categories || []).find(c => c.id === "cat_outros") ||
        (this.state.categories || []).find(c => c.id === "cat_financeiro") ||
        (this.state.categories || [])[0] || { id: "cat_outros" };
      orphanSub = {
        id: "sub_sem_categoria",
        categoryId: outrosCat.id,
        name: "Sem Categoria",
        defaultOwnership: "COLLECTIVE",
        defaultAccountId: null,
        defaultMeta: 0.00,
        isFixed: false,
        keywords: []
      };
      this.state.subcategories.push(orphanSub);
    }

    const orphanTxs = (this.state.transactions || []).filter(t => t.subcategoryId === subId);
    const orphanProjs = (this.state.projections || []).filter(p => p.subcategoryId === subId);

    const msg = orphanTxs.length > 0
      ? `Deseja realmente excluir a subcategoria "${sub.name}"?\n\nExistem ${orphanTxs.length} lançamento(s) vinculados a ela que serão movidos para "Sem Categoria".`
      : `Deseja realmente excluir a subcategoria "${sub.name}"?`;

    if (!confirm(msg)) return;

    // Move lançamentos órfãos para "Sem Categoria"
    orphanTxs.forEach(t => {
      t.subcategoryId = "sub_sem_categoria";
    });

    // Remove metas / projeções vinculadas à subcategoria excluída
    this.state.projections = (this.state.projections || []).filter(p => p.subcategoryId !== subId);

    // Remove a subcategoria
    this.state.subcategories = (this.state.subcategories || []).filter(s => s.id !== subId);

    this.saveState(true);
    this.renderAll();
    this.showToast(
      orphanTxs.length > 0
        ? `🗑️ Subcategoria "${sub.name}" excluída. ${orphanTxs.length} lançamento(s) movidos para "Sem Categoria"!`
        : `🗑️ Subcategoria "${sub.name}" excluída!`,
      "info"
    );
  },

  prefillNewSubcategory(catId) {
    const catSelect = document.getElementById("new-sub-category-id");
    const nameInput = document.getElementById("new-sub-name");
    if (catSelect) catSelect.value = catId;
    window.scrollTo({ top: 0, behavior: "smooth" });
    setTimeout(() => {
      if (nameInput) nameInput.focus();
    }, 200);
  },

  renameSubcategory(subId, newName) {
    if (!subId) return;
    const sub = this.state.subcategories.find(s => s.id === subId);
    if (!sub) return;

    const clean = (newName || "").trim();
    if (!clean) {
      this.showToast("O nome da subcategoria não pode ser vazio.", "error");
      this.renderCategoriesTab();
      return;
    }

    if (clean === sub.name) return;

    // Verificar se já existe outra subcategoria com o mesmo nome na mesma categoria macro
    const duplicate = this.state.subcategories.some(
      s => s.categoryId === sub.categoryId && s.id !== subId && s.name.trim().toLowerCase() === clean.toLowerCase()
    );
    if (duplicate) {
      this.showToast(`Já existe uma subcategoria "${clean}" nesta categoria.`, "error");
      this.renderCategoriesTab();
      return;
    }

    const oldName = sub.name;
    sub.name = clean;

    // Atualiza projeções / metas vinculadas a esta subcategoria cujo título correspondia ao nome antigo
    (this.state.projections || []).forEach(p => {
      if (p.subcategoryId === subId && (p.title === oldName || !p.title)) {
        p.title = clean;
      }
    });

    this.saveState(true);
    this.renderAll();
    this.showToast(`🫒 Subcategoria renomeada para "${clean}"!`, "success");
  },

  promptRenameSubcategory(subId) {
    if (!subId) return;
    const sub = this.state.subcategories.find(s => s.id === subId);
    if (!sub) return;
    const newName = prompt(`Renomear subcategoria "${sub.name}":`, sub.name);
    if (newName === null) return;
    this.renameSubcategory(subId, newName);
  },

  // ==========================================================================
  // BUSCA & DROPDOWN RÁPIDO DE CATEGORIZAÇÃO (POP-UP / MODAL PESQUISÁVEL)
  // ==========================================================================
  getPrimaryItemForPickerTarget(target = {}) {
    if (!target) return null;
    if (target.txId) {
      return this.state.transactions.find(t => t.id === target.txId) || null;
    }
    if (target.stagedIdx !== undefined && this.stagedImports) {
      return this.stagedImports[target.stagedIdx] || null;
    }
    if (target.installmentTxIds) {
      const firstId = String(target.installmentTxIds).split(",")[0];
      return this.state.transactions.find(t => t.id === firstId) || null;
    }
    if (target.isBulk && Array.isArray(this.selectedTxIds) && this.selectedTxIds.length > 0) {
      return this.state.transactions.find(t => t.id === this.selectedTxIds[0]) || null;
    }
    if (target.isStagedBulk && Array.isArray(this.stagedImports)) {
      return this.stagedImports.find(i => i.selected) || null;
    }
    return null;
  },

  extractSuggestedKeywordFromItem(item) {
    if (!item) return "";
    if (item.counterparty && item.counterparty.trim().length >= 3 && !/^\d{2}\/\d{2}/.test(item.counterparty.trim())) {
      return item.counterparty.trim().toUpperCase();
    }
    return this.cleanMerchantDescription(item.description || "");
  },

  applyInstantRuleForSubcategory(subId, keywordRaw, sourceItem = null) {
    const sub = this.getSubcategory(subId);
    const normKw = (keywordRaw || "").trim().toUpperCase();
    if (!sub || !normKw) return 0;

    if (!Array.isArray(sub.keywords)) sub.keywords = [];
    if (!sub.keywords.includes(normKw)) {
      sub.keywords.push(normKw);
    }

    if (sourceItem && sourceItem.description) {
      this.recordMerchantMemory(sourceItem.description, sub.id, sourceItem.ownership);
    }

    const fallbackIds = new Set(["sub_outros", "sub_sem_categoria", "sub_parceladas"]);
    const normTarget = window.StatementParser
      ? window.StatementParser.normalizeText(normKw)
      : normKw;
    let extraMoved = 0;

    // 1. Aplica automaticamente nos itens em revisão do extrato (stagedImports) que estavam em Outros/Parceladas
    if (Array.isArray(this.stagedImports) && this.stagedImports.length > 0) {
      const cat = this.getCategory(sub.categoryId);
      const monthProjs = this.state.projections.filter(p => p.monthYear === this.state.settings.activeMonth);
      this.stagedImports.forEach(item => {
        if (!item || !fallbackIds.has(item.subcategoryId)) return;
        const itemNorm = window.StatementParser
          ? window.StatementParser.normalizeText(item.description || "")
          : (item.description || "").toUpperCase();
        if (normTarget && itemNorm.includes(normTarget)) {
          item.subcategoryId = sub.id;
          if (cat && (cat.type === "TRANSFER" || cat.type === "INCOME" || cat.type === "EXPENSE")) {
            item.type = cat.type;
          }
          item.ownership = this.resolveDefaultOwnership(sub.id, item.paidByUserId);
          const match = item.type === "TRANSFER" ? null : monthProjs.find(p => p.subcategoryId === sub.id);
          item.projectionId = match ? match.id : null;
          extraMoved++;
        }
      });
    }

    // 2. Aplica automaticamente nos lançamentos do mês ativo que estavam em Outros/Sem Categoria/Parceladas
    const activeMonth = this.state.settings.activeMonth;
    (this.state.transactions || []).forEach(tx => {
      if (!tx || tx.competenceMonth !== activeMonth || !fallbackIds.has(tx.subcategoryId)) return;
      const txNorm = window.StatementParser
        ? window.StatementParser.normalizeText(tx.description || "")
        : (tx.description || "").toUpperCase();
      if (normTarget && txNorm.includes(normTarget)) {
        this.applySubcategoryToTx(tx, sub.id);
        extraMoved++;
      }
    });

    this.saveState(true);
    this.renderAll();
    const extraMsg = extraMoved > 0 ? ` (+${extraMoved} item(ns) semelhante(s) atualizado(s))` : "";
    this.showToast(`🧠 Regra "${normKw}" salva em "${sub.name}"${extraMsg}!`, "success");
    return extraMoved;
  },

  openCategoryPicker(event, target = {}) {
    if (event) {
      event.stopPropagation();
      event.preventDefault();
    }
    this.activeCategoryPickerTarget = target;
    this.categoryPickerQuery = "";
    this.categoryPickerSelectedIndex = 0;

    const modal = document.getElementById("category-search-picker");
    const pickerBox = document.getElementById("cat-picker-box");
    if (!modal || !pickerBox) return;

    const titleEl = document.getElementById("cat-picker-title");
    const subEl = document.getElementById("cat-picker-subtitle");
    const searchInput = document.getElementById("cat-picker-search");
    const ruleCheck = document.getElementById("cat-picker-save-rule-check");
    const ruleInput = document.getElementById("cat-picker-rule-keyword");

    if (target.txId) {
      const tx = this.state.transactions.find(t => t.id === target.txId);
      if (tx) {
        if (titleEl) titleEl.textContent = tx.description;
        if (subEl) subEl.textContent = this.formatBRL(Math.abs(tx.amount));
      }
    } else if (target.isBulk) {
      const count = (this.selectedTxIds || []).length;
      if (titleEl) titleEl.textContent = "Recategorizar em Lote";
      if (subEl) subEl.textContent = `${count} selecionado(s)`;
    } else if (target.stagedIdx !== undefined) {
      const item = this.stagedImports && this.stagedImports[target.stagedIdx];
      if (item) {
        if (titleEl) titleEl.textContent = item.description;
        if (subEl) subEl.textContent = this.formatBRL(Math.abs(item.amount));
      }
    } else if (target.installmentTxIds) {
      if (titleEl) titleEl.textContent = "Compra Parcelada";
      if (subEl) subEl.textContent = "Todas as parcelas";
    } else if (target.isStagedBulk) {
      const count = (this.stagedImports || []).filter(i => i.selected).length;
      if (titleEl) titleEl.textContent = "Marcados no Extrato";
      if (subEl) subEl.textContent = `${count} selecionado(s)`;
    } else {
      if (titleEl) titleEl.textContent = "Categorizar";
      if (subEl) subEl.textContent = "";
    }

    const primaryItem = this.getPrimaryItemForPickerTarget(target);
    const suggestedKw = this.extractSuggestedKeywordFromItem(primaryItem);
    if (ruleCheck) ruleCheck.checked = false;
    if (ruleInput) ruleInput.value = suggestedKw;

    if (searchInput) {
      searchInput.value = "";
      const clearBtn = document.getElementById("cat-picker-search-clear");
      if (clearBtn) clearBtn.classList.add("hidden");
    }

    this.renderCategoryPickerList("");
    modal.classList.remove("hidden");

    // Posicionamento inteligente (ancorado ao botão clicado no desktop, centralizado no mobile)
    const trigger = (event && event.currentTarget) ? event.currentTarget : null;
    const isMobile = window.innerWidth < 640;

    if (trigger && !isMobile && !target.isBulk && !target.isStagedBulk) {
      const rect = trigger.getBoundingClientRect();
      const width = Math.min(365, window.innerWidth - 24);
      pickerBox.style.width = `${width}px`;
      pickerBox.style.maxWidth = `${width}px`;
      pickerBox.style.maxHeight = "min(480px, 78vh)";
      pickerBox.style.transform = "none";

      // Alinhamento horizontal: alinha pela direita do botão se couber, senão pela esquerda
      let left = rect.right - width;
      if (left < 10) left = Math.max(10, rect.left);
      if (left + width > window.innerWidth - 10) left = window.innerWidth - width - 10;
      pickerBox.style.left = `${Math.round(left)}px`;

      // Alinhamento vertical: abaixo do botão, ou acima se faltar espaço embaixo
      const spaceBelow = window.innerHeight - rect.bottom;
      const spaceAbove = rect.top;
      if (spaceBelow < 320 && spaceAbove > spaceBelow) {
        pickerBox.style.top = "auto";
        pickerBox.style.bottom = `${Math.round(window.innerHeight - rect.top + 4)}px`;
      } else {
        pickerBox.style.bottom = "auto";
        pickerBox.style.top = `${Math.round(rect.bottom + 4)}px`;
      }
    } else {
      // Centralizado em mobile ou para ações em lote
      pickerBox.style.top = "50%";
      pickerBox.style.left = "50%";
      pickerBox.style.bottom = "auto";
      pickerBox.style.transform = "translate(-50%, -50%)";
      pickerBox.style.width = "calc(100vw - 28px)";
      pickerBox.style.maxWidth = "380px";
      pickerBox.style.maxHeight = "80vh";
    }

    setTimeout(() => {
      if (searchInput) {
        searchInput.focus();
        searchInput.select();
      }
      this.refreshLucideIcons(modal);
    }, 40);
  },

  closeCategoryPicker() {
    const modal = document.getElementById("category-search-picker");
    if (modal) modal.classList.add("hidden");
    this.activeCategoryPickerTarget = null;
    this.categoryPickerQuery = "";
  },

  clearCategoryPickerSearch() {
    const input = document.getElementById("cat-picker-search");
    if (input) {
      input.value = "";
      input.focus();
    }
    const clearBtn = document.getElementById("cat-picker-search-clear");
    if (clearBtn) clearBtn.classList.add("hidden");
    this.filterCategoryPicker("");
  },

  filterCategoryPicker(query) {
    this.categoryPickerQuery = (query || "").trim().toLowerCase();
    this.categoryPickerSelectedIndex = 0;
    const clearBtn = document.getElementById("cat-picker-search-clear");
    if (clearBtn) {
      if (this.categoryPickerQuery) clearBtn.classList.remove("hidden");
      else clearBtn.classList.add("hidden");
    }
    this.renderCategoryPickerList(this.categoryPickerQuery);
  },

  handleCategoryPickerKeyDown(e) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      const items = document.querySelectorAll("#cat-picker-list [data-picker-item='true']");
      if (items.length > 0) {
        this.categoryPickerSelectedIndex = (this.categoryPickerSelectedIndex + 1) % items.length;
        this.updateCategoryPickerActiveItem();
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      const items = document.querySelectorAll("#cat-picker-list [data-picker-item='true']");
      if (items.length > 0) {
        this.categoryPickerSelectedIndex = (this.categoryPickerSelectedIndex - 1 + items.length) % items.length;
        this.updateCategoryPickerActiveItem();
      }
    } else if (e.key === "Enter") {
      e.preventDefault();
      const items = document.querySelectorAll("#cat-picker-list [data-picker-item='true']");
      if (items.length > 0 && items[this.categoryPickerSelectedIndex]) {
        const subId = items[this.categoryPickerSelectedIndex].getAttribute("data-sub-id");
        if (subId) this.selectCategoryFromPicker(subId);
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      this.closeCategoryPicker();
    }
  },

  updateCategoryPickerActiveItem() {
    const items = document.querySelectorAll("#cat-picker-list [data-picker-item='true']");
    items.forEach((item, idx) => {
      if (idx === this.categoryPickerSelectedIndex) {
        item.classList.add("ring-2", "ring-lime-500", "bg-lime-50");
        item.scrollIntoView({ block: "nearest", behavior: "smooth" });
      } else {
        item.classList.remove("ring-2", "ring-lime-500", "bg-lime-50");
      }
    });
  },

  selectCategoryFromPicker(subId, forceSaveRule = false) {
    const target = this.activeCategoryPickerTarget;
    const ruleCheck = document.getElementById("cat-picker-save-rule-check");
    const ruleInput = document.getElementById("cat-picker-rule-keyword");
    const shouldSaveRule = Boolean(forceSaveRule || (ruleCheck && ruleCheck.checked));
    const ruleKw = (ruleInput && ruleInput.value || "").trim().toUpperCase();
    const primaryItem = this.getPrimaryItemForPickerTarget(target);

    this.closeCategoryPicker();
    if (!target || !subId) return;

    if (target.txId) {
      this.recategorizeTransaction(target.txId, subId);
    } else if (target.isBulk) {
      this.recategorizeSelectedTransactions(subId);
    } else if (target.stagedIdx !== undefined) {
      this.updateStagedItem(target.stagedIdx, "subcategoryId", subId);
      this.renderImportTab(this.state.settings.activeMonth);
    } else if (target.installmentTxIds) {
      this.recategorizeInstallmentSeries(target.installmentTxIds, subId);
    } else if (target.isStagedBulk) {
      this.recategorizeSelectedStagedImports(subId);
    }

    if (shouldSaveRule && ruleKw) {
      this.applyInstantRuleForSubcategory(subId, ruleKw, primaryItem);
    } else if (ruleKw && ruleKw.length >= 2) {
      const sub = this.getSubcategory(subId);
      const alreadyHasKw = sub && Array.isArray(sub.keywords) && sub.keywords.includes(ruleKw);
      if (sub && !alreadyHasKw) {
        const shortKw = ruleKw.length > 20 ? ruleKw.slice(0, 20) + "…" : ruleKw;
        this.showToast(
          `💡 Quer criar regra para "${shortKw}" em "${sub.name}"?`,
          "info",
          {
            label: `+ Criar regra`,
            onClick: () => this.applyInstantRuleForSubcategory(subId, ruleKw, primaryItem)
          }
        );
      }
    }
  },

  renderCategoryPickerList(query = "") {
    const container = document.getElementById("cat-picker-list");
    if (!container) return;

    const target = this.activeCategoryPickerTarget || {};
    let currentSubId = null;
    if (target.txId) {
      const tx = this.state.transactions.find(t => t.id === target.txId);
      if (tx) currentSubId = tx.subcategoryId;
    } else if (target.stagedIdx !== undefined && this.stagedImports && this.stagedImports[target.stagedIdx]) {
      currentSubId = this.stagedImports[target.stagedIdx].subcategoryId;
    }

    const cleanQuery = (query || "").trim().toLowerCase();

    if (cleanQuery) {
      // Busca plana filtrada
      const matches = [];
      (this.state.subcategories || []).forEach(sub => {
        const cat = this.state.categories.find(c => c.id === sub.categoryId);
        const nameMatch = (sub.name || "").toLowerCase().includes(cleanQuery);
        const catMatch = (cat && cat.name ? cat.name.toLowerCase().includes(cleanQuery) : false);
        const matchedKw = (sub.keywords || []).find(k => k.toLowerCase().includes(cleanQuery));

        if (nameMatch || catMatch || matchedKw) {
          matches.push({
            sub,
            cat,
            nameMatch,
            catMatch,
            matchedKeyword: matchedKw
          });
        }
      });

      if (matches.length === 0) {
        container.innerHTML = `
          <div class="py-8 text-center text-xs text-stone-400 space-y-1.5">
            <div>Nenhuma categoria ou regra encontrada para "<strong>${this.escapeHTML(cleanQuery)}</strong>".</div>
            <div class="text-[11px] text-stone-400">Tente buscar por palavras como Uber, Mercado, Farmácia...</div>
          </div>
        `;
        return;
      }

      container.innerHTML = matches.map((m, idx) => {
        const sub = m.sub;
        const cat = m.cat;
        const isCurrent = sub.id === currentSubId;
        const isSelected = idx === this.categoryPickerSelectedIndex;
        return `
          <button
            type="button"
            data-picker-item="true"
            data-sub-id="${sub.id}"
            onclick="App.selectCategoryFromPicker('${sub.id}')"
            class="w-full text-left px-3 py-2.5 rounded-xl border transition flex items-center justify-between gap-2 group cursor-pointer ${
              isSelected ? "ring-2 ring-lime-500 bg-lime-50" : ""
            } ${
              isCurrent ? "bg-lime-50/80 border-lime-300 font-bold" : "bg-white border-stone-200/70 hover:border-lime-400 hover:bg-lime-50/50"
            }"
          >
            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-2 flex-wrap">
                <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${cat ? cat.color : '#84cc16'}"></span>
                <span class="text-xs text-stone-900 font-bold group-hover:text-lime-900 truncate">${this.escapeHTML(sub.name)}</span>
                <span class="text-[11px] text-stone-400 truncate">em ${this.escapeHTML(cat ? cat.name : "Geral")}</span>
                ${isCurrent ? `<span class="px-1.5 py-0.2 rounded bg-lime-200 text-lime-900 text-[10px] font-extrabold shrink-0">✓ Atual</span>` : ""}
              </div>
              ${
                m.matchedKeyword
                  ? `<div class="text-[10px] text-lime-700 font-medium truncate mt-0.5">🏷️ Regra encontrada: "${this.escapeHTML(m.matchedKeyword)}"</div>`
                  : (sub.keywords && sub.keywords.length > 0 ? `<div class="text-[10px] text-stone-400 truncate mt-0.5">Regras: ${this.escapeHTML(sub.keywords.slice(0, 3).join(", "))}</div>` : "")
              }
            </div>
            <div class="shrink-0 flex items-center gap-1.5">
              ${this.getOwnershipBadge(sub.defaultOwnership)}
              <span
                role="button"
                tabindex="-1"
                onclick="event.stopPropagation(); App.selectCategoryFromPicker('${sub.id}', true)"
                class="px-1.5 py-0.5 rounded-md bg-stone-100 hover:bg-lime-700 text-stone-600 hover:text-white text-[10px] font-bold transition shrink-0"
                title="Trocar para esta categoria e já salvar a regra automática acima"
              >
                +Regra
              </span>
            </div>
          </button>
        `;
      }).join("");

    } else {
      // Lista completa agrupada por Categoria Macro
      let globalIdx = 0;
      const groupsHTML = (this.state.categories || []).map(cat => {
        const subs = (this.state.subcategories || []).filter(s => s.categoryId === cat.id);
        if (subs.length === 0) return "";

        const subsHTML = subs.map(sub => {
          const isCurrent = sub.id === currentSubId;
          const isSelected = globalIdx === this.categoryPickerSelectedIndex;
          globalIdx++;
          return `
            <button
              type="button"
              data-picker-item="true"
              data-sub-id="${sub.id}"
              onclick="App.selectCategoryFromPicker('${sub.id}')"
              class="w-full text-left px-3 py-2 rounded-xl border transition flex items-center justify-between gap-2 group cursor-pointer ${
                isSelected ? "ring-2 ring-lime-500 bg-lime-50" : ""
              } ${
                isCurrent ? "bg-lime-50/80 border-lime-300 font-bold" : "bg-white border-transparent hover:border-lime-300 hover:bg-lime-50/50"
              }"
            >
              <div class="min-w-0 flex-1">
                <div class="flex items-center gap-2">
                  <span class="text-xs text-stone-800 font-semibold group-hover:text-lime-900 truncate">${this.escapeHTML(sub.name)}</span>
                  ${isCurrent ? `<span class="px-1.5 py-0.2 rounded bg-lime-200 text-lime-900 text-[10px] font-extrabold shrink-0">✓ Atual</span>` : ""}
                </div>
                ${sub.keywords && sub.keywords.length > 0 ? `<div class="text-[10px] text-stone-400 truncate mt-0.5">Regras: ${this.escapeHTML(sub.keywords.slice(0, 3).join(", "))}${sub.keywords.length > 3 ? "..." : ""}</div>` : ""}
              </div>
              <div class="shrink-0 flex items-center gap-1.5">
                ${this.getOwnershipBadge(sub.defaultOwnership)}
                <span
                  role="button"
                  tabindex="-1"
                  onclick="event.stopPropagation(); App.selectCategoryFromPicker('${sub.id}', true)"
                  class="px-1.5 py-0.5 rounded-md bg-stone-100 hover:bg-lime-700 text-stone-600 hover:text-white text-[10px] font-bold transition shrink-0"
                  title="Trocar para esta categoria e já salvar a regra automática acima"
                >
                  +Regra
                </span>
              </div>
            </button>
          `;
        }).join("");

        return `
          <div class="pt-2 first:pt-0">
            <div class="px-2 py-1 text-[11px] font-bold text-stone-500 uppercase tracking-wider flex items-center gap-1.5">
              <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${cat.color || '#84cc16'}"></span>
              <span class="truncate">${this.escapeHTML(cat.name)}</span>
              <span class="text-[10px] text-stone-400 font-normal">(${cat.type === "INCOME" ? "Receita" : "Despesa"})</span>
            </div>
            <div class="space-y-1 mt-1">
              ${subsHTML}
            </div>
          </div>
        `;
      }).join("");

      container.innerHTML = groupsHTML;
    }
  },

  toggleSubcategoryDefaultOwnership(subId) {
    const sub = this.state.subcategories.find(s => s.id === subId);
    if (!sub) return;
    sub.defaultOwnership = this.getNextOwnership(sub.defaultOwnership || "COLLECTIVE");
    this.saveState(true);
    this.renderAll();
    const label = this.getOwnershipLabel(sub.defaultOwnership);
    this.showToast(`🫒 Padrão de "${sub.name}" alterado para ${label}!`, "info");
  },

  addKeywordPrompt(subId) {
    const sub = this.state.subcategories.find(s => s.id === subId);
    if (!sub) return;
    const kw = prompt(`Digite uma palavra-chave para classificar automaticamente em "${sub.name}" (Ex: ZONA SUL, DROGASIL, UBER):`);
    if (!kw || !kw.trim()) return;
    if (!sub.keywords) sub.keywords = [];
    sub.keywords.push(kw.trim().toUpperCase());
    this.saveState(true);
    this.renderCategoriesTab();
    this.showToast(`🫒 Regra "${kw.toUpperCase()}" adicionada em ${sub.name}!`, "success");
  },

  handleNewSubcategory(e) {
    e.preventDefault();
    const categoryId = document.getElementById("new-sub-category-id").value;
    const name = document.getElementById("new-sub-name").value.trim();
    const defaultMeta = parseFloat(document.getElementById("new-sub-meta").value) || 0;
    const defaultOwnership = document.getElementById("new-sub-ownership").value;
    const rawKeywords = document.getElementById("new-sub-keywords").value;

    if (!name) return;
    const keywords = rawKeywords
      .split(",")
      .map(k => k.trim().toUpperCase())
      .filter(Boolean);

    const defaultAcc = this.state.accounts.find(a => a.type === "CREDIT_CARD") || this.state.accounts[0] || { id: "cc_bruno" };
    const newSubId = "sub_" + Date.now();
    this.state.subcategories.push({
      id: newSubId,
      categoryId,
      name,
      defaultOwnership,
      defaultAccountId: defaultAcc.id,
      defaultMeta,
      isFixed: false,
      keywords
    });

    if (defaultMeta > 0) {
      this.state.projections.push({
        id: "proj_" + Date.now(),
        monthYear: this.state.settings.activeMonth,
        subcategoryId: newSubId,
        title: name,
        plannedAmount: defaultMeta,
        accountId: defaultAcc.id,
        ownership: defaultOwnership,
        isFixed: false,
        dueDay: 10
      });
    }

    document.getElementById("new-sub-name").value = "";
    document.getElementById("new-sub-meta").value = "";
    document.getElementById("new-sub-keywords").value = "";

    this.saveState(true);
    this.renderAll();
    this.showToast(`🫒 Subcategoria "${name}" criada!`, "success");
  },

  // ==========================================================================
  // ABA 7: NUVEM SUPABASE
  // ==========================================================================
  renderCloudTab() {
    if (!window.SupabaseSync) return;
    const cfg = window.SupabaseSync.getConfig();
    const urlInput = document.getElementById("supabase-url-input");
    const keyInput = document.getElementById("supabase-key-input");
    if (urlInput && !urlInput.value) urlInput.value = cfg.url || "";
    if (keyInput && !keyInput.value) keyInput.value = cfg.anonKey || "";
  },

  async saveSupabaseCredentials(e) {
    e.preventDefault();
    const url = document.getElementById("supabase-url-input").value.trim();
    const key = document.getElementById("supabase-key-input").value.trim();

    if (!url || !key) {
      this.showToast("Informe a Project URL e a Key do Supabase.", "error");
      return;
    }

    const ok = window.SupabaseSync.saveConfig(url, key, true);
    this.updateCloudBadge(ok);

    if (ok) {
      this.initSupabase();
      this.showToast("🫒 Conectado ao Supabase!", "info");
      await this.syncNowWithSupabase();
    }
  },

  async syncNowWithSupabase() {
    try {
      await window.SupabaseSync.pushState(this.state, this.loggedUser);
      this.showToast("🫒 Sincronizado com o Supabase!", "success");
    } catch (err) {
      this.showToast(err.message, "error");
    }
  },

  async pullFromSupabase() {
    try {
      const remote = await window.SupabaseSync.pullState();
      if (remote) {
        const upgraded = this.upgradeStateToLatest(remote);
        this.state = remote;
        this.saveState(upgraded);
        this.renderAll();
        this.showToast("🫒 Dados atualizados da nuvem!", "success");
      } else {
        this.showToast("Nenhum dado encontrado na nuvem.", "info");
      }
    } catch (err) {
      this.showToast(err.message, "error");
    }
  },

  exportBackupJSON() {
    const blob = new Blob([JSON.stringify(this.state, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `olifinancas_backup_${this.state.settings.activeMonth}.json`;
    a.click();
    URL.revokeObjectURL(url);
  },

  bindGlobalEvents() {
    // Evita que o navegador abra o arquivo caso seja solto fora da dropzone
    window.addEventListener("dragover", (e) => e.preventDefault());
    window.addEventListener("drop", (e) => e.preventDefault());

    this.initPullToRefresh();
    this.initMonthSwipeNavigation();
    this.initTabSwipeNavigation();

    const searchInput = document.getElementById("tx-filter-search");
    if (searchInput) {
      searchInput.addEventListener("input", (e) => {
        this.txFilter.search = e.target.value;
        this.renderTransactionsTab(this.state.settings.activeMonth);
      });
    }

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        this.closeImportCategoriesModal();
        this.closeCategoryPicker();
        this.closeTxNoteModal();
        this.closeBillsConfigModal();
        return;
      }

      const tag = (e.target && e.target.tagName) ? e.target.tagName.toUpperCase() : "";
      const isTyping = (tag === "INPUT" && e.target.type !== "checkbox") || tag === "TEXTAREA" || (e.target && e.target.isContentEditable);

      // Atalho Global Ctrl+Z / Cmd+Z para Desfazer
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "z") {
        if (!isTyping) {
          e.preventDefault();
          this.undoLastAction();
        }
        return;
      }

      // Tecla Delete quando há itens selecionados
      if (e.key === "Delete" && !isTyping && this.selectedTxIds.length > 0) {
        e.preventDefault();
        this.deleteSelectedTransactions();
      }
    });
  },

  initPullToRefresh() {
    if (this._ptrBound) return;
    this._ptrBound = true;

    const indicator = document.getElementById("pull-to-refresh-indicator");
    const iconEl = document.getElementById("pull-to-refresh-icon");
    const labelEl = document.getElementById("pull-to-refresh-label");
    if (!indicator || !iconEl || !labelEl) return;

    const PULL_THRESHOLD = 68;
    const MAX_PULL = 112;
    let startX = 0;
    let startY = 0;
    let currentPull = 0;
    let tracking = false;
    let pulling = false;

    const isWindowAtTop = () => {
      const se = document.scrollingElement || document.documentElement;
      const sy = Math.max(window.scrollY || 0, se ? se.scrollTop : 0, document.body ? document.body.scrollTop : 0);
      return sy <= 1;
    };

    const hasScrolledAncestor = (target) => {
      let el = target && target.nodeType === 1 ? target : (target && target.parentElement);
      while (el && el !== document.body && el !== document.documentElement) {
        if (el.scrollTop > 2) return true;
        const style = window.getComputedStyle(el);
        const ovY = style ? style.overflowY : "";
        if ((ovY === "auto" || ovY === "scroll") && el.scrollHeight > el.clientHeight + 4 && el.scrollTop > 0) {
          return true;
        }
        el = el.parentElement;
      }
      return false;
    };

    const hasOpenBlockingOverlay = (target) => {
      const tag = target && target.tagName ? target.tagName.toUpperCase() : "";
      if (tag === "SELECT" || (tag === "INPUT" && target.type === "range")) return true;
      const openModal = Array.from(document.querySelectorAll("div.fixed[id^='modal-']")).some(
        el => !el.classList.contains("hidden")
      );
      if (openModal) return true;
      const picker = document.getElementById("category-search-picker") || document.getElementById("category-picker-popover");
      return Boolean(picker && !picker.classList.contains("hidden"));
    };

    const setIndicatorVisual = (y, opacity, text, rotateDeg = 0, spinning = false) => {
      indicator.style.transition = pulling ? "opacity 0.1s ease" : "transform 0.22s cubic-bezier(0.2, 0.8, 0.2, 1), opacity 0.2s ease";
      indicator.style.transform = `translate(-50%, ${y}px)`;
      indicator.style.opacity = String(opacity);
      labelEl.textContent = text;
      if (spinning) {
        iconEl.textContent = "↻";
        iconEl.style.transform = "";
        iconEl.classList.add("oli-ptr-spin");
      } else {
        iconEl.classList.remove("oli-ptr-spin");
        iconEl.textContent = "↓";
        iconEl.style.transform = `rotate(${rotateDeg}deg)`;
      }
    };

    window.addEventListener("touchstart", (e) => {
      if (this._isRefreshingPull) return;
      if (!e.touches || e.touches.length !== 1) return;
      if (!isWindowAtTop() || hasOpenBlockingOverlay(e.target) || hasScrolledAncestor(e.target)) {
        tracking = false;
        pulling = false;
        return;
      }
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      currentPull = 0;
      tracking = true;
      pulling = false;
    }, { passive: true });

    window.addEventListener("touchmove", (e) => {
      if (!tracking || this._isRefreshingPull || this._isHorizontalSwiping || !e.touches || e.touches.length !== 1) {
        if (this._isHorizontalSwiping) {
          tracking = false;
          pulling = false;
        }
        return;
      }
      const dx = Math.abs(e.touches[0].clientX - startX);
      const dy = e.touches[0].clientY - startY;

      if (!pulling) {
        // Se o usuário deslizar para cima (rolar página p/ baixo) ou na horizontal, libera 100% a rolagem nativa
        if (dy < -4 || dx > 12 || !isWindowAtTop()) {
          tracking = false;
          return;
        }
        if (dy < 18 || dy < dx * 1.8) {
          return;
        }
        pulling = true;
      }

      if (dy <= 0) {
        currentPull = 0;
        setIndicatorVisual(-72, 0, "Deslize para atualizar", 0, false);
        return;
      }

      if (e.cancelable) {
        e.preventDefault();
      }

      currentPull = Math.min(MAX_PULL, (dy - 12) * 0.48);
      const progress = Math.min(1, currentPull / PULL_THRESHOLD);
      const yPos = Math.round(-56 + currentPull);
      const ready = currentPull >= PULL_THRESHOLD;
      setIndicatorVisual(
        yPos,
        Math.min(1, 0.35 + progress * 0.65),
        ready ? "Solte para atualizar 🫒" : "Deslize para atualizar",
        ready ? 180 : Math.round(progress * 160),
        false
      );
    }, { passive: false });

    const finishGesture = async () => {
      if (!tracking && !pulling) return;
      const shouldRefresh = pulling && currentPull >= PULL_THRESHOLD && !this._isRefreshingPull;
      tracking = false;
      pulling = false;
      currentPull = 0;

      if (shouldRefresh) {
        await this.executePullToRefresh(setIndicatorVisual);
      } else if (!this._isRefreshingPull) {
        setIndicatorVisual(-72, 0, "Deslize para atualizar", 0, false);
      }
    };

    window.addEventListener("touchend", finishGesture, { passive: true });
    window.addEventListener("touchcancel", () => {
      tracking = false;
      pulling = false;
      currentPull = 0;
      if (!this._isRefreshingPull) {
        setIndicatorVisual(-72, 0, "Deslize para atualizar", 0, false);
      }
    }, { passive: true });
  },

  async executePullToRefresh(setIndicatorVisual) {
    this._isRefreshingPull = true;
    setIndicatorVisual(14, 1, "Atualizando dados e versão...", 0, true);

    let newVersionDetected = false;
    try {
      // 1. Puxa os dados mais recentes da nuvem Supabase
      if (window.SupabaseSync && window.SupabaseSync.isConfigured()) {
        const remoteState = await window.SupabaseSync.pullState();
        if (remoteState && Array.isArray(remoteState.transactions)) {
          const upgraded = this.upgradeStateToLatest(remoteState);
          this.state = remoteState;
          this.saveState(false, false);
          if (upgraded) {
            await window.SupabaseSync.pushState(this.state, this.loggedUser);
          }
          this.renderAll();
        }
      }

      // 2. Verifica se há nova versão publicada do app / Service Worker
      if ("serviceWorker" in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map(r => r.update().catch(() => {})));
      }

      const currentAppScript = document.querySelector('script[src*="js/app.js"]');
      const currentVerMatch = currentAppScript && currentAppScript.getAttribute("src")
        ? currentAppScript.getAttribute("src").match(/\?v=(\d+)/)
        : null;
      const currentVer = currentVerMatch ? currentVerMatch[1] : null;

      if (currentVer && (!this.stagedImports || this.stagedImports.length === 0)) {
        const htmlResp = await fetch(`./index.html?_ptr=${Date.now()}`, { cache: "no-store" }).catch(() => null);
        if (htmlResp && htmlResp.ok) {
          const htmlText = await htmlResp.text();
          const remoteVerMatch = htmlText.match(/js\/app\.js\?v=(\d+)/);
          if (remoteVerMatch && remoteVerMatch[1] !== currentVer) {
            newVersionDetected = true;
          }
        }
      }

      if (newVersionDetected) {
        setIndicatorVisual(14, 1, "Nova versão encontrada! Recarregando...", 0, true);
        if ("caches" in window) {
          const keys = await caches.keys().catch(() => []);
          await Promise.all(keys.filter(k => k !== "olifinancas-shared-files-v1").map(k => caches.delete(k)));
        }
        setTimeout(() => {
          if (window.AndroidBridge && typeof window.AndroidBridge.reloadFresh === "function") {
            window.AndroidBridge.reloadFresh();
          } else {
            window.location.replace(window.location.pathname + "?_v=" + Date.now());
          }
        }, 200);
        return;
      }

      this.showToast("🫒 Tudo atualizado!", "success");
    } catch (err) {
      console.warn("Aviso no pull-to-refresh:", err);
      this.showToast("Não foi possível conectar à nuvem agora (exibindo dados locais).", "info");
    } finally {
      if (!newVersionDetected) {
        setTimeout(() => {
          this._isRefreshingPull = false;
          setIndicatorVisual(-72, 0, "Deslize para atualizar", 0, false);
        }, 250);
      }
    }
  },

  async forceRefreshApp() {
    const indicator = document.getElementById("pull-to-refresh-indicator");
    const iconEl = document.getElementById("pull-to-refresh-icon");
    const labelEl = document.getElementById("pull-to-refresh-label");
    const setVisual = (y, opacity, text, rotateDeg = 0, spinning = false) => {
      if (!indicator || !iconEl || !labelEl) return;
      indicator.style.transition = "transform 0.2s ease, opacity 0.2s ease";
      indicator.style.transform = `translate(-50%, ${y}px)`;
      indicator.style.opacity = String(opacity);
      labelEl.textContent = text;
      iconEl.textContent = spinning ? "↻" : "↓";
      iconEl.classList.toggle("oli-ptr-spin", Boolean(spinning));
    };
    await this.executePullToRefresh(setVisual);
  },

  initMonthSwipeNavigation() {
    if (this._monthSwipeBound) return;
    const bar = document.getElementById("month-selector-bar");
    if (!bar) return;
    this._monthSwipeBound = true;

    let startX = 0;
    let startY = 0;
    let lastX = 0;
    let lastY = 0;
    let startTime = 0;
    let tracking = false;
    let lockedAxis = null; // 'H' | 'V' | null
    let rafId = 0;
    let pendingOffset = 0;
    let springTimer = null;

    const getTrack = () => document.getElementById("month-selector-track");

    const cancelRaf = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const clearBarHighlight = () => {
      bar.classList.remove("bg-lime-50/80", "border-lime-400");
    };

    const resetTrackImmediate = () => {
      cancelRaf();
      clearTimeout(springTimer);
      const track = getTrack();
      if (track) {
        track.style.transition = "";
        track.style.transform = "";
        track.style.opacity = "";
        track.style.willChange = "";
      }
    };

    const springBackTrack = () => {
      cancelRaf();
      clearTimeout(springTimer);
      const track = getTrack();
      if (!track) return;
      track.style.transition = "transform 0.18s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.18s ease";
      track.style.transform = "translate3d(0, 0, 0)";
      track.style.opacity = "1";
      springTimer = setTimeout(() => {
        track.style.transition = "";
        track.style.transform = "";
        track.style.opacity = "";
        track.style.willChange = "";
      }, 190);
    };

    bar.addEventListener("touchstart", (e) => {
      if (!e.touches || e.touches.length !== 1 || this._isRefreshingPull) {
        tracking = false;
        lockedAxis = null;
        return;
      }
      resetTrackImmediate();
      const touch = e.touches[0];
      startX = touch.clientX;
      startY = touch.clientY;
      lastX = startX;
      lastY = startY;
      startTime = Date.now();
      lockedAxis = null;
      tracking = true;
    }, { passive: true });

    bar.addEventListener("touchmove", (e) => {
      if (!tracking || !e.touches || e.touches.length !== 1) return;
      const touch = e.touches[0];
      lastX = touch.clientX;
      lastY = touch.clientY;
      const dx = lastX - startX;
      const dy = lastY - startY;
      const absX = Math.abs(dx);
      const absY = Math.abs(dy);

      if (!lockedAxis) {
        if (absX < 6 && absY < 8) return;
        if (absX >= 6 && absX > absY * 1.05) {
          lockedAxis = "H";
          this._isHorizontalSwiping = true;
          bar.classList.add("bg-lime-50/80", "border-lime-400");
          const track = getTrack();
          if (track) {
            track.classList.remove("oli-month-slide-next", "oli-month-slide-prev");
            track.style.willChange = "transform, opacity";
            track.style.transition = "none";
          }
        } else if (absY >= 8 && absY >= absX) {
          lockedAxis = "V";
          tracking = false;
          this._isHorizontalSwiping = false;
          return;
        } else {
          return;
        }
      }

      if (lockedAxis === "H") {
        if (e.cancelable) {
          e.preventDefault();
        }
        pendingOffset = Math.max(-78, Math.min(78, dx * 0.48));
        if (!rafId) {
          rafId = window.requestAnimationFrame(() => {
            rafId = 0;
            const track = getTrack();
            if (!track) return;
            const fade = Math.max(0.45, 1 - Math.abs(pendingOffset) / 145);
            track.style.transform = `translate3d(${pendingOffset.toFixed(1)}px, 0, 0)`;
            track.style.opacity = String(fade);
          });
        }
      }
    }, { passive: false });

    const finishMonthSwipe = (endX, endY) => {
      clearBarHighlight();
      this._isHorizontalSwiping = false;
      if (!tracking) {
        resetTrackImmediate();
        return;
      }
      const wasHorizontal = lockedAxis === "H";
      tracking = false;
      lockedAxis = null;
      cancelRaf();

      if (!wasHorizontal) {
        resetTrackImmediate();
        return;
      }

      const dx = endX - startX;
      const dy = endY - startY;
      const absX = Math.abs(dx);
      const absY = Math.abs(dy);
      const elapsed = Math.max(1, Date.now() - startTime);
      const velocity = absX / elapsed;

      if (absX > absY && (absX >= 28 || (absX >= 16 && elapsed <= 300 && velocity >= 0.16))) {
        this._suppressMonthClickUntil = Date.now() + 340;
        // Deslizar para a esquerda (dx < 0) -> próximo mês (+1); para a direita (dx > 0) -> mês anterior (-1)
        this.changeMonth(dx < 0 ? 1 : -1, { viaSwipe: true });
      } else {
        springBackTrack();
      }
    };

    bar.addEventListener("touchend", (e) => {
      const t = (e.changedTouches && e.changedTouches[0]) ? e.changedTouches[0] : { clientX: lastX, clientY: lastY };
      finishMonthSwipe(t.clientX, t.clientY);
    }, { passive: true });

    bar.addEventListener("touchcancel", () => {
      clearBarHighlight();
      this._isHorizontalSwiping = false;
      tracking = false;
      lockedAxis = null;
      springBackTrack();
    }, { passive: true });
  },

  initTabSwipeNavigation() {
    if (this._tabSwipeBound) return;
    this._tabSwipeBound = true;

    let startX = 0;
    let startY = 0;
    let lastX = 0;
    let lastY = 0;
    let startTime = 0;
    let tracking = false;
    let lockedAxis = null; // 'H' | 'V' | null
    let startTarget = null;
    let draggedSection = null;
    let activeTabIdx = -1;
    let orderedTabsCount = 0;
    let isCloudTab = false;
    let rafId = 0;
    let pendingOffset = 0;
    let springTimer = null;

    const cancelRaf = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const resetSectionImmediate = (sec = draggedSection) => {
      cancelRaf();
      clearTimeout(springTimer);
      if (sec) {
        sec.style.transition = "";
        sec.style.transform = "";
        sec.style.opacity = "";
        sec.style.willChange = "";
      }
      if (sec === draggedSection) {
        draggedSection = null;
      }
    };

    const springBackSection = () => {
      cancelRaf();
      clearTimeout(springTimer);
      const sec = draggedSection;
      draggedSection = null;
      if (!sec) return;
      sec.style.transition = "transform 0.2s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.2s ease";
      sec.style.transform = "translate3d(0, 0, 0)";
      sec.style.opacity = "1";
      springTimer = setTimeout(() => {
        sec.style.transition = "";
        sec.style.transform = "";
        sec.style.opacity = "";
        sec.style.willChange = "";
      }, 210);
    };

    const isOverlayOrFormBlocking = (target) => {
      if (this._isRefreshingPull) return true;
      const openModal = Array.from(document.querySelectorAll("div.fixed[id^='modal-']")).some(
        el => !el.classList.contains("hidden")
      );
      if (openModal) return true;
      const searchPicker = document.getElementById("category-search-picker");
      if (searchPicker && !searchPicker.classList.contains("hidden")) return true;
      const picker = document.getElementById("category-picker-popover");
      if (picker && !picker.classList.contains("hidden")) return true;
      if (!target || typeof target.closest !== "function") return false;
      if (target.closest("input[type='range'], [contenteditable='true'], [data-no-swipe]")) {
        return true;
      }
      const focusedInput = target.closest("input, textarea");
      if (focusedInput && document.activeElement === focusedInput) {
        return true;
      }
      return false;
    };

    const canScrollAncestorHorizontally = (target, dx) => {
      if (!target || typeof target.closest !== "function") return false;
      // Cede rolagem horizontal apenas em tabelas técnicas largas explícitas (prévia de importação e tabela SAC 420 linhas)
      if (!target.closest("#import-staging-area, #installments-financing-container")) {
        return false;
      }
      let el = target.nodeType === 1 ? target : target.parentElement;
      while (el && el !== document.body && el !== document.documentElement) {
        const style = window.getComputedStyle(el);
        const overflowX = style ? style.overflowX : "";
        if ((overflowX === "auto" || overflowX === "scroll") && el.scrollWidth > el.clientWidth + 12) {
          if (dx < 0 && el.scrollLeft + el.clientWidth < el.scrollWidth - 8) return true;
          if (dx > 0 && el.scrollLeft > 8) return true;
        }
        el = el.parentElement;
      }
      return false;
    };

    window.addEventListener("touchstart", (e) => {
      if (draggedSection) {
        resetSectionImmediate(draggedSection);
      }
      this._isHorizontalSwiping = false;
      if (!e.touches || e.touches.length !== 1) {
        tracking = false;
        lockedAxis = null;
        return;
      }
      if (isOverlayOrFormBlocking(e.target)) {
        tracking = false;
        lockedAxis = null;
        return;
      }
      const touch = e.touches[0];
      startX = touch.clientX;
      startY = touch.clientY;
      lastX = startX;
      lastY = startY;
      startTime = Date.now();
      startTarget = e.target;
      lockedAxis = null;
      tracking = true;
    }, { capture: true, passive: true });

    window.addEventListener("touchmove", (e) => {
      if (!tracking || !e.touches || e.touches.length !== 1) return;
      if (this._isRefreshingPull) {
        resetSectionImmediate();
        this._isHorizontalSwiping = false;
        tracking = false;
        lockedAxis = null;
        return;
      }

      const touch = e.touches[0];
      lastX = touch.clientX;
      lastY = touch.clientY;
      const dx = lastX - startX;
      const dy = lastY - startY;
      const absX = Math.abs(dx);
      const absY = Math.abs(dy);

      if (!lockedAxis) {
        if (absX < 6 && absY < 8) return;

        if (absX >= 6 && absX > absY * 1.1) {
          if (canScrollAncestorHorizontally(startTarget, dx)) {
            lockedAxis = "V";
            tracking = false;
            this._isHorizontalSwiping = false;
            return;
          }
          lockedAxis = "H";
          this._isHorizontalSwiping = true;
          const tabs = this.getOrderedTabs();
          orderedTabsCount = tabs.length;
          activeTabIdx = tabs.indexOf(this.currentTab);
          isCloudTab = this.currentTab === "cloud";
          draggedSection = document.getElementById(`tab-${this.currentTab}`);
          if (draggedSection) {
            draggedSection.classList.remove("oli-tab-slide-next", "oli-tab-slide-prev");
            draggedSection.style.willChange = "transform, opacity";
            draggedSection.style.transition = "none";
          }
        } else if (absY >= 8 && absY >= absX) {
          lockedAxis = "V";
          tracking = false;
          this._isHorizontalSwiping = false;
          return;
        } else {
          return;
        }
      }

      if (lockedAxis === "H") {
        if (e.cancelable) {
          e.preventDefault();
        }
        if (draggedSection) {
          const atEdge = isCloudTab
            ? dx < 0
            : ((activeTabIdx === 0 && dx > 0) || (activeTabIdx === orderedTabsCount - 1 && dx < 0));
          const factor = atEdge ? 0.12 : 0.42;
          pendingOffset = Math.max(-108, Math.min(108, dx * factor));
          if (!rafId) {
            rafId = window.requestAnimationFrame(() => {
              rafId = 0;
              if (!draggedSection) return;
              const fade = Math.max(0.84, 1 - Math.abs(pendingOffset) / 480);
              draggedSection.style.transform = `translate3d(${pendingOffset.toFixed(1)}px, 0, 0)`;
              draggedSection.style.opacity = String(fade);
            });
          }
        }
      }
    }, { capture: true, passive: false });

    const finishSwipe = (endX, endY) => {
      this._isHorizontalSwiping = false;
      if (!tracking) {
        resetSectionImmediate();
        return;
      }
      const wasHorizontal = lockedAxis === "H";
      tracking = false;
      lockedAxis = null;
      cancelRaf();

      if (!wasHorizontal) {
        resetSectionImmediate();
        return;
      }
      if (isOverlayOrFormBlocking(startTarget)) {
        springBackSection();
        return;
      }

      const dx = endX - startX;
      const dy = endY - startY;
      const absX = Math.abs(dx);
      const absY = Math.abs(dy);
      const elapsed = Math.max(1, Date.now() - startTime);
      const velocity = absX / elapsed; // px/ms

      if (absX > absY && (absX >= 36 || (absX >= 20 && elapsed <= 320 && velocity >= 0.18))) {
        const secToClear = draggedSection;
        // Deslizar o dedo para a esquerda (dx < 0) avança p/ próximo painel; para a direita (dx > 0) volta
        const switched = this.switchToAdjacentTab(dx < 0 ? 1 : -1, { fromSwipe: true });
        if (switched) {
          draggedSection = null;
          if (secToClear) {
            secToClear.style.transition = "";
            secToClear.style.transform = "";
            secToClear.style.opacity = "";
            secToClear.style.willChange = "";
          }
          return;
        }
      }
      springBackSection();
    };

    window.addEventListener("touchend", (e) => {
      const t = (e.changedTouches && e.changedTouches[0]) ? e.changedTouches[0] : { clientX: lastX, clientY: lastY };
      finishSwipe(t.clientX, t.clientY);
    }, { capture: true, passive: true });

    window.addEventListener("touchcancel", () => {
      this._isHorizontalSwiping = false;
      if (tracking && lockedAxis === "H" && Math.abs(lastX - startX) >= 36) {
        finishSwipe(lastX, lastY);
        return;
      }
      tracking = false;
      lockedAxis = null;
      springBackSection();
    }, { capture: true, passive: true });
  },

  showToast(message, type = "info", action = null) {
    const container = document.getElementById("toast-container");
    if (!container) return;

    const colors = {
      success: "bg-lime-800 border-lime-900 text-white",
      error: "bg-rose-700 border-rose-800 text-white",
      info: "bg-stone-800 border-stone-900 text-white"
    };

    const toast = document.createElement("div");
    toast.className = `px-4 py-3 rounded-xl border shadow-lg text-xs font-bold flex items-center justify-between gap-2.5 transition-all duration-300 ${colors[type] || colors.info}`;

    const textSpan = document.createElement("span");
    textSpan.textContent = message;
    toast.appendChild(textSpan);

    if (action && action.label && typeof action.onClick === "function") {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "px-2.5 py-1 rounded-lg bg-lime-400 hover:bg-lime-300 text-stone-950 text-[11px] font-extrabold shrink-0 cursor-pointer transition shadow-2xs";
      btn.textContent = action.label;
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        toast.remove();
        action.onClick();
      });
      toast.appendChild(btn);
    }

    container.appendChild(toast);

    const duration = action ? 6000 : 3500;
    setTimeout(() => {
      if (!toast.parentNode) return;
      toast.classList.add("opacity-0", "translate-y-2");
      setTimeout(() => toast.remove(), 300);
    }, duration);
  }
};

document.addEventListener("DOMContentLoaded", () => {
  window.App.init();
});
