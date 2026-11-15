import { type FeatureExtractionPipeline, pipeline } from "@huggingface/transformers";

/** Small sentence-embedding model; runs on this machine, so no mail text leaves it. */
export const EMBEDDING_MODEL = "Xenova/all-MiniLM-L6-v2";

/** Output size of {@link EMBEDDING_MODEL}. */
export const EMBEDDING_DIMENSIONS = 384;

const BATCH_SIZE = 32;

let extractor: Promise<FeatureExtractionPipeline> | undefined;

function loadExtractor(): Promise<FeatureExtractionPipeline> {
    extractor ??= pipeline("feature-extraction", EMBEDDING_MODEL).catch((error: unknown) => {
        extractor = undefined;
        throw error;
    });
    return extractor;
}

/** Embeds texts into normalized vectors; the model is downloaded and loaded on first use. */
export async function embed(texts: readonly string[]): Promise<number[][]> {
    const model = await loadExtractor();
    const vectors: number[][] = [];
    for (let start = 0; start < texts.length; start += BATCH_SIZE) {
        const output = await model(texts.slice(start, start + BATCH_SIZE), {
            pooling: "mean",
            normalize: true,
        });
        vectors.push(...(output.tolist() as number[][]));
    }
    return vectors;
}

/** Embeds a single text. */
export async function embedOne(text: string): Promise<number[]> {
    const [vector] = await embed([text]);
    if (vector === undefined) {
        throw new Error("The embedding model returned no vector.");
    }
    return vector;
}
