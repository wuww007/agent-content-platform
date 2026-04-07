interface SearchResultInput {
  title: string;
  url: string;
  snippet: string;
}

export function createOutlinePrompt(topic: string, searchResults: SearchResultInput[]): string {
  const sourcesText = searchResults.map((r, i) => `${i + 1}. ${r.title}\n   ${r.snippet}`).join('\n\n');
  return `You are an expert curriculum designer creating a tutorial on "${topic}".

Based on the following research sources, design a focused 2-3 chapter learning path:

${sourcesText}

Create a concise outline with the following requirements:
1. Start with fundamentals, progress to advanced topics
2. Each chapter should build upon previous ones
3. Focus on core concepts - avoid excessive detail
4. Estimated reading time per chapter: 10-15 minutes

Return your response in this JSON format:
{
  "chapters": [
    {
      "order": 1,
      "title": "Chapter Title",
      "description": "Brief description of what this chapter covers",
      "keyPoints": ["key point 1", "key point 2"],
      "estimatedReadTime": 12
    }
  ]
}`;
}
