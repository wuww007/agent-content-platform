import { vi } from "vitest";

const createMockChapter = (order: number) => ({
  order,
  title: `Chapter ${order}`,
  description: `Description for chapter ${order}`,
  keyPoints: [`Key point 1 for chapter ${order}`, `Key point 2 for chapter ${order}`],
  estimatedReadTime: 10,
});

export const createOutlineLLM = vi.fn().mockReturnValue({
  invoke: vi.fn().mockResolvedValue({
    chapters: Array.from({ length: 8 }, (_, i) => createMockChapter(i + 1)),
  }),
});

export const createChapterLLM = vi.fn().mockReturnValue({
  invoke: vi.fn().mockResolvedValue({
    content: "# Test Chapter\n\nThis is test content for the chapter. It has enough text to meet any minimum length requirements that might be imposed by the validation logic.",
    codeBlocks: [
      {
        language: "typescript",
        code: "console.log('hello');",
        description: "Example code",
      },
    ],
  }),
});

export const createSectionsOutlineLLM = vi.fn().mockReturnValue({
  invoke: vi.fn().mockResolvedValue({
    sections: [
      {
        id: "section-1",
        title: "Test Section",
        description: "Test section description",
        keyPoints: ["Key point 1", "Key point 2"],
        targetLength: 500,
      },
      {
        id: "section-2",
        title: "Test Section 2",
        description: "Test section description 2",
        keyPoints: ["Key point 3", "Key point 4"],
        targetLength: 500,
      },
      {
        id: "section-3",
        title: "Test Section 3",
        description: "Test section description 3",
        keyPoints: ["Key point 5", "Key point 6"],
        targetLength: 500,
      },
    ],
  }),
});

export const createSectionContentLLM = vi.fn().mockReturnValue({
  invoke: vi.fn().mockResolvedValue({
    content: "Test section content with sufficient length to meet any validation requirements.",
    codeBlocks: [
      {
        language: "typescript",
        code: "const x = 1;",
        description: "Example code block",
      },
    ],
  }),
});

export const createSectionContinuationLLM = vi.fn().mockReturnValue({
  invoke: vi.fn().mockResolvedValue({
    content: "Continued section content to complete the truncated output.",
    codeBlocks: [
      {
        language: "typescript",
        code: "const y = 2;",
        description: "Continuation code block",
      },
    ],
  }),
});
