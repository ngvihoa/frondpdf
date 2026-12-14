import createQpdf from '../node_modules/@arshad-shah/qpdf-wasm/dist/qpdf.js';
import wasmAsset from '@arshad-shah/qpdf-wasm/qpdf.wasm?url&inline';
import type { ErrorCode } from './locale';

export type PasswordRequest = { file: File; password: string };
export type PasswordResponse = { bytes: ArrayBuffer } | { error: ErrorCode };

const inputPath = '/source.pdf';
const outputPath = '/unlocked.pdf';

self.onmessage = async ({ data }: MessageEvent<PasswordRequest>) => {
  function send(response: PasswordResponse) {
    self.postMessage(response, 'bytes' in response ? { transfer: [response.bytes] } : undefined);
  }
  try {
    const encoded = atob(wasmAsset.slice(wasmAsset.indexOf(',') + 1));
    const wasmBytes = new Uint8Array(encoded.length);
    for (let index = 0; index < encoded.length; index++) wasmBytes[index] = encoded.charCodeAt(index);
    const wasm = await WebAssembly.compile(wasmBytes);
    const input = new Uint8Array(await data.file.arrayBuffer());

    async function run(args: string[]) {
      const stdout: string[] = [];
      const stderr: string[] = [];
      const module = await createQpdf({
        thisProgram: 'qpdf',
        noInitialRun: true,
        instantiateWasm(imports, receive) {
          const instance = new WebAssembly.Instance(wasm, imports);
          receive(instance, wasm);
          return instance.exports;
        },
        print: (line) => stdout.push(line),
        printErr: (line) => stderr.push(line),
      });
      module.FS.writeFile(inputPath, input);
      let status: number;
      try {
        status = module.callMain([`--password=${data.password}`, ...args]);
      } catch (error) {
        if (!error || typeof error !== 'object' || !('status' in error) || typeof error.status !== 'number') throw error;
        status = error.status;
      }
      return { status, stdout, stderr, fs: module.FS };
    }

    const { status, stderr, stdout } = await run(['--json', '--json-key=encrypt', inputPath]);
    if (status !== 0 && status !== 3) {
      send({ error: stderr.some((line) => line === `qpdf: ${inputPath}: invalid password`) ? 'wrongPassword' : 'encrypted' });
      return;
    }
    const { encrypt } = JSON.parse(stdout.join('\n')) as {
      encrypt?: {
        encrypted: boolean;
        ownerpasswordmatched: boolean;
        userpasswordmatched: boolean;
        capabilities: Record<string, boolean>;
      };
    };
    if (!encrypt?.encrypted || (!encrypt.ownerpasswordmatched && !encrypt.userpasswordmatched)) {
      send({ error: 'encrypted' });
      return;
    }
    const required = ['accessibility', 'extract', 'modify', 'modifyannotations', 'modifyassembly', 'modifyforms', 'modifyother', 'printhigh', 'printlow'];
    if (!encrypt.ownerpasswordmatched && !required.every((key) => encrypt.capabilities[key] === true)) {
      send({ error: 'restrictedPdf' });
      return;
    }

    const unlocked = await run(['--decrypt', inputPath, outputPath]);
    if (unlocked.status !== 0 && unlocked.status !== 3) {
      send({ error: 'encrypted' });
      return;
    }
    send({ bytes: new Uint8Array(unlocked.fs.readFile(outputPath)).buffer });
  } catch {
    send({ error: 'encrypted' });
  }
};
