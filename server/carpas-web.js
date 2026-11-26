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
    const foto = String(req.body.foto || "");
    if (!carpaId) return res.status(400).json({ error: "Carpa inválida" });
    if (foto && (!/^data:image\/jpeg;base64,[a-z0-9+/=]+$/i.test(foto) || foto.length > 700000)) return res.status(400).json({ error: "La foto es demasiado grande o no es válida" });
    if (!puntos.length && !problemas.length && !detalle && !foto) return res.status(400).json({ error: "Marcá un daño, agregá una foto o escribí una observación" });
    try {
        const db = await ensureDb(); const now = new Date().toISOString();
        const ref = await db.collection("carpasReportes").add({ carpaId, puntos, partes: puntos, problemas, detalle, foto, prioridad: "normal", estado: "pendiente", destino: "taller/estanteria", tallerNota: "", createdAt: now, updatedAt: now });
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
    const migrationId = "cierre-pendientes-previos-v11";
    try {
        const db = await ensureDb(); const marker = db.collection("sistemaCarpas").doc(migrationId); const done = await marker.get();
        if (done.exists) return res.json({ ok: true, updated: 0, alreadyDone: true });
        const snap = await db.collection("carpasReportes").limit(500).get();
        const targets = snap.docs.filter((doc) => isPending(doc.data()));
        const now = new Date().toISOString();
        for (let start = 0; start < targets.length; start += 400) {
            const batch = db.batch();
            targets.slice(start, start + 400).forEach((doc) => batch.set(doc.ref, { estado: "reparada", destino: "campo", cierreGeneralV11: true, closedAt: now, updatedAt: now }, { merge: true }));
            await batch.commit();
        }
        const carpas = [...new Set(targets.map((doc) => doc.data().carpaId).filter(Boolean))];
        for (const carpaId of carpas) {
            const reports = await db.collection("carpasReportes").where("carpaId", "==", carpaId).limit(200).get();
            await db.collection("carpas").doc(carpaId).set({ hasPending: reports.docs.some((doc) => isPending(doc.data())), updatedAt: now }, { merge: true });
        }
        await marker.set({ completedAt: now, scope: "all-pending-at-first-run", updated: targets.length });
        res.json({ ok: true, updated: targets.length, alreadyDone: false });
    } catch (error) { console.error("[initial-reset]", error); res.status(500).json({ error: "No se pudo cerrar el historial anterior" }); }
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
        await ref.set({ estado, destino, prioridad, tallerNota: cleanString(req.body.tallerNota), updatedAt: now }, { merge: true });
        const carpaId = before.data().carpaId; const snap = await db.collection("carpasReportes").where("carpaId", "==", carpaId).limit(200).get();
        const anyPending = snap.docs.some((doc) => doc.id === ref.id ? isPending({ ...doc.data(), estado }) : isPending(doc.data()));
        await db.collection("carpas").doc(carpaId).set({ hasPending: anyPending, updatedAt: now }, { merge: true });
        res.json({ ok: true, carpaId, hasPending: anyPending });
    } catch (error) { console.error("[report-update]", error); res.status(500).json({ error: "No se pudo actualizar el reporte" }); }
});

/* Independent authenticated integration; disabled until a secret is configured. */
const crypto = require("crypto");
function integrationAuth(req, res, next) {
    const secret = process.env.CHATGPT_CARPAS_TOKEN || "";
    const supplied = String(req.headers.authorization || "");
    const expected = "Bearer " + secret;
    res.setHeader("Cache-Control", "no-store");
    if (secret.length < 32) return res.status(503).json({ error: "Integración no configurada" });
    const digest = (s) => crypto.createHash("sha256").update(s).digest();
    if (!crypto.timingSafeEqual(digest(supplied), digest(expected))) return res.status(401).json({ error: "Acceso inválido" });
    next();
}
app.use("/api/integracion", integrationAuth);
app.get("/api/integracion/reportes", async (req, res) => {
    try {
        const db = await ensureDb();
        let q = db.collection("carpasReportes").orderBy(admin.firestore.FieldPath.documentId()).limit(101);
        if (req.query.cursor) q = q.startAfter(String(req.query.cursor));
        const snap = await q.get();
        const docs = snap.docs.slice(0, 100);
        const reportes = docs.map(doc => {
            const { foto, ...data } = doc.data();
            return { ...data, id: doc.id };
        });
        res.json({ reportes, nextCursor: snap.size > 100 ? docs[99].id : null });
    } catch (error) { console.error("[integration-list]", error); res.status(500).json({ error: "Error de consulta" }); }
});
app.patch("/api/integracion/reportes/:id", async (req, res) => {
    const id = String(req.params.id);
    if (!/^[a-zA-Z0-9_-]{1,160}$/.test(id)) return res.status(400).json({ error: "ID inválido" });
    const body = req.body || {};
    const allowed = { estado: ["pendiente","en_reparacion","reparada","baja"], destino: ["taller/estanteria","campo","desguase"], prioridad: ["normal","urgente"] };
    const patch = {};
    for (const [key, value] of Object.entries(body)) {
        if (Object.prototype.hasOwnProperty.call(allowed, key) && allowed[key].includes(value)) patch[key] = value;
        else if (["detalle","tallerNota"].includes(key) && typeof value === "string" && value.length <= 1000) patch[key] = value.trim();
        else return res.status(400).json({ error: "Campo o valor inválido" });
    }
    if (!Object.keys(patch).length) return res.status(400).json({ error: "Sin cambios" });
    try {
        const db = await ensureDb();
        const ref = db.collection("carpasReportes").doc(id);
        const result = await db.runTransaction(async tx => {
            const before = await tx.get(ref);
            if (!before.exists) return null;
            const old = before.data();
            const carpaId = normalizeCarpaId(old.carpaId);
            if (!carpaId || carpaId !== old.carpaId) throw new Error("Carpa inválida");
            const reports = await tx.get(db.collection("carpasReportes").where("carpaId","==",carpaId));
            const now = new Date().toISOString();
            const changes = { ...patch, updatedAt: now };
            if (patch.estado === "reparada" && old.estado !== "reparada") changes.closedAt = now;
            const hasPending = reports.docs.some(d => isPending(d.id === id ? { ...d.data(), ...changes } : d.data()));
            const previous = {};
            for (const key of Object.keys(changes)) previous[key] = old[key] === undefined ? null : old[key];
            tx.update(ref, changes);
            tx.set(db.collection("carpas").doc(carpaId), { carpaId, hasPending, updatedAt: now }, { merge: true });
            tx.set(db.collection("carpasIntegracionAuditoria").doc(), { reportId: id, carpaId, previous, changes, createdAt: now, source: "integration" });
            return { id, carpaId, hasPending };
        });
        if (!result) return res.status(404).json({ error: "Reporte inexistente" });
        res.json({ ok: true, ...result });
    } catch (error) { console.error("[integration-update]", error); res.status(500).json({ error: "Error de edición" }); }
});

if (require.main === module) app.listen(PORT, () => console.log(`[carpas] http://localhost:${PORT}`));
module.exports = { app, normalizeCarpaId, isPending };
