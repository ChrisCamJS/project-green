import React, { lazy, Suspense } from 'react';
import Header from './Header';
import ScrollToTop from './ScrollToTop';
import Footer from './Footer';
import InstallAppBanner from './InstallAppBanner';

const MealPlanModal = lazy(() => import('./MealPlanModal'));
const FloatingEmma = lazy(() => import('./FloatingEmma'));
const AchievementUnlockModal = lazy(() => import('./AchievementUnlockModal'));

/**
 * Layout Component
 * Acts as the master wrapper for the entire application.
 * It ensures that every page has consistent padding, headers, and footers.
 */

const Layout = ({children}) => {
    return (
        <>
            <div className='app-container'>
                <Header />
                <main className='main-content'>
                    {children}
                </main>
                <Footer />
            </div>
            <InstallAppBanner />
            <Suspense fallback={null}>
                <MealPlanModal />
                <AchievementUnlockModal />
                <FloatingEmma />
            </Suspense>
            <ScrollToTop />
        </>
    );
}

export default Layout;