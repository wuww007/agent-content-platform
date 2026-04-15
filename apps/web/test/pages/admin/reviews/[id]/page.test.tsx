import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { render } from '../../../../utils/render-page';
import { setReviewResponse } from '../../../../mocks/handlers';
import { server } from '../../../../mocks/server';
import { mockPush, setMockParams, resetNavigationMocks } from '../../../../mocks/navigation';
import { createReview } from '../../../../mocks/factories';
import ReviewDetailPage from '../../../../../app/admin/reviews/[id]/page';

describe('Admin ReviewDetail Page', () => {
  beforeEach(() => {
    resetNavigationMocks();
    setMockParams({ id: 'rev-1' });
  });

  afterEach(() => {
    vi.restoreAllMocks();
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

  it('blocks regenerate in CHAPTER_REVIEW when comment is empty', async () => {
    const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {});
    setReviewResponse(createReview({ stage: 'CHAPTER_REVIEW' }));
    const { user } = render(<ReviewDetailPage />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: '重新生成内容' })).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: '重新生成内容' }));

    expect(alertSpy).toHaveBeenCalledWith('重新生成需要提供修改意见');
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('calls API with correct action and comment on button click', async () => {
    let capturedBody: any;
    server.use(
      http.post('/api/admin/reviews/:id/action', async ({ request }) => {
        capturedBody = await request.json();
        return HttpResponse.json({ success: true });
      })
    );

    setReviewResponse(createReview({ stage: 'CHAPTER_REVIEW' }));
    const { user } = render(<ReviewDetailPage />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: '通过' })).toBeInTheDocument();
    });

    await user.type(screen.getByLabelText('审核意见'), 'Looks good');
    await user.click(screen.getByRole('button', { name: '通过' }));

    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith('/admin/reviews');
      expect(capturedBody).toEqual({ action: 'APPROVE', comment: 'Looks good' });
    });
  });

  it('shows all three buttons in RESEARCH_REVIEW', async () => {
    setReviewResponse(createReview({ stage: 'RESEARCH_REVIEW', reviewData: { searchResults: [] } }));
    render(<ReviewDetailPage />);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: '通过' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: '重新生成' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: '拒绝' })).toBeInTheDocument();
    });
  });

  it('shows all three buttons in EXERCISE_REVIEW', async () => {
    setReviewResponse(createReview({ stage: 'EXERCISE_REVIEW', reviewData: { exercises: [] } }));
    render(<ReviewDetailPage />);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: '通过' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: '重新生成' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: '拒绝' })).toBeInTheDocument();
    });
  });

  it('shows processed state and force-resume for APPROVE', async () => {
    setReviewResponse(
      createReview({
        action: 'APPROVE',
        reviewedBy: 'admin',
        reviewedAt: new Date().toISOString(),
      })
    );
    render(<ReviewDetailPage />);

    await waitFor(() => {
      expect(screen.getByText('已通过')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: '强制继续流程' })).toBeInTheDocument();
    });
  });
});
