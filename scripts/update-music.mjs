import fs from 'node:fs/promises';
import { parseDocument } from 'yaml';
import { inspectTargets, writeBatch } from './lib/contentWrites.mjs';
import path from 'path';
import fetch from 'node-fetch';
import { HttpsProxyAgent } from 'https-proxy-agent';
import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import color from 'picocolors';
import { metadataScore, searchItunes } from './lib/musicMetadata.mjs';

dotenv.config();

// 复用你的代理配置
const PROXY_URL = process.env.PROXY_URL || 'http://127.0.0.1:7890';
const agent = new HttpsProxyAgent(PROXY_URL);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
// 如果你的脚本放在项目根目录，这里可以直接用 __dirname。如果在 scripts 文件夹，保留 '..'
const PROJECT_ROOT = path.join(__dirname, '..'); 
const MUSIC_DIR = path.join(PROJECT_ROOT, 'src/content/music');

async function fetchJson(url) {
  const response = await fetch(url, { agent });
  if (!response.ok) throw new Error(`Request failed (${response.status}): ${url}`);
  return response.json();
}

async function main() {
  console.clear();
  console.log(color.bgBlue(color.bold(color.white('  MUSIC BATCH UPDATER  '))) + '\n');

  try {
    const files = await fs.readdir(MUSIC_DIR, { recursive: true });
    const yamlFiles = files.filter(f => /\.ya?ml$/i.test(f));
    
    if (yamlFiles.length === 0) {
      console.log(color.yellow('No music files found.'));
      return;
    }

    let updatedCount = 0;
    let skippedCount = 0;
    let failedCount = 0;

    for (const file of yamlFiles) {
      const originals = await inspectTargets(MUSIC_DIR, [file]);
      const document = parseDocument(originals.get(file).toString('utf8'));
      if (document.errors.length) throw document.errors[0];
      const preview = document.get('audioPreview');
      if (preview != null && String(preview).trim()) {
        skippedCount++;
        continue;
      }

      const title = document.get('title');
      const artist = document.get('artist');
      if (typeof title === 'string' && typeof artist === 'string') {
        const query = `${title} ${artist}`;

        process.stdout.write(color.dim(`› Searching preview for `) + color.cyan(`${title} - ${artist}... `));

        try {
          const results = await searchItunes(fetchJson, { query, entity: 'song', limit: 5 });
          const matches = results
            .filter((result) => result.previewUrl)
            .map((result) => ({ result, score: metadataScore(result, title, artist) }))
            .sort((a, b) => b.score - a.score);
          const best = matches[0];

          if (best && best.score >= 7) {
            document.set('audioPreview', best.result.previewUrl);
            if (process.argv.includes('--dry-run')) {
              console.log('Would update ' + file);
              continue;
            }
            await writeBatch(MUSIC_DIR, [{ name: file, content: document.toString({ lineWidth: 0 }) }], originals);
            console.log(color.green(`✔ Updated (${best.result.storefront})`));
            updatedCount++;
          } else {
            console.log(color.yellow('⚠ No reliable preview match found'));
            failedCount++;
          }
        } catch (fetchErr) {
          console.error(color.red('✖ Update failed'), fetchErr);
          process.exitCode = 1;
          failedCount++;
        }
      } else {
        console.log(color.yellow(`⚠ Skipped ${file} (Missing title or artist)`));
        skippedCount++;
      }
    }

    // 总结报告
    console.log('\n' + color.dim('─'.repeat(40)));
    console.log(color.bold('TASK COMPLETE'));
    console.log(`Updated: ${color.green(updatedCount)}`);
    console.log(`Skipped: ${color.dim(skippedCount)}`);
    console.log(`Failed:  ${color.red(failedCount)}`);
    console.log(color.dim('─'.repeat(40)) + '\n');

  } catch (error) {
    console.error(color.red('Update failed:'), error);
    process.exitCode = 1;
  }
}

main();
