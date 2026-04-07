interface SearchResultInput {
  title: string;
  url: string;
  snippet: string;
}

export function createOutlinePrompt(topic: string, searchResults: SearchResultInput[]): string {
  const sourcesText = searchResults.map((r, i) => `${i + 1}. ${r.title}\n   ${r.snippet}`).join('\n\n');
  return `You are an expert curriculum designer creating a comprehensive tutorial on "${topic}".

Research sources:
${sourcesText}

Analyze the topic complexity and research sources above to determine the optimal number of chapters.

Guidelines for chapter count:
- Simple topics: 4-5 chapters
- Moderate complexity: 6-8 chapters
- Complex/comprehensive topics: 8-10 chapters

Each chapter should:
- Cover one major concept or skill
- Build upon previous chapters (progressive learning)
- Have estimated reading time of 10-15 minutes
- Include 3-5 specific key points to learn

Avoid:
- Creating too many superficial chapters
- Making chapters too long (>20 min reading time)
- Skipping fundamental concepts
- Including irrelevant or tangential topics

Return your response in this JSON format:
{
  "chapters": [
    {
      "order": 1,
      "title": "Chapter Title",
      "description": "Brief description of what this chapter covers",
      "keyPoints": ["key point 1", "key point 2", "key point 3"],
      "estimatedReadTime": 12
    }
  ]
}`;
}
