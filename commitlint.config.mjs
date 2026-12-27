export default {
  extends: ['@commitlint/config-conventional'],
  rules: {
    'type-enum': [
      2,
      'always',
      ['feat', 'fix', 'polish', 'refactor', 'perf', 'test', 'docs', 'chore', 'ci', 'content'],
    ],
  },
};
