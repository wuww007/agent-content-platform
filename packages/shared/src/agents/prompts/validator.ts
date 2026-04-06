import { ChapterContent, SearchResult } from '../state.js';

export function validateChapterPrompt(chapter: ChapterContent, searchResults: SearchResult[]): string {
  return `You are a technical reviewer validating a tutorial chapter.

Chapter Title: ${chapter.title}

Chapter Content:
${chapter.content.substring(0, 2000)}...

Reference Materials:
${searchResults.slice(0, 5).map(r => `- ${r.title}`).join('\n')}

Review the chapter for:
1. ACCURACY: Are technical facts correct?
2. COMPLETENESS: Are key concepts fully explained?
3. CLARITY: Is the writing clear and easy to follow?
4. CODE QUALITY: Are code examples correct and well-commented?

Return your response in this JSON format:
{
  "isPass": true/false,
  "issues": [
    {
      "type": "accuracy|completeness|clarity|code_quality",
      "severity": "error|warning",
      "description": "Description of the issue",
      "suggestion": "How to fix it"
    }
  ]
}`;
}
