interface OutlineInput {
  order: number;
  title: string;
  description: string;
  keyPoints: string[];
}

interface SearchResultInput {
  title: string;
  url: string;
  snippet: string;
}

export function writeChapterPrompt(outline: OutlineInput, searchResults: SearchResultInput[]): string {
  const sourcesText = searchResults.slice(0, 2).map(r => `- ${r.title}: ${r.url}`).join('\n');
  return `SUMMARY ONLY (MAX 50 words): ${outline.title}

Points: ${outline.keyPoints.slice(0, 2).join(', ')}

RULES:
- 2 bullet points max
- 2 lines code max
- MUST fit in 500 tokens

JSON:
{"title":"${outline.title}","content":"## ${outline.title}\\n\\n- P1\\n- P2\\n\`\`\`\\ncode\\n\`\`\`","codeBlocks":[]}`;
}
