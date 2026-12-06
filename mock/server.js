const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const jsonServer = require("json-server");

const PORT = Number(process.env.JSON_SERVER_PORT || 3001);
const MOCK_PASSWORD = "123456";
const seedFile = path.join(__dirname, "db.json");
const dbFile = path.join(__dirname, "db.runtime.json");

fs.copyFileSync(seedFile, dbFile);

const server = jsonServer.create();
const router = jsonServer.router(dbFile);
const middlewares = jsonServer.defaults({ logger: true });

function db() {
  return router.db;
}

function nextId(collection) {
  const items = db().get(collection).value() ?? [];
  return items.reduce((max, item) => Math.max(max, Number(item.id) || 0), 0) + 1;
}

function findUser(id) {
  return db()
    .get("users")
    .find({ id: Number(id) })
    .value();
}

function findComponent(id) {
  return db()
    .get("components")
    .find({ id: Number(id) })
    .value();
}

function publicUser(user) {
  if (!user) return null;
  const { password: _password, ...safe } = user;
  return safe;
}

function toAppliance(item, fallbackId) {
  return {
    id: item.id ?? fallbackId,
    imageUrl: item.imageUrl ?? null,
    model: item.model || "",
    type: item.type || "",
    brand: item.brand || "",
    voltage: item.voltage || item.volt || "127V",
    serial: item.serial || item.series || "",
    laborValue: Number(item.laborValue) || 0,
    completedAt: item.completedAt ?? null,
  };
}

function expandParts(partsPayload = []) {
  return partsPayload
    .map((part) => {
      const component = findComponent(part.componentId || part.id);
      return component ? { ...component } : null;
    })
    .filter(Boolean);
}

function totals(appliances, parts, discount) {
  const laborTotal = appliances.reduce((sum, item) => sum + (Number(item.laborValue) || 0), 0);
  const partsTotal = parts.reduce((sum, item) => sum + (Number(item.price) || 0), 0);
  const discountValue = Number(discount) || 0;
  return {
    laborTotal,
    partsTotal,
    discount: discountValue,
    totalValue: laborTotal + partsTotal - discountValue,
  };
}

function replaceDemands(orderId, partsPayload = []) {
  const remaining = (db().get("demands").value() ?? []).filter((demand) => demand.orderId !== Number(orderId));
  let id = remaining.reduce((max, item) => Math.max(max, Number(item.id) || 0), 0);
  const created = partsPayload
    .filter((part) => part.componentId && Number(part.quantity) > 0)
    .map((part) => ({
      id: ++id,
      componentId: Number(part.componentId),
      orderId: Number(orderId),
      quantity: Number(part.quantity) || 1,
    }));
  db()
    .set("demands", [...remaining, ...created])
    .write();
}

server.use(middlewares);
server.use(jsonServer.bodyParser);

server.use((req, _res, next) => {
  const prefix = "/v1/api";
  if (req.url.startsWith(prefix)) {
    req.url = req.url.slice(prefix.length) || "/";
  }
  next();
});

const mockAccessTokens = new Map();
const mockRefreshTokens = new Map();
const supportReports = new Map();

function mockSession(userId) {
  const accessToken = crypto.randomUUID();
  const refreshToken = crypto.randomUUID();
  mockAccessTokens.set(accessToken, userId);
  mockRefreshTokens.set(refreshToken, userId);
  return { accessToken, refreshToken };
}

server.post("/auth", (req, res) => {
  const email = String(req.body?.email || "")
    .trim()
    .toLowerCase();
  const password = String(req.body?.password || "");
  const user = (db().get("users").value() ?? []).find((item) => item.email.toLowerCase() === email);

  if (!user || password !== MOCK_PASSWORD) {
    return res.status(401).json({ message: "Credenciais inválidas" });
  }

  return res.json({
    ...mockSession(user.id),
    user: publicUser(user),
  });
});

server.post("/auth/refresh", (req, res) => {
  const userId = mockRefreshTokens.get(req.body?.refreshToken);
  if (userId == null) {
    return res.status(401).json({ message: "Refresh token inválido" });
  }
  return res.json(mockSession(userId));
});

server.post("/tickets", (req, res) => {
  const token = /^Bearer (.+)$/.exec(req.get("Authorization") || "")?.[1];
  const user = findUser(mockAccessTokens.get(token));
  if (!user) return res.sendStatus(401);
  const { clientReportId, origin = "MANUAL", ...fields } = req.body || {};
  const invalid = (message) => res.status(400).json({ code: "VALIDATION_ERROR", message });
  const limits = { content: 4000, stackTrace: 16000, screenOpened: 255, os: 255, deviceModel: 255, appVersion: 255 };
  if (
    !["MANUAL", "AUTOMATIC"].includes(origin) ||
    (clientReportId != null && !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(clientReportId)) ||
    Object.entries(limits).some(
      ([key, max]) => fields[key] != null && (typeof fields[key] !== "string" || fields[key].length > max),
    )
  ) {
    return invalid("Invalid ticket request");
  }
  const key = user.id + "/" + clientReportId;
  if (clientReportId && supportReports.has(key)) return res.json(supportReports.get(key));
  if (!fields.content?.trim() && !(origin === "AUTOMATIC" && fields.stackTrace?.trim())) {
    return invalid("Provide a description or, for automatic reports, a diagnostic");
  }
  if (!user.email?.trim() && !user.phone?.trim())
    return invalid("Update your profile with a phone number or email before reporting");
  const receipt = { id: crypto.randomUUID(), status: "OPEN", openedAt: new Date().toISOString() };
  if (clientReportId) supportReports.set(key, receipt);
  return res.status(201).json(receipt);
});

server.get("/users", (req, res, next) => {
  if (req.query.type == null && req.query.hasEmail == null) {
    return next();
  }

  let users = db().get("users").value() ?? [];
  if (req.query.type) {
    users = users.filter((user) => user.userType === req.query.type);
  }
  if (req.query.hasEmail === "true") {
    users = users.filter((user) => Boolean(user.email));
  }
  return res.json(users.map(publicUser));
});

server.get("/components", (req, res, next) => {
  if (req.query.category == null && req.query.name == null) {
    return next();
  }

  let components = db().get("components").value() ?? [];
  if (req.query.category) {
    const category = String(req.query.category).toLowerCase();
    components = components.filter((item) => String(item.category || "").toLowerCase() === category);
  }
  if (req.query.name) {
    const name = String(req.query.name).toLowerCase();
    components = components.filter((item) => {
      const haystack = `${item.item || ""} ${item.description || ""} ${item.brand || ""}`.toLowerCase();
      return haystack.includes(name);
    });
  }
  return res.json(components);
});

const ORDER_TRANSITIONS = {
  RECEIVED: ["AWAITING_APPROVAL", "READY_FOR_PICKUP"],
  AWAITING_APPROVAL: ["IN_REPAIR", "READY_FOR_PICKUP", "RECEIVED"],
  IN_REPAIR: ["READY_FOR_PICKUP"],
  READY_FOR_PICKUP: ["DELIVERED"],
  DELIVERED: [],
};
const LEGACY_ORDER_STATUS = { PENDING: "RECEIVED", IN_ANALYSIS: "RECEIVED", COMPLETED: "READY_FOR_PICKUP" };
const orderPhotos = new Map();
const photoBytes = new Map();
let photoSeq = 900;

function migrateOrderStatuses() {
  const orders = db().get("orders").value() ?? [];
  orders.forEach((order) => {
    db()
      .get("orders")
      .find({ id: order.id })
      .assign({ appliances: (order.appliances ?? []).map((item) => toAppliance(item, item.id)) })
      .write();
    const legacy = LEGACY_ORDER_STATUS[order.status];
    if (legacy || !order.statusHistory) {
      const status = legacy || order.status || "RECEIVED";
      const outcome = status === "READY_FOR_PICKUP" || status === "DELIVERED" ? order.outcome || "REPAIRED" : null;
      const at = order.updatedAt || new Date().toISOString();
      db()
        .get("orders")
        .find({ id: order.id })
        .assign({
          status,
          outcome,
          statusHistory: order.statusHistory || [
            { from: null, to: "RECEIVED", outcome: null, actor: "SHOP", note: null, createdAt: order.receivedAt || at },
            ...(status !== "RECEIVED"
              ? [{ from: "RECEIVED", to: status, outcome, actor: "SHOP", note: null, createdAt: at }]
              : []),
          ],
        })
        .write();
    }
  });
}

function randomToken() {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  let token = "";
  for (let index = 0; index < 22; index += 1) token += alphabet[Math.floor(Math.random() * alphabet.length)];
  return token;
}

function baseUrl(req) {
  return `http://${req.headers.host || `localhost:${PORT}`}`;
}

function ensureToken(order) {
  if (order.trackingToken) return order.trackingToken;
  const token = randomToken();
  db().get("orders").find({ id: order.id }).assign({ trackingToken: token }).write();
  return token;
}

function findOrderByToken(token) {
  return (db().get("orders").value() ?? []).find((order) => order.trackingToken === token);
}

function decorateOrder(order, req, { list = false } = {}) {
  const demands = db().get("demands").value() ?? [];
  const parts = (order.parts ?? []).map((part) => ({
    ...part,
    demandQuantity:
      demands.find((demand) => demand.orderId === order.id && demand.componentId === part.id)?.quantity ?? 1,
  }));
  if (list) {
    return {
      ...order,
      parts,
      statusHistory: null,
      photos: null,
      trackingUrl: order.trackingToken ? `${baseUrl(req)}/p/${order.trackingToken}` : null,
    };
  }
  return {
    ...order,
    parts,
    trackingUrl: order.trackingToken ? `${baseUrl(req)}/p/${order.trackingToken}` : null,
    photos: (orderPhotos.get(order.id) ?? []).map((photo) => ({
      ...photo,
      url: `${baseUrl(req)}/media/photos/${photo.id}`,
    })),
  };
}

function applyTransition(order, to, { outcome = null, actor = "SHOP", note = null, extra = {} } = {}) {
  const from = order.status;
  if (!ORDER_TRANSITIONS[from]?.includes(to)) return null;
  if (to === "READY_FOR_PICKUP" && from !== "IN_REPAIR" && outcome === "REPAIRED") return null;
  const resolvedOutcome =
    to === "READY_FOR_PICKUP"
      ? from === "IN_REPAIR"
        ? outcome || "REPAIRED"
        : "NOT_REPAIRED"
      : to === "DELIVERED"
        ? order.outcome
        : null;
  const event = { from, to, outcome: resolvedOutcome, actor, note, createdAt: new Date().toISOString() };
  const updated = {
    ...order,
    ...extra,
    status: to,
    outcome: resolvedOutcome,
    statusHistory: [...(order.statusHistory ?? []), event],
    updatedAt: event.createdAt,
  };
  db().get("orders").find({ id: order.id }).assign(updated).write();
  return updated;
}

function firstName(order) {
  return (
    String(order.user?.name || "")
      .trim()
      .split(/\s+/)[0] || ""
  );
}

function money(value) {
  return `R$ ${(Number(value) || 0).toFixed(2).replace(".", ",")}`;
}

function whatsappTextFor(order, url) {
  const greeting = firstName(order) ? `Olá, ${firstName(order)}!` : "Olá!";
  const device = [order.appliances?.[0]?.type, order.appliances?.[0]?.brand].filter(Boolean).join(" ");
  if (order.status === "AWAITING_APPROVAL") {
    return `${greeting} O orçamento do seu ${device || "aparelho"} ficou em ${money(order.totalValue)}. Para aprovar ou recusar, toque aqui: ${url}`;
  }
  if (order.status === "READY_FOR_PICKUP" && order.outcome === "NOT_REPAIRED") {
    return `${greeting} Seu ${device || "aparelho"} já pode ser retirado na loja, sem custo. Detalhes: ${url}`;
  }
  if (order.status === "READY_FOR_PICKUP") {
    return `${greeting} Seu ${device || "aparelho"} está pronto. Pode buscar na loja. Detalhes: ${url}`;
  }
  return `${greeting} Acompanhe sua OS #${order.id} da Pelluci por este link: ${url}`;
}

function getOrder(req, res) {
  const order = db()
    .get("orders")
    .find({ id: Number(req.params.id) })
    .value();
  if (!order) {
    res.status(404).json({ status: 404, code: "ORDER_NOT_FOUND", message: "Ordem não encontrada" });
    return null;
  }
  return order;
}

function invalidTransition(res) {
  return res
    .status(409)
    .json({ status: 409, code: "ORDER_INVALID_TRANSITION", message: "Transição de status inválida" });
}

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks)));
  });
}

const UPLOAD_MAX_BYTES = 10 * 1024 * 1024;
const UPLOAD_TTL_MS = 5 * 60 * 1000;
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const UPLOAD_TYPES = {
  ORDER_PHOTOS: IMAGE_TYPES,
  LABEL_SCANS: IMAGE_TYPES,
  STOCK_IMPORTS: [...IMAGE_TYPES, "application/pdf", "application/xml", "text/xml"],
};
const uploads = new Map();

function uploadInvalid(res, message) {
  return res.status(400).json({ status: 400, code: "UPLOAD_INVALID", message });
}

function createUploadTicket(req, res, area, extra = {}) {
  const contentType = String(req.body?.contentType || "").toLowerCase();
  const sizeBytes = Number(req.body?.sizeBytes);
  if (!UPLOAD_TYPES[area].includes(contentType)) return uploadInvalid(res, `Unsupported content type ${contentType}`);
  if (!Number.isInteger(sizeBytes) || sizeBytes <= 0 || sizeBytes > UPLOAD_MAX_BYTES) {
    return uploadInvalid(res, "File exceeds 10MB or is empty");
  }
  const uploadId = crypto.randomUUID();
  const expiresAt = Date.now() + UPLOAD_TTL_MS;
  uploads.set(uploadId, {
    area,
    contentType,
    sizeBytes,
    fileName: req.body?.fileName || null,
    status: "PENDING",
    content: null,
    expiresAt,
    ...extra,
  });
  return res.status(201).json({
    uploadId,
    uploadUrl: `${baseUrl(req)}/mock-storage/${uploadId}`,
    method: "PUT",
    headers: { "Content-Type": contentType, "Content-Length": String(sizeBytes) },
    expiresAt: new Date(expiresAt).toISOString(),
  });
}

function takeUpload(res, uploadId, area, match = () => true) {
  const upload = uploads.get(String(uploadId || ""));
  if (!upload || upload.area !== area || !match(upload)) {
    uploadInvalid(res, "Upload not found");
    return null;
  }
  if (upload.status === "PENDING" && (!upload.content || upload.expiresAt < Date.now())) {
    uploadInvalid(res, "File was not uploaded or the upload expired");
    return null;
  }
  return upload;
}

function pendingUploads(area, match) {
  return [...uploads.values()].filter(
    (upload) => upload.area === area && upload.status === "PENDING" && upload.expiresAt >= Date.now() && match(upload),
  ).length;
}

server.put("/mock-storage/:uploadId", async (req, res) => {
  const upload = uploads.get(req.params.uploadId);
  const content = await readBody(req);
  const declared = String(req.headers["content-type"] || "").toLowerCase();
  if (
    !upload ||
    upload.expiresAt < Date.now() ||
    declared !== upload.contentType ||
    content.length !== upload.sizeBytes
  ) {
    return res.status(403).type("application/xml").send("<Error><Code>SignatureDoesNotMatch</Code></Error>");
  }
  upload.content = content;
  return res.status(200).end();
});

const pushTokens = new Map();
const PUSH_TOKEN_PATTERN = /^(ExponentPushToken|ExpoPushToken)\[.+\]$/;

server.post("/users/me/push-tokens", (req, res) => {
  const { token, platform, deviceName } = req.body || {};
  if (!PUSH_TOKEN_PATTERN.test(String(token || ""))) {
    return res.status(400).json({
      status: 400,
      code: "VALIDATION_ERROR",
      message: "Request validation failed",
      errors: [{ field: "token", message: "Token de push inválido" }],
    });
  }
  pushTokens.set(token, { token, platform, deviceName: deviceName || null, lastSeenAt: new Date().toISOString() });
  console.log(`[push] token registrado (${platform}): ${token}`);
  return res.status(204).end();
});

server.delete("/users/me/push-tokens/:token", (req, res) => {
  pushTokens.delete(decodeURIComponent(req.params.token));
  return res.status(204).end();
});

async function notifyBudgetDecision(order, decision) {
  if (!pushTokens.size) return;
  const name = firstName(order) || "O cliente";
  const message =
    decision === "APPROVED"
      ? {
          title: "Orçamento aprovado ✅",
          body: `${name} aprovou o conserto da OS #${order.id} (${money(order.budgetTotal ?? order.totalValue)}). Já pode começar.`,
        }
      : {
          title: "Orçamento recusado",
          body: `${name} recusou o conserto da OS #${order.id}. O aparelho está pronto para retirada.`,
        };
  const payload = [...pushTokens.keys()].map((to) => ({
    to,
    ...message,
    sound: "default",
    priority: "high",
    channelId: "orders",
    data: { type: "order.budget.decided", orderId: order.id, decision, url: `/orders/${order.id}` },
  }));
  try {
    const response = await fetch("https://exp.host/--/api/v2/push/send", {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const result = await response.json();
    (result.data || []).forEach((ticket, index) => {
      if (ticket.details?.error === "DeviceNotRegistered") pushTokens.delete(payload[index].to);
    });
    console.log(`[push] enviado para ${payload.length} aparelho(s)`);
  } catch (error) {
    console.log(`[push] falha ao enviar: ${error.message}`);
  }
}

server.get("/orders/lookup", (req, res) => {
  const order = findOrderByToken(String(req.query.token || ""));
  if (!order) return res.status(404).json({ status: 404, code: "ORDER_NOT_FOUND", message: "Etiqueta não encontrada" });
  return res.json({ id: order.id });
});

server.post("/orders/label-reading/uploads", (req, res) => createUploadTicket(req, res, "LABEL_SCANS"));

server.post("/orders/label-reading", async (req, res) => {
  const upload = takeUpload(res, req.body?.uploadId, "LABEL_SCANS");
  if (!upload) return undefined;
  upload.status = "COMPLETED";
  await new Promise((resolve) => setTimeout(resolve, 1200));
  if (/fail/i.test(upload.fileName || "")) return res.json({ isLabel: false, confidence: 0.1 });
  return res.json({
    isLabel: true,
    type: "Liquidificador",
    brand: "Arno",
    model: "Power Mix LN27",
    serial: "AR2318-5521",
    voltage: "127V",
    confidence: 0.92,
  });
});

server.post("/orders/:id/transitions", (req, res) => {
  const order = getOrder(req, res);
  if (!order) return undefined;
  const to = req.body?.to;
  const extra = {};
  if (to === "AWAITING_APPROVAL") {
    Object.assign(extra, {
      trackingToken: ensureToken(order),
      budgetSentAt: new Date().toISOString(),
      budgetTotal: order.totalValue,
      approvalDecision: "PENDING",
      decidedAt: null,
      decidedVia: null,
    });
  } else if (order.status === "AWAITING_APPROVAL" && to === "IN_REPAIR") {
    Object.assign(extra, { approvalDecision: "APPROVED", decidedAt: new Date().toISOString(), decidedVia: "SHOP" });
  } else if (order.status === "AWAITING_APPROVAL" && to === "READY_FOR_PICKUP") {
    Object.assign(extra, { approvalDecision: "DECLINED", decidedAt: new Date().toISOString(), decidedVia: "SHOP" });
  } else if (order.status === "AWAITING_APPROVAL" && to === "RECEIVED") {
    Object.assign(extra, { approvalDecision: null, decidedAt: null, decidedVia: null });
  }
  const updated = applyTransition(order, to, { outcome: req.body?.outcome, note: req.body?.note, extra });
  if (!updated) return invalidTransition(res);
  return res.json(decorateOrder(updated, req));
});

server.post("/orders/:id/budget/send", (req, res) => {
  const order = getOrder(req, res);
  if (!order) return undefined;
  if (!(Number(order.totalValue) > 0)) {
    return res.status(400).json({ status: 400, code: "ORDER_BUDGET_EMPTY", message: "Orçamento sem valor" });
  }
  const token = ensureToken(order);
  const updated = applyTransition({ ...order, trackingToken: token }, "AWAITING_APPROVAL", {
    extra: {
      trackingToken: token,
      budgetSentAt: new Date().toISOString(),
      budgetTotal: order.totalValue,
      approvalDecision: "PENDING",
      decidedAt: null,
      decidedVia: null,
    },
  });
  if (!updated) return invalidTransition(res);
  const url = `${baseUrl(req)}/p/${token}`;
  return res.json({
    trackingUrl: url,
    whatsappText: whatsappTextFor(updated, url),
    order: decorateOrder(updated, req),
  });
});

function decide(order, decision, actor, note) {
  if (order.approvalDecision === decision && order.status !== "AWAITING_APPROVAL") return order;
  if (order.status !== "AWAITING_APPROVAL") return null;
  const extra = { approvalDecision: decision, decidedAt: new Date().toISOString(), decidedVia: actor };
  return decision === "APPROVED"
    ? applyTransition(order, "IN_REPAIR", { actor, note, extra })
    : applyTransition(order, "READY_FOR_PICKUP", { outcome: "NOT_REPAIRED", actor, note, extra });
}

server.post("/orders/:id/budget/decision", (req, res) => {
  const order = getOrder(req, res);
  if (!order) return undefined;
  const updated = decide(order, req.body?.decision, "SHOP", req.body?.note);
  if (!updated) return invalidTransition(res);
  return res.json(decorateOrder(updated, req));
});

server.post("/orders/:id/tracking-link", (req, res) => {
  const order = getOrder(req, res);
  if (!order) return undefined;
  const token = ensureToken(order);
  const url = `${baseUrl(req)}/p/${token}`;
  return res.json({ trackingUrl: url, whatsappText: whatsappTextFor({ ...order, trackingToken: token }, url) });
});

server.get("/orders/:id/photos", (req, res) => {
  const order = getOrder(req, res);
  if (!order) return undefined;
  return res.json(decorateOrder(order, req).photos);
});

server.post("/orders/:id/photos/uploads", (req, res) => {
  const order = getOrder(req, res);
  if (!order) return undefined;
  const taken =
    (orderPhotos.get(order.id) ?? []).length + pendingUploads("ORDER_PHOTOS", (upload) => upload.orderId === order.id);
  if (taken >= 6) {
    return res.status(409).json({ status: 409, code: "ORDER_PHOTO_LIMIT", message: "Limite de 6 fotos" });
  }
  return createUploadTicket(req, res, "ORDER_PHOTOS", { orderId: order.id, kind: req.body?.kind || "DEVICE" });
});

server.post("/orders/:id/photos/uploads/:uploadId/complete", (req, res) => {
  const order = getOrder(req, res);
  if (!order) return undefined;
  const upload = takeUpload(res, req.params.uploadId, "ORDER_PHOTOS", (item) => item.orderId === order.id);
  if (!upload) return undefined;
  if (upload.status !== "COMPLETED") {
    photoSeq += 1;
    upload.photo = { id: photoSeq, kind: upload.kind, createdAt: new Date().toISOString() };
    photoBytes.set(upload.photo.id, { type: upload.contentType, content: upload.content });
    orderPhotos.set(order.id, [...(orderPhotos.get(order.id) ?? []), upload.photo]);
    upload.status = "COMPLETED";
  }
  return res.status(201).json({ ...upload.photo, url: `${baseUrl(req)}/media/photos/${upload.photo.id}` });
});

server.delete("/orders/:id/photos/:photoId", (req, res) => {
  const id = Number(req.params.id);
  orderPhotos.set(
    id,
    (orderPhotos.get(id) ?? []).filter((photo) => photo.id !== Number(req.params.photoId)),
  );
  photoBytes.delete(Number(req.params.photoId));
  return res.status(204).end();
});

server.get("/media/photos/:photoId", (req, res) => {
  const photo = photoBytes.get(Number(req.params.photoId));
  if (!photo) return res.status(404).end();
  res.set("Content-Type", photo.type);
  return res.send(photo.content);
});

const STATUS_PUBLIC = {
  RECEIVED: {
    title: "Recebemos seu aparelho",
    text: "Estamos avaliando o defeito. Logo enviamos o orçamento.",
    color: "#2563eb",
  },
  AWAITING_APPROVAL: {
    title: "Seu orçamento está pronto",
    text: "Veja o valor abaixo e escolha uma opção.",
    color: "#b9620d",
  },
  IN_REPAIR: { title: "Orçamento aprovado", text: "Estamos consertando seu aparelho.", color: "#ef7f19" },
  READY_FOR_PICKUP: {
    title: "Pode buscar seu aparelho",
    text: "Ele está pronto e esperando por você na loja.",
    color: "#16845b",
  },
  DELIVERED: { title: "Aparelho entregue", text: "Obrigado pela confiança!", color: "#5f728d" },
};

function escapeHtml(value) {
  return String(value ?? "").replace(
    /[&<>"]/g,
    (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char],
  );
}

function publicPage(order, { confirm } = {}) {
  const meta = STATUS_PUBLIC[order.status] || STATUS_PUBLIC.RECEIVED;
  const device = [order.appliances?.[0]?.type, order.appliances?.[0]?.brand, order.appliances?.[0]?.model]
    .filter(Boolean)
    .join(" ");
  const notRepaired = order.outcome === "NOT_REPAIRED" && order.status === "READY_FOR_PICKUP";
  const decision =
    order.status === "AWAITING_APPROVAL"
      ? confirm
        ? `<form method="post" action="/p/${order.trackingToken}/decision"><input type="hidden" name="decision" value="${confirm}"/>
           <p class="big">${confirm === "APPROVED" ? "Confirmar: aprovar o conserto?" : "Confirmar: não consertar?"}</p>
           <button class="btn ${confirm === "APPROVED" ? "ok" : "no"}" type="submit">${confirm === "APPROVED" ? "✅ Sim, pode consertar" : "❌ Sim, não quero consertar"}</button>
           <a class="btn ghost" href="/p/${order.trackingToken}">Voltar</a></form>`
        : `<div class="box"><p>Mão de obra: <b>${money(order.laborTotal)}</b></p><p>Peças: <b>${money(order.partsTotal)}</b></p>
           <p class="total">Total: ${money(order.totalValue)}</p></div>
           <a class="btn ok" href="/p/${order.trackingToken}?confirmar=APPROVED">✅ Aprovar conserto</a>
           <a class="btn no" href="/p/${order.trackingToken}?confirmar=DECLINED">❌ Não quero consertar</a>
           <p class="small">Se preferir, responda no WhatsApp ou ligue para a loja.</p>`
      : "";
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>Pelluci · OS #${order.id}</title><style>
body{margin:0;font-family:-apple-system,Roboto,Arial,sans-serif;font-size:20px;color:#092542;background:#f4f7fb}
header{background:#092542;color:#fff;padding:18px 20px;font-weight:800;font-size:22px}
main{padding:20px;max-width:560px;margin:0 auto}
.status{background:#fff;border-left:8px solid ${meta.color};border-radius:16px;padding:18px;margin-bottom:16px}
.status h1{margin:0 0 6px;font-size:26px;color:${meta.color}}
.box{background:#fff;border-radius:16px;padding:16px;margin:16px 0}.box p{margin:6px 0}
.total{font-size:26px;font-weight:800;color:#ef7f19}
.btn{display:block;text-align:center;text-decoration:none;font-weight:800;font-size:22px;padding:20px;border-radius:16px;margin:12px 0;border:0;width:100%;box-sizing:border-box}
.ok{background:#16845b;color:#fff}.no{background:#fff;color:#d71929;border:3px solid #d71929}.ghost{background:transparent;color:#092542}
.small{font-size:17px;color:#5f728d}.big{font-size:24px;font-weight:800}
</style></head><body><header>Pelluci · OS #${order.id}</header><main>
<p>Olá${firstName(order) ? `, ${escapeHtml(firstName(order))}` : ""}! Aparelho: <b>${escapeHtml(device || "não informado")}</b></p>
<div class="status"><h1>${meta.title}${notRepaired ? " (sem conserto)" : ""}</h1><div>${meta.text}</div></div>
${decision}
</main></body></html>`;
}

server.get("/p/:token", (req, res) => {
  const order = findOrderByToken(req.params.token);
  if (!order) {
    return res
      .status(404)
      .send(
        `<!doctype html><meta charset="utf-8"/><body style="font-family:sans-serif;font-size:22px;padding:24px">Link não encontrado. Fale com a loja.</body>`,
      );
  }
  const confirm = ["APPROVED", "DECLINED"].includes(req.query.confirmar) ? req.query.confirmar : null;
  return res.send(publicPage(order, { confirm }));
});

server.post("/p/:token/decision", (req, res) => {
  const order = findOrderByToken(req.params.token);
  if (!order) return res.status(404).send("Link não encontrado.");
  const decision = req.body?.decision === "DECLINED" ? "DECLINED" : "APPROVED";
  const wasPending = order.status === "AWAITING_APPROVAL";
  const updated = decide(order, decision, "CUSTOMER_LINK");
  if (wasPending && updated) notifyBudgetDecision(updated, decision);
  return res.redirect(303, `/p/${req.params.token}`);
});

server.get("/orders/:orderId/demands", (req, res) => {
  const orderId = Number(req.params.orderId);
  let demands = (db().get("demands").value() ?? []).filter((demand) => demand.orderId === orderId);
  if (req.query.componentId != null) {
    const componentId = Number(req.query.componentId);
    demands = demands.filter((demand) => demand.componentId === componentId);
  }
  return res.json(demands);
});

server.post("/orders/:orderId/demands", (req, res) => {
  const demand = {
    id: nextId("demands"),
    orderId: Number(req.params.orderId),
    componentId: Number(req.body?.componentPartId ?? req.body?.componentId),
    quantity: Number(req.body?.quantity) || 1,
  };
  db().get("demands").push(demand).write();
  return res.status(201).json(demand);
});

server.delete("/orders/:orderId/demands/:demandId", (req, res) => {
  db()
    .get("demands")
    .remove({ id: Number(req.params.demandId) })
    .write();
  return res.status(204).end();
});

server.delete("/orders/:orderId/demands", (req, res) => {
  const remaining = (db().get("demands").value() ?? []).filter(
    (demand) => demand.orderId !== Number(req.params.orderId),
  );
  db().set("demands", remaining).write();
  return res.status(204).end();
});

server.get("/orders/:orderId/items", (req, res) => {
  const order = db()
    .get("orders")
    .find({ id: Number(req.params.orderId) })
    .value();
  if (!order) return res.status(404).json({ message: "Ordem não encontrada" });
  return res.json(order.appliances ?? []);
});

server.get("/orders/:id", (req, res, next) => {
  if (Number.isNaN(Number(req.params.id))) return next();
  const order = db()
    .get("orders")
    .find({ id: Number(req.params.id) })
    .value();
  if (!order) return res.status(404).json({ message: "Ordem não encontrada" });
  return res.json({ data: decorateOrder(order, req) });
});

server.get("/orders", (req, res) => {
  const page = Number(req.query.page ?? 0);
  const size = Number(req.query.size ?? 50);
  let orders = db().get("orders").value() ?? [];
  if (req.query.userId != null) {
    const userId = Number(req.query.userId);
    orders = orders.filter((order) => order.user?.id === userId);
  }
  const start = page * size;
  const data = orders.slice(start, start + size).map((order) => decorateOrder(order, req, { list: true }));
  return res.json({
    data,
    totalElements: orders.length,
    totalPages: Math.max(1, Math.ceil(orders.length / size) || 1),
    page,
    size,
  });
});

server.post("/orders", (req, res) => {
  const body = req.body || {};
  const user = findUser(body.userId);
  if (!user) {
    return res.status(400).json({ message: "Cliente não encontrado" });
  }

  const id = nextId("orders");
  const appliances = (body.appliances ?? []).map((item, index) => toAppliance(item, index + 1));
  const parts = expandParts(body.parts);
  const money = totals(appliances, parts, body.discount);
  const order = {
    id,
    user: publicUser(user),
    appliances,
    parts,
    ...money,
    receivedAt: body.receivedAt || null,
    deadline: body.deadline || null,
    nf: body.nf || null,
    haveReturnGuarantee: Boolean(body.returnGuarantee),
    customerDescription: body.customerDescription || "",
    technicalDescription: body.technicalDescription || "",
    status: "RECEIVED",
    outcome: null,
    statusHistory: [
      { from: null, to: "RECEIVED", outcome: null, actor: "SHOP", note: null, createdAt: new Date().toISOString() },
    ],
    updatedAt: new Date().toISOString(),
  };

  db().get("orders").push(order).write();
  replaceDemands(id, body.parts);
  return res.status(201).json(decorateOrder(order, req));
});

server.patch("/orders/:id", (req, res) => {
  const id = Number(req.params.id);
  const current = db().get("orders").find({ id }).value();
  if (!current) return res.status(404).json({ message: "Ordem não encontrada" });

  const body = req.body || {};
  if (body.status !== undefined) {
    return res.status(400).json({
      status: 400,
      code: "VALIDATION_ERROR",
      message: "Request validation failed",
      errors: [{ field: "status", message: "use POST /orders/{id}/transitions" }],
    });
  }
  const appliances = body.appliances
    ? body.appliances.map((item, index) => toAppliance(item, item.id ?? index + 1))
    : current.appliances;
  const parts = body.parts ? expandParts(body.parts) : current.parts;
  const money = totals(appliances, parts, body.discount ?? current.discount);
  const updated = {
    ...current,
    appliances,
    parts,
    ...money,
    customerDescription: body.customerDescription ?? current.customerDescription,
    technicalDescription: body.technicalDescription ?? current.technicalDescription,
    updatedAt: new Date().toISOString(),
  };

  db().get("orders").find({ id }).assign(updated).write();
  if (body.parts) replaceDemands(id, body.parts);
  return res.json(decorateOrder(updated, req));
});

const INSIGHTS_STATES = ["READY", "STALE", "AWAITING_DATA", "GENERATING", "FAILED"];
const GENERATION_MS = Number(process.env.MOCK_INSIGHTS_GENERATION_MS || 10000);
let insightsState = INSIGHTS_STATES.includes(process.env.MOCK_INSIGHTS_STATE)
  ? process.env.MOCK_INSIGHTS_STATE
  : "READY";
let insightsGeneratedAt = new Date().toISOString();
let nextJobId = 1;
const busyConversations = new Set();

const insightsContent = {
  insights: [
    {
      id: "cand-1",
      type: "TENDENCIA_ALTA",
      text: "Air fryers subiram 6 posições no ranking de vendas do mês.",
      category: "MLB-AIRFRYER",
      categoryName: "Air Fryers",
      evidence: { view: "ranking", fields: { positionDelta: 6 } },
      confidence: "ALTA",
      repairRelation: "Equipamentos populares geram manutenção após a garantia.",
      suggestedAction: "Reforce o estoque de resistências e ventoinhas.",
    },
    {
      id: "cand-2",
      type: "ALERTA_PRECO",
      text: "Micro-ondas tiveram alta de 18% no preço mediano.",
      category: "MLB-MICRO",
      categoryName: "Micro-ondas",
      evidence: { view: "prices", fields: { variation: 0.18 } },
      confidence: "MEDIA",
      repairRelation: "Preços altos favorecem o conserto em vez da troca.",
      suggestedAction: "Divulgue o serviço de conserto de micro-ondas.",
    },
    {
      id: "cand-3",
      type: "OPORTUNIDADE_REPARO",
      text: "Lava-louças aparecem entre os mais vendidos e não são atendidos pela oficina.",
      category: "MLB-LAVALOUCA",
      categoryName: "Lava-louças",
      evidence: { view: "coverage", fields: {} },
      confidence: "BAIXA",
      repairRelation: null,
      suggestedAction: null,
    },
  ],
  risingProducts: [
    {
      name: "Air Fryer Mondial 4L",
      brand: "Mondial",
      model: "AF-30",
      category: "Air Fryers",
      rank: 1,
      positionDelta: 6,
      score: 0.92,
      medianPrice: 349.9,
      validPriceCount: 14,
      confidence: "ALTA",
      servedByClient: true,
    },
    {
      name: "Cafeteira Arno Gran Perfetta",
      brand: "Arno",
      model: null,
      category: "Cafeteiras",
      rank: 2,
      positionDelta: 3,
      score: 0.71,
      medianPrice: null,
      validPriceCount: 1,
      confidence: "BAIXA",
      servedByClient: false,
    },
  ],
  limitations: ["Poucos preços válidos para cafeteiras.", "Ranking considera apenas o Mercado Livre."],
};

function insightsPayload() {
  const base = {
    state: insightsState,
    requestedBucketKey: "2026-10",
    requestedMonth: "outubro de 2026",
    snapshotPublishedAt: null,
    availableBucketKey: null,
    availableMonth: null,
    comparisonBucketKey: null,
    generatedAt: null,
    failureReason: null,
    matchCoverage: { exact: 0, brandCategory: 0, category: 0, none: 0 },
    insights: [],
    risingProducts: [],
    limitations: [],
  };
  if (insightsState === "AWAITING_DATA") return base;
  const available = insightsState === "READY" ? "2026-10" : "2026-09";
  return {
    ...base,
    snapshotPublishedAt: "2026-10-01T03:00:00Z",
    availableBucketKey: available,
    availableMonth: available === "2026-10" ? "outubro de 2026" : "setembro de 2026",
    comparisonBucketKey: "2026-08",
    generatedAt: insightsGeneratedAt,
    failureReason: insightsState === "FAILED" ? "TIMEOUT" : null,
    matchCoverage: { exact: 12, brandCategory: 5, category: 3, none: 2 },
    ...insightsContent,
  };
}

server.get("/insights", (_req, res) => res.json(insightsPayload()));

server.post("/market/insights/jobs", (_req, res) => {
  if (insightsState === "AWAITING_DATA") {
    return res.status(409).json({ status: 409, code: "AWAITING_DATA", message: "No snapshot published yet" });
  }
  insightsState = "GENERATING";
  const job = {
    jobId: nextJobId++,
    snapshotId: 1,
    bucketKey: "2026-10",
    status: "PENDING",
    attemptCount: 0,
    nextRunAt: new Date().toISOString(),
    lastError: null,
  };
  setTimeout(() => {
    insightsState = "READY";
    insightsGeneratedAt = new Date().toISOString();
  }, GENERATION_MS);
  return res.status(202).json(job);
});

function sendEvent(res, name, payload) {
  res.write(`event: ${name}\ndata: ${JSON.stringify(payload)}\n\n`);
}

function mockReply(content) {
  const text = String(content || "");
  if (/erro/i.test(text)) return { kind: "error" };
  if (/parcial/i.test(text)) return { kind: "partial", answer: "Esta resposta foi cortada antes do fim" };
  return {
    kind: "done",
    answer: `Olá! Sou a **Ana** (modo mock). Você perguntou: _${text}_.\n\nHoje há ${
      (db().get("orders").value() ?? []).length
    } ordens de serviço cadastradas.`,
  };
}

const CONVERSATION_ID = /^[A-Za-z0-9_-]{1,64}$/;
const conversations = new Map();
let chatMessageSeq = 5000;

function titleFrom(text) {
  const line =
    String(text || "")
      .split(/\r?\n/)
      .map((item) => item.replace(/\s+/g, " ").trim())
      .find(Boolean) || "";
  if (!line) return "Nova conversa";
  if (line.length <= 60) return line;
  const slice = line.slice(0, 60);
  const space = slice.lastIndexOf(" ");
  return `${(space >= 20 ? slice.slice(0, space) : slice).trimEnd()}…`;
}

function previewFrom(text) {
  const clean = String(text || "")
    .replace(/\s+/g, " ")
    .trim();
  return clean.length > 160 ? `${clean.slice(0, 159)}…` : clean;
}

function ensureConversation(conversationId, firstText, at = new Date()) {
  let conversation = conversations.get(conversationId);
  if (!conversation) {
    conversation = {
      conversationId,
      title: titleFrom(firstText),
      createdAt: at.toISOString(),
      lastMessageAt: at.toISOString(),
      messages: [],
      deleted: false,
    };
    conversations.set(conversationId, conversation);
  }
  return conversation;
}

function addChatMessage(conversation, role, content, state = "completed", reason = null, at = new Date()) {
  chatMessageSeq += 1;
  const message = { id: chatMessageSeq, role, content, state, reason, createdAt: at.toISOString() };
  conversation.messages.push(message);
  conversation.lastMessageAt = message.createdAt;
  return message;
}

function summaryOf(conversation) {
  const last = conversation.messages[conversation.messages.length - 1];
  return {
    conversationId: conversation.conversationId,
    title: conversation.title,
    preview: previewFrom(last?.content),
    messageCount: conversation.messages.length,
    lastMessageAt: conversation.lastMessageAt,
    createdAt: conversation.createdAt,
  };
}

function seedConversations() {
  const day = 24 * 60 * 60 * 1000;
  const seeds = [
    {
      id: "app-seed-hoje",
      ago: 2 * 60 * 60 * 1000,
      q: "Quais ordens estão pendentes?",
      a: "Você tem **3 ordens pendentes**: #12, #15 e #18.",
    },
    {
      id: "app-seed-ontem",
      ago: day + 3600 * 1000,
      q: "Quanto faturei nos últimos 30 dias?",
      a: "Nos últimos 30 dias o faturamento foi de **R$ 8.420,00**.",
    },
    {
      id: "app-seed-semana",
      ago: 5 * day,
      q: "Qual peça mais usei este mês?",
      a: "A peça mais usada foi o **Capacitor 45uF** (6 unidades).",
    },
  ];
  seeds.forEach((seed) => {
    const start = new Date(Date.now() - seed.ago);
    const conversation = ensureConversation(seed.id, seed.q, start);
    for (let index = 0; index < 30; index += 1) {
      const at = new Date(start.getTime() + index * 60 * 1000);
      addChatMessage(
        conversation,
        index % 2 === 0 ? "user" : "assistant",
        index === 0 ? seed.q : index === 1 ? seed.a : `Mensagem ${index + 1} do histórico.`,
        "completed",
        null,
        at,
      );
    }
  });
}
seedConversations();

function encodeCursor(value) {
  return Buffer.from(String(value)).toString("base64url");
}

function decodeCursor(value) {
  try {
    return Buffer.from(String(value), "base64url").toString("utf8");
  } catch {
    return null;
  }
}

function liveConversation(req, res) {
  const conversation = conversations.get(req.params.id);
  if (!CONVERSATION_ID.test(req.params.id) || !conversation || conversation.deleted) {
    res.status(404).json({ status: 404, code: "CONVERSATION_NOT_FOUND", message: "Conversation not found" });
    return null;
  }
  return conversation;
}

server.get("/chats/conversations", (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 20, 1), 50);
  const list = [...conversations.values()]
    .filter((item) => !item.deleted)
    .sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt));
  const offset = req.query.cursor ? Number(decodeCursor(req.query.cursor)) || 0 : 0;
  const page = list.slice(offset, offset + limit);
  res.set("Cache-Control", "no-store, private");
  res.json({
    items: page.map(summaryOf),
    nextCursor: offset + limit < list.length ? encodeCursor(offset + limit) : null,
  });
});

server.get("/chats/conversations/:id", (req, res) => {
  const conversation = liveConversation(req, res);
  if (conversation) res.json(summaryOf(conversation));
});

server.get("/chats/conversations/:id/messages", (req, res) => {
  const conversation = liveConversation(req, res);
  if (!conversation) return undefined;
  const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 50);
  const total = conversation.messages.length;
  const before = req.query.cursor ? Number(decodeCursor(req.query.cursor)) : total;
  if (req.query.cursor && !Number.isFinite(before)) {
    return res.status(400).json({ status: 400, code: "VALIDATION_ERROR", message: "Invalid cursor" });
  }
  const start = Math.max(before - limit, 0);
  const etag = `"${conversation.conversationId}-${total}-${req.query.cursor || "latest"}-${limit}"`;
  res.set({ ETag: etag, "Cache-Control": "no-cache, private" });
  if (req.headers["if-none-match"] === etag) return res.status(304).end();
  return res.json({
    conversationId: conversation.conversationId,
    items: conversation.messages.slice(start, before),
    nextCursor: start > 0 ? encodeCursor(start) : null,
  });
});

server.patch("/chats/conversations/:id", (req, res) => {
  const conversation = liveConversation(req, res);
  if (!conversation) return undefined;
  const title = String(req.body?.title || "")
    .replace(/\s+/g, " ")
    .trim();
  if (!title || title.length > 120) {
    return res.status(400).json({
      status: 400,
      code: "VALIDATION_ERROR",
      message: "Request validation failed",
      errors: [{ field: "title", message: "O título deve ter entre 1 e 120 caracteres" }],
    });
  }
  conversation.title = title;
  return res.json(summaryOf(conversation));
});

server.delete("/chats/conversations/:id", (req, res) => {
  const conversation = conversations.get(req.params.id);
  if (conversation) conversation.deleted = true;
  res.status(204).end();
});

server.post("/chats/messages/stream", (req, res) => {
  const content = String(req.body?.content || "").trim();
  const conversationId = req.body?.conversationId || "default";
  if (!content || !CONVERSATION_ID.test(conversationId)) {
    return res.status(400).json({ status: 400, message: "Conteúdo ou conversationId inválido" });
  }
  if (conversations.get(conversationId)?.deleted) {
    return res.status(404).json({ status: 404, code: "CONVERSATION_NOT_FOUND", message: "Conversation not found" });
  }
  if (busyConversations.has(conversationId)) {
    return res.status(409).json({ status: 409, code: "CHAT_CONVERSATION_BUSY", message: "Conversation busy" });
  }
  const conversation = ensureConversation(conversationId, content);
  const userMessage = addChatMessage(conversation, "user", content);

  busyConversations.add(conversationId);
  res.status(200).set({
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders?.();

  const reply = mockReply(content);
  const words = (reply.answer || "").split(/(\s+)/).filter(Boolean);
  const timers = [];
  let closed = false;
  const finish = () => {
    if (closed) return;
    closed = true;
    timers.forEach(clearTimeout);
    busyConversations.delete(conversationId);
    res.end();
  };
  res.on("close", finish);

  sendEvent(res, "start", { conversationId, userMessageId: userMessage.id });
  sendEvent(res, "status", { phase: "generating" });
  res.write(": keepalive\n\n");

  words.forEach((word, index) => {
    timers.push(setTimeout(() => !closed && sendEvent(res, "delta", { content: word }), 40 * (index + 1)));
  });

  timers.push(
    setTimeout(
      () => {
        if (closed) return;
        if (reply.kind === "error") {
          sendEvent(res, "error", {
            state: "failed",
            code: "CHAT_TIMEOUT",
            message: "A Ana demorou demais",
            retryable: true,
          });
        } else if (reply.kind === "partial") {
          const stored = addChatMessage(conversation, "assistant", reply.answer, "partial", "max_tokens");
          sendEvent(res, "partial", {
            state: "partial",
            content: reply.answer,
            reason: "max_tokens",
            retryable: true,
            messageId: stored.id,
          });
        } else {
          const stored = addChatMessage(conversation, "assistant", reply.answer);
          sendEvent(res, "done", { state: "completed", content: reply.answer, messageId: stored.id });
        }
        finish();
      },
      40 * (words.length + 2),
    ),
  );
  return undefined;
});

server.post("/chats/messages", (req, res) => {
  const conversationId = req.body?.conversationId || "mock-conversation";
  const reply = mockReply(req.body?.content);
  if (reply.kind === "error") {
    return res.status(503).json({ status: 503, code: "CHAT_UNAVAILABLE", message: "Ana indisponível" });
  }
  return res.json({
    conversationId,
    content: reply.answer,
    state: reply.kind === "partial" ? "partial" : "completed",
    reason: reply.kind === "partial" ? "max_tokens" : null,
  });
});

const suggestions = [
  "Quais ordens estão pendentes?",
  "Qual peça mais usei este mês?",
  "Quanto faturei nos últimos 30 dias?",
  "Quais clientes são recorrentes?",
];

server.get("/chats/suggestions", (_req, res) => res.json({ suggestions: suggestions.slice(0, 3) }));
server.post("/chats/suggestions", (_req, res) => {
  const shuffled = [...suggestions].sort(() => Math.random() - 0.5);
  res.json({ suggestions: shuffled.slice(0, 3) });
});

server.post("/transcriptions", (req, res) => {
  const contentType = String(req.headers["content-type"] || "");
  if (!contentType.startsWith("multipart/form-data")) {
    return res.status(400).json({ status: 400, code: "TRANSCRIPTION_INVALID", message: "Audio file is required" });
  }
  let size = 0;
  let head = "";
  req.on("data", (chunk) => {
    size += chunk.length;
    if (head.length < 2048) head += chunk.toString("latin1");
  });
  req.on("end", () => {
    const declared = /name="audio"[\s\S]*?content-type:\s*([^\r\n]+)/i.exec(head)?.[1]?.trim().toLowerCase();
    if (!/name="audio"/.test(head) || size < 256) {
      return res.status(400).json({ status: 400, code: "TRANSCRIPTION_INVALID", message: "Audio file is empty" });
    }
    if (declared && !["audio/mp4", "audio/m4a", "audio/x-m4a", "audio/aac", "video/mp4"].includes(declared)) {
      return res.status(400).json({
        status: 400,
        code: "TRANSCRIPTION_INVALID",
        message: `Declared type ${declared} does not match the audio content (m4a)`,
      });
    }
    return res.json({ text: "Cliente relata que o aparelho parou de funcionar após uma queda de energia." });
  });
  return undefined;
});

function periodStart(period) {
  const days = { SEVEN_DAYS: 7, THIRTY_DAYS: 30, NINETY_DAYS: 90, YEAR: 365 }[period];
  if (!days) return null;
  const date = new Date();
  date.setDate(date.getDate() - days);
  return date.toISOString().slice(0, 10);
}

function ordersInPeriod(period) {
  const start = periodStart(period);
  return (db().get("orders").value() ?? []).filter((order) => !start || String(order.receivedAt || "") >= start);
}

server.get("/dashboard/metrics", (req, res) => {
  const value = ordersInPeriod(req.query.period).reduce((sum, order) => sum + (Number(order.totalValue) || 0), 0);
  res.json({ value });
});

server.get("/dashboard/ongoing-orders", (req, res) => {
  const value = ordersInPeriod(req.query.period).filter((order) =>
    ["PENDING", "IN_ANALYSIS"].includes(order.status),
  ).length;
  res.json({ value });
});

server.get("/dashboard/average-order-price", (req, res) => {
  const orders = ordersInPeriod(req.query.period);
  const total = orders.reduce((sum, order) => sum + (Number(order.totalValue) || 0), 0);
  res.json({ value: orders.length ? total / orders.length : 0 });
});

server.get("/dashboard/average-repair-time", (_req, res) => res.json({ value: 52.5 }));

server.get("/dashboard/charts/top-appliances", (req, res) => {
  const counts = new Map();
  ordersInPeriod(req.query.period).forEach((order) => {
    (order.appliances ?? []).forEach((item) => {
      const key = `${item.type}|${item.brand}`;
      counts.set(key, (counts.get(key) || 0) + 1);
    });
  });
  const appliances = [...counts.entries()]
    .map(([key, count]) => {
      const [type, brand] = key.split("|");
      return { type, brand, count };
    })
    .sort((a, b) => b.count - a.count);
  res.json({ appliances });
});

server.post("/components", (req, res) => {
  const body = req.body || {};
  const component = {
    id: nextId("components"),
    item: body.item || "",
    description: body.description || "",
    brand: body.brand || "",
    price: Number(body.price) || 0,
    quantity: Number(body.quantity) || 0,
    supplier: body.supplier || "",
    category: body.category || "",
  };
  db().get("components").push(component).write();
  return res.status(201).json(component);
});

server.put("/components/:id", (req, res) => {
  const id = Number(req.params.id);
  const current = findComponent(id);
  if (!current) return res.status(404).json({ status: 404, message: "Componente não encontrado" });
  const body = req.body || {};
  const updated = {
    ...current,
    item: body.item ?? current.item,
    description: body.description ?? current.description,
    brand: body.brand ?? current.brand,
    price: body.price != null ? Number(body.price) : current.price,
    supplier: body.supplier ?? current.supplier,
    category: body.category ?? current.category,
  };
  db().get("components").find({ id }).assign(updated).write();
  return res.json(updated);
});

const STOCK_IMPORT_PROCESSING_MS = Number(process.env.MOCK_STOCK_IMPORT_MS || 4000);
const stockImports = new Map();
let stockImportSeq = 100;
let stockImportItemSeq = 1000;

function candidate(componentId, score) {
  const component = findComponent(componentId);
  if (!component) return null;
  return {
    componentId: component.id,
    name: component.item,
    brand: component.brand || null,
    currentQuantity: component.quantity ?? 0,
    price: component.price ?? null,
    score,
  };
}

function importItem(lineNumber, fields, match) {
  stockImportItemSeq += 1;
  const candidates = (match.candidates || []).map(([id, score]) => candidate(id, score)).filter(Boolean);
  const total = fields.unitPrice != null ? Math.round(fields.quantity * fields.unitPrice * 100) / 100 : null;
  return {
    id: stockImportItemSeq,
    lineNumber,
    supplierCode: fields.supplierCode || null,
    description: fields.description,
    quantity: fields.quantity,
    unit: fields.unit,
    unitPrice: fields.unitPrice,
    total: fields.total ?? total,
    confidence: fields.confidence ?? 0.95,
    warnings: fields.warnings || [],
    match: {
      type: match.type,
      componentId: match.componentId ?? null,
      confidence: match.confidence ?? 0,
      candidates,
    },
    action: match.componentId ? "ADD_TO_EXISTING" : "CREATE_NEW",
    componentId: match.componentId ?? null,
    updatePrice: false,
    newComponent: null,
    result: null,
  };
}

function extractedItems() {
  return [
    importItem(
      1,
      {
        supplierCode: "EMB-FF85",
        description: "COMPRESSOR EMBRACO FF8.5HBK 1/4HP 127V",
        quantity: 2,
        unit: "UN",
        unitPrice: 398.9,
      },
      { type: "ALIAS", componentId: 10, confidence: 1, candidates: [[10, 1]] },
    ),
    importItem(
      2,
      {
        supplierCode: "R134-750",
        description: "GAS REFRIG R134A LATA 750G",
        quantity: 10,
        unit: "UN",
        unitPrice: 89.5,
      },
      { type: "FUZZY", componentId: 12, confidence: 0.91, candidates: [[12, 0.91]] },
    ),
    importItem(
      3,
      {
        supplierCode: "FS-15",
        description: "FILTRO SEC. 15G SOLD.",
        quantity: 6,
        unit: "PC",
        unitPrice: 34.9,
        confidence: 0.62,
        warnings: ["LOW_CONFIDENCE"],
      },
      {
        type: "FUZZY",
        componentId: null,
        confidence: 0.68,
        candidates: [
          [13, 0.68],
          [10, 0.21],
        ],
      },
    ),
    importItem(
      4,
      {
        supplierCode: "TC-14",
        description: "TUBO COBRE 1/4 FLEXIVEL",
        quantity: 2.5,
        unit: "M",
        unitPrice: 42,
        warnings: ["NON_INTEGER_QUANTITY"],
      },
      { type: "NONE", componentId: null, confidence: 0, candidates: [] },
    ),
    importItem(
      5,
      { supplierCode: "RC-TSV", description: "TERMOSTATO RC TSV0001-01", quantity: 3, unit: "UN", unitPrice: 57.8 },
      { type: "NONE", componentId: null, confidence: 0, candidates: [] },
    ),
  ];
}

function itemsSum(items) {
  return Math.round(items.reduce((sum, item) => sum + (Number(item.total) || 0), 0) * 100) / 100;
}

function processingStage(entry) {
  const progress = (Date.now() - entry.startedAt) / STOCK_IMPORT_PROCESSING_MS;
  if (progress < 0.15) return "RECEIVED";
  return progress < 0.7 ? "EXTRACTING" : "MATCHING";
}

function refreshStockImport(entry) {
  if (entry.status !== "PROCESSING") {
    entry.stage = null;
    return entry;
  }
  if (Date.now() - entry.startedAt < STOCK_IMPORT_PROCESSING_MS) {
    entry.stage = processingStage(entry);
    return entry;
  }
  entry.stage = null;
  if (entry.shouldFail) {
    entry.status = "FAILED";
    entry.failureReason = "UNREADABLE";
    entry.failureMessage = "Imagem sem nitidez suficiente.";
    entry.shouldFail = false;
  } else {
    entry.status = "READY";
    entry.items = extractedItems();
    entry.itemsTotal = itemsSum(entry.items);
    entry.supplier = { name: "FrioSul Distribuidora", cnpj: "12345678000190" };
    entry.invoice = {
      number: "004512",
      series: "1",
      issuedAt: `${new Date().toISOString().slice(0, 10)}T00:00:00-03:00`,
      accessKey: "35261112345678000190550010000045121000045120",
      total: entry.itemsTotal,
    };
  }
  entry.updatedAt = new Date().toISOString();
  return entry;
}

function publicStockImport(entry) {
  const { startedAt, shouldFail, ...dto } = refreshStockImport(entry);
  return dto;
}

function stockImportOr404(req, res) {
  const entry = stockImports.get(Number(req.params.id));
  if (!entry || entry.status === "CANCELED") {
    res.status(404).json({ status: 404, code: "STOCK_IMPORT_NOT_FOUND", message: "Importação não encontrada" });
    return null;
  }
  return entry;
}

function invalidState(res, message) {
  return res.status(409).json({ status: 409, code: "STOCK_IMPORT_INVALID_STATE", message });
}

server.post("/stock-imports/uploads", (req, res) => createUploadTicket(req, res, "STOCK_IMPORTS"));

server.post("/stock-imports", (req, res) => {
  const upload = takeUpload(res, req.body?.uploadId, "STOCK_IMPORTS");
  if (!upload) return undefined;
  if (upload.importId) return res.status(202).json(publicStockImport(stockImports.get(upload.importId)));
  const { fileName } = upload;
  const declared = upload.contentType;
  const sourceType = declared.includes("pdf") ? "PDF" : declared.includes("xml") ? "NFE_XML" : "IMAGE";
  stockImportSeq += 1;
  const now = new Date().toISOString();
  const entry = {
    id: stockImportSeq,
    status: "PROCESSING",
    stage: "RECEIVED",
    sourceType,
    fileName,
    failureReason: null,
    failureMessage: null,
    supplier: { name: null, cnpj: null },
    invoice: { number: null, series: null, issuedAt: null, accessKey: null, total: null },
    itemsTotal: null,
    warnings: [],
    duplicateOfImportId: null,
    items: [],
    createdAt: now,
    updatedAt: now,
    confirmedAt: null,
    startedAt: Date.now(),
    shouldFail: /fail/i.test(fileName || ""),
  };
  const confirmedBefore = [...stockImports.values()].find((other) => other.status === "CONFIRMED");
  if (confirmedBefore) {
    entry.warnings = ["POSSIBLE_DUPLICATE"];
    entry.duplicateOfImportId = confirmedBefore.id;
  }
  stockImports.set(entry.id, entry);
  upload.status = "COMPLETED";
  upload.importId = entry.id;
  return res.status(202).json(publicStockImport(entry));
});

server.get("/stock-imports", (req, res) => {
  const status = req.query.status;
  const limit = Math.min(Number(req.query.limit) || 20, 50);
  const list = [...stockImports.values()]
    .map(refreshStockImport)
    .filter((entry) => entry.status !== "CANCELED" && (!status || entry.status === status))
    .sort((a, b) => b.id - a.id)
    .slice(0, limit)
    .map((entry) => ({
      id: entry.id,
      status: entry.status,
      stage: entry.stage ?? null,
      sourceType: entry.sourceType,
      supplierName: entry.supplier.name,
      invoiceNumber: entry.invoice.number,
      issuedAt: entry.invoice.issuedAt,
      total: entry.invoice.total,
      itemCount: entry.items.length,
      createdAt: entry.createdAt,
    }));
  res.json(list);
});

server.get("/stock-imports/:id", (req, res) => {
  const entry = stockImportOr404(req, res);
  if (entry) res.json(publicStockImport(entry));
});

function validateReviewedItems(items) {
  const errors = [];
  if (!items.some((item) => item.action !== "IGNORE")) {
    errors.push({ field: "items", message: "Inclua pelo menos um item" });
  }
  items.forEach((item, index) => {
    if (item.action === "IGNORE") return;
    if (!String(item.description || "").trim())
      errors.push({ field: `items[${index}].description`, message: "Descrição obrigatória" });
    if (!(Number(item.quantity) > 0) || !Number.isInteger(Number(item.quantity))) {
      errors.push({
        field: `items[${index}].quantity`,
        message: "Quantidade deve ser um número inteiro maior que zero",
      });
    }
    if (item.action === "ADD_TO_EXISTING" && item.componentId == null) {
      errors.push({ field: `items[${index}].componentId`, message: "Escolha o produto do estoque" });
    }
  });
  return errors;
}

function applyReview(entry, body) {
  const keepNonNull = (current, next) =>
    Object.fromEntries(Object.entries({ ...current, ...(next || {}) }).map(([k, v]) => [k, v ?? current[k] ?? null]));
  entry.supplier = keepNonNull(entry.supplier, body.supplier);
  entry.invoice = keepNonNull(entry.invoice, body.invoice);
  let nextLine = entry.items.reduce((max, item) => Math.max(max, item.lineNumber), 0);
  const previous = new Map(entry.items.map((item) => [item.id, item]));
  const reviewed = (body.items || []).map((item) => {
    const base = item.id != null ? previous.get(item.id) : null;
    stockImportItemSeq += base ? 0 : 1;
    nextLine += base ? 0 : 1;
    const unitPrice = item.unitPrice == null ? null : Number(item.unitPrice);
    return {
      ...(base || {
        id: stockImportItemSeq,
        lineNumber: nextLine,
        supplierCode: null,
        confidence: 1,
        warnings: [],
        match: { type: "NONE", componentId: null, confidence: 0, candidates: [] },
        result: null,
      }),
      description: item.description,
      quantity: Number(item.quantity),
      unit: item.unit ?? null,
      unitPrice,
      total: unitPrice != null ? Math.round(Number(item.quantity) * unitPrice * 100) / 100 : null,
      action: item.action,
      componentId: item.action === "ADD_TO_EXISTING" ? (item.componentId ?? null) : null,
      updatePrice: item.action === "ADD_TO_EXISTING" ? Boolean(item.updatePrice) : false,
      newComponent: item.action === "CREATE_NEW" ? (item.newComponent ?? null) : null,
    };
  });
  const sentIds = new Set(reviewed.map((item) => item.id));
  const omitted = entry.items
    .filter((item) => !sentIds.has(item.id))
    .map((item) => ({ ...item, action: "IGNORE", componentId: null, updatePrice: false, newComponent: null }));
  entry.items = [...reviewed, ...omitted].sort((a, b) => a.lineNumber - b.lineNumber);
  entry.itemsTotal = itemsSum(entry.items.filter((item) => item.action !== "IGNORE"));
  entry.updatedAt = new Date().toISOString();
}

server.put("/stock-imports/:id", (req, res) => {
  const entry = stockImportOr404(req, res);
  if (!entry) return undefined;
  refreshStockImport(entry);
  if (entry.status !== "READY") return invalidState(res, "Importação não está pronta para revisão");
  applyReview(entry, req.body || {});
  return res.json(publicStockImport(entry));
});

server.post("/stock-imports/:id/confirm", (req, res) => {
  const entry = stockImportOr404(req, res);
  if (!entry) return undefined;
  refreshStockImport(entry);
  if (entry.status !== "READY") return invalidState(res, "Importação já confirmada ou indisponível");
  const body = req.body || {};
  const errors = validateReviewedItems(body.items || []);
  if (errors.length) {
    return res.status(400).json({ status: 400, code: "VALIDATION_ERROR", message: "Dados inválidos", errors });
  }
  const missing = (body.items || []).find(
    (item) => item.action === "ADD_TO_EXISTING" && !findComponent(item.componentId),
  );
  if (missing) {
    return res.status(422).json({ status: 422, code: "COMPONENT_NOT_FOUND", message: "Componente não encontrado" });
  }
  applyReview(entry, body);
  entry.items = entry.items.map((item) => {
    if (item.action === "IGNORE") return item;
    if (item.action === "ADD_TO_EXISTING") {
      const component = findComponent(item.componentId);
      const previousQuantity = component.quantity ?? 0;
      const newQuantity = previousQuantity + item.quantity;
      const patch = {
        quantity: newQuantity,
        ...(item.updatePrice && item.unitPrice != null ? { price: item.unitPrice } : {}),
      };
      db().get("components").find({ id: component.id }).assign(patch).write();
      return { ...item, result: { componentId: component.id, created: false, previousQuantity, newQuantity } };
    }
    const created = {
      id: nextId("components"),
      item: item.newComponent?.name || item.description,
      description: item.newComponent?.description || item.description,
      brand: item.newComponent?.brand || "",
      price: item.unitPrice ?? 0,
      quantity: item.quantity,
      supplier: entry.supplier.name || "",
      category: item.newComponent?.category || "",
    };
    db().get("components").push(created).write();
    return {
      ...item,
      result: { componentId: created.id, created: true, previousQuantity: 0, newQuantity: item.quantity },
    };
  });
  entry.status = "CONFIRMED";
  entry.confirmedAt = new Date().toISOString();
  entry.updatedAt = entry.confirmedAt;
  return res.json(publicStockImport(entry));
});

server.post("/stock-imports/:id/retry", (req, res) => {
  const entry = stockImportOr404(req, res);
  if (!entry) return undefined;
  if (entry.status !== "FAILED") return invalidState(res, "Só é possível tentar de novo uma importação com falha");
  Object.assign(entry, {
    status: "PROCESSING",
    stage: "RECEIVED",
    failureReason: null,
    failureMessage: null,
    startedAt: Date.now(),
  });
  return res.status(202).json(publicStockImport(entry));
});

server.delete("/stock-imports/:id", (req, res) => {
  const entry = stockImports.get(Number(req.params.id));
  if (!entry)
    return res.status(404).json({ status: 404, code: "STOCK_IMPORT_NOT_FOUND", message: "Importação não encontrada" });
  if (entry.status === "CONFIRMED") return invalidState(res, "Importação já confirmada");
  entry.status = "CANCELED";
  return res.status(204).end();
});

server.use(router);

migrateOrderStatuses();

server.listen(PORT, "0.0.0.0", () => {
  console.log(`JSON Server em http://localhost:${PORT}/v1/api`);
  console.log("Login mock: admin@pelluci.com / 123456");
  console.log(`Insights mock: estado ${insightsState} (MOCK_INSIGHTS_STATE=${INSIGHTS_STATES.join("|")})`);
});
