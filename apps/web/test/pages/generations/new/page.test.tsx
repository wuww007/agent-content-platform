import { describe, it, expect, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { render } from '../../../utils/render-page';
import { server } from '../../../mocks/server';
import { http, HttpResponse } from 'msw';
import { setWorkerHealthy } from '../../../mocks/handlers';
import { mockPush } from '../../../mocks/navigation';
import CreateCoursePage from '../../../../app/generations/new/page';

describe('CreateCourse Page', () => {
  beforeEach(() => {
    setWorkerHealthy(true);
    mockPush.mockClear();
  });

  it('renders form elements', async () => {
    render(<CreateCoursePage />);
    await waitFor(() => {
      expect(screen.getByTestId('skill-input')).toBeInTheDocument();
      expect(screen.getByTestId('audience-input')).toBeInTheDocument();
      expect(screen.getByTestId('submit-btn')).toBeInTheDocument();
    });
  });

  it('disables submit when worker is not healthy', async () => {
    setWorkerHealthy(false);
    render(<CreateCoursePage />);
    await waitFor(() => {
      const btn = screen.getByTestId('submit-btn');
      expect(btn).toBeDisabled();
      // Button shows "开始生成" but has a title explaining why it's disabled
      expect(btn).toHaveTextContent('开始生成');
      expect(btn).toHaveAttribute('title', 'Worker 未运行，无法创建任务');
    });
  });

  it('submits form and navigates on success', async () => {
    const { user } = render(<CreateCoursePage />);
    await waitFor(() => expect(screen.getByTestId('submit-btn')).not.toBeDisabled());

    await user.type(screen.getByTestId('skill-input'), 'Learn React');
    await user.clear(screen.getByTestId('audience-input'));
    await user.type(screen.getByTestId('audience-input'), 'beginners');

    await user.click(screen.getByTestId('submit-btn'));

    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith('/generations/gen-new');
    });
  });

  it('shows toast on 503 response', async () => {
    server.use(
      http.post('/api/generate', () => {
        return HttpResponse.json({}, { status: 503 });
      })
    );

    const { user } = render(<CreateCoursePage />);
    await waitFor(() => expect(screen.getByTestId('submit-btn')).not.toBeDisabled());

    await user.type(screen.getByTestId('skill-input'), 'Learn React');
    await user.click(screen.getByTestId('submit-btn'));

    await waitFor(() => {
      expect(screen.getByText('Worker 未运行，请联系管理员启动')).toBeInTheDocument();
    });
  });
});
