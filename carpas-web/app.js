(() => {
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
  const $ = (s, root = document) => root.querySelector(s);
  const $$ = (s, root = document) => [...root.querySelectorAll(s)];
  const views = $$(".view");
  const state = { role: "", key: "", carpaId: carpaFromPath(), historyCarpa: "", fotos: [] };
  const poleModels = {
    azul: {
      name: "Campinox azul",
      cross: [["Extremo", 57, 2, "G-57"]],
      crossMiddle: ["Medio", 50, 1, "A-50"],
      vertical: [["Pie", 64, 2, "H-64"], ["Medio", 64, 2, "D-64"], ["Puntera", 50, 2, "C-50"]]
    },
    pasante: {
      name: "Campinox pasante con tira",
      cross: [["Extremo", 57, 2, "G-57"]],
      crossMiddle: ["Medio", 50, 1, "A-50"],
      vertical: [["Pie", 64, 2, "H-64"], ["Medio", 64, 2, "D-64"], ["Puntera", 55, 2, "C-55"]]
    },
    piragua: {
      name: "Piragua",
      cross: [["Extremo", 70, 2, "G-70"]],
      crossMiddle: ["Medio", 70, 1, "B-70"],
      vertical: [["Pie", 64, 2, "H-64"], ["Medio", 64, 2, "D-64"], ["Puntera", 55, 2, "C-55"]]
    },
    ardilla: {
      name: "Ardilla",
      cross: [["Extremo", 57, 1, "G-57"], ["Extremo", 68, 1, "H-68"]],
      crossMiddle: ["Medio", 70, 1, "B-70"],
      vertical: [["Pie", 64, 2, "H-64"], ["Medio", 64, 2, "D-64"], ["Puntera", 55, 2, "C-55"]]
    },
    nahuel: {
      name: "Nahuel",
      cross: [["Extremo", 57, 2, "G-57"]],
      crossMiddle: ["Medio", 64, 1, "B-64"],
      vertical: [["Pie", 64, 2, "H-64"], ["Medio", 64, 2, "D-64"], ["Puntera", 45, 2, "C-45"]]
    }
  };

  function carpaFromPath() { const m = location.pathname.match(/\/carpa\/(CARPA-\d{3})/i); return m ? m[1].toUpperCase() : ""; }
  function normalizeCarpa(value) {
    const m = String(value || "").trim().toUpperCase().match(/^(?:CARPA[\s-_]*)?0*(\d{1,3})$/);
    if (!m) return ""; const n = Number(m[1]);
    return n >= 1 && n <= 180 ? `CARPA-${String(n).padStart(3, "0")}` : "";
  }
  function show(id) { views.forEach(v => v.classList.toggle("hidden", v.id !== id)); scrollTo({ top: 0, behavior: "smooth" }); }
  function message(el, text, type = "") { el.textContent = text; el.className = `message ${type}`; }
  async function api(url, options) {
    try { const res = await fetch(url, options); const data = await res.json(); return res.ok ? data : { error: data.error || "Ocurrió un error" }; }
    catch (_) { return { error: "No hay conexión. Probá nuevamente." }; }
  }
  const json = (method, body) => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  function goHome() { state.role = ""; state.key = ""; $("#logoutBtn").classList.add("hidden"); show("homeView"); }

  $$("[data-mode]").forEach(btn => btn.onclick = () => begin(btn.dataset.mode));
  $$("[data-back]").forEach(btn => btn.onclick = goHome);
  $("#logoutBtn").onclick = goHome;
  function begin(role) {
    if (role === "TALLER") {
      state.role = "TALLER";
      state.key = "";
      document.body.dataset.mode = "taller";
      openWorkshop();
      return;
    }
    state.role = role; $("#loginRole").textContent = role === "ATP" ? "ATP" : "TALLER";
    document.body.dataset.mode = role.toLowerCase();
    $("#loginHelp").textContent = role === "ATP" ? "Escaneaste la ficha de una carpa. Ingresá la clave para informar su estado." : "Ingresá a la mesa de trabajo para organizar las reparaciones.";
    $("#keyInput").value = ""; message($("#loginMsg"), ""); show("loginView"); $("#keyInput").focus();
  }
  $("#keyInput").addEventListener("keydown", e => { if (e.key === "Enter") $("#loginBtn").click(); });
  $("#loginBtn").onclick = async () => {
    const key = $("#keyInput").value.trim(); if (!key) return message($("#loginMsg"), "Ingresá la palabra clave.", "error");
    $("#loginBtn").disabled = true; const data = await api("/api/auth", json("POST", { role: state.role, key })); $("#loginBtn").disabled = false;
    if (!data.ok) return message($("#loginMsg"), "La clave no es correcta.", "error");
    state.key = key; $("#logoutBtn").classList.remove("hidden");
    if (state.role === "TALLER") openWorkshop();
    else if (state.carpaId) openAtp(state.carpaId); else { $("#searchRole").textContent = "ATP"; show("searchView"); }
  };

  function useSearch(input, msg, callback) { const id = normalizeCarpa(input.value); if (!id) return message(msg, "Ingresá un número entre 1 y 180.", "error"); message(msg, ""); callback(id); }
  $("#searchBtn").onclick = () => useSearch($("#carpaSearch"), $("#searchMsg"), openAtp);
  $("#carpaSearch").addEventListener("keydown", e => { if (e.key === "Enter") $("#searchBtn").click(); });
  function openAtp(id) { state.carpaId = id; $("#atpCarpa").textContent = id; show("atpView"); }
  $$("[data-problem], [data-point]").forEach(btn => btn.onclick = () => {
    btn.classList.toggle("selected");
    if (btn.dataset.point) {
      $$("[data-ref-point]").filter(el=>el.dataset.refPoint===btn.dataset.point).forEach(el=>{el.classList.toggle("selected",btn.classList.contains("selected"));el.setAttribute("aria-pressed",String(btn.classList.contains("selected")));});
    }
    if (btn.dataset.problem) {
      const count = $$("[data-problem].selected").length;
      $("#problemCount").textContent = count ? `${count} seleccionado${count === 1 ? "" : "s"}` : "Ninguno seleccionado";
    }
  });
  $$("[data-ref-point]").forEach(btn=>{btn.setAttribute("aria-pressed","false");btn.onclick=()=>{const point=$$("[data-point]").find(el=>el.dataset.point===btn.dataset.refPoint);if(point)point.click();};});
  const referenceCatalog=[["01","Ojal del sobretecho"],["02","Viento principal"],["04","Anclaje"],["05","Cierre vertical"],["06","Anclaje superior"],["07","Cierre vertical"],["08","Ojal delantero / trasero"],["09","Anclaje inferior · piso"]];
  function renderWorkshopReferences(node,report){
    const points=[...(report.puntos||[]),...(report.partes||[])];
    const words=[...(report.problemas||[]),report.detalle||""].join(" ").toLowerCase();
    if(!points.includes("cuerpo_p6")&&!points.includes("cuerpo_p7")&&!/cierre|cremallera/.test(words))return;
    const figure=document.createElement("figure");figure.className="workshop-reference";
    const img=document.createElement("img");img.src="/assets/ref-07.webp";img.alt="Referencia: cierre vertical";img.loading="lazy";
    const caption=document.createElement("figcaption");caption.textContent="Referencia · Cierre vertical (no es foto del daño)";
    figure.append(img,caption);$(".report-body",node).append(figure);
  }
  function renderPhotos() {
    const box=$("#photoThumbs");box.replaceChildren();
    state.fotos.forEach((src,i)=>{const wrap=document.createElement("div"),img=document.createElement("img"),btn=document.createElement("button");img.src=src;img.alt="Foto del daño "+(i+1);btn.type="button";btn.textContent="Quitar";btn.onclick=()=>{state.fotos.splice(i,1);renderPhotos();};wrap.append(img,btn);box.append(wrap);});
    $("#photoPreview").classList.toggle("hidden",!state.fotos.length);
    $("#photoBtn").textContent="📷 Agregar foto ("+state.fotos.length+"/5)";
    $("#photoBtn").disabled=state.fotos.length>=5;
  }
  $("#photoBtn").onclick=()=>$("#photoInput").click();
  $("#photoInput").onchange=async event=>{
    const files=[...event.target.files];event.target.value="";
    $("#photoBtn").disabled=true;$("#sendReportBtn").disabled=true;
    message($("#atpMsg"),"Preparando fotos…");
    try{for(const file of files.slice(0,5-state.fotos.length))state.fotos.push(await compressPhoto(file));message($("#atpMsg"),"Fotos listas.","success");}catch(_){message($("#atpMsg"),"No se pudo preparar alguna foto.","error");}finally{renderPhotos();$("#sendReportBtn").disabled=false;}
  };
  $("#removePhotoBtn").onclick=()=>{state.fotos=[];renderPhotos();};
  async function compressPhoto(file){
    const image=new Image(),url=URL.createObjectURL(file);
    try{image.src=url;await image.decode();const canvas=document.createElement("canvas");
      for(const max of [1000,800,600,400,240]){const scale=Math.min(1,max/Math.max(image.width,image.height));canvas.width=Math.max(1,Math.round(image.width*scale));canvas.height=Math.max(1,Math.round(image.height*scale));canvas.getContext("2d").drawImage(image,0,0,canvas.width,canvas.height);for(const quality of [.72,.55,.4]){const data=canvas.toDataURL("image/jpeg",quality);if(data.length<=150000)return data;}}
      throw Error("Foto demasiado grande");
    }finally{URL.revokeObjectURL(url);}
  }
  $("#sendReportBtn").onclick = async () => {
    // La advertencia es informativa; no se exige confirmación en esta etapa.
    const match = $('input[name="bagMatch"]:checked');
    const btn = $("#sendReportBtn"); const body = { bolsaCoincide: match ? match.value === "yes" : null, role: state.role, key: state.key, problemas: $$("[data-problem].selected").map(x => x.dataset.problem), puntos: $$("[data-point].selected").map(x => x.dataset.point), detalle: $("#detalle").value.trim(), fotos: state.fotos };
    btn.disabled = true; btn.textContent = "Enviando…"; const data = await api(`/api/carpas/${state.carpaId}/reportes`, json("POST", body)); btn.disabled = false; btn.textContent = "Enviar al taller";
    if (data.error) return message($("#atpMsg"), data.error, "error");
    $("#atpView").innerHTML = `<div class="panel success-card"><span class="check">✓</span><h2>Reporte enviado</h2><p>El taller ya puede ver el parte de <strong>${data.carpaId}</strong> en su lista de pendientes.</p><button class="primary" id="finishBtn">Finalizar</button></div>`;
    $("#finishBtn").onclick = () => location.assign("/");
  };

  $("#refreshBtn").onclick = () => { loadPending(); const visible = $("#workshopHistoryPane").classList.contains("hidden") ? "" : "history"; if (visible) loadAllHistory(); if (!$("#workshopInformePane").classList.contains("hidden")) loadInforme(); };
  $("#tallerSearchBtn").onclick = () => useSearch($("#tallerSearch"), $("#tallerSearchMsg"), loadCarpaSearch);
  $("#tallerSearch").addEventListener("keydown", e => { if (e.key === "Enter") $("#tallerSearchBtn").click(); });
  $$("[data-workshop]").forEach(btn => btn.onclick = () => selectWorkshopPane(btn.dataset.workshop));
  $$(".workshop-back").forEach(btn => btn.onclick = () => selectWorkshopPane("home"));
  function selectWorkshopPane(section) {
    const map = { home: "workshopHomePane", search: "workshopSearchPane", history: "workshopHistoryPane", poles: "workshopPolesPane", informe: "workshopInformePane" };
    $$(".workshop-pane").forEach(pane => pane.classList.toggle("hidden", pane.id !== map[section]));
    $$("[data-workshop]").forEach(btn => btn.classList.toggle("active", btn.dataset.workshop === section));
    if (section === "history") loadAllHistory();
    if (section === "informe") loadInforme();
    if (section === "search") setTimeout(() => $("#tallerSearch").focus(), 50);
    scrollTo({ top: 0, behavior: "smooth" });
  }
  function polePiece(item) {
    return `<li><div><strong>${escapeHtml(item[0])}</strong><span>${item[1]} cm ×${item[2]}</span></div><b>${escapeHtml(item[3])}</b></li>`;
  }
  function renderPoleModel(key) {
    const model = poleModels[key] || poleModels.azul;
    const crossPieces = [...model.cross, model.crossMiddle];
    const crossTotal = crossPieces.reduce((sum, item) => sum + item[1] * item[2], 0);
    const verticalTotal = model.vertical.reduce((sum, item) => sum + item[1], 0);
    $("#poleModelName").textContent = model.name;
    $("#poleModelTotals").textContent = `Suma sin encastres: travesaño ${crossTotal} cm · cada vertical ${verticalTotal} cm`;
    $("#poleCrossList").innerHTML = crossPieces.map(polePiece).join("");
    $("#poleVerticalList").innerHTML = model.vertical.map(polePiece).join("");
    const captions = $$(".pole-photo figcaption");
    captions[0].textContent = `Pie · ${model.vertical[0][1]} cm`;
    captions[1].textContent = `Medio · ${model.vertical[1][1]} cm`;
    captions[2].textContent = `Puntera · ${model.vertical[2][1]} cm`;
    $$("[data-pole-model]").forEach(button => button.classList.toggle("active", button.dataset.poleModel === key));
  }
  function buildPoleLibrary() {
    const pane = $("#workshopPolesPane");
    pane.innerHTML = `<button class="back workshop-back" type="button">← Pendientes</button>
      <div class="section-title"><div><span class="eyebrow">BIBLIOTECA DE PIEZAS</span><h3>Parantes y travesaños</h3></div><span class="count-badge">5</span></div>
      <div class="pole-model-tabs" role="tablist" aria-label="Modelos de carpa">
        <button type="button" data-pole-model="azul">Campinox azul</button>
        <button type="button" data-pole-model="pasante">Pasante con tira</button>
        <button type="button" data-pole-model="piragua">Piragua</button>
        <button type="button" data-pole-model="ardilla">Ardilla</button>
        <button type="button" data-pole-model="nahuel">Nahuel</button>
      </div>
      <article class="pole-library-card">
        <header><div><span class="eyebrow">CARPA CANADIENSE</span><h3 id="poleModelName"></h3><p id="poleModelTotals"></p></div><img src="/assets/taller-logo.webp" alt="Logo del Taller de Carpas"></header>
        <div class="pole-reference-photos">
          <figure class="pole-photo"><img src="/assets/parante-pie.jpg" alt="Pie con base naranja"><figcaption></figcaption></figure>
          <figure class="pole-photo"><img src="/assets/parante-medio.jpg" alt="Medio del parante con encastre"><figcaption></figcaption></figure>
          <figure class="pole-photo"><img src="/assets/parante-puntera.jpg" alt="Puntera con varilla"><figcaption></figcaption></figure>
        </div>
        <div class="pole-parts-columns">
          <section><h4>Travesaño</h4><p class="pole-help">Piezas horizontales</p><ul id="poleCrossList" class="pole-piece-list"></ul></section>
          <section><h4>Parantes verticales</h4><p class="pole-help">Dos juegos por carpa</p><ul id="poleVerticalList" class="pole-piece-list"></ul></section>
        </div>
        <div class="shelf-legend"><strong>Cómo leer la ubicación</strong><span>La letra indica la estantería y el número indica el sector.</span></div>
      </article>`;
    $(".workshop-back", pane).onclick = () => selectWorkshopPane("home");
    $$("[data-pole-model]", pane).forEach(button => button.onclick = () => renderPoleModel(button.dataset.poleModel));
    renderPoleModel("azul");
  }
  async function openWorkshop() {
    document.body.dataset.mode = "taller"; $("#logoutBtn").classList.remove("hidden"); show("tallerView"); selectWorkshopPane("home");
    loadPending();
  }
  async function loadPending() {
    $("#pendingList").innerHTML = '<div class="empty">Cargando pendientes…</div>';
    const data = await api(`/api/taller/pendientes?role=TALLER&key=${encodeURIComponent(state.key)}`);
    if (data.error) { $("#pendingList").innerHTML = `<div class="empty">${escapeHtml(data.error)}</div>`; return; }
    $("#pendingCount").textContent = data.total; renderReports($("#pendingList"), data.reportes, "No hay reparaciones pendientes.");
  }
  async function loadCarpaSearch(id) {
    const previous = $("#carpaHistoryDetails");
    const keepOpen = state.historyCarpa === id && previous && previous.open;
    state.historyCarpa = id;
    const result = $("#searchResultList");
    result.innerHTML = '<div class="empty">Cargando ficha…</div>';
    const indicator = $("#carpaStatus");
    indicator.classList.add("hidden");
    const data = await api(`/api/carpas/${id}/reportes?role=TALLER&key=${encodeURIComponent(state.key)}`);
    if (state.historyCarpa !== id) return;
    if (data.error) return renderReports(result, [], data.error);
    const reports = Array.isArray(data.reportes) ? data.reportes : [];
    const statusOf = report => report.estado || (report.destino === "campo" ? "reparada" : "pendiente");
    const pending = reports.filter(report => ["pendiente","en_reparacion"].includes(statusOf(report)));
    const history = reports.filter(report => !["pendiente","en_reparacion"].includes(statusOf(report)));
    indicator.classList.remove("hidden", "pending", "repaired", "empty");
    if (pending.length) { indicator.classList.add("pending"); $("strong", indicator).textContent = `${id} · PENDIENTE`; }
    else if (reports.some(report => statusOf(report) === "baja")) { indicator.classList.add("empty"); $("strong", indicator).textContent = `${id} · SIN PENDIENTES (VER BAJAS EN HISTORIAL)`; }
    else if (reports.length) { indicator.classList.add("repaired"); $("strong", indicator).textContent = `${id} · SIN PENDIENTES`; }
    else { indicator.classList.add("empty"); $("strong", indicator).textContent = `${id} · SIN REPORTES`; }
    result.replaceChildren();
    const heading = document.createElement("h3"); heading.textContent = "Trabajos pendientes (" + pending.length + ")";
    const current = document.createElement("div"); current.className = "report-list";
    result.append(heading, current);
    renderReports(current, pending, "Esta carpa no tiene trabajos pendientes.");
    const details = document.createElement("details"); details.id = "carpaHistoryDetails"; details.className = "panel"; details.open = Boolean(keepOpen);
    const summary = document.createElement("summary"); summary.textContent = "Historial de esta carpa (" + history.length + ")";
    const historyList = document.createElement("div"); historyList.className = "report-list"; historyList.style.marginTop = "12px";
    details.append(summary, historyList); result.append(details);
    let rendered = false;
    const showHistory = () => { if (details.open && !rendered) { rendered = true; renderReports(historyList, history, "Todavía no hay trabajos anteriores."); } };
    details.addEventListener("toggle", showHistory); showHistory();
  }
  async function loadAllHistory() {
    $("#historyList").innerHTML = '<div class="empty">Cargando historial…</div>';
    const data = await api(`/api/taller/historial?role=TALLER&key=${encodeURIComponent(state.key)}`);
    if (data.error) return renderReports($("#historyList"), [], data.error);
    $("#historyCount").textContent = data.total; renderReports($("#historyList"), data.reportes, "Todavía no hay carpas arregladas.");
  }
  function renderReports(container, reports, empty) {
    container.innerHTML = ""; if (!reports.length) { container.innerHTML = `<div class="empty">${escapeHtml(empty)}</div>`; return; }
    reports.forEach(report => {
      const node = $("#reportTemplate").content.cloneNode(true); const article = $(".report", node); const status = report.estado || (report.destino === "campo" ? "reparada" : "pendiente");
      $(".report-carpa", node).textContent = report.carpaId; $("time", node).textContent = formatDate(report.createdAt); $(".status", node).textContent = status.replace("_", " "); $(".status", node).classList.add(status);
      const tags = [...(report.problemas || [])]; if (report.prioridad === "urgente") tags.unshift("⚠ urgente"); $(".tags", node).innerHTML = tags.map(t => `<span class="tag">${escapeHtml(t)}</span>`).join("");
      $(".detail", node).textContent = report.detalle || "Sin observaciones."; $(".zones", node).textContent = `Zonas: ${(report.puntos || report.partes || []).map(pointLabel).join(", ") || "sin marcar"}${report.reportadoPor ? ` · Reportó: ${report.reportadoPor}` : ""}`;
      $(".bag-status", node).textContent = report.bolsaCoincide === true ? "Bolsa y carpa coinciden" : report.bolsaCoincide === false ? "IMPORTANTE: bolsa y carpa NO coinciden" : "Coincidencia de bolsa sin registrar";
      $(".bag-status", node).classList.toggle("bag-warning", report.bolsaCoincide === false);
      for (const src of (Array.isArray(report.fotos) ? report.fotos : report.foto ? [report.foto] : [])) { if(typeof src!=="string"||!/^data:image\/jpeg;base64,/i.test(src))continue; const img=document.createElement("img");img.src=src;img.alt="Foto del daño";img.loading="lazy";$(".report-photos",node).append(img); }
      renderWorkshopReferences(node,report);
      $(".shop-priority", node).value = report.prioridad || "normal"; $(".state", node).value = status; $(".destination", node).value = report.destino || "taller/estanteria"; $(".shop-note", node).value = report.tallerNota || "";
      $(".save", node).onclick = async e => { const button = e.currentTarget; button.disabled = true; const result = await api(`/api/reportes/${encodeURIComponent(report.id)}`, json("PATCH", { role: "TALLER", key: state.key, prioridad: $(".shop-priority", article).value, estado: $(".state", article).value, destino: $(".destination", article).value, tallerNota: $(".shop-note", article).value })); button.disabled = false; if (result.error) return message($(".save-msg", article), result.error, "error"); message($(".save-msg", article), "Cambios guardados.", "success"); loadPending(); if (state.historyCarpa) loadCarpaSearch(state.historyCarpa); };
      container.appendChild(node);
    });
  }
  function pointLabel(p) { const m = String(p).match(/^(sobretecho|cuerpo)_p(\d+)$/); if (!m) return p; if (m[1] === "cuerpo" && m[2] === "6") return "Cierre vertical (6)"; if (m[1] === "cuerpo" && m[2] === "7") return "Cierre (C)"; return `${m[1] === "cuerpo" ? "Cuerpo" : "Sobretecho"} P${m[2]}`; }
  function formatDate(value) { if (!value) return "Sin fecha"; const d = new Date(value); return Number.isNaN(d.getTime()) ? value : d.toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" }); }
  function escapeHtml(value) { return String(value || "").replace(/[&<>'"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" }[c])); }
  async function loadInforme() {
    const out = $("#informeResult");
    $("#informePrint").disabled = true;
    out.textContent = "Calculando trabajos realizados…";
    const q = new URLSearchParams({role:"TALLER",key:state.key,from:$("#informeFrom").value,to:$("#informeTo").value});
    const data = await api("/api/taller/informe?"+q);
    if(data.error) {out.textContent=data.error;return;}
    const labels={cierres:"Cierres",costuras:"Costuras",sobretechos:"Sobretechos",pisos:"Pisos",anclajes:"Anclajes y refuerzos",otros:"Otros"};
    const full2026 = $("#informeFrom").value === "2026-01-01" && $("#informeTo").value === "2026-12-31";
    const adjustment = data.ajuste;
    const adjusted = full2026 && adjustment;
    const headline = adjusted ? "REPARACIONES FINALIZADAS · 2026" : "REPORTES REPARADOS DEL PERÍODO";
    const primaryTotal = adjusted ? adjustment.anual2026 : data.reportes;
    const historical = adjustment ? '<p><strong>Histórico ajustado: '+Number(adjustment.historico)+'</strong></p><p class="muted">Base manual al 01/12/2026: 129 históricas (229 menos 100 por pruebas) y 67 en 2026. Las nuevas reparaciones con fecha de cierre confirmada se suman automáticamente. El ajuste anual solo se aplica al año 2026 completo; otros períodos muestran registros sin ajustar. El detalle por categoría no está ajustado.</p>' : '';
    out.innerHTML = '<div class="informe-total"><span>'+headline+'</span><strong>'+Number(primaryTotal)+'</strong></div>'+historical+'<h3>Detalle de reparaciones (registros sin ajustar)</h3><dl class="informe-counts">'+Object.entries(labels).map(([k,label])=>'<div><dt>'+label+'</dt><dd>'+Number(data.counts[k]||0)+'</dd></div>').join("")+'</dl><p>Carpas únicas sin pendientes ni bajas: '+Number(data.carpas)+'</p><p class="muted">'+escapeHtml('Cada reporte en estado Reparada cuenta una vez, aunque la misma carpa tenga otros ingresos o pendientes. Se excluyen cierres administrativos. Las categorías son por reporte, no por cantidad de piezas. Fechas históricas de actualización aproximadas.')+'</p><p class="muted">Reportes con fecha estimada: '+Number(data.estimated)+' · Sin fecha excluidos del período: '+Number(data.undated)+'</p>';
    $("#informePrint").disabled=false;
  }
  const currentYear = new Intl.DateTimeFormat("en",{year:"numeric",timeZone:"America/Argentina/Buenos_Aires"}).format(new Date());
  $("#informeFrom").value = currentYear+"-01-01";
  $("#informeTo").value = currentYear+"-12-31";
  $("#informeRefresh").onclick=loadInforme;
  $("#informePrint").onclick=()=>window.print();
  buildPoleLibrary();
  if (location.pathname === "/taller") begin("TALLER");
  else if (state.carpaId) begin("ATP");
})();
