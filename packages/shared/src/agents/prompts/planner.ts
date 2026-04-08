import { SourceType } from '@prisma/client';

interface SearchResultInput {
  title: string;
  url: string;
  snippet: string;
  isOfficial: boolean;
  sourceType: SourceType;
  domainScore: number;
  matchedSource: string | null;
}

export function createOutlinePrompt(topic: string, searchResults: SearchResultInput[]): string {
  // 按可信度排序：官方 > 教育 > 其他
  const sorted = [...searchResults].sort((a, b) => {
    if (a.isOfficial && !b.isOfficial) return -1;
    if (!a.isOfficial && b.isOfficial) return 1;
    if (a.sourceType === 'EDUCATIONAL' && b.sourceType !== 'EDUCATIONAL') return -1;
    if (a.sourceType !== 'EDUCATIONAL' && b.sourceType === 'EDUCATIONAL') return 1;
    return b.domainScore - a.domainScore;
  });

  // 添加可信度标记
  const sourcesText = sorted.map((r, i) => {
    const badge = r.isOfficial ? '🏆 [官方]' :
                  r.sourceType === 'EDUCATIONAL' ? '📚 [权威]' :
                  r.sourceType === 'COMMUNITY' ? '👥 [社区]' : '';
    const sourceName = r.matchedSource ? ` [${r.matchedSource}]` : '';
    return `${i + 1}. ${badge}${sourceName} ${r.title}\n   ${r.snippet}\n   来源: ${r.url}`;
  }).join('\n\n');

  const officialCount = sorted.filter(r => r.isOfficial).length;
  const educationalCount = sorted.filter(r => r.sourceType === 'EDUCATIONAL').length;

  return `You are an expert curriculum designer creating a comprehensive tutorial on "${topic}".

## Research Sources

The following sources are RANKED BY CREDIBILITY (🏆 Official sources are the MOST TRUSTWORTHY):

${sourcesText}

Source Statistics:
- 🏆 Official sources: ${officialCount}
- 📚 Educational sources: ${educationalCount}
- Total sources: ${sorted.length}

## Guidelines

When creating the outline:

1. **Prioritize Official Sources**: Concepts and best practices from 🏆 official sources should be the foundation of your outline
2. **Cross-Reference**: Verify technical details across multiple sources, especially official documentation
3. **Be Cautious**: Community sources (👥) should be used sparingly and only when confirmed by official docs
4. **Accuracy First**: If sources conflict, always prefer the official documentation

## Chapter Design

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

## Output Format

Return your response in this JSON format:
{
  "chapters": [
    {
      "order": 1,
      "title": "Chapter Title",
      "description": "Brief description of what this chapter covers",
      "keyPoints": ["key point 1", "key point 2", "key point 3"],
      "estimatedReadTime": 7
    }
  ]
}`;
}

/**
 * 创建大纲修订Prompt（用于重新生成）
 */
export function createOutlineRevisionPrompt(
  topic: string,
  oldChapters: Array<{
    order: number;
    title: string;
    description: string;
    keyPoints: string[];
    estimatedReadTime: number;
  }>,
  reviewResult: {
    isValid: boolean;
    issues: Array<{
      type: string;
      severity: string;
      description: string;
      suggestion: string;
    }>;
  },
  searchResults: Array<{ title: string; snippet: string; isOfficial?: boolean; sourceType?: SourceType }>
): string {
  const sourcesText = searchResults
    .map((r, i) => {
      const badge = r.isOfficial ? '🏆 [官方]' : r.sourceType === 'EDUCATIONAL' ? '📚 [权威]' : '';
      return `${i + 1}. ${badge} ${r.title}\n   ${r.snippet}`;
    })
    .join('\n\n');

  const oldChaptersText = oldChapters
    .map(
      (c) =>
        `${c.order}. ${c.title}\n   描述: ${c.description}\n   要点: ${c.keyPoints.join(', ')}\n   预计时长: ${c.estimatedReadTime}分钟`
    )
    .join('\n\n');

  const issuesText = reviewResult.issues
    .map((issue) => `- [${issue.severity}] ${issue.type}: ${issue.description}\n  建议: ${issue.suggestion}`)
    .join('\n');

  return `You are an expert curriculum designer. Please redesign the tutorial outline for "${topic}" based on the review feedback.

## Current Outline (with issues)

${oldChaptersText}

## Review Feedback (REQUIRED CHANGES)

${issuesText}

## Reference Sources

${sourcesText}

## Revision Guidelines

1. **Address ALL issues** mentioned in the review feedback
2. **Maintain structure**: Keep the chapter count reasonable (6-20 chapters based on complexity)
3. **Improve granularity**: Split chapters that are too broad, merge chapters that are too narrow
4. **Progressive learning**: Ensure each chapter builds upon previous ones
5. **Bite-sized**: Each chapter should be 5-8 minutes reading time

## Output Format

Return your response in this JSON format:
{
  "chapters": [
    {
      "order": 1,
      "title": "Chapter Title",
      "description": "Brief description",
      "keyPoints": ["key point 1", "key point 2"],
      "estimatedReadTime": 7
    }
  ]
}`;
}
