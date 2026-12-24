// Runs two simulated hours of healthy production in the WebAssembly engine and stores the
// state, so the browser demo starts warm at once.
import { writeFileSync } from 'node:fs';

const directory = new URL('../../build/wasm/module/', import.meta.url);
const { default: create } = await import(new URL('forge_engine.mjs', directory).href);
const session = new (await create()).Session(1);
for (let i = 0; i < 24; i += 1) {
  session.run(300);
  session.takeSamples();
}
writeFileSync(new URL('warm_state.bin', directory), session.snapshot());
