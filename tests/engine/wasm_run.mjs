// One simulated hour from a cold start with a fault, in the WebAssembly engine. Prints
// what tests/engine/test_wasm.py compares with the native engine.
import { argv, stdout } from 'node:process';
import { pathToFileURL } from 'node:url';

const { default: create } = await import(pathToFileURL(argv[2]).href);
const session = new (await create()).Session(1);
session.run(600);
session.inject('hydraulic_leak', '', 0.7, 60);
session.run(3000);
const samples = session.takeSamples();
stdout.write(JSON.stringify({ view: session.view(), last: [...samples.at(-1)], count: samples.length }));
