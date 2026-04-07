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
- Simple topics: 6-8 chapters
- Moderate complexity: 10-12 chapters
- Complex/comprehensive topics: 15-20 chapters (e.g., React, Vue, Node.js)

Each chapter should:
- Cover ONE specific concept or sub-topic (granular approach)
- Build upon previous chapters (progressive learning)
- Have estimated reading time of 5-8 minutes (bite-sized learning)
- Include 2-3 specific key points to learn (focused scope)

Avoid:
- Creating chapters that cover multiple major concepts
- Making chapters too long (>10 min reading time)
- Combining unrelated topics into one chapter
- Skipping fundamental concepts
- Including irrelevant or tangential topics

IMPORTANT: When in doubt, prefer MORE chapters with NARROWER scope rather than fewer chapters with broader scope. This improves learning retention and allows learners to progress in small, achievable steps.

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
