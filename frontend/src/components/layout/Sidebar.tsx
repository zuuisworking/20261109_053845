import React from 'react';

export type SidebarPage = 'dashboard' | 'trafo' | 'pelanggan' | 'tamu';

interface SidebarProps {
  collapsed: boolean;
  activePage: SidebarPage;
  onNavigatePage: (page: SidebarPage) => void;
}

interface NavItem {
  page: SidebarPage;
  href: string;
  label: string;
  icon: string;
}

/**
 * Navigasi utama aplikasi.
 *
 * `Manajemen Trafo` sengaja menjadi satu entri tanpa submenu: filter
 * Semua/Pincang/Overload berada di dalam halaman `TransformerManagementView`
 * sehingga tidak ada duplikasi filter di dua tempat.
 *
 * Data pelanggan dan daftar tamu adalah dua dataset terpisah. Pelanggan
 * dikelola operator, sedangkan tamu berasal dari Google Form dan hanya
 * dapat diperbarui melalui sinkronisasi.
 */
const NAV_ITEMS: NavItem[] = [
  { page: 'dashboard', href: '#dashboard', label: 'Dashboard SIGAP', icon: 'fa-chart-pie' },
  { page: 'trafo', href: '#trafo', label: 'Manajemen Trafo', icon: 'fa-bolt' },
  { page: 'pelanggan', href: '#pelanggan', label: 'Data Pelanggan', icon: 'fa-users' },
  { page: 'tamu', href: '#tamu', label: 'Daftar Tamu', icon: 'fa-clipboard-user' },
];

export const Sidebar: React.FC<SidebarProps> = ({ collapsed, activePage, onNavigatePage }) => {
  return (
    <aside
      id="sidebar"
      className={`${
        collapsed ? 'w-20' : 'w-20 sm:w-64'
      } bg-gradient-to-b from-[#005b82] to-[#00A2E9] text-white flex flex-col transition-all duration-300 shadow-xl z-20 shrink-0`}
    >
      {/* Brand Header */}
      <div className="p-4 flex items-center gap-3 border-b border-white/10">
        <div className="w-10 h-10 rounded-lg flex items-center justify-center p-1 bg-white/10 shrink-0">
          <img src="/logo_pln.png" alt="Logo PLN" className="w-full h-full object-contain" />
        </div>
        {!collapsed && (
          <div className="overflow-hidden hidden sm:block">
            <h1 className="font-bold text-lg leading-tight tracking-wider">SIGAP</h1>
            <p className="text-[10px] text-blue-100 font-medium tracking-widest">ULP LABUHAN</p>
          </div>
        )}
      </div>

      {/* Navigation */}
      <nav className="flex-1 p-3 space-y-1.5 overflow-y-auto">
        {NAV_ITEMS.map((item) => {
          const isActive = activePage === item.page;
          return (
            <a
              key={item.page}
              href={item.href}
              onClick={(event) => {
                event.preventDefault();
                onNavigatePage(item.page);
              }}
              aria-label={item.label}
              aria-current={isActive ? 'page' : undefined}
              title={collapsed ? item.label : undefined}
              className={`flex items-center gap-3 px-3 py-3 rounded-xl font-medium transition-all cursor-pointer ${
                isActive
                  ? 'bg-white/20 text-white shadow-sm'
                  : 'text-blue-100 hover:bg-white/10 hover:text-white'
              }`}
            >
              <i className={`fa-solid ${item.icon} w-5 text-center text-lg`} aria-hidden="true"></i>
              {!collapsed && <span className="text-sm hidden sm:inline">{item.label}</span>}
            </a>
          );
        })}
      </nav>

      {/* Footer / Version */}
      {!collapsed && (
        <div className="p-4 border-t border-white/10 text-center text-[11px] text-blue-100/70 hidden sm:block">
          <p>SIGAP ULP LABUHAN</p>
          <p className="text-[10px]">v1.0.0 &copy; PLN 2026</p>
        </div>
      )}
    </aside>
  );
};
