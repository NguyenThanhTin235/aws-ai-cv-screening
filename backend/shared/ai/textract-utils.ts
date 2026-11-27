export interface TextractBlockLike {
  BlockType?: string;
  Text?: string;
  Confidence?: number;
  Page?: number;
}

export interface AggregatedTextractResult {
  text: string;
  avgConfidence: number;
  pageCount: number;
  charCount: number;
  lineCount: number;
}

/**
 * Aggregate Textract LINE blocks ordered by page into clean text and average confidence.
 */
export function aggregateLines(blocks: TextractBlockLike[]): AggregatedTextractResult {
  const lineBlocks = (blocks || []).filter(
    (b) => b.BlockType === 'LINE' && typeof b.Text === 'string' && b.Text.trim().length > 0
  );

  if (lineBlocks.length === 0) {
    return {
      text: '',
      avgConfidence: 0,
      pageCount: 0,
      charCount: 0,
      lineCount: 0
    };
  }

  const pages = new Map<number, string[]>();
  let confidenceSum = 0;
  let confidenceCount = 0;

  for (const block of lineBlocks) {
    const pageNum = block.Page || 1;
    if (!pages.has(pageNum)) {
      pages.set(pageNum, []);
    }
    pages.get(pageNum)!.push(block.Text!.trim());

    if (typeof block.Confidence === 'number' && !Number.isNaN(block.Confidence)) {
      confidenceSum += block.Confidence;
      confidenceCount += 1;
    }
  }

  const sortedPageNumbers = Array.from(pages.keys()).sort((a, b) => a - b);
  const text = sortedPageNumbers.map((p) => pages.get(p)!.join('\n')).join('\n\n--- PAGE BREAK ---\n\n');
  const avgConfidence = confidenceCount > 0 ? Number((confidenceSum / confidenceCount).toFixed(2)) : 0;

  return {
    text,
    avgConfidence,
    pageCount: sortedPageNumbers.length,
    charCount: text.length,
    lineCount: lineBlocks.length
  };
}
