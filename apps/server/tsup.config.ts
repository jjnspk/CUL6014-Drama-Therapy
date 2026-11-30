import { defineConfig } from "tsup";

export default defineConfig({
  entry: { index: "src/index.ts", migrate: "src/migrate.ts", purge: "src/purge.ts" },
  format: ["esm"],
  platform: "node",
  target: "node22",
  outDir: "dist",
  clean: true,
  sourcemap: true,
  splitting: true,
  // 워크스페이스 공유 패키지는 TS 원본이므로 함께 번들한다
  noExternal: ["@om/shared"],
});
