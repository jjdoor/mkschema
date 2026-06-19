#!/usr/bin/env node
'use strict';

const fs = require('fs');
const core = require('../src/core.js');

const VERSION = require('../package.json').version;

const HELP = `mkschema — generate a JSON Schema from sample JSON. Feed several samples to merge.

Usage
  mkschema <sample.json> [more.json ...]   Infer a schema (multiple files merge as samples)
  mkschema -                               Read one JSON value from stdin
  mkschema --ndjson <file|->               Treat each line as a separate sample

Options
  --title <name>   Set the schema "title"
  --id <uri>       Set "$id"
  --ndjson <src>   Merge newline-delimited JSON samples (a file, or - for stdin)
  -h, --help       Show this help
  -v, --version    Show version

Merging samples: a key present in EVERY sample is "required"; a key in only some
is optional; differing types are unioned. Output is a JSON Schema (draft 2020-12)
written to stdout.

Exit  0 ok · 2 error (no input / invalid JSON / unreadable file)
`;

function fail(msg) {
  process.stderr.write(`mkschema: ${msg}\n`);
  process.exit(2);
}

function readSrc(path) {
  try {
    return path === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(path, 'utf8');
  } catch (e) {
    fail(`cannot read ${path === '-' ? 'stdin' : path}: ${e.code === 'ENOENT' ? 'no such file' : e.message}`);
  }
}

function parseJson(text, label) {
  try {
    return JSON.parse(text);
  } catch (e) {
    fail(`${label}: not valid JSON (${e.message})`);
  }
}

function main() {
  const argv = process.argv.slice(2);
  let title, id, ndjson = null;
  const paths = [];

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h' || a === '--help') { process.stdout.write(HELP); process.exit(0); }
    else if (a === '-v' || a === '--version') { process.stdout.write(VERSION + '\n'); process.exit(0); }
    else if (a === '--title') { title = argv[++i]; if (title === undefined) fail('--title needs a value'); }
    else if (a === '--id') { id = argv[++i]; if (id === undefined) fail('--id needs a value'); }
    else if (a === '--ndjson') { ndjson = argv[++i]; if (ndjson === undefined) fail('--ndjson needs a file or -'); }
    else if (a === '-') paths.push('-');
    else if (a.startsWith('-')) fail(`unknown option: ${a} (try --help)`);
    else paths.push(a);
  }

  const samples = [];
  if (ndjson !== null) {
    const text = readSrc(ndjson);
    const label = ndjson === '-' ? 'stdin' : ndjson;
    let n = 0;
    for (const line of text.split(/\r?\n/)) {
      if (/^[ \t\n\v\f\r]*$/.test(line)) continue; // explicit blank set — matches the Python build
      n += 1;
      samples.push(parseJson(line, `${label} line ${n}`));
    }
    if (samples.length === 0) fail('no JSON samples found in --ndjson input');
  } else {
    if (paths.length === 0) fail('no input — pass a JSON file, -, or --ndjson (try --help)');
    for (const p of paths) samples.push(parseJson(readSrc(p), p === '-' ? 'stdin' : p));
  }

  const schema = core.generate(samples, { title, id });
  process.stdout.write(JSON.stringify(schema, null, 2) + '\n');
  process.exit(0);
}

main();
