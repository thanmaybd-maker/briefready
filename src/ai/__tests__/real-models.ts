/**
 * The real-model tests run the three ONNX models. The first run downloads about 240 MB from Hugging Face into the
 * transformers.js cache; later runs read the cache. Offline, or behind a firewall that blocks huggingface.co, they
 * cannot run, so they are skipped with this reason instead of failing the whole `npm run verify`. Any machine with
 * internet (and CI) runs them. Set BRIEFREADY_SKIP_REAL_MODELS=1 to skip them on purpose.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const MODELS = ['Xenova/all-MiniLM-L6-v2', 'Xenova/nli-deberta-v3-xsmall', 'onnx-community/roberta-base-squad2-ONNX'];
const CACHE = join(process.cwd(), 'node_modules', '@huggingface', 'transformers', '.cache');

async function huggingFaceReachable(): Promise<boolean> {
  try {
    const r = await fetch('https://huggingface.co/Xenova/all-MiniLM-L6-v2/resolve/main/config.json', { method: 'HEAD', signal: AbortSignal.timeout(5000) });
    return r.ok;
  } catch {
    return false;
  }
}

const cached = MODELS.every((m) => existsSync(join(CACHE, m)));

/** True when the real models can load here: already cached, or downloadable now. */
export const REAL_MODELS: boolean = process.env.BRIEFREADY_SKIP_REAL_MODELS === '1' ? false : cached || (await huggingFaceReachable());
