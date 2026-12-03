// Punto de entrada de recorder-demo.html (solo desarrollo).
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RecorderDemo } from './RecorderDemo'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RecorderDemo />
  </StrictMode>,
)
