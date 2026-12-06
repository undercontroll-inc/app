import { fetch } from "expo/fetch";
import { apiClient, authorizedFetch, setHttpFailureReporter } from "../../providers/api";
import { getUserData, getToken } from "../../utils/auth";
import { reportHttpFailure, reportRenderFailure, screenTemplate } from "../TicketService";

jest.mock("expo/fetch", () => ({ fetch: jest.fn() }));
jest.mock("../../utils/auth");
jest.mock("expo-device", () => ({ modelName: "Test device" }));
jest.mock("expo", () => ({ uuid: { v4: () => "some-uuid" } }));

const dev = global.__DEV__;
let post;
beforeEach(() => {
  global.__DEV__ = false;
  getUserData.mockReturnValue({ id: 7 });
  getToken.mockReturnValue("private-token");
  post = jest.spyOn(apiClient, "post").mockResolvedValue({ data: { id: "receipt" } });
  setHttpFailureReporter((failure) => reportHttpFailure(failure, "/orders/[id]"));
});
afterEach(() => {
  post.mockRestore();
  setHttpFailureReporter(null);
  global.__DEV__ = dev;
});

test("Axios preserves failures and sends one sanitized report across retries", async () => {
  const adapter = async (config) => {
    const error = Object.assign(new Error("client@example.com"), { config, response: { status: 503 } });
    error.stack = "Error: client@example.com\n    at load (https://private.example/secret.js:4:5)";
    throw error;
  };
  for (let i = 0; i < 2; i++)
    await expect(apiClient.get("/orders/999?token=secret", { adapter })).rejects.toThrow("client@example.com");
  expect(post).toHaveBeenCalledTimes(1);
  expect(post.mock.calls[0][1]).toMatchObject({
    content: "HTTP 503 · GET /orders/:id",
    stackTrace: "load 4:5",
    screenOpened: "/orders/[id]",
    origin: "AUTOMATIC",
  });
});

test("authorizedFetch returns original response and excludes auth, ticket and expected failures", async () => {
  for (const [path, status] of [
    ["/tickets", 500],
    ["/auth/refresh", 502],
    ["/users", 403],
    ["/users", 422],
    ["/users", 429],
    ["/users/8", 500],
  ]) {
    const response = { status };
    fetch.mockResolvedValueOnce(response);
    expect(await authorizedFetch(path)).toBe(response);
  }
  fetch.mockRejectedValueOnce(new TypeError("Network error"));
  await expect(authorizedFetch("/orders")).rejects.toThrow("Network error");
  expect(post).toHaveBeenCalledTimes(1);
  expect(post.mock.calls[0][1].content).toBe("HTTP 500 · GET /users/:id");
});

test("render failures use component frames, without exception text or concrete routes", () => {
  const screen = screenTemplate("(tabs)/stock/secret");
  reportRenderFailure(new Error("private-data"), "\n    at Review (/private/secret.js:2:3)", screen);
  const report = post.mock.calls[0][1];
  expect(report.screenOpened).toBe("/stock/:id");
  expect(report.stackTrace).toContain("Review 2:3");
  expect(JSON.stringify(report)).not.toMatch(/private-data|secret/);
});

test("groups occurrences for five minutes per user and rejects reports from stale sessions", async () => {
  const failure = { userId: 7, path: "/components/42", status: 502 };
  const clock = jest.spyOn(Date, "now").mockReturnValue(1000);
  try {
    global.__DEV__ = true;
    reportHttpFailure(failure, "/stock");
    global.__DEV__ = false;
    reportHttpFailure({ ...failure, userId: 99 }, "/stock");
    expect(post).not.toHaveBeenCalled();
    reportHttpFailure(failure, "/stock");
    await new Promise(setImmediate);
    clock.mockReturnValue(300999);
    reportHttpFailure(failure, "/stock");
    expect(post).toHaveBeenCalledTimes(1);
    clock.mockReturnValue(301000);
    reportHttpFailure(failure, "/stock");
    expect(post).toHaveBeenCalledTimes(2);
  } finally {
    clock.mockRestore();
  }
});

test("sends a sanitized synthetic stack only in development", async () => {
  const { sendDevelopmentStackTrace } = require("../TicketService");
  expect(() => sendDevelopmentStackTrace("dev-id")).toThrow();
  expect(post).not.toHaveBeenCalled();
  global.__DEV__ = true;
  await sendDevelopmentStackTrace("dev-id");
  expect(post.mock.calls[0][1]).toMatchObject({
    origin: "AUTOMATIC",
    clientReportId: "dev-id",
    screenOpened: "/report-problem",
    stackTrace: expect.stringMatching(/\S/),
  });
  expect(post.mock.calls[0][1].stackTrace).not.toMatch(/[\\/]/);
});
