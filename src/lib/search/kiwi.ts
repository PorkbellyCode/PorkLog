import { readFile, readdir } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { KiwiBuilder, type Kiwi } from "kiwi-nlp";

// pnpm kiwi:model 이 받아두는 위치. 함수 번들 포함은 next.config.ts 의 outputFileTracingIncludes 참고.
export const KIWI_MODEL_DIR = path.join(process.cwd(), "kiwi-model");

// 모델 로드가 수 초 걸리고 메모리를 많이 쓰므로, 처음 필요할 때 한 번만 로드해
// 같은 인스턴스(서버리스 함수 인스턴스) 안에서 재사용한다.
let kiwiPromise: Promise<Kiwi> | null = null;

export function getKiwi(): Promise<Kiwi> {
  if (!kiwiPromise) {
    kiwiPromise = loadKiwi().catch((err) => {
      // 실패를 캐싱하지 않고 다음 호출에서 다시 시도하게 한다.
      kiwiPromise = null;
      throw err;
    });
  }
  return kiwiPromise;
}

async function loadKiwi(): Promise<Kiwi> {
  const require = createRequire(import.meta.url);
  const wasmPath = path.join(
    path.dirname(require.resolve("kiwi-nlp/package.json")),
    "dist/kiwi-wasm.wasm",
  );
  const builder = await KiwiBuilder.create(wasmPath);

  const modelFiles: Record<string, Uint8Array> = {};
  for (const name of await readdir(KIWI_MODEL_DIR)) {
    modelFiles[name] = new Uint8Array(await readFile(path.join(KIWI_MODEL_DIR, name)));
  }
  return builder.build({ modelFiles, modelType: "cong" });
}
