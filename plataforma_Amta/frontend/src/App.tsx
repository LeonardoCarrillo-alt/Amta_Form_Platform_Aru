import { BrowserRouter } from 'react-router-dom'
import { MockApiPanel } from './features/demo/MockApiPanel'
import { AppRoutes } from './routes'
import { isUsingMockApi } from './services/apiContext'

function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
      {isUsingMockApi && <MockApiPanel />}
    </BrowserRouter>
  )
}

export default App
