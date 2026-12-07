import { BrowserRouter } from 'react-router-dom'
import { AuthProvider } from './features/auth/AuthProvider'
import { MockApiPanel } from './features/demo/MockApiPanel'
import { AppRoutes } from './routes'
import { isUsingMockApi } from './services/apiContext'

function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppRoutes />
        {isUsingMockApi && <MockApiPanel />}
      </AuthProvider>
    </BrowserRouter>
  )
}

export default App
