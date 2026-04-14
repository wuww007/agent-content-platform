import { render as rtlRender } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';

export function render(ui: ReactElement) {
  return {
    ...rtlRender(ui),
    user: userEvent.setup(),
  };
}
