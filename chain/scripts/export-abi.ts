/**
 * Writes the contract's ABI (the list of its functions, events and errors) to
 * abi/BaoFish.json. The client and the server need this file to talk to the
 * contract. `hardhat run` compiles first, so the ABI always matches the source.
 *
 *   npm run export-abi
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { artifacts, config } from "hardhat";

const artifact = await artifacts.readArtifact("BaoFish");

const outFile = path.join(config.paths.root, "abi", "BaoFish.json");
mkdirSync(path.dirname(outFile), { recursive: true });
writeFileSync(outFile, `${JSON.stringify(artifact.abi, null, 2)}\n`);

const count = (type: string) => artifact.abi.filter((entry) => entry.type === type).length;
console.log(
  `Wrote abi/BaoFish.json: ${count("function")} functions, ${count("event")} events, ${count("error")} errors.`,
);
