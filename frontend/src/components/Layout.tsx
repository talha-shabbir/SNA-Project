// The frame around every page: top bar with the product name and navigation.
// <Outlet /> is where the current page (Overview, Incidents...) is drawn.
import { NavLink, Outlet } from "react-router";

export const PRODUCT_NAME = "InfraWatch";

const navLinkClass = ({ isActive }: { isActive: boolean }) =>
  `rounded-md px-3 py-1.5 text-sm font-medium ${
    isActive ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-200"
  }`;

export function Layout() {
  return (
    <div className="min-h-screen">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-3">
          <NavLink to="/" className="flex items-center gap-2 text-lg font-semibold">
            <span className="inline-block h-2.5 w-2.5 rounded-full bg-emerald-500" />
            {PRODUCT_NAME}
          </NavLink>
          <nav className="flex gap-1">
            <NavLink to="/" end className={navLinkClass}>
              Overview
            </NavLink>
            <NavLink to="/incidents" className={navLinkClass}>
              Incidents
            </NavLink>
            <NavLink to="/investigations" className={navLinkClass}>
              Investigations
            </NavLink>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-6 py-8">
        <Outlet />
      </main>
    </div>
  );
}
