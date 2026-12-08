import { AsyncLocalStorage } from 'node:async_hooks';
import { Server } from 'node:http';
import { fileURLToPath } from 'node:url';
import { appendFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const fromApi = createRequire(new URL('../apps/api/package.json', import.meta.url));

const scopes = new AsyncLocalStorage();
const output = process.env.RELEASE_SEARCH_PROFILE;
const emit = Server.prototype.emit;

function measure(holder, method, stage) {
  const original = holder[method];
  if (typeof original !== 'function') return false;
  holder[method] = function (...args) {
    const scope = scopes.getStore();
    if (!scope) return original.apply(this, args);
    const started = performance.now();
    const complete = () => {
      const elapsed = performance.now() - started;
      scope.stages[stage] = (scope.stages[stage] ?? 0) + elapsed;
      if (stage === 'authorizationAndSearch') scope.serviceDone = performance.now();
      if (stage === 'prisma') scope.statements++;
    };
    let result;
    try {
      result = original.apply(this, args);
    } catch (err) {
      complete();
      throw err;
    }
    if (result && typeof result.then === 'function') {
      return result.then(
        (value) => {
          complete();
          return value;
        },
        (err) => {
          complete();
          throw err;
        },
      );
    }
    complete();
    return result;
  };
  return true;
}

if (output && process.env.NODE_ENV === 'development') {
  const { JwtAuthGuard } = fromApi('@nexora/auth');
  const { PrismaService } = fromApi('@nexora/database');
  const { SearchService } = fromApi('./dist/modules/search/search.service.js');
  const { PostgresSearchProvider, DeterministicEmbeddingProvider, PassthroughRerankProvider } =
    fromApi('@nexora/search');
  const fusion = fromApi(
    fileURLToPath(new URL('../packages/search/dist/fusion/rank-fusion.js', import.meta.url)),
  );
  measure(JwtAuthGuard.prototype, 'canActivate', 'authentication');
  measure(SearchService.prototype, 'search', 'authorizationAndSearch');
  measure(PostgresSearchProvider.prototype, 'search', 'provider');
  measure(PostgresSearchProvider.prototype, 'executeKeywordSearch', 'lexical');
  measure(PostgresSearchProvider.prototype, 'executeVectorSearch', 'vectorBranch');
  measure(DeterministicEmbeddingProvider.prototype, 'generateEmbedding', 'embedding');
  measure(fusion, 'reciprocalRankFusion', 'fusion');
  measure(PassthroughRerankProvider.prototype, 'rerank', 'rerank');
  measure(PrismaService.prototype, '_request', 'prisma');

  Server.prototype.emit = function (event, ...args) {
    const [req, res] = args;
    if (event !== 'request' || !req.url?.startsWith('/v1/search?'))
      return emit.call(this, event, ...args);
    const scope = { stages: {}, statements: 0 };
    const start = performance.now();
    return scopes.run(scope, () => {
      res.once('finish', () => {
        const end = performance.now();
        const params = new URL(req.url, 'http://localhost').searchParams;
        appendFileSync(
          output,
          JSON.stringify({
            cohort: params.get('query') === 'rollout' ? 'common' : 'varied',
            elapsedMs: end - start,
            serializationAndFinishMs: scope.serviceDone ? end - scope.serviceDone : null,
            ...scope,
          }) + '\n',
        );
      });
      return emit.call(this, event, ...args);
    });
  };
}
