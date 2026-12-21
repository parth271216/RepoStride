# Contributing to RepoStride

A good first contribution is a small example where RepoStride chose the wrong test or missed a relevant one. Use made-up file names and a minimal disposable project. Include the intended behavior, the actual result and the command that reproduces it.

## Run locally

Use Node.js 20 or newer with Git on PATH. No model credentials are needed for the offline checks.

```sh
npm ci --ignore-scripts
npm start
npm test
npm run benchmark:skills
npm run benchmark:history
```

## Review checklist

- Add a regression case and a nearby example where the tool should stay quiet.
- Keep project boundaries, file freshness and verification checks intact.
- Keep raw chat transcripts, local memory, provider credentials and private paths out of commits and screenshots.
- Report model usage separately from local estimates. Include failed runs when sharing comparisons.

For suspected data exposure, use private vulnerability reporting if available. Do not post private logs in a public issue.
