import { StrictMode, type ReactElement } from 'react'
import { createRoot } from 'react-dom/client'

function App(): ReactElement {
  return <h1>Point Cloud App</h1>
}

const rootElement = document.getElementById('root')

if (!rootElement) {
  throw new Error('Не найден корневой элемент #root')
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>
)
