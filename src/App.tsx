import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { Toaster } from "sonner";
import { defaultFactoryClient, FactoryClientProvider, type FactoryClient } from "./api";
import { Workspace } from "./components/Workspace";
import { ThemeProvider, useTheme } from "./lib/theme";

function ThemedToaster() {
  const { theme } = useTheme();
  return <Toaster theme={theme} position="bottom-right" richColors closeButton />;
}

export interface AppProps {
  client?: FactoryClient;
  queryClient?: QueryClient;
}

export function App({ client = defaultFactoryClient, queryClient }: AppProps = {}) {
  const [defaultQueryClient] = useState(
    () =>
      queryClient ??
      new QueryClient({
        defaultOptions: {
          queries: {
            retry: false,
            refetchOnWindowFocus: false,
          },
        },
      }),
  );

  return (
    <ThemeProvider>
      <QueryClientProvider client={defaultQueryClient}>
        <FactoryClientProvider client={client}>
          <Workspace />
          <ThemedToaster />
        </FactoryClientProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}
