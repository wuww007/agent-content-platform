import { describe, it, expect, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { render } from '../../../../utils/render-page';
import { setReviewResponse } from '../../../../mocks/handlers';
import { mockPush, setMockParams, resetNavigationMocks } from '../../../../mocks/navigation';
import { createReview } from '../../../../mocks/factories';
import ReviewDetailPage from '../../../../../app/admin/reviews/[id]/page';

describe('Admin ReviewDetail Page', () => {
  beforeEach(() => {
    resetNavigationMocks();
    setMockParams({ id: 'rev-1' });
  });

  it('shows only approve and regenerate-content buttons in CHAPTER_REVIEW', async () => {
    setReviewResponse(createReview({ stage: 'CHAPTER_REVIEW' }));
    render(<ReviewDetailPage />);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: '通过' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: '重新生成内容' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: '拒绝' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: '重新生成' })).not.toBeInTheDocument();
    });
  });

  it('shows all three buttons in OUTLINE_REVIEW', async () => {
    setReviewResponse(createReview({ stage: 'OUTLINE_REVIEW', reviewData: { chapters: [] } }));
    render(<ReviewDetailPage />);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: '通过' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: '重新生成' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: '拒绝' })).toBeInTheDocument();
    });
  });
});
