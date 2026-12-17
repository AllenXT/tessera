import * as Menu from "@radix-ui/react-dropdown-menu";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Compass,
  Heart,
  Home,
  LogOut,
  Menu as MenuIcon,
  Moon,
  PlusSquare,
  Search,
  Sun,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { NavLink, Outlet, useNavigate } from "react-router";
import { CreatePostDialog } from "@/components/create-post";
import { Avatar } from "@/components/ui/avatar";
import { useNotificationStream } from "@/hooks/useNotificationStream";
import { api } from "@/lib/api";
import { keys, useMe } from "@/lib/queries";
import { cn } from "@/lib/utils";

export const Wordmark = ({ className }: { className?: string }) => (
  <span className={cn("font-display text-2xl tracking-tight italic", className)}>Tessera</span>
);

function toggleTheme() {
  const dark = document.documentElement.classList.toggle("dark");
  localStorage.setItem("theme", dark ? "dark" : "light");
}

function NavItem({
  to,
  icon,
  label,
  badge,
  onClick,
}: {
  to?: string;
  icon: ReactNode;
  label: string;
  badge?: number;
  onClick?: () => void;
}) {
  const inner = (active: boolean) => (
    <>
      <span className="relative">
        {icon}
        {!!badge && (
          <span className="absolute -top-1.5 -right-1.5 min-w-4 rounded-full bg-rose-500 px-1 text-center text-[10px] leading-4 font-bold text-white">
            {badge > 99 ? "99+" : badge}
          </span>
        )}
      </span>
      <span className={cn("hidden lg:inline", active && "font-bold")}>{label}</span>
    </>
  );
  const cls =
    "flex items-center gap-4 rounded-lg p-3 transition-colors hover:bg-neutral-100 dark:hover:bg-neutral-900";
  if (!to) {
    return (
      <button onClick={onClick} aria-label={label} className={cls}>
        {inner(false)}
      </button>
    );
  }
  return (
    <NavLink to={to} end={to === "/"} aria-label={label} className={cls}>
      {({ isActive }) => inner(isActive)}
    </NavLink>
  );
}

/** Instagram-style shell: left sidebar on desktop, top + bottom bars on mobile. */
export function AppLayout() {
  const { data: me } = useMe();
  const [creating, setCreating] = useState(false);
  const qc = useQueryClient();
  const navigate = useNavigate();
  useNotificationStream(!!me);
  const unread = useQuery({
    queryKey: keys.unread,
    queryFn: api.unreadCount,
    enabled: !!me,
    refetchInterval: 60_000,
  });
  const logout = useMutation({
    mutationFn: api.logout,
    onSuccess: () => {
      qc.clear();
      navigate("/login");
    },
  });
  if (!me) return null;
  const count = unread.data?.count ?? 0;
  const profileIcon = <Avatar src={me.avatarUrl} name={me.username} size={24} />;

  return (
    <div className="md:flex">
      <aside className="sticky top-0 hidden h-screen shrink-0 flex-col border-r border-neutral-200 px-3 pt-6 pb-4 md:flex md:w-[73px] lg:w-[244px] dark:border-neutral-800">
        <NavLink to="/" className="mb-6 px-3 py-2">
          <Wordmark className="hidden lg:inline" />
          <span className="font-display text-2xl italic lg:hidden">T</span>
        </NavLink>
        <nav className="flex flex-col gap-1">
          <NavItem to="/" icon={<Home />} label="Home" />
          <NavItem to="/search" icon={<Search />} label="Search" />
          <NavItem to="/explore" icon={<Compass />} label="Explore" />
          <NavItem to="/notifications" icon={<Heart />} label="Notifications" badge={count} />
          <NavItem icon={<PlusSquare />} label="Create" onClick={() => setCreating(true)} />
          <NavItem to={`/u/${me.username}`} icon={profileIcon} label="Profile" />
        </nav>
        <Menu.Root>
          <Menu.Trigger
            className="mt-auto flex items-center gap-4 rounded-lg p-3 hover:bg-neutral-100 dark:hover:bg-neutral-900"
            aria-label="More"
          >
            <MenuIcon /> <span className="hidden lg:inline">More</span>
          </Menu.Trigger>
          <Menu.Portal>
            <Menu.Content
              side="top"
              align="start"
              className="z-50 w-56 rounded-xl border border-neutral-200 bg-white p-1 shadow-xl dark:border-neutral-800 dark:bg-neutral-900"
            >
              <Menu.Item
                onSelect={toggleTheme}
                className="flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-sm outline-none data-highlighted:bg-neutral-100 dark:data-highlighted:bg-neutral-800"
              >
                <Moon className="h-4 w-4 dark:hidden" />
                <Sun className="hidden h-4 w-4 dark:block" /> Switch appearance
              </Menu.Item>
              <Menu.Item
                onSelect={() => logout.mutate()}
                className="flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-sm outline-none data-highlighted:bg-neutral-100 dark:data-highlighted:bg-neutral-800"
              >
                <LogOut className="h-4 w-4" /> Log out
              </Menu.Item>
            </Menu.Content>
          </Menu.Portal>
        </Menu.Root>
      </aside>

      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-neutral-200 bg-white px-4 md:hidden dark:border-neutral-800 dark:bg-black">
        <NavLink to="/">
          <Wordmark />
        </NavLink>
        <div className="flex items-center gap-1">
          <button onClick={toggleTheme} aria-label="Switch appearance" className="p-2">
            <Moon className="h-5 w-5 dark:hidden" />
            <Sun className="hidden h-5 w-5 dark:block" />
          </button>
          <NavItem to="/notifications" icon={<Heart />} label="Notifications" badge={count} />
        </div>
      </header>

      <main className="min-w-0 flex-1 pb-16 md:pb-0">
        <Outlet />
      </main>

      <nav className="fixed inset-x-0 bottom-0 z-30 flex justify-around border-t border-neutral-200 bg-white pb-[env(safe-area-inset-bottom)] md:hidden dark:border-neutral-800 dark:bg-black">
        <NavItem to="/" icon={<Home />} label="Home" />
        <NavItem to="/explore" icon={<Compass />} label="Explore" />
        <NavItem icon={<PlusSquare />} label="Create" onClick={() => setCreating(true)} />
        <NavItem to="/search" icon={<Search />} label="Search" />
        <NavItem to={`/u/${me.username}`} icon={profileIcon} label="Profile" />
      </nav>

      <CreatePostDialog open={creating} onOpenChange={setCreating} />
    </div>
  );
}
