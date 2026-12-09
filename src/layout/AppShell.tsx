/** App chrome — sidebar + main workspace column + persistent right-rail ChatPane. */
import { EvaristeLogo } from '@evariste/ui-core/ui/EvaristeLogo';
import { FolderGit2, Plug, type LucideIcon } from 'lucide-react';
import { NavLink, Outlet, matchPath, useLocation } from 'react-router-dom';

import { ROUTES, type RoutePath } from '../routes';
import { ChatPane, useChatPane } from '@evariste/ui-core/components/ChatPane';

type NavIconName = 'FolderGit2' | 'Plug';

const ICONS: Record<NavIconName, LucideIcon> = {
  FolderGit2,
  Plug,
};

const LOCAL_NAV_ITEMS: ReadonlyArray<{
  to: RoutePath;
  label: string;
  icon: NavIconName;
}> = [
  { to: ROUTES.PROJECTS, label: 'Workspace', icon: 'FolderGit2' },
  { to: ROUTES.INTEGRATIONS, label: 'LLM Keys', icon: 'Plug' },
];

export function AppShell() {
  const chat = useChatPane();
  const { pathname } = useLocation();
  const chatProjectId = matchPath({ path: ROUTES.PROJECT_DETAIL, end: false }, pathname)?.params.id;
  return (
    <div className="min-h-screen flex bg-brand-ink text-brand-text">
      <aside
        className="
          w-[220px] flex-shrink-0 flex flex-col
          border-r border-brand-border bg-transparent
          sticky top-0 h-screen
        "
      >
        <div className="h-12 px-4 flex items-center border-b border-brand-border">
          <span className="flex items-center gap-2">
            <EvaristeLogo size={22} />
            <span className="text-[15px] font-semibold tracking-tight">Évariste</span>
          </span>
        </div>

        <nav className="flex-1 py-3 px-2 flex flex-col gap-0.5">
          {LOCAL_NAV_ITEMS.map((item) => {
            const Icon = ICONS[item.icon];
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  [
                    'group relative flex items-center gap-2 rounded-full px-3 h-8',
                    'text-[13px] transition-colors',
                    isActive
                      ? 'bg-brand-panel-raised text-brand-text'
                      : 'text-brand-mute hover:text-brand-text hover:bg-brand-panel-raised/60',
                  ].join(' ')
                }
              >
                {({ isActive }) => (
                  <>
                    <Icon size={13} className={isActive ? 'text-brand-violet' : ''} />
                    <span>{item.label}</span>
                  </>
                )}
              </NavLink>
            );
          })}
        </nav>

        <div className="px-4 py-3 border-t border-brand-border text-[11px] text-brand-mute">
          Local Workspace
        </div>
      </aside>

      <main className="flex-1 flex flex-col min-w-0">
        <div className="flex-1 px-8 py-6">
          <Outlet />
        </div>
      </main>

      {chatProjectId && (
        <ChatPane
          projectId={chatProjectId}
          width={chat.width}
          collapsed={chat.collapsed}
          onCollapse={chat.collapse}
          onExpand={chat.expand}
          onSetWidth={chat.setWidth}
          focusComposerRequested={chat.focusComposerRequested}
        />
      )}
    </div>
  );
}
