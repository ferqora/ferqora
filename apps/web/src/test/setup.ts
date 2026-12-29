import '@testing-library/jest-dom/vitest';
import { configure } from '@testing-library/react';

configure({ asyncUtilTimeout: 4000 });

if (typeof window !== 'undefined') {
  window.scrollTo = () => {};
}
