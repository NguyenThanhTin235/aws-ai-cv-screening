import test from 'node:test';
import assert from 'node:assert/strict';

import { handler as connect } from '../../dist/functions/ws/connect/index.js';

test('$connect rejects requests without an authentication token', async () => {
  const result = await connect({
    requestContext: { connectionId: 'connection_1' },
    queryStringParameters: {}
  });

  assert.equal(result.statusCode, 401);
  assert.equal(result.body, 'Unauthorized');
});
