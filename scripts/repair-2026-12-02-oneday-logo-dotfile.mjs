#!/usr/bin/env node
// One-off repair: oneday recruit logos whose stored file name starts with "."
// (e.g. ".jpg-1794598819231.webp"). A Korean-only upload name became empty in
// safeSegment(), leaving a hidden file the static server never serves.
// Default is a read-only preview; --apply copies each file to a visible name,
// backs up the original row, and points the row's logo fields at the copy.

import fs from 'node:fs/promises';
import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve(process.cwd(), '.env'), quiet: true });
dotenv.config({ path: path.resolve(process.cwd(), '.env.local'), quiet: true });

const APPLY = process.argv.includes('--apply');
const TABLE = 'swing_oneday_recruit_links';
const FIELDS = ['logo_source_url', 'logo_micro', 'logo_thumbnail', 'logo_medium', 'logo_full'];
const HIDDEN = /^(\/uploads\/images\/oneday-recruit-logos\/[^/]+\/)\.+([^/]+)$/;

const { loadCafe24TableRows, saveCafe24TableRow } = await import(
  path.resolve(process.cwd(), 'server/cafe24/generic-data-api.js')
);
const { getMysqlPool } = await import(path.resolve(process.cwd(), 'server/cafe24/mysql-pool.js'));
const uploads = path.resolve(process.cwd(), process.env.CAFE24_UPLOADS_DIR || 'uploads');
const diskPath = (url) => path.join(uploads, url.replace(/^\/uploads\//, ''));

try {
  const rows = await loadCafe24TableRows(TABLE);
  const report = [];
  for (const row of rows) {
    const hidden = [...new Set(FIELDS.map((field) => row[field]).filter((v) => typeof v === 'string' && HIDDEN.test(v)))];
    if (!hidden.length) continue;
    const next = { ...row };
    const moves = hidden.map((url) => {
      const [, dir, rest] = url.match(HIDDEN);
      return { url, fixedUrl: `${dir}logo-${rest}` };
    });
    for (const { url, fixedUrl } of moves) {
      await fs.access(diskPath(url));
      for (const field of FIELDS) if (next[field] === url) next[field] = fixedUrl;
    }
    report.push({ id: row.id, name: row.name ?? row.title ?? null, moves });
    if (!APPLY) continue;
    const backup = path.resolve(process.cwd(), 'backups', `repair-2026-12-02-oneday-logo-${row.id}.json`);
    await fs.mkdir(path.dirname(backup), { recursive: true });
    await fs.writeFile(backup, JSON.stringify(row, null, 2), { mode: 0o600 });
    for (const { url, fixedUrl } of moves) await fs.copyFile(diskPath(url), diskPath(fixedUrl));
    await saveCafe24TableRow(TABLE, next);
  }
  console.log(JSON.stringify({ applied: APPLY, matched: report.length, rows: report }, null, 2));
} finally {
  await getMysqlPool()?.end?.();
}
