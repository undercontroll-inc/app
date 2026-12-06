// Jest's Expo preset supplies native modules. Axios still sends real TCP requests.
const http = require("node:http");
const { once } = require("node:events");

jest.mock("expo/fetch", () => ({ fetch: process.getBuiltinModule("vm").runInThisContext("fetch") }));

const target = new URL(process.env.CORE_INTEGRATION_URL);
const proxy = http.createServer(forward);
let fault;
let refreshAttempts = 0;

function forward(request, response) {
  const refresh = request.url.endsWith("/auth/refresh");
  if (refresh) refreshAttempts++;
  if (refresh && fault === "before") return response.destroy();
  const upstream = http.request(
    new URL(request.url, target),
    {
      method: request.method,
      headers: { ...request.headers, host: target.host },
    },
    (incoming) => {
      if (refresh && fault === "after" && incoming.statusCode === 200) {
        incoming.resume();
        incoming.once("end", () => response.destroy());
        return;
      }
      response.writeHead(incoming.statusCode, incoming.headers);
      incoming.pipe(response);
    },
  );
  upstream.on("error", () => response.destroy());
  request.pipe(upstream);
}

let auth, authService, userService, orderService, authorizedFetch;
beforeAll(async () => {
  proxy.listen(0, "127.0.0.1");
  await once(proxy, "listening");
  process.env.EXPO_PUBLIC_API_URL = "http://127.0.0.1:" + proxy.address().port + "/v1/api";
  const { defaults } = require("axios");
  defaults.adapter = "fetch";
  Object.assign(defaults.env, process.getBuiltinModule("vm").runInThisContext("({ fetch, Request, Response })"));
  ({ authService } = require("../services/AuthService"));
  ({ userService } = require("../services/UserService"));
  ({ orderService } = require("../services/OrderService"));
  ({ authorizedFetch } = require("../providers/api"));
  auth = require("../utils/auth");
});
afterAll(async () => {
  proxy.closeAllConnections();
  await new Promise((resolve) => proxy.close(resolve));
});

async function login() {
  const result = await authService.login("operator@example.test", process.env.INTEGRATION_PASSWORD);
  expect(result.success).toBe(true);
  await auth.saveTokens(result.data.accessToken, result.data.refreshToken);
  await auth.saveUserData(result.data.user);
}

test("registers the customer, creates the order and reads its stored appliance", async () => {
  await login();
  const { buildCustomerPayload } = require("../utils/customerPayload");
  const { buildCreateOrderPayload } = require("../utils/orderPayload");
  const email = "customer@example.test";
  await userService.create(
    buildCustomerPayload({
      name: "Maria",
      lastName: "Silva",
      phone: "11912345678",
      email,
      cpf: "11122233344",
      CEP: "01001000",
      address: "Rua A",
      number: "12",
      hasWhatsApp: true,
    }),
  );
  const customer = (await userService.getCustomers()).find((entry) => entry.email === email);
  expect(customer.id).toBeGreaterThan(0);
  const order = await orderService.create(
    buildCreateOrderPayload({
      client: customer,
      devices: [{ appliance: "Mixer", brand: "Demo", model: "M1", voltage: "127V", serial: "DEMO1", labor: "45" }],
      parts: [],
      receivedAt: "2026-01-10",
      deadline: "2026-01-15",
      note: "Inspection",
    }),
  );
  const stored = await orderService.getById(order.id);
  expect(stored.id).toBe(order.id);
  expect(stored.user.id).toBe(customer.id);
  expect(stored.appliances[0]).toMatchObject({ type: "Mixer", brand: "Demo" });

  const refresh = auth.getRefreshToken();
  await auth.saveTokens("expired", refresh);
  fault = "before";
  await expect(orderService.getById(order.id)).rejects.toThrow();
  expect(auth.getRefreshToken()).toBe(refresh);
  fault = null;
  const before = refreshAttempts;
  const [first, second] = await Promise.all([orderService.getById(order.id), orderService.getById(order.id)]);
  expect([first.id, second.id]).toEqual([order.id, order.id]);
  expect(refreshAttempts - before).toBe(1);
  expect(auth.getRefreshToken()).not.toBe(refresh);
});

test("lost rotation response preserves the session until the API rejects reuse", async () => {
  await login();
  const refresh = auth.getRefreshToken();
  await auth.saveTokens("expired", refresh);
  fault = "after";
  await expect(authorizedFetch("/orders")).rejects.toThrow();
  expect(auth.getRefreshToken()).toBe(refresh);
  fault = null;
  await expect(authorizedFetch("/orders")).rejects.toMatchObject({ status: 401 });
  expect(auth.getToken()).toBeNull();
});
