/**
 * E2E Mock LLM Factory
 *
 * Provides mock LLM responses for fullstack e2e tests.
 * This module is injected via setModelFactory() when the e2e worker starts,
 * allowing the worker to run real LangGraph logic with deterministic mock data.
 *
 * Usage (in e2e-worker entry point):
 *   import { setModelFactory } from '@agent/shared';
 *   import { createE2eModelFactory } from './e2e-llm-mock.js';
 *   setModelFactory(createE2eModelFactory());
 */

import type { ModelFactory } from '@agent/shared';

// --- Mock data factories ---

function createMockOutline() {
  return {
    chapters: [
      { order: 1, title: 'Introduction to React', description: 'Learn the basics of React and set up your development environment', keyPoints: ['React fundamentals', 'JSX syntax', 'Dev environment'], estimatedReadTime: 30 },
      { order: 2, title: 'Components and Props', description: 'Understanding React components and how data flows between them', keyPoints: ['Function components', 'Props drilling', 'Component composition'], estimatedReadTime: 45 },
      { order: 3, title: 'State and Lifecycle', description: 'Managing component state and understanding the React lifecycle', keyPoints: ['useState hook', 'useEffect hook', 'State updates'], estimatedReadTime: 60 },
      { order: 4, title: 'Event Handling', description: 'How to handle user events in React applications', keyPoints: ['Synthetic events', 'Event handlers', 'Form handling'], estimatedReadTime: 40 },
      { order: 5, title: 'Conditional Rendering', description: 'Techniques for showing and hiding content based on state', keyPoints: ['Ternary operators', 'Logical &&', 'Early returns'], estimatedReadTime: 25 },
      { order: 6, title: 'Lists and Keys', description: 'Rendering collections of data in React', keyPoints: ['map() rendering', 'Key prop', 'Index as key'], estimatedReadTime: 30 },
      { order: 7, title: 'Hooks Deep Dive', description: 'Advanced usage of React hooks for complex state management', keyPoints: ['Custom hooks', 'useReducer', 'useCallback'], estimatedReadTime: 60 },
      { order: 8, title: 'Building a Complete App', description: 'Putting it all together to build a real-world application', keyPoints: ['Project structure', 'State management', 'Best practices'], estimatedReadTime: 90 },
    ],
  };
}

function createMockChapter() {
  return {
    content: `# Chapter Title\n\nThis is the chapter content. It contains enough text to meet validation requirements. The content is written in Markdown format with proper headings, paragraphs, and structured information.\n\n## Section 1\n\nHere is some content for section 1 with detailed explanations and examples.\n\n## Section 2\n\nMore content for section 2 covering additional topics and concepts.\n`,
    codeBlocks: [
      {
        language: 'typescript',
        code: 'const greeting = "Hello, React!";\nconsole.log(greeting);',
        description: 'Example TypeScript code',
      },
    ],
  };
}

function createMockSectionsOutline() {
  return {
    sections: [
      { id: 's1', title: 'Getting Started', keyPoints: ['Installation', 'First component'], targetLength: 500 },
      { id: 's2', title: 'Core Concepts', keyPoints: ['Props', 'State', 'Events'], targetLength: 800 },
      { id: 's3', title: 'Advanced Patterns', keyPoints: ['Custom hooks', 'Context'], targetLength: 600 },
    ],
  };
}

function createMockSectionContent() {
  return {
    content: `Section content here. This is the main body of the section with sufficient length to pass any minimum content validation. The content includes explanations, examples, and practical guidance for the reader.\n\n## Key Concepts\n\n- Concept 1: Explanation and examples\n- Concept 2: More details and use cases\n\nThis section provides comprehensive coverage of the topic.`,
    codeBlocks: [
      {
        language: 'typescript',
        code: 'const example = true;',
        description: 'Example code block',
      },
    ],
  };
}

function createMockSearchResults() {
  return JSON.stringify([
    {
      id: 'sr1',
      title: 'React Official Documentation',
      url: 'https://react.dev',
      snippet: 'The official React documentation covering all core concepts.',
      sourceType: 'OFFICIAL' as const,
      isOfficial: true,
      domainScore: 100,
    },
    {
      id: 'sr2',
      title: 'React TypeScript Guide',
      url: 'https://react.dev/learn/typescript',
      snippet: 'Learn how to use TypeScript with React effectively.',
      sourceType: 'EDUCATIONAL' as const,
      isOfficial: false,
      domainScore: 90,
    },
  ]);
}

function createMockPlannerResults() {
  return [
    { title: 'React Official Documentation', url: 'https://react.dev', snippet: 'Official React docs', isOfficial: true, sourceType: 'OFFICIAL' as const, domainScore: 100 },
    { title: 'React TypeScript Guide', url: 'https://react.dev/learn/typescript', snippet: 'TypeScript with React', isOfficial: true, sourceType: 'EDUCATIONAL' as const, domainScore: 95 },
  ];
}

function createMockOutlineReview() {
  return {
    isValid: true,
    issues: [],
    overallFeedback: 'The outline looks good. Well structured with appropriate depth.',
  };
}

function createMockChapterReview() {
  return {
    isValid: true,
    issues: [],
    overallFeedback: 'Chapter content meets quality standards.',
  };
}

function createMockSectionReview() {
  return {
    isValid: true,
    issues: [],
    overallFeedback: 'Section content is well written.',
  };
}

function createMockQuestions() {
  return JSON.stringify({
    questions: [
      {
        id: 'q1',
        text: 'What is your React experience level?',
        type: 'single_choice' as const,
        options: [
          { value: 'beginner', label: 'Complete beginner' },
          { value: 'intermediate', label: 'Some experience' },
          { value: 'advanced', label: 'Expert level' },
        ],
      },
      {
        id: 'q2',
        text: 'What topics are you most interested in?',
        type: 'text' as const,
      },
    ],
  });
}

function createMockSchemes() {
  return JSON.stringify({
    schemes: [
      {
        id: 'scheme-1',
        title: 'Beginner React Course',
        description: 'A comprehensive course for React beginners covering all fundamentals.',
        targetAudience: 'beginner',
        learningObjectives: ['Understand React basics', 'Build simple apps', 'Use hooks'],
        estimatedDuration: '10 hours',
        prerequisites: ['Basic JavaScript knowledge'],
        searchKeywords: ['react', 'beginner', 'javascript'],
      },
      {
        id: 'scheme-2',
        title: 'Advanced React Patterns',
        description: 'Deep dive into advanced React patterns and best practices.',
        targetAudience: 'intermediate',
        learningObjectives: ['Master hooks', 'Custom patterns', 'Performance optimization'],
        estimatedDuration: '15 hours',
        prerequisites: ['React basics', 'JavaScript proficiency'],
        searchKeywords: ['react', 'advanced', 'patterns'],
      },
    ],
  });
}

/**
 * Creates an E2E mock model that returns deterministic structured data.
 * The mock implements the same interface as the real Anthropic client
 * but returns fixed data suitable for e2e testing.
 */
export function createE2eModelFactory(): ModelFactory {
  return () => {
    const mockInvoke = async (input: { prompt?: string; messages?: Array<{content: string | Array<unknown>}> }): Promise<{ content: string }> => {
      const messageContent = input.messages?.[0]?.content ?? '';

      // Determine response based on the content of the prompt/messages
      if (typeof messageContent === 'string') {
        const lower = messageContent.toLowerCase();

        // Clarification questions
        if (lower.includes('clarification') || lower.includes('question')) {
          return { content: createMockQuestions() };
        }

        // Proposed schemes
        if (lower.includes('scheme') || lower.includes('propose') || lower.includes('alternative')) {
          return { content: createMockSchemes() };
        }

        // Outline review
        if (lower.includes('outline') && (lower.includes('review') || lower.includes('valid'))) {
          return { content: JSON.stringify(createMockOutlineReview()) };
        }

        // Chapter review
        if (lower.includes('chapter') && (lower.includes('review') || lower.includes('valid'))) {
          return { content: JSON.stringify(createMockChapterReview()) };
        }

        // Section review
        if (lower.includes('section') && (lower.includes('review') || lower.includes('valid'))) {
          return { content: JSON.stringify(createMockSectionReview()) };
        }

        // Search results for planner
        if (lower.includes('planner') || lower.includes('search result')) {
          return {
            content: JSON.stringify(createMockPlannerResults()),
          };
        }

        // Outline generation
        if (lower.includes('outline') || lower.includes('chapter')) {
          return { content: JSON.stringify(createMockOutline()) };
        }

        // Chapter content
        if (lower.includes('chapter') && (lower.includes('content') || lower.includes('write'))) {
          return { content: JSON.stringify(createMockChapter()) };
        }

        // Sections outline
        if (lower.includes('section') && (lower.includes('outline') || lower.includes('break down'))) {
          return { content: JSON.stringify(createMockSectionsOutline()) };
        }

        // Section content
        if (lower.includes('section') && lower.includes('content')) {
          return { content: JSON.stringify(createMockSectionContent()) };
        }

        // Research results
        if (lower.includes('search') || lower.includes('web') || lower.includes('result')) {
          return { content: createMockSearchResults() };
        }
      }

      // Default fallback
      return { content: JSON.stringify({ chapters: createMockOutline().chapters.slice(0, 2) }) };
    };

    return {
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      withStructuredOutput: (_schema: unknown) => ({
        invoke: mockInvoke,
      }),
      invoke: mockInvoke,
    } as unknown as import('@langchain/anthropic').ChatAnthropic;
  };
}
