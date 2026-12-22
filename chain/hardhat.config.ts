import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

import hardhatToolboxMochaEthers from "@nomicfoundation/hardhat-toolbox-mocha-ethers";
import { configVariable, defineConfig } from "hardhat/config";

// Load chain/.env into process.env when the file exists (it is git-ignored).
// Variables that are already set in your shell win over the file.
const envFile = fileURLToPath(new URL(".env", import.meta.url));
if (existsSync(envFile)) {
  process.loadEnvFile(envFile);
}

// One compiler setup for everything. Hardhat has two "build profiles":
// `default` (used by build / test / run) and `production` (used by `verify`).
// Both get identical settings so the bytecode we deploy is the bytecode a
// block explorer can verify.
const compiler = {
  // Latest 0.8.x release. OpenZeppelin 5.x does not support Solidity 0.9 yet.
  version: "0.8.39",
  settings: {
    optimizer: { enabled: true, runs: 200 },
    // Polygon PoS and Amoy both support the Cancun EVM. Pinning it keeps the
    // bytecode independent of whatever the compiler's default happens to be.
    evmVersion: "cancun",
  },
};

export default defineConfig({
  plugins: [hardhatToolboxMochaEthers],

  solidity: {
    profiles: {
      default: compiler,
      production: compiler,
    },
  },

  networks: {
    // A node started with `npm run node` (chain id 31337, pre-funded test accounts).
    localhost: {
      type: "http",
      chainType: "l1",
      url: "http://127.0.0.1:8545",
      chainId: 31337,
    },

    // Polygon Amoy testnet. `configVariable` is lazy: the values are only read
    // when you actually use `--network amoy`, so compiling and testing work
    // without a .env file.
    amoy: {
      type: "http",
      chainType: "generic",
      url: configVariable("AMOY_RPC_URL"),
      chainId: 80002,
      accounts: [configVariable("DEPLOYER_PRIVATE_KEY")],
    },
  },
});
