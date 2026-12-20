import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import ts from '../../frontend/node_modules/typescript/lib/typescript.js';
import test from 'node:test';

const componentPath = fileURLToPath(new URL('../../frontend/src/pages/JobDetail.tsx', import.meta.url));

function hasDirectReturn(statement) {
  let found = false;

  function visit(node) {
    if (node !== statement && ts.isFunctionLike(node)) return;
    if (ts.isReturnStatement(node)) {
      found = true;
      return;
    }
    ts.forEachChild(node, visit);
  }

  visit(statement);
  return found;
}

function hasDirectUseMemo(statement) {
  let found = false;

  function visit(node) {
    if (node !== statement && ts.isFunctionLike(node)) return;
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'useMemo'
    ) {
      found = true;
      return;
    }
    ts.forEachChild(node, visit);
  }

  visit(statement);
  return found;
}

test('JobDetail calls useMemo before any conditional early return', async () => {
  const source = await readFile(componentPath, 'utf8');
  const sourceFile = ts.createSourceFile(componentPath, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const component = sourceFile.statements
    .filter(ts.isVariableStatement)
    .flatMap((statement) => [...statement.declarationList.declarations])
    .find((declaration) => ts.isIdentifier(declaration.name) && declaration.name.text === 'JobDetail');

  assert.ok(component && component.initializer && ts.isArrowFunction(component.initializer));
  const statements = component.initializer.body.statements;
  const firstEarlyReturnIndex = statements.findIndex(
    (statement) => ts.isIfStatement(statement) && (hasDirectReturn(statement.thenStatement) || hasDirectReturn(statement.elseStatement))
  );
  const relatedJobsMemoIndex = statements.findIndex(hasDirectUseMemo);

  assert.notEqual(firstEarlyReturnIndex, -1, 'expected JobDetail to retain its loading/not-found guards');
  assert.notEqual(relatedJobsMemoIndex, -1, 'expected JobDetail to memoize related jobs');
  assert.ok(
    relatedJobsMemoIndex < firstEarlyReturnIndex,
    'all hooks used by JobDetail must run before a conditional early return'
  );
});
