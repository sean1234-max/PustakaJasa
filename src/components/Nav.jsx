import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAppState } from '../state/useAppState';
import AiBudgetBanner from './AiBudgetBanner';

export default function Nav() {
  const { state, logout, startNewOrder } = useAppState();
  // "New Order" starts afresh — except right after a refresh brought an unsubmitted order back
  // (draftPersistence.js): then it opens that order; its note offers "Clear and start over".
  const newOrderClick = state.draftRestoredToast ? undefined : startNewOrder;
  const { pathname } = useLocation();
  const navigate = useNavigate();
  // On an Add On page the trolley is that add-on's own cart.
  const addOnMatch = pathname.match(/^\/addon\/([^/]+)/);
  const cartCount = addOnMatch ? state.addOnCart.length : state.cart.length;
  const cartTo = addOnMatch ? `/addon/${addOnMatch[1]}/summary` : '/cart';

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const cartLink = (
    <Link to={cartTo} className="nav-cart" aria-label="Cart">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="8" cy="21" r="1" /><circle cx="19" cy="21" r="1" />
        <path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12" />
      </svg>
      {cartCount > 0 && <span className="nav-cart-badge">{cartCount}</span>}
    </Link>
  );

  if (state.role === 'salesman') {
    return (
      <nav className="nav">
        <span className="nav-brand">{state.isSalesManager ? 'Sales Manager Portal' : 'Sales Portal'}</span>
        <Link to="/sales/dashboard" aria-current={pathname === '/sales/dashboard' ? 'page' : undefined}>Orders</Link>
        <Link to="/order/step1" onClick={newOrderClick} aria-current={pathname.startsWith('/order') ? 'page' : undefined}>New Order</Link>
        {cartLink}
        <button type="button" className="nav-logout" onClick={handleLogout}>Log Out</button>
      </nav>
    );
  }

  if (state.role === 'production') {
    const ordersActive = pathname === '/production/dashboard' || pathname.startsWith('/production/orders');
    return (
      <nav className="nav">
        <span className="nav-brand">Production Portal</span>
        <Link to="/production/dashboard" aria-current={ordersActive ? 'page' : undefined}>Orders</Link>
        {/* keys in an order for a salesman / teacher (0125) */}
        <Link to="/order/step1" onClick={newOrderClick} aria-current={pathname.startsWith('/order') ? 'page' : undefined}>New Order</Link>
        <Link to="/production/catalog" aria-current={pathname === '/production/catalog' ? 'page' : undefined}>Catalog</Link>
        <Link to="/production/medal-designs" aria-current={pathname === '/production/medal-designs' ? 'page' : undefined}>Medal Designs</Link>
        {state.isProductionManager && (
          <Link to="/production/team" aria-current={pathname === '/production/team' ? 'page' : undefined}>Team</Link>
        )}
        {state.isProductionManager && (
          <Link to="/production/review-log" aria-current={pathname === '/production/review-log' ? 'page' : undefined}>Review Log</Link>
        )}
        {state.isProductionManager && (
          <Link to="/production/agent-desk" aria-current={pathname === '/production/agent-desk' ? 'page' : undefined}>Agent Desk</Link>
        )}
        {cartLink}
        <button type="button" className="nav-logout" onClick={handleLogout}>Log Out</button>
      </nav>
    );
  }

  if (state.role === 'store_admin') {
    const ordersActive = pathname === '/store-admin/dashboard' || pathname.startsWith('/store-admin/orders');
    return (
      <nav className="nav">
        <span className="nav-brand">{state.isStoreAdminManager ? 'Store Admin Manager' : 'Store Admin'}</span>
        <Link to="/store-admin/dashboard" aria-current={ordersActive ? 'page' : undefined}>Orders</Link>
        <button type="button" className="nav-logout" onClick={handleLogout}>Log Out</button>
      </nav>
    );
  }

  if (state.role === 'admin') {
    return (
      <>
        <nav className="nav">
          <span className="nav-brand">Admin Portal</span>
          <Link to="/admin/dashboard" aria-current={pathname === '/admin/dashboard' ? 'page' : undefined}>Dashboard</Link>
          <Link to="/admin/orders" aria-current={pathname.startsWith('/admin/orders') ? 'page' : undefined}>Orders</Link>
          <Link to="/admin/urgent-commission" aria-current={pathname === '/admin/urgent-commission' ? 'page' : undefined}>Urgent Commission</Link>
          <Link to="/admin/schools" aria-current={pathname.startsWith('/admin/schools') ? 'page' : undefined}>Schools</Link>
          <Link to="/admin/salesmen" aria-current={pathname.startsWith('/admin/salesmen') ? 'page' : undefined}>Salesmen</Link>
          <Link to="/admin/store-admins" aria-current={pathname.startsWith('/admin/store-admins') ? 'page' : undefined}>Store Admin</Link>
          <Link to="/admin/users" aria-current={pathname === '/admin/users' ? 'page' : undefined}>Users</Link>
          <Link to="/admin/catalog" aria-current={pathname === '/admin/catalog' ? 'page' : undefined}>Products</Link>
          <Link to="/admin/audit-log" aria-current={pathname === '/admin/audit-log' ? 'page' : undefined}>Activity Log</Link>
          <button type="button" className="nav-logout" onClick={handleLogout}>Log Out</button>
        </nav>
        <AiBudgetBanner />
      </>
    );
  }

  return (
    <nav className="nav">
      <span className="nav-brand">School Portal</span>
      <Link to="/order/step1" onClick={newOrderClick} aria-current={pathname.startsWith('/order') ? 'page' : undefined}>New Order</Link>
      <Link to="/dashboard" aria-current={pathname === '/dashboard' ? 'page' : undefined}>My Orders</Link>
      {cartLink}
      <button type="button" className="nav-logout" onClick={handleLogout}>Log Out</button>
    </nav>
  );
}
