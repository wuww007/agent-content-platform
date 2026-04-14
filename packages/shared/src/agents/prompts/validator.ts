interface ChapterInput {
  order: number;
  title: string;
  content: string;
  codeBlocks: { language: string; code: string; description?: string }[];
}

interface SearchResultInput {
  title: string;
  url: string;
  snippet: string;
}

export function validateChapterPrompt(chapter: ChapterInput, searchResults: SearchResultInput[]): string {
  const previewLength = 1500;
  const needsOmission = chapter.content.length > previewLength * 2;
  const contentStart = chapter.content.substring(0, previewLength);
  const contentEnd = needsOmission
    ? chapter.content.substring(chapter.content.length - previewLength)
    : chapter.content.substring(previewLength);

  let contentBlock: string;
  if (!needsOmission) {
    contentBlock = `Chapter Content:\n${chapter.content}`;
  } else {
    contentBlock = `Chapter Content (beginning ~${previewLength} chars):\n${contentStart}\n\n... [middle content omitted] ...\n\nChapter Content (ending ~${previewLength} chars):\n${contentEnd}`;
  }

  return `You are a technical reviewer validating a tutorial chapter.

Chapter Title: ${chapter.title}

${contentBlock}

Reference Materials:
${searchResults.slice(0, 5).map(r => `- ${r.title}`).join('\n')}

Review the chapter for:
1. ACCURACY: Are technical facts correct?
2. COMPLETENESS: Are key concepts fully explained? Pay special attention to whether the ENDING of the chapter feels complete — avoid false passes if the content appears to cut off mid-topic.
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
