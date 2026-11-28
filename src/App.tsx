import { Navigate, Route, Routes } from 'react-router-dom';
import Layout from './components/Layout';
import Batches from './pages/Batches';
import Upload from './pages/Upload';
import Review from './pages/Review';
import Keepers from './pages/Keepers';

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Navigate to="/batches" replace />} />
        <Route path="/batches" element={<Batches />} />
        <Route path="/upload" element={<Upload />} />
        <Route path="/review" element={<Review />} />
        <Route path="/keepers" element={<Keepers />} />
        <Route path="*" element={<Navigate to="/batches" replace />} />
      </Route>
    </Routes>
  );
}
