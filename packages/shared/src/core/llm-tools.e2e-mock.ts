import type { ModelConfig } from './model-factory.js';

function extractText(prompt: unknown): string {
  if (typeof prompt === 'string') return prompt;
  if (Array.isArray(prompt)) {
    return prompt
      .map((m) => (typeof m === 'string' ? m : (m as { content?: string }).content || ''))
      .join('\n');
  }
  if (prompt && typeof prompt === 'object') {
    return (prompt as { content?: string; text?: string }).content || (prompt as { text?: string }).text || '';
  }
  return '';
}

export function createE2eMockModel(
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _config: ModelConfig
) {
  return {
    async invoke(prompt: unknown) {
      const text = extractText(prompt).toLowerCase();

      if (text.includes('generate 3-5 search queries') || text.includes('search queries')) {
        return { content: '["React tutorial", "React best practices", "React examples"]' };
      }

      if (
        text.includes('课程主题') ||
        text.includes('topic') ||
        text.includes('生成一个简洁、有吸引力的课程主题')
      ) {
        return { content: 'React 前端开发实战课程' };
      }

      if (text.includes('review') || text.includes('评估') || text.includes('evaluate')) {
        return { content: JSON.stringify({ approved: true, feedback: '' }) };
      }

      if (text.includes('validate') || text.includes('验证')) {
        return { content: JSON.stringify({ isValid: true, issues: [] }) };
      }

      return { content: 'mock response' };
    },

    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    withStructuredOutput(_schema: unknown, _options?: unknown) {
      return {
        async invoke(prompt: unknown) {
          const text = extractText(prompt).toLowerCase();

          if (
            text.includes('澄清问题') ||
            text.includes('clarification') ||
            text.includes('question')
          ) {
            return {
              questions: [
                {
                  id: 'q1',
                  text: '你的学习目标是什么？',
                  type: 'text',
                },
              ],
            };
          }

          if (text.includes('方案') || text.includes('scheme') || text.includes('schemes')) {
            return {
              schemes: [
                {
                  id: 'scheme-1',
                  title: 'React 入门到实战',
                  description: '系统学习 React',
                  targetAudience: '前端开发者',
                  learningObjectives: ['掌握 React'],
                  estimatedDuration: '8小时',
                  prerequisites: [],
                  searchKeywords: ['React', 'frontend'],
                },
              ],
            };
          }

          return {
            chapters: [
              {
                order: 1,
                title: 'Chapter 1',
                description: 'Desc',
                keyPoints: ['KP1'],
                estimatedReadTime: 10,
              },
            ],
          };
        },
      };
    },
  };
}

export function createOutlineLLM() {
  return {
    async invoke() {
      return {
        chapters: Array.from({ length: 8 }, (_, i) => ({
          order: i + 1,
          title: `Chapter ${i + 1}`,
          description: `Desc ${i + 1}`,
          keyPoints: ['KP1', 'KP2'],
          estimatedReadTime: 10,
        })),
      };
    },
  };
}

export function createChapterLLM() {
  return {
    async invoke() {
      return {
        content: '# Test Chapter\n\nThis is test content. ' + 'x'.repeat(300),
        codeBlocks: [
          {
            language: 'typescript',
            code: "console.log('hello');",
            description: 'Example',
          },
        ],
      };
    },
  };
}

export function createSectionsOutlineLLM() {
  return {
    async invoke() {
      return {
        sections: [
          {
            id: 's1',
            title: 'Section 1',
            description: 'Desc',
            keyPoints: ['KP1'],
            targetLength: 500,
          },
          {
            id: 's2',
            title: 'Section 2',
            description: 'Desc',
            keyPoints: ['KP2'],
            targetLength: 500,
          },
        ],
      };
    },
  };
}

export function createSectionContentLLM() {
  return {
    async invoke() {
      return {
        content: 'Test section content. ' + 'x'.repeat(400),
        codeBlocks: [
          {
            language: 'typescript',
            code: 'const x = 1;',
            description: 'Example',
          },
        ],
      };
    },
  };
}

export function createSectionContinuationLLM() {
  return {
    async invoke() {
      return {
        content: 'Continued content. ' + 'x'.repeat(200),
        codeBlocks: [
          {
            language: 'typescript',
            code: 'const y = 2;',
            description: 'Cont',
          },
        ],
      };
    },
  };
}
