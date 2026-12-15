#!/usr/bin/env node
// Static validation for tree-book files. Read-only: no writes, no network.
// Scope: one directory of book trees (default ~/.dsh/tree-book/trees) or one
// tree with --tree. Exit 1 when any error is found; warnings do not fail.

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';

const MAX_TEXT = 2000;

function bookDir() {
  return process.env.DSH_TREE_BOOK ?? join(homedir(), '.dsh', 'tree-book');
}

function parseArgs(argv) {
  const options = { dir: join(bookDir(), 'trees'), tree: null, json: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dir') options.dir = resolve(argv[++i]);
    else if (arg === '--tree') options.tree = argv[++i];
    else if (arg === '--json') options.json = true;
    else if (arg === '--help' || arg === '-h') {
      console.log('Usage: node scripts/doctor.js [--dir <trees-dir>] [--tree <name>] [--json]');
      process.exit(0);
    } else {
      console.error(`Unknown argument: ${arg}`);
      process.exit(2);
    }
  }
  return options;
}

function checkTree(tree, file, errors, warnings) {
  const where = basename(file);
  if (tree === null || typeof tree !== 'object') {
    errors.push(`${where}: not a JSON object`);
    return;
  }
  if (typeof tree.id !== 'string' || tree.id.length === 0) errors.push(`${where}: missing tree id`);
  if (tree.name !== undefined && typeof tree.name !== 'string') errors.push(`${where}: name must be a string`);
  if (tree.root === null || typeof tree.root !== 'object') {
    errors.push(`${where}: missing root`);
    return;
  }
  const ids = new Set();
  const stack = [[tree.root, 'root']];
  while (stack.length > 0) {
    const [node, path] = stack.pop();
    if (node === null || typeof node !== 'object') {
      errors.push(`${where}: ${path}: node is not an object`);
      continue;
    }
    const label = `${path}${node.id ? ` [${node.id}]` : ''}`;
    if (typeof node.id !== 'string' || node.id.length === 0) errors.push(`${where}: ${label}: missing id`);
    else {
      if (node.id.includes(':')) errors.push(`${where}: ${label}: id must not contain ':'`);
      if (ids.has(node.id)) errors.push(`${where}: ${label}: duplicate id`);
      ids.add(node.id);
    }
    if (typeof node.title !== 'string' || node.title.trim().length === 0) errors.push(`${where}: ${label}: missing title`);
    if (node.title_zh !== undefined && (typeof node.title_zh !== 'string' || node.title_zh.trim().length === 0)) errors.push(`${where}: ${label}: title_zh must be a non-empty string`);
    if (node.text !== undefined && typeof node.text !== 'string') errors.push(`${where}: ${label}: text must be a string`);
    if (node.text_zh !== undefined && (typeof node.text_zh !== 'string' || node.text_zh.trim().length === 0)) errors.push(`${where}: ${label}: text_zh must be a non-empty string`);
    if (node.text_zh !== undefined && node.text === undefined) errors.push(`${where}: ${label}: text_zh without text (canonical text is required)`);
    if (node.done === true) errors.push(`${where}: ${label}: books must not contain done nodes`);
    if (node.boundary !== undefined) errors.push(`${where}: ${label}: books must not author boundary (set at load time)`);
    if (typeof node.text === 'string' && node.text.length > MAX_TEXT) {
      warnings.push(`${where}: ${label}: text is ${node.text.length} chars (> ${MAX_TEXT}); consider splitting`);
    }
    if (typeof node.text === 'string' && /[（(]\s*m0\d{3,4}/.test(node.text)) warnings.push(`${where}: ${label}: text contains an internal message ref (m0xxx); provenance belongs in the private design record, not the book`);
    if (Array.isArray(node.children)) {
      for (const child of node.children) stack.push([child, `${path}${node.id ? `/${node.id}` : ''}`]);
    } else if (node.children !== undefined) {
      errors.push(`${where}: ${label}: children must be an array`);
    }
  }
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  if (!existsSync(options.dir)) {
    console.error(`No such directory: ${options.dir}`);
    process.exit(2);
  }
  const errors = [];
  const warnings = [];
  const files = options.tree
    ? [join(options.dir, `${options.tree}.json`)]
    : readdirSync(options.dir).filter((name) => name.endsWith('.json')).map((name) => join(options.dir, name));
  let checked = 0;
  for (const file of files) {
    if (!existsSync(file) || !statSync(file).isFile()) {
      errors.push(`${basename(file)}: not found`);
      continue;
    }
    let tree;
    try {
      tree = JSON.parse(readFileSync(file, 'utf8'));
    } catch (error) {
      errors.push(`${basename(file)}: invalid JSON: ${error.message}`);
      continue;
    }
    checkTree(tree, file, errors, warnings);
    checked += 1;
  }
  if (options.json) {
    console.log(JSON.stringify({ checked, errors, warnings }, null, 2));
  } else {
    for (const warning of warnings) console.warn(`warn: ${warning}`);
    for (const error of errors) console.error(`error: ${error}`);
    console.log(`${checked} tree(s) checked; ${errors.length} error(s), ${warnings.length} warning(s)`);
  }
  process.exit(errors.length > 0 ? 1 : 0);
}

main();
