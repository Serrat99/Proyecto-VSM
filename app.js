// Global Toyota VSM Application State
let vsmData = [];
let logisticsParams = {
  supplierLeadTime: 3.0,
  customerDemand: 1000,
  workHours: 8.0,
  numShifts: 2,
  breakTime: 30
};

// Column mapping temp storage
let uploadedHeaders = [];
let uploadedSheetsData = {}; // maps sheetName -> array of rows
let columnMapping = {
  name: -1,
  cycleTime: -1,
  yield: -1,
  wip: -1,
  hc: -1,
  isInspection: -1
};

// Default Toyota Multi-Macroprocess Demo Data
const DEMO_TOYOTA_VSM = [
  {
    macroName: "1. Preparación",
    isExpanded: true,
    steps: [
      { name: "Corte Láser", cycleTime: 35, yield: 99, wip: 120, hc: 1, isInspection: false },
      { name: "Doblado CNC", cycleTime: 48, yield: 97, wip: 180, hc: 2, isInspection: false }
    ]
  },
  {
    macroName: "2. Ensamble",
    isExpanded: true,
    steps: [
      { name: "Soldadura Robot", cycleTime: 40, yield: 95, wip: 250, hc: 1, isInspection: false },
      { name: "Inspección Ultrasonido", cycleTime: 75, yield: 100, wip: 40, hc: 2, isInspection: true }
    ]
  },
  {
    macroName: "3. Acabado y Test",
    isExpanded: true,
    steps: [
      { name: "Pintura Polvo", cycleTime: 50, yield: 93, wip: 300, hc: 3, isInspection: false },
      { name: "Ensamblaje Final", cycleTime: 65, yield: 98, wip: 90, hc: 4, isInspection: false },
      { name: "Prueba Funcional", cycleTime: 42, yield: 96, wip: 60, hc: 2, isInspection: true }
    ]
  }
];

// Wait for DOM to load
document.addEventListener("DOMContentLoaded", () => {
  initApp();
});

function initApp() {
  // Load initial Toyota demo data
  vsmData = JSON.parse(JSON.stringify(DEMO_TOYOTA_VSM));
  
  // Set initial UI parameters values
  document.getElementById("supplier-lead-time").value = logisticsParams.supplierLeadTime;
  document.getElementById("customer-demand").value = logisticsParams.customerDemand;
  document.getElementById("work-hours").value = logisticsParams.workHours;
  document.getElementById("num-shifts").value = logisticsParams.numShifts;
  document.getElementById("break-time").value = logisticsParams.breakTime;

  // Set up event listeners
  setupEventListeners();

  // Initial calculations & rendering
  recalculateLeanEngine();
}

function setupEventListeners() {
  // Parameter Inputs
  const paramInputs = ["supplier-lead-time", "customer-demand", "work-hours", "num-shifts", "break-time"];
  paramInputs.forEach(id => {
    document.getElementById(id).addEventListener("input", (e) => {
      let val = parseFloat(e.target.value) || 0;
      const key = id.replace(/-([a-z])/g, (g) => g[1].toUpperCase());
      logisticsParams[key] = val;
      recalculateLeanEngine();
    });
  });

  // Action Buttons
  document.getElementById("btn-demo").addEventListener("click", () => {
    vsmData = JSON.parse(JSON.stringify(DEMO_TOYOTA_VSM));
    recalculateLeanEngine();
    showFileStatus("Cargado VSM estilo Toyota con éxito.", "success");
  });

  document.getElementById("btn-clear").addEventListener("click", () => {
    vsmData = [];
    recalculateLeanEngine();
    showFileStatus("VSM borrado. Carga datos o agrega procesos.", "success");
  });

  document.getElementById("btn-add-step").addEventListener("click", () => {
    openEditModal(-1, -1);
  });

  // Export Buttons
  document.getElementById("btn-export-excel").addEventListener("click", exportToExcel);
  document.getElementById("btn-export-pdf").addEventListener("click", () => {
    window.print();
  });

  // Gemba Assistant Controls
  document.getElementById("btn-gemba-mic").addEventListener("click", startVoiceRecognition);
  document.getElementById("btn-gemba-send").addEventListener("click", handleGembaTextSubmit);
  document.getElementById("gemba-text-input").addEventListener("keypress", (e) => {
    if (e.key === "Enter") {
      handleGembaTextSubmit();
    }
  });

  // File Upload Elements
  const dropZone = document.getElementById("drop-zone");
  const fileInput = document.getElementById("file-input");

  dropZone.addEventListener("click", () => fileInput.click());
  
  dropZone.addEventListener("dragover", (e) => {
    e.preventDefault();
    dropZone.style.borderColor = "var(--color-blue)";
    dropZone.style.backgroundColor = "var(--color-blue-light)";
  });

  dropZone.addEventListener("dragleave", () => {
    dropZone.style.borderColor = "var(--border-color)";
    dropZone.style.backgroundColor = "transparent";
  });

  dropZone.addEventListener("drop", (e) => {
    e.preventDefault();
    dropZone.style.borderColor = "var(--border-color)";
    dropZone.style.backgroundColor = "transparent";
    if (e.dataTransfer.files.length > 0) {
      handleUploadedFile(e.dataTransfer.files[0]);
    }
  });

  fileInput.addEventListener("change", (e) => {
    if (e.target.files.length > 0) {
      handleUploadedFile(e.target.files[0]);
    }
  });

  // Modal close/cancel buttons
  document.getElementById("btn-close-mapper").addEventListener("click", () => toggleModal("modal-mapper", false));
  document.getElementById("btn-cancel-mapping").addEventListener("click", () => toggleModal("modal-mapper", false));
  document.getElementById("btn-confirm-mapping").addEventListener("click", processMappedColumns);

  document.getElementById("btn-close-edit").addEventListener("click", () => toggleModal("modal-edit-step", false));
  document.getElementById("btn-cancel-edit").addEventListener("click", () => toggleModal("modal-edit-step", false));
  document.getElementById("btn-save-edit").addEventListener("click", saveEditStep);
  document.getElementById("btn-delete-step").addEventListener("click", deleteStep);

  // Resize window triggers redrawing information flow lines
  window.addEventListener("resize", drawInformationFlows);
}

// Universal File Upload Handler with sheet tabs loops
function handleUploadedFile(file) {
  const extension = file.name.split('.').pop().toLowerCase();
  showFileStatus("Leyendo estructura de pestañas...", "success");

  if (extension === 'csv') {
    Papa.parse(file, {
      complete: function(results) {
        if (results.data && results.data.length > 1) {
          const rows = results.data.filter(row => row.some(cell => cell !== ""));
          uploadedHeaders = rows[0];
          rows.shift();
          
          uploadedSheetsData = { "Flujo Principal": rows };
          initiateSmartMapping();
        } else {
          showFileStatus("El archivo CSV está vacío.", "error");
        }
      },
      error: function() {
        showFileStatus("Error al leer el archivo CSV.", "error");
      }
    });
  } else if (extension === 'xlsx' || extension === 'xls') {
    const reader = new FileReader();
    reader.onload = function(e) {
      const data = new Uint8Array(e.target.result);
      const workbook = XLSX.read(data, {type: 'array'});
      
      uploadedSheetsData = {};
      let firstSheetName = "";

      workbook.SheetNames.forEach((sheetName, index) => {
        const worksheet = workbook.Sheets[sheetName];
        const jsonData = XLSX.utils.sheet_to_json(worksheet, {header: 1});
        if (jsonData && jsonData.length > 0) {
          const rows = jsonData.filter(row => row.some(cell => cell !== null && cell !== ""));
          if (rows.length > 1) {
            uploadedSheetsData[sheetName] = rows;
            if (!firstSheetName) firstSheetName = sheetName;
          }
        }
      });

      if (Object.keys(uploadedSheetsData).length > 0) {
        // Use first sheet headers to initialize smart mapper
        const firstSheetRows = uploadedSheetsData[firstSheetName];
        uploadedHeaders = firstSheetRows[0];
        // headers remain inside sheet data for now, we will slice during confirmation
        initiateSmartMapping();
      } else {
        showFileStatus("No se encontraron pestañas válidas con datos en el Excel.", "error");
      }
    };
    reader.readAsArrayBuffer(file);
  } else {
    showFileStatus("Formato de archivo no soportado. Usa CSV, XLSX o XLS.", "error");
  }
}

// Smart Mapping logic
function initiateSmartMapping() {
  const matchingKeywords = {
    name: ["nombre", "proceso", "step", "name", "operacion", "maquina", "description"],
    cycleTime: ["tiempo de ciclo", "cycle time", "tiempo", "ct", "segundos", "seconds", "t/c"],
    yield: ["yield", "rendimiento", "calidad", "defectos", "scrap", "aprobacion"],
    wip: ["wip", "inventario", "stock", "cola", "inventario anterior", "piezas"],
    hc: ["head count", "hc", "operarios", "personal", "h.c.", "workers"],
    isInspection: ["inspeccion", "inspección", "control", "calidad control", "isinspection"]
  };

  columnMapping = { name: -1, cycleTime: -1, yield: -1, wip: -1, hc: -1, isInspection: -1 };

  uploadedHeaders.forEach((header, idx) => {
    const cleanHeader = header.toString().toLowerCase().trim();
    for (let key in matchingKeywords) {
      if (columnMapping[key] === -1) {
        const matched = matchingKeywords[key].some(keyword => cleanHeader.includes(keyword));
        if (matched) {
          columnMapping[key] = idx;
        }
      }
    }
  });

  // Render modal mapping form
  const mappingRowsContainer = document.getElementById("mapping-rows");
  mappingRowsContainer.innerHTML = "";

  const leanFields = [
    { key: "name", label: "Nombre de Proceso (Obligatorio)", required: true },
    { key: "cycleTime", label: "Tiempo de Ciclo (CT s) (Obligatorio)", required: true },
    { key: "yield", label: "Rendimiento/Yield (%)", required: false },
    { key: "wip", label: "Inventario (WIP)", required: false },
    { key: "hc", label: "Head Count (Operarios)", required: false },
    { key: "isInspection", label: "Operación de Inspección (Y/N)", required: false }
  ];

  leanFields.forEach(field => {
    const row = document.createElement("tr");
    const tdLabel = document.createElement("td");
    tdLabel.innerHTML = `<strong>${field.label}</strong>`;
    row.appendChild(tdLabel);

    const tdSelect = document.createElement("td");
    const select = document.createElement("select");
    select.id = `select-mapping-${field.key}`;
    
    const optionNone = document.createElement("option");
    optionNone.value = "-1";
    optionNone.textContent = field.required ? "-- Selecciona Columna --" : "-- No Asignado (Valores por defecto) --";
    select.appendChild(optionNone);

    uploadedHeaders.forEach((header, idx) => {
      const option = document.createElement("option");
      option.value = idx;
      option.textContent = header;
      if (columnMapping[field.key] === idx) {
        option.selected = true;
      }
      select.appendChild(option);
    });

    tdSelect.appendChild(select);
    row.appendChild(tdSelect);
    mappingRowsContainer.appendChild(row);
  });

  toggleModal("modal-mapper", true);
}

function processMappedColumns() {
  const nameIdx = parseInt(document.getElementById("select-mapping-name").value);
  const cycleTimeIdx = parseInt(document.getElementById("select-mapping-cycleTime").value);
  const yieldIdx = parseInt(document.getElementById("select-mapping-yield").value);
  const wipIdx = parseInt(document.getElementById("select-mapping-wip").value);
  const hcIdx = parseInt(document.getElementById("select-mapping-hc").value);
  const isInspectionIdx = parseInt(document.getElementById("select-mapping-isInspection").value);

  if (nameIdx === -1 || cycleTimeIdx === -1) {
    alert("Las columnas Nombre y Tiempo de Ciclo son obligatorias para calcular el VSM.");
    return;
  }

  // Clear current state and build from tabs
  vsmData = [];

  for (let sheetName in uploadedSheetsData) {
    const rows = uploadedSheetsData[sheetName];
    // Copy the rows array so we don't mutate original
    const dataRows = [...rows];
    
    // Check if first row is header (which it is)
    dataRows.shift(); 

    const stepsList = [];
    dataRows.forEach(row => {
      let stepName = row[nameIdx] ? row[nameIdx].toString().trim() : "Proceso";
      let ct = parseFloat(row[cycleTimeIdx]);
      if (isNaN(ct) || ct < 0) ct = 10;

      let yld = 100;
      if (yieldIdx !== -1 && row[yieldIdx] !== undefined) {
        let val = parseFloat(row[yieldIdx]);
        if (!isNaN(val)) {
          yld = val > 1 ? val : val * 100;
          yld = Math.min(100, Math.max(1, yld));
        }
      }

      let wipVal = 0;
      if (wipIdx !== -1 && row[wipIdx] !== undefined) {
        let val = parseInt(row[wipIdx]);
        if (!isNaN(val)) wipVal = Math.max(0, val);
      }

      let hcVal = 1;
      if (hcIdx !== -1 && row[hcIdx] !== undefined) {
        let val = parseInt(row[hcIdx]);
        if (!isNaN(val)) hcVal = Math.max(0, val);
      }

      let isInsp = false;
      if (isInspectionIdx !== -1 && row[isInspectionIdx] !== undefined) {
        const str = row[isInspectionIdx].toString().toLowerCase().trim();
        isInsp = ["si", "sí", "true", "1", "yes", "y", "s", "inspeccion", "inspección"].includes(str);
      } else {
        isInsp = stepName.toLowerCase().includes("inspeccion") || stepName.toLowerCase().includes("inspección") || stepName.toLowerCase().includes("control") || stepName.toLowerCase().includes("prueba");
      }

      stepsList.push({
        name: stepName,
        cycleTime: ct,
        yield: yld,
        wip: wipVal,
        hc: hcVal,
        isInspection: isInsp
      });
    });

    if (stepsList.length > 0) {
      vsmData.push({
        macroName: sheetName,
        isExpanded: true,
        steps: stepsList
      });
    }
  }

  toggleModal("modal-mapper", false);
  recalculateLeanEngine();
  showFileStatus(`Importado Excel con ${vsmData.length} macroprocesos (pestañas).`, "success");
}

function showFileStatus(message, type) {
  const statusEl = document.getElementById("file-status");
  statusEl.textContent = message;
  statusEl.className = `file-status ${type}`;
}

// Lean Engine Calculations
function recalculateLeanEngine() {
  const totalAvailableTimePerDay = logisticsParams.numShifts * (logisticsParams.workHours * 3600 - logisticsParams.breakTime * 60);
  const taktTime = logisticsParams.customerDemand > 0 ? (totalAvailableTimePerDay / logisticsParams.customerDemand) : 0;

  // Update dynamic customer takt & details
  document.getElementById("val-takt-time").textContent = `${taktTime.toFixed(2)} s`;
  document.getElementById("label-customer-demand").textContent = `Demanda: ${logisticsParams.customerDemand} uds/d`;
  document.getElementById("label-customer-takt").textContent = `Takt: ${taktTime.toFixed(1)}s`;
  document.getElementById("label-supplier-lead").textContent = `L.T: ${logisticsParams.supplierLeadTime} días`;

  // 1. Find global bottleneck across all processes
  let maxCycleTime = 0;
  let bottleneckMacroIdx = -1;
  let bottleneckStepIdx = -1;

  vsmData.forEach((macro, mIdx) => {
    macro.steps.forEach((step, sIdx) => {
      if (step.cycleTime > maxCycleTime) {
        maxCycleTime = step.cycleTime;
        bottleneckMacroIdx = mIdx;
        bottleneckStepIdx = sIdx;
      }
    });
  });

  // 2. Compute sums
  let totalHC = 0;
  let totalWIP = 0;
  let totalYield = 1.0;
  let totalVATime = 0;
  let totalNVATime = 0;

  const flowContainer = document.getElementById("toyota-vsm-flow-container");
  flowContainer.innerHTML = "";

  // Flatten steps with macro indexes for single sequence horizontal rendering
  const flatSteps = [];
  vsmData.forEach((macro, mIdx) => {
    macro.steps.forEach((step, sIdx) => {
      flatSteps.push({ step, mIdx, sIdx, macroName: macro.macroName });
    });
  });

  // Render Flat Steps horizontally
  flatSteps.forEach((item, fIdx) => {
    const step = item.step;
    const mIdx = item.mIdx;
    const sIdx = item.sIdx;

    const isBottleneck = (mIdx === bottleneckMacroIdx && sIdx === bottleneckStepIdx);
    const uph = step.cycleTime > 0 ? (3600 / step.cycleTime) : 0;
    const wipLeadTimeSeconds = step.wip * taktTime;
    const wipLeadTimeDays = wipLeadTimeSeconds / (totalAvailableTimePerDay > 0 ? totalAvailableTimePerDay : 86400);

    // Add to metrics sums
    totalHC += step.hc;
    totalWIP += step.wip;
    totalYield *= (step.yield / 100);

    if (step.isInspection) {
      totalNVATime += step.cycleTime;
    } else {
      totalVATime += step.cycleTime;
    }
    totalNVATime += wipLeadTimeSeconds;

    // Color classification (Lean Color Palette)
    let colorClass = "color-va";
    let vaNvaText = "VA";
    
    if (isBottleneck) {
      colorClass = "color-btn";
      vaNvaText = "CUELLO B.";
    } else if (step.isInspection) {
      colorClass = "color-nva";
      vaNvaText = "NVA";
    } else if (step.yield < 95 || step.hc > 3 || step.wip > 200) {
      colorClass = "color-opp";
      vaNvaText = "OPORT.";
    }

    // Path overrides
    if (step.path === "happy") {
      colorClass += " happy-path-card";
    } else if (step.path === "unhappy") {
      colorClass += " unhappy-path-card";
    }

    // Detect Wastes
    const detectedWastes = [];
    const demandRatePerHour = logisticsParams.customerDemand / (logisticsParams.numShifts * logisticsParams.workHours);
    if (uph > demandRatePerHour * 1.5 && !step.isInspection) {
      detectedWastes.push({ type: "overproduction", icon: "package-plus", name: "Sobreproducción", desc: "UPH excesiva en comparación con demanda." });
    }
    if (isBottleneck) {
      detectedWastes.push({ type: "waiting", icon: "clock", name: "Espera (Bottleneck)", desc: "Estación restrictiva de velocidad." });
    }
    const transportKeywords = ["transporte", "desplazar", "mover", "logistica", "camión", "carrier", "transport", "move"];
    if (transportKeywords.some(keyword => step.name.toLowerCase().includes(keyword))) {
      detectedWastes.push({ type: "transport", icon: "truck", name: "Transporte", desc: "Traslado físico sin agregar valor." });
    }
    if (step.isInspection) {
      detectedWastes.push({ type: "overprocessing", icon: "cog", name: "Inspección NVA", desc: "No añade valor, solo detecta fallas." });
    }
    if (step.wip > 150) {
      detectedWastes.push({ type: "inventory", icon: "archive", name: "Exceso de WIP", desc: "Inventario en proceso prolonga Lead Time." });
    }
    if (step.hc > 3 && !step.isInspection) {
      detectedWastes.push({ type: "motion", icon: "footprints", name: "Movimiento", desc: "Gran asignación de personal en estación." });
    }
    if (step.yield < 97) {
      detectedWastes.push({ type: "defect", icon: "shield-alert", name: "Scrap / Defectos", desc: "Bajo rendimiento de calidad." });
    }

    // Create step card wrapper
    const cardWrapper = document.createElement("div");
    cardWrapper.className = "vsm-card-wrapper";

    // 1. Add classic Toyota Inventory Triangle
    const inventoryNode = document.createElement("div");
    inventoryNode.className = "toyota-inventory-node";
    inventoryNode.innerHTML = `
      <div class="triangle-symbol" title="WIP en almacén temporal anterior"></div>
      <div class="triangle-wip-val">${step.wip} uds</div>
      <div class="triangle-lt-label">LT: ${wipLeadTimeDays.toFixed(2)}d</div>
    `;
    cardWrapper.appendChild(inventoryNode);

    // 2. Add Process Card with Takt limit chart
    const card = document.createElement("div");
    card.className = `vsm-step-card ${colorClass}`;
    card.style.position = "relative";
    card.addEventListener("click", (e) => {
      e.stopPropagation();
      openEditModal(mIdx, sIdx);
    });

    // Add Kaizen Burst sticker if opportunity is registered
    if (step.kaizen) {
      const burst = document.createElement("div");
      burst.className = "kaizen-burst-sticker";
      burst.innerHTML = "💥";
      burst.title = `Oportunidad: ${step.opportunity}`;
      card.appendChild(burst);
    }

    // Takt Time comparison logic
    const taktComparePercentage = Math.min(100, (step.cycleTime / (taktTime > 0 ? taktTime : 1)) * 70);
    let barColor = "normal";
    if (isBottleneck) barColor = "bottleneck";
    else if (step.cycleTime > taktTime) barColor = "warning";

    let wasteBadgesHtml = "";
    detectedWastes.forEach(w => {
      wasteBadgesHtml += `<span class="muda-tag ${w.type}" data-tooltip="${w.name}: ${w.desc}">
        <i data-lucide="${w.icon}"></i>
      </span>`;
    });

    // Setup base HTML
    let cardContentHtml = `
      <div class="card-header">
        <span class="step-badge">P${fIdx + 1}</span>
        <span class="step-title" title="${step.name}">${step.name.substring(0, 16)}${step.name.length > 16 ? '...' : ''}</span>
        <span class="va-nva-label">${vaNvaText}</span>
      </div>
      <div class="card-body">
        <div class="card-metric">
          <span class="lbl">CT (s)</span>
          <span class="val">${step.cycleTime} s</span>
        </div>
        <div class="card-metric">
          <span class="lbl">H.C.</span>
          <span class="val">${step.hc}</span>
        </div>
        <div class="card-metric">
          <span class="lbl">UPH</span>
          <span class="val">${uph.toFixed(0)}/h</span>
        </div>
        <div class="card-metric">
          <span class="lbl">Calidad</span>
          <span class="val">${step.yield}%</span>
        </div>
        
        <div class="card-takt-compare">
          <div class="takt-compare-lbl">
            <span>CT vs Takt</span>
            <span>${((step.cycleTime / (taktTime > 0 ? taktTime : 1)) * 100).toFixed(0)}%</span>
          </div>
          <div class="takt-bar-bg">
            <div class="takt-bar-fill ${barColor}" style="width: ${taktComparePercentage}%;"></div>
            <div class="takt-bar-limit-marker" title="Límite Takt Time"></div>
          </div>
        </div>

        <div class="card-wastes">
          <div class="wastes-title">MUDAs (${detectedWastes.length})</div>
          <div class="wastes-list">
            ${detectedWastes.length > 0 ? wasteBadgesHtml : '<span class="text-xs text-light" style="font-size:0.6rem;">Sin desperdicio crítico</span>'}
          </div>
        </div>
    `;

    // Append opportunity comment if exists
    if (step.opportunity) {
      cardContentHtml += `
        <div class="card-opportunity-comment" title="${step.opportunity}">
          <i data-lucide="info" style="width:12px; height:12px;"></i>
          <span>${step.opportunity.substring(0, 24)}${step.opportunity.length > 24 ? '...' : ''}</span>
        </div>
      `;
    }

    cardContentHtml += `</div>`; // Close card-body
    card.innerHTML = cardContentHtml;
    cardWrapper.appendChild(card);

    // Add push arrow connection after step if not last
    if (fIdx < flatSteps.length - 1) {
      const connector = document.createElement("div");
      
      const nextStep = flatSteps[fIdx + 1].step;
      let pathClass = "push-arrow";
      if (step.path === "happy" && nextStep.path === "happy") {
        pathClass += " happy-path-arrow";
      } else if (step.path === "unhappy" || nextStep.path === "unhappy") {
        pathClass += " unhappy-path-arrow";
      }
      
      connector.className = `toyota-flow-connector ${pathClass}`;
      cardWrapper.appendChild(connector);
    }

    flowContainer.appendChild(cardWrapper);
  });

  // Calculate globally
  const activeDaySeconds = totalAvailableTimePerDay > 0 ? totalAvailableTimePerDay : 86400;
  const leadTimeDaysSum = (totalNVATime + totalVATime) / activeDaySeconds + logisticsParams.supplierLeadTime;
  const pcePercentage = leadTimeDaysSum > 0 ? ((totalVATime / activeDaySeconds) / leadTimeDaysSum * 100) : 0;

  // Update Summary Dashboard Elements
  document.getElementById("val-total-hc").textContent = totalHC;
  document.getElementById("val-total-wip").textContent = `${totalWIP} uds`;
  document.getElementById("val-total-lead-time").textContent = `${leadTimeDaysSum.toFixed(2)} días`;
  document.getElementById("val-total-yield").textContent = `${(totalYield * 100).toFixed(1)}%`;
  document.getElementById("val-pce").textContent = `${pcePercentage.toFixed(2)}%`;

  // Draw Ladder Timeline
  renderLadderTimeline(totalAvailableTimePerDay);

  // Redraw SVG overlays
  drawInformationFlows();

  // Load newly rendered icons
  lucide.createIcons();
}

// Draw classic Toyota Information flows (Electronic info, MRP instructions)
function drawInformationFlows() {
  const svg = document.getElementById("info-flow-svg-element");
  svg.innerHTML = "";

  const container = document.querySelector(".toyota-vsm-canvas");
  if (!container) return;

  const rect = container.getBoundingClientRect();
  const supplierBox = document.getElementById("toyota-supplier");
  const customerBox = document.getElementById("toyota-customer");
  const controlBox = document.getElementById("toyota-prod-control");

  if (!supplierBox || !customerBox || !controlBox) return;

  const supRect = supplierBox.getBoundingClientRect();
  const cusRect = customerBox.getBoundingClientRect();
  const ctrlRect = controlBox.getBoundingClientRect();

  // Convert absolute bounding rects to local coordinates relative to the canvas container
  const supX = (supRect.left + supRect.width / 2) - rect.left;
  const supY = (supRect.top + supRect.height / 2) - rect.top;

  const cusX = (cusRect.left + cusRect.width / 2) - rect.left;
  const cusY = (cusRect.top + cusRect.height / 2) - rect.top;

  const ctrlX = (ctrlRect.left + ctrlRect.width / 2) - rect.left;
  const ctrlY = (ctrlRect.top + ctrlRect.height / 2) - rect.top;

  const ctrlLeftX = ctrlRect.left - rect.left;
  const ctrlRightX = ctrlRect.right - rect.left;

  // 1. Electronic Info Arrow from Customer to Production Control (dashed zigzag style)
  drawZigzagArrow(svg, cusX, cusY - 10, ctrlRightX, ctrlY, "Pronóstico & Pedidos (E)", "var(--color-green)");

  // 2. Electronic Info Arrow from Production Control to Supplier
  drawZigzagArrow(svg, ctrlLeftX, ctrlY, supX, supY - 10, "Plan Semanal (E)", "var(--color-blue)");

  // 3. MRP Daily/Weekly production schedule instructions going to first process blocks
  const stepCards = document.querySelectorAll(".vsm-card-wrapper");
  if (stepCards.length > 0) {
    const firstBlock = stepCards[0];
    const blockRect = firstBlock.getBoundingClientRect();
    const targetX = (blockRect.left + 100) - rect.left;
    const targetY = (blockRect.top) - rect.top;

    drawMRPArrow(svg, ctrlX, ctrlRect.bottom - rect.top, targetX, targetY, "Prog. de Producción");
  }
}

// Draw a classic lightning/zigzag info arrow
function drawZigzagArrow(svg, x1, y1, x2, y2, labelText, color) {
  const midX = (x1 + x2) / 2;
  const offset = 15;

  // Path coordinates forming a zigzag lightning bolt
  const pathD = `M ${x1} ${y1} 
                 L ${midX + offset} ${y1 - offset} 
                 L ${midX - offset} ${y2 + offset} 
                 L ${x2} ${y2}`;

  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", pathD);
  path.setAttribute("stroke", color);
  path.setAttribute("stroke-width", "2");
  path.setAttribute("fill", "none");
  path.setAttribute("stroke-dasharray", "4,4");
  
  // Arrow tip
  const markerId = `arrow-${Math.random().toString(36).substr(2, 5)}`;
  createSvgArrowMarker(svg, markerId, color);
  path.setAttribute("marker-end", `url(#${markerId})`);

  svg.appendChild(path);

  // Label text above zigzag center
  const text = document.createElementNS("http://www.w3.org/2000/svg", "text");
  text.setAttribute("x", (x1 + x2) / 2);
  text.setAttribute("y", (y1 + y2) / 2 - 8);
  text.setAttribute("fill", color);
  text.setAttribute("font-size", "9");
  text.setAttribute("font-weight", "700");
  text.setAttribute("font-family", "Inter");
  text.setAttribute("text-anchor", "middle");
  text.textContent = labelText;
  svg.appendChild(text);
}

// Draw MRP manual or straight scheduling arrows
function drawMRPArrow(svg, x1, y1, x2, y2, labelText) {
  const pathD = `M ${x1} ${y1} L ${x1} ${y2 - 25} L ${x2} ${y2 - 25} L ${x2} ${y2 - 5}`;

  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", pathD);
  path.setAttribute("stroke", "#475569");
  path.setAttribute("stroke-width", "2");
  path.setAttribute("fill", "none");

  const markerId = `arrow-mrp`;
  createSvgArrowMarker(svg, markerId, "#475569");
  path.setAttribute("marker-end", `url(#${markerId})`);

  svg.appendChild(path);

  const text = document.createElementNS("http://www.w3.org/2000/svg", "text");
  text.setAttribute("x", (x1 + x2) / 2);
  text.setAttribute("y", y2 - 29);
  text.setAttribute("fill", "#475569");
  text.setAttribute("font-size", "9");
  text.setAttribute("font-weight", "700");
  text.setAttribute("font-family", "Inter");
  text.setAttribute("text-anchor", "middle");
  text.textContent = labelText;
  svg.appendChild(text);
}

function createSvgArrowMarker(svg, id, color) {
  let defs = svg.querySelector("defs");
  if (!defs) {
    defs = document.createElementNS("http://www.w3.org/2000/svg", "defs");
    svg.appendChild(defs);
  }

  const marker = document.createElementNS("http://www.w3.org/2000/svg", "marker");
  marker.setAttribute("id", id);
  marker.setAttribute("viewBox", "0 0 10 10");
  marker.setAttribute("refX", "6");
  marker.setAttribute("refY", "5");
  marker.setAttribute("markerWidth", "6");
  marker.setAttribute("markerHeight", "6");
  marker.setAttribute("orient", "auto-start-reverse");

  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", "M 0 1 L 10 5 L 0 9 z");
  path.setAttribute("fill", color);

  marker.appendChild(path);
  defs.appendChild(marker);
}

// Custom SVG Ladder Timeline Renderer
function renderLadderTimeline(activeDaySeconds) {
  const container = document.getElementById("ladder-canvas-container");
  container.innerHTML = "";

  // Flatten steps list
  const stepsList = [];
  vsmData.forEach(macro => {
    if (macro.isExpanded) {
      macro.steps.forEach(step => {
        stepsList.push(step);
      });
    }
  });

  if (stepsList.length === 0) {
    container.innerHTML = `<p class="text-xs text-light" style="padding: 2rem; text-align: center;">Agrega o expande algún proceso para ver la línea de tiempo.</p>`;
    return;
  }

  const taktTime = logisticsParams.customerDemand > 0 ? (activeDaySeconds / logisticsParams.customerDemand) : 0;

  // Timeline SVG parameters
  const stepWidth = 145; // alignment matching inventory triangle + card width
  const canvasHeight = 160;
  const canvasWidth = (stepsList.length * stepWidth) + 120;
  const topY = 30;
  const bottomY = 110;

  let svg = `<svg width="${canvasWidth}" height="${canvasHeight}" viewBox="0 0 ${canvasWidth} ${canvasHeight}" xmlns="http://www.w3.org/2000/svg" style="background-color:#fafafa; border-radius:6px; border:1px solid var(--border-color);">`;

  let pathD = "";
  let textElements = "";
  let currentX = 60;

  // Supplier Lead Time line
  pathD += `M ${currentX} ${topY}`;
  const supplierLTDays = logisticsParams.supplierLeadTime;
  textElements += `<text x="${currentX + 30}" y="${topY - 10}" font-family="Inter" font-size="10" font-weight="700" fill="var(--color-amber)" text-anchor="middle">${supplierLTDays.toFixed(1)} d (Prov)</text>`;
  
  currentX += 60;
  pathD += ` L ${currentX} ${topY}`;

  stepsList.forEach((step, idx) => {
    // 1. Inventory Wait Time (NVA)
    const wipTimeSeconds = step.wip * taktTime;
    const wipTimeDays = wipTimeSeconds / activeDaySeconds;
    const wipText = wipTimeDays > 0.01 ? `${wipTimeDays.toFixed(2)} d` : `${wipTimeSeconds.toFixed(0)} s`;

    textElements += `<text x="${currentX + (stepWidth / 4)}" y="${topY - 10}" font-family="Inter" font-size="10" font-weight="600" fill="var(--color-amber)" text-anchor="middle">${wipText}</text>`;
    
    currentX += stepWidth / 2;
    pathD += ` L ${currentX} ${topY}`;

    // 2. Process Time
    const procTimeText = `${step.cycleTime.toFixed(0)} s`;
    
    if (step.isInspection) {
      // Inspection is NVA, stay high
      textElements += `<text x="${currentX + (stepWidth / 4)}" y="${topY - 10}" font-family="Inter" font-size="10" font-weight="600" fill="var(--color-blue)" text-anchor="middle">${procTimeText}</text>`;
      textElements += `<text x="${currentX + (stepWidth / 4)}" y="${topY + 12}" font-family="Inter" font-size="9" fill="var(--text-light)" text-anchor="middle">(Insp P${idx + 1})</text>`;
      
      currentX += stepWidth / 2;
      pathD += ` L ${currentX} ${topY}`;
    } else {
      // Process is VA, drop down
      pathD += ` L ${currentX} ${bottomY}`;
      
      textElements += `<text x="${currentX + (stepWidth / 4)}" y="${bottomY + 18}" font-family="Inter" font-size="10" font-weight="700" fill="var(--color-green)" text-anchor="middle">${procTimeText}</text>`;
      textElements += `<text x="${currentX + (stepWidth / 4)}" y="${bottomY - 8}" font-family="Inter" font-size="9" fill="var(--text-light)" text-anchor="middle">(P${idx + 1})</text>`;
      
      currentX += stepWidth / 2;
      pathD += ` L ${currentX} ${bottomY}`;
      
      // Go back up to topY for next step
      pathD += ` L ${currentX} ${topY}`;
    }
  });

  // Finish timeline
  pathD += ` L ${currentX + 40} ${topY}`;
  textElements += `<text x="${currentX + 20}" y="${topY - 10}" font-family="Inter" font-size="10" font-weight="600" fill="var(--color-amber)" text-anchor="middle">Desp</text>`;

  svg += `<path d="${pathD}" stroke="#475569" stroke-width="3" fill="none" stroke-linejoin="miter" stroke-linecap="square"/>`;
  svg += textElements;
  svg += `</svg>`;
  
  container.innerHTML = svg;
}

// Modal Control Helpers
function toggleModal(modalId, show) {
  const modal = document.getElementById(modalId);
  if (show) {
    modal.classList.add("active");
  } else {
    modal.classList.remove("active");
  }
}

// Edit Process Modal Functions
function openEditModal(macroIndex, stepIndex) {
  const isNew = (macroIndex === -1 && stepIndex === -1);
  document.getElementById("edit-macro-index").value = macroIndex;
  document.getElementById("edit-step-index").value = stepIndex;

  if (isNew) {
    document.getElementById("modal-edit-title").textContent = "Agregar Nuevo Proceso";
    document.getElementById("edit-macro-name").value = vsmData.length > 0 ? vsmData[0].macroName : "1. Producción";
    document.getElementById("edit-name").value = "Nuevo Proceso";
    document.getElementById("edit-cycle-time").value = 45;
    document.getElementById("edit-yield").value = 100;
    document.getElementById("edit-wip").value = 0;
    document.getElementById("edit-hc").value = 1;
    document.getElementById("edit-is-inspection").checked = false;
    document.getElementById("btn-delete-step").style.display = "none";
  } else {
    const macro = vsmData[macroIndex];
    const step = macro.steps[stepIndex];
    document.getElementById("modal-edit-title").textContent = `Editar Proceso #${stepIndex + 1}`;
    document.getElementById("edit-macro-name").value = macro.macroName;
    document.getElementById("edit-name").value = step.name;
    document.getElementById("edit-cycle-time").value = step.cycleTime;
    document.getElementById("edit-yield").value = step.yield;
    document.getElementById("edit-wip").value = step.wip;
    document.getElementById("edit-hc").value = step.hc;
    document.getElementById("edit-is-inspection").checked = step.isInspection;
    document.getElementById("btn-delete-step").style.display = "block";
  }

  toggleModal("modal-edit-step", true);
}

function saveEditStep() {
  const mIdx = parseInt(document.getElementById("edit-macro-index").value);
  const sIdx = parseInt(document.getElementById("edit-step-index").value);

  const macroName = document.getElementById("edit-macro-name").value.trim() || "Flujo General";
  const name = document.getElementById("edit-name").value.trim() || "Proceso";
  const cycleTime = parseFloat(document.getElementById("edit-cycle-time").value) || 0;
  const yieldVal = parseFloat(document.getElementById("edit-yield").value) || 100;
  const wip = parseInt(document.getElementById("edit-wip").value) || 0;
  const hc = parseInt(document.getElementById("edit-hc").value) || 1;
  const isInspection = document.getElementById("edit-is-inspection").checked;

  if (cycleTime <= 0) {
    alert("El tiempo de ciclo debe ser mayor a 0.");
    return;
  }

  const stepData = { name, cycleTime, yield: yieldVal, wip, hc, isInspection };

  if (mIdx === -1 && sIdx === -1) {
    // Adding a completely new step
    // Check if macroprocess already exists
    let macro = vsmData.find(m => m.macroName === macroName);
    if (!macro) {
      macro = { macroName, isExpanded: true, steps: [] };
      vsmData.push(macro);
    }
    macro.steps.push(stepData);
  } else {
    // Editing an existing step
    const oldMacro = vsmData[mIdx];
    
    if (oldMacro.macroName === macroName) {
      // MacroName didn't change, just update the step in place
      oldMacro.steps[sIdx] = stepData;
    } else {
      // MacroName changed, remove from old macro and insert/append to new macro
      oldMacro.steps.splice(sIdx, 1);
      
      // Check if new macro exists
      let newMacro = vsmData.find(m => m.macroName === macroName);
      if (!newMacro) {
        newMacro = { macroName, isExpanded: true, steps: [] };
        vsmData.push(newMacro);
      }
      newMacro.steps.push(stepData);

      // Clean empty old macroprocess
      if (oldMacro.steps.length === 0) {
        vsmData = vsmData.filter(m => m !== oldMacro);
      }
    }
  }

  toggleModal("modal-edit-step", false);
  recalculateLeanEngine();
}

function deleteStep() {
  const mIdx = parseInt(document.getElementById("edit-macro-index").value);
  const sIdx = parseInt(document.getElementById("edit-step-index").value);

  if (mIdx !== -1 && sIdx !== -1 && confirm("¿Deseas eliminar este proceso del VSM?")) {
    const macro = vsmData[mIdx];
    macro.steps.splice(sIdx, 1);
    
    if (macro.steps.length === 0) {
      vsmData.splice(mIdx, 1);
    }
    
    toggleModal("modal-edit-step", false);
    recalculateLeanEngine();
  }
}

// -------------------------------------------------------------
// ASISTENTE GEMBA WALK - FUNCIONALIDAD POR VOZ Y TEXTO
// -------------------------------------------------------------

let recognition = null;
if ('webkitSpeechRecognition' in window || 'SpeechRecognition' in window) {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  recognition = new SpeechRecognition();
  recognition.lang = 'es-ES';
  recognition.continuous = false;
  recognition.interimResults = false;

  recognition.onstart = () => {
    console.log("START");
    const micBtn = document.getElementById("btn-gemba-mic");
    micBtn.classList.add("listening");
    document.getElementById("gemba-status").textContent = "Escuchando voz...";
  };

  recognition.onresult = (event) => {
    const transcript = event.results[0][0].transcript;
    console.log("RESULT", transcript);
    document.getElementById("gemba-text-input").value = transcript;
    document.getElementById("gemba-status").textContent = `Procesando: "${transcript}"`;
    executeGembaCommand(transcript);
  };

  recognition.onerror = (event) => {
    console.log("ERROR", event.error);
    document.getElementById("gemba-status").textContent = `Error de dictado: ${event.error}`;
    document.getElementById("btn-gemba-mic").classList.remove("listening");
  };

  recognition.onend = () => {
    console.log("END");
    document.getElementById("btn-gemba-mic").classList.remove("listening");
  };
} else {
  document.getElementById("gemba-status").textContent = "API de voz no soportada en este navegador (usa Chrome/Edge).";
}

function startVoiceRecognition() {
  if (recognition) {
    try {
      recognition.start();
    } catch (e) {
      recognition.stop();
    }
  } else {
    alert("El dictado por voz no es compatible con este navegador.");
  }
}

function handleGembaTextSubmit() {
  const inputEl = document.getElementById("gemba-text-input");
  const text = inputEl.value.trim();
  if (text) {
    executeGembaCommand(text);
    inputEl.value = "";
  }
}

// Helper to normalize strings for matching step names
function normalizeStr(str) {
  return str.toLowerCase().trim()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, ""); // strip accents
}

// Natural Language Command Parser
function executeGembaCommand(cmd) {
  const statusEl = document.getElementById("gemba-status");
  const normalizedCmd = normalizeStr(cmd);
  
  // 1. ADICIÓN DE PROCESO: "agregar proceso [Nombre] [despues de [Nombre anterior]]"
  if (normalizedCmd.includes("agregar proceso")) {
    // Regex matching process name and optionally the step after which it should be placed
    const match = cmd.match(/agregar proceso\s+(.+?)(?:\s+despues\s+de\s+(.+))?$/i);
    if (match) {
      const procName = match[1].trim();
      const insertAfterName = match[2] ? match[2].trim() : null;
      
      const newStep = {
        name: procName,
        cycleTime: 45,
        yield: 100,
        wip: 0,
        hc: 1,
        isInspection: procName.toLowerCase().includes("inspeccion") || procName.toLowerCase().includes("control")
      };

      if (vsmData.length === 0) {
        vsmData.push({ macroName: "Flujo Gemba", isExpanded: true, steps: [newStep] });
      } else {
        if (insertAfterName) {
          let found = false;
          const normalizedAfter = normalizeStr(insertAfterName);
          
          for (let mIdx = 0; mIdx < vsmData.length; mIdx++) {
            const macro = vsmData[mIdx];
            for (let sIdx = 0; sIdx < macro.steps.length; sIdx++) {
              if (normalizeStr(macro.steps[sIdx].name) === normalizedAfter) {
                macro.steps.splice(sIdx + 1, 0, newStep);
                found = true;
                break;
              }
            }
            if (found) break;
          }
          
          if (!found) {
            // Append to the last macroprocess if insertAfterName is not found
            vsmData[vsmData.length - 1].steps.push(newStep);
          }
        } else {
          // Default: Append to the last macroprocess
          vsmData[vsmData.length - 1].steps.push(newStep);
        }
      }
      recalculateLeanEngine();
      statusEl.textContent = `Éxito: Proceso "${procName}" agregado en la secuencia exacta.`;
      statusEl.className = "gemba-status-msg text-green";
      return;
    }
  }

  // 2. ACTUALIZACIÓN DE WIP: "cambiar wip de [Nombre] a [Valor]" / "wip de [Nombre] a [Valor]"
  if (normalizedCmd.includes("wip")) {
    const match = cmd.match(/(?:cambiar|actualizar)?\s*wip\s+de\s+(.+?)\s+a\s+(\d+)/i);
    if (match) {
      const targetName = normalizeStr(match[1]);
      const newVal = parseInt(match[2]);
      let found = false;

      vsmData.forEach(macro => {
        macro.steps.forEach(step => {
          if (normalizeStr(step.name) === targetName) {
            step.wip = newVal;
            found = true;
          }
        });
      });

      if (found) {
        recalculateLeanEngine();
        statusEl.textContent = `Éxito: WIP de "${match[1]}" actualizado a ${newVal}.`;
        statusEl.className = "gemba-status-msg text-green";
        return;
      }
    }
  }

  // 3. ACTUALIZACIÓN DE TIEMPO DE CICLO: "actualizar [Nombre] ct/tiempo a [Valor] segundos"
  const ctMatch = cmd.match(/(?:actualizar|cambiar)?\s*(.+?)\s+(?:ct|tiempo de ciclo|tiempo)\s+a\s+(\d+(?:\.\d+)?)/i);
  if (ctMatch) {
    const targetName = normalizeStr(ctMatch[1]);
    const newVal = parseFloat(ctMatch[2]);
    let found = false;

    vsmData.forEach(macro => {
      macro.steps.forEach(step => {
        if (normalizeStr(step.name) === targetName) {
          step.cycleTime = newVal;
          found = true;
        }
      });
    });

    if (found) {
      recalculateLeanEngine();
      statusEl.textContent = `Éxito: Tiempo de ciclo de "${ctMatch[1]}" cambiado a ${newVal} s.`;
      statusEl.className = "gemba-status-msg text-green";
      return;
    }
  }

  // 4. KAIZEN BURST & OPORTUNIDAD: "oportunidad en [Nombre]: [Comentario]"
  if (normalizedCmd.includes("oportunidad en") || normalizedCmd.includes("kaizen en")) {
    const match = cmd.match(/(?:oportunidad|kaizen|problema)\s+en\s+(.+?)\s*:\s*(.+)/i);
    if (match) {
      const targetName = normalizeStr(match[1]);
      const comment = match[2].trim();
      let found = false;

      vsmData.forEach(macro => {
        macro.steps.forEach(step => {
          if (normalizeStr(step.name) === targetName) {
            step.opportunity = comment;
            step.kaizen = true; // Shows Kaizen Burst symbol
            found = true;
          }
        });
      });

      if (found) {
        recalculateLeanEngine();
        statusEl.textContent = `Éxito: Kaizen Burst registrado en "${match[1]}".`;
        statusEl.className = "gemba-status-msg text-green";
        return;
      }
    }
  }

  // 5. HAPPY / UNHAPPY PATH: "marcar [Nombre] como happy path" / "unhappy path"
  if (normalizedCmd.includes("como happy path") || normalizedCmd.includes("como unhappy path") || normalizedCmd.includes("como camino")) {
    const isHappy = normalizedCmd.includes("happy path") || normalizedCmd.includes("camino feliz");
    const pathType = isHappy ? "happy" : "unhappy";
    const match = cmd.match(/marcar\s+(.+?)\s+como\s+(?:happy path|unhappy path|camino feliz|camino infeliz)/i);
    if (match) {
      const targetName = normalizeStr(match[1]);
      let found = false;

      vsmData.forEach(macro => {
        macro.steps.forEach(step => {
          if (normalizeStr(step.name) === targetName) {
            step.path = pathType;
            found = true;
          }
        });
      });

      if (found) {
        recalculateLeanEngine();
        statusEl.textContent = `Éxito: "${match[1]}" marcado en ${pathType === "happy" ? "verde" : "rojo"}.`;
        statusEl.className = "gemba-status-msg text-green";
        return;
      }
    }
  }

  // Fallback: unrecognized command
  statusEl.textContent = "Comando no reconocido. Prueba con 'agregar proceso...', 'cambiar wip de...', 'oportunidad en...'";
  statusEl.className = "gemba-status-msg text-red";
}

// -------------------------------------------------------------
// EXPORTACIÓN DE ARCHIVOS EXCEL Y PDF
// -------------------------------------------------------------

function exportToExcel() {
  if (vsmData.length === 0) {
    alert("No hay datos para exportar.");
    return;
  }

  // Flat steps mapping to Excel columns
  const excelRows = [
    ["Secuencia", "Macroproceso", "Proceso", "Tiempo de Ciclo (s)", "Yield (%)", "WIP (uds)", "Head Count (H.C.)", "Es Inspección", "Camino VSM", "Oportunidades/Kaizen"]
  ];

  let seqNum = 1;
  vsmData.forEach(macro => {
    macro.steps.forEach(step => {
      excelRows.push([
        seqNum++,
        macro.macroName,
        step.name,
        step.cycleTime,
        step.yield,
        step.wip,
        step.hc,
        step.isInspection ? "Sí" : "No",
        step.path === "happy" ? "Happy Path" : (step.path === "unhappy" ? "Unhappy Path" : "Estándar"),
        step.opportunity || ""
      ]);
    });
  });

  const worksheet = XLSX.utils.aoa_to_sheet(excelRows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "VSM Toyota Flow");

  // Save Excel file
  XLSX.writeFile(workbook, "Toyota_VSM_Reporte.xlsx");
}
