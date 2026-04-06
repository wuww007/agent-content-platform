import { ChapterOutline, SearchResult } from '../state.js';

export function writeChapterPrompt(outline: ChapterOutline, searchResults: SearchResult[]): string {
  const sourcesText = searchResults.slice(0, 3).map(r => `- ${r.title}: ${r.url}`).join('\n');
  return `Write a comprehensive tutorial chapter based on the following outline:

Title: ${outline.title}
Description: ${outline.description}
Key Points to Cover: ${outline.keyPoints.join(', ')}

Reference Materials:
${sourcesText}

Requirements:
1. Write in clear, educational Markdown format
2. Include practical code examples where applicable
3. Explain concepts progressively
4. Do NOT include exercises or quizzes
5. Code should be production-ready with comments
6. Total length: approximately ${outline.estimatedReadTime} minutes of reading

Return your response in this JSON format:
{
  "title": "Chapter Title",
  "content": "Full markdown content...",
  "codeBlocks": [
    {
      "language": "typescript",
      "code": "const example = 'code here';",
      "description": "What this code demonstrates"
    }
  ]
}`;
}
