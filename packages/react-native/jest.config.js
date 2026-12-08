/** @type {import('jest').Config} */
module.exports = {
  preset: '@react-native/jest-preset',
  testMatch: ['<rootDir>/__tests__/**/*.test.tsx', '<rootDir>/__tests__/**/*.test.ts'],
  transformIgnorePatterns: [
    'node_modules/(?!(\.pnpm/)?((jest-)?react-native|react-native-svg|@react-native(-community)?|@upikit)/)',
  ],
  moduleNameMapper: {
    // Use core's built CJS output (run `npm run build -w @upikit/core` first).
    '^@upikit/core$': '<rootDir>/../core/dist/index.cjs',
  },
};
