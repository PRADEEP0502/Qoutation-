import { StrictMode, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import '@fontsource-variable/inter'
import '@fontsource-variable/archivo/wdth.css'
import './index.css'
import './motion.css'
import { AuthProvider, useAuth } from '@/auth'
import Layout from '@/components/Layout'
import Login from '@/pages/Login'
import Dashboard from '@/pages/Dashboard'
import Books from '@/pages/Books'
import Categories from '@/pages/Categories'
import UploadPage from '@/pages/Upload'
import ReviewQueue from '@/pages/ReviewQueue'
import SearchPage from '@/pages/Search'
import QuotationDetail from '@/pages/QuotationDetail'
import Suppliers from '@/pages/Suppliers'
import RateHistory from '@/pages/RateHistory'
import Comparison from '@/pages/Comparison'
import Reports from '@/pages/Reports'
import SettingsPage from '@/pages/Settings'
import WakeBanner from '@/components/WakeBanner'
import { warmUp } from '@/services/api'

function Gate(): ReactNode {
  const { me, ready } = useAuth()
  if (!ready) return <div className="grid h-full place-items-center text-sm text-mute">Loading…</div>
  if (!me) return <Login />
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Dashboard />} />
          <Route path="suppliers" element={<Suppliers />} />
          <Route path="books" element={<Books />} />
          <Route path="categories" element={<Categories />} />
          <Route path="upload" element={<UploadPage />} />
          <Route path="review" element={<ReviewQueue />} />
          <Route path="search" element={<SearchPage />} />
          <Route path="quotations/:id" element={<QuotationDetail />} />
          <Route path="rates" element={<RateHistory />} />
          <Route path="compare" element={<Comparison />} />
          <Route path="reports" element={<Reports />} />
          <Route path="settings" element={<SettingsPage />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}

warmUp() // wake a sleeping backend while the login screen loads

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <WakeBanner />
    <AuthProvider><Gate /></AuthProvider>
  </StrictMode>,
)
