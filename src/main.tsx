import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import esriConfig from '@arcgis/core/config'
import './index.css'
import App from './App.tsx'

// Global ArcGIS Maps SDK for JavaScript API Key Scaffolding
// Reads from VITE_ARCGIS_API_KEY environment variable if defined
esriConfig.apiKey = import.meta.env.VITE_ARCGIS_API_KEY || ''

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
