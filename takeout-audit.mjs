import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

const media = /\.(jpe?g|png|gif|webp|heic|heif|avif|bmp|tiff?|dng|cr[23]|nef|arw|raf|rw2|mov|mp4|m4v|avi|mkv|webm|3gp|mpe?g|mts|m2ts)$/i;
async function audit(root) {
  const result = { matched: 0, missing: [], ambiguous: [], orphan: [], invalid: [] };
  async function visit(folder) {
    const entries = (await readdir(path.join(root, folder), { withFileTypes: true }))
      .sort((a,b) => a.name < b.name ? -1 : Number(a.name > b.name));
    const files = entries.filter(e => e.isFile()).map(e => e.name);
    const candidates = new Map(files.filter(f => media.test(f)).map(f => [f, []]));
    const rel = name => path.posix.join(folder, name);
    for (const json of files.filter(f => /\.json$/i.test(f))) {
      let data;
      try { data = JSON.parse((await readFile(path.join(root, folder, json), 'utf8')).replace(/^\uFEFF/, '')); }
      catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
        result.invalid.push(rel(json)); continue;
      }
      const base = json.replace(/(?:\.supplemental-metadata)?\.json$/i, '');
      if (!data || typeof data !== 'object' || Array.isArray(data)) {
        result.invalid.push(rel(json)); continue;
      }
      if (data.title != null && typeof data.title !== 'string') {
        result.invalid.push(rel(json)); continue;
      }
      if (!media.test(base) && !media.test(data.title ?? '') && !data.photoTakenTime) continue;
      const matches = [...new Set([base, data.title])].filter(name => candidates.has(name));
      if (!matches.length) result.orphan.push(rel(json));
      for (const name of matches) candidates.get(name).push({ json: rel(json), conflict: matches.length > 1 });
    }
    for (const [file, sidecars] of candidates) {
      if (!sidecars.length) result.missing.push(rel(file));
      else if (sidecars.length > 1 || sidecars[0].conflict)
        result.ambiguous.push({ file: rel(file), sidecars: sidecars.map(s => s.json) });
      else result.matched++;
    }
    for (const entry of entries.filter(e => e.isDirectory())) await visit(rel(entry.name));
  }
  await visit('');
  return result;
}
const args = process.argv.slice(2);
if (args.length === 1 && args[0] !== '--help') {
  try { console.log(JSON.stringify(await audit(args[0]), null, 2)); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
} else {
  console.log('node takeout-audit.mjs EXTRACTED_FOLDER\nPrints a read-only JSON inventory.');
  if (args[0] !== '--help') process.exitCode = 1;
}
