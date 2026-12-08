import { BrowserRouter } from 'react-router-dom'
import { AuthProvider } from './features/auth/AuthProvider'
import { MockApiPanel } from './features/demo/MockApiPanel'
import { AppRoutes } from './routes'
import { isUsingMockApi } from './services/apiContext'
import { defaultAuth } from './services/auth'

function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppRoutes />
        {isUsingMockApi && <MockApiPanel mode="mock" />}
        {defaultAuth?.kind === 'local' && <MockApiPanel mode="local" />}
      </AuthProvider>
    </BrowserRouter>
  )
}

export default App
