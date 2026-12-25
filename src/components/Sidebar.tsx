/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { cn } from '@/src/utils';
import {
  LayoutDashboard,
  Users,
  Calendar,
  FileText,
  Settings,
  LogOut,
  Activity,
  ChevronLeft,
  ChevronRight,
  TestTube,
  Shield,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '../contexts/AuthContext';

export type View =
  | 'dashboard'
  | 'patients'
  | 'appointments'
  | 'viral-load'
  | 'reports'
  | 'settings'
  | 'admin'
  | 'patient-details'
  | 'pending-vl';

interface SidebarProps {
  currentView: View;
  onViewChange: (view: View) => void;
  onLogout: () => void;
  appointments?: any[];
  repeatVlDueCount?: number;
  isMobileOpen?: boolean;
  onCloseMobile?: () => void;
}

export function Sidebar({
  currentView,
  onViewChange,
  onLogout,
  appointments = [],
  repeatVlDueCount = 0,
  isMobileOpen = false,
  onCloseMobile,
}: SidebarProps) {
  const [isCollapsed, setIsCollapsed] = useState(false);
  const { isAdmin } = useAuth();

  const getTodayDateString = () => {
    const d = new Date();
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  const todayStr = getTodayDateString();
  const todayPendingCount = appointments.filter(
    (a) => a.status === 'Pending' && a.date === todayStr
  ).length;

  const menuItems = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'patients', label: 'Patients', icon: Users },
    { id: 'appointments', label: 'Appointments', icon: Calendar },
    { id: 'viral-load', label: 'Viral Load', icon: TestTube },
    { id: 'reports', label: 'Reports', icon: FileText },
    ...(isAdmin ? [{ id: 'admin', label: 'Admin Panel', icon: Shield }] : []),
    { id: 'settings', label: 'Settings', icon: Settings },
  ] as const;

  const handleSelectView = (view: View) => {
    onViewChange(view);
    onCloseMobile?.();
  };

  const renderNavContent = (collapsed: boolean, isMobileDrawer: boolean) => (
    <>
      <div className="flex h-16 items-center justify-between px-6">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white">
            <Activity className="h-5 w-5" />
          </div>
          {!collapsed && (
            <span className="text-lg font-bold tracking-tight text-slate-900 dark:text-white">
              OTZ Clinic
            </span>
          )}
        </div>
        {isMobileDrawer && onCloseMobile && (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      <nav className="flex-1 space-y-1 px-3 py-4 overflow-y-auto">
        {menuItems.map((item) => {
          const Icon = item.icon;
          const isActive =
            currentView === item.id ||
            (item.id === 'patients' && currentView === 'patient-details') ||
            (item.id === 'viral-load' && currentView === 'pending-vl');

          const badgeCount =
            item.id === 'appointments'
              ? todayPendingCount
              : item.id === 'viral-load'
              ? repeatVlDueCount
              : 0;

          const badgeClass =
            item.id === 'appointments'
              ? 'bg-rose-500 text-white'
              : 'bg-purple-600 text-white';

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelectView(item.id as View)}
              className={cn(
                'group flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all duration-200 cursor-pointer',
                isActive
                  ? 'bg-indigo-50 dark:bg-indigo-900/20 text-indigo-600 dark:text-indigo-400'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
              )}
            >
              <div className="relative flex items-center justify-center">
                <Icon
                  className={cn(
                    'h-5 w-5 shrink-0 transition-colors',
                    isActive
                      ? 'text-indigo-600 dark:text-indigo-400'
                      : 'text-slate-400 group-hover:text-slate-600 dark:group-hover:text-slate-300'
                  )}
                />
                {badgeCount > 0 && collapsed && (
                  <span
                    className={cn(
                      'absolute -top-1.5 -right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[9px] font-bold ring-2 ring-white dark:ring-slate-900',
                      badgeClass
                    )}
                  >
                    {badgeCount}
                  </span>
                )}
              </div>

              {!collapsed && <span className="truncate">{item.label}</span>}

              {badgeCount > 0 && !collapsed && (
                <span
                  className={cn(
                    'ml-auto flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[10px] font-bold ring-2 ring-white dark:ring-slate-900 shadow-sm',
                    badgeClass
                  )}
                >
                  {badgeCount}
                </span>
              )}

              {isActive && !collapsed && badgeCount === 0 && (
                <div className="ml-auto h-1.5 w-1.5 rounded-full bg-indigo-600 dark:bg-indigo-400" />
              )}
            </button>
          );
        })}
      </nav>

      <div className="border-t border-slate-100 dark:border-slate-800 p-3">
        <button
          type="button"
          onClick={() => {
            onCloseMobile?.();
            onLogout();
          }}
          className={cn(
            'group flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-slate-600 dark:text-slate-400 transition-all duration-200 hover:bg-rose-50 dark:hover:bg-rose-900/20 hover:text-rose-600 cursor-pointer'
          )}
        >
          <LogOut className="h-5 w-5 shrink-0 text-slate-400 group-hover:text-rose-500" />
          {!collapsed && <span>Logout</span>}
        </button>

        {!collapsed && (
          <div className="mt-4 px-3 text-center">
            <p className="text-[10px] text-slate-400 dark:text-slate-500">
              © {new Date().getFullYear()} Tizzitech Team
            </p>
          </div>
        )}
      </div>
    </>
  );

  return (
    <>
      {/* Desktop Collapsible Sidebar */}
      <aside
        className={cn(
          'relative hidden lg:flex flex-col border-r border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 transition-all duration-300 ease-in-out print:hidden',
          isCollapsed ? 'w-20' : 'w-64'
        )}
      >
        {renderNavContent(isCollapsed, false)}

        <button
          type="button"
          onClick={() => setIsCollapsed(!isCollapsed)}
          aria-label={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="absolute -right-3 top-20 flex h-6 w-6 items-center justify-center rounded-full border border-slate-100 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-400 shadow-sm hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
        >
          {isCollapsed ? (
            <ChevronRight className="h-4 w-4" />
          ) : (
            <ChevronLeft className="h-4 w-4" />
          )}
        </button>
      </aside>

      {/* Mobile & Tablet Slide-Over Menu Drawer */}
      {isMobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden print:hidden">
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs transition-opacity"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 flex w-72 max-w-[82vw] flex-col bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 shadow-2xl">
            {renderNavContent(false, true)}
          </aside>
        </div>
      )}
    </>
  );
}
