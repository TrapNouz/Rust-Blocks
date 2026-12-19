// Compiles the Rust engine and packs the extension: node tools/build.mjs
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const ext = path.join(root, 'extension');

const cargo = path.join(os.homedir(), '.cargo/bin', process.platform === 'win32' ? 'cargo.exe' : 'cargo');
execFileSync(fs.existsSync(cargo) ? cargo : 'cargo', ['build', '--release', '--target', 'wasm32-unknown-unknown'], {
  cwd: path.join(root, 'engine'),
  stdio: 'inherit',
});
const wasm = fs.readFileSync(path.join(root, 'engine/target/wasm32-unknown-unknown/release/rust_blocks_engine.wasm'));
// Embedded as text so it is ready synchronously, before Roblox's page starts.
fs.writeFileSync(path.join(ext, 'engine.wasm.js'), `var ENGINE_WASM = '${wasm.toString('base64')}';\n`);

// An .xpi is a plain zip.
const files = fs
  .readdirSync(ext, { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile())
  .map((f) => path.relative(ext, path.join(f.parentPath, f.name)).replaceAll('\\', '/'))
  .sort();
const body = [];
const index = [];
let at = 0;
for (const name of files) {
  const raw = fs.readFileSync(path.join(ext, name));
  const data = zlib.deflateRawSync(raw, { level: 9 });
  const n = Buffer.from(name);
  const h = Buffer.alloc(26);
  h.writeUInt16LE(20, 0); // version needed
  h.writeUInt16LE(0x0800, 2); // UTF-8 names
  h.writeUInt16LE(8, 4); // deflate
  h.writeUInt16LE(0x21, 8); // 1980-01-01, so builds are reproducible
  h.writeUInt32LE(zlib.crc32(raw), 10);
  h.writeUInt32LE(data.length, 14);
  h.writeUInt32LE(raw.length, 18);
  h.writeUInt16LE(n.length, 22);
  body.push(Buffer.from('PK\x03\x04', 'latin1'), h, n, data);
  const tail = Buffer.alloc(14);
  tail.writeUInt32LE(at, 10);
  index.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), h, tail, n);
  at += 30 + n.length + data.length;
}
const dir = Buffer.concat(index);
const end = Buffer.alloc(22);
end.write('PK\x05\x06', 0, 'latin1');
end.writeUInt16LE(files.length, 8);
end.writeUInt16LE(files.length, 10);
end.writeUInt32LE(dir.length, 12);
end.writeUInt32LE(at, 16);
fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
const out = path.join(root, 'dist/rust-blocks.xpi');
fs.writeFileSync(out, Buffer.concat([...body, dir, end]));
console.log(`engine ${(wasm.length / 1024).toFixed(0)} KB, dist/rust-blocks.xpi ${(fs.statSync(out).size / 1024).toFixed(0)} KB, ${files.length} files`);
