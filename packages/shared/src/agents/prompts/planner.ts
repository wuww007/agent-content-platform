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

interface SchemeInfo {
  title?: string;
  description?: string;
  targetAudience?: string;
  learningObjectives?: string[];
  estimatedDuration?: string;
  prerequisites?: string[];
}

export function createOutlinePrompt(topic: string, searchResults: SearchResultInput[], scheme?: SchemeInfo): string {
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

  // 构建 scheme 信息部分
  const schemeSection = scheme ? `
## Tutorial Requirements (IMPORTANT)

Based on the selected tutorial scheme:

**Title**: ${scheme.title || topic}
**Description**: ${scheme.description || 'N/A'}
**Target Audience**: ${scheme.targetAudience || 'General learners'}
**Learning Objectives**:
${scheme.learningObjectives?.map(obj => `- ${obj}`).join('\n') || '- Master the core concepts'}
**Estimated Duration**: ${scheme.estimatedDuration || 'Self-paced'}
**Prerequisites**:
${scheme.prerequisites?.map(pre => `- ${pre}`).join('\n') || '- None'}

Your outline MUST align with these requirements. Ensure all learning objectives are covered.
` : '';

  return `You are an expert curriculum designer creating a comprehensive tutorial on "${topic}".${schemeSection}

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

Guidelines for chapter count based on tutorial scope:
${scheme?.estimatedDuration ? estimateChapterCount(scheme.estimatedDuration) : `- Simple topics: 6-8 chapters
- Moderate complexity: 10-12 chapters
- Complex/comprehensive topics: 15-20 chapters (e.g., React, Vue, Node.js)`}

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
 * 根据预估时长估算章节数量
 */
function estimateChapterCount(duration: string): string {
  // 解析时长字符串，如 "8小时", "6-10小时", "12+小时"
  const hoursMatch = duration.match(/(\d+)/);
  if (!hoursMatch) {
    return `- Estimated chapters: 10-15 (based on complexity)`;
  }

  const hours = parseInt(hoursMatch[1]);

  if (hours <= 4) {
    return `- Short tutorial (${hours} hours): 6-8 chapters\n- Each chapter: 5-8 minutes reading time`;
  } else if (hours <= 8) {
    return `- Medium tutorial (${hours} hours): 10-14 chapters\n- Each chapter: 5-8 minutes reading time`;
  } else if (hours <= 12) {
    return `- Comprehensive tutorial (${hours} hours): 15-20 chapters\n- Each chapter: 5-8 minutes reading time`;
  } else {
    return `- Deep dive tutorial (${hours}+ hours): 20-30 chapters\n- Each chapter: 5-8 minutes reading time`;
  }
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
  searchResults: Array<{ title: string; snippet: string; isOfficial?: boolean; sourceType?: SourceType }>,
  scheme?: SchemeInfo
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

  // 构建 scheme 信息部分
  const schemeSection = scheme ? `
## Tutorial Requirements (MUST ALIGN WITH)

**Title**: ${scheme.title || topic}
**Target Audience**: ${scheme.targetAudience || 'General learners'}
**Learning Objectives**:
${scheme.learningObjectives?.map(obj => `- ${obj}`).join('\n') || '- Master the core concepts'}
**Estimated Duration**: ${scheme.estimatedDuration || 'Self-paced'}
**Prerequisites**:
${scheme.prerequisites?.map(pre => `- ${pre}`).join('\n') || '- None'}
` : '';

  return `You are an expert curriculum designer. Please redesign the tutorial outline for "${topic}" based on the review feedback.

## Current Outline (with issues)

${oldChaptersText}

## Review Feedback (REQUIRED CHANGES)

${issuesText}

## Reference Sources

${sourcesText}
${schemeSection}
## Revision Guidelines

1. **Address ALL issues** mentioned in the review feedback
2. **Align with requirements**: Ensure the outline meets all tutorial requirements above
3. **Maintain structure**: Keep the chapter count reasonable${scheme ? estimateChapterCount(scheme.estimatedDuration || '') : ' (6-20 chapters based on complexity)'}
4. **Improve granularity**: Split chapters that are too broad, merge chapters that are too narrow
5. **Progressive learning**: Ensure each chapter builds upon previous ones
6. **Bite-sized**: Each chapter should be 5-8 minutes reading time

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
