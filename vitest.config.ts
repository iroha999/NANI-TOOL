import { defineConfig } from 'vitest/config';

// Node 環境で中核ロジック(Electron 内の Node ハブ / Zustand ストアの
// 純粋な状態遷移)を検証する。ブラウザ DOM には依存しない。
export default defineConfig({
  test: {
    // CommonJS のテスト(electron/*.test.cjs)から vitest API を require できない
    // ため globals を有効化し、describe/it/expect 等をグローバルで使う。
    globals: true,
    environment: 'node',
    include: ['electron/**/*.test.cjs', 'src/**/*.test.ts'],
  },
});
