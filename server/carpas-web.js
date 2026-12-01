/* eslint-disable no-console */
const fs = require("fs");
const path = require("path");
const express = require("express");
const admin = require("firebase-admin");

const PORT = Number(process.env.PORT || process.env.CARPAS_PORT || 5050);
const ATP_KEY = String(process.env.ATP_KEY || "faro");
const APP_VERSION = String(process.env.APP_VERSION || process.env.RENDER_GIT_COMMIT || Date.now());
const PUBLIC_DIR = path.resolve(process.cwd(), "carpas-web");
const INDEX_PATH = path.join(PUBLIC_DIR, "index.html");
const SERVICE_ACCOUNT_PATH = process.env.GOOGLE_APPLICATION_CREDENTIALS
    ? path.resolve(process.env.GOOGLE_APPLICATION_CREDENTIALS)
    : path.resolve(process.cwd(), "agenda-roots-v2-firebase-adminsdk-fbsvc-80840e73b8.json");

let indexTemplate;
function normalizeCarpaId(value) {
    const match = String(value || "").trim().toUpperCase().match(/^(?:CARPA[\s-_]*)?0*(\d{1,3})$/);
    if (!match) return "";
    const number = Number(match[1]);
    if (!Number.isInteger(number) || number < 1 || number > 180) return "";
    return `CARPA-${String(number).padStart(3, "0")}`;
}
function normalizeText(value) { return String(value || "").trim().toLowerCase(); }
function validateAccess(role, key) {
    if (role === "ATP") return normalizeText(key) === normalizeText(ATP_KEY);
    if (role === "TALLER") return true;
    return false;
}
function cleanList(value, pattern) {
    if (!Array.isArray(value)) return [];
    return [...new Set(value.map((v) => String(v || "").trim().toLowerCase()).filter((v) => pattern.test(v)))];
}
function cleanString(value, max = 1000) { return String(value || "").trim().slice(0, max); }
function dateValue(value) { return value && typeof value.toDate === "function" ? value.toDate().toISOString() : String(value || ""); }
function isPending(report) {
    const state = report.estado || (report.destino === "campo" ? "reparada" : "pendiente");
    return state === "pendiente" || state === "en_reparacion";
}
function serializeDoc(doc) { return { id: doc.id, ...doc.data() }; }
function sortNewest(items) { return items.sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || ""))); }

async function ensureDb() {
    if (!admin.apps.length) {
        const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
        if (raw) admin.initializeApp({ credential: admin.credential.cert(JSON.parse(raw)) });
        else {
            if (!fs.existsSync(SERVICE_ACCOUNT_PATH)) throw new Error("Falta la credencial de Firebase");
            admin.initializeApp({ credential: admin.credential.cert(require(SERVICE_ACCOUNT_PATH)) });
        }
    }
    return admin.firestore();
}
function sendApp(res) {
    if (!indexTemplate) indexTemplate = fs.readFileSync(INDEX_PATH, "utf8");
    res.setHeader("Cache-Control", "no-cache");
    res.type("html").send(indexTemplate.replace(/__ASSET_VERSION__/g, APP_VERSION));
}
function requireRole(source, role, res) {
    if (!validateAccess(String(source.role || ""), String(source.key || "")) || source.role !== role) {
        res.status(401).json({ error: `Acceso inválido para ${role}` }); return false;
    }
    return true;
}

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "2mb" }));
app.use(express.static(PUBLIC_DIR, {
    etag: true, maxAge: "7d", index: false,
    setHeaders(res, filePath) { if (filePath.endsWith("sw.js")) res.setHeader("Cache-Control", "no-cache"); }
}));
app.get("/health", (_req, res) => res.json({ ok: true, version: APP_VERSION }));
app.get(["/", "/taller"], (_req, res) => sendApp(res));
app.get("/carpa/:rawId", (req, res) => {
    const carpaId = normalizeCarpaId(req.params.rawId);
    if (!carpaId) return res.status(404).type("text").send("Número de carpa inválido (1 a 180)");
    if (req.params.rawId !== carpaId) return res.redirect(302, `/carpa/${carpaId}`);
    return sendApp(res);
});
app.post("/api/auth", (req, res) => res.json({ ok: validateAccess(String(req.body.role || ""), String(req.body.key || "")) }));
app.get("/api/carpas/normalizar/:value", (req, res) => {
    const carpaId = normalizeCarpaId(req.params.value);
    if (!carpaId) return res.status(400).json({ error: "Ingresá un número de carpa entre 1 y 180" });
    res.json({ ok: true, carpaId });
});
app.post("/api/carpas/:rawId/reportes", async (req, res) => {
    if (!requireRole(req.body, "ATP", res)) return;
    const carpaId = normalizeCarpaId(req.params.rawId);
    const puntos = cleanList(req.body.puntos, /^(sobretecho|cuerpo)_p\d+$/);
    const problemas = cleanList(req.body.problemas, /^(rotura|costura|cierre|piso|estructura|faltante|otro)$/);
    const detalle = cleanString(req.body.detalle);
    const fotos = Array.isArray(req.body.fotos) ? req.body.fotos : (req.body.foto ? [req.body.foto] : []);
    const foto = fotos[0] || "";
    const bolsaCoincide = typeof req.body.bolsaCoincide === "boolean" ? req.body.bolsaCoincide : null;
    if (!carpaId) return res.status(400).json({ error: "Carpa inválida" });
    if (fotos.length > 5 || fotos.some(v => typeof v !== "string" || !/^data:image\/jpeg;base64,[a-z0-9+/=]+$/i.test(v) || v.length > 150000) || fotos.reduce((n,v)=>n+v.length,0)>750000) return res.status(400).json({ error: "La foto es demasiado grande o no es válida" });
    if (!puntos.length && !problemas.length && !detalle && !foto) return res.status(400).json({ error: "Marcá un daño, agregá una foto o escribí una observación" });
    try {
        const db = await ensureDb(); const now = new Date().toISOString();
        const ref = await db.collection("carpasReportes").add({ carpaId, puntos, partes: puntos, problemas, detalle, fotos, bolsaCoincide, prioridad: "normal", estado: "pendiente", destino: "taller/estanteria", tallerNota: "", createdAt: now, updatedAt: now });
        await db.collection("carpas").doc(carpaId).set({ carpaId, updatedAt: now, hasPending: true }, { merge: true });
        res.json({ ok: true, reporteId: ref.id, carpaId });
    } catch (error) { console.error("[report-create]", error); res.status(500).json({ error: "No se pudo guardar el reporte" }); }
});
app.get("/api/carpas/:rawId/reportes", async (req, res) => {
    if (!requireRole(req.query, "TALLER", res)) return;
    const carpaId = normalizeCarpaId(req.params.rawId);
    if (!carpaId) return res.status(400).json({ error: "Carpa inválida" });
    try {
        const snap = await (await ensureDb()).collection("carpasReportes").where("carpaId", "==", carpaId).limit(200).get();
        const reports = sortNewest(snap.docs.map(serializeDoc));
        res.json({ carpaId, total: reports.length, pendientes: reports.filter(isPending).length, reportes: reports });
    } catch (error) { console.error("[report-list]", error); res.status(500).json({ error: "No se pudieron cargar los reportes" }); }
});
app.get("/api/taller/pendientes", async (req, res) => {
    if (!requireRole(req.query, "TALLER", res)) return;
    try {
        const snap = await (await ensureDb()).collection("carpasReportes").limit(500).get();
        const reports = sortNewest(snap.docs.map(serializeDoc).filter(isPending)).sort((a, b) => Number(b.prioridad === "urgente") - Number(a.prioridad === "urgente"));
        res.json({ total: reports.length, reportes: reports });
    } catch (error) { console.error("[pending-list]", error); res.status(500).json({ error: "No se pudo cargar la lista de pendientes" }); }
});
app.get("/api/taller/historial", async (req, res) => {
    if (!requireRole(req.query, "TALLER", res)) return;
    try {
        const snap = await (await ensureDb()).collection("carpasReportes").limit(500).get();
        const reports = sortNewest(snap.docs.map(serializeDoc).filter((report) => !isPending(report)));
        res.json({ total: reports.length, reportes: reports });
    } catch (error) { console.error("[history-list]", error); res.status(500).json({ error: "No se pudo cargar el historial" }); }
});
app.post("/api/taller/inicializar", async (req, res) => {
    if (!requireRole(req.body, "TALLER", res)) return;
    res.json({ ok: true, updated: 0, alreadyDone: true });
});
app.patch("/api/reportes/:reportId", async (req, res) => {
    if (!requireRole(req.body, "TALLER", res)) return;
    const estado = cleanString(req.body.estado, 30).toLowerCase(); const destino = cleanString(req.body.destino, 30).toLowerCase(); const prioridad = cleanString(req.body.prioridad, 20).toLowerCase();
    if (!["pendiente", "en_reparacion", "reparada", "baja"].includes(estado)) return res.status(400).json({ error: "Estado inválido" });
    if (!["taller/estanteria", "campo", "desguase"].includes(destino)) return res.status(400).json({ error: "Destino inválido" });
    if (!["normal", "urgente"].includes(prioridad)) return res.status(400).json({ error: "Prioridad inválida" });
    try {
        const db = await ensureDb(); const ref = db.collection("carpasReportes").doc(cleanString(req.params.reportId, 160)); const before = await ref.get();
        if (!before.exists) return res.status(404).json({ error: "Reporte inexistente" });
        const now = new Date().toISOString();
        await ref.set({ estado, destino, prioridad, tallerNota: cleanString(req.body.tallerNota), closedAt: estado === "reparada" ? (before.data().estado === "reparada" && before.data().closedAt ? before.data().closedAt : now) : null, updatedAt: now }, { merge: true });
        const carpaId = before.data().carpaId; const snap = await db.collection("carpasReportes").where("carpaId", "==", carpaId).limit(200).get();
        const anyPending = snap.docs.some((doc) => doc.id === ref.id ? isPending({ ...doc.data(), estado }) : isPending(doc.data()));
        await db.collection("carpas").doc(carpaId).set({ hasPending: anyPending, updatedAt: now }, { merge: true });
        res.json({ ok: true, carpaId, hasPending: anyPending });
    } catch (error) { console.error("[report-update]", error); res.status(500).json({ error: "No se pudo actualizar el reporte" }); }
});

app.get("/api/taller/estadisticas/:year", async (req, res) => {
    const year = Number(req.params.year);
    if (!Number.isInteger(year) || year < 2000 || year > 2100) return res.status(400).json({error:"Año inválido"});
    try {
        const db = await ensureDb();
        const snap = await db.collection("carpasReportes").select("carpaId","estado","closedAt","updatedAt","cierreGeneralV11").get();
        const exact = new Set(), estimated = new Set();
        let confirmed = 0, approximate = 0, excluded = 0, undated = 0;
        const inYear = value => {
            const d = new Date(dateValue(value));
            return Number.isFinite(d.getTime()) && new Intl.DateTimeFormat("en",{year:"numeric",timeZone:"America/Argentina/Buenos_Aires"}).format(d) === String(year);
        };
        for (const doc of snap.docs) {
            const r = doc.data();
            if (r.estado !== "reparada") continue;
            if (r.cierreGeneralV11) { excluded++; continue; }
            const id = normalizeCarpaId(r.carpaId);
            if (!id) { undated++; continue; }
            if (r.closedAt) { if (inYear(r.closedAt)) { confirmed++; exact.add(id); } }
            else if (r.updatedAt) { if (inYear(r.updatedAt)) { approximate++; estimated.add(id); } }
            else undated++;
        }
        const result = { year, carpasConFechaCierre:exact.size, reparacionesConFechaCierre:confirmed, reparacionesConFechaActualizacion:approximate, carpasEstimadas:new Set([...exact,...estimated]).size, cierresAdministrativosExcluidos:excluded, registrosSinFechaOId:undated, criterio:"updatedAt es aproximado, no prueba fecha de reparación" };
        console.log("[carpas-estadisticas]", JSON.stringify(result));
        res.setHeader("Cache-Control","no-store");
        res.json(result);
    } catch (error) { console.error("[carpas-estadisticas-error]", error); res.status(500).json({error:"No se pudo calcular"}); }
});

app.get("/api/taller/informe", async (req, res) => {
    if (!requireRole(req.query, "TALLER", res)) return;
    const from = String(req.query.from || ""), to = String(req.query.to || "");
    if ((from && !/^\d{4}-\d{2}-\d{2}$/.test(from)) || (to && !/^\d{4}-\d{2}-\d{2}$/.test(to)) || (from && to && from > to)) return res.status(400).json({error:"Período inválido"});
    try {
        const snap = await (await ensureDb()).collection("carpasReportes").select("carpaId","estado","destino","closedAt","updatedAt","cierreGeneralV11","problemas","puntos","partes","detalle","tallerNota").get();
        const rows = snap.docs.map(d=>d.data());
        // Manual statistical baseline agreed with Taller on 2026-12-01.
        // Historical records are preserved; only confirmed later completions increment the baseline.
        const baselineCutoff = "2026-12-01T21:42:19Z";
        const subsequent = rows.filter(r => r.estado === "reparada" && !r.cierreGeneralV11 && normalizeCarpaId(r.carpaId) && new Date(dateValue(r.closedAt)).getTime() > Date.parse(baselineCutoff));
        const subsequent2026 = subsequent.filter(r => new Intl.DateTimeFormat("en",{year:"numeric",timeZone:"America/Argentina/Buenos_Aires"}).format(new Date(dateValue(r.closedAt))) === "2026").length;
        const ajuste = {historico:129+subsequent.length, anual2026:67+subsequent2026, baseHistorica:129, base2026:67, descuentoHistorico:100, corte:baselineCutoff};
        const blocked = new Set(rows.filter(r=>isPending(r)||r.estado==="baja").map(r=>normalizeCarpaId(r.carpaId)));
        const ids = new Set(); let total=0, estimated=0, undated=0;
        const counts = {cierres:0,costuras:0,sobretechos:0,pisos:0,anclajes:0,otros:0};
        for(const r of rows) {
            if(r.estado!=="reparada" || r.cierreGeneralV11) continue;
            const id=normalizeCarpaId(r.carpaId); if(!id) continue;
            const d=new Date(dateValue(r.closedAt||r.updatedAt));
            const valid=Number.isFinite(d.getTime());
            if(!valid && (from||to)) {undated++;continue;}
            const day=valid?new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Argentina/Buenos_Aires",year:"numeric",month:"2-digit",day:"2-digit"}).format(d):"";
            if((from&&day<from)||(to&&day>to)) continue;
            total++; if(!r.closedAt) estimated++; if(!blocked.has(id)) ids.add(id);
            const points=[...new Set([...(Array.isArray(r.puntos)?r.puntos:[]),...(Array.isArray(r.partes)?r.partes:[])])];
            const words=[...(Array.isArray(r.problemas)?r.problemas:[]),r.detalle,r.tallerNota].filter(Boolean).join(" ").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
            const flags={cierres:points.some(p=>p==="cuerpo_p6"||p==="cuerpo_p7")||/\b(cierres?|cremalleras?)\b/.test(words),costuras:/\bcosturas?\b/.test(words),sobretechos:points.some(p=>String(p).startsWith("sobretecho_"))||/\bsobretechos?\b/.test(words),pisos:/\bpisos?\b/.test(words),anclajes:/\b(anclajes?|refuerzos?|ojales?|tensores?)\b/.test(words)};
            for(const [key,value] of Object.entries(flags)) if(value) counts[key]++;
            if(!Object.values(flags).some(Boolean)) counts.otros++;
        }
        res.setHeader("Cache-Control","no-store");
        res.json({carpas:ids.size,reportes:total,counts,estimated,undated,ajuste,criterio:"Carpas únicas sin trabajos abiertos ni bajas; categorías por reporte reparado, no por cantidad exacta de piezas. Fechas históricas de actualización aproximadas."});
    } catch(error) {console.error("[informe]",error);res.status(500).json({error:"No se pudo calcular el informe"});}
});

if (require.main === module) app.listen(PORT, () => console.log(`[carpas] http://localhost:${PORT}`));
module.exports = { app, normalizeCarpaId, isPending };
