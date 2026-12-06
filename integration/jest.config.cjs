module.exports = {
  ...require("../package.json").jest,
  rootDir: "..",
  testMatch: ["<rootDir>/integration/*.integration.js"],
  watchman: false,
  testTimeout: 30000,
};
