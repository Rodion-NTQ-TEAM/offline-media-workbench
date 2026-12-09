import { readdir } from 'node:fs/promises';

const args = process.argv.slice(2);
const usage = 'node takeout-parts.mjs DOWNLOAD_FOLDER [EXPECTED_LAST_PART]\nExpected count applies to a single export group.';
async function main() {
  if (args[0] === '--help') return console.log(usage);
  if (args.length < 1 || args.length > 2) throw Error(usage);
  const expected = args[1] === undefined ? undefined : Number(args[1]);
  if (expected !== undefined && (!/^\d+$/.test(args[1]) || expected < 1 || expected > 99999))
    throw Error('Expected last part must be an integer from 1 to 99999.');
  const groups = new Map();
  for (const entry of await readdir(args[0], { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const match = /^(takeout-\d{8}T\d{6}Z)-(\d{3,5})(?: \(\d+\))?\.(zip|tgz)$/i.exec(entry.name);
    if (!match || Number(match[2]) === 0) continue;
    const key = match[1].toLowerCase() + '.' + match[3].toLowerCase();
    if (!groups.has(key)) groups.set(key, new Map());
    const parts = groups.get(key);
    const index = Number(match[2]);
    if (!parts.has(index)) parts.set(index, []);
    parts.get(index).push(entry.name);
  }
  if (!groups.size) throw Error('No numbered Takeout archives found.');
  if (groups.size > 1 && expected !== undefined) throw Error('Separate exports before specifying the expected count.');
  const report = [];
  for (const key of [...groups.keys()].sort()) {
    const parts = groups.get(key);
    const indices = [...parts.keys()].sort((a,b) => a-b);
    const highest = indices.at(-1);
    if (expected < highest) throw Error('Expected last part is below the highest observed number.');
    const missing = [];
    for (let i = 1; i <= (expected ?? highest); i++) if (!parts.has(i)) missing.push(i);
    report.push({ group: key, observed: indices, expectedLast: expected ?? null, missing,
      duplicateNames: indices.filter(i => parts.get(i).length > 1).map(i => parts.get(i).sort()) });
  }
  console.log(JSON.stringify(report, null, 2));
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
