import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

export default [
  {
    ignores: [
      'dist/**/*',
      'dev-dist/**/*',
      'public/**/*',
      'node_modules/**/*',
      'src/**/*',
      'server.ts',
    ],
  },
  firebaseRulesPlugin.configs['flat/recommended'],
];
