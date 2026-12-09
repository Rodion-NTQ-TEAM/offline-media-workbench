import { readFile, writeFile } from 'node:fs/promises';
import { TextDecoder } from 'node:util';

const pattern = /^(\d{2,}):([0-5]\d):([0-5]\d),(\d{3})$/;
function milliseconds(value) {
  const match = pattern.exec(value);
  if (!match) throw Error('Expected HH:MM:SS,mmm. Received ' + value);
  const [hours, minutes, seconds, fraction] = match.slice(1).map(Number);
  const total = ((hours * 60 + minutes) * 60 + seconds) * 1000 + fraction;
  if (!Number.isSafeInteger(total)) throw Error('Timestamp exceeds supported range');
  return total;
}
function stamp(value) {
  const pad = (n, width) => String(n).padStart(width, '0');
  return pad(Math.floor(value / 3600000), 2) + ':' + pad(Math.floor(value / 60000) % 60, 2)
    + ':' + pad(Math.floor(value / 1000) % 60, 2) + ',' + pad(value % 1000, 3);
}
const usage = 'node subtitle-sync.mjs input.srt output.srt old1 new1 [old2 new2]\nTimes use HH:MM:SS,mmm. Output must be a new file.';
async function main(args) {
  if (args[0] === '--help') return console.log(usage);
  if (![4, 6].includes(args.length)) throw Error(usage);
  const [input, output, ...anchors] = args;
  const [a, b, c, d] = anchors.map(milliseconds);
  if (c !== undefined && (c <= a || d <= b)) throw Error('Both second anchors must follow the first');
  const rate = c === undefined ? 1 : (d - b) / (c - a);
  const map = t => Math.round(b + (milliseconds(t) - a) * rate);
  const raw = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await readFile(input));
  let count = 0;
  const blocks = raw.replace(/^\uFEFF/, '').split(/(\r?\n[ \t]*\r?\n(?:[ \t]*\r?\n)*)/);
  for (let i = 0; i < blocks.length; i += 2) {
    if (!blocks[i].trim()) continue;
    const header = /^(\d+[ \t]*\r?\n)(\S+)([ \t]+-->[ \t]+)(\S+)([^\r\n]*)(?=\r?\n|$)/;
    const match = header.exec(blocks[i]);
    if (!match) throw Error('Invalid header in cue ' + (count + 1));
    const start = map(match[2]), end = map(match[4]);
    if (![start, end].every(Number.isSafeInteger) || start < 0 || end <= start)
      throw Error('Invalid transformed interval in cue ' + match[1].trim());
    blocks[i] = match[1] + stamp(start) + match[3] + stamp(end) + match[5] + blocks[i].slice(match[0].length);
    count++;
  }
  if (!count) throw Error('No cues found');
  await writeFile(output, (raw.startsWith('\uFEFF') ? '\uFEFF' : '') + blocks.join(''), { flag: 'wx' });
  console.log('Saved ' + count + ' cues to ' + output);
}
main(process.argv.slice(2)).catch(error => { console.error(error.message); process.exitCode = 1; });
