/**
 * Vitest global setup: pre-warms the three quantized ONNX models sequentially
 * in the main Node process so parallel Vitest workers never race on first-run
 * `model_quantized.onnx.tmp` cache renames (KF-15).
 */
export async function setup() {
  if (process.env.BRIEFREADY_SKIP_REAL_MODELS === '1' || process.env.CI === 'true') {
    return;
  }
  try {
    const {
      pipeline,
      AutoTokenizer,
      AutoModelForSequenceClassification,
      AutoModelForQuestionAnswering,
    } = await import('@huggingface/transformers');

    // Exact model IDs & q8 dtypes from src/ai/types.ts (`DEFAULT_NEURAL_MODELS`), loaded sequentially.
    await pipeline('feature-extraction', 'Xenova/all-MiniLM-L6-v2', { dtype: 'q8' });
    await AutoTokenizer.from_pretrained('Xenova/nli-deberta-v3-xsmall');
    await AutoModelForSequenceClassification.from_pretrained('Xenova/nli-deberta-v3-xsmall', { dtype: 'q8' });
    await AutoTokenizer.from_pretrained('onnx-community/roberta-base-squad2-ONNX');
    await AutoModelForQuestionAnswering.from_pretrained('onnx-community/roberta-base-squad2-ONNX', { dtype: 'q8' });
  } catch {
    // Offline or no cache available: let individual real-model tests handle/skip gracefully.
  }
}
