import { readFile } from "node:fs/promises";
import path from "node:path";
import { KiwiBuilder, type Kiwi } from "kiwi-nlp";

// pnpm kiwi:model 이 받아두는 위치.
export const KIWI_MODEL_DIR = path.join(process.cwd(), "kiwi-model");

// base 모델 구성 파일. 경로를 정적으로 적어둬야 Next.js 가 이 모듈을 쓰는 함수 번들에만 파일을 포함시킨다.
const MODEL_FILES = [
  "combiningRule.txt",
  "cong.mdl",
  "contraction.dict",
  "default.dict",
  "dialect.dict",
  "extract.mdl",
  "multi.dict",
  "nounchr.mdl",
  "sj.morph",
  "typo.dict",
];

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
  // require.resolve 는 Turbopack 번들에서 모듈 id(숫자)로 바뀌므로 경로를 직접 만든다.
  const wasmPath = path.join(process.cwd(), "node_modules/kiwi-nlp/dist/kiwi-wasm.wasm");
  const builder = await KiwiBuilder.create(wasmPath);

  const modelFiles: Record<string, Uint8Array> = {};
  for (const name of MODEL_FILES) {
    modelFiles[name] = new Uint8Array(await readFile(path.join(process.cwd(), "kiwi-model", name)));
  }
  return builder.build({ modelFiles, modelType: "cong" });
}
