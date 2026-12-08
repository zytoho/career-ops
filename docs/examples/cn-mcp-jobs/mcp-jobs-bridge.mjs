#!/usr/bin/env node
// mcp-jobs (public-page, read-only) -> career-ops `jobs-json-v1` on stdout.
//
// usage:
//   MCP_JOBS_DIR=/path/to/mcp-jobs node mcp-jobs-bridge.mjs --keyword Java --city 上海 [--public-page URL ...]
//
// Only calls mcp_search_job. Never calls login, apply, greet, or prepare tools.
// Platform APIs and CDP are disabled unless MCP_JOBS_DISABLE_PLATFORM_APIS is
// already set to something else. Diagnostics go to stderr; stdout is JSON only.

import path from 'node:path';
import { pathToFileURL } from 'node:url';

const MCP = process.env.MCP_JOBS_DIR;
if (!MCP) {
  console.error('set MCP_JOBS_DIR to your local mcp-jobs checkout (after pnpm build)');
  process.exit(2);
}

const mcpRoot = path.resolve(MCP);
const sdkClient = path.join(mcpRoot, 'node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js');
const sdkStdio = path.join(mcpRoot, 'node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js');

const { Client } = await import(pathToFileURL(sdkClient).href);
const { StdioClientTransport } = await import(pathToFileURL(sdkStdio).href);

const argv = process.argv.slice(2);
const flag = (name) => {
  const i = argv.indexOf(name);
  return i < 0 ? undefined : argv[i + 1];
};
const pages = argv.flatMap((token, i) => (token === '--public-page' && argv[i + 1] ? [argv[i + 1]] : []));

const args = {
  keyword: flag('--keyword') ?? '',
  ...(flag('--city') ? { city: flag('--city') } : {}),
  ...(pages.length ? { publicPages: pages } : {}),
};

const transport = new StdioClientTransport({
  command: 'node',
  args: [path.join(mcpRoot, 'dist/mcp.js')],
  env: {
    ...process.env,
    MCP_JOBS_PROFILE_DIR: process.env.MCP_JOBS_PROFILE_DIR || path.join(mcpRoot, 'profile'),
    MCP_JOBS_DISABLE_PLATFORM_APIS: process.env.MCP_JOBS_DISABLE_PLATFORM_APIS || '1',
  },
  stderr: 'ignore',
});

const client = new Client({ name: 'career-ops-bridge', version: '0.1' });

try {
  await client.connect(transport);
  const result = await client.callTool({ name: 'mcp_search_job', arguments: args }, undefined, { timeout: 150000 });
  await client.close();

  if (result?.isError) {
    const detail = Array.isArray(result.content) ? result.content.map((part) => part?.text || '').join('') : '';
    console.error(detail || 'mcp_search_job failed');
    process.exit(1);
  }

  const text = Array.isArray(result?.content) ? result.content.map((part) => part?.text || '').join('') : '';
  const data = JSON.parse(text);
  for (const source of data.metadata?.sources ?? []) {
    if (source.status !== 'ok') console.error(JSON.stringify({ source: source.source, status: source.status }));
  }

  const jobs = [];
  for (const job of data.jobs ?? []) {
    const title = typeof job?.title === 'string' ? job.title.trim() : '';
    const url = typeof job?.jobDetail === 'string' ? job.jobDetail.trim() : '';
    if (!title || !url) continue;
    jobs.push({
      title,
      url,
      company: job.company || '',
      location: job.address || '',
      salary: job.salary || '',
      source: job.source,
    });
  }
  process.stdout.write(JSON.stringify({ jobs }, null, 1));
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  try { await client.close(); } catch { /* already closed or never connected */ }
  process.exit(1);
}
