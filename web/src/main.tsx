import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ApiError } from '@/lib/api';
import { ToastProvider } from '@/components/toast';
import { handleSessionEnded, ME_KEY } from '@/features/auth/auth-api';
import { App } from './App';
import '@fontsource-variable/inter';
import './theme.css';
import './index.css';
import { installInteractions } from '@/components/interactions';

installInteractions();

// A 401 anywhere means the session ended (expired, or signed out elsewhere): go back to the sign-in page.
const onError = (error: unknown) => {
  if (error instanceof ApiError && error.code === 'UNAUTHENTICATED') handleSessionEnded(queryClient);
  // A 403 may mean an administrator changed this user's access: reload it so the menus match.
  if (error instanceof ApiError && error.code === 'FORBIDDEN') void queryClient.invalidateQueries({ queryKey: ME_KEY });
};

const queryClient: QueryClient = new QueryClient({
  queryCache: new QueryCache({ onError }),
  mutationCache: new MutationCache({ onError }),
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      refetchOnWindowFocus: false,
      // Retry network blips, not 4xx answers.
      retry: (count, error) => count < 2 && !(error instanceof ApiError && error.status >= 400 && error.status < 500),
    },
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <ToastProvider>
          <App />
        </ToastProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
