import React, { useState, useEffect, useRef } from 'react';
import { BrowserRouter as Router, Routes, Route, useLocation } from 'react-router-dom';
import Layout from './components/Layout';
import AlertModal from './components/AlertModal';
import { FollowProvider } from './context/FollowContext';
import Home from './pages/Home';
import AdminDashboard from './pages/AdminDashboard';
import RecipeDetails from './pages/RecipeDetails';
import RecipeConnections from './pages/RecipeConnections';
import WellnessTools from './pages/WellnessTools';
import ProtectedRoute from './components/ProtectedRoute';
import Login from './pages/Login';
import Register from './pages/Register';
import EditRecipe from './pages/EditRecipe';
import EmmasRecipeEngine from './pages/Engine';
import Favorites from './pages/Favorites';
import Profile from './pages/Profile';
import BuyTokens from './pages/BuyTokens';
import MealPlanner from './pages/MealPlanner';
import SharedMealPlan from './pages/SharedMealPlan';
import SharedAchievement from './pages/SharedAchievement';
import ResetPassword from './pages/ResetPassword';
import ForgotPassword from './pages/ForgotPassword';
import VerifyEmail from './pages/VerifyEmail';
import Sitemap from './pages/Sitemap';
import StoryReader from './pages/StoryReader';
import PrivacyPolicy from './pages/PrivacyPolicy';
import Contact from './pages/Contact';
import { applyTheme, getStoredTheme } from './utils/themeUtils';
import './App.css'

applyTheme(getStoredTheme());

function AnimatedRoutes() {
  const location = useLocation();
  const [displayLocation, setDisplayLocation] = useState(location);
  const [transitionStage, setTransitionStage] = useState('fadeIn');
  const pendingLocationRef = useRef(null);
  const timerRef = useRef(null);

  useEffect(() => {
    if (location.pathname === displayLocation.pathname) {
      if (
        location.search !== displayLocation.search ||
        location.hash !== displayLocation.hash ||
        location.state !== displayLocation.state
      ) {
        setDisplayLocation(location);
      }
      return;
    }

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      setDisplayLocation(location);
      setTransitionStage('fadeIn');
      return;
    }

    pendingLocationRef.current = location;
    setTransitionStage('fadeOut');

    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      if (pendingLocationRef.current) {
        setDisplayLocation(pendingLocationRef.current);
        pendingLocationRef.current = null;
        setTransitionStage('fadeIn');
      }
    }, 170);

    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [location, displayLocation]);

  return (
    <div className={`page-route-transition ${transitionStage}`}>
      <Routes location={displayLocation}>
        <Route path='/' element={<Home />} />
        <Route path='/recipe/:id' element={<RecipeDetails />} />
        <Route path='/recipe/:id/connections' element={<RecipeConnections />} />
        <Route path='/stories/:slug' element={<StoryReader />} />
        <Route path='/wellness' element={<WellnessTools />} />
        <Route path='/sitemap' element={<Sitemap />} />
        <Route path='/privacy-policy' element={<PrivacyPolicy />} />
        <Route path='/contact' element={<Contact />} />
        <Route path='/profile/:identifier' element={<Profile />} />
        <Route path='/achievements/shared/:identifier' element={<SharedAchievement />} />
        <Route path='/achievements/shared/:identifier/:badgeKey/:level' element={<SharedAchievement />} />
        <Route path='/meal-planner/shared/:token' element={<SharedMealPlan />} />
        <Route path='/register' element={<Register />} />
        <Route path='/verify-email' element={<VerifyEmail />} />
        <Route path='/reset-password' element={<ResetPassword />} />
        <Route path='/forgot-password' element={<ForgotPassword />} /> {/* Route added here */}

        {/* Protect the admin routes */}
        <Route element={<ProtectedRoute adminOnly={true} />}>
          <Route path='/admin' element={<AdminDashboard />} />
          <Route path='/admin/edit/:id' element={<EditRecipe />} />
        </Route>

        {/* Protect authenticated user routes */}
        <Route element={<ProtectedRoute />}>
          <Route path="/favorites" element={<Favorites />} />
          <Route path="/profile" element={<Profile />} />
          <Route path="/buy-tokens" element={<BuyTokens />} />
          <Route path="/meal-planner" element={<MealPlanner />} />
          <Route path='/engine' element={<EmmasRecipeEngine />} />
        </Route>
        <Route path='/login' element={<Login />} />
        <Route path='*' element={<h2>404: Oh My Goodness Gracious, Child - Page Not Found</h2>} />
      </Routes>
    </div>
  );
}

function App() {
  return (
    <>
      <Router>
        <FollowProvider>
        <Layout>
          <AnimatedRoutes />
        </Layout>
        </FollowProvider>
      </Router>
      <AlertModal />
    </>
  );
}

export default App;