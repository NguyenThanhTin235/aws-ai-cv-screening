import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const jobBoardPath = fileURLToPath(new URL('../../frontend/src/pages/JobBoard.tsx', import.meta.url));
const jobBoard = await readFile(jobBoardPath, 'utf8');
const filterStart = jobBoard.indexOf('const filteredJobs = useMemo(() => {');
const paginationStart = jobBoard.indexOf('// Pagination calculations', filterStart);
const filterLogic = jobBoard.slice(filterStart, paginationStart);

test('negotiable salary preference affects filtered jobs', () => {
  assert.match(filterLogic, /includeNegotiable/);
  assert.match(filterLogic, /salaryText/i);
});

test('homepage does not present a hard-coded filter as active by default', () => {
  assert.doesNotMatch(jobBoard, /AWS • Senior • Remote\/HCM/);
});

test('live filters do not show an inert apply button', () => {
  assert.doesNotMatch(jobBoard, /jb-btn-apply-filters/);
});
