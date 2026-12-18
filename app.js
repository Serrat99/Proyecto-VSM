/**
 * Toyota Value Stream Map (VSM) - Antigravity Engine
 * Automatic Gemba Walk Speech Assistant & Lean Analytics Engine
 */

document.addEventListener('DOMContentLoaded', () => {
  // ==========================================
  // 1. APPLICATION STATE
  // ==========================================
  const appState = {
    supplierLeadTime: 3.0, // days
    customerDemand: 1000,  // units/day
    workHours: 8.0,        // hours/shift
    numShifts: 2,          // shifts/day
    breakTime: 30,         // min/shift
    macroprocesses: [],
    zoomFactor: 1.0,
    gembaActive: false,
    gembaPaused: false,
    silenceTimer: null,
    silenceInterval: null,
    silenceRemainingMs: 2000,
    audioContext: null,
    analyser: null,
    micStream: null,
    micTesting: false,
    speechRecognition: null,
    azureSynthesizer: null,
    excelImportData: null,
    currentEditStep: null,
    universalWorkbook: null,
    universalRawCSV: null,
    universalFileName: '',
    universalSheetNames: [],
    universalActiveSheet: '',
    universalHeaderRowIdx: 0,
    universalHeaders: [],
    universalRows: [],
    universalCurrentMapping: {},
    universalMatchMeta: {},
    universalPendingImport: null,
    standardTimesDatabase: [],
    autoSyncStdTimes: true,
    pendingApplyStdTimesAfterLoad: false
  };

  // Default Toyota Demo Macroprocesses & Steps
  const DEMO_MACROPROCESSES = [
    {
      name: "1. Ensamble SMT",
      collapsed: false,
      steps: [
        {
          id: "P001",
          name: "Impresión de Pasta",
          cycleTime: 35,
          hc: 1,
          uph: 100,
          yield: 99.8,
          uptime: 98,
          downtime: 2,
          taktImage: null,
          wip: 150,
          scrap: 0.2,
          leadTime: null,
          opportunity: "Inspección de espesor manual",
          isInspection: false,
          vaType: "VA"
        },
        {
          id: "P002",
          name: "Colocación SMT (Pick & Place)",
          cycleTime: 42,
          hc: 1,
          uph: 85,
          yield: 99.5,
          uptime: 95,
          downtime: 5,
          taktImage: null,
          wip: 200,
          scrap: 0.5,
          leadTime: null,
          opportunity: "Boquillas desalineadas",
          isInspection: false,
          vaType: "VA"
        },
        {
          id: "P003",
          name: "Horno Reflow",
          cycleTime: 50,
          hc: 1,
          uph: 72,
          yield: 99.0,
          uptime: 99,
          downtime: 1,
          taktImage: null,
          wip: 300,
          scrap: 1.0,
          leadTime: null,
          opportunity: "Perfil térmico inestable",
          isInspection: false,
          vaType: "VA"
        }
      ]
    },
    {
      name: "2. Inspección & Prueba",
      collapsed: false,
      steps: [
        {
          id: "P004",
          name: "AOI Inspección",
          cycleTime: 30,
          hc: 1,
          uph: 120,
          yield: 98.2,
          uptime: 96,
          downtime: 4,
          taktImage: null,
          wip: 80,
          scrap: 1.8,
          leadTime: null,
          opportunity: "Falsos rechazos por sombra en componentes pequeños",
          isInspection: true,
          vaType: "NVA"
        },
        {
          id: "P005",
          name: "Prueba Funcional ICT",
          cycleTime: 60,
          hc: 2,
          uph: 60,
          yield: 97.5,
          uptime: 92,
          downtime: 8,
          taktImage: null,
          wip: 120,
          scrap: 2.5,
          leadTime: null,
          opportunity: "Cuello de botella en agujas de prueba",
          isInspection: false,
          vaType: "VA"
        }
      ]
    },
    {
      name: "3. Empaque & Envío",
      collapsed: false,
      steps: [
        {
          id: "P006",
          name: "Ensamble Final y Empaque",
          cycleTime: 40,
          hc: 2,
          uph: 90,
          yield: 99.9,
          uptime: 99,
          downtime: 1,
          taktImage: null,
          wip: 50,
          scrap: 0.1,
          leadTime: null,
          opportunity: "Etiquetado manual lento",
          isInspection: false,
          vaType: "VA"
        }
      ]
    }
  ];

  // Initialize Lucide Icons
  if (window.lucide) {
    window.lucide.createIcons();
  }

  // Deep clone demo dataset into state
  appState.macroprocesses = JSON.parse(JSON.stringify(DEMO_MACROPROCESSES));

  // ==========================================
  // 2. HELPER FUNCTIONS & CALCULATIONS
  // ==========================================

  // Utility to round and format numbers to max 2 decimals
  function formatNum(val, decimals = 2) {
    if (val === null || val === undefined || val === '' || isNaN(val)) return '0';
    const num = Number(val);
    const factor = Math.pow(10, decimals);
    const rounded = Math.round((num + Number.EPSILON) * factor) / factor;
    return rounded.toString();
  }

  // Helper to get effective Lead Time (in days) for a step
  function getStepLeadTimeDays(step) {
    if (!step) return 0;
    if (step.leadTime !== null && step.leadTime !== undefined && step.leadTime !== '' && !isNaN(Number(step.leadTime)) && Number(step.leadTime) > 0) {
      return Number(step.leadTime);
    }
    const wipVal = Number(step.wip) || 0;
    const demand = Math.max(1, appState.customerDemand || 1000);
    return wipVal / demand;
  }

  // Helper to get effective Scrap (%) for a step
  function getStepScrap(step) {
    if (!step) return 0;
    if (step.scrap !== null && step.scrap !== undefined && step.scrap !== '' && !isNaN(Number(step.scrap))) {
      return Number(step.scrap);
    }
    const yVal = (step.yield !== undefined && !isNaN(Number(step.yield))) ? Number(step.yield) : 100;
    return Math.max(0, 100 - yVal);
  }

  // Helper to get effective Downtime (%) for a step
  function getStepDowntime(step) {
    if (!step) return 0;
    if (step.downtime !== null && step.downtime !== undefined && step.downtime !== '' && !isNaN(Number(step.downtime))) {
      return Number(step.downtime);
    }
    const upVal = (step.uptime !== undefined && step.uptime !== null && step.uptime !== '' && !isNaN(Number(step.uptime)))
      ? Number(step.uptime)
      : 100;
    return Math.max(0, 100 - upVal);
  }

  // Helper to get effective Takt Image (%) for a step
  function getStepTaktImage(step, taktTime) {
    if (step && step.taktImage !== null && step.taktImage !== undefined && step.taktImage !== '' && !isNaN(Number(step.taktImage))) {
      return Number(step.taktImage);
    }
    const ct = Number(step && step.cycleTime) || 0;
    return taktTime > 0 ? (ct / taktTime) * 100 : 0;
  }

  // Helper to get effective Daily Capacity (UPH al día) for a step (Req 3 & 5)
  function getStepDailyCapacity(step) {
    if (!step) return 0;
    if (step.dailyCapacity !== null && step.dailyCapacity !== undefined && step.dailyCapacity !== '' && !isNaN(Number(step.dailyCapacity)) && Number(step.dailyCapacity) > 0) {
      return Number(step.dailyCapacity);
    }
    const netWorkingHoursPerDay = getDailyWorkingSeconds() / 3600;
    const uphVal = (step.uph !== undefined && step.uph !== null && Number(step.uph) > 0)
      ? Number(step.uph)
      : (Number(step.cycleTime) > 0 ? 3600 / Number(step.cycleTime) : 0);
    return uphVal * netWorkingHoursPerDay;
  }

  // Helper to determine if a step is VA (Green) or NVA (Blue)
  function isStepNVA(step) {
    if (!step) return false;
    const rawType = step.vaType !== undefined && step.vaType !== null ? String(step.vaType).trim().toUpperCase() : '';
    if (rawType === 'NVA') return true;
    if (rawType === 'VA') return false;
    if (step.isInspection) return true;
    return false;
  }

  // Helper to normalize Process ID strictly (e.g. "p1", "1", "P001" -> "P001")
  function normalizeProcessId(rawId) {
    if (rawId === null || rawId === undefined) return '';
    const cleaned = String(rawId).trim().toUpperCase();
    if (!cleaned) return '';
    const pMatch = cleaned.match(/^P0*(\d+)$/i);
    if (pMatch) {
      const num = parseInt(pMatch[1], 10);
      if (!isNaN(num) && num >= 0) {
        return `P${num.toString().padStart(3, '0')}`;
      }
    }
    const numOnlyMatch = cleaned.match(/^0*(\d+)$/);
    if (numOnlyMatch) {
      const num = parseInt(numOnlyMatch[1], 10);
      if (!isNaN(num) && num >= 1) {
        return `P${num.toString().padStart(3, '0')}`;
      }
    }
    return cleaned;
  }

  // Generate unique process ID (P001, P002, etc.)
  function generateNextStepId() {
    let maxId = 0;
    appState.macroprocesses.forEach(macro => {
      macro.steps.forEach(step => {
        if (step.id && /^P\d+$/i.test(step.id)) {
          const num = parseInt(step.id.substring(1), 10);
          if (!isNaN(num) && num > maxId) {
            maxId = num;
          }
        }
      });
    });
    const nextNum = maxId + 1;
    return `P${nextNum.toString().padStart(3, '0')}`;
  }

  // Get total daily available net seconds
  function getDailyWorkingSeconds() {
    const hours = appState.workHours || 8.0;
    const shifts = appState.numShifts || 2;
    const breakMin = appState.breakTime || 30;
    const secondsPerShift = (hours * 3600) - (breakMin * 60);
    return Math.max(1, secondsPerShift * shifts);
  }

  /**
   * Calculate Lean metrics:
   * - Takt Time
   * - Total Head Count
   * - Total WIP
   * - Total Production Lead Time (PLT) in days
   * - Total Value Added Time (VA) in seconds
   * - RTY (Rolled First Pass Yield) = product of all step Yields
   * - PCE (Process Cycle Efficiency %)
   */
  function calculateMetrics() {
    const demand = Math.max(1, appState.customerDemand || 1000);
    const dailySeconds = getDailyWorkingSeconds();
    const taktTime = dailySeconds / demand; // seconds per unit

    let totalHc = 0;
    let totalWip = 0;
    let totalStepLeadTimeDays = 0;
    let totalVaTimeSec = 0;
    let accumulatedYield = 1.0;
    let allSteps = [];

    appState.macroprocesses.forEach(macro => {
      macro.steps.forEach(step => {
        allSteps.push(step);
        totalHc += (Number(step.hc) || 0);
        totalWip += (Number(step.wip) || 0);
        totalStepLeadTimeDays += getStepLeadTimeDays(step);

        // Value-added cycle time (exclude NVA inspection operations)
        if (!isStepNVA(step)) {
          totalVaTimeSec += (Number(step.cycleTime) || 0);
        }

        // RTY Calculation: product of all Yields
        const yVal = (step.yield !== undefined && !isNaN(Number(step.yield))) ? Number(step.yield) : 100;
        const yRatio = yVal / 100;
        accumulatedYield *= yRatio;
      });
    });

    // Total Lead Time in days: Supplier Lead Time + sum of step lead times (or WIP / Daily Demand)
    const totalLeadTimeDays = (appState.supplierLeadTime || 0) + totalStepLeadTimeDays;

    // Process Cycle Efficiency (PCE) & VA / NVA Breakdown (Req 11)
    const totalLeadTimeSec = totalLeadTimeDays * 86400;
    const vaPercent = totalLeadTimeSec > 0 ? Math.min(100, (totalVaTimeSec / totalLeadTimeSec) * 100) : 0;
    const nvaPercent = totalLeadTimeSec > 0 ? Math.max(0, 100 - vaPercent) : 0;
    const nvaTimeDays = Math.max(0, totalLeadTimeDays - (totalVaTimeSec / 86400));
    const rtyPercent = accumulatedYield * 100;

    // Total Kaizen Bursts count
    const totalKaizens = allSteps.filter(s => s.opportunity && s.opportunity.trim() !== '').length;

    // Global Average Uptime (%) and Downtime (%)
    const totalUptimeSum = allSteps.reduce((acc, s) => acc + (s.uptime !== undefined && s.uptime !== '' ? Number(s.uptime) : 100), 0);
    const globalUptimePercent = allSteps.length > 0 ? (totalUptimeSum / allSteps.length) : 100;

    const totalDowntimeSum = allSteps.reduce((acc, s) => acc + getStepDowntime(s), 0);
    const globalDowntimePercent = allSteps.length > 0 ? (totalDowntimeSum / allSteps.length) : 0;

    // Bottleneck Line Daily Capacity (minimum daily capacity across active steps)
    const stepCapacities = allSteps.map(s => getStepDailyCapacity(s)).filter(c => c > 0);
    const lineCapacity = stepCapacities.length > 0 ? Math.min(...stepCapacities) : 0;

    return {
      taktTime,
      totalHc,
      totalWip,
      totalLeadTimeDays,
      totalVaTimeSec,
      nvaTimeDays,
      vaPercent,
      nvaPercent,
      rtyPercent,
      pcePercent: vaPercent,
      totalKaizens,
      globalUptimePercent,
      globalDowntimePercent,
      lineCapacity,
      allSteps
    };
  }

  // Helper to get WIP Lead Time in operational hours (Req 6)
  function getStepLeadTimeHours(step) {
    const days = getStepLeadTimeDays(step);
    const dailyProdHours = Math.max(1, (Number(appState.workHours) || 8) * (Number(appState.numShifts) || 2));
    return days * dailyProdHours;
  }

  // Helper to reorder processes cleanly when moving left/right or dragging (Req 3)
  function reorderStepInStream(fromFlatIdx, toFlatIdx) {
    const flat = [];
    appState.macroprocesses.forEach((m) => {
      m.steps.forEach((s) => flat.push({ step: s, macroName: m.name }));
    });
    if (fromFlatIdx < 0 || fromFlatIdx >= flat.length || toFlatIdx < 0 || toFlatIdx >= flat.length || fromFlatIdx === toFlatIdx) {
      return;
    }
    const [moved] = flat.splice(fromFlatIdx, 1);
    flat.splice(toFlatIdx, 0, moved);

    // Rebuild macroprocess sequence cleanly while preserving macroprocess names
    const rebuilt = [];
    flat.forEach(item => {
      const lastMacro = rebuilt[rebuilt.length - 1];
      if (lastMacro && lastMacro.name === item.macroName) {
        lastMacro.steps.push(item.step);
      } else {
        rebuilt.push({ name: item.macroName || '1. Procesos de Planta', collapsed: false, steps: [item.step] });
      }
    });
    appState.macroprocesses = rebuilt;
    renderVSM();
    if (appState.isPanorama) {
      requestAnimationFrame(() => {
        const btnFitAll = document.getElementById('btn-ajustar-todo');
        if (btnFitAll) btnFitAll.click();
      });
    }
  }

  // Update Lean Summary Cards DOM, Visual Lean VA/NVA Bar & Executive Summary Bar (max 2 decimals)
  function updateSummaryDashboard() {
    const metrics = calculateMetrics();

    const elTakt = document.getElementById('val-takt-time');
    const elHc = document.getElementById('val-total-hc');
    const elWip = document.getElementById('val-total-wip');
    const elLt = document.getElementById('val-total-lead-time');
    const elYield = document.getElementById('val-total-yield');
    const elPce = document.getElementById('val-pce');
    const elVaTime = document.getElementById('val-va-time');
    const elNvaTime = document.getElementById('val-nva-time');
    const elVaPctDetail = document.getElementById('val-va-pct-detail');
    const elNvaPctDetail = document.getElementById('val-nva-pct-detail');
    const elGlobalUptime = document.getElementById('val-global-uptime');
    const elTotalKaizen = document.getElementById('val-total-kaizen');
    const elGlobalDowntime = document.getElementById('val-global-downtime');

    if (elTakt) elTakt.textContent = `${formatNum(metrics.taktTime, 2)} s`;
    if (elHc) elHc.textContent = formatNum(metrics.totalHc, 2);
    if (elWip) elWip.textContent = `${metrics.totalWip.toLocaleString()} pzas`;
    if (elLt) elLt.textContent = `${formatNum(metrics.totalLeadTimeDays, 2)} d`;
    if (elYield) elYield.textContent = `${formatNum(metrics.rtyPercent, 2)}%`;
    if (elPce) elPce.textContent = `${formatNum(metrics.pcePercent, 2)}%`;
    if (elVaTime) elVaTime.textContent = `${formatNum(metrics.totalVaTimeSec, 2)} s`;
    if (elNvaTime) elNvaTime.textContent = `${formatNum(metrics.nvaTimeDays, 2)} d`;
    if (elVaPctDetail) elVaPctDetail.textContent = `${formatNum(metrics.vaPercent, 2)}%`;
    if (elNvaPctDetail) elNvaPctDetail.textContent = `${formatNum(metrics.nvaPercent, 2)}%`;
    if (elGlobalUptime) elGlobalUptime.textContent = `${formatNum(metrics.globalUptimePercent, 2)}%`;
    if (elTotalKaizen) elTotalKaizen.textContent = `${metrics.totalKaizens || 0}`;
    if (elGlobalDowntime) elGlobalDowntime.textContent = `${formatNum(metrics.globalDowntimePercent, 2)}%`;

    // Visual Lean Summary Inline Indicators & Bar (Req 11)
    const leanVaTime = document.getElementById('lean-va-time');
    const leanNvaTime = document.getElementById('lean-nva-time');
    const leanLtTotal = document.getElementById('lean-lt-total');
    const leanVaPct = document.getElementById('lean-va-pct');
    const leanNvaPct = document.getElementById('lean-nva-pct');
    const leanBarVa = document.getElementById('lean-bar-va-fill');
    const leanBarNva = document.getElementById('lean-bar-nva-fill');

    if (leanVaTime) leanVaTime.textContent = `${formatNum(metrics.totalVaTimeSec, 2)} s`;
    if (leanNvaTime) leanNvaTime.textContent = `${formatNum(metrics.nvaTimeDays, 2)} d`;
    if (leanLtTotal) leanLtTotal.textContent = `${formatNum(metrics.totalLeadTimeDays, 2)} d`;
    if (leanVaPct) leanVaPct.textContent = `${formatNum(metrics.vaPercent, 2)}%`;
    if (leanNvaPct) leanNvaPct.textContent = `${formatNum(metrics.nvaPercent, 2)}%`;

    if (leanBarVa && leanBarNva) {
      // Keep VA visually legible (min 12% bar width when VA > 0) while displaying exact mathematical %
      const visualVaWidth = metrics.totalVaTimeSec <= 0
        ? 0
        : Math.max(12, Math.min(88, metrics.vaPercent));
      leanBarVa.style.width = `${visualVaWidth}%`;
      leanBarNva.style.width = `${100 - visualVaWidth}%`;
    }

    // Executive Summary Bar (Clean High-Contrast KPIs)
    const execProcCount = document.getElementById('exec-process-count');
    const execLt = document.getElementById('exec-lt-total');
    const execVa = document.getElementById('exec-va-total');
    const execWip = document.getElementById('exec-wip-total');
    const execKaizen = document.getElementById('exec-kaizen-total');
    const execYield = document.getElementById('exec-yield-total');
    const execUptime = document.getElementById('exec-uptime-total');
    const execCapacity = document.getElementById('exec-capacity-total');
    const valLineCapacity = document.getElementById('val-line-capacity');

    if (execProcCount) execProcCount.textContent = metrics.allSteps.length;
    if (execLt) execLt.textContent = `${formatNum(metrics.totalLeadTimeDays, 2)} d`;
    if (execVa) execVa.textContent = `${formatNum(metrics.totalVaTimeSec, 2)} s`;
    if (execWip) execWip.textContent = `${metrics.totalWip.toLocaleString()} pzas`;
    if (execKaizen) execKaizen.textContent = metrics.totalKaizens || 0;
    if (execYield) execYield.textContent = `${formatNum(metrics.rtyPercent, 2)}%`;
    if (execUptime) execUptime.textContent = `${formatNum(metrics.globalUptimePercent, 2)}%`;
    if (execCapacity) execCapacity.textContent = `${Math.round(metrics.lineCapacity || 0).toLocaleString()} uds/d`;
    if (valLineCapacity) valLineCapacity.textContent = `${Math.round(metrics.lineCapacity || 0).toLocaleString()} uds/d`;

    // Header labels
    const elSuppLead = document.getElementById('label-supplier-lead');
    const elCustDemand = document.getElementById('label-customer-demand');
    const elCustTakt = document.getElementById('label-customer-takt');

    if (elSuppLead) elSuppLead.textContent = `L.T: ${formatNum(appState.supplierLeadTime, 2)} días`;
    if (elCustDemand) elCustDemand.textContent = `Demanda: ${appState.customerDemand} uds/d`;
    if (elCustTakt) elCustTakt.textContent = `Takt: ${formatNum(metrics.taktTime, 2)} s`;
  }

  // ==========================================
  // 3. VSM RENDER ENGINE
  // ==========================================

  function renderVSM() {
    const container = document.getElementById('toyota-vsm-flow-container');
    const scrollArea = document.getElementById('vsm-scroll-area');
    if (!container) return;

    container.innerHTML = '';
    const metrics = calculateMetrics();
    const totalStepCount = metrics.allSteps.length;

    // Update Process Counters
    const cntLoadedEl = document.getElementById('cnt-loaded-procs');
    const cntVisibleEl = document.getElementById('cnt-visible-procs');
    const badgePanorama = document.getElementById('badge-panorama-mode');

    if (cntLoadedEl) cntLoadedEl.textContent = totalStepCount;
    if (cntVisibleEl) cntVisibleEl.textContent = totalStepCount;

    // Auto-activate panorama badge if > 30 processes
    const isPanoramaMode = totalStepCount > 30;
    if (badgePanorama) {
      badgePanorama.style.display = isPanoramaMode ? 'inline-flex' : 'none';
    }

    if (appState.macroprocesses.length === 0 || totalStepCount === 0) {
      if (scrollArea) scrollArea.classList.remove('no-horizontal-scroll');
      container.className = 'toyota-macroprocesses-lane';
      container.style.minWidth = '100%';
      container.innerHTML = `
        <div style="padding: 3rem; text-align: center; width: 100%; color: var(--text-muted);">
          <i data-lucide="info" style="width: 48px; height: 48px; stroke-width: 1.5; color: var(--color-blue); margin-bottom: 0.5rem;"></i>
          <h3>No hay procesos en el Value Stream Map</h3>
          <p>Haz clic en <strong>"Importar Excel Universal"</strong>, habla en el micrófono o haz clic en "Agregar Proceso".</p>
        </div>
      `;
      if (window.lucide) window.lucide.createIcons();
      updateSummaryDashboard();
      renderTimelineLadder(metrics);
      renderInformationFlowArrows();
      renderMinimap(metrics);
      return;
    }

    // Helper to generate a full-size, legible classic Toyota/Visio process card + centered WIP bridge
    const createStepCardNode = (step, mIdx, sIdx, flatIdx, totalCount, macroName) => {
      const wrapperEl = document.createElement('div');
      wrapperEl.className = 'vsm-card-wrapper';
      wrapperEl.dataset.stepId = step.id;
      wrapperEl.dataset.flatIndex = flatIdx;
      wrapperEl.draggable = true;

      const isNVA = isStepNVA(step);
      const cardColorClass = isNVA ? 'color-nva' : 'color-va';

      const wipVal = Number(step.wip) || 0;
      const wipDays = getStepLeadTimeDays(step);
      const scrapVal = getStepScrap(step);
      const downtimeVal = getStepDowntime(step);
      const dailyCapVal = getStepDailyCapacity(step);
      const ct = Number(step.cycleTime) || 0;
      const taktRatio = getStepTaktImage(step, metrics.taktTime);
      let taktBadgeClass = 'takt-img-green';
      if (taktRatio > 100) {
        taktBadgeClass = 'takt-img-red';
      } else if (taktRatio > 80) {
        taktBadgeClass = 'takt-img-yellow';
      }

      const obs = step.opportunity || '';
      const isLongObs = obs.length > 55;
      const isExpanded = !!step.obsExpanded;

      // Centered Orange Toyota WIP Inventory Triangle Bridge between processes (Req 4, 5, 20)
      const wipNodeEl = document.createElement('div');
      wipNodeEl.className = 'toyota-inventory-node';
      wipNodeEl.innerHTML = `
        <div class="triangle-symbol" title="Inventario WIP: ${formatNum(wipVal, 0)} uds (${formatNum(wipDays, 2)} días)"></div>
        <div class="triangle-wip-val">${formatNum(wipVal, 0)} uds</div>
        <div class="triangle-lt-days">${formatNum(wipDays, 2)} d</div>
      `;

      // Full-Size Legible Process Data Box - Never hides KPIs or shrinks fonts (Reqs 6, 7, 8, 9, 20)
      const cardEl = document.createElement('div');
      cardEl.className = `vsm-step-card ${cardColorClass}`;
      cardEl.dataset.macroIndex = mIdx;
      cardEl.dataset.stepIndex = sIdx;
      cardEl.dataset.stepId = step.id;
      cardEl.id = `vsm-step-card-${escapeHtml(step.id)}`;

      cardEl.innerHTML = `
        ${obs ? `
          <div class="kaizen-burst-wrapper" title="${escapeHtml(obs)}">
            <div class="kaizen-burst-sticker">
              <span class="burst-icon">💥</span>
              <span class="burst-text">${escapeHtml(obs)}</span>
            </div>
          </div>
        ` : ''}

        <div class="card-header">
          <span class="step-id-badge" title="ID Único: ${escapeHtml(step.id)}"><span class="id-val">${escapeHtml(step.id)}</span></span>
          <span class="va-nva-label">${isNVA ? 'NVA' : 'VA'}</span>
          <div class="card-header-actions">
            ${flatIdx > 0 ? `<button type="button" class="btn-card-move btn-move-prev" title="Mover a la izquierda">◀</button>` : ''}
            ${flatIdx < totalCount - 1 ? `<button type="button" class="btn-card-move btn-move-next" title="Mover a la derecha">▶</button>` : ''}
            <button type="button" class="btn-card-edit" title="Editar proceso manualmente"><i data-lucide="edit-3"></i></button>
          </div>
        </div>

        <div class="card-body">
          <div class="card-process-title" title="${escapeHtml(step.name)}">
            ${escapeHtml(step.name)}
          </div>
          ${macroName ? `<div class="card-macro-tag">${escapeHtml(macroName)}</div>` : ''}

          ${step.stdSyncStatus === 'matched' ? `
            <div class="card-std-sync-status sync-matched" title="Métricas reales cargadas desde la base Excel/CSV">
              <span>✅ Datos encontrados</span>
              ${step.manuallyModified ? `<span class="card-manual-lock-pill" title="Modificado manualmente">🔒 Manual</span>` : ''}
            </div>
          ` : step.stdSyncStatus === 'unmatched' ? `
            <div class="card-std-sync-status sync-unmatched" title="No se encontró este proceso en la base Excel/CSV">
              <span>⚠️ Sin coincidencia en la base</span>
              ${step.manuallyModified ? `<span class="card-manual-lock-pill" title="Modificado manualmente">🔒 Manual</span>` : ''}
            </div>
          ` : step.manuallyModified ? `
            <div class="card-std-sync-status" style="background:#f8fafc;border:1px solid #cbd5e1;color:#475569;">
              <span>🔒 Editado manualmente</span>
            </div>
          ` : ''}

          <div class="card-metrics-grid-6">
            <div class="card-metric">
              <span class="lbl">CT (Ciclo)</span>
              <span class="val">${formatNum(ct, 2)} s</span>
            </div>
            <div class="card-metric">
              <span class="lbl">HC</span>
              <span class="val">${formatNum(step.hc !== undefined ? step.hc : 1, 2)}</span>
            </div>
            <div class="card-metric">
              <span class="lbl">UPH</span>
              <span class="val">${formatNum(step.uph || 0, 2)}</span>
            </div>
            <div class="card-metric">
              <span class="lbl">Cap. Diaria</span>
              <span class="val">${Math.round(dailyCapVal).toLocaleString()} uds/d</span>
            </div>
            <div class="card-metric">
              <span class="lbl">Yield</span>
              <span class="val">${formatNum(step.yield !== undefined ? step.yield : 100, 2)}%</span>
            </div>
            <div class="card-metric">
              <span class="lbl">Uptime</span>
              <span class="val">${formatNum(step.uptime !== undefined ? step.uptime : 100, 2)}%</span>
            </div>
            <div class="card-metric metric-downtime">
              <span class="lbl">Downtime</span>
              <span class="val">${formatNum(downtimeVal, 2)}%</span>
            </div>
            <div class="card-metric">
              <span class="lbl">WIP</span>
              <span class="val">${formatNum(wipVal, 0)} uds</span>
            </div>
            <div class="card-metric">
              <span class="lbl">Scrap</span>
              <span class="val">${formatNum(scrapVal, 2)}%</span>
            </div>
            <div class="card-metric">
              <span class="lbl">Lead Time</span>
              <span class="val">${formatNum(wipDays, 2)} d</span>
            </div>
            <div class="card-metric" style="grid-column: span 2;">
              <span class="lbl">Takt Image</span>
              <span class="takt-img-badge ${taktBadgeClass}" style="align-self:flex-start; margin-top:2px;">${formatNum(taktRatio, 2)}%</span>
            </div>
          </div>

          ${obs ? `
            <div class="card-opportunity-comment" title="${escapeHtml(obs)}">
              <div style="display:flex; align-items:flex-start; gap:0.3rem;">
                <i data-lucide="alert-circle" style="width:13px;height:13px;flex-shrink:0;margin-top:2px;"></i>
                <span class="obs-text ${isLongObs && !isExpanded ? 'truncated' : ''}">${escapeHtml(obs)}</span>
              </div>
              ${isLongObs ? `
                <button class="btn-toggle-obs" data-macro="${mIdx}" data-step="${sIdx}">
                  ${isExpanded ? 'Ver menos' : 'Ver más'}
                </button>
              ` : ''}
            </div>
          ` : ''}
        </div>
      `;

      // Reorder & Edit Listeners
      const btnMovePrev = cardEl.querySelector('.btn-move-prev');
      if (btnMovePrev) {
        btnMovePrev.addEventListener('click', (e) => {
          e.stopPropagation();
          reorderStepInStream(flatIdx, flatIdx - 1);
        });
      }
      const btnMoveNext = cardEl.querySelector('.btn-move-next');
      if (btnMoveNext) {
        btnMoveNext.addEventListener('click', (e) => {
          e.stopPropagation();
          reorderStepInStream(flatIdx, flatIdx + 1);
        });
      }

      wrapperEl.addEventListener('dragstart', (e) => {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', String(flatIdx));
      });
      wrapperEl.addEventListener('dragover', (e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        wrapperEl.classList.add('drag-over-card');
      });
      wrapperEl.addEventListener('dragleave', () => {
        wrapperEl.classList.remove('drag-over-card');
      });
      wrapperEl.addEventListener('drop', (e) => {
        e.preventDefault();
        wrapperEl.classList.remove('drag-over-card');
        const fromIdx = parseInt(e.dataTransfer.getData('text/plain'), 10);
        if (!isNaN(fromIdx) && fromIdx !== flatIdx) {
          reorderStepInStream(fromIdx, flatIdx);
        }
      });

      const btnToggleObs = cardEl.querySelector('.btn-toggle-obs');
      if (btnToggleObs) {
        btnToggleObs.addEventListener('click', (e) => {
          e.stopPropagation();
          step.obsExpanded = !step.obsExpanded;
          renderVSM();
        });
      }

      cardEl.querySelector('.btn-card-edit').addEventListener('click', (e) => {
        e.stopPropagation();
        openEditModal(mIdx, sIdx);
      });

      cardEl.addEventListener('click', () => {
        openEditModal(mIdx, sIdx);
      });

      // Assemble continuous horizontal unit: [──▶ ▲ WIP ──▶] [Process Box]
      wrapperEl.appendChild(wipNodeEl);
      wrapperEl.appendChild(cardEl);

      return wrapperEl;
    };

    // Flatten all steps into ONE continuous horizontal row (Reqs 2, 3, 4, 24)
    const allStepsWithIndex = [];
    appState.macroprocesses.forEach((macro, mIdx) => {
      macro.steps.forEach((step, sIdx) => {
        allStepsWithIndex.push({ step, mIdx, sIdx, flatIdx: allStepsWithIndex.length, macroName: macro.name });
      });
    });

    const streamContainer = document.getElementById('vsm-stream-flow-container');
    const outerSupplierDock = document.getElementById('vsm-supplier-dock');
    const outerCustomerDock = document.getElementById('vsm-customer-dock');

    if (streamContainer) streamContainer.classList.remove('multi-row-layout');
    if (outerSupplierDock) outerSupplierDock.style.display = 'inline-flex';
    if (outerCustomerDock) outerCustomerDock.style.display = 'inline-flex';

    container.className = 'toyota-macroprocesses-lane single-row-lane';
    container.style.minWidth = '';

    allStepsWithIndex.forEach((item) => {
      const stepEl = createStepCardNode(
        item.step,
        item.mIdx,
        item.sIdx,
        item.flatIdx,
        totalStepCount,
        item.macroName
      );
      container.appendChild(stepEl);
    });

    if (window.lucide) window.lucide.createIcons();

    adjustCanvasDimensions();
    updateSummaryDashboard();
    renderTimelineLadder(metrics);
    renderInformationFlowArrows();
    syncZoomSizerDimensions();
    renderMinimap(metrics);

    // Post-layout frame sync so timeline, header arrows, zoom sizer & minimap are sub-pixel accurate
    requestAnimationFrame(() => {
      adjustCanvasDimensions();
      renderTimelineLadder(metrics);
      renderInformationFlowArrows();
      syncZoomSizerDimensions();
      renderMinimap(metrics);
    });
  }

  // Sync Zoom Sizer container dimensions to exact (unscaled * zoomFactor) so scrollbars & minimap are 100% accurate
  function syncZoomSizerDimensions() {
    const sizer = document.getElementById('vsm-zoom-sizer');
    const wrapper = document.getElementById('vsm-scalable-wrapper');
    if (!sizer || !wrapper) return;
    const z = appState.zoomFactor || 1.0;
    const unscaledW = wrapper.offsetWidth || 1000;
    const unscaledH = wrapper.offsetHeight || 500;
    sizer.style.width = `${Math.ceil(unscaledW * z)}px`;
    sizer.style.height = `${Math.ceil(unscaledH * z)}px`;
  }

  // Sync top header (Supplier - Production Control - Customer) to exact stream width
  function adjustCanvasDimensions() {
    const laneContainer = document.getElementById('toyota-vsm-flow-container');
    const flowGridPanoramic = document.getElementById('toyota-flow-grid-panoramic');
    const streamContainer = document.getElementById('vsm-stream-flow-container');
    if (!laneContainer || !streamContainer) return;

    laneContainer.style.minWidth = '';
    streamContainer.style.minWidth = '';

    if (flowGridPanoramic) {
      const exactStreamW = streamContainer.offsetWidth;
      if (exactStreamW > 0) {
        flowGridPanoramic.style.width = `${exactStreamW}px`;
        flowGridPanoramic.style.minWidth = '0';
      } else {
        flowGridPanoramic.style.width = '100%';
      }
    }
  }

  // Helper to measure exact unscaled coordinates of an element relative to an ancestor (immune to CSS zoom transform)
  function getUnscaledRelativeRect(el, ancestorEl) {
    const aRect = ancestorEl.getBoundingClientRect();
    const eRect = el.getBoundingClientRect();
    const scaleX = (ancestorEl.offsetWidth > 0 && aRect.width > 0) ? (aRect.width / ancestorEl.offsetWidth) : (appState.zoomFactor || 1);
    const scaleY = (ancestorEl.offsetHeight > 0 && aRect.height > 0) ? (aRect.height / ancestorEl.offsetHeight) : scaleX;
    const safeScaleX = scaleX > 0.01 ? scaleX : 1;
    const safeScaleY = scaleY > 0.01 ? scaleY : 1;
    return {
      left: (eRect.left - aRect.left) / safeScaleX,
      top: (eRect.top - aRect.top) / safeScaleY,
      width: eRect.width / safeScaleX,
      height: eRect.height / safeScaleY,
      right: (eRect.right - aRect.left) / safeScaleX
    };
  }

  // Render Classic Toyota Stepped Timeline immediately below processes & 100% aligned (Reqs 10, 11, 12, 19, 20)
  function renderTimelineLadder(metrics) {
    const container = document.getElementById('vsm-timeline-svg-container');
    const streamContainer = document.getElementById('vsm-stream-flow-container');
    if (!container || !streamContainer) return;

    const allSteps = metrics.allSteps;
    if (allSteps.length === 0) {
      container.innerHTML = '';
      return;
    }

    const suppLeadDays = Number(appState.supplierLeadTime) || 0;
    const totalNvaDays = metrics.totalLeadTimeDays;
    const nvaOnlyDays = metrics.nvaTimeDays !== undefined ? metrics.nvaTimeDays : totalNvaDays;
    const totalVaSec = metrics.totalVaTimeSec;
    const vaPct = metrics.vaPercent !== undefined ? metrics.vaPercent : (metrics.pcePercent || 0);
    const nvaPct = metrics.nvaPercent !== undefined ? metrics.nvaPercent : Math.max(0, 100 - vaPct);

    const stepById = new Map();
    allSteps.forEach(s => stepById.set(s.id, s));

    const truncateSvgLabel = (str, maxWidthPx) => {
      const s = String(str || '');
      const maxChars = Math.max(8, Math.floor((maxWidthPx - 14) / 5.5));
      return s.length > maxChars ? s.substring(0, maxChars - 1) + '…' : s;
    };

    const svgHeight = 124;
    const topY = 10;
    const boxH = 38;
    const topMidY = topY + (boxH / 2);
    const botY = 76;
    const botMidY = botY + (boxH / 2);

    const supplierDock = document.getElementById('vsm-supplier-dock');
    const customerDock = document.getElementById('vsm-customer-dock');

    let svgHtml = '';
    let maxRightX = streamContainer.offsetWidth || 900;
    let prevRightX = null;

    // 1. Supplier / Raw Material Lead Time aligned directly under Materia Prima Dock
    if (supplierDock && supplierDock.offsetWidth > 0) {
      const badgeEl = supplierDock.querySelector('.dock-badge') || supplierDock;
      const r = getUnscaledRelativeRect(badgeEl, streamContainer);
      const x = r.left;
      const w = Math.max(80, r.width);
      svgHtml += `
        <g class="ladder-slot supplier-slot">
          <rect x="${x}" y="${topY}" width="${w}" height="${boxH}" rx="4" fill="#FFF7ED" stroke="#EA580C" stroke-width="2"/>
          <text x="${x + w / 2}" y="${topY + 15}" font-size="9" font-weight="700" fill="#9A3412" text-anchor="middle">PROVEEDOR (L.T.)</text>
          <text x="${x + w / 2}" y="${topY + 30}" font-size="11.5" font-weight="800" fill="#C2410C" text-anchor="middle">${formatNum(suppLeadDays, 2)} días</text>
        </g>
      `;
      prevRightX = x + w;
    }

    // 2. Every WIP Inventory (upper orange step) & Process Card (lower green VA / blue NVA step) aligned 1:1
    const wrappers = [...streamContainer.querySelectorAll('.vsm-card-wrapper')];
    wrappers.forEach(wEl => {
      const step = stepById.get(wEl.dataset.stepId);
      const wipEl = wEl.querySelector('.toyota-inventory-node');
      const cardEl = wEl.querySelector('.vsm-step-card');
      if (!step || !wipEl || !cardEl) return;

      const wipRect = getUnscaledRelativeRect(wipEl, streamContainer);
      const cardRect = getUnscaledRelativeRect(cardEl, streamContainer);

      const wipDays = getStepLeadTimeDays(step);
      const ctSec = Number(step.cycleTime) || 0;
      const isNVA = isStepNVA(step);

      // Exact X & Width matching WIP bridge and Process card directly above
      const upperX = wipRect.left + 4;
      const upperW = Math.max(60, wipRect.width - 8);
      const lowerX = cardRect.left;
      const lowerW = cardRect.width;

      // Colors (Req 20): VA = Green, NVA = Blue, Waiting/WIP = Orange
      const vaFill = isNVA ? '#DBEAFE' : '#DCFCE7';
      const vaStroke = isNVA ? '#2563EB' : '#16A34A';
      const vaText = isNVA ? '#1E3A8A' : '#14532D';
      const vaTag = isNVA ? 'NVA' : 'VA';
      const titleLabel = truncateSvgLabel(`${step.id} • ${step.name || ''} (${vaTag})`, lowerW);

      if (prevRightX !== null) {
        svgHtml += `<line x1="${prevRightX}" y1="${topMidY}" x2="${upperX}" y2="${topMidY}" stroke="#334155" stroke-width="2.2"/>`;
      }

      svgHtml += `
        <g class="ladder-slot step-slot" data-step-id="${escapeHtml(step.id)}">
          <!-- Vertical alignment reference ticks from WIP and Process Box -->
          <line x1="${upperX + upperW / 2}" y1="0" x2="${upperX + upperW / 2}" y2="${topY}" stroke="#F97316" stroke-width="1.2" stroke-dasharray="2,2"/>
          <line x1="${lowerX}" y1="0" x2="${lowerX}" y2="${botY}" stroke="#CBD5E1" stroke-width="1" stroke-dasharray="3,3"/>
          <line x1="${lowerX + lowerW}" y1="0" x2="${lowerX + lowerW}" y2="${botY}" stroke="#CBD5E1" stroke-width="1" stroke-dasharray="3,3"/>

          <!-- UPPER STEP: Waiting / Inventory Time aligned directly under WIP Triangle -->
          <rect x="${upperX}" y="${topY}" width="${upperW}" height="${boxH}" rx="4" fill="#FFF7ED" stroke="#EA580C" stroke-width="2"/>
          <text x="${upperX + upperW / 2}" y="${topY + 14}" font-size="8.5" font-weight="700" fill="#9A3412" text-anchor="middle">ESPERA / WIP</text>
          <text x="${upperX + upperW / 2}" y="${topY + 30}" font-size="11" font-weight="800" fill="#C2410C" text-anchor="middle">${formatNum(wipDays, 2)} d</text>

          <!-- Classic Toyota Stepped Ladder Transition down to Process Cycle Time -->
          <line x1="${upperX + upperW}" y1="${topMidY}" x2="${lowerX}" y2="${topMidY}" stroke="#334155" stroke-width="2.2"/>
          <line x1="${lowerX}" y1="${topMidY}" x2="${lowerX}" y2="${botMidY}" stroke="#334155" stroke-width="2.2"/>

          <!-- LOWER STEP: Process Cycle Time aligned 100% directly under Process Box -->
          <rect x="${lowerX}" y="${botY}" width="${lowerW}" height="${boxH}" rx="4" fill="${vaFill}" stroke="${vaStroke}" stroke-width="2"/>
          <text x="${lowerX + lowerW / 2}" y="${botY + 15}" font-size="9.5" font-weight="700" fill="${vaText}" text-anchor="middle">${escapeHtml(titleLabel)}</text>
          <text x="${lowerX + lowerW / 2}" y="${botY + 31}" font-size="12" font-weight="800" fill="${vaText}" text-anchor="middle">CT: ${formatNum(ctSec, 2)} s</text>

          <!-- Step up from Process back to Waiting line -->
          <line x1="${lowerX + lowerW}" y1="${botMidY}" x2="${lowerX + lowerW}" y2="${topMidY}" stroke="#334155" stroke-width="2.2"/>
        </g>
      `;

      prevRightX = lowerX + lowerW;
      if (prevRightX > maxRightX) maxRightX = prevRightX;
    });

    // 3. Customer / Finished Goods Delivery aligned directly under Producto Terminado Dock
    if (customerDock && customerDock.offsetWidth > 0) {
      const badgeEl = customerDock.querySelector('.dock-badge') || customerDock;
      const r = getUnscaledRelativeRect(badgeEl, streamContainer);
      const x = r.left;
      const w = Math.max(80, r.width);
      if (prevRightX !== null) {
        svgHtml += `<line x1="${prevRightX}" y1="${topMidY}" x2="${x}" y2="${topMidY}" stroke="#334155" stroke-width="2.2"/>`;
      }
      svgHtml += `
        <g class="ladder-slot customer-slot">
          <rect x="${x}" y="${topY}" width="${w}" height="${boxH}" rx="4" fill="#ECFDF5" stroke="#16A34A" stroke-width="2"/>
          <text x="${x + w / 2}" y="${topY + 15}" font-size="9" font-weight="700" fill="#065F46" text-anchor="middle">CLIENTE</text>
          <text x="${x + w / 2}" y="${topY + 30}" font-size="10.5" font-weight="800" fill="#15803D" text-anchor="middle">Takt: ${formatNum(metrics.taktTime, 2)} s</text>
        </g>
      `;
      prevRightX = x + w;
      if (prevRightX > maxRightX) maxRightX = prevRightX;
    }

    const finalW = Math.ceil(maxRightX + 4);

    container.style.marginTop = '0.5rem';
    container.innerHTML = `
      <div class="vsm-integrated-timeline-wrapper" style="margin-top: 0;">
        <div class="ladder-canvas" style="overflow-x: visible; width: max-content;">
          <svg width="${finalW}" height="${svgHeight}" viewBox="0 0 ${finalW} ${svgHeight}" style="display: block;">
            <line x1="0" y1="${topMidY}" x2="${finalW}" y2="${topMidY}" stroke="#E2E8F0" stroke-width="1.4" stroke-dasharray="5,4"/>
            <line x1="0" y1="${botMidY}" x2="${finalW}" y2="${botMidY}" stroke="#E2E8F0" stroke-width="1.4" stroke-dasharray="5,4"/>
            ${svgHtml}
          </svg>
        </div>
        <div class="timeline-legend-bar" style="border-bottom: none; border-top: 1px dashed #cbd5e1; padding: 0.45rem 0.65rem 0.25rem 0.65rem;">
          <div class="timeline-title">
            <i data-lucide="git-commit"></i>
            <span>LÍNEA DE TIEMPO TOYOTA VSM</span>
          </div>
          <div class="timeline-totals-pills">
            <span class="timeline-pill pill-nva">
              Espera / NVA: <strong>${formatNum(nvaOnlyDays, 2)} días</strong> (${formatNum(nvaPct, 2)}%)
            </span>
            <span class="timeline-pill pill-va">
              Valor Agregado (VA): <strong>${formatNum(totalVaSec, 2)} s</strong> (${formatNum(vaPct, 2)}%)
            </span>
            <span class="timeline-pill pill-lt">
              Lead Time Total (PLT): <strong>${formatNum(totalNvaDays, 2)} días</strong>
            </span>
          </div>
        </div>
      </div>
    `;

    if (window.lucide) window.lucide.createIcons();
  }

  // Draw Classic Toyota Information Flow Arrows in Top Overlay (Reqs 14, 15, 16, 17)
  function renderInformationFlowArrows() {
    const svgEl = document.getElementById('info-flow-svg-element');
    const supplierBox = document.getElementById('toyota-supplier');
    const controlBox = document.getElementById('toyota-prod-control');
    const customerBox = document.getElementById('toyota-customer');
    const topGrid = document.getElementById('toyota-flow-grid-panoramic');
    if (!svgEl || !supplierBox || !controlBox || !customerBox || !topGrid) return;

    const suppRect = getUnscaledRelativeRect(supplierBox, topGrid);
    const ctrlRect = getUnscaledRelativeRect(controlBox, topGrid);
    const custRect = getUnscaledRelativeRect(customerBox, topGrid);

    const suppRightX = suppRect.right;
    const ctrlLeftX = ctrlRect.left;
    const ctrlMidX = ctrlRect.left + (ctrlRect.width / 2);
    const ctrlRightX = ctrlRect.right;
    const custLeftX = custRect.left;
    const midY = Math.max(30, ctrlRect.top + ctrlRect.height / 2);
    const totalGridW = Math.max(500, topGrid.offsetWidth);

    svgEl.setAttribute('viewBox', `0 0 ${totalGridW} 135`);
    svgEl.innerHTML = `
      <defs>
        <marker id="arrow-blue" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 0 0 L 10 5 L 0 10 z" fill="#1E3A8A"/>
        </marker>
        <marker id="arrow-green" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 0 0 L 10 5 L 0 10 z" fill="#15803D"/>
        </marker>
      </defs>
      <!-- Electronic Information Flow: Customer -> Production Control -->
      <path d="M ${custLeftX - 4} ${midY} L ${(custLeftX + ctrlRightX) / 2 + 12} ${midY - 9} L ${(custLeftX + ctrlRightX) / 2 - 12} ${midY + 9} L ${ctrlRightX + 6} ${midY}" stroke="#15803D" stroke-width="2.2" fill="none" marker-end="url(#arrow-green)"/>
      <!-- Electronic Information Flow: Production Control -> Supplier -->
      <path d="M ${ctrlLeftX - 4} ${midY} L ${(suppRightX + ctrlLeftX) / 2 + 12} ${midY - 9} L ${(suppRightX + ctrlLeftX) / 2 - 12} ${midY + 9} L ${suppRightX + 6} ${midY}" stroke="#1E3A8A" stroke-width="2.2" fill="none" marker-end="url(#arrow-blue)"/>
      <!-- Production Schedule Arrow down to Process Stream -->
      <path d="M ${ctrlMidX} ${ctrlRect.top + ctrlRect.height + 2} L ${ctrlMidX} 126" stroke="#1E3A8A" stroke-width="2.2" fill="none" stroke-dasharray="5,4" marker-end="url(#arrow-blue)"/>
    `;
  }

  // ==========================================
  // 3.1 ACCURATE SVG MINIMAP & NAVIGATION ENGINE (Reqs 21, 22)
  // Renders true classic Toyota VSM structure + interactive viewport navigation
  // ==========================================

  function renderMinimap(metrics) {
    const canvas = document.getElementById('minimap-canvas');
    const scrollArea = document.getElementById('vsm-scroll-area');
    const wrapper = document.getElementById('vsm-scalable-wrapper');
    if (!canvas || !scrollArea || !wrapper) return;

    // Remove previous minimap SVG or legacy nodes while preserving #minimap-viewport
    canvas.querySelectorAll('.minimap-svg, .minimap-process-node, .minimap-wip-node, .minimap-factory-node').forEach(n => n.remove());

    const allSteps = metrics.allSteps;
    if (allSteps.length === 0) return;

    const vW = 260;
    const vH = 84;
    const padX = 12;
    const usableW = vW - padX * 2;
    const count = allSteps.length;
    const slotW = usableW / count;

    let stepsSvg = '';
    let timelinePath = `M ${padX} 68`;

    allSteps.forEach((step, idx) => {
      const slotX = padX + idx * slotW;
      const wipCx = slotX + Math.min(3, slotW * 0.18);
      const boxX = slotX + slotW * 0.28;
      const boxW = Math.max(1.8, slotW * 0.66);
      const isNVA = isStepNVA(step);
      const fill = isNVA ? '#2563EB' : '#16A34A';

      // Orange WIP triangle
      stepsSvg += `<polygon points="${wipCx},38 ${wipCx - 2.4},44 ${wipCx + 2.4},44" fill="#EA580C"/>`;
      // Process Box (clickable)
      stepsSvg += `<rect class="minimap-svg-step" data-step-id="${escapeHtml(step.id)}" x="${boxX}" y="33" width="${boxW}" height="18" rx="1.5" fill="${fill}" style="cursor:pointer;"><title>${escapeHtml(step.id)}: ${escapeHtml(step.name)}</title></rect>`;
      // Stepped timeline trace
      timelinePath += ` L ${boxX} 68 L ${boxX} 75 L ${boxX + boxW} 75 L ${boxX + boxW} 68`;
    });
    timelinePath += ` L ${vW - padX} 68`;

    const svgNs = 'http://www.w3.org/2000/svg';
    const svgEl = document.createElementNS(svgNs, 'svg');
    svgEl.setAttribute('class', 'minimap-svg');
    svgEl.setAttribute('viewBox', `0 0 ${vW} ${vH}`);
    svgEl.setAttribute('preserveAspectRatio', 'none');
    svgEl.style.width = '100%';
    svgEl.style.height = '100%';
    svgEl.style.display = 'block';

    svgEl.innerHTML = `
      <!-- Top Classic Architecture: Supplier (Left) -- Control (Center) -- Customer (Right) -->
      <line x1="26" y1="12" x2="110" y2="12" stroke="#1E3A8A" stroke-width="1" stroke-dasharray="2,2"/>
      <line x1="150" y1="12" x2="234" y2="12" stroke="#15803D" stroke-width="1" stroke-dasharray="2,2"/>
      <line x1="130" y1="19" x2="130" y2="30" stroke="#1E3A8A" stroke-width="1" stroke-dasharray="2,2"/>
      <rect x="6" y="5" width="20" height="14" rx="2" fill="#1D4ED8"/>
      <text x="16" y="14.5" font-size="7" font-weight="900" fill="#FFFFFF" text-anchor="middle">P</text>
      <rect x="110" y="5" width="40" height="14" rx="2" fill="#FFFFFF" stroke="#475569" stroke-width="1.2"/>
      <text x="130" y="14" font-size="5.8" font-weight="800" fill="#0F172A" text-anchor="middle">MRP</text>
      <rect x="${vW - 26}" y="5" width="20" height="14" rx="2" fill="#15803D"/>
      <text x="${vW - 16}" y="14.5" font-size="7" font-weight="900" fill="#FFFFFF" text-anchor="middle">C</text>

      <!-- Central Continuous Material Flow Line -->
      <line x1="6" y1="42" x2="${vW - 6}" y2="42" stroke="#94A3B8" stroke-width="1.4"/>
      ${stepsSvg}

      <!-- Bottom Stepped Timeline Preview -->
      <path d="${timelinePath}" stroke="#EA580C" stroke-width="1.3" fill="none"/>
    `;

    svgEl.querySelectorAll('.minimap-svg-step').forEach(rectEl => {
      rectEl.addEventListener('click', (e) => {
        e.stopPropagation();
        const sid = rectEl.getAttribute('data-step-id');
        if (sid) focusAndCenterStep(sid);
      });
    });

    canvas.insertBefore(svgEl, canvas.firstChild);
    updateMinimapViewportIndicator();
  }

  function updateMinimapViewportIndicator() {
    const canvas = document.getElementById('minimap-canvas');
    const indicator = document.getElementById('minimap-viewport');
    const scrollArea = document.getElementById('vsm-scroll-area');
    if (!canvas || !indicator || !scrollArea) return;

    const scrollLeft = scrollArea.scrollLeft;
    const scrollTop = scrollArea.scrollTop;
    const scrollWidth = Math.max(1, scrollArea.scrollWidth);
    const scrollHeight = Math.max(1, scrollArea.scrollHeight);
    const clientWidth = scrollArea.clientWidth;
    const clientHeight = scrollArea.clientHeight;

    const pctLeft = scrollWidth <= clientWidth + 2 ? 0 : Math.max(0, Math.min(96, (scrollLeft / scrollWidth) * 100));
    const pctWidth = scrollWidth <= clientWidth + 2 ? 100 : Math.max(4, Math.min(100 - pctLeft, (clientWidth / scrollWidth) * 100));

    const pctTop = scrollHeight <= clientHeight + 2 ? 0 : Math.max(0, Math.min(92, (scrollTop / scrollHeight) * 100));
    const pctHeight = scrollHeight <= clientHeight + 2 ? 100 : Math.max(18, Math.min(100 - pctTop, (clientHeight / scrollHeight) * 100));

    indicator.style.left = `${pctLeft}%`;
    indicator.style.width = `${pctWidth}%`;
    indicator.style.top = `${pctTop}%`;
    indicator.style.height = `${pctHeight}%`;
  }

  // Focus and center process card in view (supporting 2D vertical & horizontal centering)
  function focusAndCenterStep(stepId) {
    if (!stepId) return;
    const targetCard = document.getElementById(`vsm-step-card-${stepId}`);
    const scrollArea = document.getElementById('vsm-scroll-area');

    if (targetCard && scrollArea) {
      // Remove any existing focused-target-step class
      document.querySelectorAll('.vsm-step-card.focused-target-step').forEach(c => {
        c.classList.remove('focused-target-step');
      });

      // Calculate centering position in both dimensions (X and Y)
      const cardRect = targetCard.getBoundingClientRect();
      const areaRect = scrollArea.getBoundingClientRect();

      const scrollDiffX = (cardRect.left + cardRect.width / 2) - (areaRect.left + areaRect.width / 2);
      const scrollDiffY = (cardRect.top + cardRect.height / 2) - (areaRect.top + areaRect.height / 2);

      scrollArea.scrollBy({
        left: scrollDiffX,
        top: scrollDiffY,
        behavior: 'smooth'
      });

      targetCard.classList.add('focused-target-step');
      setTimeout(() => {
        targetCard.classList.remove('focused-target-step');
      }, 3500);

      updateGembaStatus(`Proceso localizado: ${stepId}`, "success");
    } else {
      updateGembaStatus(`Proceso "${stepId}" no encontrado en el mapa actual.`, "warning");
    }
  }

  // Setup Live Search Dropdown for Processes (Req 13)
  function setupProcessSearch() {
    const searchInput = document.getElementById('vsm-search-input');
    const clearBtn = document.getElementById('btn-clear-search');
    const resultsContainer = document.getElementById('vsm-search-results');
    if (!searchInput || !resultsContainer) return;

    const handleSearch = () => {
      const query = searchInput.value.trim().toLowerCase();
      if (!query) {
        resultsContainer.style.display = 'none';
        resultsContainer.innerHTML = '';
        if (clearBtn) clearBtn.style.display = 'none';
        return;
      }

      if (clearBtn) clearBtn.style.display = 'block';

      const matches = [];
      appState.macroprocesses.forEach(macro => {
        macro.steps.forEach(step => {
          const idMatch = step.id && step.id.toLowerCase().includes(query);
          const nameMatch = step.name && step.name.toLowerCase().includes(query);
          if (idMatch || nameMatch) {
            matches.push({ step, macro });
          }
        });
      });

      if (matches.length === 0) {
        resultsContainer.innerHTML = `<div style="padding: 0.5rem 0.75rem; font-size: 0.72rem; color: var(--text-light);">No se encontró ningún proceso con "${escapeHtml(query)}"</div>`;
        resultsContainer.style.display = 'flex';
        return;
      }

      resultsContainer.innerHTML = matches.slice(0, 15).map(m => `
        <div class="search-result-item" data-step-id="${escapeHtml(m.step.id)}">
          <div style="display: flex; align-items: center; gap: 0.4rem;">
            <span class="item-id">${escapeHtml(m.step.id)}</span>
            <span class="item-name">${escapeHtml(m.step.name)}</span>
          </div>
          <span class="item-macro">${escapeHtml(m.macro.name)}</span>
        </div>
      `).join('');

      resultsContainer.style.display = 'flex';

      resultsContainer.querySelectorAll('.search-result-item').forEach(item => {
        item.addEventListener('click', () => {
          const sId = item.dataset.stepId;
          focusAndCenterStep(sId);
          resultsContainer.style.display = 'none';
        });
      });
    };

    searchInput.addEventListener('input', handleSearch);
    searchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        const first = resultsContainer.querySelector('.search-result-item');
        if (first) {
          focusAndCenterStep(first.dataset.stepId);
          resultsContainer.style.display = 'none';
        }
      } else if (e.key === 'Escape') {
        resultsContainer.style.display = 'none';
      }
    });

    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        searchInput.value = '';
        resultsContainer.style.display = 'none';
        clearBtn.style.display = 'none';
        searchInput.focus();
      });
    }

    document.addEventListener('click', (e) => {
      if (!searchInput.contains(e.target) && !resultsContainer.contains(e.target)) {
        resultsContainer.style.display = 'none';
      }
    });
  }

  // ==========================================
  // 4. AUTOMATIC GEMBA WALK VOICE ENGINE
  // ==========================================

  // Helper to convert digits or Spanish number words to integer
  function parseSpanishNumber(str) {
    if (!str) return null;
    const cleaned = str.trim().toLowerCase();

    if (/^\d+$/.test(cleaned)) {
      return parseInt(cleaned, 10);
    }

    const numberMap = {
      'un': 1, 'una': 1, 'uno': 1, '1': 1,
      'dos': 2, '2': 2,
      'tres': 3, '3': 3,
      'cuatro': 4, '4': 4,
      'cinco': 5, '5': 5,
      'seis': 6, '6': 6,
      'siete': 7, '7': 7,
      'ocho': 8, '8': 8,
      'nueve': 9, '9': 9,
      'diez': 10, '10': 10,
      'once': 11, '11': 11,
      'doce': 12, '12': 12,
      'trece': 13, '13': 13,
      'catorce': 14, '14': 14,
      'quince': 15, '15': 15,
      'dieciseis': 16, 'dieciséis': 16, '16': 16,
      'diecisiete': 17, '17': 17,
      'dieciocho': 18, '18': 18,
      'diecinueve': 19, '19': 19,
      'veinte': 20, '20': 20,
      'veintiun': 21, 'veintiún': 21, 'veintiuna': 21, '21': 21,
      'veintidos': 22, 'veintidós': 22, '22': 22,
      'veintitres': 23, 'veintitrés': 23, '23': 23,
      'veinticuatro': 24, '24': 24,
      'veinticinco': 25, '25': 25,
      'treinta': 30, '30': 30,
      'cuarenta': 40, '40': 40,
      'cincuenta': 50, '50': 50,
      'sesenta': 60, '60': 60,
      'setenta': 70, '70': 70,
      'ochenta': 80, '80': 80,
      'noventa': 90, '90': 90,
      'cien': 100, 'ciento': 100, '100': 100,
      'doscientos': 200, '200': 200,
      'quinientos': 500, '500': 500,
      'mil': 1000, '1000': 1000
    };

    return numberMap[cleaned] !== undefined ? numberMap[cleaned] : null;
  }

  // Helper to normalize process names for matching without accents, case or punctuation
  function normalizeProcessName(str) {
    if (!str) return '';
    return str
      .toLowerCase()
      .trim()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "") // remove accents
      .replace(/[^a-z0-9]/g, "");     // remove non-alphanumeric symbols
  }

  // Find matching process by ID or normalized name to avoid duplicate process boxes
  function findMatchingStep(procName) {
    if (!procName) return { targetStep: null, targetMacro: null };

    const searchTargetRaw = procName.trim();
    const searchTargetNorm = normalizeProcessName(procName);

    if (!searchTargetNorm) return { targetStep: null, targetMacro: null };

    for (const macro of appState.macroprocesses) {
      for (const step of macro.steps) {
        const stepIdNorm = normalizeProcessName(step.id);
        const stepNameNorm = normalizeProcessName(step.name);

        // 1. Match by ID (e.g. P001, P005)
        if (stepIdNorm === searchTargetNorm || step.id.toLowerCase() === searchTargetRaw.toLowerCase()) {
          return { targetStep: step, targetMacro: macro };
        }

        // 2. Match by exact normalized process name
        if (stepNameNorm === searchTargetNorm) {
          return { targetStep: step, targetMacro: macro };
        }

        // 3. Match by partial/substring normalized name (min 3 chars)
        if (searchTargetNorm.length >= 3 && stepNameNorm.length >= 3) {
          if (stepNameNorm.includes(searchTargetNorm) || searchTargetNorm.includes(stepNameNorm)) {
            return { targetStep: step, targetMacro: macro };
          }
        }
      }
    }

    return { targetStep: null, targetMacro: null };
  }

  /**
   * Parse spoken text for Process, WIP, and Observation/Kaizen.
   * Separates Process Name, WIP Quantity, and Observation cleanly.
   */
  function parseGembaPhrase(rawText) {
    if (!rawText) return null;
    let text = rawText.trim();
    if (!text) return null;

    let detectedProc = '';
    let detectedWip = 0;
    let hasWip = false;
    let detectedObs = '';

    const obsKeywords = [
      'área de oportunidad', 'area de oportunidad', 'oportunidad',
      'falsos rechazos', 'falso rechazo', 'cuello de botella',
      'retrabajo', 'scrap', 'defecto', 'desperdicio', 'espera', 'falla', 'muda'
    ];

    // 1. Search for observation keyword position in raw text
    let obsMatchIndex = -1;
    let obsMatchedKeyword = '';

    const textLower = text.toLowerCase();
    for (const kw of obsKeywords) {
      const idx = textLower.indexOf(kw);
      if (idx !== -1) {
        if (obsMatchIndex === -1 || idx < obsMatchIndex) {
          obsMatchIndex = idx;
          obsMatchedKeyword = kw;
        }
      }
    }

    let textForProcAndWip = text;
    if (obsMatchIndex !== -1) {
      textForProcAndWip = text.substring(0, obsMatchIndex).trim();
      let rawObsText = text.substring(obsMatchIndex + obsMatchedKeyword.length).trim();

      if (rawObsText) {
        rawObsText = rawObsText.replace(/^(con|de|en|por)\s+/i, '');
        detectedObs = rawObsText.charAt(0).toUpperCase() + rawObsText.slice(1);
      } else {
        detectedObs = obsMatchedKeyword.charAt(0).toUpperCase() + obsMatchedKeyword.slice(1);
      }
    }

    // 2. Search for WIP quantity and unit inside textForProcAndWip
    const numWordsPattern = "(\\d+|un|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|trece|catorce|quince|dieciséis|dieciseis|diecisiete|dieciocho|diecinueve|veinte|veintiún|veintiun|veintiuna|veintidós|veintidos|veintitrés|veintitres|treinta|cuarenta|cincuenta|sesenta|setenta|ochenta|noventa|cien|ciento|doscientos|quinientos|mil)";
    const unitWordsPattern = "(piezas?|pzas?|pza|unidades?|unidad|uds?|ud|pcs?|pc|wip|partes?|parte)";

    const wipWithUnitRegex = new RegExp(`\\b${numWordsPattern}\\b\\s*\\b${unitWordsPattern}\\b`, 'i');
    const wipMatch = textForProcAndWip.match(wipWithUnitRegex);

    if (wipMatch) {
      hasWip = true;
      const numVal = parseSpanishNumber(wipMatch[1]);
      detectedWip = numVal !== null ? numVal : parseInt(wipMatch[1], 10) || 0;

      const matchIndex = wipMatch.index;
      const matchLength = wipMatch[0].length;

      const beforeText = textForProcAndWip.substring(0, matchIndex).trim();
      const afterText = textForProcAndWip.substring(matchIndex + matchLength).trim();

      if (beforeText) {
        detectedProc = beforeText;
      } else if (afterText) {
        detectedProc = afterText;
      }
    } else {
      // Check for standalone number in textForProcAndWip
      const standaloneNumRegex = new RegExp(`\\b${numWordsPattern}\\b`, 'i');
      const numMatch = textForProcAndWip.match(standaloneNumRegex);

      if (numMatch) {
        const numVal = parseSpanishNumber(numMatch[1]);
        if (numVal !== null) {
          hasWip = true;
          detectedWip = numVal;
          const matchIndex = numMatch.index;
          const matchLength = numMatch[0].length;

          const beforeText = textForProcAndWip.substring(0, matchIndex).trim();
          const afterText = textForProcAndWip.substring(matchIndex + matchLength).trim();

          if (beforeText) {
            detectedProc = beforeText;
          } else if (afterText) {
            detectedProc = afterText;
          }
        }
      } else {
        detectedProc = textForProcAndWip;
      }
    }

    // 3. Clean process name: remove any leftover prefix/suffix noise, numbers or unit words
    if (detectedProc) {
      detectedProc = detectedProc
        .replace(/^(crear|agregar)\s+proceso\s+/i, '')
        .replace(/^proceso\s+/i, '')
        .replace(new RegExp(`^${numWordsPattern}\\s*`, 'i'), '')
        .replace(new RegExp(`\\s*${numWordsPattern}$`, 'i'), '')
        .replace(new RegExp(`^${unitWordsPattern}\\s*`, 'i'), '')
        .replace(new RegExp(`\\s*${unitWordsPattern}$`, 'i'), '')
        .replace(/\b(con|de)\s*$/i, '')
        .replace(/\s+/g, ' ')
        .trim();
    }

    return {
      procName: detectedProc,
      wip: detectedWip,
      hasWip: hasWip,
      obs: detectedObs
    };
  }

  /**
   * Execute automatic action from parsed Gemba phrase.
   * Updates existing process or creates new process. Avoids duplicate process boxes!
   */
  function executeGembaCommand(parsed) {
    if (!parsed || !parsed.procName) {
      updateGembaStatus("No se detectó un nombre de proceso en la frase.", "warning");
      return;
    }

    // Detect if spoken phrase explicitly starts with or is a valid Process ID (e.g. "P001", "P003 Horno Reflow")
    let spokenValidId = '';
    let cleanSpokenName = parsed.procName.trim();
    const explicitIdMatch = cleanSpokenName.match(/^(P\s*0*\d+)\b(?:\s*[-:]?\s*(.*))?$/i);
    if (explicitIdMatch) {
      spokenValidId = normalizeProcessId(explicitIdMatch[1].replace(/\s+/g, ''));
      const restName = (explicitIdMatch[2] || '').trim();
      cleanSpokenName = restName || spokenValidId;
    }

    // Search for existing process in VSM (by explicit spoken ID first, then by normalized name)
    let { targetStep } = spokenValidId ? findMatchingStep(spokenValidId) : { targetStep: null };
    if (!targetStep) {
      ({ targetStep } = findMatchingStep(cleanSpokenName));
    }

    let isNewProcess = false;
    let autoSyncedFromMaster = false;
    let stepToUpdate = targetStep;

    if (stepToUpdate) {
      // Process EXISTS: update WIP and observation on existing process box (NO DUPLICATES)
      if (parsed.hasWip) {
        stepToUpdate.wip = Math.max(0, parseInt(parsed.wip, 10) || 0);
      }
      if (parsed.obs) {
        stepToUpdate.opportunity = parsed.obs;
      }
    } else {
      // Process DOES NOT EXIST: automatically create process box
      isNewProcess = true;

      // Determine unique valid ID (use spoken valid ID if unused, else generate next sequential P00X)
      const usedIds = new Set();
      appState.macroprocesses.forEach(m => m.steps.forEach(s => usedIds.add(normalizeProcessId(s.id))));

      let assignedId = (spokenValidId && !usedIds.has(spokenValidId))
        ? spokenValidId
        : generateNextStepId();

      stepToUpdate = {
        id: assignedId,
        name: cleanSpokenName,
        cycleTime: 45,
        hc: 1,
        uph: 80,
        dailyCapacity: null,
        yield: 99.5,
        uptime: 100,
        downtime: 0,
        taktImage: null,
        wip: parsed.hasWip ? Math.max(0, parseInt(parsed.wip, 10) || 0) : 0,
        scrap: 0.5,
        leadTime: null,
        opportunity: parsed.obs || '',
        isInspection: false,
        vaType: "VA",
        manuallyModified: false,
        stdSyncStatus: null
      };

      // Mejora adicional: "Sincronización Automática"
      // When enabled and step has a valid ID (P001, P002...), load real metrics from Excel DB automatically!
      if (appState.autoSyncStdTimes && Array.isArray(appState.standardTimesDatabase) && appState.standardTimesDatabase.length > 0) {
        const hasValidId = /^P\d+$/i.test(stepToUpdate.id);
        if (hasValidId) {
          // If user explicitly spoke an ID (e.g. "P001"), prioritize ID; if user spoke only a name, check name first so we also adopt its master ID if free, then fallback to assigned ID
          const preferName = !spokenValidId;
          const { record } = findMasterStandardRecordForStep(stepToUpdate.id, cleanSpokenName, preferName);
          if (record) {
            if (!spokenValidId && record.normId && !usedIds.has(record.normId)) {
              stepToUpdate.id = record.normId;
            }
            applyStandardRecordToStep(stepToUpdate, record, { preserveGembaWipAndObs: true });
            autoSyncedFromMaster = true;
          } else {
            stepToUpdate.stdSyncStatus = 'unmatched';
          }
        }
      }

      // Push to first macroprocess or create one
      if (appState.macroprocesses.length === 0) {
        appState.macroprocesses.push({
          name: "1. Procesos de Planta",
          collapsed: false,
          steps: []
        });
      }
      appState.macroprocesses[0].steps.push(stepToUpdate);
    }

    // Render VSM canvas automatically
    renderVSM();

    // Update real-time detection monitor slots
    updateLiveMonitorUI(stepToUpdate.name, stepToUpdate.wip, stepToUpdate.opportunity);

    // Update status message
    if (isNewProcess) {
      const syncMsg = autoSyncedFromMaster
        ? ` [✅ Tiempos Estándar cargados: CT=${formatNum(stepToUpdate.cycleTime, 2)}s, UPH=${formatNum(stepToUpdate.uph, 2)}, HC=${formatNum(stepToUpdate.hc, 2)}]`
        : '';
      updateGembaStatus(`Proceso "${stepToUpdate.name}" (${stepToUpdate.id}) CREADO con WIP=${stepToUpdate.wip}${syncMsg}`, "success");
    } else {
      updateGembaStatus(`Proceso "${stepToUpdate.name}" (${stepToUpdate.id}) ACTUALIZADO con WIP=${stepToUpdate.wip} y Obs="${stepToUpdate.opportunity || 'Sin obs'}"`, "success");
    }
  }

  // Update Live Monitor Display Slots
  function updateLiveMonitorUI(procName, wipVal, obsText) {
    const elProc = document.getElementById('monitor-detected-proc');
    const elWip = document.getElementById('monitor-detected-wip');
    const elObs = document.getElementById('monitor-detected-obs');

    const floatProc = document.getElementById('floating-chip-proc');
    const floatWip = document.getElementById('floating-chip-wip');
    const floatObs = document.getElementById('floating-chip-obs');

    const pStr = procName || '--';
    const wStr = wipVal !== undefined ? `${wipVal} piezas` : '--';
    const oStr = obsText || '--';

    if (elProc) elProc.textContent = pStr;
    if (elWip) elWip.textContent = wStr;
    if (elObs) elObs.textContent = oStr;

    if (floatProc) floatProc.textContent = pStr;
    if (floatWip) floatWip.textContent = wStr;
    if (floatObs) floatObs.textContent = oStr;
  }

  // Update Gemba Status Message
  function updateGembaStatus(msg, type = "normal") {
    const statusEl = document.getElementById('gemba-status');
    const floatStatusEl = document.getElementById('floating-gemba-status');

    if (statusEl) {
      statusEl.textContent = msg;
      statusEl.style.color = type === "success" ? "var(--color-green)" : type === "warning" ? "var(--color-amber)" : "var(--text-muted)";
    }
    if (floatStatusEl) {
      floatStatusEl.textContent = msg;
      floatStatusEl.style.color = type === "success" ? "var(--color-green)" : type === "warning" ? "var(--color-amber)" : "var(--color-green)";
    }
  }

  // Handle Voice Assistant Toggle (Iniciar / Pausar / Continuar Gemba Walk)
  function setupSpeechRecognition() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

    if (!SpeechRecognition) {
      updateGembaStatus("Web Speech API no soportada en este navegador. Usa el cuadro de texto para ingresar comandos de voz simulados.", "warning");
      return;
    }

    try {
      const recognition = new SpeechRecognition();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = 'es-MX';

      let lastProcessedPhrase = '';

      recognition.onstart = () => {
        appState.gembaActive = true;
        appState.gembaPaused = false;
        updateGembaUIState('active');
        updateGembaStatus("Escuchando... habla cualquier frase (ej: 'SPI Bot 20 piezas falsos rechazos')", "success");
      };

      recognition.onresult = (event) => {
        let interimTranscript = '';
        let finalTranscript = '';

        for (let i = event.resultIndex; i < event.results.length; ++i) {
          const transcript = event.results[i][0].transcript;
          if (event.results[i].isFinal) {
            finalTranscript += transcript;
          } else {
            interimTranscript += transcript;
          }
        }

        const currentText = finalTranscript || interimTranscript;
        updateLiveTranscriptText(currentText);

        // Preview live parsing in monitor
        if (currentText) {
          const parsed = parseGembaPhrase(currentText);
          if (parsed && parsed.procName) {
            updateLiveMonitorUI(parsed.procName, parsed.wip, parsed.obs);
          }
        }

        // Process final speech phrase immediately
        if (finalTranscript && finalTranscript.trim() !== lastProcessedPhrase) {
          lastProcessedPhrase = finalTranscript.trim();
          const parsed = parseGembaPhrase(lastProcessedPhrase);
          if (parsed && parsed.procName) {
            executeGembaCommand(parsed);
          }
          // Reset transcript display for next phrase
          setTimeout(() => {
            updateLiveTranscriptText("Esperando comando de voz...");
          }, 2500);
        } else {
          // Restart silence timer for automatic execution
          resetSilenceTimer(currentText);
        }
      };

      recognition.onerror = (event) => {
        console.warn("Speech recognition error:", event.error);
        if (event.error === 'no-speech') {
          updateGembaStatus("No se detectó habla. Sigo escuchando...", "normal");
        } else if (event.error === 'not-allowed') {
          updateGembaStatus("Permiso de micrófono denegado. Permite el acceso al micrófono en tu navegador.", "warning");
          stopGembaWalk();
        }
      };

      recognition.onend = () => {
        // Auto-restart if active and not manually stopped
        if (appState.gembaActive && !appState.gembaPaused) {
          try {
            recognition.start();
          } catch (e) {
            // Already started
          }
        } else {
          updateGembaUIState(appState.gembaPaused ? 'paused' : 'inactive');
        }
      };

      appState.speechRecognition = recognition;
    } catch (e) {
      console.error("Error setting up Speech Recognition:", e);
    }
  }

  // 2-second silence timer progress indicator
  function resetSilenceTimer(currentText) {
    const silenceContainer = document.getElementById('silence-indicator');
    const silenceFill = document.getElementById('silence-bar-fill');
    const silenceCountdown = document.getElementById('silence-countdown');

    if (!currentText || currentText.trim().length === 0) {
      if (silenceContainer) silenceContainer.style.display = 'none';
      if (appState.silenceInterval) clearInterval(appState.silenceInterval);
      return;
    }

    if (silenceContainer) silenceContainer.style.display = 'flex';
    appState.silenceRemainingMs = 2000;

    if (appState.silenceInterval) clearInterval(appState.silenceInterval);

    appState.silenceInterval = setInterval(() => {
      appState.silenceRemainingMs -= 100;
      const pct = (appState.silenceRemainingMs / 2000) * 100;
      if (silenceFill) silenceFill.style.width = `${pct}%`;
      if (silenceCountdown) silenceCountdown.textContent = `${(appState.silenceRemainingMs / 1000).toFixed(1)}s`;

      if (appState.silenceRemainingMs <= 0) {
        clearInterval(appState.silenceInterval);
        if (silenceContainer) silenceContainer.style.display = 'none';

        // Process phrase on silence timeout
        const parsed = parseGembaPhrase(currentText);
        if (parsed && parsed.procName) {
          executeGembaCommand(parsed);
        }
      }
    }, 100);
  }

  function updateLiveTranscriptText(text) {
    const elMain = document.getElementById('gemba-live-transcript');
    const elFloat = document.getElementById('floating-gemba-live-transcript');
    if (elMain) elMain.textContent = text || 'Esperando comando de voz...';
    if (elFloat) elFloat.textContent = text || 'Esperando comando de voz...';
  }

  function toggleGembaWalk() {
    if (!appState.gembaActive) {
      startGembaWalk();
    } else {
      stopGembaWalk();
    }
  }

  function startGembaWalk() {
    if (!appState.speechRecognition) {
      setupSpeechRecognition();
    }
    if (appState.speechRecognition) {
      try {
        appState.speechRecognition.start();
        appState.gembaActive = true;
        appState.gembaPaused = false;
        updateGembaUIState('active');
      } catch (e) {
        console.log("Recognition already active", e);
      }
    }
  }

  function stopGembaWalk() {
    appState.gembaActive = false;
    appState.gembaPaused = true;
    if (appState.speechRecognition) {
      try {
        appState.speechRecognition.stop();
      } catch (e) { }
    }
    updateGembaUIState('paused');
    updateGembaStatus("Gemba Walk pausado. Haz clic en 'Continuar Gemba Walk' para reactivar.", "normal");
  }

  function updateGembaUIState(state) {
    const mainBtn = document.getElementById('btn-gemba-toggle');
    const mainIcon = document.getElementById('gemba-toggle-icon');
    const mainText = document.getElementById('gemba-toggle-text');
    const mainBadge = document.getElementById('recording-badge');
    const mainBadgeText = document.getElementById('recording-badge-text');

    const floatBtn = document.getElementById('btn-floating-gemba-toggle');
    const floatIcon = document.getElementById('floating-gemba-icon');
    const floatText = document.getElementById('floating-gemba-text');
    const floatBadge = document.getElementById('floating-recording-badge');
    const floatBadgeText = document.getElementById('floating-recording-badge-text');

    if (state === 'active') {
      if (mainText) mainText.textContent = "Pausar Gemba Walk";
      if (mainIcon) mainIcon.setAttribute('data-lucide', 'pause');
      if (mainBadge) mainBadge.className = 'badge-active';
      if (mainBadgeText) mainBadgeText.textContent = 'Escuchando';

      if (floatText) floatText.textContent = "Pausar Gemba Walk";
      if (floatIcon) floatIcon.setAttribute('data-lucide', 'pause');
      if (floatBadge) floatBadge.className = 'badge-active';
      if (floatBadgeText) floatBadgeText.textContent = 'Escuchando';
    } else if (state === 'paused') {
      if (mainText) mainText.textContent = "Continuar Gemba Walk";
      if (mainIcon) mainIcon.setAttribute('data-lucide', 'play');
      if (mainBadge) mainBadge.className = 'badge-paused';
      if (mainBadgeText) mainBadgeText.textContent = 'Pausado';

      if (floatText) floatText.textContent = "Continuar Gemba Walk";
      if (floatIcon) floatIcon.setAttribute('data-lucide', 'play');
      if (floatBadge) floatBadge.className = 'badge-paused';
      if (floatBadgeText) floatBadgeText.textContent = 'Pausado';
    } else {
      if (mainText) mainText.textContent = "Iniciar Gemba Walk";
      if (mainIcon) mainIcon.setAttribute('data-lucide', 'play');
      if (mainBadge) mainBadge.className = 'badge-inactive';
      if (mainBadgeText) mainBadgeText.textContent = 'Apagado';

      if (floatText) floatText.textContent = "Iniciar Gemba Walk";
      if (floatIcon) floatIcon.setAttribute('data-lucide', 'play');
      if (floatBadge) floatBadge.className = 'badge-inactive';
      if (floatBadgeText) floatBadgeText.textContent = 'Apagado';
    }

    if (window.lucide) window.lucide.createIcons();
  }

  // ==========================================
  // 5. MICROPHONE HARDWARE TESTER (AUDIO API)
  // ==========================================

  function toggleMicrophoneTest() {
    const bar = document.getElementById('audio-level-bar');
    const container = document.getElementById('audio-level-container');
    const btn = document.getElementById('btn-test-mic');

    if (appState.micTesting) {
      // Stop mic test
      appState.micTesting = false;
      if (appState.micStream) {
        appState.micStream.getTracks().forEach(track => track.stop());
      }
      if (container) container.style.display = 'none';
      if (btn) btn.innerHTML = `<i data-lucide="activity"></i> Probar Micrófono`;
      if (window.lucide) window.lucide.createIcons();
      return;
    }

    // Start mic test via Web Audio API
    navigator.mediaDevices.getUserMedia({ audio: true })
      .then(stream => {
        appState.micStream = stream;
        appState.micTesting = true;

        if (container) container.style.display = 'block';
        if (btn) btn.innerHTML = `<i data-lucide="square"></i> Detener Prueba`;
        if (window.lucide) window.lucide.createIcons();

        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        appState.audioContext = new AudioCtx();
        const source = appState.audioContext.createMediaStreamSource(stream);
        appState.analyser = appState.audioContext.createAnalyser();
        appState.analyser.fftSize = 256;
        source.connect(appState.analyser);

        const dataArray = new Uint8Array(appState.analyser.frequencyBinCount);

        function updateLevel() {
          if (!appState.micTesting) return;
          appState.analyser.getByteFrequencyData(dataArray);

          let sum = 0;
          for (let i = 0; i < dataArray.length; i++) {
            sum += dataArray[i];
          }
          const average = sum / dataArray.length;
          const levelPct = Math.min(100, Math.round((average / 128) * 100));

          if (bar) bar.style.width = `${levelPct}%`;

          requestAnimationFrame(updateLevel);
        }
        updateLevel();
      })
      .catch(err => {
        alert("No se pudo acceder al micrófono: " + err.message);
      });
  }

  // ==========================================
  // 6. UNIVERSAL EXCEL LOADER & SMART MAPPER ENGINE
  // ==========================================

  // Target VSM Fields Definition with Known Aliases (Strict ID + Full Lean Metrics incl. Downtime, Takt Image, VA/NVA)
  const VSM_MAPPING_FIELDS = [
    {
      key: 'id',
      label: 'ID del Proceso (P001, P002...)',
      panelLabel: 'ID',
      showInDetectedPanel: true,
      isNumeric: false,
      aliases: [
        'id', 'id unico', 'id único', 'process id', 'step id', 'id proceso', 'id de proceso',
        'codigo', 'código', 'code', 'no', 'no.', 'num', 'numero', 'número',
        'numero de proceso', 'número de proceso', 'secuencia', 'sequence', 'seq', 'orden', 'item', '#'
      ]
    },
    {
      key: 'proceso',
      label: 'Proceso / Estación (Solo nuevos)',
      panelLabel: 'Proceso',
      showInDetectedPanel: true,
      isNumeric: false,
      aliases: [
        'process', 'operation', 'station', 'process name', 'operacion', 'operación',
        'proceso', 'nombre del proceso', 'nombre proceso', 'estacion', 'estación',
        'workstation', 'step', 'etapa', 'actividad', 'maquina', 'máquina', 'station name'
      ]
    },
    {
      key: 'ct',
      label: 'CT / Std Time (s)',
      panelLabel: 'CT / Std Time',
      showInDetectedPanel: true,
      isNumeric: true,
      aliases: [
        'std time', 'std. time', 'standard time', 'std_time', 'tiempo estandar', 'tiempo estándar',
        't estandar', 't. estandar', 'ct', 'cycle time', 'tiempo ciclo', 'tiempo de ciclo',
        't ciclo', 't. ciclo', 'ct (s)', 'ct (seg)', 'ciclo ct (s)', 'ciclo', 'cycletime', 'c/t', 'cycle_time'
      ]
    },
    {
      key: 'hc',
      label: 'HC (H.C. / Headcount)',
      panelLabel: 'HC',
      showInDetectedPanel: true,
      isNumeric: true,
      aliases: [
        'h.c.', 'hc', 'h.c', 'headcount', 'head count', 'head count (hc)', 'operators',
        'manpower', 'operadores', 'operarios', 'personal', 'mod', 'personas',
        'workers', 'tripulacion', 'tripulación'
      ]
    },
    {
      key: 'uph',
      label: 'UPH (Units Per Hour)',
      panelLabel: 'UPH',
      showInDetectedPanel: true,
      isNumeric: true,
      aliases: [
        'uph', 'units per hour', 'unidades por hora', 'pzas/h', 'piezas por hora',
        'uph (pzas/h)', 'pph', 'output/hr', 'output per hour', 'capacidad hora', 'rate'
      ]
    },
    {
      key: 'dailyCapacity',
      label: 'Capacidad Diaria (UPH al día)',
      panelLabel: 'UPH al día',
      showInDetectedPanel: true,
      isNumeric: true,
      aliases: [
        'uph al dia', 'uph al día', 'capacidad diaria', 'daily capacity', 'capacidad/dia',
        'capacidad por dia', 'capacidad por día', 'capacidad dia', 'capacidad día',
        'output diario', 'daily output', 'piezas por dia', 'pzas/dia', 'uds/dia', 'uph/dia', 'uph dia'
      ]
    },
    {
      key: 'yield',
      label: 'Yield / FPY (%)',
      panelLabel: 'Yield',
      showInDetectedPanel: true,
      isNumeric: true,
      aliases: [
        'yield', 'fpy', 'first pass yield', 'calidad', 'calidad (%)', 'yield (%)',
        'quality', 'rendimiento', 'ok %', '% calidad', 'ftq', 'first time quality'
      ]
    },
    {
      key: 'uptime',
      label: 'Uptime / Availability (%)',
      panelLabel: 'Uptime',
      showInDetectedPanel: true,
      isNumeric: true,
      aliases: [
        'uptime', 'availability', 'oee availability', 'disponibilidad', 'uptime (%)',
        'disponibilidad (%)', 'oee', '% activo', 'machine availability'
      ]
    },
    {
      key: 'downtime',
      label: 'Downtime (%)',
      panelLabel: 'Downtime',
      showInDetectedPanel: true,
      isNumeric: true,
      aliases: [
        'downtime', 'down time', 'dt', 'downtime (%)', 'downtime %', 'paro', 'paros',
        'tiempo muerto', 'tiempo de paro', 'paro (%)', 'unplanned downtime',
        'inactividad', 'parada', 'paradas', 'down_time'
      ]
    },
    {
      key: 'taktImage',
      label: 'Takt Image (%)',
      panelLabel: 'Takt Image',
      showInDetectedPanel: true,
      isNumeric: true,
      aliases: [
        'takt image', 'takt img', 'takt_image', 'taktimage', 'imagen takt',
        'takt image (%)', 'takt img (%)', 'takt %', 'takt ratio', '% takt',
        'ct/takt', 'takt_img', 'takt'
      ]
    },
    {
      key: 'vaType',
      label: 'Tipo Operación (VA/NVA)',
      panelLabel: 'VA/NVA',
      showInDetectedPanel: true,
      isNumeric: false,
      aliases: [
        'va/nva', 'va_nva', 'va nva', 'va-nva', 'tipo', 'tipo operacion', 'tipo operación',
        'clasificacion', 'clasificación', 'value added', 'valor añadido', 'valor agregado',
        'inspeccion', 'inspección', 'va', 'nva'
      ]
    },
    {
      key: 'wip',
      label: 'WIP (Inventario)',
      panelLabel: 'WIP',
      showInDetectedPanel: true,
      isNumeric: true,
      aliases: [
        'wip', 'inventory', 'buffer', 'queue', 'inventario', 'wip (uds)',
        'en proceso', 'piezas', 'unidades', 'stock', 'acumulado', 'wip anterior'
      ]
    },
    {
      key: 'scrap',
      label: 'Scrap / Defectos (%)',
      panelLabel: 'Scrap',
      showInDetectedPanel: true,
      isNumeric: true,
      aliases: [
        'scrap', 'reject', 'defects', 'rechazo', 'rechazos', 'defectos',
        'merma', 'scrap (%)', 'desperdicio', 'ng', 'piezas malas', 'rejects', 'scrap rate'
      ]
    },
    {
      key: 'leadTime',
      label: 'Lead Time (LT días)',
      panelLabel: 'Lead Time',
      showInDetectedPanel: true,
      isNumeric: true,
      aliases: [
        'lead time', 'lt', 'l.t.', 'leadtime', 'tiempo de entrega', 'tiempo espera',
        'wait time', 'dias', 'días', 'days', 'plt', 'lead time (dias)', 'lead time (días)'
      ]
    },
    {
      key: 'macroproceso',
      label: 'Macroproceso / Área',
      panelLabel: 'Macroproceso',
      showInDetectedPanel: false,
      isNumeric: false,
      aliases: [
        'macroproceso', 'macroprocess', 'area', 'área', 'grupo', 'linea', 'línea',
        'departamento', 'family', 'celda', 'etapa macro'
      ]
    },
    {
      key: 'opportunity',
      label: 'Kaizen Burst / Observación',
      panelLabel: 'Kaizen',
      showInDetectedPanel: false,
      isNumeric: false,
      aliases: [
        'observacion', 'observación', 'observaciones', 'kaizen', 'kaizen burst',
        'oportunidad', 'observación / kaizen', 'observaciones / kaizen',
        'comentarios', 'notas', 'notes', 'muda', 'problema', 'remarks'
      ]
    }
  ];

  // Built-in Mapping Presets (Requirement 5)
  const DEFAULT_MAPPING_PRESETS = {
    'Configuración SMT': {
      id: ['ID', 'Step ID', 'ID Proceso', 'No.', 'Secuencia'],
      proceso: ['Process', 'Station', 'Proceso', 'Process Name', 'Operacion'],
      ct: ['CT', 'Cycle Time', 'CT (seg)', 'Tiempo Ciclo'],
      hc: ['HC', 'Operators', 'Headcount', 'H.C.'],
      uph: ['UPH', 'Units Per Hour', 'Pzas/h'],
      yield: ['FPY', 'First Pass Yield', 'Yield', 'Calidad (%)'],
      uptime: ['Uptime', 'OEE Availability', 'Availability', 'Uptime (%)'],
      downtime: ['Downtime', 'Down Time', 'Downtime (%)', 'Paro (%)', 'DT'],
      taktImage: ['Takt Image', 'Takt Img', 'Takt %', 'Takt Image (%)'],
      vaType: ['VA/NVA', 'Tipo', 'Clasificación'],
      wip: ['WIP', 'Buffer', 'Inventory', 'WIP (uds)'],
      scrap: ['Scrap', 'Reject', 'Defects', 'Scrap (%)'],
      leadTime: ['Lead Time', 'LT', 'Días'],
      macroproceso: ['Macroproceso', 'Area', 'Línea'],
      opportunity: ['Kaizen Burst', 'Observación / Kaizen', 'Notes']
    },
    'Configuración Backend': {
      id: ['ID', 'No', 'Orden', 'Codigo'],
      proceso: ['Operation', 'Operacion', 'Estación', 'Workstation', 'Proceso'],
      ct: ['Tiempo Ciclo', 'Cycle Time', 'CT', 'Ciclo (s)'],
      hc: ['Manpower', 'Headcount', 'Operadores', 'HC'],
      uph: ['Units Per Hour', 'UPH', 'Capacidad Hora'],
      yield: ['Yield', 'First Pass Yield', 'FPY', 'Calidad'],
      uptime: ['Availability', 'Disponibilidad', 'Uptime'],
      downtime: ['Downtime', 'Tiempo Muerto', 'Paros', 'Paro (%)'],
      taktImage: ['Takt Image', 'Takt Img', 'Imagen Takt', 'Takt %'],
      vaType: ['VA/NVA', 'Tipo'],
      wip: ['Queue', 'Inventory', 'WIP', 'Acumulado'],
      scrap: ['Defects', 'Rechazos', 'Scrap', 'Merma'],
      leadTime: ['LT', 'Lead Time', 'Tiempo Espera'],
      macroproceso: ['Departamento', 'Grupo', 'Macroproceso'],
      opportunity: ['Observaciones', 'Problema', 'Kaizen']
    },
    'Configuración Manual': {}
  };

  const PRESET_STORAGE_KEY = 'toyota_vsm_excel_mapping_presets_v1';

  function getSavedPresets() {
    let customPresets = {};
    try {
      const raw = localStorage.getItem(PRESET_STORAGE_KEY);
      if (raw) customPresets = JSON.parse(raw) || {};
    } catch (e) {
      console.warn('Error loading presets from localStorage:', e);
    }
    return { ...DEFAULT_MAPPING_PRESETS, ...customPresets };
  }

  function isCustomPreset(presetName) {
    return presetName && presetName !== 'auto' && !DEFAULT_MAPPING_PRESETS.hasOwnProperty(presetName);
  }

  function populatePresetSelect(selectedValue = 'auto') {
    const selectEl = document.getElementById('mapping-preset-select');
    const deleteBtn = document.getElementById('btn-delete-preset');
    if (!selectEl) return;

    const allPresets = getSavedPresets();
    selectEl.innerHTML = `<option value="auto">⚡ Auto-Detección Inteligente</option>`;

    Object.keys(allPresets).forEach(name => {
      const icon = name === 'Configuración SMT' ? '📦 '
        : name === 'Configuración Backend' ? '🔧 '
        : name === 'Configuración Manual' ? '✍️ '
        : '⭐ ';
      const opt = document.createElement('option');
      opt.value = name;
      opt.textContent = `${icon}${name}`;
      selectEl.appendChild(opt);
    });

    if ([...selectEl.options].some(o => o.value === selectedValue)) {
      selectEl.value = selectedValue;
    } else {
      selectEl.value = 'auto';
    }

    if (deleteBtn) {
      deleteBtn.style.display = isCustomPreset(selectEl.value) ? 'inline-flex' : 'none';
    }
  }

  // Normalize text for column matching: ignore case, accents, parenthetical units & punctuation (Requirement 6)
  function normalizeHeaderStr(str, stripUnits = false) {
    if (str === null || str === undefined) return '';
    let s = String(str)
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "") // strip accents
      .trim();

    if (stripUnits) {
      s = s.replace(/\([^)]*\)/g, ' '); // strip (seg), (%), (uds)
    }

    return s
      .replace(/[^a-z0-9#]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  // Compute Sørensen-Dice bigram similarity + Levenshtein similarity between two normalized strings (0..1)
  function computeStringSimilarity(a, b) {
    const s1 = a.replace(/\s+/g, '');
    const s2 = b.replace(/\s+/g, '');
    if (!s1 || !s2) return 0;
    if (s1 === s2) return 1.0;

    // 1. Levenshtein distance ratio
    const len1 = s1.length;
    const len2 = s2.length;
    const matrix = Array.from({ length: len1 + 1 }, () => new Array(len2 + 1).fill(0));
    for (let i = 0; i <= len1; i++) matrix[i][0] = i;
    for (let j = 0; j <= len2; j++) matrix[0][j] = j;

    for (let i = 1; i <= len1; i++) {
      for (let j = 1; j <= len2; j++) {
        const cost = s1[i - 1] === s2[j - 1] ? 0 : 1;
        matrix[i][j] = Math.min(
          matrix[i - 1][j] + 1,
          matrix[i][j - 1] + 1,
          matrix[i - 1][j - 1] + cost
        );
      }
    }
    const maxLen = Math.max(len1, len2);
    const levSim = maxLen > 0 ? (maxLen - matrix[len1][len2]) / maxLen : 0;

    // 2. Bigram Dice similarity
    if (len1 < 2 || len2 < 2) return levSim;
    const bigrams1 = new Map();
    for (let i = 0; i < len1 - 1; i++) {
      const bg = s1.substring(i, i + 2);
      bigrams1.set(bg, (bigrams1.get(bg) || 0) + 1);
    }
    let intersection = 0;
    for (let i = 0; i < len2 - 1; i++) {
      const bg = s2.substring(i, i + 2);
      const count = bigrams1.get(bg) || 0;
      if (count > 0) {
        bigrams1.set(bg, count - 1);
        intersection++;
      }
    }
    const diceSim = (2.0 * intersection) / ((len1 - 1) + (len2 - 1));

    return Math.max(levSim, diceSim);
  }

  /**
   * Evaluate how well an Excel column header matches a VSM target field definition.
   * Returns { score: 0..1, matchType: 'Exacto' | 'Alias' | 'Similaridad' | null }
   */
  function scoreHeaderAgainstField(rawHeader, fieldDef, customAliases = null) {
    if (!rawHeader) return { score: 0, matchType: null };

    const normFull = normalizeHeaderStr(rawHeader, false);
    const normCore = normalizeHeaderStr(rawHeader, true);
    if (!normFull && !normCore) return { score: 0, matchType: null };

    const aliasList = customAliases && customAliases.length > 0
      ? customAliases
      : fieldDef.aliases;

    const normFieldKey = normalizeHeaderStr(fieldDef.key, false);
    const normPanelLabel = normalizeHeaderStr(fieldDef.panelLabel, false);

    // 1. Direct Exact Match with field key or panel label
    if (normFull === normFieldKey || normCore === normFieldKey || normFull === normPanelLabel || normCore === normPanelLabel) {
      return { score: 1.0, matchType: 'Exacto' };
    }

    let bestScore = 0;
    let bestType = null;

    for (const alias of aliasList) {
      const normAliasFull = normalizeHeaderStr(alias, false);
      const normAliasCore = normalizeHeaderStr(alias, true);
      if (!normAliasFull) continue;

      // Exact alias match
      if (normFull === normAliasFull || (normCore && normCore === normAliasCore)) {
        return { score: 0.98, matchType: customAliases ? 'Preset' : 'Alias' };
      }

      // Word / Token containment match (e.g. "CT (Segundos)" contains token "ct", or "Process Name" contains "process")
      const headerTokens = normCore.split(' ');
      const aliasTokens = normAliasCore.split(' ');

      if (normAliasCore.length >= 2 && headerTokens.includes(normAliasCore)) {
        const tokenScore = 0.90;
        if (tokenScore > bestScore) {
          bestScore = tokenScore;
          bestType = 'Alias';
        }
      } else if (normCore.length >= 3 && normAliasCore.length >= 3 && (normCore.includes(normAliasCore) || normAliasCore.includes(normCore))) {
        const subScore = 0.84;
        if (subScore > bestScore) {
          bestScore = subScore;
          bestType = 'Alias';
        }
      }

      // Fuzzy text similarity (Requirement 6)
      const sim = Math.max(
        computeStringSimilarity(normFull, normAliasFull),
        computeStringSimilarity(normCore, normAliasCore)
      );
      if (sim >= 0.68 && sim * 0.85 > bestScore) {
        bestScore = sim * 0.85;
        bestType = 'Similaridad';
      }
    }

    return { score: bestScore, matchType: bestType };
  }

  /**
   * Auto-detect column mapping for the active sheet headers.
   * Assigns highest-confidence matches first so no Excel column is mapped twice automatically.
   */
  function autoDetectColumnMapping(headers, presetName = 'auto') {
    const mapping = {};
    const matchMeta = {};
    VSM_MAPPING_FIELDS.forEach(f => {
      mapping[f.key] = '';
      matchMeta[f.key] = { score: 0, matchType: null };
    });

    if (presetName === 'Configuración Manual') {
      return { mapping, matchMeta };
    }

    const presets = getSavedPresets();
    const presetConfig = (presetName && presetName !== 'auto' && presets[presetName]) ? presets[presetName] : null;

    // Collect all candidate pairs (fieldKey, headerName, score, matchType)
    const candidates = [];

    VSM_MAPPING_FIELDS.forEach(field => {
      const presetAliases = presetConfig && presetConfig[field.key]
        ? (Array.isArray(presetConfig[field.key]) ? presetConfig[field.key] : [presetConfig[field.key]])
        : null;

      headers.forEach(header => {
        if (!header || String(header).trim() === '') return;

        // If preset specifies aliases for this field, check preset first, then fallback to universal aliases
        let res = { score: 0, matchType: null };
        if (presetAliases && presetAliases.length > 0) {
          res = scoreHeaderAgainstField(header, field, presetAliases);
          if (res.score > 0) {
            res.score += 0.05; // prioritize preset match
          }
        }
        if (res.score === 0) {
          res = scoreHeaderAgainstField(header, field, null);
        }

        if (res.score >= 0.58) {
          candidates.push({
            fieldKey: field.key,
            header: String(header),
            score: res.score,
            matchType: res.matchType
          });
        }
      });
    });

    // Sort candidates descending by score
    candidates.sort((a, b) => b.score - a.score);

    const assignedFields = new Set();
    const assignedHeaders = new Set();

    candidates.forEach(cand => {
      if (!assignedFields.has(cand.fieldKey) && !assignedHeaders.has(cand.header)) {
        mapping[cand.fieldKey] = cand.header;
        matchMeta[cand.fieldKey] = { score: cand.score, matchType: cand.matchType };
        assignedFields.add(cand.fieldKey);
        assignedHeaders.add(cand.header);
      }
    });

    return { mapping, matchMeta };
  }

  /**
   * Detect best header row index (0..9) in a 2D array of sheet rows.
   * Allows loading Excel files from any department even if rows 1-3 are title banners!
   */
  function detectBestHeaderRow(aoa) {
    if (!Array.isArray(aoa) || aoa.length === 0) return 0;
    const maxScan = Math.min(10, aoa.length);
    let bestRowIdx = 0;
    let bestTotalScore = -1;

    for (let r = 0; r < maxScan; r++) {
      const row = aoa[r];
      if (!Array.isArray(row)) continue;

      const nonEmptyCells = row.filter(c => c !== null && c !== undefined && String(c).trim() !== '');
      if (nonEmptyCells.length === 0) continue;

      const { matchMeta } = autoDetectColumnMapping(row.map(c => c !== null && c !== undefined ? String(c).trim() : ''), 'auto');
      let rowScore = nonEmptyCells.length * 0.1;
      Object.values(matchMeta).forEach(m => {
        if (m && m.score > 0) rowScore += m.score * 2;
      });

      if (rowScore > bestTotalScore) {
        bestTotalScore = rowScore;
        bestRowIdx = r;
      }
    }

    return bestRowIdx;
  }

  /**
   * Extract headers and object rows from a 2D array (AOA) given a headerRowIdx.
   */
  function extractSheetTableFromAOA(aoa, headerRowIdx = 0) {
    if (!Array.isArray(aoa) || aoa.length === 0) {
      return { headers: [], rows: [] };
    }
    const safeIdx = Math.min(Math.max(0, headerRowIdx), aoa.length - 1);
    const rawHeaderRow = aoa[safeIdx] || [];

    // Ensure unique non-empty header names for every column that has either a header or data
    let maxCols = rawHeaderRow.length;
    for (let r = safeIdx + 1; r < aoa.length; r++) {
      if (Array.isArray(aoa[r]) && aoa[r].length > maxCols) {
        maxCols = aoa[r].length;
      }
    }

    const headers = [];
    const seenHeaders = new Map();
    for (let c = 0; c < maxCols; c++) {
      let colName = rawHeaderRow[c] !== undefined && rawHeaderRow[c] !== null
        ? String(rawHeaderRow[c]).trim()
        : '';
      if (!colName) {
        colName = `Columna_${c + 1}`;
      }
      if (seenHeaders.has(colName)) {
        const count = seenHeaders.get(colName) + 1;
        seenHeaders.set(colName, count);
        colName = `${colName}_${count}`;
      } else {
        seenHeaders.set(colName, 1);
      }
      headers.push(colName);
    }

    const rows = [];
    for (let r = safeIdx + 1; r < aoa.length; r++) {
      const rowArr = aoa[r];
      if (!Array.isArray(rowArr)) continue;

      // Skip completely empty rows
      const hasAnyValue = rowArr.some(cell => cell !== null && cell !== undefined && String(cell).trim() !== '');
      if (!hasAnyValue) continue;

      const rowObj = { __excelRowNum: r + 1 };
      headers.forEach((h, cIdx) => {
        rowObj[h] = rowArr[cIdx] !== undefined ? rowArr[cIdx] : '';
      });
      rows.push(rowObj);
    }

    return { headers, rows };
  }

  /**
   * Open the Universal Excel Loader modal. If a file is passed, parse it immediately.
   */
  function openUniversalExcelModal(file = null) {
    populatePresetSelect('auto');
    const modal = document.getElementById('modal-mapper');
    if (modal) modal.classList.add('active');
    if (window.lucide) window.lucide.createIcons();

    if (file) {
      handleFileUpload(file);
    }
  }

  /**
   * Handle any Excel (.xlsx, .xls) or CSV file uploaded via header button, sidebar dropzone, or modal dropzone.
   */
  function handleFileUpload(file) {
    if (!file) return;

    const fileStatus = document.getElementById('file-status');
    if (fileStatus) {
      fileStatus.className = 'file-status text-xs';
      fileStatus.textContent = `Cargando ${file.name}...`;
    }

    appState.universalFileName = file.name;
    const modal = document.getElementById('modal-mapper');
    if (modal && !modal.classList.contains('active')) {
      modal.classList.add('active');
    }

    const fileNameEl = document.getElementById('universal-file-name');
    const fileMetaEl = document.getElementById('universal-file-meta');
    if (fileNameEl) fileNameEl.textContent = file.name;
    if (fileMetaEl) fileMetaEl.textContent = `Leyendo hojas y analizando columnas automáticamente...`;

    const reader = new FileReader();

    if (file.name.toLowerCase().endsWith('.csv')) {
      reader.onload = (e) => {
        if (window.Papa) {
          const parsed = Papa.parse(e.target.result, { header: false, skipEmptyLines: true });
          const aoa = parsed.data || [];
          appState.universalWorkbook = {
            SheetNames: ['Hoja CSV'],
            __aoaMap: { 'Hoja CSV': aoa }
          };
          appState.universalSheetNames = ['Hoja CSV'];
          setupUniversalWorkbookUI();
          if (fileStatus) {
            fileStatus.className = 'file-status success text-xs';
            fileStatus.textContent = `✓ ${file.name} listo para mapear`;
          }
        }
      };
      reader.readAsText(file);
    } else {
      reader.onload = (e) => {
        if (!window.XLSX) {
          alert('La librería SheetJS (XLSX) no está disponible.');
          return;
        }
        try {
          const data = new Uint8Array(e.target.result);
          const workbook = XLSX.read(data, { type: 'array', cellDates: true, cellNF: true });
          const aoaMap = {};
          workbook.SheetNames.forEach(sheetName => {
            const ws = workbook.Sheets[sheetName];
            const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
            // Convert Excel percentage-formatted numeric cells (e.g. 0.02 with format "0.0%") to true percentage numbers (2)
            if (ws['!ref']) {
              const range = XLSX.utils.decode_range(ws['!ref']);
              for (let R = range.s.r; R <= range.e.r; R++) {
                const rowIdx = R - range.s.r;
                if (!aoa[rowIdx]) continue;
                for (let C = range.s.c; C <= range.e.c; C++) {
                  const colIdx = C - range.s.c;
                  const cellAddr = XLSX.utils.encode_cell({ r: R, c: C });
                  const cell = ws[cellAddr];
                  if (cell && cell.t === 'n' && typeof cell.v === 'number') {
                    const fmt = cell.z || '';
                    if (typeof fmt === 'string' && fmt.includes('%')) {
                      aoa[rowIdx][colIdx] = Number(formatNum(cell.v * 100, 2));
                    }
                  }
                }
              }
            }
            aoaMap[sheetName] = aoa;
          });
          workbook.__aoaMap = aoaMap;

          appState.universalWorkbook = workbook;
          appState.universalSheetNames = workbook.SheetNames || [];
          setupUniversalWorkbookUI();

          if (fileStatus) {
            fileStatus.className = 'file-status success text-xs';
            fileStatus.textContent = `✓ ${file.name} (${appState.universalSheetNames.length} hoja(s))`;
          }
        } catch (err) {
          console.error('Error reading Excel file:', err);
          alert('Error al leer el archivo Excel: ' + err.message);
          if (fileStatus) {
            fileStatus.className = 'file-status error text-xs';
            fileStatus.textContent = `Error en archivo: ${err.message}`;
          }
        }
      };
      reader.readAsArrayBuffer(file);
    }
  }

  /**
   * Populate Sheet Selector, auto-select first non-empty sheet, and trigger sheet load.
   */
  function setupUniversalWorkbookUI() {
    const configRow = document.getElementById('universal-config-row');
    const workspace = document.getElementById('universal-workspace');
    const sheetSelect = document.getElementById('universal-sheet-select');
    const confirmBtn = document.getElementById('btn-confirm-mapping');
    const saveStdDbBtn = document.getElementById('btn-save-std-db-only');

    if (configRow) configRow.style.display = 'grid';
    if (workspace) workspace.style.display = 'block';
    if (confirmBtn) confirmBtn.disabled = false;
    if (saveStdDbBtn) saveStdDbBtn.disabled = false;

    populatePresetSelect('auto');

    if (sheetSelect) {
      sheetSelect.innerHTML = '';
      appState.universalSheetNames.forEach(sName => {
        const aoa = (appState.universalWorkbook && appState.universalWorkbook.__aoaMap[sName]) || [];
        const nonEmptyCount = aoa.filter(r => Array.isArray(r) && r.some(c => String(c).trim() !== '')).length;
        const opt = document.createElement('option');
        opt.value = sName;
        opt.textContent = `${sName} (${Math.max(0, nonEmptyCount - 1)} filas)`;
        sheetSelect.appendChild(opt);
      });

      // Pick first sheet with data
      let defaultSheet = appState.universalSheetNames[0] || '';
      for (const sName of appState.universalSheetNames) {
        const aoa = (appState.universalWorkbook && appState.universalWorkbook.__aoaMap[sName]) || [];
        if (aoa.length > 1) {
          defaultSheet = sName;
          break;
        }
      }
      sheetSelect.value = defaultSheet;
      loadUniversalSheet(defaultSheet, null);
    }
  }

  /**
   * Load a specific sheet from the workbook, detect or apply header row, auto-map columns, validate, and render preview.
   */
  function loadUniversalSheet(sheetName, forcedHeaderRowIdx = null) {
    if (!appState.universalWorkbook || !appState.universalWorkbook.__aoaMap) return;
    appState.universalActiveSheet = sheetName;

    const aoa = appState.universalWorkbook.__aoaMap[sheetName] || [];
    const headerIdx = forcedHeaderRowIdx !== null ? forcedHeaderRowIdx : detectBestHeaderRow(aoa);
    appState.universalHeaderRowIdx = headerIdx;

    // Populate Header Row selector (first 10 rows)
    const headerSelect = document.getElementById('universal-header-row');
    if (headerSelect) {
      headerSelect.innerHTML = '';
      const maxRows = Math.min(10, Math.max(1, aoa.length));
      for (let r = 0; r < maxRows; r++) {
        const previewCells = (aoa[r] || [])
          .filter(c => c !== null && c !== undefined && String(c).trim() !== '')
          .slice(0, 4)
          .join(' | ');
        const opt = document.createElement('option');
        opt.value = r;
        opt.textContent = `Fila ${r + 1}${previewCells ? ': ' + previewCells.substring(0, 42) : ' (Vacía)'}`;
        headerSelect.appendChild(opt);
      }
      headerSelect.value = String(headerIdx);
    }

    const { headers, rows } = extractSheetTableFromAOA(aoa, headerIdx);
    appState.universalHeaders = headers;
    appState.universalRows = rows;

    const fileMetaEl = document.getElementById('universal-file-meta');
    if (fileMetaEl) {
      fileMetaEl.textContent = `Hoja activa: "${sheetName}" • ${headers.length} columnas detectadas • ${rows.length} filas de datos`;
    }

    const presetSelect = document.getElementById('mapping-preset-select');
    const activePreset = presetSelect ? presetSelect.value : 'auto';

    const { mapping, matchMeta } = autoDetectColumnMapping(headers, activePreset);
    appState.universalCurrentMapping = mapping;
    appState.universalMatchMeta = matchMeta;

    refreshUniversalMapperUI();
  }

  /**
   * Refresh Detected Columns Panel, Mapping Dropdowns Table, Live Validation Warnings, and 20-Row Preview Table.
   */
  function refreshUniversalMapperUI() {
    renderDetectedColumnsPanel();
    renderMappingAssistantTable();
    const validationReport = validateUniversalMappedData();
    renderValidationBanner(validationReport);
    renderPreviewTable20Rows(validationReport);
    syncStandardTimesDatabaseFromCurrentSheet();
    if (window.lucide) window.lucide.createIcons();
  }

  // =========================================================================
  // 6.1 STANDARD TIMES DATABASE & GEMBA WALK REAL METRICS SYNC ENGINE
  // =========================================================================

  const STD_DB_STORAGE_KEY = 'toyota_vsm_master_std_times_db_v1';
  const STD_AUTOSYNC_STORAGE_KEY = 'toyota_vsm_std_autosync_enabled_v1';

  function updateStandardDbStatusBadge() {
    const pill = document.getElementById('std-db-status-pill');
    const count = Array.isArray(appState.standardTimesDatabase) ? appState.standardTimesDatabase.length : 0;
    if (pill) {
      pill.textContent = count > 0 ? `Base: ${count} proc.` : 'Base: 0 proc.';
      pill.classList.toggle('db-ready', count > 0);
      pill.title = count > 0
        ? `Base maestra activa con ${count} procesos listos para Aplicar Tiempos Estándar`
        : 'Importa un archivo Excel o CSV para cargar la base maestra de tiempos estándar';
    }
  }

  /**
   * Build / refresh the Master Standard Times Database from the currently loaded Excel/CSV sheet & column mapping.
   */
  function syncStandardTimesDatabaseFromCurrentSheet() {
    const rows = appState.universalRows || [];
    const mapping = appState.universalCurrentMapping || {};
    if (rows.length === 0) return;

    const numericKeys = ['ct', 'hc', 'uph', 'dailyCapacity', 'yield', 'uptime', 'downtime', 'taktImage', 'wip', 'scrap', 'leadTime'];
    const db = [];

    rows.forEach((row) => {
      const rawId = mapping.id && row[mapping.id] !== undefined && row[mapping.id] !== null
        ? String(row[mapping.id]).trim()
        : '';
      const rawName = mapping.proceso && row[mapping.proceso] !== undefined && row[mapping.proceso] !== null
        ? String(row[mapping.proceso]).trim()
        : '';

      const kpis = {};
      let hasAnyKpi = false;
      numericKeys.forEach(k => {
        const col = mapping[k];
        if (col && row[col] !== undefined && row[col] !== null && String(row[col]).trim() !== '') {
          const parsed = parseAndValidateNumericCell(row[col], k);
          kpis[k] = parsed.value;
          if (parsed.value !== null) hasAnyKpi = true;
        } else {
          kpis[k] = null;
        }
      });

      if (!rawId && !rawName && !hasAnyKpi) return;

      const vaRaw = mapping.vaType && row[mapping.vaType] !== undefined && row[mapping.vaType] !== null
        ? String(row[mapping.vaType]).trim()
        : null;
      const opportunity = mapping.opportunity && row[mapping.opportunity] !== undefined && row[mapping.opportunity] !== null
        ? String(row[mapping.opportunity]).trim()
        : null;

      db.push({
        rawId,
        normId: rawId ? normalizeProcessId(rawId) : '',
        name: rawName,
        normName: rawName ? normalizeProcessName(rawName) : '',
        ct: kpis.ct,
        hc: kpis.hc,
        uph: kpis.uph,
        dailyCapacity: kpis.dailyCapacity,
        yield: kpis.yield,
        uptime: kpis.uptime,
        downtime: kpis.downtime,
        taktImage: kpis.taktImage,
        wip: kpis.wip,
        scrap: kpis.scrap,
        leadTime: kpis.leadTime,
        vaType: parseVaNvaValue(vaRaw),
        opportunity
      });
    });

    if (db.length > 0) {
      appState.standardTimesDatabase = db;
      try {
        localStorage.setItem(STD_DB_STORAGE_KEY, JSON.stringify(db));
      } catch (e) { }
      updateStandardDbStatusBadge();
    }
  }

  /**
   * Search Master Standard Times Database for a VSM process box (Req 2):
   * - Priority 1: Match by Process ID (P001, P002, P003...)
   * - Priority 2: Fallback to Process Name (exact normalized, substring, or high similarity)
   */
  function findMasterStandardRecordForStep(stepId, stepName, preferNameFirst = false) {
    const db = appState.standardTimesDatabase || [];
    if (db.length === 0) return { record: null, matchBy: null };

    const normTargetId = stepId ? normalizeProcessId(stepId) : '';
    const rawTargetIdLower = stepId ? String(stepId).trim().toLowerCase() : '';
    const normTargetName = stepName ? normalizeProcessName(stepName) : '';

    const matchByIdFn = () => {
      if (!normTargetId && !rawTargetIdLower) return null;
      for (const rec of db) {
        if (!rec.rawId && !rec.normId) continue;
        if (
          (rec.normId && rec.normId === normTargetId) ||
          (rec.rawId && rec.rawId.toLowerCase() === rawTargetIdLower)
        ) {
          return { record: rec, matchBy: 'ID' };
        }
      }
      return null;
    };

    const matchByNameFn = () => {
      if (!normTargetName) return null;
      // 1. Exact normalized name
      for (const rec of db) {
        if (rec.normName && rec.normName === normTargetName) {
          return { record: rec, matchBy: 'Nombre' };
        }
      }
      // 2. Substring or high text similarity
      let bestRec = null;
      let bestSim = 0;
      for (const rec of db) {
        if (!rec.normName) continue;
        if (normTargetName.length >= 3 && rec.normName.length >= 3 && (rec.normName.includes(normTargetName) || normTargetName.includes(rec.normName))) {
          return { record: rec, matchBy: 'Nombre' };
        }
        const sim = computeStringSimilarity(normTargetName, rec.normName);
        if (sim >= 0.78 && sim > bestSim) {
          bestSim = sim;
          bestRec = rec;
        }
      }
      return bestRec ? { record: bestRec, matchBy: 'Nombre' } : null;
    };

    if (preferNameFirst) {
      return matchByNameFn() || matchByIdFn() || { record: null, matchBy: null };
    }

    // Standard Priority (Req 2): 1. ID -> 2. Process Name
    return matchByIdFn() || matchByNameFn() || { record: null, matchBy: null };
  }

  /**
   * Apply a matched Master Record's standard metrics onto a VSM step (Req 3):
   * - CT = Std Time
   * - UPH = UPH
   * - HC = H.C.
   * - Capacidad diaria = UPH al día
   * Plus available quality/availability/classification fields.
   */
  function applyStandardRecordToStep(step, rec, options = { preserveGembaWipAndObs: true }) {
    if (!step || !rec) return false;
    let changed = false;

    // Fill real name if box only had an ID placeholder
    if (rec.name && (!step.name || /^P0*\d+$/i.test(step.name.trim()))) {
      step.name = rec.name;
      changed = true;
    }

    // 1. CT = Std Time
    if (rec.ct !== null && rec.ct !== undefined) {
      const newCt = Number(formatNum(rec.ct, 2));
      if (step.cycleTime !== newCt) changed = true;
      step.cycleTime = newCt;
      // Clear fixed taktImage override if not explicitly provided in record so Takt Image recalculates from real CT
      if (rec.taktImage === null || rec.taktImage === undefined) {
        step.taktImage = null;
      }
    }

    // 2. UPH = UPH
    if (rec.uph !== null && rec.uph !== undefined) {
      const newUph = Number(formatNum(rec.uph, 2));
      if (step.uph !== newUph) changed = true;
      step.uph = newUph;
    } else if (rec.ct !== null && rec.ct > 0) {
      const calcUph = Number(formatNum(3600 / rec.ct, 2));
      if (step.uph !== calcUph) changed = true;
      step.uph = calcUph;
    }

    // 3. HC = H.C.
    if (rec.hc !== null && rec.hc !== undefined) {
      const newHc = Number(formatNum(rec.hc, 2));
      if (step.hc !== newHc) changed = true;
      step.hc = newHc;
    }

    // 4. Capacidad diaria = UPH al día
    if (rec.dailyCapacity !== null && rec.dailyCapacity !== undefined) {
      const newCap = Number(formatNum(rec.dailyCapacity, 2));
      if (step.dailyCapacity !== newCap) changed = true;
      step.dailyCapacity = newCap;
    } else if (step.uph > 0) {
      const netHours = getDailyWorkingSeconds() / 3600;
      const calcCap = Number(formatNum(step.uph * netHours, 2));
      if (step.dailyCapacity !== calcCap) changed = true;
      step.dailyCapacity = calcCap;
    }

    // Complementary master metrics if present in Excel
    if (rec.yield !== null && rec.yield !== undefined) {
      const newY = Number(formatNum(Math.min(100, rec.yield), 2));
      if (step.yield !== newY) changed = true;
      step.yield = newY;
      if (rec.scrap === null || rec.scrap === undefined) {
        step.scrap = Number(formatNum(Math.max(0, 100 - newY), 2));
      }
    }
    if (rec.uptime !== null && rec.uptime !== undefined) {
      const newUp = Number(formatNum(Math.min(100, rec.uptime), 2));
      if (step.uptime !== newUp) changed = true;
      step.uptime = newUp;
      if (rec.downtime === null || rec.downtime === undefined) {
        step.downtime = Number(formatNum(Math.max(0, 100 - newUp), 2));
      }
    }
    if (rec.downtime !== null && rec.downtime !== undefined) {
      const newDt = Number(formatNum(Math.min(100, rec.downtime), 2));
      if (step.downtime !== newDt) changed = true;
      step.downtime = newDt;
    }
    if (rec.taktImage !== null && rec.taktImage !== undefined) {
      const newTi = Number(formatNum(rec.taktImage, 2));
      if (step.taktImage !== newTi) changed = true;
      step.taktImage = newTi;
    }
    if (rec.scrap !== null && rec.scrap !== undefined) {
      const newSc = Number(formatNum(rec.scrap, 2));
      if (step.scrap !== newSc) changed = true;
      step.scrap = newSc;
    }
    if (rec.leadTime !== null && rec.leadTime !== undefined) {
      const newLt = Number(formatNum(rec.leadTime, 2));
      if (step.leadTime !== newLt) changed = true;
      step.leadTime = newLt;
    }
    if (!options.preserveGembaWipAndObs || !step.wip) {
      if (rec.wip !== null && rec.wip !== undefined && (!step.wip || !options.preserveGembaWipAndObs)) {
        step.wip = Number(formatNum(rec.wip, 0));
        changed = true;
      }
    }
    if (!options.preserveGembaWipAndObs || !step.opportunity) {
      if (rec.opportunity && (!step.opportunity || !options.preserveGembaWipAndObs)) {
        step.opportunity = rec.opportunity;
        changed = true;
      }
    }
    if (rec.vaType === 'NVA') {
      if (step.vaType !== 'NVA') changed = true;
      step.vaType = 'NVA';
      step.isInspection = true;
    } else if (rec.vaType === 'VA') {
      if (step.vaType !== 'VA') changed = true;
      step.vaType = 'VA';
      step.isInspection = false;
    }

    if (step.stdSyncStatus !== 'matched') changed = true;
    step.stdSyncStatus = 'matched';
    return changed;
  }

  /**
   * Main Action: "📥 Aplicar Tiempos Estándar" (Reqs 1..9)
   * Matches every VSM process box against the imported Excel/CSV database (1. ID -> 2. Name),
   * respects manual user edits unless confirmed, updates cards & recalculates all Lean KPIs,
   * and displays the 3-counter summary modal. Can be executed multiple times!
   */
  function applyStandardTimesToAllVSM() {
    if (appState.universalRows && appState.universalRows.length > 0) {
      syncStandardTimesDatabaseFromCurrentSheet();
    }

    if (!appState.standardTimesDatabase || appState.standardTimesDatabase.length === 0) {
      appState.pendingApplyStdTimesAfterLoad = true;
      updateGembaStatus("Selecciona primero el archivo Excel/CSV maestro para aplicar los Tiempos Estándar.", "warning");
      openUniversalExcelModal();
      const universalInput = document.getElementById('universalExcelInput');
      if (universalInput) universalInput.click();
      return;
    }

    const allVsmSteps = [];
    appState.macroprocesses.forEach(m => m.steps.forEach(s => allVsmSteps.push(s)));

    if (allVsmSteps.length === 0) {
      alert('No hay cajas de proceso en el VSM todavía. Crea procesos con Gemba Walk o agrega procesos primero.');
      return;
    }

    // Evaluate matches for every process box
    const matchPlan = allVsmSteps.map(step => {
      const { record, matchBy } = findMasterStandardRecordForStep(step.id, step.name, false);
      return { step, record, matchBy };
    });

    // Requirement 8: Protect manually modified processes unless user explicitly confirms overwrite
    const manualMatched = matchPlan.filter(item => item.record && item.step.manuallyModified);
    let overwriteManual = false;
    if (manualMatched.length > 0) {
      const manualListStr = manualMatched.map(m => `${m.step.id} (${m.step.name})`).slice(0, 6).join(', ');
      overwriteManual = confirm(
        `Se detectaron ${manualMatched.length} proceso(s) con datos modificados manualmente por el usuario:\n` +
        `${manualListStr}\n\n` +
        `¿Deseas sobrescribir también estos procesos con los Tiempos Estándar del Excel?\n` +
        `• Aceptar: Sobrescribir todos con datos del Excel.\n` +
        `• Cancelar: Conservar tus ediciones manuales y actualizar solo los demás procesos.`
      );
    }

    let foundCount = 0;
    let updatedCount = 0;
    let unmatchedCount = 0;
    const matchedDetails = [];
    const unmatchedDetails = [];
    const skippedManualDetails = [];

    matchPlan.forEach(({ step, record, matchBy }) => {
      if (record) {
        foundCount++;
        if (step.manuallyModified && !overwriteManual) {
          step.stdSyncStatus = 'matched';
          skippedManualDetails.push({
            id: step.id,
            name: step.name
          });
          return;
        }

        if (overwriteManual && step.manuallyModified) {
          step.manuallyModified = false;
        }

        applyStandardRecordToStep(step, record, { preserveGembaWipAndObs: true });
        updatedCount++;
        matchedDetails.push({
          id: step.id,
          name: step.name,
          matchBy,
          ct: step.cycleTime,
          uph: step.uph,
          hc: step.hc,
          cap: getStepDailyCapacity(step)
        });
      } else {
        unmatchedCount++;
        step.stdSyncStatus = 'unmatched';
        unmatchedDetails.push({
          id: step.id,
          name: step.name
        });
      }
    });

    // Requirement 4 & 5: Visually refresh all boxes and recalculate all VSM global & step metrics
    renderVSM();

    // Requirement 6: Show summary modal
    showStandardTimesSummaryModal({
      foundCount,
      updatedCount,
      unmatchedCount,
      matchedDetails,
      unmatchedDetails,
      skippedManualDetails
    });

    updateGembaStatus(
      `Tiempos Estándar aplicados: ${foundCount} encontrados, ${updatedCount} actualizados, ${unmatchedCount} sin coincidencia.`,
      unmatchedCount > 0 ? 'warning' : 'success'
    );
  }

  function showStandardTimesSummaryModal(summary) {
    const modal = document.getElementById('modal-std-times-summary');
    if (!modal) return;

    const elFound = document.getElementById('std-summary-found');
    const elUpdated = document.getElementById('std-summary-updated');
    const elUnmatched = document.getElementById('std-summary-unmatched');

    if (elFound) elFound.textContent = summary.foundCount || 0;
    if (elUpdated) elUpdated.textContent = summary.updatedCount || 0;
    if (elUnmatched) elUnmatched.textContent = summary.unmatchedCount || 0;

    const matchedSec = document.getElementById('std-matched-section');
    const matchedList = document.getElementById('std-matched-list');
    if (matchedSec && matchedList) {
      if (summary.matchedDetails && summary.matchedDetails.length > 0) {
        matchedSec.style.display = 'block';
        matchedList.innerHTML = summary.matchedDetails.map(m => `
          <div class="std-detail-row">
            <span class="row-left">✅ <strong>${escapeHtml(m.id)}</strong> — ${escapeHtml(m.name)} <small style="color:#64748b;">(por ${escapeHtml(m.matchBy)})</small></span>
            <span class="row-right">CT: ${formatNum(m.ct, 2)}s | UPH: ${formatNum(m.uph, 2)} | HC: ${formatNum(m.hc, 2)} | Cap: ${Math.round(m.cap).toLocaleString()} uds/d</span>
          </div>
        `).join('');
      } else {
        matchedSec.style.display = 'block';
        matchedList.innerHTML = `<div style="font-size:0.74rem;color:#64748b;padding:0.25rem;">Ningún proceso actualizado en esta ejecución.</div>`;
      }
    }

    const unmatchedSec = document.getElementById('std-unmatched-section');
    const unmatchedList = document.getElementById('std-unmatched-list');
    if (unmatchedSec && unmatchedList) {
      if (summary.unmatchedDetails && summary.unmatchedDetails.length > 0) {
        unmatchedSec.style.display = 'block';
        unmatchedList.innerHTML = summary.unmatchedDetails.map(u => `
          <div class="std-detail-row" style="border-color:#fde68a;background:#fffbeb;">
            <span class="row-left" style="color:#92400e;">⚠️ <strong>${escapeHtml(u.id)}</strong> — ${escapeHtml(u.name)}</span>
            <span class="row-right" style="color:#b45309;">Sin coincidencia en la base</span>
          </div>
        `).join('');
      } else {
        unmatchedSec.style.display = 'none';
      }
    }

    const skippedSec = document.getElementById('std-manual-skipped-section');
    const skippedList = document.getElementById('std-manual-skipped-list');
    if (skippedSec && skippedList) {
      if (summary.skippedManualDetails && summary.skippedManualDetails.length > 0) {
        skippedSec.style.display = 'block';
        skippedList.innerHTML = summary.skippedManualDetails.map(s => `
          <div class="std-detail-row">
            <span class="row-left">🔒 <strong>${escapeHtml(s.id)}</strong> — ${escapeHtml(s.name)}</span>
            <span class="row-right">Edición manual conservada</span>
          </div>
        `).join('');
      } else {
        skippedSec.style.display = 'none';
      }
    }

    modal.classList.add('active');
    if (window.lucide) window.lucide.createIcons();
  }

  /**
   * Requirement 7: Render "Columnas Detectadas" Panel showing ✓ Proceso, ✓ CT, ✓ HC, ✓ UPH, ✓ Yield, ✓ Uptime, ✓ WIP, ✓ Scrap, ✓ Lead Time
   */
  function renderDetectedColumnsPanel() {
    const gridEl = document.getElementById('detected-columns-grid');
    if (!gridEl) return;

    const panelFields = VSM_MAPPING_FIELDS.filter(f => f.showInDetectedPanel);
    gridEl.innerHTML = panelFields.map(field => {
      const mappedCol = appState.universalCurrentMapping[field.key];
      const isDetected = Boolean(mappedCol);
      return `
        <div class="detected-col-chip ${isDetected ? 'is-detected' : 'is-missing'}">
          <div class="chip-top">
            <span>${isDetected ? '✓' : '○'} ${escapeHtml(field.panelLabel)}</span>
          </div>
          <div class="chip-sub" title="${isDetected ? escapeHtml(mappedCol) : 'Sin asignar'}">
            ${isDetected ? escapeHtml(mappedCol) : 'No detectada'}
          </div>
        </div>
      `;
    }).join('');
  }

  /**
   * Requirement 3 & 4: Render Automatic Mapping Assistant Table with manual dropdown fallback for every field.
   */
  function renderMappingAssistantTable() {
    const tbody = document.getElementById('mapping-rows');
    if (!tbody) return;

    const headers = appState.universalHeaders || [];
    const sampleRow = (appState.universalRows && appState.universalRows[0]) || {};

    tbody.innerHTML = VSM_MAPPING_FIELDS.map(field => {
      const selectedCol = appState.universalCurrentMapping[field.key] || '';
      const meta = appState.universalMatchMeta[field.key] || { matchType: null };

      let badgeClass = 'match-none';
      let badgeText = 'Sin asignar';
      if (selectedCol) {
        if (meta.matchType === 'Exacto') {
          badgeClass = 'match-exact';
          badgeText = '✓ Exacto';
        } else if (meta.matchType === 'Alias' || meta.matchType === 'Preset') {
          badgeClass = 'match-alias';
          badgeText = `✓ ${meta.matchType}`;
        } else if (meta.matchType === 'Similaridad') {
          badgeClass = 'match-fuzzy';
          badgeText = '≈ Similaridad';
        } else {
          badgeClass = 'match-manual';
          badgeText = '✍️ Manual';
        }
      }

      const sampleVal = selectedCol && sampleRow[selectedCol] !== undefined && sampleRow[selectedCol] !== ''
        ? String(sampleRow[selectedCol]).substring(0, 24)
        : '--';

      const optionsHtml = [
        `<option value="">-- Seleccionar columna / Ignorar --</option>`,
        ...headers.map(h => `<option value="${escapeHtml(h)}" ${h === selectedCol ? 'selected' : ''}>${escapeHtml(h)}</option>`)
      ].join('');

      return `
        <tr>
          <td>
            <div style="font-weight: 700; color: #0f172a;">${escapeHtml(field.label)}</div>
          </td>
          <td>
            <select class="universal-col-select" data-field-key="${escapeHtml(field.key)}">
              ${optionsHtml}
            </select>
          </td>
          <td>
            <span class="match-type-badge ${badgeClass}">${escapeHtml(badgeText)}</span>
            <div style="font-size: 0.63rem; color: var(--text-light); margin-top: 2px;" title="Ejemplo Fila 1">
              Ej: <strong>${escapeHtml(sampleVal)}</strong>
            </div>
          </td>
        </tr>
      `;
    }).join('');

    // Bind change events on manual column selects
    tbody.querySelectorAll('.universal-col-select').forEach(sel => {
      sel.addEventListener('change', (e) => {
        const fKey = e.target.dataset.fieldKey;
        const newCol = e.target.value;
        appState.universalCurrentMapping[fKey] = newCol;
        appState.universalMatchMeta[fKey] = {
          score: newCol ? 1.0 : 0,
          matchType: newCol ? 'Manual' : null
        };
        refreshUniversalMapperUI();
      });
    });
  }

  /**
   * Parse and validate a numeric cell value (Requirement 12):
   * - Detects empty cells
   * - Detects negative values
   * - Detects text in numeric fields (extracts number if embedded like "45s" or "99.2%", or flags pure text)
   */
  function parseAndValidateNumericCell(rawVal, fieldKey) {
    if (rawVal === null || rawVal === undefined || String(rawVal).trim() === '') {
      return { value: null, status: 'empty', warning: null };
    }

    if (typeof rawVal === 'number' && !isNaN(rawVal)) {
      let num = rawVal;
      // Handle Excel decimal percentages (e.g., 0.995 in a Yield/Uptime column when formatted as %)
      if ((fieldKey === 'yield' || fieldKey === 'uptime') && num > 0 && num <= 1) {
        num = num * 100;
      }
      if (num < 0) {
        return {
          value: Math.abs(num),
          status: 'negative',
          warning: `Valor negativo (${rawVal}) convertido a positivo (${Math.abs(num)})`
        };
      }
      return { value: num, status: 'ok', warning: null };
    }

    const strVal = String(rawVal).trim();
    // Direct numeric string (supports comma decimal like "99,5")
    const normalizedNumStr = strVal.replace(/,/g, '.');
    if (/^[+-]?\d+(\.\d+)?$/.test(normalizedNumStr)) {
      let num = parseFloat(normalizedNumStr);
      if ((fieldKey === 'yield' || fieldKey === 'uptime') && num > 0 && num <= 1 && !strVal.includes('%')) {
        num = num * 100;
      }
      if (num < 0) {
        return {
          value: Math.abs(num),
          status: 'negative',
          warning: `Valor negativo (${strVal}) ajustado a ${Math.abs(num)}`
        };
      }
      return { value: num, status: 'ok', warning: null };
    }

    // Text in numeric field! Check if there is an extractable number (e.g. "45 seg", "98.5%", "-5 uds")
    const numExtract = normalizedNumStr.match(/[+-]?\d+(\.\d+)?/);
    if (numExtract) {
      let extracted = parseFloat(numExtract[0]);
      if (extracted < 0) {
        return {
          value: Math.abs(extracted),
          status: 'negative',
          warning: `Texto con valor negativo "${strVal}" -> se usó ${Math.abs(extracted)}`
        };
      }
      return {
        value: extracted,
        status: 'textnum',
        warning: `Texto en campo numérico "${strVal}" -> se extrajo el número ${extracted}`
      };
    }

    // Pure non-numeric text (e.g. "N/A", "Pendiente", " Sin datos ")
    return {
      value: null,
      status: 'textnum',
      warning: `Texto no numérico "${strVal}" ignorado`
    };
  }

  /**
   * Requirement 12: Validate all rows using the current mapping without stopping import.
   */
  function validateUniversalMappedData() {
    const rows = appState.universalRows || [];
    const mapping = appState.universalCurrentMapping || {};

    let emptyCount = 0;
    let negativeCount = 0;
    let textInNumCount = 0;
    const warnings = [];
    // cellFlags[rowIndex][colName] = 'empty' | 'negative' | 'textnum'
    const cellFlags = {};

    const activeFields = VSM_MAPPING_FIELDS.filter(f => Boolean(mapping[f.key]));

    rows.forEach((row, rIdx) => {
      cellFlags[rIdx] = {};
      const excelRowNum = row.__excelRowNum || (rIdx + 2);

      activeFields.forEach(field => {
        const colName = mapping[field.key];
        const rawVal = row[colName];

        if (!field.isNumeric) {
          if (rawVal === null || rawVal === undefined || String(rawVal).trim() === '') {
            emptyCount++;
            cellFlags[rIdx][colName] = 'empty';
            if (field.key === 'proceso') {
              warnings.push(`Fila ${excelRowNum} [${field.panelLabel}]: Celda de nombre de proceso vacía.`);
            }
          }
        } else {
          const check = parseAndValidateNumericCell(rawVal, field.key);
          if (check.status === 'empty') {
            emptyCount++;
            cellFlags[rIdx][colName] = 'empty';
          } else if (check.status === 'negative') {
            negativeCount++;
            cellFlags[rIdx][colName] = 'negative';
            warnings.push(`Fila ${excelRowNum} [${field.panelLabel}]: ${check.warning}`);
          } else if (check.status === 'textnum') {
            textInNumCount++;
            cellFlags[rIdx][colName] = 'textnum';
            warnings.push(`Fila ${excelRowNum} [${field.panelLabel}]: ${check.warning}`);
          }
        }
      });
    });

    return {
      emptyCount,
      negativeCount,
      textInNumCount,
      totalErrorsAndWarnings: negativeCount + textInNumCount,
      warnings,
      cellFlags
    };
  }

  function renderValidationBanner(report) {
    const emptyEl = document.getElementById('val-count-empty');
    const negEl = document.getElementById('val-count-neg');
    const textEl = document.getElementById('val-count-text');
    const listEl = document.getElementById('universal-validation-list');

    if (emptyEl) emptyEl.textContent = `Vacíos: ${report.emptyCount}`;
    if (negEl) negEl.textContent = `Negativos: ${report.negativeCount}`;
    if (textEl) textEl.textContent = `Texto en Numérico: ${report.textInNumCount}`;

    if (listEl) {
      if (report.warnings.length === 0) {
        listEl.innerHTML = `<span style="color: var(--color-green); font-weight: 600;">✓ Todos los campos numéricos mapeados contienen formatos válidos.</span>`;
      } else {
        listEl.innerHTML = report.warnings.slice(0, 30).map(w => `<div>⚠️ ${escapeHtml(w)}</div>`).join('');
      }
    }
  }

  /**
   * Requirement 2: Render Preview of the First 20 Rows of the selected sheet.
   */
  function renderPreviewTable20Rows(validationReport) {
    const table = document.getElementById('universal-preview-table');
    const badge = document.getElementById('universal-total-rows-badge');
    if (!table) return;

    const headers = appState.universalHeaders || [];
    const rows = appState.universalRows || [];
    const previewRows = rows.slice(0, 20);

    if (badge) {
      badge.textContent = `Mostrando ${previewRows.length} de ${rows.length} filas`;
    }

    // Reverse lookup: which Excel column is mapped to which VSM field label
    const headerToVsmLabel = {};
    VSM_MAPPING_FIELDS.forEach(f => {
      const col = appState.universalCurrentMapping[f.key];
      if (col) headerToVsmLabel[col] = f.panelLabel;
    });

    const thead = table.querySelector('thead');
    const tbody = table.querySelector('tbody');

    if (thead) {
      thead.innerHTML = `
        <tr>
          <th style="width: 36px; text-align: center;">#</th>
          ${headers.map(h => {
            const vsmLbl = headerToVsmLabel[h];
            return `
              <th class="${vsmLbl ? 'mapped-col-header' : ''}" title="${escapeHtml(h)}">
                ${vsmLbl ? `<div style="font-size:0.58rem; color:#059669; text-transform:uppercase;">✓ ${escapeHtml(vsmLbl)}</div>` : ''}
                <div>${escapeHtml(h)}</div>
              </th>
            `;
          }).join('')}
        </tr>
      `;
    }

    if (tbody) {
      if (previewRows.length === 0) {
        tbody.innerHTML = `<tr><td colspan="${headers.length + 1}" style="text-align:center; padding:1rem; color:var(--text-light);">No hay filas de datos en esta hoja.</td></tr>`;
        return;
      }

      tbody.innerHTML = previewRows.map((row, rIdx) => {
        const rowFlags = (validationReport && validationReport.cellFlags && validationReport.cellFlags[rIdx]) || {};
        return `
          <tr>
            <td style="text-align: center; font-weight: 700; color: var(--text-light); background: #f8fafc;">${rIdx + 1}</td>
            ${headers.map(h => {
              const val = row[h];
              const flag = rowFlags[h];
              const cls = flag === 'empty' ? 'cell-warn-empty'
                : flag === 'negative' ? 'cell-warn-negative'
                : flag === 'textnum' ? 'cell-warn-textnum'
                : '';
              const displayStr = (val === null || val === undefined || String(val).trim() === '') ? 'vacío' : String(val);
              return `<td class="${cls}" title="${escapeHtml(String(val ?? ''))}">${escapeHtml(displayStr)}</td>`;
            }).join('')}
          </tr>
        `;
      }).join('');
    }
  }

  /**
   * Save Current Column Mapping Configuration as a Named Preset (Requirement 5)
   */
  function saveCurrentMappingPreset() {
    const presetSelect = document.getElementById('mapping-preset-select');
    const defaultSuggestion = (presetSelect && presetSelect.value !== 'auto') ? presetSelect.value : 'Configuración SMT';
    const name = prompt('Ingresa el nombre para guardar esta configuración de mapeo (ej: Configuración SMT, Configuración Backend, Configuración Manual):', defaultSuggestion);
    if (!name || !name.trim()) return;

    const cleanName = name.trim();
    const currentMap = appState.universalCurrentMapping || {};
    const presetEntry = {};

    Object.keys(currentMap).forEach(fKey => {
      if (currentMap[fKey]) {
        presetEntry[fKey] = [currentMap[fKey]];
      }
    });

    try {
      const raw = localStorage.getItem(PRESET_STORAGE_KEY);
      const customPresets = raw ? JSON.parse(raw) : {};
      customPresets[cleanName] = presetEntry;
      localStorage.setItem(PRESET_STORAGE_KEY, JSON.stringify(customPresets));
      populatePresetSelect(cleanName);
      updateGembaStatus(`Configuración "${cleanName}" guardada exitosamente.`, 'success');
    } catch (e) {
      alert('No se pudo guardar la configuración: ' + e.message);
    }
  }

  function deleteSelectedCustomPreset() {
    const presetSelect = document.getElementById('mapping-preset-select');
    if (!presetSelect) return;
    const selected = presetSelect.value;
    if (!isCustomPreset(selected)) return;

    if (!confirm(`¿Eliminar la configuración guardada "${selected}"?`)) return;
    try {
      const raw = localStorage.getItem(PRESET_STORAGE_KEY);
      const customPresets = raw ? JSON.parse(raw) : {};
      delete customPresets[selected];
      localStorage.setItem(PRESET_STORAGE_KEY, JSON.stringify(customPresets));
      populatePresetSelect('auto');
    } catch (e) {
      console.error(e);
    }
  }

  /**
   * STRICT ID-ONLY SEARCH:
   * Match existing process in VSM strictly using the Process ID (e.g. "P001", "P002").
   * NEVER uses Process Name or row order for matching!
   */
  function findExistingStepByPriority(rawIdVal) {
    const idStr = rawIdVal !== null && rawIdVal !== undefined ? String(rawIdVal).trim() : '';
    if (!idStr) {
      return { matchedStep: null, matchedMacro: null, matchMethod: null };
    }

    const targetNormId = normalizeProcessId(idStr);
    const targetExactLower = idStr.toLowerCase();

    for (const macro of appState.macroprocesses) {
      for (const step of macro.steps) {
        if (!step.id) continue;
        const stepExactLower = String(step.id).trim().toLowerCase();
        const stepNormId = normalizeProcessId(step.id);

        if (stepExactLower === targetExactLower || (targetNormId && stepNormId === targetNormId)) {
          return { matchedStep: step, matchedMacro: macro, matchMethod: 'ID' };
        }
      }
    }

    return { matchedStep: null, matchedMacro: null, matchMethod: null };
  }

  // Helper to interpret Excel VA/NVA column value (VA = Green, NVA = Blue)
  function parseVaNvaValue(vaRaw) {
    if (vaRaw === null || vaRaw === undefined) return null;
    const norm = String(vaRaw)
      .trim()
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
    if (!norm) return null;

    if (
      norm === 'nva' ||
      /^nva\b/.test(norm) ||
      /\bnva\b/.test(norm) ||
      /^no[\s_-]*(va|valor|value)/.test(norm) ||
      /^non[\s_-]*value/.test(norm) ||
      /^inspec/.test(norm) ||
      norm === 'no'
    ) {
      return 'NVA';
    }
    if (
      norm === 'va' ||
      /^va\b/.test(norm) ||
      /\bva\b/.test(norm) ||
      /^valor/.test(norm) ||
      /^value/.test(norm) ||
      norm === 'si' ||
      norm === 'yes'
    ) {
      return 'VA';
    }
    return null;
  }

  /**
   * Prepare and validate all rows for import.
   * Matches existing processes strictly by ID (P001, P002...).
   * If unmatched/new IDs exist, asks "¿Crear nuevo proceso?".
   */
  function processUniversalImportConfirmation() {
    const rows = appState.universalRows || [];
    const mapping = appState.universalCurrentMapping || {};
    if (rows.length === 0) {
      alert('No hay filas de datos para importar en la hoja seleccionada.');
      return;
    }

    const numericKeys = ['ct', 'hc', 'uph', 'dailyCapacity', 'yield', 'uptime', 'downtime', 'taktImage', 'wip', 'scrap', 'leadTime'];
    const validationReport = validateUniversalMappedData();
    const matchedOperations = [];
    const newProcessCandidates = [];

    rows.forEach((row, rIdx) => {
      const rawId = mapping.id ? row[mapping.id] : '';
      const rawProc = mapping.proceso ? row[mapping.proceso] : '';

      // Skip empty rows with no ID, no Name, and no mapped KPI values
      const hasAnyMappedKpi = numericKeys.some(k => {
        const col = mapping[k];
        return col && row[col] !== undefined && row[col] !== null && String(row[col]).trim() !== '';
      });

      if (!rawId && !rawProc && !hasAnyMappedKpi) return;

      const parsedKpis = {};
      numericKeys.forEach(k => {
        const col = mapping[k];
        if (col) {
          const check = parseAndValidateNumericCell(row[col], k);
          parsedKpis[k] = check.value;
        } else {
          parsedKpis[k] = null;
        }
      });

      const macroName = mapping.macroproceso && row[mapping.macroproceso]
        ? String(row[mapping.macroproceso]).trim()
        : '';
      const opportunity = mapping.opportunity && row[mapping.opportunity] !== undefined && row[mapping.opportunity] !== null
        ? String(row[mapping.opportunity]).trim()
        : null;
      const vaRaw = mapping.vaType && row[mapping.vaType] !== undefined && row[mapping.vaType] !== null
        ? String(row[mapping.vaType]).trim()
        : null;

      // STRICT ID-ONLY MATCHING (Does NOT use process name!)
      const { matchedStep, matchedMacro, matchMethod } = findExistingStepByPriority(rawId);

      if (matchedStep) {
        matchedOperations.push({
          step: matchedStep,
          macro: matchedMacro,
          matchMethod,
          rawId,
          rawProc,
          macroName,
          opportunity,
          vaRaw,
          parsedKpis
        });
      } else {
        const normalizedNewId = rawId ? normalizeProcessId(rawId) : '';
        const candidateName = rawProc ? String(rawProc).trim() : (normalizedNewId ? `Proceso ${normalizedNewId}` : `Proceso Fila ${rIdx + 1}`);
        newProcessCandidates.push({
          candidateIndex: newProcessCandidates.length,
          rawId: normalizedNewId,
          name: candidateName,
          macroName: macroName || (appState.macroprocesses[0] ? appState.macroprocesses[0].name : '1. Procesos Importados'),
          opportunity,
          vaRaw,
          parsedKpis
        });
      }
    });

    appState.universalPendingImport = {
      matchedOperations,
      newProcessCandidates,
      validationReport
    };

    closeModal('modal-mapper');

    // If a process ID does not exist yet in the VSM, ask: "¿Crear nuevo proceso?"
    if (newProcessCandidates.length > 0) {
      openConfirmNewProcessesModal(newProcessCandidates);
    } else {
      finalizeUniversalImport([]);
    }
  }

  /**
   * Show modal asking "¿Crear nuevo proceso?" for process IDs not found in current VSM.
   */
  function openConfirmNewProcessesModal(candidates) {
    const checklistEl = document.getElementById('new-processes-checklist');
    if (checklistEl) {
      checklistEl.innerHTML = candidates.map((c, idx) => {
        const kpiPreview = [
          c.parsedKpis.ct !== null ? `CT: ${formatNum(c.parsedKpis.ct, 2)}s` : null,
          c.parsedKpis.hc !== null ? `HC: ${formatNum(c.parsedKpis.hc, 2)}` : null,
          c.parsedKpis.downtime !== null ? `DT: ${formatNum(c.parsedKpis.downtime, 2)}%` : null,
          c.parsedKpis.wip !== null ? `WIP: ${formatNum(c.parsedKpis.wip, 0)}` : null
        ].filter(Boolean).join(' • ') || 'KPIs listos';

        return `
          <div class="new-proc-item">
            <label>
              <input type="checkbox" class="new-proc-checkbox" data-candidate-idx="${idx}" checked>
              <span>${c.rawId ? `[${escapeHtml(c.rawId)}] ` : ''}${escapeHtml(c.name)}</span>
            </label>
            <span style="font-size: 0.68rem; color: var(--text-light); font-weight: 600;">${escapeHtml(kpiPreview)}</span>
          </div>
        `;
      }).join('');
    }

    const modal = document.getElementById('modal-confirm-new-process');
    if (modal) modal.classList.add('active');
    if (window.lucide) window.lucide.createIcons();
  }

  /**
   * Apply updates strictly matched by ID and create any approved new processes.
   * Updates CT, HC, UPH, Yield, Uptime, Downtime, Takt Image, VA/NVA (plus WIP, Scrap, Lead Time)
   * formatted to max 2 decimals.
   */
  function finalizeUniversalImport(approvedCandidateIndices = []) {
    closeModal('modal-confirm-new-process');
    const pending = appState.universalPendingImport;
    if (!pending) return;

    const { matchedOperations, newProcessCandidates, validationReport } = pending;
    const approvedSet = new Set(approvedCandidateIndices);

    let foundCount = matchedOperations.length;
    let updatedCount = 0;
    let createdCount = 0;
    const updatedChips = [];
    const createdChips = [];
    const skippedChips = [];

    // 1. Update matched existing processes (matched strictly by ID; preserves Gemba Walk name if already set)
    matchedOperations.forEach(op => {
      const step = op.step;
      let changed = false;

      if ((!step.name || !step.name.trim()) && op.rawProc && String(op.rawProc).trim() !== '') {
        step.name = String(op.rawProc).trim();
        changed = true;
      }

      const k = op.parsedKpis;
      if (k.ct !== null) {
        step.cycleTime = Number(formatNum(k.ct, 2));
        changed = true;
      }
      if (k.hc !== null) {
        step.hc = Number(formatNum(k.hc, 2));
        changed = true;
      }
      if (k.uph !== null) {
        step.uph = Number(formatNum(k.uph, 2));
        changed = true;
      } else if (k.ct !== null && k.ct > 0 && !step.uph) {
        step.uph = Number(formatNum(3600 / k.ct, 2));
      }
      if (k.dailyCapacity !== null && k.dailyCapacity !== undefined) {
        step.dailyCapacity = Number(formatNum(k.dailyCapacity, 2));
        changed = true;
      }
      step.stdSyncStatus = 'matched';
      if (k.yield !== null) {
        step.yield = Number(formatNum(Math.min(100, k.yield), 2));
        changed = true;
      }
      if (k.uptime !== null) {
        step.uptime = Number(formatNum(Math.min(100, k.uptime), 2));
        changed = true;
      }
      if (k.downtime !== null) {
        step.downtime = Number(formatNum(Math.min(100, k.downtime), 2));
        changed = true;
      } else if (k.uptime !== null) {
        step.downtime = Number(formatNum(Math.max(0, 100 - step.uptime), 2));
      }
      if (k.taktImage !== null) {
        step.taktImage = Number(formatNum(k.taktImage, 2));
        changed = true;
      } else if (k.ct !== null) {
        // Recalculate dynamically from updated CT / Takt Time
        step.taktImage = null;
      }
      if (k.wip !== null) {
        step.wip = Number(formatNum(k.wip, 0));
        changed = true;
      }
      if (k.scrap !== null) {
        step.scrap = Number(formatNum(k.scrap, 2));
        changed = true;
      } else if (k.yield !== null && (step.scrap === null || step.scrap === undefined)) {
        step.scrap = Number(formatNum(Math.max(0, 100 - step.yield), 2));
      }
      if (k.leadTime !== null) {
        step.leadTime = Number(formatNum(k.leadTime, 2));
        changed = true;
      }

      if (op.opportunity !== null && op.opportunity !== '') {
        step.opportunity = op.opportunity;
        changed = true;
      }

      const parsedVa = parseVaNvaValue(op.vaRaw);
      if (parsedVa === 'NVA') {
        step.isInspection = true;
        step.vaType = 'NVA';
        changed = true;
      } else if (parsedVa === 'VA') {
        step.isInspection = false;
        step.vaType = 'VA';
        changed = true;
      }

      if (changed) updatedCount++;
      updatedChips.push({ id: step.id, name: step.name, type: 'updated' });
    });

    // 2. Create approved new processes
    newProcessCandidates.forEach((cand, idx) => {
      if (!approvedSet.has(idx)) {
        skippedChips.push(`${cand.rawId ? cand.rawId + ': ' : ''}${cand.name}`);
        return;
      }

      const k = cand.parsedKpis;
      const ctVal = k.ct !== null ? Number(formatNum(k.ct, 2)) : 45;
      const uphVal = k.uph !== null ? Number(formatNum(k.uph, 2)) : (ctVal > 0 ? Number(formatNum(3600 / ctVal, 2)) : 80);
      const yieldVal = k.yield !== null ? Number(formatNum(Math.min(100, k.yield), 2)) : 99.5;
      const uptimeVal = k.uptime !== null ? Number(formatNum(Math.min(100, k.uptime), 2)) : 98;
      const downtimeVal = k.downtime !== null ? Number(formatNum(Math.min(100, k.downtime), 2)) : Number(formatNum(Math.max(0, 100 - uptimeVal), 2));
      const taktImgVal = k.taktImage !== null ? Number(formatNum(k.taktImage, 2)) : null;
      const scrapVal = k.scrap !== null ? Number(formatNum(k.scrap, 2)) : Number(formatNum(Math.max(0, 100 - yieldVal), 2));
      const parsedVa = parseVaNvaValue(cand.vaRaw);
      const isNVA = parsedVa === 'NVA';

      let newId = cand.rawId ? normalizeProcessId(cand.rawId) : generateNextStepId();
      const existingIds = new Set();
      appState.macroprocesses.forEach(m => m.steps.forEach(s => existingIds.add(normalizeProcessId(s.id))));
      if (!newId || existingIds.has(normalizeProcessId(newId))) {
        newId = generateNextStepId();
      }

      const newStep = {
        id: newId,
        name: cand.name,
        cycleTime: ctVal,
        hc: k.hc !== null ? Number(formatNum(k.hc, 2)) : 1,
        uph: uphVal,
        dailyCapacity: k.dailyCapacity !== null && k.dailyCapacity !== undefined ? Number(formatNum(k.dailyCapacity, 2)) : null,
        yield: yieldVal,
        uptime: uptimeVal,
        downtime: downtimeVal,
        taktImage: taktImgVal,
        wip: k.wip !== null ? Number(formatNum(k.wip, 0)) : 0,
        scrap: scrapVal,
        leadTime: k.leadTime !== null ? Number(formatNum(k.leadTime, 2)) : null,
        opportunity: cand.opportunity || '',
        isInspection: Boolean(isNVA),
        vaType: isNVA ? 'NVA' : 'VA',
        manuallyModified: false,
        stdSyncStatus: 'matched'
      };

      // Find or create target macroprocess
      let targetMacro = appState.macroprocesses.find(m => m.name.toLowerCase() === cand.macroName.toLowerCase());
      if (!targetMacro) {
        if (appState.macroprocesses.length === 0) {
          targetMacro = { name: cand.macroName || '1. Procesos de Planta', collapsed: false, steps: [] };
          appState.macroprocesses.push(targetMacro);
        } else if (cand.macroName && cand.macroName !== appState.macroprocesses[0].name) {
          targetMacro = { name: cand.macroName, collapsed: false, steps: [] };
          appState.macroprocesses.push(targetMacro);
        } else {
          targetMacro = appState.macroprocesses[appState.macroprocesses.length - 1];
        }
      }

      targetMacro.steps.push(newStep);
      createdCount++;
      createdChips.push({ id: newStep.id, name: newStep.name, type: 'created' });
    });

    appState.pendingApplyStdTimesAfterLoad = false;
    renderVSM();
    setTimeout(() => {
      const btnFit = document.getElementById('btn-ajustar-todo');
      if (btnFit) btnFit.click();
    }, 150);

    showExcelSummaryModal({
      foundCount,
      updatedCount,
      createdCount,
      emptyCount: validationReport.emptyCount,
      errorsCount: validationReport.totalErrorsAndWarnings,
      updatedChips,
      createdChips,
      skippedChips,
      warnings: validationReport.warnings
    });

    updateGembaStatus(
      `Importación Excel completada: ${updatedCount} actualizados, ${createdCount} nuevos.`,
      'success'
    );
  }

  /**
   * Requirement 11: Show Import Summary Modal with:
   * - Procesos encontrados: X
   * - Procesos actualizados: X
   * - Procesos nuevos: X
   * - Campos vacíos: X
   * - Errores: X
   */
  function showExcelSummaryModal(summary) {
    const modal = document.getElementById('modal-excel-summary');
    if (!modal) return;

    const elFound = document.getElementById('summary-found-count');
    const elUpdated = document.getElementById('summary-updated-count');
    const elNew = document.getElementById('summary-new-count');
    const elEmpty = document.getElementById('summary-empty-count');
    const elErrors = document.getElementById('summary-errors-count');

    if (elFound) elFound.textContent = summary.foundCount || 0;
    if (elUpdated) elUpdated.textContent = summary.updatedCount || 0;
    if (elNew) elNew.textContent = summary.createdCount || 0;
    if (elEmpty) elEmpty.textContent = summary.emptyCount || 0;
    if (elErrors) elErrors.textContent = summary.errorsCount || 0;

    const uListEl = document.getElementById('summary-updated-list');
    if (uListEl) {
      const combined = [...(summary.updatedChips || []), ...(summary.createdChips || [])];
      if (combined.length === 0) {
        uListEl.innerHTML = `<span style="font-size: 0.72rem; color: var(--text-light);">Ningún proceso modificado.</span>`;
      } else {
        uListEl.innerHTML = combined.map(item => `
          <span class="summary-chip ${item.type === 'created' ? 'created' : 'updated'}">
            <span class="chip-id">${item.type === 'created' ? '+ NUEVO ' : '✓ '}${escapeHtml(item.id)}: ${escapeHtml(item.name)}</span>
          </span>
        `).join('');
      }
    }

    const warnSection = document.getElementById('summary-warnings-details');
    const warnListEl = document.getElementById('summary-warnings-list');
    if (summary.warnings && summary.warnings.length > 0 && warnSection && warnListEl) {
      warnSection.style.display = 'block';
      warnListEl.innerHTML = summary.warnings.slice(0, 40).map(w => `<div>⚠️ ${escapeHtml(w)}</div>`).join('');
    } else if (warnSection) {
      warnSection.style.display = 'none';
    }

    const unDetails = document.getElementById('summary-unmatched-details');
    const unListEl = document.getElementById('summary-unmatched-list');
    if (summary.skippedChips && summary.skippedChips.length > 0 && unDetails && unListEl) {
      unDetails.style.display = 'block';
      unListEl.innerHTML = summary.skippedChips.map(item => `<span class="summary-chip unmatched"><span class="chip-id">${escapeHtml(item)}</span></span>`).join('');
    } else if (unDetails) {
      unDetails.style.display = 'none';
    }

    modal.classList.add('active');
    if (window.lucide) window.lucide.createIcons();
  }

  // Download template excel file (multi-sheet demonstration with ID, Std Time, H.C., UPH, UPH al día, VA/NVA)
  function downloadExcelTemplate() {
    const smtSheetData = [
      {
        ID: "P001",
        Process: "Impresión de Pasta",
        Macroproceso: "1. Ensamble SMT",
        "Std Time": 32,
        "H.C.": 1,
        UPH: 112,
        "UPH al día": 1680,
        FPY: 99.8,
        Uptime: 98.5,
        Downtime: 1.5,
        "Takt Image": 59.26,
        WIP: 140,
        Scrap: 0.2,
        "Lead Time": 0.14,
        "VA/NVA": "VA",
        "Kaizen Burst": "Inspección de espesor manual"
      },
      {
        ID: "P002",
        Process: "Colocación SMT (Pick & Place)",
        Macroproceso: "1. Ensamble SMT",
        "Std Time": 40,
        "H.C.": 1,
        UPH: 90,
        "UPH al día": 1350,
        FPY: 99.6,
        Uptime: 96.0,
        Downtime: 4.0,
        "Takt Image": 74.07,
        WIP: 180,
        Scrap: 0.4,
        "Lead Time": 0.18,
        "VA/NVA": "VA",
        "Kaizen Burst": "Boquillas desalineadas"
      },
      {
        ID: "P003",
        Process: "Horno Reflow",
        Macroproceso: "1. Ensamble SMT",
        "Std Time": 48,
        "H.C.": 1,
        UPH: 75,
        "UPH al día": 1125,
        FPY: 99.2,
        Uptime: 99.0,
        Downtime: 1.0,
        "Takt Image": 88.89,
        WIP: 250,
        Scrap: 0.8,
        "Lead Time": 0.25,
        "VA/NVA": "VA",
        "Kaizen Burst": "Perfil térmico inestable"
      }
    ];

    const backendSheetData = [
      {
        ID: "P004",
        Operacion: "AOI Inspección",
        "Std Time": 28,
        "H.C.": 1,
        UPH: 128,
        "UPH al día": 1920,
        Calidad: 98.5,
        Disponibilidad: 97,
        Downtime: 3,
        "Takt Image": 51.85,
        Inventory: 75,
        Defectos: 1.5,
        LT: 0.08,
        "VA/NVA": "NVA",
        Observaciones: "Falsos rechazos por sombra"
      },
      {
        ID: "P005",
        Operacion: "Prueba Funcional ICT",
        "Std Time": 55,
        "H.C.": 2,
        UPH: 65,
        "UPH al día": 975,
        Calidad: 98.0,
        Disponibilidad: 93,
        Downtime: 7,
        "Takt Image": 101.85,
        Inventory: 110,
        Defectos: 2.0,
        LT: 0.11,
        "VA/NVA": "VA",
        Observaciones: "Cuello de botella en agujas de prueba"
      },
      {
        ID: "P006",
        Operacion: "Empaque Automatizado",
        "Std Time": 35,
        "H.C.": 2,
        UPH: 102,
        "UPH al día": 1530,
        Calidad: 99.9,
        Disponibilidad: 99,
        Downtime: 1,
        "Takt Image": 64.81,
        Inventory: 45,
        Defectos: 0.1,
        LT: 0.05,
        "VA/NVA": "VA",
        Observaciones: "Etiquetado manual lento"
      }
    ];

    if (window.XLSX) {
      const workbook = XLSX.utils.book_new();
      const ws1 = XLSX.utils.json_to_sheet(smtSheetData);
      const ws2 = XLSX.utils.json_to_sheet(backendSheetData);
      XLSX.utils.book_append_sheet(workbook, ws1, "Area SMT");
      XLSX.utils.book_append_sheet(workbook, ws2, "Area Backend");
      XLSX.writeFile(workbook, "Plantilla_Universal_Toyota_VSM.xlsx");
    } else {
      alert("Librería XLSX no cargada.");
    }
  }

  // Export current VSM to Excel (including Std Time, H.C., UPH, UPH al día, Downtime, Takt Image, Scrap, Lead Time, VA/NVA)
  function exportVSMToExcel() {
    const metrics = calculateMetrics();
    const rows = [];
    appState.macroprocesses.forEach(macro => {
      macro.steps.forEach(step => {
        const isNVA = isStepNVA(step);
        rows.push({
          "ID": step.id,
          "Macroproceso": macro.name,
          "Proceso": step.name,
          "Std Time": Number(formatNum(step.cycleTime, 2)),
          "H.C.": Number(formatNum(step.hc, 2)),
          "UPH": Number(formatNum(step.uph, 2)),
          "UPH al día": Number(formatNum(getStepDailyCapacity(step), 2)),
          "Yield": Number(formatNum(step.yield, 2)),
          "Uptime": Number(formatNum(step.uptime, 2)),
          "Downtime": Number(formatNum(getStepDowntime(step), 2)),
          "Takt Image": Number(formatNum(getStepTaktImage(step, metrics.taktTime), 2)),
          "WIP": Number(formatNum(step.wip, 0)),
          "Scrap": Number(formatNum(getStepScrap(step), 2)),
          "Lead Time": Number(formatNum(getStepLeadTimeDays(step), 2)),
          "VA/NVA": isNVA ? "NVA" : "VA",
          "Observaciones / Kaizen": step.opportunity || ''
        });
      });
    });

    if (window.XLSX) {
      const worksheet = XLSX.utils.json_to_sheet(rows);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, "Value Stream Map");
      XLSX.writeFile(workbook, "Toyota_VSM_Export.xlsx");
    } else {
      alert("Librería XLSX no cargada.");
    }
  }

  // Save & Load Full Project (Requirement 14: Guardar Proyecto / Cargar Proyecto)
  function saveVSMProject() {
    const projectPayload = {
      version: "2.0",
      savedAt: new Date().toISOString(),
      supplierLeadTime: appState.supplierLeadTime,
      customerDemand: appState.customerDemand,
      workHours: appState.workHours,
      numShifts: appState.numShifts,
      breakTime: appState.breakTime,
      macroprocesses: appState.macroprocesses
    };

    try {
      localStorage.setItem('toyota_vsm_saved_project', JSON.stringify(projectPayload));
    } catch (e) { }

    const blob = new Blob([JSON.stringify(projectPayload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Proyecto_Toyota_VSM_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    updateGembaStatus("Proyecto VSM guardado exitosamente.", "success");
  }

  function loadVSMProjectFromFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = JSON.parse(e.target.result);
        if (!data || !Array.isArray(data.macroprocesses)) {
          throw new Error("Formato de archivo de proyecto inválido.");
        }
        appState.supplierLeadTime = Number(data.supplierLeadTime) || 3.0;
        appState.customerDemand = Number(data.customerDemand) || 1000;
        appState.workHours = Number(data.workHours) || 8.0;
        appState.numShifts = Number(data.numShifts) || 2;
        appState.breakTime = Number(data.breakTime) || 30;
        appState.macroprocesses = data.macroprocesses;

        // Sync sidebar inputs
        const setInputVal = (id, val) => {
          const el = document.getElementById(id);
          if (el) el.value = val;
        };
        setInputVal('supplier-lead-time', appState.supplierLeadTime);
        setInputVal('customer-demand', appState.customerDemand);
        setInputVal('work-hours', appState.workHours);
        setInputVal('num-shifts', appState.numShifts);
        setInputVal('break-time', appState.breakTime);

        renderVSM();
        updateGembaStatus(`Proyecto "${file.name}" cargado correctamente.`, "success");
      } catch (err) {
        alert("Error al cargar el proyecto VSM: " + err.message);
      }
    };
    reader.readAsText(file);
  }

  // ==========================================
  // 7. EDIT STEP MODAL (MANUAL TWEAKS VIA PENCIL)
  // ==========================================

  function openEditModal(mIdx, sIdx) {
    if (appState.macroprocesses.length === 0) {
      appState.macroprocesses.push({ name: "1. Procesos de Planta", collapsed: false, steps: [] });
      mIdx = 0;
    }
    const macro = appState.macroprocesses[mIdx];
    if (!macro) return;

    let step;
    if (sIdx !== null && sIdx !== undefined) {
      step = macro.steps[sIdx];
    } else {
      // New Step manual
      step = {
        id: generateNextStepId(),
        name: '',
        cycleTime: 45,
        hc: 1,
        uph: 80,
        yield: 99.5,
        uptime: 100,
        downtime: 0,
        taktImage: null,
        wip: 0,
        scrap: 0.5,
        leadTime: null,
        opportunity: '',
        isInspection: false,
        vaType: "VA"
      };
    }

    appState.currentEditStep = { mIdx, sIdx, step };

    document.getElementById('edit-macro-index').value = mIdx;
    document.getElementById('edit-step-index').value = sIdx !== null ? sIdx : '';
    document.getElementById('edit-id').value = step.id;
    document.getElementById('edit-macro-name').value = macro.name;
    document.getElementById('edit-name').value = step.name;
    document.getElementById('edit-cycle-time').value = formatNum(step.cycleTime, 2);
    document.getElementById('edit-hc').value = formatNum(step.hc, 2);
    document.getElementById('edit-uph').value = formatNum(step.uph, 2);
    document.getElementById('edit-yield').value = formatNum(step.yield, 2);
    document.getElementById('edit-uptime').value = formatNum(step.uptime, 2);
    const downtimeEl = document.getElementById('edit-downtime');
    if (downtimeEl) downtimeEl.value = formatNum(getStepDowntime(step), 2);
    document.getElementById('edit-wip').value = step.wip || 0;

    const scrapEl = document.getElementById('edit-scrap');
    if (scrapEl) scrapEl.value = formatNum(getStepScrap(step), 2);

    const dailyCapEl = document.getElementById('edit-daily-capacity');
    if (dailyCapEl) {
      dailyCapEl.value = (step.dailyCapacity !== null && step.dailyCapacity !== undefined && step.dailyCapacity !== '')
        ? formatNum(step.dailyCapacity, 2)
        : '';
    }

    const ltEl = document.getElementById('edit-lead-time');
    if (ltEl) {
      ltEl.value = (step.leadTime !== null && step.leadTime !== undefined && step.leadTime !== '')
        ? formatNum(step.leadTime, 2)
        : '';
    }

    const taktImgEl = document.getElementById('edit-takt-image');
    if (taktImgEl) {
      taktImgEl.value = (step.taktImage !== null && step.taktImage !== undefined && step.taktImage !== '')
        ? formatNum(step.taktImage, 2)
        : '';
    }

    document.getElementById('edit-opportunity').value = step.opportunity || '';

    const vaSelect = document.getElementById('edit-va-type');
    if (vaSelect) {
      vaSelect.value = isStepNVA(step) ? 'NVA' : 'VA';
    }

    const modalTitle = document.getElementById('modal-edit-title');
    if (modalTitle) {
      modalTitle.innerHTML = sIdx !== null ? `<i data-lucide="pencil"></i> Editar Proceso (${escapeHtml(step.id)})` : `<i data-lucide="plus"></i> Agregar Proceso`;
      if (window.lucide) window.lucide.createIcons();
    }

    const modal = document.getElementById('modal-edit-step');
    if (modal) modal.classList.add('active');
  }

  function saveEditModal() {
    const mIdxInput = document.getElementById('edit-macro-index').value;
    const sIdxInput = document.getElementById('edit-step-index').value;

    let mIdx = parseInt(mIdxInput, 10);
    const macroNameVal = document.getElementById('edit-macro-name').value.trim() || "1. Procesos de Planta";

    if (isNaN(mIdx) || !appState.macroprocesses[mIdx]) {
      mIdx = appState.macroprocesses.findIndex(m => m.name.toLowerCase() === macroNameVal.toLowerCase());
      if (mIdx === -1) {
        appState.macroprocesses.push({ name: macroNameVal, collapsed: false, steps: [] });
        mIdx = appState.macroprocesses.length - 1;
      }
    } else {
      appState.macroprocesses[mIdx].name = macroNameVal;
    }

    const macro = appState.macroprocesses[mIdx];
    const sIdx = sIdxInput !== '' ? parseInt(sIdxInput, 10) : null;

    const vaTypeVal = document.getElementById('edit-va-type') ? document.getElementById('edit-va-type').value : 'VA';
    const isNVA = (vaTypeVal === 'NVA');

    const scrapInput = document.getElementById('edit-scrap');
    const ltInput = document.getElementById('edit-lead-time');
    const dailyCapInput = document.getElementById('edit-daily-capacity');
    const downtimeInput = document.getElementById('edit-downtime');
    const taktImgInput = document.getElementById('edit-takt-image');
    const yieldNum = Number(formatNum(document.getElementById('edit-yield').value, 2)) || 100;
    const uptimeNum = Number(formatNum(document.getElementById('edit-uptime').value, 2));
    const safeUptime = isNaN(uptimeNum) ? 100 : uptimeNum;

    const downtimeVal = (downtimeInput && downtimeInput.value.trim() !== '')
      ? Number(formatNum(downtimeInput.value, 2))
      : Number(formatNum(Math.max(0, 100 - safeUptime), 2));

    const taktImgVal = (taktImgInput && taktImgInput.value.trim() !== '')
      ? Number(formatNum(taktImgInput.value, 2))
      : null;

    const dailyCapVal = (dailyCapInput && dailyCapInput.value.trim() !== '' && Number(dailyCapInput.value) > 0)
      ? Number(formatNum(dailyCapInput.value, 2))
      : null;

    const scrapVal = (scrapInput && scrapInput.value.trim() !== '')
      ? Number(formatNum(scrapInput.value, 2))
      : Number(formatNum(Math.max(0, 100 - yieldNum), 2));

    const ltVal = (ltInput && ltInput.value.trim() !== '' && Number(ltInput.value) > 0)
      ? Number(formatNum(ltInput.value, 2))
      : null;

    const prevStep = (sIdx !== null && macro.steps[sIdx]) ? macro.steps[sIdx] : null;

    const updatedStep = {
      id: normalizeProcessId(document.getElementById('edit-id').value.trim()) || generateNextStepId(),
      name: document.getElementById('edit-name').value.trim() || "Proceso",
      cycleTime: Number(formatNum(document.getElementById('edit-cycle-time').value, 2)) || 0,
      hc: Number(formatNum(document.getElementById('edit-hc').value, 2)) || 1,
      uph: Number(formatNum(document.getElementById('edit-uph').value, 2)) || 0,
      dailyCapacity: dailyCapVal,
      yield: yieldNum,
      uptime: safeUptime,
      downtime: downtimeVal,
      taktImage: taktImgVal,
      wip: Number(document.getElementById('edit-wip').value) || 0,
      scrap: scrapVal,
      leadTime: ltVal,
      opportunity: document.getElementById('edit-opportunity').value.trim(),
      isInspection: isNVA,
      vaType: vaTypeVal,
      manuallyModified: true,
      stdSyncStatus: prevStep ? prevStep.stdSyncStatus : null
    };

    if (sIdx !== null && macro.steps[sIdx]) {
      macro.steps[sIdx] = updatedStep;
    } else {
      macro.steps.push(updatedStep);
    }

    closeModal('modal-edit-step');
    renderVSM();
  }

  function deleteCurrentEditStep() {
    if (!appState.currentEditStep) return;
    const { mIdx, sIdx } = appState.currentEditStep;
    if (mIdx !== null && sIdx !== null && appState.macroprocesses[mIdx] && appState.macroprocesses[mIdx].steps[sIdx]) {
      appState.macroprocesses[mIdx].steps.splice(sIdx, 1);
      if (appState.macroprocesses[mIdx].steps.length === 0) {
        appState.macroprocesses.splice(mIdx, 1);
      }
    }
    closeModal('modal-edit-step');
    renderVSM();
  }

  function closeModal(modalId) {
    const modal = document.getElementById(modalId);
    if (modal) modal.classList.remove('active');
  }

  // Utility to escape HTML
  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  // ==========================================
  // 8. EVENT LISTENERS SETUP
  // ==========================================

  function bindEvents() {
    // Gemba Walk Toggle Buttons (Main & Floating)
    const gembaToggleBtn = document.getElementById('btn-gemba-toggle');
    const floatGembaBtn = document.getElementById('btn-floating-gemba-toggle');

    if (gembaToggleBtn) gembaToggleBtn.addEventListener('click', toggleGembaWalk);
    if (floatGembaBtn) floatGembaBtn.addEventListener('click', toggleGembaWalk);

    // Text Input Fallback (Send button & Enter key)
    const sendBtn = document.getElementById('btn-gemba-send');
    const textInput = document.getElementById('gemba-text-input');

    const handleTextInputSend = () => {
      if (!textInput) return;
      const text = textInput.value.trim();
      if (text) {
        updateLiveTranscriptText(text);
        const parsed = parseGembaPhrase(text);
        if (parsed) {
          executeGembaCommand(parsed);
        }
        textInput.value = '';
      }
    };

    if (sendBtn) sendBtn.addEventListener('click', handleTextInputSend);
    if (textInput) {
      textInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') handleTextInputSend();
      });
    }

    // Mic Hardware Test Button
    const micTestBtn = document.getElementById('btn-test-mic');
    if (micTestBtn) micTestBtn.addEventListener('click', toggleMicrophoneTest);

    // Demo Toyota Button
    const demoBtn = document.getElementById('btn-demo');
    if (demoBtn) {
      demoBtn.addEventListener('click', () => {
        appState.macroprocesses = JSON.parse(JSON.stringify(DEMO_MACROPROCESSES));
        renderVSM();
        requestAnimationFrame(() => ajustarTodoLegible());
        updateGembaStatus("Demo Toyota cargado exitosamente con diseño clásico legible.", "success");
      });
    }

    // Requirement 1: "Importar Excel Universal" Buttons & Inputs
    const btnUniversalExcel = document.getElementById('btn-universal-excel');
    const btnSidebarUniversal = document.getElementById('btn-sidebar-universal-excel');
    const btnUniversalBrowse = document.getElementById('btn-universal-browse');
    const universalExcelInput = document.getElementById('universalExcelInput');

    if (btnUniversalExcel) {
      btnUniversalExcel.addEventListener('click', () => {
        if (appState.universalWorkbook) {
          openUniversalExcelModal();
        } else if (universalExcelInput) {
          openUniversalExcelModal();
          universalExcelInput.click();
        }
      });
    }

    if (btnSidebarUniversal) {
      btnSidebarUniversal.addEventListener('click', () => {
        openUniversalExcelModal();
      });
    }

    if (btnUniversalBrowse && universalExcelInput) {
      btnUniversalBrowse.addEventListener('click', (e) => {
        e.stopPropagation();
        universalExcelInput.click();
      });
    }

    if (universalExcelInput) {
      universalExcelInput.addEventListener('change', (e) => {
        if (e.target.files && e.target.files[0]) {
          handleFileUpload(e.target.files[0]);
          e.target.value = '';
        }
      });
    }

    // Modal Dropzone Drag & Drop
    const modalDropzone = document.getElementById('universal-modal-dropzone');
    if (modalDropzone) {
      modalDropzone.addEventListener('click', () => {
        if (universalExcelInput) universalExcelInput.click();
      });
      modalDropzone.addEventListener('dragover', (e) => {
        e.preventDefault();
        modalDropzone.classList.add('drag-over');
      });
      modalDropzone.addEventListener('dragleave', () => {
        modalDropzone.classList.remove('drag-over');
      });
      modalDropzone.addEventListener('drop', (e) => {
        e.preventDefault();
        modalDropzone.classList.remove('drag-over');
        if (e.dataTransfer.files && e.dataTransfer.files[0]) {
          handleFileUpload(e.dataTransfer.files[0]);
        }
      });
    }

    // Sheet Selector, Header Row Selector & Preset Controls inside Universal Modal
    const sheetSelect = document.getElementById('universal-sheet-select');
    if (sheetSelect) {
      sheetSelect.addEventListener('change', (e) => {
        loadUniversalSheet(e.target.value, null);
      });
    }

    const headerRowSelect = document.getElementById('universal-header-row');
    if (headerRowSelect) {
      headerRowSelect.addEventListener('change', (e) => {
        const idx = parseInt(e.target.value, 10) || 0;
        loadUniversalSheet(appState.universalActiveSheet, idx);
      });
    }

    const presetSelect = document.getElementById('mapping-preset-select');
    const deletePresetBtn = document.getElementById('btn-delete-preset');
    if (presetSelect) {
      presetSelect.addEventListener('change', (e) => {
        const selectedPreset = e.target.value;
        if (deletePresetBtn) {
          deletePresetBtn.style.display = isCustomPreset(selectedPreset) ? 'inline-flex' : 'none';
        }
        const { mapping, matchMeta } = autoDetectColumnMapping(appState.universalHeaders, selectedPreset);
        appState.universalCurrentMapping = mapping;
        appState.universalMatchMeta = matchMeta;
        refreshUniversalMapperUI();
      });
    }

    const savePresetBtn = document.getElementById('btn-save-preset');
    if (savePresetBtn) savePresetBtn.addEventListener('click', saveCurrentMappingPreset);
    if (deletePresetBtn) deletePresetBtn.addEventListener('click', deleteSelectedCustomPreset);

    const redetectBtn = document.getElementById('btn-redetect-columns');
    if (redetectBtn) {
      redetectBtn.addEventListener('click', () => {
        const { mapping, matchMeta } = autoDetectColumnMapping(appState.universalHeaders, 'auto');
        appState.universalCurrentMapping = mapping;
        appState.universalMatchMeta = matchMeta;
        if (presetSelect) presetSelect.value = 'auto';
        refreshUniversalMapperUI();
      });
    }

    // Universal Mapper Modal Confirm, Save Standard DB Only & Close
    const btnConfirmMapping = document.getElementById('btn-confirm-mapping');
    const btnSaveStdDbOnly = document.getElementById('btn-save-std-db-only');
    const btnCancelMapping = document.getElementById('btn-cancel-mapping');
    const btnCloseMapper = document.getElementById('btn-close-mapper');

    if (btnConfirmMapping) btnConfirmMapping.addEventListener('click', processUniversalImportConfirmation);
    if (btnSaveStdDbOnly) {
      btnSaveStdDbOnly.addEventListener('click', () => {
        syncStandardTimesDatabaseFromCurrentSheet();
        closeModal('modal-mapper');
        const count = appState.standardTimesDatabase.length;
        updateGembaStatus(`Base maestra cargada (${count} procesos). Lista para Gemba Walk y "Aplicar Tiempos Estándar".`, 'success');
        if (appState.pendingApplyStdTimesAfterLoad) {
          appState.pendingApplyStdTimesAfterLoad = false;
          applyStandardTimesToAllVSM();
        }
      });
    }
    if (btnCancelMapping) btnCancelMapping.addEventListener('click', () => {
      appState.pendingApplyStdTimesAfterLoad = false;
      closeModal('modal-mapper');
    });
    if (btnCloseMapper) btnCloseMapper.addEventListener('click', () => {
      appState.pendingApplyStdTimesAfterLoad = false;
      closeModal('modal-mapper');
    });

    // "📥 Aplicar Tiempos Estándar" Buttons & "Sincronización Automática" Toggle
    const btnApplyStdHeader = document.getElementById('btn-apply-std-times');
    const btnApplyStdGemba = document.getElementById('btn-gemba-apply-std-times');
    const chkAutoSyncStd = document.getElementById('chk-auto-sync-std');
    const btnOkStdSummary = document.getElementById('btn-ok-std-summary');
    const btnCloseStdSummary = document.getElementById('btn-close-std-summary');

    if (btnApplyStdHeader) btnApplyStdHeader.addEventListener('click', applyStandardTimesToAllVSM);
    if (btnApplyStdGemba) btnApplyStdGemba.addEventListener('click', applyStandardTimesToAllVSM);

    // Restore persisted Standard Times DB & Auto-Sync preference if present
    try {
      const savedAutoSync = localStorage.getItem(STD_AUTOSYNC_STORAGE_KEY);
      if (savedAutoSync !== null) {
        appState.autoSyncStdTimes = savedAutoSync === 'true';
      }
      const savedDb = localStorage.getItem(STD_DB_STORAGE_KEY);
      if (savedDb) {
        const parsedDb = JSON.parse(savedDb);
        if (Array.isArray(parsedDb) && parsedDb.length > 0) {
          appState.standardTimesDatabase = parsedDb;
        }
      }
    } catch (e) { }

    if (chkAutoSyncStd) {
      chkAutoSyncStd.checked = Boolean(appState.autoSyncStdTimes);
      chkAutoSyncStd.addEventListener('change', (e) => {
        appState.autoSyncStdTimes = e.target.checked;
        try {
          localStorage.setItem(STD_AUTOSYNC_STORAGE_KEY, String(appState.autoSyncStdTimes));
        } catch (err) { }
        updateGembaStatus(
          appState.autoSyncStdTimes
            ? 'Sincronización Automática activada para nuevos procesos del Gemba Walk.'
            : 'Sincronización Automática desactivada (usa "Aplicar Tiempos Estándar" cuando desees).',
          'normal'
        );
      });
    }
    updateStandardDbStatusBadge();

    if (btnOkStdSummary) btnOkStdSummary.addEventListener('click', () => closeModal('modal-std-times-summary'));
    if (btnCloseStdSummary) btnCloseStdSummary.addEventListener('click', () => closeModal('modal-std-times-summary'));

    // New Process Confirmation Modal ("¿Crear nuevo proceso?")
    const btnCreateSelectedProcs = document.getElementById('btn-create-selected-processes');
    const btnSkipNewProcs = document.getElementById('btn-skip-new-processes');
    const btnCloseConfirmNew = document.getElementById('btn-close-confirm-new');

    if (btnCreateSelectedProcs) {
      btnCreateSelectedProcs.addEventListener('click', () => {
        const checkedIndices = [];
        document.querySelectorAll('.new-proc-checkbox:checked').forEach(cb => {
          checkedIndices.push(parseInt(cb.dataset.candidateIdx, 10));
        });
        finalizeUniversalImport(checkedIndices);
      });
    }
    if (btnSkipNewProcs) {
      btnSkipNewProcs.addEventListener('click', () => {
        finalizeUniversalImport([]);
      });
    }
    if (btnCloseConfirmNew) {
      btnCloseConfirmNew.addEventListener('click', () => closeModal('modal-confirm-new-process'));
    }

    // Save Project & Load Project Buttons (Requirement 14)
    const btnSaveProject = document.getElementById('btn-save-project');
    const btnLoadProject = document.getElementById('btn-load-project');
    const projectFileInput = document.getElementById('projectFileInput');

    if (btnSaveProject) btnSaveProject.addEventListener('click', saveVSMProject);
    if (btnLoadProject && projectFileInput) {
      btnLoadProject.addEventListener('click', () => projectFileInput.click());
      projectFileInput.addEventListener('change', (e) => {
        if (e.target.files && e.target.files[0]) {
          loadVSMProjectFromFile(e.target.files[0]);
          e.target.value = '';
        }
      });
    }

    // Export Excel Button
    const exportExcelBtn = document.getElementById('btn-export-excel');
    if (exportExcelBtn) exportExcelBtn.addEventListener('click', exportVSMToExcel);

    // Download Template Button
    const downloadTemplateBtn = document.getElementById('btn-download-excel-template');
    if (downloadTemplateBtn) downloadTemplateBtn.addEventListener('click', downloadExcelTemplate);

    // Export PDF / Print Button
    const exportPdfBtn = document.getElementById('btn-export-pdf');
    if (exportPdfBtn) {
      exportPdfBtn.addEventListener('click', () => {
        window.print();
      });
    }

    // Add Step Button
    const addStepBtn = document.getElementById('btn-add-step');
    if (addStepBtn) {
      addStepBtn.addEventListener('click', () => {
        openEditModal(0, null);
      });
    }

    // Clear VSM Button
    const clearBtn = document.getElementById('btn-clear');
    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        if (confirm("¿Estás seguro de que deseas limpiar el Value Stream Map?")) {
          appState.macroprocesses = [];
          renderVSM();
          updateGembaStatus("Value Stream Map limpiado.", "normal");
        }
      });
    }

    // Input listeners for Logistics & Demand Parameters
    const bindInput = (id, prop) => {
      const el = document.getElementById(id);
      if (el) {
        el.addEventListener('input', () => {
          appState[prop] = Number(el.value) || 0;
          renderVSM();
        });
      }
    };
    bindInput('supplier-lead-time', 'supplierLeadTime');
    bindInput('customer-demand', 'customerDemand');
    bindInput('work-hours', 'workHours');
    bindInput('num-shifts', 'numShifts');
    bindInput('break-time', 'breakTime');

    // Drag & Drop File Zone in Sidebar
    const dropZone = document.getElementById('drop-zone');
    const fileInput = document.getElementById('file-input');

    if (dropZone) {
      dropZone.addEventListener('click', () => {
        if (fileInput) fileInput.click();
      });
      dropZone.addEventListener('dragover', (e) => {
        e.preventDefault();
        dropZone.style.borderColor = 'var(--color-blue)';
      });
      dropZone.addEventListener('dragleave', () => {
        dropZone.style.borderColor = 'var(--border-color)';
      });
      dropZone.addEventListener('drop', (e) => {
        e.preventDefault();
        dropZone.style.borderColor = 'var(--border-color)';
        if (e.dataTransfer.files && e.dataTransfer.files[0]) {
          handleFileUpload(e.dataTransfer.files[0]);
        }
      });
    }
    if (fileInput) {
      fileInput.addEventListener('change', (e) => {
        if (e.target.files && e.target.files[0]) {
          handleFileUpload(e.target.files[0]);
          e.target.value = '';
        }
      });
    }

    // Zoom & Panorama View Controls (Req 5, 6, 9)
    const wrapper = document.getElementById('vsm-scalable-wrapper');
    const scrollArea = document.getElementById('vsm-scroll-area');
    const selectZoomPreset = document.getElementById('select-zoom-preset');

    const zoomReadoutEl = document.getElementById('zoom-level-readout');

    const setZoom = (factor, updatePresetDropdown = true) => {
      appState.zoomFactor = Math.max(0.15, Math.min(2.0, factor));
      if (wrapper) {
        wrapper.style.transform = `scale(${appState.zoomFactor})`;
      }
      syncZoomSizerDimensions();
      if (zoomReadoutEl) {
        zoomReadoutEl.textContent = `${Math.round(appState.zoomFactor * 100)}%`;
      }
      if (updatePresetDropdown && selectZoomPreset) {
        const matchingOpt = [...selectZoomPreset.options].find(o => parseFloat(o.value) === Math.round(appState.zoomFactor * 100) / 100);
        selectZoomPreset.value = matchingOpt ? matchingOpt.value : 'custom';
      }
      requestAnimationFrame(() => updateMinimapViewportIndicator());
    };

    // ==========================================
    // VISTA PANORAMA INTELIGENTE (Requirements 1, 2, 7 & 8)
    // ==========================================
    const sidebarEl = document.querySelector('.sidebar');
    const btnToggleSidebar = document.getElementById('btn-toggle-sidebar');
    const btnZoomPanorama = document.getElementById('btn-zoom-panorama');

    // Collapsible Lean Metrics Panel
    const metricsWrapper = document.getElementById('metrics-collapsible-panel');
    const btnToggleMetrics = document.getElementById('btn-toggle-metrics-panel');
    const btnArrowMetrics = document.getElementById('btn-arrow-metrics');

    const toggleMetricsPanel = () => {
      if (!metricsWrapper) return;
      metricsWrapper.classList.toggle('collapsed');
      const isCollapsed = metricsWrapper.classList.contains('collapsed');
      const arrowIcon = metricsWrapper.querySelector('.arrow-icon');
      const labelEl = document.getElementById('toggle-metrics-label');
      if (arrowIcon) {
        arrowIcon.textContent = isCollapsed ? '▼' : '▲';
      }
      if (labelEl) {
        labelEl.textContent = isCollapsed ? 'Detalle Lean' : 'Contraer';
      }
      if (appState.isPanorama) {
        setTimeout(activatePanoramaMode, 180);
      }
    };

    if (btnToggleMetrics) btnToggleMetrics.addEventListener('click', toggleMetricsPanel);
    if (btnArrowMetrics) {
      btnArrowMetrics.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleMetricsPanel();
      });
    }

    // Sidebar toggler (Standard -> Icons-only -> Collapsed)
    if (btnToggleSidebar && sidebarEl) {
      btnToggleSidebar.addEventListener('click', () => {
        if (!sidebarEl.classList.contains('icons-only') && !sidebarEl.classList.contains('collapsed')) {
          sidebarEl.classList.add('icons-only');
          sidebarEl.classList.remove('collapsed');
        } else if (sidebarEl.classList.contains('icons-only')) {
          sidebarEl.classList.remove('icons-only');
          sidebarEl.classList.add('collapsed');
        } else {
          sidebarEl.classList.remove('collapsed');
          sidebarEl.classList.remove('icons-only');
        }
        if (appState.isPanorama) {
          setTimeout(activatePanoramaMode, 150);
        }
      });
    }

    /**
     * Ajustar Todo (Req 23, 24, 26):
     * Calculates an optimal zoom without sacrificing legibility (never compresses boxes below 72%),
     * enabling smooth intelligent horizontal scrolling when there are many processes.
     */
    function ajustarTodoLegible() {
      appState.isPanorama = false;
      if (!wrapper || !scrollArea) return;

      const totalLoaded = appState.macroprocesses.reduce((acc, m) => acc + (m.steps ? m.steps.length : 0), 0);
      const viewportW = scrollArea.clientWidth || window.innerWidth || 1200;
      const viewportH = scrollArea.clientHeight || window.innerHeight || 700;

      wrapper.style.transform = 'scale(1)';
      appState.zoomFactor = 1.0;
      adjustCanvasDimensions();
      const freshMetrics = calculateMetrics();
      renderTimelineLadder(freshMetrics);
      renderInformationFlowArrows();

      const contentW = wrapper.offsetWidth || 1200;
      const contentH = wrapper.offsetHeight || 600;

      const fitW = (viewportW - 36) / Math.max(contentW, 100);
      const fitH = (viewportH - 32) / Math.max(contentH, 100);

      // Fit height cleanly and fit width down to a minimum readable threshold of 72% (scroll horizontally if wider)
      let targetScale = Math.min(fitW, fitH);
      targetScale = Math.max(0.72, Math.min(1.0, Math.min(fitH, Math.max(targetScale, 0.72))));

      setZoom(targetScale, false);
      if (selectZoomPreset) selectZoomPreset.value = 'fit-readable';
      scrollArea.scrollTo({ left: 0, top: 0, behavior: 'smooth' });

      updateGembaStatus(
        `Ajustar Todo aplicado (${Math.round(targetScale * 100)}%): ${totalLoaded} procesos alineados con legibilidad completa.`,
        'success'
      );
    }

    /**
     * Vista Panorama (Req 25):
     * Shows the entire VSM proportionally end-to-end without distorting card aspect ratios.
     */
    function activatePanoramaMode() {
      appState.isPanorama = true;
      if (!wrapper || !scrollArea) return;

      const totalLoaded = appState.macroprocesses.reduce((acc, m) => acc + (m.steps ? m.steps.length : 0), 0);
      const viewportW = scrollArea.clientWidth || window.innerWidth || 1200;
      const viewportH = scrollArea.clientHeight || window.innerHeight || 700;

      wrapper.style.transform = 'scale(1)';
      appState.zoomFactor = 1.0;
      adjustCanvasDimensions();
      const freshMetrics = calculateMetrics();
      renderTimelineLadder(freshMetrics);
      renderInformationFlowArrows();

      const contentW = wrapper.offsetWidth || 1200;
      const contentH = wrapper.offsetHeight || 600;

      const fitFactorW = (viewportW - 36) / Math.max(contentW, 100);
      const fitFactorH = (viewportH - 32) / Math.max(contentH, 100);
      const targetScale = Math.max(0.15, Math.min(1.0, Math.min(fitFactorW, fitFactorH)));

      setZoom(targetScale, false);
      if (selectZoomPreset) selectZoomPreset.value = 'fit-panorama';
      scrollArea.scrollTo({ left: 0, top: 0, behavior: 'auto' });

      updateGembaStatus(
        `Vista Panorama activa: ${totalLoaded} procesos visibles de extremo a extremo (${Math.round(targetScale * 100)}%).`,
        'success'
      );
    }

    const btnAjustarTodo = document.getElementById('btn-ajustar-todo');
    if (btnAjustarTodo) {
      btnAjustarTodo.addEventListener('click', () => {
        ajustarTodoLegible();
      });
    }

    if (btnZoomPanorama) {
      btnZoomPanorama.addEventListener('click', () => {
        activatePanoramaMode();
      });
    }

    const zoomToFitWidth = () => {
      ajustarTodoLegible();
    };

    const fitScreenBtn = document.getElementById('btn-fit-screen');
    const zoomInBtn = document.getElementById('btn-zoom-in');
    const zoomOutBtn = document.getElementById('btn-zoom-out');
    const zoomResetBtn = document.getElementById('btn-zoom-reset');

    if (fitScreenBtn) fitScreenBtn.addEventListener('click', ajustarTodoLegible);
    if (zoomInBtn) zoomInBtn.addEventListener('click', () => {
      appState.isPanorama = false;
      setZoom(appState.zoomFactor + 0.15, true);
    });
    if (zoomOutBtn) zoomOutBtn.addEventListener('click', () => {
      appState.isPanorama = false;
      setZoom(Math.max(0.25, appState.zoomFactor - 0.15), true);
    });
    if (zoomResetBtn) zoomResetBtn.addEventListener('click', () => {
      appState.isPanorama = false;
      setZoom(1.0, true);
    });

    if (selectZoomPreset) {
      selectZoomPreset.addEventListener('change', (e) => {
        const val = e.target.value;
        if (val === 'fit-readable' || val === 'fit-screen' || val === 'fit-width') {
          ajustarTodoLegible();
        } else if (val === 'fit-panorama') {
          activatePanoramaMode();
        } else if (!isNaN(parseFloat(val))) {
          appState.isPanorama = false;
          setZoom(parseFloat(val), false);
        }
      });
    }

    // Smooth Drag-to-Pan & Ctrl+Wheel Zoom on Canvas
    if (scrollArea) {
      let isPanning = false;
      let startX = 0;
      let startY = 0;
      let startScrollLeft = 0;
      let startScrollTop = 0;

      scrollArea.addEventListener('mousedown', (e) => {
        if (e.button !== 0 || e.target.closest('.vsm-step-card, button, input, select')) return;
        isPanning = true;
        scrollArea.classList.add('is-panning');
        startX = e.clientX;
        startY = e.clientY;
        startScrollLeft = scrollArea.scrollLeft;
        startScrollTop = scrollArea.scrollTop;
      });

      window.addEventListener('mousemove', (e) => {
        if (!isPanning) return;
        scrollArea.scrollLeft = startScrollLeft - (e.clientX - startX);
        scrollArea.scrollTop = startScrollTop - (e.clientY - startY);
      });

      window.addEventListener('mouseup', () => {
        if (isPanning) {
          isPanning = false;
          scrollArea.classList.remove('is-panning');
        }
      });

      scrollArea.addEventListener('wheel', (e) => {
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          appState.isPanorama = false;
          const delta = e.deltaY < 0 ? 0.08 : -0.08;
          setZoom(appState.zoomFactor + delta, true);
        }
      }, { passive: false });

      scrollArea.addEventListener('scroll', () => {
        updateMinimapViewportIndicator();
      });
    }

    // Minimap Header Toggle & Click / Drag Rapid Navigation (Req 21, 22)
    const btnToggleMinimap = document.getElementById('btn-toggle-minimap');
    const minimapHeaderBar = document.getElementById('minimap-header-bar');
    const minimapContainer = document.getElementById('vsm-minimap-container');
    const toggleMinimapCollapse = (e) => {
      if (e) e.stopPropagation();
      if (!minimapContainer) return;
      minimapContainer.classList.toggle('collapsed');
      if (btnToggleMinimap) {
        btnToggleMinimap.textContent = minimapContainer.classList.contains('collapsed') ? '+' : '−';
      }
    };
    if (btnToggleMinimap) btnToggleMinimap.addEventListener('click', toggleMinimapCollapse);
    if (minimapHeaderBar) minimapHeaderBar.addEventListener('click', toggleMinimapCollapse);

    const minimapCanvas = document.getElementById('minimap-canvas');
    if (minimapCanvas && scrollArea) {
      let isMinimapDragging = false;
      const panFromMinimapEvent = (e, smooth = false) => {
        const rect = minimapCanvas.getBoundingClientRect();
        const pctX = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
        const pctY = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
        const maxLeft = Math.max(0, scrollArea.scrollWidth - scrollArea.clientWidth);
        const maxTop = Math.max(0, scrollArea.scrollHeight - scrollArea.clientHeight);
        scrollArea.scrollTo({
          left: pctX * maxLeft,
          top: pctY * maxTop,
          behavior: smooth ? 'smooth' : 'auto'
        });
      };

      minimapCanvas.addEventListener('mousedown', (e) => {
        if (e.target.closest('.minimap-svg-step')) return;
        isMinimapDragging = true;
        panFromMinimapEvent(e, true);
      });
      window.addEventListener('mousemove', (e) => {
        if (isMinimapDragging) panFromMinimapEvent(e, false);
      });
      window.addEventListener('mouseup', () => {
        isMinimapDragging = false;
      });
    }

    // Setup Live Search for processes (Req 13)
    setupProcessSearch();

    // Modals Close & Action buttons
    const btnSaveEdit = document.getElementById('btn-save-edit');
    const btnCancelEdit = document.getElementById('btn-cancel-edit');
    const btnCloseEdit = document.getElementById('btn-close-edit');
    const btnDeleteStep = document.getElementById('btn-delete-step');

    if (btnSaveEdit) btnSaveEdit.addEventListener('click', saveEditModal);
    if (btnCancelEdit) btnCancelEdit.addEventListener('click', () => closeModal('modal-edit-step'));
    if (btnCloseEdit) btnCloseEdit.addEventListener('click', () => closeModal('modal-edit-step'));
    if (btnDeleteStep) btnDeleteStep.addEventListener('click', deleteCurrentEditStep);

    const btnOkExcelSummary = document.getElementById('btn-ok-excel-summary');
    const btnCloseExcelSummary = document.getElementById('btn-close-excel-summary');
    if (btnOkExcelSummary) btnOkExcelSummary.addEventListener('click', () => closeModal('modal-excel-summary'));
    if (btnCloseExcelSummary) btnCloseExcelSummary.addEventListener('click', () => closeModal('modal-excel-summary'));

    // Toggle Gemba Cheatsheet expand / collapse
    const btnToggleCheatsheet = document.getElementById('btn-toggle-cheatsheet');
    const cheatsheetContainer = document.getElementById('gemba-cheatsheet');
    if (btnToggleCheatsheet && cheatsheetContainer) {
      btnToggleCheatsheet.addEventListener('click', () => {
        cheatsheetContainer.classList.toggle('collapsed');
      });
      btnToggleCheatsheet.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          cheatsheetContainer.classList.toggle('collapsed');
        }
      });
    }

    // Initialize speech recognition setup
    setupSpeechRecognition();

    // Resize event to recalculate zoom dynamically
    window.addEventListener('resize', () => {
      if (appState.isPanorama) {
        activatePanoramaMode();
      } else {
        syncZoomSizerDimensions();
        updateMinimapViewportIndicator();
      }
    });

    // Default startup view: legible single-row Toyota VSM (never shrinks fonts or hides sidebar)
    setTimeout(() => {
      ajustarTodoLegible();
    }, 200);
  }

  // Initialize Application
  bindEvents();
  renderVSM();
});
