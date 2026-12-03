import * as Tooltip from "@radix-ui/react-tooltip"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"

import { Estacao } from "@/layouts/Estacao"

const cliente = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } },
})

export function App() {
  return (
    <QueryClientProvider client={cliente}>
      <Tooltip.Provider>
        <Estacao />
      </Tooltip.Provider>
    </QueryClientProvider>
  )
}
